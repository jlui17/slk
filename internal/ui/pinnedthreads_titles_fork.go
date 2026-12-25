package ui

import (
	"context"
	"slices"
	"sort"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// Pinned threads' titles (docs/fork.md, "Pinned threads", "Titles"): a
// pinned thread shows a short title in place of its root's line, the
// model's (the herdr tab label's generator, transcript and rendering) or
// one the reader typed (pinned.TitleOf). slk asks the model once per
// thread, by itself: for a thread with no title, once its facts are
// loaded. It never asks again by itself; Auto rename is the reader
// asking by name. One request is in flight per slk at a time, and a
// claim in the shared cache keeps the slks that share it from asking for
// the same thread.

// pinnedTitleWait is how long a claim holds: no slk asks for the thread
// again within it, after a request that failed or a slk that quit. Each
// request after the first that ends with no title doubles it, up to
// pinnedTitleMostWait (cache.ClaimPinnedThreadTitle): a model that keeps
// failing is asked a few times a day, not every hour.
const (
	pinnedTitleWait     = time.Hour
	pinnedTitleMostWait = 24 * time.Hour
)

// pinnedTitleStuck is how long a request may be in flight before slk
// takes it for lost and asks the next: cmd/slk's generator answers within
// its own timeout (labelTimeout), always.
const pinnedTitleStuck = time.Minute

// PinnedTitleStore is what titles write besides the pins. cmd/slk's
// pinnedThreadService implements it; a PinnedThreadService that does
// not leaves titles off.
type PinnedTitleStore interface {
	// ClaimTitle claims the model's request for k's title for this slk
	// (cache.ClaimPinnedThreadTitle).
	ClaimTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error)
	// TitleFailed counts a claimed request for k's title that ended with
	// no title, which lengthens every slk's wait for the next.
	TitleFailed(k pinned.Key) error
	// SaveAutoTitle stores the model's title; asked replaces any title
	// and clears the typed one, else it lands only on a thread with none.
	SaveAutoTitle(k pinned.Key, title string, asked bool) (bool, error)
	// SaveTypedTitle stores the reader's title, "" to take it away.
	SaveTypedTitle(k pinned.Key, typed string) error
}

// PinnedTitleFunc asks the model for k's title from transcript, with the
// herdr tab label's generator and hints, and always answers with a
// PinnedTitleMsg into the program loop, Err set when it failed.
type PinnedTitleFunc func(k pinned.Key, transcript, fallbackTaskID string, gen uint64, reviewOpen bool)

// PinnedTitleMsg is the model's answer for a pinned thread's title, in
// AgentTabRelabelMsg's terms.
type PinnedTitleMsg struct {
	Key            pinned.Key
	Gen            uint64
	TaskID         string
	FallbackTaskID string
	ReviewOpen     bool
	Label          string
	Err            error
}

// autoRenames is the threads whose Auto rename has no answer yet: the one
// waiting for the request in flight, and the one in flight when the
// reader asked for it and nothing newer dropped it.
func (t *pinnedTitles) autoRenames() []pinned.Key {
	var out []pinned.Key
	if t.wanted != (pinned.Key{}) {
		out = append(out, t.wanted)
	}
	if t.asking != (pinned.Key{}) && t.byName && !t.dropped {
		out = append(out, t.asking)
	}
	return out
}

// SetPinnedTitler installs the model's titles. Unset (no
// herdr.tab_name_model, no key and no login), slk asks nothing and the
// row menu has no Auto rename.
func (a *App) SetPinnedTitler(f PinnedTitleFunc) { a.pinnedTitles.ask = f }

// pinnedTitles is the titles' state (appFork.pinnedTitles).
type pinnedTitles struct {
	ask PinnedTitleFunc

	// asking is the thread of the request in flight (zero for none),
	// askingGen its number, askedAt when it went out, byName set for an
	// Auto rename, dropped once something newer (a typed title, a newer
	// Auto rename) wants its answer dropped.
	asking    pinned.Key
	askingGen uint64
	askedAt   time.Time
	byName    bool
	dropped   bool
	gen       uint64
	// wanted is an Auto rename waiting for the request in flight; a newer
	// one takes its place.
	wanted pinned.Key
	// skip is when this slk may next ask by itself for a thread whose
	// claim it lost or whose request failed.
	skip map[pinned.Key]time.Time
}

// pinnedTitleStore is the store's titles, nil when it has none.
func (a *App) pinnedTitleStore() PinnedTitleStore {
	s, _ := a.pinnedThreads.svc.(PinnedTitleStore)
	return s
}

// withTitlesOf is pin with the titles of held: a move or an Undo changes
// no title, whatever pin it saves.
func withTitlesOf(pin, held pinned.Pin) pinned.Pin {
	pin.AutoTitle, pin.TypedTitle = held.AutoTitle, held.TypedTitle
	return pin
}

// pinnedTitleClaimMsg is the claim's answer and the thread's cached
// messages, off the update loop: lost when another slk holds the claim or
// the store failed, empty when the thread has no messages to send.
// sender and text are a !review-open root's annotated message.
type pinnedTitleClaimMsg struct {
	key          pinned.Key
	gen          uint64
	lost, empty  bool
	thread       CachedThread
	sender, text string
}

// reducePinnedTitleMsg takes the titles' messages (reducePinnedThreads
// asks for the next title after each).
func reducePinnedTitleMsg(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case pinnedTitleClaimMsg:
		return a.pinnedTitleClaimed(m), true
	case PinnedTitleMsg:
		return a.pinnedTitleAnswered(m), true
	}
	return nil, false
}

// askPinnedTitle sends the next title request when none is in flight
// (one in flight past pinnedTitleStuck is taken for lost): a waiting Auto
// rename, else the first pinned thread with no title whose root slk has
// read and that this slk does not skip.
func (a *App) askPinnedTitle() tea.Cmd {
	t := &a.pinnedTitles
	store := a.pinnedTitleStore()
	if t.ask == nil || store == nil || !a.pinnedActive() {
		return nil
	}
	now := a.now()
	var lost tea.Cmd
	if t.asking != (pinned.Key{}) {
		if now.Sub(t.askedAt) < pinnedTitleStuck {
			return nil
		}
		lost = a.pinnedTitleEnded(t.asking, "a request with no answer")
	}
	return tea.Batch(lost, a.sendPinnedTitle(now))
}

// sendPinnedTitle sends the next title request, none being in flight.
func (a *App) sendPinnedTitle(now time.Time) tea.Cmd {
	t := &a.pinnedTitles
	store := a.pinnedTitleStore()
	k, byName := t.wanted, true
	t.wanted = pinned.Key{}
	if _, ok := a.pinnedThreads.entries[k]; !ok {
		k, byName = a.untitledPinned(now), false
	}
	if k == (pinned.Key{}) {
		return nil
	}
	t.gen++
	t.asking, t.askingGen, t.askedAt, t.byName, t.dropped = k, t.gen, now, byName, false
	svc, gen, messageSvc := a.pinnedThreads.svc, t.gen, a.messageSvc
	return func() tea.Msg {
		m := pinnedTitleClaimMsg{key: k, gen: gen}
		if !byName {
			ok, err := store.ClaimTitle(k, now, pinnedTitleWait, pinnedTitleMostWait)
			if err != nil {
				debuglog.General("pinned titles: claim %s/%s: %v", k.Channel, k.Thread, err)
			}
			if !ok {
				m.lost = true
				return m
			}
		}
		th, err := svc.CachedThread(k)
		if byName && (err != nil || th.Root.Text == "") {
			// The reader asked: a thread slk has not cached yet is read
			// from Slack once, as a new pin is (readNewPin).
			th, err = svc.ReadThread(context.Background(), k)
		}
		if err != nil || th.Root.Text == "" {
			debuglog.General("pinned titles: thread %s/%s: %v", k.Channel, k.Thread, err)
			m.empty = true
			return m
		}
		m.thread = th
		if pl, ok := reviewOpenAnnotation(th.Root.Text); ok && messageSvc != nil {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			m.sender, m.text, err = messageSvc.Preview(ctx, pl.ChannelID, pl.MessageTS, pl.ThreadTS)
			if err != nil {
				debuglog.General("pinned titles: annotation %s/%s: %v", pl.ChannelID, pl.MessageTS, err)
			}
		}
		return m
	}
}

// untitledPinned is the first pinned thread, by key, that slk may ask a
// title for by itself: no title, typed or the model's, its root read,
// and not skipped.
func (a *App) untitledPinned(now time.Time) pinned.Key {
	t := &a.pinnedTitles
	var keys []pinned.Key
	for k, e := range a.pinnedThreads.entries {
		if e.pin.AutoTitle == "" && e.pin.TypedTitle == "" && e.title != "" && !now.Before(t.skip[k]) {
			keys = append(keys, k)
		}
	}
	if len(keys) == 0 {
		return pinned.Key{}
	}
	sort.Slice(keys, func(i, j int) bool { return keys[i].Channel+"/"+keys[i].Thread < keys[j].Channel+"/"+keys[j].Thread })
	return keys[0]
}

// pinnedTitleClaimed sends the request the claim won, with the herdr tab
// label's transcript. A lost claim skips the thread for pinnedTitleWait;
// a thread with nothing to send ends the request as a failed one.
func (a *App) pinnedTitleClaimed(m pinnedTitleClaimMsg) tea.Cmd {
	t := &a.pinnedTitles
	if m.gen != t.askingGen || t.asking != m.key {
		return nil
	}
	e := a.pinnedEntryFor(m.key.Team, m.key.Channel, m.key.Thread)
	switch {
	case t.dropped || e == nil:
		a.endPinnedTitle(m.key, false)
		return nil
	case m.lost:
		a.endPinnedTitle(m.key, true)
		return nil
	case m.empty:
		return a.pinnedTitleEnded(m.key, "no messages")
	}
	root := m.thread.Root
	replies := make([]messages.MessageItem, 0, len(m.thread.Replies))
	for _, r := range m.thread.Replies {
		if r.TS != root.TS && !r.Ephemeral {
			replies = append(replies, r)
		}
	}
	sort.SliceStable(replies, func(i, j int) bool { return replies[i].TS < replies[j].TS })
	extra, reviewOpen := "", false
	if _, ok := reviewOpenAnnotation(root.Text); ok {
		extra, reviewOpen = a.annotationRetitleLine(m.sender, m.text), true
	} else if authorID, note, ok := reviewOpenNote(root.Text); ok {
		extra, reviewOpen = a.retitleLine(authorID, note, maxRetitleReply), true
	}
	transcript := a.retitleTranscript(root, replies, e.bot, extra)
	if transcript == "" {
		return a.pinnedTitleEnded(m.key, "an empty transcript")
	}
	fallback := ""
	if !t.byName {
		fallback = hoistTaskID(a.flattenWith(a.pinnedUserInfo, stripMention(root.Text, e.bot)))
	}
	t.ask(m.key, transcript, fallback, m.gen, reviewOpen)
	return nil
}

// pinnedTitleEnded ends the request in flight for k, which brought no
// title (why says what ended it): one slk asked by itself counts as a
// failure for every slk (TitleFailed), and one the reader asked for by
// name says so in the sidebar's notice.
func (a *App) pinnedTitleEnded(k pinned.Key, why string) tea.Cmd {
	t := &a.pinnedTitles
	byName, dropped := t.byName, t.dropped
	a.endPinnedTitle(k, !byName && !dropped)
	e := a.pinnedEntryFor(k.Team, k.Channel, k.Thread)
	if dropped || e == nil {
		return nil
	}
	debuglog.General("pinned titles: %s/%s ended with no title: %s", k.Channel, k.Thread, why)
	if byName {
		a.pinnedThreads.lastMove++
		th := a.pinnedThreadOf(e)
		a.showPinnedNotice(gui.PinnedNotice{ID: a.pinnedThreads.lastMove, What: "Auto rename failed. The title stays.", Title: th.Facts.Title, Ring: gui.PinnedKey(k)})
		return nil
	}
	store := a.pinnedTitleStore()
	return func() tea.Msg {
		if err := store.TitleFailed(k); err != nil {
			debuglog.General("pinned titles: noting %s/%s failed: %v", k.Channel, k.Thread, err)
		}
		return nil
	}
}

// endPinnedTitle ends the request in flight for k; skip keeps slk from
// asking for k by itself again within pinnedTitleWait.
func (a *App) endPinnedTitle(k pinned.Key, skip bool) {
	t := &a.pinnedTitles
	if t.byName {
		a.pinnedThreads.changed() // the row no longer shows it is asked
	}
	t.asking, t.byName, t.dropped = pinned.Key{}, false, false
	if skip {
		if t.skip == nil {
			t.skip = map[pinned.Key]time.Time{}
		}
		t.skip[k] = a.now().Add(pinnedTitleWait)
	}
}

// pinnedTitleAnswered lands the model's answer: the title shows in place
// of the root's line and is stored for every slk. An automatic title
// lands only on a thread with no model title, and under a title the
// reader typed meanwhile, which still shows; an Auto rename replaces any.
// A failed Auto rename says so once in the sidebar's notice.
func (a *App) pinnedTitleAnswered(m PinnedTitleMsg) tea.Cmd {
	t := &a.pinnedTitles
	if m.Gen != t.askingGen || t.asking != m.Key {
		return nil
	}
	title := ""
	if label, ok := modelTabLabel(AgentTabRelabelMsg{TaskID: m.TaskID, FallbackTaskID: m.FallbackTaskID, ReviewOpen: m.ReviewOpen, Label: m.Label}); ok && m.Err == nil {
		title = pinned.CleanTitle(label)
	}
	if title == "" {
		return a.pinnedTitleEnded(m.Key, "no title from the model")
	}
	byName, dropped := t.byName, t.dropped
	a.endPinnedTitle(m.Key, false)
	e := a.pinnedEntryFor(m.Key.Team, m.Key.Channel, m.Key.Thread)
	switch {
	case dropped || e == nil:
	case byName:
		return a.setPinnedTitles(e, title, true)
	case e.pin.AutoTitle == "":
		return a.setPinnedTitles(e, title, false)
	}
	return nil
}

// setPinnedTitles keeps the model's title on e at once and queues its
// write for every slk: asked says the reader asked for it (Auto rename),
// which takes his typed title away.
func (a *App) setPinnedTitles(e *pinnedEntry, auto string, asked bool) tea.Cmd {
	e.pin.AutoTitle = auto
	if asked {
		e.pin.TypedTitle = ""
	}
	k := e.pin.Key
	a.notePinnedEdit(k)
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
	return a.pinnedWrite(func(s PinnedThreadService) error {
		_, err := s.(PinnedTitleStore).SaveAutoTitle(k, auto, asked)
		return err
	})
}

// notePinnedTitleFromTab takes the herdr tab's model label for the
// tracked thread as its pinned row's title when the row has none: the
// same generator answered already, so slk asks it nothing more.
func (a *App) notePinnedTitleFromTab(m AgentTabRelabelMsg, label string) tea.Cmd {
	e := a.pinnedEntryFor(m.TeamID, m.ChannelID, m.ThreadTS)
	title := pinned.CleanTitle(label)
	if e == nil || a.pinnedTitleStore() == nil || title == "" || e.pin.AutoTitle != "" {
		return nil
	}
	return a.setPinnedTitles(e, title, false)
}

// pinnedTitleItems adds Rename… and, when the model's titles are on,
// Auto rename to every row's "…" menu, before Unpin, and marks the rows
// of asked, the threads an Auto rename is asking the model about.
func pinnedTitleItems(v *gui.PinnedSidebar, auto bool, asked ...pinned.Key) {
	add := func(rows []gui.PinnedRow) {
		for i := range rows {
			rows[i].Retitling = slices.Contains(asked, rows[i].Key)
			items := []gui.PinnedMenuItem{{Action: gui.ActionRenameThread, Label: "Rename…"}}
			if auto {
				items = append(items, gui.PinnedMenuItem{Action: gui.ActionAutoRenameThread, Label: "Auto rename"})
			}
			at := len(rows[i].Menu)
			if at > 0 && rows[i].Menu[at-1].Action == gui.ActionUnpinThread {
				at--
			}
			rows[i].Menu = slices.Insert(slices.Clone(rows[i].Menu), at, items...)
		}
	}
	add(v.Top)
	add(v.QuietBelow)
	add(v.ListWorking)
	for i := range v.Shelves {
		add(v.Shelves[i].Rows)
	}
}

// pageRenameThread keeps the title the reader typed, "" to take it away
// (the model's shows again, or slk asks for one). An Auto rename in
// flight or waiting for the thread is dropped: his title is newer.
func (a *App) pageRenameThread(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	typed, why := pinned.TypedTitle(act.Args.(*gui.RenameThread).Title)
	if why != "" {
		return nil, refused(why + ", so nothing was saved.")
	}
	e := a.pinnedEntryFor(k.Team, k.Channel, k.Thread)
	if e == nil || a.pinnedTitleStore() == nil {
		return nil, refused("slk cannot keep a title for that thread, so nothing was saved.")
	}
	t := &a.pinnedTitles
	if t.asking == k && t.byName {
		t.dropped = true
	}
	if t.wanted == k {
		t.wanted = pinned.Key{}
	}
	if typed == "" {
		delete(t.skip, k)
	}
	e.pin.TypedTitle = typed
	a.notePinnedEdit(k)
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
	cmd := a.pinnedWrite(func(s PinnedThreadService) error { return s.(PinnedTitleStore).SaveTypedTitle(k, typed) })
	return tea.Batch(cmd, a.askPinnedTitle()), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageAutoRenameThread asks the model again for the thread's title, which
// then replaces any title, a typed one too. The newest request wins: one
// in flight for the thread is dropped, and this one waits for the request
// in flight, if any.
func (a *App) pageAutoRenameThread(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	t := &a.pinnedTitles
	if t.ask == nil || a.pinnedTitleStore() == nil {
		return nil, refused("Auto rename needs herdr.tab_name_model and a key or the ant login, so nothing was asked.")
	}
	if t.asking == k {
		t.dropped = true
	}
	t.wanted = k
	a.pinnedThreads.changed() // the row shows it is asked
	return a.askPinnedTitle(), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

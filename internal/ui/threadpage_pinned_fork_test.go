package ui

import (
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// Invented content only: the bike shop's workspace "Tidewater Bikes",
// its agent Claude and its people.

// pinnedPageApp is pageApp (the page open on C1/1.0 and reading) with
// svc's pins loaded, on the tests' clock.
func pinnedPageApp(t *testing.T, svc *fakePinnedService) (*App, string, *time.Time) {
	t.Helper()
	a, _, pageURL := pageApp(t, nil)
	now := pinClock
	a.SetNowFunc(func() time.Time { return now })
	a.channelNames = map[string]string{"C1": "kiosk-app"}
	a.currentUserID = "USELF"
	a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil } // no clock ticks
	a.SetPinnedThreadService(svc)
	loadPins(t, a, svc)
	a.Update(threadPageNoopMsg{})
	return a, pageURL, &now
}

func pinnedHTML(a *App) (string, uint64) {
	commitParts(a)
	html, v, _ := a.threadPage.store.Part("pinned")
	return html, v
}

// commitParts commits what a test set on the page's store itself, as the
// end of slk's update commits what the feeders set (commitThreadPage):
// the store holds every Set for the next commit. It moves no place.
func commitParts(a *App) {
	p := &a.threadPage
	p.store.Commit("", time.Time{}, p.placeGen, p.placeGen)
}

// pinnedOutcome is the outcome the page shows for action id: its state and
// reason.
func pinnedOutcome(t *testing.T, pageURL, id string) (state, reason string) {
	t.Helper()
	m := regexp.MustCompile(`<i data-id="` + regexp.QuoteMeta(id) + `" data-state="([a-z]+)">([^<]*)</i>`).FindStringSubmatch(pageThread(t, pageURL))
	if m == nil {
		return "", ""
	}
	return m[1], m[2]
}

// postPinned posts action typ on thread k, as the page posts it, with
// fields after the target, and answers its outcome.
func postPinned(t *testing.T, a *App, pageURL, id, typ, team string, k pinned.Key, fields string) (state, reason string) {
	t.Helper()
	postAction(t, a, pageURL, fmt.Sprintf(`{"type":%q,"id":%q,"team":%q,"channel":%q,"thread":%q,"message":""%s}`, typ, id, team, k.Channel, k.Thread, fields))
	waitPinnedWrites(a)
	return pinnedOutcome(t, pageURL, id)
}

// The pinned part follows slk's pinned threads: a reply in a pinned
// thread draws it again, with the row's new word; a cursor move in the
// thread draws nothing.
func TestPinnedSidebar_APinnedReplyFeedsThePartACursorMoveDoesNot(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	personPin(svc, 200, "the label printer jams")
	a, _, _ := pinnedPageApp(t, svc)
	html, v := pinnedHTML(a)
	if !strings.Contains(html, `data-key="C1/`+k.Thread+`"`) {
		t.Fatalf("the pinned part does not show the pinned thread:\n%s", html)
	}
	for _, key := range []rune{'j', 'k', 'j'} {
		a.Update(keyPress(key))
		if _, now := pinnedHTML(a); now != v {
			t.Fatalf("a cursor move (%c) drew the pinned part again: version %d -> %d", key, v, now)
		}
	}
	a.Update(pinReply(k, 2, "UHUMAN", "I have them, they are in the drawer"))
	html, after := pinnedHTML(a)
	if after == v || !strings.Contains(html, "1 new") {
		t.Errorf("a reply in a pinned thread: version %d -> %d, shows \"1 new\": %v", v, after, strings.Contains(html, "1 new"))
	}
}

// With no pinned threads service, and in the slk look's page, the part
// is empty: the page draws nothing of the sidebar.
func TestPinnedSidebar_NoServiceDrawsNothing(t *testing.T) {
	a, _, _ := pageApp(t, nil)
	a.Update(threadPageNoopMsg{})
	if html, _ := pinnedHTML(a); html != "" {
		t.Errorf("with no pinned threads the part is %q; want empty", html)
	}
}

// Every action on a pinned thread is refused, with its reason and with
// nothing moved, for a thread of another workspace and for a thread that
// is not pinned here. Run with refusePinnedTarget's checks switched off,
// it fails.
func TestPinnedActions_RefusedForAnotherWorkspaceAndAThreadNotPinned(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, pageURL, _ := pinnedPageApp(t, svc)
	stored := svc.stored(k)
	notPinned := pinKey("1638950000.000100")
	n := 0
	for _, c := range []struct{ typ, fields string }{
		{gui.ActionUnpinThread, ``},
		{gui.ActionSettleThread, ``},
		{gui.ActionUnsettleThread, ``},
		{gui.ActionSnoozeThread, `,"until":"1h"`},
		{gui.ActionWakeThread, ``},
		{gui.ActionOpenPinnedThread, ``},
	} {
		for _, r := range []struct {
			team string
			k    pinned.Key
			why  string
		}{
			{"T2", k, "slk has switched to another workspace, so nothing was done."},
			{"T1", notPinned, "That thread is not pinned, so nothing was done."},
		} {
			if c.typ == gui.ActionOpenPinnedThread && r.team == "T1" {
				// It opens a thread listed without a pin too.
				r.why = "That thread is not in your sidebar, so nothing was done."
			}
			n++
			state, reason := postPinned(t, a, pageURL, fmt.Sprintf("r%d", n), c.typ, r.team, r.k, c.fields)
			if state != "refused" || reason != r.why {
				t.Errorf("%s on %s in %s: %s %q; want refused %q", c.typ, r.k.Thread, r.team, state, reason, r.why)
			}
		}
	}
	if got := svc.stored(k); !samePin(got, stored) {
		t.Errorf("the pinned thread changed: %+v; want %+v", got, stored)
	}
	if got := a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS(); got != "C1/1.0" {
		t.Errorf("the thread panel shows %s; want C1/1.0, as before", got)
	}
}

// open-pinned-thread is refused while the terminal is busy where the
// open would undo something (here text being typed in the thread box),
// and opens nothing. Run with the busy check switched off, it fails.
func TestPinnedActions_OpenIsRefusedWhileTheTerminalIsBusy(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, pageURL, _ := pinnedPageApp(t, svc)
	a.focusedPanel = PanelThread
	a.mode = ModeInsert
	state, reason := postPinned(t, a, pageURL, "busy1", gui.ActionOpenPinnedThread, "T1", k, ``)
	if state != "refused" || !strings.Contains(reason, "writing a message in the terminal") {
		t.Errorf("open while typing in the thread box: %s %q; want refused", state, reason)
	}
	if got := a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS(); got != "C1/1.0" {
		t.Errorf("the thread panel shows %s; want C1/1.0", got)
	}
	a.mode = ModeNormal
	if state, reason := postPinned(t, a, pageURL, "busy2", gui.ActionOpenPinnedThread, "T1", k, ``); state != "done" {
		t.Fatalf("open with the terminal free: %s %q", state, reason)
	}
	if got := a.threadPanel.ChannelID() + "/" + a.threadPanel.ThreadTS(); got != "C1/"+k.Thread {
		t.Errorf("the thread panel shows %s; want the pinned thread", got)
	}
	if a.focusedPanel != PanelThread {
		t.Errorf("the open moved slk's focus to %v", a.focusedPanel)
	}
}

// Undo takes back a move only for the thread its notice is about, only
// while the row is as the move left it, and in the active workspace.
// Run with either check switched off, it fails.
func TestPinnedActions_UndoActsOnlyOnTheRowTheMoveLeft(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	other := personPin(svc, 200, "the label printer jams")
	a, pageURL, _ := pinnedPageApp(t, svc)

	if state, reason := postPinned(t, a, pageURL, "u1", gui.ActionSettleThread, "T1", k, ``); state != "done" {
		t.Fatalf("settle: %s %q", state, reason)
	}
	n := a.threadPage.pinned.notice
	if n == nil || !n.Undo || n.Ring != "C1/"+k.Thread {
		t.Fatalf("the settle's notice is %+v", n)
	}
	settled := svc.stored(k)
	move := fmt.Sprintf(`,"move":%d`, n.ID)

	// Another thread's row named with this move's notice.
	if state, reason := postPinned(t, a, pageURL, "u2", gui.ActionUndoThreadMove, "T1", other, move); state != "refused" || reason != "That notice is about another thread, so nothing was undone." {
		t.Errorf("undo naming another thread: %s %q", state, reason)
	}
	// Another workspace.
	if state, reason := postPinned(t, a, pageURL, "u3", gui.ActionUndoThreadMove, "T2", k, move); state != "refused" || reason != "slk has switched to another workspace, so nothing was done." {
		t.Errorf("undo in another workspace: %s %q", state, reason)
	}
	if got := svc.stored(k); !samePin(got, settled) {
		t.Errorf("a refused undo moved the row: %+v", got)
	}
	// The row changed since: a mention brings it back from Settled.
	a.Update(pinReply(k, 1, "UHUMAN", "<@USELF> the van is back"))
	waitPinnedWrites(a)
	changed := svc.stored(k)
	if state, reason := postPinned(t, a, pageURL, "u4", gui.ActionUndoThreadMove, "T1", k, move); state != "refused" || reason == "" {
		t.Errorf("undo of a row that changed since: %s %q; want refused", state, reason)
	}
	if got := svc.stored(k); !samePin(got, changed) {
		t.Errorf("the undo moved a row that changed since: %+v; want %+v", got, changed)
	}
}

// The page names a snooze by its menu item and never by a time: slk
// takes the item's time from its own clock, ignores a time the page
// might send beside it, and refuses an item it does not know.
func TestPinnedActions_ASnoozeIsTimedBySlk(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, pageURL, now := pinnedPageApp(t, svc)
	if state, reason := postPinned(t, a, pageURL, "s1", gui.ActionSnoozeThread, "T1", k, `,"until":"2031-01-01T00:00:00Z"`); state != "refused" || reason == "" {
		t.Errorf("a snooze until a time: %s %q; want refused", state, reason)
	}
	if got := svc.stored(k); !got.SnoozeUntil.IsZero() {
		t.Errorf("a refused snooze stored %v", got.SnoozeUntil)
	}
	if state, reason := postPinned(t, a, pageURL, "s2", gui.ActionSnoozeThread, "T1", k, `,"until":"3h","at":"2031-01-01T00:00:00Z"`); state != "done" {
		t.Fatalf("a snooze for 3 hours: %s %q", state, reason)
	}
	want, _ := pinned.SnoozeUntil(pinned.Snooze3h, *now)
	if got := svc.stored(k).SnoozeUntil; !got.Equal(want) {
		t.Errorf("snoozed until %v; want %v, slk's 3 hours", got, want)
	}
}

// A move from the page shows its notice in the pinned part, with Undo,
// and the Undo that takes it back clears it.
func TestPinnedSidebar_AMoveShowsItsNoticeAndUndoClearsIt(t *testing.T) {
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	a, pageURL, _ := pinnedPageApp(t, svc)
	if state, reason := postPinned(t, a, pageURL, "m1", gui.ActionSettleThread, "T1", k, ``); state != "done" {
		t.Fatalf("settle: %s %q", state, reason)
	}
	html, _ := pinnedHTML(a)
	id := a.threadPage.pinned.notice.ID
	if !regexp.MustCompile(`<div class="pn-notice" role="status" data-id="` + fmt.Sprint(id) + `" data-ring="C1/` + regexp.QuoteMeta(k.Thread) + `"[^>]*>.*<button type="button" class="pn-undo"`).MatchString(html) {
		t.Fatalf("no notice with Undo in the part:\n%s", html)
	}
	if state, reason := postPinned(t, a, pageURL, "m2", gui.ActionUndoThreadMove, "T1", k, fmt.Sprintf(`,"move":%d`, id)); state != "done" {
		t.Fatalf("undo: %s %q", state, reason)
	}
	if html, _ := pinnedHTML(a); strings.Contains(html, "pn-notice") {
		t.Errorf("the notice stays after its Undo:\n%s", html)
	}
}

// ---------- The fixtures of tools/pagetest/pinned.mjs ----------

// fixLoc and fixNow are the fixtures' clock: Wednesday 9 December 2026,
// 10:02 AM.
var (
	fixLoc = time.FixedZone("PST", -8*60*60)
	fixNow = time.Date(2026, 12, 9, 10, 2, 0, 0, fixLoc)
)

func fixAgo(d time.Duration) time.Time { return fixNow.Add(-d) }

// fixThread is a pinned thread in channel ch (kind kind), read again
// since slk started, its newest message ago before fixNow.
func fixThread(n int, ch string, kind pinned.ChannelKind, title string, ago time.Duration, opts ...func(*pinned.Thread)) pinned.Thread {
	id := fmt.Sprintf("C%d", 10+len(ch)%7)
	t := pinned.Thread{
		Pin:   pinned.Pin{Key: pinned.Key{Team: "T1", Channel: id, Thread: fmt.Sprintf("17652%05d.000100", n)}, PinnedAt: fixAgo(72 * time.Hour)},
		Facts: pinned.Facts{Checked: true, Title: title, ChannelName: ch, ChannelKind: kind, NewestAt: fixAgo(ago)},
	}
	for _, o := range opts {
		o(&t)
	}
	return t
}

func fxAgent(s pinned.AgentState) func(*pinned.Thread) {
	return func(t *pinned.Thread) {
		t.Facts.AgentName = "Claude"
		t.Facts.Agent = s
		if s == pinned.AgentWorking {
			t.Facts.AgentSince = fixAgo(3 * time.Minute)
		}
	}
}

func fxAsk(q string, ago time.Duration) func(*pinned.Thread) {
	return func(t *pinned.Thread) {
		fxAgent(pinned.AgentBlocked)(t)
		t.Facts.AgentAsk, t.Facts.AgentAskAt = q, fixAgo(ago)
	}
}

func fxMention(name, text string, ago time.Duration) func(*pinned.Thread) {
	return func(t *pinned.Thread) {
		t.Facts.Mention = &pinned.Mention{Name: name, Text: text, At: fixAgo(ago)}
		t.Facts.Unread = max(t.Facts.Unread, 1)
	}
}

func fxHalt(cause string, ago time.Duration) func(*pinned.Thread) {
	return func(t *pinned.Thread) {
		fxAgent(pinned.AgentIdle)(t)
		t.Session = pinned.Session{State: pinned.StateHalted, Since: fixAgo(ago), HaltCause: cause}
	}
}

func fxUnread(n int) func(*pinned.Thread) { return func(t *pinned.Thread) { t.Facts.Unread = n } }
func fxDone(ago time.Duration) func(*pinned.Thread) {
	return func(t *pinned.Thread) {
		fxAgent(pinned.AgentIdle)(t)
		t.Facts.AgentDoneAt = fixAgo(ago)
	}
}
func fxWoke(ago time.Duration) func(*pinned.Thread) {
	return func(t *pinned.Thread) { t.WokeAt = fixAgo(ago) }
}
func fxSnooze(until time.Time, woken bool) func(*pinned.Thread) {
	return func(t *pinned.Thread) { t.SnoozeUntil, t.UntilWoken = until, woken }
}
func fxSettled(ago time.Duration) func(*pinned.Thread) {
	return func(t *pinned.Thread) { t.SettledAt = fixAgo(ago) }
}
func fxNotChecked(t *pinned.Thread) { t.Facts.Checked = false }

// fixDay is the mock's normal day: three threads that need the user (a
// halted session, Claude's question, a mention), three that came back
// with news, quiet ones, two working, three snoozed and twelve settled,
// one with an unread reply.
func fixDay() []pinned.Thread {
	ts := []pinned.Thread{
		fixThread(1, "kiosk-app", pinned.Public, "Kiosk 4 checkout freezes after a card tap", 40*time.Minute, fxHalt("the Mac went to sleep", 18*time.Hour)),
		fixThread(2, "kiosk-app", pinned.Public, "Receipt printer retries on a paper jam", 10*time.Minute, fxAsk("Should the printer retry twice, or fail at once and say so on the screen?", 10*time.Minute)),
		fixThread(3, "launch-checklist", pinned.Private, "Refund flow for weekend rentals", 25*time.Minute, fxMention("Mei-Lin Castell", "can you look at the refund flow before 3? The deposit step reads wrong.", 25*time.Minute)),
		fixThread(4, "field-ops", pinned.Public, "Spring tune-up booking page", 35*time.Minute, fxUnread(3)),
		fixThread(5, "kiosk-app", pinned.Public, "Inventory sync for helmets", 50*time.Minute, fxDone(50*time.Minute)),
		fixThread(6, "dock-crew", pinned.Public, "Van rota for the Saturday market", 2*time.Hour, fxWoke(20*time.Minute)),
		fixThread(7, "field-ops", pinned.Public, "Bike rack quote from Harbor Loop", 26*time.Hour),
		fixThread(8, "Ines Okafor", pinned.Direct, "Kiosk copy for the new rental tiers", 30*time.Hour),
		fixThread(9, "launch-checklist", pinned.Private, "Staff discount policy draft", 3*24*time.Hour),
		fixThread(10, "dock-crew", pinned.Public, "Dock lights timer", 5*24*time.Hour),
		fixThread(11, "kiosk-app", pinned.Public, "Move rental bookings to the new calendar", 4*time.Minute, fxAgent(pinned.AgentWorking)),
		fixThread(12, "launch-checklist", pinned.Private, "Draft the March newsletter", 9*time.Minute, fxAgent(pinned.AgentWorking)),
		fixThread(13, "field-ops", pinned.Public, "Insurance renewal questions", 2*24*time.Hour, fxSnooze(time.Date(2026, 12, 10, 9, 0, 0, 0, fixLoc), false)),
		fixThread(14, "dock-crew", pinned.Public, "Old card terminal return", 6*24*time.Hour, fxSnooze(time.Time{}, true)),
		fixThread(15, "kiosk-app", pinned.Public, "Supplier call notes", 3*time.Hour, fxSnooze(fixNow.Add(3*time.Hour), false)),
	}
	settled := []string{"Helmet sizes chart", "Winter hours sign", "Chain lube reorder", "Kiosk 2 screen glare", "Gift card balance check", "Repair ticket printer", "Tire pressure poster", "Loyalty stamps", "Saddle returns", "Lock combo reset", "Trailer hitch parts", "Sunday staffing"}
	for i, s := range settled {
		opts := []func(*pinned.Thread){fxSettled(time.Duration(i+1) * 24 * time.Hour)}
		if i == 2 {
			opts = append(opts, fxUnread(1))
		}
		ts = append(ts, fixThread(20+i, []string{"field-ops", "dock-crew", "kiosk-app"}[i%3], pinned.Public, s, time.Duration(i+2)*24*time.Hour, opts...))
	}
	return ts
}

// fixFifty is fifty pinned threads: four that need the user, sixteen in
// the list, five working, five snoozed and twenty settled.
func fixFifty() []pinned.Thread {
	var ts []pinned.Thread
	chans := []string{"kiosk-app", "field-ops", "dock-crew", "launch-checklist"}
	for i := 0; i < 50; i++ {
		ch := chans[i%4]
		title := fmt.Sprintf("Pinned thread %d about the %s", i+1, []string{"kiosk", "dock", "van", "shop floor", "rental desk"}[i%5])
		ago := time.Duration(i+1) * 47 * time.Minute
		var opts []func(*pinned.Thread)
		switch {
		case i < 2:
			opts = append(opts, fxAsk(fmt.Sprintf("Question %d: which of the two layouts should ship first?", i+1), ago))
		case i < 4:
			opts = append(opts, fxMention("Owen Pike", "can you check this before the shop opens?", ago))
		case i < 8:
			opts = append(opts, fxUnread(i-2))
		case i < 25:
		case i < 30:
			opts = append(opts, fxAgent(pinned.AgentWorking))
		case i < 35:
			opts = append(opts, fxSnooze(fixNow.Add(time.Duration(i)*time.Hour), false))
		default:
			opts = append(opts, fxSettled(ago))
		}
		ts = append(ts, fixThread(100+i, ch, pinned.Public, title, ago, opts...))
	}
	return ts
}

// fixSidebar is the pinned part for threads ts, ordered and worded as
// slk does (pinned.Order, pinnedSidebarOf), with the thread of key open
// ("" for none) and notice n.
func fixSidebar(ts []pinned.Thread, open string, n *gui.PinnedNotice, o pinned.Options) gui.PinnedSidebar {
	return fixSidebarHeld(ts, open, nil, n, o)
}

// fixSidebarHeld is fixSidebar with the open thread's row in the slot
// held names, as slk keeps it while the thread is open (pinned.Held).
func fixSidebarHeld(ts []pinned.Thread, open string, held *pinned.Held, n *gui.PinnedNotice, o pinned.Options) gui.PinnedSidebar {
	threads := map[pinned.Key]pinned.Thread{}
	for _, t := range ts {
		threads[t.Key] = t
	}
	v := pinnedSidebarOf(pinned.Order(ts, held, fixNow, o), threads, nil, pinned.Key{}, fixNow, o)
	v.TeamID, v.Workspace, v.SlackCount, v.Open, v.Notice = "T1", "Tidewater Bikes", 4, open, n
	name := "slk"
	for _, t := range ts {
		if gui.PinnedKey(t.Key) == open {
			name = t.Facts.Title
		}
	}
	v.Titles.Thread = pinned.TabTitle(ts, name, fixNow)
	return v
}

// fixHeldQuiet is the slot the quiet thread of the day, at key open,
// had when he opened it: slk keeps its row there while it is open,
// whatever the thread and its session do since.
func fixHeldQuiet(open pinned.Key, o pinned.Options) *pinned.Held {
	day := fixDay()
	day[6].Key = open
	return pinned.HoldAt(pinned.Order(day, nil, fixNow, o), open)
}

// fixNotice is the notice of move m on t, in slk's words.
func fixNotice(id int, m pinned.Move, t pinned.Thread, g pinned.Group) *gui.PinnedNotice {
	what, title := pinned.Notice(m, t, g, fixNow)
	return &gui.PinnedNotice{ID: id, What: what, Title: title, Ring: gui.PinnedKey(t.Key), Undo: true}
}

// pinnedFixtures is every sidebar tools/pagetest/pinned.mjs draws, by
// file name.
func pinnedFixtures() map[string]gui.PinnedSidebar {
	day := fixDay()
	key := func(ts []pinned.Thread, n int) string { return gui.PinnedKey(ts[n].Key) }
	o := pinned.DefaultOptions()
	checking := fixDay()[:12]
	for i := range checking {
		fxNotChecked(&checking[i])
	}
	long := fixDay()[:8]
	long[0].Facts.ChannelName = "customer-experience-and-retail-operations-west-coast"
	long[3].Facts.Title = "The spring tune-up booking page shows last year's prices on the second step, and the deposit line reads as if it were the whole price"
	long[4].Facts.ChannelName, long[4].Facts.ChannelKind = "Mei-Lin Castell, Owen Pike, Rafa Linde, Ines Okafor", pinned.Direct
	parked := []pinned.Thread{day[10], day[12], day[13], day[16], day[17]}
	settledRow := day[20]
	settledRow.SettledAt = fixNow
	listRow := day[6]
	quiet := o
	quiet.QuietBelowWorking = true
	offline := fixSidebar(day, key(day, 1), nil, o)
	offline.Offline = "Reconnecting. Rows show what slk knew at 9:48 AM."
	fx := map[string]gui.PinnedSidebar{
		"day.html":            fixSidebar(day, key(day, 1), nil, o),
		"day-none-open.html":  fixSidebar(day, "", nil, o),
		"day-open-shelf.html": fixSidebar(day, key(day, 13), nil, o),
		"notice-shelf.html":   fixSidebar(day, key(day, 1), fixNotice(7, pinned.MoveSettle, settledRow, pinned.Settled), o),
		"notice-row.html":     fixSidebar(day, key(day, 1), fixNotice(8, pinned.MoveWake, listRow, pinned.List), o),
		"checking.html":       fixSidebar(checking, key(checking, 1), nil, o),
		"offline.html":        offline,
		"first.html":          fixSidebar(nil, "", nil, o),
		"parked.html":         fixSidebar(parked, "", nil, o),
		"long.html":           fixSidebar(long, key(long, 3), nil, o),
		"fifty.html":          fixSidebar(fixFifty(), "", nil, o),
		"quiet-below.html":    fixSidebar(day, key(day, 1), nil, quiet),
	}
	maps.Copy(fx, threadGroupFixtures()) // pinnedthreads_groups_fork_test.go
	return fx
}

// TestPinnedSidebarFixtures holds tools/pagetest/fixture/pinned to what
// slk renders for each sidebar above; write them again with
//
//	tools/go.sh test ./internal/ui -run TestPinnedSidebarFixtures -args -write-fixtures
func TestPinnedSidebarFixtures(t *testing.T) {
	a, _, _ := pageApp(t, nil)
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "pinned")
	if *writeFixtures {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for name, v := range pinnedFixtures() {
		a.threadPage.store.SetPinned(v)
		html, _ := pinnedHTML(a)
		if html == "" {
			t.Fatalf("%s rendered nothing", name)
		}
		path := filepath.Join(dir, name)
		if *writeFixtures {
			if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if got, err := os.ReadFile(path); err != nil || string(got) != html {
			t.Errorf("%s is not what slk renders (err %v); write it again with -write-fixtures", name, err)
		}
	}
}

// The fixtures show what they are for: the day's ranks, the halted chip,
// Checking, the offline line, the empty texts, fifty rows.
func TestPinnedSidebarFixtures_ShowTheirStates(t *testing.T) {
	a, _, _ := pageApp(t, nil)
	fx := pinnedFixtures()
	html := func(name string) string {
		a.threadPage.store.SetPinned(fx[name])
		h, _ := pinnedHTML(a)
		return h
	}
	day := html("day.html")
	for _, want := range []string{`data-rank="needs" data-kind=`, `data-halted`, `data-rank="news"`, `data-rank="quiet"`, `data-rank="shelf"`, `class="pn-chip"`, `aria-current="true"`, `data-shelf="working"`, `data-shelf="snoozed"`, `data-shelf="settled"`, `class="pn-fresh"`, `Show 2 more`, `>4</span>`} {
		if !strings.Contains(day, want) {
			t.Errorf("day.html has no %s", want)
		}
	}
	for name, want := range map[string]string{
		"checking.html":     "Checking",
		"offline.html":      `class="pn-conn"`,
		"first.html":        "Nothing pinned yet",
		"parked.html":       "Nothing in your list needs a look.",
		"notice-shelf.html": `class="pn-undo"`,
		"quiet-below.html":  `<div class="pn-glab">Quiet</div>`,
	} {
		if !strings.Contains(html(name), want) {
			t.Errorf("%s has no %s", name, want)
		}
	}
	if n := strings.Count(html("fifty.html"), `class="pn-row `); n != 50 {
		t.Errorf("fifty.html has %d rows", n)
	}
}

// BenchmarkPinnedSidebarFeed is a feed of the pinned part with fifty
// pinned threads and the page reading: when the order moved (a reply in
// one of them) and when nothing did (a cursor move).
func BenchmarkPinnedSidebarFeed(b *testing.B) {
	for _, moved := range []bool{true, false} {
		b.Run(fmt.Sprintf("moved=%v", moved), func(b *testing.B) {
			svc := newFakePinned()
			for i := 0; i < 50; i++ {
				if i%3 == 0 {
					agentPin(svc, 3000-i*50, fmt.Sprintf("check the dock list %d", i), "Done, the list is updated.")
				} else {
					personPin(svc, 3000-i*50, fmt.Sprintf("kiosk question %d", i))
				}
			}
			a := newTestApp(b, withSize(120, 30), withActiveTeam("T1"))
			calls := installThreadPagePane(b, a)
			openTestThread(a, "looking")
			_, cmd := a.Update(keyPress('W'))
			drainCmds(cmd)
			readThreadPage(b, a, calls.opens[0].url)
			now := pinClock
			a.SetNowFunc(func() time.Time { return now })
			a.channelNames = map[string]string{"C1": "kiosk-app"}
			a.currentUserID = "USELF"
			a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
			a.SetPinnedThreadService(svc)
			pins, _ := svc.Pins("T1")
			runPinned(a, reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Pins: pins, Threads: svc.threads, Version: svc.version}))
			if html, _ := pinnedHTML(a); strings.Count(html, `class="pn-row `) != 50 {
				b.Fatalf("the part does not show fifty rows")
			}
			part := &pinnedPart{}
			a.threadPage.now = now
			part.feed(a)
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				if moved {
					a.pinnedThreads.changed()
				}
				part.feed(a)
			}
		})
	}
}

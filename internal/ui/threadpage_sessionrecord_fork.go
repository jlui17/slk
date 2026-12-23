package ui

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session belongs to its pinned thread (docs/fork.md, "A session
// belongs to its pinned thread"): slk keeps each thread's latest session
// in the cache, a claudesession.Record and the last items its panel
// shows. The record is written as the host says the session started, as
// its state moves (a turn starts or ends, an ask opens or closes, it
// stops) and as an option changes; the items as it comes to rest and at
// most every itemsEvery while a turn runs. After a restart, and when
// another slk on the cache writes one, a record of a session this slk
// does not run shows as a stopped session with those items, and
// Continue (continue-session) resumes it with claude --resume. Nothing
// resumes a session but the reader's press.
//
// Every slk attached to the host writes the record, so each writes only
// what it knows: the slk that started the session the whole row, then
// every slk its state and each option claude took (the host's options
// event, which all get); never the whole row from its own copy, which
// may be older than another's. A record nothing shows is deleted: its
// thread unpinned past Undo, or its state unmoved for 30 days.

// SessionRecordStore keeps each pinned thread's latest session: *cache.DB.
// Each method may block, so slk calls them from commands.
type SessionRecordStore interface {
	SessionRecords(workspaceID string) ([]claudesession.Record, error)
	SessionItems(workspaceID, channelID, threadTS, sessionID string) ([]byte, error)
	SaveSessionRecord(r claudesession.Record) error
	SaveSessionState(workspaceID, channelID, threadTS, sessionID string, state pinned.SessionState, stateAt time.Time, ended string) error
	SaveSessionRecordOption(workspaceID, channelID, threadTS, sessionID string, opt claudesession.Option, value string) error
	PruneSessionRecords(unpinnedBefore, idleBefore time.Time) error
	SaveSessionItems(workspaceID, channelID, threadTS, sessionID string, items []byte, run string, n uint64) error
}

// SetSessionRecordStore installs where the sessions are kept. Without
// one, a session lasts as long as slk runs.
func (a *App) SetSessionRecordStore(s SessionRecordStore) { a.follows.recordStore = s }

const (
	// itemsEvery is how often a session's items are kept while a turn runs.
	itemsEvery = 10 * time.Second
	// recordUnpinnedFor is how long a record outlives its thread's unpin:
	// past Undo, which lasts while the page's notice shows.
	recordUnpinnedFor = time.Hour
	// recordIdleFor is how long a record outlives its last state: Claude
	// Code deletes a session's files after 30 days, so Continue could not
	// resume it.
	recordIdleFor = 30 * 24 * time.Hour
)

// sessionRecords is follows' part of the records.
type sessionRecords struct {
	recordStore SessionRecordStore
	// records is each thread's latest session that started, as kept;
	// launching a start or a continue on its way, kept once the host says
	// it started.
	records, launching map[pinned.Key]claudesession.Record
	// restored marks a session slk shows from the cache and does not run:
	// the cache's next word on it replaces it.
	restored map[pinned.Key]bool
	// itemsAt and itemsGen are when, and at which transcript Gen, each
	// session's items were last kept.
	itemsAt  map[pinned.Key]time.Time
	itemsGen map[pinned.Key]uint64
	// beforeContinue is a continued session as slk showed it before the
	// press, while the continue is on its way: the host's "a session
	// already runs" puts it back for the welcome to take up.
	beforeContinue map[pinned.Key]shownBefore
}

// shownBefore is a stopped session as slk showed it: its transcript, and
// whether it was restored from the cache.
type shownBefore struct {
	t        claudesession.Transcript
	restored bool
}

// setRecord keeps r as k's in m, made on first use.
func setRecord(m *map[pinned.Key]claudesession.Record, k pinned.Key, r claudesession.Record) {
	if *m == nil {
		*m = map[pinned.Key]claudesession.Record{}
	}
	(*m)[k] = r
}

// keepSession writes what changed of k's session to the cache: its
// state and end when they moved, its items when due. One line wherever a
// session of this slk's changes.
func (a *App) keepSession(k pinned.Key) tea.Cmd {
	f := &a.follows
	t, was := f.byKey[k], f.records[k]
	if f.recordStore == nil || t == nil || f.restored[k] || was.SessionID == "" {
		return nil
	}
	if _, on := f.launching[k]; on {
		return nil
	}
	r, now := was, a.now()
	if t.State == pinned.StateStopped {
		r.Ended = stoppedWhy(t.Exit)
	} else {
		r.State, r.StateAt, r.Ended = t.State, t.Since, ""
	}
	var cmds []tea.Cmd
	if r != was {
		f.records[k] = r
		cmds = append(cmds, a.sessionWrite(func(s SessionRecordStore) error {
			return s.SaveSessionState(r.Team, r.Channel, r.Thread, r.SessionID, r.State, r.StateAt, r.Ended)
		}))
	}
	resting := t.State != pinned.StateWorking
	if f.itemsGen[k] != t.Gen && (resting || now.Sub(f.itemsAt[k]) >= itemsEvery) {
		if f.itemsAt == nil {
			f.itemsAt, f.itemsGen = map[pinned.Key]time.Time{}, map[pinned.Key]uint64{}
		}
		f.itemsAt[k], f.itemsGen[k] = now, t.Gen
		items, run, n := slices.Clone(t.Items[max(0, len(t.Items)-sessionPanelItems):]), t.Run, t.Seen
		work := claudesession.WorkState{Tasks: slices.Clone(t.Work.Tasks), Unknown: t.Work.Unknown}
		cmds = append(cmds, a.sessionWrite(func(s SessionRecordStore) error {
			b, err := claudesession.EncodeItems(items, work)
			if err != nil {
				return err
			}
			return s.SaveSessionItems(r.Team, r.Channel, r.Thread, r.SessionID, b, run, n)
		}))
	}
	return tea.Batch(cmds...)
}

// sessionWrite queues a write to the record store on the pins' writer,
// in order with the pins' own writes; the version it moved the pins to
// is this slk's own, whose echo reads nothing. A failure is logged:
// the session runs on, and the next write puts the record right.
func (a *App) sessionWrite(write func(SessionRecordStore) error) tea.Cmd {
	store, svc, w := a.follows.recordStore, a.pinnedThreads.svc, a.pinnedThreads.writes()
	if store == nil {
		return nil
	}
	return w.enqueue(func() tea.Msg {
		if err := write(store); err != nil {
			debuglog.General("claude sessions: write: %v", err)
			return nil
		}
		if svc != nil {
			w.wrote(svc.OwnVersion())
		}
		return nil
	})
}

// sessionStarted keeps the record of k's session as the host says it
// started: the one its start or continue launched, written whole by this
// slk alone, or one slk took up. A started event that names another
// session (sid: another slk's start reached the host first, and the host
// then refuses this one's) is not this slk's launch: its record, which
// may hold Bypass permissions for a session that never ran, is not
// kept.
func (a *App) sessionStarted(k pinned.Key, sid string) tea.Cmd {
	f := &a.follows
	r, ok := f.launching[k]
	t := f.byKey[k]
	if !ok || t == nil || (sid != "" && sid != r.SessionID) {
		return a.keepSession(k)
	}
	delete(f.launching, k)
	delete(f.beforeContinue, k)
	r.State, r.StateAt, r.Ended = t.State, t.Since, ""
	setRecord(&f.records, k, r)
	return tea.Batch(a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionRecord(r) }), a.keepSession(k))
}

// sessionTook keeps the options claude took (an options event's names,
// or a welcome's) in k's record, each that changed: every slk attached
// gets the event and writes the same, so the record says what runs
// whichever slk asked. A name slk does not offer is not kept, and neither
// is Bypass permissions: a record holds it only from the start or the
// continue the reader pressed (threadpage_sessionbypass_fork.go).
func (a *App) sessionTook(k pinned.Key, names map[string]string) tea.Cmd {
	f := &a.follows
	if f.restored[k] {
		return nil
	}
	var cmds []tea.Cmd
	for _, opt := range claudesession.AllOptions {
		if name, ok := names[string(opt)]; ok && opt != claudesession.OptionWhere && name != claudesession.ModeBypass && claudesession.CheckOption(opt, name) == nil {
			cmds = append(cmds, a.keepRecordOption(k, opt, name))
		}
	}
	return tea.Batch(cmds...)
}

// eventNames is the names an options event says claude took: its Names,
// or, from a host older than them, its Options.
func eventNames(e claudesession.Event) map[string]string {
	if e.Names != nil {
		return e.Names
	}
	return e.Options
}

// keepRecordOption sets opt of k's record to name and writes that
// option alone, when it changed.
func (a *App) keepRecordOption(k pinned.Key, opt claudesession.Option, name string) tea.Cmd {
	f := &a.follows
	r, ok := f.records[k]
	if !ok || r.Options.Get(opt) == name {
		return nil
	}
	r.Options = r.Options.With(opt, name)
	f.records[k] = r
	return a.sessionWrite(func(s SessionRecordStore) error {
		return s.SaveSessionRecordOption(r.Team, r.Channel, r.Thread, r.SessionID, opt, name)
	})
}

// readSessionRecords reads the active workspace's records off the update
// loop, after the writes slk queued before it: at the pins' load and at
// every move of their version. It deletes first the records nothing shows
// any more (PruneSessionRecords). The items, and the thread's kept
// choice, are read only for a record slk does not show as it is.
func (a *App) readSessionRecords() tea.Cmd {
	f := &a.follows
	if f.recordStore == nil || a.activeTeamID == "" {
		return nil
	}
	team, store, choices, now, defaults := a.activeTeamID, f.recordStore, f.store, a.now(), f.defaultChoice()
	shown, chosen := map[pinned.Key]claudesession.Record{}, map[pinned.Key]bool{}
	for k, t := range f.byKey {
		if k.Team == team && t != nil {
			shown[k] = f.records[k]
		}
	}
	for k := range f.choice {
		chosen[k] = true
	}
	return a.pinnedThreads.writes().enqueue(func() tea.Msg {
		if err := store.PruneSessionRecords(now.Add(-recordUnpinnedFor), now.Add(-recordIdleFor)); err != nil {
			debuglog.General("claude sessions: prune: %v", err)
		}
		recs, err := store.SessionRecords(team)
		m := sessionRecordsMsg{team: team, recs: recs, err: err, items: map[pinned.Key][]claudesession.Item{}, work: map[pinned.Key]claudesession.WorkState{}, choice: map[pinned.Key]claudesession.Options{}}
		for _, r := range recs {
			k := pinned.Key{Team: r.Team, Channel: r.Channel, Thread: r.Thread}
			if was, ok := shown[k]; ok && was == r {
				continue
			}
			b, err := store.SessionItems(r.Team, r.Channel, r.Thread, r.SessionID)
			if err != nil {
				debuglog.General("claude sessions: items of %s: %v", r.SessionID, err)
			}
			if items, work, err := claudesession.DecodeItems(b); err == nil {
				m.items[k], m.work[k] = items, work
			}
			if !chosen[k] {
				// As this one ran, but for Bypass permissions, which no next
				// session takes over (threadpage_sessionbypass_fork.go).
				if o, err := readChoice(choices, k, withoutBypass(r.Options, defaults)); err == nil {
					m.choice[k] = o
				}
			}
		}
		return m
	})
}

// sessionRecordsMsg is the workspace's records as the cache has them,
// with the items, the work kept with them and the kept choice of those
// slk read them for.
type sessionRecordsMsg struct {
	team   string
	recs   []claudesession.Record
	items  map[pinned.Key][]claudesession.Item
	work   map[pinned.Key]claudesession.WorkState
	choice map[pinned.Key]claudesession.Options
	err    error
}

// sessionRecordsRead shows each record of a session this slk does not
// run as a stopped session: a new one, or one the cache changed. A
// session this slk runs, or ran and still shows, is its own (a stopped
// one takes the record's options, which a row in another slk changes);
// one it shows stopped gives way to a session another slk started after
// it. A stopped session whose record went is no longer shown.
//
// The first read connects to the host, whose welcome then takes up each
// session it still runs (threadpage_sessionhost_fork.go); a later read
// says hello again when the last welcome named a session of this
// workspace slk has not taken up (one of a workspace it switched to).
func (a *App) sessionRecordsRead(m sessionRecordsMsg) tea.Cmd {
	f := &a.follows
	if m.err != nil {
		debuglog.General("claude sessions: read %s: %v", m.team, m.err)
		return nil
	}
	if m.team != a.activeTeamID {
		return nil
	}
	changed := false
	kept := map[pinned.Key]bool{}
	for _, r := range m.recs {
		k := pinned.Key{Team: r.Team, Channel: r.Channel, Thread: r.Thread}
		kept[k] = true
		t, had := f.byKey[k], f.records[k]
		_, launching := f.launching[k]
		switch {
		case launching || f.starting[k]:
			continue
		case t != nil && !f.restored[k] && t.State == pinned.StateStopped && had.SessionID == r.SessionID:
			if had.Options != r.Options {
				had.Options = r.Options
				f.records[k], changed = had, true
			}
			continue
		case t != nil && !f.restored[k] && (t.State != pinned.StateStopped || r.StartedAt.Unix() <= t.StartedAt.Unix()):
			continue
		case t != nil && f.restored[k] && had == r:
			continue
		}
		items := m.items[k]
		if f.byKey == nil {
			f.byKey = map[pinned.Key]*claudesession.Transcript{}
		}
		f.byKey[k] = claudesession.Restored(sessionKey(k), r, items, a.now())
		f.byKey[k].Work = m.work[k] // what it ran as of those items: the host's replay goes on from them
		setRecord(&f.records, k, r)
		if f.restored == nil {
			f.restored = map[pinned.Key]bool{}
		}
		f.restored[k] = true
		// The thread's next session starts with its kept choice, else as
		// this one ran (threadpage_sessionoptions_fork.go).
		if o, ok := m.choice[k]; ok {
			if _, read := f.choice[k]; !read {
				if f.choice == nil {
					f.choice = map[pinned.Key]claudesession.Options{}
				}
				f.choice[k] = o
			}
		}
		changed = true
	}
	for k := range f.restored {
		if k.Team == m.team && !kept[k] {
			delete(f.byKey, k)
			delete(f.records, k)
			delete(f.restored, k)
			changed = true
		}
	}
	if changed {
		a.followChanged()
	}
	if !f.dialed {
		return a.connectOnce()
	}
	if a.welcomedUntaken(m.team) { // threadpage_sessionhost_fork.go
		return a.connectHost()
	}
	return nil
}

// canContinue says k's session stopped and slk can resume it: it
// started, with an id slk made, and nothing launches for it now.
func (f *follows) canContinue(k pinned.Key) bool {
	t, r := f.byKey[k], f.records[k]
	_, launching := f.launching[k]
	return t != nil && t.State == pinned.StateStopped && claudesession.ValidSessionID(r.SessionID) && !launching && !f.starting[k]
}

// continueOptions is what Continue on k's stopped session runs with,
// as its row shows them: the record's options, each one slk no longer
// offers replaced, with a note for each. The permission mode falls to
// the narrowest, Ask first, never a wider one; another option to the
// thread's defaults. The mode is Bypass permissions when the reader chose
// that on its row, which the record holds only once the session started
// in it (threadpage_sessionbypass_fork.go).
func (f *follows) continueOptions(k pinned.Key) (claudesession.Options, []string) {
	opts := f.records[k].Options
	if f.bypassChosen(k) {
		opts.Mode = claudesession.ModeBypass
	}
	var notes []string
	defaults := f.defaultChoice()
	if opts.Fast == "" { // a session from before fast mode was an option
		opts.Fast = defaults.Fast
	}
	for _, opt := range claudesession.AllOptions {
		if opt == claudesession.OptionWhere || claudesession.CheckOption(opt, opts.Get(opt)) == nil {
			continue
		}
		to := defaults.Get(opt)
		if opt == claudesession.OptionMode {
			to = narrowestMode
		}
		opts = opts.With(opt, to)
		notes = append(notes, "slk no longer offers its "+claudesession.OptionNoun[opt]+", so it continues with "+claudesession.LabelOf(opt, to)+".")
	}
	if at := f.atOfferedSpeed(opts); at != opts { // threadpage_sessionfast_fork.go
		opts = at
		notes = append(notes, "Its model has no fast mode now, so it continues at standard speed.")
	}
	return opts, notes
}

// narrowestMode is the permission mode that asks before every change.
const narrowestMode = "default"

// pageContinueSession is Continue on a stopped session: slk asks the
// host to resume it (claude --resume, the id slk made), in its folder or
// worktree, with continueOptions, only if they are still what its panel
// showed as the reader pressed (the part's data-continues: the row's
// options, and Bypass permissions as the card says it). A session
// that stopped in a turn (working, or waiting for an answer) gets
// [claude_code]'s continue_message as its prompt; one that stopped
// between turns waits for the reader's.
func (a *App) pageContinueSession(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	f := &a.follows
	shown := ""
	if s, ok := act.Args.(*gui.SessionStart); ok && s != nil {
		shown = s.Shown
	}
	switch {
	case !a.followHost():
		return nil, refused(followNoHost)
	case !a.followConfigured():
		return nil, refused("Set [claude_code] in config.toml to follow threads.")
	case f.starting[k] || f.running(k):
		return nil, refused("Claude Code already follows this thread, so nothing was continued.")
	case !f.canContinue(k):
		return nil, refused("This thread has no session slk can continue. Start a new one.")
	}
	opts, notes := f.continueOptions(k)
	if shown != opts.String() {
		return nil, refused("The session's options changed as you pressed Continue, so nothing was continued. Look at them, then continue again.")
	}
	r, t, now := f.records[k], f.byKey[k], a.now()
	message := ""
	if r.State == pinned.StateWorking || r.State == pinned.StateAsks {
		message = f.cfg.ContinueMessage
	}
	if f.beforeContinue == nil {
		f.beforeContinue = map[pinned.Key]shownBefore{}
	}
	before := shownBefore{t: *t, restored: f.restored[k]}
	before.t.Items = slices.Clone(t.Items)
	f.beforeContinue[k] = before
	t.Continued(message, now)
	for _, n := range notes {
		t.Noted(n, now)
	}
	// The row names the mode slk asks for until the host's first event
	// does, as at a start (followLinked).
	t.Options.Mode = opts.Mode
	delete(f.restored, k)
	f.bypassSpent(k) // threadpage_sessionbypass_fork.go
	r.Options = opts
	setRecord(&f.launching, k, r)
	a.followChanged()
	host, key, argv, id := f.host, sessionKey(k), slices.Clone(f.cfg.Argv), act.ID
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		// Chrome only where the host finds it, as a start (pageStartSession).
		if chrome, _, err := host.About(ctx); err != nil || !chrome {
			opts.Chrome = "off"
		}
		return sessionReplyMsg{id: id, key: k, op: "continue", err: host.Resume(ctx, key, argv, r.Folder, message, opts, r.Worktree, r.SessionID)}
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// continueFailed ends k's continue the host did not take, in its words:
// the record stays as it was, so Continue can be pressed again. A host
// that says the session already runs (slk showed it stopped while the
// host ran it) gets a hello: slk shows the session as before the press,
// and the welcome takes it up (takenUp).
func (a *App) continueFailed(k pinned.Key, err error) (hello tea.Cmd, takenUp bool) {
	f := &a.follows
	delete(f.launching, k)
	before, had := f.beforeContinue[k]
	delete(f.beforeContinue, k)
	why := "The claude host did not continue it: " + err.Error()
	var refused claudesession.RefusedError
	if errors.As(err, &refused) {
		if had && strings.HasPrefix(refused.Reason, hostAlreadyRuns) {
			if t := f.byKey[k]; t != nil {
				before.t.Gen = t.Gen + 1
			}
			f.byKey[k] = &before.t
			if before.restored {
				f.restored[k] = true
			}
			return a.connectHost(), true
		}
		why = capital(strings.TrimSuffix(refused.Reason, "."))
	}
	if t := f.byKey[k]; t != nil {
		t.Ended(why, a.now())
	}
	return nil, false
}

// hostAlreadyRuns begins the host's refusal of a start or continue for a
// key it runs a session for.
const hostAlreadyRuns = "a session already runs for "

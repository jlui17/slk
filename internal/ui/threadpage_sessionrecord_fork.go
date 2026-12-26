package ui

import (
	"errors"
	"regexp"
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
// does not run shows with those items: stopped, with Continue
// (continue-session, claude --resume), when the reader or Claude Code
// ended it; as it was when nobody did, and it comes back
// (threadpage_sessionlost_fork.go).
//
// The record's key is the id of the thing the session belongs to, never a
// Slack address: nothing here looks a message up by it.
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
	SaveSessionState(r claudesession.Record) error
	SaveSessionContinued(r claudesession.Record) error // threadpage_sessionlost_fork.go
	SaveSessionContinuedIfUndecided(r claudesession.Record) (kept bool, err error)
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

// shownBefore is a session no process ran as slk showed it: its
// transcript, whether it was restored from the cache, whether slk
// continues it by itself (not the reader), and whether the continue
// carries a message the reader typed (pageWakeSession).
type shownBefore struct {
	t        claudesession.Transcript
	restored bool
	bySlk    bool
	typed    bool
}

// setRecord keeps r as k's in m, made on first use.
func setRecord(m *map[pinned.Key]claudesession.Record, k pinned.Key, r claudesession.Record) {
	if *m == nil {
		*m = map[pinned.Key]claudesession.Record{}
	}
	(*m)[k] = r
}

// keepSession writes what changed of k's session to the cache: its
// state, its question and its end when they moved, its items when due.
// One line wherever a session of this slk's changes. A session whose
// process went with nobody ending it keeps the state it had; one the
// reader asked to end is his from the press on
// (threadpage_sessionlost_fork.go).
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
	switch {
	case t.ComesBack():
	case t.State == pinned.StateStopped:
		r.Ended, r.EndedBy, r.Question = stoppedWhy(t.Exit), endedBy(t.Exit), ""
		delete(f.stopAsked, k)
	case f.stopAsked[k]:
		r.State, r.StateAt, r.Ended, r.EndedBy, r.Question = t.State, t.Since, stoppedByReader, claudesession.EndedByReader, ""
	default:
		r.State, r.StateAt, r.Ended, r.EndedBy, r.Question = t.State, t.Since, "", "", t.Session().Question
	}
	var cmds []tea.Cmd
	if r != was {
		f.records[k] = r
		cmds = append(cmds, a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionState(r) }))
	}
	resting := t.State != pinned.StateWorking
	if f.itemsGen[k] != t.Gen && (resting || now.Sub(f.itemsAt[k]) >= itemsEvery) {
		if f.itemsAt == nil {
			f.itemsAt, f.itemsGen = map[pinned.Key]time.Time{}, map[pinned.Key]uint64{}
		}
		f.itemsAt[k], f.itemsGen[k] = now, t.Gen
		items, run, n := slices.Clone(t.Items[max(0, len(t.Items)-sessionPanelItems):]), t.Run, t.Seen
		work, prompts := claudesession.WorkState{Tasks: slices.Clone(t.Work.Tasks), Unknown: t.Work.Unknown}, t.Prompts
		cmds = append(cmds, a.sessionWrite(func(s SessionRecordStore) error {
			b, err := claudesession.EncodeItems(items, work, prompts)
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
	return a.sessionWriteThen(write, func(error) tea.Msg { return nil })
}

// sessionWriteThen is sessionWrite, with then's message once the write
// is done or failed: for a write something waits on.
func (a *App) sessionWriteThen(write func(SessionRecordStore) error, then func(error) tea.Msg) tea.Cmd {
	store, svc, w := a.follows.recordStore, a.pinnedThreads.svc, a.pinnedThreads.writes()
	if store == nil {
		return nil
	}
	return w.enqueue(func() tea.Msg {
		if err := write(store); err != nil {
			debuglog.General("claude sessions: write: %v", err)
			return then(err)
		}
		if svc != nil {
			w.wrote(svc.OwnVersion())
		}
		return then(nil)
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
		return tea.Batch(a.decisionOver(k), a.keepSession(k)) // threadpage_sessionlost_fork.go
	}
	delete(f.launching, k)
	delete(f.beforeContinue, k)
	// It started: nobody ended it, a continue of slk's own is no longer
	// open, and no decision to leave it waiting stands
	// (threadpage_sessionlost_fork.go).
	r.State, r.StateAt, r.Ended, r.EndedBy, r.Question, r.AutoContinueOpen, r.HaltWhy = t.State, t.Since, "", "", t.Session().Question, false, ""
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

// keepOwnRowOption is keepRecordOption for a choice he made on a stopped
// session's own row. The thread's choice, a new session's, must not move
// with it, in this slk, after a restart or in a second slk. Where the
// store keeps no options row for the thread, a slk that starts reads the
// record's options as the thread's choice (readSessionRecords), so the
// write first keeps the thread's choice as it stands (keepStanding), and
// changes the record only once that is kept.
func (a *App) keepOwnRowOption(k pinned.Key, opt claudesession.Option, name string) tea.Cmd {
	f := &a.follows
	r, ok := f.records[k]
	if !ok || r.Options.Get(opt) == name {
		return nil
	}
	r.Options = r.Options.With(opt, name)
	f.records[k] = r
	// The choice as shownChoice reads it. Bypass permissions is never
	// kept (withoutBypass, threadpage_sessionbypass_fork.go).
	choices, stands := f.store, withoutBypass(f.choiceOf(k), f.defaultChoice())
	if stands.Fast == "" {
		stands.Fast = f.defaultChoice().Fast
	}
	chrome := f.keptChrome(k, opt, stands) // threadpage_sessionchrome_fork.go
	return a.sessionWrite(func(s SessionRecordStore) error {
		if err := keepStanding(choices, k, stands, chrome); err != nil {
			return err
		}
		return s.SaveSessionRecordOption(r.Team, r.Channel, r.Thread, r.SessionID, opt, name)
	})
}

// keepStanding writes thread k's choice o as its kept options row when
// the store has none for it; a kept row is left as it is.
func keepStanding(store SessionOptionsStore, k pinned.Key, o claudesession.Options, chrome string) error {
	if store == nil {
		return nil
	}
	if _, _, _, _, _, _, ok, err := store.SessionOptions(k.Team, k.Channel, k.Thread); err != nil || ok {
		return err
	}
	return store.SaveSessionOption(k.Team, k.Channel, k.Thread, string(claudesession.OptionModel), o.Model, o.Effort, o.Mode, o.Where, chrome, o.Fast)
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
		m := sessionRecordsMsg{team: team, recs: recs, err: err, items: map[pinned.Key][]claudesession.Item{}, work: map[pinned.Key]claudesession.WorkState{}, prompts: map[pinned.Key]int{}, choice: map[pinned.Key]claudesession.Options{}}
		for _, r := range recs {
			k := pinned.Key{Team: r.Team, Channel: r.Channel, Thread: r.Thread}
			if was, ok := shown[k]; ok && was == r {
				continue
			}
			b, err := store.SessionItems(r.Team, r.Channel, r.Thread, r.SessionID)
			if err != nil {
				debuglog.General("claude sessions: items of %s: %v", r.SessionID, err)
			}
			if items, work, prompts, err := claudesession.DecodeItems(b); err == nil {
				m.items[k], m.work[k], m.prompts[k] = items, work, prompts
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
// with the items, the work and the count of prompts kept with them and
// the kept choice of those slk read them for.
type sessionRecordsMsg struct {
	team    string
	recs    []claudesession.Record
	items   map[pinned.Key][]claudesession.Item
	work    map[pinned.Key]claudesession.WorkState
	prompts map[pinned.Key]int
	choice  map[pinned.Key]claudesession.Options
	err     error
}

// sessionRecordsRead shows each record of a session this slk does not
// run, a new one or one the cache changed: stopped when it was ended,
// else as it was, to come back (claudesession.Restored). A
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
		// A session this slk lost that the cache now says was ended (in
		// another slk) is shown ended: nothing here brings it back.
		endedElsewhere := t != nil && t.ComesBack() && had.SessionID == r.SessionID && r.Lost() == claudesession.NotLost
		switch {
		case launching || f.starting[k]:
			continue
		case endedElsewhere:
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
		f.byKey[k].Prompts = m.prompts[k]
		setRecord(&f.records, k, r)
		a.restoredLost(k, t) // threadpage_sessionlost_fork.go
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
	// A lost session read only now, after the host's welcome, is decided
	// at the welcome of a new hello.
	return a.helloForLosses() // threadpage_sessionlost_fork.go
}

// canContinue says no process runs k's session and slk can resume it:
// it started, with an id slk made, and nothing launches for it now.
func (f *follows) canContinue(k pinned.Key) bool { return f.continuable(k) && !f.starting[k] }

// continuable is canContinue but for a follow's start that waits for
// Slack's link (starting): the stopped session is as it was until that
// start launches, and the new session's panel stays beside it
// (buildSessionPanel).
func (f *follows) continuable(k pinned.Key) bool {
	t, r := f.byKey[k], f.records[k]
	_, launching := f.launching[k]
	gone := t != nil && t.Exit != nil && t.Exit.Gone
	return t != nil && t.State == pinned.StateStopped && !gone && claudesession.ValidSessionID(r.SessionID) && !launching
}

// continueOptions is what the reader's Continue on k's stopped session,
// or his message to one that comes back, runs with: the record's options
// (recordOptions), and Bypass permissions as the mode when he chose that
// on its row, which the record holds only once the session started in it
// (threadpage_sessionbypass_fork.go). Its row shows them, but for where
// a new session runs and, beside a stopped session, the next new
// session's Chrome (shownChoice): the card says where Continue differs.
func (f *follows) continueOptions(k pinned.Key) (claudesession.Options, []string) {
	opts, notes := f.recordOptions(k)
	if f.bypassForContinue(k) {
		opts.Mode = claudesession.ModeBypass
	}
	return opts, notes
}

// recordOptions is what k's session ran with, as its record says, each
// option slk no longer offers replaced, with a note for each. The
// permission mode falls to the narrowest, Ask first, never a wider one;
// another option to the thread's defaults. It holds nothing the reader
// chose and did not yet use: slk's own continue of a lost turn runs with
// exactly this (resumeSession).
func (f *follows) recordOptions(k pinned.Key) (claudesession.Options, []string) {
	opts := f.records[k].Options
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

// pageContinueSession is Continue on a session no process runs, stopped
// or halted: slk asks the host to resume it (resumeSession,
// threadpage_sessionlost_fork.go) with continueOptions, only if they are
// still what its panel showed as the reader pressed (the part's
// data-continues: the row's options, and Bypass permissions as the
// stopped card says it). A session
// that stopped in a turn (working, or waiting for an answer) gets
// [claude_code]'s continue_message as its prompt, and one lost between
// turns with work in the background slk's own words for that
// (continueMessage); any other that stopped between turns waits for the
// reader's.
func (a *App) pageContinueSession(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	f := &a.follows
	shown := ""
	if s, ok := act.Args.(*gui.SessionStart); ok && s != nil {
		shown = s.Shown
	}
	if why := a.continueRefusal(k, shown); why != "" {
		return nil, refused(why)
	}
	pending := pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
	// A thread listed without a pin is pinned first, and the session is
	// continued once the store took the pin (continuePinned,
	// threadpage_sessionpin_fork.go).
	pin, pinStored, why := a.pinForSession(k)
	switch {
	case why != "":
		return nil, refused(why)
	case pinStored != nil:
		id := act.ID
		f.continuesOncePinned(k) // threadpage_sessionpin_fork.go
		return tea.Batch(pin, func() tea.Msg { return sessionPinStoredMsg{id: id, key: k, stored: pinStored(), shown: shown} }), pending
	}
	return a.resumeSession(k, f.continuePrompt(k), false, act.ID), pending
}

// continueRefusal is why slk will not continue k's session at his
// Continue, "" when it will: slk can resume it (resumeRefusal), it does
// not still wait for the host, and its options are still what its panel
// showed as he pressed (shown).
func (a *App) continueRefusal(k pinned.Key, shown string) string {
	f := &a.follows
	switch why := a.resumeRefusal(k); {
	case why != "":
		return why
	case f.byKey[k].AwaitsHost:
		return "slk is still connecting to the claude host, so nothing was continued. Look, then continue again."
	}
	if opts, _ := f.continueOptions(k); shown != opts.String() {
		return "The session's options changed as you pressed Continue, so nothing was continued. Look at them, then continue again."
	}
	return ""
}

// continuePrompt is what the reader's Continue of k's stopped session
// sends it: the continue message for a lost turn or question and for a
// session lost with work running in the background, and nothing for any
// other, which waits for his prompt.
func (f *follows) continuePrompt(k pinned.Key) string {
	if r := f.records[k]; r.State == pinned.StateWorking || r.State == pinned.StateAsks || f.byKey[k].Lost == claudesession.LostWork {
		return f.continueMessage(k)
	}
	return ""
}

// continueFailed takes back k's continue the host did not take: slk shows
// the session as before it, so it can be continued again, with a line
// that says why (the host's words), and the record stays as it was. A
// continue of slk's own then waits Halted with that reason: slk does not
// try it again. A host that says the session cannot come back (Claude
// Code no longer has it, its worktree is gone) ends it: it reads Stopped
// with those words, and its record says Claude Code ended it. A host that
// says the session already runs (slk showed it stopped while the host ran
// it, or another slk continued it first) gets a hello, and the welcome
// takes it up (takenUp); a message the reader typed with that continue
// reached nobody (unsent).
func (a *App) continueFailed(k pinned.Key, err error) (hello tea.Cmd, takenUp, unsent bool) {
	f := &a.follows
	delete(f.launching, k)
	before, had := f.beforeContinue[k]
	delete(f.beforeContinue, k)
	why := "The claude host did not continue it: " + err.Error()
	var refused claudesession.RefusedError
	alreadyRuns, gone := false, false
	if errors.As(err, &refused) {
		alreadyRuns = strings.HasPrefix(refused.Reason, hostAlreadyRuns)
		gone = strings.HasPrefix(refused.Reason, hostSessionGone) || strings.HasPrefix(refused.Reason, hostWorktreeGone)
		why = "The claude host did not continue it: " + strings.TrimSuffix(refused.Reason, ".")
	}
	t := f.byKey[k]
	if !had {
		if t != nil {
			t.Ended(why, a.now())
		}
		return nil, false, false
	}
	if t != nil {
		before.t.Gen = t.Gen + 1
	}
	f.byKey[k] = &before.t
	if gone {
		// This slk's word on it now: its record is written (keepSession).
		// A session Claude Code no longer has is not offered Continue
		// again (canContinue); a worktree can be put back, so that one is.
		before.t.EndedWith(claudesession.Exit{Reason: capital(strings.TrimSuffix(refused.Reason, ".")),
			Gone: strings.HasPrefix(refused.Reason, hostSessionGone)})
		return nil, false, false
	}
	if before.restored {
		f.restored[k] = true
	}
	if alreadyRuns {
		// It runs, so a continue of slk's own is not open: another slk
		// sent it first, and its message went once.
		if r := f.records[k]; before.bySlk && r.AutoContinueOpen {
			r.AutoContinueOpen = false
			f.records[k] = r
			return tea.Batch(a.sessionWrite(func(s SessionRecordStore) error { return s.SaveSessionContinued(r) }), a.connectHost()), true, false
		}
		return a.connectHost(), true, before.typed
	}
	switch {
	case before.bySlk:
		before.t.HaltedFor(hostDidNotContinue(err))
	default:
		before.t.Failed("Not continued. "+why+".", a.now())
	}
	return nil, false, false
}

// hostSessionsFull matches the host's refusal at its cap of sessions
// ("8 sessions run already; stop one first.", host.py).
var hostSessionsFull = regexp.MustCompile(`^(\d+) sessions run already`)

// hostDidNotContinue is slk's reason when the claude host did not take
// its own continue (err): the host's cap in slk's words, anything else
// with the host's.
func hostDidNotContinue(err error) string {
	var refused claudesession.RefusedError
	if !errors.As(err, &refused) {
		return claudesession.NotContinued("the claude host did not take it: " + err.Error() + ".")
	}
	if m := hostSessionsFull.FindStringSubmatch(refused.Reason); m != nil {
		return claudesession.NotContinued("the claude host already runs " + m[1] + " sessions. Stop one first.")
	}
	return claudesession.NotContinued("the claude host did not take it: " + strings.TrimSuffix(refused.Reason, ".") + ".")
}

// stoppedByReader is slk's sentence for a session the reader ended.
const stoppedByReader = "Stopped by you."

// endedBy is who ended the session e ended: the reader when his stop
// did, else Claude Code (it exited, was killed, or could not start).
func endedBy(e *claudesession.Exit) string {
	switch {
	case e != nil && e.ByStop:
		return claudesession.EndedByReader
	case e != nil && e.Gone:
		return claudesession.EndedGone
	}
	return claudesession.EndedByClaude
}

// hostAlreadyRuns begins the host's refusal of a start or continue for a
// key it runs a session for; hostSessionGone and hostWorktreeGone begin
// its refusals of a continue that no later try can make work (host.py,
// resume_error and Host.start).
const (
	hostAlreadyRuns  = "a session already runs for "
	hostSessionGone  = "Claude Code no longer has this session"
	hostWorktreeGone = "The worktree "
)

package ui

import (
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// fakeRecordStore is the cache's pinned_thread_sessions in memory, shared
// across Apps to stand in for it across a restart; log is every write.
type fakeRecordStore struct {
	mu    sync.Mutex
	recs  map[pinned.Key]claudesession.Record
	items map[pinned.Key][]byte
	log   []string
	// prunes is each PruneSessionRecords's arguments.
	prunes [][2]time.Time
	// failContinued is SaveSessionContinued's error, nil for none.
	failContinued error
}

func newFakeRecords() *fakeRecordStore {
	return &fakeRecordStore{recs: map[pinned.Key]claudesession.Record{}, items: map[pinned.Key][]byte{}}
}

func recordKey(r claudesession.Record) pinned.Key {
	return pinned.Key{Team: r.Team, Channel: r.Channel, Thread: r.Thread}
}

func (s *fakeRecordStore) SessionRecords(team string) ([]claudesession.Record, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []claudesession.Record
	for _, r := range s.recs {
		if r.Team == team {
			out = append(out, r)
		}
	}
	slices.SortFunc(out, func(a, b claudesession.Record) int { return strings.Compare(a.Thread, b.Thread) })
	return out, nil
}

func (s *fakeRecordStore) SessionItems(team, ch, ts, id string) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := pinned.Key{Team: team, Channel: ch, Thread: ts}
	if s.recs[k].SessionID != id {
		return nil, nil
	}
	return s.items[k], nil
}

func (s *fakeRecordStore) SaveSessionRecord(r claudesession.Record) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := recordKey(r)
	if was := s.recs[k]; was.SessionID != r.SessionID {
		delete(s.items, k)
	} else {
		r.ItemsRun, r.ItemsN = was.ItemsRun, was.ItemsN // the cache keeps them with the items
	}
	s.recs[k] = r
	s.log = append(s.log, strings.TrimSpace(fmt.Sprintf("record %s %s", r.State, r.Ended)))
	return nil
}

func (s *fakeRecordStore) SaveSessionState(st claudesession.Record) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := recordKey(st)
	r, ok := s.recs[k]
	if !ok || r.SessionID != st.SessionID {
		return nil
	}
	r.State, r.StateAt, r.Ended, r.EndedBy, r.Question = st.State, st.StateAt, st.Ended, st.EndedBy, st.Question
	s.recs[k] = r
	s.log = append(s.log, strings.TrimSpace(fmt.Sprintf("record %s %s", st.State, st.Ended)))
	return nil
}

// SaveSessionContinued fails with failContinued, for the test of a write
// slk's own continue waits on.
func (s *fakeRecordStore) SaveSessionContinued(c claudesession.Record) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.failContinued != nil {
		return s.failContinued
	}
	k := recordKey(c)
	r, ok := s.recs[k]
	if !ok || r.SessionID != c.SessionID {
		return nil
	}
	r.AutoContinued, r.AutoContinueOpen, r.HaltWhy = c.AutoContinued, c.AutoContinueOpen, c.HaltWhy
	s.recs[k] = r
	s.log = append(s.log, strings.TrimSpace(fmt.Sprintf("continued open=%t %s", c.AutoContinueOpen, c.HaltWhy)))
	return nil
}

// SaveSessionContinuedIfUndecided holds the cache's condition (its own
// test is in internal/cache), and fails as SaveSessionContinued does.
func (s *fakeRecordStore) SaveSessionContinuedIfUndecided(c claudesession.Record) (bool, error) {
	s.mu.Lock()
	r, ok := s.recs[recordKey(c)]
	s.mu.Unlock()
	if s.failContinued != nil {
		return false, s.failContinued
	}
	if !ok || r.SessionID != c.SessionID || r.Ended != "" || r.EndedBy != "" || r.HaltWhy != "" || r.AutoContinueOpen {
		return false, nil
	}
	return true, s.SaveSessionContinued(c)
}

func (s *fakeRecordStore) SaveSessionRecordOption(team, ch, ts, id string, opt claudesession.Option, value string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := pinned.Key{Team: team, Channel: ch, Thread: ts}
	r, ok := s.recs[k]
	if !ok || r.SessionID != id || opt == claudesession.OptionWhere {
		return nil
	}
	r.Options = r.Options.With(opt, value)
	s.recs[k] = r
	s.log = append(s.log, fmt.Sprintf("option %s %s", opt, value))
	return nil
}

// PruneSessionRecords deletes as the cache does those idle since
// idleBefore; the cache's own test holds the unpin rule.
func (s *fakeRecordStore) PruneSessionRecords(unpinnedBefore, idleBefore time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, r := range s.recs {
		if r.StateAt.Before(idleBefore) {
			delete(s.recs, k)
			delete(s.items, k)
		}
	}
	s.prunes = append(s.prunes, [2]time.Time{unpinnedBefore, idleBefore})
	return nil
}

func (s *fakeRecordStore) SaveSessionItems(team, ch, ts, id string, b []byte, run string, n uint64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := pinned.Key{Team: team, Channel: ch, Thread: ts}
	if r := s.recs[k]; r.SessionID == id {
		s.items[k] = b
		r.ItemsRun, r.ItemsN = run, n
		s.recs[k] = r
	}
	items, _, _, _ := claudesession.DecodeItems(b)
	s.log = append(s.log, fmt.Sprintf("items %d", len(items)))
	return nil
}

func (s *fakeRecordStore) writes(kind string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []string
	for _, l := range s.log {
		if strings.HasPrefix(l, kind) {
			out = append(out, l)
		}
	}
	return out
}

// recordApp is followApp's App, configured, with store as its record
// store, the store's records read as at slk's start.
func recordApp(t *testing.T, store *fakeRecordStore) (*App, *followFakes, pinned.Key, string, *time.Time) {
	t.Helper()
	app, fakes, k, pageURL, now := followApp(t, true, true)
	app.SetSessionRecordStore(store)
	runPinned(app, app.readSessionRecords())
	return app, fakes, k, pageURL, now
}

// play delivers the host's events to app and runs what they start.
func play(t *testing.T, app *App, events []claudesession.Event) {
	t.Helper()
	for _, e := range events {
		runPinned(app, reducePinnedOnly(app, ClaudeEventMsg{Event: e}))
	}
	waitPinnedWrites(app)
}

// A session's record is kept as the host says it started, with the id
// slk made, and again at each move of its state, never for a line that
// moves none; its items as it comes to rest.
func TestSessionRecord_KeptAtStartAndAtEachStateNotAtEachLine(t *testing.T) {
	store := newFakeRecords()
	app, fakes, k, pageURL, _ := recordApp(t, store)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	waitPinnedWrites(app)
	if len(store.log) != 0 {
		t.Fatalf("kept before the host said it started: %v", store.log)
	}
	if len(fakes.ids) != 1 || !claudesession.ValidSessionID(fakes.ids[0]) {
		t.Fatalf("the start's id %q", fakes.ids)
	}
	play(t, app, hostEvents(t, "plain", k))
	want := []string{"record working", "record following", "record working", "record following", "record following Stopped by you."}
	if got := store.writes("record"); !slices.Equal(got, want) {
		t.Errorf("record writes\n %q\nwant\n %q", got, want)
	}
	r := store.recs[k]
	if r.SessionID != fakes.ids[0] || r.Folder != "/src/kiosk" || r.Worktree != "" || r.Options.Model != "opus" || r.Options.Mode != "auto" {
		t.Errorf("record %+v", r)
	}
	items, _, _, _ := claudesession.DecodeItems(store.items[k])
	tr := app.followTranscript(k)
	if len(items) != len(tr.Items) || items[len(items)-1].Text != tr.Items[len(tr.Items)-1].Text {
		t.Errorf("kept %d items, the transcript has %d", len(items), len(tr.Items))
	}
	if n := len(store.writes("items")); n == 0 || n > len(want) {
		t.Errorf("%d items writes for %d record writes", n, len(want))
	}
}

// After a restart a session nobody ended shows as it was, with the items
// slk kept, and asks the host for nothing; the welcome that lacks it
// shows it lost where slk last saw it (threadpage_sessionlost_fork_test.go
// has what happens then).
func TestSessionRecord_ARestartShowsTheSessionAsItWas(t *testing.T) {
	store := newFakeRecords()
	app, _, k, pageURL, now := recordApp(t, store)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	events := hostEvents(t, "plain", k)
	play(t, app, events[:3]) // started, then working on its first turn
	*now = now.Add(itemsEvery)
	play(t, app, events[3:4]) // its first words, itemsEvery after the last items kept

	again, fakes, _, _, _ := recordApp(t, store)
	tr := again.followTranscript(k)
	if tr == nil || tr.State != pinned.StateStopped || tr.Lost != claudesession.LostTurn || !tr.AwaitsHost {
		t.Fatalf("restored %+v", tr)
	}
	if got := fakes.calls(); got != "permalink [] host []" {
		t.Errorf("a restart asked %s", got)
	}
	if s := again.followSession(k); s.State != pinned.StateWorking {
		t.Errorf("before the welcome the pinned thread's session reads %s", s.State)
	}
	welcome(again)
	if s := again.followSession(k); s.State != pinned.StateHalted {
		t.Errorf("after the welcome the pinned thread's session reads %s", s.State)
	}
	v := again.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
	if v.Stopped != nil || v.Halted == nil || !v.ComesBack {
		t.Errorf("panel stopped %+v halted %+v", v.Stopped, v.Halted)
	}
	texts := []string{}
	for _, it := range v.Items {
		texts = append(texts, it.Text)
	}
	if got := strings.Join(texts, " | "); !strings.Contains(got, "/follow-slack-thread") || !strings.Contains(got, "Reading the thread first.") || !strings.HasSuffix(got, "slk lost the session here. What it did after this is not shown.") {
		t.Errorf("items %s", got)
	}
	// Its options row shows the thread's next session as this one ran.
	if o, ok := again.follows.choice[k]; !ok || o.Model != "opus" {
		t.Errorf("choice %+v %v", o, ok)
	}
}

// One that had stopped keeps slk's sentence for it; one with no record
// shows nothing.
func TestSessionRecord_AStoppedSessionKeepsItsWords(t *testing.T) {
	store := newFakeRecords()
	app, _, k, pageURL, _ := recordApp(t, store)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	play(t, app, hostEvents(t, "plain", k))
	again, _, _, _, _ := recordApp(t, store)
	if tr := again.followTranscript(k); tr == nil || tr.Exit.Words != "Stopped by you." {
		t.Errorf("%+v", tr)
	}
	empty, _, k2, _, _ := recordApp(t, newFakeRecords())
	if empty.followTranscript(k2) != nil {
		t.Error("a thread with no record has a session")
	}
}

// restoredApp is an App after a restart whose thread's session the
// reader ended while it was in state, with options: it reads Stopped,
// with Continue. lostApp (threadpage_sessionlost_fork_test.go) is one
// nobody ended.
func restoredApp(t *testing.T, state pinned.SessionState, opts claudesession.Options) (*App, *followFakes, *fakeRecordStore, pinned.Key, string) {
	t.Helper()
	store := newFakeRecords()
	k := pinKey(pinnedAgo(300)) // followApp's pinned thread
	store.recs[k] = claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: opts, StartedAt: pinClock.Add(-time.Hour), State: state, StateAt: pinClock.Add(-time.Minute),
		Ended: stoppedByReader, EndedBy: claudesession.EndedByReader}
	app, fakes, _, pageURL, _ := recordApp(t, store)
	return app, fakes, store, k, pageURL
}

var ranWith = claudesession.Options{Model: "sonnet", Effort: "high", Mode: "plan", Where: "folder", Chrome: "on"}

// Continue resumes the session the record names, with its options again
// and in its folder. Stopped in a turn, it sends continue_message; stopped
// between turns, nothing, and the session waits for the reader.
func TestContinueSession_ResumesWithTheRecordsIDAndOptions(t *testing.T) {
	for _, c := range []struct {
		state   pinned.SessionState
		message string
		after   pinned.SessionState
		last    string
	}{
		{pinned.StateWorking, "Continue.", pinned.StateWorking, "Continue."},
		{pinned.StateAsks, "Continue.", pinned.StateWorking, "Continue."},
		{pinned.StateFollowing, "", pinned.StateFollowing, "Continued. It waits for your prompt."},
	} {
		app, fakes, store, k, pageURL := restoredApp(t, c.state, ranWith)
		id := store.recs[k].SessionID
		if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k); got != "done " {
			t.Fatalf("%s: continue %q", c.state, got)
		}
		// The host found no Chrome on this Mac: Chrome goes off, as for a start.
		want := fmt.Sprintf(`permalink [] host [resume %s %s ["claude" "--name" "kiosk"] /src/kiosk %q sonnet/high/plan/off ""]`, sessionKey(k), id, c.message)
		if got := fakes.calls(); got != want {
			t.Errorf("%s:\n got %s\nwant %s", c.state, got, want)
		}
		tr := app.followTranscript(k)
		if tr.State != c.after || tr.Items[len(tr.Items)-1].Text != c.last {
			t.Errorf("%s: %s %q", c.state, tr.State, tr.Items[len(tr.Items)-1].Text)
		}
		// The host says it started: the record is the running session's.
		play(t, app, []claudesession.Event{{Key: sessionKey(k), Started: &claudesession.Started{Folder: "/src/kiosk"}}})
		if r := store.recs[k]; r.SessionID != id || r.Ended != "" || r.State != c.after {
			t.Errorf("%s: record %+v", c.state, r)
		}
	}
}

// Continue is refused on a session that runs and on a thread with no
// session to continue, and asks the host for nothing.
func TestContinueSession_Refusals(t *testing.T) {
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith)
	followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c2", k); got != "refused Claude Code already follows this thread, so nothing was continued." {
		t.Errorf("a second continue: %q", got)
	}
	other, ofakes, k2, opage, _ := recordApp(t, newFakeRecords())
	if got := followAct(t, other, opage, gui.ActionContinueSession, "c1", k2); got != "refused This thread has no session slk can continue. Start a new one." {
		t.Errorf("no record: %q", got)
	}
	if strings.Count(fakes.calls(), "resume") != 1 || ofakes.calls() != "permalink [] host []" {
		t.Errorf("%s / %s", fakes.calls(), ofakes.calls())
	}
}

// A new session started beside a stopped one runs with the options its
// row showed, the stopped session's, where the thread has kept others:
// the options are taken at the press, and are the same when Slack's link
// comes back.
func TestStartSession_BesideAStoppedOneRunsWithWhatItsRowShowed(t *testing.T) {
	options, records := newFakeOptions(), newFakeRecords()
	k := pinKey(pinnedAgo(300)) // followApp's pinned thread
	options.rows[k.Team+"/"+k.Channel+"/"+k.Thread] = claudesession.Options{Model: "opus", Effort: "low", Mode: "plan", Where: "folder", Chrome: "off", Fast: "off"}
	records.recs[k] = claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: claudesession.NewSessionID(),
		Folder: "/src/kiosk", Options: ranWith, StartedAt: pinClock.Add(-time.Hour), State: pinned.StateFollowing, StateAt: pinClock.Add(-time.Minute)}
	app, fakes, _, pageURL := bypassApp(t, options, records)
	if got, kept := panelOf(app, k).Choice, app.follows.choiceOf(k); got != "sonnet/high/plan/folder/on" || kept.Model != "opus" {
		t.Fatalf("the row shows %q, the thread's own choice %+v", got, kept)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("the new session: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "start ") || !strings.HasSuffix(calls[0], " sonnet/high/plan") {
		t.Errorf("the new session: %v", calls)
	}
}

// A host that will not continue it says why on the card, and Continue
// stays offered; the record keeps what the session was doing.
func TestContinueSession_TheHostsRefusalShowsOnTheCard(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: "Claude Code no longer has this session (its file is gone, perhaps past its 30 days), so it cannot continue"}
	followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
	waitPinnedWrites(app)
	v := app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
	// Claude Code no longer has it: no Continue is offered again, only a
	// new session (the fixture resume-refused shows its transcript stays).
	// The card says what it means for him, and the host's reason under
	// it; the record keeps the host's words.
	const why = "Claude Code no longer has this session (its file is gone, perhaps past its 30 days), so it cannot continue."
	gone := func(s *gui.SessionStopped) bool {
		return s != nil && s.Why == "Claude Code no longer has this session, so it cannot continue." && s.More == "Its file is gone, perhaps past its 30 days." && !s.Continue
	}
	if !gone(v.Stopped) {
		t.Errorf("%+v", v.Stopped)
	}
	if r := store.recs[k]; r.State != pinned.StateWorking || r.Ended != why || r.EndedBy != claudesession.EndedGone {
		t.Errorf("record %+v", r)
	}
	calls := len(fakes.host)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c2", k); got != "refused This thread has no session slk can continue. Start a new one." || len(fakes.host) != calls {
		t.Errorf("a second continue: %q, host calls %q", got, fakes.host[calls:])
	}
	// And after a restart of slk.
	again, f, _, _, _ := recordApp(t, store)
	welcome(again)
	if v := panelOf(again, k); !gone(v.Stopped) {
		t.Errorf("after a restart: %+v", v.Stopped)
	}
	if got := f.calls(); got != noHostCalls {
		t.Errorf("the restarted slk asked %s", got)
	}
}

// A worktree that is gone can be put back, so that refusal keeps Continue.
func TestContinueSession_AWorktreeThatIsGoneKeepsContinue(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith)
	fakes.fail["resume"] = claudesession.RefusedError{Reason: "The worktree slack-1 is gone, so it was not continued"}
	followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
	waitPinnedWrites(app)
	if v := panelOf(app, k); v.Stopped == nil || v.Stopped.Why != "The worktree slack-1 is gone, so it was not continued." || !v.Stopped.Continue {
		t.Errorf("%+v", v.Stopped)
	}
	if r := store.recs[k]; r.EndedBy != claudesession.EndedByClaude {
		t.Errorf("record ended by %q", r.EndedBy)
	}
}

// An option slk no longer offers continues with the default, and the
// transcript says so.
func TestContinueSession_AnOptionNoLongerOfferedTakesTheDefault(t *testing.T) {
	gone := ranWith
	gone.Model = "gpt-9"
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateFollowing, gone)
	followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k)
	if got := fakes.calls(); !strings.Contains(got, " opus/high/plan/off ") {
		t.Errorf("%s", got)
	}
	tr := app.followTranscript(k)
	if got := tr.Items[len(tr.Items)-1].Text; got != "slk no longer offers its model, so it continues with Opus." {
		t.Errorf("%q", got)
	}
}

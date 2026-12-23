package cache

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// pinOf is k's pin among pins.
func pinOf(t *testing.T, pins []pinned.Pin, k pinned.Key) pinned.Pin {
	t.Helper()
	for _, p := range pins {
		if p.Key == k {
			return p
		}
	}
	t.Fatalf("no pin %+v among %+v", k, pins)
	return pinned.Pin{}
}

// A thread with no Slack thread is made, loaded, settled, snoozed,
// titled, grouped, given a session and removed through the functions a
// pinned Slack thread goes through, each change moving the version once;
// its rows sit under its own workspace value, and the pinned Slack
// thread beside it is untouched.
func TestNoSlackThread_KeptAsAPinnedSlackThreadIs(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	slack := pinned.Key{Team: "T1", Channel: "C1", Thread: "1765300000.000100"}
	k := pinned.Key{Team: "T1", Thread: "t-k3m9x2p7q1bz"}
	made := time.Unix(1_765_300_000, 0)
	v := pinnedVersion(t, db)
	moved := func(what string, want int64) {
		t.Helper()
		if got := pinnedVersion(t, db) - v; got != want {
			t.Errorf("%s moved the version %d, want %d", what, got, want)
		}
		v = pinnedVersion(t, db)
	}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}

	// Made.
	slackPin := pinned.Pin{Key: slack, PinnedAt: made}
	must(db.SavePinnedThread(slackPin))
	pin := pinned.Pin{Key: k, PinnedAt: made.Add(time.Minute), FirstPrompt: "Tidy the kiosk app's build"}
	must(db.SavePinnedThread(pin))
	moved("making the two", 2)
	must(db.SavePinnedThread(pin))
	moved("saving it as stored", 0)
	if got := rowsWhere(t, db.conn, "agent_thread_marks", `thread_ts = ?`, k.Thread); len(got) != 1 ||
		!strings.Contains(got[0], "workspace_id=t3:T1 channel_id= thread_ts=t-k3m9x2p7q1bz ") {
		t.Fatalf("its row is %q; want one under t3:T1 with no channel", got)
	}

	// Loaded, by its workspace alone.
	pins := pinnedList(t, db, "T1")
	if len(pins) != 2 {
		t.Fatalf("T1 lists %+v; want both threads", pins)
	}
	if got := pinOf(t, pins, k); got != pin {
		t.Errorf("it loads as %+v, want %+v", got, pin)
	}
	for _, other := range []string{"T2", "T10", "t3:T1", ""} {
		if got := pinnedList(t, db, other); len(got) != 0 {
			t.Errorf("workspace %q lists %+v", other, got)
		}
	}

	// Settled, then snoozed: a move writes every column of its row.
	pin.SettledAt = made.Add(time.Hour)
	must(db.SavePinnedThread(pin))
	moved("settling it", 1)
	pin.SettledAt, pin.SnoozeUntil, pin.UntilWoken = time.Time{}, made.Add(3*time.Hour), true
	must(db.SavePinnedThread(pin))
	moved("snoozing it", 1)
	// A move never changes its first prompt: no later save carries another.
	other := pin
	other.FirstPrompt = "Another prompt"
	must(db.SavePinnedThread(other))
	moved("a save with another first prompt", 0)
	if got := pinOf(t, pinnedList(t, db, "T1"), k); got != pin {
		t.Errorf("after the moves it loads as %+v, want %+v", got, pin)
	}

	// Titled: the model's once claimed, then his.
	if won, err := db.ClaimPinnedThreadTitle(k, made, time.Hour, 24*time.Hour); err != nil || !won {
		t.Fatalf("the title's claim: %v %v", won, err)
	}
	if won, _ := db.ClaimPinnedThreadTitle(k, made, time.Hour, 24*time.Hour); won {
		t.Error("a second slk won the title's claim")
	}
	must(db.NotePinnedThreadTitleFailed(k))
	var failures int
	must(db.conn.QueryRow(`SELECT title_failures FROM agent_thread_marks WHERE workspace_id = 't3:T1' AND thread_ts = ?`, k.Thread).Scan(&failures))
	if failures != 1 {
		t.Errorf("the failed title request is counted %d times on the thread's row, want 1", failures)
	}
	if changed, err := db.SavePinnedThreadAutoTitle(k, "Kiosk build tidy", false); err != nil || !changed {
		t.Fatalf("the model's title: %v %v", changed, err)
	}
	must(db.SavePinnedThreadTypedTitle(k, "Build tidy"))
	moved("the two titles", 2)
	pin.AutoTitle, pin.TypedTitle = "Kiosk build tidy", "Build tidy"
	if got := pinOf(t, pinnedList(t, db, "T1"), k); got != pin {
		t.Errorf("titled, it loads as %+v, want %+v", got, pin)
	}
	if got := pinOf(t, pinnedList(t, db, "T1"), slack); got != slackPin {
		t.Errorf("the pinned Slack thread reads %+v, want %+v", got, slackPin)
	}

	// Grouped: alone in a group, which is listed; with the Slack thread;
	// and out again.
	group, err := db.NewPinnedThreadGroup(k, "Kiosk", made)
	must(err)
	moved("a new group", 1)
	if groups, err := db.PinnedThreadGroups("T1"); err != nil || len(groups) != 1 || groups[0].ID != group {
		t.Fatalf("the groups are %+v %v; want Kiosk, though only it is in Kiosk", groups, err)
	}
	must(db.PlacePinnedThread(slack, group, time.Time{}))
	must(db.PlacePinnedThread(slack, 0, time.Time{}))
	if groups, _ := db.PinnedThreadGroups("T1"); len(groups) != 1 {
		t.Errorf("the group went when the Slack thread left it, with the other thread still in it: %+v", groups)
	}
	if again, err := db.NewPinnedThreadGroup(slack, "kiosk", made); err != nil || again != group {
		t.Errorf("a group of that name: %d %v; want the one it is in, %d", again, err, group)
	}
	must(db.EditPinnedThreadGroup(pinned.ThreadGroup{Team: "T1", ID: group, Name: "Kiosk app"}))
	if got := pinOf(t, pinnedList(t, db, "T1"), k); got.ThreadGroup != group {
		t.Errorf("its group is %d, want %d", got.ThreadGroup, group)
	}
	must(db.UngroupPinnedThreads("T1", group))
	for _, p := range pinnedList(t, db, "T1") {
		if p.ThreadGroup != 0 {
			t.Errorf("after Ungroup %+v is still in group %d", p.Key, p.ThreadGroup)
		}
	}
	// Placed by hand (pinnedthreadplace_fork.go), and back to its activity.
	place := made.Add(time.Nanosecond)
	must(db.PlacePinnedThread(k, 0, place))
	if got := pinOf(t, pinnedList(t, db, "T1"), k).PlaceAt; !got.Equal(place) {
		t.Errorf("placed at %v, it loads with the place %v", place, got)
	}
	must(db.PlacePinnedThread(k, 0, time.Time{}))
	solo, err := db.NewPinnedThreadGroup(k, "Solo", made)
	must(err)
	must(db.PlacePinnedThread(k, 0, time.Time{}))
	if groups, _ := db.PinnedThreadGroups("T1"); len(groups) != 0 {
		t.Errorf("an empty group is listed: %+v", groups)
	}
	// The write that emptied the group keeps its row for that move's Undo
	// (PlacePinnedThread); the next group write deletes it.
	must(db.PlacePinnedThread(k, solo, time.Time{}))
	must(db.PlacePinnedThread(k, 0, time.Time{}))
	must(db.PlacePinnedThread(slack, 0, time.Time{}))
	if err := db.PlacePinnedThread(k, solo, time.Time{}); err == nil {
		t.Error("it joined a group that is gone")
	}
	v = pinnedVersion(t, db)

	// Its session's options, record and items.
	must(db.SaveSessionOption(k.Team, k.Channel, k.Thread, "model", "opus", "high", "plan", "worktree", "on", ""))
	if model, effort, mode, where, chrome, _, ok, err := db.SessionOptions(k.Team, k.Channel, k.Thread); err != nil || !ok ||
		model != "opus" || effort != "high" || mode != "plan" || where != "worktree" || chrome != "on" {
		t.Errorf("its options read %q %q %q %q %q %v %v", model, effort, mode, where, chrome, ok, err)
	}
	rec := claudesession.Record{Team: "T1", Thread: k.Thread, SessionID: claudesession.NewSessionID(), Folder: "/src/kiosk",
		Options: claudesession.DefaultOptions, StartedAt: made, State: pinned.StateWorking, StateAt: made}
	must(db.SaveSessionRecord(rec))
	must(db.SaveSessionState(claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: rec.SessionID, State: pinned.StateAsks, StateAt: made.Add(time.Minute)}))
	must(db.SaveSessionRecordOption(k.Team, k.Channel, k.Thread, rec.SessionID, claudesession.OptionModel, "sonnet"))
	moved("its options, its session's record, state and option", 4)
	// What slk decided about its lost turn: a continue of its own while
	// the row is undecided, then that it started.
	rec.AutoContinued[claudesession.AutoContinueCap-1], rec.AutoContinueOpen = made.Add(2*time.Minute).Unix(), true
	if kept, err := db.SaveSessionContinuedIfUndecided(rec); err != nil || !kept {
		t.Errorf("slk's own continue of it: kept %v, %v", kept, err)
	}
	rec.AutoContinueOpen = false
	must(db.SaveSessionContinued(rec))
	moved("slk's continue of it, and that it started", 2)
	must(db.SaveSessionItems(k.Team, k.Channel, k.Thread, rec.SessionID, []byte(`{"v":1}`), "a1b2c3d4", 12))
	moved("its session's items", 0)
	rec.State, rec.StateAt, rec.Options.Model, rec.ItemsRun, rec.ItemsN = pinned.StateAsks, made.Add(time.Minute), "sonnet", "a1b2c3d4", 12
	if recs, err := db.SessionRecords("T1"); err != nil || len(recs) != 1 || recs[0] != rec {
		t.Errorf("its session reads %+v %v; want %+v", recs, err, rec)
	}
	if items, err := db.SessionItems(k.Team, k.Channel, k.Thread, rec.SessionID); err != nil || string(items) != `{"v":1}` {
		t.Errorf("its session's items read %q %v", items, err)
	}
	for _, table := range threadTables {
		if got := rowsWhere(t, db.conn, table, `channel_id = '' AND workspace_id <> 't3:T1'`); len(got) != 0 {
			t.Errorf("%s holds a row with no channel under another workspace value: %q", table, got)
		}
	}

	// Removed: its row goes, with its titles and its group, and its
	// session's record notes when, as an unpinned Slack thread's does.
	must(db.UnpinThread(k.Team, k.Channel, k.Thread))
	moved("removing it", 1)
	must(db.UnpinThread(k.Team, k.Channel, k.Thread))
	moved("removing it again", 0)
	if pins := pinnedList(t, db, "T1"); len(pins) != 1 || pins[0].Key != slack {
		t.Errorf("after removing it T1 lists %+v; want the pinned Slack thread", pins)
	}
	var unpinned int64
	must(db.conn.QueryRow(`SELECT unpinned_at FROM pinned_thread_sessions WHERE workspace_id = 't3:T1' AND thread_ts = ?`, k.Thread).Scan(&unpinned))
	if unpinned == 0 {
		t.Error("its session's record does not note when it was removed")
	}
	must(db.PruneSessionRecords(time.Now().Add(time.Minute), time.Now().Add(-30*24*time.Hour)))
	if recs, _ := db.SessionRecords("T1"); len(recs) != 0 {
		t.Errorf("past the Undo of its removal its session's record stays: %+v", recs)
	}
	// Made again by Undo, it has its first prompt and titles.
	must(db.SavePinnedThread(pin))
	back := pinOf(t, pinnedList(t, db, "T1"), k)
	if back.FirstPrompt != pin.FirstPrompt || back.TypedTitle != pin.TypedTitle || back.AutoTitle != pin.AutoTitle {
		t.Errorf("brought back, it reads %+v, want the prompt and titles of %+v", back, pin)
	}
}

// A key no thread has is refused: a thread with no channel must carry
// an id slk made, so a Slack thread that lost its channel is never
// stored as a thread with none.
func TestSavePinnedThread_RefusesAKeyNoThreadHas(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, k := range []pinned.Key{
		{Team: "T1", Thread: "1765300000.000100"},
		{Team: "T1", Thread: "t-short"},
		{Team: "T1", Channel: "C1"},
		{Channel: "C1", Thread: "1765300000.000100"},
		{Thread: "t-k3m9x2p7q1bz"},
		{},
	} {
		if err := db.SavePinnedThread(pinned.Pin{Key: k, PinnedAt: time.Unix(1_765_300_000, 0)}); err == nil {
			t.Errorf("saved %+v", k)
		}
	}
	if got := rowsWhere(t, db.conn, "agent_thread_marks", `1`); len(got) != 0 {
		t.Errorf("rows were written: %q", got)
	}
}

// A row whose channel does not fit the workspace value it is under is no
// thread: one with no channel under Slack's id (which only an older
// binary told such a key could write), and one with a channel under the
// other.
func TestPinnedThreads_ARowThatFitsNeitherKindIsNoThread(t *testing.T) {
	db, err := New(filepath.Join(t.TempDir(), "cache.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.conn.Exec(`
		INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at, pinned_at) VALUES
			('T1', '', 't-k3m9x2p7q1bz', 1765300000, 1765300000),
			('t3:T1', 'C1', '1765300000.000100', 1765300000, 1765300000);
		INSERT INTO pinned_thread_sessions (workspace_id, channel_id, thread_ts, session_id, folder, worktree, model, effort,
			permission_mode, chrome, started_at, state, state_at, ended_why) VALUES
			('T1', '', 't-k3m9x2p7q1bz', 's1', '/src', '', '', '', '', '', 1765300000, 'working', 1765300000, ''),
			('t3:T1', 'C1', '1765300000.000100', 's2', '/src', '', '', '', '', '', 1765300000, 'working', 1765300000, '');`); err != nil {
		t.Fatal(err)
	}
	if pins := pinnedList(t, db, "T1"); len(pins) != 0 {
		t.Errorf("T1 lists %+v", pins)
	}
	if recs, err := db.SessionRecords("T1"); err != nil || len(recs) != 0 {
		t.Errorf("T1's sessions are %+v %v", recs, err)
	}
	// Nor does it lend its title to the Slack thread of the same channel
	// and root.
	if _, err := db.conn.Exec(`UPDATE agent_thread_marks SET typed_title = 'not this thread''s' WHERE workspace_id = 't3:T1'`); err != nil {
		t.Fatal(err)
	}
	slack := pinned.Key{Team: "T1", Channel: "C1", Thread: "1765300000.000100"}
	if err := db.SavePinnedThread(pinned.Pin{Key: slack, PinnedAt: time.Unix(1_765_300_000, 0)}); err != nil {
		t.Fatal(err)
	}
	if pins := pinnedList(t, db, "T1"); len(pins) != 1 || pins[0].Key != slack || pins[0].TypedTitle != "" {
		t.Errorf("T1 lists %+v; want the Slack thread with no title", pins)
	}
}

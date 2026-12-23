package cache

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// An older slk on the same cache (docs/fork.md, "A thread with no Slack
// thread"): the owner's panes and app run older builds for hours or days
// beside a newer one. olderDB is such a slk's handle on the cache file,
// with main's store functions as they were at b1fd950b
// (olderslk_b1fd950b_fork_test.go). These tests run them against what the
// newer binary wrote.
type olderDB struct{ conn *sql.DB }

// addColumn and runOnce are db_fork.go's at b1fd950b.
func (db *olderDB) addColumn(stmt string) error {
	_, err := db.conn.Exec(stmt)
	if err != nil && strings.Contains(err.Error(), "duplicate column name") {
		return nil
	}
	return err
}

func (db *olderDB) runOnce(name, stmt string) error {
	var applied int
	if err := db.conn.QueryRow(`SELECT COUNT(*) FROM fork_migrations WHERE name = ?`, name).Scan(&applied); err != nil {
		return err
	}
	if applied > 0 {
		return nil
	}
	if _, err := db.conn.Exec(stmt); err != nil {
		return err
	}
	_, err := db.conn.Exec(`INSERT OR IGNORE INTO fork_migrations (name, applied_at) VALUES (?, ?)`, name, time.Now().Unix())
	return err
}

// openOlder opens the cache file as an older slk does: it runs the
// older binary's migrations of the four tables, as its start does.
func openOlder(t *testing.T, dsn string) *olderDB {
	t.Helper()
	conn, err := sql.Open("sqlite", appendPragmas(dsn))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	db := &olderDB{conn: conn}
	db.start(t)
	return db
}

// start is the older slk's migrations of the four tables, which every
// start of it runs.
func (db *olderDB) start(t *testing.T) {
	t.Helper()
	for name, migrate := range map[string]func() error{
		"pinned threads": db.migratePinnedThreads, "session options": db.migrateSessionOptions, "sessions": db.migrateClaudeSessions,
	} {
		if err := migrate(); err != nil {
			t.Fatalf("the older slk's migration of %s: %v", name, err)
		}
	}
}

// threadTables is the three tables keyed by thread.
var threadTables = []string{"agent_thread_marks", "pinned_thread_sessions", "pinned_thread_session_options"}

// rowsWhere is every row of table that where takes, each as its columns
// and values in the table's order, sorted.
func rowsWhere(t *testing.T, conn *sql.DB, table, where string, args ...any) []string {
	t.Helper()
	rows, err := conn.Query(`SELECT * FROM `+table+` WHERE `+where, args...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	cols, err := rows.Columns()
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for rows.Next() {
		vals := make([]any, len(cols))
		ptrs := make([]any, len(cols))
		for i := range vals {
			ptrs[i] = &vals[i]
		}
		if err := rows.Scan(ptrs...); err != nil {
			t.Fatal(err)
		}
		var b strings.Builder
		b.WriteString(table)
		for i, c := range cols {
			if raw, ok := vals[i].([]byte); ok {
				vals[i] = string(raw)
			}
			fmt.Fprintf(&b, " %s=%v", c, vals[i])
		}
		out = append(out, b.String())
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	slices.Sort(out)
	return out
}

// noSlackRows is every row the cache keeps of threads with no Slack
// thread, in the three tables keyed by thread.
func noSlackRows(t *testing.T, conn *sql.DB) []string {
	t.Helper()
	var out []string
	for _, table := range threadTables {
		out = append(out, rowsWhere(t, conn, table, `workspace_id LIKE 't3:%'`)...)
	}
	return out
}

var (
	olderSlackKey = pinned.Key{Team: "T1", Channel: "C1", Thread: "1765300000.000100"}
	olderNoSlack  = pinned.Key{Team: "T1", Thread: "t-k3m9x2p7q1bz"}
	olderMade     = time.Unix(1_765_300_000, 0)
)

// sharedCache is a cache the newer binary wrote: a pinned Slack thread
// and a thread with no Slack thread, each with a title, a session's
// record and items and its options, both in the group "Kiosk"; and the
// same file as an older slk opens it.
func sharedCache(t *testing.T) (newer *DB, older *olderDB, group int64) {
	t.Helper()
	dsn := filepath.Join(t.TempDir(), "cache.db")
	newer, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { newer.Close() })
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, p := range []pinned.Pin{
		{Key: olderSlackKey, PinnedAt: olderMade},
		{Key: olderNoSlack, PinnedAt: olderMade.Add(time.Minute), FirstPrompt: "Tidy the kiosk app's build"},
	} {
		must(newer.SavePinnedThread(p))
		must(newer.SavePinnedThreadTypedTitle(p.Key, "Typed for "+p.Thread))
		must(newer.SaveSessionRecord(claudesession.Record{Team: p.Team, Channel: p.Channel, Thread: p.Thread, SessionID: "session-of-" + p.Thread,
			Folder: "/src/kiosk", Options: claudesession.DefaultOptions, StartedAt: olderMade, State: pinned.StateWorking, StateAt: time.Now()}))
		must(newer.SaveSessionItems(p.Team, p.Channel, p.Thread, "session-of-"+p.Thread, []byte(`{"v":1,"items":[]}`), "a1b2c3d4", 7))
		must(newer.SaveSessionOption(p.Team, p.Channel, p.Thread, "model", "opus", "high", "plan", "folder", "", ""))
	}
	group, err = newer.NewPinnedThreadGroup(olderNoSlack, "Kiosk", olderMade)
	must(err)
	must(newer.PlacePinnedThread(olderSlackKey, group, time.Time{}))
	return newer, openOlder(t, dsn), group
}

// An older slk lists no thread with no Slack thread, its session or its
// options, and reads none of them by key: its lists name Slack's
// workspace id, and such a thread's rows are under another.
func TestOlderSlk_NeverSeesAThreadWithNoSlackThread(t *testing.T) {
	newer, older, group := sharedCache(t)

	pins, err := older.PinnedThreads("T1")
	if err != nil || len(pins) != 1 || pins[0].Key != olderSlackKey {
		t.Fatalf("the older slk lists %+v %v; want only the pinned Slack thread", pins, err)
	}
	recs, err := older.SessionRecords("T1")
	if err != nil || len(recs) != 1 || recs[0].Channel != "C1" {
		t.Fatalf("the older slk reads the sessions %+v %v; want only the Slack thread's", recs, err)
	}
	if groups, err := older.PinnedThreadGroups("T1"); err != nil || len(groups) != 1 || groups[0].ID != group {
		t.Errorf("the older slk lists the groups %+v %v; want Kiosk, which the Slack thread is in", groups, err)
	}
	// By the key itself, as if something named it to the older slk.
	k := olderNoSlack
	if marked, err := older.AgentThreadMarked(k.Team, k.Channel, k.Thread); err != nil || marked {
		t.Errorf("the older slk reads it marked: %v %v", marked, err)
	}
	if _, _, _, _, _, ok, err := older.SessionOptions(k.Team, k.Channel, k.Thread); err != nil || ok {
		t.Errorf("the older slk reads its options: %v %v", ok, err)
	}
	if items, err := older.SessionItems(k.Team, k.Channel, k.Thread, "session-of-"+k.Thread); err != nil || items != nil {
		t.Errorf("the older slk reads its session's items: %q %v", items, err)
	}
	if won, err := older.ClaimPinnedThreadTitle(k, time.Now(), time.Hour, 24*time.Hour); err != nil || won {
		t.Errorf("the older slk claims its title: %v %v", won, err)
	}
	if c, err := older.ClaimPinnedThreadVerdict(k, "judge-key", time.Now(), 40*time.Second); err != nil || c.Pinned || c.Claimed {
		t.Errorf("the older slk claims a verdict on it: %+v %v", c, err)
	}

	// The newer slk lists both.
	if pins, err := newer.PinnedThreads("T1"); err != nil || len(pins) != 2 {
		t.Fatalf("the newer slk lists %+v %v; want both threads", pins, err)
	}
}

// Every write an older slk makes, on every thread it lists, in its
// workspace, leaves each row of a thread with no Slack thread as it was.
// So does each write by key told the thread's own key: it lands beside
// the thread, under Slack's workspace id, where the newer slk lists
// nothing.
func TestOlderSlk_ItsWritesLeaveAThreadWithNoSlackThreadAsItWas(t *testing.T) {
	newer, older, group := sharedCache(t)
	before := noSlackRows(t, newer.conn)
	if len(before) != 3 {
		t.Fatalf("the thread has %d rows, want one in each of the three tables:\n%s", len(before), strings.Join(before, "\n"))
	}
	now := time.Now()
	try := func(what string, err error) {
		t.Helper()
		if err != nil {
			t.Fatalf("the older slk's %s: %v", what, err)
		}
	}
	older.start(t) // again

	// On each thread it lists.
	var oldersGroup int64
	pins, err := older.PinnedThreads("T1")
	try("list", err)
	for _, p := range pins {
		k := p.Key
		p.SettledAt, p.VerdictKey, p.VerdictState = now, "judge-key", pinned.AgentIdle
		try("settle", older.SavePinnedThread(p))
		try("typed title", older.SavePinnedThreadTypedTitle(k, ""))
		_, err := older.ClaimPinnedThreadTitle(k, now, time.Hour, 24*time.Hour)
		try("title claim", err)
		try("failed title", older.NotePinnedThreadTitleFailed(k))
		_, err = older.SavePinnedThreadAutoTitle(k, "The model's title", true)
		try("auto title", err)
		_, err = older.ClaimPinnedThreadVerdict(k, "another-key", now, 40*time.Second)
		try("verdict claim", err)
		try("verdict release", older.ReleasePinnedThreadVerdict(k, "another-key"))
		try("group edit", older.EditPinnedThreadGroup(pinned.ThreadGroup{Team: "T1", ID: group, Name: "Kiosk app", Icon: "K"}))
		try("group", older.SetPinnedThreadGroup(k, group))
		// This takes the last thread the older slk sees out of Kiosk, so
		// it deletes Kiosk (TestOlderSlk_WhatItCanStillDo).
		oldersGroup, err = older.NewPinnedThreadGroup(k, "Older's group", now)
		try("new group", err)
		try("session record", older.SaveSessionRecord(claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: "older-session",
			Folder: "/src/kiosk", Options: claudesession.DefaultOptions, StartedAt: now, State: pinned.StateWorking, StateAt: now}))
		try("session state", older.SaveSessionState(k.Team, k.Channel, k.Thread, "older-session", pinned.StateStopped, now, "Stopped by you."))
		try("session option", older.SaveSessionRecordOption(k.Team, k.Channel, k.Thread, "older-session", claudesession.OptionModel, "sonnet"))
		try("session items", older.SaveSessionItems(k.Team, k.Channel, k.Thread, "older-session", []byte(`{"v":1}`), "e5f6a7b8", 3))
		try("options", older.SaveSessionOption(k.Team, k.Channel, k.Thread, "effort", "opus", "max", "plan", "folder", ""))
	}
	// On its workspace, and on nothing in particular.
	try(":agent", older.MarkAgentThread("T1", "C2", "1765300500.000200"))
	try(":agent off", older.UnmarkAgentThread("T1", "C2", "1765300500.000200"))
	try("ungroup", older.UngroupPinnedThreads("T1", oldersGroup))
	try("prune", older.PruneSessionRecords(now.Add(-time.Hour), now.Add(-30*24*time.Hour)))
	try("unpin", older.UnpinThread("T1", "C1", olderSlackKey.Thread))

	// Told the thread's own key.
	k := olderNoSlack
	try("unpin by its key", older.UnpinThread(k.Team, k.Channel, k.Thread))
	try(":agent off by its key", older.UnmarkAgentThread(k.Team, k.Channel, k.Thread))
	try("typed title by its key", older.SavePinnedThreadTypedTitle(k, "Older's title"))
	_, err = older.SavePinnedThreadAutoTitle(k, "Older's title", true)
	try("auto title by its key", err)
	try("failed title by its key", older.NotePinnedThreadTitleFailed(k))
	try("verdict release by its key", older.ReleasePinnedThreadVerdict(k, "judge-key"))
	try("session state by its key", older.SaveSessionState(k.Team, k.Channel, k.Thread, "session-of-"+k.Thread, pinned.StateStopped, now, "Stopped by you."))
	try("session option by its key", older.SaveSessionRecordOption(k.Team, k.Channel, k.Thread, "session-of-"+k.Thread, claudesession.OptionModel, "sonnet"))
	try("session items by its key", older.SaveSessionItems(k.Team, k.Channel, k.Thread, "session-of-"+k.Thread, []byte(`{}`), "ffffffff", 99))
	try("session record by its key", older.SaveSessionRecord(claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: "older-session",
		Folder: "/src/kiosk", Options: claudesession.DefaultOptions, StartedAt: now, State: pinned.StateStopped, StateAt: now, Ended: "Stopped by you."}))
	try("options by its key", older.SaveSessionOption(k.Team, k.Channel, k.Thread, "effort", "opus", "max", "plan", "folder", ""))
	if err := older.SavePinnedThread(pinned.Pin{Key: k, PinnedAt: now, SettledAt: now}); err == nil {
		t.Error("the older slk saved a pin with no channel; main refused one")
	}
	if err := older.SetPinnedThreadGroup(k, 0); err == nil {
		t.Error("the older slk moved it out of its group")
	}

	if after := noSlackRows(t, newer.conn); !slices.Equal(after, before) {
		t.Errorf("the thread's rows changed.\nbefore:\n%s\nafter:\n%s", strings.Join(before, "\n"), strings.Join(after, "\n"))
	}
	// What the older slk left beside the thread is no thread to the newer.
	pins, err = newer.PinnedThreads("T1")
	if err != nil || len(pins) != 1 || pins[0].Key != olderNoSlack {
		t.Errorf("the newer slk lists %+v %v; want only the thread with no Slack thread", pins, err)
	}
	recs, err := newer.SessionRecords("T1")
	recs = slices.DeleteFunc(recs, func(r claudesession.Record) bool { return r.Channel != "" }) // the unpinned Slack thread's is kept an hour
	if err != nil || len(recs) != 1 || recs[0].SessionID != "session-of-"+k.Thread || recs[0].State != pinned.StateWorking {
		t.Errorf("the newer slk reads the sessions with no Slack thread %+v %v; want the thread's own, still working", recs, err)
	}
	if model, effort, _, _, _, _, ok, err := newer.SessionOptions(k.Team, k.Channel, k.Thread); err != nil || !ok || model != "opus" || effort != "high" {
		t.Errorf("the newer slk reads its options %q %q %v %v; want opus, high", model, effort, ok, err)
	}
}

// What an older slk can still do to a thread with no Slack thread: its
// prune names no workspace, so it deletes the record of a session that
// ended 30 days ago and of a thread removed over an hour ago, as this
// binary's prune does; and a group write of its deletes a group only
// such threads are in, whose rows keep the id.
func TestOlderSlk_WhatItCanStillDo(t *testing.T) {
	dsn := filepath.Join(t.TempDir(), "cache.db")
	newer, err := New(dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer newer.Close()
	now := time.Now()
	thread := func(id string, stateAt time.Time, ended string) pinned.Key {
		t.Helper()
		k := pinned.Key{Team: "T1", Thread: id}
		if err := newer.SavePinnedThread(pinned.Pin{Key: k, PinnedAt: stateAt}); err != nil {
			t.Fatal(err)
		}
		if err := newer.SaveSessionRecord(claudesession.Record{Team: "T1", Thread: id, SessionID: "session-of-" + id, Folder: "/src",
			Options: claudesession.DefaultOptions, StartedAt: stateAt, State: pinned.StateWorking, StateAt: stateAt, Ended: ended}); err != nil {
			t.Fatal(err)
		}
		return k
	}
	running := thread("t-runningaaaaa", now.Add(-31*24*time.Hour), "")
	ended := thread("t-endedaaaaaaa", now.Add(-31*24*time.Hour), "Stopped by you.")
	removed := thread("t-removedaaaaa", now, "")
	if err := newer.UnpinThread(removed.Team, removed.Channel, removed.Thread); err != nil {
		t.Fatal(err)
	}
	if _, err := newer.conn.Exec(`UPDATE pinned_thread_sessions SET unpinned_at = ? WHERE thread_ts = ?`, now.Add(-2*time.Hour).Unix(), removed.Thread); err != nil {
		t.Fatal(err)
	}
	group, err := newer.NewPinnedThreadGroup(running, "Only threads with no Slack thread", now)
	if err != nil {
		t.Fatal(err)
	}
	slackKey := pinned.Key{Team: "T1", Channel: "C1", Thread: "1765300000.000100"}
	if err := newer.SavePinnedThread(pinned.Pin{Key: slackKey, PinnedAt: now}); err != nil {
		t.Fatal(err)
	}

	older := openOlder(t, dsn)
	if err := older.PruneSessionRecords(now.Add(-time.Hour), now.Add(-30*24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	recs, err := newer.SessionRecords("T1")
	if err != nil || len(recs) != 1 || recs[0].Thread != running.Thread {
		t.Errorf("after the older slk's prune the sessions are %+v %v; want only the one that may still run", recs, err)
	}
	_ = ended

	if _, err := older.NewPinnedThreadGroup(slackKey, "Older's group", now); err != nil {
		t.Fatal(err)
	}
	groups, err := newer.PinnedThreadGroups("T1")
	if err != nil || len(groups) != 1 || groups[0].Name != "Older's group" {
		t.Errorf("after the older slk's group write the groups are %+v %v; want only its own", groups, err)
	}
	pins, err := newer.PinnedThreads("T1")
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range pins {
		if p.Key == running && p.ThreadGroup != group {
			t.Errorf("the thread's group is %d, want the id it had, %d: a group slk does not know draws ungrouped, and ids never come back", p.ThreadGroup, group)
		}
	}
}

// mainSchemaDB writes a cache file as main's binary at b1fd950b makes
// it (testdata/schema-main-b1fd950b.sql is its sqlite_master and its
// fork_migrations), and fills the four tables through the older slk's
// own functions: a pinned Slack thread with every kind of state, a
// thread an :agent mark of the oldest binary made, a group, a session's
// record and items, and options.
func mainSchemaDB(t *testing.T) (dsn string, older *olderDB) {
	t.Helper()
	schema, err := os.ReadFile("testdata/schema-main-b1fd950b.sql")
	if err != nil {
		t.Fatal(err)
	}
	dsn = filepath.Join(t.TempDir(), "main.db")
	conn, err := sql.Open("sqlite", appendPragmas(dsn))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	if _, err := conn.Exec(string(schema)); err != nil {
		t.Fatalf("main's schema: %v", err)
	}
	older = &olderDB{conn: conn}
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	k := olderSlackKey
	must(older.SavePinnedThread(pinned.Pin{Key: k, PinnedAt: olderMade, SettledAt: olderMade.Add(time.Hour), AutoSettled: true,
		SnoozeUntil: olderMade.Add(2 * time.Hour), WokeAt: olderMade.Add(3 * time.Hour), VerdictKey: "judge-key", VerdictState: pinned.AgentBlocked}))
	_, err = older.SavePinnedThreadAutoTitle(k, "The model's title", false)
	must(err)
	must(older.SavePinnedThreadTypedTitle(k, "His title"))
	_, err = older.NewPinnedThreadGroup(k, "Kiosk", olderMade)
	must(err)
	_, err = conn.Exec(`INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at) VALUES (?, ?, ?, ?)`,
		"T1", "C2", "1765300500.000200", olderMade.Unix())
	must(err)
	must(older.SaveSessionRecord(claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread, SessionID: "main-session",
		Folder: "/src/kiosk", Worktree: "slack-c1-1765300000000100", Options: claudesession.DefaultOptions, StartedAt: olderMade, State: pinned.StateAsks, StateAt: olderMade}))
	must(older.SaveSessionItems(k.Team, k.Channel, k.Thread, "main-session", []byte(`{"v":1,"items":[]}`), "a1b2c3d4", 7))
	must(older.SaveSessionOption(k.Team, k.Channel, k.Thread, "model", "opus", "high", "plan", "worktree", "on"))
	return dsn, older
}

// A session an older slk runs stays its own when a slk of this tree
// starts on the cache: its record reads to the older slk as it did, the
// pins' version is where it was (so no slk reads the records again), and
// the older slk's prune of ended records leaves it. This tree reads the
// row ended, by Claude Code while slk was away, without writing that: it
// brings no such session back by itself, and takes it up when the claude
// host's welcome names it. (The start once wrote that sentence into every
// row with none: it ended, under the slk that ran it, the record of a
// working session, which that slk's prune deleted once its state was old
// enough.)
func TestOlderSlk_AStartLeavesTheSessionItRunsAsItIs(t *testing.T) {
	dsn, older := mainSchemaDB(t)
	team := olderSlackKey.Team
	before, err := older.SessionRecords(team)
	if err != nil || len(before) != 1 || before[0].Ended != "" || before[0].State != pinned.StateAsks {
		t.Fatalf("main's record: %+v %v; want one session that waits for an answer, with no end", before, err)
	}
	version, err := older.PinnedThreadsVersion()
	if err != nil {
		t.Fatal(err)
	}

	newer, err := New(dsn)
	if err != nil {
		t.Fatalf("the newer slk's start on main's database: %v", err)
	}
	defer newer.Close()
	if after, err := older.SessionRecords(team); err != nil || !slices.Equal(after, before) {
		t.Errorf("after the newer slk's start the older slk reads %+v %v; want %+v", after, err, before)
	}
	if v, err := older.PinnedThreadsVersion(); err != nil || v != version {
		t.Errorf("the newer slk's start moved the pins' version from %d to %d (err %v)", version, v, err)
	}
	// The older slk's prune, when the record's state is long unmoved: it
	// deletes ended records only.
	if err := older.PruneSessionRecords(olderMade.Add(-time.Hour), olderMade.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if after, err := older.SessionRecords(team); err != nil || !slices.Equal(after, before) {
		t.Errorf("after its prune the older slk reads %+v %v; want %+v", after, err, before)
	}
	got, err := newer.SessionRecords(team)
	if err != nil || len(got) != 1 || got[0].Ended != sessionEndedUnseen || got[0].EndedBy != claudesession.EndedByClaude || got[0].Lost() != claudesession.NotLost {
		t.Errorf("the newer slk reads %+v %v; want it ended by Claude Code, %q, and not lost", got, err, sessionEndedUnseen)
	}
}

// allThreadRows is every row of the four tables.
func allThreadRows(t *testing.T, conn *sql.DB) []string {
	t.Helper()
	var out []string
	for _, table := range append([]string{"pinned_thread_groups", "agent_thread_marks_version"}, threadTables...) {
		out = append(out, rowsWhere(t, conn, table, `1`)...)
	}
	return out
}

// The migration runs on the owner's database at his next restart. On a
// database made by main's schema it adds its columns and changes no row;
// run again, and by two slks at once, it changes nothing; and the older
// slk still opens the database, lists what it listed and writes as it
// wrote.
func TestMigrateNoSlackThreads_FromMainsSchema(t *testing.T) {
	dsn, older := mainSchemaDB(t)
	before := allThreadRows(t, older.conn)
	listed, err := older.PinnedThreads("T1")
	if err != nil || len(listed) != 2 {
		t.Fatalf("main lists %+v %v; want two pins", listed, err)
	}

	newer, err := New(dsn)
	if err != nil {
		t.Fatalf("the newer slk's start on main's database: %v", err)
	}
	defer newer.Close()
	// Each row is as it was, with the new columns at their defaults, last:
	// first_prompt on a pin, and before it the places' place_at
	// (pinnedthreadplace_fork.go), which a thread's row and a group's
	// have; fast on a session's record and its options. A session's record
	// has more, after fast: what slk keeps of a lost session, and who
	// ended it, which a row from before that column does not say
	// (sessionEndedByUnwritten).
	after := allThreadRows(t, newer.conn)
	for i := range after {
		after[i] = strings.TrimSuffix(after[i], " question= continued_at= continue_open=0 halt_why= ended_by="+sessionEndedByUnwritten)
		after[i] = strings.TrimSuffix(strings.TrimSuffix(strings.TrimSuffix(after[i], " first_prompt="), " place_at=0"), " fast=")
	}
	if !slices.Equal(after, before) {
		t.Fatalf("the migration changed a row.\nbefore:\n%s\nafter:\n%s", strings.Join(before, "\n"), strings.Join(after, "\n"))
	}
	var added int
	if err := newer.conn.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('agent_thread_marks') WHERE name = 'first_prompt'`).Scan(&added); err != nil || added != 1 {
		t.Fatalf("first_prompt columns: %d %v; want 1", added, err)
	}
	pins, err := newer.PinnedThreads("T1")
	if err != nil || !slices.Equal(pins, listed) {
		t.Errorf("the newer slk lists %+v %v; want what main listed, %+v", pins, err, listed)
	}

	// Again, and two at once.
	migrated := allThreadRows(t, newer.conn)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			db, err := New(dsn)
			if err != nil {
				t.Errorf("a second start: %v", err)
				return
			}
			db.Close()
		}()
	}
	wg.Wait()
	if again := allThreadRows(t, newer.conn); !slices.Equal(again, migrated) {
		t.Errorf("a second migration changed a row.\nbefore:\n%s\nafter:\n%s", strings.Join(migrated, "\n"), strings.Join(again, "\n"))
	}

	// The older slk opens it afterwards and works as before.
	reopened := openOlder(t, dsn)
	if again, err := reopened.PinnedThreads("T1"); err != nil || !slices.Equal(again, listed) {
		t.Errorf("after the migration main lists %+v %v; want %+v", again, err, listed)
	}
	if again := allThreadRows(t, newer.conn); !slices.Equal(again, migrated) {
		t.Errorf("the older slk's start changed a row.\nbefore:\n%s\nafter:\n%s", strings.Join(migrated, "\n"), strings.Join(again, "\n"))
	}
	if _, err := reopened.conn.Exec(`INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at) VALUES (?, ?, ?, ?)`,
		"T1", "C3", "1765300900.000300", olderMade.Unix()); err != nil {
		t.Errorf("the oldest binary's four-column insert: %v", err)
	}
	settled := listed[0]
	settled.SettledAt = olderMade.Add(5 * time.Hour)
	if err := reopened.SavePinnedThread(settled); err != nil {
		t.Errorf("main's save: %v", err)
	}
	pins, err = newer.PinnedThreads("T1")
	if err != nil || len(pins) != 3 {
		t.Fatalf("the newer slk lists %+v %v; want three pins", pins, err)
	}
	for _, p := range pins {
		if p.FirstPrompt != "" || !p.HasSlack() {
			t.Errorf("a pin of the older slk's reads %+v", p)
		}
		if p.Key == settled.Key && !p.SettledAt.Equal(settled.SettledAt) {
			t.Errorf("main's settle reads %v, want %v", p.SettledAt, settled.SettledAt)
		}
	}
}

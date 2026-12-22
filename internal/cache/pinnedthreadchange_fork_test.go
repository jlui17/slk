package cache

import (
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// olderBuildMarks is the :agent mark of a build from before pinned_at:
// its four-column insert, which leaves pinned_at 0 and moves no version.
func olderBuildMarks(db *DB, workspaceID, channelID, threadTS string, at int64) error {
	_, err := db.conn.Exec(`
		INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at)
		VALUES (?, ?, ?, ?)`, workspaceID, channelID, threadTS, at)
	return err
}

// A thread an older build marked is stored with pinned_at 0, and
// PinnedThreads answers its marked_at as the time it was pinned. A
// change slk makes on its own is made on the pin as PinnedThreads
// answered it, so it must find that row.
func TestPinnedThreadChange_LandsOnAThreadAnOlderBuildMarked(t *testing.T) {
	db := newPaneStateTestDB(t)
	if err := olderBuildMarks(db, "T1", "C3", "300.000001", 1700000900); err != nil {
		t.Fatal(err)
	}
	pins, err := db.PinnedThreads("T1")
	if err != nil || len(pins) != 1 {
		t.Fatalf("the pins are %v, %v; want the older build's mark", pins, err)
	}
	was := pins[0]
	now := was
	now.VerdictKey, now.VerdictState = "m1", pinned.AgentIdle
	before := pinnedVersion(t, db)
	if err := db.ChangePinnedThread(was, now); err != nil {
		t.Fatal(err)
	}
	got, err := db.PinnedThreads("T1")
	if err != nil || len(got) != 1 {
		t.Fatalf("the pins are %v, %v", got, err)
	}
	if got[0].VerdictKey != "m1" || got[0].VerdictState != pinned.AgentIdle || pinnedVersion(t, db) != before+1 {
		t.Errorf("a verdict changed on the pin as PinnedThreads answered it (pinned at %d) did not land: the store holds verdict %q/%q and the version went from %d to %d. The row's pinned_at is 0 and a reader takes its marked_at: ChangePinnedThread must compare the pin time as PinnedThreads computes it",
			was.PinnedAt.Unix(), got[0].VerdictKey, got[0].VerdictState, before, pinnedVersion(t, db))
	}
}

// A whole-pin save of an older build's mark exactly as PinnedThreads
// answered it changes nothing a reader is answered, so it must leave
// the version: every slk on the cache reads the pins again when it
// moves.
func TestSavePinnedThread_AnOlderBuildsMarkSavedAsReadLeavesTheVersion(t *testing.T) {
	db := newPaneStateTestDB(t)
	if err := olderBuildMarks(db, "T1", "C3", "300.000001", 1700000900); err != nil {
		t.Fatal(err)
	}
	pins, err := db.PinnedThreads("T1")
	if err != nil || len(pins) != 1 {
		t.Fatalf("the pins are %v, %v; want the older build's mark", pins, err)
	}
	before := pinnedVersion(t, db)
	if err := db.SavePinnedThread(pins[0]); err != nil {
		t.Fatal(err)
	}
	if after := pinnedVersion(t, db); after != before {
		t.Errorf("a pin saved exactly as PinnedThreads answered it moved the version from %d to %d: the row's pinned_at is 0 and the save wrote the marked_at a reader already takes for it. SavePinnedThread must compare the pin time as PinnedThreads computes it", before, after)
	}
	settled := pins[0]
	settled.SettledAt = pins[0].PinnedAt.Add(time.Hour)
	if err := db.SavePinnedThread(settled); err != nil {
		t.Fatal(err)
	}
	got, _ := db.PinnedThreads("T1")
	if after := pinnedVersion(t, db); after != before+1 || len(got) != 1 || !got[0].SettledAt.Equal(settled.SettledAt) || !got[0].PinnedAt.Equal(pins[0].PinnedAt) {
		t.Errorf("a settle saved on an older build's mark: the version went from %d to %d and the store holds %+v", before, after, got)
	}
}

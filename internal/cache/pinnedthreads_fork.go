package cache

import (
	"database/sql"
	"fmt"
	"sync/atomic"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Pinned threads are rows of agent_thread_marks, the table :agent writes
// (docs/fork.md, "Pinned threads"): every slk on the Mac shares this
// file, so the table keeps its name and its four old columns, and an
// older binary's four-column INSERT OR IGNORE still works because each
// new column has a default. Times are Unix seconds, 0 for none.
//
// pinned_at is 0 on a row an older binary wrote after this migration
// ran; a reader takes marked_at for it.
//
// agent_thread_marks_version holds one row whose version moves with
// every write of this binary's, so each slk sees another's change by
// reading one integer. An older binary's writes do not move it.
func (db *DB) migratePinnedThreads() error {
	for _, col := range []string{
		`pinned_at INTEGER NOT NULL DEFAULT 0`,
		`settled_at INTEGER NOT NULL DEFAULT 0`,
		`auto_settled INTEGER NOT NULL DEFAULT 0`,
		`unsettled_at INTEGER NOT NULL DEFAULT 0`,
		`snooze_until INTEGER NOT NULL DEFAULT 0`,
		`until_woken INTEGER NOT NULL DEFAULT 0`,
		`woke_at INTEGER NOT NULL DEFAULT 0`,
		`verdict_key TEXT NOT NULL DEFAULT ''`,
		`verdict_state TEXT NOT NULL DEFAULT ''`,
	} {
		if err := db.addColumn(`ALTER TABLE agent_thread_marks ADD COLUMN ` + col); err != nil {
			return err
		}
	}
	if err := db.migratePinnedThreadTitles(); err != nil { // pinnedthreadtitles_fork.go
		return err
	}
	if err := db.migratePinnedThreadVerdicts(); err != nil { // pinnedverdicts_fork.go
		return err
	}
	if _, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS agent_thread_marks_version (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			version INTEGER NOT NULL
		);
		INSERT OR IGNORE INTO agent_thread_marks_version (id, version) VALUES (1, 0);`); err != nil {
		return err
	}
	if err := db.migrateThreadGroups(); err != nil { // pinnedthreadgroups_fork.go
		return err
	}
	if err := db.migrateThreadPlaces(); err != nil { // pinnedthreadplace_fork.go
		return err
	}
	if err := db.migrateNoSlackThreads(); err != nil { // threadworkspace_fork.go
		return err
	}
	if err := db.migrateUnpinnedThreads(); err != nil { // unpinnedthreads_fork.go
		return err
	}
	return db.runOnce("pinned-at-from-marked-at",
		`UPDATE agent_thread_marks SET pinned_at = marked_at WHERE pinned_at = 0`)
}

// PinnedThreads is the pinned threads of workspaceID's workspace, every
// column of each, oldest pin first. A row whose pinned_at is 0, an older
// binary's :agent mark, reads as pinned at its marked_at.
func (db *DB) PinnedThreads(workspaceID string) ([]pinned.Pin, error) {
	return pinnedThreads(db.conn, workspaceID)
}

// pinnedThreads is PinnedThreads read through q: the handle, or the
// read transaction that reads the unpinned threads with them
// (PinnedAndUnpinnedThreads, unpinnedthreads_fork.go).
func pinnedThreads(q rowsQuerier, workspaceID string) ([]pinned.Pin, error) {
	slack, noSlack := bothWorkspaces(workspaceID) // threadworkspace_fork.go
	rows, err := q.Query(`
		SELECT channel_id, thread_ts,
		       CASE WHEN pinned_at = 0 THEN marked_at ELSE pinned_at END AS pinned,
		       settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
		       verdict_key, verdict_state, thread_group, place_at
		FROM agent_thread_marks
		WHERE `+workspaceThreads+`
		ORDER BY pinned, channel_id, thread_ts`, slack, noSlack)
	if err != nil {
		return nil, fmt.Errorf("listing pinned threads: %w", err)
	}
	defer rows.Close()
	var out []pinned.Pin
	for rows.Next() {
		p := pinned.Pin{Key: pinned.Key{Team: workspaceID}}
		var pinnedAt, settled, unsettled, snooze, woke, place int64
		var verdict string
		if err := rows.Scan(&p.Channel, &p.Thread, &pinnedAt, &settled, &p.AutoSettled, &unsettled,
			&snooze, &p.UntilWoken, &woke, &p.VerdictKey, &verdict, &p.ThreadGroup, &place); err != nil {
			return nil, fmt.Errorf("scanning pinned thread: %w", err)
		}
		p.PinnedAt, p.SettledAt, p.UnsettledAt = pinTime(pinnedAt), pinTime(settled), pinTime(unsettled)
		p.SnoozeUntil, p.WokeAt = pinTime(snooze), pinTime(woke)
		p.VerdictState = pinned.AgentState(verdict)
		p.PlaceAt = placeTime(place)
		out = append(out, p)
	}
	err = rows.Err()
	rows.Close()                                          // q may be one connection: the next read needs it
	out, err = withPinnedTitles(q, workspaceID, out, err) // pinnedthreadtitles_fork.go
	return withFirstPrompts(q, workspaceID, out, err)     // threadworkspace_fork.go
}

// SavePinnedThread writes every column of p's row, inserting it when
// the thread is not pinned, and moves the version when the row changed:
// a save of the row as PinnedThreads answers it leaves it, an older
// build's mark (pinned_at 0, read as its marked_at) too. A new row's
// marked_at is its pinned_at, which an older binary reads as the time
// of an :agent mark. thread_group and place_at are written only on an
// insert (an unpin's Undo puts the thread back in its group and its
// place): on an update a move keeps what the store holds
// (PlacePinnedThread owns both).
func (db *DB) SavePinnedThread(p pinned.Pin) error {
	if err := checkThreadKey(p.Key); err != nil { // threadworkspace_fork.go
		return fmt.Errorf("saving pinned thread: %w", err)
	}
	p.Key = storedKey(p.Key)
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at,
				pinned_at, settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
				verdict_key, verdict_state, thread_group, place_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET
				pinned_at = excluded.pinned_at,
				settled_at = excluded.settled_at,
				auto_settled = excluded.auto_settled,
				unsettled_at = excluded.unsettled_at,
				snooze_until = excluded.snooze_until,
				until_woken = excluded.until_woken,
				woke_at = excluded.woke_at,
				verdict_key = excluded.verdict_key,
				verdict_state = excluded.verdict_state
			WHERE (CASE WHEN pinned_at = 0 THEN marked_at ELSE pinned_at END,
				settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
				verdict_key, verdict_state)
			IS NOT (excluded.pinned_at, excluded.settled_at, excluded.auto_settled, excluded.unsettled_at,
				excluded.snooze_until, excluded.until_woken, excluded.woke_at,
				excluded.verdict_key, excluded.verdict_state)`,
			p.Team, p.Channel, p.Thread, pinUnix(p.PinnedAt),
			pinUnix(p.PinnedAt), pinUnix(p.SettledAt), p.AutoSettled, pinUnix(p.UnsettledAt),
			pinUnix(p.SnoozeUntil), p.UntilWoken, pinUnix(p.WokeAt),
			p.VerdictKey, string(p.VerdictState), p.ThreadGroup, placeUnix(p.PlaceAt))
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return false, err
		}
		if err := unlistThread(tx, p.Team, p.Channel, p.Thread); err != nil { // unpinnedthreads_fork.go
			return false, err
		}
		titled, err := keepPinnedTitles(tx, p) // pinnedthreadtitles_fork.go
		if err != nil {
			return false, err
		}
		prompted, err := keepFirstPrompt(tx, p) // threadworkspace_fork.go
		return n > 0 || titled || prompted, err
	})
	if err != nil {
		return fmt.Errorf("saving pinned thread: %w", err)
	}
	return nil
}

// UnpinThread deletes the thread's row, which is also its :agent mark,
// and moves the version when there was one. Its Claude Code session's
// record notes when (PruneSessionRecords), and that the reader ended the
// session unless it had ended already: an unpin stops the session, so
// nothing brings it back by itself when the thread is pinned again,
// whichever slk showed it (claudesessions_fork.go). That write names the
// session it is for (end_written_for), as every write of a session's end
// does.
func (db *DB) UnpinThread(workspaceID, channelID, threadTS string) error {
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			DELETE FROM agent_thread_marks
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			workspaceID, channelID, threadTS)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil || n == 0 {
			return false, err
		}
		if err := unlistThread(tx, workspaceID, channelID, threadTS); err != nil { // unpinnedthreads_fork.go
			return false, err
		}
		return true, endSessionOfUnpinnedThread(tx, workspaceID, channelID, threadTS)
	})
	if err != nil {
		return fmt.Errorf("unpinning thread: %w", err)
	}
	return nil
}

// endSessionOfUnpinnedThread writes what an unpin does to the thread's
// session's record (UnpinThread, and the unpin that keeps the thread
// listed, unpinnedthreads_fork.go): when the pin went, and that the
// reader ended the session unless it had ended already.
func endSessionOfUnpinnedThread(tx *sql.Tx, workspaceID, channelID, threadTS string) error {
	// ends: the unpin is what ends the session. On a row
	// whose end is its session's own, one nobody ended; on a row written
	// for the session before (an older slk started this one,
	// sessionEndIsItsOwn), one with no end sentence, and the row
	// becomes this session's with nothing of the one before, as
	// SaveSessionState makes it.
	const ends = sessionNotEnded
	const ofTheSessionBefore = ends + ` AND NOT ` + sessionEndIsItsOwn
	_, err := tx.Exec(`
		UPDATE pinned_thread_sessions SET unpinned_at = ?,
			ended_why = CASE WHEN `+ends+` THEN 'Stopped by you.' ELSE ended_why END,
			ended_by = CASE WHEN `+ends+` THEN 'reader' ELSE ended_by END,
			question = CASE WHEN `+ofTheSessionBefore+` THEN '' ELSE question END,
			continued_at = CASE WHEN `+ofTheSessionBefore+` THEN '' ELSE continued_at END,
			continue_open = CASE WHEN `+ofTheSessionBefore+` THEN 0 ELSE continue_open END,
			halt_why = CASE WHEN `+ofTheSessionBefore+` THEN '' ELSE halt_why END,
			end_written_for = CASE WHEN `+ends+` THEN session_id ELSE end_written_for END
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		time.Now().Unix(), workspaceID, channelID, threadTS)
	return err
}

// markPinnedThread is :agent's mark (MarkAgentThread): it pins a thread
// that is not pinned, at at, and moves the version; a pinned thread
// keeps its row as it is.
func (db *DB) markPinnedThread(workspaceID, channelID, threadTS string, at time.Time) error {
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at, pinned_at)
			VALUES (?, ?, ?, ?, ?)`,
			workspaceID, channelID, threadTS, at.Unix(), at.Unix())
		if err != nil {
			return false, err
		}
		if err := unlistThread(tx, workspaceID, channelID, threadTS); err != nil { // unpinnedthreads_fork.go
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// PinnedThreadsVersion is the number that moves with every write of
// pinned threads by any slk of this binary sharing the cache.
func (db *DB) PinnedThreadsVersion() (int64, error) {
	var v int64
	if err := db.conn.QueryRow(`SELECT version FROM agent_thread_marks_version WHERE id = 1`).Scan(&v); err != nil {
		return 0, fmt.Errorf("reading pinned threads version: %w", err)
	}
	return v, nil
}

// writePinnedThreads runs write in one transaction and moves the version
// in it when write reports a change, so a slk that reads the new version
// also reads the change. The handle keeps the version it moved to
// (PinnedThreadsOwnVersion). The transaction writes first (the version row,
// unchanged), so it takes the write lock before it reads: under another
// slk's write it waits the busy timeout, where a transaction that read
// first fails at once when it comes to write.
func (db *DB) writePinnedThreads(write func(*sql.Tx) (changed bool, err error)) error {
	tx, err := db.conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE agent_thread_marks_version SET version = version WHERE id = 1`); err != nil {
		return err
	}
	changed, err := write(tx)
	if err != nil {
		return err
	}
	if !changed {
		return tx.Commit()
	}
	var moved int64
	if _, err := tx.Exec(`UPDATE agent_thread_marks_version SET version = version + 1 WHERE id = 1`); err != nil {
		return err
	}
	if err := tx.QueryRow(`SELECT version FROM agent_thread_marks_version WHERE id = 1`).Scan(&moved); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	db.pinnedOwn.Store(moved)
	return nil
}

// PinnedThreadsOwnVersion is the version this handle's latest write
// moved the pins to, read in that write's transaction; 0 before it made
// one. A slk that asks after a write of its own learns which version is
// its own write's, whatever another slk wrote around it: the version
// read before and after a write cannot tell a write that changed
// nothing, beside another slk's, from a write that changed something.
func (db *DB) PinnedThreadsOwnVersion() int64 { return db.pinnedOwn.Load() }

// pinnedOwnVersion is DB.pinnedOwn's type: the writer's queue stores it
// and the update loop may read it, so it is only ever read and written
// whole.
type pinnedOwnVersion struct{ atomic.Int64 }

// UpdateThreadLastReadUnlessChangedSince is UpdateThreadLastRead for a
// cursor Slack reported in its answer to a request sent at since (Unix
// seconds). A row written at or after since keeps its cursor: that write
// (a mark slk made while the request was out, or a thread_marked event)
// is newer than the answer. A write earlier in the same second also
// wins, which costs nothing: the next mark or event carries the cursor.
func (db *DB) UpdateThreadLastReadUnlessChangedSince(workspaceID, channelID, threadTS, lastRead string, since int64) error {
	if workspaceID == "" || channelID == "" || threadTS == "" {
		return fmt.Errorf("UpdateThreadLastReadUnlessChangedSince: workspace/channel/thread_ts required")
	}
	_, err := db.conn.Exec(`
		INSERT INTO thread_subscriptions
			(workspace_id, channel_id, thread_ts, last_read, active, updated_at)
		VALUES (?, ?, ?, ?, 1, ?)
		ON CONFLICT(workspace_id, channel_id, thread_ts) DO UPDATE SET
			last_read  = excluded.last_read,
			updated_at = excluded.updated_at
		WHERE thread_subscriptions.updated_at < ?`,
		workspaceID, channelID, threadTS, lastRead, time.Now().Unix(), since)
	if err != nil {
		return fmt.Errorf("updating thread last_read: %w", err)
	}
	return nil
}

// pinUnix is t as the table stores it: Unix seconds, 0 for none.
func pinUnix(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.Unix()
}

// pinTime is pinUnix's inverse.
func pinTime(s int64) time.Time {
	if s == 0 {
		return time.Time{}
	}
	return time.Unix(s, 0)
}

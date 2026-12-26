package cache

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Unpinned threads are the threads the sidebar lists without a pin
// (docs/fork.md, "Open threads show in the sidebar"). They are rows of a
// table of their own and not of agent_thread_marks: every row there is a
// pin to every binary that reads it, an older one too, so a thread
// listed there without one would read as pinned to each slk that is
// older than this table.
//
// Every write goes through writePinnedThreads (pinnedthreads_fork.go):
// it takes the write lock first and moves the pins' version, so each slk
// on the cache reads the list again as it does the pins. A thread is in
// at most one of the two tables: a pin takes it out of this one in the
// pin's own transaction, an unpin takes it out too, and a read leaves
// out a row an older binary's pin has made stale.
//
// A thread listed here has no Claude Code session: a session needs a
// pin, since an older slk on the same cache stops a session whose thread
// has no pin. So no write here reads or changes a session's record,
// except the two that take a pin away, which end the session as an unpin
// does.
//
// listed_at is when the thread came into the list, which orders it, and
// opened_at when he last opened it, which says which goes when there is
// one too many. Both are Unix milliseconds: several are opened in one
// second.
func (db *DB) migrateUnpinnedThreads() error {
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS unpinned_threads (
			workspace_id TEXT NOT NULL,
			channel_id TEXT NOT NULL,
			thread_ts TEXT NOT NULL,
			listed_at INTEGER NOT NULL,
			opened_at INTEGER NOT NULL,
			PRIMARY KEY (workspace_id, channel_id, thread_ts)
		)`)
	return err
}

// isPinnedThread is the test, in a statement over unpinned_threads, that
// the row's thread is pinned.
const isPinnedThread = `EXISTS (
	SELECT 1 FROM agent_thread_marks m
	WHERE m.workspace_id = unpinned_threads.workspace_id
		AND m.channel_id = unpinned_threads.channel_id
		AND m.thread_ts = unpinned_threads.thread_ts)`

// unlistThread takes a thread out of the list in the transaction that
// pins it (SavePinnedThread, markPinnedThread) or unpins it
// (UnpinThread: a row an older binary's pin left would list it again).
// The pin's own change moves the version: a thread already pinned has no
// row here.
func unlistThread(tx *sql.Tx, workspaceID, channelID, threadTS string) error {
	_, err := tx.Exec(`
		DELETE FROM unpinned_threads WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		workspaceID, channelID, threadTS)
	return err
}

// rowsQuerier is a handle or a transaction that reads rows.
type rowsQuerier interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

// UnpinnedThreads is the threads of workspaceID the sidebar lists
// without a pin, the one listed last first.
func (db *DB) UnpinnedThreads(workspaceID string) ([]pinned.Unpinned, error) {
	return unpinnedThreads(db.conn, workspaceID)
}

func unpinnedThreads(q rowsQuerier, workspaceID string) ([]pinned.Unpinned, error) {
	rows, err := q.Query(`
		SELECT channel_id, thread_ts, listed_at, opened_at
		FROM unpinned_threads
		WHERE workspace_id = ? AND NOT `+isPinnedThread+`
		ORDER BY listed_at DESC, channel_id, thread_ts`, workspaceID)
	if err != nil {
		return nil, fmt.Errorf("listing unpinned threads: %w", err)
	}
	defer rows.Close()
	var out []pinned.Unpinned
	for rows.Next() {
		u := pinned.Unpinned{Key: pinned.Key{Team: workspaceID}}
		var listed, opened int64
		if err := rows.Scan(&u.Channel, &u.Thread, &listed, &opened); err != nil {
			return nil, fmt.Errorf("scanning unpinned thread: %w", err)
		}
		u.ListedAt, u.OpenedAt = time.UnixMilli(listed), time.UnixMilli(opened)
		out = append(out, u)
	}
	return out, rows.Err()
}

// PinnedAndUnpinnedThreads is PinnedThreads and UnpinnedThreads of
// workspaceID read in one read transaction, so as one write left them: a
// thread another slk moves from one to the other while this one reads is
// in one of the two, where two reads apart can find it in neither or in
// both. The transaction is read-only, which takes no write lock
// (_txlock=immediate is for the others) and waits for no writer.
func (db *DB) PinnedAndUnpinnedThreads(workspaceID string) ([]pinned.Pin, []pinned.Unpinned, error) {
	tx, err := db.conn.BeginTx(context.Background(), &sql.TxOptions{ReadOnly: true})
	if err != nil {
		return nil, nil, fmt.Errorf("reading pinned and unpinned threads: %w", err)
	}
	defer tx.Rollback()
	pins, err := pinnedThreads(tx, workspaceID) // pinnedthreads_fork.go
	if err != nil {
		return nil, nil, err
	}
	listed, err := unpinnedThreads(tx, workspaceID)
	if err != nil {
		return nil, nil, err
	}
	return pins, listed, nil
}

// checkUnpinnedKey refuses a key no Slack thread has: only a Slack
// thread is listed without a pin (a thread with no Slack thread is its
// pin's row and nothing else).
func checkUnpinnedKey(k pinned.Key) error {
	if k.Team == "" || k.Channel == "" || k.Thread == "" {
		return fmt.Errorf("workspace, channel and thread required, got %+v", k)
	}
	return nil
}

// ShowUnpinnedThread lists u, a thread he opened, without a pin: a
// thread not listed comes in at its ListedAt, one listed keeps its place
// and takes u's OpenedAt. A pinned thread is left as it is. The list
// keeps pinned.UnpinnedKept: with one more, the one opened longest ago
// goes (trimUnpinnedThreads).
func (db *DB) ShowUnpinnedThread(u pinned.Unpinned) error {
	return db.listUnpinnedThread(u, true, "showing unpinned thread")
}

// PutUnpinnedThreadBack is the Undo of a close: u is listed again where
// it was. It takes no other thread out, so the list may hold one more
// than it keeps until he opens the next.
func (db *DB) PutUnpinnedThreadBack(u pinned.Unpinned) error {
	return db.listUnpinnedThread(u, false, "putting unpinned thread back")
}

func (db *DB) listUnpinnedThread(u pinned.Unpinned, trim bool, doing string) error {
	k := u.Key
	if err := checkUnpinnedKey(k); err != nil {
		return fmt.Errorf("%s: %w", doing, err)
	}
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		var isPinned bool
		if err := tx.QueryRow(`
			SELECT EXISTS (SELECT 1 FROM agent_thread_marks
				WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?)`,
			k.Team, k.Channel, k.Thread).Scan(&isPinned); err != nil || isPinned {
			return false, err
		}
		return writeUnpinnedThread(tx, u, trim)
	})
	if err != nil {
		return fmt.Errorf("%s: %w", doing, err)
	}
	return nil
}

// writeUnpinnedThread writes u's row in a transaction that found the
// thread not pinned, and with trim brings the list to what it keeps.
func writeUnpinnedThread(tx *sql.Tx, u pinned.Unpinned, trim bool) (changed bool, err error) {
	k := u.Key
	res, err := tx.Exec(`
		INSERT INTO unpinned_threads (workspace_id, channel_id, thread_ts, listed_at, opened_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET opened_at = excluded.opened_at
		WHERE opened_at IS NOT excluded.opened_at`,
		k.Team, k.Channel, k.Thread, u.ListedAt.UnixMilli(), u.OpenedAt.UnixMilli())
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	if err != nil || !trim {
		return n > 0, err
	}
	trimmed, err := trimUnpinnedThreads(tx, k)
	return n > 0 || trimmed, err
}

// trimUnpinnedThreads keeps the list of keep's workspace at
// pinned.UnpinnedKept: it deletes each row an older binary's pin made
// stale, then every row but keep, the thread he just opened, and the
// ones opened last beside it.
func trimUnpinnedThreads(tx *sql.Tx, keep pinned.Key) (changed bool, err error) {
	res, err := tx.Exec(`DELETE FROM unpinned_threads WHERE workspace_id = ? AND `+isPinnedThread, keep.Team)
	if err != nil {
		return false, err
	}
	stale, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	res, err = tx.Exec(`
		DELETE FROM unpinned_threads
		WHERE workspace_id = ?1 AND NOT (channel_id = ?2 AND thread_ts = ?3)
			AND (channel_id, thread_ts) NOT IN (
				SELECT channel_id, thread_ts FROM unpinned_threads
				WHERE workspace_id = ?1 AND NOT (channel_id = ?2 AND thread_ts = ?3)
				ORDER BY opened_at DESC, channel_id, thread_ts
				LIMIT ?4)`,
		keep.Team, keep.Channel, keep.Thread, pinned.UnpinnedKept-1)
	if err != nil {
		return false, err
	}
	gone, err := res.RowsAffected()
	return stale+gone > 0, err
}

// CloseUnpinnedThread takes k out of the list, and nothing else: a
// thread that is not listed is left as it is.
func (db *DB) CloseUnpinnedThread(k pinned.Key) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			DELETE FROM unpinned_threads WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			k.Team, k.Channel, k.Thread)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
	if err != nil {
		return fmt.Errorf("closing unpinned thread: %w", err)
	}
	return nil
}

// UnpinThreadInPlace unpins u's thread, the one he is in, and lists it
// without a pin in the same write, as ShowUnpinnedThread lists one: the
// thread stays in the sidebar. Its session's record is written as an
// unpin writes it (endSessionOfUnpinnedThread): a session needs a pin. A
// thread that is not pinned is left as it is.
func (db *DB) UnpinThreadInPlace(u pinned.Unpinned) error {
	return db.unpinAndList(u, true, "unpinning thread in place")
}

// UndoPinOfUnpinnedThread is the Undo of a pin of a thread that was
// listed without one: UnpinThreadInPlace with u where it was listed,
// and, an Undo, it takes no other thread out (PutUnpinnedThreadBack).
func (db *DB) UndoPinOfUnpinnedThread(u pinned.Unpinned) error {
	return db.unpinAndList(u, false, "taking back the pin of an unpinned thread")
}

func (db *DB) unpinAndList(u pinned.Unpinned, trim bool, doing string) error {
	k := u.Key
	if err := checkUnpinnedKey(k); err != nil {
		return fmt.Errorf("%s: %w", doing, err)
	}
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			DELETE FROM agent_thread_marks
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			k.Team, k.Channel, k.Thread)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil || n == 0 {
			return false, err
		}
		if err := endSessionOfUnpinnedThread(tx, k.Team, k.Channel, k.Thread); err != nil { // pinnedthreads_fork.go
			return false, err
		}
		_, err = writeUnpinnedThread(tx, u, trim)
		return true, err
	})
	if err != nil {
		return fmt.Errorf("%s: %w", doing, err)
	}
	return nil
}

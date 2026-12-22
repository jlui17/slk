package cache

import (
	"database/sql"
	"fmt"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A pinned thread's titles (docs/fork.md, "Pinned threads", "Titles")
// are three more columns of agent_thread_marks, each with a default, so
// an older binary's statements still work: auto_title is the model's,
// typed_title the reader's (it wins), title_asked_at the claim one slk
// takes before it asks the model (ClaimPinnedThreadTitle), and
// title_failures how many requests in a row ended with no title, which
// lengthens the wait before the next (NotePinnedThreadTitleFailed).
// SavePinnedThread's upsert does not set them, so no move erases one;
// UnpinThread deletes them with the row.
func (db *DB) migratePinnedThreadTitles() error {
	for _, col := range []string{
		`auto_title TEXT NOT NULL DEFAULT ''`,
		`typed_title TEXT NOT NULL DEFAULT ''`,
		`title_asked_at INTEGER NOT NULL DEFAULT 0`,
		`title_failures INTEGER NOT NULL DEFAULT 0`,
	} {
		if err := db.addColumn(`ALTER TABLE agent_thread_marks ADD COLUMN ` + col); err != nil {
			return err
		}
	}
	return nil
}

// withPinnedTitles is PinnedThreads' answer, pins (read with err), with
// each pin's titles filled in.
func (db *DB) withPinnedTitles(workspaceID string, pins []pinned.Pin, err error) ([]pinned.Pin, error) {
	if err != nil || len(pins) == 0 {
		return pins, err
	}
	slack, noSlack := bothWorkspaces(workspaceID) // threadworkspace_fork.go
	rows, err := db.conn.Query(`
		SELECT channel_id, thread_ts, auto_title, typed_title
		FROM agent_thread_marks
		WHERE `+workspaceThreads+` AND (auto_title <> '' OR typed_title <> '')`, slack, noSlack)
	if err != nil {
		return nil, fmt.Errorf("listing pinned thread titles: %w", err)
	}
	defer rows.Close()
	at := make(map[[2]string]int, len(pins))
	for i, p := range pins {
		at[[2]string{p.Channel, p.Thread}] = i
	}
	for rows.Next() {
		var ch, ts, auto, typed string
		if err := rows.Scan(&ch, &ts, &auto, &typed); err != nil {
			return nil, fmt.Errorf("scanning pinned thread title: %w", err)
		}
		if i, ok := at[[2]string{ch, ts}]; ok {
			pins[i].AutoTitle, pins[i].TypedTitle = auto, typed
		}
	}
	return pins, rows.Err()
}

// keepPinnedTitles, inside SavePinnedThread's transaction, gives a row
// with no title p's titles: a thread unpinned and brought back by Undo
// keeps the title it had. A row with a title keeps its own. changed says
// the row took p's titles.
func keepPinnedTitles(tx *sql.Tx, p pinned.Pin) (changed bool, err error) {
	if p.AutoTitle == "" && p.TypedTitle == "" {
		return false, nil
	}
	res, err := tx.Exec(`
		UPDATE agent_thread_marks SET auto_title = ?, typed_title = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?
		  AND auto_title = '' AND typed_title = ''`,
		p.AutoTitle, p.TypedTitle, p.Team, p.Channel, p.Thread)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

// ClaimPinnedThreadTitle claims the model's request for k's title for
// this slk: it answers true for one slk among those sharing the cache,
// and only while k has no title and nobody claimed it within the wait.
// The wait is wait, doubled for each request after the first that ended
// with no title (NotePinnedThreadTitleFailed), and never more than most:
// a model that keeps failing is asked ever more seldom, by every slk. A
// claim that ends with no title (a failed request, a slk that quit) is
// the wait every slk then keeps before asking again. It moves no
// version: nothing shown changes.
func (db *DB) ClaimPinnedThreadTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error) {
	k = storedKey(k) // threadworkspace_fork.go
	res, err := db.conn.Exec(`
		UPDATE agent_thread_marks SET title_asked_at = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?
		  AND auto_title = '' AND typed_title = ''
		  AND title_asked_at <= ? - MIN(? << MIN(MAX(title_failures - 1, 0), 20), ?)`,
		now.Unix(), k.Team, k.Channel, k.Thread, now.Unix(), int64(wait/time.Second), int64(most/time.Second))
	if err != nil {
		return false, fmt.Errorf("claiming a pinned thread's title: %w", err)
	}
	n, err := res.RowsAffected()
	return n == 1, err
}

// NotePinnedThreadTitleFailed counts a request for k's title that ended
// with no title, so the next claim waits twice as long. It moves no
// version.
func (db *DB) NotePinnedThreadTitleFailed(k pinned.Key) error {
	k = storedKey(k) // threadworkspace_fork.go
	_, err := db.conn.Exec(`
		UPDATE agent_thread_marks SET title_failures = title_failures + 1
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		k.Team, k.Channel, k.Thread)
	if err != nil {
		return fmt.Errorf("noting a pinned thread's failed title: %w", err)
	}
	return nil
}

// SavePinnedThreadAutoTitle stores the model's title for k and moves the
// version when the row's titles changed. asked says the reader asked for
// it by name (Auto rename): it replaces any title, his typed one too,
// which it clears. Otherwise it lands only on a thread with no model
// title, and under a typed one, which still shows. changed says the row
// took it.
func (db *DB) SavePinnedThreadAutoTitle(k pinned.Key, title string, asked bool) (changed bool, err error) {
	k = storedKey(k) // threadworkspace_fork.go
	err = db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		stmt := `UPDATE agent_thread_marks SET auto_title = ?1, typed_title = ''
			WHERE workspace_id = ?2 AND channel_id = ?3 AND thread_ts = ?4
			  AND (auto_title, typed_title) IS NOT (?1, '')`
		if !asked {
			stmt = `UPDATE agent_thread_marks SET auto_title = ?1
				WHERE workspace_id = ?2 AND channel_id = ?3 AND thread_ts = ?4 AND auto_title = '' AND ?1 <> ''`
		}
		res, err := tx.Exec(stmt, title, k.Team, k.Channel, k.Thread)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		changed = n > 0
		return changed, err
	})
	if err != nil {
		return false, fmt.Errorf("saving a pinned thread's title: %w", err)
	}
	return changed, nil
}

// SavePinnedThreadTypedTitle stores the title the reader typed for k, ""
// to take it away (the model's shows again, and with none any slk may
// ask for one at once: the claim and the failures go), and moves the
// version when the title changed. The claim and the failures are no
// reader's to see, so letting them go moves nothing.
func (db *DB) SavePinnedThreadTypedTitle(k pinned.Key, typed string) error {
	k = storedKey(k) // threadworkspace_fork.go
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE agent_thread_marks SET typed_title = ?1
			WHERE workspace_id = ?2 AND channel_id = ?3 AND thread_ts = ?4 AND typed_title <> ?1`,
			typed, k.Team, k.Channel, k.Thread)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil || typed != "" {
			return n > 0, err
		}
		_, err = tx.Exec(`
			UPDATE agent_thread_marks SET title_asked_at = 0, title_failures = 0
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			k.Team, k.Channel, k.Thread)
		return n > 0, err
	})
	if err != nil {
		return fmt.Errorf("saving a pinned thread's typed title: %w", err)
	}
	return nil
}

package cache

// Code generated from main at b1fd950b by
// internal/cache/testdata/olderslk.py; DO NOT EDIT.
//
// The older slk's store (docs/fork.md, "A thread with no Slack thread"):
// every function of the pinned threads' four tables as main had it at
// b1fd950b, before a thread could have no Slack thread, on olderDB. The
// only changes are the receiver's type and "older" before the package's
// own names the newer code still declares. olderslk_fork_test.go runs it
// against a database the newer binary wrote.

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// ---- internal/cache/agentthreadmarks.go at b1fd950b ----
// MarkAgentThread records that the user marked the thread as an agent
// thread with :agent. Marking a marked thread is a no-op.
func (db *olderDB) MarkAgentThread(workspaceID, channelID, threadTS string) error {
	err := db.markPinnedThread(workspaceID, channelID, threadTS, time.Now()) // fork: pinnedthreads_fork.go
	if err != nil {
		return fmt.Errorf("marking agent thread: %w", err)
	}
	return nil
}

// UnmarkAgentThread removes the thread's :agent mark, if any.
func (db *olderDB) UnmarkAgentThread(workspaceID, channelID, threadTS string) error {
	err := db.UnpinThread(workspaceID, channelID, threadTS) // fork: pinnedthreads_fork.go
	if err != nil {
		return fmt.Errorf("unmarking agent thread: %w", err)
	}
	return nil
}

// AgentThreadMarked reports whether the thread carries an :agent mark.
func (db *olderDB) AgentThreadMarked(workspaceID, channelID, threadTS string) (bool, error) {
	var one int
	err := db.conn.QueryRow(`
		SELECT 1
		FROM agent_thread_marks
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		workspaceID, channelID, threadTS,
	).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("querying agent thread mark: %w", err)
	}
	return true, nil
}

// ---- internal/cache/pinnedthreads_fork.go at b1fd950b ----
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
func (db *olderDB) migratePinnedThreads() error {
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
	return db.runOnce("pinned-at-from-marked-at",
		`UPDATE agent_thread_marks SET pinned_at = marked_at WHERE pinned_at = 0`)
}

// PinnedThreads is the pinned threads of workspaceID's workspace, every
// column of each, oldest pin first. A row whose pinned_at is 0, an older
// binary's :agent mark, reads as pinned at its marked_at.
func (db *olderDB) PinnedThreads(workspaceID string) ([]pinned.Pin, error) {
	rows, err := db.conn.Query(`
		SELECT channel_id, thread_ts,
		       CASE WHEN pinned_at = 0 THEN marked_at ELSE pinned_at END AS pinned,
		       settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
		       verdict_key, verdict_state, thread_group
		FROM agent_thread_marks
		WHERE workspace_id = ?
		ORDER BY pinned, channel_id, thread_ts`, workspaceID)
	if err != nil {
		return nil, fmt.Errorf("listing pinned threads: %w", err)
	}
	defer rows.Close()
	var out []pinned.Pin
	for rows.Next() {
		p := pinned.Pin{Key: pinned.Key{Team: workspaceID}}
		var pinnedAt, settled, unsettled, snooze, woke int64
		var verdict string
		if err := rows.Scan(&p.Channel, &p.Thread, &pinnedAt, &settled, &p.AutoSettled, &unsettled,
			&snooze, &p.UntilWoken, &woke, &p.VerdictKey, &verdict, &p.ThreadGroup); err != nil {
			return nil, fmt.Errorf("scanning pinned thread: %w", err)
		}
		p.PinnedAt, p.SettledAt, p.UnsettledAt = olderPinTime(pinnedAt), olderPinTime(settled), olderPinTime(unsettled)
		p.SnoozeUntil, p.WokeAt = olderPinTime(snooze), olderPinTime(woke)
		p.VerdictState = pinned.AgentState(verdict)
		out = append(out, p)
	}
	return db.withPinnedTitles(workspaceID, out, rows.Err()) // pinnedthreadtitles_fork.go
}

// SavePinnedThread writes every column of p's row, inserting it when
// the thread is not pinned, and moves the version when the row changed:
// a save of the row as stored leaves it. A new row's
// marked_at is its pinned_at, which an older binary reads as the time
// of an :agent mark. thread_group is written only on an insert (an
// unpin's Undo puts the thread back in its group): on an update a move
// keeps the group the store holds (SetPinnedThreadGroup owns it).
func (db *olderDB) SavePinnedThread(p pinned.Pin) error {
	if p.Team == "" || p.Channel == "" || p.Thread == "" {
		return fmt.Errorf("saving pinned thread: workspace, channel and thread required, got %+v", p.Key)
	}
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at,
				pinned_at, settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
				verdict_key, verdict_state, thread_group)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
			WHERE (pinned_at, settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
				verdict_key, verdict_state)
			IS NOT (excluded.pinned_at, excluded.settled_at, excluded.auto_settled, excluded.unsettled_at,
				excluded.snooze_until, excluded.until_woken, excluded.woke_at,
				excluded.verdict_key, excluded.verdict_state)`,
			p.Team, p.Channel, p.Thread, olderPinUnix(p.PinnedAt),
			olderPinUnix(p.PinnedAt), olderPinUnix(p.SettledAt), p.AutoSettled, olderPinUnix(p.UnsettledAt),
			olderPinUnix(p.SnoozeUntil), p.UntilWoken, olderPinUnix(p.WokeAt),
			p.VerdictKey, string(p.VerdictState), p.ThreadGroup)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return false, err
		}
		titled, err := olderKeepPinnedTitles(tx, p) // pinnedthreadtitles_fork.go
		return n > 0 || titled, err
	})
	if err != nil {
		return fmt.Errorf("saving pinned thread: %w", err)
	}
	return nil
}

// UnpinThread deletes the thread's row, which is also its :agent mark,
// and moves the version when there was one. Its Claude Code session's
// record notes when (PruneSessionRecords).
func (db *olderDB) UnpinThread(workspaceID, channelID, threadTS string) error {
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
		_, err = tx.Exec(`
			UPDATE pinned_thread_sessions SET unpinned_at = ?
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			time.Now().Unix(), workspaceID, channelID, threadTS)
		return true, err
	})
	if err != nil {
		return fmt.Errorf("unpinning thread: %w", err)
	}
	return nil
}

// markPinnedThread is :agent's mark (MarkAgentThread): it pins a thread
// that is not pinned, at at, and moves the version; a pinned thread
// keeps its row as it is.
func (db *olderDB) markPinnedThread(workspaceID, channelID, threadTS string, at time.Time) error {
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at, pinned_at)
			VALUES (?, ?, ?, ?, ?)`,
			workspaceID, channelID, threadTS, at.Unix(), at.Unix())
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// PinnedThreadsVersion is the number that moves with every write of
// pinned threads by any slk of this binary sharing the cache.
func (db *olderDB) PinnedThreadsVersion() (int64, error) {
	var v int64
	if err := db.conn.QueryRow(`SELECT version FROM agent_thread_marks_version WHERE id = 1`).Scan(&v); err != nil {
		return 0, fmt.Errorf("reading pinned threads version: %w", err)
	}
	return v, nil
}

// writePinnedThreads runs write in one transaction and moves the version
// in it when write reports a change, so a slk that reads the new version
// also reads the change. The transaction writes first (the version row,
// unchanged), so it takes the write lock before it reads: under another
// slk's write it waits the busy timeout, where a transaction that read
// first fails at once when it comes to write.
func (db *olderDB) writePinnedThreads(write func(*sql.Tx) (changed bool, err error)) error {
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
	if changed {
		if _, err := tx.Exec(`UPDATE agent_thread_marks_version SET version = version + 1 WHERE id = 1`); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// UpdateThreadLastReadUnlessChangedSince is UpdateThreadLastRead for a
// cursor Slack reported in its answer to a request sent at since (Unix
// seconds). A row written at or after since keeps its cursor: that write
// (a mark slk made while the request was out, or a thread_marked event)
// is newer than the answer. A write earlier in the same second also
// wins, which costs nothing: the next mark or event carries the cursor.
func (db *olderDB) UpdateThreadLastReadUnlessChangedSince(workspaceID, channelID, threadTS, lastRead string, since int64) error {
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

// olderPinUnix is t as the table stores it: Unix seconds, 0 for none.
func olderPinUnix(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.Unix()
}

// olderPinTime is olderPinUnix's inverse.
func olderPinTime(s int64) time.Time {
	if s == 0 {
		return time.Time{}
	}
	return time.Unix(s, 0)
}

// ---- internal/cache/pinnedthreadtitles_fork.go at b1fd950b ----
// A pinned thread's titles (docs/fork.md, "Pinned threads", "Titles")
// are three more columns of agent_thread_marks, each with a default, so
// an older binary's statements still work: auto_title is the model's,
// typed_title the reader's (it wins), title_asked_at the claim one slk
// takes before it asks the model (ClaimPinnedThreadTitle), and
// title_failures how many requests in a row ended with no title, which
// lengthens the wait before the next (NotePinnedThreadTitleFailed).
// SavePinnedThread's upsert does not set them, so no move erases one;
// UnpinThread deletes them with the row.
func (db *olderDB) migratePinnedThreadTitles() error {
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
func (db *olderDB) withPinnedTitles(workspaceID string, pins []pinned.Pin, err error) ([]pinned.Pin, error) {
	if err != nil || len(pins) == 0 {
		return pins, err
	}
	rows, err := db.conn.Query(`
		SELECT channel_id, thread_ts, auto_title, typed_title
		FROM agent_thread_marks
		WHERE workspace_id = ? AND (auto_title <> '' OR typed_title <> '')`, workspaceID)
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

// olderKeepPinnedTitles, inside SavePinnedThread's transaction, gives a row
// with no title p's titles: a thread unpinned and brought back by Undo
// keeps the title it had. A row with a title keeps its own. changed says
// the row took p's titles.
func olderKeepPinnedTitles(tx *sql.Tx, p pinned.Pin) (changed bool, err error) {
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
func (db *olderDB) ClaimPinnedThreadTitle(k pinned.Key, now time.Time, wait, most time.Duration) (bool, error) {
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
func (db *olderDB) NotePinnedThreadTitleFailed(k pinned.Key) error {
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
// version. asked says the reader asked for it by name (Auto rename): it
// replaces any title, his typed one too, which it clears. Otherwise it
// lands only on a thread with no model title, and under a typed one,
// which still shows. changed says it landed.
func (db *olderDB) SavePinnedThreadAutoTitle(k pinned.Key, title string, asked bool) (changed bool, err error) {
	err = db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		stmt := `UPDATE agent_thread_marks SET auto_title = ?, typed_title = ''
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`
		if !asked {
			stmt = `UPDATE agent_thread_marks SET auto_title = ?
				WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND auto_title = ''`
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
// version.
func (db *olderDB) SavePinnedThreadTypedTitle(k pinned.Key, typed string) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE agent_thread_marks SET typed_title = ?,
				title_asked_at = CASE WHEN ? = '' THEN 0 ELSE title_asked_at END,
				title_failures = CASE WHEN ? = '' THEN 0 ELSE title_failures END
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			typed, typed, typed, k.Team, k.Channel, k.Thread)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
	if err != nil {
		return fmt.Errorf("saving a pinned thread's typed title: %w", err)
	}
	return nil
}

// ---- internal/cache/pinnedverdicts_fork.go at b1fd950b ----
// A pinned thread's verdict (docs/fork.md, "Pinned threads", "One
// verdict per message") is asked once among the slks sharing the cache:
// verdict_asked_key is the message the claim is for and
// verdict_asked_at when it was taken (ClaimPinnedThreadVerdict). Two
// more columns of agent_thread_marks, each with a default, so an older
// binary's statements still work.
func (db *olderDB) migratePinnedThreadVerdicts() error {
	for _, col := range []string{
		`verdict_asked_key TEXT NOT NULL DEFAULT ''`,
		`verdict_asked_at INTEGER NOT NULL DEFAULT 0`,
	} {
		if err := db.addColumn(`ALTER TABLE agent_thread_marks ADD COLUMN ` + col); err != nil {
			return err
		}
	}
	return nil
}

// olderPinnedVerdictClaim is what ClaimPinnedThreadVerdict found.
type olderPinnedVerdictClaim struct {
	Pinned  bool   // the thread is pinned: false, and the claim is not the store's to give
	Verdict string // the stored verdict on the message, "" while there is none
	Claimed bool   // this slk asks the judge
}

// ClaimPinnedThreadVerdict claims the judge's request for message key of
// k for this slk: one slk among those sharing the cache wins it, unless
// the store has the message's verdict already. A claim older than stale
// (its slk quit, or hung) or let go (ReleasePinnedThreadVerdict) can be
// taken again. It moves no version: nothing shown changes.
func (db *olderDB) ClaimPinnedThreadVerdict(k pinned.Key, key string, now time.Time, stale time.Duration) (olderPinnedVerdictClaim, error) {
	res, err := db.conn.Exec(`
		UPDATE agent_thread_marks SET verdict_asked_key = ?, verdict_asked_at = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?
		  AND NOT (verdict_key = ? AND verdict_state <> '')
		  AND (verdict_asked_key <> ? OR verdict_asked_at <= ?)`,
		key, now.Unix(), k.Team, k.Channel, k.Thread, key, key, now.Unix()-int64(stale/time.Second))
	if err != nil {
		return olderPinnedVerdictClaim{}, fmt.Errorf("claiming a pinned thread's verdict: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 1 {
		return olderPinnedVerdictClaim{Pinned: true, Claimed: err == nil}, err
	}
	var storedKey, state string
	err = db.conn.QueryRow(`
		SELECT verdict_key, verdict_state FROM agent_thread_marks
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		k.Team, k.Channel, k.Thread).Scan(&storedKey, &state)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return olderPinnedVerdictClaim{}, nil
	case err != nil:
		return olderPinnedVerdictClaim{}, fmt.Errorf("reading a pinned thread's verdict: %w", err)
	}
	c := olderPinnedVerdictClaim{Pinned: true}
	if storedKey == key {
		c.Verdict = state
	}
	return c, nil
}

// ReleasePinnedThreadVerdict lets go of this slk's claim on message key
// of k, after a request that ended with no verdict, so the next claim
// (another slk's, or this one's second ask) wins at once. It moves no
// version.
func (db *olderDB) ReleasePinnedThreadVerdict(k pinned.Key, key string) error {
	_, err := db.conn.Exec(`
		UPDATE agent_thread_marks SET verdict_asked_at = 0
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND verdict_asked_key = ?`,
		k.Team, k.Channel, k.Thread, key)
	if err != nil {
		return fmt.Errorf("releasing a pinned thread's verdict: %w", err)
	}
	return nil
}

// ---- internal/cache/pinnedthreadgroups_fork.go at b1fd950b ----
// Thread groups (docs/fork.md, "Thread groups"): named sets of pinned
// threads. A group is a row of pinned_thread_groups; a pinned thread's
// group is its row's thread_group (0 for none), so unpinning a thread,
// which deletes its row, takes it out of its group in this binary and in
// an older one alike. Both are additions an older binary never reads:
// its statements on agent_thread_marks name their columns, so they leave
// thread_group as it is (an update) or at its default (an insert).
//
// Every write goes through writePinnedThreads, so it moves the version
// once and every slk sharing the cache reads it. A group no pinned thread
// is in is not listed, and the next group write deletes it. Ids never
// come back (AUTOINCREMENT): a row restored with an old group's id never
// lands in a newer group.

var (
	olderErrThreadGroupNotPinned = errors.New("that thread is not pinned")
	olderErrThreadGroupGone      = errors.New("that group is gone")
)

// migrateThreadGroups adds the group column and table. It runs after
// migratePinnedThreads made agent_thread_marks' pinned columns.
func (db *olderDB) migrateThreadGroups() error {
	if err := db.addColumn(`ALTER TABLE agent_thread_marks ADD COLUMN thread_group INTEGER NOT NULL DEFAULT 0`); err != nil {
		return err
	}
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS pinned_thread_groups (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			workspace_id TEXT NOT NULL,
			name TEXT NOT NULL,
			icon TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`)
	return err
}

// PinnedThreadGroups is workspaceID's groups that hold a pinned thread,
// by name (case ignored), then id.
func (db *olderDB) PinnedThreadGroups(workspaceID string) ([]pinned.ThreadGroup, error) {
	rows, err := db.conn.Query(`
		SELECT id, name, icon FROM pinned_thread_groups g
		WHERE workspace_id = ? AND EXISTS (
			SELECT 1 FROM agent_thread_marks m WHERE m.workspace_id = g.workspace_id AND m.thread_group = g.id)
		ORDER BY id`, workspaceID)
	if err != nil {
		return nil, fmt.Errorf("listing thread groups: %w", err)
	}
	defer rows.Close()
	var out []pinned.ThreadGroup
	for rows.Next() {
		g := pinned.ThreadGroup{Team: workspaceID}
		if err := rows.Scan(&g.ID, &g.Name, &g.Icon); err != nil {
			return nil, fmt.Errorf("scanning thread group: %w", err)
		}
		out = append(out, g)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	olderSortThreadGroups(out)
	return out, nil
}

// olderSortThreadGroups orders gs by name, case ignored, then by id.
func olderSortThreadGroups(gs []pinned.ThreadGroup) {
	sort.SliceStable(gs, func(i, j int) bool {
		a, b := strings.ToLower(gs[i].Name), strings.ToLower(gs[j].Name)
		return a < b
	})
}

// SetPinnedThreadGroup puts the pinned thread k in group (0: out of its
// group). A thread that is not pinned, or a group of another workspace
// or gone, is refused. Putting it where it is changes nothing.
func (db *olderDB) SetPinnedThreadGroup(k pinned.Key, group int64) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if group != 0 {
			if err := olderThreadGroupExists(tx, k.Team, group); err != nil {
				return false, err
			}
		}
		changed, err := olderSetThreadGroup(tx, k, group)
		if err != nil {
			return false, err
		}
		return changed, olderDropEmptyThreadGroups(tx, k.Team)
	})
	if err != nil {
		return fmt.Errorf("setting thread group: %w", err)
	}
	return nil
}

// NewPinnedThreadGroup puts the pinned thread k in the group named name:
// a listed group of its workspace with that name (case ignored), else a
// new one, made now. It answers the group's id.
func (db *olderDB) NewPinnedThreadGroup(k pinned.Key, name string, now time.Time) (int64, error) {
	var id int64
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		var pinnedNow int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			k.Team, k.Channel, k.Thread).Scan(&pinnedNow); err != nil {
			return false, err
		}
		if pinnedNow == 0 {
			return false, olderErrThreadGroupNotPinned
		}
		rows, err := tx.Query(`
			SELECT id, name FROM pinned_thread_groups g WHERE workspace_id = ? AND EXISTS (
				SELECT 1 FROM agent_thread_marks m WHERE m.workspace_id = g.workspace_id AND m.thread_group = g.id)
			ORDER BY id`, k.Team)
		if err != nil {
			return false, err
		}
		for rows.Next() {
			var gid int64
			var gname string
			if err := rows.Scan(&gid, &gname); err != nil {
				rows.Close()
				return false, err
			}
			if id == 0 && strings.EqualFold(gname, name) {
				id = gid
			}
		}
		rows.Close()
		made := id == 0
		if made {
			res, err := tx.Exec(`INSERT INTO pinned_thread_groups (workspace_id, name, icon, created_at) VALUES (?, ?, '', ?)`,
				k.Team, name, now.Unix())
			if err != nil {
				return false, err
			}
			if id, err = res.LastInsertId(); err != nil {
				return false, err
			}
		}
		moved, err := olderSetThreadGroup(tx, k, id)
		if err != nil {
			return false, err
		}
		return made || moved, olderDropEmptyThreadGroups(tx, k.Team)
	})
	if err != nil {
		return 0, fmt.Errorf("making thread group: %w", err)
	}
	return id, nil
}

// EditPinnedThreadGroup gives g's group g's name and icon.
func (db *olderDB) EditPinnedThreadGroup(g pinned.ThreadGroup) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if err := olderThreadGroupExists(tx, g.Team, g.ID); err != nil {
			return false, err
		}
		res, err := tx.Exec(`UPDATE pinned_thread_groups SET name = ?, icon = ? WHERE workspace_id = ? AND id = ? AND (name != ? OR icon != ?)`,
			g.Name, g.Icon, g.Team, g.ID, g.Name, g.Icon)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
	if err != nil {
		return fmt.Errorf("editing thread group: %w", err)
	}
	return nil
}

// UngroupPinnedThreads takes every thread out of workspaceID's group id
// and deletes the group; the threads stay pinned.
func (db *olderDB) UngroupPinnedThreads(workspaceID string, id int64) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if err := olderThreadGroupExists(tx, workspaceID, id); err != nil {
			return false, err
		}
		if _, err := tx.Exec(`UPDATE agent_thread_marks SET thread_group = 0 WHERE workspace_id = ? AND thread_group = ?`, workspaceID, id); err != nil {
			return false, err
		}
		return true, olderDropEmptyThreadGroups(tx, workspaceID)
	})
	if err != nil {
		return fmt.Errorf("ungrouping threads: %w", err)
	}
	return nil
}

// olderThreadGroupExists refuses a group that is not team's or is not listed.
func olderThreadGroupExists(tx *sql.Tx, team string, id int64) error {
	var n int
	if err := tx.QueryRow(`
		SELECT COUNT(*) FROM pinned_thread_groups g WHERE workspace_id = ? AND id = ? AND EXISTS (
			SELECT 1 FROM agent_thread_marks m WHERE m.workspace_id = g.workspace_id AND m.thread_group = g.id)`,
		team, id).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return olderErrThreadGroupGone
	}
	return nil
}

// olderSetThreadGroup writes k's thread_group, refusing a thread not pinned.
func olderSetThreadGroup(tx *sql.Tx, k pinned.Key, group int64) (bool, error) {
	var was int64
	err := tx.QueryRow(`SELECT thread_group FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		k.Team, k.Channel, k.Thread).Scan(&was)
	if errors.Is(err, sql.ErrNoRows) {
		return false, olderErrThreadGroupNotPinned
	}
	if err != nil || was == group {
		return false, err
	}
	_, err = tx.Exec(`UPDATE agent_thread_marks SET thread_group = ? WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		group, k.Team, k.Channel, k.Thread)
	return err == nil, err
}

// olderDropEmptyThreadGroups deletes team's groups no pinned thread is in.
// They are not listed, so this changes nothing a reader sees.
func olderDropEmptyThreadGroups(tx *sql.Tx, team string) error {
	_, err := tx.Exec(`
		DELETE FROM pinned_thread_groups WHERE workspace_id = ? AND id NOT IN (
			SELECT thread_group FROM agent_thread_marks WHERE workspace_id = ?)`, team, team)
	return err
}

// ---- internal/cache/sessionoptions_fork.go at b1fd950b ----
// Each pinned thread's Claude Code session options, as the reader chose
// them in the page's session panel (docs/fork.md, "The session's
// options"): names from internal/claudesession's tables, which slk
// checks again before a session starts with them. A table of its own
// beside agent_thread_marks, keyed like it, so the pins' own columns and
// an older binary's writes are untouched; unpinning keeps the row, and
// the thread pinned again starts with it.
func (db *olderDB) migrateSessionOptions() error {
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS pinned_thread_session_options (
			workspace_id TEXT NOT NULL,
			channel_id TEXT NOT NULL,
			thread_ts TEXT NOT NULL,
			model TEXT NOT NULL,
			effort TEXT NOT NULL,
			permission_mode TEXT NOT NULL,
			where_to_run TEXT NOT NULL,
			PRIMARY KEY (workspace_id, channel_id, thread_ts)
		)`)
	if err != nil {
		return err
	}
	// Claude in Chrome came later: '' is no choice, the default.
	return db.addColumn(`ALTER TABLE pinned_thread_session_options ADD COLUMN chrome TEXT NOT NULL DEFAULT ''`)
}

// SessionOptions is the thread's options; ok is false when it has none.
func (db *olderDB) SessionOptions(workspaceID, channelID, threadTS string) (model, effort, mode, where, chrome string, ok bool, err error) {
	err = db.conn.QueryRow(`
		SELECT model, effort, permission_mode, where_to_run, chrome FROM pinned_thread_session_options
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`, workspaceID, channelID, threadTS).Scan(&model, &effort, &mode, &where, &chrome)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", "", "", "", false, nil
	}
	return model, effort, mode, where, chrome, err == nil, err
}

// olderSessionOptionColumns is the column of each option, the one a write
// changes.
var olderSessionOptionColumns = map[string]string{"model": "model", "effort": "effort", "mode": "permission_mode", "where": "where_to_run", "chrome": "chrome"}

// SaveSessionOption keeps one option of the thread's options: a thread
// with no row gets all four (the others as slk holds them), a thread with
// one gets only that option's column, so another slk's change of another
// option stays. It moves the pins' version, which every slk on the cache
// polls, so each reads the thread's options again.
func (db *olderDB) SaveSessionOption(workspaceID, channelID, threadTS, option, model, effort, mode, where, chrome string) error {
	col, ok := olderSessionOptionColumns[option]
	if !ok {
		return fmt.Errorf("no session option %q", option)
	}
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		_, err := tx.Exec(`
			INSERT INTO pinned_thread_session_options (workspace_id, channel_id, thread_ts, model, effort, permission_mode, where_to_run, chrome)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET `+col+` = excluded.`+col,
			workspaceID, channelID, threadTS, model, effort, mode, where, chrome)
		return err == nil, err
	})
}

// ---- internal/cache/claudesessions_fork.go at b1fd950b ----
// Each pinned thread's latest Claude Code session (docs/fork.md, "A
// session belongs to its pinned thread"): its id, where it runs, the
// options it runs with, its state, and the last items its panel showed,
// so slk shows it after a restart and Continue resumes it. A table of its
// own beside agent_thread_marks, keyed like it; a new session of the
// thread replaces the row. Unpinning keeps it for the unpin's Undo and
// notes when (unpinned_at); PruneSessionRecords deletes it after.
func (db *olderDB) migrateClaudeSessions() error {
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS pinned_thread_sessions (
			workspace_id TEXT NOT NULL,
			channel_id TEXT NOT NULL,
			thread_ts TEXT NOT NULL,
			session_id TEXT NOT NULL,
			folder TEXT NOT NULL,
			worktree TEXT NOT NULL,
			model TEXT NOT NULL,
			effort TEXT NOT NULL,
			permission_mode TEXT NOT NULL,
			chrome TEXT NOT NULL,
			started_at INTEGER NOT NULL,
			state TEXT NOT NULL,
			state_at INTEGER NOT NULL,
			ended_why TEXT NOT NULL,
			items_json BLOB NOT NULL DEFAULT '',
			items_run TEXT NOT NULL DEFAULT '',
			items_n INTEGER NOT NULL DEFAULT 0,
			unpinned_at INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (workspace_id, channel_id, thread_ts)
		)`)
	if err != nil {
		return err
	}
	// A table an earlier build of this branch made lacks it.
	return db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN unpinned_at INTEGER NOT NULL DEFAULT 0`)
}

// SessionRecords is every pinned thread's latest session in workspaceID,
// without its items (SessionItems).
func (db *olderDB) SessionRecords(workspaceID string) ([]claudesession.Record, error) {
	rows, err := db.conn.Query(`
		SELECT channel_id, thread_ts, session_id, folder, worktree, model, effort, permission_mode, chrome,
			started_at, state, state_at, ended_why, items_run, items_n
		FROM pinned_thread_sessions WHERE workspace_id = ?
		ORDER BY channel_id, thread_ts`, workspaceID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []claudesession.Record
	for rows.Next() {
		r := claudesession.Record{Team: workspaceID}
		var started, stateAt int64
		var state string
		if err := rows.Scan(&r.Channel, &r.Thread, &r.SessionID, &r.Folder, &r.Worktree, &r.Options.Model, &r.Options.Effort,
			&r.Options.Mode, &r.Options.Chrome, &started, &state, &stateAt, &r.Ended, &r.ItemsRun, &r.ItemsN); err != nil {
			return nil, err
		}
		r.Options.Where = "folder"
		if r.Worktree != "" {
			r.Options.Where = "worktree"
		}
		r.State, r.StartedAt, r.StateAt = pinned.SessionState(state), time.Unix(started, 0), time.Unix(stateAt, 0)
		out = append(out, r)
	}
	return out, rows.Err()
}

// SaveSessionRecord keeps r as its thread's latest session. A record of
// a new session replaces the one before and its items. A write that
// changes the row moves the pins' version, which every slk on the cache
// polls, so each shows the session's state; one that changes nothing
// leaves it.
func (db *olderDB) SaveSessionRecord(r claudesession.Record) error {
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			INSERT INTO pinned_thread_sessions (workspace_id, channel_id, thread_ts, session_id, folder, worktree,
				model, effort, permission_mode, chrome, started_at, state, state_at, ended_why)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET
				items_json = CASE WHEN session_id = excluded.session_id THEN items_json ELSE '' END,
				items_run = CASE WHEN session_id = excluded.session_id THEN items_run ELSE '' END,
				items_n = CASE WHEN session_id = excluded.session_id THEN items_n ELSE 0 END,
				session_id = excluded.session_id, folder = excluded.folder, worktree = excluded.worktree,
				model = excluded.model, effort = excluded.effort, permission_mode = excluded.permission_mode,
				chrome = excluded.chrome, started_at = excluded.started_at, state = excluded.state,
				state_at = excluded.state_at, ended_why = excluded.ended_why
			WHERE (session_id, folder, worktree, model, effort, permission_mode, chrome, started_at, state, state_at, ended_why)
				IS NOT (excluded.session_id, excluded.folder, excluded.worktree, excluded.model, excluded.effort,
				excluded.permission_mode, excluded.chrome, excluded.started_at, excluded.state, excluded.state_at, excluded.ended_why)`,
			r.Team, r.Channel, r.Thread, r.SessionID, r.Folder, r.Worktree, r.Options.Model, r.Options.Effort, r.Options.Mode,
			r.Options.Chrome, r.StartedAt.Unix(), string(r.State), r.StateAt.Unix(), r.Ended)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// SaveSessionState keeps where session sessionID of the thread is: its
// state and when it began, and why it ended ("" while it runs). Its
// options and the rest of the row stay as written: another slk on the
// cache writes them, and a copy of them here may be older. Moves the
// version when it changes the row.
func (db *olderDB) SaveSessionState(workspaceID, channelID, threadTS, sessionID string, state pinned.SessionState, stateAt time.Time, ended string) error {
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE pinned_thread_sessions SET state = ?, state_at = ?, ended_why = ?
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ?
				AND (state, state_at, ended_why) IS NOT (?, ?, ?)`,
			string(state), stateAt.Unix(), ended, workspaceID, channelID, threadTS, sessionID, string(state), stateAt.Unix(), ended)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// SaveSessionRecordOption keeps one option of session sessionID of the thread
// (model, effort, mode or chrome), as claude took it or the reader chose
// it while the session is stopped. Moves the version when it changes.
func (db *olderDB) SaveSessionRecordOption(workspaceID, channelID, threadTS, sessionID string, opt claudesession.Option, value string) error {
	column := map[claudesession.Option]string{claudesession.OptionModel: "model", claudesession.OptionEffort: "effort",
		claudesession.OptionMode: "permission_mode", claudesession.OptionChrome: "chrome"}[opt]
	if column == "" {
		return errors.New("a session's " + string(opt) + " is set when it starts")
	}
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE pinned_thread_sessions SET `+column+` = ?
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ? AND `+column+` IS NOT ?`,
			value, workspaceID, channelID, threadTS, sessionID, value)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// PruneSessionRecords deletes the records slk no longer shows or can
// continue: a thread's unpinned before unpinnedBefore (its unpin is past
// Undo) and not pinned again, and any that ended (a slk saw why) with
// its state unmoved since idleBefore (Claude Code deletes its own session
// files after 30 days, so Continue could not work). A session that may
// still run (no slk saw it end) keeps its record however old: deleting it
// would leave its later writes nothing to change. Moves the version when
// it deletes one.
func (db *olderDB) PruneSessionRecords(unpinnedBefore, idleBefore time.Time) error {
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			DELETE FROM pinned_thread_sessions
			WHERE (state_at < ? AND ended_why <> '')
				OR (unpinned_at > 0 AND unpinned_at < ? AND NOT EXISTS (
					SELECT 1 FROM agent_thread_marks m
					WHERE m.workspace_id = pinned_thread_sessions.workspace_id
						AND m.channel_id = pinned_thread_sessions.channel_id
						AND m.thread_ts = pinned_thread_sessions.thread_ts))`,
			idleBefore.Unix(), unpinnedBefore.Unix())
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// SaveSessionItems keeps the items the panel of session sessionID shows
// (claudesession.EncodeItems), with the run and N of the last host event
// in them, while it is its thread's latest. It moves no version: the
// items change with every line, and only a restart reads them.
func (db *olderDB) SaveSessionItems(workspaceID, channelID, threadTS, sessionID string, items []byte, run string, n uint64) error {
	_, err := db.conn.Exec(`
		UPDATE pinned_thread_sessions SET items_json = ?, items_run = ?, items_n = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ?`,
		items, run, n, workspaceID, channelID, threadTS, sessionID)
	return err
}

// SessionItems is the items kept of session sessionID of the thread;
// none when it is not the thread's latest.
func (db *olderDB) SessionItems(workspaceID, channelID, threadTS, sessionID string) ([]byte, error) {
	var b []byte
	err := db.conn.QueryRow(`
		SELECT items_json FROM pinned_thread_sessions
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ?`,
		workspaceID, channelID, threadTS, sessionID).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return b, err
}

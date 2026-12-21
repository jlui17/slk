package cache

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// A pinned thread's verdict (docs/fork.md, "Pinned threads", "One
// verdict per message") is asked once among the slks sharing the cache:
// verdict_asked_key is the message the claim is for and
// verdict_asked_at when it was taken (ClaimPinnedThreadVerdict). Two
// more columns of agent_thread_marks, each with a default, so an older
// binary's statements still work.
func (db *DB) migratePinnedThreadVerdicts() error {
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

// PinnedVerdictClaim is what ClaimPinnedThreadVerdict found.
type PinnedVerdictClaim struct {
	Pinned  bool   // the thread is pinned: false, and the claim is not the store's to give
	Verdict string // the stored verdict on the message, "" while there is none
	Claimed bool   // this slk asks the judge
}

// ClaimPinnedThreadVerdict claims the judge's request for message key of
// k for this slk: one slk among those sharing the cache wins it, unless
// the store has the message's verdict already. A claim older than stale
// (its slk quit, or hung) or let go (ReleasePinnedThreadVerdict) can be
// taken again. It moves no version: nothing shown changes.
func (db *DB) ClaimPinnedThreadVerdict(k pinned.Key, key string, now time.Time, stale time.Duration) (PinnedVerdictClaim, error) {
	res, err := db.conn.Exec(`
		UPDATE agent_thread_marks SET verdict_asked_key = ?, verdict_asked_at = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?
		  AND NOT (verdict_key = ? AND verdict_state <> '')
		  AND (verdict_asked_key <> ? OR verdict_asked_at <= ?)`,
		key, now.Unix(), k.Team, k.Channel, k.Thread, key, key, now.Unix()-int64(stale/time.Second))
	if err != nil {
		return PinnedVerdictClaim{}, fmt.Errorf("claiming a pinned thread's verdict: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 1 {
		return PinnedVerdictClaim{Pinned: true, Claimed: err == nil}, err
	}
	var storedKey, state string
	err = db.conn.QueryRow(`
		SELECT verdict_key, verdict_state FROM agent_thread_marks
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		k.Team, k.Channel, k.Thread).Scan(&storedKey, &state)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return PinnedVerdictClaim{}, nil
	case err != nil:
		return PinnedVerdictClaim{}, fmt.Errorf("reading a pinned thread's verdict: %w", err)
	}
	c := PinnedVerdictClaim{Pinned: true}
	if storedKey == key {
		c.Verdict = state
	}
	return c, nil
}

// ReleasePinnedThreadVerdict lets go of this slk's claim on message key
// of k, after a request that ended with no verdict, so the next claim
// (another slk's, or this one's second ask) wins at once. It moves no
// version.
func (db *DB) ReleasePinnedThreadVerdict(k pinned.Key, key string) error {
	_, err := db.conn.Exec(`
		UPDATE agent_thread_marks SET verdict_asked_at = 0
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND verdict_asked_key = ?`,
		k.Team, k.Channel, k.Thread, key)
	if err != nil {
		return fmt.Errorf("releasing a pinned thread's verdict: %w", err)
	}
	return nil
}

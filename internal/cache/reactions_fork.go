package cache

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"
)

// reactionRemovalKeep is how long a counted removal stays in
// counted_reaction_removals. Every slk applies a reaction event within
// moments of the others, so a minute is far more than any lags; kept
// longer, a removal after an add this machine never saw (it was
// offline) would be taken for a repeat.
const reactionRemovalKeep = time.Minute

// ApplyReactionEvent applies one reaction event to the stored reaction
// of emoji on the message, keeping one entry per user: an add puts the
// user on the list and adds one unless the list names them already; a
// removal takes the user off and takes one off, also for a user the
// list does not name while the count is more than the list (Slack cuts
// a busy reaction's list short). A row an earlier build stored once per
// slk is first cut back to one entry per user, taking the repeats off
// its count.
//
// Every slk on the machine shares this cache and gets every reaction
// event, so the call comes once per slk, at about the same moment. The
// transaction writes before it reads, so it holds the write lock from
// its first statement (under another slk's write it waits the busy
// timeout) and reads what every earlier event left: a count read before
// the lock would be written back over another slk's change.
//
// A removal counts once. The stored reaction cannot tell a repeat from
// a new removal, since a user the list does not name may still hold the
// reaction. So counted_reaction_removals records each removal counted,
// in the same transaction as the count it changes, until the user
// reacts again or reactionRemovalKeep passes.
//
// skipUnlistedRemoval leaves a removal by a user the list does not name
// uncounted and unrecorded: upstream's rule on a grid, where a sibling
// session's copy of the event may already have taken it off; the count
// heals at the next history fetch.
func (db *DB) ApplyReactionEvent(channelID, messageTS, emoji, userID string, remove, skipUnlistedRemoval bool) error {
	tx, err := db.conn.Begin()
	if err != nil {
		return fmt.Errorf("applying reaction event: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck

	now := time.Now()
	if _, err := tx.Exec(`DELETE FROM counted_reaction_removals WHERE counted_at < ?`, now.Add(-reactionRemovalKeep).Unix()); err != nil {
		return fmt.Errorf("pruning counted reaction removals: %w", err)
	}

	var stored []string
	var storedJSON string
	var count int
	err = tx.QueryRow(`
		SELECT user_ids, count FROM reactions
		WHERE message_ts = ? AND channel_id = ? AND emoji = ?`,
		messageTS, channelID, emoji).Scan(&storedJSON, &count)
	found := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("reading reaction: %w", err)
	}
	if found {
		if err := json.Unmarshal([]byte(storedJSON), &stored); err != nil {
			return fmt.Errorf("unmarshal user_ids: %w", err)
		}
	}
	var users []string
	for _, id := range stored {
		if !slices.Contains(users, id) {
			users = append(users, id)
		}
	}
	count -= len(stored) - len(users)
	listed := slices.Index(users, userID)

	if remove {
		if !found || (listed < 0 && skipUnlistedRemoval) {
			return nil
		}
		res, err := tx.Exec(`
			INSERT OR IGNORE INTO counted_reaction_removals (channel_id, message_ts, emoji, user_id, counted_at)
			VALUES (?, ?, ?, ?, ?)`, channelID, messageTS, emoji, userID, now.Unix())
		if err != nil {
			return fmt.Errorf("recording reaction removal: %w", err)
		}
		if n, err := res.RowsAffected(); err != nil || n == 0 {
			return err
		}
		if listed >= 0 {
			users = slices.Delete(users, listed, listed+1)
			count--
		} else if count > len(users) {
			count--
		}
	} else {
		if _, err := tx.Exec(`
			DELETE FROM counted_reaction_removals
			WHERE channel_id = ? AND message_ts = ? AND emoji = ? AND user_id = ?`,
			channelID, messageTS, emoji, userID); err != nil {
			return fmt.Errorf("forgetting reaction removal: %w", err)
		}
		if listed < 0 {
			users = append(users, userID)
			count++
		}
	}

	if count <= 0 {
		_, err = tx.Exec(`
			DELETE FROM reactions
			WHERE message_ts = ? AND channel_id = ? AND emoji = ?`,
			messageTS, channelID, emoji)
	} else {
		var usersJSON []byte
		if usersJSON, err = json.Marshal(users); err != nil {
			return fmt.Errorf("marshal user_ids: %w", err)
		}
		_, err = tx.Exec(`
			INSERT INTO reactions (message_ts, channel_id, emoji, user_ids, count)
			VALUES (?, ?, ?, ?, ?)
			ON CONFLICT(message_ts, channel_id, emoji)
			DO UPDATE SET user_ids = excluded.user_ids, count = excluded.count`,
			messageTS, channelID, emoji, string(usersJSON), count)
	}
	if err != nil {
		return fmt.Errorf("writing reaction: %w", err)
	}
	return tx.Commit()
}

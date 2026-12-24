package cache

import (
	"fmt"
	"strconv"
	"strings"
)

// countedMentionsKeep is how long, in seconds of message ts, a counted
// message stays in counted_mentions. Every slk applies a message event
// within moments of the others, so a day is far more than any lags.
const countedMentionsKeep = 24 * 60 * 60

// CountChannelMention adds one to the channel's mention count for the
// message at ts, once however many times it is called for that message.
// Every slk on the machine shares this cache and gets every message
// event, so the call comes once per slk. counted_mentions records each
// message counted and outlives a read (SetChannelMentionCount), so a
// slk that applies the message after the channel was read does not
// badge it again.
func (db *DB) CountChannelMention(channelID, ts string) error {
	tx, err := db.conn.Begin()
	if err != nil {
		return fmt.Errorf("counting channel mention: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck

	res, err := tx.Exec(`INSERT OR IGNORE INTO counted_mentions (channel_id, ts) VALUES (?, ?)`, channelID, ts)
	if err != nil {
		return fmt.Errorf("counting channel mention: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return err
	}
	if _, err := tx.Exec(`UPDATE channels SET mention_count = mention_count + 1 WHERE id = ?`, channelID); err != nil {
		return fmt.Errorf("counting channel mention: %w", err)
	}
	if _, err := tx.Exec(`DELETE FROM counted_mentions WHERE channel_id = ? AND ts < ?`, channelID, countedMentionsCutoff(ts)); err != nil {
		return fmt.Errorf("pruning counted mentions: %w", err)
	}
	return tx.Commit()
}

// UncountChannelMention takes off the channel's mention count the one
// CountChannelMention added for the message at ts, which Slack deleted,
// when the reader has not read it: ts is past the channel's
// last_read_ts. It answers whether the count went down.
//
// Once, however many slks apply the deletion: the message's row in
// counted_mentions goes with the count, and a slk that finds no row
// takes nothing off. A message already read keeps its row, so a slk
// that applies the message late still does not badge it. The count
// stops at zero, where Slack's own count was written lower since.
func (db *DB) UncountChannelMention(channelID, ts string) (bool, error) {
	tx, err := db.conn.Begin()
	if err != nil {
		return false, fmt.Errorf("uncounting channel mention: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck

	res, err := tx.Exec(`DELETE FROM counted_mentions WHERE channel_id = ? AND ts = ?
		AND ts > (SELECT last_read_ts FROM channels WHERE id = ?)`, channelID, ts, channelID)
	if err != nil {
		return false, fmt.Errorf("uncounting channel mention: %w", err)
	}
	if n, err := res.RowsAffected(); err != nil || n == 0 {
		return false, err
	}
	res, err = tx.Exec(`UPDATE channels SET mention_count = mention_count - 1 WHERE id = ? AND mention_count > 0`, channelID)
	if err != nil {
		return false, fmt.Errorf("uncounting channel mention: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n > 0, tx.Commit()
}

// countedMentionsCutoff is the ts countedMentionsKeep before ts. Slack
// ts values share one width ("1700000000.000100"), so they compare as
// strings, and the bare seconds sort before every ts of that second.
func countedMentionsCutoff(ts string) string {
	sec, _, _ := strings.Cut(ts, ".")
	n, err := strconv.ParseInt(sec, 10, 64)
	if err != nil {
		return ""
	}
	return strconv.FormatInt(n-countedMentionsKeep, 10)
}

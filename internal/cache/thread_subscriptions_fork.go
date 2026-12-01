package cache

import (
	"database/sql"
	"errors"
	"fmt"
)

// ThreadNewestActivity returns the ts of the newest cached message in a
// thread, parent row included, or "" when none is cached. The agent
// thread sidebar compares a thread_marked cursor against it to tell a
// read from a mark-unread; its thread is open or live-cached, so the
// cache holds the newest reply.
func (db *DB) ThreadNewestActivity(channelID, threadTS string) (string, error) {
	var newest string
	if err := db.conn.QueryRow(threadNewestActivityQuery, channelID, threadTS, threadTS).Scan(&newest); err != nil {
		return "", fmt.Errorf("querying thread newest activity: %w", err)
	}
	return newest, nil
}

// The unary + on channel_id keeps SQLite on the thread_ts and ts
// indexes instead of reading every cached message in the channel.
const threadNewestActivityQuery = `
SELECT COALESCE((SELECT MAX(ts) FROM messages
                 WHERE +channel_id = ? AND (thread_ts = ? OR ts = ?) AND is_deleted = 0), '')
`

// ThreadSubscriptionState returns a thread's thread_subscriptions row:
// known is false when there is none, which says nothing about whether
// the user follows the thread (see the table's doc); otherwise active
// is the row's subscription flag.
func (db *DB) ThreadSubscriptionState(workspaceID, channelID, threadTS string) (active, known bool, err error) {
	const q = `SELECT active FROM thread_subscriptions
WHERE workspace_id=? AND channel_id=? AND thread_ts=?`
	var a int
	err = db.conn.QueryRow(q, workspaceID, channelID, threadTS).Scan(&a)
	if errors.Is(err, sql.ErrNoRows) {
		return false, false, nil
	}
	if err != nil {
		return false, false, fmt.Errorf("reading thread subscription: %w", err)
	}
	return a == 1, true, nil
}

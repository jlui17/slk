package cache

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/gammons/slk/internal/core"
)

// The page's Inbox (internal/ui/threadpage_inbox_fork.go) reads what
// waits for the reader from what the cache already holds: the messages
// counted as addressed to them, what they wrote, what they reacted to,
// and the rows they marked done by hand. Every query reads one window
// of ts values, so it costs what that window holds, not the cache.

// inboxDoneKeep is how long a row marked done is remembered, in seconds.
// Its ask is older than the Inbox's window long before then.
const inboxDoneKeep = 7 * 24 * 60 * 60

// InboxAsks is every message counted as addressed to the reader
// (counted_mentions: a mention in a channel, any message in a direct
// message) in the workspace's conversations, at or after since, oldest
// first, with its author and text when the cache holds the message. A
// message deleted since is left out.
func (db *DB) InboxAsks(workspaceID, since string) ([]core.InboxMessage, error) {
	rows, err := db.conn.Query(`
		SELECT cm.channel_id, c.type, cm.ts, COALESCE(m.thread_ts, ''), COALESCE(m.user_id, ''), COALESCE(m.text, '')
		FROM counted_mentions cm
		JOIN channels c ON c.id = cm.channel_id AND c.workspace_id = ?
		LEFT JOIN messages m ON m.channel_id = cm.channel_id AND m.ts = cm.ts
		WHERE cm.ts >= ? AND COALESCE(m.is_deleted, 0) = 0
		ORDER BY cm.ts`, workspaceID, since)
	if err != nil {
		return nil, fmt.Errorf("reading inbox asks: %w", err)
	}
	return scanInboxMessages(rows)
}

// InboxWritten is every message userID wrote in the workspace at or
// after since, oldest first, without its text.
func (db *DB) InboxWritten(workspaceID, userID, since string) ([]core.InboxMessage, error) {
	rows, err := db.conn.Query(`
		SELECT channel_id, '', ts, thread_ts, user_id, ''
		FROM messages
		WHERE ts >= ? AND workspace_id = ? AND user_id = ? AND is_deleted = 0
		ORDER BY ts`, since, workspaceID, userID)
	if err != nil {
		return nil, fmt.Errorf("reading what the reader wrote: %w", err)
	}
	return scanInboxMessages(rows)
}

// InboxReacted is every message at or after since that userID has a
// reaction on, as the cache holds reactions (a reaction carries no time
// of its own). Only ChannelID and TS are set.
func (db *DB) InboxReacted(userID, since string) ([]core.InboxMessage, error) {
	rows, err := db.conn.Query(`
		SELECT DISTINCT channel_id, '', message_ts, '', '', ''
		FROM reactions
		WHERE message_ts >= ? AND instr(user_ids, ?) > 0`, since, `"`+userID+`"`)
	if err != nil {
		return nil, fmt.Errorf("reading the reader's reactions: %w", err)
	}
	return scanInboxMessages(rows)
}

// InboxNewest is the newest cached message of each conversation named,
// in the conversation and not in a thread, for those the cache holds
// one of.
func (db *DB) InboxNewest(channelIDs []string) ([]core.InboxMessage, error) {
	stmt, err := db.conn.Prepare(`
		SELECT channel_id, '', ts, thread_ts, user_id, text
		FROM messages
		WHERE channel_id = ? AND (thread_ts = '' OR thread_ts = ts) AND is_deleted = 0
		ORDER BY ts DESC LIMIT 1`)
	if err != nil {
		return nil, fmt.Errorf("reading newest messages: %w", err)
	}
	defer stmt.Close()
	var out []core.InboxMessage
	for _, id := range channelIDs {
		rows, err := stmt.Query(id)
		if err != nil {
			return nil, fmt.Errorf("reading newest message of %s: %w", id, err)
		}
		got, err := scanInboxMessages(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, got...)
	}
	return out, nil
}

func scanInboxMessages(rows interface {
	Next() bool
	Scan(...any) error
	Err() error
	Close() error
}) ([]core.InboxMessage, error) {
	defer rows.Close()
	var out []core.InboxMessage
	for rows.Next() {
		var m core.InboxMessage
		if err := rows.Scan(&m.ChannelID, &m.ChannelType, &m.TS, &m.ThreadTS, &m.UserID, &m.Text); err != nil {
			return nil, fmt.Errorf("scanning an inbox message: %w", err)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// MarkInboxDone records that the reader marked the conversation (threadTS
// "") or thread done with askTS the newest ask it held, and forgets
// marks older than inboxDoneKeep. It replaces an earlier mark of the
// same conversation or thread and returns that one (nil for none), for
// UnmarkInboxDone to put back. The transaction forgets first, so it
// takes the write lock before it reads, as writePinnedThreads does:
// under another slk's write it waits the busy timeout, where one that
// read first fails at once when it comes to write.
func (db *DB) MarkInboxDone(workspaceID, channelID, threadTS, askTS string) (*core.InboxDone, error) {
	tx, err := db.conn.Begin()
	if err != nil {
		return nil, fmt.Errorf("marking an inbox row done: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck
	now := time.Now().Unix()
	if _, err := tx.Exec(`DELETE FROM inbox_done WHERE done_at < ?`, now-inboxDoneKeep); err != nil {
		return nil, fmt.Errorf("forgetting old inbox marks: %w", err)
	}
	replaced := &core.InboxDone{ChannelID: channelID, ThreadTS: threadTS}
	err = tx.QueryRow(`SELECT ask_ts, done_at FROM inbox_done WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		workspaceID, channelID, threadTS).Scan(&replaced.AskTS, &replaced.DoneAt)
	if errors.Is(err, sql.ErrNoRows) {
		replaced = nil
	} else if err != nil {
		return nil, fmt.Errorf("reading the inbox mark to replace: %w", err)
	}
	if _, err := tx.Exec(`
		INSERT INTO inbox_done (workspace_id, channel_id, thread_ts, ask_ts, done_at) VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET ask_ts = excluded.ask_ts, done_at = excluded.done_at`,
		workspaceID, channelID, threadTS, askTS, now); err != nil {
		return nil, fmt.Errorf("marking an inbox row done: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("marking an inbox row done: %w", err)
	}
	return replaced, nil
}

// UnmarkInboxDone takes back the mark of the conversation or thread
// done, only while it records askTS: a mark made since for a newer ask
// stays. replaced is the mark that one replaced (MarkInboxDone), which
// is put back with the ask and the time it recorded; with nil the
// conversation or thread is left with no mark.
func (db *DB) UnmarkInboxDone(workspaceID, channelID, threadTS, askTS string, replaced *core.InboxDone) error {
	var err error
	if replaced == nil {
		_, err = db.conn.Exec(`DELETE FROM inbox_done WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND ask_ts = ?`,
			workspaceID, channelID, threadTS, askTS)
	} else {
		_, err = db.conn.Exec(`UPDATE inbox_done SET ask_ts = ?, done_at = ? WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND ask_ts = ?`,
			replaced.AskTS, replaced.DoneAt, workspaceID, channelID, threadTS, askTS)
	}
	if err != nil {
		return fmt.Errorf("taking back an inbox mark: %w", err)
	}
	return nil
}

// InboxDone is every row of the workspace's Inbox the reader marked done.
func (db *DB) InboxDone(workspaceID string) ([]core.InboxDone, error) {
	rows, err := db.conn.Query(`SELECT channel_id, thread_ts, ask_ts, done_at FROM inbox_done WHERE workspace_id = ? ORDER BY channel_id, thread_ts`, workspaceID)
	if err != nil {
		return nil, fmt.Errorf("reading inbox marks: %w", err)
	}
	defer rows.Close()
	var out []core.InboxDone
	for rows.Next() {
		var d core.InboxDone
		if err := rows.Scan(&d.ChannelID, &d.ThreadTS, &d.AskTS, &d.DoneAt); err != nil {
			return nil, fmt.Errorf("scanning an inbox mark: %w", err)
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

package cache

import (
	"fmt"

	"github.com/gammons/slk/internal/debuglog"
)

// UpsertMessages writes a batch of messages in one transaction, so a
// history fetch of N messages costs one commit instead of N. Row
// semantics match N calls to UpsertMessage — the same upsertMessageSQL
// — and a failing row is logged and skipped without discarding the rest
// of the batch, mirroring the call sites that ignore per-message
// upsert errors.
func (db *DB) UpsertMessages(msgs []Message) error {
	if len(msgs) == 0 {
		return nil
	}
	tx, err := db.conn.Begin()
	if err != nil {
		debuglog.Cache("UpsertMessages: begin count=%d ERR=%v", len(msgs), err)
		return fmt.Errorf("upserting message batch: %w", err)
	}
	defer tx.Rollback()

	stmt, err := tx.Prepare(upsertMessageSQL)
	if err != nil {
		debuglog.Cache("UpsertMessages: prepare ERR=%v", err)
		return fmt.Errorf("upserting message batch: %w", err)
	}
	defer stmt.Close()

	for _, m := range msgs {
		if _, err := stmt.Exec(m.TS, m.ChannelID, m.WorkspaceID, m.UserID, m.Text, m.ThreadTS,
			m.ReplyCount, m.EditedAt, boolToInt(m.IsDeleted), m.RawJSON, m.CreatedAt, m.Subtype); err != nil {
			debuglog.Cache("UpsertMessages: channel=%s ts=%s ERR=%v", m.ChannelID, m.TS, err)
		}
	}

	if err := tx.Commit(); err != nil {
		debuglog.Cache("UpsertMessages: commit count=%d ERR=%v", len(msgs), err)
		return fmt.Errorf("upserting message batch: %w", err)
	}
	debuglog.Cache("UpsertMessages: count=%d channel=%s", len(msgs), msgs[0].ChannelID)
	return nil
}

// MarkMessageEdited records that Slack stamped a cached message edited:
// raw_json gets an `edited` object, the key a fetched message carries
// and the one a reader of the row looks for. An object already there
// (Slack's, with the editor and the time) is kept; a message_changed
// event hands slk only the fact, so a row first stamped here gets an
// empty one. A message that is not cached, or was deleted, is left
// alone, as ApplyMessageChange leaves it, and one already stamped is
// not written again: Slack sends the event for every edit.
func (db *DB) MarkMessageEdited(channelID, ts string) error {
	_, err := db.conn.Exec(`
		UPDATE messages SET
			raw_json = json_patch(CASE WHEN json_valid(raw_json) THEN raw_json ELSE '{}' END, '{"edited":{}}')
		WHERE channel_id = ? AND ts = ? AND is_deleted = 0
			AND CASE WHEN json_valid(raw_json) THEN json_type(raw_json, '$.edited') END IS NOT 'object'
	`, channelID, ts)
	if err != nil {
		return fmt.Errorf("marking message edited: %w", err)
	}
	return nil
}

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

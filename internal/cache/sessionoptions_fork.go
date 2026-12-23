package cache

import (
	"database/sql"
	"errors"
	"fmt"
)

// Each pinned thread's Claude Code session options, as the reader chose
// them in the page's session panel (docs/fork.md, "The session's
// options"): names from internal/claudesession's tables, which slk
// checks again before a session starts with them. A table of its own
// beside agent_thread_marks, keyed like it, so the pins' own columns and
// an older binary's writes are untouched; unpinning keeps the row, and
// the thread pinned again starts with it.
func (db *DB) migrateSessionOptions() error {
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
	if err := db.addColumn(`ALTER TABLE pinned_thread_session_options ADD COLUMN chrome TEXT NOT NULL DEFAULT ''`); err != nil {
		return err
	}
	// Fast mode came later still: '' is no choice, standard speed.
	return db.addColumn(`ALTER TABLE pinned_thread_session_options ADD COLUMN fast TEXT NOT NULL DEFAULT ''`)
}

// SessionOptions is the thread's options; ok is false when it has none.
func (db *DB) SessionOptions(workspaceID, channelID, threadTS string) (model, effort, mode, where, chrome, fast string, ok bool, err error) {
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
	err = db.conn.QueryRow(`
		SELECT model, effort, permission_mode, where_to_run, chrome, fast FROM pinned_thread_session_options
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`, workspaceID, channelID, threadTS).Scan(&model, &effort, &mode, &where, &chrome, &fast)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", "", "", "", "", false, nil
	}
	return model, effort, mode, where, chrome, fast, err == nil, err
}

// sessionOptionColumns is the column of each option, the one a write
// changes.
var sessionOptionColumns = map[string]string{"model": "model", "effort": "effort", "mode": "permission_mode", "where": "where_to_run", "chrome": "chrome", "fast": "fast"}

// SaveSessionOption keeps one option of the thread's options: a thread
// with no row gets all four (the others as slk holds them), a thread with
// one gets only that option's column, so another slk's change of another
// option stays. It moves the pins' version, which every slk on the cache
// polls, so each reads the thread's options again.
func (db *DB) SaveSessionOption(workspaceID, channelID, threadTS, option, model, effort, mode, where, chrome, fast string) error {
	col, ok := sessionOptionColumns[option]
	if !ok {
		return fmt.Errorf("no session option %q", option)
	}
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		_, err := tx.Exec(`
			INSERT INTO pinned_thread_session_options (workspace_id, channel_id, thread_ts, model, effort, permission_mode, where_to_run, chrome, fast)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET `+col+` = excluded.`+col,
			workspaceID, channelID, threadTS, model, effort, mode, where, chrome, fast)
		return err == nil, err
	})
}

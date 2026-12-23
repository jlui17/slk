package cache

import (
	"database/sql"
	"errors"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/pinned"
)

// Each pinned thread's latest Claude Code session (docs/fork.md, "A
// session belongs to its pinned thread"): its id, where it runs, the
// options it runs with, its state, and the last items its panel showed,
// so slk shows it after a restart and Continue resumes it. A table of its
// own beside agent_thread_marks, keyed like it; a new session of the
// thread replaces the row. Unpinning keeps it for the unpin's Undo and
// notes when (unpinned_at); PruneSessionRecords deletes it after.
func (db *DB) migrateClaudeSessions() error {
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
	if err := db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN unpinned_at INTEGER NOT NULL DEFAULT 0`); err != nil {
		return err
	}
	// Fast mode came later: '' is a session from before it (standard speed).
	return db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN fast TEXT NOT NULL DEFAULT ''`)
}

// SessionRecords is every pinned thread's latest session in workspaceID,
// without its items (SessionItems).
func (db *DB) SessionRecords(workspaceID string) ([]claudesession.Record, error) {
	slack, noSlack := bothWorkspaces(workspaceID) // threadworkspace_fork.go
	rows, err := db.conn.Query(`
		SELECT channel_id, thread_ts, session_id, folder, worktree, model, effort, permission_mode, chrome, fast,
			started_at, state, state_at, ended_why, items_run, items_n
		FROM pinned_thread_sessions WHERE `+workspaceThreads+`
		ORDER BY channel_id, thread_ts`, slack, noSlack)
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
			&r.Options.Mode, &r.Options.Chrome, &r.Options.Fast, &started, &state, &stateAt, &r.Ended, &r.ItemsRun, &r.ItemsN); err != nil {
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
func (db *DB) SaveSessionRecord(r claudesession.Record) error {
	r.Team = threadWorkspace(r.Team, r.Channel) // threadworkspace_fork.go
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			INSERT INTO pinned_thread_sessions (workspace_id, channel_id, thread_ts, session_id, folder, worktree,
				model, effort, permission_mode, chrome, fast, started_at, state, state_at, ended_why)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET
				items_json = CASE WHEN session_id = excluded.session_id THEN items_json ELSE '' END,
				items_run = CASE WHEN session_id = excluded.session_id THEN items_run ELSE '' END,
				items_n = CASE WHEN session_id = excluded.session_id THEN items_n ELSE 0 END,
				session_id = excluded.session_id, folder = excluded.folder, worktree = excluded.worktree,
				model = excluded.model, effort = excluded.effort, permission_mode = excluded.permission_mode,
				chrome = excluded.chrome, fast = excluded.fast, started_at = excluded.started_at, state = excluded.state,
				state_at = excluded.state_at, ended_why = excluded.ended_why
			WHERE (session_id, folder, worktree, model, effort, permission_mode, chrome, fast, started_at, state, state_at, ended_why)
				IS NOT (excluded.session_id, excluded.folder, excluded.worktree, excluded.model, excluded.effort,
				excluded.permission_mode, excluded.chrome, excluded.fast, excluded.started_at, excluded.state, excluded.state_at, excluded.ended_why)`,
			r.Team, r.Channel, r.Thread, r.SessionID, r.Folder, r.Worktree, r.Options.Model, r.Options.Effort, r.Options.Mode,
			r.Options.Chrome, r.Options.Fast, r.StartedAt.Unix(), string(r.State), r.StateAt.Unix(), r.Ended)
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
func (db *DB) SaveSessionState(workspaceID, channelID, threadTS, sessionID string, state pinned.SessionState, stateAt time.Time, ended string) error {
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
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
// (model, effort, mode, chrome or fast), as claude took it or the reader
// chose it while the session is stopped. Moves the version when it changes.
func (db *DB) SaveSessionRecordOption(workspaceID, channelID, threadTS, sessionID string, opt claudesession.Option, value string) error {
	column := map[claudesession.Option]string{claudesession.OptionModel: "model", claudesession.OptionEffort: "effort",
		claudesession.OptionMode: "permission_mode", claudesession.OptionChrome: "chrome", claudesession.OptionFast: "fast"}[opt]
	if column == "" {
		return errors.New("a session's " + string(opt) + " is set when it starts")
	}
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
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
func (db *DB) PruneSessionRecords(unpinnedBefore, idleBefore time.Time) error {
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
func (db *DB) SaveSessionItems(workspaceID, channelID, threadTS, sessionID string, items []byte, run string, n uint64) error {
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
	_, err := db.conn.Exec(`
		UPDATE pinned_thread_sessions SET items_json = ?, items_run = ?, items_n = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ?`,
		items, run, n, workspaceID, channelID, threadTS, sessionID)
	return err
}

// SessionItems is the items kept of session sessionID of the thread;
// none when it is not the thread's latest.
func (db *DB) SessionItems(workspaceID, channelID, threadTS, sessionID string) ([]byte, error) {
	workspaceID = threadWorkspace(workspaceID, channelID) // threadworkspace_fork.go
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

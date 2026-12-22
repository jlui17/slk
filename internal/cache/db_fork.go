package cache

import (
	"os"
	"path/filepath"
	"strings"
	"time"
)

func (db *DB) migrateFork() error {
	const schema = `
	CREATE TABLE IF NOT EXISTS pane_state (
		pane_key TEXT PRIMARY KEY,
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		thread_ts TEXT NOT NULL DEFAULT '',
		updated_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS herdr_pane_ids (
		pane_key TEXT PRIMARY KEY,
		current_pane_id TEXT NOT NULL,
		updated_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS herdr_tab_labels (
		pane_key TEXT PRIMARY KEY,
		label TEXT NOT NULL,
		updated_at INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS agent_thread_marks (
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		thread_ts TEXT NOT NULL,
		marked_at INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (workspace_id, channel_id, thread_ts)
	);

	CREATE TABLE IF NOT EXISTS counted_mentions (
		channel_id TEXT NOT NULL,
		ts TEXT NOT NULL,
		PRIMARY KEY (channel_id, ts)
	);

	CREATE TABLE IF NOT EXISTS inbox_done (
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		thread_ts TEXT NOT NULL DEFAULT '',
		ask_ts TEXT NOT NULL,
		done_at INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (workspace_id, channel_id, thread_ts)
	);

	CREATE INDEX IF NOT EXISTS idx_users_workspace_name
		ON users(workspace_id, display_name, name);

	CREATE INDEX IF NOT EXISTS idx_channels_unread
		ON channels(workspace_id, id) WHERE has_unread = 1;

	CREATE TABLE IF NOT EXISTS fork_migrations (
		name TEXT PRIMARY KEY,
		applied_at INTEGER NOT NULL DEFAULT 0
	);
	`
	if _, err := db.conn.Exec(schema); err != nil {
		return err
	}
	// The cross-instance claim on the boot getView sweep, which no
	// longer runs.
	if err := db.runOnce("drop-thread-sweep-claims", `DROP TABLE IF EXISTS thread_sweep_claims`); err != nil {
		return err
	}
	if err := db.migratePinnedThreads(); err != nil { // pinnedthreads_fork.go
		return err
	}
	if err := db.migrateSessionOptions(); err != nil { // sessionoptions_fork.go
		return err
	}
	if err := db.migrateClaudeSessions(); err != nil { // claudesessions_fork.go
		return err
	}
	// Rows cached by a binary on slack-go v0.23.0 carry table cells decoded
	// as element lists, their raw_text/raw_number content gone. Blank
	// raw_json so those messages render text-only until a refetch rewrites
	// the row.
	return db.runOnce("table-cells-lossy-decode", `
		UPDATE messages SET raw_json = ''
		WHERE raw_json LIKE '%"type":"raw_text","elements"%'
		   OR raw_json LIKE '%"type":"raw_number","elements"%'`)
}

// runOnce applies a data migration the first time this database sees
// name; every slk instance sharing the file runs migrateFork, so the
// statement must tolerate a concurrent first run.
func (db *DB) runOnce(name, stmt string) error {
	var applied int
	if err := db.conn.QueryRow(`SELECT COUNT(*) FROM fork_migrations WHERE name = ?`, name).Scan(&applied); err != nil {
		return err
	}
	if applied > 0 {
		return nil
	}
	if _, err := db.conn.Exec(stmt); err != nil {
		return err
	}
	_, err := db.conn.Exec(`INSERT OR IGNORE INTO fork_migrations (name, applied_at) VALUES (?, ?)`, name, time.Now().Unix())
	return err
}

// addColumn runs an ALTER TABLE ... ADD COLUMN and treats "duplicate
// column name" as success: a fresh database already has the column from
// CREATE TABLE, and two instances opening an old database at once race
// the same ALTER. Unlike addColumnIfMissing's probe-then-add, this has
// no window between the check and the write.
func (db *DB) addColumn(stmt string) error {
	_, err := db.conn.Exec(stmt)
	if err != nil && strings.Contains(err.Error(), "duplicate column name") {
		return nil
	}
	return err
}

// removeThreadSweepLocks deletes the lock files the retired
// cross-instance getView sweep claim kept beside the cache database.
func removeThreadSweepLocks(dir string) {
	paths, _ := filepath.Glob(filepath.Join(dir, "thread-sweep-*.lock"))
	for _, p := range paths {
		_ = os.Remove(p)
	}
}

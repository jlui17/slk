package cache

import (
	"database/sql"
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

	CREATE TABLE IF NOT EXISTS counted_reaction_removals (
		channel_id TEXT NOT NULL,
		message_ts TEXT NOT NULL,
		emoji TEXT NOT NULL,
		user_id TEXT NOT NULL,
		counted_at INTEGER NOT NULL,
		PRIMARY KEY (channel_id, message_ts, emoji, user_id)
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
	if err := db.migrateSettingOverrides(); err != nil { // settingoverrides_fork.go
		return err
	}
	if err := db.migrateFoldRules(); err != nil { // foldrules_fork.go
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
// name. Every slk sharing the file runs migrateFork, two of them at
// once on a restart, so the statement must stand a second run beside
// the first (db_starts_fork_test.go starts eight at once), and an older
// slk still running must stand what it does (TestAcrossBinaries).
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
// the same ALTER. Upstream's addColumnIfMissing looks for the column
// first and then adds it through this, since another slk may add it
// between the look and the add.
func (db *DB) addColumn(stmt string) error {
	_, err := db.conn.Exec(stmt)
	if err != nil && strings.Contains(err.Error(), "duplicate column name") {
		return nil
	}
	return err
}

// migrateSearchOnce is upstream's migrateSearch, asked again when
// another slk made the search index meanwhile. migrateSearch looks for
// the index and then makes it, so of several slks starting at once
// every one after the first failed with "already exists" and searched
// by LIKE until its next start. Asked again, it finds the index and
// makes nothing.
func (db *DB) migrateSearchOnce() error {
	err := db.migrateSearch()
	if err != nil && strings.Contains(err.Error(), "already exists") {
		return db.migrateSearch()
	}
	return err
}

// newFileWait is how long a start waits for a cache file another slk is
// making: busy_timeout's five seconds.
const newFileWait = 5 * time.Second

// openWhenFree makes conn's first connection, waiting while SQLite calls
// the file busy. A connection switches a new cache file to WAL as it
// opens (dsnPragmas), and while another connection is making that
// switch SQLite answers SQLITE_BUSY at once, with no wait for
// busy_timeout: of several slks starting together on a new file, one
// did not come up. A file already in WAL needs no switch, so this waits
// only on a file no slk has finished making.
//
// It answers the error the file still gives after wait, and any other
// error at once, and New returns it: on a file another process keeps
// locked the connection itself has waited busy_timeout by then, and the
// first migration would wait it again. Busy is SQLite's plain code 5,
// which the driver words SQLITE_BUSY; its extended busy codes (261, a
// recovery; 517, a snapshot) are not waited on.
func openWhenFree(conn *sql.DB, wait time.Duration) error {
	deadline := time.Now().Add(wait)
	for pause := time.Millisecond; ; pause = min(2*pause, 50*time.Millisecond) {
		err := conn.Ping()
		if err == nil || !strings.Contains(err.Error(), "SQLITE_BUSY") || time.Now().After(deadline) {
			return err
		}
		time.Sleep(pause)
	}
}

// removeThreadSweepLocks deletes the lock files the retired
// cross-instance getView sweep claim kept beside the cache database.
func removeThreadSweepLocks(dir string) {
	paths, _ := filepath.Glob(filepath.Join(dir, "thread-sweep-*.lock"))
	for _, p := range paths {
		_ = os.Remove(p)
	}
}

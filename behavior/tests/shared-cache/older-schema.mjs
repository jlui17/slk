// The cache's schema as the older slk makes it: what main's build at
// b1fd950b leaves in a new cache.db, the build from before a thread
// with no Slack thread. It is the record the Go tests keep
// (internal/cache/testdata/schema-main-b1fd950b.sql), word for word; a
// behavior test has no older build to make it with.
export const OLDER_SCHEMA = `CREATE TABLE agent_thread_marks (
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		thread_ts TEXT NOT NULL,
		marked_at INTEGER NOT NULL DEFAULT 0, pinned_at INTEGER NOT NULL DEFAULT 0, settled_at INTEGER NOT NULL DEFAULT 0, auto_settled INTEGER NOT NULL DEFAULT 0, unsettled_at INTEGER NOT NULL DEFAULT 0, snooze_until INTEGER NOT NULL DEFAULT 0, until_woken INTEGER NOT NULL DEFAULT 0, woke_at INTEGER NOT NULL DEFAULT 0, verdict_key TEXT NOT NULL DEFAULT '', verdict_state TEXT NOT NULL DEFAULT '', auto_title TEXT NOT NULL DEFAULT '', typed_title TEXT NOT NULL DEFAULT '', title_asked_at INTEGER NOT NULL DEFAULT 0, title_failures INTEGER NOT NULL DEFAULT 0, verdict_asked_key TEXT NOT NULL DEFAULT '', verdict_asked_at INTEGER NOT NULL DEFAULT 0, thread_group INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (workspace_id, channel_id, thread_ts)
	);
CREATE TABLE agent_thread_marks_version (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			version INTEGER NOT NULL
		);
CREATE TABLE channel_members (
		workspace_id TEXT NOT NULL,
		channel_id   TEXT NOT NULL,
		user_id      TEXT NOT NULL,
		updated_at   INTEGER NOT NULL,
		PRIMARY KEY (workspace_id, channel_id, user_id)
	);
CREATE TABLE channel_membership_meta (
		workspace_id        TEXT NOT NULL,
		channel_id          TEXT NOT NULL,
		last_full_fetch_at  INTEGER NOT NULL,
		PRIMARY KEY (workspace_id, channel_id)
	);
CREATE TABLE channel_visits (
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		last_visited INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (workspace_id, channel_id)
	);
CREATE TABLE channels (
		id TEXT PRIMARY KEY,
		workspace_id TEXT NOT NULL,
		name TEXT NOT NULL,
		type TEXT NOT NULL DEFAULT 'channel',
		topic TEXT NOT NULL DEFAULT '',
		is_member INTEGER NOT NULL DEFAULT 0,
		is_starred INTEGER NOT NULL DEFAULT 0,
		last_read_ts TEXT NOT NULL DEFAULT '',
		has_unread INTEGER NOT NULL DEFAULT 0,
		mention_count INTEGER NOT NULL DEFAULT 0,
		updated_at INTEGER NOT NULL DEFAULT 0, synced_at INTEGER NOT NULL DEFAULT 0, latest_synced_ts TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 0,
		FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
	);
CREATE TABLE counted_mentions (
		channel_id TEXT NOT NULL,
		ts TEXT NOT NULL,
		PRIMARY KEY (channel_id, ts)
	);
CREATE TABLE custom_emoji (
		workspace_id TEXT NOT NULL,
		name         TEXT NOT NULL,
		value        TEXT NOT NULL,
		PRIMARY KEY (workspace_id, name)
	);
CREATE TABLE custom_emoji_meta (
		workspace_id TEXT PRIMARY KEY,
		fetched_at   INTEGER NOT NULL
	);
CREATE TABLE files (
		id TEXT PRIMARY KEY,
		message_ts TEXT NOT NULL DEFAULT '',
		channel_id TEXT NOT NULL DEFAULT '',
		name TEXT NOT NULL DEFAULT '',
		mimetype TEXT NOT NULL DEFAULT '',
		size INTEGER NOT NULL DEFAULT 0,
		url_private TEXT NOT NULL DEFAULT '',
		local_path TEXT NOT NULL DEFAULT '',
		thumbnail_path TEXT NOT NULL DEFAULT ''
	);
CREATE TABLE fork_migrations (
		name TEXT PRIMARY KEY,
		applied_at INTEGER NOT NULL DEFAULT 0
	);
CREATE TABLE frecent_emoji (
		emoji TEXT PRIMARY KEY,
		use_count INTEGER NOT NULL DEFAULT 0,
		last_used INTEGER NOT NULL DEFAULT 0
	);
CREATE TABLE herdr_pane_ids (
		pane_key TEXT PRIMARY KEY,
		current_pane_id TEXT NOT NULL,
		updated_at INTEGER NOT NULL DEFAULT 0
	);
CREATE TABLE herdr_tab_labels (
		pane_key TEXT PRIMARY KEY,
		label TEXT NOT NULL,
		updated_at INTEGER NOT NULL DEFAULT 0
	);
CREATE TABLE inbox_done (
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		thread_ts TEXT NOT NULL DEFAULT '',
		ask_ts TEXT NOT NULL,
		done_at INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (workspace_id, channel_id, thread_ts)
	);
CREATE TABLE marks (
		workspace_id TEXT NOT NULL,
		letter       TEXT NOT NULL,
		channel_id   TEXT NOT NULL,
		message_ts   TEXT NOT NULL DEFAULT '',
		thread_ts    TEXT NOT NULL DEFAULT '',
		channel_name TEXT NOT NULL DEFAULT '',
		channel_type TEXT NOT NULL DEFAULT '',
		author_name  TEXT NOT NULL DEFAULT '',
		excerpt      TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (workspace_id, letter)
	);
CREATE TABLE messages (
		ts TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		workspace_id TEXT NOT NULL,
		user_id TEXT NOT NULL DEFAULT '',
		text TEXT NOT NULL DEFAULT '',
		thread_ts TEXT NOT NULL DEFAULT '',
		reply_count INTEGER NOT NULL DEFAULT 0,
		edited_at TEXT NOT NULL DEFAULT '',
		is_deleted INTEGER NOT NULL DEFAULT 0,
		raw_json TEXT NOT NULL DEFAULT '',
		created_at INTEGER NOT NULL DEFAULT 0,
		subtype TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (ts, channel_id)
	);
CREATE VIRTUAL TABLE messages_fts USING fts5(
			text,
			content='messages',
			content_rowid='rowid',
			tokenize='unicode61 remove_diacritics 2'
		);
CREATE TABLE pane_state (
		pane_key TEXT PRIMARY KEY,
		workspace_id TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		thread_ts TEXT NOT NULL DEFAULT '',
		updated_at INTEGER NOT NULL DEFAULT 0
	);
CREATE TABLE pinned_thread_groups (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			workspace_id TEXT NOT NULL,
			name TEXT NOT NULL,
			icon TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		);
CREATE TABLE pinned_thread_session_options (
			workspace_id TEXT NOT NULL,
			channel_id TEXT NOT NULL,
			thread_ts TEXT NOT NULL,
			model TEXT NOT NULL,
			effort TEXT NOT NULL,
			permission_mode TEXT NOT NULL,
			where_to_run TEXT NOT NULL, chrome TEXT NOT NULL DEFAULT '',
			PRIMARY KEY (workspace_id, channel_id, thread_ts)
		);
CREATE TABLE pinned_thread_sessions (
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
		);
CREATE TABLE reactions (
		message_ts TEXT NOT NULL,
		channel_id TEXT NOT NULL,
		emoji TEXT NOT NULL,
		user_ids TEXT NOT NULL DEFAULT '[]',
		count INTEGER NOT NULL DEFAULT 0,
		PRIMARY KEY (message_ts, channel_id, emoji)
	);
CREATE TABLE thread_subscriptions (
		workspace_id TEXT NOT NULL,
		channel_id   TEXT NOT NULL,
		thread_ts    TEXT NOT NULL,
		last_read    TEXT NOT NULL DEFAULT '',
		active       INTEGER NOT NULL DEFAULT 1,
		updated_at   INTEGER NOT NULL DEFAULT 0, latest_reply TEXT NOT NULL DEFAULT '',
		PRIMARY KEY (workspace_id, channel_id, thread_ts)
	);
CREATE TABLE users (
		id TEXT PRIMARY KEY,
		workspace_id TEXT NOT NULL,
		name TEXT NOT NULL,
		display_name TEXT NOT NULL DEFAULT '',
		avatar_url TEXT NOT NULL DEFAULT '',
		presence TEXT NOT NULL DEFAULT 'away',
		is_bot INTEGER NOT NULL DEFAULT 0,
		updated_at INTEGER NOT NULL DEFAULT 0, is_external INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0, home_team_id TEXT NOT NULL DEFAULT '', deleted INTEGER NOT NULL DEFAULT 0, status_emoji TEXT NOT NULL DEFAULT '', status_text TEXT NOT NULL DEFAULT '', status_expiration INTEGER NOT NULL DEFAULT 0, huddle_state TEXT NOT NULL DEFAULT '', huddle_expiration INTEGER NOT NULL DEFAULT 0,
		FOREIGN KEY (workspace_id) REFERENCES workspaces(id)
	);
CREATE TABLE workspaces (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		domain TEXT NOT NULL DEFAULT '',
		icon_url TEXT NOT NULL DEFAULT '',
		last_synced_at INTEGER NOT NULL DEFAULT 0
	);
CREATE INDEX idx_channel_members_channel
		ON channel_members(workspace_id, channel_id);
CREATE INDEX idx_channel_visits_recent ON channel_visits(workspace_id, last_visited DESC);
CREATE INDEX idx_channels_unread
		ON channels(workspace_id, id) WHERE has_unread = 1;
CREATE INDEX idx_channels_workspace ON channels(workspace_id);
CREATE INDEX idx_messages_channel ON messages(channel_id, ts);
CREATE INDEX idx_messages_thread ON messages(thread_ts, channel_id);
CREATE INDEX idx_thread_subs_workspace
		ON thread_subscriptions(workspace_id, active);
CREATE INDEX idx_users_workspace ON users(workspace_id);
CREATE INDEX idx_users_workspace_name
		ON users(workspace_id, display_name, name);
CREATE TRIGGER messages_fts_ad AFTER DELETE ON messages BEGIN
			INSERT INTO messages_fts(messages_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
		END;
CREATE TRIGGER messages_fts_ai AFTER INSERT ON messages BEGIN
			INSERT INTO messages_fts(rowid, text) VALUES (new.rowid, new.text);
		END;
CREATE TRIGGER messages_fts_au AFTER UPDATE OF text ON messages BEGIN
			INSERT INTO messages_fts(messages_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
			INSERT INTO messages_fts(rowid, text) VALUES (new.rowid, new.text);
		END;
INSERT INTO fork_migrations (name, applied_at) VALUES ('drop-thread-sweep-claims', 1);
INSERT INTO fork_migrations (name, applied_at) VALUES ('pinned-at-from-marked-at', 1);
INSERT INTO fork_migrations (name, applied_at) VALUES ('table-cells-lossy-decode', 1);
INSERT INTO agent_thread_marks_version (id, version) VALUES (1, 0);
`;

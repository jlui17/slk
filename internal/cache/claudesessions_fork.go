package cache

import (
	"database/sql"
	"errors"
	"strconv"
	"strings"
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
//
// The three key columns are the id of the thing the session belongs to,
// never a Slack address to look a message up by: nothing here reads them
// as a channel or a timestamp.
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
	if err := db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN fast TEXT NOT NULL DEFAULT ''`); err != nil {
		return err
	}
	// Who ended it, the question it waited on, and the times slk continued
	// it by itself came with "a session comes back" (docs/fork.md).
	for _, add := range []string{
		`ALTER TABLE pinned_thread_sessions ADD COLUMN question TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE pinned_thread_sessions ADD COLUMN continued_at TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE pinned_thread_sessions ADD COLUMN continue_open INTEGER NOT NULL DEFAULT 0`,
	} {
		if err := db.addColumn(add); err != nil {
			return err
		}
	}
	// Why slk decided not to continue a lost turn by itself: kept so that
	// no slk that starts later decides the same loss again.
	if err := db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN halt_why TEXT NOT NULL DEFAULT ''`); err != nil {
		return err
	}
	// Who ended it. Its default marks a row no slk that knows the column
	// has written (sessionEndedByUnwritten): the start changes no row.
	if err := db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN ended_by TEXT NOT NULL DEFAULT '` + sessionEndedByUnwritten + `'`); err != nil {
		return err
	}
	// The id of the session the row's end was written for: ended_by,
	// question, continued_at, continue_open and halt_why
	// (sessionEndIsItsOwn). '' on a row no slk that knows this column has
	// written.
	return db.addColumn(`ALTER TABLE pinned_thread_sessions ADD COLUMN end_written_for TEXT NOT NULL DEFAULT ''`)
}

// sessionEndedByUnwritten is ended_by's default, "unwritten": no slk
// that knows the column has written this row. The word says nothing of
// the session, which may run: it is one from before slk could bring a
// session back, or one an older slk on the cache started on a thread
// whose row it inserted. SessionRecords reads such a row ended, as it
// read before: by the reader where slk wrote "Stopped by you." (a host
// that stopped by itself wrote the same then, which cannot be told apart
// now, so it stays ended), else by Claude Code, with the sentence slk
// showed for it where it has none (sessionEndedUnseen). So slk starts no
// such session again by itself, however its row looks; one the host
// still runs is taken up at its welcome, which writes who ended it:
// nobody (sessionJoined).
//
// It is a default and not a fill of the old rows: several slks share the
// cache, and a statement that rewrote them at a start would end, under a
// slk still running, the record of a session that slk runs.
//
// The default reaches only a row an older slk inserts. On a thread whose
// row a newer slk has written, an older slk's next session updates that
// row (its SaveSessionRecord is ON CONFLICT DO UPDATE) and leaves
// ended_by, question, continued_at, continue_open and halt_why as they
// were written for the session before. So the row names the session
// those five are of, end_written_for, which every write of one of
// them sets to the row's session (the four below and UnpinThread,
// pinnedthreads_fork.go), and a row that names another session
// than its own reads as an unwritten one, with none of the five
// (sessionEndIsItsOwn says which rows do not).
//
// A limit: ” there (a row no slk that knows end_written_for has
// written) is read as the row's own session, because a slk from between
// the two columns wrote ended_by for it and a start fills no row. So an
// older slk's next session on a row only such a slk wrote is still read
// by the session before; and a session a slk from between the two
// columns starts on a row this build wrote reads ended, with Continue,
// until the host's welcome names it.
const (
	sessionEndedByUnwritten = "unwritten"
	sessionEndedUnseen      = "Stopped while slk was away."
	sessionEndIsItsOwn      = `end_written_for IN ('', session_id)`
	// sessionNotEnded is the test that a row's session has not ended: it
	// runs, or its process went with nobody ending it and slk brings it
	// back.
	sessionNotEnded = `ended_why = '' AND (NOT ` + sessionEndIsItsOwn + ` OR ended_by IN ('', 'host'))`
)

// continuedAt is a record's AutoContinued as its column holds it: the
// times that are set, in seconds, with spaces between.
func continuedAt(at [claudesession.AutoContinueCap]int64) string {
	var words []string
	for _, t := range at {
		if t != 0 {
			words = append(words, strconv.FormatInt(t, 10))
		}
	}
	return strings.Join(words, " ")
}

// continuedAtOf reads continuedAt's words back, the newest last.
func continuedAtOf(s string) (at [claudesession.AutoContinueCap]int64) {
	words := strings.Fields(s)
	words = words[max(0, len(words)-len(at)):]
	for i, w := range words {
		at[len(at)-len(words)+i], _ = strconv.ParseInt(w, 10, 64)
	}
	return at
}

// SessionRecords is every pinned thread's latest session in workspaceID,
// without its items (SessionItems).
func (db *DB) SessionRecords(workspaceID string) ([]claudesession.Record, error) {
	slack, noSlack := bothWorkspaces(workspaceID) // threadworkspace_fork.go
	rows, err := db.conn.Query(`
		SELECT channel_id, thread_ts, session_id, folder, worktree, model, effort, permission_mode, chrome, fast,
			started_at, state, state_at, ended_why, items_run, items_n, ended_by, question, continued_at, continue_open, halt_why,
			`+sessionEndIsItsOwn+`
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
		var state, continued string
		var endIsItsOwn bool
		if err := rows.Scan(&r.Channel, &r.Thread, &r.SessionID, &r.Folder, &r.Worktree, &r.Options.Model, &r.Options.Effort,
			&r.Options.Mode, &r.Options.Chrome, &r.Options.Fast, &started, &state, &stateAt, &r.Ended, &r.ItemsRun, &r.ItemsN,
			&r.EndedBy, &r.Question, &continued, &r.AutoContinueOpen, &r.HaltWhy, &endIsItsOwn); err != nil {
			return nil, err
		}
		if !endIsItsOwn {
			// An older slk's session on a row written for the one before.
			r.EndedBy, r.Question, continued, r.AutoContinueOpen, r.HaltWhy = sessionEndedByUnwritten, "", "", false, ""
		}
		if r.EndedBy == sessionEndedByUnwritten {
			r.EndedBy = claudesession.EndedByClaude
			switch r.Ended {
			case "Stopped by you.":
				r.EndedBy = claudesession.EndedByReader
			case "":
				r.Ended = sessionEndedUnseen
			}
		}
		r.AutoContinued = continuedAtOf(continued)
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
				model, effort, permission_mode, chrome, fast, started_at, state, state_at, ended_why,
				ended_by, question, continued_at, continue_open, halt_why, end_written_for)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET
				items_json = CASE WHEN session_id = excluded.session_id THEN items_json ELSE '' END,
				items_run = CASE WHEN session_id = excluded.session_id THEN items_run ELSE '' END,
				items_n = CASE WHEN session_id = excluded.session_id THEN items_n ELSE 0 END,
				session_id = excluded.session_id, folder = excluded.folder, worktree = excluded.worktree,
				model = excluded.model, effort = excluded.effort, permission_mode = excluded.permission_mode,
				chrome = excluded.chrome, fast = excluded.fast, started_at = excluded.started_at, state = excluded.state,
				state_at = excluded.state_at, ended_why = excluded.ended_why, ended_by = excluded.ended_by,
				question = excluded.question, continued_at = excluded.continued_at, continue_open = excluded.continue_open,
				halt_why = excluded.halt_why, end_written_for = excluded.end_written_for
			WHERE (session_id, folder, worktree, model, effort, permission_mode, chrome, fast, started_at, state, state_at, ended_why,
					ended_by, question, continued_at, continue_open, halt_why, end_written_for)
				IS NOT (excluded.session_id, excluded.folder, excluded.worktree, excluded.model, excluded.effort,
				excluded.permission_mode, excluded.chrome, excluded.fast, excluded.started_at, excluded.state, excluded.state_at, excluded.ended_why,
					excluded.ended_by, excluded.question, excluded.continued_at, excluded.continue_open, excluded.halt_why,
					excluded.end_written_for)`,
			r.Team, r.Channel, r.Thread, r.SessionID, r.Folder, r.Worktree, r.Options.Model, r.Options.Effort, r.Options.Mode,
			r.Options.Chrome, r.Options.Fast, r.StartedAt.Unix(), string(r.State), r.StateAt.Unix(), r.Ended,
			r.EndedBy, r.Question, continuedAt(r.AutoContinued), r.AutoContinueOpen, r.HaltWhy, r.SessionID)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// SaveSessionState keeps where r's session is, while it is its thread's
// latest: its state and when it began, the question it waits on, and why
// and by whom it ended ("" while it runs, and when its process went with
// nobody ending it). Its options and the rest of the row stay as written:
// another slk on the cache writes them, and a copy of them here may be
// older. On a row that names another session's end (an older slk started
// this one, sessionEndIsItsOwn) the write makes the row this session's:
// what slk continued and decided of the session before goes. Moves the
// version when it changes the row.
func (db *DB) SaveSessionState(r claudesession.Record) error {
	r.Team = threadWorkspace(r.Team, r.Channel) // threadworkspace_fork.go
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE pinned_thread_sessions SET state = ?, state_at = ?, ended_why = ?, ended_by = ?, question = ?,
				continued_at = CASE WHEN `+sessionEndIsItsOwn+` THEN continued_at ELSE '' END,
				continue_open = CASE WHEN `+sessionEndIsItsOwn+` THEN continue_open ELSE 0 END,
				halt_why = CASE WHEN `+sessionEndIsItsOwn+` THEN halt_why ELSE '' END,
				end_written_for = session_id
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ?
				AND (state, state_at, ended_why, ended_by, question, end_written_for) IS NOT (?, ?, ?, ?, ?, session_id)`,
			string(r.State), r.StateAt.Unix(), r.Ended, r.EndedBy, r.Question, r.Team, r.Channel, r.Thread, r.SessionID,
			string(r.State), r.StateAt.Unix(), r.Ended, r.EndedBy, r.Question)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// SaveSessionContinued keeps what slk decided about r's lost turn, while
// the session is its thread's latest and the row's end is its own
// (sessionEndIsItsOwn): when slk continued it by itself and
// whether the last of those has started (r.AutoContinued,
// r.AutoContinueOpen), or why it did not (r.HaltWhy). slk writes a
// continue before it asks the host, so a slk that restarts in between
// does not send a second message on top of the first; and it writes a
// decision to wait, so a slk that starts later does not decide the same
// loss again. Moves the version when it changes the row.
func (db *DB) SaveSessionContinued(r claudesession.Record) error {
	r.Team = threadWorkspace(r.Team, r.Channel) // threadworkspace_fork.go
	return db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE pinned_thread_sessions SET continued_at = ?, continue_open = ?, halt_why = ?, end_written_for = session_id
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ? AND `+sessionEndIsItsOwn+`
				AND (continued_at, continue_open, halt_why, end_written_for) IS NOT (?, ?, ?, session_id)`,
			continuedAt(r.AutoContinued), r.AutoContinueOpen, r.HaltWhy, r.Team, r.Channel, r.Thread, r.SessionID,
			continuedAt(r.AutoContinued), r.AutoContinueOpen, r.HaltWhy)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
}

// SaveSessionContinuedIfUndecided keeps that slk continues r's lost turn
// by itself (r.AutoContinued, r.AutoContinueOpen), only while the stored
// row of that session still reads lost and undecided: nobody ended it
// (and the row's end is its own, sessionEndIsItsOwn), no slk decided to
// leave it waiting, and no continue of slk's own is open.
// kept says the row was written. Every slk on the cache holds its own
// copy of the row, which may be older than another's End session or
// decision, so the one that continues is the one whose write this lets
// through: the cache's row decides, whichever slk asks. Moves the version
// when it writes.
func (db *DB) SaveSessionContinuedIfUndecided(r claudesession.Record) (kept bool, err error) {
	r.Team = threadWorkspace(r.Team, r.Channel) // threadworkspace_fork.go
	err = db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE pinned_thread_sessions SET continued_at = ?, continue_open = ?, end_written_for = session_id
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND session_id = ? AND `+sessionEndIsItsOwn+`
				AND ended_why = '' AND ended_by = '' AND halt_why = '' AND continue_open = 0`,
			continuedAt(r.AutoContinued), r.AutoContinueOpen, r.Team, r.Channel, r.Thread, r.SessionID)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		kept = n > 0
		return kept, err
	})
	return kept && err == nil, err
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
// files after 30 days, so Continue could not work). A session nobody
// ended (it runs, or its process went and slk brings it back) keeps its
// record however old: deleting it would leave its later writes nothing to
// change. Moves the version when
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

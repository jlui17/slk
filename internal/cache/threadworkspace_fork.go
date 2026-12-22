package cache

import (
	"database/sql"
	"fmt"

	"github.com/gammons/slk/internal/pinned"
)

// A thread with no Slack thread (docs/fork.md, "A thread with no Slack
// thread") is kept in the pinned threads' own four tables, so every
// column and statement a pinned Slack thread has serves it too. Its rows
// carry noSlackWorkspace + its workspace's id as workspace_id, an empty
// channel_id and its id (pinned.IsThreadID) as thread_ts.
//
// The workspace value is what keeps an older slk on the same cache away
// from it: every statement an older binary runs on these tables names
// one workspace id, Slack's, so it never lists such a thread, never
// reads Slack for it and never writes its rows. Two of its statements
// name no workspace: PruneSessionRecords deletes a session's record by
// the rules this binary has too, and a group write deletes a group whose
// only members are such threads.
//
// Every function that takes a thread's key stores under threadWorkspace;
// every one that lists a workspace's threads asks for bothWorkspaces.
// pinned_thread_groups keeps Slack's id: a group holds both kinds.
const noSlackWorkspace = "t3:"

// threadWorkspace is the workspace_id the rows of workspaceID's thread
// in channelID are stored under: a thread with no channel has no Slack
// thread.
func threadWorkspace(workspaceID, channelID string) string {
	if channelID == "" {
		return noSlackWorkspace + workspaceID
	}
	return workspaceID
}

// storedKey is k with the workspace_id its rows are stored under.
func storedKey(k pinned.Key) pinned.Key {
	k.Team = threadWorkspace(k.Team, k.Channel)
	return k
}

// bothWorkspaces is the two workspace_id values workspaceID's threads
// are stored under: Slack threads', and threads' with none.
func bothWorkspaces(workspaceID string) (slack, noSlack string) {
	return workspaceID, noSlackWorkspace + workspaceID
}

// workspaceThreads is the test, in a statement that lists a workspace's
// rows of a table keyed by thread, that a row is one of its threads:
// bothWorkspaces fills its two places. Each kind is taken only under its
// own workspace_id, so a row whose channel_id does not fit the value it
// is stored under, which no statement here writes, is no thread.
const workspaceThreads = `(workspace_id = ? AND channel_id <> '' OR workspace_id = ? AND channel_id = '')`

// groupMember is the test, in a statement over pinned_thread_groups g
// and agent_thread_marks m, that m is a thread of g's workspace, of
// either kind.
const groupMember = `m.workspace_id IN (g.workspace_id, '` + noSlackWorkspace + `' || g.workspace_id)`

// migrateNoSlackThreads adds first_prompt, a thread with no Slack
// thread's first prompt: its title where a Slack thread has its root.
// It has a default, so an older binary's statements still work.
func (db *DB) migrateNoSlackThreads() error {
	return db.addColumn(`ALTER TABLE agent_thread_marks ADD COLUMN first_prompt TEXT NOT NULL DEFAULT ''`)
}

// checkThreadKey refuses a key no thread has: one with no workspace or
// thread, and one with no channel whose thread is not an id slk makes.
func checkThreadKey(k pinned.Key) error {
	if k.Team == "" || k.Thread == "" || !k.HasSlack() && !pinned.IsThreadID(k.Thread) {
		return fmt.Errorf("workspace and thread required, and a thread with no channel needs an id slk made, got %+v", k)
	}
	return nil
}

// withFirstPrompts is PinnedThreads' answer, pins (read with err), with
// the first prompt of each thread that has no Slack thread.
func (db *DB) withFirstPrompts(workspaceID string, pins []pinned.Pin, err error) ([]pinned.Pin, error) {
	if err != nil || len(pins) == 0 {
		return pins, err
	}
	rows, err := db.conn.Query(`
		SELECT thread_ts, first_prompt FROM agent_thread_marks
		WHERE workspace_id = ? AND channel_id = '' AND first_prompt <> ''`, noSlackWorkspace+workspaceID)
	if err != nil {
		return nil, fmt.Errorf("listing first prompts: %w", err)
	}
	defer rows.Close()
	at := make(map[string]int, len(pins))
	for i, p := range pins {
		if !p.HasSlack() {
			at[p.Thread] = i
		}
	}
	for rows.Next() {
		var id, prompt string
		if err := rows.Scan(&id, &prompt); err != nil {
			return nil, fmt.Errorf("scanning a first prompt: %w", err)
		}
		if i, ok := at[id]; ok {
			pins[i].FirstPrompt = prompt
		}
	}
	return pins, rows.Err()
}

// keepFirstPrompt, inside SavePinnedThread's transaction, gives a row
// with no first prompt p's (p's key as stored): it is written when the
// thread is made and when an Undo brings it back, and no move changes
// it. changed says the row took it.
func keepFirstPrompt(tx *sql.Tx, p pinned.Pin) (changed bool, err error) {
	if p.FirstPrompt == "" {
		return false, nil
	}
	res, err := tx.Exec(`
		UPDATE agent_thread_marks SET first_prompt = ?
		WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ? AND first_prompt = ''`,
		p.FirstPrompt, p.Team, p.Channel, p.Thread)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

package cache

import (
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Thread groups (docs/fork.md, "Thread groups"): named sets of pinned
// threads. A group is a row of pinned_thread_groups; a pinned thread's
// group is its row's thread_group (0 for none), so unpinning a thread,
// which deletes its row, takes it out of its group in this binary and in
// an older one alike. Both are additions an older binary never reads:
// its statements on agent_thread_marks name their columns, so they leave
// thread_group as it is (an update) or at its default (an insert).
//
// Every write goes through writePinnedThreads, so it moves the version
// once and every slk sharing the cache reads it. A group no pinned thread
// is in is not listed, and the next group write deletes it. Ids never
// come back (AUTOINCREMENT): a row restored with an old group's id never
// lands in a newer group.

var (
	errThreadGroupNotPinned = errors.New("that thread is not pinned")
	errThreadGroupGone      = errors.New("that group is gone")
)

// migrateThreadGroups adds the group column and table. It runs after
// migratePinnedThreads made agent_thread_marks' pinned columns.
func (db *DB) migrateThreadGroups() error {
	if err := db.addColumn(`ALTER TABLE agent_thread_marks ADD COLUMN thread_group INTEGER NOT NULL DEFAULT 0`); err != nil {
		return err
	}
	_, err := db.conn.Exec(`
		CREATE TABLE IF NOT EXISTS pinned_thread_groups (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			workspace_id TEXT NOT NULL,
			name TEXT NOT NULL,
			icon TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`)
	return err
}

// PinnedThreadGroups is workspaceID's groups that hold a pinned thread,
// by name (case ignored), then id.
func (db *DB) PinnedThreadGroups(workspaceID string) ([]pinned.ThreadGroup, error) {
	rows, err := db.conn.Query(`
		SELECT id, name, icon FROM pinned_thread_groups g
		WHERE workspace_id = ? AND EXISTS (
			SELECT 1 FROM agent_thread_marks m WHERE `+groupMember+` AND m.thread_group = g.id)
		ORDER BY id`, workspaceID)
	if err != nil {
		return nil, fmt.Errorf("listing thread groups: %w", err)
	}
	defer rows.Close()
	var out []pinned.ThreadGroup
	for rows.Next() {
		g := pinned.ThreadGroup{Team: workspaceID}
		if err := rows.Scan(&g.ID, &g.Name, &g.Icon); err != nil {
			return nil, fmt.Errorf("scanning thread group: %w", err)
		}
		out = append(out, g)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sortThreadGroups(out)
	return out, nil
}

// sortThreadGroups orders gs by name, case ignored, then by id.
func sortThreadGroups(gs []pinned.ThreadGroup) {
	sort.SliceStable(gs, func(i, j int) bool {
		a, b := strings.ToLower(gs[i].Name), strings.ToLower(gs[j].Name)
		return a < b
	})
}

// SetPinnedThreadGroup puts the pinned thread k in group (0: out of its
// group). A thread that is not pinned, or a group of another workspace
// or gone, is refused. Putting it where it is changes nothing.
func (db *DB) SetPinnedThreadGroup(k pinned.Key, group int64) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if group != 0 {
			if err := threadGroupExists(tx, k.Team, group); err != nil {
				return false, err
			}
		}
		changed, err := setThreadGroup(tx, k, group)
		if err != nil {
			return false, err
		}
		return changed, dropEmptyThreadGroups(tx, k.Team)
	})
	if err != nil {
		return fmt.Errorf("setting thread group: %w", err)
	}
	return nil
}

// NewPinnedThreadGroup puts the pinned thread k in the group named name:
// a listed group of its workspace with that name (case ignored), else a
// new one, made now. It answers the group's id.
func (db *DB) NewPinnedThreadGroup(k pinned.Key, name string, now time.Time) (int64, error) {
	var id int64
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		var pinnedNow int
		if err := tx.QueryRow(`SELECT COUNT(*) FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			threadWorkspace(k.Team, k.Channel), k.Channel, k.Thread).Scan(&pinnedNow); err != nil {
			return false, err
		}
		if pinnedNow == 0 {
			return false, errThreadGroupNotPinned
		}
		rows, err := tx.Query(`
			SELECT id, name FROM pinned_thread_groups g WHERE workspace_id = ? AND EXISTS (
				SELECT 1 FROM agent_thread_marks m WHERE `+groupMember+` AND m.thread_group = g.id)
			ORDER BY id`, k.Team)
		if err != nil {
			return false, err
		}
		for rows.Next() {
			var gid int64
			var gname string
			if err := rows.Scan(&gid, &gname); err != nil {
				rows.Close()
				return false, err
			}
			if id == 0 && strings.EqualFold(gname, name) {
				id = gid
			}
		}
		rows.Close()
		made := id == 0
		if made {
			res, err := tx.Exec(`INSERT INTO pinned_thread_groups (workspace_id, name, icon, created_at) VALUES (?, ?, '', ?)`,
				k.Team, name, now.Unix())
			if err != nil {
				return false, err
			}
			if id, err = res.LastInsertId(); err != nil {
				return false, err
			}
		}
		moved, err := setThreadGroup(tx, k, id)
		if err != nil {
			return false, err
		}
		return made || moved, dropEmptyThreadGroups(tx, k.Team)
	})
	if err != nil {
		return 0, fmt.Errorf("making thread group: %w", err)
	}
	return id, nil
}

// EditPinnedThreadGroup gives g's group g's name and icon.
func (db *DB) EditPinnedThreadGroup(g pinned.ThreadGroup) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if err := threadGroupExists(tx, g.Team, g.ID); err != nil {
			return false, err
		}
		res, err := tx.Exec(`UPDATE pinned_thread_groups SET name = ?, icon = ? WHERE workspace_id = ? AND id = ? AND (name != ? OR icon != ?)`,
			g.Name, g.Icon, g.Team, g.ID, g.Name, g.Icon)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
	if err != nil {
		return fmt.Errorf("editing thread group: %w", err)
	}
	return nil
}

// UngroupPinnedThreads takes every thread out of workspaceID's group id
// and deletes the group; the threads stay pinned.
func (db *DB) UngroupPinnedThreads(workspaceID string, id int64) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if err := threadGroupExists(tx, workspaceID, id); err != nil {
			return false, err
		}
		slack, noSlack := bothWorkspaces(workspaceID) // threadworkspace_fork.go
		if _, err := tx.Exec(`UPDATE agent_thread_marks SET thread_group = 0 WHERE workspace_id IN (?, ?) AND thread_group = ?`, slack, noSlack, id); err != nil {
			return false, err
		}
		return true, dropEmptyThreadGroups(tx, workspaceID)
	})
	if err != nil {
		return fmt.Errorf("ungrouping threads: %w", err)
	}
	return nil
}

// threadGroupExists refuses a group that is not team's or is not listed.
func threadGroupExists(tx *sql.Tx, team string, id int64) error {
	var n int
	if err := tx.QueryRow(`
		SELECT COUNT(*) FROM pinned_thread_groups g WHERE workspace_id = ? AND id = ? AND EXISTS (
			SELECT 1 FROM agent_thread_marks m WHERE `+groupMember+` AND m.thread_group = g.id)`,
		team, id).Scan(&n); err != nil {
		return err
	}
	if n == 0 {
		return errThreadGroupGone
	}
	return nil
}

// setThreadGroup writes k's thread_group, refusing a thread not pinned.
func setThreadGroup(tx *sql.Tx, k pinned.Key, group int64) (bool, error) {
	k = storedKey(k) // threadworkspace_fork.go
	var was int64
	err := tx.QueryRow(`SELECT thread_group FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		k.Team, k.Channel, k.Thread).Scan(&was)
	if errors.Is(err, sql.ErrNoRows) {
		return false, errThreadGroupNotPinned
	}
	if err != nil || was == group {
		return false, err
	}
	_, err = tx.Exec(`UPDATE agent_thread_marks SET thread_group = ? WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
		group, k.Team, k.Channel, k.Thread)
	return err == nil, err
}

// dropEmptyThreadGroups deletes team's groups no pinned thread is in.
// They are not listed, so this changes nothing a reader sees.
func dropEmptyThreadGroups(tx *sql.Tx, team string) error {
	slack, noSlack := bothWorkspaces(team) // threadworkspace_fork.go
	_, err := tx.Exec(`
		DELETE FROM pinned_thread_groups WHERE workspace_id = ? AND id NOT IN (
			SELECT thread_group FROM agent_thread_marks WHERE workspace_id IN (?, ?))`, team, slack, noSlack)
	return err
}

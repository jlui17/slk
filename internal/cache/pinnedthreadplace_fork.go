package cache

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Places (docs/fork.md, "Thread groups"): where the reader put a pinned
// thread, or a thread group, in the sidebar's list by hand. Each is one
// column, place_at, on the thread's row and on the group's: a time in
// Unix nanoseconds on the scale the list sorts by (pinned.ListAt), 0 for
// none. Nanoseconds, where the table's other times are seconds, because
// a place is the middle of two others. Both columns are additions an
// older binary never reads or writes.
func (db *DB) migrateThreadPlaces() error {
	for _, stmt := range []string{
		`ALTER TABLE agent_thread_marks ADD COLUMN place_at INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE pinned_thread_groups ADD COLUMN place_at INTEGER NOT NULL DEFAULT 0`,
	} {
		if err := db.addColumn(stmt); err != nil {
			return err
		}
	}
	return nil
}

// PlacePinnedThread puts the pinned thread k in group (0: out of its
// group) at the place at (zero: none, so it sorts by its activity). A
// thread that is not pinned, or a group that is not its workspace's, is
// refused. Writing what the row holds changes nothing. A group this
// write takes the last thread out of keeps its row until the next group
// write, so putting the thread back finds it. room is the places slk
// gives other entries of the list to make room beside it
// (pinned.MakeRoom), written with it or not at all.
func (db *DB) PlacePinnedThread(k pinned.Key, group int64, at time.Time, room ...pinned.Place) error {
	return db.placePinnedThread(k, pinned.ThreadGroup{ID: group}, at, time.Time{}, room)
}

// PlacePinnedThreadBack is PlacePinnedThread for the Undo of a move that
// took k, its last thread, out of group (a place, or an unpin, whose
// Undo calls this after the save that pins k again): it puts k back in
// it, and makes the group's row again when it is gone, with its id,
// name, icon and place, made now.
// The row of a group no thread is in is deleted by the next group write
// of any slk on the cache, and by the move itself in a build from before
// the row was kept, so an Undo cannot count on it. A group with no name
// is one the Undo did not know: it is not made again.
func (db *DB) PlacePinnedThreadBack(k pinned.Key, group pinned.ThreadGroup, at, now time.Time, room ...pinned.Place) error {
	return db.placePinnedThread(k, group, at, now, room)
}

// placePinnedThread is both: a group with a name is made again, at now,
// when its row is gone.
func (db *DB) placePinnedThread(k pinned.Key, group pinned.ThreadGroup, at, now time.Time, room []pinned.Place) error {
	team := k.Team   // the groups' workspace_id: a group holds both kinds of thread
	k = storedKey(k) // threadworkspace_fork.go
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		remade := false
		if group.ID != 0 {
			var of string
			err := tx.QueryRow(`SELECT workspace_id FROM pinned_thread_groups WHERE id = ?`, group.ID).Scan(&of)
			switch {
			case errors.Is(err, sql.ErrNoRows) && group.Name != "":
				if _, err := tx.Exec(`INSERT INTO pinned_thread_groups (id, workspace_id, name, icon, created_at, place_at) VALUES (?, ?, ?, ?, ?, ?)`,
					group.ID, team, group.Name, group.Icon, now.Unix(), placeUnix(group.PlaceAt)); err != nil {
					return false, err
				}
				remade = true
			case errors.Is(err, sql.ErrNoRows) || err == nil && of != team:
				return false, errThreadGroupGone
			case err != nil:
				return false, err
			}
		}
		var wasGroup, wasPlace int64
		err := tx.QueryRow(`SELECT thread_group, place_at FROM agent_thread_marks WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
			k.Team, k.Channel, k.Thread).Scan(&wasGroup, &wasPlace)
		if errors.Is(err, sql.ErrNoRows) {
			return false, errThreadGroupNotPinned
		}
		if err != nil {
			return false, err
		}
		changed := wasGroup != group.ID || wasPlace != placeUnix(at)
		if changed {
			if _, err := tx.Exec(`UPDATE agent_thread_marks SET thread_group = ?, place_at = ? WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?`,
				group.ID, placeUnix(at), k.Team, k.Channel, k.Thread); err != nil {
				return false, err
			}
		}
		made, err := makeRoom(tx, team, room)
		if err != nil {
			return false, err
		}
		return changed || made || remade, dropEmptyThreadGroups(tx, team, wasGroup)
	})
	if err != nil {
		return fmt.Errorf("placing pinned thread: %w", err)
	}
	return nil
}

// PlacePinnedThreadGroup gives workspaceID's group id the place at
// (zero: none, so it sits where its first thread sorts), and room's
// entries theirs, as PlacePinnedThread does.
func (db *DB) PlacePinnedThreadGroup(workspaceID string, id int64, at time.Time, room ...pinned.Place) error {
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		if err := threadGroupExists(tx, workspaceID, id); err != nil {
			return false, err
		}
		res, err := tx.Exec(`UPDATE pinned_thread_groups SET place_at = ? WHERE workspace_id = ? AND id = ? AND place_at != ?`,
			placeUnix(at), workspaceID, id, placeUnix(at))
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return false, err
		}
		made, err := makeRoom(tx, workspaceID, room)
		return n > 0 || made, err
	})
	if err != nil {
		return fmt.Errorf("placing thread group: %w", err)
	}
	return nil
}

// makeRoom writes room, the places of team's threads and groups that a
// place in hand moves to make room, and refuses one that is not there
// or is another workspace's: the write in hand is then undone with it.
// changed says a row took a place it did not hold.
func makeRoom(tx *sql.Tx, team string, room []pinned.Place) (changed bool, err error) {
	for _, r := range room {
		table, where, args := `pinned_thread_groups`, `workspace_id = ? AND id = ?`, []any{team, r.Group}
		if r.Group == 0 {
			if r.Key.Team != team {
				return false, fmt.Errorf("making room: %+v is not in %s's list", r, team)
			}
			k := storedKey(r.Key) // threadworkspace_fork.go
			table, where, args = `agent_thread_marks`, `workspace_id = ? AND channel_id = ? AND thread_ts = ?`, []any{k.Team, k.Channel, k.Thread}
		}
		var was int64
		err := tx.QueryRow(`SELECT place_at FROM `+table+` WHERE `+where, args...).Scan(&was)
		if errors.Is(err, sql.ErrNoRows) {
			return false, fmt.Errorf("making room: %+v is not in the list", r)
		}
		if err != nil {
			return false, err
		}
		if was == placeUnix(r.At) {
			continue
		}
		if _, err := tx.Exec(`UPDATE `+table+` SET place_at = ? WHERE `+where, append([]any{placeUnix(r.At)}, args...)...); err != nil {
			return false, err
		}
		changed = true
	}
	return changed, nil
}

// placeUnix is a place as its column stores it: Unix nanoseconds, 0 for
// none.
func placeUnix(t time.Time) int64 {
	if t.IsZero() {
		return 0
	}
	return t.UnixNano()
}

// placeTime is placeUnix's inverse.
func placeTime(ns int64) time.Time {
	if ns == 0 {
		return time.Time{}
	}
	return time.Unix(0, ns)
}

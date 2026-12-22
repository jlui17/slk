package cache

import (
	"database/sql"
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// pinnedChangeColumns is the columns a change slk makes on its own may
// write, each with its value in a pin: every column a move writes but
// pinned_at.
var pinnedChangeColumns = []struct {
	name string
	of   func(pinned.Pin) any
}{
	{"settled_at", func(p pinned.Pin) any { return pinUnix(p.SettledAt) }},
	{"auto_settled", func(p pinned.Pin) any { return p.AutoSettled }},
	{"unsettled_at", func(p pinned.Pin) any { return pinUnix(p.UnsettledAt) }},
	{"snooze_until", func(p pinned.Pin) any { return pinUnix(p.SnoozeUntil) }},
	{"until_woken", func(p pinned.Pin) any { return p.UntilWoken }},
	{"woke_at", func(p pinned.Pin) any { return pinUnix(p.WokeAt) }},
	{"verdict_key", func(p pinned.Pin) any { return p.VerdictKey }},
	{"verdict_state", func(p pinned.Pin) any { return string(p.VerdictState) }},
}

// ChangePinnedThread writes the columns in which now differs from was,
// and moves the version, while the thread is still pinned as was has it
// (pinned at the same time, as PinnedThreads reads it: an older build's
// mark has pinned_at 0 and is pinned at its marked_at) and each of those
// columns still holds what was holds. Otherwise it writes nothing:
// another slk changed or unpinned the thread since this one read it,
// and what it did stands.
//
// It is the write of a change slk makes on its own (a verdict, a wake,
// an auto-settle): slk made it on the pin as it last read it, which may
// be two seconds old. SavePinnedThread is the write of a move of his:
// it writes the whole pin as the slk he made it in showed it, and pins
// a thread that is not pinned.
func (db *DB) ChangePinnedThread(was, now pinned.Pin) error {
	k := storedKey(was.Key)
	var set, held []string
	var to, from []any
	for _, c := range pinnedChangeColumns {
		if a, b := c.of(was), c.of(now); a != b {
			set, to = append(set, c.name+" = ?"), append(to, b)
			held, from = append(held, c.name+" = ?"), append(from, a)
		}
	}
	if len(set) == 0 {
		return nil
	}
	args := append(to, k.Team, k.Channel, k.Thread, pinUnix(was.PinnedAt))
	err := db.writePinnedThreads(func(tx *sql.Tx) (bool, error) {
		res, err := tx.Exec(`
			UPDATE agent_thread_marks SET `+strings.Join(set, ", ")+`
			WHERE workspace_id = ? AND channel_id = ? AND thread_ts = ?
			AND CASE WHEN pinned_at = 0 THEN marked_at ELSE pinned_at END = ?
			AND `+strings.Join(held, " AND "), append(args, from...)...)
		if err != nil {
			return false, err
		}
		n, err := res.RowsAffected()
		return n > 0, err
	})
	if err != nil {
		return fmt.Errorf("changing pinned thread: %w", err)
	}
	return nil
}

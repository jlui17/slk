package cache

import (
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// What the walk found (pinnedwalk_fork_test.go), each as the shortest
// run of calls that showed it.

// A title written as the row already holds it changes nothing a reader
// is answered, so the version stays: when it moved, every slk on the
// cache read the pins again for nothing.
func TestPinnedThreadTitles_ATitleWrittenAsStoredLeavesTheVersion(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "200.000002"}
	for _, c := range []struct {
		name  string
		first func(db *DB) error // puts the title there
		again func(db *DB) error // writes it as it is
	}{
		{"no typed title, taken away again",
			func(db *DB) error { return nil },
			func(db *DB) error { return db.SavePinnedThreadTypedTitle(k, "") }},
		{"a typed title, typed again",
			func(db *DB) error { return db.SavePinnedThreadTypedTitle(k, "Order tubes") },
			func(db *DB) error { return db.SavePinnedThreadTypedTitle(k, "Order tubes") }},
		{"no title, the model's empty one",
			func(db *DB) error { return nil },
			func(db *DB) error { _, err := db.SavePinnedThreadAutoTitle(k, "", false); return err }},
		{"the model's title, asked for and the same",
			func(db *DB) error { _, err := db.SavePinnedThreadAutoTitle(k, "Fix the kiosk", true); return err },
			func(db *DB) error { _, err := db.SavePinnedThreadAutoTitle(k, "Fix the kiosk", true); return err }},
	} {
		t.Run(c.name, func(t *testing.T) {
			db := newPaneStateTestDB(t)
			pinFor(t, db, k)
			if err := c.first(db); err != nil {
				t.Fatal(err)
			}
			before, pins := pinnedVersion(t, db), pinnedList(t, db, "T1")
			if err := c.again(db); err != nil {
				t.Fatal(err)
			}
			if got := pinnedList(t, db, "T1"); len(got) != 1 || got[0] != pins[0] {
				t.Fatalf("the write changed the pin: %+v, was %+v", got, pins)
			}
			if got := pinnedVersion(t, db); got != before {
				t.Errorf("the version moved from %d to %d with a title written as it was stored", before, got)
			}
		})
	}
}

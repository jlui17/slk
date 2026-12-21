package cache

import (
	"fmt"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Invented content only: a bike shop's kiosk threads.

func titlesDB(t *testing.T) *DB {
	t.Helper()
	db, err := New(oldMarksDB(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return db
}

func titleKey(ch, ts string) pinned.Key { return pinned.Key{Team: "T1", Channel: ch, Thread: ts} }

// titlesOf is what PinnedThreads says of k's titles.
func titlesOf(t *testing.T, db *DB, k pinned.Key) (auto, typed string) {
	t.Helper()
	for _, p := range pinnedList(t, db, k.Team) {
		if p.Key == k {
			return p.AutoTitle, p.TypedTitle
		}
	}
	t.Fatalf("%v is not pinned", k)
	return "", ""
}

// The model's title lands once on a thread with no title and moves the
// version; PinnedThreads reads it; a second automatic title does not
// replace it, and Auto rename (asked) does.
func TestPinnedThreadTitles_AutoTitleLandsOnceAndAskedReplaces(t *testing.T) {
	db := titlesDB(t)
	k := titleKey("C1", "100.0")
	v := pinnedVersion(t, db)
	if changed, err := db.SavePinnedThreadAutoTitle(k, "[KIOSK-12] label printer", false); err != nil || !changed {
		t.Fatalf("first auto title: %v, %v", changed, err)
	}
	if got := pinnedVersion(t, db); got != v+1 {
		t.Errorf("version %d after the title, want %d", got, v+1)
	}
	if auto, typed := titlesOf(t, db, k); auto != "[KIOSK-12] label printer" || typed != "" {
		t.Errorf("titles %q %q", auto, typed)
	}
	if changed, _ := db.SavePinnedThreadAutoTitle(k, "van keys", false); changed {
		t.Error("a second automatic title replaced the first")
	}
	if auto, _ := titlesOf(t, db, k); auto != "[KIOSK-12] label printer" {
		t.Errorf("auto title %q after a second automatic one", auto)
	}
	if changed, _ := db.SavePinnedThreadAutoTitle(k, "label printer jam", true); !changed {
		t.Error("Auto rename did not land")
	}
	if auto, _ := titlesOf(t, db, k); auto != "label printer jam" {
		t.Errorf("auto title %q after Auto rename", auto)
	}
}

// A typed title wins: no automatic title lands on it; an empty one takes
// it away, and the model's shows again; Auto rename clears it.
func TestPinnedThreadTitles_TypedTitleOwnsTheRowUntilAutoRename(t *testing.T) {
	db := titlesDB(t)
	k := titleKey("C1", "100.0")
	if _, err := db.SavePinnedThreadAutoTitle(k, "label printer", false); err != nil {
		t.Fatal(err)
	}
	v := pinnedVersion(t, db)
	if err := db.SavePinnedThreadTypedTitle(k, "Printer <wide> & \"labels\" 🖨"); err != nil {
		t.Fatal(err)
	}
	if got := pinnedVersion(t, db); got != v+1 {
		t.Errorf("version %d after the typed title, want %d", got, v+1)
	}
	if auto, typed := titlesOf(t, db, k); auto != "label printer" || typed != "Printer <wide> & \"labels\" 🖨" {
		t.Errorf("titles %q %q", auto, typed)
	}
	k2 := titleKey("C2", "200.0")
	if err := db.SavePinnedThreadTypedTitle(k2, "ספירת מלאי"); err != nil {
		t.Fatal(err)
	}
	if ok, _ := db.ClaimPinnedThreadTitle(k2, time.Unix(1800000000, 0), time.Hour, 24*time.Hour); ok {
		t.Error("a thread with a typed title was claimed for the model")
	}
	if changed, _ := db.SavePinnedThreadAutoTitle(k2, "stock count", false); !changed {
		t.Error("an automatic title in flight when the reader typed did not land under the typed one")
	}
	if auto, typed := titlesOf(t, db, k2); auto != "stock count" || typed != "ספירת מלאי" {
		t.Errorf("under a typed title: %q %q; want the typed one kept", auto, typed)
	}
	if err := db.SavePinnedThreadTypedTitle(k, ""); err != nil {
		t.Fatal(err)
	}
	if auto, typed := titlesOf(t, db, k); auto != "label printer" || typed != "" {
		t.Errorf("after taking the typed title away: %q %q", auto, typed)
	}
	if changed, _ := db.SavePinnedThreadAutoTitle(k2, "stock count v2", true); !changed {
		t.Error("Auto rename did not land on a typed title")
	}
	if auto, typed := titlesOf(t, db, k2); auto != "stock count v2" || typed != "" {
		t.Errorf("after Auto rename: %q %q; want the model's title and no typed one", auto, typed)
	}
}

// Every write of a pin keeps its titles: a settle and a snooze (this
// binary's upsert), an older binary's upsert and its four-column insert;
// an unpin deletes them with the row, and Undo's save of the pin as it
// was brings them back.
func TestPinnedThreadTitles_MovesKeepThemAndUnpinDeletesThem(t *testing.T) {
	db := titlesDB(t)
	k := titleKey("C1", "100.0")
	if _, err := db.SavePinnedThreadAutoTitle(k, "label printer", false); err != nil {
		t.Fatal(err)
	}
	if err := db.SavePinnedThreadTypedTitle(k, "Wide labels"); err != nil {
		t.Fatal(err)
	}
	keeps := func(what string) {
		t.Helper()
		if auto, typed := titlesOf(t, db, k); auto != "label printer" || typed != "Wide labels" {
			t.Errorf("after %s: titles %q %q", what, auto, typed)
		}
	}
	pin := pinned.Pin{Key: k, PinnedAt: time.Unix(1700000000, 0)}
	pin.SettledAt = time.Unix(1700001000, 0)
	if err := db.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	keeps("a settle saved with no titles")
	pin.SettledAt, pin.SnoozeUntil = time.Time{}, time.Unix(1700009000, 0)
	pin.AutoTitle = "stale title"
	if err := db.SavePinnedThread(pin); err != nil {
		t.Fatal(err)
	}
	keeps("a snooze saved with an older title in memory")
	// An older binary's SavePinnedThread: the upsert of every column it
	// knows, and its :agent mark.
	if _, err := db.conn.Exec(`
		INSERT INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at,
			pinned_at, settled_at, auto_settled, unsettled_at, snooze_until, until_woken, woke_at,
			verdict_key, verdict_state)
		VALUES ('T1', 'C1', '100.0', 1, 1, 0, 0, 0, 0, 0, 0, '', '')
		ON CONFLICT (workspace_id, channel_id, thread_ts) DO UPDATE SET
			pinned_at = excluded.pinned_at, settled_at = excluded.settled_at, snooze_until = excluded.snooze_until`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.conn.Exec(`INSERT OR IGNORE INTO agent_thread_marks (workspace_id, channel_id, thread_ts, marked_at) VALUES ('T1', 'C1', '100.0', 5)`); err != nil {
		t.Fatal(err)
	}
	keeps("an older binary's writes")

	if err := db.UnpinThread(k.Team, k.Channel, k.Thread); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := db.conn.QueryRow(`SELECT COUNT(*) FROM agent_thread_marks WHERE channel_id = 'C1' AND (auto_title <> '' OR typed_title <> '')`).Scan(&left); err != nil || left != 0 {
		t.Errorf("titles left after the unpin: %d, %v", left, err)
	}
	// Undo of the unpin saves the pin as slk held it, titles included.
	back := pinned.Pin{Key: k, PinnedAt: time.Unix(1700000000, 0), AutoTitle: "label printer", TypedTitle: "Wide labels"}
	if err := db.SavePinnedThread(back); err != nil {
		t.Fatal(err)
	}
	keeps("Undo of the unpin")
}

// One claim among the slks sharing the cache: the first wins, the next
// loses until the wait has passed since; a thread with a title is
// claimed by nobody. A claim moves no version.
func TestPinnedThreadTitles_OneClaimUntilTheWaitPasses(t *testing.T) {
	db := titlesDB(t)
	k := titleKey("C1", "100.0")
	at := time.Unix(1800000000, 0)
	v := pinnedVersion(t, db)
	if ok, err := db.ClaimPinnedThreadTitle(k, at, time.Hour, 24*time.Hour); err != nil || !ok {
		t.Fatalf("first claim: %v, %v", ok, err)
	}
	if ok, _ := db.ClaimPinnedThreadTitle(k, at.Add(time.Minute), time.Hour, 24*time.Hour); ok {
		t.Error("a second slk claimed the same thread a minute later")
	}
	if ok, _ := db.ClaimPinnedThreadTitle(k, at.Add(time.Hour), time.Hour, 24*time.Hour); !ok {
		t.Error("no claim after the wait passed")
	}
	if got := pinnedVersion(t, db); got != v {
		t.Errorf("a claim moved the version: %d, want %d", got, v)
	}
	// Taking a typed title away lets any slk ask at once.
	if err := db.SavePinnedThreadTypedTitle(k, "Printer"); err != nil {
		t.Fatal(err)
	}
	if err := db.SavePinnedThreadTypedTitle(k, ""); err != nil {
		t.Fatal(err)
	}
	if ok, _ := db.ClaimPinnedThreadTitle(k, at.Add(time.Hour+time.Minute), time.Hour, 24*time.Hour); !ok {
		t.Error("no claim right after the typed title was taken away")
	}
	if _, err := db.SavePinnedThreadAutoTitle(k, "label printer", false); err != nil {
		t.Fatal(err)
	}
	if ok, _ := db.ClaimPinnedThreadTitle(k, at.Add(5*time.Hour), time.Hour, 24*time.Hour); ok {
		t.Error("a thread with a title was claimed")
	}
}

// A model that keeps failing is asked ever more seldom by every slk
// sharing the cache: the wait doubles after each failed request, from an
// hour to at most a day, so over a week the thread is asked 11 times
// (hours 0, 1, 3, 7, 15, 31, 55, 79, 103, 127 and 151), not 168. A
// typed title taken away starts afresh.
func TestPinnedThreadTitles_FailuresWaitLongerUpToADay(t *testing.T) {
	db := titlesDB(t)
	k := titleKey("C1", "100.0")
	start := time.Unix(1800000000, 0)
	var hours []int
	for at := start; at.Before(start.Add(7 * 24 * time.Hour)); at = at.Add(5 * time.Minute) {
		ok, err := db.ClaimPinnedThreadTitle(k, at, time.Hour, 24*time.Hour)
		if err != nil {
			t.Fatal(err)
		}
		if ok {
			hours = append(hours, int(at.Sub(start)/time.Hour))
			if err := db.NotePinnedThreadTitleFailed(k); err != nil {
				t.Fatal(err)
			}
		}
	}
	if got, want := fmt.Sprint(hours), "[0 1 3 7 15 31 55 79 103 127 151]"; got != want {
		t.Errorf("claims at hours %s; want %s", got, want)
	}
	if err := db.SavePinnedThreadTypedTitle(k, ""); err != nil {
		t.Fatal(err)
	}
	if ok, _ := db.ClaimPinnedThreadTitle(k, start.Add(152*time.Hour), time.Hour, 24*time.Hour); !ok {
		t.Error("after an empty typed title: no claim; want one at once")
	}
}

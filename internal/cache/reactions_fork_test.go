package cache

import (
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// One event reaches the cache once per slk. A removal takes one off
// once, and counts again once the user has reacted again; another
// user's removal, or another emoji's, is its own. A removal by a user
// the list does not name, asked to be skipped, changes nothing and
// leaves no record, so the same removal counts when it is not skipped.
func TestApplyReactionEvent_CountsEachEventOnceHoweverManySlks(t *testing.T) {
	path := filepath.Join(t.TempDir(), "cache.db")
	var slks []*DB
	for range 3 {
		db, err := New(path)
		if err != nil {
			t.Fatalf("New: %v", err)
		}
		t.Cleanup(func() { db.Close() })
		slks = append(slks, db)
	}
	// Slack listed two of fire's ten users; eyes was stored once per slk
	// by an earlier build.
	if err := slks[0].UpsertReaction("1.0", "C1", "fire", []string{"U0BEN", "U0CLEO"}, 10); err != nil {
		t.Fatalf("UpsertReaction: %v", err)
	}
	if err := slks[0].UpsertReaction("1.0", "C1", "eyes", []string{"U0BEN", "U0BEN", "U0BEN"}, 3); err != nil {
		t.Fatalf("UpsertReaction: %v", err)
	}
	event := func(emoji, user string, remove, skipUnlistedRemoval bool) {
		t.Helper()
		for _, db := range slks {
			if err := db.ApplyReactionEvent("C1", "1.0", emoji, user, remove, skipUnlistedRemoval); err != nil {
				t.Fatalf("ApplyReactionEvent: %v", err)
			}
		}
	}
	want := func(step string, rows ...ReactionRow) {
		t.Helper()
		got, err := slks[2].GetReactions("1.0", "C1")
		if err != nil {
			t.Fatalf("GetReactions: %v", err)
		}
		same := func(a, b ReactionRow) bool {
			return a.Emoji == b.Emoji && a.Count == b.Count && slices.Equal(a.UserIDs, b.UserIDs)
		}
		by := func(a, b ReactionRow) int { return strings.Compare(a.Emoji, b.Emoji) }
		slices.SortFunc(got, by)
		slices.SortFunc(rows, by)
		if !slices.EqualFunc(got, rows, same) {
			t.Errorf("after %s, asked of 3 slks: stored %+v, want %+v", step, got, rows)
		}
	}
	fire := func(count int, users ...string) ReactionRow {
		return ReactionRow{Emoji: "fire", UserIDs: users, Count: count}
	}
	eyes := ReactionRow{Emoji: "eyes", UserIDs: []string{"U0BEN"}, Count: 1}

	event("fire", "U1", true, false)
	want("a removal by a user the list does not name", fire(9, "U0BEN", "U0CLEO"), ReactionRow{Emoji: "eyes", UserIDs: []string{"U0BEN", "U0BEN", "U0BEN"}, Count: 3})
	event("fire", "U2", true, false)
	event("eyes", "U0DAN", false, false)
	event("eyes", "U0DAN", true, false)
	want("another user's removal, and an add and a removal of another emoji", fire(8, "U0BEN", "U0CLEO"), eyes)
	event("fire", "U1", true, false)
	want("the first removal again", fire(8, "U0BEN", "U0CLEO"), eyes)
	event("fire", "U1", false, false)
	want("that user's add", fire(9, "U0BEN", "U0CLEO", "U1"), eyes)
	event("fire", "U1", true, false)
	want("that user's removal after the add", fire(8, "U0BEN", "U0CLEO"), eyes)
	event("fire", "U3", true, true)
	want("a skipped removal by a user the list does not name", fire(8, "U0BEN", "U0CLEO"), eyes)
	event("fire", "U3", true, false)
	want("the same removal, not skipped", fire(7, "U0BEN", "U0CLEO"), eyes)
	event("eyes", "U0BEN", true, false)
	want("the removal of an emoji's last user", fire(7, "U0BEN", "U0CLEO"))
}

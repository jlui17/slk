package cache

import "testing"

// A transaction takes the write lock as it begins (dsnPragmas), so a
// membership answer that names every queried channel as failed, which
// leaves each as it was, begins none: it waited the busy timeout for a
// lock it had no use for and failed as locked.
func TestApplyMembership_EveryIDFailedTakesNoWriteLock(t *testing.T) {
	db := underAnotherWriter(t)
	wantNoWait(t, "ApplyMembership with every queried id failed", func() error {
		return db.ApplyMembership("T1", []string{"C1", "C2"}, MembershipReported(nil, []string{"C1", "C2"}))
	})
}

// The guard leaves a mixed answer alone: the channels it reports on are
// written, and the failed one keeps what it had.
func TestApplyMembership_MixedAnswerStillWrites(t *testing.T) {
	db := setupDBWithWorkspace(t)
	defer db.Close()
	for _, id := range []string{"C1", "C2", "C3"} {
		if err := db.UpsertChannel(Channel{ID: id, WorkspaceID: "T1", Name: id, Type: "channel", IsMember: id != "C1"}); err != nil {
			t.Fatal(err)
		}
	}
	if err := db.ApplyMembership("T1", []string{"C1", "C2", "C3"}, MembershipReported([]string{"C1"}, []string{"C3"})); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]bool{"C1": true, "C2": false, "C3": true} {
		ch, err := db.GetChannel(id)
		if err != nil {
			t.Fatal(err)
		}
		if ch.IsMember != want {
			t.Errorf("%s is_member = %v, want %v", id, ch.IsMember, want)
		}
	}
}

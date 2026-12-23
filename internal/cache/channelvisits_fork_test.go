package cache

import "testing"

// A visit is stored at its time when that is after every visit the
// cache holds, and else one second after the newest: no two visits tie,
// whichever workspace or slk made them, and a conversation visited
// again moves to the newest.
func TestRecordChannelVisitAt_NoTwoVisitsTie(t *testing.T) {
	db := newPaneStateTestDB(t)
	visit := func(ws, ch string, at int64) {
		t.Helper()
		if err := db.RecordChannelVisitAt(ws, ch, at); err != nil {
			t.Fatalf("RecordChannelVisitAt: %v", err)
		}
	}
	visit("T1", "C1", 1700000000)
	visit("T1", "C2", 1700000000) // inside the same second
	visit("T2", "C3", 1699999990) // another workspace, a clock behind
	visit("T1", "C4", 1700000100)
	visit("T1", "C1", 1700000100) // visited again, inside that second

	want := map[string]map[string]int64{
		"T1": {"C1": 1700000101, "C2": 1700000001, "C4": 1700000100},
		"T2": {"C3": 1700000002},
	}
	for ws, visits := range want {
		got, err := db.GetChannelVisits(ws)
		if err != nil {
			t.Fatalf("GetChannelVisits: %v", err)
		}
		if len(got) != len(visits) {
			t.Errorf("%s holds %v, want %v", ws, got, visits)
		}
		for ch, at := range visits {
			if got[ch] != at {
				t.Errorf("%s/%s is stored at %d, want %d", ws, ch, got[ch], at)
			}
		}
	}
}

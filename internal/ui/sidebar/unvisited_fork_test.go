package sidebar

import (
	"slices"
	"testing"
	"time"

	"github.com/gammons/slk/internal/cache"
)

// A conversation kept until visited shows whatever its read state, and
// nothing else the list hides shows with it. Once it has been the
// conversation on screen the list's own rule holds again.
func TestKeepUntilVisited(t *testing.T) {
	now := time.Date(2026, 4, 29, 12, 0, 0, 0, time.UTC)
	old := formatSlackTS(now.Add(-90 * 24 * time.Hour))
	m := New([]ChannelItem{
		{ID: "C1", Name: "general", Type: "channel"},
		{ID: "C2", Name: "random", Type: "channel"},
		{ID: "D-new", Name: "cleo", Type: "dm", DMUserID: "U1"},
		{ID: "D-never-read", Name: "dara", Type: "dm", DMUserID: "U2"},
		{ID: "D-old", Name: "emil", Type: "dm", DMUserID: "U3"},
		{ID: "D-gone", Name: "farah", Type: "dm", DMUserID: "U4"},
	})
	m.SetReadStateReader(func() map[string]cache.ReadState {
		return map[string]cache.ReadState{"D-old": {LastReadTS: old}}
	})
	m.SetNowFunc(func() time.Time { return now })
	m.SetStaleThreshold(30 * 24 * time.Hour)
	m.SetDeactivatedUsers(map[string]bool{"U4": true})
	m.SetActiveChannelID("C1")
	shown := func() []string {
		var ids []string
		for _, it := range m.VisibleItems() {
			ids = append(ids, it.ID)
		}
		slices.Sort(ids)
		return ids
	}
	expect := func(when string, want ...string) {
		t.Helper()
		if got := shown(); !slices.Equal(got, want) {
			t.Errorf("%s the list shows %v, want %v", when, got, want)
		}
	}
	expect("before,", "C1", "C2")

	m.KeepUntilVisited("D-new")
	expect("with the new direct message kept,", "C1", "C2", "D-new")
	m.SetActiveChannelID("C2")
	expect("on another conversation,", "C1", "C2", "D-new")
	m.SetItems(slices.Clone(m.items))
	expect("after the items were set again,", "C1", "C2", "D-new")
	m.SetFilter("gen")
	expect("with a name filter that is not its name,", "C1")
	m.SetFilter("cl")
	expect("with a name filter that is its name,", "D-new")
	m.SetFilter("")

	m.KeepUntilVisited("D-gone")
	expect("with a deactivated person's kept too,", "C1", "C2", "D-new")

	m.SetActiveChannelID("D-new")
	expect("on it,", "C1", "C2", "D-new")
	m.SetActiveChannelID("C1")
	expect("once visited and left,", "C1", "C2")

	// One the list was hiding for its age, opened again the same way.
	m.KeepUntilVisited("D-old")
	expect("with an old direct message kept,", "C1", "C2", "D-old")
	m.SetActiveChannelID("D-old")
	m.SetActiveChannelID("C1")
	expect("once that one was visited and left,", "C1", "C2")
}

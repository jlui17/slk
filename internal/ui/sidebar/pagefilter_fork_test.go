package sidebar

import (
	"slices"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// TestPageFilterMatchesTheSidebarFilter types the same queries into
// slk's sidebar filter (/ in the sidebar) and into the page's list filter
// (gui.FilterList over the rows the page's list shows) and compares the
// conversations each keeps: the page filters by the sidebar's own rule.
func TestPageFilterMatchesTheSidebarFilter(t *testing.T) {
	now := time.Unix(2000000000, 0)
	items := []ChannelItem{
		{ID: "C1", Name: "kiosk-app", Type: "channel"},
		{ID: "C2", Name: "Launch-Checklist", Type: "channel"},
		{ID: "C3", Name: "café-orders", Type: "private"},
		{ID: "D1", Name: "Tomás Varga", Type: "dm", DMUserID: "U1"},
		{ID: "D2", Name: "Ines Okafor", Type: "dm", DMUserID: "U2"},
		{ID: "G1", Name: "Dario, Soren", Type: "group_dm"},
		{ID: "A1", Name: "Dockhand", Type: "app", DMUserID: "B1"},
		{ID: "M1", Name: "announcements", Type: "channel", IsMuted: true},
	}
	state := map[string]core.ReadState{}
	for _, it := range items {
		state[it.ID] = core.ReadState{LastReadTS: "2000000000.000000"}
	}
	for _, q := range []string{"", "a", "K", "launch", "cafe", "CAFÉ", "tomas", "Tomás", "o, s", " ", "nothing like it", "é"} {
		m := New(items)
		m.SetReadStateReader(func() map[string]core.ReadState { return state })
		m.SetNowFunc(func() time.Time { return now })
		var list gui.List
		sections, rows := m.PageList(nil, nil)
		for range sections {
			list.Sections = append(list.Sections, gui.ListSection{})
		}
		for _, r := range rows {
			list.Sections[r.Section].Rows = append(list.Sections[r.Section].Rows, gui.ListRow{ID: r.ID, Name: r.Name})
		}
		m.SetFilter(q)
		_, kept := m.PageList(nil, nil)
		var want []string
		for _, r := range kept {
			want = append(want, r.ID)
		}
		if got := gui.FilterList(list, q); !slices.Equal(got, want) && !(len(got) == 0 && len(want) == 0) {
			t.Errorf("%q: the page keeps %q, slk's sidebar %q", q, got, want)
		}
	}
}

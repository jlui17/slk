package sidebar

import "testing"

// A section's Sort is set on the section the sidebar draws its order
// control on (isDMSection), in either section mode, and names the order
// the sidebar is in.
func TestPageSectionSortIsTheDMHeadersOrder(t *testing.T) {
	items := []ChannelItem{
		{ID: "C1", Name: "kiosk-app", Type: "channel"},
		{ID: "D1", Name: "Ada Brennan", Type: "dm"},
		{ID: "G1", Name: "Dario, Soren", Type: "group_dm"},
	}
	provider := &fakeProvider{ready: true, sections: []SectionMeta{
		{ID: "S-ch", Name: "Channels", Type: "channels"},
		{ID: "S-dm", Name: "Direct messages", Type: "direct_messages"},
	}}
	for _, slack := range []bool{false, true} {
		for _, recent := range []bool{false, true} {
			m := New(items)
			if slack {
				m.SetSectionsProvider(provider)
			}
			m.SetSortDMsByRecency(recent)
			want := map[bool]string{false: "az", true: "recent"}[recent]
			sections, _ := m.PageList(nil, nil)
			dms := 0
			for _, s := range sections {
				switch {
				case m.isDMSection(s.Key):
					dms++
					if s.Sort != want {
						t.Errorf("slack %v recent %v: %s carries %q, want %q", slack, recent, s.Key, s.Sort, want)
					}
				case s.Sort != "":
					t.Errorf("slack %v: %s carries %q, want none", slack, s.Key, s.Sort)
				}
			}
			if dms != 1 {
				t.Errorf("slack %v: %d direct message sections in %v, want 1", slack, dms, sections)
			}
		}
	}
}

package sidebar

import (
	"fmt"
	"slices"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
)

// navShows is what the sidebar draws: each section header in order, and
// under it the conversations it lists, as "section: id id ...".
func navShows(m *Model) []string {
	var out []string
	for _, n := range m.nav {
		switch n.kind {
		case navHeader:
			out = append(out, n.header+":")
		case navChannel:
			out[len(out)-1] += " " + m.items[m.filtered[n.fi]].ID
		}
	}
	return out
}

// pageShows is what the page's list shows with every section folded as
// slk folds it, in navShows' form.
func pageShows(m *Model, state map[string]core.ReadState) []string {
	sections, rows := m.PageList(nil, nil)
	out := make([]string, len(sections))
	for i, s := range sections {
		out[i] = s.Key + ":"
	}
	for _, r := range rows {
		if !sections[r.Section].Folded || m.PageKeepsFolded(r, state[r.ID]) {
			out[r.Section] += " " + r.ID
		}
	}
	return out
}

// The page's list shows what slk's sidebar shows: the same sections in
// the same order, and in each the same conversations in the same order,
// under its hidden (deactivated, stale), muted, collapse, name filter
// and show-unread-in-collapsed rules, in config mode and with Slack's
// sections.
func TestPageListMatchesTheSidebar(t *testing.T) {
	now := time.Unix(2000000000, 0)
	old := fmt.Sprintf("%d.000000", now.Add(-60*24*time.Hour).Unix())
	fresh := fmt.Sprintf("%d.000000", now.Unix())
	state := map[string]core.ReadState{
		"C1": {LastReadTS: fresh},
		"C2": {HasUnread: true, MentionCount: 2, LastReadTS: fresh},
		"C3": {LastReadTS: old}, // stale
		"C4": {HasUnread: true, LastReadTS: fresh},
		"C5": {LastReadTS: fresh},
		"D1": {HasUnread: true, MentionCount: 1, LastReadTS: fresh},
		"D2": {LastReadTS: fresh},
		"D3": {LastReadTS: fresh},
		"G1": {LastReadTS: fresh},
		"A1": {HasUnread: true, LastReadTS: fresh},
		"A2": {LastReadTS: fresh},
		"M1": {HasUnread: true, LastReadTS: fresh},
		"M2": {HasUnread: true, MentionCount: 1, LastReadTS: fresh},
	}
	items := func(sections bool) []ChannelItem {
		sec := func(s string) string {
			if sections {
				return s
			}
			return ""
		}
		return []ChannelItem{
			{ID: "C1", Name: "kiosk-app", Type: "channel", Section: sec("S-star")},
			{ID: "C2", Name: "launch-checklist", Type: "channel", Section: sec("S-star")},
			{ID: "C3", Name: "old-plans", Type: "channel"},
			{ID: "C4", Name: "field-ops", Type: "channel"},
			{ID: "C5", Name: "design-crit", Type: "private", Section: sec("S-team")},
			{ID: "D1", Name: "Ines Okafor", Type: "dm", DMUserID: "U1", Presence: "active"},
			{ID: "D2", Name: "Tomás Varga", Type: "dm", DMUserID: "U2"},
			{ID: "D3", Name: "Gone Person", Type: "dm", DMUserID: "U3"},
			{ID: "G1", Name: "Dario, Soren", Type: "group_dm"},
			{ID: "A1", Name: "Dockhand", Type: "app", DMUserID: "B1"},
			{ID: "A2", Name: "Polly", Type: "app", DMUserID: "B2"},
			{ID: "M1", Name: "announcements", Type: "channel", IsMuted: true},
			{ID: "M2", Name: "parts-orders", Type: "private", IsMuted: true},
		}
	}
	provider := &fakeProvider{ready: true, sections: []SectionMeta{
		{ID: "S-star", Name: "", Type: "stars"},
		{ID: "S-team", Name: "Team", Emoji: "bike", Type: "standard"},
		{ID: "S-empty", Name: "Later", Type: "standard"},
		{ID: "S-ch", Name: "Channels", Type: "channels"},
		{ID: "S-dm", Name: "Direct messages", Type: "direct_messages"},
		{ID: "S-apps", Name: "Apps", Type: "recent_apps"},
	}}
	settings := []struct {
		name string
		set  func(m *Model)
	}{
		{"defaults", func(m *Model) {}},
		{"stale and deactivated hidden", func(m *Model) {
			m.SetStaleThreshold(30 * 24 * time.Hour)
			m.SetDeactivatedUsers(map[string]bool{"U3": true})
		}},
		{"active conversation in a collapsed section", func(m *Model) { m.SetActiveChannelID("A2") }},
		{"show unread in collapsed", func(m *Model) { m.SetShowUnreadInCollapsed(true) }},
		{"everything collapsed", func(m *Model) {
			m.SetStartCollapsed(true)
			m.SetShowUnreadInCollapsed(true)
		}},
		{"a section toggled in slk", func(m *Model) { m.ToggleCollapse(m.nav[3].header) }},
		{"name filter", func(m *Model) { m.SetFilter("o") }},
		{"direct messages by recency", func(m *Model) { m.SetSortDMsByRecency(true) }},
	}
	for _, mode := range []string{"config", "slack"} {
		for _, s := range settings {
			t.Run(mode+"/"+s.name, func(t *testing.T) {
				m := New(items(mode == "slack"))
				if mode == "slack" {
					m.SetSectionsProvider(provider)
				}
				m.SetReadStateReader(func() map[string]core.ReadState { return state })
				m.SetNowFunc(func() time.Time { return now })
				m.SetActiveChannelID("C1")
				s.set(&m)
				nav, page := navShows(&m), pageShows(&m, state)
				if !slices.Equal(nav, page) {
					t.Errorf("sidebar shows\n %q\nthe page shows\n %q", nav, page)
				}
			})
		}
	}
}

// PageList carries the rows a collapsed section hides, so the page can
// open the section on its own, and marks the open conversation as the
// sidebar does: not while a view such as Threads is in front.
func TestPageListCarriesFoldedRowsAndTheOpenOne(t *testing.T) {
	m := New([]ChannelItem{
		{ID: "C1", Name: "kiosk-app", Type: "channel"},
		{ID: "A1", Name: "Dockhand", Type: "app"},
	})
	m.SetActiveChannelID("C1")
	sections, rows := m.PageList(nil, nil)
	var got []string
	for _, r := range rows {
		got = append(got, fmt.Sprintf("%s %s folded=%v open=%v", r.ID, sections[r.Section].Key, sections[r.Section].Folded, r.Open))
	}
	want := []string{"A1 Apps folded=true open=false", "C1 Channels folded=true open=true"}
	if !slices.Equal(got, want) {
		t.Errorf("rows %q, want %q", got, want)
	}
	m.SetThreadsActive()
	if _, rows = m.PageList(nil, nil); rows[1].Open {
		t.Error("C1 is open while the Threads view is in front")
	}
}

// Slack's section emoji shows as its glyph, as the terminal draws it.
func TestPageListSectionEmoji(t *testing.T) {
	m := New([]ChannelItem{{ID: "C1", Name: "kiosk-app", Type: "channel", Section: "S1"}})
	m.SetSectionsProvider(&fakeProvider{ready: true, sections: []SectionMeta{{ID: "S1", Name: "Team", Emoji: "bike", Type: "standard"}}})
	sections, _ := m.PageList(nil, nil)
	if len(sections) == 0 || sections[0].Name != "Team" || sections[0].Emoji != "🚲" {
		t.Errorf("sections %+v", sections)
	}
}

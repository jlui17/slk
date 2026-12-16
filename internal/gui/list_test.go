package gui

import (
	"strings"
	"testing"
)

// The list draws nothing without a workspace, so its slot takes no
// space.
func TestListEmptyDrawsNothing(t *testing.T) {
	if got := renderList(List{}); got != "" {
		t.Errorf("zero List renders %q", got)
	}
}

// Every string from Slack in the list is escaped.
func TestListEscapes(t *testing.T) {
	got := renderList(List{TeamID: `T"1`, Workspace: "<b>Bikes</b>", Sections: []ListSection{
		{Key: `S"1`, Name: "<i>Team</i>", Rows: []ListRow{{ID: `C"1`, Name: "<script>x</script>", Type: "channel"}}},
	}})
	for _, bad := range []string{"<b>", "<i>", "<script>", `T"1`, `S"1`, `C"1`} {
		if strings.Contains(got, bad) {
			t.Errorf("list holds %s unescaped:\n%s", bad, got)
		}
	}
}

// A folded section's header carries what it holds: the amber count when
// anything is addressed to the reader (quiet when only muted
// conversations hold it), else a dot and the number of unread
// conversations, else nothing. A count past 99 reads 99+.
func TestListSectionTotals(t *testing.T) {
	for _, c := range []struct {
		name string
		rows []ListRow
		want string
	}{
		{"mentions", []ListRow{{Mentions: 2, Unread: true}, {Mentions: 1, Muted: true}, {Unread: true}}, `<span class="agg"><span class="pill" aria-label="3 mentions">3</span></span>`},
		{"muted mentions only", []ListRow{{Mentions: 1, Muted: true}}, `<span class="agg"><span class="pill quiet" aria-label="1 mention">1</span></span>`},
		{"unread", []ListRow{{Unread: true}, {Unread: true}, {}}, `<span class="agg" aria-label="2 unread"><span class="dot"></span>2</span>`},
		{"many", []ListRow{{Mentions: 120, Unread: true}}, `aria-label="120 mentions">99+</span>`},
		{"read", []ListRow{{}}, `<span class="lname">S</span></button>`},
	} {
		t.Run(c.name, func(t *testing.T) {
			got := renderList(List{TeamID: "T1", Sections: []ListSection{{Key: "S", Name: "S", Rows: c.rows}}})
			if !strings.Contains(got, c.want) {
				t.Errorf("list lacks %s:\n%s", c.want, got)
			}
		})
	}
}

// A row's shape says what kind of conversation it is, with a spoken
// label; presence is a shape, never a colour alone.
func TestListRowShapes(t *testing.T) {
	for _, c := range []struct {
		row  ListRow
		want string
	}{
		{ListRow{Type: "channel"}, `<span class="g" aria-hidden="true">#</span>`},
		{ListRow{Type: "private"}, `aria-label="private channel"`},
		{ListRow{Type: "dm", Presence: "active"}, `aria-label="active"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5" class="fill"/>`},
		{ListRow{Type: "dm", Presence: "away"}, `aria-label="away">`},
		{ListRow{Type: "dm", Presence: "dnd"}, `aria-label="do not disturb">`},
		{ListRow{Type: "group_dm", People: 3}, `aria-label="group of 3"><span class="grp">3</span>`},
		{ListRow{Type: "app"}, `aria-label="app">`},
		{ListRow{Type: "channel", Muted: true}, `<span class="end" role="img" aria-label="muted">`},
		{ListRow{Type: "channel", Unread: true}, `<span class="dot" role="img" aria-label="unread"></span>`},
	} {
		got := renderList(List{TeamID: "T1", Sections: []ListSection{{Key: "S", Rows: []ListRow{c.row}}}})
		if !strings.Contains(got, c.want) {
			t.Errorf("%+v: list lacks %s:\n%s", c.row, c.want, got)
		}
	}
}

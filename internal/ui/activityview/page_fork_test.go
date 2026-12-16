package activityview

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
)

// The page's rows head each item with the words the terminal's card
// heads it with: the same author and the same "what, where".
func TestPageRowsHeadItemsAsTheCardsDo(t *testing.T) {
	items := []core.ActivityItem{
		{Key: "k1", Type: "at_user", ChannelID: "C1", TS: "1.1", AuthorID: "U1"},
		{Key: "k2", Type: "thread_v2", ChannelID: "G1", TS: "2.1", ThreadTS: "2.0"},
		{Key: "k3", Type: "message_reaction", ChannelID: "D1", TS: "3.1", Reaction: "tada", AuthorID: "U1"},
		{Key: "k4", Type: "dm", ChannelID: "D1", TS: "4.1"},
		{Key: "k5", Type: "saved_reminder", Subtype: "reminder"},
		{Key: "k6", Type: "list_record_edited", ChannelID: "C9", TS: "6.1"},
		{Key: "k7", Type: "at_channel", ChannelID: "M1", TS: "7.1", AuthorID: "U3"},
	}
	m := New(map[string]string{"U1": "alice", "U2": "me"}, "U2")
	m.SetChannelNames(map[string]string{"C1": "general", "G1": "launch", "D1": "alice", "M1": "trio"})
	m.SetChannelTypes(map[string]string{"C1": "channel", "G1": "private", "D1": "dm", "M1": "group_dm"})
	m.SetItems(items)
	m.SetBodies(map[string]core.ActivityMessage{
		core.ActivityMsgKey("D1", "4.1"): {Text: "see you there", UserID: "U2"},
		core.ActivityMsgKey("C1", "1.1"): {Text: "the totals", UserID: "U1"},
	})
	rows := m.PageRows()
	if len(rows) != len(items) {
		t.Fatalf("%d rows for %d items", len(rows), len(items))
	}
	for i, r := range rows {
		it := m.Items()[i]
		if r.Item.Key != it.Key {
			t.Errorf("row %d is %s, the feed's is %s", i, r.Item.Key, it.Key)
		}
		if want := ansi.Strip(m.contextLabel(it)); r.Context != want {
			t.Errorf("%s: context %q, the card's %q", it.Key, r.Context, want)
		}
		head, _ := m.renderCard(it, 120, false)
		if r.Author != "" && !strings.Contains(ansi.Strip(head), r.Author) {
			t.Errorf("%s: author %q is not on the card %q", it.Key, r.Author, ansi.Strip(head))
		}
	}
	if !rows[3].Yours || rows[3].Author != "alice" || rows[3].AuthorID != "" {
		t.Errorf("the DM row: %+v", rows[3])
	}
}

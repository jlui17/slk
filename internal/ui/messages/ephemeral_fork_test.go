package messages

import "testing"

// History paging anchors on the oldest loaded message that is not an
// ephemeral: an ephemeral older than every loaded message must not
// skip the history between the two. A hidden message older still wins,
// as upstream's OldestTS has it.
func TestOldestTS_ReadsPastEphemerals(t *testing.T) {
	m := New([]MessageItem{
		{TS: "200.0", Ephemeral: true, Text: "only you can see this"},
		{TS: "500.0", UserID: "U1", Text: "real"},
	}, "general")
	if got := m.OldestTS(); got != "500.0" {
		t.Errorf("OldestTS = %q, want 500.0, the oldest message that is not an ephemeral", got)
	}
	m.PrependMessages([]MessageItem{{TS: "100.0", UserID: "U1", Text: "older"}, {TS: "300.0", UserID: "U1", Text: "between"}})
	var got []string
	for _, msg := range m.messages {
		got = append(got, msg.TS)
	}
	if want := []string{"100.0", "200.0", "300.0", "500.0"}; len(got) != len(want) || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] || got[3] != want[3] {
		t.Errorf("after an older page: %v, want %v (merged by ts with the ephemeral)", got, want)
	}
	m.hiddenOldest = "090.0" // fixed width, as Slack ts are
	if got := m.OldestTS(); got != "090.0" {
		t.Errorf("OldestTS = %q, want the hidden 090.0", got)
	}
}

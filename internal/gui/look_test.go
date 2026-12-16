package gui

import (
	"net/http"
	"reflect"
	"testing"
)

// The page's report and its mark unread are queued as the page sends
// them, through the same checks as every write.
func TestLookAndMarkUnreadAreQueued(t *testing.T) {
	_, srv := serveTest(t, nil)
	for _, tc := range []struct {
		body string
		want Action
	}{
		{`{"type":"look","id":"l1","team":"T1","channel":"","thread":"","message":"","page":"pg","seen":["C1/","C1/1.0"]}`,
			Action{Type: ActionLook, ID: "l1", Target: Target{TeamID: "T1"}, Args: &Look{Page: "pg", Seen: []string{"C1/", "C1/1.0"}}}},
		{`{"type":"mark-unread","id":"u1","team":"T1","channel":"C1","thread":"","message":"5.0"}`,
			Action{Type: ActionMarkUnread, ID: "u1", Target: Target{TeamID: "T1", ChannelID: "C1", MessageTS: "5.0"}, Args: &MarkUnread{}}},
	} {
		if code, body := write(t, srv, tc.body, nil); code != http.StatusAccepted {
			t.Fatalf("%s: %d %q, want 202", tc.want.Type, code, body)
		}
		if got := queued(srv); len(got) != 1 || !reflect.DeepEqual(got[0], tc.want) {
			t.Errorf("queued %+v, want [%+v]", got, tc.want)
		}
	}
	if code, _ := write(t, srv, `{"type":"look","id":"l2","team":"T1","page":"pg","seen":["C1/"]}`, func(r *http.Request) { r.Header.Set("Origin", "http://elsewhere.test") }); code != http.StatusForbidden {
		t.Errorf("a report from another page: %d, want 403", code)
	}
}

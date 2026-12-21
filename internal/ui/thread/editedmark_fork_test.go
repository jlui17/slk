package thread

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
)

// An edited message in the thread pane carries "(edited)", as in the
// channel pane, on the page and in Slack: the parent, a reply that
// starts a group and a continuation (after its body).
func TestThreadPaneMarksEditedMessages(t *testing.T) {
	m := New()
	parent := messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent", IsEdited: true}
	replies := []messages.MessageItem{
		{TS: "1.001", UserName: "bob", Text: "first reply", IsEdited: true},
		{TS: "1.002", UserName: "bob", Text: "second reply", IsEdited: true},
	}
	m.SetThread(parent, replies, "C1", "1.0")
	view := plainView(m, 30)
	if n := strings.Count(view, "(edited)"); n != 3 {
		t.Fatalf("%d \"(edited)\" marks, want 3 (parent, reply, continuation):\n%s", n, view)
	}
	if !strings.Contains(view, "second reply (edited)") {
		t.Errorf("the continuation's mark is not after its body:\n%s", view)
	}
}

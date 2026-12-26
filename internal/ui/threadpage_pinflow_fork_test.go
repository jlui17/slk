package ui

import (
	"fmt"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// The picker (P1.5) and the open thread (P1.6) joined: the open thread's
// part follows P1.5's pins. Invented content only.

// The header's "Pin f" on the open thread that is not pinned sends
// P1.5's pin-thread-in-place: slk pins it, keeps it open and
// slk's focus where it was, and the part then offers Unpin.
func TestPinFlow_TheHeadersPinPinsTheOpenThread(t *testing.T) {
	svc := newPickerService()
	a, pageURL := pickerApp(t, svc)
	open := pinned.Key{Team: "T1", Channel: "C1", Thread: "1.0"} // the thread panel's thread
	html, _ := threadStateHTML(a)
	if got := firstGroup(tsThreadRe, html); got != "C1/1.0" || strings.Contains(html, "data-pinned") || !strings.Contains(html, `data-action="pin-thread-in-place"`) {
		t.Fatalf("before the pin: thread %q, part:\n%s", got, html)
	}
	focus := a.focusedPanel
	if state, reason := pinThread(t, a, pageURL, "h1", "T1", open, false); state != "done" {
		t.Fatalf("the header's Pin: %s %q; want done", state, reason)
	}
	if svc.stored(open).PinnedAt.IsZero() {
		t.Error("the thread is not stored as pinned")
	}
	if got := panelThread(a); got != "C1/1.0" {
		t.Errorf("the thread panel shows %s; want C1/1.0, still open", got)
	}
	if a.focusedPanel != focus {
		t.Errorf("the pin moved slk's focus: %v -> %v", focus, a.focusedPanel)
	}
	a.Update(threadPageNoopMsg{})
	html, _ = threadStateHTML(a)
	if got := firstGroup(tsThreadRe, html); got != "C1/1.0" || !strings.Contains(html, "data-pinned") || !strings.Contains(html, `data-action="unpin-thread"`) || strings.Contains(html, `data-action="pin-thread-in-place"`) {
		t.Errorf("after the pin the part names %q and is:\n%s", got, html)
	}
	if strings.Contains(html, "Not pinned.") {
		t.Errorf("after the pin the sentence still says Not pinned:\n%s", html)
	}
}

// Enter in the picker pins the thread under the cursor and opens it: the
// part then names that thread, pinned, with its title, and the
// sidebar's open row is its row; Undo unpins it, and the part says it is
// not pinned and offers Pin again.
func TestPinFlow_EnterOpensTheThreadsStateAndUndoUnpinsIt(t *testing.T) {
	svc := newPickerService()
	k := pinKey(pinnedAgo(120))
	root := messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night", ReplyCount: 1}
	svc.threads[k] = CachedThread{Root: root, Replies: []messages.MessageItem{{TS: pinnedAgo(110), ThreadTS: k.Thread, UserID: "UNEW", Text: "the timer is set to PM"}}, LastRead: pinnedAgo(110)}
	a, pageURL := pickerApp(t, svc, root)
	if state, reason := pinThread(t, a, pageURL, "p1", "T1", k, true); state != "done" {
		t.Fatalf("pin and open: %s %q", state, reason)
	}
	a.Update(threadPageNoopMsg{})
	html, _ := threadStateHTML(a)
	want := "C1/" + k.Thread
	if got := firstGroup(tsThreadRe, html); got != want || !strings.Contains(html, "data-pinned") || !strings.Contains(html, `title="the dock lights stay on all night"`) || !strings.Contains(html, `data-action="unpin-thread"`) {
		t.Fatalf("after Enter the part names %q, want %s pinned with its title:\n%s", got, want, html)
	}
	side, _ := pinnedHTML(a)
	if !strings.Contains(side, fmt.Sprintf(`data-open="%s"`, want)) {
		t.Errorf("the sidebar's open row is not the thread just pinned:\n%s", side)
	}
	n := a.threadPage.pinned.notice
	if n == nil || !n.Undo {
		t.Fatalf("the pin's notice is %+v; want one with Undo", n)
	}
	if state, reason := postPinned(t, a, pageURL, "p2", gui.ActionUndoThreadMove, "T1", k, fmt.Sprintf(`,"move":%d`, n.ID)); state != "done" {
		t.Fatalf("undo: %s %q", state, reason)
	}
	a.Update(threadPageNoopMsg{})
	html, _ = threadStateHTML(a)
	if strings.Contains(html, "data-pinned") || !strings.Contains(html, "Not pinned.") || !strings.Contains(html, `data-action="pin-thread-in-place"`) {
		t.Errorf("after Undo the part is:\n%s", html)
	}
}

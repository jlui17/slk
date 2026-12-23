package ui

import (
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
)

// typingApp is an App on C1 with two messages, in insert mode with
// "ab" typed in the conversation's box.
func typingApp(t *testing.T) *App {
	t.Helper()
	a := newTestAppWithMessages(t)
	a.activeChannelID = "C1"
	a.setThreadFetcherForTest(func(_ ids.ChannelID, threadTS ids.ThreadTS) core.Msg {
		return ThreadRepliesLoadedMsg{ThreadTS: string(threadTS)}
	})
	pressKeys(a, keyRune('i'), keyRune('a'), keyRune('b'))
	if a.mode != ModeInsert || a.compose.Value() != "ab" {
		t.Fatalf("setup: mode %v, the conversation's box holds %q, want insert mode and %q", a.mode, a.compose.Value(), "ab")
	}
	return a
}

// clickMessage is a plain click on the first message of the
// conversation, which opens its thread.
func clickMessage(a *App) {
	x, y := a.layout.sidebarEnd+2, 4
	_, _ = a.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseLeft})
	_, _ = a.Update(tea.MouseReleaseMsg{X: x, Y: y, Button: tea.MouseLeft})
}

func TestClickOpensAThreadWhileHeTypes_TheCursorGoesToTheThreadsBox(t *testing.T) {
	a := typingApp(t)
	clickMessage(a)
	if !a.threadVisible || a.mode != ModeInsert {
		t.Fatalf("after the click the thread is open: %v, mode %v; want the thread open and insert mode kept", a.threadVisible, a.mode)
	}
	pressKeys(a, keyRune('c'), keyRune('d'))
	if a.threadCompose.Value() != "cd" || a.compose.Value() != "ab" {
		t.Errorf("what he typed after the click: the thread's box holds %q and the conversation's %q, want %q in the thread's and %q left in the conversation's", a.threadCompose.Value(), a.compose.Value(), "cd", "ab")
	}
	if !a.threadCompose.Focused() || a.compose.Focused() {
		t.Errorf("the cursor is in the thread's box: %v, in the conversation's: %v; want only the thread's", a.threadCompose.Focused(), a.compose.Focused())
	}
}

func TestThreadClosesWhileHeTypesInIt_TheCursorGoesToTheConversationsBox(t *testing.T) {
	a := typingApp(t)
	clickMessage(a)
	pressKeys(a, keyRune('c'))
	if a.threadCompose.Value() != "c" {
		t.Fatalf("setup: the thread's box holds %q, want %q typed after the click", a.threadCompose.Value(), "c")
	}
	// The thread's parent was deleted: slk closes the thread under him.
	a.CloseThread()
	a.Update(struct{}{})
	if a.threadVisible || a.mode != ModeInsert {
		t.Fatalf("after the close the thread is open: %v, mode %v; want it closed and insert mode kept", a.threadVisible, a.mode)
	}
	pressKeys(a, keyRune('e'))
	if a.compose.Value() != "abe" {
		t.Errorf("what he typed after the thread closed: the conversation's box holds %q, want %q", a.compose.Value(), "abe")
	}
	if !a.compose.Focused() || a.threadCompose.Focused() {
		t.Errorf("the cursor is in the conversation's box: %v, in the thread's: %v; want only the conversation's", a.compose.Focused(), a.threadCompose.Focused())
	}
}

// He may not post in the conversation: when its box comes in front
// while he types, slk leaves insert mode and says why.
func TestThreadClosesWhileHeTypesInIt_AReadOnlyConversationLeavesInsertMode(t *testing.T) {
	a := typingApp(t)
	clickMessage(a)
	a.setComposeDisabled(true, "test")
	a.CloseThread()
	_, cmd := a.Update(struct{}{})
	if a.mode != ModeNormal || a.compose.Focused() || a.threadCompose.Focused() {
		t.Errorf("mode %v, the cursor in the conversation's box: %v, in the thread's: %v; want normal mode and no cursor", a.mode, a.compose.Focused(), a.threadCompose.Focused())
	}
	if cmd == nil || a.statusbar.Toast() == "" {
		t.Errorf("no toast says why he left insert mode (toast %q)", a.statusbar.Toast())
	}
}

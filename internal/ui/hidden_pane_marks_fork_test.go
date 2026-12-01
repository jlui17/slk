package ui

import (
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
)

// The fork's thread zoom (t) stacks the thread over the channel at any
// width, so the channel is not drawn and a message arriving there stays
// unread, as under upstream's stacked layout (TestArrivalInAHiddenPaneStaysUnread).
// With full screen (f) on as well, the zoomed thread is the pane shown,
// whichever content pane has focus.
func TestArrivalWhileThreadZoomed(t *testing.T) {
	tests := []struct {
		name        string
		setup       []tea.Msg
		threadReply bool
		wantMark    bool
	}{
		{
			name:  "zoomed thread hides the channel",
			setup: []tea.Msg{keyCode(tea.KeyEnter), keyPress('t')},
		},
		{
			name:        "zoomed thread shows the thread",
			setup:       []tea.Msg{keyCode(tea.KeyEnter), keyPress('t')},
			threadReply: true, wantMark: true,
		},
		{
			name:  "zoom and full screen with the channel focused still show the thread",
			setup: []tea.Msg{keyCode(tea.KeyEnter), keyPress('t'), keyPress('f'), keyMod(tea.KeyTab, tea.ModShift)},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a := stackedApp(t, 200)
			calls := wireMarkCapture(t, a)
			for _, msg := range tt.setup {
				updateAndRender(t, a, msg)
			}
			if !a.threadVisible || !a.threadFullscreen {
				t.Fatalf("precondition: threadVisible=%v threadFullscreen=%v, want a zoomed thread", a.threadVisible, a.threadFullscreen)
			}
			msg := NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "99.000000", UserID: "U2"}}
			if tt.threadReply {
				msg.ChannelID = a.threadPanel.ChannelID()
				msg.Message.ThreadTS = a.threadPanel.ThreadTS()
			}
			_, cmd := a.Update(msg)
			feed(t, a, cmd, 0)
			if tt.wantMark && len(*calls) != 1 {
				t.Fatalf("marks = %v, want one: the pane is drawn", *calls)
			}
			if !tt.wantMark && len(*calls) != 0 {
				t.Fatalf("marks = %v, want none: the pane is not drawn", *calls)
			}
		})
	}
}

// A reply from someone else that lands in the open thread while the
// thread pane is not drawn (full screen on the channel, or the narrow
// stacked layout with the channel in front) is unseen: its row in the
// Threads view turns unread, as the reply's read mark is not sent.
func TestReplyInAnUndrawnThreadLeavesItsThreadsRowUnread(t *testing.T) {
	tests := []struct {
		name  string
		width int
		setup []tea.Msg
	}{
		{name: "full-screen channel", width: 200, setup: []tea.Msg{keyCode(tea.KeyEnter), keyMod(tea.KeyTab, tea.ModShift), keyPress('f')}},
		{name: "stacked, channel in front", width: 120, setup: []tea.Msg{keyCode(tea.KeyEnter), keyMod(tea.KeyTab, tea.ModShift)}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			a := stackedApp(t, tt.width)
			calls := wireMarkCapture(t, a)
			for _, msg := range tt.setup {
				updateAndRender(t, a, msg)
			}
			if _, threadDrawn := a.contentPanesDrawn(); !a.threadVisible || threadDrawn {
				t.Fatalf("precondition: threadVisible=%v threadDrawn=%v, want an open thread off screen", a.threadVisible, threadDrawn)
			}
			ch, thread := a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
			a.threadsView.SetSummaries([]core.ThreadSummary{{ChannelID: ch, ThreadTS: thread, LastReplyTS: "1.000000"}})

			_, cmd := a.Update(NewMessageMsg{ChannelID: ch, Message: messages.MessageItem{TS: "99.000000", ThreadTS: thread, UserID: "U2"}})
			feed(t, a, cmd, 0)

			if len(*calls) != 0 {
				t.Errorf("marks = %v, want none: the thread is not drawn", *calls)
			}
			if rows := a.threadsView.Summaries(); len(rows) != 1 || !rows[0].Unread {
				t.Errorf("Threads rows = %+v, want the thread's row unread", rows)
			}
		})
	}
}

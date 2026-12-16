package messages

import (
	"fmt"
	"testing"
)

func contentModel() *Model {
	msgs := make([]MessageItem, 30)
	for i := range msgs {
		msgs[i] = MessageItem{TS: fmt.Sprintf("17000000%02d.000100", i), UserID: "U1", UserName: "Owen", Text: fmt.Sprintf("message %d", i)}
	}
	m := New(msgs, "general")
	m.View(20, 80)
	return m
}

// A cursor move, a scroll or a focus change leaves ContentVersion; every
// change to what the pane shows moves it, with the cache built or gone.
func TestContentVersion(t *testing.T) {
	m := contentModel()
	before := m.ContentVersion()
	for name, move := range map[string]func(){
		"up": m.MoveUp, "down": m.MoveDown, "top": m.GoToTop, "bottom": m.GoToBottom,
		"scroll": func() { m.ScrollUp(3) }, "focus": func() { m.SetFocused(!m.focused) },
	} {
		move()
		m.View(20, 80)
		if m.ContentVersion() != before {
			t.Errorf("%s moved ContentVersion", name)
		}
	}
	for _, built := range []bool{true, false} {
		for name, change := range map[string]func(*Model){
			"append":   func(m *Model) { m.AppendMessage(MessageItem{TS: "1800000000.000100", Text: "new"}) },
			"remove":   func(m *Model) { m.RemoveMessageByTS("1700000003.000100") },
			"reaction": func(m *Model) { m.UpdateReaction("1700000003.000100", "tada", "U2", false) },
			"edit": func(m *Model) {
				m.UpdateMessageInPlace(MessageItem{TS: "1700000003.000100", Text: "edited", IsEdited: true})
			},
			"reply":     func(m *Model) { m.IncrementReplyCount("1700000003.000100", "1700000099.000100", "U2") },
			"read mark": func(m *Model) { m.SetLastReadTS("1700000020.000100") },
			"redraw":    func(m *Model) { m.InvalidateCache() },
			"older":     func(m *Model) { m.PrependMessages([]MessageItem{{TS: "1600000000.000100", Text: "old"}}) },
			"reload": func(m *Model) {
				msgs := append([]MessageItem(nil), m.Messages()...)
				msgs[3].Text = "reloaded"
				m.SetMessages(msgs)
			},
			"ephemeral": func(m *Model) {
				m.AppendMessage(MessageItem{TS: "1800000001.000100", Text: "only you", Ephemeral: true})
				m.View(20, 80)
				before := m.ContentVersion()
				m.ReplaceEphemeral(MessageItem{TS: "1800000001.000100", Text: "replaced", Ephemeral: true})
				if m.ContentVersion() == before {
					t.Errorf("ReplaceEphemeral left ContentVersion")
				}
			},
		} {
			m := contentModel()
			if !built {
				m.InvalidateCache()
			}
			before := m.ContentVersion()
			change(m)
			if m.ContentVersion() == before {
				t.Errorf("%s (cache built %v) left ContentVersion at %d", name, built, before)
			}
		}
	}
}

// NewLineTS names the message the pane's "── new ──" line stands before.
func TestNewLineTS(t *testing.T) {
	m := contentModel()
	if ts := m.NewLineTS(); ts != "" {
		t.Errorf("no read mark: NewLineTS %q", ts)
	}
	m.SetLastReadTS("1700000020.000100")
	if ts := m.NewLineTS(); ts != "1700000021.000100" {
		t.Errorf("NewLineTS %q, want the first message after the mark", ts)
	}
}

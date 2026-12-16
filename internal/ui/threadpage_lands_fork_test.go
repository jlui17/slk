package ui

import (
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
)

// landingAnswers runs cmd and every command a batch it answers holds, as
// bubbletea does, and returns what they answered, timers left unrun.
func landingAnswers(cmd tea.Cmd) []tea.Msg {
	if cmd == nil || isTimer(cmd) {
		return nil
	}
	msg := cmd()
	if b, ok := msg.(tea.BatchMsg); ok {
		var out []tea.Msg
		for _, c := range b {
			out = append(out, landingAnswers(c)...)
		}
		return out
	}
	return []tea.Msg{msg}
}

// A move's commands land its switch as the page's, settling what awaits
// it there; with no switch among them, their last answer settles it,
// and a timer among them is not waited for.
func TestLandingSettlesWithTheSwitchOrTheLastAnswer(t *testing.T) {
	switchTo := func() tea.Msg { return ChannelSelectedMsg{ID: "C3"} }
	other := func() tea.Msg { return threadPageNoopMsg{} }
	tick := tea.Tick(time.Hour, func(time.Time) tea.Msg { return threadPageNoopMsg{} })
	for _, c := range []struct {
		name string
		cmd  tea.Cmd
		want []string // what slk takes, in order
	}{
		{"a switch", switchTo, []string{"switch lands"}},
		{"a switch after another answer", tea.Batch(other, switchTo), []string{"plain", "switch lands"}},
		{"no switch", other, []string{"settles"}},
		{"no switch, two answers", tea.Batch(other, other), []string{"plain", "settles"}},
		{"no switch and a timer", tea.Batch(other, tick), []string{"settles"}},
		{"only a timer", tea.Batch(tick, tick), []string{"settles"}},
		{"a batch in a batch", tea.Batch(other, tea.Batch(other, switchTo)), []string{"plain", "plain", "switch lands"}},
	} {
		var got []string
		for _, m := range landingAnswers(landing("lands p1", c.cmd)) {
			switch m := m.(type) {
			case pageSwitchMsg:
				if m.awaits == "lands p1" {
					got = append(got, "switch lands")
				} else {
					got = append(got, "switch awaits "+m.awaits)
				}
			case pageLandedMsg:
				got = append(got, "settles")
			default:
				got = append(got, "plain")
			}
		}
		if len(got) != len(c.want) {
			t.Errorf("%s: slk takes %q, want %q", c.name, got, c.want)
			continue
		}
		for i := range got {
			if got[i] != c.want[i] {
				t.Errorf("%s: slk takes %q, want %q", c.name, got, c.want)
				break
			}
		}
	}
}

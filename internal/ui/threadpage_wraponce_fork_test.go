package ui

import (
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
)

// runOnce runs cmd as bubbletea does: once, and each command of a batch
// it answers with once.
func runOnce(cmd tea.Cmd) {
	if cmd == nil {
		return
	}
	if b, ok := cmd().(tea.BatchMsg); ok {
		for _, c := range b {
			runOnce(c)
		}
	}
}

// Each wrapper that holds a command's answers (the page's chain, the
// terminal's chain, a move's landing) runs the command it wraps exactly
// once, and each command of a batch once: a command's second run would
// be a tea.Tick's second read of its one-value timer, which waits
// forever and hangs slk's update.
func TestCommandWrappersRunTheirCommandOnce(t *testing.T) {
	for _, w := range []struct {
		name string
		wrap func(tea.Cmd) tea.Cmd
	}{
		{"the page's chain", func(c tea.Cmd) tea.Cmd { return causedBy(c, pageCause{id: "p1", at: time.Now()}) }},
		{"the terminal's chain", func(c tea.Cmd) tea.Cmd { return terminalCausedBy(c, terminalCause{at: time.Now(), now: time.Now}) }},
		{"a move's landing", func(c tea.Cmd) tea.Cmd { return landing("open p1", c) }},
	} {
		runs := map[string]int{}
		counted := func(name string) tea.Cmd {
			return func() tea.Msg {
				runs[name]++
				return ToastMsg{Text: name}
			}
		}
		runOnce(w.wrap(tea.Batch(counted("a"), tea.Batch(counted("b"), counted("c")))))
		runOnce(w.wrap(counted("d")))
		for _, n := range []string{"a", "b", "c", "d"} {
			if runs[n] != 1 {
				t.Errorf("%s ran command %s %d times, want once", w.name, n, runs[n])
			}
		}
	}
}

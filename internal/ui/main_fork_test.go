package ui

import (
	"os"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/compose"
)

// TestMain fires at once the waits that only stand between a test and its
// next message: a toast's clear, paintTick's (the load spinner, sixel's
// first clear) and the box cursor's blink. The test helpers run every
// command in turn and feed its message back, so a real 2 s clear held each
// test for 2 s and only delayed the same CopiedClearMsg. tea.Tick(0, ...)
// keeps each a tea.Tick, so isTimer still knows it for a timer.
func TestMain(m *testing.M) {
	now := func(_ time.Duration, fn func(time.Time) tea.Msg) tea.Cmd { return tea.Tick(0, fn) }
	toastTick, paintTick = now, now
	compose.CursorBlinkSpeed = time.Nanosecond
	os.Exit(m.Run())
}

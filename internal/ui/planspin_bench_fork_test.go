package ui

import (
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
)

// makePlanSpinBenchApp is makeBenchApp (200×50, 200 messages, 100
// channels) with msgs loaded instead of benchMessages.
func makePlanSpinBenchApp(msgs []messages.MessageItem) *App {
	a := buildTestApp(
		withWindowSize(200, 50),
		withMessages(msgs...),
		withActiveChannel("C1"),
		withActiveTeam("T1"),
	)
	a.sidebar.SetItems(benchChannels())
	a.SetMode(ModeInsert)
	a.focusedPanel = PanelMessages
	_ = a.View()
	return a
}

// benchMessagesWithPlan is benchMessages with a running plan at index i.
func benchMessagesWithPlan(i int) []messages.MessageItem {
	msgs := benchMessages()
	msgs[i] = runningPlanItem(msgs[i].TS)
	return msgs
}

// openPlanThread opens a thread of 20 replies and a running plan beside
// the message pane, widening the window to fit both.
func openPlanThread(a *App) {
	parent := a.messagepane.Messages()[0]
	replies := append(benchMessages()[:20], runningPlanItem("1800000000.000100"))
	a.threadPanel.SetThread(parent, replies, "C1", parent.TS)
	a.threadVisible = true
	a.width = 260
	_ = a.View()
}

// BenchmarkPlanSpinTick is one tick of the plan spinner and the frame
// after it: Update(planSpinTickMsg) then View, at makeBenchApp's size.
// The idle cases are a View with nothing changed, the floor a tick's
// frame is measured against. "rejected: rerender per tick" is the design
// that marks the plan's entry stale each tick and renders it again.
func BenchmarkPlanSpinTick(b *testing.B) {
	tickFrame := func(a *App) {
		_, _ = a.Update(planSpinTickMsg{})
		_ = a.View()
	}
	idleFrame := func(a *App) { _ = a.View() }
	cases := []struct {
		name   string
		planAt int // index of the running plan among the 200 messages; -1 for none
		thread bool
		frame  func(a *App)
	}{
		{"on screen", 199, false, tickFrame},
		{"on screen with thread", 199, true, tickFrame},
		{"scrolled away", 0, false, tickFrame},
		{"no plan", -1, false, tickFrame},
		{"idle View", -1, false, idleFrame},
		{"idle View with thread", 199, true, idleFrame},
		{"rejected: rerender per tick", 199, false, func(a *App) {
			plan := a.messagepane.Messages()[199]
			a.messagepane.UpdateMessageInPlace(plan) // markEntryStale + dirty
			_ = a.View()
		}},
	}
	for _, c := range cases {
		b.Run(c.name, func(b *testing.B) {
			msgs := benchMessages()
			if c.planAt >= 0 {
				msgs = benchMessagesWithPlan(c.planAt)
			}
			a := makePlanSpinBenchApp(msgs)
			if c.thread {
				openPlanThread(a)
				if !a.threadPanel.PlanSpinShown() {
					b.Fatal("the thread pane shows no turning mark")
				}
			}
			if on := a.messagepane.PlanSpinShown(); on != (c.planAt == 199) {
				b.Fatalf("message pane PlanSpinShown = %v", on)
			}
			b.ReportAllocs()
			b.ResetTimer()
			for i := 0; i < b.N; i++ {
				c.frame(a)
			}
		})
	}
}

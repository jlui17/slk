package ui

import (
	"fmt"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
	"github.com/gammons/slk/internal/ui/wintree"
)

const runningPlanTitle = "Fixing the flaky deploy test (0 of 5 done)"

func runningPlanItem(ts string) messages.MessageItem {
	return messages.MessageItem{TS: ts, UserID: "B1", UserName: "bot", Timestamp: "4:10 PM", Text: "Fixing it", Blocks: blockkittest.RunningPlan()}
}

func donePlanItem(ts string) messages.MessageItem {
	item := runningPlanItem(ts)
	item.Blocks = blockkittest.Plan("Fixing the flaky deploy test (5 of 5 done)", "complete", "complete", "complete", "complete", "complete")
	return item
}

// chatItems are n one-line messages, a minute apart.
func chatItems(n int) []messages.MessageItem {
	out := make([]messages.MessageItem, n)
	for i := range out {
		out[i] = messages.MessageItem{TS: fmt.Sprintf("%d.000100", 1700000000+60*i), UserID: "U1", UserName: "alice", Timestamp: "10:30 AM", Text: fmt.Sprintf("message %d", i)}
	}
	return out
}

func planSpinApp(t *testing.T, msgs ...messages.MessageItem) *App {
	t.Helper()
	a := newTestApp(t, withSize(220, 40), withMessages(msgs...), withActiveChannel("C1"), withActiveTeam("T1"))
	a.focusedPanel = PanelMessages
	return a
}

// startedByDraw reports whether a draw signalled the tick chain to start,
// and delivers the signal the way the program does: through the Cmd
// Init started, then Update.
func startedByDraw(t *testing.T, a *App) bool {
	t.Helper()
	if len(a.planSpin.startCh()) == 0 {
		return false // no signal waits: the listener would block
	}
	// Built here and run on another goroutine, as the program does.
	listen := a.listenPlanSpin()
	got := make(chan tea.Msg, 1)
	go func() { got <- listen() }()
	msg := <-got
	if _, ok := msg.(planSpinStartMsg); !ok {
		t.Fatalf("listener delivered %T", msg)
	}
	a.Update(msg)
	if !a.planSpin.running {
		t.Fatal("the start message did not start the chain")
	}
	return true
}

func spinTick(a *App) tea.Cmd {
	_, cmd := a.Update(planSpinTickMsg{})
	return cmd
}

// markBeside is the mark drawn left of needle on screen.
func markBeside(t *testing.T, s, needle string) string {
	t.Helper()
	for _, l := range strings.Split(s, "\n") {
		if before, _, ok := strings.Cut(l, needle); ok {
			r := []rune(strings.TrimRight(before, " "))
			return string(r[len(r)-1])
		}
	}
	t.Fatalf("%q not on screen:\n%s", needle, s)
	return ""
}

func TestPlanSpinStartsWhenARunningPlanArrives(t *testing.T) {
	a := planSpinApp(t, chatItems(3)...)
	screen(a)
	if startedByDraw(t, a) {
		t.Fatal("a draw with no plan started the chain")
	}
	a.Update(NewMessageMsg{ChannelID: "C1", Message: runningPlanItem("1800000000.000100")})
	s := screen(a) // the program's draw after that Update
	if got := markBeside(t, s, runningPlanTitle); got != "◐" {
		t.Fatalf("mark = %q before any tick", got)
	}
	if !startedByDraw(t, a) {
		t.Fatal("the draw that showed a running plan did not start the chain")
	}
	if spinTick(a) == nil {
		t.Fatal("a tick with the plan on screen scheduled no next tick")
	}
	if got := markBeside(t, screen(a), runningPlanTitle); got != "◓" {
		t.Errorf("mark after one tick = %q, want ◓", got)
	}
	if startedByDraw(t, a) {
		t.Error("a draw while the chain runs signalled another start")
	}
}

func TestPlanSpinEndsWhenAnEditCompletesThePlan(t *testing.T) {
	const ts = "1800000000.000100"
	a := planSpinApp(t, append(chatItems(3), runningPlanItem(ts))...)
	screen(a)
	if !startedByDraw(t, a) {
		t.Fatal("chain did not start")
	}
	spinTick(a)
	screen(a)
	a.Update(NewMessageMsg{ChannelID: "C1", Message: donePlanItem(ts), Changed: true}) // message_changed
	s := screen(a)
	if got := markBeside(t, s, "Fixing the flaky deploy test (5 of 5 done)"); got != "●" {
		t.Errorf("after the edit: mark = %q, want ●", got)
	}
	if cmd := spinTick(a); cmd != nil || a.planSpin.running {
		t.Errorf("the tick after the plan completed must end the chain (cmd %v, running %v)", cmd != nil, a.planSpin.running)
	}
}

func TestPlanSpinEndsWhenThePlanScrollsAwayAndRestartsWhenItReturns(t *testing.T) {
	a := planSpinApp(t, append([]messages.MessageItem{runningPlanItem("1699999000.000100")}, chatItems(60)...)...)
	screen(a)
	if startedByDraw(t, a) {
		t.Fatal("the chain started with the plan out of the window")
	}
	a.messagepane.GoToTop()
	screen(a)
	if !startedByDraw(t, a) {
		t.Fatal("scrolling the plan into the window did not start the chain")
	}
	if spinTick(a) == nil {
		t.Fatal("the plan is on screen: the tick must schedule the next")
	}
	a.messagepane.GoToBottom()
	screen(a)
	v0 := a.messagepane.Version()
	if cmd := spinTick(a); cmd != nil || a.planSpin.running {
		t.Fatalf("the tick after the plan scrolled away must end the chain (cmd %v)", cmd != nil)
	}
	if a.messagepane.Version() != v0 {
		t.Error("the ending tick redrew the pane")
	}
	a.messagepane.GoToTop()
	screen(a)
	if !startedByDraw(t, a) {
		t.Error("scrolling the plan back did not start the chain again")
	}
}

func TestPlanSpinStopsWhenItsPaneIsNotDrawn(t *testing.T) {
	a := planSpinApp(t, append(chatItems(3), runningPlanItem("1800000000.000100"))...)
	screen(a)
	startedByDraw(t, a)
	a.view = ViewThreads // the threads list is drawn in the channel pane's place
	screen(a)
	if spinTick(a) != nil {
		t.Error("a tick with the plan's pane not drawn must end the chain")
	}
}

// A split window too small to draw is drawn as a blank block; its model
// still remembers the mark from its last real draw, but no pane on
// screen shows it, so the next tick ends the chain.
func TestPlanSpinStopsWhenItsWindowIsDrawnBlank(t *testing.T) {
	a := planSpinApp(t, chatItems(3)...)
	_ = a.splitWindow(wintree.SplitStacked)
	var other *messages.Model
	for _, m := range a.winModels {
		if m != a.messagepane {
			other = m
		}
	}
	other.SetMessages(append(chatItems(2), runningPlanItem("1800000000.000100")))
	screen(a)
	if !startedByDraw(t, a) {
		t.Fatal("a plan in the other window did not start the chain")
	}
	a.Update(tea.WindowSizeMsg{Width: 220, Height: 7})
	if s := screen(a); strings.Contains(s, runningPlanTitle[:10]) {
		t.Fatalf("the plan's window must be too small to draw:\n%s", s)
	}
	if !other.PlanSpinShown() {
		t.Fatal("the window's model must still remember its mark for this test")
	}
	if cmd := spinTick(a); cmd != nil || a.planSpin.running {
		t.Errorf("the tick with the plan's window drawn blank must end the chain (cmd %v)", cmd != nil)
	}
}

// A tab parked in a background herdr tab is not on screen: the next tick
// ends the chain, parked draws do not start it, and the first draw after
// the tab is shown again does.
func TestPlanSpinStopsWhileTheTabIsParked(t *testing.T) {
	a := planSpinApp(t, append(chatItems(3), runningPlanItem("1800000000.000100"))...)
	screen(a)
	if !startedByDraw(t, a) {
		t.Fatal("chain did not start")
	}
	a.Update(HerdrTabViewMsg{Viewed: false})
	screen(a)
	if cmd := spinTick(a); cmd != nil || a.planSpin.running {
		t.Fatalf("the tick while parked must end the chain (cmd %v, running %v)", cmd != nil, a.planSpin.running)
	}
	screen(a)
	if startedByDraw(t, a) {
		t.Error("a draw while parked started the chain")
	}
	a.Update(HerdrTabViewMsg{Viewed: true})
	screen(a)
	if !startedByDraw(t, a) {
		t.Error("the first draw after the tab was shown again did not start the chain")
	}
}

// A tick draws no pane: every pane keeps its version, so none is drawn
// and no message is rendered. Only the kept output of a pane that shows
// a mark changes, and a pane drawn later for another reason draws the
// frame the tick left.
func TestPlanSpinTickTurnsOnlyTheKeptOutputOfPanesThatShowAMark(t *testing.T) {
	type pane struct {
		version func() int64
		output  *string
	}
	check := func(t *testing.T, a *App, with, without pane, redraw func()) {
		t.Helper()
		screen(a)
		if !startedByDraw(t, a) {
			t.Fatal("the plan did not start the chain")
		}
		withV, withoutV, withoutOut := with.version(), without.version(), *without.output
		for f := 1; f <= 6; f++ {
			before := *with.output
			if spinTick(a) == nil {
				t.Fatalf("tick %d: no next tick", f)
			}
			if *with.output == before {
				t.Errorf("tick %d: the kept output of the pane with the plan did not change", f)
			}
			if got, want := markBeside(t, screen(a), runningPlanTitle), []string{"◐", "◓", "◑", "◒"}[f%4]; got != want {
				t.Errorf("tick %d: mark %q, want %q", f, got, want)
			}
		}
		if with.version() != withV || without.version() != withoutV {
			t.Error("a tick marked a pane for a redraw")
		}
		if *without.output != withoutOut {
			t.Error("a tick changed the kept output of the pane with no plan")
		}
		redraw()
		if got := markBeside(t, screen(a), runningPlanTitle); got != "◑" || with.version() == withV {
			t.Errorf("redrawn after six ticks: mark %q, want ◑", got)
		}
	}
	t.Run("thread pane", func(t *testing.T) {
		a := planSpinApp(t, chatItems(3)...)
		parent := chatItems(1)[0]
		a.threadPanel.SetThread(parent, []messages.MessageItem{runningPlanItem("1700000000.000200")}, "C1", parent.TS)
		a.threadVisible = true
		check(t, a,
			pane{a.threadPanel.Version, &a.renderCache.thread.output},
			pane{a.messagepane.Version, &a.renderCache.msgTop.output},
			a.threadPanel.InvalidateCache)
	})
	t.Run("message pane", func(t *testing.T) {
		a := planSpinApp(t, append(chatItems(3), runningPlanItem("1800000000.000100"))...)
		parent := chatItems(1)[0]
		a.threadPanel.SetThread(parent, chatItems(2)[1:], "C1", parent.TS)
		a.threadVisible = true
		check(t, a,
			pane{a.messagepane.Version, &a.renderCache.msgTop.output},
			pane{a.threadPanel.Version, &a.renderCache.thread.output},
			a.messagepane.InvalidateCache)
	})
	t.Run("second window", func(t *testing.T) {
		a := planSpinApp(t, chatItems(3)...)
		_ = a.splitWindow(wintree.SplitSideBySide)
		var other *messages.Model
		var otherID wintree.LeafID
		for id, m := range a.winModels {
			if m != a.messagepane {
				other, otherID = m, id
			}
		}
		other.SetMessages(append(chatItems(2), runningPlanItem("1800000000.000100")))
		screen(a)
		check(t, a,
			pane{other.Version, &a.renderCache.getWinPane(otherID).output},
			pane{a.messagepane.Version, &a.renderCache.msgTop.output},
			other.InvalidateCache)
	})
}

func TestSpliceRows(t *testing.T) {
	s := "top\n│ ◐ a ◐ │\n│ b │\n│ ◐ c │"
	if got, want := spliceRows(s, []int{1, 3}, "◐", "◓"), "top\n│ ◓ a ◐ │\n│ b │\n│ ◓ c │"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
	if got := spliceRows(s, []int{2, 9}, "◐", "◓"); got != s {
		t.Errorf("a row without the glyph, or past the end, must be left alone: %q", got)
	}
}

const threadPlanTitle = "Rolling back the release (0 of 2 done)"

func threadPlanItem(ts string) messages.MessageItem {
	item := runningPlanItem(ts)
	item.Blocks = blockkittest.Plan(threadPlanTitle, "in_progress", "pending")
	return item
}

// Every mark on screen shows the same frame. A pane's marks come on
// screen two ticks into the turn of the channel's plan (◑): a thread just
// opened, a plan scrolled into the window, a thread shown again with the
// output slk kept of it. Each showed the frame the pane had last been
// given (◐ for a new pane) until the next tick.
func TestPlanSpinMarksThatComeOnScreenMidTurnShowTheTurnsFrame(t *testing.T) {
	parent := chatItems(1)[0]
	twoTicksIn := func(t *testing.T, a *App) {
		t.Helper()
		screen(a)
		if !startedByDraw(t, a) {
			t.Fatal("the channel's plan did not start the chain")
		}
		for range 2 {
			if spinTick(a) == nil {
				t.Fatal("no next tick")
			}
			screen(a)
		}
	}
	bothShow := func(t *testing.T, a *App, want string) {
		t.Helper()
		s := screen(a)
		channel, thread := markBeside(t, s, runningPlanTitle), markBeside(t, s, threadPlanTitle)
		if channel != want || thread != want {
			t.Errorf("channel's mark %q, thread's mark %q, want %q on both", channel, thread, want)
		}
	}
	cases := []struct {
		name           string
		before, during func(a *App)
	}{
		{
			name: "a thread opened",
			during: func(a *App) {
				a.threadPanel.SetThread(parent, []messages.MessageItem{threadPlanItem("1700000000.000200")}, "C1", parent.TS)
				a.threadVisible = true
			},
		},
		{
			name: "a plan scrolled into the window",
			before: func(a *App) {
				replies := append([]messages.MessageItem{threadPlanItem("1700000000.000200")}, chatItems(61)[1:]...)
				a.threadPanel.SetThread(parent, replies, "C1", parent.TS)
				a.threadVisible = true
				a.threadPanel.GoToBottom()
			},
			during: func(a *App) { a.threadPanel.GoToTop() },
		},
		{
			name: "a thread shown again with its kept output",
			before: func(a *App) {
				a.threadPanel.SetThread(parent, []messages.MessageItem{threadPlanItem("1700000000.000200")}, "C1", parent.TS)
				a.threadVisible = true
				screen(a)
				a.threadVisible = false
			},
			during: func(a *App) { a.threadVisible = true },
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			a := planSpinApp(t, append(chatItems(3), runningPlanItem("1800000000.000100"))...)
			if c.before != nil {
				c.before(a)
			}
			twoTicksIn(t, a)
			if s := screen(a); strings.Contains(s, threadPlanTitle) {
				t.Fatalf("the thread's plan must be off screen during the two ticks:\n%s", s)
			}
			c.during(a)
			bothShow(t, a, "◑")
			if spinTick(a) == nil {
				t.Fatal("no next tick")
			}
			bothShow(t, a, "◒")
		})
	}
}

package ui

import (
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// planSpinInterval is how long each frame of a turning plan mark shows.
const planSpinInterval = 250 * time.Millisecond

// planSpinTickMsg turns the plan marks on screen one frame.
type planSpinTickMsg struct{}

// planSpinStartMsg reports that a draw showed a turning plan mark while
// no tick was scheduled.
type planSpinStartMsg struct{}

// planSpinState is the tick chain that turns the plan marks on screen.
// The chain lives only while a mark is on screen: a draw that shows one
// with no chain running starts it (signalPlanSpin), and a tick that
// finds none on screen ends it. A tick draws no pane and renders no
// message: it swaps the glyph in the bordered pane output the App
// keeps (spliceRows).
type planSpinState struct {
	running bool
	frame   int
	// start carries a draw's signal to the Cmd listenPlanSpin returns. A
	// draw cannot return a Cmd, so it sends here without blocking; one
	// slot is enough, since a second signal before the first is read
	// asks for the same thing.
	start chan struct{}
	// drawn are the panes the last View drew, cache hit or miss, with
	// the cache that keeps each one's bordered output.
	drawn []drawnPane
}

// drawnPane is a pane a View drew and the cache holding its output.
type drawnPane struct {
	pane  planSpinPane
	cache *panelCache
}

// beginFrame forgets the panes the last View drew. View calls it first,
// before any path that returns without drawing them.
func (s *planSpinState) beginFrame() { s.drawn = s.drawn[:0] }

// drew records that this View drew pane, whose bordered output c keeps.
// Each pane renderer calls it, on a cache hit as on a miss.
func (s *planSpinState) drew(pane planSpinPane, c *panelCache) {
	s.drawn = append(s.drawn, drawnPane{pane, c})
}

func (s *planSpinState) startCh() chan struct{} {
	if s.start == nil {
		s.start = make(chan struct{}, 1)
	}
	return s.start
}

// listenPlanSpin waits for a draw's signal and delivers it as a
// planSpinStartMsg. Init starts it; the start handler starts it again.
func (a *App) listenPlanSpin() tea.Cmd {
	ch := a.planSpin.startCh()
	return func() tea.Msg {
		<-ch
		return planSpinStartMsg{}
	}
}

func planSpinTick() tea.Cmd {
	return tea.Tick(planSpinInterval, func(time.Time) tea.Msg { return planSpinTickMsg{} })
}

// planSpinPane is a pane that can draw a turning plan mark.
type planSpinPane interface {
	PlanSpinShown() bool
	SetPlanSpinFrame(f int) (drawn int, rows []int)
}

// signalPlanSpin starts the tick chain when a pane this View drew showed
// a turning plan mark and no chain is running. View calls it once the
// panes are drawn.
func (a *App) signalPlanSpin() {
	if a.planSpin.running || !a.PaneViewed() {
		return
	}
	shown := false
	for _, d := range a.planSpin.drawn {
		shown = shown || d.pane.PlanSpinShown()
	}
	if !shown {
		return
	}
	select {
	case a.planSpin.startCh() <- struct{}{}:
	default: // a signal is already waiting
	}
}

// reducePlanSpin owns the tick chain's messages.
var reducePlanSpin reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch msg.(type) {
	case planSpinStartMsg:
		listen := a.listenPlanSpin()
		if a.planSpin.running {
			return listen, true
		}
		a.planSpin.running = true
		return tea.Batch(listen, planSpinTick()), true
	case planSpinTickMsg:
		return a.turnPlanSpin(), true
	}
	return nil, false
}

// turnPlanSpin advances the plan marks on screen one frame, or ends the
// chain when none is on screen. Each pane the last View drew that showed
// a mark gets the new frame for its next draw, and its kept bordered
// output (a top border row above the pane's rows) has the glyph swapped
// in place, so the pane is not drawn again. A tab parked in a background
// herdr tab is not on screen, so it ends the chain too.
func (a *App) turnPlanSpin() tea.Cmd {
	if !a.PaneViewed() {
		a.planSpin.running = false
		return nil
	}
	next := (a.planSpin.frame + 1) % len(blockkit.PlanSpinFrames)
	turned := false
	for _, d := range a.planSpin.drawn {
		if !d.pane.PlanSpinShown() {
			continue
		}
		turned = true
		drawn, rows := d.pane.SetPlanSpinFrame(next)
		for i := range rows {
			rows[i]++ // the top border
		}
		d.cache.output = spliceRows(d.cache.output, rows, blockkit.PlanSpinFrames[drawn], blockkit.PlanSpinFrames[next])
	}
	if !turned {
		a.planSpin.running = false
		return nil
	}
	a.planSpin.frame = next
	return planSpinTick()
}

// spliceRows replaces the first from in each of rows (ascending line
// numbers) of s with to.
func spliceRows(s string, rows []int, from, to string) string {
	var b strings.Builder
	b.Grow(len(s) + len(rows)*(len(to)-len(from)))
	line, start, copied := 0, 0, 0
	for _, r := range rows {
		for ; line < r; line++ {
			i := strings.IndexByte(s[start:], '\n')
			if i < 0 {
				b.WriteString(s[copied:])
				return b.String()
			}
			start += i + 1
		}
		end := len(s)
		if i := strings.IndexByte(s[start:], '\n'); i >= 0 {
			end = start + i
		}
		if j := strings.Index(s[start:end], from); j >= 0 {
			b.WriteString(s[copied : start+j])
			b.WriteString(to)
			copied = start + j + len(from)
		}
	}
	b.WriteString(s[copied:])
	return b.String()
}

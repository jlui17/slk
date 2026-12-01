package messages

import (
	"strings"

	"github.com/gammons/slk/internal/bubbles/entrylist"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// PlanSpin turns a pane's in-progress plan marks. A render draws every
// such mark as frame 0 and records its row (EntryPayload.PlanSpinRows).
// Each draw of the pane swaps the current frame's glyph into the rows it
// lays out, and remembers which rows of its output hold a mark, so the
// App can turn them in the output it keeps without drawing the pane
// again. The cached entries and their plain text keep frame 0.
type PlanSpin struct {
	frame int
	// rows are the window rows of the last draw that hold a mark.
	rows []int
}

// BeginDraw starts a draw of the pane: no mark is on screen until Turn
// finds one.
func (s *PlanSpin) BeginDraw() { s.rows = s.rows[:0] }

// Turn swaps the current frame's glyph into the window rows of entry v's
// spin rows, and records the ones on screen.
func (s *PlanSpin) Turn(rows []string, v entrylist.Visible, spinRows []int) {
	for _, r := range spinRows {
		if r < v.From || r >= v.To {
			continue
		}
		w := v.Row + r - v.From
		s.rows = append(s.rows, w)
		if s.frame != 0 {
			rows[w] = strings.Replace(rows[w], blockkit.PlanSpinFrames[0], blockkit.PlanSpinFrames[s.frame], 1)
		}
	}
}

// Shown reports whether the pane's last draw showed a turning mark.
func (s *PlanSpin) Shown() bool { return len(s.rows) > 0 }

// SetFrame sets the frame the pane's next draws use. It returns the
// frame its last draw used, and the rows of that draw's output that
// hold a mark (the window rows, under chromeHeight rows of chrome).
func (s *PlanSpin) SetFrame(f, chromeHeight int) (drawn int, rows []int) {
	drawn, s.frame = s.frame, f
	rows = make([]int, len(s.rows))
	for i, w := range s.rows {
		rows[i] = chromeHeight + w
	}
	return drawn, rows
}

// turnPlanMarks turns the plan marks of the entries frame shows.
func (m *Model) turnPlanMarks(frame *entrylist.Frame) {
	for _, v := range frame.Visible {
		m.planSpin.Turn(frame.Rows, v, m.cache[v.Index].PlanSpinRows)
	}
}

// PlanSpinShown reports whether the pane's last draw showed a turning
// plan mark.
func (m *Model) PlanSpinShown() bool { return m.planSpin.Shown() }

// SetPlanSpinFrame sets the frame of the pane's turning plan marks. It
// does not mark the pane for a redraw: it returns the frame the last
// draw used and the rows of that draw's output (View's string) that hold
// a mark, for the caller to turn in the output it kept.
func (m *Model) SetPlanSpinFrame(f int) (drawn int, rows []int) {
	return m.planSpin.SetFrame(f, m.chromeHeight)
}

package thread

import "github.com/gammons/slk/internal/bubbles/entrylist"

// turnPlanMarks turns the plan marks of the parent and replies frame
// shows (messages.PlanSpin).
func (m *Model) turnPlanMarks(frame *entrylist.Frame) {
	entries := m.list.Entries()
	for _, v := range frame.Visible {
		e := entries[v.Index]
		switch {
		case !e.Selectable: // a divider, rule or landmark
		case e.Ref == parentSelected:
			m.planSpin.Turn(frame.Rows, v, m.parentEntry.PlanSpinRows)
		case e.Ref < len(m.cache):
			m.planSpin.Turn(frame.Rows, v, m.cache[e.Ref].PlanSpinRows)
		}
	}
}

// PlanSpinShown reports whether the pane's last draw showed a turning
// plan mark.
func (m *Model) PlanSpinShown() bool { return m.planSpin.Shown() }

// SetPlanSpinFrame sets the frame of the pane's turning plan marks; see
// messages.Model.SetPlanSpinFrame.
func (m *Model) SetPlanSpinFrame(f int) (drawn int, rows []int) {
	return m.planSpin.SetFrame(f, m.chromeHeight)
}

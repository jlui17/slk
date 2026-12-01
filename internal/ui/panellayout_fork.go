package ui

// composeBoxes are the columns each pane's compose box spans this
// frame, in pane columns: in a pane with a reading column the box, its
// popup and the rows around it span the column, not the pane
// (columnBox), and a click or a wheel notch in the margin beside them
// must not act on them.
type composeBoxes struct {
	msgBox, threadBox boxSpan
}

// boxSpan is a run of w pane columns from x. The zero value holds every
// column: a pane that has drawn no box yet.
type boxSpan struct{ x, w int }

// holds reports whether pane column px falls in the span.
func (b boxSpan) holds(px int) bool {
	return b.w == 0 || px >= b.x && px < b.x+b.w
}

// boxOf is panel's compose box span.
func (b composeBoxes) boxOf(panel Panel) boxSpan {
	if panel == PanelThread {
		return b.threadBox
	}
	return b.msgBox
}

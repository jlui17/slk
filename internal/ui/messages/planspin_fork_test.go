package messages

import (
	"fmt"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

const runningPlanTitle = "Fixing the flaky deploy test (0 of 5 done)"

// plainMessages are n one-line messages, a minute apart from 1736093400.
func plainMessages(n int) []MessageItem {
	out := make([]MessageItem, n)
	for i := range out {
		out[i] = MessageItem{TS: fmt.Sprintf("%d.000100", 1736093400+60*i), UserID: "U1", UserName: "alice", Timestamp: "4:10 PM", Text: fmt.Sprintf("message %d", i)}
	}
	return out
}

// markBefore is the mark drawn in the row of plain that holds needle:
// the last rune before it.
func markBefore(t *testing.T, plain, needle string) string {
	t.Helper()
	for _, l := range strings.Split(plain, "\n") {
		if before, _, ok := strings.Cut(l, needle); ok {
			r := []rune(strings.TrimRight(before, " "))
			if len(r) == 0 {
				t.Fatalf("nothing before %q in %q", needle, l)
			}
			return string(r[len(r)-1])
		}
	}
	t.Fatalf("%q not in view:\n%s", needle, plain)
	return ""
}

// spinView draws m at frame f.
func spinView(m *Model, f int) string {
	m.SetPlanSpinFrame(f)
	return viewPlain(m, 30, 100)
}

// lineData identifies each entry's rendered rows: a render makes new ones.
func lineData(m *Model) []*string {
	var out []*string
	for _, e := range m.list.Entries() {
		if len(e.Lines) > 0 {
			out = append(out, &e.Lines[0])
		}
	}
	return out
}

func TestPlanSpinTurnsTheHeaderInPlaceAndRendersNothing(t *testing.T) {
	msgs := append(plainMessages(3), planMessage("1736099999.000100", blockkittest.RunningPlan()))
	m := newCardModel(msgs...)
	plain := viewPlain(m, 30, 100)
	if got := markBefore(t, plain, runningPlanTitle); got != "◐" {
		t.Fatalf("frame 0 mark = %q, want ◐:\n%s", got, plain)
	}
	if !m.PlanSpinShown() {
		t.Fatal("PlanSpinShown = false with a running plan on screen")
	}
	before := lineData(m)
	for f, want := range blockkit.PlanSpinFrames {
		v0 := m.Version()
		plain := spinView(m, f)
		if got := markBefore(t, plain, runningPlanTitle); got != want {
			t.Errorf("frame %d: mark = %q, want %q", f, got, want)
		}
		if m.Version() != v0 {
			t.Errorf("frame %d: SetPlanSpinFrame marked the pane for a redraw; the App turns its kept output", f)
		}
	}
	after := lineData(m)
	for i := range before {
		if before[i] != after[i] {
			t.Errorf("entry %d was rendered again by a turn of the mark", i)
		}
	}
	// The copy of the row keeps frame 0.
	spinView(m, 2)
	var copied []string
	for _, e := range m.list.Entries() {
		for _, p := range e.Plain {
			copied = append(copied, p.Text)
		}
	}
	if got := strings.Join(copied, "\n"); !strings.Contains(got, "◐ "+runningPlanTitle) {
		t.Errorf("the plain text of the row must keep ◐:\n%s", got)
	}
}

// SetPlanSpinFrame names the frame the last draw used and the rows of
// that draw's output that hold a mark: exactly the rows the App turns.
func TestPlanSpinSetFrameReportsTheDrawnRows(t *testing.T) {
	m := newCardModel(append(plainMessages(3), planMessage("1736099999.000100", blockkittest.RunningPlan()))...)
	viewPlain(m, 30, 100)
	m.ToggleAttachmentFold()
	m.SetPlanSpinFrame(1)
	out := strings.Split(viewPlain(m, 30, 100), "\n")
	drawn, rows := m.SetPlanSpinFrame(2)
	if drawn != 1 {
		t.Errorf("drawn = %d, want 1", drawn)
	}
	var marked []string
	for _, r := range rows {
		marked = append(marked, strings.TrimSpace(strings.TrimPrefix(out[r], "▌")))
	}
	want := []string{"◓ " + runningPlanTitle + " ▾", "◓ Reproduce the failure on a clean checkout"}
	if strings.Join(marked, "\n") != strings.Join(want, "\n") {
		t.Errorf("rows %v hold\n%q\nwant\n%q", rows, marked, want)
	}
}

func TestPlanSpinTurnsOnTheSelectedMessageAndOnOthers(t *testing.T) {
	plan := planMessage("1736099999.000100", blockkittest.RunningPlan())
	for name, msgs := range map[string][]MessageItem{
		"selected":     append(plainMessages(2), plan),
		"not selected": append([]MessageItem{plan}, plainMessages(2)...),
	} {
		m := newCardModel(msgs...)
		viewPlain(m, 30, 100)
		if sel, _ := m.SelectedMessage(); (sel.TS == plan.TS) != (name == "selected") {
			t.Fatalf("%s: the selected message is %s", name, sel.TS)
		}
		if got := markBefore(t, spinView(m, 1), runningPlanTitle); got != "◓" {
			t.Errorf("%s: mark = %q, want ◓", name, got)
		}
	}
}

func TestPlanSpinOpenPlanTurnsTheHeaderAndTheTaskInProgressOnly(t *testing.T) {
	m := newCardModel(planMessage("1736099999.000100", blockkittest.RunningPlan()))
	viewPlain(m, 30, 100)
	m.ToggleAttachmentFold()
	for f, want := range blockkit.PlanSpinFrames {
		plain := spinView(m, f)
		if got := markBefore(t, plain, runningPlanTitle); got != want {
			t.Errorf("frame %d: header mark = %q, want %q", f, got, want)
		}
		if got := markBefore(t, plain, "Reproduce the failure"); got != want {
			t.Errorf("frame %d: in-progress task mark = %q, want %q", f, got, want)
		}
		for _, pending := range []string{"Find the cause", "Write the fix", "Run the whole suite", "Post the result here"} {
			if got := markBefore(t, plain, pending); got != "○" {
				t.Errorf("frame %d: pending %q mark = %q, want ○", f, pending, got)
			}
		}
	}
	m.ToggleAttachmentFold()
	plain := spinView(m, 3)
	if got := markBefore(t, plain, runningPlanTitle); got != "◒" || strings.Contains(plain, "Find the cause") {
		t.Errorf("closed again: header mark = %q, want ◒ and no tasks:\n%s", got, plain)
	}
}

// Three consecutive frames of the fixture, collapsed and open, as the
// pane draws them (go test -run ThreeFrames -v prints them).
func TestPlanSpinThreeFrames(t *testing.T) {
	m := newCardModel(planMessage("1736099999.000100", blockkittest.RunningPlan()))
	for _, open := range []bool{false, true} {
		viewPlain(m, 14, 72)
		if open {
			m.ToggleAttachmentFold()
		}
		for f := 1; f <= 3; f++ {
			m.SetPlanSpinFrame(f)
			plain := viewPlain(m, 14, 72)
			if got := markBefore(t, plain, runningPlanTitle); got != blockkit.PlanSpinFrames[f] {
				t.Errorf("open=%v frame %d: mark %q", open, f, got)
			}
			t.Logf("open=%v frame %d:\n%s", open, f, plain)
		}
	}
}

// Only the mark turns: a ◐ the title itself holds stays.
func TestPlanSpinChangesOnlyTheMark(t *testing.T) {
	m := newCardModel(planMessage("1736099999.000100", blockkittest.Plan("Rotate the ◐ keys (0 of 2 done)", "in_progress", "pending")))
	viewPlain(m, 30, 100)
	if plain := spinView(m, 1); !strings.Contains(plain, "◓ Rotate the ◐ keys") {
		t.Errorf("want only the mark turned:\n%s", plain)
	}
}

func TestPlanSpinHeaderRuleKeepsTheOtherMarksStill(t *testing.T) {
	for name, tc := range map[string]struct {
		statuses []string
		turns    bool
		still    map[string]string // task title -> mark
	}{
		"every task pending":   {[]string{"pending", "pending"}, true, map[string]string{"Reproduce the failure": "○", "Find the cause": "○"}},
		"pending and an error": {[]string{"error", "pending"}, true, map[string]string{"Reproduce the failure": "✗", "Find the cause": "○"}},
		"complete":             {[]string{"complete", "complete"}, false, map[string]string{"Reproduce the failure": "●", "Find the cause": "●"}},
		"complete and error":   {[]string{"complete", "error"}, false, map[string]string{"Reproduce the failure": "●", "Find the cause": "✗"}},
	} {
		m := newCardModel(planMessage("1736099999.000100", blockkittest.Plan("Plan", tc.statuses...)))
		viewPlain(m, 30, 100)
		m.ToggleAttachmentFold()
		viewPlain(m, 30, 100)
		if m.PlanSpinShown() != tc.turns {
			t.Errorf("%s: PlanSpinShown = %v, want %v", name, m.PlanSpinShown(), tc.turns)
		}
		_, rows := m.SetPlanSpinFrame(1)
		if !tc.turns && len(rows) > 0 {
			t.Errorf("%s: rows %v to turn in a pane with no turning mark", name, rows)
		}
		plain := viewPlain(m, 30, 100)
		if turned := markBefore(t, plain, "Plan ▾") == "◓"; turned != tc.turns {
			t.Errorf("%s: header turned = %v, want %v:\n%s", name, turned, tc.turns, plain)
		}
		for task, want := range tc.still {
			if got := markBefore(t, plain, task); got != want {
				t.Errorf("%s: %q mark = %q, want %q", name, task, got, want)
			}
		}
	}
}

// A complete plan draws exactly as it did before marks turned: no spin
// rows, so nothing in its rows is swapped whatever the frame.
func TestPlanSpinCompletePlanIsUntouched(t *testing.T) {
	m := newCardModel(planMessage("1736099999.000100", blockkittest.Plan("Done (2 of 2 done)", "complete", "complete")))
	frame0 := m.View(30, 100)
	m.planSpin.frame = 2 // as a tick for another pane leaves it
	m.dirty()
	if got := m.View(30, 100); got != frame0 {
		t.Errorf("a complete plan's draw changed with the frame:\n%s\nwant\n%s", got, frame0)
	}
	if m.PlanSpinShown() {
		t.Error("PlanSpinShown = true for a complete plan")
	}
}

func TestPlanSpinStopsWhenAnEditCompletesThePlan(t *testing.T) {
	const ts = "1736099999.000100"
	m := newCardModel(planMessage(ts, blockkittest.RunningPlan()))
	spinView(m, 1)
	if !m.PlanSpinShown() {
		t.Fatal("PlanSpinShown = false before the edit")
	}
	done := blockkittest.Plan("Fixing the flaky deploy test (5 of 5 done)", "complete", "complete", "complete", "complete", "complete")
	m.UpdateMessageInPlace(planMessage(ts, done))
	plain := viewPlain(m, 30, 100)
	if got := markBefore(t, plain, "Fixing the flaky deploy test (5 of 5 done)"); got != "●" {
		t.Errorf("after the edit: mark = %q, want ●", got)
	}
	if m.PlanSpinShown() {
		t.Error("PlanSpinShown = true after the edit completed the plan")
	}
}

func TestPlanSpinShownFollowsTheWindow(t *testing.T) {
	msgs := append([]MessageItem{planMessage("1736000000.000100", blockkittest.RunningPlan())}, plainMessages(40)...)
	m := newCardModel(msgs...)
	plain := viewPlain(m, 12, 100) // bottom-anchored: the plan is far above
	if m.PlanSpinShown() || strings.Contains(plain, runningPlanTitle) {
		t.Fatalf("PlanSpinShown = %v with the plan scrolled away:\n%s", m.PlanSpinShown(), plain)
	}
	m.GoToTop()
	plain = viewPlain(m, 12, 100)
	if !m.PlanSpinShown() || !strings.Contains(plain, runningPlanTitle) {
		t.Errorf("PlanSpinShown = %v with the plan back in the window:\n%s", m.PlanSpinShown(), plain)
	}
	m.GoToBottom()
	viewPlain(m, 12, 100)
	if m.PlanSpinShown() {
		t.Error("PlanSpinShown = true after scrolling the plan away again")
	}
}

func TestPlanSpinShownClearsWhenThePaneEmpties(t *testing.T) {
	m := newCardModel(planMessage("1736099999.000100", blockkittest.RunningPlan()))
	viewPlain(m, 12, 100)
	m.SetMessages(nil)
	viewPlain(m, 12, 100)
	if m.PlanSpinShown() {
		t.Error("PlanSpinShown = true for an empty pane")
	}
}

// When the author line wraps in a narrow pane, the spin rows still land
// on the plan's header: over four frames the header's mark turns, the ◐
// of the section above it never does, and the rows SetPlanSpinFrame
// hands the App for its splice are the header's.
func TestPlanSpinRowsFollowAWrappedAuthorLine(t *testing.T) {
	const name = "Daily Deploy Notifier Bot"
	wrapped := false
	for width := 24; width <= 40; width++ {
		msg := planMessage("1736099999.000100", blockkittest.SectionAbovePlan())
		msg.UserName, msg.Text = name, ""
		m := newCardModel(msg)
		plain := viewPlain(m, 30, width)
		wrapped = wrapped || rowContaining(t, plain, "Daily") != rowContaining(t, plain, "4:10 PM")
		for f, want := range blockkit.PlanSpinFrames {
			m.SetPlanSpinFrame(f)
			out := viewPlain(m, 30, width)
			if got := markBefore(t, out, "Fix it"); got != want {
				t.Errorf("width %d frame %d: header mark %q, want %q:\n%s", width, f, got, want, out)
			}
			if got := markBefore(t, out, "Waiting on CI"); got != "◐" {
				t.Errorf("width %d frame %d: the section's own ◐ became %q:\n%s", width, f, got, out)
			}
			_, rows := m.SetPlanSpinFrame(f)
			lines := strings.Split(out, "\n")
			if len(rows) != 1 || !strings.Contains(lines[rows[0]], "Fix it") {
				t.Errorf("width %d frame %d: rows %v for the splice are not the header's:\n%s", width, f, rows, out)
			}
		}
	}
	if !wrapped {
		t.Fatalf("%q must wrap the author line at some width from 24 to 40 for this test", name)
	}
}

// A turn of the plan spinner leaves the pane exactly as a full rebuild
// draws it at the same frame, and renders no entry: with the plan on the
// cursor row and off it, open (its task rows turn too) and folded, and
// after the pane was drawn at a width on the other side of the reading
// column's threshold, either way (the other width's kept entries).
func TestPlanSpinTurnMatchesFullRebuild(t *testing.T) {
	const centred, plain = 200, 100
	for _, c := range []struct {
		name     string
		selected bool
		open     bool
		from, to int
	}{
		{"on the cursor row", true, false, centred, centred},
		{"off the cursor row", false, false, centred, centred},
		{"open", true, true, centred, centred},
		{"open, off the cursor row", false, true, plain, plain},
		{"back to the centred width", true, false, plain, centred},
		{"back to the plain width", false, true, centred, plain},
	} {
		t.Run(c.name, func(t *testing.T) {
			msgs := append(plainMessages(3), planMessage("1736099999.000100", blockkittest.RunningPlan()))
			m := newCardModel(append(msgs, plainMessages(5)[4])...)
			if c.selected {
				m.SelectByTS("1736099999.000100")
			}
			_ = m.View(prH, c.to)
			if c.open {
				m.SelectByTS("1736099999.000100")
				m.ToggleAttachmentFold()
				if !c.selected {
					m.SelectByTS(plainMessages(5)[4].TS)
				}
			}
			_ = m.View(prH, c.from)
			before := lineData(m)
			for f := 1; f <= 3; f++ {
				m.SetPlanSpinFrame(f)
				got := m.View(prH, c.to)
				if c.from == c.to && !slicesEqualPtr(before, lineData(m)) {
					t.Fatalf("turn %d rendered an entry", f)
				}
				if mark := markBefore(t, ansi.Strip(got), runningPlanTitle); mark != blockkit.PlanSpinFrames[f] {
					t.Errorf("turn %d: mark %q, want %q", f, mark, blockkit.PlanSpinFrames[f])
				}
				assertMatchesFullRebuildAt(t, m, c.to)
				_ = m.View(prH, c.to)
				before = lineData(m)
			}
		})
	}
}

func slicesEqualPtr(a, b []*string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

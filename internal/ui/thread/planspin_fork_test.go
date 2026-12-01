package thread

import (
	"reflect"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

const runningPlanTitle = "Fixing the flaky deploy test (0 of 5 done)"

func runningPlanMessage(ts string) messages.MessageItem {
	return messages.MessageItem{TS: ts, UserID: "B1", UserName: "bot", Text: "Fixing it", Blocks: blockkittest.RunningPlan()}
}

// markBefore is the mark drawn in the row of plain that holds needle.
func markBefore(t *testing.T, plain, needle string) string {
	t.Helper()
	for _, l := range strings.Split(plain, "\n") {
		if before, _, ok := strings.Cut(l, needle); ok {
			r := []rune(strings.TrimRight(before, " "))
			return string(r[len(r)-1])
		}
	}
	t.Fatalf("%q not in view:\n%s", needle, plain)
	return ""
}

// lineData identifies each message's rendered rows: a render makes new
// ones. (The no-replies path draws its "No replies yet" row afresh every
// time; it is no message.)
func lineData(m *Model) []*string {
	var out []*string
	for _, e := range m.list.Entries() {
		if e.Selectable && len(e.Lines) > 0 {
			out = append(out, &e.Lines[0])
		}
	}
	return out
}

// checkTurns draws m at every frame and checks the mark beside needle
// turns, that SetPlanSpinFrame names its row of the drawn output and does
// not mark the pane for a redraw, and that no entry is rendered again.
func checkTurns(t *testing.T, name string, m *Model, needle string) {
	t.Helper()
	plainView(m, 30)
	if !m.PlanSpinShown() {
		t.Fatalf("%s: PlanSpinShown = false with a running plan on screen", name)
	}
	before := lineData(m)
	for f, want := range blockkit.PlanSpinFrames {
		out := plainView(m, 30)
		if got := markBefore(t, out, needle); got != want {
			t.Errorf("%s frame %d: mark = %q, want %q", name, f, got, want)
		}
		v0 := m.Version()
		drawn, rows := m.SetPlanSpinFrame((f + 1) % len(blockkit.PlanSpinFrames))
		if m.Version() != v0 {
			t.Errorf("%s frame %d: SetPlanSpinFrame marked the pane for a redraw", name, f)
		}
		lines := strings.Split(out, "\n")
		found := false
		for _, r := range rows {
			found = found || strings.Contains(lines[r], blockkit.PlanSpinFrames[drawn]+" "+needle)
		}
		if drawn != f || !found {
			t.Errorf("%s frame %d: drawn %d, rows %v do not hold %q", name, f, drawn, rows, needle)
		}
	}
	after := lineData(m)
	if len(before) != len(after) {
		t.Fatalf("%s: %d entries, then %d", name, len(before), len(after))
	}
	for i := range before {
		if before[i] != after[i] {
			t.Errorf("%s: entry %d was rendered again by a turn of the mark", name, i)
		}
	}
}

func TestPlanSpinInTheParent(t *testing.T) {
	reply := messages.MessageItem{TS: "1.001", UserName: "alice", Text: "on it"}
	for name, replies := range map[string][]messages.MessageItem{
		"no replies":   nil, // the pane's second draw path
		"with replies": {reply},
	} {
		m := New()
		m.SetThread(runningPlanMessage("1.0"), replies, "C1", "1.0")
		checkTurns(t, name+", parent not selected", m, runningPlanTitle)
		m.GoToTop()
		if sel, _ := m.SelectedMessage(); sel.TS != "1.0" {
			t.Fatalf("%s: selected %q, want the parent", name, sel.TS)
		}
		checkTurns(t, name+", parent selected", m, runningPlanTitle)
	}
}

func TestPlanSpinInAReply(t *testing.T) {
	m := New()
	parent := messages.MessageItem{TS: "1.0", UserName: "alice", Text: "the deploy test flakes"}
	m.SetThread(parent, []messages.MessageItem{runningPlanMessage("1.001"), {TS: "1.002", UserName: "alice", Text: "thanks"}}, "C1", "1.0")
	checkTurns(t, "reply not selected", m, runningPlanTitle)
	m.MoveUp()
	if sel, _ := m.SelectedMessage(); sel.TS != "1.001" {
		t.Fatalf("selected %q, want the plan's reply", sel.TS)
	}
	checkTurns(t, "reply selected", m, runningPlanTitle)
	m.ToggleAttachmentFold()
	checkTurns(t, "open, header", m, runningPlanTitle)
	checkTurns(t, "open, task in progress", m, "Reproduce the failure")
	m.SetPlanSpinFrame(2)
	if got := markBefore(t, plainView(m, 30), "Find the cause"); got != "○" {
		t.Errorf("a pending task's mark = %q, want ○", got)
	}
}

func TestPlanSpinThreadWithoutARunningPlanShowsNoMark(t *testing.T) {
	m := New()
	done := messages.MessageItem{TS: "1.001", UserName: "bot", Blocks: blockkittest.Plan("Done", "complete", "complete")}
	m.SetThread(messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"}, []messages.MessageItem{done}, "C1", "1.0")
	plainView(m, 30)
	if _, rows := m.SetPlanSpinFrame(1); m.PlanSpinShown() || len(rows) > 0 {
		t.Errorf("PlanSpinShown = %v, rows %v for a thread whose only plan is complete", m.PlanSpinShown(), rows)
	}
}

// When the author line wraps in a narrow pane, the spin rows of the
// parent's plan and of a reply's still land on the plan's header: over
// four frames the header's mark turns, the ◐ of the section above it
// never does, and the rows handed to the App's splice are the header's.
func TestPlanSpinRowsFollowAWrappedAuthorLine(t *testing.T) {
	const name = "Daily Deploy Notifier Bot"
	planned := func(ts, at string) messages.MessageItem {
		return messages.MessageItem{TS: ts, UserName: name, Timestamp: at, Blocks: blockkittest.SectionAbovePlan()}
	}
	plain := func(ts, at string) messages.MessageItem {
		return messages.MessageItem{TS: ts, UserName: "alice", Timestamp: at, Text: "ok"}
	}
	rowOf := func(out, needle string) int {
		for y, l := range strings.Split(out, "\n") {
			if strings.Contains(l, needle) {
				return y
			}
		}
		return -1
	}
	for _, tc := range []struct {
		name    string
		parent  messages.MessageItem
		replies []messages.MessageItem
		at      string
	}{
		{"parent", planned("1736093400.000100", "4:10 PM"), []messages.MessageItem{plain("1736093500.000100", "4:11 PM")}, "4:10 PM"},
		{"reply", plain("1736093400.000100", "4:10 PM"), []messages.MessageItem{planned("1736093500.000100", "4:11 PM")}, "4:11 PM"},
	} {
		wrapped := false
		for width := 24; width <= 40; width++ {
			m := New()
			m.SetThread(tc.parent, tc.replies, "C1", tc.parent.TS)
			first := ansi.Strip(m.View(40, width))
			wrapped = wrapped || rowOf(first, "Daily") != rowOf(first, tc.at)
			for f, want := range blockkit.PlanSpinFrames {
				m.SetPlanSpinFrame(f)
				out := ansi.Strip(m.View(40, width))
				if got := markBefore(t, out, "Fix it"); got != want {
					t.Errorf("%s width %d frame %d: header mark %q, want %q:\n%s", tc.name, width, f, got, want, out)
				}
				if got := markBefore(t, out, "Waiting on CI"); got != "◐" {
					t.Errorf("%s width %d frame %d: the section's own ◐ became %q:\n%s", tc.name, width, f, got, out)
				}
				_, rows := m.SetPlanSpinFrame(f)
				lines := strings.Split(out, "\n")
				if len(rows) != 1 || !strings.Contains(lines[rows[0]], "Fix it") {
					t.Errorf("%s width %d frame %d: rows %v for the splice are not the header's:\n%s", tc.name, width, f, rows, out)
				}
			}
		}
		if !wrapped {
			t.Fatalf("%s: %q must wrap the author line at some width from 24 to 40 for this test", tc.name, name)
		}
	}
}

// A turn of the plan spinner leaves the thread pane exactly as a full
// rebuild draws it at the same frame: a running plan in the parent and
// in a reply, the parent or the reply on the cursor, and after a resize
// across the reading column's threshold, either way.
func TestPlanSpinTurnMatchesFullRebuildInTheThread(t *testing.T) {
	const centred, plain = 200, 80
	for _, c := range []struct {
		name     string
		cursor   string // "parent" or "reply"
		from, to int
	}{
		{"parent on the cursor", "parent", centred, centred},
		{"reply on the cursor", "reply", centred, centred},
		{"parent on the cursor, plain width", "parent", plain, plain},
		{"resized to the centred width", "reply", plain, centred},
		{"resized to the plain width", "parent", centred, plain},
	} {
		t.Run(c.name, func(t *testing.T) {
			m := New()
			parent := runningPlanMessage("1736093400.000100")
			reply := runningPlanMessage("1736093500.000100")
			reply.ThreadTS = parent.TS
			reply.Blocks = blockkittest.Plan("Reply plan", "in_progress", "pending")
			m.SetThread(parent, []messages.MessageItem{reply}, "C1", parent.TS)
			m.SetFocused(true)
			if c.cursor == "parent" {
				m.SelectByTS(parent.TS)
			}
			_ = m.View(orH, c.from)
			for f := 1; f <= 3; f++ {
				m.SetPlanSpinFrame(f)
				got := m.View(orH, c.to)
				for _, title := range []string{runningPlanTitle, "Reply plan"} {
					if mark := markBefore(t, ansi.Strip(got), title); mark != blockkit.PlanSpinFrames[f] {
						t.Errorf("turn %d: mark beside %q is %q, want %q", f, title, mark, blockkit.PlanSpinFrames[f])
					}
				}
				gotEntries := builtEntries(m)
				gotSelected := allReplySelectedRows(m)
				m.InvalidateCache()
				if want := m.View(orH, c.to); got != want {
					t.Errorf("turn %d: frame differs from a full rebuild\n got: %q\nwant: %q", f, got, want)
				}
				if !reflect.DeepEqual(gotEntries, builtEntries(m)) {
					t.Errorf("turn %d: entries differ from a full rebuild", f)
				}
				if !reflect.DeepEqual(gotSelected, allReplySelectedRows(m)) {
					t.Errorf("turn %d: selected rows differ from a full rebuild", f)
				}
			}
		})
	}
}

package thread

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

func planThread() *Model {
	m := New()
	plan := blockkittest.FromJSON(`[{"type":"plan","title":"Redoing the review of the annotation under the new skill version (1 of 2 done)","tasks":[
		{"type":"task_card","task_id":"t1","title":"Loaded the skill again","status":"complete"},
		{"type":"task_card","task_id":"t2","title":"Fresh blind verdict","status":"in_progress"}]}]`)
	parent := messages.MessageItem{TS: "1.0", UserName: "alice", Text: "parent"}
	replies := []messages.MessageItem{{TS: "1.001", UserName: "bot", Text: "Redoing the review", Blocks: plan}}
	m.SetThread(parent, replies, "C1", "1.0")
	return m
}

func TestPlanInAReplyStartsCollapsedAndZTogglesIt(t *testing.T) {
	m := planThread() // the newest reply is selected
	if plain := plainView(m, 30); !strings.Contains(plain, "▸") || strings.Contains(plain, "Loaded the skill") {
		t.Fatalf("a plan never toggled must show its header only:\n%s", plain)
	}
	if !m.ToggleAttachmentFold() {
		t.Fatal("z = false on a reply whose only fold is a plan")
	}
	if plain := plainView(m, 30); !strings.Contains(plain, "▾") || !strings.Contains(plain, "● Loaded the skill again") || !strings.Contains(plain, "◐ Fresh blind verdict") {
		t.Errorf("z must open the plan:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	if plain := plainView(m, 30); strings.Contains(plain, "Loaded the skill") {
		t.Errorf("second z must collapse:\n%s", plain)
	}
}

func TestClickOnAPlanHeaderInAReplyToggles(t *testing.T) {
	m := planThread()
	row := func(plain, needle string) int {
		for y, l := range strings.Split(plain, "\n") {
			if strings.Contains(l, needle) {
				return y
			}
		}
		t.Fatalf("%q not in view:\n%s", needle, plain)
		return -1
	}
	plain := plainView(m, 30)
	if !m.ToggleAttachmentFoldAt(row(plain, "Redoing the review of")) {
		t.Fatalf("a click on the header did not toggle:\n%s", plain)
	}
	plain = plainView(m, 30)
	if !strings.Contains(plain, "Loaded the skill again") {
		t.Fatalf("the click did not expand:\n%s", plain)
	}
	if m.ToggleAttachmentFoldAt(row(plain, "Fresh blind verdict")) {
		t.Error("a click on a task row must not toggle")
	}
}

// At every width, for author lines that wrap at the narrow ones, a
// plan's fold row in the parent and in a reply is the row its header
// is drawn on.
func TestPlanFoldRowsFollowAWrappedAuthorLine(t *testing.T) {
	plan := func(title string) []blockkit.Block {
		return blockkittest.FromJSON(`[{"type":"plan","title":"` + title + `","tasks":[{"type":"task_card","task_id":"t1","title":"Reproduce","status":"in_progress"}]}]`)
	}
	row := func(plain, needle string) int {
		for y, l := range strings.Split(plain, "\n") {
			if strings.Contains(l, needle) {
				return y
			}
		}
		t.Fatalf("%q not in view:\n%s", needle, plain)
		return -1
	}
	for _, name := range []string{"Deploy Notifier Bot", "Daily Deploy Notifier Bot"} {
		for width := 24; width <= 120; width++ {
			for _, header := range []string{"◐ Parent plan", "◐ Reply plan"} {
				m := New()
				parent := messages.MessageItem{TS: "1736093400.000100", UserName: name, Timestamp: "4:10 PM", Text: "x", Blocks: plan("Parent plan")}
				replies := []messages.MessageItem{{TS: "1736093500.000100", UserName: name, Timestamp: "4:11 PM", Text: "x", Blocks: plan("Reply plan")}}
				m.SetThread(parent, replies, "C1", parent.TS)
				plain := ansi.Strip(m.View(40, width))
				y := row(plain, header)
				if m.ToggleAttachmentFoldAt(y - 1) {
					t.Errorf("%q at width %d: a click on the row above %q toggled it:\n%s", name, width, header, plain)
				} else if !m.ToggleAttachmentFoldAt(y) {
					t.Errorf("%q at width %d: a click on %q (row %d) did not toggle:\n%s", name, width, header, y, plain)
				}
			}
		}
	}
}

// The text width stops at 20 cells, so below width 27 a full body row
// beside its gutter is wider than the pane and wraps again; at every
// width a plan's fold row under a long body, in the parent and in a
// reply, is the row its header is drawn on.
func TestPlanFoldRowsFollowALongBodyInANarrowPane(t *testing.T) {
	const body = "Deploying the build to staging now; the checks pass and the canary is healthy so far, so production goes out next."
	plan := func(title string) []blockkit.Block {
		return blockkittest.FromJSON(`[{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"` + body + `"}]}]},` +
			`{"type":"plan","title":"` + title + `","tasks":[{"type":"task_card","task_id":"t1","title":"Reproduce","status":"in_progress"}]}]`)
	}
	row := func(plain, needle string) int {
		for y, l := range strings.Split(plain, "\n") {
			if strings.Contains(l, needle) {
				return y
			}
		}
		t.Fatalf("%q not in view:\n%s", needle, plain)
		return -1
	}
	for width := 24; width <= 120; width++ {
		for _, header := range []string{"◐ Parent plan", "◐ Reply plan"} {
			m := New()
			parent := messages.MessageItem{TS: "1736093400.000100", UserName: "bot", Timestamp: "4:10 PM", Text: body, Blocks: plan("Parent plan")}
			replies := []messages.MessageItem{{TS: "1736093500.000100", UserName: "bot", Timestamp: "4:11 PM", Text: body, Blocks: plan("Reply plan")}}
			m.SetThread(parent, replies, "C1", parent.TS)
			plain := ansi.Strip(m.View(60, width))
			y := row(plain, header)
			if m.ToggleAttachmentFoldAt(y - 1) {
				t.Errorf("width %d: a click on the row above %q toggled it:\n%s", width, header, plain)
			} else if !m.ToggleAttachmentFoldAt(y) {
				t.Errorf("width %d: a click on %q (row %d) did not toggle:\n%s", width, header, y, plain)
			}
		}
	}
}

func TestEditedPlanInAReplyKeepsItsFold(t *testing.T) {
	m := planThread()
	plainView(m, 30)
	m.ToggleAttachmentFold()
	edited := messages.MessageItem{TS: "1.001", Text: "Redoing the review", Blocks: blockkittest.FromJSON(`[{"type":"plan","title":"Done","tasks":[
		{"type":"task_card","task_id":"t1","title":"Loaded the skill again","status":"complete"},
		{"type":"task_card","task_id":"t2","title":"Fresh blind verdict","status":"complete"}]}]`)}
	if !m.UpdateMessageInPlace(edited) {
		t.Fatal("reply not found")
	}
	if plain := plainView(m, 30); !strings.Contains(plain, "● Fresh blind verdict") || !strings.Contains(plain, "▾") {
		t.Errorf("an edit must keep the plan open and draw the new marks:\n%s", plain)
	}
}

// A running plan with a Ship button under it, in the parent and in a
// reply, alone and under a section whose first word is wider than the
// 20 cells the text never wraps narrower than: at widths where its rows
// beside the gutter are wider than the pane and wrap again, and in the
// centred column, with and without an avatar, folded and open, the rows
// a click toggles the plan on are its header's drawn rows, the rows
// whose mark turns are the rows that draw one, and the button and the
// reaction pill are hit on the rows they are drawn on.
func TestBlockKitRowsFollowTheRowsTheyAreDrawnOnInANarrowPane(t *testing.T) {
	const ship = `[{"type":"actions","block_id":"ship","elements":[{"type":"button","action_id":"ship","text":{"type":"plain_text","text":"Ship"}}]}]`
	const longWord = `[{"type":"section","text":{"type":"mrkdwn","text":"Pneumonoultramicroscopic silicosis struck"}}]`
	cases := []struct {
		name   string
		blocks []blockkit.Block
	}{
		{"plan", append(blockkittest.RunningPlan(), blockkittest.FromJSON(ship)...)},
		{"long word above plan", append(append(blockkittest.FromJSON(longWord), blockkittest.RunningPlan()...), blockkittest.FromJSON(ship)...)},
	}
	widths := []int{140, 200, 260}
	for w := 24; w <= 40; w++ {
		widths = append(widths, w)
	}
	for _, c := range cases {
		for _, inParent := range []bool{true, false} {
			for _, avatar := range []string{"", "▀▀▀▀\n▄▄▄▄"} {
				for _, width := range widths {
					plan := messages.MessageItem{TS: "1736093500.000100", UserID: "B1", UserName: "bot", BotID: "B01", Timestamp: "4:11 PM", Text: "Fixing it",
						Blocks: c.blocks, Reactions: []messages.ReactionItem{{Emoji: "thumbsup", Count: 42}}}
					plain := messages.MessageItem{TS: "1736093600.000100", UserID: "U1", UserName: "alice", Timestamp: "4:12 PM", Text: "thanks"}
					parent, reply := plain, plan
					if inParent {
						plan.TS, plain.TS = "1736093400.000100", "1736093500.000100"
						parent, reply = plan, plain
					}
					m := New()
					if avatar != "" {
						m.SetAvatarFunc(func(string) string { return avatar })
					}
					m.SetThread(parent, []messages.MessageItem{reply}, "C1", parent.TS)
					checkBlockRows(t, fmt.Sprintf("%s (in parent %t, avatar %t) at width %d", c.name, inParent, avatar != "", width), m, width, !inParent)
				}
			}
		}
	}
}

// checkBlockRows checks m at width; reactionHits is false for the parent,
// whose reaction pills the pane does not hit (viewmemo_fork.go).
func checkBlockRows(t *testing.T, label string, m *Model, width int, reactionHits bool) {
	t.Helper()
	const height = 80
	view := func() string { return ansi.Strip(m.View(height, width)) }
	rowsContaining := func(plain, needle string) []int {
		var out []int
		for y, l := range strings.Split(plain, "\n") {
			if strings.Contains(l, needle) {
				out = append(out, y)
			}
		}
		return out
	}
	for _, open := range []bool{false, true} {
		label := fmt.Sprintf("%s, open %t", label, open)
		plain := view()
		chevron := "▸"
		if open {
			chevron = "▾"
		}
		first, last := rowsContaining(plain, "◐ Fixing"), rowsContaining(plain, chevron)
		if len(first) != 1 || len(last) != 1 {
			t.Fatalf("%s: want one plan header:\n%s", label, plain)
		}
		var header, fold, button, pill []int
		for y := first[0]; y <= last[0]; y++ {
			header = append(header, y)
		}
		for y := range strings.Split(plain, "\n") {
			if m.ToggleAttachmentFoldAt(y) {
				fold = append(fold, y)
				m.ToggleAttachmentFold()
				view()
			}
			for col := 0; col < width; col++ {
				if _, _, ok := m.HitTestButton(y-m.chromeHeight, col); ok {
					button = append(button, y)
					break
				}
			}
			for col := 0; col < width; col++ {
				if _, _, ok := m.HitTestReaction(y-m.chromeHeight, col); ok {
					pill = append(pill, y)
					break
				}
			}
		}
		if !slices.Equal(fold, header) {
			t.Errorf("%s: the plan's header is drawn on rows %v, a click toggles it on rows %v:\n%s", label, header, fold, plain)
		}
		if want := rowsContaining(plain, "Ship"); !slices.Equal(button, want) {
			t.Errorf("%s: the button is drawn on rows %v, hit on rows %v:\n%s", label, want, button, plain)
		}
		if want := rowsContaining(plain, "42"); !reactionHits {
			if len(pill) > 0 {
				t.Errorf("%s: the parent's reaction is hit on rows %v", label, pill)
			}
		} else if !slices.Equal(pill, want) {
			t.Errorf("%s: the reaction is drawn on rows %v, hit on rows %v:\n%s", label, want, pill, plain)
		}
		m.SetPlanSpinFrame(1)
		turned := view()
		_, spin := m.SetPlanSpinFrame(0)
		if want := rowsContaining(turned, blockkit.PlanSpinFrames[1]); len(want) != map[bool]int{false: 1, true: 2}[open] || !slices.Equal(spin, want) {
			t.Errorf("%s: turning marks are drawn on rows %v, the renderer turns rows %v:\n%s", label, want, spin, turned)
		}
		if !open {
			if !m.ToggleAttachmentFoldAt(first[0]) {
				t.Fatalf("%s: could not open the plan:\n%s", label, plain)
			}
		}
	}
}

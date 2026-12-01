package messages

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// A bot's checklist as Slack sends it: a plan of three tasks.
func planBlocks(statuses ...string) []blockkit.Block {
	task := func(id, title, status string) string {
		return `{"type":"task_card","task_id":"` + id + `","title":"` + title + `","status":"` + status + `"}`
	}
	return blockkittest.FromJSON(`[{"type":"plan","title":"Redoing the review of the annotation under the new skill version (1 of 3 done)","tasks":[` +
		task("t1", "Loaded the skill again", statuses[0]) + `,` +
		task("t2", "Fresh blind verdict", statuses[1]) + `,` +
		task("t3", "Post the verdict", statuses[2]) + `]}]`)
}

func planMessage(ts string, blocks []blockkit.Block, cards ...blockkit.LegacyAttachment) MessageItem {
	return MessageItem{TS: ts, UserID: "B1", UserName: "bot", Timestamp: "4:10 PM", Text: "Redoing the review", Blocks: blocks, LegacyAttachments: cards}
}

func rowContaining(t *testing.T, plain, needle string) int {
	t.Helper()
	for y, l := range strings.Split(plain, "\n") {
		if strings.Contains(l, needle) {
			return y
		}
	}
	t.Fatalf("%q not in view:\n%s", needle, plain)
	return -1
}

func TestPlanStartsCollapsedAndZTogglesIt(t *testing.T) {
	m := newCardModel(planMessage("1736093400.000100", planBlocks("complete", "in_progress", "pending")))
	if plain := viewPlain(m, 30, 80); !strings.Contains(plain, "Redoing the review of the annotation") || !strings.Contains(plain, "▸") || strings.Contains(plain, "Loaded the skill") {
		t.Fatalf("a plan never toggled must show its header only:\n%s", plain)
	}
	if !m.ToggleAttachmentFold() {
		t.Fatal("z = false on a message whose only fold is a plan")
	}
	plain := viewPlain(m, 30, 80)
	for _, want := range []string{"▾", "● Loaded the skill again", "◐ Fresh blind verdict", "○ Post the verdict"} {
		if !strings.Contains(plain, want) {
			t.Errorf("expanded plan lacks %q:\n%s", want, plain)
		}
	}
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 30, 80); strings.Contains(plain, "Loaded the skill") || !strings.Contains(plain, "▸") {
		t.Errorf("second z must collapse:\n%s", plain)
	}
}

// Every wrapped row of the header is the click target, not only the one
// that holds the chevron.
func TestClickOnAnyHeaderRowOfAPlanToggles(t *testing.T) {
	m := newCardModel(planMessage("1736093400.000100", planBlocks("complete", "in_progress", "pending")))
	const width = 40
	plain := viewPlain(m, 30, width)
	first, last := rowContaining(t, plain, "Redoing"), rowContaining(t, plain, "▸")
	if last == first {
		t.Fatalf("the header must wrap at width %d for this test:\n%s", width, plain)
	}
	for _, row := range []int{first, last} {
		if !m.ToggleAttachmentFoldAt(row) {
			t.Fatalf("a click on header row %d did not toggle:\n%s", row, plain)
		}
		plain = viewPlain(m, 30, width)
		if !strings.Contains(plain, "Loaded the skill") {
			t.Fatalf("a click on header row %d did not expand:\n%s", row, plain)
		}
		m.ToggleAttachmentFold()
		plain = viewPlain(m, 30, width)
	}
	taskRow := func() int {
		m.ToggleAttachmentFold()
		p := viewPlain(m, 30, width)
		return rowContaining(t, p, "Fresh blind")
	}()
	if m.ToggleAttachmentFoldAt(taskRow) {
		t.Error("a click on a task row must not toggle")
	}
}

func TestZTogglesThePlanAndTheCardOfOneMessageTogether(t *testing.T) {
	m := newCardModel(planMessage("1736093400.000100", planBlocks("complete", "in_progress", "pending"), linkedMessageCard("", cardParagraphs(8))))
	viewPlain(m, 60, 80)
	m.ToggleAttachmentFold()
	plain := viewPlain(m, 60, 80)
	if !strings.Contains(plain, "Post the verdict") || !strings.Contains(plain, "▾ z to collapse") || !strings.Contains(plain, "Step 8") {
		t.Errorf("z must open the plan and the card:\n%s", plain)
	}
	m.ToggleAttachmentFold()
	plain = viewPlain(m, 60, 80)
	if strings.Contains(plain, "Post the verdict") || !strings.Contains(plain, "z to expand") {
		t.Errorf("z must close both again:\n%s", plain)
	}

	// The card's fold row must not replace the plan's header in the rows a click hits.
	if !m.ToggleAttachmentFoldAt(rowContaining(t, plain, "Redoing the review of")) {
		t.Fatalf("a click on the plan's header did not toggle:\n%s", plain)
	}
	plain = viewPlain(m, 60, 80)
	if !strings.Contains(plain, "Post the verdict") || !strings.Contains(plain, "Step 8") {
		t.Errorf("a click on the plan's header must open the plan and the card:\n%s", plain)
	}
}

func TestPlanHidesTheFallbackText(t *testing.T) {
	msg := planMessage("1736093400.000100", planBlocks("complete", "in_progress", "pending"))
	msg.Text = "FALLBACK-TEXT-MARKER"
	m := newCardModel(msg)
	plain := viewPlain(m, 30, 100)
	if strings.Contains(plain, "FALLBACK-TEXT-MARKER") || !strings.Contains(plain, "Redoing the review of") {
		t.Errorf("a message whose only block is a plan draws the plan, not its fallback text:\n%s", plain)
	}
}

// A bot edits its checklist in place as tasks finish; the message keeps
// the state of its fold.
func TestEditedPlanKeepsItsFoldAndDrawsTheNewMarks(t *testing.T) {
	const ts = "1736093400.000100"
	m := newCardModel(planMessage(ts, planBlocks("complete", "in_progress", "pending")))
	viewPlain(m, 30, 80)
	m.ToggleAttachmentFold()
	if plain := viewPlain(m, 30, 80); !strings.Contains(plain, "◐ Fresh blind verdict") {
		t.Fatalf("before the edit:\n%s", plain)
	}

	if !m.UpdateMessageInPlace(planMessage(ts, planBlocks("complete", "complete", "in_progress"))) {
		t.Fatal("message not found")
	}
	plain := viewPlain(m, 30, 80)
	for _, want := range []string{"▾", "● Fresh blind verdict", "◐ Post the verdict"} {
		if !strings.Contains(plain, want) {
			t.Errorf("after the edit, want %q with the plan still open:\n%s", want, plain)
		}
	}
}

// A message whose author line is too wide for a narrow pane, with a
// short plan under it and one reaction ("42", a count nothing else
// draws).
func wrappedHeaderPlanMessage(name string) MessageItem {
	plan := blockkittest.FromJSON(`[{"type":"plan","title":"Fix it","tasks":[{"type":"task_card","task_id":"t1","title":"Reproduce","status":"in_progress"}]}]`)
	msg := planMessage("1736093400.000100", plan)
	msg.UserName = name
	msg.Reactions = []ReactionItem{{Emoji: "thumbsup", Count: 42}}
	return msg
}

// The author line wraps onto a second row at width 40; the plan's
// header, drawn under it, is the row a click toggles, not the row above.
func TestClickOnAPlanHeaderUnderAWrappedAuthorLineToggles(t *testing.T) {
	const width = 40
	msg := wrappedHeaderPlanMessage("GitHub Actions Deploy Notifier Bot")
	m := newCardModel(msg)
	plain := viewPlain(m, 30, width)
	if rowContaining(t, plain, "GitHub") == rowContaining(t, plain, "4:10 PM") {
		t.Fatalf("the author line must wrap at width %d for this test:\n%s", width, plain)
	}
	header := rowContaining(t, plain, "◐ Fix it")
	if !m.ToggleAttachmentFoldAt(header) {
		t.Fatalf("a click on the plan header (row %d) did not toggle:\n%s", header, plain)
	}
	if plain := viewPlain(m, 30, width); !strings.Contains(plain, "Reproduce") {
		t.Fatalf("the click did not open the plan:\n%s", plain)
	}
	m = newCardModel(msg)
	viewPlain(m, 30, width)
	if m.ToggleAttachmentFoldAt(header - 1) {
		t.Errorf("a click on the author line (row %d) toggled the plan:\n%s", header-1, plain)
	}
}

// At every width, for author lines that wrap at the narrow ones, the
// plan's fold row is the row its header is drawn on, and the reaction
// pill is hit on the row it is drawn on.
func TestPlanFoldAndReactionRowsFollowAWrappedAuthorLine(t *testing.T) {
	for _, name := range []string{"Deploy Notifier Bot", "Daily Deploy Notifier Bot"} {
		for width := 24; width <= 120; width++ {
			checkPlanFoldAndReactionRows(t, wrappedHeaderPlanMessage(name), "", width)
		}
	}
}

// testAvatar stands in for a loaded avatar: AvatarCols wide and
// AvatarRows tall, as the avatar package draws one.
const testAvatar = "▀▀▀▀\n▄▄▄▄"

// The same, beside a loaded avatar, which is taller than one row.
func TestPlanFoldAndReactionRowsFollowAWrappedAuthorLineBesideAnAvatar(t *testing.T) {
	for _, name := range []string{"Deploy Notifier Bot", "Daily Deploy Notifier Bot"} {
		for width := 24; width <= 120; width++ {
			checkPlanFoldAndReactionRows(t, wrappedHeaderPlanMessage(name), testAvatar, width)
		}
	}
}

// longBodyPlan is a body in a rich_text block, long enough to fill the
// 20 cells the text never wraps narrower than over several rows, and a
// short plan under it, as Claude posts in a thread.
const longBodyPlan = `[{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"Deploying the build to staging now; the checks pass and the canary is healthy so far, so production goes out next."}]}]},` +
	`{"type":"plan","title":"Fix it","tasks":[{"type":"task_card","task_id":"t1","title":"Reproduce","status":"in_progress"}]}]`

// The text width stops at 20 cells, so below width 27 a full body row
// beside its gutter is wider than the entry and wraps again; at every
// width the plan's fold row and the reaction pill's hit row under a
// long body are still the rows they are drawn on.
func TestPlanFoldAndReactionRowsFollowALongBodyInANarrowPane(t *testing.T) {
	msg := wrappedHeaderPlanMessage("bot")
	msg.Blocks = blockkittest.FromJSON(longBodyPlan)
	for _, avatar := range []string{"", testAvatar} {
		for width := 24; width <= 120; width++ {
			checkPlanFoldAndReactionRows(t, msg, avatar, width)
		}
	}
}

// checkPlanFoldAndReactionRows draws msg (a wrappedHeaderPlanMessage)
// at width, beside avatar when it is not "", and checks that a click
// toggles its plan on the header's row and not on the row above, and
// that its reaction pill is hit on the row it is drawn on.
func checkPlanFoldAndReactionRows(t *testing.T, msg MessageItem, avatar string, width int) {
	t.Helper()
	m := newCardModel(msg)
	if avatar != "" {
		m.SetAvatarFunc(func(string) string { return avatar })
	}
	plain := viewPlain(m, 40, width)
	header, pill := rowContaining(t, plain, "◐ Fix it"), rowContaining(t, plain, "42")
	hit := false
	for col := 0; col < width && !hit; col++ {
		_, _, hit = m.HitTestReaction(pill-m.chromeHeight, col)
	}
	if !hit {
		t.Errorf("%q (avatar %t) at width %d: no reaction hit on the pill's row %d:\n%s", msg.UserName, avatar != "", width, pill, plain)
	}
	if m.ToggleAttachmentFoldAt(header - 1) {
		t.Errorf("%q (avatar %t) at width %d: a click on the row above the plan header toggled it:\n%s", msg.UserName, avatar != "", width, plain)
	} else if !m.ToggleAttachmentFoldAt(header) {
		t.Errorf("%q (avatar %t) at width %d: a click on the plan header (row %d) did not toggle:\n%s", msg.UserName, avatar != "", width, header, plain)
	}
}

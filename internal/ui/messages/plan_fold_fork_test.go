package messages

import (
	"fmt"
	"slices"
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

// shipButton is an actions block of one button, which an app's message
// lets slk press.
const shipButton = `[{"type":"actions","block_id":"ship","elements":[{"type":"button","action_id":"ship","text":{"type":"plain_text","text":"Ship"}}]}]`

// longWordSection is a section whose first word is wider than the 20
// cells the text never wraps narrower than.
const longWordSection = `[{"type":"section","text":{"type":"mrkdwn","text":"Pneumonoultramicroscopic silicosis struck"}}]`

// blockRowsMessage is an app's message holding blocks (a running plan
// among them, with a Ship button under it) and one reaction, 42.
func blockRowsMessage(blocks ...[]blockkit.Block) MessageItem {
	msg := MessageItem{TS: "1736093400.000100", UserID: "B1", UserName: "bot", BotID: "B01", Timestamp: "4:10 PM", Text: "Fixing it",
		Reactions: []ReactionItem{{Emoji: "thumbsup", Count: 42}}}
	for _, b := range blocks {
		msg.Blocks = append(msg.Blocks, b...)
	}
	return msg
}

// blockRowCases are the blocks the Block Kit row tests draw: a plan
// whose header and task rows are wider than a narrow pane, and a long
// word above it that is too.
var blockRowCases = []struct {
	name   string
	blocks [][]blockkit.Block
}{
	{"plan", [][]blockkit.Block{blockkittest.RunningPlan(), blockkittest.FromJSON(shipButton)}},
	{"long word above plan", [][]blockkit.Block{blockkittest.FromJSON(longWordSection), blockkittest.RunningPlan(), blockkittest.FromJSON(shipButton)}},
}

// blockRowWidths are the narrow widths, where a Block Kit row beside its
// gutter can be wider than the pane, and wide ones, where the messages
// sit in the centred column.
func blockRowWidths() []int {
	var out []int
	for w := 24; w <= 40; w++ {
		out = append(out, w)
	}
	return append(out, 140, 200, 260)
}

// rowsContaining are the rows of plain that hold any of needles.
func rowsContaining(plain string, needles ...string) []int {
	var out []int
	for y, l := range strings.Split(plain, "\n") {
		for _, n := range needles {
			if strings.Contains(l, n) {
				out = append(out, y)
				break
			}
		}
	}
	return out
}

// rowSpan is rows from to through, inclusive.
func rowSpan(from, through int) []int {
	var out []int
	for y := from; y <= through; y++ {
		out = append(out, y)
	}
	return out
}

// TestBlockKitRowsFollowTheRowsTheyAreDrawnOnInANarrowPane draws a
// running plan with a button under it, alone and under a long word, at
// widths where its rows beside the gutter are wider than the pane and
// wrap again, and in the centred column; with and without an avatar,
// folded and open, it checks that the rows a click toggles the plan on
// are its header's drawn rows, that the rows whose mark turns are the
// rows that draw one, and that the button and the reaction pill are hit
// on the rows they are drawn on.
func TestBlockKitRowsFollowTheRowsTheyAreDrawnOnInANarrowPane(t *testing.T) {
	for _, c := range blockRowCases {
		for _, avatar := range []string{"", testAvatar} {
			for _, width := range blockRowWidths() {
				label := fmt.Sprintf("%s (avatar %t) at width %d", c.name, avatar != "", width)
				m := newCardModel(blockRowsMessage(c.blocks...))
				if avatar != "" {
					m.SetAvatarFunc(func(string) string { return avatar })
				}
				checkBlockRows(t, label, m, width)
			}
		}
	}
}

func checkBlockRows(t *testing.T, label string, m *Model, width int) {
	t.Helper()
	const height = 80
	for _, open := range []bool{false, true} {
		label := fmt.Sprintf("%s, open %t", label, open)
		plain := viewPlain(m, height, width)
		chevron := "▸"
		if open {
			chevron = "▾"
		}
		header := rowSpan(rowContaining(t, plain, "◐ Fixing"), rowContaining(t, plain, chevron))
		rows := len(strings.Split(plain, "\n"))
		var fold, button, pill []int
		for y := 0; y < rows; y++ {
			if m.ToggleAttachmentFoldAt(y) {
				fold = append(fold, y)
				m.ToggleAttachmentFold()
				viewPlain(m, height, width)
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
		if want := rowsContaining(plain, "42"); !slices.Equal(pill, want) {
			t.Errorf("%s: the reaction is drawn on rows %v, hit on rows %v:\n%s", label, want, pill, plain)
		}
		m.SetPlanSpinFrame(1)
		turned := viewPlain(m, height, width)
		_, spin := m.SetPlanSpinFrame(0)
		if want := rowsContaining(turned, blockkit.PlanSpinFrames[1]); len(want) != map[bool]int{false: 1, true: 2}[open] || !slices.Equal(spin, want) {
			t.Errorf("%s: turning marks are drawn on rows %v, the renderer turns rows %v:\n%s", label, want, spin, turned)
		}
		if !open {
			m.ToggleAttachmentFold()
		}
	}
}

// Every other kind of block above the plan, and a legacy attachment
// card under them, each with rows that can be wider than a narrow pane:
// the plan, the button and the reaction are still clicked and turned on
// the rows they are drawn on.
func TestBlockKitRowsFollowEveryBlockKindAboveThemInANarrowPane(t *testing.T) {
	const long = "Pneumonoultramicroscopic silicosis struck"
	richText := func(element string) []blockkit.Block {
		return blockkittest.FromJSON(`[{"type":"rich_text","elements":[` + element + `]}]`)
	}
	kinds := []struct {
		name   string
		blocks []blockkit.Block
		cards  []blockkit.LegacyAttachment
	}{
		{"header", []blockkit.Block{blockkit.HeaderBlock{Text: long}}, nil},
		{"context", []blockkit.Block{blockkit.ContextBlock{Elements: []blockkit.ContextElement{{Text: long}}}}, nil},
		{"divider", []blockkit.Block{blockkit.DividerBlock{}}, nil},
		{"table", []blockkit.Block{blockkit.TableBlock{Rows: [][]string{{"Service", "Pneumonoultramicroscopic"}, {"deploy", "silicosis struck again"}}}}, nil},
		{"image", []blockkit.Block{blockkit.ImageBlock{URL: "https://example.com/" + strings.Repeat("a", 40) + ".png", Title: long, Alt: long}}, nil},
		{"rich_text list", richText(`{"type":"rich_text_list","style":"bullet","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"` + long + `"}]}]}`), nil},
		{"rich_text code", richText(`{"type":"rich_text_preformatted","elements":[{"type":"text","text":"go test ./internal/ui/messages/... -run Pneumonoultramicroscopic"}]}`), nil},
		{"rich_text quote", richText(`{"type":"rich_text_quote","elements":[{"type":"text","text":"` + long + `"}]}`), nil},
		{"section with fields", blockkittest.FromJSON(`[{"type":"section","fields":[{"type":"mrkdwn","text":"*Pneumonoultramicroscopic*"},{"type":"mrkdwn","text":"silicosis struck"}]}]`), nil},
		// Too short to fold: its own fold row is not the plan's.
		{"legacy card", nil, []blockkit.LegacyAttachment{{Color: "warning", Title: long, Text: "Pneumonoultramicroscopic"}}},
	}
	for _, k := range kinds {
		for _, avatar := range []string{"", testAvatar} {
			for _, width := range blockRowWidths() {
				msg := blockRowsMessage(k.blocks, blockkittest.RunningPlan(), blockkittest.FromJSON(shipButton))
				msg.LegacyAttachments = k.cards
				m := newCardModel(msg)
				if avatar != "" {
					m.SetAvatarFunc(func(string) string { return avatar })
				}
				checkBlockRows(t, fmt.Sprintf("%s (avatar %t) at width %d", k.name, avatar != "", width), m, width)
			}
		}
	}
}

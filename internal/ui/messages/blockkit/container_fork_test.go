package blockkit

import (
	"encoding/json"
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core/blocks"
)

func parseBlocksJSON(t *testing.T, blocksJSON string) []Block {
	t.Helper()
	var in slack.Blocks
	if err := json.Unmarshal([]byte(blocksJSON), &in); err != nil {
		t.Fatal(err)
	}
	return Parse(in)
}

// Every field of a container block reaches the parsed block, and its
// children are parsed as blocks are anywhere.
func TestParseContainerBlock(t *testing.T) {
	got := parseBlocksJSON(t, `[{"type":"container","block_id":"digest",
		"icon":{"type":"image","image_url":"https://kiosk.example/icons/harbor.png","alt_text":"Harbor"},
		"title":{"type":"plain_text","text":"Weekly digest"},
		"subtitle":{"type":"mrkdwn","text":"For *#kiosk-app*"},
		"width":"wide","has_header_divider":true,
		"child_blocks":[
			{"type":"section","block_id":"s","text":{"type":"mrkdwn","text":"Rentals are up."}},
			{"type":"divider"},
			{"type":"actions","block_id":"acts","elements":[{"type":"button","action_id":"ok","text":{"type":"plain_text","text":"Fine"}}]}]}]`)
	want := []Block{ContainerBlock{
		BlockID: "digest", Title: "Weekly digest", Subtitle: "For *#kiosk-app*", SubtitleMrkdwn: true,
		IconURL: "https://kiosk.example/icons/harbor.png", IconAlt: "Harbor",
		Width: "wide", HeaderDivider: true,
		Children: []Block{
			SectionBlock{BlockID: "s", Text: "Rentals are up."},
			DividerBlock{},
			ActionsBlock{BlockID: "acts", Elements: []ActionElement{{Kind: "button", Label: "Fine", ActionID: "ok"}}},
		},
	}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Parse:\n got %+v\nwant %+v", got, want)
	}
}

// A rich text title is kept beside the plain one, a fold keeps the state
// it starts in, and a plain subtitle is not mrkdwn.
func TestParseContainerBlockThatFolds(t *testing.T) {
	got := parseBlocksJSON(t, `[{"type":"container",
		"title":{"type":"plain_text","text":"Release notes"},
		"rich_text_title":{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
			{"type":"text","text":"Release notes for "},{"type":"text","text":"v2.4.1","style":{"code":true}}]}]},
		"subtitle":{"type":"plain_text","text":"3 *changes*"},
		"is_collapsible":true,"default_collapsed":true,
		"child_blocks":[{"type":"context","elements":[{"type":"mrkdwn","text":"note"}]}]}]`)
	c, ok := got[0].(ContainerBlock)
	if !ok {
		t.Fatalf("Parse produced %T, want ContainerBlock", got[0])
	}
	if title := RichTextToDrawnMrkdwn(c.RichTitle); c.Title != "Release notes" || title != "Release notes for `v2.4.1`" {
		t.Errorf("titles = %q and %q", c.Title, title)
	}
	if c.Subtitle != "3 *changes*" || c.SubtitleMrkdwn {
		t.Errorf("subtitle = %q, mrkdwn %v; want the plain text", c.Subtitle, c.SubtitleMrkdwn)
	}
	if !c.Collapsible || !c.StartsCollapsed || c.Width != "standard" {
		t.Errorf("collapsible %v, starts collapsed %v, width %q; want a fold that starts shut, standard wide", c.Collapsible, c.StartsCollapsed, c.Width)
	}
}

// What Slack says applies only to one kind of container is dropped on
// the other, and a width Slack does not name is the standard one.
func TestParseContainerBlockKeepsOnlyWhatApplies(t *testing.T) {
	got := parseBlocksJSON(t, `[
		{"type":"container","title":{"type":"plain_text","text":"a"},"default_collapsed":true,"width":"huge","child_blocks":[{"type":"divider"}]},
		{"type":"container","title":{"type":"plain_text","text":"b"},"is_collapsible":true,"has_header_divider":true,"child_blocks":[{"type":"divider"}]}]`)
	a, b := got[0].(ContainerBlock), got[1].(ContainerBlock)
	if a.StartsCollapsed || a.Width != "standard" {
		t.Errorf("a container that does not fold: starts collapsed %v, width %q", a.StartsCollapsed, a.Width)
	}
	if b.HeaderDivider {
		t.Error("a container that folds kept its header divider")
	}
}

// ParseJSON, the Home view's way in, parses a container too.
func TestParseJSONContainerBlock(t *testing.T) {
	got := ParseJSON([]byte(`{"type":"container","title":{"type":"plain_text","text":"Today"},"child_blocks":[{"type":"header","text":{"type":"plain_text","text":"Docks"}}]}`), "container")
	want := ContainerBlock{Title: "Today", Width: "standard", Children: []Block{HeaderBlock{Text: "Docks"}}}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("ParseJSON:\n got %+v\nwant %+v", got, want)
	}
}

// containerCtx is a host that folds containers: turned holds the
// reader's choice for each fold he turned, by its number.
func containerCtx(turned map[int]bool) Context {
	ctx := makeCtx()
	ctx.WrapText = wrapWords
	ctx.Card.ContainerOpen = func(fold int) (open, chosen bool) {
		open, chosen = turned[fold]
		return open, chosen
	}
	return ctx
}

func renderContainers(t *testing.T, blocksJSON string, ctx Context, width int) (RenderResult, []string) {
	t.Helper()
	r := Render(parseBlocksJSON(t, blocksJSON), ctx, width)
	lines := plainLines(r)
	for _, l := range lines {
		if w := ansi.StringWidth(l); w > width {
			t.Errorf("line is %d cells, want at most %d: %q", w, width, l)
		}
	}
	return r, lines
}

const twoFolds = `[
	{"type":"container","block_id":"shipped","title":{"type":"plain_text","text":"Shipped: 4 kiosk fixes"},
		"subtitle":{"type":"plain_text","text":"Merged since Monday"},"is_collapsible":true,"default_collapsed":true,
		"child_blocks":[{"type":"rich_text","elements":[{"type":"rich_text_list","style":"bullet","elements":[
			{"type":"rich_text_section","elements":[{"type":"text","text":"Receipt printer retry"}]},
			{"type":"rich_text_section","elements":[{"type":"text","text":"Dock map tiles"}]}]}]}]},
	{"type":"container","block_id":"review","title":{"type":"plain_text","text":"In review: 3 changes"},
		"is_collapsible":true,"default_collapsed":true,
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Rental receipts by email"}}]}]`

// A container that starts shut draws its header in a box and nothing of
// what it holds: the title with the plan's shut chevron after it, the
// subtitle under it, and every header row a fold row of its own fold.
func TestRenderContainerShutIsItsHeaderInABox(t *testing.T) {
	r, lines := renderContainers(t, twoFolds, containerCtx(nil), 64)
	want := []string{
		"╭──────────────────────────────────────────────────────────╮",
		"│ Shipped: 4 kiosk fixes ▸                                 │",
		"│ Merged since Monday                                      │",
		"╰──────────────────────────────────────────────────────────╯",
		"╭──────────────────────────────────────────────────────────╮",
		"│ In review: 3 changes ▸                                   │",
		"╰──────────────────────────────────────────────────────────╯",
	}
	if !slices.Equal(lines, want) {
		t.Errorf("lines:\n%s\nwant:\n%s", strings.Join(lines, "\n"), strings.Join(want, "\n"))
	}
	wantRows := []FoldRow{{Row: 1, Container: 0}, {Row: 2, Container: 0}, {Row: 5, Container: 1}}
	if !slices.Equal(r.FoldRows, wantRows) {
		t.Errorf("FoldRows = %v, want %v", r.FoldRows, wantRows)
	}
}

// The reader's choice opens one fold and leaves the other as its block
// says: the open one shows what it holds under a blank row, and its
// chevron is the plan's open one.
func TestRenderContainerOpenedShowsWhatItHolds(t *testing.T) {
	_, lines := renderContainers(t, twoFolds, containerCtx(map[int]bool{0: true}), 64)
	want := []string{
		"╭──────────────────────────────────────────────────────────╮",
		"│ Shipped: 4 kiosk fixes ▾                                 │",
		"│ Merged since Monday                                      │",
		"│                                                          │",
		"│ • Receipt printer retry                                  │",
		"│ • Dock map tiles                                         │",
		"╰──────────────────────────────────────────────────────────╯",
		"╭──────────────────────────────────────────────────────────╮",
		"│ In review: 3 changes ▸                                   │",
		"╰──────────────────────────────────────────────────────────╯",
	}
	if !slices.Equal(lines, want) {
		t.Errorf("lines:\n%s\nwant:\n%s", strings.Join(lines, "\n"), strings.Join(want, "\n"))
	}
}

// A fold that starts open can be shut: the reader's choice wins over the
// block's start either way.
func TestRenderContainerThatStartsOpenCanBeShut(t *testing.T) {
	const startsOpen = `[{"type":"container","title":{"type":"plain_text","text":"Pier 9 kiosk move"},"is_collapsible":true,
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Unbolt it on Thursday"}}]}]`
	_, lines := renderContainers(t, startsOpen, containerCtx(nil), 64)
	if plain := strings.Join(lines, "\n"); !strings.Contains(plain, "Pier 9 kiosk move ▾") || !strings.Contains(plain, "Unbolt it on Thursday") {
		t.Errorf("a fold that starts open must show what it holds:\n%s", plain)
	}
	_, lines = renderContainers(t, startsOpen, containerCtx(map[int]bool{0: false}), 64)
	if plain := strings.Join(lines, "\n"); !strings.Contains(plain, "Pier 9 kiosk move ▸") || strings.Contains(plain, "Unbolt") {
		t.Errorf("shut by the reader, it must show its header only:\n%s", plain)
	}
}

// A container that does not fold has no chevron and no fold row; its
// header divider joins the box's sides, and a mrkdwn subtitle is drawn
// through the host's text renderer.
func TestRenderContainerThatDoesNotFold(t *testing.T) {
	ctx := containerCtx(nil)
	ctx.RenderMutedText = func(s string, _ map[string]string, _ int) string { return "muted(" + s + ")" }
	r, lines := renderContainers(t, `[{"type":"container","title":{"type":"plain_text","text":"Weekly digest"},
		"subtitle":{"type":"mrkdwn","text":"For *#kiosk-app*"},"width":"narrow","has_header_divider":true,
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Rentals are up."}},{"type":"divider"},
			{"type":"context","elements":[{"type":"mrkdwn","text":"Sent every Friday."}]}]}]`, ctx, 64)
	want := []string{
		"╭──────────────────────────────────────╮",
		"│ Weekly digest                        │",
		"│ muted(For *#kiosk-app*)              │",
		"├──────────────────────────────────────┤",
		"│ Rentals are up.                      │",
		"│ ──────────────────────────────────── │",
		"│ muted(Sent every Friday.)            │",
		"╰──────────────────────────────────────╯",
	}
	if !slices.Equal(lines, want) {
		t.Errorf("lines:\n%s\nwant:\n%s", strings.Join(lines, "\n"), strings.Join(want, "\n"))
	}
	if len(r.FoldRows) != 0 {
		t.Errorf("FoldRows = %v on a container that does not fold", r.FoldRows)
	}
}

// Slack's four widths are 40, 60 and 80 cells and the width the pane
// gives, and none is wider than the pane.
func TestRenderContainerWidths(t *testing.T) {
	for _, c := range []struct {
		width      string
		pane, want int
	}{
		{"narrow", 100, 40}, {"standard", 100, 60}, {"wide", 100, 80}, {"full", 100, 100},
		{"narrow", 30, 30}, {"standard", 50, 50}, {"wide", 72, 72}, {"full", 33, 33},
	} {
		_, lines := renderContainers(t, `[{"type":"container","title":{"type":"plain_text","text":"Docks"},"width":"`+c.width+`",
			"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Pier 9 and Dockside and Harbor Loop are open today, and the ferry dock opens at noon."}}]}]`, containerCtx(nil), c.pane)
		for i, l := range lines {
			if w := ansi.StringWidth(l); w != c.want {
				t.Errorf("%s in a pane of %d: row %d is %d cells, want %d: %q", c.width, c.pane, i, w, c.want, l)
			}
		}
	}
}

// A long title wraps inside the box with the chevron after its last
// word, and a rich text title is drawn in the plain one's place.
func TestRenderContainerLongAndRichTitles(t *testing.T) {
	_, lines := renderContainers(t, `[{"type":"container","width":"narrow","is_collapsible":true,"default_collapsed":true,
		"title":{"type":"plain_text","text":"Everything the harbor team shipped to the kiosks between the regatta and the first frost"},
		"child_blocks":[{"type":"divider"}]}]`, containerCtx(nil), 64)
	want := []string{
		"╭──────────────────────────────────────╮",
		"│ Everything the harbor team shipped   │",
		"│ to the kiosks between the regatta    │",
		"│ and the first frost ▸                │",
		"╰──────────────────────────────────────╯",
	}
	if !slices.Equal(lines, want) {
		t.Errorf("lines:\n%s\nwant:\n%s", strings.Join(lines, "\n"), strings.Join(want, "\n"))
	}
	_, lines = renderContainers(t, `[{"type":"container","title":{"type":"plain_text","text":"Release notes"},
		"rich_text_title":{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
			{"type":"text","text":"Release notes for "},{"type":"text","text":"v2.4.1","style":{"code":true}}]}]},
		"child_blocks":[{"type":"divider"}]}]`, containerCtx(nil), 64)
	if !strings.HasPrefix(lines[1], "│ Release notes for `v2.4.1` ") || strings.Count(strings.Join(lines, "\n"), "Release notes") != 1 {
		t.Errorf("the rich text title must stand in the plain one's place:\n%s", strings.Join(lines, "\n"))
	}
}

// A button inside a container is where the box draws it: its hit is two
// cells in from the box's edge, on its row, under its own block and
// action ids.
func TestRenderContainerButtonHitIsInsideTheBox(t *testing.T) {
	r, lines := renderContainers(t, `[{"type":"container","title":{"type":"plain_text","text":"Pier 9 kiosk move"},
		"child_blocks":[{"type":"section","text":{"type":"mrkdwn","text":"Ready to go."}},
			{"type":"actions","block_id":"move-acts","elements":[
				{"type":"button","action_id":"approve","text":{"type":"plain_text","text":"Approve"}},
				{"type":"button","action_id":"hold","text":{"type":"plain_text","text":"Hold"}}]}]}]`, containerCtx(nil), 64)
	row := slices.IndexFunc(lines, func(l string) bool { return strings.Contains(l, "[ Approve ]") })
	if row < 0 {
		t.Fatalf("no button row:\n%s", strings.Join(lines, "\n"))
	}
	want := []ActionHit{
		{BlockID: "move-acts", ActionID: "approve", RowStart: row, RowEnd: row + 1, ColStart: 2, ColEnd: 13},
		{BlockID: "move-acts", ActionID: "hold", RowStart: row, RowEnd: row + 1, ColStart: 15, ColEnd: 23},
	}
	if !slices.Equal(r.ActionHits, want) {
		t.Errorf("ActionHits = %+v, want %+v", r.ActionHits, want)
	}
	for _, h := range r.ActionHits {
		if got := ansi.Cut(lines[h.RowStart], h.ColStart, h.ColEnd); !strings.HasPrefix(got, "[ ") || !strings.HasSuffix(got, " ]") {
			t.Errorf("the hit of %s covers %q, want the button", h.ActionID, got)
		}
	}
}

// A host with no key that folds (a Home view, a card) draws a container
// that folds open, with no chevron and no fold row: what it holds is
// never out of reach.
func TestRenderContainerInAHostThatDoesNotFold(t *testing.T) {
	ctx := makeCtx()
	ctx.WrapText = wrapWords
	r, lines := renderContainers(t, twoFolds, ctx, 64)
	plain := strings.Join(lines, "\n")
	if strings.ContainsAny(plain, "▸▾") || !strings.Contains(plain, "Dock map tiles") || !strings.Contains(plain, "Rental receipts by email") || len(r.FoldRows) != 0 {
		t.Errorf("want both open with no chevron and no fold row, got rows %v:\n%s", r.FoldRows, plain)
	}
}

// A fold keeps its number while the fold before it is shut over a fold
// of its own.
func TestRenderContainerFoldNumbersCountWhatAShutFoldHides(t *testing.T) {
	const nested = `[
		{"type":"container","title":{"type":"plain_text","text":"Outer"},"is_collapsible":true,"default_collapsed":true,
			"child_blocks":[{"type":"container","title":{"type":"plain_text","text":"Inner"},"is_collapsible":true,"child_blocks":[{"type":"divider"}]}]},
		{"type":"container","title":{"type":"plain_text","text":"After"},"is_collapsible":true,"child_blocks":[{"type":"divider"}]}]`
	r, lines := renderContainers(t, nested, containerCtx(nil), 64)
	if want := []FoldRow{{Row: 1, Container: 0}, {Row: 4, Container: 2}}; !slices.Equal(r.FoldRows, want) {
		t.Errorf("shut: FoldRows = %v, want %v\n%s", r.FoldRows, want, strings.Join(lines, "\n"))
	}
	r, lines = renderContainers(t, nested, containerCtx(map[int]bool{0: true}), 64)
	if got := []int{r.FoldRows[0].Container, r.FoldRows[1].Container, r.FoldRows[2].Container}; !slices.Equal(got, []int{0, 1, 2}) {
		t.Errorf("open: folds = %v, want 0 1 2\n%s", got, strings.Join(lines, "\n"))
	}
	if !strings.HasPrefix(lines[3], "│ ╭") || !strings.HasPrefix(lines[4], "│ │ Inner ▾") {
		t.Errorf("the inner container must be drawn inside the outer one's box:\n%s", strings.Join(lines, "\n"))
	}
}

// A title is text an app chose: a newline, a tab and an escape sequence
// in it become spaces, so it adds no row and restyles nothing.
func TestRenderContainerTitleIsLiteralText(t *testing.T) {
	r, lines := renderContainers(t, `[{"type":"container","title":{"type":"plain_text","text":"Docks\n\u001b[31mred\u001b[0m\tand *bold*"},
		"subtitle":{"type":"plain_text","text":"line one\nline two"},"child_blocks":[{"type":"divider"}]}]`, containerCtx(nil), 64)
	if !strings.HasPrefix(lines[1], "│ Docks [31mred [0m and *bold*  ") || !strings.HasPrefix(lines[2], "│ line one line two  ") || len(lines) != 6 {
		t.Errorf("header rows = %q and %q", lines[1], lines[2])
	}
	if strings.Contains(strings.Join(r.Lines[1:3], ""), "\x1b[31m") {
		t.Errorf("the title's escape sequence reached the screen: %q", r.Lines[1])
	}
}

// A message whose blocks are containers draws its body with them: its
// text, Slack's fallback for the blocks, is not drawn beside them.
func TestRendersBodyContainer(t *testing.T) {
	if !RendersBody(parseBlocksJSON(t, twoFolds)) {
		t.Error("RendersBody = false for containers")
	}
}

// foldRowsOf is the rows of r's fold rows.
func foldRowsOf(r RenderResult) []int {
	var rows []int
	for _, f := range r.FoldRows {
		rows = append(rows, f.Row)
	}
	return rows
}

// nestedContainers is a container holding a container, depth deep, the
// innermost holding a section.
func nestedContainers(depth int) string {
	s := `{"type":"section","text":{"type":"mrkdwn","text":"the innermost"}}`
	for i := depth; i >= 1; i-- {
		s = fmt.Sprintf(`{"type":"container","title":{"type":"plain_text","text":"Level %d"},"is_collapsible":true,"child_blocks":[%s]}`, i, s)
	}
	return "[" + s + "]"
}

// Containers nest four deep and no deeper: an app chooses the blocks,
// and what walks them (drawing, the folds, the buttons, the links) goes
// one call down for each level. The fifth is drawn as a block slk does
// not know, with nothing of what it holds.
func TestContainerNestingIsBounded(t *testing.T) {
	bs := parseBlocksJSON(t, nestedContainers(5))
	for level := 1; level <= 4; level++ {
		c, ok := bs[0].(ContainerBlock)
		if !ok || c.Title != fmt.Sprintf("Level %d", level) {
			t.Fatalf("level %d parsed as %#v, want its container", level, bs[0])
		}
		bs = c.Children
	}
	if u, ok := bs[0].(UnknownBlock); !ok || u.Type != "container" {
		t.Fatalf("the fifth level parsed as %#v, want an unknown block of type container", bs[0])
	}
	plain := strings.Join(plainLines(Render(parseBlocksJSON(t, nestedContainers(5)), containerCtx(nil), 64)), "\n")
	if !strings.Contains(plain, "Level 4") || !strings.Contains(plain, "[unsupported block: container]") || strings.Contains(plain, "Level 5") || strings.Contains(plain, "the innermost") {
		t.Errorf("want four levels drawn and the fifth as unsupported:\n%s", plain)
	}
	if n := len(blocks.Folds(parseBlocksJSON(t, nestedContainers(400)))); n != 4 {
		t.Errorf("400 levels parse to %d folds, want 4", n)
	}
}

// A container with far more blocks than Slack allows is parsed and
// drawn without a panic, in time that grows with what it holds.
func TestContainerWithTwoThousandChildren(t *testing.T) {
	kids := make([]string, 2000)
	for i := range kids {
		kids[i] = fmt.Sprintf(`{"type":"section","text":{"type":"mrkdwn","text":"Kiosk %d is up"}}`, i+1)
	}
	start := time.Now()
	bs := parseBlocksJSON(t, `[{"type":"container","title":{"type":"plain_text","text":"Every kiosk"},"is_collapsible":true,"child_blocks":[`+strings.Join(kids, ",")+`]}]`)
	r := Render(bs, containerCtx(nil), 64)
	if took := time.Since(start); took > 5*time.Second {
		t.Errorf("parsing and drawing 2,000 blocks took %v", took)
	}
	plain := plainLines(r)
	if c := bs[0].(ContainerBlock); len(c.Children) != 2000 || !strings.Contains(strings.Join(plain, "\n"), "Kiosk 2000 is up") {
		t.Errorf("want 2,000 blocks parsed and the last drawn, got %d blocks and %d lines", len(c.Children), len(plain))
	}
}

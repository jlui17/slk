package messages

import (
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"testing"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/bubbles/entrylist"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/styles"
	"github.com/gammons/slk/internal/ui/syntax"
)

const quoteBar = "┃"

func strippedRows(out string) []string {
	return strings.Split(ansi.Strip(out), "\n")
}

func requireBarredRows(t *testing.T, name string, lines []string, minRows int) {
	t.Helper()
	if len(lines) < minRows {
		t.Fatalf("%s: expected at least %d barred rows, got %d: %q", name, minRows, len(lines), lines)
	}
	for i, l := range lines {
		if !strings.HasPrefix(l, quoteBar) {
			t.Errorf("%s: row %d lacks the quote bar: %q", name, i, l)
		}
	}
}

// The hosts WordWrap the rendered body again; that pass must leave the
// renderer's rows alone.
func hostPasses(out string, width int) map[string]string {
	return map[string]string{"rendered": out, "rendered+WordWrap": WordWrap(out, width)}
}

func TestBlockquote_WrapsInsideBar(t *testing.T) {
	const width = 30
	out := RenderSlackMarkdownWith("> "+strings.Repeat("word ", 20), RenderSlackMarkdownOpts{Width: width})
	for name, pass := range hostPasses(out, width) {
		lines := strippedRows(pass)
		requireBarredRows(t, name, lines, 3)
		requireRowsWithin(t, name, lines, width)
	}
}

func TestBlockquote_ConsecutiveLinesShareBar(t *testing.T) {
	in := "> first\n&gt; second\n> \n> fourth\nplain after"
	lines := strippedRows(RenderSlackMarkdownWith(in, RenderSlackMarkdownOpts{Width: 40}))
	if len(lines) != 5 {
		t.Fatalf("expected 5 rows, got %d: %q", len(lines), lines)
	}
	requireBarredRows(t, "quote rows", lines[:4], 4)
	if strings.Contains(lines[4], quoteBar) || !strings.Contains(lines[4], "plain after") {
		t.Errorf("row 4 should be unquoted plain text, got %q", lines[4])
	}
	if !strings.Contains(lines[1], "second") || !strings.Contains(lines[3], "fourth") {
		t.Errorf("quote body lost text: %q", lines)
	}
}

func TestBlockquote_NoWidthLeavesLineIntact(t *testing.T) {
	out := RenderSlackMarkdownWith("> "+strings.Repeat("word ", 30), RenderSlackMarkdownOpts{})
	if lines := strippedRows(out); len(lines) != 1 || !strings.HasPrefix(lines[0], quoteBar) {
		t.Errorf("expected one barred row, got %q", lines)
	}
}

func TestBlockquote_BlockKitTextWrapsInsideBar(t *testing.T) {
	m := New(nil, "general")
	ctx := BlockkitContextFork(MessageItem{TS: "1.0"}, m.renderContext(), nil)
	out := ctx.RenderTextForWidth("&gt; "+strings.Repeat("word ", 20), nil, 30)
	requireBarredRows(t, "blockkit text", strippedRows(out), 3)
}

// The bar runs down the quote and the bordered lists that follow it as
// one quote, wrapped rows included, and stops before the plain text.
func TestBlockquote_BorderedRichTextListsWearTheBar(t *testing.T) {
	data, err := os.ReadFile("blockkit/testdata/quote_then_bordered_lists.json")
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		Blocks slack.Blocks `json:"blocks"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		t.Fatal(err)
	}
	md := blockkit.RichTextToDrawnMrkdwn(blockkit.Parse(payload.Blocks)[0].(blockkit.RichTextBlock))
	m := New(nil, "general")
	out := BlockkitContextFork(MessageItem{TS: "1.0"}, m.renderContext(), nil).RenderTextForWidth(md, nil, 60)
	rows := strippedRows(out)
	t.Logf("render at width 60:\n%s", strings.Join(rows, "\n"))
	gap := slices.IndexFunc(rows, func(r string) bool { return strings.TrimSpace(r) == "" })
	if gap < 0 {
		t.Fatalf("expected a blank row between the quote and the plain text: %q", rows)
	}
	requireBarredRows(t, "quote and its lists", rows[:gap], 14)
	requireRowsWithin(t, "quote and its lists", rows[:gap], 60)
	if !strings.Contains(rows[gap-1], "asked for the page.") {
		t.Errorf("the quote should end with the last list item, got %q", rows[gap-1])
	}
	if !strings.HasPrefix(rows[2], quoteBar+" • A reader") || !strings.HasPrefix(rows[3], quoteBar+"   ") {
		t.Errorf("a wrapped list item should hang under its marker inside the bar, got %q then %q", rows[2], rows[3])
	}
	for _, r := range rows[gap:] {
		if strings.Contains(r, quoteBar) {
			t.Errorf("row after the quote wears the bar: %q", r)
		}
	}
}

func searchHighlightSGRForTest(t *testing.T) (start, end string) {
	t.Helper()
	styles.Apply("dark", config.Theme{})
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
	start, end, ok := SearchHighlightSGR()
	if !ok {
		t.Fatal("SearchHighlightSGR returned !ok")
	}
	return start, end
}

// A 60-char URL inside a quote at Width 30 hard-breaks into rows of 28:
// "https://example.com/01234567" | "89abcdefghijklmnopqrstuvwxyz" | "ABCD".
const hardBrokenQuoteURL = "https://example.com/0123456789abcdefghijklmnopqrstuvwxyzABCD"

func TestBlockquote_TermSpanningHardBreakHighlightsEveryRow(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	term := "https://example.com/0123456789abc"
	out := RenderSlackMarkdownWith("&gt; "+hardBrokenQuoteURL, RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{term}})
	rows := strings.Split(out, "\n")
	requireBarredRows(t, "highlighted quote", strippedRows(out), 3)
	if !strings.Contains(rows[0], hlStart+"https://example.com/01234567") {
		t.Errorf("row 0 does not open the highlight at the term start: %q", rows[0])
	}
	_, tail, found := strings.Cut(rows[1], hlStart+"89abc"+hlEnd)
	if !found {
		t.Fatalf("row 1 does not re-open the highlight for the term's continuation: %q", rows[1])
	}
	beforeNextVisible, _, _ := strings.Cut(tail, "defg")
	quoteFg := fgANSIFor(blockquoteStyle().GetForeground())
	if strings.LastIndex(beforeNextVisible, quoteFg) < strings.LastIndex(beforeNextVisible, FgANSI()) {
		t.Errorf("row 1 does not return to the quote fg after the highlight close: %q", rows[1])
	}
}

// "https://example.com/1234567/" is exactly the 28-column inner width, so
// the term starts on the hard-break column.
func TestBlockquote_TermAtHardBreakColumnHighlights(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("&gt; https://example.com/1234567/deploy-x", RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{"deploy"}})
	if !strings.Contains(out, hlStart+"deploy"+hlEnd) {
		t.Errorf("term at the hard-break column not highlighted: %q", out)
	}
}

func TestBlockquote_SecondFragmentIsNotAWordStart(t *testing.T) {
	hlStart, _ := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("&gt; "+hardBrokenQuoteURL, RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{"89abc"}})
	if strings.Contains(out, hlStart) {
		t.Errorf("mid-word term highlighted at a hard-break row start: %q", out)
	}
}

func TestBlockquote_WordBoundaryWrapStillHighlights(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("> "+strings.Repeat("word ", 10)+"deploy done", RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{"deploy"}})
	if !strings.Contains(out, hlStart+"deploy"+hlEnd) {
		t.Errorf("term after a word-boundary wrap not highlighted: %q", out)
	}
}

func TestRenderSlackMarkdownWith_SearchTermsHighlightPlainLines(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("deploy went fine &amp; dandy", RenderSlackMarkdownOpts{SearchTerms: []string{"deploy", "&"}})
	if !strings.Contains(out, hlStart+"deploy"+hlEnd) {
		t.Errorf("plain line term not highlighted: %q", out)
	}
	if !strings.Contains(out, hlStart+"&"+hlEnd) {
		t.Errorf("entity-decoded text not highlighted (highlight must run after decode): %q", out)
	}
}

func TestRenderMessagePlain_HighlightsSearchTerms(t *testing.T) {
	hlStart, _ := searchHighlightSGRForTest(t)
	m := New(nil, "general")
	m.SetSearchTerms([]string{"deploy"})
	content := RenderMessage(MessageItem{TS: "1.0", UserName: "u", Text: "deploy went fine"}, 80, m.renderContext(), RenderOptions{}).Content
	if !strings.Contains(content, hlStart+"deploy") {
		t.Errorf("messages pane body lost search highlighting: %q", content)
	}
}

func TestBlockKitText_HighlightsSearchTerms(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	m := New(nil, "general")
	m.SetSearchTerms([]string{"deploy"})
	ctx := BlockkitContextFork(MessageItem{TS: "1.0"}, m.renderContext(), nil)
	if out := ctx.RenderTextForWidth("deploy went fine", nil, 30); !strings.Contains(out, hlStart+"deploy"+hlEnd) {
		t.Errorf("block kit text not highlighted: %q", out)
	}
}

func requireRowsWithin(t *testing.T, name string, rows []string, width int) {
	t.Helper()
	for i, r := range rows {
		if w := lipgloss.Width(r); w > width {
			t.Errorf("%s: row %d is %d wide, limit %d: %q", name, i, w, width, r)
		}
	}
}

func nonBlankRows(out string) []string {
	var rows []string
	for _, r := range strippedRows(out) {
		if strings.TrimSpace(r) != "" {
			rows = append(rows, r)
		}
	}
	return rows
}

func TestCodeBlock_WrapsInsideBox(t *testing.T) {
	const width = 30
	code := "func f() {\n    if a {\n        return 1234567890 1234567890 1234567890\n    }\n}"
	out := RenderSlackMarkdownWith("```\n"+code+"\n```", RenderSlackMarkdownOpts{Width: width})
	for name, pass := range hostPasses(out, width) {
		rows := nonBlankRows(pass)
		if len(rows) < 6 {
			t.Fatalf("%s: expected the long code line to split, got %d rows: %q", name, len(rows), rows)
		}
		requireRowsWithin(t, name, rows, width)
		boxWidth := lipgloss.Width(rows[0])
		for i, r := range rows {
			if lipgloss.Width(r) != boxWidth {
				t.Errorf("%s: row %d is %d wide, box is %d: %q", name, i, lipgloss.Width(r), boxWidth, r)
			}
		}
		code := codeRows(pass)
		if len(code) < 3 || code[1] != "    if a {" || !strings.HasPrefix(code[2], "        return") {
			t.Errorf("%s: code indentation lost: %q", name, code)
		}
	}
}

func TestCodeBlock_TabsCountAsFourCells(t *testing.T) {
	const width = 20
	out := RenderSlackMarkdownWith("```\nf()\n\t\t"+strings.Repeat("x", 30)+"\n```", RenderSlackMarkdownOpts{Width: width})
	rows := nonBlankRows(out)
	requireRowsWithin(t, "tabbed code", rows, width)
	requireCodeRows(t, "tabbed code", out, "f()", strings.Repeat(" ", 8)+strings.Repeat("x", 10), strings.Repeat("x", 18), strings.Repeat("x", 2))
}

func TestCodeBlock_NoWidthLeavesRowsIntact(t *testing.T) {
	out := RenderSlackMarkdownWith("```\n"+strings.Repeat("x", 80)+"\n```", RenderSlackMarkdownOpts{})
	requireCodeRows(t, "unbounded code", out, strings.Repeat("x", 80))
}

func requireHangingIndent(t *testing.T, name string, rows []string, marker, indent string, width int) {
	t.Helper()
	if len(rows) < 2 {
		t.Fatalf("%s: expected the item to wrap, got %q", name, rows)
	}
	requireRowsWithin(t, name, rows, width)
	if !strings.HasPrefix(rows[0], marker) {
		t.Errorf("%s: first row lost its marker: %q", name, rows[0])
	}
	for i, r := range rows[1:] {
		if !strings.HasPrefix(r, indent) || strings.HasPrefix(r, indent+" ") {
			t.Errorf("%s: continuation row %d lacks a %d-cell hanging indent: %q", name, i+1, len(indent), r)
		}
	}
}

func TestListItem_HangingIndent(t *testing.T) {
	const width = 30
	body := strings.Repeat("item ", 10)
	cases := map[string]struct{ marker, indent string }{
		"bullet":        {"• ", "  "},
		"numbered":      {"12. ", "    "},
		"nested bullet": {"  • ", "    "},
	}
	for name, tc := range cases {
		out := RenderSlackMarkdownWith(tc.marker+body, RenderSlackMarkdownOpts{Width: width})
		for pass, s := range hostPasses(out, width) {
			requireHangingIndent(t, name+"/"+pass, strippedRows(s), tc.marker, tc.indent, width)
		}
	}
}

func TestListItem_NoWidthLeavesLineIntact(t *testing.T) {
	out := RenderSlackMarkdownWith("• "+strings.Repeat("item ", 30), RenderSlackMarkdownOpts{})
	if rows := strippedRows(out); len(rows) != 1 {
		t.Errorf("expected one row, got %q", rows)
	}
}

// listToMrkdwn is the producer of the marker shape the renderer indents
// under; a nested rich_text list must land on the hanging-indent path.
func TestListItem_RichTextListWrapsUnderMarker(t *testing.T) {
	list := &slack.RichTextList{
		Type: slack.RTEList, Style: slack.RTEListOrdered, Indent: 1,
		Elements: []slack.RichTextElement{
			&slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
				&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: strings.Repeat("item ", 10)},
			}},
		},
	}
	md := blockkit.RichTextToDrawnMrkdwn(blockkit.RichTextBlock{Elements: []slack.RichTextElement{list}})
	m := New(nil, "general")
	out := BlockkitContextFork(MessageItem{TS: "1.0"}, m.renderContext(), nil).RenderTextForWidth(md, nil, 30)
	requireHangingIndent(t, "rich_text list", strippedRows(out), "  a. ", "     ", 30)
}

func TestWordWrap_KeepsFittingRowsVerbatim(t *testing.T) {
	in := "  two  spaces \n    indented"
	if got := WordWrap(in, 20); got != in {
		t.Errorf("WordWrap rewrote rows that already fit:\n got %q\nwant %q", got, in)
	}
}

func TestWordWrap_TabsCountAsPainted(t *testing.T) {
	const limit = 18
	for _, in := range []string{"aaaa\tbbbb\tcccc\tdd", "> a\tb\tc\tddddddd"} {
		out := lipgloss.NewStyle().Render(WordWrap(RenderSlackMarkdownWith(in, RenderSlackMarkdownOpts{Width: limit}), limit))
		requireRowsWithin(t, in, strippedRows(out), limit)
	}
}

func TestCodeBlock_RowsAreNotListItems(t *testing.T) {
	out := RenderSlackMarkdownWith("```\n• "+strings.Repeat("x", 40)+"\n```", RenderSlackMarkdownOpts{Width: 30})
	requireCodeRows(t, "continuation row", out, "•", strings.Repeat("x", 28), strings.Repeat("x", 12))
}

func TestCodeBlock_DecodesEntitiesBeforeWrapping(t *testing.T) {
	const width = 30
	out := RenderSlackMarkdownWith("```\n"+strings.Repeat("x", 27)+"&gt; b\n```", RenderSlackMarkdownOpts{Width: width})
	rows := nonBlankRows(out)
	code := codeRows(out)
	if len(code) != 2 || code[0]+" "+code[1] != strings.Repeat("x", 27)+"> b" {
		t.Fatalf("expected the entity to be decoded before the break, got %q", rows)
	}
	for _, r := range rows {
		if lipgloss.Width(r) != lipgloss.Width(rows[0]) {
			t.Errorf("box edge is ragged: %q", rows)
		}
	}
}

func TestListItem_HighlightsSearchTerms(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("• "+strings.Repeat("item ", 8)+"deploy done", RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{"deploy"}})
	if !strings.Contains(out, hlStart+"deploy"+hlEnd) {
		t.Errorf("list item term not highlighted: %q", out)
	}
}

func TestCodeBlock_RowsAreLiteral(t *testing.T) {
	code := "Init(ctx, *Config) error   Init(ctx, *Config) error\n_x_ ~y~ `z` :smile:"
	out := RenderSlackMarkdownWith("```\n"+code+"\n```", RenderSlackMarkdownOpts{Width: 60})
	plain := ansi.Strip(out)
	for _, want := range strings.Split(code, "\n") {
		if !strings.Contains(plain, want) {
			t.Errorf("code row lost its literal text %q:\n%s", want, plain)
		}
	}
}

func TestCodeBlock_RowsHighlightSearchTerms(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("```\nfunc deploy() {}\n```", RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{"deploy"}})
	if !strings.Contains(out, hlStart+"deploy"+hlEnd) {
		t.Errorf("code row term not highlighted: %q", out)
	}
}

func withDarkTheme(t *testing.T) {
	styles.Apply("dark", config.Theme{})
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
}

func sgrPrefix(t *testing.T, style lipgloss.Style) string {
	t.Helper()
	probe := style.Render("x")
	end := strings.IndexByte(probe, 'm')
	if !strings.HasPrefix(probe, "\x1b[") || end < 0 {
		t.Fatalf("style emitted no SGR: %q", probe)
	}
	return probe[:end+1]
}

func TestBlockquote_InlineFormattingMatchesPlainLine(t *testing.T) {
	withDarkTheme(t)
	opts := RenderSlackMarkdownOpts{UserNames: map[string]string{"U1": "alice"}}
	cases := []struct {
		name, in string
		style    lipgloss.Style
	}{
		{"bold", "say *loud* now", boldStyle()},
		{"italic", "say _soft_ now", italicStyle()},
		{"strike", "say ~gone~ now", strikethroughStyle()},
		{"code", "run `ls` now", codeStyle()},
		{"link", "see <https://example.com|docs> now", linkStyle()},
		{"mention", "hi <@U1> now", mentionStyle()},
	}
	for _, tc := range cases {
		plain := RenderSlackMarkdownWith(tc.in, opts)
		quote := RenderSlackMarkdownWith("> "+tc.in, opts)
		if want, got := quoteBar+" "+ansi.Strip(plain), ansi.Strip(quote); got != want {
			t.Errorf("%s: quote text %q, want %q", tc.name, got, want)
		}
		if sgr := sgrPrefix(t, tc.style); !strings.Contains(quote, sgr) {
			t.Errorf("%s: quote lacks the span's SGR %q:\n%q", tc.name, sgr, quote)
		}
	}
}

func TestBlockquote_EmojiShortcodeConverts(t *testing.T) {
	if got := ansi.Strip(RenderSlackMarkdown("> :smile: there", nil, nil)); strings.Contains(got, ":smile:") {
		t.Errorf("emoji shortcode left raw inside quote: %q", got)
	}
}

func TestBlockquote_EscapedMarkupStaysLiteral(t *testing.T) {
	opts := RenderSlackMarkdownOpts{UserNames: map[string]string{"U1": "alice"}}
	got := ansi.Strip(RenderSlackMarkdownWith("> &lt;@U1&gt; and &lt;https://x|y&gt;", opts))
	if want := quoteBar + " <@U1> and <https://x|y>"; got != want {
		t.Errorf("escaped markup inside quote: got %q, want %q", got, want)
	}
}

func TestBlockquote_StyledSpanSurvivesWrap(t *testing.T) {
	withDarkTheme(t)
	const width = 30
	in := "> " + strings.Repeat("word ", 8) + "*loud* " + strings.Repeat("word ", 8)
	out := RenderSlackMarkdownWith(in, RenderSlackMarkdownOpts{Width: width})
	bold := sgrPrefix(t, boldStyle())
	for name, pass := range map[string]string{"rendered": out, "rendered+WordWrap": WordWrap(out, width)} {
		rows := strings.Split(pass, "\n")
		requireBarredRows(t, name, strippedRows(pass), 3)
		if !slices.ContainsFunc(rows, func(row string) bool {
			return strings.Contains(row, bold) && strings.Contains(ansi.Strip(row), "loud")
		}) {
			t.Errorf("%s: no barred row carries the bold span:\n%q", name, rows)
		}
	}
}

func TestBlockquote_TailStaysMutedAfterSpan(t *testing.T) {
	withDarkTheme(t)
	muted, primary := fgANSIFor(blockquoteStyle().GetForeground()), FgANSI()
	if muted == primary || muted == "" {
		t.Fatalf("theme must distinguish muted %q from primary %q", muted, primary)
	}
	out := RenderSlackMarkdown("> before *loud* after", nil, nil)
	_, tail, _ := strings.Cut(out, "loud")
	tail, _, _ = strings.Cut(tail, "after")
	if !strings.Contains(tail, muted) || strings.LastIndex(tail, muted) < strings.LastIndex(tail, primary) {
		t.Errorf("quote text after a span is not muted; escapes before %q: %q", "after", tail)
	}
}

// A quote Slack sent escaped ("&gt; ") stays muted after an inline code
// span, as a "> " quote does after a bold one.
func TestBlockquote_EscapedQuoteTailStaysMutedAfterCodeSpan(t *testing.T) {
	withDarkTheme(t)
	muted, primary := fgANSIFor(blockquoteStyle().GetForeground()), FgANSI()
	if muted == primary || muted == "" {
		t.Fatalf("theme must distinguish muted %q from primary %q", muted, primary)
	}
	out := RenderSlackMarkdown("&gt; a `code` tail", nil, nil)
	if !strings.HasPrefix(ansi.Strip(out), quoteBar) {
		t.Fatalf("an escaped quote is not drawn as a quote: %q", ansi.Strip(out))
	}
	_, tail, ok := strings.Cut(out, "code")
	if !ok {
		t.Fatalf("no code span in %q", out)
	}
	tail, _, _ = strings.Cut(tail, "tail")
	if !strings.Contains(tail, muted) || strings.LastIndex(tail, muted) < strings.LastIndex(tail, primary) {
		t.Errorf("quote text after a code span is not muted; escapes before %q: %q", "tail", tail)
	}
}

func TestBlockquote_RichTextQuoteRendersInline(t *testing.T) {
	withDarkTheme(t)
	rt := blockkit.RichTextBlock{Elements: []slack.RichTextElement{
		&slack.RichTextQuote{Type: slack.RTEQuote, Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "say "},
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "loud", Style: &slack.RichTextSectionTextStyle{Bold: true}},
		}},
	}}
	m := New(nil, "general")
	r := blockkit.Render([]blockkit.Block{rt}, BlockkitContextFork(MessageItem{TS: "1.0"}, m.renderContext(), nil), 40)
	if len(r.Lines) != 1 {
		t.Fatalf("expected one row, got %q", r.Lines)
	}
	if got := ansi.Strip(r.Lines[0]); got != quoteBar+" say loud" {
		t.Errorf("rich_text quote text %q", got)
	}
	if bold := sgrPrefix(t, boldStyle()); !strings.Contains(r.Lines[0], bold) {
		t.Errorf("rich_text quote lacks bold SGR %q:\n%q", bold, r.Lines[0])
	}
}

func TestCommonMark_QuoteConvertsInline(t *testing.T) {
	names := map[string]string{"U1": "alice"}
	cases := map[string]string{
		"> *loud* <@U1> &amp; <https://example.com|docs>": "> **loud** @alice & [docs](https://example.com)",
		"> &lt;@U1&gt;": "> <@U1>",
		"&gt; run `ls`": "> run `ls`",
	}
	for in, want := range cases {
		if got := SlackMrkdwnToCommonMark(in, names, nil); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}

func richTextLiteralMessage() MessageItem {
	return MessageItem{TS: "1.0", Blocks: []blockkit.Block{blockkit.RichTextBlock{Elements: []slack.RichTextElement{
		&slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "ping <@U1> then "},
			&slack.RichTextSectionTextElement{Type: slack.RTSEText, Text: "a < b", Style: &slack.RichTextSectionTextStyle{Code: true}},
		}},
	}}}}
}

func TestRichTextLiteralMentionRendersAsText(t *testing.T) {
	msg := richTextLiteralMessage()
	opts := RenderSlackMarkdownOpts{UserNames: map[string]string{"U1": "alice"}, Width: 60}
	got := ansi.Strip(RenderSlackMarkdownWith(MessageTextSource(msg), opts))
	if !strings.Contains(got, "ping <@U1> then a < b") || strings.Contains(got, "alice") {
		t.Errorf("literal rich_text characters reinterpreted: %q", got)
	}
	if plain := renderedFor(t, msg, 80); !strings.Contains(plain, "ping <@U1> then a < b") {
		t.Errorf("messages pane reinterpreted literal rich_text characters:\n%s", plain)
	}
}

func TestSlackMrkdwnToCommonMark_DecodesEntitiesInsideCode(t *testing.T) {
	in := "`a &lt; b`\n```\nx &amp;&amp; y &gt; z\n```"
	want := "`a < b`\n```\nx && y > z\n```"
	if got := SlackMrkdwnToCommonMark(in, nil, nil); got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestCodeBlock_UnknownFirstLineStaysCode(t *testing.T) {
	for _, code := range []string{"ERROR\nboom", "notalanguage\nx", "make\nmake test", "text\nhello", "c\nd"} {
		out := RenderSlackMarkdownWith("```\n"+code+"\n```", RenderSlackMarkdownOpts{Width: 40})
		if plain := ansi.Strip(out); !strings.Contains(plain, strings.Split(code, "\n")[0]) {
			t.Errorf("first line of %q eaten as a language: %q", code, plain)
		}
	}
}

func TestCodeBlock_HighlightReopensOnWrappedRows(t *testing.T) {
	withDarkTheme(t)
	code := "s := \"" + strings.Repeat("a", 40) + "\""
	out := RenderSlackMarkdownWith("```<go>\n"+code+"\n```", RenderSlackMarkdownOpts{Width: 20})
	var rows []string
	for _, r := range strings.Split(out, "\n") {
		if strings.Contains(r, "aaaa") {
			rows = append(rows, r)
		}
	}
	if len(rows) < 2 {
		t.Fatalf("expected the string to wrap, got %q", rows)
	}
	i := strings.IndexByte(rows[1], 'a')
	if i < 0 || !strings.Contains(rows[1][:i], fgANSIFor(styles.Accent)) {
		t.Errorf("wrapped string row does not re-open the string color: %q", rows[1])
	}
}

func TestSlackMrkdwnToCommonMark_CarriesFenceLanguage(t *testing.T) {
	cases := map[string]string{
		"```<go>\nx := 1\n```":         "```go\nx := 1\n```",
		"```<plain_text>\nx := 1\n```": "```plain_text\nx := 1\n```",
		"```\nERROR\nboom```":          "```\nERROR\nboom\n```",
		"```\nmake\nmake test```":      "```\nmake\nmake test\n```",
		"```&lt;go&gt;\nx```":          "```\n<go>\nx\n```",
	}
	for in, want := range cases {
		if got := SlackMrkdwnToCommonMark(in, nil, nil); got != want {
			t.Errorf("%q: got %q, want %q", in, got, want)
		}
	}
}

// isCodeBlockRow reports whether a rendered row belongs to a code block:
// its first escape paints the code fill.
func isCodeBlockRow(row string) bool {
	m := sgrSeqRe.FindString(row)
	return m != "" && strings.Contains(m, bgSGRParams(bgANSIFor(styles.CodeBackground)))
}

// The non-blank rows of the code blocks in out, in order, with the
// padding removed and the code's own indentation kept: the top row's
// language label, when it has one, then the code.
func codeRows(out string) []string {
	var code []string
	for _, r := range strings.Split(out, "\n") {
		if !isCodeBlockRow(r) {
			continue
		}
		inner := strings.TrimRight(strings.TrimPrefix(ansi.Strip(r), " "), " ")
		if inner != "" {
			code = append(code, inner)
		}
	}
	return code
}

func requireCodeRows(t *testing.T, name, out string, want ...string) {
	t.Helper()
	if got := codeRows(out); !slices.Equal(got, want) {
		t.Errorf("%s: code rows %q, want %q", name, got, want)
	}
}

func TestCodeBlock_FilledWithLanguageLabel(t *testing.T) {
	withDarkTheme(t)
	const width = 30
	out := RenderSlackMarkdownWith("```<go>\nreturn 1\n```", RenderSlackMarkdownOpts{Width: width})
	rows := strippedRows(out)
	if len(rows) != 3 {
		t.Fatalf("want the label row, the code and a padding row; got %q", rows)
	}
	for i, want := range []string{" Go", " return 1", " "} {
		if !strings.HasPrefix(rows[i], want) {
			t.Errorf("row %d = %q, want prefix %q", i, rows[i], want)
		}
		if lipgloss.Width(rows[i]) != width {
			t.Errorf("row %d is %d wide, want the message width %d: %q", i, lipgloss.Width(rows[i]), width, rows[i])
		}
		if !isCodeBlockRow(strings.Split(out, "\n")[i]) {
			t.Errorf("row %d is not on the code fill: %q", i, rows[i])
		}
	}
	if strings.ContainsAny(out, "╭╰│") {
		t.Errorf("the block has a border: %q", out)
	}
	if strings.TrimSpace(rows[2]) != "" {
		t.Errorf("padding row is not blank: %q", rows[2])
	}
	before := sgrSeqRe.FindAllString(out[:strings.Index(out, "Go")], -1)
	if fg := strings.TrimSuffix(strings.TrimPrefix(fgANSIFor(styles.TextBody), "\x1b["), "m"); len(before) == 0 || !strings.Contains(before[len(before)-1], fg) {
		t.Errorf("label is not in the body text color: %q", out)
	}
	if !strings.Contains(out, fgANSIFor(styles.Primary)+"return") {
		t.Errorf("keyword not painted in the theme's Primary: %q", out)
	}
}

func TestPaintSpans_OneChangePerColorRun(t *testing.T) {
	withDarkTheme(t)
	got := paintSpans([]syntax.Span{{Text: "a", Color: styles.Primary}, {Text: "b", Color: styles.Primary}, {Text: "c", Color: styles.Accent}})
	if want := fgANSIFor(styles.Primary) + "ab" + fgANSIFor(styles.Accent) + "c"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}

func TestCodeBlock_UntaggedIsPaddedWithoutLabel(t *testing.T) {
	out := RenderSlackMarkdownWith("```\nERROR\n```", RenderSlackMarkdownOpts{Width: 30})
	rows := strippedRows(out)
	if len(rows) != 3 || strings.TrimSpace(rows[0]) != "" || !strings.HasPrefix(rows[1], " ERROR") || strings.TrimSpace(rows[2]) != "" {
		t.Fatalf("want a blank top row, the code, a blank padding row; got %q", rows)
	}
}

// T text row, . blank row, B a run of block rows: a block collapses to
// one letter, every blank or text row keeps its own so the gaps are
// counted.
func rowPattern(out string) string {
	var p []byte
	for _, r := range strings.Split(out, "\n") {
		kind := byte('T')
		switch {
		case isCodeBlockRow(r):
			kind = 'B'
		case strings.TrimSpace(ansi.Strip(r)) == "":
			kind = '.'
		}
		if len(p) == 0 || p[len(p)-1] != kind || kind != 'B' {
			p = append(p, kind)
		}
	}
	return string(p)
}

func TestCodeBlock_OneBlankRowFromNeighbours(t *testing.T) {
	cases := map[string]string{
		"text\n\n\n```\nx\n```\n\n\nmore": "T.B.T",
		"text\n```\nx\n```\nmore":         "T.B.T",
		"```\nx\n```\n\n```\ny\n```":      "B.B",
		"```\nx\n```\nafter":              "B.T",
		"before\n```\nx\n```":             "T.B",
	}
	for in, want := range cases {
		if got := rowPattern(RenderSlackMarkdownWith(in, RenderSlackMarkdownOpts{Width: 30})); got != want {
			t.Errorf("%q: rows %s, want %s", in, got, want)
		}
	}
}

// Slack numbers no lines, and neither does slk.
func TestCodeBlock_TaggedRowsAreNotNumbered(t *testing.T) {
	code := "a := 1\nb := \"" + strings.Repeat("x", 40) + "\"\nc := 3"
	out := RenderSlackMarkdownWith("```<go>\n"+code+"\n```", RenderSlackMarkdownOpts{Width: 30})
	requireCodeRows(t, "tagged code", out, "Go", "a := 1", "b :=", "\""+strings.Repeat("x", 27), strings.Repeat("x", 13)+"\"", "c := 3")
}

func TestCodeBlock_SearchTermsHighlightTheCodeOnce(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("```<go>\nx := 2\ny := 0\n```", RenderSlackMarkdownOpts{Width: 30, SearchTerms: []string{"2"}})
	if n := strings.Count(out, hlStart+"2"+hlEnd); n != 1 {
		t.Errorf("term highlighted %d times, want once: %q", n, out)
	}
}

func TestCodeBlock_TaggedUnknownLanguageRendersUntagged(t *testing.T) {
	out := RenderSlackMarkdownWith("```<plain_text>\nx := 1\n```", RenderSlackMarkdownOpts{Width: 30})
	if rows := codeRows(out); len(rows) != 1 || rows[0] != "x := 1" || strings.Contains(out, "plain_text") {
		t.Errorf("want the untagged block with the tag gone, got %q", rows)
	}
}

func TestCodeBlock_EmptyTaggedBlockKeepsItsLabel(t *testing.T) {
	out := RenderSlackMarkdownWith("```<go>\n\n```", RenderSlackMarkdownOpts{Width: 30})
	requireCodeRows(t, "empty tagged", out, "Go")
}

func TestCodeBlock_PreviewIsBareCodeRows(t *testing.T) {
	out := RenderSlackMarkdownWith("```<go>\nx := 1\n```", RenderSlackMarkdownOpts{Preview: true})
	plain := ansi.Strip(out)
	if strings.ContainsAny(plain, "╭╰│") || strings.Contains(plain, "Go") || strings.Contains(plain, "1  ") {
		t.Errorf("preview carries frame, label or gutter: %q", plain)
	}
	if !strings.Contains(plain, "x := 1") {
		t.Errorf("preview lost the code: %q", plain)
	}
}

func TestCodeBlock_SearchTermSpansTokenColors(t *testing.T) {
	hlStart, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("```<go>\nfunc main() {}\n```", RenderSlackMarkdownOpts{Width: 40, SearchTerms: []string{"func main"}})
	if a, b := strings.Index(out, hlStart+"func"), strings.Index(out, "main"+hlEnd); a < 0 || b < a {
		t.Errorf("term across a keyword/name boundary not highlighted as one run: %q", out)
	}
}

func TestCodeBlock_HighlightFollowsThemeAcrossRenders(t *testing.T) {
	styles.Apply("dark", config.Theme{})
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
	dark := RenderSlackMarkdownWith("```<go>\nfunc\n```", RenderSlackMarkdownOpts{Width: 30})
	styles.Apply("dracula", config.Theme{})
	dracula := RenderSlackMarkdownWith("```<go>\nfunc\n```", RenderSlackMarkdownOpts{Width: 30})
	if dark == dracula || !strings.Contains(dracula, fgANSIFor(styles.Primary)+"func") {
		t.Errorf("second render of the same block kept the old theme's colors: %q", dracula)
	}
}

func TestReopenSGRAcrossRows_ClosersRetireOpensAndAreNotCarried(t *testing.T) {
	const fg, bg, bold = "\x1b[38;2;1;2;3m", "\x1b[48;5;7m", "\x1b[1m"
	cases := []struct {
		name string
		rows []string
		want string
	}{
		{"kitty placeholder closes its fg", []string{"a " + fg + "\U0010EEEE\x1b[39m b", "next"}, "next"},
		{"bg closer", []string{bg + "x\x1b[49m", "next"}, "next"},
		{"bold off keeps the open fg", []string{bold + "b " + fg + "red\x1b[22m", "next"}, fg + "next"},
		{"reset clears everything", []string{bold + fg + "x\x1b[m", "next"}, "next"},
		{"open fg carries", []string{fg + "x", "next"}, fg + "next"},
	}
	for _, c := range cases {
		if got := ReopenSGRAcrossRows(c.rows)[1]; got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestCodeBlock_SearchHighlightKeepsTheSurfaceBehindTheRestOfTheRow(t *testing.T) {
	_, hlEnd := searchHighlightSGRForTest(t)
	out := RenderSlackMarkdownWith("```\nfunc deploy() {}\n```", RenderSlackMarkdownOpts{Width: 40, SearchTerms: []string{"deploy"}})
	rest := out[strings.Index(out, "deploy")+len("deploy"):]
	rest = rest[strings.Index(rest, hlEnd)+len(hlEnd):]
	var reapplied []string
	for m := sgrSeqRe.FindStringIndex(rest); m != nil && m[0] == 0; m = sgrSeqRe.FindStringIndex(rest) {
		reapplied = append(reapplied, rest[:m[1]])
		rest = rest[m[1]:]
	}
	if !slices.Contains(reapplied, bgANSIFor(styles.CodeBackground)) {
		t.Errorf("box background not restored after the highlight's reset; re-applied %q", reapplied)
	}
}

// Below its padding there is nothing to wrap to; the block keeps its
// natural width rather than letting lipgloss shred it into one-cell rows.
func TestCodeBlock_TooNarrowForTheFrameKeepsRowsWhole(t *testing.T) {
	for _, width := range []int{1, 2} {
		requireCodeRows(t, fmt.Sprint("width ", width), RenderSlackMarkdownWith("```<go>\nreturn 1\n```", RenderSlackMarkdownOpts{Width: width}), "Go", "return 1")
	}
}

func TestCodeBlock_TypedEntityTagStaysLiteral(t *testing.T) {
	out := RenderSlackMarkdownWith("```&lt;go&gt;\nx := 1\n```", RenderSlackMarkdownOpts{Width: 30})
	requireCodeRows(t, "escaped tag", out, "<go>", "x := 1")
}

// SlackMrkdwnToCommonMarkWithUserGroups (upstream) spells the held-block
// placeholder by hand; this pins the fork's helper to that spelling.
func TestCodeBlockMarker_MatchesTheCommonMarkPlaceholder(t *testing.T) {
	if got := codeBlockMarker(7); got != fmt.Sprintf("\x00CB%d\x00", 7) {
		t.Errorf("marker %q diverged from the CommonMark placeholder format", got)
	}
	if !isCodeBlockMarker(fmt.Sprintf("\x00CB%d\x00", 12)) {
		t.Error("CommonMark-shaped placeholder not recognised as a marker")
	}
}

// The messages pane draws Slack's nested lists the way Slack does: the
// numbering runs on across the bullets under each item, the bullets are
// ◦ and start where their item's text starts, and a wrapped bullet hangs
// under its own text.
func TestNestedRichTextListsRenderLikeSlack(t *testing.T) {
	data, err := os.ReadFile("blockkit/testdata/ordered_list_with_nested_bullets.json")
	if err != nil {
		t.Fatal(err)
	}
	var payload struct {
		Blocks slack.Blocks `json:"blocks"`
	}
	if err := json.Unmarshal(data, &payload); err != nil {
		t.Fatal(err)
	}
	msg := MessageItem{TS: "1.0", UserName: "bot", Blocks: blockkit.Parse(payload.Blocks)}
	rows := strings.Split(renderedFor(t, msg, 64+GutterCols), "\n")
	start := slices.IndexFunc(rows, func(r string) bool { return strings.Contains(r, "Build order") })
	if start < 0 {
		t.Fatalf("no build order row:\n%s", strings.Join(rows, "\n"))
	}
	left := strings.Index(rows[start], "Build order")
	var got []string
	for _, r := range rows[start+1:] {
		row := strings.TrimRight(r[left:], " ")
		if row == "" {
			break
		}
		got = append(got, row)
	}
	want := []string{
		"1. Beds and soil, as one trip to the yard plus a second trip",
		"   for compost.",
		"   ◦ Check 1: the beds stand level.",
		"   ◦ Check 2: the soil fills every bed to the top edge, and",
		"     nothing spills onto the gravel path between them.",
		"   ◦ Check 3: water drains in a minute.",
		"2. Seedlings that wilted go back on the windowsill, so they",
		"   recover instead of compost_bin taking them.",
		"   ◦ Check 1: the seedlings stand up.",
		"   ◦ Check 2: the leaves turn green again.",
		"3. A fence, so rabbits and deer stay out. Only if you want",
		"   it.",
	}
	if !slices.Equal(got, want) {
		t.Errorf("build order list in the messages pane:\n got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// A message with no blocks is its text: a number typed there is drawn as
// typed, and nothing counts the lines again.
func TestTextOnlyMessageKeepsItsNumbers(t *testing.T) {
	msg := MessageItem{TS: "1.0", UserName: "tomas", Text: "1. Pier 9\n1. Dockside\n7. Harbor Loop"}
	rows := renderedFor(t, msg, 64+GutterCols)
	at := 0
	for _, want := range []string{"1. Pier 9", "1. Dockside", "7. Harbor Loop"} {
		i := strings.Index(rows[at:], want)
		if i < 0 {
			t.Fatalf("no %q after the rows before it:\n%s", want, rows)
		}
		at += i + len(want)
	}
}

// Slack sends a struck-through sentence with inline code in it as one
// text element per style run, each with strike set. Shape as seen
// 2026-10 in a bot's corrected reply.
func TestStruckSentenceWithInlineCodeRendersLikeSlack(t *testing.T) {
	var blocks slack.Blocks
	if err := json.Unmarshal([]byte(`[{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
		{"type":"text","text":"I didn't parse \"mdst\". I'll keep ","style":{"strike":true}},
		{"type":"text","text":"tool_result_anomalies","style":{"strike":true,"code":true}},
		{"type":"text","text":" and its key as they are unless you say otherwise.","style":{"strike":true}},
		{"type":"text","text":" Noted on 2."}
	]}]}]`), &blocks); err != nil {
		t.Fatal(err)
	}
	m := New([]MessageItem{{TS: "1.0", UserName: "bot", Blocks: blockkit.Parse(blocks)}}, "general")
	m.buildCache(50+GutterCols, false)
	i := slices.IndexFunc(m.list.Entries(), func(e entrylist.Entry) bool { return e.Ref == 0 })
	var drawn, struck []string
	for _, row := range m.list.Entries()[i].Lines[1:] {
		drawn = append(drawn, strings.TrimRight(strings.TrimPrefix(ansi.Strip(row), "▌"+strings.Repeat(" ", GutterCols)), " "))
		struck = append(struck, struckText(row))
	}
	wantDrawn := []string{
		`I didn't parse "mdst". I'll keep`,
		"tool_result_anomalies and its key as they are",
		"unless you say otherwise. Noted on 2.",
	}
	wantStruck := []string{
		`I didn't parse "mdst". I'll keep`,
		"tool_result_anomalies and its key as they are",
		"unless you say otherwise.",
	}
	if !slices.Equal(drawn, wantDrawn) || !slices.Equal(struck, wantStruck) {
		t.Errorf("struck sentence in the messages pane:\n got rows:\n%s\n struck:\n%s\nwant rows:\n%s\n struck:\n%s",
			strings.Join(drawn, "\n"), strings.Join(struck, "\n"), strings.Join(wantDrawn, "\n"), strings.Join(wantStruck, "\n"))
	}
}

// struckText returns the characters s draws with strikethrough on.
func struckText(s string) string {
	return sgrAttrText(s, "9", "29")
}

// sgrAttrText returns the characters s draws with the SGR attribute that
// on turns on and off (or a reset) turns off.
func sgrAttrText(s, on, off string) string {
	var b strings.Builder
	set := false
	rest := s
	for rest != "" {
		loc := sgrSeqRe.FindStringIndex(rest)
		if loc == nil {
			loc = []int{len(rest), len(rest)}
		}
		if set {
			b.WriteString(ansi.Strip(rest[:loc[0]]))
		}
		if loc[0] == len(rest) {
			break
		}
		params := strings.Split(rest[loc[0]+2:loc[1]-1], ";")
		for i := 0; i < len(params); i++ {
			switch params[i] {
			case "", "0", off:
				set = false
			case on:
				set = true
			case "38", "48", "58":
				if i+1 < len(params) && params[i+1] == "2" {
					i += 4
				} else {
					i += 2
				}
			}
		}
		rest = rest[loc[1]:]
	}
	return b.String()
}

// Slack keeps a bold, italic or struck sentence styled on every row it
// wraps onto, in the body and in a list item.
func TestWrappedStyledSentenceKeepsItsStyleOnEveryRow(t *testing.T) {
	cases := []struct{ name, text, on, off string }{
		{"bold", "*%s*", "1", "22"},
		{"italic", "_%s_", "3", "23"},
		{"strike", "~%s~", "9", "29"},
		{"bold list item", "• *%s*", "1", "22"},
	}
	const sentence = "This sentence is long enough that it has to wrap onto a second row"
	for _, c := range cases {
		m := New([]MessageItem{{TS: "1.0", UserName: "bot", Text: fmt.Sprintf(c.text, sentence)}}, "general")
		m.buildCache(50, false)
		i := slices.IndexFunc(m.list.Entries(), func(e entrylist.Entry) bool { return e.Ref == 0 })
		var drawn, styled []string
		for _, row := range m.list.Entries()[i].Lines[1:] {
			drawn = append(drawn, strings.Trim(ansi.Strip(row), "▌• "))
			styled = append(styled, sgrAttrText(row, c.on, c.off))
		}
		if len(drawn) < 2 || !slices.Equal(drawn, styled) {
			t.Errorf("%s: rows drawn:\n%s\nstyled:\n%s", c.name, strings.Join(drawn, "\n"), strings.Join(styled, "\n"))
		}
	}
}

// Slack sends a struck-through phrase with a link in it as struck text,
// a struck link and struck text. Shape as seen 2026-10 in a bot's
// corrected reply.
func TestStruckPhraseWithLinkRendersLikeSlack(t *testing.T) {
	var blocks slack.Blocks
	if err := json.Unmarshal([]byte(`[{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[
		{"type":"text","text":"Sounds good. "},
		{"type":"text","text":"Plan and apply for ","style":{"strike":true}},
		{"type":"link","url":"https://git.example.com/org/repo/pulls/3478","text":"#3478","style":{"strike":true},"unsafe":true},
		{"type":"text","text":" are running now","style":{"strike":true}},
		{"type":"text","text":", and the merge waits for your read-back."},
		{"type":"text","text":"\n\n"},
		{"type":"text","text":"[Edit: only a fresh plan ran.]"}
	]}]}]`), &blocks); err != nil {
		t.Fatal(err)
	}
	m := New([]MessageItem{{TS: "1.0", UserName: "bot", Blocks: blockkit.Parse(blocks)}}, "general")
	m.buildCache(50+GutterCols, false)
	i := slices.IndexFunc(m.list.Entries(), func(e entrylist.Entry) bool { return e.Ref == 0 })
	var drawn, struck []string
	linked := false
	for _, row := range m.list.Entries()[i].Lines[1:] {
		drawn = append(drawn, strings.TrimRight(strings.TrimPrefix(ansi.Strip(row), "▌"+strings.Repeat(" ", GutterCols)), " "))
		struck = append(struck, struckText(row))
		linked = linked || strings.Contains(row, "\x1b]8;;https://git.example.com/org/repo/pulls/3478")
	}
	wantDrawn := []string{
		"Sounds good. Plan and apply for #3478 are",
		"running now, and the merge waits for your",
		"read-back.",
		"",
		"[Edit: only a fresh plan ran.]",
	}
	wantStruck := []string{
		"Plan and apply for #3478 are",
		"running now",
		"",
		"",
		"",
	}
	if !slices.Equal(drawn, wantDrawn) || !slices.Equal(struck, wantStruck) || !linked {
		t.Errorf("struck phrase with a link in the messages pane (link kept: %v):\n got rows:\n%s\n struck:\n%s\nwant rows:\n%s\n struck:\n%s",
			linked, strings.Join(drawn, "\n"), strings.Join(struck, "\n"), strings.Join(wantDrawn, "\n"), strings.Join(wantStruck, "\n"))
	}
}

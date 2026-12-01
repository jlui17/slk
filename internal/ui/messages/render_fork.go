package messages

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"sync"

	"charm.land/lipgloss/v2"
	"github.com/alecthomas/chroma/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/ui/styles"
	"github.com/gammons/slk/internal/ui/syntax"
)

// A lettered or roman marker ("a. ", "iv. ") only marks a nested item,
// so it needs an indent; at the left edge it would catch prose ("etc. ").
var listItemRe = regexp.MustCompile(`^ *([•◦▪] |\d+\. )|^ +[a-z]+\. `)

type searchHighlighter struct {
	terms      []string
	start, end string
}

func newSearchHighlighter(terms []string) searchHighlighter {
	if len(terms) == 0 {
		return searchHighlighter{}
	}
	start, end, ok := SearchHighlightSGR()
	if !ok {
		return searchHighlighter{}
	}
	return searchHighlighter{terms: terms, start: start, end: end}
}

func (h searchHighlighter) highlight(s string) string {
	return HighlightSearchTerms(s, h.terms, h.start, h.end)
}

func stripQuotePrefix(line string) (string, bool) {
	body := strings.TrimPrefix(line, "&gt; ")
	body = strings.TrimPrefix(body, "> ")
	return body, body != line
}

// stripQuotePrefixes strips every quote marker from the front of line
// and reports how many there were: a nested quote draws a bar per level.
func stripQuotePrefixes(line string) (body string, level int) {
	for {
		rest, ok := stripQuotePrefix(line)
		if !ok {
			return line, level
		}
		line, level = rest, level+1
	}
}

// Decode entities only after the markup regexes have consumed real <...>
// tokens, so escaped user input (a literal "<@U1>") never becomes a mention.
func renderInlineLine(text string, opts RenderSlackMarkdownOpts, hl searchHighlighter) string {
	return hl.highlight(slackEntityDecoder.Replace(renderInlineFormattingWith(text, opts)))
}

// A list item in a quote hangs its wrapped rows under its marker, inside
// the bar.
func renderQuoteLine(body string, level int, opts RenderSlackMarkdownOpts, hl searchHighlighter) string {
	frame := blockquoteStyle().GetHorizontalFrameSize()
	insideBar := opts
	insideBar.Width -= level * frame
	line, isItem := renderListItem(body, insideBar, hl)
	if !isItem {
		line = renderInlineLine(body, opts, hl)
	}
	for l := level; l > 0; l-- {
		line = renderBlockquote(line, opts.Width-(l-1)*frame)
	}
	return line
}

func renderBlockquote(body string, width int) string {
	style := blockquoteStyle()
	body = ReapplyBgAfterResets(body, fgANSIFor(style.GetForeground()))
	return style.Render(WordWrap(body, width-style.GetHorizontalFrameSize()))
}

type heldCodeBlocks []string

const codeBlockMarkerPrefix = "\x00CB"

func codeBlockMarker(i int) string {
	return fmt.Sprintf("%s%d\x00", codeBlockMarkerPrefix, i)
}

func isCodeBlockMarker(line string) bool {
	return strings.HasPrefix(line, codeBlockMarkerPrefix) && strings.HasSuffix(line, "\x00")
}

func (h *heldCodeBlocks) hold(rendered string) string {
	*h = append(*h, rendered)
	return codeBlockMarker(len(*h) - 1)
}

// Markers sit in block order, so a copy label's row is counted front to
// back: the rows of the result once the caller has wrapped it to opts.Width.
func (h heldCodeBlocks) restore(s string, opts RenderSlackMarkdownOpts) string {
	var out strings.Builder
	row := 0
	for i, block := range h {
		before, after, found := strings.Cut(s, codeBlockMarker(i))
		if !found {
			continue
		}
		out.WriteString(before)
		out.WriteString(block)
		if wearsCopyLabel(opts) {
			row += strings.Count(WordWrap(before, opts.Width), "\n")
			top, _, _ := strings.Cut(block, "\n")
			if start, end, ok := copyLabelCols(lipgloss.Width(top)); ok {
				*opts.CodeBlockCopyLabels = append(*opts.CodeBlockCopyLabels, CodeBlockCopyLabel{Block: i, Row: row, ColStart: start, ColEnd: end})
			}
			row += strings.Count(block, "\n")
		}
		s = after
	}
	out.WriteString(s)
	return out.String()
}

// A held block sits exactly one blank row from whatever surrounds it,
// whatever spacing the author or the block-to-mrkdwn join produced.
func (h heldCodeBlocks) tighten(text string) string {
	if len(h) == 0 {
		return text
	}
	var out []string
	afterBlock := false
	for _, line := range strings.Split(text, "\n") {
		switch {
		case isCodeBlockMarker(line):
			for len(out) > 0 && strings.TrimSpace(out[len(out)-1]) == "" {
				out = out[:len(out)-1]
			}
			if len(out) > 0 {
				out = append(out, "")
			}
			out = append(out, line)
			afterBlock = true
			continue
		case afterBlock && strings.TrimSpace(line) == "":
			continue
		case afterBlock:
			out = append(out, "")
		}
		out = append(out, line)
		afterBlock = false
	}
	return strings.Join(out, "\n")
}

// renderCodeBlock draws a fenced block as a filled rectangle the text
// width wide, with no border and no line numbers: a top row with the
// language on the left and the copy label on the right, the code in
// the Code role, then a padding row.
func renderCodeBlock(inner string, opts RenderSlackMarkdownOpts, hl searchHighlighter) string {
	language, code := splitFenceLanguage(inner)
	code = expandTabs(slackEntityDecoder.Replace(code))
	if opts.Preview {
		return codeBlockStyle().Render(hl.highlight(code))
	}
	style := codeBlockStyle()
	blockWidth := codeBlockWidth(code, opts)
	label := "" // the language as the highlighter names it; none without a lexer
	if lexer := syntax.Lexer(language); lexer != nil {
		code = highlightCode(code, lexer)
		label = lexer.Config().Name
	}
	limit := blockWidth - style.GetHorizontalFrameSize()
	var rows []string
	for _, line := range strings.Split(code, "\n") {
		rows = append(rows, wrapCodeLine(line, limit)...)
	}
	rowWidth := limit
	if limit > 0 {
		style = style.Width(blockWidth)
	} else {
		// No width to wrap to: the block is as wide as its widest row.
		rowWidth = ansi.StringWidth(label)
		for _, row := range rows {
			rowWidth = max(rowWidth, ansi.StringWidth(row))
		}
	}
	surface := bgANSIFor(styles.CodeBackground)
	for i, row := range ReopenSGRAcrossRows(rows) {
		rows[i] = ReapplyBgAfterResets(hl.highlight(row), surface)
	}
	body := codeBlockTop(label, rowWidth, wearsCopyLabel(opts)) + "\n" + strings.Join(rows, "\n") + "\n"
	return style.Render(body)
}

var paintedCode = struct {
	sync.Mutex
	version int64
	byKey   map[string]string
}{byKey: map[string]string{}}

// Tokenising costs milliseconds per tagged block and the messages pane
// re-renders every message on each cache rebuild, so painted text is kept
// per lexer, code, and theme version.
func highlightCode(code string, lexer chroma.Lexer) string {
	key := lexer.Config().Name + "\x00" + code
	paintedCode.Lock()
	defer paintedCode.Unlock()
	if paintedCode.version != styles.Version() || len(paintedCode.byKey) > 512 {
		paintedCode.byKey = map[string]string{}
		paintedCode.version = styles.Version()
	}
	if painted, ok := paintedCode.byKey[key]; ok {
		return painted
	}
	painted := paintSpans(syntax.Highlight(code, lexer))
	paintedCode.byKey[key] = painted
	return painted
}

// One foreground change per color run and no resets, so the box's
// background and lipgloss's row framing stay in force.
func paintSpans(spans []syntax.Span) string {
	var b strings.Builder
	current := ""
	for _, s := range spans {
		if fg := fgANSIFor(s.Color); fg != current {
			b.WriteString(fg)
			current = fg
		}
		b.WriteString(s.Text)
	}
	return b.String()
}

var fenceTagRe = regexp.MustCompile(`^<([^<>\s]+)>\n?`)

// Slack escapes < in delivered code, so before entity decoding a raw <lang>
// after the fence can only be the tag blockkit put there.
func splitFenceLanguage(inner string) (language, code string) {
	m := fenceTagRe.FindStringSubmatch(inner)
	if m == nil {
		return "", inner
	}
	return m[1], strings.TrimLeft(inner[len(m[0]):], "\n")
}

func commonMarkCodeFence(inner string) string {
	language, code := splitFenceLanguage(inner)
	return "```" + language + "\n" + slackEntityDecoder.Replace(code) + "\n```"
}

var sgrSeqRe = regexp.MustCompile("\x1b\\[[0-9;]*m")

// lipgloss closes every row, and wrapping splits styled runs across rows:
// ReopenSGRAcrossRows re-opens at each later row's start whatever SGR the
// row before left open.
// A sequence seen again moves to the end, so the list stays bounded and
// the latest foreground wins; a closer (39, 49, 22...) is not carried and
// retires the opens it cancels.
func ReopenSGRAcrossRows(rows []string) []string {
	var open []string
	for i, row := range rows {
		if len(open) > 0 {
			rows[i] = strings.Join(open, "") + row
		}
		for _, seq := range sgrSeqRe.FindAllString(row, -1) {
			params := seq[2 : len(seq)-1]
			switch closes := sgrClosers[params]; {
			case params == "" || params == "0":
				open = open[:0]
			case closes != "":
				open = slices.DeleteFunc(open, func(s string) bool { return strings.Contains(sgrSets(s), closes) })
			default:
				open = append(slices.DeleteFunc(open, func(s string) bool { return s == seq }), seq)
			}
		}
	}
	return rows
}

var sgrClosers = map[string]string{"39": "f", "49": "b", "22": "B", "23": "i", "24": "u", "27": "r", "29": "s"}

// sgrSets names the attributes an SGR sequence sets, one letter each:
// f foreground, b background, B bold/faint, i italic, u underline,
// r reverse, s strike.
func sgrSets(seq string) string {
	var kinds strings.Builder
	params := strings.Split(seq[2:len(seq)-1], ";")
	for i := 0; i < len(params); i++ {
		switch p := params[i]; {
		case p == "38" || p == "48":
			if p == "38" {
				kinds.WriteByte('f')
			} else {
				kinds.WriteByte('b')
			}
			if i+1 < len(params) && params[i+1] == "2" {
				i += 4
			} else {
				i += 2
			}
		case p >= "30" && p <= "37" || p >= "90" && p <= "97":
			kinds.WriteByte('f')
		case p >= "40" && p <= "47" || p >= "100" && p <= "107":
			kinds.WriteByte('b')
		case p == "1" || p == "2":
			kinds.WriteByte('B')
		case p == "3":
			kinds.WriteByte('i')
		case p == "4":
			kinds.WriteByte('u')
		case p == "7":
			kinds.WriteByte('r')
		case p == "9":
			kinds.WriteByte('s')
		}
	}
	return kinds.String()
}

func renderListItem(line string, opts RenderSlackMarkdownOpts, hl searchHighlighter) (string, bool) {
	head := listItemRe.FindString(line)
	if head == "" {
		return "", false
	}
	body := renderInlineLine(line[len(head):], opts, hl)
	w := lipgloss.Width(head)
	body = WordWrap(body, opts.Width-w)
	return head + strings.ReplaceAll(body, "\n", "\n"+strings.Repeat(" ", w)), true
}

// wrapStyledLine is wrapLine for a line that may carry SGR: a styled run
// the wrap splits stays styled on the rows it continues onto.
func wrapStyledLine(buf *strings.Builder, line string, limit int) {
	if writeIfFits(buf, line, limit) {
		return
	}
	if !strings.Contains(line, "\x1b[") {
		wrapLine(buf, line, limit)
		return
	}
	var rows strings.Builder
	wrapLine(&rows, line, limit)
	buf.WriteString(strings.Join(ReopenSGRAcrossRows(strings.Split(rows.String(), "\n")), "\n"))
}

func writeIfFits(buf *strings.Builder, line string, limit int) bool {
	line = expandTabs(line)
	if lipgloss.Width(line) > limit {
		return false
	}
	buf.WriteString(line)
	return true
}

// lipgloss paints a tab as four cells but lipgloss.Width counts it as zero.
func expandTabs(s string) string {
	return strings.ReplaceAll(s, "\t", "    ")
}

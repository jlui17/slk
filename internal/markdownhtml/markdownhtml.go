// Package markdownhtml renders untrusted Markdown as HTML for the page:
// CommonMark with GitHub's tables, strikethrough, task lists and bare
// links, parsed by goldmark and written by this package's own node
// renderer, so every element and attribute in the output is one this
// file writes. Code blocks are highlighted by chroma into a few fixed
// classes; the page's stylesheet colours them.
//
// The text is untrusted (model output that may quote other people), so:
// raw HTML in it is shown as text; a link's address must be http:,
// https: or mailto: with no control or bidi characters, else the link is
// text; nothing from the text becomes an id, a name, a class or a style;
// images are never loaded (their alt text and address are shown); and
// depth, table size and highlighting are capped.
package markdownhtml

import (
	"bytes"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	east "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/renderer"
	ghtml "github.com/yuin/goldmark/renderer/html"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

const (
	// MaxInput is the most of a text rendered; the rest is cut, and a
	// line says so.
	MaxInput = 1 << 20
	// maxDepth is how deep quotes and lists nest as elements; deeper ones
	// render their content at this depth.
	maxDepth = 12
	// maxMarkers is how many quote or list markers a line may open; the
	// rest of the line is text. It bounds the parser's own nesting.
	maxMarkers = 64
	// maxCells is how many table cells a text may hold in all. The parser
	// fills a short row out to its table's width, so a wide head over
	// many short lines costs far more than its bytes: past the budget, a
	// table ends, and its further lines are text.
	maxCells = 20000
	// longCell is how many characters a table cell may show and still be
	// short. A short cell keeps to one line; a longer one is marked
	// md-long, and the page wraps it between words.
	longCell = 30
	// maxLinkBytes is how much of the output link addresses may take, so
	// one long address used many times cannot make the page huge; links
	// past it render as their text.
	maxLinkBytes = 256 << 10
)

var md = goldmark.New(
	goldmark.WithExtensions(extension.Table, extension.Strikethrough, extension.TaskList, extension.Linkify),
	goldmark.WithRenderer(renderer.NewRenderer(renderer.WithNodeRenderers(util.Prioritized(nodeRenderer{}, 100)))),
)

// Render is src as HTML.
func Render(src string) string {
	html, _ := RenderInTime(src)
	return html
}

// RenderInTime is src as HTML, and whether the highlighting had its
// time. With true the HTML is what src alone gives; false says
// maxHighlightTime ran out, so the same text may render with more of its
// code highlighted another time.
func RenderInTime(src string) (html string, inTime bool) {
	return renderSince(src, time.Now())
}

// renderSince is a render that began at started.
func renderSince(src string, started time.Time) (html string, inTime bool) {
	cut := false
	if len(src) > MaxInput {
		src = src[:MaxInput]
		for !utf8.ValidString(src[len(src)-utf8.UTFMax:]) && len(src) > 0 {
			src = src[:len(src)-1]
		}
		cut = true
	}
	src = strings.ToValidUTF8(src, "�")
	src = prepare(src)
	r := &walk{started: started}
	doc := md.Parser().Parse(text.NewReader([]byte(src)))
	var b bytes.Buffer
	r.render(&b, []byte(src), doc)
	if cut {
		b.WriteString(`<p class="md-cut">The rest of this text, past 1 MB, is not shown.</p>`)
	}
	return b.String(), !r.late
}

// nodeRenderer only registers the kinds walk draws; the parse and the
// walk are goldmark's, the writing is walk's.
type nodeRenderer struct{}

func (nodeRenderer) RegisterFuncs(reg renderer.NodeRendererFuncRegisterer) {}

// htmlText is goldmark's own text writer: it resolves backslash escapes
// and entities, then escapes the result for HTML.
var htmlText = ghtml.DefaultWriter

// walk renders one document, keeping the depth and the budgets.
type walk struct {
	started     time.Time
	late        bool // the highlighting ran out of time (outOfTime)
	depth       int
	links       []bool // the open links, outermost first: drawn as a link?
	linkBytes   int
	highlighted int
	cell        int // where the open table cell's content starts in the output
	copyButtons int
}

func (r *walk) render(w *bytes.Buffer, src []byte, doc ast.Node) {
	bw := bufWriter{w}
	_ = ast.Walk(doc, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		return r.node(bw, src, n, entering), nil
	})
}

// bufWriter is a bytes.Buffer as goldmark's text writer takes it.
type bufWriter struct{ *bytes.Buffer }

func (bufWriter) Buffered() int { return 0 }
func (bufWriter) Flush() error  { return nil }

// tag opens or closes the element name.
func (w bufWriter) tag(entering bool, name string) {
	if entering {
		w.WriteString("<" + name + ">")
	} else {
		w.WriteString("</" + name + ">")
	}
}

func (r *walk) node(w bufWriter, src []byte, n ast.Node, entering bool) ast.WalkStatus {
	switch n := n.(type) {
	case *ast.Document:
	case *ast.Paragraph:
		if inTightItem(n) {
			if !entering && n.NextSibling() != nil {
				w.WriteString("\n")
			}
			return ast.WalkContinue
		}
		// A list item's own paragraph carries md-item-p, which
		// session-markdown.css spaces what follows by (docs/fork.md,
		// "Sibling rules name the elements they follow").
		if _, ok := n.Parent().(*ast.ListItem); ok && entering {
			w.WriteString(`<p class="md-item-p">`)
			return ast.WalkContinue
		}
		w.tag(entering, "p")
	case *ast.TextBlock:
		if !entering && n.NextSibling() != nil {
			w.WriteString("\n")
		}
	case *ast.Heading:
		w.tag(entering, "h"+string(rune('0'+n.Level)))
	case *ast.ThematicBreak:
		if entering {
			w.WriteString("<hr>")
		}
	case *ast.Blockquote:
		r.nest(w, entering, "<blockquote>", "</blockquote>")
	case *ast.List:
		open, close := "<ul>", "</ul>"
		if n.IsOrdered() {
			open, close = "<ol>", "</ol>"
			if n.Start != 1 {
				open = `<ol start="` + itoa(n.Start) + `">`
			}
		}
		r.nest(w, entering, open, close)
	case *ast.ListItem:
		if r.depth > maxDepth {
			if !entering {
				w.WriteString("<br>")
			}
			return ast.WalkContinue
		}
		if entering && isTask(n) {
			w.WriteString(`<li class="md-task">`)
		} else {
			w.tag(entering, "li")
		}
	case *ast.CodeBlock, *ast.FencedCodeBlock:
		if entering {
			w.WriteString(r.codeBlock(n, src))
		}
		return ast.WalkSkipChildren
	case *ast.HTMLBlock:
		if entering {
			var raw []byte
			lines := n.Lines()
			for i := 0; i < lines.Len(); i++ {
				s := lines.At(i)
				raw = append(raw, s.Value(src)...)
			}
			if n.HasClosure() {
				raw = append(raw, n.ClosureLine.Value(src)...)
			}
			w.WriteString(`<p class="md-raw">`)
			for i, line := range bytes.Split(bytes.TrimRight(raw, "\r\n"), []byte("\n")) {
				if i > 0 {
					w.WriteString("<br>")
				}
				htmlText.RawWrite(w, bytes.TrimSuffix(line, []byte("\r")))
			}
			w.WriteString(`</p>`)
		}
		return ast.WalkSkipChildren
	case *ast.Text:
		if entering {
			htmlText.Write(w, n.Segment.Value(src))
			switch {
			case n.HardLineBreak():
				w.WriteString("<br>")
			case n.SoftLineBreak():
				w.WriteString("\n")
			}
		}
	case *ast.String:
		if entering {
			htmlText.Write(w, n.Value)
		}
	case *ast.CodeSpan:
		if entering {
			w.WriteString("<code>")
			for c := n.FirstChild(); c != nil; c = c.NextSibling() {
				if t, ok := c.(*ast.Text); ok {
					v := t.Segment.Value(src)
					htmlText.RawWrite(w, bytes.TrimSuffix(v, []byte("\n")))
					if bytes.HasSuffix(v, []byte("\n")) {
						w.WriteString(" ")
					}
				}
			}
			w.WriteString("</code>")
		}
		return ast.WalkSkipChildren
	case *ast.Emphasis:
		if n.Level == 2 {
			w.tag(entering, "strong")
		} else {
			w.tag(entering, "em")
		}
	case *east.Strikethrough:
		w.tag(entering, "del")
	case *ast.Link:
		return r.link(w, entering, string(n.Destination))
	case *ast.AutoLink:
		if entering {
			label := string(n.Label(src))
			dest := string(n.URL(src))
			if n.AutoLinkType == ast.AutoLinkEmail && !strings.HasPrefix(strings.ToLower(dest), "mailto:") {
				dest = "mailto:" + dest
			}
			r.link(w, true, dest)
			htmlText.RawWrite(w, []byte(label))
			r.link(w, false, "")
		}
		return ast.WalkSkipChildren
	case *ast.Image:
		if entering {
			w.WriteString(`<span class="md-img"><span class="md-imgw">Image</span> `)
			w.Write(plainText(n, src))
			dest := string(n.Destination)
			w.WriteString(` · `)
			if len(r.links) == 0 && r.allowLink(dest) {
				r.linkBytes += 2 * len(dest)
				w.WriteString(anchorOpen(dest))
				htmlText.RawWrite(w, []byte(dest))
				w.WriteString(`</a>`)
			} else {
				htmlText.RawWrite(w, []byte(dest))
			}
			w.WriteString(`</span>`)
		}
		return ast.WalkSkipChildren
	case *ast.RawHTML:
		if entering {
			for i := 0; i < n.Segments.Len(); i++ {
				s := n.Segments.At(i)
				htmlText.RawWrite(w, s.Value(src))
			}
		}
		return ast.WalkSkipChildren
	case *east.TaskCheckBox:
		if entering {
			if n.IsChecked {
				w.WriteString(`<span class="md-box md-done" role="img" aria-label="Done"></span>`)
			} else {
				w.WriteString(`<span class="md-box" role="img" aria-label="Not done"></span>`)
			}
		}
	case *east.Table:
		return r.table(w, entering)
	case *east.TableHeader:
		if entering {
			w.WriteString("<thead><tr>")
		} else {
			w.WriteString("</tr></thead><tbody>")
		}
	case *east.TableRow:
		w.tag(entering, "tr")
	case *east.TableCell:
		tag := "td"
		if _, head := n.Parent().(*east.TableHeader); head {
			tag = "th"
		}
		if entering {
			r.cell = w.Len()
			return ast.WalkContinue
		}
		// The cell's start tag is written once its text is, which says
		// whether it is long.
		inner := append([]byte(nil), w.Bytes()[r.cell:]...)
		w.Truncate(r.cell)
		w.WriteString("<" + tag + cellClass(n.Alignment, shownChars(inner) > longCell) + ">")
		w.Write(inner)
		w.WriteString("</" + tag + ">")
	}
	// Any other kind renders only its children.
	return ast.WalkContinue
}

// nest opens or closes a quote or a list, as an element only down to
// maxDepth.
func (r *walk) nest(w bufWriter, entering bool, open, close string) {
	if entering {
		r.depth++
		if r.depth <= maxDepth {
			w.WriteString(open)
		}
		return
	}
	if r.depth <= maxDepth {
		w.WriteString(close)
	}
	r.depth--
}

// table opens and closes a table: it scrolls sideways in its own box.
func (r *walk) table(w bufWriter, entering bool) ast.WalkStatus {
	if entering {
		w.WriteString(`<div class="md-table"><table>`)
	} else {
		w.WriteString("</tbody></table></div>")
	}
	return ast.WalkContinue
}

// link opens a link to dest, or closes the open one. A link is drawn
// only when dest is one the page may link to, the link budget is not
// spent and no link is open around it; else its text renders as text.
func (r *walk) link(w bufWriter, entering bool, dest string) ast.WalkStatus {
	if !entering {
		if r.links[len(r.links)-1] {
			w.WriteString("</a>")
		}
		r.links = r.links[:len(r.links)-1]
		return ast.WalkContinue
	}
	draw := len(r.links) == 0 && r.allowLink(dest)
	if draw {
		r.linkBytes += 2 * len(dest)
		w.WriteString(anchorOpen(dest))
	}
	r.links = append(r.links, draw)
	return ast.WalkContinue
}

func (r *walk) allowLink(dest string) bool {
	return SafeURL(dest) && r.linkBytes+2*len(dest) <= maxLinkBytes
}

// anchorOpen is a link's start tag: it opens in a new tab with no
// referrer, as a link in a Slack message does on the page, and its title
// is where it goes.
func anchorOpen(dest string) string {
	href := string(util.EscapeHTML(util.URLEscape([]byte(dest), true)))
	return `<a href="` + href + `" target="_blank" rel="noopener noreferrer" title="` + string(util.EscapeHTML([]byte(dest))) + `">`
}

// SafeURL says whether dest may be a link's address: http:, https: or
// mailto:, with no control, space or bidi character in it.
func SafeURL(dest string) bool {
	l := strings.ToLower(dest)
	if !strings.HasPrefix(l, "http://") && !strings.HasPrefix(l, "https://") && !strings.HasPrefix(l, "mailto:") {
		return false
	}
	if strings.HasPrefix(l, "http") && len(strings.TrimLeft(l[strings.Index(l, ":")+1:], "/")) == 0 {
		return false
	}
	for _, c := range dest {
		if c <= ' ' || c == 0x7f || (c >= 0x80 && c <= 0x9f) || isBidi(c) || c == utf8.RuneError {
			return false
		}
	}
	return true
}

func isBidi(c rune) bool {
	return c == 0x061c || c == 0x200e || c == 0x200f || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)
}

// cellClass is a table cell's class attribute: how its column is
// aligned, and md-long on a long cell.
func cellClass(a east.Alignment, long bool) string {
	var names []string
	switch a {
	case east.AlignRight:
		names = append(names, "md-r")
	case east.AlignCenter:
		names = append(names, "md-c")
	}
	if long {
		names = append(names, "md-long")
	}
	if len(names) == 0 {
		return ""
	}
	return ` class="` + strings.Join(names, " ") + `"`
}

// shownChars is how many characters the reader sees of html the renderer
// wrote: a tag is none of them, an entity is one.
func shownChars(html []byte) int {
	n := 0
	var until rune // what ends the tag or entity being passed over
	for _, c := range string(html) {
		switch {
		case until != 0:
			if c == until {
				until = 0
			}
		case c == '<':
			until = '>'
		case c == '&':
			until = ';'
			n++
		default:
			n++
		}
	}
	return n
}

// inTightItem says p is a paragraph of a tight list's item, drawn without
// its <p>.
func inTightItem(p *ast.Paragraph) bool {
	item, ok := p.Parent().(*ast.ListItem)
	if !ok {
		return false
	}
	list, ok := item.Parent().(*ast.List)
	return ok && list.IsTight
}

// isTask says the item starts with a task's box.
func isTask(item *ast.ListItem) bool {
	first := item.FirstChild()
	if first == nil {
		return false
	}
	_, ok := first.FirstChild().(*east.TaskCheckBox)
	return ok
}

// plainText is the text of n's inlines, escaped.
func plainText(n ast.Node, src []byte) []byte {
	var b bytes.Buffer
	bw := bufWriter{&b}
	_ = ast.Walk(n, func(c ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			return ast.WalkContinue, nil
		}
		switch c := c.(type) {
		case *ast.Text:
			htmlText.Write(bw, c.Segment.Value(src))
		case *ast.String:
			htmlText.Write(bw, c.Value)
		}
		return ast.WalkContinue, nil
	})
	return b.Bytes()
}

// prepare bounds what the parser builds from src: the quote and list
// markers of a line past maxMarkers become text, so no line nests deeper
// than that (a thematic break, - - - …, is left as it is); and once the
// text's tables hold maxCells cells, the open table ends at a blank line
// put before its next row, and a later table's delimiter row is text.
func prepare(src string) string {
	var b strings.Builder
	b.Grow(len(src))
	cells, cols := 0, 0 // cols: the open table's width, 0 with none
	fence := ""
	for line := range strings.Lines(src) {
		t := strings.TrimLeft(line, " ")
		switch {
		case fence != "":
			if strings.HasPrefix(t, fence) {
				fence = ""
			}
		case strings.HasPrefix(t, "```") || strings.HasPrefix(t, "~~~"):
			fence = t[:3]
			cols = 0
		case strings.TrimSpace(line) == "":
			cols = 0
		case cols > 0:
			cells += cols
			if cells > maxCells {
				b.WriteString("\n")
				cols = 0
			}
		case isDelimiterRow(t):
			if cells+delimiterCols(t) > maxCells {
				at := len(line) - len(t)
				b.WriteString(line[:at] + "\\" + line[at:])
				continue
			}
			cols = delimiterCols(t)
			cells += 2 * cols
		}
		if at := markerCut(line); fence == "" && at >= 0 {
			b.WriteString(line[:at] + "\\" + line[at:])
			continue
		}
		b.WriteString(line)
	}
	return b.String()
}

// isDelimiterRow says line is a table's delimiter row: cells of dashes,
// each with an optional colon at either end, between pipes.
func isDelimiterRow(line string) bool {
	t := strings.TrimSpace(line)
	if !strings.Contains(t, "|") || !strings.Contains(t, "-") {
		return false
	}
	return strings.Trim(t, "|-: \t") == ""
}

func delimiterCols(line string) int {
	t := strings.Trim(strings.TrimSpace(line), "|")
	return strings.Count(t, "|") + 1
}

// markerCut is where in line the marker past maxMarkers stands, as the
// byte a backslash goes before to make it text, or -1.
func markerCut(line string) int {
	n := 0
	i := 0
	for i < len(line) {
		c := line[i]
		switch {
		case c == ' ' || c == '\t':
			i++
			continue
		case c == '>':
			n++
			if n > maxMarkers {
				return i
			}
			i++
			continue
		case (c == '-' || c == '*' || c == '+') && i+1 < len(line) && (line[i+1] == ' ' || line[i+1] == '\t'):
			n++
			if n > maxMarkers {
				if isBreakLine(line) {
					return -1
				}
				return i
			}
			i++
			continue
		case c >= '0' && c <= '9':
			j := i
			for j < len(line) && j-i < 10 && line[j] >= '0' && line[j] <= '9' {
				j++
			}
			if j < len(line) && (line[j] == '.' || line[j] == ')') && j+1 < len(line) && (line[j+1] == ' ' || line[j+1] == '\t') {
				n++
				if n > maxMarkers {
					return j
				}
				i = j + 1
				continue
			}
		}
		return -1
	}
	return -1
}

func isBreakLine(line string) bool {
	t := strings.TrimSpace(line)
	return t != "" && strings.Trim(t, "-* \t") == ""
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	neg := n < 0
	if neg {
		n = -n
	}
	var d [20]byte
	i := len(d)
	for n > 0 {
		i--
		d[i] = byte('0' + n%10)
		n /= 10
	}
	if neg {
		i--
		d[i] = '-'
	}
	return string(d[i:])
}

func plural(n int, what string) string {
	if n == 1 {
		return what
	}
	return what + "s"
}

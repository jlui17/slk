package markdownhtml

import (
	"bytes"
	"regexp"
	"strings"
	"time"

	"github.com/alecthomas/chroma/v2"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/util"

	"github.com/gammons/slk/internal/ui/syntax"
)

const (
	// maxHighlight is how much of one code block chroma highlights, and
	// maxHighlightAll of one text; the rest is plain code. A lexer's
	// rules are backtracking regexps, so maxHighlightTime also bounds how
	// long one text spends in them.
	maxHighlight     = 64 << 10
	maxHighlightAll  = 256 << 10
	maxHighlightTime = 100 * time.Millisecond
	// maxCopyButtons is how many of a text's code blocks get a Copy
	// button, so a text of many tiny blocks stays small.
	maxCopyButtons = 100
)

// langWord is a fenced block's language as the page takes it: one short
// word of letters, digits and _+#.- ; any other info string is ignored.
var langWord = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_+#.-]{0,31}$`)

// codeBlock is a code block: its language as a quiet label when it names
// one, its code, highlighted when chroma knows the language (a diff's
// lines marked added, removed or a hunk's head), and a Copy button that
// the page wires (session.js), on the text's first maxCopyButtons blocks.
func (r *walk) codeBlock(n ast.Node, src []byte) string {
	var code bytes.Buffer
	lines := n.Lines()
	for i := 0; i < lines.Len(); i++ {
		s := lines.At(i)
		code.Write(s.Value(src))
	}
	lang := ""
	if f, ok := n.(*ast.FencedCodeBlock); ok && f.Info != nil {
		info := f.Info.Segment.Value(src)
		if i := bytes.IndexAny(info, " \t"); i >= 0 {
			info = info[:i]
		}
		if langWord.Match(info) {
			lang = string(info)
		}
	}
	var b strings.Builder
	b.WriteString(`<div class="md-code">`)
	if lang != "" {
		b.WriteString(`<span class="md-lang">` + lang + `</span>`)
	}
	b.WriteString(`<pre><code>`)
	body := strings.TrimSuffix(code.String(), "\n")
	switch l := strings.ToLower(lang); {
	case l == "diff" || l == "patch" || l == "udiff":
		b.WriteString(r.diffLines(body))
	case syntax.Lexer(l) != nil:
		b.WriteString(r.highlight(body, syntax.Lexer(l)))
	default:
		b.WriteString(escape(body))
	}
	b.WriteString(`</code></pre>`)
	if r.copyButtons < maxCopyButtons {
		r.copyButtons++
		b.WriteString(`<button type="button" class="md-copy" title="Copy the code">Copy</button>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// highlight is code with chroma's tokens in the page's few classes, up to
// the block's and the text's budgets; the rest is plain.
func (r *walk) highlight(code string, lexer chroma.Lexer) string {
	n := min(len(code), maxHighlight, maxHighlightAll-r.highlighted)
	if n <= 0 || r.outOfTime() {
		return escape(code)
	}
	if n < len(code) {
		if nl := strings.LastIndexByte(code[:n], '\n'); nl > 0 {
			n = nl + 1
		}
	}
	head, rest := code[:n], code[n:]
	tokens, err := chroma.Coalesce(lexer).Tokenise(nil, head)
	if err != nil {
		return escape(code)
	}
	r.highlighted += len(head)
	var b strings.Builder
	done := 0
	for tok := tokens(); tok != chroma.EOF; tok = tokens() {
		v := tok.Value
		if done+len(v) > len(head) { // lexers that add a final newline
			v = v[:len(head)-done]
		}
		if cls := tokenClass(tok.Type); cls != "" && v != "" {
			b.WriteString(`<span class="` + cls + `">` + escape(v) + `</span>`)
		} else {
			b.WriteString(escape(v))
		}
		done += len(v)
		if r.outOfTime() {
			break
		}
	}
	return b.String() + escape(head[done:]+rest)
}

// outOfTime says the text's time for highlighting is over, and keeps
// that it was.
func (r *walk) outOfTime() bool {
	if time.Since(r.started) > maxHighlightTime {
		r.late = true
	}
	return r.late
}

// tokenClass is the page's class for a token: comment, keyword, string,
// number, name (a function, a class), operator; the rest is text.
func tokenClass(t chroma.TokenType) string {
	switch {
	case t.InCategory(chroma.Comment):
		return "hl-c"
	case t.InCategory(chroma.Keyword), t == chroma.NameBuiltin, t == chroma.NameTag, t == chroma.NameDecorator:
		return "hl-k"
	case t.InSubCategory(chroma.LiteralString):
		return "hl-s"
	case t.InSubCategory(chroma.LiteralNumber), t == chroma.NameConstant, t == chroma.NameAttribute:
		return "hl-n"
	case t == chroma.NameFunction, t == chroma.NameClass, t == chroma.NameFunctionMagic:
		return "hl-f"
	case t.InCategory(chroma.Operator):
		return "hl-o"
	}
	return ""
}

// diffLines is a diff's lines, each a line of its own kind: an added line
// (+), a removed one (-), a hunk's head (@@), the files' heads, or the
// context. The sign stays at the start of each line. Past the highlight
// budgets the rest is plain.
func (r *walk) diffLines(code string) string {
	var b strings.Builder
	plain := false
	for _, line := range strings.Split(code, "\n") {
		if r.highlighted >= maxHighlightAll {
			if plain {
				b.WriteString("\n")
			}
			plain = true
			b.WriteString(escape(line))
			continue
		}
		r.highlighted += len(line) + 1
		cls := "d-ctx"
		switch {
		case strings.HasPrefix(line, "+++"), strings.HasPrefix(line, "---"), strings.HasPrefix(line, "diff "), strings.HasPrefix(line, "index "):
			cls = "d-meta"
		case strings.HasPrefix(line, "+"):
			cls = "d-add"
		case strings.HasPrefix(line, "-"):
			cls = "d-del"
		case strings.HasPrefix(line, "@@"):
			cls = "d-hunk"
		}
		b.WriteString(`<span class="` + cls + `">` + escape(line) + "</span>")
	}
	return b.String()
}

func escape(s string) string {
	return string(util.EscapeHTML([]byte(s)))
}

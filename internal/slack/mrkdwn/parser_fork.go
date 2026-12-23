package mrkdwn

import (
	"errors"
	"slices"
	"strings"

	"github.com/okneniz/parsec"
	pstrings "github.com/okneniz/parsec/strings"
	"github.com/okneniz/parsec/tokens"
	"github.com/slack-go/slack"
)

// parseMemo makes one parse of the upstream parser take time linear in
// the text, with the same result. The parser backtracks: a style that
// never closes is given up and its text parsed again as plain text, and
// every style opened inside it was parsed once for each way the markers
// before it could open, so "~_*" sixteen times took minutes. The memo
// keeps what a sub-parser returned at a position, for the state it ran
// in, and hands it back when the parser asks again. Every sub-parser it
// covers reads nothing but the text and the state named in its key, so
// the answer it hands back is the one the sub-parser would compute.
//
// It covers the lexer (memoLexer), styled runs (memoStyled,
// tilRightDelimLoop), the repetitions that scan user names, hosts, URL
// parts, link text and Slack's <...> tokens (memoSome, memoMany) and
// the TLD test of a bare host (bareHostMayLink). A parse without a memo
// (mdState.memo nil, as in TypesAsBareUrl) takes the upstream parser's
// own steps; TestMemoChangesNoConversion compares the two.
type parseMemo struct {
	src   string
	runes []rune
	// offsets[i] is the byte offset of rune i in src, for i up to
	// len(runes), so a run's text is a substring and costs nothing.
	offsets []int
	// positions[i] is the buffer's position before rune i. The buffer
	// cannot seek to its end, so seek reaches it from the last rune.
	positions []pstrings.Position
	lineStart []int // the index of the first rune of each line
	tokens    []memoToken
	lastDots  []int        // see bareHostMayLink
	tldLinks  map[int]bool // see bareHostMayLink
	styled    map[styledKey]styledResult
	depth     int // how many styled runs the parse is inside
	runs      map[runKey]runEnd
	code      [][2]int // see CodeSpans
}

func newParseMemo(src string) *parseMemo {
	runes := []rune(src)
	m := &parseMemo{
		src:       src,
		runes:     runes,
		offsets:   make([]int, 0, len(runes)+1),
		positions: make([]pstrings.Position, len(runes)),
		lineStart: []int{0},
		tokens:    make([]memoToken, len(runes)),
		tldLinks:  map[int]bool{},
		styled:    map[styledKey]styledResult{},
		runs:      map[runKey]runEnd{},
	}
	walk := pstrings.Buffer(runes)
	for i := range src {
		m.offsets = append(m.offsets, i)
	}
	m.offsets = append(m.offsets, len(src))
	for i := range runes {
		m.positions[i] = walk.Position()
		if r, _ := walk.Read(true); r == '\n' {
			m.lineStart = append(m.lineStart, i+1)
		}
	}
	return m
}

// index is the rune index of a buffer position. The buffer counts lines
// by '\n' and columns by rune.
func (m *parseMemo) index(p pstrings.Position) int {
	return m.lineStart[p.Line()] + int(p.Column())
}

func (m *parseMemo) seek(buf buffer, i int) {
	if i < len(m.runes) {
		_ = buf.Seek(m.positions[i])
		return
	}
	_ = buf.Seek(m.positions[len(m.runes)-1])
	_, _ = buf.Read(true)
}

// memoToken is the token the lexer read at an index, and where it ends.
type memoToken struct {
	tok mdToken
	end int // 0: not read yet
}

// memoLexer reads each token once per parse: the parser reads most
// tokens many times over, once for each alternative it tries.
func memoLexer(lex tokens.Lexer[kind, lexeme, *mdState]) tokens.Lexer[kind, lexeme, *mdState] {
	return func(state *mdState, buf buffer) (mdToken, error) {
		m := state.memo
		if m == nil || buf.IsEOF() {
			return lex(state, buf)
		}
		at := m.index(buf.Position())
		if t := &m.tokens[at]; t.end > 0 {
			m.seek(buf, t.end)
			state.prevTokenKind = &t.tok.Kind
			return t.tok, nil
		}
		tok, err := lex(state, buf)
		if err == nil {
			m.tokens[at] = memoToken{tok: tok, end: m.index(buf.Position())}
		}
		return tok, err
	}
}

// nextIs reports whether the next token is of kind k and reads l,
// leaving the position and the state as they were.
func (m *parseMemo) nextIs(state *mdState, buf buffer, k kind, l lexeme) bool {
	pos, prev := buf.Position(), state.prevTokenKind
	tok, err := lexer(state, buf)
	_ = buf.Seek(pos)
	state.prevTokenKind = prev
	return err == nil && tok.Kind == k && tok.Lexeme == l
}

// bareHostMayLink is false where bareLinkURL, with no scheme before the
// host that ends at the position, fails on the host alone: it has no
// dot, or its last part is no TLD (tld.go). bareLinkURL tested that
// last, after the path, query and fragment, splitting the host at each
// dot, and a host is parsed from each word in it: in a long dotted run
// such as "a.a.a." that took time quadratic in the run.
func bareHostMayLink(state *mdState, buf buffer, host string) bool {
	m := state.memo
	if m == nil {
		return true
	}
	end := m.index(buf.Position())
	if m.lastDots == nil {
		m.lastDots = make([]int, len(m.runes)+1)
		dot := -1
		for i := range m.lastDots {
			m.lastDots[i] = dot
			if i < len(m.runes) && m.runes[i] == '.' {
				dot = m.offsets[i]
			}
		}
	}
	if m.lastDots[end] < m.offsets[end]-len(host) {
		return false
	}
	links, ok := m.tldLinks[end]
	if !ok {
		tld := strings.ToLower(m.src[m.lastDots[end]+1 : m.offsets[end]])
		links = slices.Contains(tldPotentialFileExt, tld) || slices.Contains(tlds, tld)
		m.tldLinks[end] = links
	}
	return links
}

// styledKey is everything a styled run's parse reads besides the text
// and the style around it: where it starts, its marker and the kind of
// the token before it (which decides whether the marker opens). The
// style around a run decides only the styles its elements carry, so
// one parse serves every style around it.
type styledKey struct {
	at    int
	delim styleDelim
	prev  kind // "" when no token came before
}

// styledResult is a styled run parsed with no style around it: each
// element carries the styles of the runs it sits in, this one's
// included. A run inside it is a runRef.
type styledResult struct {
	elements []slack.RichTextSectionElement
	err      mdErr
	end      int
	prev     *kind
}

// runRef stands in a run's elements for a run inside it, parsed inside
// style. Runs nest as deep as the text is long ("~_*" repeated nests a
// run in each marker), and copying each inner run's elements into the
// run around it took time quadratic in that depth. The outermost run
// expands its runRefs, once, before the parser sees them.
type runRef struct {
	key   styledKey
	style slack.RichTextSectionTextStyle
}

func (*runRef) RichTextSectionElementType() slack.RichTextSectionElementType { return "" }

// memoStyled parses a styled run once per key. A run that fails leaves
// the position and the state as they were (styledWith restores both),
// so only a run that succeeds moves them.
func memoStyled(delim styleDelim, styled parserInline) parserInline {
	styled = runHoldingSomething(delim, styled)
	return func(state *mdState, buf buffer) ([]slack.RichTextSectionElement, mdErr) {
		m := state.memo
		if m == nil {
			return styled(state, buf)
		}
		// A run opens only on its marker and not after a word
		// (leftFlankingDelim). Most tries fail there, and building the
		// run's parser costs more than the rest of the try.
		if state.prevTokenKind != nil && *state.prevTokenKind == kindWord || !m.nextIs(state, buf, kindPunctuation, lexeme(string(rune(delim)))) {
			return nil, parsec.NewParseError(buf.Position(), "expected a style marker")
		}
		key := styledKey{at: m.index(buf.Position()), delim: delim}
		if state.prevTokenKind != nil {
			key.prev = *state.prevTokenKind
		}
		r, ok := m.styled[key]
		if !ok {
			around := state.style
			state.style = nil
			m.depth++
			elements, err := styled(state, buf)
			m.depth--
			state.style = around
			r = styledResult{elements: elements, err: err}
			if err == nil {
				r.end, r.prev = m.index(buf.Position()), state.prevTokenKind
			}
			m.styled[key] = r
		} else if r.err == nil {
			m.seek(buf, r.end)
			state.prevTokenKind = r.prev
		}
		if r.err != nil {
			return nil, r.err
		}
		if m.depth > 0 {
			ref := &runRef{key: key}
			if state.style != nil {
				ref.style = *state.style
			}
			return []slack.RichTextSectionElement{ref}, nil
		}
		m.noteCode(key)
		var out []slack.RichTextSectionElement
		return m.expand(out, r.elements, state.style), nil
	}
}

// runHoldingSomething is styled, failing where the run holds nothing,
// and for ticks also a fence closed on its line. Upstream's parser
// takes two markers side by side for an empty run and drops them: "**"
// was sent as nothing, and three ticks no fence closes as one tick.
// The Slack app sends such markers as the text they are. memoStyled
// wraps the run in it above the memo, so a parse without a memo has
// the rule too.
//
// The fence is here because "see ```x``` this" was code by way of the
// two empty runs around the x, and stays code: fenced is only tried
// where a line starts. Like a run it opens only after a non-word.
func runHoldingSomething(delim styleDelim, styled parserInline) parserInline {
	return try(func(state *mdState, buf buffer) ([]slack.RichTextSectionElement, mdErr) {
		if delim == codeDelim && (state.prevTokenKind == nil || *state.prevTokenKind != kindWord) {
			if code, err := try(lineFence)(state, buf); err == nil {
				style := slack.RichTextSectionTextStyle{}
				if state.style != nil {
					style = *state.style
				}
				style.Code = true
				return []slack.RichTextSectionElement{slack.NewRichTextSectionTextElement(code, &style)}, nil
			}
		}
		elements, err := styled(state, buf)
		if err == nil && len(elements) == 0 {
			return nil, parsec.NewParseError(buf.Position(), "expected a run that holds something")
		}
		return elements, err
	})
}

var codeFence = tokenS("```")

// lineFence is the text between a fence and the next one on its line.
// It fails where there is none, so that try goes back to before the
// fence: six ticks in a row are text, not a fence that holds nothing.
var lineFence = parsec.Between(codeFence, parsec.Cast(parsec.ManyTill(0, "fenced content", nonNewline, lookAhead(codeFence)), func(ts []mdToken) (string, error) {
	if len(ts) == 0 {
		return "", errors.New("a fence that holds nothing")
	}
	return toStrings(ts)
}), codeFence)

// CodeSpans is where text holds code as Convert reads it: the byte
// range of the text of each run between ticks and of each fenced block,
// without their ticks, in the order they come.
func CodeSpans(text string) [][2]int {
	if !strings.Contains(text, "`") {
		return nil
	}
	memo := newParseMemo(text)
	_, _ = block(&mdState{parseAngled: true, memo: memo}, pstrings.Buffer(memo.runes))
	return memo.code
}

// noteCode adds to m.code the code in the run at key, which the parse
// keeps: a run outside every other run is parsed once and never given
// up, and so is a fenced block (notingCode).
func (m *parseMemo) noteCode(key styledKey) {
	r := m.styled[key]
	if key.delim == codeDelim {
		start, end := m.offsets[key.at], m.offsets[r.end]
		ticks := 1
		if strings.HasPrefix(m.src[start:end], "```") { // lineFence
			ticks = 3
		}
		m.code = append(m.code, [2]int{start + ticks, end - ticks})
		return
	}
	for _, e := range r.elements {
		if ref, ok := e.(*runRef); ok {
			m.noteCode(ref.key)
		}
	}
}

// notingCode is p, which parses the text of a fenced block, noting in
// the memo where that text is. p takes the rest of the text where no
// fence closes the block, and fenced fails after it: only text a fence
// follows is a block's.
func notingCode[O any](p parsec.Combinator[rune, pstrings.Position, O, *mdState]) parsec.Combinator[rune, pstrings.Position, O, *mdState] {
	return func(state *mdState, buf buffer) (O, mdErr) {
		m := state.memo
		if m == nil {
			return p(state, buf)
		}
		start := m.index(buf.Position())
		code, err := p(state, buf)
		if err == nil {
			if _, open := lookAhead(codeFence)(state, buf); open == nil {
				m.code = append(m.code, [2]int{m.offsets[start], m.offsets[m.index(buf.Position())]})
			}
		}
		return code, err
	}
}

// expand appends elements to out as parsed inside the style around (a
// style only ever adds to the one around it), with each runRef's run
// in its place. The elements it appends are copies wherever the style
// around adds to theirs.
func (m *parseMemo) expand(out, elements []slack.RichTextSectionElement, around *slack.RichTextSectionTextStyle) []slack.RichTextSectionElement {
	plain := around == nil || *around == (slack.RichTextSectionTextStyle{})
	add := func(style *slack.RichTextSectionTextStyle) *slack.RichTextSectionTextStyle {
		if style == nil {
			return nil
		}
		s := addStyle(*style, *around)
		return &s
	}
	for _, e := range elements {
		if ref, ok := e.(*runRef); ok {
			inner := ref.style
			if !plain {
				inner = addStyle(inner, *around)
			}
			out = m.expand(out, m.styled[ref.key].elements, &inner)
			continue
		}
		if plain {
			out = append(out, e)
			continue
		}
		switch v := e.(type) {
		case *slack.RichTextSectionTextElement:
			c := *v
			c.Style = add(c.Style)
			e = &c
		case *slack.RichTextSectionLinkElement:
			c := *v
			c.Style = add(c.Style)
			e = &c
		case *slack.RichTextSectionEmojiElement:
			c := *v
			c.Style = add(c.Style)
			e = &c
		case *slack.RichTextSectionUserElement:
			c := *v
			c.Style = add(c.Style)
			e = &c
		case *slack.RichTextSectionChannelElement:
			c := *v
			c.Style = add(c.Style)
			e = &c
		case *slack.RichTextSectionUserGroupElement:
			c := *v
			c.Style = add(c.Style)
			e = &c
		}
		// The parser makes no other element with a style.
		out = append(out, e)
	}
	return out
}

func addStyle(s, around slack.RichTextSectionTextStyle) slack.RichTextSectionTextStyle {
	s.Bold = s.Bold || around.Bold
	s.Italic = s.Italic || around.Italic
	s.Strike = s.Strike || around.Strike
	s.Code = s.Code || around.Code
	s.Underline = s.Underline || around.Underline
	s.Highlight = s.Highlight || around.Highlight
	s.ClientHighlight = s.ClientHighlight || around.ClientHighlight
	s.Unlink = s.Unlink || around.Unlink
	return s
}

// tilRightDelimLoop is tilRightDelim as a loop: the recursive form
// copies the run's elements once per element when it returns, which is
// quadratic in a long styled run. It fails, leaving the position and
// state as they were, wherever the recursive form fails.
func tilRightDelimLoop(parser parserInline, delim rune) parserInline {
	rfd := try(rightFlankingDelim(delim))
	unexpected := notFollowedBy(punct(delim), "unexpected delim")
	md := try(parsec.Skip(unexpected, parser))
	return try(func(state *mdState, buf buffer) ([]slack.RichTextSectionElement, mdErr) {
		var content []slack.RichTextSectionElement
		for {
			if _, err := rfd(state, buf); err == nil {
				return content, nil
			}
			elements, err := md(state, buf)
			if err != nil {
				return nil, err
			}
			content = append(content, elements...)
		}
	})
}

// runKey names one repetition (a memoSome or memoMany site) starting at
// an index.
type runKey struct {
	site string
	at   int
}

// runEnd is where a repetition that starts at an index ends, and the
// kind of the token before its end. empty: the repeated parser fails
// at the index, so the repetition takes nothing there.
type runEnd struct {
	end   int
	prev  *kind
	empty bool
}

// memoMany is parsec.Many(0, c) for a c that reads nothing but the text
// and leaves the position and state as they were when it fails. Its
// result is one item, the text the repetition took (one of asText), so
// a caller must only join the items: every site concatenates them.
//
// A repetition walks its items once per parse, whatever index it
// starts from: one that reaches an index another already walked from
// takes that one's end. Without it, a scan for a user name or a URL
// started at each index of a long run walks to the run's end each time.
func memoMany[O any](site string, c parsec.Combinator[rune, pstrings.Position, O, *mdState], asText func(string) O) parsec.Combinator[rune, pstrings.Position, []O, *mdState] {
	plain := parsec.Many(0, c)
	return func(state *mdState, buf buffer) ([]O, mdErr) {
		m := state.memo
		if m == nil {
			return plain(state, buf)
		}
		start := m.index(buf.Position())
		r := m.walk(site, start, state, buf, func() bool {
			_, err := c(state, buf)
			return err == nil
		})
		if r.empty {
			return []O{}, nil
		}
		m.seek(buf, r.end)
		state.prevTokenKind = r.prev
		return []O{asText(m.src[m.offsets[start]:m.offsets[r.end]])}, nil
	}
}

// memoSome is parsec.Some(0, errMessage, c) on memoMany's terms.
func memoSome[O any](site, errMessage string, c parsec.Combinator[rune, pstrings.Position, O, *mdState], asText func(string) O) parsec.Combinator[rune, pstrings.Position, []O, *mdState] {
	many := memoMany(site, c, asText)
	plain := parsec.Some(0, errMessage, c)
	return func(state *mdState, buf buffer) ([]O, mdErr) {
		if state.memo == nil {
			return plain(state, buf)
		}
		pos := buf.Position()
		items, _ := many(state, buf)
		if len(items) == 0 {
			return nil, parsec.NewParseError(pos, errMessage)
		}
		return items, nil
	}
}

// walk runs step from start until it fails, the text ends or it reaches
// an index whose end is known, and records the end for every index it
// passed. The buffer is left where the walk stopped.
func (m *parseMemo) walk(site string, start int, state *mdState, buf buffer, step func() bool) runEnd {
	var passed []int
	at := start
	var r runEnd
	for {
		if known, ok := m.runs[runKey{site, at}]; ok {
			r = known
			break
		}
		if at >= len(m.runes) || !step() {
			r = runEnd{empty: true}
			m.runs[runKey{site, at}] = r
			break
		}
		passed = append(passed, at)
		at = m.index(buf.Position())
	}
	if r.empty {
		if len(passed) == 0 {
			return r
		}
		r = runEnd{end: at, prev: state.prevTokenKind}
	}
	for _, i := range passed {
		m.runs[runKey{site, i}] = r
	}
	return r
}

// asString and asToken are memoMany's asText for strings and tokens.
func asString(s string) string { return s }

func asToken(s string) mdToken { return mdToken{Lexeme: lexeme(s)} }

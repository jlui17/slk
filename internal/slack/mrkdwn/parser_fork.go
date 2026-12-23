package mrkdwn

import (
	"errors"
	"slices"
	"sort"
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
	fences    map[int]bool // see untilFence
	// Where the parse keeps code and links: see CodeAndLinkSpans.
	code, links [][2]int
	runLinks    [][2]int // the links of the styled run being parsed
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
		fences:    map[int]bool{},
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
	links    [][2]int // where its own links are, not those of a run inside it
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
	styled = runHoldingSomething(styled)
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
			outer := m.runLinks
			m.runLinks = nil
			elements, err := styled(state, buf)
			r = styledResult{elements: elements, err: err, links: m.runLinks}
			m.runLinks = outer
			m.depth--
			state.style = around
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
		m.noteRun(key)
		var out []slack.RichTextSectionElement
		return m.expand(out, r.elements, state.style), nil
	}
}

// runHoldingSomething is styled, failing where the run holds nothing.
// Upstream's parser takes two markers side by side for an empty run and
// drops them: "**" was sent as nothing, and three ticks no fence closes
// as one tick. The Slack app sends such markers as the text they are.
// memoStyled wraps the run in it above the memo, so a parse without a
// memo has the rule too.
func runHoldingSomething(styled parserInline) parserInline {
	return try(func(state *mdState, buf buffer) ([]slack.RichTextSectionElement, mdErr) {
		elements, err := styled(state, buf)
		if err == nil && len(elements) == 0 {
			return nil, parsec.NewParseError(buf.Position(), "expected a run that holds something")
		}
		return elements, err
	})
}

var codeFence = tokenS("```")

// holdingText is the text of ts, failing where it is nothing but white
// space: six ticks in a row after text, or two fences with blank lines
// between them, are text, not code that holds nothing.
func holdingText(ts []mdToken) (string, error) {
	s, _ := toStrings(ts)
	if strings.TrimSpace(s) == "" {
		return "", errors.New("a fence that holds no text")
	}
	return s, nil
}

// closedFence is fenced's grammar, where the fence holds text: a fence,
// the text up to the next fence, on its line or on the lines below, and
// that fence.
var closedFence = parsec.Between(
	parsec.Skip(codeFence, optionalNewline),
	parsec.Cast(parsec.ManyTill(0, "fenced content", tokens.Satisfy(lexer, "anything", parsec.Anything), lookAhead(codeFence)), holdingText),
	codeFence,
)

// lineFence is the text between a fence and the next one on its line.
var lineFence = parsec.Between(codeFence, parsec.Cast(parsec.ManyTill(0, "fenced content", nonNewline, lookAhead(codeFence)), holdingText), codeFence)

// OpensBlock reports whether text starts with a fence that opens a
// block where Convert meets it after other text (closedFence).
func OpensBlock(text string) bool {
	if !strings.HasPrefix(text, "```") {
		return false
	}
	// closedFence reads no further than the next fence.
	end := strings.Index(text[3:], "```")
	if end < 0 {
		return false
	}
	_, err := closedFence(&mdState{parseAngled: true}, pstrings.Buffer([]rune(text[:end+6])))
	return err == nil
}

// itemSection is section for the text of a list item. A fence that
// starts the item and closes on its line is code in the item, as it
// was before a fence opened a block after text (upstream read it as
// code by way of the two empty runs around its text): untilFence would
// end the item before it, empty. A fence that starts the item and
// closes on a line below fails the item, so that its marker is text
// and the fence a block after it: no item is sent empty.
func itemSection(state *mdState, buf buffer) (slack.RichTextElement, mdErr) {
	start := buf.Position()
	code, err := try(lineFence)(state, buf)
	if err != nil {
		if _, err := lookAhead(closedFence)(state, buf); err == nil {
			return nil, parsec.NewParseError(buf.Position(), "a fenced block starts the item")
		}
		return section(state, buf)
	}
	if m := state.memo; m != nil {
		m.code = append(m.code, [2]int{m.offsets[m.index(start)] + 3, m.offsets[m.index(buf.Position())] - 3})
	}
	rest, err := section(state, buf)
	if err != nil {
		return nil, err
	}
	first := slack.NewRichTextSectionTextElement(code, &slack.RichTextSectionTextStyle{Code: true})
	return slack.NewRichTextSection(mergeSectionElementsLinear(append([]slack.RichTextSectionElement{first}, rest.(*slack.RichTextSection).Elements...)...)...), nil
}

// restOfFenceLine is p, which parses one element of a block, where the
// element before was a block opened after text (untilFence) and text
// follows its closing fence on the same line: that text goes on as the
// line it is in, a section or another fence, and starts no list item
// and no quote. (The line break after a closing fence is read with the
// block, so the line goes on where the block read none: midLine.) A
// fence at a line's start is upstream's: the text after it is parsed as
// a line's start, as it was.
//
// A quote's line stays in its quote to its end (lateQuote, the quote's
// depth). A block opened after text there ("> a ```x``` b") is sent
// with the quote's border, where it had none, and the text after a
// block's closing fence, that block's or one that starts the line
// ("> ```x``` b"), is sent as a quote, where it was a paragraph of the
// sender's own beside the quote. A line break met there is the line's
// end and no quote of its own (the second block on a line reads none).
func restOfFenceLine(p parserElement) parserElement {
	rest := parsec.Choice("expected the rest of a fence's line", try(fenced), try(section))
	return func(state *mdState, buf buffer) (slack.RichTextElement, mdErr) {
		late, after, quoted := state.lateFence, state.afterLateBlock, state.lateQuote
		state.lateFence, state.afterLateBlock, state.lateQuote = false, false, 0
		element := p
		if after && !buf.IsEOF() {
			element = rest
		}
		e, err := element(state, buf)
		if err != nil {
			return e, err
		}
		if quoted > 0 && !isLineBreak(e) {
			e = inQuoteOfItsLine(e, quoted, state, buf)
		}
		if !midLine(state) {
			return e, err
		}
		pre, block := e.(*slack.RichTextPreformatted)
		switch {
		case block && late:
			state.afterLateBlock, state.lateQuote = true, quoted
		case block:
			state.lateQuote = pre.Border
		case state.lateFence:
			state.lateQuote = quoteDepth(e)
		}
		return e, err
	}
}

// midLine reports whether the line being parsed goes on: the token
// read last is no line break. The buffer's column does not say it: it
// is 0 after "\n" alone, and upstream's lexer ends a line at "\r" too.
func midLine(state *mdState) bool {
	return state.prevTokenKind != nil && *state.prevTokenKind != kindNewline
}

// isLineBreak reports whether e is a line break alone (newlineSection).
func isLineBreak(e slack.RichTextElement) bool {
	s, ok := e.(*slack.RichTextSection)
	if !ok || len(s.Elements) != 1 {
		return false
	}
	t, ok := s.Elements[0].(*slack.RichTextSectionTextElement)
	return ok && (t.Text == "\n" || t.Text == "\r")
}

// quoteDepth is how many quotes deep e is, as quote counts borders: a
// quote's border is one less than its depth, a list's is its depth.
func quoteDepth(e slack.RichTextElement) int {
	switch t := e.(type) {
	case *slack.RichTextQuote:
		return t.Border + 1
	case *slack.RichTextList:
		return t.Border
	}
	return 0
}

// inQuoteOfItsLine puts e in the quote its line is in, depth deep: e is
// a block opened after text on a quote's line, or what follows a block
// on that line. A block gets the quote's border. Text becomes a quote,
// and ends its line as a quote's text does (quote): the line break is
// read with it, so the next quoted line joins it. Both characters of
// "\r\n" are read, where quote reads the first and the "\n" left
// parts the two lines' quotes. A list item, which only the text after
// a block at the line's start can be, gets the quote's border too.
func inQuoteOfItsLine(e slack.RichTextElement, depth int, state *mdState, buf buffer) slack.RichTextElement {
	switch t := e.(type) {
	case *slack.RichTextPreformatted:
		if t.Border == 0 {
			t.Border = depth
		}
	case *slack.RichTextList:
		if t.Border == 0 {
			t.Border = depth
		}
	case *slack.RichTextSection:
		if len(t.Elements) == 0 {
			return e // the text's end
		}
		if !state.lateFence { // no other block follows on the line
			if nl, _ := optionalNewline(state, buf); nl == "\r" {
				_, _ = try(lineFeed)(state, buf)
			}
		}
		return &slack.RichTextQuote{Type: slack.RTEQuote, Elements: t.Elements, Border: depth - 1}
	}
	return e
}

// lineFeed is the newline that reads "\n".
var lineFeed = parsec.Cast(newline, func(nl string) (string, error) {
	if nl != "\n" {
		return "", errors.New("expected a line feed")
	}
	return nl, nil
})

// untilFence is p, which parses one element of a section, failing
// where a fenced block starts. Upstream's parser tries a fenced block
// only where a line starts, so a fence opened after text was no block:
// its ticks were text and a name in its code a mention. In the Slack
// app a fence opens a block wherever it is. A section, and a styled
// run, now end before a fence that another fence closes with text
// between them, and the element parsed next is the block. With a memo the answer is kept for
// each place a tick is at: a run that fails is parsed again as text,
// which reaches the same fence once for each run it was inside.
func untilFence(p parserInline) parserInline {
	return func(state *mdState, buf buffer) ([]slack.RichTextSectionElement, mdErr) {
		m := state.memo
		opens := false
		if m == nil {
			_, err := lookAhead(closedFence)(state, buf)
			opens = err == nil
		} else if m.nextIs(state, buf, kindPunctuation, "`") {
			at := m.index(buf.Position())
			known, ok := m.fences[at]
			if !ok {
				_, err := lookAhead(closedFence)(state, buf)
				known = err == nil
				m.fences[at] = known
			}
			opens = known
		}
		if opens {
			state.lateFence = true // restOfFenceLine
			return nil, parsec.NewParseError(buf.Position(), "a fenced block starts here")
		}
		return p(state, buf)
	}
}

// CodeAndLinkSpans is where text holds code and where it holds links,
// as Convert reads it: the byte range of the text of each run between
// ticks and of each fenced block, without their ticks, and the byte
// range of each link, whole (a bare address, a mail address, a phone
// number, [text](address) and <address|text>). Each list is in the
// order of the text.
func CodeAndLinkSpans(text string) (code, links [][2]int) {
	if text == "" {
		return nil, nil
	}
	memo := newParseMemo(text)
	_, _ = block(&mdState{parseAngled: true, memo: memo}, pstrings.Buffer(memo.runes))
	// A run's links are noted when the run is kept, after the links
	// parsed before it and in an order of their own.
	sort.Slice(memo.links, func(i, j int) bool { return memo.links[i][0] < memo.links[j][0] })
	return memo.code, memo.links
}

// noteRun adds to m.code and m.links the code and the links in the run
// at key, which the parse keeps: a run outside every other run is
// parsed once and never given up, and so are a fenced block
// (notingCode) and a link outside every run (notingLinks).
func (m *parseMemo) noteRun(key styledKey) {
	r := m.styled[key]
	m.links = append(m.links, r.links...)
	if key.delim == codeDelim {
		m.code = append(m.code, [2]int{m.offsets[key.at] + 1, m.offsets[r.end] - 1})
		return
	}
	for _, e := range r.elements {
		if ref, ok := e.(*runRef); ok {
			m.noteRun(ref.key)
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

// notingLinks is p, which parses one element of a section, noting in
// the memo where the element is when it is a link: with the links of
// the run being parsed, which are kept if the run is (noteRun), or,
// outside every run, with the links the parse keeps.
func notingLinks(p parserInline) parserInline {
	return func(state *mdState, buf buffer) ([]slack.RichTextSectionElement, mdErr) {
		m := state.memo
		if m == nil {
			return p(state, buf)
		}
		run := styledKey{at: m.index(buf.Position())}
		if state.prevTokenKind != nil {
			run.prev = *state.prevTokenKind
		}
		elements, err := p(state, buf)
		if err != nil || len(elements) != 1 {
			return elements, err
		}
		if _, link := elements[0].(*slack.RichTextSectionLinkElement); !link {
			return elements, nil
		}
		// A styled run that holds one link and nothing else is the
		// run, whose link noteRun has noted.
		run.delim = styleDelim(m.runes[run.at])
		if r, ok := m.styled[run]; ok && r.err == nil {
			return elements, nil
		}
		span := [2]int{m.offsets[run.at], m.offsets[m.index(buf.Position())]}
		if m.depth > 0 {
			m.runLinks = append(m.runLinks, span)
		} else {
			m.links = append(m.links, span)
		}
		return elements, nil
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

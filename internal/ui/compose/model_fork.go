package compose

import (
	"slices"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/styles"
)

// CursorOnFirstVisualRow reports whether the cursor is on the topmost
// row the text area draws: the first line, and the first row of it when
// the line is soft-wrapped. CursorAtFirstLine is true on every row of a
// wrapped first line.
func (m *Model) CursorOnFirstVisualRow() bool {
	return m.input.Line() == 0 && m.input.LineInfo().RowOffset == 0
}

// RemoveAttachmentAt removes the pending attachment at index i.
func (m *Model) RemoveAttachmentAt(i int) {
	m.pending = slices.Delete(m.pending, i, i+1)
	m.dirty()
}

// picked runs when a name he took from the mention picker or the
// channel picker is written into the box.
func (m *Model) picked() { m.picks++ }

// Picks counts the names he took from the mention picker and the
// channel picker and that were written into the box. A name picked is
// a mention he means, also where the same characters stood in the box
// as text: an edit asks whether one was picked since it opened.
func (m *Model) Picks() int { return m.picks }

// textColumn puts the box's text in the messages' text column: inset
// cells right of the box's bar, wrapping at width cells. The zero value
// is the box as upstream draws it.
type textColumn struct{ inset, width int }

// SetTextColumn puts the text inset cells right of the box's bar and
// wraps it at width cells, in a box as wide as View is given; 0, 0
// draws the box as upstream does.
func (m *Model) SetTextColumn(inset, width int) {
	if c := (textColumn{inset, width}); m.column != c {
		m.column = c
		m.width = 0 // so the next SetWidth wraps the text area anew
		m.dirty()
	}
}

// SetDraftTextColumn is SetTextColumn for the next DraftView, which
// draws a box for another window than the one View draws.
func (m *Model) SetDraftTextColumn(inset, width int) {
	m.draftColumn = textColumn{inset, width}
}

// wrapWidth is the width the text area wraps at in a box width cells
// wide.
func (c textColumn) wrapWidth(width int) int {
	if c.width > 0 {
		return max(c.width, 10)
	}
	return textareaWidth(width)
}

// box is the box's style with the text inset, and its content width:
// the text and the two cells the text area keeps past it.
func (c textColumn) box(style lipgloss.Style, innerWidth int) (lipgloss.Style, int) {
	if c.width <= 0 {
		return style, innerWidth
	}
	return style.PaddingLeft(c.inset), c.width + 2
}

// frame is composeFrame for a box width cells wide. With the text
// column set the box is that wide; upstream's comes out one cell
// narrower (lipgloss's Width counts the border).
func (c textColumn) frame(style lipgloss.Style, width int, body, chips string) string {
	if c.width > 0 {
		width++
	}
	return composeFrame(style, width, body, chips)
}

// placeholder is text cut with an ellipsis to one row of the box: the
// text width, or, in the box as upstream draws it, one cell less than
// View's innerWidth, which the box comes out one cell narrower than.
// As in the Slack app, a placeholder that does not fit is cut, not
// wrapped.
func (c textColumn) placeholder(text string, innerWidth int) string {
	limit := innerWidth - 1
	if c.width > 0 {
		limit = c.width
	}
	return ansi.Truncate(text, limit, "…")
}

// chips is the pending attachments' chip row of a box width cells wide,
// drawn by render for the width it is given, starting on the text
// column.
func (c textColumn) chips(width int, render func(width int) string) string {
	lead := 0
	if c.width > 0 {
		lead = c.inset + 1
	}
	chips := render(width - lead)
	if chips == "" || lead == 0 {
		return chips
	}
	pad := lipgloss.NewStyle().Background(styles.Background).Render(strings.Repeat(" ", lead))
	rows := strings.Split(chips, "\n")
	for i, r := range rows {
		rows[i] = pad + r
	}
	return strings.Join(rows, "\n")
}

// A mention is text, and mentions no one, inside a word (the @here of
// me@here.com) and in code, which keeps what was typed: as in the Slack
// app. TranslateMentionsForSend leaves both as typed, and
// MentionsForEdit leaves a token in either place in wire form.

// mentionInWord reports whether a mention that starts at byte i of text
// is inside a word: the nearest letter before it, back over the marks
// on that letter and the digits after it, is one of a script that puts
// spaces between its words, or there are digits and no letter (+1@owen).
// One _, + or - right before the name is part of the word when a
// letter, a digit or a mark comes before it (bob+@here.com). After a
// letter written with no space between words the name is a mention, as
// upstream sends it.
func mentionInWord(text string, i int) bool {
	before := text[:i]
	r, size := utf8.DecodeLastRuneInString(before)
	if r == '_' || r == '+' || r == '-' {
		before = before[:len(before)-size]
		r, size = utf8.DecodeLastRuneInString(before)
	}
	digits := false
	for size > 0 && (unicode.IsDigit(r) || unicode.IsMark(r)) {
		digits = digits || unicode.IsDigit(r)
		before = before[:len(before)-size]
		r, size = utf8.DecodeLastRuneInString(before)
	}
	if size == 0 || !unicode.IsLetter(r) {
		return digits
	}
	return !unicode.In(r, spaceless...) && r != 'ー' && r != 'ｰ'
}

// spaceless are the letters written with no space between words: those
// of these scripts, and the ideographs Unicode gives to no one script
// (〆). The long vowel mark of Japanese (ー, and its half-width form)
// ends many of its words and is in none of the tables.
var spaceless = []*unicode.RangeTable{
	unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul,
	unicode.Thai, unicode.Lao, unicode.Khmer, unicode.Myanmar,
	unicode.Ideographic,
}

// nameIsText reports whether a name TranslateMentionsForSend found at
// byte i of text is text: it is inside a word, or it is the @handle in
// the label of a group's token, <!subteam^S…|@handle>, which
// MentionsForEdit left in wire form and which is sent as it is.
func nameIsText(text string, i int) bool {
	if mentionInWord(text, i) {
		return true
	}
	if i == 0 || text[i-1] != '|' {
		return false
	}
	const group = "<!subteam^"
	open := strings.LastIndex(text[:i], group)
	return open >= 0 && !strings.ContainsAny(text[open+len(group):i-1], "<>| \n")
}

// inCode reports whether byte i of a text is in code, given the text's
// mrkdwn.CodeSpans.
func inCode(code [][2]int, i int) bool {
	n := sort.Search(len(code), func(n int) bool { return code[n][1] > i })
	return n < len(code) && code[n][0] <= i
}

// textMentions says where a mention in one text is text.
type textMentions struct {
	text string
	code [][2]int // mrkdwn.CodeSpans(text)
}

func textMentionsOf(text string) textMentions {
	return textMentions{text, mrkdwn.CodeSpans(text)}
}

// ifMention is typed, the name MentionsForEdit writes for the token at
// byte i, or "" where the name would be sent as text.
func (t textMentions) ifMention(i int, typed string) string {
	if mentionInWord(t.text, i) || inCode(t.code, i) {
		return ""
	}
	return typed
}

// hideCodeMentions hides the code of text from TranslateMentionsForSend:
// it gives text with each @ and # in code swapped for a rune text does
// not hold, so that no name is found there, and show, which puts them
// back in the translated text. The code is found once, in the text as
// typed: what TranslateMentionsForSend writes moves every byte after it.
func hideCodeMentions(text string) (hidden string, show func(string) string) {
	show = func(s string) string { return s }
	if !strings.ContainsAny(text, "@#") {
		return text, show
	}
	var at []int
	for _, span := range mrkdwn.CodeSpans(text) {
		for i := span[0]; i < span[1]; i++ {
			if text[i] == '@' || text[i] == '#' {
				at = append(at, i)
			}
		}
	}
	if len(at) == 0 {
		return text, show
	}
	mask := '\ue000'
	for strings.ContainsRune(text, mask) {
		mask++
	}
	var b strings.Builder
	last := 0
	for _, i := range at {
		b.WriteString(text[last:i])
		b.WriteRune(mask)
		last = i + 1
	}
	b.WriteString(text[last:])
	return b.String(), func(s string) string {
		next := 0
		return strings.Map(func(r rune) rune {
			if r == mask && next < len(at) {
				r = rune(text[at[next]])
				next++
			}
			return r
		}, s)
	}
}

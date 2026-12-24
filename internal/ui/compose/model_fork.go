package compose

import (
	"slices"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"charm.land/lipgloss/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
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

// SetChannelType tells the box the kind of its conversation ("channel",
// "private", "dm", "group_dm" or "app"), which decides how the
// placeholder names it.
func (m *Model) SetChannelType(chType string) {
	if m.channelType != chType {
		m.channelType = chType
		if m.placeholderOverride == "" {
			m.input.Placeholder = m.defaultPlaceholder()
		}
		m.dirty()
	}
}

// SetDraftChannelType is SetChannelType for the next DraftView.
func (m *Model) SetDraftChannelType(chType string) {
	m.draftChannelType = chType
}

// placeholderOf is the placeholder of a conversation of kind chType, in
// the Slack app's words: a direct message is named without the "#" a
// channel's name takes.
func placeholderOf(channelName, chType string) string {
	if core.IsDirectMessage(chType) {
		return "Message " + channelName + "... (i to insert)"
	}
	return placeholderFor(channelName)
}

// alsoSendWhere is where the box's reply goes too when "also send" is
// on, in the Slack app's words: "to #" and the channel's name, and in a
// thread of a direct message "as direct message".
func (m Model) alsoSendWhere() string {
	if core.IsDirectMessage(m.channelType) {
		return "as direct message"
	}
	return "to #" + m.channelName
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
// me@here.com), in code, which keeps what was typed, inside a link (the
// @here of https://social.example/@here) and right after a link with
// nothing between them (the @owen of social.example/@owen): as in the
// Slack app. TranslateMentionsForSend leaves all four as typed, and
// MentionsForEdit leaves a token in any of those places in wire form.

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

// codeAndLinks is where text holds code and links, as one list in the
// order of the text (mrkdwn.CodeAndLinkSpans; the two never overlap).
func codeAndLinks(text string) [][2]int {
	code, links := mrkdwn.CodeAndLinkSpans(text)
	spans := append(code, links...)
	sort.Slice(spans, func(i, j int) bool { return spans[i][0] < spans[j][0] })
	return spans
}

// inSpans reports whether byte i of a text is in one of spans, which
// are in the order of the text.
func inSpans(spans [][2]int, i int) bool {
	n := sort.Search(len(spans), func(n int) bool { return spans[n][1] > i })
	return n < len(spans) && spans[n][0] <= i
}

// endsName is endsMention, which a fence that opens a block passes
// too: it ends the name as the end of a line would, and the name is a
// mention beside the block.
func endsName(text string, end int) bool {
	return endsMention(text, end) || mrkdwn.OpensBlock(text[end:])
}

// textMentions says where a mention in one text is text.
type textMentions struct {
	text  string
	spans [][2]int // codeAndLinks(text)
}

func textMentionsOf(text string) textMentions {
	return textMentions{text, codeAndLinks(text)}
}

// endsAt reports whether one of spans, which are in the order of the
// text, ends right before byte i.
func endsAt(spans [][2]int, i int) bool {
	n := sort.Search(len(spans), func(n int) bool { return spans[n][1] >= i })
	return n < len(spans) && spans[n][1] == i
}

// ifMention is typed, the name MentionsForEdit writes for the token at
// byte i, or "" where the name would be sent as text: inside a word, in
// code, in a link or right after one. A link that stops at the token
// can go on through the name (https://social.example#<@U1> is a link
// and a mention, and https://social.example#@owen one link), so what
// the token touches, the text around it up to white space, is read
// with the name written in the token's place, as a send would read it.
// It is read for each token: the whole line would cost a long line of
// mentions the square of its length.
func (t textMentions) ifMention(i int, typed string) string {
	if typed == "" || mentionInWord(t.text, i) || inSpans(t.spans, i) || endsAt(t.spans, i) {
		return ""
	}
	const space = " \n\t"
	end := i + strings.IndexByte(t.text[i:], '>') + 1
	from := strings.LastIndexAny(t.text[:i], space) + 1
	to := end + strings.IndexAny(t.text[end:]+"\n", space)
	if slices.Contains(textTriggers(t.text[from:i]+typed+t.text[end:to]), i-from) {
		return ""
	}
	return typed
}

// textTriggers is where the @ and # of text are text whatever name
// follows them: in code, in a link, and right after a link. A link
// ends right before a name when it ends there in the text with the
// name's token written, and every token starts with "<": text is read
// once more with a "<" in place of each @ and # that follows something
// other than white space, and such a one is text where a link ends at
// it. (social.example/@owen as typed holds no link, and its token made
// one of social.example/.)
func textTriggers(text string) []int {
	// Code has a tick, and a link a dot, a colon or the "(" of
	// [text](address).
	if !strings.ContainsAny(text, "@#") || !strings.ContainsAny(text, "`.:(") {
		return nil
	}
	spans := codeAndLinks(text)
	var at, after []int
	for i := 0; i < len(text); i++ {
		if text[i] != '@' && text[i] != '#' {
			continue
		}
		if inSpans(spans, i) {
			at = append(at, i)
		} else if i > 0 && strings.IndexByte(" \n\t", text[i-1]) < 0 && !mentionInWord(text, i) {
			after = append(after, i)
		}
	}
	if len(after) == 0 {
		return at
	}
	token := []byte(text)
	for _, i := range after {
		token[i] = '<'
	}
	_, links := mrkdwn.CodeAndLinkSpans(string(token))
	for _, i := range after {
		if endsAt(links, i) {
			at = append(at, i)
		}
	}
	sort.Ints(at)
	return at
}

// hideTextMentions hides from TranslateMentionsForSend the @ and # of
// text that are text whatever name follows (textTriggers): it gives
// text with each of them swapped for a rune text does not hold, so that
// no name is found there, and show, which puts them back in the
// translated text. They are found once, in the text as typed: what
// TranslateMentionsForSend writes moves every byte after it.
func hideTextMentions(text string) (hidden string, show func(string) string) {
	show = func(s string) string { return s }
	at := textTriggers(text)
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

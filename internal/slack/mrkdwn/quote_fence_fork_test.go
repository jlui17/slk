package mrkdwn

import (
	"strconv"
	"strings"
	"testing"

	"github.com/slack-go/slack"
)

func jsonQuote(depth int, text string) string {
	border := ""
	if depth > 1 {
		border = `,"border":` + strconv.Itoa(depth-1)
	}
	return `{"type":"rich_text_quote","elements":[` + jsonText(text) + `]` + border + `}`
}

func jsonPreIn(depth int, s string) string {
	return `{"type":"rich_text_preformatted","elements":[` + jsonText(s) + `],"border":` + strconv.Itoa(depth) + `}`
}

func jsonBulletIn(depth int, text string) string {
	return `{"type":"rich_text_list","elements":[` + jsonSection(jsonText(text)) + `],"style":"bullet","indent":0,"border":` + strconv.Itoa(depth) + `,"offset":0}`
}

// A quote's line is in the quote to its end. A fence opened after text
// on it is code in the quote, and the text after a closing fence stays
// in the quote. Before, the block was sent with no border and the text
// after it as a paragraph: part of what he quoted went out as his own
// words, beside the quote.
func TestAQuotesLineStaysInTheQuoteToItsEnd(t *testing.T) {
	for _, c := range []struct {
		in   string
		want []string
	}{
		// Was: quote "a ", code x with no border, paragraph " b", quote "c".
		{"> a ```x``` b\n> c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b\nc")}},
		// The code is what is between the fences, as typed, the "> "
		// of its lines included: a fenced block's text is never parsed.
		// Was: code with no border, paragraph " end".
		{"> see ```\n> code\n> ``` end\n> after", []string{jsonQuote(1, "see "), jsonPreIn(1, "> code\n> "), jsonQuote(1, " end\nafter")}},
		// Two quotes deep. Was: code with no border, paragraph " b".
		{"> > a ```x``` b\n> > c", []string{jsonQuote(2, "a "), jsonPreIn(2, "x"), jsonQuote(2, " b\nc")}},
		// The block ends the line: the next quoted line is its own.
		{"> a ```x```\n> c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, "c")}},
		{"> a ```x```", []string{jsonQuote(1, "a "), jsonPreIn(1, "x")}},
		// Two blocks on the line, with text between them and with none.
		{"> a ```x``` b ```y``` c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b "), jsonPreIn(1, "y"), jsonQuote(1, " c")}},
		{"> a ```x``````y``` c\n> d", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonPreIn(1, "y"), jsonQuote(1, " c\nd")}},
		// A list item in a quote. Was: code with no border, paragraph " y".
		{"> - item ```x``` y\n> z", []string{jsonBulletIn(1, "item "), jsonPreIn(1, "x"), jsonQuote(1, " y\nz")}},
		// Text after a block opened after text starts no list item
		// (TestFenceAfterTextHoldsTextAndItsLineGoesOn), in a quote too.
		{"> a ```x``` - b\n> c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " - b\nc")}},
		// A fence that starts the quote's line was a quoted block
		// already (upstream's); the text after it was a paragraph.
		{"> ```x``` b\n> c", []string{jsonPreIn(1, "x"), jsonQuote(1, " b\nc")}},
		{"> ```\na\n``` tail\n> b", []string{jsonPreIn(1, "a"), jsonQuote(1, " tail\nb")}},
		{"> > ```x``` b", []string{jsonPreIn(2, "x"), jsonQuote(2, " b")}},
		{"> ```x``` ```y``` z", []string{jsonPreIn(1, "x"), jsonQuote(1, " "), jsonPreIn(1, "y"), jsonQuote(1, " z")}},
		// After a fence at a line's start the text is parsed as a
		// line's start, so " - b" is a list item: in the quote.
		{"> ```x``` - b\n> c", []string{jsonPreIn(1, "x"), jsonBulletIn(1, "b"), jsonQuote(1, "c")}},
		{"> ```x```", []string{jsonPreIn(1, "x")}},
		{"> ```x```\n", []string{jsonPreIn(1, "x")}},
		// A fence nothing closes is text, in the quote.
		{"> a ```x\n> b", []string{jsonQuote(1, "a ```x\nb")}},
	} {
		if got, want := mustJSON(Convert(c.in)), asJSONWrites(blockOf(c.want...)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
		for _, e := range Convert(c.in).Elements {
			if !inAQuote(e) {
				t.Errorf("Convert(%q) sends a %T outside the quote, as his own words", c.in, e)
			}
		}
	}
}

// asJSONWrites is s with ">" as encoding/json writes it in a string.
func asJSONWrites(s string) string { return strings.ReplaceAll(s, ">", `\u003e`) }

func inAQuote(e slack.RichTextElement) bool {
	switch v := e.(type) {
	case *slack.RichTextQuote:
		return true
	case *slack.RichTextPreformatted:
		return v.Border > 0
	case *slack.RichTextList:
		return v.Border > 0
	}
	return false
}

// What is on no quote's line stays out of the quote: the line after a
// quote's and the line before it.
func TestWhatIsOnNoQuotesLineStaysOutOfTheQuote(t *testing.T) {
	link := `{"type":"link","url":"http://e.com","text":"l ` + "```x```" + ` m"}`
	for _, c := range []struct {
		in   string
		want []string
	}{
		// The line after the quote's is not in it.
		{"> a ```x``` b\nc", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b"), jsonSection(jsonText("c"))}},
		{"```x``` b\n> c", []string{jsonPre("x"), jsonSection(jsonText(" b\n")), jsonQuote(1, "c")}},
		{"a ```x``` b\n> c ```y``` d", []string{jsonSection(jsonText("a ")), jsonPre("x"), jsonSection(jsonText(" b\n")), jsonQuote(1, "c "), jsonPreIn(1, "y"), jsonQuote(1, " d")}},
		// A block that starts a quote's line is the quote's whole, its
		// closing line too (a choice, docs/fork.md): the text after the
		// closing fence is in the quote, and the line below is not.
		{"> ```\ncode\n``` my own reply\nnext", []string{jsonPreIn(1, "code"), jsonQuote(1, " my own reply"), jsonSection(jsonText("next"))}},
		// A guard, sent the same before: untilFence meets the fences in
		// the link's label in a run that is then read as the link, and
		// nothing of that is left to quote the block below.
		{"> a <http://e.com|l ```x``` m> b\n```y``` c", []string{
			`{"type":"rich_text_quote","elements":[` + jsonText("a ") + `,` + link + `,` + jsonText(" b") + `]}`, jsonPre("y"), jsonSection(jsonText(" c")),
		}},
	} {
		if got, want := mustJSON(Convert(c.in)), blockOf(c.want...); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
	}
}

// A quote's line ends at its line break, and a line break is never a
// quote of its own. The line break after the second block on a line is
// not read with that block, and of "\r\n" a block reads the "\r" alone:
// the break left was sent as a quote holding nothing else, and took
// the next quoted line's break with it. What is sent there is what was
// sent before a quote's line stayed in the quote, with the blocks in
// the quote.
func TestALineBreakAfterAQuotesBlockIsNoQuote(t *testing.T) {
	br := func(s string) string { return jsonSection(jsonText(s)) }
	for _, c := range []struct {
		in   string
		want []string
	}{
		{"> a ```x``````y```\nd", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonPreIn(1, "y"), br("\nd")}},
		{"> a ```x``````y```\n> d", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonPreIn(1, "y"), br("\n"), jsonQuote(1, "d")}},
		{"> a ```x``````y```\n", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonPreIn(1, "y"), br("\n")}},
		{"> a ```x``````y```\n\nd", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonPreIn(1, "y"), br("\n\nd")}},
		{"> a ```x``````y```\r\n> d", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonPreIn(1, "y"), br("\r\n"), jsonQuote(1, "d")}},
		{"> ```x```\r\nc", []string{jsonPreIn(1, "x"), br("\nc")}},
		{"> ```x```\r\n> c", []string{jsonPreIn(1, "x"), br("\n"), jsonQuote(1, "c")}},
		{"> a ```x```\r\n> c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), br("\n"), jsonQuote(1, "c")}},
	} {
		if got, want := mustJSON(Convert(c.in)), asJSONWrites(blockOf(c.want...)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
	}
}

// The text after a block on a quote's line ends at the line's break
// whole, "\r\n" too: the next quoted line joins it, and no "\n" is left
// to start the paragraph below, as with "\n".
func TestAQuotesLineEndsAtBothCharactersOfItsLineBreak(t *testing.T) {
	for _, c := range []struct {
		in   string
		want []string
	}{
		{"> a ```x``` b\r\n> c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b\nc")}},
		{"> ```x``` b\r\n> c", []string{jsonPreIn(1, "x"), jsonQuote(1, " b\nc")}},
		{"> a ```x``` b\r\nc", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b"), jsonSection(jsonText("c"))}},
		{"> ```x``` b\r\nc", []string{jsonPreIn(1, "x"), jsonQuote(1, " b"), jsonSection(jsonText("c"))}},
		// The blank line below is the sender's own, as typed.
		{"> a ```x``` b\r\n\r\nc", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b"), jsonSection(jsonText("\r\nc"))}},
		{"> a ```x``` b\n\nc", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b"), jsonSection(jsonText("\nc"))}},
	} {
		if got, want := mustJSON(Convert(c.in)), asJSONWrites(blockOf(c.want...)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
	}
}

// "\r" alone ends a line as "\n" does (upstream's lexer reads each as a
// line break), after a block too: what follows is the next line. It is
// in the quote only where it starts with ">", and a list item's marker
// starts an item. The place after "\r" is past column 0, which was
// taken for the block's line: the next line's words were sent in the
// quote, and "- item" as text.
func TestALineAfterABlockAndACarriageReturnIsTheNextLine(t *testing.T) {
	for _, c := range []struct {
		in   string
		want []string
	}{
		{"> ```x```\rc", []string{jsonPreIn(1, "x"), jsonSection(jsonText("c"))}},
		{"> a ```x```\rc", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonSection(jsonText("c"))}},
		{"> a ```x```\r> c", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, "c")}},
		{"> a ```x``` b\rc", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonQuote(1, " b"), jsonSection(jsonText("c"))}},
		{"> a ```x```\r- item", []string{jsonQuote(1, "a "), jsonPreIn(1, "x"), jsonList("bullet", jsonSection(jsonText("item")))}},
		{"a ```x```\r- item", []string{jsonSection(jsonText("a ")), jsonPre("x"), jsonList("bullet", jsonSection(jsonText("item")))}},
		{"a ```x```\r> c", []string{jsonSection(jsonText("a ")), jsonPre("x"), jsonQuote(1, "c")}},
	} {
		if got, want := mustJSON(Convert(c.in)), asJSONWrites(blockOf(c.want...)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
	}
}

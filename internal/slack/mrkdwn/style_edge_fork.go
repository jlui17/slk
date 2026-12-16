package mrkdwn

import (
	"strings"

	"github.com/slack-go/slack"
)

// StyleEdge is the invisible character the edit box writes between a
// style marker and a word rune it touches, as in
// "un<StyleEdge>*believ*<StyleEdge>able". Convert, like Slack's mrkdwn,
// opens a style only at the start of the text or after a non-word rune,
// and closes one before a non-word rune, so without it a style that
// starts or ends inside a word (which the Slack app can write) comes
// back from an edit as literal markers. The lexer reads StyleEdge as
// punctuation, which lets the marker beside it open or close, and
// Convert drops every StyleEdge from the block, wherever it sits, so
// none reaches Slack.
//
// It is U+FEFF (zero width no-break space, the byte-order mark): no one
// types one on purpose, and a byte-order mark pasted in mid-text is
// better dropped anyway. Not U+200B, which people type inside a name or
// a link to keep it from pinging or unfurling, and which Convert leaves
// as upstream does. Why not U+2060 or U+2063: see
// internal/ui/compose/style_edge_cursor_fork_test.go.
const StyleEdge = "\ufeff"

// The lexer's rune classes (lex in lexer.go); IsWordRune must agree with them.
const (
	lexSpaceChars   = " \t\f"
	lexNewlineChars = "\n\r"
	lexPunctChars   = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~" + StyleEdge
)

// IsWordRune reports whether Convert reads r as part of a word, where a
// style marker next to it neither opens nor closes. Letters and digits
// are, and so is every rune outside ASCII (a zero-width space and emoji
// included) but StyleEdge.
func IsWordRune(r rune) bool {
	return !strings.ContainsRune(lexSpaceChars+lexNewlineChars+lexPunctChars, r)
}

// dropStyleEdges removes every StyleEdge from block: from its text,
// links and emoji, along with the elements that held nothing else. A
// block with none comes back untouched.
func dropStyleEdges(block *slack.RichTextBlock) *slack.RichTextBlock {
	if block == nil {
		return block
	}
	elements := block.Elements[:0:0]
	for _, e := range block.Elements {
		switch v := e.(type) {
		case *slack.RichTextSection:
			if v.Elements = dropStyleEdgesInline(v.Elements); len(v.Elements) == 0 {
				continue
			}
		case *slack.RichTextQuote:
			if v.Elements = dropStyleEdgesInline(v.Elements); len(v.Elements) == 0 {
				continue
			}
		case *slack.RichTextPreformatted:
			if v.Elements = dropStyleEdgesInline(v.Elements); len(v.Elements) == 0 {
				continue
			}
		case *slack.RichTextList:
			for _, item := range v.Elements {
				if sec, ok := item.(*slack.RichTextSection); ok {
					sec.Elements = dropStyleEdgesInline(sec.Elements)
				}
			}
		}
		elements = append(elements, e)
	}
	block.Elements = elements
	return block
}

// dropStyleEdgesInline strips StyleEdge from each inline element,
// drops text left empty, and merges the text runs that now touch.
// Elements that hold no token come back as they are.
func dropStyleEdgesInline(elements []slack.RichTextSectionElement) []slack.RichTextSectionElement {
	found := false
	strip := func(s *string) {
		if strings.Contains(*s, StyleEdge) {
			*s = strings.ReplaceAll(*s, StyleEdge, "")
			found = true
		}
	}
	var out []slack.RichTextSectionElement
	for _, e := range elements {
		switch v := e.(type) {
		case *slack.RichTextSectionTextElement:
			if strip(&v.Text); v.Text == "" {
				continue
			}
		case *slack.RichTextSectionLinkElement:
			strip(&v.URL)
			strip(&v.Text)
		case *slack.RichTextSectionEmojiElement:
			strip(&v.Name)
		}
		out = append(out, e)
	}
	if !found {
		return elements
	}
	return mergeSectionElementsLinear(out...)
}

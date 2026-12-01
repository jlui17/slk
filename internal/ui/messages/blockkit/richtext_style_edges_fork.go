package blockkit

import (
	"strings"
	"unicode/utf8"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/slack/mrkdwn"
)

// MarkStyleEdges returns a copy of rt that RichTextToMrkdwnUser writes
// with mrkdwn.StyleEdge between each style marker and a word rune it
// touches: bold "believ" inside "unbelievable" reads
// "un<StyleEdge>*believ*<StyleEdge>able", which mrkdwn.Convert turns
// back into the same bold run where it would keep "un*believ*able" as
// literal text. Only the edit box seeds from it; rt is not changed.
func MarkStyleEdges(rt RichTextBlock) RichTextBlock {
	elems := mrkdwn.Merge(rt.Elements)
	out := make([]slack.RichTextElement, len(elems))
	for i, e := range elems {
		switch v := e.(type) {
		case *slack.RichTextSection:
			c := *v
			c.Elements = markStyleEdgesInline(v.Elements)
			out[i] = &c
		case *slack.RichTextQuote:
			c := *v
			c.Elements = markStyleEdgesInline(v.Elements)
			out[i] = &c
		case *slack.RichTextList:
			c := *v
			c.Elements = make([]slack.RichTextElement, len(v.Elements))
			for j, item := range v.Elements {
				if sec, ok := item.(*slack.RichTextSection); ok {
					cs := *sec
					cs.Elements = markStyleEdgesInline(sec.Elements)
					item = &cs
				}
				c.Elements[j] = item
			}
			out[i] = &c
		default:
			out[i] = e
		}
	}
	return RichTextBlock{Elements: out}
}

// markStyleEdgesInline puts a mrkdwn.StyleEdge text element between
// two neighbours where one's composer text ends or starts with a style
// marker and the other's touches it with a word rune.
func markStyleEdgesInline(elements []slack.RichTextSectionElement) []slack.RichTextSectionElement {
	out := make([]slack.RichTextSectionElement, 0, len(elements))
	for i, e := range elements {
		if i > 0 && styleMeetsWord(elements[i-1], e) {
			out = append(out, slack.NewRichTextSectionTextElement(mrkdwn.StyleEdge, nil))
		}
		out = append(out, e)
	}
	return out
}

// styleMeetsWord reports whether a's composer text followed by b's puts
// a style marker against a word rune.
func styleMeetsWord(a, b slack.RichTextSectionElement) bool {
	before, after := inlineToMarkdown(a), inlineToMarkdown(b)
	last, _ := utf8.DecodeLastRuneInString(before)
	first, _ := utf8.DecodeRuneInString(after)
	isMarker := func(r rune) bool { return strings.ContainsRune("*_~`", r) }
	isWord := func(r rune) bool { return r != utf8.RuneError && mrkdwn.IsWordRune(r) }
	return styleMarked(a) && isMarker(last) && isWord(first) ||
		isWord(last) && styleMarked(b) && isMarker(first)
}

func hasStyle(s *slack.RichTextSectionTextStyle) bool {
	return s != nil && (s.Bold || s.Italic || s.Strike || s.Code)
}

// styleMarked reports whether inlineToMarkdown wraps e in style markers.
func styleMarked(e slack.RichTextSectionElement) bool {
	switch v := e.(type) {
	case *slack.RichTextSectionTextElement:
		return hasStyle(v.Style)
	case *slack.RichTextSectionLinkElement:
		return v.Style != nil && (v.Style.Bold || v.Style.Italic || v.Style.Strike)
	}
	return false
}

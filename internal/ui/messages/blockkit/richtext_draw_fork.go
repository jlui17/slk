package blockkit

import (
	"strings"

	"github.com/slack-go/slack"
)

// RichTextToDrawnMrkdwn is RichTextToMrkdwn for drawing: the mrkdwn the
// panes render, copy and pick links from. It differs where Slack draws
// what mrkdwn cannot say: list items behind Slack's heads (listHeads:
// •, ◦, ▪ and 1., a., i., a nested list under its parent's text), a
// quote's lists inside the quote (withQuoteBorder), a fence's language
// (withFenceLanguage), one marker pair around a styled phrase with a
// zero-width space where a style meets a word (runsToMrkdwn), and
// literal < > & escaped. RichTextToMrkdwn stays upstream's: it is the
// text slk sends with a message, which notifications and search show.
func RichTextToDrawnMrkdwn(rt RichTextBlock) string {
	if len(rt.Elements) == 0 {
		return ""
	}
	// Not upstream's mrkdwn.Merge: it runs neighbouring sections
	// together with no break, where Slack draws each on its own row.
	elems := rt.Elements
	heads := listHeads(elems)
	parts := make([]string, 0, len(elems))
	for _, e := range elems {
		switch v := e.(type) {
		case *slack.RichTextSection:
			parts = append(parts, strings.TrimSuffix(runsToMrkdwn(v.Elements), "\n"))
		case *slack.RichTextList:
			parts = append(parts, withQuoteBorder(drawnListToMrkdwn(v, heads[v]), v.Border))
		case *slack.RichTextPreformatted:
			// A bordered fence stays a fence: a "> " on its lines would
			// stop it being one.
			parts = append(parts, withFenceLanguage("```\n"+drawnPreformattedToMrkdwn(v.Elements)+"\n```", v.Language))
		case *slack.RichTextQuote:
			parts = append(parts, drawnQuoteToMrkdwn(*v))
		}
	}
	return strings.Join(parts, "\n")
}

// drawnInlineToMrkdwn is inlineToMrkdwn with literal < > & in text
// escaped, so they draw as typed.
func drawnInlineToMrkdwn(e slack.RichTextSectionElement) string {
	if v, ok := e.(*slack.RichTextSectionTextElement); ok {
		return textToMrkdwn(escapeLiteralText(v.Text), v.Style)
	}
	return inlineToMrkdwn(e)
}

// drawnListToMrkdwn emits a rich_text_list as one line per item, each
// behind its head from listHeads, an item's later lines under its text.
func drawnListToMrkdwn(l *slack.RichTextList, heads []string) string {
	lines := make([]string, 0, len(l.Elements))
	for i, child := range l.Elements {
		body := ""
		if sec, ok := child.(*slack.RichTextSection); ok {
			body = strings.Trim(runsToMrkdwn(sec.Elements), "\n")
			body = strings.ReplaceAll(body, "\n", "\n"+strings.Repeat(" ", len([]rune(heads[i]))))
		}
		lines = append(lines, heads[i]+body)
	}
	return strings.Join(lines, "\n")
}

func drawnPreformattedToMrkdwn(elements []slack.RichTextSectionElement) string {
	var b strings.Builder
	for _, e := range elements {
		switch v := e.(type) {
		case *slack.RichTextSectionTextElement:
			b.WriteString(escapeLiteralText(v.Text))
		case *slack.RichTextSectionLinkElement:
			b.WriteString(v.URL)
		case *slack.RichTextSectionUnknownElement:
			if m, ok := linkMention(v); ok {
				b.WriteString(m.URL)
			}
		}
	}
	return b.String()
}

func drawnQuoteToMrkdwn(quote slack.RichTextQuote) string {
	lines := strings.Split(runsToMrkdwn(quote.Elements), "\n")
	marker := strings.Repeat("> ", quote.Border+1)
	for i, l := range lines {
		lines[i] = marker + l
	}
	return strings.Join(lines, "\n")
}

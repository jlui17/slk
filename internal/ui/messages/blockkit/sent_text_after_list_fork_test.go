package blockkit

import (
	"fmt"
	"slices"
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/slack/mrkdwn"
)

// elementKind names a rich_text element by its Slack type.
func elementKind(e slack.RichTextElement) string {
	switch e.(type) {
	case *slack.RichTextSection:
		return "section"
	case *slack.RichTextList:
		return "list"
	case *slack.RichTextPreformatted:
		return "preformatted"
	case *slack.RichTextQuote:
		return "quote"
	}
	return fmt.Sprintf("%T", e)
}

// lastListItemText is the text of the last item of the last list in the
// block: where the bug glued the next block on.
func lastListItemText(t *testing.T, blk *slack.RichTextBlock) string {
	t.Helper()
	var last *slack.RichTextList
	for _, e := range blk.Elements {
		if l, ok := e.(*slack.RichTextList); ok {
			last = l
		}
	}
	if last == nil || len(last.Elements) == 0 {
		t.Fatalf("block has no list with items: %v", blk.Elements)
	}
	item, ok := last.Elements[len(last.Elements)-1].(*slack.RichTextSection)
	if !ok {
		t.Fatalf("last list item is %T, want a section", last.Elements[len(last.Elements)-1])
	}
	var text string
	for _, el := range item.Elements {
		if te, ok := el.(*slack.RichTextSectionTextElement); ok {
			text += te.Text
		}
	}
	return text
}

// For text a user types, the text slk sends to Slack puts a block after a
// list on its own line, and never runs it into the list's last item. It
// calls the two functions the send path calls (Client.postMessage), in its
// order: mrkdwn.Convert for the block, then RichTextToMrkdwn for the text.
func TestSentTextAfterListKeepsItsLine(t *testing.T) {
	cases := []struct {
		name, in string
		// wantText is the text sent to Slack: the block after the list
		// starts on its own line, after the user's blank line when there
		// was one.
		wantText string
		// wantKinds are the block's elements in order: the block after
		// the list is an element of its own.
		wantKinds []string
		// wantLastItem is the last item of the last list, unchanged by
		// what follows it.
		wantLastItem string
	}{
		{
			"nested list then paragraph",
			"intro line:\n\n- first item\n- second item\n  - nested item ends here.\n\nclosing paragraph",
			"intro line:\n\n- first item\n- second item\n  - nested item ends here.\n\nclosing paragraph",
			[]string{"section", "list", "list", "section"},
			"nested item ends here.",
		},
		{
			"list then paragraph",
			"- one\n- two\n\nclosing paragraph",
			"- one\n- two\n\nclosing paragraph",
			[]string{"list", "section"},
			"two",
		},
		{
			"ordered list then paragraph",
			"1. one\n2. two\n\nclosing paragraph",
			"1. one\n2. two\n\nclosing paragraph",
			[]string{"list", "section"},
			"two",
		},
		{
			"list then code block",
			"- one\n- two\n\n```\ncode\n```",
			"- one\n- two\n\n```\ncode\n```",
			[]string{"list", "section", "preformatted"},
			"two",
		},
		{
			"list then quote",
			"- one\n- two\n\n> quote",
			"- one\n- two\n\n> quote",
			[]string{"list", "section", "quote"},
			"two",
		},
		{
			// The line without a blank line is a paragraph of its own in
			// the block, not a continuation of the last item as the old
			// converter made it. upstream's tests do not pin this case,
			// so whether Slack's own client does the same for the same
			// typed text is not known.
			"list then line without blank line",
			"- one\n- two\nclosing paragraph",
			"- one\n- two\nclosing paragraph",
			[]string{"list", "section"},
			"two",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			blk := mrkdwn.Convert(c.in)
			if blk == nil {
				t.Fatal("Convert returned nil")
			}
			if got := RichTextToMrkdwn(RichTextBlock{Elements: blk.Elements}); got != c.wantText {
				t.Errorf("text = %q, want %q", got, c.wantText)
			}
			var kinds []string
			for _, e := range blk.Elements {
				kinds = append(kinds, elementKind(e))
			}
			if !slices.Equal(kinds, c.wantKinds) {
				t.Errorf("block elements = %v, want %v", kinds, c.wantKinds)
			}
			if got := lastListItemText(t, blk); got != c.wantLastItem {
				t.Errorf("last list item = %q, want %q", got, c.wantLastItem)
			}
		})
	}
}

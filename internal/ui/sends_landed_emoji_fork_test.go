package ui

import (
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// A box of the page sends an emoji as its character (richview.js), and
// Slack's copy of a message may name it, in its blocks or its text: the
// two read the same, whichever side holds the name.
func TestSaidSame_AnEmojiAndItsNameReadTheSame(t *testing.T) {
	section := func(els ...slack.RichTextSectionElement) []blockkit.Block {
		return blockkit.ParseSent(slack.NewRichTextBlock("", slack.NewRichTextSection(els...)))
	}
	named := section(slack.NewRichTextSectionEmojiElement("smile", 0, nil), slack.NewRichTextSectionTextElement(" hi", nil))
	drawn := section(slack.NewRichTextSectionTextElement("😄 hi", nil))
	for _, tt := range []struct {
		name, sent string
		echo       messages.MessageItem
		want       bool
	}{
		{"the character sent, Slack's blocks name the emoji", "😄 hi", messages.MessageItem{Text: ":smile: hi", Blocks: named}, true},
		{"the character sent, Slack's text names the emoji", "😄 hi", messages.MessageItem{Text: ":smile: hi"}, true},
		{"the name sent, Slack's blocks hold the character", ":smile: hi", messages.MessageItem{Text: "😄 hi", Blocks: drawn}, true},
		{"the name sent, Slack's text holds the character", ":smile: hi", messages.MessageItem{Text: "😄 hi"}, true},
		{"the character sent, Slack's copy as it was sent", "😄 hi", messages.MessageItem{Text: ":smile: hi", Blocks: drawn}, true},
		{"the name sent, Slack's copy names it", ":smile: hi", messages.MessageItem{Text: ":smile: hi", Blocks: named}, true},
		{"another name of the same emoji", "👍 ok", messages.MessageItem{Text: ":thumbsup: ok"}, true},
		{"an emoji with a skin tone", "👋🏼 hi", messages.MessageItem{Text: ":wave::skin-tone-3: hi"}, true},
		{"another emoji", "😄 hi", messages.MessageItem{Text: ":tada: hi"}, false},
		{"a name slk does not know stays a name", ":shipit: hi", messages.MessageItem{Text: "😄 hi"}, false},
	} {
		if got := saidSame(tt.sent, tt.echo); got != tt.want {
			t.Errorf("%s: saidSame(%q, Slack's copy %q) = %v, want %v", tt.name, tt.sent, messages.EditSource(tt.echo), got, tt.want)
		}
	}
}

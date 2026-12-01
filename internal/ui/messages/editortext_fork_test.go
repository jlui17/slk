package messages

import (
	"testing"

	"github.com/gammons/slk/internal/ui/messages/blockkit"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// The $EDITOR buffer holds upstream's mrkdwn of the rich text, in the
// body and in a forwarded message's attachment: "-" list markers,
// literal < > &, no zero-width space.
func TestMessageEditorText(t *testing.T) {
	rich := blockkittest.FromJSON(`[{"type":"rich_text","elements":[
		{"type":"rich_text_section","elements":[{"type":"text","text":"a < b & "},
			{"type":"text","text":"bo","style":{"bold":true}},{"type":"text","text":"ld\n"}]},
		{"type":"rich_text_list","style":"bullet","indent":0,"elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"item"}]}]}]}]`)
	const want = "a < b & *bo*ld\n- item"
	cases := []struct {
		name string
		msg  MessageItem
		want string
	}{
		{"the body", MessageItem{Text: "fallback", Blocks: rich}, want},
		{"a forward", MessageItem{LegacyAttachments: []blockkit.LegacyAttachment{{Blocks: rich}}}, want},
		{
			"a forward with a comment",
			MessageItem{Text: "look", LegacyAttachments: []blockkit.LegacyAttachment{{FromURL: "https://acme.slack.com/archives/C1/p1700000000000100", Blocks: rich}}},
			"look\n\n" + want,
		},
		{"text only", MessageItem{Text: "plain &lt;x&gt;"}, "plain &lt;x&gt;"},
	}
	for _, c := range cases {
		if got := MessageEditorText(c.msg); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

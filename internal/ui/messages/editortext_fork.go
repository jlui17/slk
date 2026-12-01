package messages

import "github.com/gammons/slk/internal/ui/messages/blockkit"

// MessageEditorText is the text "open the message in $EDITOR" shows:
// MessageCopyText as upstream has it, its rich text read by upstream's
// blockkit.RichTextToMrkdwn rather than as the panes draw it
// (MessageTextSource). A text buffer wants "-" list markers and the
// literal < > &, not the drawn • and ◦ heads, &lt; and the zero-width
// spaces where a style meets a word.
func MessageEditorText(msg MessageItem) string {
	msg.Text = richTextOr(msg.Blocks, msg.Text)
	msg.Blocks = nil
	atts := make([]blockkit.LegacyAttachment, len(msg.LegacyAttachments))
	for i, la := range msg.LegacyAttachments {
		if la.Text == "" {
			la.Text = richTextOr(la.Blocks, "")
		}
		atts[i] = la
	}
	msg.LegacyAttachments = atts
	return MessageCopyText(msg)
}

// richTextOr is the mrkdwn of the first rich_text block in bs that has
// any, as upstream's RichTextToMrkdwn writes it, else fallback.
func richTextOr(bs []blockkit.Block, fallback string) string {
	for _, b := range bs {
		if rt, ok := b.(blockkit.RichTextBlock); ok {
			if md := blockkit.RichTextToMrkdwn(rt); md != "" {
				return md
			}
		}
	}
	return fallback
}

package blockkit

import "github.com/slack-go/slack"

// ParseSent parses the rich_text block slk sent with a message of its
// own, so slk's copy draws from the block Slack stores for it rather
// than from the mrkdwn fallback text. nil (an empty message) gives nil.
func ParseSent(b *slack.RichTextBlock) []Block {
	if b == nil {
		return nil
	}
	return Parse(slack.Blocks{BlockSet: []slack.Block{b}})
}

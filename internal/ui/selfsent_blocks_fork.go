package ui

import (
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// convertForPlaceholder converts what the user typed the way the send
// does (client.postMessage): the mrkdwn fallback text, and the blocks of
// the rich_text block that goes out with it. The placeholder draws from
// the blocks, as the sent copy and a fresh load of the message do.
func convertForPlaceholder(text string) (string, []blockkit.Block) {
	mr, block := mrkdwn.Convert(text)
	return mr, blockkit.ParseSent(block)
}

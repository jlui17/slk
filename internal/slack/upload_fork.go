package slackclient

import (
	"fmt"

	"github.com/slack-go/slack"
)

// checkAllShared fails a files.completeUploadExternal that Slack
// answered with fewer files than it was sent, so the send does not read
// "Sent" with files missing.
func checkAllShared(shared, sent []slack.FileSummary) error {
	if len(shared) != len(sent) {
		return fmt.Errorf("sharing files: Slack shared %d of %d", len(shared), len(sent))
	}
	return nil
}

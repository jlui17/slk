package ui

import "errors"

// slackSaid is what Slack said of a call that failed, as the page says
// it in a sentence of its own ("Slack did not take the reply
// (channel_not_found)."): the text of the last error in err's chain.
// slk's client puts its own words for what it was doing before Slack's
// ("sending reply: channel_not_found"), and the sentence already says
// what was being done. The last error is Slack's code when Slack
// answered, and the cause (a timeout, no network) when it did not.
//
// The terminal's toasts are upstream's and keep the client's words
// ("Send failed: sending reply: channel_not_found"), so a sentence the
// page takes from a toast keeps them too.
func slackSaid(err error) string {
	for inner := errors.Unwrap(err); inner != nil; inner = errors.Unwrap(err) {
		err = inner
	}
	return err.Error()
}

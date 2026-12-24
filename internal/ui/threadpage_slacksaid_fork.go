package ui

import (
	"errors"

	"github.com/gammons/slk/internal/slackbody"
)

// slackSaid is what Slack said of a call that failed, as the page says
// it in a sentence of its own ("Slack did not take the reply
// (channel_not_found)."): the text of the last error in err's chain.
// slk's client puts its own words for what it was doing before Slack's
// ("sending reply: channel_not_found"), and the sentence already says
// what was being done. The last error is Slack's code when Slack
// answered, and the cause (a timeout, no network) when it did not.
//
// Some calls of the client check Slack's answer themselves and write the
// refusal as one text, method, code and the answer's body
// ("blocks.actions: kiosk_closed (body={...})"), with nothing to unwrap:
// of that text Slack's code alone is said (slackbody.Code). The body can
// hold what Slack echoed back of the request.
//
// The terminal's toasts are upstream's and keep the client's words
// ("Send failed: sending reply: channel_not_found"), so a sentence the
// page takes from a toast keeps them too, without any body
// (pageSafeText).
func slackSaid(err error) string {
	for inner := errors.Unwrap(err); inner != nil; inner = errors.Unwrap(err) {
		err = inner
	}
	return slackbody.Code(err.Error())
}

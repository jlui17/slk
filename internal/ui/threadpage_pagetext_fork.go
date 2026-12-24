package ui

import (
	"regexp"

	"github.com/gammons/slk/internal/slackbody"
	"github.com/gammons/slk/internal/slacktoken"
)

// What slk tells the page of an error names no path of this machine and
// no Slack token: the page is a browser tab, and the errors slk passes
// on (the operating system's, Slack's) may carry either. Slack's ids
// stay: the page's data holds them already. Every outcome and toast
// passes through pageSafeText on its way out (pageOutcomes,
// notePageToast), and so does an error a part shows in its own words
// (the pins dialog, the search's answer, the profile card, a form's
// footer, the pinned sidebar's status line).

// machinePath is an absolute or home path of two parts or more, at the
// start of the text or after a space, a quote, "(", "=" or ":". A
// sentence's closing period stays out of it.
var machinePath = regexp.MustCompile(`(^|[\s("'=:])~?/[^\s/"'()]+(/[^\s"'():,]*[^\s"'():,.])+`)

// pageSafeText is s with each path of the machine and each Slack token
// replaced by words saying what was there, and without the body of
// Slack's answer that the client puts in a refusal's text (slackbody):
// the body first, since it can hold either.
func pageSafeText(s string) string {
	return machinePath.ReplaceAllString(slacktoken.Mask(slackbody.Strip(s)), "${1}(a file on this machine)")
}

package ui

import "regexp"

// What slk tells the page in an outcome or a toast names no path of this
// machine and no Slack token: the page is a browser tab, and the errors
// slk passes on (the operating system's, Slack's) may carry either.
// Slack's ids stay: the page's data holds them already.

var (
	// machinePath is an absolute or home path of two parts or more, at
	// the start of the text or after a space, a quote, "(", "=" or ":".
	// A sentence's closing period stays out of it.
	machinePath = regexp.MustCompile(`(^|[\s("'=:])~?/[^\s/"'()]+(/[^\s"'():,]*[^\s"'():,.])+`)
	slackToken  = regexp.MustCompile(`\b(xox[a-z]|xapp)-[A-Za-z0-9-]+`)
)

// pageSafeText is s with each path of the machine and each Slack token
// replaced by words saying what was there.
func pageSafeText(s string) string {
	s = machinePath.ReplaceAllString(s, "${1}(a file on this machine)")
	return slackToken.ReplaceAllString(s, "(a Slack token)")
}

// Package slacktoken masks Slack's tokens and cookies in text slk is
// about to show or write: an error slk passes on (Slack's, the network's)
// may carry one, and a toast, the page or the debug log is no place for it.
package slacktoken

import "regexp"

// Masked is what Mask puts where a token was.
const Masked = "(a Slack token)"

// token is a token or cookie of Slack's, whole: its prefix, wherever it
// starts, then every letter, digit, "-", "_", "/", "+", "=", backslash
// and percent escape that follows. The d cookie is base64, which reaches
// an error raw, as a URL carries it, or as JSON text does ("/" as "\/",
// "+" as "\u002b"). A sentence's closing period and a closing quote stay
// out of it.
var token = regexp.MustCompile(`(xox[a-z]\.)?(xox[a-z]|xapp)-([A-Za-z0-9_/+=\\-]|%[0-9A-Fa-f]{2})+`)

// Mask is s with each Slack token and cookie replaced by Masked.
func Mask(s string) string {
	return token.ReplaceAllString(s, Masked)
}

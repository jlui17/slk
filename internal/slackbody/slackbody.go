// Package slackbody takes Slack's answer out of the errors slk's client
// makes of a call Slack refused. The client writes such an error as one
// text for the debug log, "blocks.actions: kiosk_closed
// (body={"ok":false,"error":"kiosk_closed"})": the method, Slack's code
// and the answer's body, which can hold what Slack echoed back of the
// request. What slk says to a reader holds Slack's code alone.
package slackbody

import (
	"regexp"
	"strings"
)

// The two ways the client writes a body: after the code, in brackets,
// and as a quoted value beside a quoted code.
const (
	bracketed = "(body="
	quoted    = `, body="`
	cutShort  = "...(truncated))" // the end of a body the client cut short
)

// Strip is s without each body the client put in it. A body whose end
// cannot be told (not JSON, or never closed) is taken to reach the last
// bracket of s, or its end: too much is cut before any of a body stays.
func Strip(s string) string {
	for {
		if at := strings.Index(s, bracketed); at >= 0 {
			s = strings.TrimRight(s[:at], " ") + s[bracketedEnd(s, at+len(bracketed)):]
		} else if at := strings.Index(s, quoted); at >= 0 {
			s = s[:at] + s[stringEnd(s, at+len(quoted)):]
		} else {
			return s
		}
	}
}

// refusal is the client's text of a refusal with its body gone: the
// method, then what Slack said.
var refusal = regexp.MustCompile(`^[A-Za-z][\w.]*: (.+)$`)

// noBody is the client's text of a refusal it writes with no body: one
// of the methods it writes that way, then Slack's code, at the end
// ("forwarding message: chat.shareMessage: restricted_action"). The
// methods are named one by one, as the client's source writes them
// (the tests in internal/slack/refusal_nobody_fork_test.go read them
// there): a cause that is no refusal holds colons too ("lookup
// slack.com: no such host"), so no shape of text is taken for one.
var noBody = regexp.MustCompile(`(?:^|: )(?:` + strings.Join([]string{
	// Written where the call is made.
	`chat\.shareMessage`, `client\.appCommands`, `users\.customStatus\.list`, `subteams\.info`, `client\.shouldReload: API error`,
	// Written by the client's error types, which wrap nothing:
	// DraftRejectedError, CommandRejectedError, AttachmentRejectedError.
	`drafts\.(?:list|create|update|delete)`, `chat\.command`, `chat\.deleteAttachment`,
}, "|") + `): ([a-z][a-z0-9_]*)$`)

// Code is Slack's own word in the client's error text s: what stands
// between the method and the body, or after one of the methods the
// client writes with no body. Any other text with no body is returned
// as it is, and one with no method before Slack's word without its
// body.
func Code(s string) string {
	stripped := Strip(s)
	if stripped == s {
		if m := noBody.FindStringSubmatch(s); m != nil {
			return m[1]
		}
		return s
	}
	if m := refusal.FindStringSubmatch(stripped); m != nil {
		return m[1]
	}
	return stripped
}

// bracketedEnd is where the text goes on after a bracketed body that
// starts at from: past the bracket that closes it.
func bracketedEnd(s string, from int) int {
	if end := jsonEnd(s, from); end < len(s) && s[end] == ')' {
		return end + 1
	}
	if at := strings.Index(s[from:], cutShort); at >= 0 {
		return from + at + len(cutShort)
	}
	if at := strings.LastIndex(s[from:], ")"); at >= 0 {
		return from + at + 1
	}
	return len(s)
}

// jsonEnd is the index after the JSON object or array that starts at
// from, or from when none starts there or it never closes.
func jsonEnd(s string, from int) int {
	depth := 0
	for i := from; i < len(s); i++ {
		switch s[i] {
		case '"':
			i = stringEnd(s, i+1) - 1
		case '{', '[':
			depth++
		case '}', ']':
			if depth--; depth == 0 {
				return i + 1
			}
		}
		if depth == 0 {
			return from
		}
	}
	return from
}

// stringEnd is the index after the quote that closes the string whose
// text starts at from, or the end of s when none does.
func stringEnd(s string, from int) int {
	for i := from; i < len(s); i++ {
		switch s[i] {
		case '\\':
			i++
		case '"':
			return i + 1
		}
	}
	return len(s)
}

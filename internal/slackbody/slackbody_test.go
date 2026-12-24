package slackbody

import (
	"strings"
	"testing"
)

func TestStripAndCode(t *testing.T) {
	long := `{"ok":false,"error":"kiosk_closed","echo":"` + strings.Repeat("a) (b", 120)
	for _, c := range []struct {
		name, text, strip, code string
	}{
		{"a refusal", `blocks.actions: kiosk_closed (body={"ok":false,"error":"kiosk_closed"})`, "blocks.actions: kiosk_closed", "kiosk_closed"},
		{"a body with brackets and quotes in it", `stars.add: not_allowed (body={"ok":false,"error":"not_allowed","echo":"he typed \") (body=x\" {","more":[{"a":")"}]})`, "stars.add: not_allowed", "not_allowed"},
		{"a body cut short", "views.close: gone (body=" + long[:512] + "...(truncated))", "views.close: gone", "gone"},
		{"a body that is no JSON", "conversations.mark: (body=<html>(502) Bad Gateway</html>)", "conversations.mark:", "conversations.mark:"},
		{"an empty body", "blocks.actions: kiosk_closed (body=)", "blocks.actions: kiosk_closed", "kiosk_closed"},
		{"no method before it", `parsing chat.deleteAttachment: no ok field (body={"x":1})`, "parsing chat.deleteAttachment: no ok field", "parsing chat.deleteAttachment: no ok field"},
		{"the client's quoted form", `users.prefs.get returned ok=false (error="not_authed", body="{\"ok\":false,\"error\":\"not_authed\",\"echo\":\"a \\\"b\\\" )\"}")`, `users.prefs.get returned ok=false (error="not_authed")`, `users.prefs.get returned ok=false (error="not_authed")`},
		{"in a sentence", `Slack did not take the press of Approve (blocks.actions: kiosk_closed (body={"ok":false,"error":"kiosk_closed"})).`, "Slack did not take the press of Approve (blocks.actions: kiosk_closed).", ""},
		{"two bodies", `first: a (body={"n":1}) then second: b (body={"n":2})`, "first: a then second: b", ""},
		{"no body", "ending snooze: snooze_not_active", "ending snooze: snooze_not_active", "ending snooze: snooze_not_active"},
		{"a body never closed", `blocks.actions: kiosk_closed (body={"ok":false,"echo":"secret`, "blocks.actions: kiosk_closed", "kiosk_closed"},
	} {
		if got := Strip(c.text); got != c.strip {
			t.Errorf("%s: Strip gave %q, want %q", c.name, got, c.strip)
		}
		if c.code == "" {
			continue
		}
		if got := Code(c.text); got != c.code {
			t.Errorf("%s: Code gave %q, want %q", c.name, got, c.code)
		}
	}
}

// The client writes some refusals with no body: the method, then
// Slack's code ("chat.shareMessage: restricted_action"). Code gives the
// code alone for those, by the methods the client writes that way, and
// leaves every other text as it is: a cause that is no refusal holds
// colons too.
func TestCodeOfARefusalWrittenWithNoBody(t *testing.T) {
	for text, want := range map[string]string{
		// What the client writes.
		"forwarding message: chat.shareMessage: restricted_action": "restricted_action",
		"chat.shareMessage: restricted_action":                     "restricted_action",
		"client.appCommands: not_authed":                           "not_authed",
		"users.customStatus.list: ratelimited":                     "ratelimited",
		"subteams.info: no_such_subteam":                           "no_such_subteam",
		"client.shouldReload: API error: invalid_auth":             "invalid_auth",
		// What its own error types write (DraftRejectedError and the like).
		"drafts.delete: draft_has_conflict":          "draft_has_conflict",
		"drafts.update: draft_already_sent":          "draft_already_sent",
		"chat.command: unknown_command":              "unknown_command",
		"chat.deleteAttachment: cant_delete_message": "cant_delete_message",
		// What it does not: causes, and texts that only look alike.
		"context deadline exceeded": "context deadline exceeded",
		`Post "https://slack.com/api/chat.shareMessage": context deadline exceeded`:     `Post "https://slack.com/api/chat.shareMessage": context deadline exceeded`,
		"dial tcp: lookup slack.com: no such host":                                      "dial tcp: lookup slack.com: no such host",
		"lookup files.slack.com: timeout":                                               "lookup files.slack.com: timeout",
		"read tcp 10.0.0.2:51234->3.4.5.6:443: i/o timeout":                             "read tcp 10.0.0.2:51234->3.4.5.6:443: i/o timeout",
		"net/http: timeout awaiting response headers":                                   "net/http: timeout awaiting response headers",
		"remote error: tls: handshake_failure":                                          "remote error: tls: handshake_failure",
		"unknown.method: some_code":                                                     "unknown.method: some_code",
		"chat.shareMessage: Slack said something long":                                  "chat.shareMessage: Slack said something long",
		"chat.shareMessage: ":                                                           "chat.shareMessage: ",
		"he wrote chat.shareMessage: restricted_action in a message, and more after it": "he wrote chat.shareMessage: restricted_action in a message, and more after it",
		"ending snooze: snooze_not_active":                                              "ending snooze: snooze_not_active",
	} {
		if got := Code(text); got != want {
			t.Errorf("Code(%q) = %q, want %q", text, got, want)
		}
	}
}

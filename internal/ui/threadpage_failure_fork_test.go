package ui

import "testing"

// A failed send and a failed save say the same cause in the same words:
// slk's plain words for a code it has them for, Slack's code otherwise.
func TestPageFailureSaysOneCauseInOneWay(t *testing.T) {
	for _, c := range []struct{ what, reason, want string }{
		{"reply", "is_archived", "This conversation is archived."},
		{"edit", "is_archived", "This conversation is archived."},
		{"message", "restricted_action_read_only", "This conversation is read-only."},
		{"edit", "restricted_action_read_only", "This conversation is read-only."},
		{"reply", "ratelimited", "Slack did not take the reply (ratelimited)."},
		{"edit", "edit_window_closed", "Slack no longer lets you edit this message."},
		{"edit", "cant_update_message", "Slack does not let you edit this message."},
		{"edit", "message_not_found", "This message is no longer in Slack."},
		{"edit", "msg_too_long", "This text is too long for one message."},
		{"reply", "msg_too_long", "This text is too long for one message."},
		{"edit", "update_failed", "Slack did not take the edit (update_failed)."},
	} {
		if got := pageFailure(c.what, c.reason, nil); got != c.want {
			t.Errorf("pageFailure(%q, %q) = %q, want %q", c.what, c.reason, got, c.want)
		}
		// The same under the client's words for what it was doing.
		err := refusedBySlack("doing it", c.reason)
		if got := pageFailure(c.what, err.Error(), err); got != c.want {
			t.Errorf("pageFailure(%q, %q, the error) = %q, want %q", c.what, err, got, c.want)
		}
	}
}

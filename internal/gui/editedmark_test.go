package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// The page draws "(edited)" only on a message a person edited, as the
// terminal and Slack do: not on an app's message, and not on a system
// notice, whatever Slack stamped on them.
func TestEditedMarkOnlyOnAPersonsMessage(t *testing.T) {
	r := testRenderer()
	for _, tc := range []struct {
		name string
		msg  core.MessageItem
		want bool
	}{
		{"a person's message", core.MessageItem{TS: "1700000000.000100", UserName: "Nadia Brandt", Timestamp: "10:12 AM", IsEdited: true, Text: "reworded"}, true},
		{"an app's message", core.MessageItem{TS: "1700000001.000100", UserName: "Deploys", BotID: "B1", Timestamp: "10:13 AM", IsEdited: true, Text: "Done."}, false},
		{"an ended huddle", core.MessageItem{TS: "1700000002.000100", UserName: "Slackbot", Timestamp: "10:14 AM", Subtype: core.SubtypeHuddleThread, IsEdited: true, Text: "A huddle happened"}, false},
		{"a join notice", core.MessageItem{TS: "1700000003.000100", Timestamp: "10:15 AM", Subtype: "channel_join", IsEdited: true, Text: "<@U1> has joined the channel"}, false},
	} {
		if got := strings.Contains(r.message(tc.msg, false), "(edited)"); got != tc.want {
			t.Errorf("%s: \"(edited)\" drawn = %v, want %v", tc.name, got, tc.want)
		}
	}
}

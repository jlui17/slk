package core

import "testing"

func TestShowsEditedMark(t *testing.T) {
	for _, tc := range []struct {
		name string
		msg  MessageItem
		want bool
	}{
		{"a person's edited message", MessageItem{IsEdited: true}, true},
		{"a person's edited /me message", MessageItem{IsEdited: true, Subtype: "me_message"}, true},
		{"a message nobody edited", MessageItem{}, false},
		{"an app's message", MessageItem{IsEdited: true, BotID: "B1"}, false},
		{"an ended huddle", MessageItem{IsEdited: true, Subtype: SubtypeHuddleThread}, false},
		{"a join notice", MessageItem{IsEdited: true, Subtype: "channel_join"}, false},
	} {
		if got := tc.msg.ShowsEditedMark(); got != tc.want {
			t.Errorf("%s: ShowsEditedMark = %v, want %v", tc.name, got, tc.want)
		}
	}
}

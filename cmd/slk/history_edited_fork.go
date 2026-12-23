package main

import (
	"encoding/json"
	"strings"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/slack-go/slack"
)

// editedBySlack reports whether Slack stamped m edited: its `edited`
// object, which a message carries in history and in replies as it does
// in a message_changed event. The "(edited)" mark is drawn from it
// however the message was loaded.
func editedBySlack(m slack.Message) bool { return m.Edited != nil }

// editedInRawJSON is editedBySlack for a cached row's raw_json.
func editedInRawJSON(raw string) bool {
	if !strings.Contains(raw, `"edited"`) {
		return false
	}
	var m struct {
		Edited *struct{} `json:"edited"`
	}
	return json.Unmarshal([]byte(raw), &m) == nil && m.Edited != nil
}

// cacheEdited stamps the cached row of a message whose message_changed
// event said it was edited, so the row reads back edited as a fetched
// one does. A change that is no edit (an unfurl) leaves the row as it
// is: an edit is never undone.
func (h *rtmEventHandler) cacheEdited(channelID, ts string, edited bool) {
	if !edited {
		return
	}
	if err := h.db.MarkMessageEdited(channelID, ts); err != nil {
		debuglog.Cache("OnMessage: team=%s channel=%s ts=%s edit not cached: %v", h.workspaceID, channelID, ts, err)
	}
}

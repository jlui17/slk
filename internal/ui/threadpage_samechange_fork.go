package ui

import (
	"encoding/json"
	"fmt"
	"hash/fnv"

	"github.com/gammons/slk/internal/gui"
)

// The same change once: an action identical to one still Pending (the
// same type, target and arguments) is refused before it reaches Slack,
// so a held key, a double click or a request sent twice makes one call.
// A Pending action waits for Slack's answer; once that came, the same
// action goes again. Rows marked again are left alone: a second reply or
// send of the same text, a reaction added then taken off (react toggles,
// as the terminal's key does pressed twice) and a file attached twice
// are what the reader meant.

// sameChangeWaits refuses an action identical to one slk still waits on.
const sameChangeWaits = "slk already sent that and is waiting for the answer, so it was not sent again."

// pageChange names the change act makes, for changePending: its type,
// target and arguments, hashed. "" for an action of a row that may come
// again, or makes no outcome.
func pageChange(act gui.Action, h pageAction) string {
	if h.quiet || h.again {
		return ""
	}
	args, _ := json.Marshal(act.Args)
	f := fnv.New64a()
	fmt.Fprintf(f, "%s\x00%s\x00%s\x00%s\x00%s\x00%s", act.Type, act.TeamID, act.ChannelID, act.ThreadTS, act.MessageTS, args)
	return fmt.Sprintf("%s %016x", act.Type, f.Sum64())
}

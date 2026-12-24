package gui

import (
	"html"
	"regexp"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
)

// ActionOpenMentionedChannel opens a channel a message mentions
// (#channel), as a click on the mention does in slk's terminal: slk
// opens a channel the user is in. One they are not in it joins first,
// and only when Join says the page asked and the user said yes; the
// terminal's click joins without asking. The target names the message
// the mention is in.
const ActionOpenMentionedChannel = "open-mentioned-channel"

// OpenMentionedChannel is the channel the mention names, by its id. Its
// key is not "channel": that is the Target's, the conversation the
// message is in.
type OpenMentionedChannel struct {
	Channel string `json:"mentioned"`
	// Join says the user confirmed joining the channel on the page.
	Join bool `json:"join"`
	// Name is the channel's name the page's question showed (the
	// mention's data-name), empty when slk had none to give it. slk
	// joins only when it still knows the channel by that name: the
	// mention's label is the author's text and can name any channel.
	Name string `json:"name"`
}

// MentionJoinAsk is slk's refusal of a mention that would join a
// channel without Join. The page asks the user on it
// (channelmention.js matches it word for word); any other page shows it
// as it shows a refusal.
const MentionJoinAsk = "You are not in that channel. slk joins it only after you confirm."

// MentionJoinAskNamed is MentionJoinAsk for a channel slk had no name
// for when the mention was clicked: slk asked Slack what it is called
// for that click, and says the name with the refusal, so the page's
// question names the channel and its Join carries the name
// (channelmention.js reads it with its joinAskNamed pattern).
func MentionJoinAskNamed(name string) string {
	return "You are not in #" + name + ". slk joins it only after you confirm."
}

// MentionNowKnown is slk's refusal of a join the page asked with no name
// for a channel slk has since learned the name of: the user said yes to
// a channel the question could not name. The page reads the name back
// from it (channelmention.js matches it word for word), so the next
// question names the channel.
func MentionNowKnown(name string) string {
	return "slk now knows this channel as #" + name + ". Ask again."
}

// channelMention is a #channel mention: the mention's chip, as a button
// that opens the channel (channelmention.js). known is slk's own name
// for the channel, empty when it has none; the page's join question
// names the channel by it, never by the label, which the message's
// author wrote.
func channelMention(id, label, known string) string {
	return `<button type="button" class="mention" data-channel="` + esc(id) + `" data-name="` + esc(known) + `">` + esc(label) + `</button>`
}

// drawnMention finds a channel mention in a message's HTML: its channel
// id (escaped) and its label.
var drawnMention = regexp.MustCompile(`<button type="button" class="mention" data-channel="([^"]*)" data-name="[^"]*">([^<]*)</button>`)

// MentionedChannel reports whether m, drawn as the page draws it with
// the channel names given, shows a mention of channel id, and the name
// the mention shows (without its #). slk opens only a channel the page
// drew as a mention in the message it names.
func MentionedChannel(m core.MessageItem, channelNames map[string]string, id string) (name string, ok bool) {
	defer func() {
		// The part drew this message under Store.render's recover; a
		// message it could not draw has no mention to open.
		if p := recover(); p != nil {
			debuglog.Notify("thread page: find a channel mention: %v", p)
			name, ok = "", false
		}
	}()
	r := &renderer{t: Thread{ChannelNames: channelNames, Now: time.Now()}, images: map[string]imageRef{}}
	for _, found := range drawnMention.FindAllStringSubmatch(r.message(m, false), -1) {
		if html.UnescapeString(found[1]) == id {
			return strings.TrimPrefix(html.UnescapeString(found[2]), "#"), true
		}
	}
	return "", false
}

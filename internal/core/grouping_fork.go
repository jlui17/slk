package core

import (
	"strconv"
	"strings"
	"time"
)

// GroupGap is how soon after a message the same author's next one
// continues it. Slack does not document its own gap; five minutes is
// an assumption.
const GroupGap = 5 * time.Minute

// Continues reports whether msg continues prev's group: the same
// author, the same day in loc and within GroupGap. A message with a
// label row (ephemeral, a broadcast reply), a /me line, which reads
// as the author's name and the action, or a system notice, which is a
// row of its own, always starts a group. The terminal's panes and the
// thread page share this rule; a caller also starts a group after
// anything it draws between two messages.
func Continues(prev, msg MessageItem, loc *time.Location) bool {
	if SpeakerChanges(prev, msg) || prev.Ephemeral || msg.Ephemeral ||
		msg.Subtype == "thread_broadcast" || msg.Subtype == "me_message" ||
		IsSystemNoticeSubtype(prev.Subtype) || IsSystemNoticeSubtype(msg.Subtype) {
		return false
	}
	pt, ok1 := timeOfTS(prev.TS)
	mt, ok2 := timeOfTS(msg.TS)
	if !ok1 || !ok2 {
		return false
	}
	if pt.In(loc).Format(time.DateOnly) != mt.In(loc).Format(time.DateOnly) {
		return false
	}
	d := mt.Sub(pt)
	return d >= 0 && d < GroupGap
}

// SpeakerChanges reports whether msg is by someone other than prev: a
// bot posting under another name counts as another speaker, as Slack
// shows it.
func SpeakerChanges(prev, msg MessageItem) bool {
	return prev.UserID != msg.UserID || prev.UserName != msg.UserName
}

// timeOfTS is the second a Slack ts names.
func timeOfTS(ts string) (time.Time, bool) {
	sec, _, _ := strings.Cut(ts, ".")
	n, err := strconv.ParseInt(sec, 10, 64)
	if err != nil {
		return time.Time{}, false
	}
	return time.Unix(n, 0), true
}

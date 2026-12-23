package ui

import (
	"fmt"
	"time"
)

// What time Slack's clock shows, as far as slk can tell.
//
// A message is the echo of a send only if Slack stamped it after he
// pressed Enter (sends_shown_fork.go), so slk needs Slack's time at
// Enter. Slack does not say what time it is, and this machine's clock
// is not Slack's: it can be seconds or hours off. But each message slk
// hears as it is made (the socket's new message, Slack's answer to a
// send) carries Slack's stamp of a moment that had just passed. So slk
// keeps how far Slack's clock was ahead of its own at such a moment,
// and reads Slack's time later as its own clock plus that.
//
// A stamp is heard some time after it was made, so each reading puts
// Slack's clock a little behind where it is, by the time the stamp took
// to arrive; a stamp heard long after it was made (an old message the
// socket brings late) puts it far behind. slk keeps the reading that
// puts Slack's clock furthest ahead, which is the one that arrived
// fastest. What slk reads is then never later than Slack's time, as
// long as this machine's clock ran evenly since: a message made in the
// last moments before Enter, within that fastest arrival, can pass for
// newer than the Enter, and no message made after it for older.
//
// This machine's clock does not always run evenly: it is set, forward
// or back. A reading from before it was set forward puts Slack's clock
// too far ahead, and the echo of a send would pass for older than its
// Enter: the text then stays in the box, which is the smaller harm. So
// that this ends, the readings are kept in two spans of slackClockSpan,
// and the older span is dropped when a third begins.
//
// A clock that fell behind (set back, or one that stood still while
// the machine slept and was not set right yet) makes slk read Slack's
// time too early, by as much as it fell behind, until the next stamp
// is heard: that one puts Slack's clock further ahead than any before,
// and counts. A send made in between has only the newest message slk
// shows to hold its bound up (sendSince).
//
// Until slk has heard a stamp it does not know Slack's time, and says
// so.
type slackClock struct {
	// spans is the span the newest reading is in, then the one before.
	spans [2]slackClockSpanOf
}

// slackClockSpanOf is the readings of one span: when it began by this
// machine's clock, and the furthest ahead of it a stamp heard in the
// span put Slack's clock.
type slackClockSpanOf struct {
	began time.Time
	ahead time.Duration
	heard bool
}

// slackClockSpan is how long readings are gathered before a new span
// begins.
const slackClockSpan = 10 * time.Minute

// heard takes a reading: slk heard a message stamped ts by Slack as it
// was made, at the time at of this machine's clock.
func (c *slackClock) heard(ts string, at time.Time) {
	stamp := pinnedTSTime(ts)
	if stamp.IsZero() {
		return
	}
	// The clock as it is set is what the readings are of, not the time
	// this process has run (time.Time's monotonic part).
	at = at.Round(0)
	ahead := stamp.Sub(at)
	cur := &c.spans[0]
	if !cur.heard || at.Sub(cur.began) >= slackClockSpan {
		c.spans[1] = *cur
		*cur = slackClockSpanOf{began: at, ahead: ahead, heard: true}
		return
	}
	cur.ahead = max(cur.ahead, ahead)
}

// at is Slack's time, as a message's ts, when this machine's clock
// shows now, and whether slk knows it.
func (c *slackClock) at(now time.Time) (ts string, known bool) {
	if !c.spans[0].heard {
		return "", false
	}
	ahead := c.spans[0].ahead
	if c.spans[1].heard {
		ahead = max(ahead, c.spans[1].ahead)
	}
	t := now.Round(0).Add(ahead)
	return fmt.Sprintf("%d.%06d", t.Unix(), t.Nanosecond()/1000), true
}

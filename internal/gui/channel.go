package gui

import (
	"fmt"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	imgpkg "github.com/gammons/slk/internal/image"
	"github.com/gammons/slk/internal/pinned"
)

// Channel is the conversation slk shows in its messages pane, as the page
// shows it: the newest of the messages slk holds, as many as the page's
// window takes. The zero Channel means slk shows no conversation.
type Channel struct {
	TeamID    string
	ChannelID string
	// Name and Topic are what slk's pane header shows; Type is
	// "channel", "private", "dm" or "group_dm".
	Name  string
	Topic string
	Type  string
	// Messages are the newest messages slk holds for the conversation,
	// oldest first, as many as the page's window takes.
	Messages []core.MessageItem
	// More says older messages can come: slk holds more than Messages,
	// or may load more from Slack, as the reader scrolls up.
	More bool
	// Wide says the window holds more than the newest messages it starts
	// with: older ones came in, and the page asks for the newest again
	// (ActionNewest) when the reader is back at the bottom.
	Wide bool
	// NewTS is the message slk's pane draws its "new" line before, ""
	// for none.
	NewTS string
	// Threads is what slk knows of a thread beyond its reply count, by
	// its parent's ts: from the Threads view and the thread open in slk.
	Threads map[string]ThreadNote
	// Notice names what slk shows instead of a conversation, a view the
	// page cannot draw yet, in a sentence. With Notice set the rest is
	// unused.
	Notice string
	// The lookups, clock and reader as Thread has them.
	UserNames    map[string]string
	ChannelNames map[string]string
	UserGroups   map[string]string
	EmojiCustoms map[string]string
	Now          time.Time
	Clock24      bool
	SelfID       string
	Images       *imgpkg.LoadPolicy
	Statuses     map[string]PersonStatus
}

// ThreadNote is what slk knows of one thread beyond its reply count.
type ThreadNote struct {
	// LastReplyTS is the newest reply's ts, "" when slk does not know it.
	LastReplyTS string
	// Unread says the thread has replies the reader has not read.
	Unread bool
	// Pinned says the reader pinned the thread, and Word is its pinned
	// row's word (threadpreview.go's replies line); the t3 look draws
	// them, the slk look does not.
	Pinned bool
	Word   pinned.Word
}

// The parts SetChannel renders: the channel column's header, and its
// messages.
const (
	partChannelHead = "channel-head"
	partChannel     = "channel"
)

// SetChannel renders c into the channel's header and messages parts and
// keeps each that differs from the one held. It reads c only during the
// call.
func (s *Store) SetChannel(c Channel) {
	emptied := s.since()
	head := s.render(partChannelHead, "the header", func() (string, map[string]imageRef) { return renderChannelHead(c), nil })
	msgs := s.render(partChannel, "this conversation", func() (string, map[string]imageRef) { return renderChannel(c) })
	s.keep(emptied, head, msgs)
}

// directMessage reports whether a conversation of chType is with one
// person or a group of people, which Slack names without a #.
func directMessage(chType string) bool { return chType == "dm" || chType == "group_dm" }

// renderChannelHead is the channel column's header, one line: the
// conversation's name, then its topic in small grey, with the whole
// topic as its tooltip, since the line cuts a long one. Its data-title
// is the page's title while no thread is open.
func renderChannelHead(c Channel) string {
	if c.Notice != "" || c.ChannelID == "" {
		return `<div class="head-in" data-title="slk"><span class="chan">slk</span></div>`
	}
	name, hash, title := c.Name, `<span class="hash">#</span>`, "#"+c.Name
	if name == "" {
		name = c.ChannelID
	}
	if directMessage(c.Type) {
		hash, title = "", name
	}
	topic := ""
	if c.Topic != "" {
		topic = `<span class="topic" title="` + esc(c.Topic) + `">` + esc(c.Topic) + `</span>`
	}
	return fmt.Sprintf(`<div class="head-in" data-title="%s"><span class="chan">%s%s</span>%s</div>`, esc(title), hash, esc(name), topic)
}

// renderChannel is the channel's messages part and the images it shows.
// Its root names the conversation (data-thread is "<channel>/", no
// thread), so the page's actions can name it, and says whether older
// messages can come. Messages are drawn by the thread's renderer, with
// ids of their own ("c-<ts>"), since a thread's parent can show in both
// columns at once, and the replies line under a thread's parent.
func renderChannel(c Channel) (string, map[string]imageRef) {
	r := &renderer{t: Thread{
		TeamID: c.TeamID, ChannelID: c.ChannelID,
		UserNames: c.UserNames, ChannelNames: c.ChannelNames, UserGroups: c.UserGroups, EmojiCustoms: c.EmojiCustoms,
		Now: c.Now, Clock24: c.Clock24, SelfID: c.SelfID, Images: c.Images, Statuses: c.Statuses,
	}, images: map[string]imageRef{}, channel: &c}
	var b strings.Builder
	switch {
	case c.Notice != "":
		b.WriteString(`<div class="msgs" data-team="" data-thread=""><p class="empty">` + esc(c.Notice) + `</p></div>`)
		return b.String(), r.images
	case c.ChannelID == "":
		b.WriteString(`<div class="msgs" data-team="" data-thread=""><p class="empty">No conversation is open in slk. Open one and it shows here.</p></div>`)
		return b.String(), r.images
	}
	attrs := ""
	if c.More {
		attrs = ` data-more="1"`
	}
	if c.Wide {
		attrs += ` data-wide="1"`
	}
	fmt.Fprintf(&b, `<div class="msgs" data-team="%s" data-thread="%s"%s>`, esc(c.TeamID), esc(c.ChannelID+"/"), attrs)
	// The thread's rules: a divider opens every day, the window's first
	// message's too, and a message continues the run before it by the
	// terminal's rule (core.Continues). The "New" line stands where slk's
	// pane draws its own, and a run never crosses it, as in the pane.
	loc := c.Now.Location()
	var last time.Time
	for i, m := range c.Messages {
		if day, ok := dayOf(m.TS, loc); ok && !day.Equal(last) {
			fmt.Fprintf(&b, `<div class="day" id="cd-%s">%s</div>`, esc(m.TS), esc(dayLabel(day, c.Now)))
			last = day
		}
		newLine := c.NewTS != "" && m.TS == c.NewTS
		if newLine {
			b.WriteString(`<div class="newline" id="c-new">New</div>`)
		}
		b.WriteString(r.message(m, i > 0 && !newLine && core.Continues(c.Messages[i-1], m, loc)))
	}
	b.WriteString(`</div>`)
	return b.String(), r.images
}

// turnIcon leads the replies line.
const turnIcon = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3v4.5a2 2 0 0 0 2 2h7M9.5 6.5l3 3-3 3"/></svg>`

// replies is the line under a thread's parent in the channel: its reply
// count, an amber mark when slk knows it has unread replies, and when
// its last reply came, when slk knows that. The whole line opens the
// thread, as Enter on the message does.
func (r *renderer) replies(m core.MessageItem) string {
	if m.ThreadTS != "" && m.ThreadTS != m.TS {
		return ""
	}
	note := r.channel.Threads[m.TS]
	if m.ReplyCount <= 0 && !note.Pinned {
		return ""
	}
	var b strings.Builder
	attrs, count := "", replyCount(m.ReplyCount)
	if m.ReplyCount <= 0 {
		attrs, count = " data-none", previewReplies(0)
	}
	if note.Pinned {
		attrs += " data-pinned"
	}
	b.WriteString(`<button type="button" class="replies"` + attrs + `>` + turnIcon + `<span>` + count + `</span>`)
	if note.Unread {
		b.WriteString(`<span class="fresh">new replies</span>`)
	}
	if when := r.lastReply(note.LastReplyTS); when != "" {
		b.WriteString(`<span class="last">last reply ` + esc(when) + `</span>`)
	}
	b.WriteString(pinnedRepliesWords(note)) // threadpreview.go
	b.WriteString(`</button>`)
	return b.String()
}

// lastReply is when the reply with ts came, as the replies line says
// it: the clock time today, else the day ("yesterday", "Thursday,
// December 3rd").
func (r *renderer) lastReply(ts string) string {
	loc := r.t.Now.Location()
	day, ok := dayOf(ts, loc)
	if !ok {
		return ""
	}
	label := dayLabel(day, r.t.Now)
	switch label {
	case "Today":
		hm, ampm := clock(core.MessageItem{TS: ts}, loc, r.t.Clock24)
		return strings.TrimSpace(hm + " " + ampm)
	case "Yesterday":
		return "yesterday"
	}
	return label
}

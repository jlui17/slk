package gui

import (
	"fmt"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
)

// ThreadsView is slk's Threads view as the page draws it: the threads
// the reader follows, in the view's order, as many as the page's window
// takes. The zero ThreadsView means slk does not show the view, and its
// part is empty.
type ThreadsView struct {
	TeamID string
	// Threads are the view's rows, from its first, as many as the
	// window takes.
	Threads []core.ThreadSummary
	// Unread is how many of all the rows slk holds have unread replies.
	Unread int
	// More says rows can come below: slk holds more than Threads, or
	// Slack has another page.
	More bool
	// Loading says the first page is on its way and nothing is loaded;
	// Unavailable that Slack did not answer the last time slk asked.
	Loading, Unavailable bool
	// The lookups, clock and reader as Thread has them.
	UserNames    map[string]string
	ChannelNames map[string]string
	UserGroups   map[string]string
	EmojiCustoms map[string]string
	Now          time.Time
	Clock24      bool
	SelfID       string
}

// ActionThreadsOpen opens the thread the target names (its channel and
// thread) from the Threads view, as Enter on its row does in slk.
const ActionThreadsOpen = "threads-open"

// ThreadsOpen has no fields of its own: the target says it all.
type ThreadsOpen struct{}

// ActionThreadsMore asks for more of the Threads view: the reader
// scrolled near the end of what the page shows.
const ActionThreadsMore = "threads-more"

// ThreadsMore has no fields of its own.
type ThreadsMore struct{}

const partThreadsView = "view-threads"

// SetThreadsView renders v into the Threads view's part and keeps it
// when it differs from the one held. It reads v only during the call.
func (s *Store) SetThreadsView(v ThreadsView) {
	emptied := s.since()
	s.keep(emptied, s.render(partThreadsView, "Threads", func() (string, map[string]imageRef) { return renderThreadsView(v) }))
}

// renderThreadsView is the Threads view's part: a header, then a row for
// each thread, keyed by "<channel>/<thread>". A row says where the
// thread is and when it started, who started it and its first message,
// and a replies line as the channel draws one under a thread's parent:
// the count, "new replies" in amber beside a dot when it has unread
// ones, and the last reply's time and author.
func renderThreadsView(v ThreadsView) (string, map[string]imageRef) {
	r := &renderer{t: Thread{
		TeamID: v.TeamID, UserNames: v.UserNames, ChannelNames: v.ChannelNames, UserGroups: v.UserGroups,
		EmojiCustoms: v.EmojiCustoms, Now: v.Now, Clock24: v.Clock24, SelfID: v.SelfID,
	}, images: map[string]imageRef{}}
	if v.TeamID == "" {
		return "", nil
	}
	note := ""
	if v.Unread > 0 {
		note = fmt.Sprintf("%d with new replies", v.Unread)
	}
	more := ""
	if v.More {
		more = ` data-more="1"`
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="vw" data-view="threads" data-team="%s"%s>`, esc(v.TeamID), more)
	b.WriteString(viewHead("Threads", note))
	b.WriteString(`<div class="vlist">`)
	if v.Unavailable {
		b.WriteString(`<p class="note vnote" data-kind="failed">Slack did not send the list of threads. This is what slk had before.</p>`)
	}
	switch {
	case len(v.Threads) == 0 && v.Loading:
		b.WriteString(`<p class="empty">Loading your threads…</p>`)
	case len(v.Threads) == 0:
		b.WriteString(`<p class="empty">No threads yet. Threads you start, reply to or are mentioned in show here.</p>`)
	}
	for _, t := range v.Threads {
		b.WriteString(r.threadsRow(t))
	}
	b.WriteString(`</div></div>`)
	return b.String(), r.images
}

// threadsRow is one thread of the Threads view.
func (r *renderer) threadsRow(t core.ThreadSummary) string {
	var b strings.Builder
	class := "vrow trow"
	if t.Unread {
		class += " unread"
	}
	fmt.Fprintf(&b, `<article class="%s" data-key="%s" data-channel="%s" data-thread="%s">`, class, esc(t.ChannelID+"/"+t.ThreadTS), esc(t.ChannelID), esc(t.ThreadTS))
	b.WriteString(`<div class="where" role="button">` + conversationLabel(t.ChannelName, t.ChannelType, r.t.ChannelNames[t.ChannelID], t.ChannelID))
	if when := r.when(t.ParentTS); when != "" {
		b.WriteString(`<span class="when">` + esc(when) + `</span>`)
	}
	b.WriteString(`</div>`)
	if t.ParentText == "" && t.ParentUserID == "" {
		b.WriteString(`<div class="body"><p class="quiet">slk has not loaded the first message yet.</p></div>`)
	} else {
		fmt.Fprintf(&b, `<div class="who"><span class="name">%s</span></div><div class="body">%s</div>`, esc(r.person(t.ParentUserID)), r.mrkdwn(t.ParentText))
	}
	b.WriteString(`<div class="replies">` + turnIcon + `<span>` + replyCount(t.ReplyCount) + `</span>`)
	if t.Unread {
		b.WriteString(`<span class="fresh">new replies</span>`)
	}
	if when := r.lastReply(t.LastReplyTS); when != "" {
		last := "last reply " + when
		if t.LastReplyBy != "" {
			last += " from " + r.person(t.LastReplyBy)
		}
		b.WriteString(`<span class="last">` + esc(last) + `</span>`)
	}
	b.WriteString(`</div></article>`)
	return b.String()
}

// person is the name of the person userID names, "you" for the reader,
// or the ID when slk has no name for them.
func (r *renderer) person(userID string) string {
	switch {
	case userID == "":
		return ""
	case userID == r.t.SelfID:
		return "you"
	case r.t.UserNames[userID] != "":
		return r.t.UserNames[userID]
	}
	return userID
}

// conversationLabel is where a view's row is: the conversation's shape
// and name as the list draws them. name is the name the row carries,
// known the name slk knows it by, else the id.
func conversationLabel(name, chType, known, id string) string {
	if name == "" {
		name = known
	}
	if name == "" {
		name = id
	}
	shape := `<span class="g" aria-hidden="true">#</span>`
	switch {
	case chType == "private":
		shape = `<span class="g" role="img" aria-label="private channel">` + svgLock + `</span>`
	case core.IsDirectMessage(chType):
		shape = ""
	}
	return `<span class="conv">` + shape + `<span class="cn">` + esc(name) + `</span></span>`
}

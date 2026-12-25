package gui

import (
	"fmt"
	"strings"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// Inbox is what waits for the reader in the workspace slk shows, as the
// page's Inbox draws it: a view of the page's own (inbox.js) that the
// list's first row opens over the conversation's column. Its rows are in
// four groups, each row a conversation or a thread, in one group only.
// The zero Inbox draws nothing.
type Inbox struct {
	TeamID string
	// Waiting is every conversation or thread with a reason open: the
	// reader has not answered it and has not marked it done.
	Waiting []InboxRow
	// Working is the threads where an agent works now.
	Working []InboxRow
	// New is every other conversation with unread messages.
	New []InboxRow
	// Earlier is the conversations and threads the reader wrote in or
	// marked done since midnight.
	Earlier []InboxRow
	// Activity is the workspace's count of unread activity: the page
	// asks slk to read the feed again when it moves while the Inbox
	// shows.
	Activity int
	// The lookups, clock and reader as Thread has them.
	UserNames    map[string]string
	ChannelNames map[string]string
	UserGroups   map[string]string
	EmojiCustoms map[string]string
	Now          time.Time
	Clock24      bool
	SelfID       string
}

// The reasons a row is in its group, as the page names them (data-reason).
const (
	InboxAgentWaits    = "agent-waits"    // the agent in a thread waits for the reader
	InboxMention       = "mention"        // someone mentioned the reader
	InboxDM            = "dm"             // a direct message the reader has not answered
	InboxAgentFinished = "agent-finished" // the agent finished and the reader has not answered
	InboxWorking       = "working"        // the agent works now
	InboxNew           = "new"            // unread, nothing addressed to the reader
	InboxReplied       = "replied"        // the reader wrote there today
	InboxDone          = "done"           // the reader marked it done today
)

// InboxRow is one conversation (ThreadTS "") or thread of the Inbox.
type InboxRow struct {
	ChannelID string
	ThreadTS  string
	// MessageTS is the message the row opens at: the ask, or the
	// reader's own message; "" opens the conversation.
	MessageTS string
	// Conv is the conversation's name as slk's list shows it, ConvType
	// its kind (channel, private, dm, group_dm, app).
	Conv, ConvType string
	// Presence is a direct message's peer, as the list's row has it.
	Presence string
	Reason   string
	// WhoID is the author of Text, a user ID; Who names an author with
	// no user ID (an agent), and wins over WhoID.
	WhoID, Who string
	// Text is the message the row is about, in mrkdwn, "" when slk does
	// not have it.
	Text string
	// When is the ts the row's time says.
	When string
	// Note is the row's own words after its reason: "3 new", how long
	// an agent has worked, or the agent's task, which may carry mrkdwn
	// (its thread's first message) and shows as plain text.
	Note string
	// Ask is the newest open ask of a row that waits: marking the row
	// done records it, and the page names it back (data-ask), so slk
	// marks only what the page showed.
	Ask string
	// Pinned is a thread the reader pinned: the t3 look leaves it out,
	// as its pinned sidebar shows it (inboxPinned, threadpreview.go).
	Pinned bool
}

// Key names the row to the page and in the actions on it.
func (r InboxRow) Key() string { return r.ChannelID + "/" + r.ThreadTS }

// NoteLine is the row's note as it shows: one line of plain text, an
// agent's task without its mrkdwn markers.
func (r InboxRow) NoteLine() string { return plainLine(r.Note) }

// ActionInboxOpen opens the row the action names in slk: its thread, or
// its message in its conversation, or the conversation. The target
// names the workspace, the conversation, the thread and the message as
// the row does.
const ActionInboxOpen = "inbox-open"

// ActionInboxDone marks a row of Waiting done by hand.
const ActionInboxDone = "inbox-done"

// InboxPick names a row of the Inbox by its key, and for a done the
// newest ask the row held as the page showed it.
type InboxPick struct {
	Key string `json:"key"`
	Ask string `json:"ask,omitempty"`
}

// ActionInboxFetch asks slk to read the Activity feed, as opening slk's
// Activity view does: the Inbox's mentions in threads come from it. The
// page sends it when the Inbox opens and when the workspace's activity
// count moves while it shows.
const ActionInboxFetch = "inbox-fetch"

const partInbox = "inbox"

// SetInbox renders v into the Inbox's part and keeps it when it differs
// from the one held. It reads v only during the call.
func (s *Store) SetInbox(v Inbox) {
	emptied := s.since()
	s.keep(emptied, s.render(partInbox, "the Inbox", func() (string, map[string]imageRef) { return renderInbox(v) }))
}

// The reasons' shapes, beside their words: amber for what asks
// something of the reader, blue for an agent at work, the ink's own
// colour for the rest. An agent's three states are drawn as its pinned
// row draws them (pinnedShapes): Waits for you the pause bars, Working
// the arc that turns, Done the bare check in the ink.
var inboxShapes = map[string]string{
	InboxAgentWaits:    pinnedIcon(string(pinned.ShapePause), ""),
	InboxMention:       `<b class="at" aria-hidden="true">@</b>`,
	InboxDM:            svgOpen + `<path d="M8 3.2 12.8 8 8 12.8 3.2 8z" class="fill"/></svg>`,
	InboxAgentFinished: pinnedIcon(string(pinned.ShapeCheck), ""),
	InboxWorking:       pinnedIcon(string(pinned.ShapeArc), "spin"),
	InboxNew:           svgOpen + `<circle cx="8" cy="8" r="2.5" class="fill"/></svg>`,
	InboxReplied:       svgOpen + `<path d="m3.5 8.5 3 3 6-7"/></svg>`,
	InboxDone:          svgOpen + `<path d="m3.5 8.5 3 3 6-7"/></svg>`,
}

// inboxWords are the reasons' words. An agent's states read as on the
// pinned row (internal/pinned/words.go) and the agent pill; the row's
// author names the agent.
var inboxWords = map[string]string{
	InboxAgentWaits:    "Waits for you",
	InboxMention:       "Mentioned you",
	InboxDM:            "Direct message",
	InboxAgentFinished: "Done",
	InboxWorking:       "Working",
	InboxNew:           "New",
	InboxReplied:       "You replied",
	InboxDone:          "Marked done",
}

// renderInbox is the Inbox's part: its header, then each group with a
// row for each conversation or thread in it.
func renderInbox(v Inbox) (string, map[string]imageRef) {
	if v.TeamID == "" {
		return "", nil
	}
	r := &renderer{t: Thread{
		TeamID: v.TeamID, UserNames: v.UserNames, ChannelNames: v.ChannelNames, UserGroups: v.UserGroups,
		EmojiCustoms: v.EmojiCustoms, Now: v.Now, Clock24: v.Clock24, SelfID: v.SelfID,
	}, images: map[string]imageRef{}}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="vw ibox" data-view="inbox" data-team="%s" data-activity="%d" data-waiting="%d">`, esc(v.TeamID), v.Activity, len(v.Waiting))
	b.WriteString(inboxHead(v))
	if len(v.Waiting)+len(v.Working)+len(v.New)+len(v.Earlier) == 0 {
		b.WriteString(`<p class="empty">Nothing waits for you, no agent is working and nothing is new. A mention, a direct message or an agent that needs you shows here.</p></div>`)
		return b.String(), r.images
	}
	b.WriteString(inboxPinnedNote(v))
	r.inboxGroup(&b, "waiting", "Waiting for you", "A row stays until you answer it. Reading does not clear it.", v.Waiting, "Nothing waits for you.")
	r.inboxGroup(&b, "working", "Agents working", "", v.Working, "")
	r.inboxGroup(&b, "new", "New in Slack", "", v.New, "")
	r.inboxGroup(&b, "earlier", "Earlier today", "", v.Earlier, "")
	b.WriteString(`</div>`)
	return b.String(), r.images
}

// inboxGroup is one group: its name, how many rows it has and a rule at
// the right, then its rows. A group with no rows draws only when it has
// words for being empty.
func (r *renderer) inboxGroup(b *strings.Builder, key, name, rule string, rows []InboxRow, empty string) {
	if len(rows) == 0 && empty == "" {
		return
	}
	out := inboxOut(rows)
	attrs := ""
	if out == 0 && len(rows) > 0 {
		attrs = " data-all-pinned"
	}
	fmt.Fprintf(b, `<section class="igroup" data-group="%s"%s><h3 class="ihead"><span class="iname">%s</span>`, key, attrs, esc(name))
	b.WriteString(inboxCount(len(rows), out))
	if rule != "" {
		b.WriteString(`<span class="rule">` + esc(rule) + `</span>`)
	}
	b.WriteString(`</h3>`)
	if len(rows) == 0 {
		b.WriteString(`<p class="ilone">` + esc(empty) + `</p>`)
	} else if out == 0 && empty != "" {
		b.WriteString(`<p class="ilone ilone-pinned">` + esc(empty) + `</p>`)
	}
	for _, row := range rows {
		b.WriteString(r.inboxRow(row, key == "waiting"))
	}
	b.WriteString(`</section>`)
}

// inboxRow is one row: where it is and why it is here, with when, over
// who wrote what, when slk has it.
func (r *renderer) inboxRow(row InboxRow, waits bool) string {
	var b strings.Builder
	attrs := ""
	if waits {
		attrs = ` data-waits data-ask="` + esc(row.Ask) + `"`
	}
	if row.Pinned {
		attrs += " data-pinned"
	}
	fmt.Fprintf(&b, `<article class="vrow irow" data-key="%s" data-channel="%s" data-thread="%s" data-message="%s"%s>`,
		esc(row.Key()), esc(row.ChannelID), esc(row.ThreadTS), esc(row.MessageTS), attrs)
	b.WriteString(`<div class="where" role="button">`)
	shape := ListRow{Type: row.ConvType, Presence: row.Presence}
	if row.ConvType == "group_dm" {
		shape.People = strings.Count(row.Conv, ", ") + 1 // as the list counts a group (pageList)
	}
	b.WriteString(`<span class="conv">` + rowShape(shape) + `<span class="cn">` + esc(row.Conv) + `</span></span>`)
	if row.ThreadTS != "" {
		b.WriteString(`<span class="tag">Thread</span>`)
	}
	fmt.Fprintf(&b, `<span class="why" data-reason="%s"><span class="ig" aria-hidden="true">%s</span>%s</span>`, esc(row.Reason), inboxShapes[row.Reason], esc(inboxWords[row.Reason]))
	if row.Note != "" {
		b.WriteString(`<span class="inote">` + esc(row.NoteLine()) + `</span>`)
	}
	if when := r.when(row.When); when != "" {
		b.WriteString(`<span class="when">` + esc(when) + `</span>`)
	}
	b.WriteString(`</div>`)
	who := row.Who
	if who == "" && row.WhoID != "" {
		who = r.person(row.WhoID)
		if who == "you" {
			who = "You"
		}
	}
	if row.Text != "" || who != "" {
		b.WriteString(`<div class="body">`)
		if who != "" {
			b.WriteString(`<span class="by">` + esc(who) + `</span> `)
		}
		if row.Text != "" {
			b.WriteString(r.mrkdwn(row.Text))
		}
		b.WriteString(`</div>`)
	}
	b.WriteString(`</article>`)
	return b.String()
}

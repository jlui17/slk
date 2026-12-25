package gui

import (
	"fmt"
	"strings"
	"time"
)

// ActivityView is slk's Activity view as the page draws it: the feed's
// items in the view's order. The zero ActivityView means slk does not
// show the view, and its part is empty.
type ActivityView struct {
	TeamID string
	Items  []ActivityRow
	// UnreadOnly is the view's filter: Slack sends only unread items.
	UnreadOnly bool
	// The lookups, clock and reader as Thread has them.
	UserNames    map[string]string
	ChannelNames map[string]string
	UserGroups   map[string]string
	EmojiCustoms map[string]string
	Now          time.Time
	Clock24      bool
	SelfID       string
}

// ActivityRow is one item of the feed, in the words slk's card heads it
// with.
type ActivityRow struct {
	Key string
	// Kind is the item's type as Slack names it (at_user, thread_v2,
	// message_reaction, dm, ...), which picks its shape.
	Kind string
	// Who is the person the card is headed by: who acted, or the other
	// person of a direct message; WhoID their user ID, "" when Who is a
	// conversation's name.
	Who, WhoID string
	// What says what happened and where, as slk's card says it
	// ("Mention in #general", "Reacted in DM").
	What string
	// When is the item's ts in the feed.
	When string
	// Reaction is the emoji of a reaction, "" for any other item.
	Reaction string
	// Text is the message the item points to, in mrkdwn, "" until slk
	// has it; Yours says the reader wrote it, for a direct message.
	Text  string
	Yours bool
	// Unread says the reader has not seen the item.
	Unread bool
	// Openable says the item has a conversation to open.
	Openable bool
}

// ActionActivityOpen opens the item the action names, as Enter on its
// row in slk's Activity view does: its thread, or its message in its
// conversation.
const ActionActivityOpen = "activity-open"

// ActivityOpen names an item of the feed by its key.
type ActivityOpen struct {
	Key string `json:"key"`
}

// ActionActivityRead marks an item read or unread, as U in slk's
// Activity view does.
const ActionActivityRead = "activity-read"

// ActivityRead names an item and the state the page asks for, so a
// second press of a stale page does not undo the first.
type ActivityRead struct {
	Key  string `json:"key"`
	Read bool   `json:"read"`
}

// ActionActivityUnreadOnly turns the view's unread-only filter on or
// off, as u in slk's Activity view does.
const ActionActivityUnreadOnly = "activity-unread-only"

// ActivityUnreadOnly is the filter the page asks for.
type ActivityUnreadOnly struct {
	On bool `json:"on"`
}

const partActivityView = "view-activity"

// SetActivityView renders v into the Activity view's part and keeps it
// when it differs from the one held. It reads v only during the call.
func (s *Store) SetActivityView(v ActivityView) {
	emptied := s.since()
	s.keep(emptied, s.render(partActivityView, "Activity", func() (string, map[string]imageRef) { return renderActivityView(v) }))
}

// activityShapes are the items' shapes by kind, as slk's glyphs are: @
// for a mention, a speech bubble for a thread, a star for a reaction,
// a dot for a direct message, a clock for a reminder.
var activityShapes = map[string]string{
	"mention":  `<span class="g" aria-hidden="true">@</span>`,
	"thread":   `<span class="g" aria-hidden="true">` + svgOpen + `<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg></span>`,
	"reaction": `<span class="g" aria-hidden="true">` + svgOpen + `<path d="m8 2.5 1.6 3.4 3.7.4-2.8 2.5.8 3.7L8 10.6l-3.3 1.9.8-3.7-2.8-2.5 3.7-.4z"/></svg></span>`,
	"dm":       `<span class="g" aria-hidden="true">` + svgActive + `</span>`,
	"reminder": `<span class="g" aria-hidden="true">` + svgOpen + `<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/></svg></span>`,
	"":         `<span class="g" aria-hidden="true">•</span>`,
}

// activityShape is the shape kind's item leads with.
func activityShape(kind string) string {
	switch kind {
	case "at_user", "at_user_group", "at_channel", "at_everyone",
		"keyword", "list_user_mentioned", "unjoined_channel_mention", "channel":
		return activityShapes["mention"]
	case "thread_v2":
		return activityShapes["thread"]
	case "message_reaction":
		return activityShapes["reaction"]
	case "dm", "bot_dm_bundle":
		return activityShapes["dm"]
	case "saved_reminder":
		return activityShapes["reminder"]
	}
	return activityShapes[""]
}

// activityFilter is the Unread only button of the Activity view's
// header: the view's u key (data-key, views.js), pressed and led by a
// check while the view shows unread items only.
func activityFilter(on bool) string {
	if on {
		return `<button type="button" class="vfilter" data-key="u" aria-pressed="true" title="Showing unread only. Click to show all   u">` + svgCheck + `Unread only <kbd>u</kbd></button>`
	}
	return `<button type="button" class="vfilter" data-key="u" aria-pressed="false" title="Show unread only   u">Unread only <kbd>u</kbd></button>`
}

// renderActivityView is the Activity view's part: a header with the
// filter, then a row for each item, keyed by the item's key. A row says
// who did what where, when, and whether it is unread, over the message
// it points to.
func renderActivityView(v ActivityView) (string, map[string]imageRef) {
	if v.TeamID == "" {
		return "", nil
	}
	r := &renderer{t: Thread{
		TeamID: v.TeamID, UserNames: v.UserNames, ChannelNames: v.ChannelNames, UserGroups: v.UserGroups,
		EmojiCustoms: v.EmojiCustoms, Now: v.Now, Clock24: v.Clock24, SelfID: v.SelfID,
	}, images: map[string]imageRef{}}
	unread := 0
	for _, it := range v.Items {
		if it.Unread {
			unread++
		}
	}
	note := ""
	if unread > 0 {
		note = fmt.Sprintf("%d unread", unread)
	}
	only := ""
	if v.UnreadOnly {
		only = ` data-unread-only="1"`
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="vw" data-view="activity" data-team="%s"%s>`, esc(v.TeamID), only)
	b.WriteString(viewHead("Activity", note, activityFilter(v.UnreadOnly)))
	b.WriteString(`<div class="vlist">`)
	switch {
	case len(v.Items) == 0 && v.UnreadOnly:
		b.WriteString(`<p class="empty">Nothing unread. Press u to show everything.</p>`)
	case len(v.Items) == 0:
		b.WriteString(`<p class="empty">No activity yet. Mentions, replies, reactions and direct messages show here.</p>`)
	}
	for _, it := range v.Items {
		b.WriteString(r.activityRow(it))
	}
	b.WriteString(`</div></div>`)
	return b.String(), r.images
}

// activityRow is one item of the Activity view.
func (r *renderer) activityRow(it ActivityRow) string {
	var b strings.Builder
	class := "vrow arow"
	if it.Unread {
		class += " unread"
	}
	open := ""
	if !it.Openable {
		open = ` data-closed="1"`
	}
	fmt.Fprintf(&b, `<article class="%s" data-key="%s" data-read="%t"%s>`, class, esc(it.Key), !it.Unread, open)
	who := it.Who
	if it.WhoID != "" {
		who = r.person(it.WhoID)
		if who == "you" {
			who = "You"
		}
	}
	b.WriteString(`<div class="where" role="button">` + activityShape(it.Kind))
	if who != "" {
		b.WriteString(`<span class="name">` + esc(who) + `</span>`)
	}
	b.WriteString(`<span class="what">` + esc(it.What) + `</span>`)
	if when := r.when(it.When); when != "" {
		b.WriteString(`<span class="when">` + esc(when) + `</span>`)
	}
	if it.Unread {
		b.WriteString(`<span class="fresh">unread</span>`)
	}
	b.WriteString(`</div>`)
	var body string
	if it.Reaction != "" {
		body = `<span class="reacted">` + r.emoji(it.Reaction) + `</span>`
	}
	if it.Yours && it.Text != "" {
		body += `<span class="you">You:</span> `
	}
	if it.Text != "" {
		body += r.mrkdwn(it.Text)
	} else if it.Kind == "saved_reminder" {
		body += `<p class="quiet">Open Slack to see this reminder</p>`
	}
	if body != "" {
		b.WriteString(`<div class="body">` + body + `</div>`)
	}
	b.WriteString(`</article>`)
	return b.String()
}

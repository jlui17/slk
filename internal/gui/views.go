package gui

import (
	"fmt"
	"strings"
)

// A view is what slk shows in its messages pane in place of a
// conversation (Threads, Drafts, Activity), which the page draws in its
// channel column. Each view is a part of its own (view-<name>), empty
// while slk does not show it, rendered in a file of its own: the
// script's views.js shows whichever view part is not empty in place of
// the conversation.
//
// A view's row takes a click anywhere, and holds links and buttons of
// its own (a mention, a key's button), which the content of a button
// cannot be: the line the row starts with (.where) is its button to a
// screen reader, and an app's Home row has the button it draws. The
// Inbox's rows and the search results are drawn the same way.

// ActionOpenView shows a view in slk, as Enter on its row in slk's
// sidebar does. The target names the workspace only.
const ActionOpenView = "open-view"

// OpenView is the view to show, by its name: "threads", "drafts" or
// "activity".
type OpenView struct {
	View string `json:"view"`
}

// ListView is a view's row at the top of the channel list, as slk's
// sidebar draws its Threads, Drafts and Activity rows.
type ListView struct {
	Name  string // as OpenView names it
	Label string
	// Count is the number slk's sidebar shows beside the row, 0 for none.
	Count int
	// Count's look: Addressed is a count of things addressed to the
	// reader, the amber pill (Activity); Quiet is how many there are
	// rather than how many are unread, a grey number (Drafts); neither
	// is a count of unread things, a bright number (Threads). Waits is
	// the amber pill of what waits for the reader (the Inbox).
	Addressed, Quiet, Waits bool
	// Current says slk shows the view.
	Current bool
	// Pinned is how many of the Inbox row's Count are threads the
	// reader pinned, which the t3 look leaves out (threadpreview.go).
	Pinned int
}

// viewIcons are the views' shapes in the list, by name, drawn as the
// list's other shapes are.
var viewIcons = map[string]string{
	"inbox":    svgOpen + `<path d="M2.5 9.5 4.5 3.5h7l2 6v3h-11z"/><path d="M2.5 9.5h3.2l.8 1.5h3l.8-1.5h3.2"/></svg>`,
	"threads":  svgOpen + `<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/></svg>`,
	"drafts":   svgOpen + `<path d="m10.5 3 2.5 2.5L6 12.5l-3 .5.5-3z"/></svg>`,
	"activity": svgOpen + `<circle cx="8" cy="8" r="2.4"/><path d="M10.4 5.6V9a1.6 1.6 0 0 0 3.1 0V8a5.5 5.5 0 1 0-2.2 4.4"/></svg>`,
}

// writeListViews draws the views' rows at the top of the list. A row is
// a list row (.lrow) the list's keys and clicks reach, named by
// data-view instead of a conversation's id.
func writeListViews(b *strings.Builder, views []ListView) {
	if len(views) == 0 {
		return
	}
	b.WriteString(`<div class="lviews">`)
	for _, v := range views {
		class := "lrow lview"
		if v.Count > 0 && !v.Quiet {
			class += " unread"
		}
		attrs := ""
		if v.Current {
			attrs = ` aria-current="page"`
		}
		fmt.Fprintf(b, `<button type="button" class="%s" tabindex="-1" data-id="@%s" data-view="%s"%s><span class="g" aria-hidden="true">%s</span><span class="nm">%s</span>`,
			class, esc(v.Name), esc(v.Name), attrs, viewIcons[v.Name], esc(v.Label))
		switch {
		case v.Count == 0:
		case v.Waits:
			b.WriteString(inboxRowCount(v.Count, v.Count-v.Pinned)) // threadpreview.go
		case v.Addressed:
			fmt.Fprintf(b, `<span class="pill" aria-label="%d unread">%s</span>`, v.Count, mentionCount(v.Count))
		case v.Quiet:
			fmt.Fprintf(b, `<span class="num quiet" aria-label="%d">%d</span>`, v.Count, v.Count)
		default:
			fmt.Fprintf(b, `<span class="num" aria-label="%d unread">%s</span>`, v.Count, mentionCount(v.Count))
		}
		b.WriteString(`</button>`)
	}
	b.WriteString(`</div>`)
}

// viewHead is a view's header in the channel column: its title, a note
// at the right in small grey, then the view's own controls, as HTML. Its
// data-title is the page's title.
func viewHead(title, note string, controls ...string) string {
	right := ""
	if note != "" {
		right = `<span class="count">` + esc(note) + `</span>`
	}
	return fmt.Sprintf(`<header class="head-in" data-title="%s"><span class="chan">%s</span>%s%s</header>`, esc(title), esc(title), right, strings.Join(controls, ""))
}

// when is when ts was, standing alone in a view's row: the clock time
// today, else the day as a day divider names it.
func (r *renderer) when(ts string) string {
	if w := r.lastReply(ts); w != "yesterday" {
		return w
	}
	return "Yesterday"
}

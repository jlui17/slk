package gui

import (
	"fmt"
	"strings"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/pinned"
)

// The picker's actions (docs/fork.md, "Pinned threads"). Each names the
// thread in its Target (team, channel, thread; no message).
const (
	// ActionPreviewThread asks slk for the thread under the picker's
	// cursor, for its preview. It marks nothing read.
	ActionPreviewThread = "preview-thread"
	// ActionPinThread pins the thread and opens it: it moves slk's place.
	ActionPinThread = "pin-thread"
	// ActionPinThreadInPlace pins the thread and moves nothing: slk's
	// place and the reader's keys stay where they are.
	ActionPinThreadInPlace = "pin-thread-in-place"
)

// PinThread is pin-thread's own field. The page sends none. A tab loaded
// before pin-thread-in-place came sends Open, false for its pin that
// stays, and slk takes that one as pin-thread-in-place (pagePinThread).
type PinThread struct {
	Open *bool `json:"open"`
}

// ThreadPreview is the thread-preview part: the thread under the
// picker's cursor as slk's cache holds it, read without opening it in
// slk's thread panel, so reading it marks nothing read. The zero
// ThreadPreview says no thread was asked for.
type ThreadPreview struct {
	TeamID    string
	ChannelID string
	ThreadTS  string
	// Loading says slk is still reading the thread: from its cache, or
	// from Slack when the cache has none of its replies. Messages holds
	// what slk has so far (the root, when the conversation shows it).
	Loading bool
	// Failed is why slk could read nothing of the thread, "" when it
	// could.
	Failed string
	// NotMember is the refusal of a pin in a conversation the user has
	// not joined, "" when they have.
	NotMember string
	Title     string // the root, flattened to one line
	Channel   string // the conversation's name
	Glyph     string // "hash", "lock" or "person", as a pinned row's
	// Pinned says the thread is pinned already, Word its row's word
	// then (a time, ShapeNone, draws nothing).
	Pinned bool
	Word   pinned.Word
	// Replies is how many replies the thread has; People names who
	// wrote in it ("2 people and Claude").
	Replies int
	People  string
	// Thread is the messages and the lookups, as the thread part draws
	// them; only Parent and Replies may be empty.
	Thread Thread
}

// svgBack leads the preview's "‹ List", the way back to the list in a
// pane too narrow for both.
const svgBack = svgOpen + `<path d="m10 3.5-4.5 4.5 4.5 4.5"/></svg>`

// The words a preview says of itself.
const (
	previewNothing = "Move to a thread to see it here."
	previewFoot    = "Reading here does not mark it read."
	previewLoading = "Reading the thread from Slack."
)

const partThreadPreview = "thread-preview"

// SetThreadPreview renders v into the thread-preview part and keeps it
// when it differs from the one held. It reads v only during the call.
func (s *Store) SetThreadPreview(v ThreadPreview) {
	emptied := s.since()
	s.keep(emptied, s.render(partThreadPreview, "the preview", func() (string, map[string]imageRef) { return renderThreadPreview(v) }))
}

// PreviewDraft is the draft row's title for a preview: what the
// sidebar's "New thread · Picking" row says the cursor is on.
func PreviewDraft(v ThreadPreview) string {
	switch {
	case v.ThreadTS == "" || v.Title == "":
		return "Move to a thread"
	case v.Pinned:
		return "Already pinned: " + v.Title
	}
	return v.Title
}

// renderThreadPreview is the preview: its header (the title, where it
// is, and the view's one main button), a line of what the thread is,
// its messages, and the foot that says reading here marks nothing read.
// The root names the thread it shows (data-key, as a pinned row's), so
// the page can tell a preview that came late for another row. Its
// messages carry ids of their own ("p-<ts>"): the same message can show
// in the conversation beside it.
func renderThreadPreview(v ThreadPreview) (string, map[string]imageRef) {
	r := &renderer{t: v.Thread, images: map[string]imageRef{}, ids: "p-"}
	var b strings.Builder
	if v.ThreadTS == "" {
		fmt.Fprintf(&b, `<div class="pv" data-key="" data-state="none" data-draft="%s"><div class="pv-head"><button type="button" class="pv-back" tabindex="-1" title="Back to the list   h">%sList</button></div><p class="pv-none">%s</p></div>`,
			esc(PreviewDraft(v)), svgBack, previewNothing)
		return b.String(), r.images
	}
	state := "ready"
	switch {
	case v.Failed != "":
		state = "failed"
	case v.Loading:
		state = "loading"
	}
	attrs := ""
	if v.Pinned {
		attrs = " data-pinned"
	}
	if v.NotMember != "" {
		attrs += " data-refused"
	}
	fmt.Fprintf(&b, `<div class="pv" data-team="%s" data-key="%s" data-channel="%s" data-thread="%s" data-state="%s" data-draft="%s"%s>`,
		esc(v.TeamID), esc(v.ChannelID+"/"+v.ThreadTS), esc(v.ChannelID), esc(v.ThreadTS), state, esc(PreviewDraft(v)), attrs)
	b.WriteString(`<div class="pv-head"><button type="button" class="pv-back" tabindex="-1" title="Back to the list   h">` + svgBack + `List</button>`)
	fmt.Fprintf(&b, `<span class="pv-title" title="%s">%s</span><span class="pv-where">%s%s</span>`, esc(v.Title), esc(v.Title), pinnedIcon(v.Glyph, "g"), esc(v.Channel))
	if v.NotMember == "" {
		label := "Pin and open"
		if v.Pinned {
			label = "Open"
		}
		fmt.Fprintf(&b, `<button type="button" class="btn main pv-go" tabindex="-1">%s<kbd>↵</kbd></button>`, label)
	}
	b.WriteString(`</div><div class="pv-meta"><div class="in">`)
	var meta []string
	if v.Pinned {
		meta = append(meta, `<span class="pv-pinned">`+pinnedIcon(string(pinned.ShapePin), "")+`Already pinned</span>`)
	}
	meta = append(meta, `<span>`+esc(previewReplies(v.Replies))+`</span>`)
	if v.People != "" {
		meta = append(meta, `<span>`+esc(v.People)+`</span>`)
	}
	if v.Pinned && v.Word.Shape != pinned.ShapeNone && v.Word.Kind != pinned.KindTime {
		meta = append(meta, pinnedWordHTML(v.Word))
	}
	b.WriteString(strings.Join(meta, `<span class="sep" aria-hidden="true">·</span>`))
	b.WriteString(`</div></div>`)
	if v.NotMember != "" {
		b.WriteString(`<p class="pv-why" role="status">` + esc(v.NotMember) + `</p>`)
	}
	b.WriteString(`<div class="pv-stream"><div class="pv-in">`)
	t := v.Thread
	msgs := make([]core.MessageItem, 0, 1+len(t.Replies))
	if t.Parent.TS != "" {
		msgs = append(msgs, t.Parent)
	}
	msgs = append(msgs, t.Replies...)
	fmt.Fprintf(&b, `<div class="msgs" data-team="%s" data-thread="%s">`, esc(v.TeamID), esc(v.ChannelID+"/"+v.ThreadTS))
	loc := t.Now.Location()
	var last time.Time
	for i, m := range msgs {
		if day, ok := dayOf(m.TS, loc); ok && !day.Equal(last) {
			fmt.Fprintf(&b, `<div class="day" id="pd-%s">%s</div>`, esc(m.TS), esc(dayLabel(day, t.Now)))
			last = day
		}
		b.WriteString(r.message(m, i > 1 && core.Continues(msgs[i-1], m, loc)))
	}
	b.WriteString(`</div>`)
	switch {
	case v.Failed != "":
		b.WriteString(`<p class="pv-note" role="status">` + esc(v.Failed) + `</p>`)
	case v.Loading:
		b.WriteString(`<p class="pv-note pv-loading" role="status">` + previewLoading + `</p>`)
	}
	b.WriteString(`</div></div><p class="pv-foot">` + previewFoot + `</p></div>`)
	return b.String(), r.images
}

// previewReplies is a thread's reply count as the picker says it.
func previewReplies(n int) string {
	if n == 0 {
		return "No replies yet"
	}
	return replyCount(n)
}

// pinnedRepliesWords ends a pinned thread's replies line under its root
// in the conversation: "· Waits for you · Pinned" (spec 2.5). The word
// is the pinned row's, but for a time, a snooze's wake or a settle,
// which say nothing beside "Pinned". Nothing for a thread not pinned.
func pinnedRepliesWords(n ThreadNote) string {
	if !n.Pinned {
		return ""
	}
	var b strings.Builder
	switch n.Word.Kind {
	case pinned.KindTime, pinned.KindSnoozed, pinned.KindSettled, "":
	default:
		b.WriteString(`<span class="pw">` + pinnedWordHTML(n.Word) + `</span>`)
	}
	b.WriteString(`<span class="pinmark">` + pinnedIcon(string(pinned.ShapePin), "") + `Pinned</span>`)
	return b.String()
}

// The Inbox in the t3 look leaves out the threads the reader pinned, as
// the pinned sidebar shows them (spec 2.5); the slk look, which has no
// sidebar, keeps them. Both looks get one part: a pinned row carries
// data-pinned, and each count is written for both, the t3 look's (.out)
// beside the slk look's (.all), when they differ. inboxPinnedHint says
// why the rows are not there.
const inboxPinnedHint = "Threads you pinned are in your sidebar, so they are not repeated here."

// inboxOut is how many of rows are not pinned.
func inboxOut(rows []InboxRow) int {
	n := 0
	for _, r := range rows {
		if !r.Pinned {
			n++
		}
	}
	return n
}

// inboxCount is a group's count, all of its rows and those not pinned.
func inboxCount(all, out int) string {
	switch {
	case all == 0:
		return ""
	case all == out:
		return fmt.Sprintf(`<span class="n">%d</span>`, all)
	case out == 0:
		return fmt.Sprintf(`<span class="n all">%d</span>`, all)
	}
	return fmt.Sprintf(`<span class="n all">%d</span><span class="n out">%d</span>`, all, out)
}

// inboxHead is the Inbox's header: its name, and what it holds in a
// few words, for both looks.
func inboxHead(v Inbox) string {
	words := func(waiting, working, fresh int) string {
		var note []string
		if waiting > 0 {
			note = append(note, fmt.Sprintf("%d wait for you", waiting))
		}
		if working == 1 {
			note = append(note, "1 agent working")
		} else if working > 1 {
			note = append(note, fmt.Sprintf("%d agents working", working))
		}
		if fresh > 0 {
			note = append(note, fmt.Sprintf("%d new in Slack", fresh))
		}
		return strings.Join(note, " · ")
	}
	all := words(len(v.Waiting), len(v.Working), len(v.New))
	out := words(inboxOut(v.Waiting), inboxOut(v.Working), inboxOut(v.New))
	if all == out {
		return viewHead("Inbox", all)
	}
	right := ""
	if all != "" {
		right += `<span class="count all">` + esc(all) + `</span>`
	}
	if out != "" {
		right += `<span class="count out">` + esc(out) + `</span>`
	}
	return fmt.Sprintf(`<header class="head-in" data-title="Inbox"><span class="chan">Inbox</span>%s</header>`, right)
}

// inboxPinnedNote is the t3 look's line that says the pinned threads are
// left out, when any is.
func inboxPinnedNote(v Inbox) string {
	for _, g := range [][]InboxRow{v.Waiting, v.Working, v.New, v.Earlier} {
		if inboxOut(g) < len(g) {
			return `<p class="inote-pinned">` + inboxPinnedHint + `</p>`
		}
	}
	return ""
}

// inboxRowCount is the Inbox's row's count in the list, all that waits
// and, in the t3 look, what waits outside the pinned threads.
func inboxRowCount(all, out int) string {
	pill := func(cls string, n int) string {
		return fmt.Sprintf(`<span class="pill%s" aria-label="%d wait for you">%s</span>`, cls, n, mentionCount(n))
	}
	switch {
	case all == out:
		return pill("", all)
	case out == 0:
		return pill(" all", all)
	}
	return pill(" all", all) + pill(" out", out)
}

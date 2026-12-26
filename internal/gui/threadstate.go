package gui

import (
	"cmp"
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// The open thread's state (docs/fork.md, "Pinned threads", P1.6): what
// the t3 look draws around the open thread for a pinned thread. slk
// words it all (pinned.SentenceOf); threadstate.js places the part's
// slots in the thread's column and sends the actions its controls name.
// Every control names the thread this part was rendered for (the root's
// data-thread), and the page acts only while that thread is the one its
// messages show.

const partThreadState = "thread-state"

// ThreadState is the thread-state part. The zero ThreadState draws
// nothing; one with a TeamID and no thread says no thread is open.
type ThreadState struct {
	TeamID string
	// ChannelID and ThreadTS are the open thread, "" when none is.
	ChannelID, ThreadTS string
	// Title is the thread's root, one line; Where its conversation's
	// name and Glyph its kind ("hash", "lock", "person").
	Title, Where, Glyph string
	Root                string // the root's line, the title's tooltip; "" when Title is it
	// Pinned says the thread is pinned in the workspace. Sentence is the
	// line under the header; Snoozed and Settled pick the controls' moves
	// (Wake for Snooze, Un-settle for Settle).
	Pinned           bool
	Sentence         pinned.Sentence
	Snoozed, Settled bool
	// Listed says the sidebar lists the thread without a pin
	// (unpinned.go): it has the Claude Code control, whose start pins it.
	Listed bool
	// NewTS is the first reply under the New line: the thread pane's own
	// unread boundary ("" for none).
	NewTS string
	// Follow is the header's Claude Code control (stage 2, docs/fork.md
	// "Follow with Claude Code, the page"), and Session the session's
	// word on its chip. Line is the line above the box
	// (pinned.SessionLineOf), zero for none.
	Follow  Follow
	Session pinned.Word
	Line    pinned.SessionLine
}

// Follow is the open thread's Claude Code control in its header.
type Follow string

const (
	FollowNone  Follow = ""      // none: slk is not in herdr, or the thread is not pinned
	FollowStart Follow = "start" // "Claude Code": no session yet, the button shows the panel
	FollowUnset Follow = "unset" // "Set [claude_code] in config.toml to follow threads"
	FollowChip  Follow = "chip"  // "Claude Code | <the session's word>"
)

// The controls' moves: the actions they send, and "snooze", which opens
// the sidebar's snooze menu (pinned.js) for the thread.
const (
	threadStateSnooze = "snooze"
)

// SetThreadState renders v into the thread-state part and keeps it when
// it differs from the one held.
func (s *Store) SetThreadState(v ThreadState) {
	emptied := s.since()
	s.keep(emptied, s.render(partThreadState, "the thread's state", func() (string, map[string]imageRef) { return renderThreadState(v), nil }))
}

// threadStateControl is one of the header's controls: the move it makes,
// the key's name in slk.pinned.keys, its label, its tooltip and its
// icon. A labelled control shows its label; the others are icons whose
// label shows in the Slack view, where the pin control is the only one.
type threadStateControl struct {
	action, key, label, tip, icon string
	labelled, pressed             bool
}

func threadStateControls(v ThreadState) []threadStateControl {
	if !v.Pinned {
		return []threadStateControl{{action: ActionPinThreadInPlace, key: "pin", label: "Pin", tip: "Pin: keep it in your sidebar", icon: string(pinned.ShapePin), labelled: true}}
	}
	snooze := threadStateControl{action: threadStateSnooze, key: "snooze", label: "Snooze", tip: "Snooze: hide it until a time you pick", icon: "wake"}
	if v.Snoozed {
		snooze = threadStateControl{action: ActionWakeThread, key: "snooze", label: "Wake", tip: "Wake: bring it back to your list now", icon: "wake", pressed: true}
	}
	settle := threadStateControl{action: ActionSettleThread, key: "settle", label: "Settle", tip: "Settle: you are done with it; it moves to Settled", icon: string(pinned.ShapeCheckCircle)}
	if v.Settled {
		settle = threadStateControl{action: ActionUnsettleThread, key: "settle", label: "Un-settle", tip: "Un-settle: bring it back to your list", icon: string(pinned.ShapeCheckCircle), pressed: true}
	}
	unpin := threadStateControl{action: ActionUnpinThread, key: "pin", label: "Unpin", tip: "Unpin: take it out of your sidebar", icon: "unpin"}
	return []threadStateControl{snooze, settle, unpin}
}

// renderThreadState is the part: its root names the thread it is for,
// and holds four slots the script places: the title (the thread view's
// header), the controls (the header's right), the sentence (under the
// header) and the line above the box, empty in stage 1. The controls
// slot starts with an empty session slot, where stage 2's Follow button
// goes.
func renderThreadState(v ThreadState) string {
	if v.TeamID == "" {
		return ""
	}
	var b strings.Builder
	if v.ThreadTS == "" {
		fmt.Fprintf(&b, `<div class="ts" data-team="%s" data-thread=""><p class="ts-none" data-slot="none">No thread is open. Press <kbd>n</kbd> for New thread, or pick a row in the sidebar.</p></div>`, esc(v.TeamID))
		return b.String()
	}
	attrs := ""
	if v.Pinned {
		attrs += ` data-pinned`
	}
	if v.Listed {
		attrs += ` data-listed`
	}
	fmt.Fprintf(&b, `<div class="ts" data-team="%s" data-thread="%s" data-new="%s"%s>`, esc(v.TeamID), esc(v.ChannelID+"/"+v.ThreadTS), esc(v.NewTS), attrs)
	fmt.Fprintf(&b, `<div class="ts-title" data-slot="title"><span class="tt" title="%s">%s</span><span class="tw">%s<span>%s</span></span></div>`,
		esc(cmp.Or(v.Root, v.Title)), esc(v.Title), pinnedIcon(v.Glyph, "g"), esc(v.Where))
	b.WriteString(`<div class="ts-controls" data-slot="controls"><span class="ts-session" data-slot="session">` + followHTML(v) + `</span>`)
	for _, c := range threadStateControls(v) {
		cls := "ts-ctl"
		if c.labelled {
			cls += " ts-main"
		}
		fmt.Fprintf(&b, `<button type="button" class="%s" data-action="%s" data-key="%s" title="%s" aria-label="%s" aria-pressed="%t">%s`,
			cls, esc(c.action), esc(c.key), esc(c.tip), esc(c.label), c.pressed, pinnedIcon(c.icon, ""))
		b.WriteString(`<span class="nm">` + esc(c.label) + `</span></button>`)
	}
	b.WriteString(`</div>`)
	b.WriteString(threadSentenceHTML(v))
	b.WriteString(`<div class="ts-line" data-slot="line">` + sessionLineHTML(v.Line) + `</div></div>`)
	return b.String()
}

// followHTML is the header's session slot: the button that shows the
// Claude Code panel ("Claude Code" at every width: under 900 px the
// header drops the thread's channel first, threadstate.css), the button
// that says [claude_code] is not set and does nothing ("Set
// [claude_code] to follow" under 900 px, where the whole sentence would
// leave the title no room; its tooltip has it all), or the session's
// chip with its word, which shows or hides the session's panel
// (session.js: "panel" is the page's own move, no action of slk's). With
// no session, or a stopped one, it shows the panel too, where a session
// starts with his first message or with the follow (docs/fork.md, "A
// session starts on his first message"): the button names no follow,
// since showing the panel starts none. Wherever a start can be sent (no
// session, a stopped one) the slot also holds the chip of a start on its
// way ("Claude Code | Starting", followStartingHTML), hidden: the page
// shows it in the other's place from his Enter until slk draws the
// session or refuses the start (session.js, starting).
func followHTML(v ThreadState) string {
	switch v.Follow {
	case FollowStart:
		return `<button type="button" class="ts-ctl ts-main ts-follow" data-action="panel" data-key="session" title="Show Claude Code beside this thread: write to it, or have it follow the thread" aria-label="Claude Code">` +
			pinnedIcon("claude", "") + `<span class="nm">Claude<span class="long"> Code</span></span></button>` + followStartingHTML
	case FollowUnset:
		return `<button type="button" class="ts-ctl ts-unset" aria-disabled="true" title="Set [claude_code] in config.toml to follow threads">` +
			pinnedIcon("claude", "") + `<span class="nm">Set [claude_code]<span class="long"> in config.toml</span> to follow<span class="long"> threads</span></span></button>`
	case FollowChip:
		w := v.Session
		tip := "Show or hide the Claude Code session beside the thread"
		if w.Kind == pinned.KindStopped {
			tip = "Its session stopped. Show its panel to continue it or start a new one"
		}
		chip := fmt.Sprintf(`<button type="button" class="ts-chip" data-action="panel" data-key="session" data-s="%s" title="%s" aria-label="Claude Code session">%s<span class="lbl">Claude Code</span>%s</button>`,
			esc(string(w.Kind)), esc(tip), pinnedIcon("claude", "cc"), pinnedWordHTML(w))
		if w.Kind == pinned.KindStopped {
			chip += followStartingHTML + followContinuingHTML
		}
		return chip
	}
	return ""
}

// followStartingHTML is the header's chip while a start is on its way:
// the chip of a session that works, with the word Starting.
var followStartingHTML = fmt.Sprintf(`<button type="button" class="ts-chip" data-action="panel" data-key="session" data-s="%s" data-starting hidden title="Claude Code is starting. Show or hide its panel" aria-label="Claude Code session">%s<span class="lbl">Claude Code</span>%s</button>`,
	esc(string(pinned.StartingWord().Kind)), pinnedIcon("claude", "cc"), pinnedWordHTML(pinned.StartingWord()))

// followContinuingHTML is the header's chip while a continue of a
// stopped session is on its way: the same chip with the word Continuing
// (session.js, continuing).
var followContinuingHTML = fmt.Sprintf(`<button type="button" class="ts-chip" data-action="panel" data-key="session" data-s="%s" data-continuing hidden title="Claude Code is continuing. Show or hide its panel" aria-label="Claude Code session">%s<span class="lbl">Claude Code</span>%s</button>`,
	esc(string(pinned.ContinuingWord().Kind)), pinnedIcon("claude", "cc"), pinnedWordHTML(pinned.ContinuingWord()))

// sessionLineHTML is the line above the box, while the session's panel
// is hidden: the session's lead in bold, its text, and its button, which
// shows the panel ("panel", session.js).
func sessionLineHTML(l pinned.SessionLine) string {
	if l.Lead == "" {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="ts-sline">` + pinnedIcon(string(pinned.ShapePause), "") + `<span class="t"><b>` + esc(l.Lead) + `</b>`)
	if l.Text != "" {
		b.WriteString(" " + esc(l.Text))
	}
	b.WriteString(`</span>`)
	if l.Button != "" {
		b.WriteString(`<button type="button" class="ts-act" data-action="panel" data-key="session" title="Show the Claude Code session beside the thread">` + esc(l.Button) + `</button>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

// threadSentenceHTML is the line under the header: the row's word with
// its shape (none when the row shows a time), the cause, and the button
// of a parked thread (Wake or Un-settle), which sends the same move as
// the header's control.
func threadSentenceHTML(v ThreadState) string {
	s := v.Sentence
	var b strings.Builder
	fmt.Fprintf(&b, `<p class="ts-sentence" data-slot="sentence" data-kind="%s">`, esc(string(s.Word.Kind)))
	if w := s.Word; w.Text != "" {
		cls := ""
		if w.Shape == pinned.ShapeArc {
			cls = "spin"
		}
		chip := ""
		if w.Chip {
			chip = ` data-chip`
		}
		fmt.Fprintf(&b, `<span class="w" data-tone="%s" data-weight="%d"%s>%s%s</span> `, esc(string(w.Tone)), w.Weight, chip, pinnedIcon(string(w.Shape), cls), esc(w.Text))
	}
	if s.Key != "" {
		// The key cap stands before the sentence's full stop.
		b.WriteString(`<span class="tx">` + esc(strings.TrimSuffix(s.Text, ".")) + ` <kbd>` + esc(s.Key) + `</kbd>.</span>`)
	} else {
		b.WriteString(`<span class="tx">` + esc(s.Text) + `</span>`)
	}
	switch s.Button {
	case "Wake":
		b.WriteString(`<button type="button" class="ts-act" data-action="` + ActionWakeThread + `" data-key="snooze">Wake</button>`)
	case "Un-settle":
		b.WriteString(`<button type="button" class="ts-act" data-action="` + ActionUnsettleThread + `" data-key="settle">Un-settle</button>`)
	}
	b.WriteString(`</p>`)
	return b.String()
}

package gui

import (
	"fmt"
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// The Claude Code session panel (docs/fork.md, "The Claude Code session
// panel (P3)"): the session that follows the open pinned thread, beside
// it. slk words all of it; session.js places the part's slots in the
// panel's column, keeps the box the reader types in, and sends the
// actions its controls name. Every control names the thread this part
// was rendered for, and an answer names the ask it was drawn for.

const partSession = "session"

// SessionPanel is the session part. The zero SessionPanel draws nothing;
// one with a thread and no Word says no session follows that thread.
type SessionPanel struct {
	TeamID              string
	ChannelID, ThreadTS string
	// Word is the session's state word, zero when no session follows the
	// thread. Running says claude still runs (any state but Stopped).
	Word    pinned.Word
	Running bool
	// Items are the transcript's last items, oldest first; Earlier is how
	// many before them the panel does not show.
	Items   []SessionItem
	Earlier int
	// Prompts counts the reader's prompts in the whole transcript, the
	// ones the panel does not show too: the page tells by it that slk has
	// drawn a message he just sent (session.js, placeSent).
	Prompts int
	// Turns are the turns' lines (sessionturns.go), in the order of the
	// items they stand at.
	Turns []SessionTurn
	// Now is when slk drew a running turn's line, in Unix seconds, and 0
	// with none that counts. It is no part of the line: the line would
	// change, and be sent again with the turn's work, each second.
	Now int64
	// Work is what the session runs in the background (sessionwork.go),
	// oldest first; WorkUnknown says slk missed lines and does not know.
	Work        []SessionWork
	WorkUnknown bool
	// Ask is the open permission ask, nil with none.
	Ask *SessionAsk
	// Stopped says why the session stopped, nil while it runs and while it
	// comes back.
	Stopped *SessionStopped
	// ComesBack says no process runs the session and nobody ended it
	// (docs/fork.md, "A session comes back when its thread is opened"): the
	// box takes the reader's message, which starts it again with what the
	// row shows. Halted is its card when a turn or a question of it was
	// lost, nil for one that went between turns.
	ComesBack bool
	Halted    *SessionHalted
	// Connecting says slk has not heard from the claude host whether the
	// session still runs: the panel draws what slk kept of it and nothing
	// slk does not know (no card, no line where it was lost, no row that
	// says it works), its box says it is connecting and takes nothing,
	// and no key but scrolling and hiding does anything.
	Connecting bool
	// Folder is where claude runs; Started its age ("started 12 min ago"),
	// shown while it runs (under "Next session" it would read as that
	// one's); HostNote slk's word on the claude host ("Reconnecting to
	// the claude host…"), "" for none.
	Folder, Started, HostNote string
	// Placeholder is the box's words in this state.
	Placeholder string
	// Options is the composer row (sessionoptions.go): what the session
	// runs with, or what his message or Continue starts it again with
	// (one that comes back, a stopped one slk can continue); or with
	// OptionsNext the thread's choice for its next session, beside a
	// stopped one slk cannot continue.
	Options     []SessionOptionRow
	OptionsNext bool
	// OptionsNote is a line the row says after its buttons ("Fast mode
	// is off: Opus 5.6 has none."), "" for none.
	OptionsNote string
	// CanFollow says a follow can start here: [claude_code] has a
	// first_message with {link} and the thread has a Slack thread. A
	// session started with the reader's own first message needs neither.
	// FollowSays is what a follow's first message says as far as slk knows
	// before it has asked Slack for the thread's link: first_message with
	// an ellipsis where the link comes. The page shows it as his message
	// on its way from his press on the follow until slk draws the session.
	CanFollow  bool
	FollowSays string
	// Prestart is the panel of a pinned thread with no session yet
	// (sessionoptions.go): its options row and Start, once Loading is
	// over (slk has read the thread's kept options).
	Prestart, Loading bool
	// Message says what the reader's message does while no process runs
	// the session (docs/fork.md, "A session starts on his first
	// message"): SessionMessageStarts starts a session with it as its
	// first message (before a session, and beside a stopped one slk
	// cannot continue), SessionMessageResumes starts the session again
	// with it (one that comes back, and a stopped one slk can continue).
	// "" while it runs, where the message goes to it, and where slk can
	// run no session: there the box takes nothing.
	Message string
	// Began is when the session started, as a number: the page tells by
	// it that slk drew another session of the thread than the one it
	// showed, with his first message in it (session.js, placeSent). It is
	// in seconds, as the cache keeps a session's start, so a session reads
	// the same after slk restarts.
	Began string
	// For names whose options the row holds, which a choice on it names
	// back (SessionOption.For): Began where the row is the session's own
	// (it runs, comes back, or stopped and slk can continue it), else
	// SessionForNew.
	For string
	// Choice is the next new session's options ("opus/high/auto/folder"),
	// which a start sends back: the row's before a session and beside a
	// stopped one slk cannot continue. Continues is what Continue, or the
	// reader's message, resumes the session with, which either sends
	// back: the row's of a stopped session slk can continue and of one
	// that comes back.
	Choice, Continues string
	// New is the panel of the new session he may start in the place of a
	// stopped one slk can continue, as the panel of a thread before a
	// session (sessionPrestartHTML): the page shows it once he asks for a
	// new session (session.js, asNew). nil elsewhere.
	New *SessionPanel
}

// What the reader's message does while no process runs the session
// (SessionPanel.Message).
const (
	SessionMessageStarts  = "start"
	SessionMessageResumes = "resume"
)

// SessionItem is one line of the transcript.
type SessionItem struct {
	Kind   SessionItemKind
	Text   string
	Tool   string // SessionItemTool, SessionItemAnswer: the tool's name
	Detail string // SessionItemTool, SessionItemAnswer: what it acts on
	Failed bool   // SessionItemTool: its result was an error
	// SessionItemText: a text that is still coming: claude is writing
	// it, and Text is what it has written so far.
	Coming bool
	// html is a SessionItemText's Markdown as HTML, once the store has it
	// (sessiontexts.go); nil, the draw renders the text.
	html *string
	// SessionItemTool: it ran when the reader interrupted the turn, and
	// was stopped; it did not fail.
	Stopped bool
	// denied marks a call the reader's answer denied, which has no line
	// (sessionAnswersFirst).
	denied bool
	// SessionItemWork: the kind of the work that ended, a SessionWork's
	// Kind ("agent", "command").
	WorkKind string
	// BySlk marks a SessionItemYou slk sent by itself: the message that
	// continues a session whose turn was lost.
	BySlk bool
	// Note is what slk added to a SessionItemYou as the session got it,
	// after the message's own text: its note on what the lost process ran
	// in the background.
	Note string
	// SessionItemLost: the work the session ran in the background when
	// slk lost it, and whether slk had missed lines of it.
	Work        []SessionWork
	WorkUnknown bool
	// SessionItemTool, past its line (sessiongroups.go): a command's
	// output, an edit's counts and lines, the to-do list.
	Output         string
	HasOutput      bool
	Added, Removed int
	Diff           string
	Todos          []SessionTodo
	// SessionItemTool: the command whole, when Detail's one line is not
	// all of it.
	Whole string
}

// SessionItemKind is what a SessionItem shows.
type SessionItemKind string

const (
	SessionItemYou    SessionItemKind = "you"    // the reader's prompt
	SessionItemText   SessionItemKind = "text"   // the assistant's text
	SessionItemTool   SessionItemKind = "tool"   // one tool call, one line
	SessionItemTurn   SessionItemKind = "turn"   // a turn's end
	SessionItemError  SessionItemKind = "error"  // an error claude or slk reported
	SessionItemNote   SessionItemKind = "note"   // a line of claude's that is no JSON
	SessionItemAnswer SessionItemKind = "answer" // the reader's answer to an ask
	SessionItemLost   SessionItemKind = "lost"   // where slk lost the session's process
	SessionItemInfo   SessionItemKind = "info"   // slk's word on the session
)

// SessionAsk is the open ask: May it run Tool on Detail?
type SessionAsk struct {
	Request, Tool, Detail string
}

// SessionStopped is why the session stopped, in slk's words, and the
// last lines claude wrote to its stderr. More is a second, smaller line
// under Why, "" for none. Continue says slk can resume it
// (continue-session); Notes say what Continue runs with other than what
// the session ran with (an option slk no longer offers). Failed says it
// did not end by his stop nor by Claude Code's own clean exit: its line
// wears the amber triangle of what needs him, where a session that only
// stopped has the grey square. ByReader says he ended it: it has no
// card, and Why and Notes are quiet lines at the transcript's end
// (sessionEndedHTML).
type SessionStopped struct {
	Why      string
	More     string
	Stderr   []string
	Continue bool
	Notes    []string
	Failed   bool
	ByReader bool
}

// SessionHalted is the card of a session slk lost in a turn or at a
// question, which waits for the reader: Asked is the question it waited
// on ("" for a lost turn), Why slk's sentence for why it did not continue
// it by itself ("" when the loss is the reason), Notes what Continue runs
// with other than what the session ran with.
type SessionHalted struct {
	Asked string
	Why   string
	Notes []string
	// Work says it was lost between turns while it ran work in the
	// background, not in a turn.
	Work bool
}

// SetSessionPanel renders v into the session part and keeps it when it
// differs from the one held.
func (s *Store) SetSessionPanel(v SessionPanel) {
	emptied := s.since()
	s.keep(emptied, s.render(partSession, "the Claude Code session", func() (string, map[string]imageRef) {
		v.Items = s.sessionTexts.rendered(v.Items) // sessiontexts.go
		return renderSessionPanelLines(v), nil
	}))
}

// sessionShapes are the panel's own icons, beside pinnedShapes.
var sessionShapes = map[string]string{
	"tool": `<path d="m3.5 5 3 3-3 3M8.5 11.5h4"/>`,
	// A tool call's icon by what it does (sessiongroups.go).
	"eye":    `<path d="M1.8 8s2.3-4.2 6.2-4.2S14.2 8 14.2 8s-2.3 4.2-6.2 4.2S1.8 8 1.8 8z"/><circle cx="8" cy="8" r="1.8"/>`,
	"pen":    `<path d="m10.6 2.9 2.5 2.5-7.6 7.6-3 .5.5-3zM9.2 4.3l2.5 2.5"/>`,
	"globe":  `<circle cx="8" cy="8" r="5.7"/><path d="M2.3 8h11.4M8 2.3c-2.2 2.2-2.2 9.2 0 11.4M8 2.3c2.2 2.2 2.2 9.2 0 11.4"/>`,
	"list":   `<path d="m2.5 4.4 1 1 1.7-1.8M7.6 4.5h5.9M2.5 10.4l1 1 1.7-1.8M7.6 10.5h5.9"/>`,
	"wrench": `<path d="M10.4 2.6a3.2 3.2 0 0 0-3.6 4.4l-4.3 4.3a1.3 1.3 0 0 0 1.9 1.9l4.3-4.3a3.2 3.2 0 0 0 4.4-3.6l-2 2-1.9-.5-.5-1.9z"/>`,
	"folder": `<path d="M2.5 4.5A1 1 0 0 1 3.5 3.5h3l1.5 1.5h4.5a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/>`,
	"hide":   `<path d="m6 3.5 4.5 4.5L6 12.5"/>`,
	"back":   `<path d="M10 3.5 5.5 8l4.5 4.5"/>`,
	"end":    `<path d="M8 2.5v5M5 4.2a5 5 0 1 0 6 0"/>`,
	"fast":   `<path d="M9.2 1.8 3.6 9h4l-.8 5.2L12.4 7h-4z"/>`,
	"edits":  `<path d="M10.6 2.9 13.1 5.4 5.6 12.9l-3.1.6.6-3.1z"/><path d="M9 4.5 11.5 7"/>`,
	"plan":   `<path d="M6.5 4.5h6.5M6.5 8h6.5M6.5 11.5h6.5M3.2 4.5h.1M3.2 8h.1M3.2 11.5h.1"/>`,
	"auto":   `<path d="M8 2.2 12.8 4v3.9c0 2.8-2 4.9-4.8 5.9-2.8-1-4.8-3.1-4.8-5.9V4z"/><path d="m5.9 8 1.5 1.5 2.7-2.9"/>`,
	"opens":  `<path d="m4.5 6.5 3.5 3.5 3.5-3.5"/>`,
	// Work in the background that is no command and no agent
	// (sessionwork.go): a monitor is a pulse, a task a box with a dot.
	"monitor": `<path d="M1.8 8.5h2.6l1.7-4.3 3.2 7.6 1.6-3.3h3.3"/>`,
	"task":    `<path d="M5 3h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><circle cx="8" cy="8" r="1.2"/>`,
}

// sessionIcon is the svg of one of the panel's icons or of the pinned
// threads' shapes.
func sessionIcon(shape, cls string) string {
	if p, ok := sessionShapes[shape]; ok {
		if cls != "" {
			cls = " " + cls
		}
		return `<svg class="i` + cls + `" viewBox="0 0 16 16" aria-hidden="true">` + p + `</svg>`
	}
	return pinnedIcon(shape, cls)
}

// renderSessionPanelLines is the part, with a PartLine between the lines
// of its transcript (partlines.go): a root naming the thread, the state
// (its word's kind), the open ask's request and whether claude runs; then
// the head (the mark, "Claude Code", the word, Stop and Hide), the
// transcript, the dock's card (the ask, or why it stopped) and the foot.
// The box is the page's own, under the card: the part gives its words.
func renderSessionPanelLines(v SessionPanel) string {
	if v.TeamID == "" || v.ThreadTS == "" {
		return ""
	}
	var b strings.Builder
	ask := ""
	if v.Ask != nil {
		ask = v.Ask.Request
	}
	fmt.Fprintf(&b, `<div class="sp" data-team="%s" data-thread="%s" data-state="%s" data-ask="%s" data-running="%t" data-resumes="%t" data-connecting="%t" data-placeholder="%s" data-prestart="%t" data-choice="%s" data-continues="%s" data-prompts="%d" data-message="%s" data-began="%s" data-for="%s">`,
		esc(v.TeamID), esc(v.ChannelID+"/"+v.ThreadTS), esc(string(v.Word.Kind)), esc(ask), v.Running, v.ComesBack, v.Connecting, esc(v.Placeholder), v.Prestart, esc(v.Choice), esc(v.Continues), v.Prompts, esc(v.Message), esc(v.Began), esc(v.For))
	if v.Prestart { // sessionoptions.go
		return b.String() + sessionPrestartHTML(v, false) + sessionStartingHTML + `</div>`
	}
	if v.Word.Text == "" {
		b.WriteString(`</div>`)
		return b.String()
	}
	b.WriteString(`<div class="sp-head" data-slot="head"><span class="sp-ttl">` + pinnedIcon("claude", "") + `<span class="sp-ttlw">Claude Code</span></span>` + sessionWordHTML(v.Word) + `<span class="sp-gap"></span>`)
	if v.Running || v.ComesBack {
		// Ending the session is not interrupting a turn (the box's own
		// button, session.js): its own words, a power shape, quiet. A
		// session that comes back is ended the same way: it stays ended.
		b.WriteString(`<button type="button" class="sp-ctl sp-end" data-action="` + ActionStopSession + `" data-key="X" title="End the session: Claude Code exits, and a new session starts fresh (X)" aria-label="End the session">` + sessionIcon("end", "") + `<span class="nm">End session</span></button>`)
	}
	b.WriteString(`<button type="button" class="sp-ctl" data-action="panel" data-key="s" title="Hide the panel. The session goes on." aria-label="Hide the panel">` + sessionIcon("hide", "") + `</button></div>`)
	b.WriteString(`<div class="sp-talk"`)
	if v.Now > 0 {
		fmt.Fprintf(&b, ` data-now="%d"`, v.Now)
	}
	b.WriteString(` data-slot="talk">`)
	if v.Earlier > 0 {
		fmt.Fprintf(&b, `<p class="sp-earlier">%s not shown.</p>`, esc(sessionPlural(v.Earlier, "earlier line")))
	}
	lines, now := sessionItemsHTML(v)
	b.WriteString(lines)
	b.WriteString(sessionWorkHTML(v)) // sessionwork.go
	b.WriteString(now)
	if v.Stopped != nil && v.Stopped.ByReader {
		b.WriteString(sessionEndedHTML(*v.Stopped))
	}
	b.WriteString(`</div><div class="sp-card" data-slot="card">`)
	switch {
	case v.Ask != nil:
		b.WriteString(sessionAskHTML(*v.Ask))
	case v.Halted != nil:
		b.WriteString(sessionHaltedHTML(*v.Halted, sessionRowWarns(v))) // sessionoptions.go
	case v.Stopped != nil && !v.Stopped.ByReader:
		b.WriteString(sessionStoppedHTML(v))
	}
	// Beside a stopped session his message starts a new one: the follow,
	// which starts one with no message of his, is over the box, as before
	// a session (sessionPrestartHTML).
	if v.Stopped != nil && v.CanFollow && v.Message == SessionMessageStarts {
		b.WriteString(`<div class="sp-actions">` + sessionFollowHTML(v.FollowSays) + `</div>`)
	}
	b.WriteString(`</div>` + sessionOptionsHTML(v) + sessionFootHTML(v)) // sessionoptions.go
	if v.Stopped != nil {                                                // a start can be sent beside it
		b.WriteString(sessionStartingHTML)
		if v.Stopped.Continue {
			b.WriteString(sessionContinuingHTML)
		}
	}
	if v.New != nil {
		b.WriteString(sessionNewHTML(*v.New))
	}
	b.WriteString(`</div>`)
	return b.String()
}

// sessionNewHTML is the panel of the new session he may start in a
// stopped session's place (SessionPanel.New), which the part holds and
// shows in no slot: once he asks for a new session the page draws its
// slots in the panel's (session.js, asNew). It is the panel of a thread
// before a session, and what the root says of the session it says of the
// new one: what his message does (it starts one), with what (its row's
// choice), and the box's words.
func sessionNewHTML(n SessionPanel) string {
	return fmt.Sprintf(`<div data-new hidden data-message="%s" data-choice="%s" data-placeholder="%s" data-for="%s">`, esc(n.Message), esc(n.Choice), esc(n.Placeholder), esc(n.For)) + sessionPrestartHTML(n, true) + `</div>`
}

// sessionNewWordHTML stands in the head of the new session's panel while
// it shows in a stopped session's place, where a session's word stands:
// what the panel is, in the quiet ink, with no shape, since it is no
// state of a session. The thread header's chip keeps the stopped
// session's word: that is the thread's session until he sends.
var sessionNewWordHTML = `<span class="st" data-tone="` + esc(string(pinned.ToneGrey)) + `">New session</span>`

// sessionBackHTML is the first line of that panel's transcript: the way
// back to the stopped session as a button he can see and press, a quiet
// line as slk's own words in a transcript are. It names no key: Esc from
// the panel's keys does the same (session.js, toSession).
var sessionBackHTML = `<p class="sp-info sp-toold"><button type="button" class="sp-back" data-action="to-session" title="Show the stopped session again. Nothing starts.">` + sessionIcon("back", "") + `Back to the stopped session</button></p>`

// sessionContinuingHTML is the word of a continue on its way, which the
// part of a stopped session slk can continue holds and shows in no slot,
// as sessionStartingHTML is a start's: the page puts it in the head from
// his c, or his message, until slk draws the session running again or
// refuses (session.js, continuing).
var sessionContinuingHTML = `<div data-continuing hidden>` + sessionWordHTML(pinned.ContinuingWord()) + `</div>`

// sessionStartingHTML is the word of a start on its way, which the part
// holds wherever a start can be sent and shows in no slot: the page puts
// it in the panel's head, where the session's word stands, from his
// Enter (or his press on the follow) until slk draws the session it
// started or refuses the start (session.js, starting).
var sessionStartingHTML = `<div data-starting hidden>` + sessionWordHTML(pinned.StartingWord()) + `</div>`

// sessionWordHTML is the state word with its shape, as the chip has it.
func sessionWordHTML(w pinned.Word) string {
	cls := ""
	if w.Shape == pinned.ShapeArc {
		cls = "spin"
	}
	return fmt.Sprintf(`<span class="st" data-tone="%s">%s%s</span>`, esc(string(w.Tone)), pinnedIcon(string(w.Shape), cls), esc(w.Text))
}

// sessionItemHTML is one line of the transcript; tool calls are
// sessionItemsHTML's.
func sessionItemHTML(it SessionItem) string {
	switch it.Kind {
	case SessionItemYou:
		return `<div class="sp-you"><p>` + strings.ReplaceAll(esc(it.Text), "\n", "<br>") + `</p></div>`
	case SessionItemText:
		// A text still coming is the Markdown of what has come so far
		// (shown). With nothing of it to draw yet (it starts with a
		// table's head) it has no element.
		if it.Coming {
			if strings.TrimSpace(it.shown()) == "" {
				return ""
			}
			return `<div class="sp-text" data-coming="true">` + it.markdown() + `</div>`
		}
		return `<div class="sp-text">` + it.markdown() + `</div>` // sessiontexts.go
	case SessionItemTurn:
		// A turn's end with no words is drawn where its turn began (Turns).
		if it.Text == "" {
			return ""
		}
		return `<p class="sp-turn">` + esc(it.Text) + `</p>`
	case SessionItemInfo:
		// No rule: the rule is the mark of a line of work.
		return `<p class="sp-info">` + esc(it.Text) + `</p>`
	case SessionItemError:
		return `<p class="sp-error">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>` + esc(it.Text) + `</span></p>`
	case SessionItemLost:
		return sessionLostHTML(it, false)
	case SessionItemNote:
		return `<pre class="sp-note">` + esc(it.Text) + `</pre>`
	}
	return ""
}

// sessionBySlkHTML is a message slk sent by itself, the item at index at:
// in the reader's bubble's place, outlined where his are filled, on one
// line that starts with whose it is. The page marks a line that cuts the
// message (session.js, fitBySlk), and it is then a fold: it has its
// chevron, at its end as every line that opens has it, and a click or o
// opens it to the message whole.
func sessionBySlkHTML(it SessionItem, at int) string {
	return fmt.Sprintf(`<details class="sp-you sp-byslk" data-fold="s%d"><summary><span class="sp-by">slk sent this by itself:</span> <span class="sp-said">%s</span>%s</summary></details>`,
		at, esc(it.Text), sessionChevron)
}

// sessionYouHTML is a message to the session, the item at index at, with
// what slk added to it (it.Note) as slk's: one slk sent by itself is one
// fold with the note after its own words, as the session got it; the
// reader's is his bubble, then the note as a message slk sent by itself.
func sessionYouHTML(it SessionItem, at int) string {
	switch {
	case it.BySlk && it.Note != "":
		it.Text += "\n\n" + it.Note
		return sessionBySlkHTML(it, at)
	case it.BySlk:
		return sessionBySlkHTML(it, at)
	case it.Note != "":
		return sessionItemHTML(SessionItem{Kind: SessionItemYou, Text: it.Text}) + sessionBySlkHTML(SessionItem{Text: it.Note}, at)
	}
	return sessionItemHTML(it)
}

// sessionLostHTML is the line where slk lost the session. waits says the
// session is halted there and waits for the reader: the line is amber, as
// everything that needs him. Once the session went on from it (slk or he
// continued it) the line only marks the place, in the quiet ink.
func sessionLostHTML(it SessionItem, waits bool) string {
	cls := "sp-lost"
	if waits {
		cls += " sp-lost-waits"
	}
	return `<p class="` + cls + `">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>` + esc(it.Text) + `</span></p>` + sessionLostWorkHTML(it)
}

// sessionLostWorkHTML is the work the session ran in the background when
// slk lost it, under the line of the loss: one row for each, its kind
// and what it was, as the open background line lists them. "" with none.
func sessionLostWorkHTML(it SessionItem) string {
	if len(it.Work) == 0 {
		return ""
	}
	head := "It ran this in the background, which the session that comes back cannot reach:"
	if it.WorkUnknown {
		head = "It ran this in the background, and slk missed lines, so there may be more. The session that comes back cannot reach it:"
	}
	var b strings.Builder
	b.WriteString(`<div class="sp-lostwork"><p>` + head + `</p><ul>`)
	for _, w := range it.Work {
		b.WriteString(`<li><b>` + sessionWorkLabel(w.Kind) + `</b>` + sessionLostWhatHTML(w) + `</li>`)
	}
	b.WriteString(`</ul></div>`)
	return b.String()
}

// sessionLostWhatHTML is what a lost task was: an agent's task as the
// words it is, in the list's own face, and any other in the code face,
// as the command it is.
func sessionLostWhatHTML(w SessionWork) string {
	if sessionWorkKind(w.Kind) == "agent" && w.What != "" {
		return ` <span>` + esc(w.What) + `</span>`
	}
	return sessionDetailHTML(w.What)
}

// sessionDetailHTML is a tool's detail, in the code face, after its name.
func sessionDetailHTML(d string) string {
	if d == "" {
		return ""
	}
	return ` <code>` + esc(d) + `</code>`
}

// sessionAskHTML is the open ask's card: what it asks, Deny and Allow.
// Both name the ask's request, so an answer drawn for one ask is refused
// once another is open.
func sessionAskHTML(a SessionAsk) string {
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="sp-ask" data-request="%s" role="group" aria-label="Claude Code asks">`, esc(a.Request))
	b.WriteString(`<p class="sp-lab">` + pinnedIcon(string(pinned.ShapePause), "") + `Waits for you</p>`)
	b.WriteString(`<p class="sp-q">May it run <b>` + esc(a.Tool) + `</b>` + sessionDetailHTML(a.Detail) + `?</p>`)
	fmt.Fprintf(&b, `<div class="sp-acts"><button type="button" class="sp-btn" data-action="%s" data-allow="false" data-request="%s">Deny<kbd>n</kbd></button>`, ActionAnswerSession, esc(a.Request))
	fmt.Fprintf(&b, `<button type="button" class="sp-btn sp-main" data-action="%s" data-allow="true" data-request="%s">Allow<kbd>y</kbd></button></div>`, ActionAnswerSession, esc(a.Request))
	// The hint names no key: the box's own button names the key that
	// denies, which is the reader's to set (enterkey.js).
	b.WriteString(`<p class="sp-hint">Or write in the box below to deny it with your words.</p></div>`)
	return b.String()
}

// sessionHaltedHTML is the card of a session slk lost in a turn or at a
// question: what was lost, why slk did not continue it by itself, and
// Continue, which sends [claude_code]'s continue_message; the box under
// it takes the reader's own words instead, and says so itself. It has
// the Stopped card's shape (sessionStoppedHTML): the state's shape before
// the bold sentence, here the amber triangle, the lines under it, and
// the buttons as its last row. The word Halted is in the panel's head.
// The row is this session's own, so with rowWarns (its mode, which
// Continue resumes it in, is Bypass permissions) the warning sits beside
// Continue.
func sessionHaltedHTML(h SessionHalted, rowWarns bool) string {
	var b strings.Builder
	b.WriteString(`<div class="sp-halted" role="group" aria-label="The session halted"><p class="sp-why">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>`)
	if h.Asked != "" {
		b.WriteString(`<b>slk lost the session while it waited for your answer to:</b> ` + esc(h.Asked) + `</span></p>`)
		b.WriteString(`<p class="sp-cnote">The question is gone too. Continue, and it asks again if it still needs to.</p>`)
	} else if h.Work {
		b.WriteString(`<b>slk lost the session while it ran work in the background.</b></span></p>`)
	} else {
		b.WriteString(`<b>slk lost the session in the middle of a turn.</b></span></p>`)
	}
	if h.Why != "" {
		b.WriteString(`<p class="sp-cnote">` + esc(h.Why) + `</p>`)
	}
	for _, n := range h.Notes {
		b.WriteString(`<p class="sp-cnote">` + esc(n) + `</p>`)
	}
	warning := ""
	if rowWarns {
		warning = sessionWarningHTML()
	}
	b.WriteString(sessionActsHTML(warning, `<button type="button" class="sp-btn sp-main" data-action="`+ActionContinueSession+`" data-key="c" title="Continue this session where it was lost (c)">Continue<kbd>c</kbd></button>`) + `</div>`)
	return b.String()
}

// sessionEndedHTML is the end of the transcript of a session he ended
// (SessionStopped.ByReader): slk's sentence for it, and under it what
// continuing it changes, each a quiet line, as slk's own words in a
// transcript are (SessionItemInfo). It has no card: nothing waits for
// him, and his message in the box continues it.
func sessionEndedHTML(s SessionStopped) string {
	var b strings.Builder
	for _, line := range append([]string{s.Why}, s.Notes...) {
		b.WriteString(`<p class="sp-info sp-ended">` + esc(line) + `</p>`)
	}
	return b.String()
}

// sessionStoppedHTML is the card of a session that stopped by itself:
// why, alone in its line, claude's last stderr lines, and Continue where
// slk can continue it, which continues it with no words of his. His
// message in the box continues it too, and nothing on the card starts
// another session. A session slk cannot continue has no button: his
// message starts a new one. A session that failed (SessionStopped.Failed)
// has the amber triangle before why, and keeps claude's last lines in a
// short window too.
//
// A card with Continue has the warning beside it when the row's mode is
// Bypass permissions, as a halted session's card has: the row is the
// session's own, which Continue and his message resume it with. The
// warning of a card with no Continue is in the box's row
// (sessionOptionsHTML). The card's parts come in this order at every
// height of the window: the page gives them fewer rows in a short one
// and never another order.
func sessionStoppedHTML(v SessionPanel) string {
	s := *v.Stopped
	var b strings.Builder
	shape := pinned.ShapeSquare
	if s.Failed {
		b.WriteString(`<div class="sp-stopped sp-stopfailed">`)
		shape = pinned.ShapeTriangle
	} else {
		b.WriteString(`<div class="sp-stopped">`)
	}
	b.WriteString(`<p class="sp-why">` + pinnedIcon(string(shape), "") + `<span><b>` + esc(s.Why) + `</b></span></p>`)
	if s.More != "" {
		b.WriteString(`<p class="sp-cnote">` + esc(s.More) + `</p>`)
	}
	if len(s.Stderr) > 0 {
		b.WriteString(`<pre class="sp-stderr" aria-label="The last lines Claude Code wrote to stderr">` + esc(strings.Join(s.Stderr, "\n")) + `</pre>`)
	}
	for _, n := range s.Notes {
		b.WriteString(`<p class="sp-cnote">` + esc(n) + `</p>`)
	}
	if s.Continue {
		warning := ""
		if sessionRowWarns(v) {
			warning = sessionWarningHTML()
		}
		b.WriteString(sessionActsHTML(warning, `<button type="button" class="sp-btn sp-main" data-action="`+ActionContinueSession+`" data-key="c" title="Continue this session where it stopped (c)">Continue<kbd>c</kbd></button>`))
	}
	b.WriteString(`</div>`)
	return b.String()
}

// sessionPlural is "1 earlier line", "3 earlier lines".
func sessionPlural(n int, what string) string {
	if n == 1 {
		return "1 " + what
	}
	return fmt.Sprintf("%d %ss", n, what)
}

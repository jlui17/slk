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
	// Ask is the open permission ask, nil with none.
	Ask *SessionAsk
	// Stopped says why the session stopped, nil while it runs.
	Stopped *SessionStopped
	// Folder is where claude runs; Started its age ("started 12 min ago").
	Folder, Started string
	// Placeholder is the box's words in this state.
	Placeholder string
}

// SessionItem is one line of the transcript.
type SessionItem struct {
	Kind   SessionItemKind
	Text   string
	Tool   string // SessionItemTool, SessionItemAnswer: the tool's name
	Detail string // SessionItemTool, SessionItemAnswer: what it acts on
	Failed bool   // SessionItemTool: its result was an error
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
)

// SessionAsk is the open ask: May it run Tool on Detail?
type SessionAsk struct {
	Request, Tool, Detail string
}

// SessionStopped is why the session stopped, in slk's words, and the
// last lines claude wrote to its stderr.
type SessionStopped struct {
	Why    string
	Stderr []string
}

// SetSessionPanel renders v into the session part and keeps it when it
// differs from the one held.
func (s *Store) SetSessionPanel(v SessionPanel) {
	emptied := s.since()
	s.keep(emptied, s.render(partSession, "the Claude Code session", func() (string, map[string]imageRef) { return renderSessionPanel(v), nil }))
}

// sessionShapes are the panel's own icons, beside pinnedShapes.
var sessionShapes = map[string]string{
	"tool":   `<path d="m3.5 5 3 3-3 3M8.5 11.5h4"/>`,
	"folder": `<path d="M2.5 4.5A1 1 0 0 1 3.5 3.5h3l1.5 1.5h4.5a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/>`,
	"hide":   `<path d="m6 3.5 4.5 4.5L6 12.5"/>`,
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

// renderSessionPanel is the part: a root naming the thread, the state
// (its word's kind), the open ask's request and whether claude runs; then
// the head (the mark, "Claude Code", the word, Stop and Hide), the
// transcript, the dock's card (the ask, or why it stopped) and the foot.
// The box is the page's own, under the card: the part gives its words.
func renderSessionPanel(v SessionPanel) string {
	if v.TeamID == "" || v.ThreadTS == "" {
		return ""
	}
	var b strings.Builder
	ask := ""
	if v.Ask != nil {
		ask = v.Ask.Request
	}
	fmt.Fprintf(&b, `<div class="sp" data-team="%s" data-thread="%s" data-state="%s" data-ask="%s" data-running="%t" data-placeholder="%s">`,
		esc(v.TeamID), esc(v.ChannelID+"/"+v.ThreadTS), esc(string(v.Word.Kind)), esc(ask), v.Running, esc(v.Placeholder))
	if v.Word.Text == "" {
		b.WriteString(`</div>`)
		return b.String()
	}
	b.WriteString(`<div class="sp-head" data-slot="head"><span class="sp-ttl">` + pinnedIcon("claude", "") + `Claude Code</span>` + sessionWordHTML(v.Word) + `<span class="sp-gap"></span>`)
	if v.Running {
		b.WriteString(`<button type="button" class="sp-ctl" data-action="` + ActionStopSession + `" data-key="X" title="Stop the session. A new one starts fresh." aria-label="Stop the session">` + pinnedIcon(string(pinned.ShapeSquare), "") + `<span class="nm">Stop</span></button>`)
	}
	b.WriteString(`<button type="button" class="sp-ctl" data-action="panel" data-key="s" title="Hide the panel. The session goes on." aria-label="Hide the panel">` + sessionIcon("hide", "") + `</button></div>`)
	b.WriteString(`<div class="sp-talk" data-slot="talk">`)
	if v.Earlier > 0 {
		fmt.Fprintf(&b, `<p class="sp-earlier">%s not shown.</p>`, esc(sessionPlural(v.Earlier, "earlier line")))
	}
	for _, it := range v.Items {
		b.WriteString(sessionItemHTML(it))
	}
	if v.Word.Kind == pinned.KindSessionWorking {
		b.WriteString(`<p class="sp-working">` + pinnedIcon(string(pinned.ShapeArc), "spin") + `Working</p>`)
	}
	b.WriteString(`</div><div class="sp-card" data-slot="card">`)
	switch {
	case v.Ask != nil:
		b.WriteString(sessionAskHTML(*v.Ask))
	case v.Stopped != nil:
		b.WriteString(sessionStoppedHTML(*v.Stopped))
	}
	b.WriteString(`</div><p class="sp-foot" data-slot="foot">` + sessionIcon("folder", "") + `<span class="sp-folder">` + esc(v.Folder) + `</span>`)
	if v.Started != "" {
		b.WriteString(`<span class="sp-age">· ` + esc(v.Started) + `</span>`)
	}
	b.WriteString(`</p></div>`)
	return b.String()
}

// sessionWordHTML is the state word with its shape, as the chip has it.
func sessionWordHTML(w pinned.Word) string {
	cls := ""
	if w.Shape == pinned.ShapeArc {
		cls = "spin"
	}
	return fmt.Sprintf(`<span class="st" data-tone="%s">%s%s</span>`, esc(string(w.Tone)), pinnedIcon(string(w.Shape), cls), esc(w.Text))
}

// sessionItemHTML is one line of the transcript.
func sessionItemHTML(it SessionItem) string {
	switch it.Kind {
	case SessionItemYou:
		return `<div class="sp-you">` + sessionTextHTML(it.Text) + `</div>`
	case SessionItemText:
		return `<div class="sp-text">` + sessionTextHTML(it.Text) + `</div>`
	case SessionItemTool:
		failed := ""
		if it.Failed {
			failed = `<span class="sp-failed">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `failed</span>`
		}
		return `<p class="sp-tool">` + sessionIcon("tool", "") + `<b>` + esc(it.Tool) + `</b>` + sessionDetailHTML(it.Detail) + failed + `</p>`
	case SessionItemTurn:
		return `<p class="sp-turn">` + esc(it.Text) + `</p>`
	case SessionItemError:
		return `<p class="sp-error">` + pinnedIcon(string(pinned.ShapeTriangle), "") + `<span>` + esc(it.Text) + `</span></p>`
	case SessionItemNote:
		return `<pre class="sp-note">` + esc(it.Text) + `</pre>`
	case SessionItemAnswer:
		return `<p class="sp-answer">` + esc(it.Text) + ` · <b>` + esc(it.Tool) + `</b>` + sessionDetailHTML(it.Detail) + `</p>`
	}
	return ""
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
	b.WriteString(`<p class="sp-hint">Or write in the box below: Enter denies it with your words.</p></div>`)
	return b.String()
}

// sessionStoppedHTML is why the session stopped, how to start a new one,
// and claude's last stderr lines.
func sessionStoppedHTML(s SessionStopped) string {
	var b strings.Builder
	b.WriteString(`<div class="sp-stopped"><p class="sp-why">` + pinnedIcon(string(pinned.ShapeSquare), "") + `<span><b>` + esc(s.Why) + `</b> <kbd>s</kbd> starts a new session.</span></p>`)
	if len(s.Stderr) > 0 {
		b.WriteString(`<pre class="sp-stderr" aria-label="The last lines Claude Code wrote to stderr">` + esc(strings.Join(s.Stderr, "\n")) + `</pre>`)
	}
	b.WriteString(`<div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="` + ActionStartSession + `" data-key="session">Start a new session<kbd>s</kbd></button></div></div>`)
	return b.String()
}

// sessionTextHTML is text claude or the reader wrote: paragraphs at its
// blank lines, its fenced blocks as code, `code` inline, every other
// mark as it is.
func sessionTextHTML(s string) string {
	var b strings.Builder
	parts := strings.Split(s, "```")
	for i, p := range parts {
		if i%2 == 1 && i < len(parts)-1 {
			// A fence's first line names its language: not shown.
			if nl := strings.IndexByte(p, '\n'); nl >= 0 && !strings.ContainsAny(p[:nl], " \t") {
				p = p[nl+1:]
			}
			b.WriteString(`<pre><code>` + esc(strings.TrimRight(p, "\n")) + `</code></pre>`)
			continue
		}
		if i%2 == 1 {
			p = "```" + p // an unclosed fence is text
		}
		for _, para := range strings.Split(p, "\n\n") {
			para = strings.Trim(para, "\n")
			if strings.TrimSpace(para) == "" {
				continue
			}
			b.WriteString(`<p>` + sessionInlineHTML(para) + `</p>`)
		}
	}
	return b.String()
}

// sessionInlineHTML is one paragraph: `code` in the code face, its line
// breaks kept.
func sessionInlineHTML(s string) string {
	var b strings.Builder
	parts := strings.Split(s, "`")
	for i, p := range parts {
		switch {
		case i%2 == 1 && i < len(parts)-1:
			b.WriteString(`<code>` + esc(p) + `</code>`)
		case i%2 == 1:
			b.WriteString("`" + strings.ReplaceAll(esc(p), "\n", "<br>"))
		default:
			b.WriteString(strings.ReplaceAll(esc(p), "\n", "<br>"))
		}
	}
	return b.String()
}

// sessionPlural is "1 earlier line", "3 earlier lines".
func sessionPlural(n int, what string) string {
	if n == 1 {
		return "1 " + what
	}
	return fmt.Sprintf("%d %ss", n, what)
}

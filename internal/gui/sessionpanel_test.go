package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

func sessionPanelOf(s pinned.SessionState) SessionPanel {
	return SessionPanel{
		TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100",
		Word: pinned.SessionWord(pinned.Session{State: s}, time.Time{}), Running: s != pinned.StateStopped,
		Folder: "/src/kiosk", Started: "started 12 min ago", Placeholder: "Tell it what to do on this computer",
	}
}

// With no thread nothing is drawn; with a thread and no session only the
// root, which names the thread, so the page knows no session follows it.
func TestRenderSessionPanel_NoSession(t *testing.T) {
	if got := renderSessionPanel(SessionPanel{TeamID: "T1"}); got != "" {
		t.Errorf("no thread draws %q", got)
	}
	got := renderSessionPanel(SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100"})
	if want := `<div class="sp" data-team="T1" data-thread="C1/1.000100" data-state="" data-ask="" data-running="false" data-placeholder="" data-prestart="false" data-choice="" data-continues=""></div>`; got != want {
		t.Errorf("no session draws\n%s\nwant\n%s", got, want)
	}
}

// Each item kind draws as its own line; Working adds its turning arc;
// a running session has Stop, and every session Hide.
func TestRenderSessionPanel_Transcript(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Earlier = 3
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "/follow-slack-thread https://example.slack.com/archives/C1/p1000100"},
		{Kind: SessionItemText, Text: "Reading the thread.\n\nRun `make build` then:\n```sh\ngo test ./...\n```"},
		{Kind: SessionItemTool, Tool: "Bash", Detail: "git status --short"},
		{Kind: SessionItemTool, Tool: "Read", Detail: "/src/kiosk/notes.md", Failed: true},
		{Kind: SessionItemAnswer, Text: "Denied: not now", Tool: "Bash", Detail: "git push"},
		{Kind: SessionItemTurn, Text: "Turn ended, 42 s"},
		{Kind: SessionItemError, Text: "Claude Code reported an error: rate_limit"},
		{Kind: SessionItemNote, Text: "not json"},
	}
	got := renderSessionPanel(v)
	for _, h := range []string{
		`data-state="session-working"`, `data-running="true"`, `data-placeholder="Tell it what to do on this computer"`,
		`<p class="sp-earlier">3 earlier lines not shown.</p>`,
		`<div class="sp-you"><p>/follow-slack-thread https://example.slack.com/archives/C1/p1000100</p></div>`,
		`<p>Reading the thread.</p><p>Run <code>make build</code> then:</p><div class="md-code"><span class="md-lang">sh</span><pre><code>go <span class="hl-k">test</span> ./...</code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div>`,
		`<b>Bash</b> <code>git status --short</code></p>`,
		`<b>Read</b> <code>/src/kiosk/notes.md</code><span class="sp-failed">`, `failed</span>`,
		`<p class="sp-answer">Denied: not now · <b>Bash</b> <code>git push</code></p>`,
		`<p class="sp-turn">Turn ended, 42 s</p>`, `<pre class="sp-note">not json</pre>`,
		`<p class="sp-working"><svg class="i spin"`, `data-action="stop-session" data-key="X"`, `data-action="panel" data-key="s"`,
		`<span class="sp-folder">/src/kiosk</span><span class="sp-age">· started 12 min ago</span>`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("the panel has no %s:\n%s", h, got)
		}
	}
	stopped := sessionPanelOf(pinned.StateStopped)
	if got := renderSessionPanel(stopped); strings.Contains(got, `data-action="stop-session"`) || strings.Contains(got, "sp-working") {
		t.Errorf("a stopped session has Stop or Working:\n%s", got)
	}
}

// The ask's card names its request on the card and on both answers, so
// an answer drawn for one ask names that ask.
func TestRenderSessionPanel_AskCard(t *testing.T) {
	v := sessionPanelOf(pinned.StateAsks)
	v.Ask = &SessionAsk{Request: "req-7", Tool: "Bash", Detail: "git push"}
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><p class="sp-foot"`)
	for _, h := range []string{
		`<div class="sp-ask" data-request="req-7"`, `May it run <b>Bash</b> <code>git push</code>?`,
		`data-action="answer-session" data-allow="false" data-request="req-7">Deny<kbd>n</kbd>`,
		`data-action="answer-session" data-allow="true" data-request="req-7">Allow<kbd>y</kbd>`,
	} {
		if !strings.Contains(card, h) {
			t.Errorf("the card has no %s:\n%s", h, card)
		}
	}
	if !strings.Contains(renderSessionPanel(v), `data-ask="req-7"`) {
		t.Error("the root does not name the open ask")
	}
}

// A stopped session says why, shows claude's last stderr lines, and
// offers a new session.
func TestRenderSessionPanel_Stopped(t *testing.T) {
	v := sessionPanelOf(pinned.StateStopped)
	v.Stopped = &SessionStopped{Why: "Claude Code exited with code 3.", Stderr: []string{"fake: something broke", "fake: second line"}}
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><p class="sp-foot"`)
	for _, h := range []string{"<span><b>Claude Code exited with code 3.</b></span></p>", ">fake: something broke\nfake: second line</pre>", `data-action="start-session" data-key="session">Start a new session<kbd>s</kbd>`} {
		if !strings.Contains(card, h) {
			t.Errorf("the card has no %s:\n%s", h, card)
		}
	}
	// Its first line is why and nothing else, and its foot is the folder
	// alone: the row under it is headed "Next session".
	if got := renderSessionPanel(v); strings.Contains(got, "<kbd>s</kbd> starts") || strings.Contains(got, "sp-age") || !strings.Contains(got, `<span class="sp-folder">/src/kiosk</span></p>`) {
		t.Errorf("a stopped panel names its keys in its first line, or says when it started:\n%s", got)
	}
}

// A session slk can continue with other options than it ran with says
// so on its card, before the press.
func TestRenderSessionPanel_StoppedSaysWhatContinueChanges(t *testing.T) {
	v := sessionPanelOf(pinned.StateStopped)
	v.Stopped = &SessionStopped{Why: "Stopped by you.", Continue: true, Notes: []string{"slk no longer offers its permission mode, so it continues with Ask first."}}
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><p class="sp-foot"`)
	if h := `<p class="sp-cnote">slk no longer offers its permission mode, so it continues with Ask first.</p><div class="sp-acts">`; !strings.Contains(card, h) {
		t.Errorf("the card has no %s:\n%s", h, card)
	}
}

// Every string slk and claude give the panel is escaped: the transcript,
// the ask, the reason, stderr, the folder, the words.
func TestRenderSessionPanel_Escapes(t *testing.T) {
	bad := "<script>x</script>\"'"
	v := sessionPanelOf(pinned.StateAsks)
	v.Word = pinned.Word{Kind: pinned.Kind(bad), Text: bad, Shape: pinned.ShapeRing, Tone: pinned.Tone(bad)}
	v.TeamID, v.ChannelID, v.ThreadTS, v.Folder, v.Started, v.Placeholder = bad, bad, bad, bad, bad, bad
	for _, k := range []SessionItemKind{SessionItemYou, SessionItemText, SessionItemTool, SessionItemTurn, SessionItemError, SessionItemNote, SessionItemAnswer} {
		v.Items = append(v.Items, SessionItem{Kind: k, Text: bad + "`" + bad + "`\n```\n" + bad + "\n```", Tool: bad, Detail: bad})
	}
	v.Ask = &SessionAsk{Request: bad, Tool: bad, Detail: bad}
	got := renderSessionPanel(v)
	v.Ask, v.Stopped = nil, &SessionStopped{Why: bad, Stderr: []string{bad, bad}}
	got += renderSessionPanel(v)
	for _, b := range []string{"<script>", `"'`, "x</script>"} {
		if strings.Contains(got, b) {
			t.Errorf("the part holds %s unescaped:\n%s", b, got)
		}
	}
}

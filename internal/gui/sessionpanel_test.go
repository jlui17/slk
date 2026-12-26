package gui

import (
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// renderSessionPanel is the part as the page shows it: without what
// stands between its lines.
func renderSessionPanel(v SessionPanel) string {
	return strings.ReplaceAll(renderSessionPanelLines(v), PartLine, "")
}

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
	if want := `<div class="sp" data-team="T1" data-thread="C1/1.000100" data-state="" data-ask="" data-running="false" data-resumes="false" data-connecting="false" data-placeholder="" data-prestart="false" data-choice="" data-continues="" data-prompts="0" data-message="" data-began="" data-for=""></div>`; got != want {
		t.Errorf("no session draws\n%s\nwant\n%s", got, want)
	}
}

// Each item kind draws as its own line; Working ends the transcript with
// the line that says what it does now, under its turning arc;
// a running session has Stop, and every session Hide.
func TestRenderSessionPanel_Transcript(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Earlier = 3
	v.Prompts = 7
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
		`data-prompts="7"`, // the reader's prompts in the whole transcript (session.js, placeSent)
		`<p class="sp-earlier">3 earlier lines not shown.</p>`,
		`<div class="sp-you"><p>/follow-slack-thread https://example.slack.com/archives/C1/p1000100</p></div>`,
		`<p>Reading the thread.</p><p>Run <code>make build</code> then:</p><div class="md-code"><span class="md-lang">sh</span><pre><code>go <span class="hl-k">test</span> ./...</code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div>`,
		`<span class="sp-verb">Ran</span> <span class="sp-det" title="git status --short"><span class="sp-w">git</span> <span class="sp-w">status</span> <span class="sp-w">--short</span></span>` + sessionChevron + `</summary>`,
		`<span class="sp-verb">Read</span> <span class="sp-det" title="/src/kiosk/notes.md"><span class="sp-w">notes.md</span></span> <span class="sp-failed">`, `failed</span>`,
		// His answer to an ask is a quiet line in a call's shape: his mark,
		// slk's word for the answer, then what was asked and his words.
		`<p class="sp-tool sp-answer">` + pinnedIcon("person", "") + `<span class="sp-verb">Denied:</span> <span class="sp-det" title="run git push · not now">run git push · not now</span></p>`,
		`<p class="sp-turn">Turn ended, 42 s</p>`, `<pre class="sp-note">not json</pre>`,
		`<span class="sp-verb">Thinking</span></p></div><div class="sp-card"`,
		`<p class="sp-working"><svg class="i spin"`, `data-action="stop-session" data-key="X"`, `data-action="panel" data-key="s"`,
		`<span class="sp-folder" title="/src/kiosk">/src/kiosk</span><span class="sp-age">· started 12 min ago</span>`,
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
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><div class="sp-foot"`)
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

// A session that stopped by itself says why on a card, with claude's
// last stderr lines. One slk cannot continue has no button: his message
// in the box starts a new session. Where a follow can start, the follow
// is over the box, under the card, as before a session.
func TestRenderSessionPanel_Stopped(t *testing.T) {
	v := sessionPanelOf(pinned.StateStopped)
	v.Message, v.Began, v.For = SessionMessageStarts, "1700000000", SessionForNew
	v.Stopped = &SessionStopped{Why: "Claude Code exited with code 3.", Stderr: []string{"fake: something broke", "fake: second line"}}
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><div class="sp-foot"`)
	// It only stopped: the grey square. One that failed has the triangle,
	// and its card is marked, for the amber and for a short window.
	square, triangle := `<div class="sp-stopped"><p class="sp-why">`+pinnedIcon(string(pinned.ShapeSquare), ""), `<div class="sp-stopped sp-stopfailed"><p class="sp-why">`+pinnedIcon(string(pinned.ShapeTriangle), "")
	v.Stopped.Failed = true
	if failed := between(renderSessionPanel(v), `data-slot="card">`, `</div><div class="sp-foot"`); !strings.HasPrefix(card, square) || !strings.HasPrefix(failed, triangle) {
		t.Errorf("a stopped card does not begin with the square, or a failed one with the triangle:\n%s\n%s", card, failed)
	}
	v.Stopped.Failed = false
	for _, h := range []string{"<span><b>Claude Code exited with code 3.</b></span></p>", ">fake: something broke\nfake: second line</pre>"} {
		if !strings.Contains(card, h) {
			t.Errorf("the card has no %s:\n%s", h, card)
		}
	}
	if strings.Contains(card, "<button") {
		t.Errorf("the card of a session slk cannot continue has a button:\n%s", card)
	}
	// Its foot is the folder alone, and the root says what his message does.
	if got := renderSessionPanel(v); strings.Contains(got, "sp-age") || !strings.Contains(got, `<span class="sp-folder" title="/src/kiosk">/src/kiosk</span></span></div><div data-starting hidden>`) ||
		!strings.Contains(got, `data-message="start" data-began="1700000000" data-for="new">`) {
		t.Errorf("a stopped panel says when it started, or not what his message does:\n%s", got)
	}
	v.CanFollow = true
	card = between(renderSessionPanel(v), `data-slot="card">`, `</div><div class="sp-foot"`)
	if !strings.Contains(card, `</pre></div><div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow"`) || strings.Count(card, "<button") != 1 {
		t.Errorf("where a follow can start, the follow is not alone over the box, under the card:\n%s", card)
	}
}

// A session he ended has no card: one quiet line at the transcript's end
// says so, and what continuing changes under it. His message continues
// it, and nothing over the box starts another.
func TestRenderSessionPanel_StoppedByHim(t *testing.T) {
	v := sessionPanelOf(pinned.StateStopped)
	v.Message, v.CanFollow = SessionMessageResumes, true
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "hello"}}
	v.Stopped = &SessionStopped{Why: "Stopped by you.", Continue: true, ByReader: true, Notes: []string{"slk no longer offers its permission mode, so it continues with Ask first."}}
	got := renderSessionPanel(v)
	if h := `<div class="sp-you"><p>hello</p></div><p class="sp-info sp-ended">Stopped by you.</p><p class="sp-info sp-ended">slk no longer offers its permission mode, so it continues with Ask first.</p></div><div class="sp-card" data-slot="card"></div>`; !strings.Contains(got, h) {
		t.Errorf("the panel has no %s:\n%s", h, got)
	}
	for _, no := range []string{"sp-stopped", "<kbd>c</kbd>", `data-start="follow"`, "Start a new session"} {
		if strings.Contains(got, no) {
			t.Errorf("the panel of a session he ended has %s:\n%s", no, got)
		}
	}
	// The new session he may start in its place is in the part, hidden,
	// as the panel of a thread before a session: its own slots, with the
	// follow over its box, and what the root says of a session (what his
	// message does, with what, and the box's words) said of the new one.
	if strings.Contains(got, "data-new") {
		t.Errorf("with no new session's panel the part holds one:\n%s", got)
	}
	v.New = &SessionPanel{For: SessionForNew, Prestart: true, CanFollow: true, FollowSays: "/follow …", Message: SessionMessageStarts, Choice: "opus/high/auto/folder/on", Placeholder: "Tell it what to do on this computer", Folder: "/src/kiosk"}
	got = renderSessionPanel(v)
	for _, h := range []string{
		`</div><div data-new hidden data-message="start" data-choice="opus/high/auto/folder/on" data-placeholder="Tell it what to do on this computer" data-for="new"><div class="sp-head" data-slot="head">`,
		// It says what it is where a session's word stands, and its
		// transcript's first line is the way back, a button.
		`<span class="sp-ttlw">Claude Code</span></span><span class="st" data-tone="grey">New session</span><span class="sp-gap"></span>`,
		`<div class="sp-talk" data-slot="talk"><p class="sp-info sp-toold"><button type="button" class="sp-back" data-action="to-session" title="Show the stopped session again. Nothing starts.">` + sessionIcon("back", "") + `Back to the stopped session</button></p></div><div class="sp-card" data-slot="card"><div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow" data-says="/follow …"`,
		`<span class="sp-folder" title="/src/kiosk">/src/kiosk</span></span></div></div></div>`,
		// The word of a continue on its way, hidden, as a start's is.
		`<div data-continuing hidden>` + strings.Replace(sessionWordHTML(pinned.StartingWord()), "Starting", "Continuing", 1) + `</div>`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("the part has no %s:\n%s", h, got)
		}
	}
	if !strings.HasSuffix(got, `</span></div></div></div>`) || strings.Index(got, "data-new") < strings.Index(got, "data-starting") {
		t.Errorf("the new session's panel is not the part's last:\n%s", got)
	}
	// The panel before a thread's first session is no new one over a
	// stopped one: it says nothing in its head and has no way back.
	if alone := renderSessionPanel(SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Prestart: true, CanFollow: true}); strings.Contains(alone, "New session") || strings.Contains(alone, "sp-back") {
		t.Errorf("the panel before a session says it is a new one, or has a way back:\n%s", alone)
	}
	// One slk cannot continue: his message starts a new one, and the
	// follow is over the box.
	v.New = nil
	v.Message, v.Stopped.Continue, v.Stopped.Notes = SessionMessageStarts, false, nil
	got = renderSessionPanel(v)
	if strings.Contains(got, "data-continuing") {
		t.Errorf("one slk cannot continue holds the word of a continue on its way:\n%s", got)
	}
	if h := `<p class="sp-info sp-ended">Stopped by you.</p></div><div class="sp-card" data-slot="card"><div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow"`; !strings.Contains(got, h) || strings.Contains(got, "sp-stopped") {
		t.Errorf("the panel has no %s, or has a card:\n%s", h, got)
	}
}

// A session that stopped by itself and slk can continue: his message
// continues it, and its card has Continue, with c, alone: nothing on the
// card starts another session.
func TestRenderSessionPanel_StoppedThatContinues(t *testing.T) {
	v := sessionPanelOf(pinned.StateStopped)
	v.Message, v.CanFollow = SessionMessageResumes, true
	v.Stopped = &SessionStopped{Why: "Claude Code exited.", Continue: true}
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><div class="sp-foot"`)
	want := `</b></span></p><div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="continue-session" data-key="c" title="Continue this session where it stopped (c)">Continue<kbd>c</kbd></button></div></div>`
	if !strings.HasSuffix(card, want) || strings.Count(card, "<button") != 1 {
		t.Errorf("the card does not end with Continue alone, %s:\n%s", want, card)
	}
}

// A session slk can continue with other options than it ran with says
// so on its card, before the press.
func TestRenderSessionPanel_StoppedSaysWhatContinueChanges(t *testing.T) {
	v := sessionPanelOf(pinned.StateStopped)
	v.Stopped = &SessionStopped{Why: "Claude Code exited.", Continue: true, Notes: []string{"slk no longer offers its permission mode, so it continues with Ask first."}}
	card := between(renderSessionPanel(v), `data-slot="card">`, `</div><div class="sp-foot"`)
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

// The line of the loss lists the work the session ran in the background
// under it, each row its kind and its name, escaped; slk's note to the
// session shows as slk's: after its own message's words in one fold,
// under the reader's message as a fold of its own; and a session lost
// with work running says so on its Halted card.
func TestRenderSessionPanel_WhatALostSessionRanInTheBackground(t *testing.T) {
	v := SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100", Word: pinned.Word{Kind: pinned.KindSessionWorking, Text: "Working"}, Running: true,
		Items: []SessionItem{
			{Kind: SessionItemLost, Text: "slk lost the session here.", Work: []SessionWork{{Kind: "command", What: "npm run dev <x>"}, {Kind: "agent", What: "Review & fix"}}},
			{Kind: SessionItemYou, Text: "Continue.", BySlk: true, Note: "Note from slk: <b>"},
			{Kind: SessionItemYou, Text: "mine", Note: "Note two"},
			{Kind: SessionItemLost, Text: "slk lost the session here."},
		}}
	got := renderSessionPanel(v)
	for _, want := range []string{
		`<span>slk lost the session here.</span></p><div class="sp-lostwork"><p>It ran this in the background, which the session that comes back cannot reach:</p><ul><li><b>Command</b> <code>npm run dev &lt;x&gt;</code></li><li><b>Agent</b> <span>Review &amp; fix</span></li></ul></div>`,
		"<span class=\"sp-said\">Continue.\n\nNote from slk: &lt;b&gt;</span>" + sessionChevron + "</summary></details>",
		`<div class="sp-you"><p>mine</p></div><details class="sp-you sp-byslk" data-fold="s2"><summary><span class="sp-by">slk sent this by itself:</span> <span class="sp-said">Note two</span>` + sessionChevron + `</summary></details>`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s in\n%s", want, got)
		}
	}
	if n := strings.Count(got, `class="sp-lostwork"`); n != 1 {
		t.Errorf("%d lists of lost work, want 1: a line with no work has none", n)
	}
	v.Items[0].WorkUnknown = true
	if got := renderSessionPanel(v); !strings.Contains(got, `<div class="sp-lostwork"><p>It ran this in the background, and slk missed lines, so there may be more. The session that comes back cannot reach it:</p>`) {
		t.Errorf("lines missed is not said:\n%s", got)
	}
	v.Running, v.ComesBack, v.Halted = false, true, &SessionHalted{Work: true, Why: "why"}
	if got := renderSessionPanel(v); !strings.Contains(got, `<b>slk lost the session while it ran work in the background.</b></span></p><p class="sp-cnote">why</p>`) {
		t.Errorf("the halted card:\n%s", got)
	}
}

// A session that comes back says so on its root, keeps End session, and
// draws no Stopped card; one lost in a turn draws the Halted card with
// Continue, its question when it had one, and why slk did not continue
// it. slk's own message says whose it is.
func TestRenderSessionPanel_ASessionThatComesBack(t *testing.T) {
	v := SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100", Word: pinned.Word{Kind: pinned.KindFollowing, Text: "Following"}, ComesBack: true,
		Items: []SessionItem{{Kind: SessionItemLost, Text: "slk lost the session here <b>"}, {Kind: SessionItemYou, Text: "Continue.", BySlk: true}, {Kind: SessionItemYou, Text: "mine"}}}
	got := renderSessionPanel(v)
	for _, want := range []string{`data-running="false" data-resumes="true"`, `data-action="` + ActionStopSession + `"`, `<div class="sp-card" data-slot="card"></div>`,
		`<p class="sp-lost"><svg`, `slk lost the session here &lt;b&gt;`, `<details class="sp-you sp-byslk" data-fold="s1"><summary><span class="sp-by">slk sent this by itself:</span> <span class="sp-said">Continue.</span><svg class="i sp-chev"`, `<div class="sp-you"><p>mine</p></div>`} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s in\n%s", want, got)
		}
	}
	if strings.Contains(got, "sp-stopped") || strings.Contains(got, "sp-halted") {
		t.Errorf("a card is drawn:\n%s", got)
	}
	v.Halted = &SessionHalted{Asked: "May it run Bash: rm <x>?", Why: "slk continued it by itself 3 times.", Notes: []string{"a note"}}
	got = renderSessionPanel(v)
	for _, want := range []string{`<div class="sp-halted" role="group"`, `<p class="sp-lost sp-lost-waits">`, `<b>slk lost the session while it waited for your answer to:</b> May it run Bash: rm &lt;x&gt;?</span></p>`, `<p class="sp-cnote">slk continued it by itself 3 times.</p>`,
		`<p class="sp-cnote">a note</p>`, `data-action="` + ActionContinueSession + `" data-key="c"`} {
		if !strings.Contains(got, want) {
			t.Errorf("no %s in\n%s", want, got)
		}
	}
	if strings.Contains(got, ActionStartSession) {
		t.Errorf("the halted card starts a new session:\n%s", got)
	}
	// The card is built as the Stopped card: no title row (the word is in
	// the panel's head), no line that repeats the box, Continue last.
	for _, gone := range []string{`Halted</p>`, `sp-lab`, `Or write what it should do`} {
		if strings.Contains(got, gone) {
			t.Errorf("the halted card still has %s:\n%s", gone, got)
		}
	}
	if !strings.Contains(got, `Continue<kbd>c</kbd></button></div></div></div>`) {
		t.Errorf("Continue is not the halted card's last row:\n%s", got)
	}
	v.Halted = &SessionHalted{}
	if got = renderSessionPanel(v); !strings.Contains(got, `<p class="sp-why"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/></svg><span><b>slk lost the session in the middle of a turn.</b></span></p>`) {
		t.Errorf("a lost turn's card:\n%s", got)
	}
	// One that ran in Bypass permissions says what that means once,
	// beside Continue, which resumes it in that mode.
	v.Options = []SessionOptionRow{{Option: "mode", Noun: "Mode", Key: "p", Value: "Bypass permissions", Warn: true}}
	got = renderSessionPanel(v)
	if strings.Count(got, `class="sp-warn`) != 1 || !strings.Contains(got, `Claude Code acts without asking.</span><div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="`+ActionContinueSession+`"`) {
		t.Errorf("a halted Bypass session's warning is not once, beside Continue:\n%s", got)
	}
}

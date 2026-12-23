package ui

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// replayed is a transcript of thread k with the first n events of the
// scenario name (all with n < 0), from fixNow on.
func replayed(t *testing.T, name string, k pinned.Key, n int) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "/follow-slack-thread "+followLinkOf(k), fixAgo(25*time.Minute))
	evs := hostEvents(t, name, k)
	if n >= 0 {
		evs = evs[:n]
	}
	for _, e := range evs {
		tr.Apply(e, fixAgo(time.Minute))
	}
	return tr
}

// The part says what the transcript holds: its state, its items, the
// open ask with its request, and why it stopped with claude's stderr.
func TestSessionPanelOf(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}

	v := sessionPanelOf(base, replayed(t, "plain", k, 10), fixNow)
	var kinds []string
	for _, it := range v.Items {
		kinds = append(kinds, string(it.Kind))
	}
	if v.Word.Text != "Following" || !v.Running || v.Ask != nil || v.Stopped != nil || strings.Join(kinds, " ") != "you text tool tool text turn" || v.Started != "started 25 min ago" {
		t.Errorf("after a turn: %q running %v ask %v stopped %v items %v %q", v.Word.Text, v.Running, v.Ask, v.Stopped, kinds, v.Started)
	}

	v = sessionPanelOf(base, replayed(t, "replaced", k, 9), fixNow)
	if v.Word.Text != "Waits for you" || v.Ask == nil || v.Ask.Tool != "Bash" || v.Ask.Detail != "make test" || v.Ask.Request == "" || v.Placeholder != "Write why to deny it, or press y or n" {
		t.Errorf("a second ask: %q %+v %q", v.Word.Text, v.Ask, v.Placeholder)
	}

	v = sessionPanelOf(base, replayed(t, "crash", k, -1), fixNow)
	if v.Running || v.Stopped == nil || v.Stopped.Why != "Claude Code exited with code 3." || strings.Join(v.Stopped.Stderr, "|") != "fake: something broke <here>|fake: second line" {
		t.Errorf("a crash: running %v stopped %+v", v.Running, v.Stopped)
	}
	if v := sessionPanelOf(base, replayed(t, "plain", k, -1), fixNow); v.Stopped == nil || v.Stopped.Why != "Stopped by you." {
		t.Errorf("a stop: %+v", v.Stopped)
	}
}

// A long transcript draws its last sessionPanelItems items and counts
// the rest, those the transcript dropped among them.
func TestSessionPanelOf_DrawsTheLastItems(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "go", fixNow)
	evs := hostEvents(t, "plain", k)
	for range 300 {
		for _, e := range evs[10:17] {
			tr.Apply(e, fixNow)
		}
	}
	v := sessionPanelOf(gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}, tr, fixNow)
	if len(v.Items) != sessionPanelItems || v.Earlier != tr.Dropped+len(tr.Items)-sessionPanelItems || tr.Dropped == 0 {
		t.Errorf("%d items, %d earlier; the transcript has %d and dropped %d", len(v.Items), v.Earlier, len(tr.Items), tr.Dropped)
	}
}

// slk's App feeds the part for the open pinned thread's session, and a
// session's event feeds it again; nothing else does.
func TestSessionPanel_TheAppFeedsTheOpenThreadsSession(t *testing.T) {
	app, _, k, now := followStarted(t)
	key := sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread, gen: app.followGen(), minute: now.Unix() / 60}
	v := app.buildSessionPanel(key, *now)
	if v.Word.Text != "Working" || len(v.Items) != 1 || v.Items[0].Kind != gui.SessionItemYou {
		t.Errorf("after the start: %q %+v", v.Word.Text, v.Items)
	}
	other := key
	other.ts = "1.000100"
	if v := app.buildSessionPanel(other, *now); v.Word.Text != "" || v.ThreadTS != "1.000100" {
		t.Errorf("a thread with no session: %+v", v)
	}
	gen := app.followGen()
	for _, e := range hostEvents(t, "allow", k)[:5] {
		app.Update(ClaudeEventMsg{Event: e})
	}
	if app.followGen() == gen {
		t.Error("the host's events did not move the sessions' generation, which keys the part")
	}
}

// sessionPartOf opens thread k in slk's thread panel and returns a read
// of the page's session part as slk has fed it, which fails the test
// when the part is another thread's.
func sessionPartOf(t *testing.T, app *App, pageURL string, k pinned.Key) func() string {
	t.Helper()
	app.threadPanel.SetThread(messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night"}, nil, k.Channel, k.Thread)
	app.Update(tea.WindowSizeMsg{Width: 120, Height: 30})
	return func() string {
		t.Helper()
		part := pageParts(t, pageURL, "session")
		if !strings.Contains(part, `data-thread="`+k.Channel+"/"+k.Thread+`"`) {
			t.Fatalf("the part is not the open thread's:\n%s", part)
		}
		return part
	}
}

// The part follows whether the open thread is pinned at once, not when
// the minute next changes: pinned while it is open, its panel offers a
// session to start, and unpinned it offers none.
func TestSessionPanel_FollowsAPinOfTheOpenThread(t *testing.T) {
	app, _, _, pageURL, _ := followApp(t, true, true)
	svc := app.pinnedThreads.svc.(*fakePinnedService)
	k := pinKey(pinnedAgo(120))
	svc.mu.Lock()
	svc.threads[k] = CachedThread{Root: messages.MessageItem{TS: k.Thread, UserID: "UHUMAN", Text: "the dock lights stay on all night"}, LastRead: k.Thread}
	svc.mu.Unlock()
	part := sessionPartOf(t, app, pageURL, k)
	offersStart := func() bool { return strings.Contains(part(), `data-prestart="true"`) }
	if offersStart() {
		t.Fatal("a thread that is not pinned offers a session to start")
	}
	if state, reason := pinThread(t, app, pageURL, "p1", k.Team, k, false); state != "done" {
		t.Fatalf("pin: %s %q", state, reason)
	}
	if !offersStart() {
		t.Error("pinned while it is open, the thread's panel offers no session to start")
	}
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	if panelThread(app) == k.Channel+"/"+k.Thread && offersStart() {
		t.Error("unpinned while it is open, the thread's panel still offers a session to start")
	}
}

// The part follows a start that waits on Slack's link: the stopped
// session's Continue is not offered while it waits, and is offered again
// once Slack gave no link.
func TestSessionPanel_FollowsAStartThatWaitsOnSlack(t *testing.T) {
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith)
	part := sessionPartOf(t, app, pageURL, k)
	offersContinue := func() bool { return strings.Contains(part(), `data-action="`+gui.ActionContinueSession+`"`) }
	if !offersContinue() {
		t.Fatalf("the stopped session offers no Continue:\n%s", part())
	}
	readOptions(t, app, pageURL, k)
	fakes.mu.Lock()
	fakes.link = func(string, string) (string, error) { return "", os.ErrDeadlineExceeded }
	fakes.mu.Unlock()
	cmd, out := app.pageStartSession(gui.Action{Type: gui.ActionStartSession, ID: "f0", Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: app.follows.shownChoice(k).String()}})
	if out.State != gui.Pending {
		t.Fatalf("the start %+v; want pending", out)
	}
	app.Update(tea.WindowSizeMsg{Width: 120, Height: 30})
	if offersContinue() {
		t.Error("while a start waits on Slack's link, the panel still offers Continue")
	}
	settleMoves(app, drainCmds(cmd))
	if !offersContinue() {
		t.Error("once Slack gave no link, the panel offers no Continue")
	}
}

// The part follows what the host finds of Claude in Chrome: a later
// read's answer that finds it, for a thread whose options slk has read,
// draws the thread's Chrome row again.
func TestSessionPanel_FollowsWhatTheHostFindsOfChrome(t *testing.T) {
	app, _, k, pageURL, _ := followApp(t, true, true)
	part := sessionPartOf(t, app, pageURL, k)
	readOptions(t, app, pageURL, k)
	const none = "extension is not set up on this Mac"
	if !strings.Contains(part(), none) {
		t.Fatalf("with no Chrome on this Mac the row does not say so:\n%s", part())
	}
	app.Update(sessionReplyMsg{key: k, op: "read", opts: app.follows.choice[k], chrome: true})
	if strings.Contains(part(), none) {
		t.Error("the host found Claude in Chrome, and the row still says " + none)
	}
}

// ---------- Fixtures for tools/pagetest/session.mjs ----------

// sessionPageFixture is one state session.mjs draws: the sidebar, the
// thread-state part and the session part. The thread's header, messages
// and box are threadstate's "quiet" fixture's.
type sessionPageFixture struct {
	pinned, state, session string
}

// sessionPageFixtures is every state session.mjs draws, by folder: the
// open thread is followpage's, with its session at a point of a scenario
// the fake claude played (internal/claudesession/testdata).
func sessionPageFixtures(t *testing.T) map[string]sessionPageFixture {
	t.Helper()
	a, _, _ := pageApp(t, nil)
	store := a.threadPage.store
	o := pinned.DefaultOptions()
	part := func(name string) string {
		commitParts(a)
		html, _, _ := store.Part(name)
		return html
	}
	open := fixDay()[6].Key
	open.Thread = fixOpenTS
	// build draws the thread with session tr; a nil tr is the thread before
	// its first session, with its options read or, with reading, not yet.
	reading, cont, hostNote := false, false, ""
	// drawn, when set, is the session part as an App drew it for another
	// thread: the fixture shows it for the open one.
	var drawn *gui.SessionPanel
	build := func(tr *claudesession.Transcript) sessionPageFixture {
		day := fixDay()
		day[6].Key = open
		if tr != nil {
			day[6].Session = tr.Session()
		}
		threads := map[pinned.Key]pinned.Thread{}
		for _, th := range day {
			threads[th.Key] = th
		}
		th := day[6]
		v := fixSidebarHeld(day, gui.PinnedKey(th.Key), fixHeldQuiet(open, o), nil, o)
		v.Sessions = pinnedSessionsFrom([]followRow{{Key: open, Session: th.Session}}, threads, fixNow)
		store.SetPinned(v)
		st := gui.ThreadState{
			TeamID: "T1", ChannelID: th.Key.Channel, ThreadTS: th.Key.Thread, Title: th.Facts.Title,
			Where: th.Facts.ChannelName, Glyph: pinnedGlyph(th.Facts.ChannelKind), Pinned: true,
			Sentence: pinned.SentenceOf(th, fixNow, o), Snoozed: pinned.GroupOf(th, fixNow) == pinned.Snoozed,
			Settled: !th.SettledAt.IsZero(), Line: pinned.SessionLineOf(th, fixNow),
		}
		st.Follow, st.Session = followControlOf(true, true, th.Session, fixNow)
		store.SetThreadState(st)
		base := gui.SessionPanel{TeamID: "T1", ChannelID: open.Channel, ThreadTS: open.Thread}
		switch {
		case drawn != nil:
			v := *drawn
			v.TeamID, v.ChannelID, v.ThreadTS = "T1", open.Channel, open.Thread
			store.SetSessionPanel(v)
		case tr == nil && reading:
			base.Prestart, base.Loading, base.Folder, base.Placeholder = true, true, "/work/project", "Start the session to write to it"
			store.SetSessionPanel(base)
		case tr == nil:
			base.Prestart, base.Folder, base.Placeholder = true, "/work/project", "Start the session to write to it"
			base.OptionsNote = fixtureNote
			store.SetSessionPanel(sessionOptionsPanel(base, nil, fixtureChoice, fixtureChrome, fixtureModels))
		default:
			// The fake claude names no model of Claude Code's: the session
			// says the one the thread chose, as a real init line does.
			if tr.Options.Model == "fake-model" {
				onModel(tr, open, fixtureModels[fixtureChoice.Model].ID)
			}
			v := sessionPanelOf(base, tr, fixNow)
			v.HostNote = hostNote
			if v.Stopped != nil {
				v.Stopped.Continue = cont
			}
			v = sessionOptionsPanel(v, tr, fixtureChoice, fixtureChrome, fixtureModels)
			if cont {
				v.Continues = v.Choice // Continue resumes with what the row shows
			}
			store.SetSessionPanel(v)
		}
		return sessionPageFixture{pinned: part("pinned"), state: part("thread-state"), session: part("session")}
	}
	long := replayed(t, "plain", open, 10)
	for range 12 {
		for _, e := range hostEvents(t, "plain", open)[10:17] {
			long.Apply(e, fixAgo(time.Minute))
		}
	}
	// The reader allows the push, as slk records it, and the turn ends.
	stepsAnswered := replayed(t, "steps", open, 27)
	if ask := stepsAnswered.OpenAsk(); ask != nil {
		stepsAnswered.Answered(ask.RequestID, true, "", fixAgo(time.Minute))
	}
	for _, e := range hostEvents(t, "steps", open)[27:32] {
		stepsAnswered.Apply(e, fixAgo(time.Minute))
	}
	// The reader's use of Bypass permissions on one thread, step by step
	// (threadpage_sessionbypass_fork_test.go).
	bypass := playBypassSteps(t)
	step := func(v gui.SessionPanel, tr *claudesession.Transcript) sessionPageFixture {
		drawn = &v
		defer func() { drawn = nil }()
		if tr != nil {
			at := *tr // its App's clock is not the sidebar's: started as v says, a moment ago
			at.StartedAt = fixNow
			tr = &at
		}
		return build(tr)
	}
	// A session on a model with fast mode, started with this speed, whose
	// claude said this of fast mode ("" when it has not answered yet).
	fastRunning := func(asked, said string) sessionPageFixture {
		defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
		fixtureChoice.Model, fixtureChoice.Fast = "fable", asked
		tr := onModel(replayed(t, "plain", open, 10), open, "claude-fable-5-2")
		tr.Apply(claudesession.Event{Key: sessionKey(open), Options: map[string]string{"fast": asked}}, fixNow)
		if said != "" {
			tr.Apply(claudesession.Event{Key: sessionKey(open), Line: json.RawMessage(`{"type":"control_response","response":{"subtype":"success","request_id":"init","response":{"fast_mode_state":"` + said + `"}}}`)}, fixNow)
		}
		return build(tr)
	}
	all := map[string]sessionPageFixture{
		"bypass-picked":  step(bypass.picked, nil),
		"bypass-running": step(bypass.running, bypass.runningT),
		"bypass-stored":  step(bypass.stored, bypass.storedT),
		"bypass-next":    step(bypass.next, nil),
		"bypass-default": step(bypass.byConfig, nil),

		"working":   build(replayed(t, "plain", open, 6)),
		"following": build(replayed(t, "plain", open, 10)),
		"long":      build(long),
		"asks":      build(replayed(t, "replaced", open, 5)),
		"replaced":  build(replayed(t, "replaced", open, 9)),
		"crashed":   build(replayed(t, "crash", open, -1)),
		"stopped":   build(replayed(t, "plain", open, -1)),
		// A session whose model, effort and mode were each set as it ran:
		// the thread's choice is what claude took, as slk keeps each.
		"options": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Model, fixtureChoice.Effort, fixtureChoice.Mode = "sonnet", "low", "acceptEdits"
			return build(onModel(replayed(t, "options", open, 16), open, "claude-sonnet-5-5"))
		}(),
		"worktree": build(inWorktree(replayed(t, "plain", open, 10), open)),
		"prestart": build(nil),
		"reading":  func() sessionPageFixture { reading = true; defer func() { reading = false }(); return build(nil) }(),
		// slk quit while the session worked: after the restart it shows
		// the items slk kept, stopped, with Continue.
		"quit": func() sessionPageFixture {
			cont = true
			defer func() { cont = false }()
			kept := replayed(t, "plain", open, 6).Items
			return build(claudesession.Restored(sessionKey(open), claudesession.Record{SessionID: "0f8fad5b-d9cb-469f-a165-70867728950e", Folder: "/work/project",
				Options: fixtureChoice, StartedAt: fixAgo(10 * time.Minute), State: pinned.StateWorking, StateAt: fixAgo(9 * time.Minute)}, kept, fixNow))
		}(),
		// slk lost the claude host and dials it again; the session runs on.
		"reconnecting": func() sessionPageFixture {
			hostNote = "Reconnecting to the claude host…"
			defer func() { hostNote = "" }()
			return build(replayed(t, "plain", open, 6))
		}(),
		"nochrome": func() sessionPageFixture {
			fixtureChrome = false
			defer func() { fixtureChrome = true }()
			return build(nil)
		}(),
		// Before any session listed Claude Code's models: the names alone.
		"unnamed": func() sessionPageFixture {
			named := fixtureModels
			fixtureModels = nil
			defer func() { fixtureModels = named }()
			return build(nil)
		}(),
		// A session whose claude names a model of Claude Code's own.
		"named": build(onModel(replayed(t, "plain", open, 10), open, "claude-opus-5-6")),
		// Fast mode: a model Claude Code lists with it, at standard speed
		// and fast; a session that asked for it and whose claude says it
		// is on; and the row after a model without it turned it off.
		"fast-off": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Model = "fable"
			return build(nil)
		}(),
		"fast-on": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Model, fixtureChoice.Fast = "fable", "on"
			return build(nil)
		}(),
		"fast-running": fastRunning("on", "on"),
		// What else a session on that model says of its speed: fast mode
		// paused, asked for and not on, asked for with no answer yet, and
		// never asked for.
		"fast-paused":      fastRunning("on", "cooldown"),
		"fast-unavailable": fastRunning("on", "off"),
		"fast-pending":     fastRunning("on", ""),
		"fast-standard":    fastRunning("off", "off"),
		"fast-went-off": func() sessionPageFixture {
			fixtureNote = "Fast mode is off: Opus 5.6 has none."
			defer func() { fixtureNote = "" }()
			return build(nil)
		}(),
		// That line with Bypass permissions chosen: the line, then the
		// warning before Start.
		"fast-went-off-bypass": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice, fixtureNote = was, "" }(fixtureChoice)
			fixtureChoice.Mode, fixtureNote = claudesession.ModeBypass, "Fast mode is off: Opus 5.6 has none."
			return build(nil)
		}(),
		// The thread's choice is Claude Code's own default model.
		"default-model": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Model = "default"
			return build(nil)
		}(),
		// The fake's Markdown reply alone, as it works; then its replies of
		// hostile marks and of a long code block and a wide table too, with
		// the turn ended.
		"markdown-start": build(replayed(t, "markdown", open, 4)),
		"markdown":       build(replayed(t, "markdown", open, 7)),
		// The fake's "work in steps": its third read running, its tests
		// running, its push waiting on the ask, and its turn ended.
		"steps-early":   build(replayed(t, "steps", open, 10)),
		"steps-running": build(replayed(t, "steps", open, 17)),
		"steps-asks":    build(replayed(t, "steps", open, 27)),
		"steps":         build(stepsAnswered),
	}
	for name, tr := range sessionWorkStates(t, open) { // threadpage_sessionwork_fork_test.go
		all[name] = build(tr)
	}
	return all
}

// TestSessionPageFixtures holds tools/pagetest/fixture/session to what
// slk renders for each state above; write them again with
//
//	tools/go.sh test ./internal/ui -run TestSessionPageFixtures -args -write-fixtures
func TestSessionPageFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "session")
	for name, fx := range sessionPageFixtures(t) {
		for file, html := range map[string]string{"pinned.html": fx.pinned, "thread-state.html": fx.state, "session.html": fx.session} {
			path := filepath.Join(dir, name, file)
			if *writeFixtures {
				if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(path, []byte(html), 0o644); err != nil {
					t.Fatal(err)
				}
				continue
			}
			if got, err := os.ReadFile(path); err != nil || string(got) != html {
				t.Errorf("%s/%s is not what slk renders (err %v); write it again with -write-fixtures", name, file, err)
			}
		}
	}
}

// inWorktree is tr as the host says it started in the thread's worktree.
func inWorktree(tr *claudesession.Transcript, k pinned.Key) *claudesession.Transcript {
	name, _ := claudesession.WorktreeName(k.Channel, k.Thread)
	tr.Apply(claudesession.Event{Key: sessionKey(k), Started: &claudesession.Started{Folder: "/work/project/.claude/worktrees/" + name, Options: map[string]string{"where": "worktree"}, Worktree: name}}, fixNow)
	return tr
}

// fixtureChoice is the thread's choice in the fixtures: a stopped
// session's row shows it for the next one.
var fixtureChoice = claudesession.Options{Model: "opus", Effort: "high", Mode: "auto", Where: "folder", Chrome: "on", Fast: "off"}

// fixtureChrome says the fixtures' Mac has Claude in Chrome; the
// "nochrome" state draws one that has not.
var fixtureChrome = true

// fixtureModels is the models Claude Code listed in the fixtures; the
// "unnamed" state draws a panel before any session listed them.
var fixtureModels = claudesession.ModelList{
	"default": {ID: "claude-fable-5-2", Fast: true}, "opus": {ID: "claude-opus-5-6"}, "sonnet": {ID: "claude-sonnet-5-5"},
	"haiku": {ID: "claude-haiku-5-5"}, "fable": {ID: "claude-fable-5-2", Fast: true},
}

// fixtureNote is the line the options row says in the "fast-went-off"
// state.
var fixtureNote string

// onModel is tr once its claude said it runs on the model with this id,
// as a real Claude Code's init line does (the fake says "fake-<alias>"),
// at the effort the fixtures' thread chose.
func onModel(tr *claudesession.Transcript, k pinned.Key, id string) *claudesession.Transcript {
	tr.Apply(claudesession.Event{Key: sessionKey(k), Options: map[string]string{"model": id, "effort": fixtureChoice.Effort}}, fixNow)
	return tr
}

// The fixtures are in the states they are named for, and the two asks
// are different requests.
func TestSessionPageFixtures_ShowTheirStates(t *testing.T) {
	all := sessionPageFixtures(t)
	for name, want := range map[string][]string{
		"working":              {`data-state="session-working"`, `class="sp-working"`, `data-action="stop-session"`},
		"following":            {`data-state="following"`, "Worked for 12 s", `<span class="sp-on">Model</span> <b>Opus 5.6</b> <span class="sp-also" data-option="effort">High</span><kbd>m</kbd>`, `data-option="model" data-value="opus" aria-checked="true"`, `<span class="sp-on">Mode</span> <b>Auto</b>`, `data-value="high" aria-checked="true"`, `<span class="sp-age">· started 25 min ago</span>`, `title="Where is set at start"><span class="sp-on">Where</span> <b>In the folder</b></button><span class="sp-fix">set at start</span>`, `<span class="sp-on">Chrome</span> <b>Off</b></button></span></div>`},
		"long":                 {`data-state="following"`},
		"asks":                 {`data-state="session-waits"`, `class="sp-ask" data-request="`, "<b>Bash</b> <code>make build</code>"},
		"replaced":             {`data-state="session-waits"`, "<b>Bash</b> <code>make test</code>"},
		"crashed":              {`data-state="stopped"`, "Claude Code exited with code 3.", "fake: something broke &lt;here&gt;"},
		"quit":                 {`data-state="stopped"`, `data-choice="opus/high/auto/folder/on" data-continues="opus/high/auto/folder/on"`, "<span><b>Stopped while slk was away. It was working when slk last saw it.</b></span></p>", `data-action="continue-session" data-key="c"`, "slk last saw it here.", "Reading the thread first."},
		"reconnecting":         {`data-state="session-working"`, `<span class="sp-host">· Reconnecting to the claude host…</span>`},
		"stopped":              {`data-state="stopped"`, "<span><b>Stopped by you.</b></span></p>", `<span class="sp-folder">/work/project</span></p>`, `<span class="sp-next">Next session</span>`, `<span class="sp-on">Model</span> <b>Opus 5.6</b> <span class="sp-also" data-option="effort">High</span><kbd>m</kbd>`},
		"steps-running":        {`data-state="session-working"`, `<span class="sp-sumw">Read 3 files, searched 1 time</span>`, `class="sp-todos"`, "<b>Bash</b> <code>go test ./internal/cache/</code></p>"},
		"steps-asks":           {`data-state="session-waits"`, "May it run <b>Bash</b> <code>git push origin fix-cache</code>?"},
		"steps":                {"Read 3 files, edited 1 file, ran 2 commands, searched 1 time, updated the to-do list, used 1 other tool", "1 failed</span>", "Ran 1 command, updated the to-do list", "4 of 4 done", `<p class="sp-answer">Allowed · <b>Bash</b>`, `data-state="following"`, "Worked for 12 s"},
		"prestart":             {`data-prestart="true"`, `<div class="sp-talk" data-slot="talk"></div>`, "<span><b>No session yet.</b></span></p>", `data-action="start-session" data-key="session">Start`, `<span class="sp-next">Next session</span>`},
		"reading":              {`data-prestart="true"`, "Reading this thread"},
		"nochrome":             {`<span class="sp-on">Chrome</span> <b>Not available on this Mac</b><kbd>b</kbd>`, `data-fixed="true"`},
		"worktree":             {`<span class="sp-on">Where</span> <b>Worktree slack-`, `data-fixed="true"`, `.claude/worktrees/slack-`},
		"options":              {`title="Model and effort (m)"><span class="sp-on">Model</span> <b>Sonnet 5.5</b> <span class="sp-also" data-option="effort">Low</span>`, `data-option="model" data-value="sonnet" aria-checked="true"`, `data-option="effort" data-value="low" aria-checked="true"`, `data-option="mode" data-value="acceptEdits" aria-checked="true"`, `<div class="sp-optmenu" data-option="effort" data-in="model" aria-label="Effort" hidden>`, `<span class="sp-on">Mode</span> <b>Accept edits</b>`},
		"named":                {`<span class="sp-on">Model</span> <b>Opus 5.6</b>`, `<span class="sp-oil">Default · Fable 5.2</span>`, `<span class="sp-oil">Sonnet 5.5</span>`, `<span class="sp-oil">Haiku 5.5</span>`, `<span class="sp-oil">Fable 5.2</span>`},
		"unnamed":              {`<span class="sp-on">Model</span> <b>Opus</b>`, `<span class="sp-oil">Default</span>`, `<span class="sp-oil">Sonnet</span>`, `<span class="sp-oil">Haiku</span>`, `<span class="sp-oil">Fable</span>`},
		"fast-off":             {`data-choice="fable/high/auto/folder/on"`, `title="Model, effort and speed (m)"><span class="sp-on">Model</span> <b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span><kbd>m</kbd>`, `<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden>`, `data-option="fast" data-value="off" aria-checked="true"><span class="sp-oil"><span class="sp-ois"></span>Standard</span>`, `Faster answers, at a higher price per token.`},
		"fast-on":              {`data-choice="fable/high/auto/folder/on/fast"`, `<span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast"><svg class="i" viewBox="0 0 16 16" aria-hidden="true">`, `</svg>Fast</span><kbd>m</kbd>`, `data-option="fast" data-value="on" aria-checked="true"`},
		"fast-running":         {`title="Model and effort (m)"><span class="sp-on">Model</span> <b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast">`, `</svg>Fast</span><kbd>m</kbd>`, `data-option="model" data-value="fable" aria-checked="true"`, `<p class="sp-oset" data-option="fast"><span class="sp-oil"><span class="sp-ois"><svg`, `</svg></span>Fast</span><span class="sp-fix">set at start</span></p>`},
		"fast-paused":          {`</svg>Fast paused</span><kbd>m</kbd>`, `</svg></span>Fast paused</span><span class="sp-fix">set at start</span></p>`},
		"fast-unavailable":     {`</svg>Fast unavailable</span><kbd>m</kbd>`, `</svg></span>Fast unavailable</span><span class="sp-fix">set at start</span><span class="sp-oin">Claude Code did not turn it on.</span></p>`},
		"fast-pending":         {`</svg>Fast pending</span><kbd>m</kbd>`, `</svg></span>Fast pending</span><span class="sp-fix">set at start</span><span class="sp-oin">Claude Code has not confirmed it yet.</span></p>`},
		"fast-standard":        {`<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span><kbd>m</kbd>`, `<p class="sp-oset" data-option="fast"><span class="sp-oil"><span class="sp-ois"></span>Standard</span><span class="sp-fix">set at start</span></p>`},
		"default-model":        {`data-choice="default/high/auto/folder/on"`, `<span class="sp-on">Model</span> <b>Default · Fable 5.2</b>`, `data-option="model" data-value="default" aria-checked="true"`, `data-option="fast" data-value="off" aria-checked="true"`},
		"fast-went-off":        {`<span class="sp-onote" role="status">Fast mode is off: Opus 5.6 has none.</span>`, `title="Model and effort (m)"`},
		"fast-went-off-bypass": {`<span class="sp-onote" role="status">Fast mode is off: Opus 5.6 has none.</span>`, `<div class="sp-press"><span class="sp-warn">`, bypassMarkHTML},
		// Bypass permissions: chosen before Start and running, each with its
		// mark on the button and its warning once; stored, the row on the
		// thread's own mode and the card saying what Continue resumes; the
		// thread's next panel without any of it.
		"bypass-picked":  {`data-prestart="true"`, `data-choice="fable/high/bypassPermissions/folder/on/fast"`, `<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast">`, bypassMarkHTML, `<div class="sp-press"><span class="sp-warn">`, bypassWarningHTML + `<div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="start-session"`},
		"bypass-running": {`data-running="true"`, `<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast">`, bypassMarkHTML, `</div><span class="sp-warn">Claude Code acts without asking.</span></span><span class="sp-og">`, `<b>In the folder</b></button><span class="sp-fix">set at start</span>`, `<span class="sp-on">Chrome</span> <b>On</b></button></span></div>`},
		"bypass-stored":  {`data-state="stopped"`, `data-action="continue-session"`, `data-choice="fable/high/auto/folder/on/fast" data-continues="fable/high/bypassPermissions/folder/on/fast"`, `<span class="sp-on">Mode</span> <b>Auto</b>`, `<div class="sp-stopped"><p class="sp-warn sp-warnline"><svg`, `</svg><span><span>Continue resumes it in Bypass permissions:</span> <span>Claude Code acts without asking.</span></span></p><p class="sp-why">`, `</b></span></p><div class="sp-acts"><button type="button" class="sp-btn" data-action="start-session"`, `<span class="sp-on">Chrome</span> <b>On</b><kbd>b</kbd>`},
		"bypass-next":    {`data-prestart="true"`, `data-choice="fable/high/auto/folder/on/fast"`, `<span class="sp-on">Mode</span> <b>Auto</b>`},
		"bypass-default": {`data-prestart="true"`, `/bypassPermissions/`, `<b>Bypass permissions</b>`, `data-option="mode" data-value="bypassPermissions" aria-checked="false"`},
	} {
		for _, w := range want {
			if !strings.Contains(all[name].session, w) {
				t.Errorf("%s: no %s", name, w)
			}
		}
	}
	// The warning shows once where a session runs, starts or continues in
	// Bypass permissions (or where the row shows it from config.toml, and
	// slk refuses the start), and nowhere else; the mark is on the button that
	// names the mode, and with it the panel has one triangle outside its
	// menus, not two. Chrome is on before, during and after that run.
	for name, fx := range all {
		warns, marks := 0, 0
		switch name {
		case "bypass-picked", "bypass-running", "bypass-default", "fast-went-off-bypass":
			warns, marks = 1, 1
		case "bypass-stored":
			warns = 1
		}
		if got, mark := strings.Count(fx.session, `class="sp-warn`), strings.Count(fx.session, `class="sp-mark"`); got != warns || mark != marks {
			t.Errorf("%s: the warning shows %d times, the mark %d", name, got, mark)
		}
		if strings.HasPrefix(name, "bypass-") && !strings.Contains(fx.session, `<span class="sp-on">Chrome</span> <b>On</b>`) {
			t.Errorf("%s: Chrome is not On", name)
		}
		// A running session says "set at start" once in its row, and once
		// more in its menu's Speed list when it has one.
		if strings.Contains(fx.session, `data-running="true"`) {
			if got, want := strings.Count(fx.session, "set at start</span>"), 1+strings.Count(fx.session, `class="sp-oset"`); got != want {
				t.Errorf("%s: \"set at start\" shows %d times, want %d", name, got, want)
			}
		}
	}
	req := func(s string) string { return between(s, `class="sp-ask" data-request="`, `"`) }
	if a, b := req(all["asks"].session), req(all["replaced"].session); a == "" || a == b {
		t.Errorf("the asks' requests %q and %q", a, b)
	}
}

// bypassWarningHTML is the warning's words, after its shape, in the card
// before Start's button.
const bypassWarningHTML = `</svg>Claude Code acts without asking.</span>`

// bypassMarkHTML is the end of the Mode button that names Bypass
// permissions: its mark, then the value.
const bypassMarkHTML = `</svg></span><b>Bypass permissions</b><kbd>p</kbd>`

// between is the text of s after the first from, up to the next to.
func between(s, from, to string) string {
	_, rest, ok := strings.Cut(s, from)
	if !ok {
		return ""
	}
	got, _, _ := strings.Cut(rest, to)
	return got
}

package ui

import (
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
		case tr == nil && reading:
			base.Prestart, base.Loading, base.Folder, base.Placeholder = true, true, "/work/project", "Start the session to write to it"
			store.SetSessionPanel(base)
		case tr == nil:
			base.Prestart, base.Folder, base.Placeholder = true, "/work/project", "Start the session to write to it"
			store.SetSessionPanel(sessionOptionsPanel(base, nil, fixtureChoice, fixtureChrome))
		default:
			v := sessionPanelOf(base, tr, fixNow)
			v.HostNote = hostNote
			if v.Stopped != nil {
				v.Stopped.Continue = cont
			}
			store.SetSessionPanel(sessionOptionsPanel(v, tr, fixtureChoice, fixtureChrome))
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
	all := map[string]sessionPageFixture{
		"working":   build(replayed(t, "plain", open, 6)),
		"following": build(replayed(t, "plain", open, 10)),
		"long":      build(long),
		"asks":      build(replayed(t, "replaced", open, 5)),
		"replaced":  build(replayed(t, "replaced", open, 9)),
		"crashed":   build(replayed(t, "crash", open, -1)),
		"stopped":   build(replayed(t, "plain", open, -1)),
		"options":   build(replayed(t, "options", open, 16)),
		"worktree":  build(inWorktree(replayed(t, "plain", open, 10), open)),
		"prestart":  build(nil),
		"reading":   func() sessionPageFixture { reading = true; defer func() { reading = false }(); return build(nil) }(),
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
var fixtureChoice = claudesession.Options{Model: "opus", Effort: "high", Mode: "auto", Where: "folder", Chrome: "on"}

// fixtureChrome says the fixtures' Mac has Claude in Chrome; the
// "nochrome" state draws one that has not.
var fixtureChrome = true

// The fixtures are in the states they are named for, and the two asks
// are different requests.
func TestSessionPageFixtures_ShowTheirStates(t *testing.T) {
	all := sessionPageFixtures(t)
	for name, want := range map[string][]string{
		"working":       {`data-state="session-working"`, `class="sp-working"`, `data-action="stop-session"`},
		"following":     {`data-state="following"`, "Worked for 0 s", `<span class="sp-on">Model</span> <b>fake-model</b>`, `<span class="sp-on">Mode</span> <b>Auto</b>`, `data-value="high" aria-checked="true"`},
		"long":          {`data-state="following"`},
		"asks":          {`data-state="session-waits"`, `class="sp-ask" data-request="`, "<b>Bash</b> <code>make build</code>"},
		"replaced":      {`data-state="session-waits"`, "<b>Bash</b> <code>make test</code>"},
		"crashed":       {`data-state="stopped"`, "Claude Code exited with code 3.", "fake: something broke &lt;here&gt;"},
		"quit":          {`data-state="stopped"`, "<b>Stopped while slk was away. It was working when slk last saw it.</b> <kbd>c</kbd> continues it, <kbd>s</kbd> starts a new session.", `data-action="continue-session" data-key="c"`, "slk last saw it here.", "Reading the thread first."},
		"reconnecting":  {`data-state="session-working"`, `<span class="sp-host">· Reconnecting to the claude host…</span>`},
		"stopped":       {`data-state="stopped"`, "<b>Stopped by you.</b> <kbd>s</kbd> starts a new session.", `<span class="sp-next">Next session</span>`, `<span class="sp-on">Effort</span> <b>High</b>`},
		"steps-running": {`data-state="session-working"`, `<span class="sp-sumw">Read 3 files, searched 1 time</span>`, `class="sp-todos"`, "<b>Bash</b> <code>go test ./internal/cache/</code></p>"},
		"steps-asks":    {`data-state="session-waits"`, "May it run <b>Bash</b> <code>git push origin fix-cache</code>?"},
		"steps":         {"Read 3 files, edited 1 file, ran 2 commands, searched 1 time, updated the to-do list, used 1 other tool", "1 failed</span>", "Ran 1 command, updated the to-do list", "4 of 4 done", `<p class="sp-answer">Allowed · <b>Bash</b>`, `data-state="following"`, "Worked for 0 s"},
		"prestart":      {`data-prestart="true"`, "<b>No session yet.</b>", `data-action="start-session" data-key="session">Start`, `<span class="sp-next">Next session</span>`},
		"reading":       {`data-prestart="true"`, "Reading this thread"},
		"nochrome":      {`<span class="sp-on">Chrome</span> <b>not available on this machine</b>`, `data-fixed="true"`},
		"worktree":      {`<span class="sp-on">Where</span> <b>Worktree slack-`, `data-fixed="true"`, `.claude/worktrees/slack-`},
		"options":       {`<span class="sp-on">Model</span> <b>fake-sonnet</b>`, `<span class="sp-on">Effort</span> <b>Low</b>`, `<span class="sp-on">Mode</span> <b>Accept edits</b>`},
	} {
		for _, w := range want {
			if !strings.Contains(all[name].session, w) {
				t.Errorf("%s: no %s", name, w)
			}
		}
	}
	req := func(s string) string { return between(s, `class="sp-ask" data-request="`, `"`) }
	if a, b := req(all["asks"].session), req(all["replaced"].session); a == "" || a == b {
		t.Errorf("the asks' requests %q and %q", a, b)
	}
}

// between is the text of s after the first from, up to the next to.
func between(s, from, to string) string {
	_, rest, ok := strings.Cut(s, from)
	if !ok {
		return ""
	}
	got, _, _ := strings.Cut(rest, to)
	return got
}

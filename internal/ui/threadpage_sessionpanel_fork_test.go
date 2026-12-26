package ui

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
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

// A line is a stretch of work's: what the session did between one of
// his messages and his next, or the turn's end. A turn he wrote into
// while it ran has two stretches, each with its line under its message:
// the first says the time between his two messages, the second the time
// from his second message to the turn's end, and while the turn runs it
// counts on from his second message. A turn of one stretch keeps the
// time Claude Code gave.
func TestSessionPanelOf_EachStretchOfWorkHasItsLineUnderHisMessage(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "first", fixAgo(60*time.Second))
	say := func(text string, ago time.Duration) {
		tr.Apply(streamLine(t, k, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "text", "text": text}}}}), fixAgo(ago))
	}
	use := func(id, command string, ago time.Duration) {
		tr.Apply(streamLine(t, k, map[string]any{"type": "assistant", "message": map[string]any{"content": []any{map[string]any{"type": "tool_use", "id": id, "name": "Bash", "input": map[string]any{"command": command}}}}}), fixAgo(ago))
		tr.Apply(streamLine(t, k, map[string]any{"type": "user", "message": map[string]any{"content": []any{map[string]any{"type": "tool_result", "tool_use_id": id, "content": "ok"}}}}), fixAgo(ago))
	}
	say("Looking.", 59*time.Second)
	use("toolu_a", "go vet", 58*time.Second)
	say("Vetted.", 50*time.Second)
	tr.Prompted("second", fixAgo(40*time.Second))
	use("toolu_b", "go test", 30*time.Second)
	say("Done.", 5*time.Second)
	// [first] [Looking.] [go vet] [Vetted.] [second] [go test] [Done.]
	v := sessionPanelOf(base, tr, fixNow)
	want := []gui.SessionTurn{
		{At: 0, Under: true, Text: "Worked for 20 s", End: 4},
		{At: 4, Under: true, Text: "Working for", Took: "40 s", Since: fixAgo(40 * time.Second).Unix(), Now: fixNow.Unix(), End: 7, Live: true, Key: 4},
	}
	if !slices.Equal(v.Turns, want) {
		t.Errorf("while the turn runs:\n%+v\nwant\n%+v", v.Turns, want)
	}
	tr.Apply(streamLine(t, k, map[string]any{"type": "result", "subtype": "success", "duration_ms": 60000}), fixNow)
	v = sessionPanelOf(base, tr, fixNow)
	want[1] = gui.SessionTurn{At: 4, Under: true, Text: "Worked for 40 s", End: 7, Key: 4}
	if !slices.Equal(v.Turns, want) || v.Items[7].Text != "" {
		t.Errorf("once it ended:\n%+v\nwant\n%+v\nits end's item %+v", v.Turns, want, v.Items[7])
	}
	// His next message, between turns, with nothing under it yet: the
	// stretch that runs is under it.
	tr.Prompted("third", fixNow)
	v = sessionPanelOf(base, tr, fixNow)
	if n := len(v.Turns); n != 3 || v.Turns[2] != (gui.SessionTurn{At: 8, Under: true, Text: "Working for", Took: "0 s", Since: fixNow.Unix(), Now: fixNow.Unix(), End: 9, Live: true, Key: 8}) {
		t.Errorf("his next message: %+v", v.Turns)
	}
}

// A line that says background work ended starts a stretch as his
// message does: what the session did on it is under that line's own
// line. Work whose end slk never saw says that it worked, with no time.
func TestSessionPanelOf_ABackgroundEndStartsAStretchAndAnUnseenEndHasNoTime(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}
	v := sessionPanelOf(base, workReplayed(t, "background-work", k, 50, 20*time.Minute), fixNow)
	ends := 0
	for i, it := range v.Items {
		if it.Kind != gui.SessionItemWork {
			continue
		}
		ends++
		if !slices.ContainsFunc(v.Turns, func(turn gui.SessionTurn) bool { return turn.At == i && turn.Under && !turn.Live && turn.End > i }) {
			t.Errorf("the background end at %d (%s) starts no stretch: %+v", i, it.Text, v.Turns)
		}
	}
	if ends != 4 {
		t.Fatalf("%d background ends in the fixture, want 4", ends)
	}
	// His second message came at once after his first: the first has a
	// line with nothing under it, the second the turn's work.
	if v.Turns[0].At != 0 || v.Turns[0].End != 1 || v.Turns[1].At != 1 || !v.Turns[1].Under || !strings.HasPrefix(v.Turns[1].Text, "Worked for ") {
		t.Errorf("his two messages: %+v", v.Turns[:2])
	}
	// The session went away in the middle of a turn: no end was seen.
	tr := replayed(t, "plain", k, 6)
	crash := hostEvents(t, "crash", k)
	tr.Apply(crash[len(crash)-1], fixNow)
	v = sessionPanelOf(base, tr, fixNow)
	if len(v.Turns) != 1 || v.Turns[0].Text != "Worked" || v.Turns[0].Live || v.Turns[0].Took != "" || !v.Turns[0].Under || v.Turns[0].End != len(v.Items) {
		t.Errorf("a turn whose end slk never saw: %+v (%d items)", v.Turns, len(v.Items))
	}
}

// slk restarted while a turn ran and took the session up again in it:
// the work it kept and the work that comes are one stretch, under his
// message, with one line that says no time (slk did not see when the
// stretch it finds running began).
func TestSessionPanelOf_ATurnTakenUpAfterARestartGoesOnUnderTheSameLine(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}
	was := replayed(t, "plain", k, 6)
	tr := claudesession.Restored(sessionKey(k), lostFixtureRecord(pinned.StateWorking), was.Items, fixNow)
	tr.Adopted(claudesession.HostSession{Key: sessionKey(k), Run: tr.Run, N: tr.Seen, InTurn: true}, fixNow)
	v := sessionPanelOf(base, tr, fixNow)
	want := gui.SessionTurn{At: 0, Under: true, Text: "Working", End: len(v.Items), Live: true}
	if len(v.Turns) != 1 || v.Turns[0] != want || len(v.Items) != 3 {
		t.Errorf("a turn taken up after a restart: %+v, want %+v (%d items)", v.Turns, want, len(v.Items))
	}
}

// The part draws each turn's line where the turn began: an ended turn's
// under its prompt, with its words taken from where its end stands; the
// running turn's with how long it has worked and the two times the page
// counts on from; one that waits on an ask says how long it had worked
// when it came to ask, with no times to count on from; and one that
// began above what the panel shows has its line first.
func TestSessionPanelOf_ATurnsLineStandsWhereTheTurnBegan(t *testing.T) {
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}
	base := gui.SessionPanel{TeamID: "T1", ChannelID: k.Channel, ThreadTS: k.Thread}
	v := sessionPanelOf(base, replayed(t, "plain", k, 10), fixNow)
	if len(v.Turns) != 1 || v.Turns[0].At != 0 || !v.Turns[0].Under || !strings.HasPrefix(v.Turns[0].Text, "Worked for ") || v.Turns[0].Took != "" || v.Items[5].Kind != gui.SessionItemTurn || v.Items[5].Text != "" {
		t.Errorf("an ended turn: %+v, its end %+v", v.Turns, v.Items[5])
	}
	v = sessionPanelOf(base, replayed(t, "plain", k, 6), fixNow)
	want := gui.SessionTurn{At: 0, Under: true, Text: "Working for", Took: "25 min 0 s", Since: fixAgo(25 * time.Minute).Unix(), Now: fixNow.Unix(), End: 3, Live: true}
	if len(v.Turns) != 1 || v.Turns[0] != want {
		t.Errorf("a running turn: %+v, want %+v", v.Turns, want)
	}
	v = sessionPanelOf(base, replayed(t, "replaced", k, 9), fixNow)
	if len(v.Turns) != 1 || v.Turns[0] != (gui.SessionTurn{At: 0, Under: true, Text: "Working for 24 min 0 s", End: 3, Live: true}) {
		t.Errorf("a turn that waits: %+v", v.Turns)
	}
	tr := claudesession.NewTranscript(sessionKey(k), "/work/project", "go", fixNow)
	evs := hostEvents(t, "plain", k)
	for range sessionPanelItems {
		tr.Apply(evs[4], fixNow) // a call
	}
	tr.Apply(evs[9], fixNow) // the turn's result
	v = sessionPanelOf(base, tr, fixNow)
	if len(v.Turns) != 1 || v.Turns[0].At != 0 || v.Turns[0].Under || v.Earlier != 2 {
		t.Errorf("a turn that began above the panel's items: %+v, %d earlier", v.Turns, v.Earlier)
	}
	// The reader's prompts are counted in the whole transcript: the one
	// above the panel's items too, and the next one as one more.
	if v.Items[0].Kind == gui.SessionItemYou || v.Prompts != 1 {
		t.Errorf("the prompt above the panel's items: %d prompts, first item %+v", v.Prompts, v.Items[0])
	}
	tr.Prompted("and the docs", fixNow)
	if v = sessionPanelOf(base, tr, fixNow); v.Prompts != 2 {
		t.Errorf("after his next prompt: %d prompts", v.Prompts)
	}
}

// A claude that died while a process it started, outside its process
// group, held its output: the host ends the session and leaves that
// process running (output_held), and the card's sentence says, after why
// the session stopped, that it was running then: true for as long as the
// sentence is kept.
func TestStoppedWhy_SaysAProcessItStartedWasStillRunning(t *testing.T) {
	for line, want := range map[string]string{
		`{"code":null,"signal":9,"by_stop":false,"reason":"killed by signal 9","stderr":[],"output_held":true}`:  "Claude Code was killed by signal 9. A process it started was still running then.",
		`{"code":null,"signal":9,"by_stop":false,"reason":"killed by signal 9","stderr":[],"output_held":false}`: "Claude Code was killed by signal 9.",
		`{"code":1,"signal":null,"by_stop":false,"reason":"exited with code 1","stderr":[],"output_held":true}`:  "Claude Code exited with code 1. A process it started was still running then.",
		`{"code":null,"signal":9,"by_stop":false,"reason":"killed by signal 9","stderr":[]}`:                     "Claude Code was killed by signal 9.", // an older host
	} {
		var e claudesession.Exit
		if err := json.Unmarshal([]byte(line), &e); err != nil {
			t.Fatal(err)
		}
		if got := stoppedWhy(&e); got != want {
			t.Errorf("%s: %q, want %q", line, got, want)
		}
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

// The part follows a start that waits on Slack's link: his message does
// not continue the stopped session while it waits, and does again once
// Slack gave no link.
func TestSessionPanel_FollowsAStartThatWaitsOnSlack(t *testing.T) {
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateWorking, ranWith)
	part := sessionPartOf(t, app, pageURL, k)
	offersContinue := func() bool { return strings.Contains(part(), `data-message="`+gui.SessionMessageResumes+`"`) }
	if !offersContinue() {
		t.Fatalf("his message does not continue the stopped session:\n%s", part())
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
		t.Error("while a start waits on Slack's link, his message still continues the stopped session")
	}
	settleMoves(app, drainCmds(cmd))
	if !offersContinue() {
		t.Error("once Slack gave no link, his message does not continue the stopped session")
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

// fixtureFirstWords is the reader's first message in the fixtures of a
// session he started by writing.
const fixtureFirstWords = "Add a rain warning to the forecast card"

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
	// follows says a follow can start on the thread; with plain, it has
	// no Slack thread or [claude_code] no first_message.
	// starts says slk can run a session on the thread, so the box beside
	// a stopped one takes his message. ranBypass: the stopped session ran
	// in Bypass permissions, which its own row says and a new session's
	// does not.
	reading, cont, ranBypass, follows, starts, hostNote := false, false, false, true, true, ""
	waits := false // a follow's start waits for Slack's link beside a stopped session slk could continue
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
		st.Session = chipWordOf(st.Session, tr)
		store.SetThreadState(st)
		// Before a session the row holds a new session's options.
		base := gui.SessionPanel{TeamID: "T1", ChannelID: open.Channel, ThreadTS: open.Thread, CanFollow: follows, For: gui.SessionForNew}
		if follows {
			base.FollowSays = followSays(testSessionConfig.FirstMessage)
		}
		// before is the thread's panel before a session, its options read.
		before := func() gui.SessionPanel {
			v := base
			v.Prestart, v.Folder, v.Message, v.Placeholder = true, "/work/project", gui.SessionMessageStarts, sessionPlaceholder(pinned.StateFollowing)
			v.OptionsNote = fixtureNote
			return sessionOptionsPanel(v, nil, fixtureChoice, fixtureChrome, fixtureChromeKnown, fixtureModels, claudesession.DefaultOptions.Mode)
		}
		switch {
		case drawn != nil:
			v := *drawn
			v.TeamID, v.ChannelID, v.ThreadTS = "T1", open.Channel, open.Thread
			store.SetSessionPanel(v)
		case tr == nil && reading:
			base.Prestart, base.Loading, base.Folder, base.Message, base.Placeholder = true, true, "/work/project", gui.SessionMessageStarts, sessionPlaceholder(pinned.StateFollowing)
			store.SetSessionPanel(base)
		case tr == nil:
			store.SetSessionPanel(before())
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
			v = sessionMessageOf(v, cont || v.ComesBack, starts)
			v.For = sessionRowFor(v, cont || v.ComesBack)
			ran := fixtureChoice
			if ranBypass {
				ran.Mode = claudesession.ModeBypass
			}
			v = sessionOptionsPanel(v, tr, ran, fixtureChrome, true, fixtureModels, claudesession.DefaultOptions.Mode)
			if cont || v.ComesBack {
				v.Continues = v.Choice // Continue, or his message to one that comes back, resumes with what the row shows
			}
			if (cont || waits) && v.Stopped != nil {
				// The new session he may start in its place (buildSessionPanel),
				// kept while its follow's start waits.
				next := before()
				v.New = &next
			}
			store.SetSessionPanel(v)
		}
		return sessionPageFixture{pinned: part("pinned"), state: part("thread-state"), session: strings.ReplaceAll(part("session"), gui.PartLine, "")}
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
		// The same crash of a session slk can continue: its card has
		// Continue, and the row is the session's own.
		"crashed-continues": func() sessionPageFixture {
			cont = true
			defer func() { cont = false }()
			return build(replayed(t, "crash", open, -1))
		}(),
		// The same of a session that ran in Bypass permissions: the
		// warning is beside Continue.
		"crashed-bypass": func() sessionPageFixture {
			cont, ranBypass = true, true
			defer func() { cont, ranBypass = false, false }()
			return build(replayed(t, "crash", open, -1))
		}(),
		"stopped": build(replayed(t, "plain", open, -1)),
		// A session whose model, effort and mode were each set as it ran:
		// the thread's choice is what claude took, as slk keeps each.
		"options": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Model, fixtureChoice.Effort, fixtureChoice.Mode = "sonnet", "low", "acceptEdits"
			return build(onModel(replayed(t, "options", open, 16), open, "claude-sonnet-5-5"))
		}(),
		"worktree": build(inWorktree(replayed(t, "plain", open, 10), open)),
		"prestart": build(nil),
		// What slk draws after his Enter on "prestart": the session a moment
		// after it started with his own first message, with the options the
		// row showed (session.mjs: his message on its way becomes this one
		// where it stood).
		"begun": func() sessionPageFixture {
			tr := claudesession.NewTranscript(sessionKey(open), "/work/project", fixtureFirstWords, fixNow)
			for _, e := range hostEvents(t, "plain", open)[:3] {
				tr.Apply(e, fixNow)
			}
			tr.Apply(claudesession.Event{Key: sessionKey(open), Options: map[string]string{"chrome": "on"}}, fixNow)
			tr.Chrome = "connected" // claude offers it: the row reads On, as before the start
			return build(tr)
		}(),
		"reading": func() sessionPageFixture { reading = true; defer func() { reading = false }(); return build(nil) }(),
		// Where no follow can start: nothing starts a session but his message.
		"prestart-plain": func() sessionPageFixture { follows = false; defer func() { follows = true }(); return build(nil) }(),
		"stopped-plain": func() sessionPageFixture {
			follows = false
			defer func() { follows = true }()
			return build(replayed(t, "plain", open, -1))
		}(),
		// A stopped session where slk can run none now ([claude_code] is no
		// longer set): nothing continues it and nothing starts one, so its
		// box takes nothing.
		"stopped-box-closed": func() sessionPageFixture {
			follows, starts = false, false
			defer func() { follows, starts = true, true }()
			return build(replayed(t, "plain", open, -1))
		}(),
		// The reader ended the session while it worked: after a restart it
		// shows the items slk kept, stopped, with Continue.
		"ended": func() sessionPageFixture {
			cont = true
			defer func() { cont = false }()
			r := lostFixtureRecord(pinned.StateWorking)
			r.Ended, r.EndedBy = stoppedByReader, claudesession.EndedByReader
			return build(claudesession.Restored(sessionKey(open), r, replayed(t, "plain", open, 6).Items, fixNow))
		}(),
		// The same while the follow he pressed in the new session's panel
		// waits for Slack's link: nothing continues it, and the new panel
		// is still in the part.
		"ended-follow-waits": func() sessionPageFixture {
			waits = true
			defer func() { waits = false }()
			r := lostFixtureRecord(pinned.StateWorking)
			r.Ended, r.EndedBy = stoppedByReader, claudesession.EndedByReader
			return build(claudesession.Restored(sessionKey(open), r, replayed(t, "plain", open, 6).Items, fixNow))
		}(),
		// Nobody ended these: their process went with the claude host
		// (threadpage_sessionlost_fork.go). One that was between turns comes
		// back ready, in the mode it ran in.
		"asleep": build(lostFixture(t, open, pinned.StateFollowing, 10)),
		"asleep-bypass": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Mode = claudesession.ModeBypass
			return build(lostFixture(t, open, pinned.StateFollowing, 10))
		}(),
		// One lost in a turn that slk does not continue by itself (the
		// setting off) reads Halted, with why; so does one lost at a
		// question, with the question; and one slk could not continue.
		"halted": func() sessionPageFixture {
			tr := lostFixture(t, open, pinned.StateWorking, 6)
			tr.HaltedFor(claudesession.SettingOff)
			return build(tr)
		}(),
		"halted-asked": func() sessionPageFixture {
			r := lostFixtureRecord(pinned.StateAsks)
			r.Question = "May it run Bash: git push origin fix-cache?"
			tr := claudesession.Restored(sessionKey(open), r, replayed(t, "steps", open, 27).Items, fixNow)
			tr.HostSaid()
			return build(tr)
		}(),
		"halted-why": func() sessionPageFixture {
			tr := lostFixture(t, open, pinned.StateWorking, 6)
			tr.HaltedFor(hostDidNotContinue(claudesession.RefusedError{Reason: "8 sessions run already; stop one first."}))
			return build(tr)
		}(),
		// One lost in a turn that slk continued by itself: the line where it
		// was lost, then slk's own message, and it works.
		"continued": func() sessionPageFixture {
			tr := lostFixture(t, open, pinned.StateWorking, 6)
			tr.Continued(fixtureContinueMessage, true, fixNow)
			return build(tr)
		}(),
		// The same in a session that ran in Bypass permissions: slk
		// continued it in that mode, and the row says so with its warning.
		"continued-bypass": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Mode = claudesession.ModeBypass
			tr := lostFixture(t, open, pinned.StateWorking, 6)
			tr.Continued(fixtureContinueMessage, true, fixNow)
			return build(tr)
		}(),
		// He held a choice of Bypass permissions on the row of a session
		// that ran in another mode: slk continued it in its own mode, and
		// a line says so (resumeSession).
		"continued-bypass-not-taken": func() sessionPageFixture {
			tr := lostFixture(t, open, pinned.StateWorking, 6)
			tr.Continued(fixtureContinueMessage, true, fixNow)
			tr.Noted(bypassNotTaken(fixtureChoice.Mode), fixNow)
			return build(tr)
		}(),
		// Lost between turns while slk saw work of it running in the
		// background (claudesession.LostWork): slk continued it by itself,
		// the line of the loss lists the work, and slk's message carries its
		// note. With the setting off it reads Halted, with its own sentence.
		// When slk missed lines and saw none, the line says it does not
		// know, and the session waits for him.
		"continued-work": func() sessionPageFixture {
			tr := lostWorkFixture(t, open, false, fixtureLostWork...)
			tr.Continued(continueBetweenTurns, true, fixNow)
			return build(tr)
		}(),
		"halted-work": func() sessionPageFixture {
			tr := lostWorkFixture(t, open, false, fixtureLostWork...)
			tr.HaltedFor(claudesession.SettingOff)
			return build(tr)
		}(),
		"asleep-work-not-known": build(lostWorkFixture(t, open, true)),
		// Until the host says whether a restored session runs: what slk
		// kept of it, and the word Connecting.
		"connecting": func() sessionPageFixture {
			return build(claudesession.Restored(sessionKey(open), lostFixtureRecord(pinned.StateWorking), replayed(t, "plain", open, 6).Items, fixNow))
		}(),
		// One lost in a turn to a claude host that was stopped on request
		// (tools/claude-host.sh stop): slk never continues it by itself.
		"halted-host-stopped": func() sessionPageFixture {
			tr := lostFixture(t, open, pinned.StateWorking, 6)
			tr.HaltedFor(claudesession.HostStopped)
			return build(tr)
		}(),
		// Claude Code no longer has the session: it cannot come back, and
		// no Continue is offered.
		"resume-refused": func() sessionPageFixture {
			tr := lostFixture(t, open, pinned.StateFollowing, 10)
			tr.EndedWith(claudesession.Exit{Reason: "Claude Code no longer has this session (its file is gone, perhaps past its 30 days), so it cannot continue", Gone: true})
			return build(tr)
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
		// The claude host has not said yet whether this Mac has it.
		"chrome-checking": func() sessionPageFixture {
			fixtureChromeKnown = false
			defer func() { fixtureChromeKnown = true }()
			return build(nil)
		}(),
		// A session that ran without Chrome, stopped by the reader, on a
		// Mac that has it: a new one starts with Chrome, Continue resumes
		// it as it ran (threadpage_sessionchrome_fork_test.go).
		"ended-chrome-differs": func() sessionPageFixture {
			ran := fixtureChoice
			ran.Chrome = "off"
			app, _, _, _, k, _ := stoppedApp(t, ran, nil)
			app.modelsListed(fixtureModels)
			return step(panelOf(app, k), app.followTranscript(k))
		}(),
		// Before any session listed Claude Code's models: the names alone.
		"unnamed": func() sessionPageFixture {
			named := fixtureModels
			fixtureModels = nil
			defer func() { fixtureModels = named }()
			return build(nil)
		}(),
		// No effort named: the check is on the level the row's model runs
		// at then, and the chip says it. On a model the claude host has no
		// level for (one newer than its own table, which no session ran
		// with no level named: Haiku 6.1 here), the row Default stays and
		// the chip names no level.
		"effort-none-named": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Effort = "default"
			return build(nil)
		}(),
		"effort-not-known": func() sessionPageFixture {
			defer func(was claudesession.Options) { fixtureChoice = was }(fixtureChoice)
			fixtureChoice.Model, fixtureChoice.Effort = "haiku", "default"
			defer func(was claudesession.ModelList) { fixtureModels = was }(fixtureModels)
			newer := claudesession.ModelList{"haiku": {ID: "claude-haiku-6-1"}}
			for alias, m := range fixtureModels {
				if alias != "haiku" {
					newer[alias] = m
				}
			}
			fixtureModels = newer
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
		// A running session whose change of mode Claude Code has not
		// confirmed: the mode's chip says so, and its list marks no mode.
		"mode-waiting": func() sessionPageFixture {
			tr := replayed(t, "plain", open, 10)
			tr.Apply(claudesession.Event{Key: sessionKey(open), OptionWaiting: &claudesession.OptionWaiting{Option: "mode"}}, fixNow)
			return build(tr)
		}(),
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
	for name, tr := range sessionStreamStates(t, open) { // threadpage_sessionstream_fork_test.go
		all[name] = build(tr)
	}
	return all
}

// fixtureContinueMessage is the message that continues a lost turn, as
// slk words it by default (cmd/slk, defaultContinueMessage).
const fixtureContinueMessage = "Continue where you left off. Your last turn was cut short, so a command or other action it started may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it."

// lostFixtureRecord is the record of a session nobody ended, last seen in
// state nine minutes ago.
func lostFixtureRecord(state pinned.SessionState) claudesession.Record {
	return claudesession.Record{SessionID: "0f8fad5b-d9cb-469f-a165-70867728950e", Folder: "/work/project",
		Options: fixtureChoice, StartedAt: fixAgo(10 * time.Minute), State: state, StateAt: fixAgo(9 * time.Minute)}
}

// lostFixture is that session as slk shows it once the claude host said
// it does not run it, with the first n events of the fake's "plain" as
// the items slk kept.
func lostFixture(t *testing.T, open pinned.Key, state pinned.SessionState, n int) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.Restored(sessionKey(open), lostFixtureRecord(state), replayed(t, "plain", open, n).Items, fixNow)
	tr.HostSaid()
	return tr
}

// fixtureLostWork is what the lost-with-work fixtures ran in the
// background: a dev server and an agent.
var fixtureLostWork = []claudesession.Work{
	{ID: "b1", Kind: claudesession.WorkCommand, What: "npm run dev -- --port 5173"},
	{ID: "a1", Kind: claudesession.WorkAgent, What: "Review the cache code"},
}

// lostWorkFixture is lostFixture's session lost between turns, with work
// as the work slk kept of it (unknown: it missed lines).
func lostWorkFixture(t *testing.T, open pinned.Key, unknown bool, work ...claudesession.Work) *claudesession.Transcript {
	t.Helper()
	tr := claudesession.Restored(sessionKey(open), lostFixtureRecord(pinned.StateFollowing), replayed(t, "plain", open, 10).Items, fixNow)
	tr.Work = claudesession.WorkState{Tasks: work, Unknown: unknown}
	tr.HostSaid()
	return tr
}

// TestSessionPageFixtures holds tools/pagetest/fixture/session to what
// slk renders for each state above; write them again with
//
//	tools/go.sh test ./internal/ui -run TestSessionPageFixtures -args -write-fixtures
func TestSessionPageFixtures(t *testing.T) {
	dir := filepath.Join("..", "..", "tools", "pagetest", "fixture", "session")
	for name, fx := range sessionPageFixtures(t) {
		files := map[string]string{"pinned.html": fx.pinned, "thread-state.html": fx.state, "session.html": fx.session}
		if strings.HasPrefix(name, "stream-") {
			// A turn as it comes, line by line: the session part alone
			// (threadpage_sessionstream_fork_test.go).
			files = map[string]string{"session.html": fx.session}
		}
		for file, html := range files {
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

// fixtureChromeKnown says the claude host answered that; the
// "chrome-checking" state draws the row before it has.
var fixtureChromeKnown = true

// fixtureModels is the models Claude Code listed in the fixtures, each
// with the level the claude host says it runs at with none named, but
// Haiku, which has none here; the "effort-not-known" state draws a model
// newer than the host's own table of levels, and the "unnamed" state a
// panel before any session listed the models.
var fixtureModels = claudesession.ModelList{
	"default": {ID: "claude-fable-5-2", Fast: true, Effort: "high"}, "opus": {ID: "claude-opus-5-6", Effort: "medium"}, "sonnet": {ID: "claude-sonnet-5-5", Effort: "medium"},
	"haiku": {ID: "claude-haiku-5-5"}, "fable": {ID: "claude-fable-5-2", Fast: true, Effort: "high"},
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
		"working":   {`data-state="session-working"`, `class="sp-working"`, `data-action="stop-session"`},
		"following": {`data-state="following"`, "Worked for 12 s", `<b>Opus 5.6</b> <span class="sp-also" data-option="effort">High</span>` + opensHTML + `</button>`, `data-option="model" data-value="opus" aria-checked="true"`, `aria-label="Mode: Auto">`, `data-value="high" aria-checked="true"`, `<span class="sp-age">· started 25 min ago</span>`, `title="Where is set at start" aria-label="Where: In the folder"><span class="sp-on">Where</span> <b>In the folder</b></button></span>`, `<span class="sp-on">Chrome</span> <b>Off</b></button></span></span></div>`},
		"long":      {`data-state="following"`},
		"asks":      {`data-state="session-waits"`, `class="sp-ask" data-request="`, "<b>Bash</b> <code>make build</code>"},
		"replaced":  {`data-state="session-waits"`, "<b>Bash</b> <code>make test</code>"},
		// A crash is no stop of his: its card's line has the triangle, and
		// the card is marked failed. A session he stopped has neither.
		"crashed": {`data-state="stopped"`, "Claude Code exited with code 3.", "fake: something broke &lt;here&gt;", `<div class="sp-stopped sp-stopfailed"><p class="sp-why"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/>`,
			// The word of a start on its way, in no slot: the page shows it from his Enter.
			`<div data-starting hidden><span class="st" data-tone="blue"><svg class="i spin" viewBox="0 0 16 16" aria-hidden="true">`, `Starting</span></div></div>`,
			// It failed: the header's word has the amber triangle too.
			`<span class="st" data-tone="amber"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/></svg>Stopped</span>`},
		// One slk can continue: Continue alone on the card, the row its
		// own, and the new session's panel, hidden.
		"crashed-continues": {`data-state="stopped"`, `data-message="resume"`, `data-placeholder="Write to continue this session"`, `</pre><div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="continue-session" data-key="c" title="Continue this session where it stopped (c)">Continue<kbd>c</kbd></button></div></div></div><div class="sp-says" data-slot="says"></div>`,
			`title="Chrome is set at start" aria-label="Chrome: On">`, `<div data-new hidden data-message="start" data-choice="opus/high/auto/folder/on"`},
		"crashed-bypass": {`data-choice="opus/high/bypassPermissions/folder/on" data-continues="opus/high/bypassPermissions/folder/on"`, bypassMarkHTML,
			`</pre><div class="sp-press"><span class="sp-warn"><svg`, bypassWarningHTML + `<div class="sp-acts"><button type="button" class="sp-btn sp-main" data-action="continue-session"`, `<div class="sp-says" data-slot="says"></div>`,
			`<div data-new hidden data-message="start" data-choice="opus/high/auto/folder/on"`},
		// His own first message is the session's first prompt, a moment
		// after its start, with the row's options: nothing says "Starting".
		"begun": {`data-state="session-working"`, `<div class="sp-you"><p>Add a rain warning to the forecast card</p></div>`, `data-prompts="1"`, `<b>Opus 5.6</b>`, `aria-label="Mode: Auto"`, `Chrome</span> <b>On</b>`},
		// He ended it and slk can continue it: no card, slk's sentence as the
		// transcript's last line, the row its own (where it runs and Chrome
		// as set), and the new session's panel, with the follow, hidden.
		"ended": {`data-state="stopped"`, `data-choice="opus/high/auto/folder/on" data-continues="opus/high/auto/folder/on"`, `<p class="sp-info sp-ended">Stopped by you.</p></div><div class="sp-card" data-slot="card"></div><div class="sp-says" data-slot="says"></div>`, `data-resumes="false"`, `data-message="resume"`, `data-placeholder="Write to continue this session"`,
			`title="Where is set at start" aria-label="Where: In the folder"><span class="sp-on">Where</span> <b>In the folder</b></button>`, `title="Chrome is set at start" aria-label="Chrome: On"><span class="sp-on">Chrome</span> <b>On</b></button>`,
			`<div data-new hidden data-message="start" data-choice="opus/high/auto/folder/on" data-placeholder="Tell it what to do on this computer" data-for="new"><div class="sp-head" data-slot="head">`, `<span class="st" data-tone="grey">New session</span>`, `<div class="sp-talk" data-slot="talk"><p class="sp-info sp-toold"><button type="button" class="sp-back" data-action="to-session"`, `Back to the stopped session</button></p></div><div class="sp-card" data-slot="card">` + `<div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow"`, `<span class="sp-on">Chrome</span> <b>On</b>` + opensHTML + `</button>`, `<div data-continuing hidden>`},
		"asleep":        {`Done. You asked: /follow-slack-thread <a href="https://kiosk.slack.com/archives/C12/p1796835120000100"`, "Worked for 12 s", `data-state="following"`, `data-running="false"`, `data-resumes="true"`, `data-choice="opus/high/auto/folder/on" data-continues="opus/high/auto/folder/on"`, `title="Where is set at start" aria-label="Where: In the folder"><span class="sp-on">Where</span> <b>In the folder</b></button></span>`, `<span class="sp-on">Chrome</span> <b>On</b>` + opensHTML + `</button>`, `data-placeholder="Tell it what to do on this computer"`, `data-action="stop-session"`, `<div class="sp-card" data-slot="card"></div>`},
		"asleep-bypass": {`data-resumes="true"`, `data-choice="opus/high/bypassPermissions/folder/on" data-continues="opus/high/bypassPermissions/folder/on"`, bypassMarkHTML, `<div class="sp-says" data-slot="says"><span class="sp-warn"><svg`, bypassWarningHTML + `</div><div class="sp-opts" data-slot="opts">`, `data-option="mode" data-value="bypassPermissions" aria-checked="true"`},
		"halted":        {`data-state="halted"`, `data-resumes="true"`, `<div class="sp-halted" role="group" aria-label="The session halted"><p class="sp-why"><svg`, "<span><b>slk lost the session in the middle of a turn.</b></span></p>", `<p class="sp-cnote">slk did not continue it by itself, because continue_after_restart is off in config.toml.</p>`, `Continue<kbd>c</kbd></button></div></div></div>`, `<p class="sp-lost sp-lost-waits">`, "slk lost the session here. What it did after this is not shown."},
		"halted-asked": {`data-state="halted"`, "<b>slk lost the session while it waited for your answer to:</b> May it run Bash: git push origin fix-cache?</span></p>", `<p class="sp-cnote">The question is gone too. Continue, and it asks again if it still needs to.</p>`, `<p class="sp-lost sp-lost-waits">`, "slk lost the session here.",
			// The to-do entry it left in progress is one still to do.
			`<li data-status="pending"><span class="sp-todomark" role="img" aria-label="To do">`},
		// What slk kept of a turn whose end it never saw is folded under a line with no time.
		"halted-why": {`data-state="halted"`, `<p class="sp-cnote">slk did not continue it by itself, because the claude host already runs 8 sessions. Stop one first.</p>`, `</p></div><details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span>Worked</span><svg class="i sp-chev"`, `</details></div></details><p class="sp-lost sp-lost-waits">`},
		"continued":  {`data-state="session-working"`, `data-running="true"`, `<details class="sp-you sp-byslk" data-fold="s4"><summary><span class="sp-by">slk sent this by itself:</span> <span class="sp-said">Continue where you left off.`, `<p class="sp-lost"><svg`, "slk lost the session here. What it did after this is not shown."},
		"continued-work": {`data-state="session-working"`, `<span>slk lost the session here.</span></p><div class="sp-lostwork"><p>It ran this in the background, which the session that comes back cannot reach:</p><ul><li><b>Command</b> <code>npm run dev -- --port 5173</code></li><li><b>Agent</b> <span>Review the cache code</span></li></ul></div><details class="sp-you sp-byslk"`,
			"slk saw these running in the background:\n- command: npm run dev -- --port 5173\n- agent: Review the cache code\nStart again what you still need."},
		"halted-work": {`data-state="halted"`, `<p class="sp-lost sp-lost-waits">`, `<li><b>Command</b> <code>npm run dev -- --port 5173</code></li>`, "<span><b>slk lost the session while it ran work in the background.</b></span></p>",
			`<p class="sp-cnote">slk did not continue it by itself, because continue_after_restart is off in config.toml.</p>`, `data-action="continue-session" data-key="c"`},
		"asleep-work-not-known":      {`data-state="following"`, `data-resumes="true"`, `<span>slk lost the session here. slk does not know what it ran in the background: it missed lines of the session. So it waits for your message.</span></p></div><div class="sp-card" data-slot="card"></div>`},
		"connecting":                 {`data-state="connecting"`, `data-running="false"`, `data-resumes="false"`, `data-connecting="true"`, `data-placeholder="Connecting to the claude host…"`, `<span class="st" data-tone="grey"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>Connecting</span>`},
		"halted-host-stopped":        {`data-state="halted"`, `<p class="sp-cnote">slk did not continue it by itself, because you stopped the claude host.</p>`, `data-action="continue-session" data-key="c"`},
		"resume-refused":             {`data-state="stopped"`, `<span><b>Claude Code no longer has this session, so it cannot continue.</b></span></p><p class="sp-cnote">Its file is gone, perhaps past its 30 days.</p>`, `data-message="start"`, `</p></div><div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow"`, "Done. You asked: "},
		"continued-bypass":           {`data-state="session-working"`, `<span class="sp-by">slk sent this by itself:</span>`, bypassMarkHTML, `<div class="sp-says" data-slot="says"><span class="sp-warn"><svg`, bypassWarningHTML + `</div><div class="sp-opts" data-slot="opts">`},
		"continued-bypass-not-taken": {`data-state="session-working"`, `<span class="sp-by">slk sent this by itself:</span>`, `<p class="sp-info">slk continued it in Auto, the mode it ran in. Bypass permissions runs only in a start or a continue you press.</p>`, `aria-label="Mode: Auto">`},
		"reconnecting":               {`data-state="session-working"`, `<span class="sp-host">· Reconnecting to the claude host…</span>`},
		// He ended it and slk cannot continue it: the same line, the follow
		// over the box, and the next session's row.
		"stopped": {`<p class="sp-info sp-ended">Stopped by you.</p></div><div class="sp-card" data-slot="card"><div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow" data-says="/follow-slack-thread …" title="Start Claude Code on this Slack thread, with no message of yours: it gets first_message of [claude_code]">Follow this thread</button></div></div>`, `data-state="stopped"`, `<span class="sp-folder" title="/work/project">/work/project</span></span><span class="sp-places"><span class="sp-og">`, `<span class="sp-next">Next session</span>`, `<b>Opus 5.6</b> <span class="sp-also" data-option="effort">High</span>` + opensHTML + `</button>`, `data-placeholder="Tell it what to do on this computer"`},
		"steps-running": {`data-state="session-working"`, `>Read 3 files and searched 1 time</span>`, `<span class="sp-verb">Tasks 1/4</span> <span class="sp-det" title="· Fix the stale entry"><span class="sp-w">·</span> <span class="sp-w">Fix</span> <span class="sp-w">the</span> <span class="sp-w">stale</span> <span class="sp-w">entry</span></span>`,
			`<span class="sp-verb">Edited</span> <span class="sp-det" title="/work/project/internal/cache/cache.go"><span class="sp-w">internal/cache/cache.go</span></span>`,
			`<span class="sp-verb">Running</span> <span class="sp-det" title="go test ./internal/cache/">go test ./internal/cache/</span></p></div><div class="sp-card"`, `<details class="sp-turnfold" data-fold="t0" data-live="true" open><summary class="sp-turn" tabindex="-1"><span>Working for <span class="sp-took" data-since="`},
		"steps-asks": {`data-state="session-waits"`, "May it run <b>Bash</b> <code>git push origin fix-cache</code>?"},
		"steps": {`title="Read 3 files, searched 1 time"><span class="sp-counts" data-forms="[&#34;Read 3 files and searched 1 time&#34;,&#34;Performed 4 actions&#34;]">Read 3 files and searched 1 time</span></span>`,
			`title="Edited 1 file, ran 2 commands, used 1 other tool"><span class="sp-counts" data-forms="[&#34;Edited 1 file, ran 2 commands and performed 1 other action&#34;,&#34;Edited 1 file and performed 3 other actions&#34;,&#34;Performed 4 actions&#34;]">Edited 1 file, ran 2 commands and performed 1 other action</span></span>`, "1 failed</span>",
			`<span class="sp-verb">Tasks 4/4</span><svg class="i sp-chev"`,
			// His answer stands before the call it allowed.
			`<span class="sp-verb">Allowed:</span> <span class="sp-det" title="run git push origin fix-cache">run git push origin fix-cache</span></p><details class="sp-call" data-fold="c14" data-opens="true"><summary class="sp-sum">`, `data-state="following"`, `</p></div><details class="sp-turnfold" data-fold="t0"><summary class="sp-turn"><span>Worked for 12 s</span><span class="sp-failed"><svg`, `</svg>1 failed</span><svg class="i sp-chev"`, `</pre></div></details></div></details><div class="sp-text"><p>Pushed. The fix is on`},
		"prestart":             {`Starting</span></div></div>`, `data-says="/follow-slack-thread …"`, `data-prestart="true"`, `data-message="start"`, `data-placeholder="Tell it what to do on this computer"`, `<div class="sp-talk" data-slot="talk"></div><div class="sp-card" data-slot="card"><div class="sp-actions"><button type="button" class="sp-btn" data-action="start-session" data-start="follow"`, `<div class="sp-says" data-slot="says"></div>`},
		"reading":              {`data-prestart="true"`, `data-message="start"`, `<div class="sp-talk" data-slot="talk"></div><div class="sp-card" data-slot="card"></div><div class="sp-foot"`},
		"prestart-plain":       {`data-prestart="true"`, `data-message="start"`, `<div class="sp-talk" data-slot="talk"></div><div class="sp-card" data-slot="card"></div><div class="sp-says"`},
		"stopped-plain":        {`data-state="stopped"`, `data-message="start"`, `data-placeholder="Tell it what to do on this computer"`, `<p class="sp-info sp-ended">Stopped by you.</p></div><div class="sp-card" data-slot="card"></div>`},
		"stopped-box-closed":   {`data-state="stopped"`, `data-message=""`, `data-placeholder="The session stopped"`, `<p class="sp-info sp-ended">Stopped by you.</p></div><div class="sp-card" data-slot="card"></div>`},
		"chrome-checking":      {`<span class="sp-on">Chrome</span> <b>Checking…</b></button>`, `data-fixed="true"`, `title="slk is asking the claude host whether this Mac has Claude in Chrome (b)"`},
		"ended-chrome-differs": {`data-state="stopped"`, `data-choice="opus/high/auto/folder/off" data-continues="opus/high/auto/folder/off"`, `title="Chrome is set at start" aria-label="Chrome: Off"><span class="sp-on">Chrome</span> <b>Off</b></button>`, `<div data-new hidden data-message="start" data-choice="opus/high/auto/folder/on"`, `<span class="sp-on">Chrome</span> <b>On</b>` + opensHTML + `</button>`},
		"nochrome":             {`<span class="sp-on">Chrome</span> <b>Not available on this Mac</b></button>`, `data-fixed="true"`},
		"worktree":             {`<b>Worktree slack-`, `data-fixed="true"`, `.claude/worktrees/slack-`},
		"options":              {`title="Model and effort (m)" aria-label="Model: `, `<b>Sonnet 5.5</b> <span class="sp-also" data-option="effort">Low</span>`, `data-option="model" data-value="sonnet" aria-checked="true"`, `data-option="effort" data-value="low" aria-checked="true"`, `data-option="mode" data-value="acceptEdits" aria-checked="true"`, `<div class="sp-optmenu" data-option="effort" data-in="model" aria-label="Effort" hidden>`, `aria-label="Mode: Accept edits"`},
		// One row per model: Default is the word beside the model it runs.
		"named": {`<b>Opus 5.6</b>`, `data-option="model" data-value="default" aria-checked="false"><span class="sp-oil">Fable 5.2</span><span class="sp-otag">Default</span></button>`, `<span class="sp-oil">Sonnet 5.5</span>`, `<span class="sp-oil">Haiku 5.5</span>`, `data-option="model" data-value="opus" aria-checked="true"><span class="sp-oil">Opus 5.6</span></button>`},
		// The effort's: with none named the check is on the level the
		// model runs at then, and the chip says it; for a model whose
		// level no session said, the row Default stays and the chip names
		// no level.
		"effort-none-named":    {`data-choice="opus/default/auto/folder/on"`, `<b>Opus 5.6</b> <span class="sp-also" data-option="effort">Medium</span>` + opensHTML + `</button>`, `aria-label="Effort" hidden><button type="button" class="sp-oi" role="menuitemradio" data-option="effort" data-value="low" aria-checked="false">`, `data-option="effort" data-value="default" aria-checked="true"><span class="sp-oil">Medium</span><span class="sp-otag">Default</span></button>`, `data-option="effort" data-value="high" aria-checked="false"`},
		"effort-not-known":     {`data-choice="haiku/default/auto/folder/on"`, `<b>Haiku 6.1</b>` + opensHTML + `</button>`, `data-option="effort" data-value="default" aria-checked="true"><span class="sp-oil">Default</span></button>`, `data-option="effort" data-value="medium" aria-checked="false"`},
		"unnamed":              {`<b>Opus</b>`, `<span class="sp-oil">Default</span>`, `<span class="sp-oil">Sonnet</span>`, `<span class="sp-oil">Haiku</span>`, `<span class="sp-oil">Fable</span>`},
		"fast-off":             {`data-choice="fable/high/auto/folder/on"`, `title="Model, effort and speed (m)" aria-label="Model: `, `<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span>` + opensHTML + `</button>`, `<div class="sp-optmenu" data-option="fast" data-in="model" aria-label="Speed" hidden>`, `data-option="fast" data-value="off" aria-checked="true"><span class="sp-oil"><span class="sp-ois"></span>Standard</span>`, `Faster answers, at a higher price.`},
		"fast-on":              {`data-choice="fable/high/auto/folder/on/fast"`, `<span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast"><svg class="i" viewBox="0 0 16 16" aria-hidden="true">`, `</svg>Fast</span>` + opensHTML + `</button>`, `data-option="fast" data-value="on" aria-checked="true"`},
		"fast-running":         {`title="Model and effort (m)" aria-label="Model: `, `<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast">`, `</svg>Fast</span>` + opensHTML + `</button>`, `data-option="model" data-value="default" aria-checked="true"><span class="sp-oil">Fable 5.2</span><span class="sp-otag">Default</span>`, `<p class="sp-oset" data-option="fast"><span class="sp-oil"><span class="sp-ois"><svg`, `</svg></span>Fast</span><span class="sp-fix">set at start</span></p>`},
		"fast-paused":          {`</svg>Fast paused</span>` + opensHTML + `</button>`, `</svg></span>Fast paused</span><span class="sp-fix">set at start</span></p>`},
		"fast-unavailable":     {`</svg>Fast unavailable</span>` + opensHTML + `</button>`, `</svg></span>Fast unavailable</span><span class="sp-fix">set at start</span><span class="sp-oin">Claude Code did not turn it on.</span></p>`},
		"fast-pending":         {`</svg>Fast pending</span>` + opensHTML + `</button>`, `</svg></span>Fast pending</span><span class="sp-fix">set at start</span><span class="sp-oin">Claude Code has not confirmed it yet.</span></p>`},
		"fast-standard":        {`<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span>` + opensHTML + `</button>`, `<p class="sp-oset" data-option="fast"><span class="sp-oil"><span class="sp-ois"></span>Standard</span><span class="sp-fix">set at start</span></p>`},
		"default-model":        {`data-choice="default/high/auto/folder/on"`, `<b>Fable 5.2</b>`, `data-option="model" data-value="default" aria-checked="true"`, `data-option="fast" data-value="off" aria-checked="true"`},
		"fast-went-off":        {`<span class="sp-onote" role="status">Fast mode is off: Opus 5.6 has none.</span>`, `title="Model and effort (m)"`},
		"fast-went-off-bypass": {`<div class="sp-says" data-slot="says"><span class="sp-onote" role="status">Fast mode is off: Opus 5.6 has none.</span><span class="sp-warn">`, bypassMarkHTML},
		// Bypass permissions: chosen before Start and running, each with its
		// mark on the button and its warning once; stored, the same on the
		// stopped session's own row, which is what his message continues it
		// in, and the new session's panel on the thread's own mode; the
		// thread's next panel without any of it.
		"bypass-picked":  {`data-prestart="true"`, `data-choice="fable/high/bypassPermissions/folder/on/fast"`, `<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast">`, bypassMarkHTML, `<div class="sp-says" data-slot="says"><span class="sp-warn">`, bypassWarningHTML + `</div><div class="sp-opts" data-slot="opts">`},
		"bypass-running": {`data-running="true"`, `<b>Fable 5.2</b> <span class="sp-also" data-option="effort">High</span> <span class="sp-also" data-option="fast">`, bypassMarkHTML, `<div class="sp-says" data-slot="says"><span class="sp-warn"><svg`, bypassWarningHTML + `</div><div class="sp-opts" data-slot="opts">`, `<span class="sp-on">Where</span> <b>In the folder</b></button></span>`, `<span class="sp-on">Chrome</span> <b>On</b></button></span></span></div>`},
		"bypass-stored":  {`data-state="stopped"`, `data-choice="fable/high/bypassPermissions/folder/on/fast" data-continues="fable/high/bypassPermissions/folder/on/fast"`, bypassMarkHTML, `<div class="sp-says" data-slot="says"><span class="sp-warn"><svg`, bypassWarningHTML + `</div><div class="sp-opts" data-slot="opts">`, `data-option="mode" data-value="bypassPermissions" aria-checked="true"`, `<div data-new hidden data-message="start" data-choice="fable/high/auto/folder/on/fast"`, `aria-label="Mode: Auto">`, `<span class="sp-on">Chrome</span> <b>On</b>` + opensHTML + `</button>`},
		"bypass-next":    {`data-prestart="true"`, `data-choice="fable/high/auto/folder/on/fast"`, `aria-label="Mode: Auto">`},
		"bypass-default": {`data-prestart="true"`, `/bypassPermissions/`, `<b>Bypass permissions</b>`, `data-option="mode" data-value="bypassPermissions" aria-checked="false"`},
	} {
		for _, w := range want {
			if !strings.Contains(all[name].session, w) {
				t.Errorf("%s: no %s", name, w)
			}
		}
	}
	// A session that runs holds no word of a start on its way, and one he
	// stopped himself is not marked failed.
	for _, name := range []string{"begun", "working", "asks", "asleep"} {
		if strings.Contains(all[name].session, "data-starting") {
			t.Errorf("%s: the part holds the word Starting", name)
		}
	}
	// One he ended has no card, nothing to press but the box, and nothing
	// that starts another session but the new session's panel.
	for _, name := range []string{"stopped", "ended", "stopped-plain", "stopped-box-closed", "bypass-stored", "ended-chrome-differs"} {
		for _, no := range []string{"sp-stopped", "sp-stopfailed", `data-action="continue-session"`, "Start a new session"} {
			if strings.Contains(all[name].session, no) {
				t.Errorf("%s: the part of a session he ended has %s", name, no)
			}
		}
	}
	for _, name := range []string{"ended", "bypass-stored", "ended-chrome-differs"} {
		own, _, _ := strings.Cut(all[name].session, "<div data-new hidden")
		for _, no := range []string{`data-start="follow"`, "Next session"} {
			if strings.Contains(own, no) {
				t.Errorf("%s: the panel of a session his message continues has %s", name, no)
			}
		}
	}
	// The warning shows once where a session runs, starts or continues in
	// Bypass permissions (or where the row shows it from config.toml, and
	// slk refuses the start), and nowhere else, its triangle before its
	// words; the mark is on the chip that names the mode. Chrome is on
	// before, during and after that run.
	for name, fx := range all {
		warns, marks := 0, 0
		switch name {
		case "bypass-picked", "bypass-running", "bypass-stored", "bypass-default", "fast-went-off-bypass", "asleep-bypass", "continued-bypass", "crashed-bypass":
			warns, marks = 1, 1
		}
		if got, mark := strings.Count(fx.session, `class="sp-warn`), strings.Count(fx.session, `class="sp-mark"`); got != warns || mark != marks {
			t.Errorf("%s: the warning shows %d times, the mark %d", name, got, mark)
		}
		if strings.HasPrefix(name, "bypass-") && !strings.Contains(fx.session, `<span class="sp-on">Chrome</span> <b>On</b>`) {
			t.Errorf("%s: Chrome is not On", name)
		}
		// A running session says "set at start" as words only in its
		// menu's Speed place, when its model has a fast mode (under its box
		// the two it set then say so in their titles), and no chip that
		// opens nothing has the chevron.
		if strings.Contains(fx.session, `data-running="true"`) {
			if got, want := strings.Count(fx.session, "set at start</span>"), strings.Count(fx.session, `class="sp-oset"`); got != want {
				t.Errorf("%s: \"set at start\" shows %d times, want %d", name, got, want)
			}
		}
		if strings.Contains(fx.session, `</b></button>`) != strings.Contains(fx.session, `data-fixed="true"`) || strings.Count(fx.session, opensHTML) != strings.Count(fx.session, `aria-haspopup="menu"`) {
			t.Errorf("%s: a chip that opens without the chevron, or one that opens nothing with it", name)
		}
	}
	// Before the claude host answered the panel says nothing slk does not
	// know, and "Connecting" once (the box's words are an attribute): no
	// line where slk lost it, no row that says it works, no "Next
	// session", nothing in the foot; the thread's chip and the sessions
	// line say Connecting too, grey with the dotted ring.
	for _, no := range []string{"slk lost the session", `class="sp-working"`, `class="sp-next"`, `class="sp-host"`, "Working", ">Connecting to the claude host"} {
		if strings.Contains(all["connecting"].session, no) {
			t.Errorf("connecting: the panel has %s", no)
		}
	}
	const connecting = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>Connecting</span>`
	for part, html := range map[string]string{
		"the thread's chip": between(all["connecting"].state, `class="ts-chip"`, `</button>`),
		"the sessions line": between(all["connecting"].pinned, `class="pn-sessline`, `</div>`),
	} {
		if !strings.Contains(html, connecting) || strings.Contains(html, "Working") {
			t.Errorf("connecting: %s does not read Connecting with the dotted ring:\n%s", part, html)
		}
	}
	// A session Claude Code no longer has offers no Continue.
	if strings.Contains(all["resume-refused"].session, `data-action="continue-session"`) {
		t.Errorf("resume-refused: Continue is offered")
	}
	req := func(s string) string { return between(s, `class="sp-ask" data-request="`, `"`) }
	if a, b := req(all["asks"].session), req(all["replaced"].session); a == "" || a == b {
		t.Errorf("the asks' requests %q and %q", a, b)
	}
}

// bypassWarningHTML is the warning's words, after its shape, in the card
// before Start's button and at the left of the box's foot row.
const bypassWarningHTML = `</svg>Claude Code acts without asking.</span>`

// bypassMarkHTML is the end of the Mode chip that names Bypass
// permissions: its mark, then the value, then the chevron.
const bypassMarkHTML = `</svg></span><b>Bypass permissions</b>` + opensHTML + `</button>`

// opensHTML is the chevron that ends a chip that opens a menu.
const opensHTML = `<svg class="i sp-opens" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6.5 3.5 3.5 3.5-3.5"/></svg>`

// between is the text of s after the first from, up to the next to.
func between(s, from, to string) string {
	_, rest, ok := strings.Cut(s, from)
	if !ok {
		return ""
	}
	got, _, _ := strings.Cut(rest, to)
	return got
}

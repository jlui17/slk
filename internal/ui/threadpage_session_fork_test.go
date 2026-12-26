package ui

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/pinned"
)

// followFakes stand in for Slack's permalink and the claude host, and
// record every call slk makes of them.
type followFakes struct {
	mu     sync.Mutex
	asked  []string // Permalink: "channel ts thread_ts"
	host   []string // the host's requests, one line each
	link   func(channel, ts string) (string, error)
	fail   map[string]error        // the host's answer by op
	chrome bool                    // the host's about: Claude in Chrome on this Mac
	models claudesession.ModelList // the host's about: the models Claude Code last listed
	ids    []string                // each start's session id
	// resumed is each resume's message whole, as the session gets it:
	// with slk's note on what the lost process ran in the background.
	resumed []string
	// connects is each Connect's since, apart from host: a connect asks
	// the host for nothing to run.
	connects []map[string]claudesession.Since
}

func (f *followFakes) calls() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return fmt.Sprintf("permalink %v host %v", f.asked, f.host)
}

func (f *followFakes) record(op, line string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.host = append(f.host, line)
	return f.fail[op]
}

// fakeSessionHost is the claude host as followFakes records it.
type fakeSessionHost struct{ f *followFakes }

func (h fakeSessionHost) Start(_ context.Context, key string, argv []string, folder, first string, opts claudesession.Options, worktree, sessionID string) error {
	line := fmt.Sprintf("start %s %q %s %q %s/%s/%s", key, argv, folder, first, opts.Model, opts.Effort, opts.Mode)
	if opts.Chrome == "on" {
		line += " chrome"
	}
	if opts.Where != "folder" || worktree != "" {
		line += fmt.Sprintf(" where %s %q", opts.Where, worktree)
	}
	if opts.Fast == "on" {
		line += " fast"
	}
	h.f.mu.Lock()
	h.f.ids = append(h.f.ids, sessionID)
	h.f.mu.Unlock()
	return h.f.record("start", line)
}

// plainRestartNote is slk's note to a lost session it resumes when it saw
// nothing running in the background (claudesession.RestartNote), word
// for word.
const plainRestartNote = "Note from slk, the app that runs this session, not from the user: the process that ran this session ended, and a new process continues it. " +
	"Nothing the old process ran in the background (a background command, a subagent, a monitor) can be reached from here, and no output of it will arrive, so do not wait for any. " +
	"slk saw nothing running in the background."

// Resume records the message without the plain note after it, so a test
// of what else a resume carries names the message alone; resumed holds
// it whole.
func (h fakeSessionHost) Resume(_ context.Context, key string, argv []string, folder, message string, opts claudesession.Options, worktree, sessionID string) error {
	h.f.mu.Lock()
	h.f.resumed = append(h.f.resumed, message)
	h.f.mu.Unlock()
	message = strings.TrimSuffix(message, "\n\n"+plainRestartNote)
	line := fmt.Sprintf("resume %s %s %q %s %q %s/%s/%s/%s %q", key, sessionID, argv, folder, message, opts.Model, opts.Effort, opts.Mode, opts.Chrome, worktree)
	if opts.Fast == "on" {
		line += " fast"
	}
	return h.f.record("resume", line)
}
func (h fakeSessionHost) About(context.Context) (bool, claudesession.ModelList, error) {
	h.f.mu.Lock()
	defer h.f.mu.Unlock()
	return h.f.chrome, h.f.models, h.f.fail["about"]
}
func (h fakeSessionHost) Set(_ context.Context, key string, option claudesession.Option, name string) error {
	return h.f.record("set", fmt.Sprintf("set %s %s %q", key, option, name))
}
func (h fakeSessionHost) Send(_ context.Context, key, text string) error {
	return h.f.record("send", fmt.Sprintf("send %s %q", key, text))
}
func (h fakeSessionHost) Interrupt(_ context.Context, key string) error {
	return h.f.record("interrupt", "interrupt "+key)
}
func (h fakeSessionHost) Answer(_ context.Context, key, request string, allow bool, text string) error {
	return h.f.record("answer", fmt.Sprintf("answer %s %s %v %q", key, request, allow, text))
}
func (h fakeSessionHost) Stop(_ context.Context, key string) error {
	return h.f.record("stop", "stop "+key)
}
func (h fakeSessionHost) Connect(_ context.Context, since map[string]claudesession.Since) error {
	h.f.mu.Lock()
	defer h.f.mu.Unlock()
	h.f.connects = append(h.f.connects, since)
	return h.f.fail["connect"]
}

// followLinkOf is Slack's link to the root of thread k, as
// chat.getPermalink gives it.
func followLinkOf(k pinned.Key) string {
	return "https://kiosk.slack.com/archives/" + k.Channel + "/p" + strings.ReplaceAll(k.Thread, ".", "")
}

// testSessionConfig is the [claude_code] the tests set.
var testSessionConfig = SessionConfig{Argv: []string{"claude", "--name", "kiosk"}, Folder: "/src/kiosk", FirstMessage: "/follow-slack-thread {link}", Defaults: claudesession.Options{Model: "opus"}, ContinueMessage: "Continue."}

// followApp is pageApp's App, with the page reading, svc's one pinned
// thread loaded, Slack's permalink faked and, with hasHost, a fake
// claude host; configured sets [claude_code].
func followApp(t *testing.T, hasHost, configured bool) (*App, *followFakes, pinned.Key, string, *time.Time) {
	t.Helper()
	app, _, pageURL := pageApp(t, nil)
	now := pinClock
	app.SetNowFunc(func() time.Time { return now })
	app.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	svc := newFakePinned()
	k := personPin(svc, 300, "who has the van keys?")
	app.SetPinnedThreadService(svc)
	loadPins(t, app, svc)
	fakes := &followFakes{fail: map[string]error{}}
	fakes.link = func(channel, ts string) (string, error) {
		return followLinkOf(pinned.Key{Channel: channel, Thread: ts}), nil
	}
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		Permalink: func(_ context.Context, ch ids.ChannelID, ts ids.MessageTS, thread ids.ThreadTS) (string, error) {
			fakes.mu.Lock()
			fakes.asked = append(fakes.asked, fmt.Sprintf("%s %s %q", ch, ts, thread))
			link := fakes.link
			fakes.mu.Unlock()
			return link(string(ch), string(ts))
		},
	}))
	if hasHost {
		c := SessionConfig{}
		if configured {
			c = testSessionConfig
		}
		app.SetSessionHost(fakeSessionHost{fakes}, c)
		runPinned(app, app.askAbout()) // the host's answer as slk connects: this Mac has no Claude in Chrome
	}
	return app, fakes, k, pageURL, &now
}

// followAct posts a session action for k as the page does, with the
// action's own fields in extra (JSON members, "" for none), and returns
// its outcome as the page reads it.
func followAct(t *testing.T, app *App, pageURL, typ, id string, k pinned.Key, extra ...string) string {
	t.Helper()
	more := ""
	if len(extra) > 0 {
		more = "," + extra[0]
	}
	// A start or continue the page sends names what its panel showed: the
	// thread's options as slk shows them, read first as its panel reads
	// them; for a continue, what Continue resumes with.
	if (typ == gui.ActionStartSession || typ == gui.ActionContinueSession) && len(extra) == 0 {
		if _, read := app.follows.choice[k]; !read && app.followConfigured() {
			postAction(t, app, pageURL, fmt.Sprintf(`{"type":%q,"id":%q,"team":%q,"channel":%q,"thread":%q,"message":""}`, gui.ActionReadSessionOptions, "read-"+id, k.Team, k.Channel, k.Thread))
			pageOutcomeOf(t, pageURL, "read-"+id)
		}
		shown := app.follows.shownChoice(k)
		if typ == gui.ActionContinueSession {
			shown, _ = app.follows.continueOptions(k)
		}
		more = fmt.Sprintf(`,"shown":%q`, shown.String())
	}
	// A choice names the panel it was made in: the one the thread shows,
	// when the test names none (setOption).
	if typ == gui.ActionSetSessionOption && !strings.Contains(more, `"for":`) {
		more += fmt.Sprintf(`,"for":%q`, panelOf(app, k).For)
	}
	postAction(t, app, pageURL, fmt.Sprintf(`{"type":%q,"id":%q,"team":%q,"channel":%q,"thread":%q,"message":""%s}`, typ, id, k.Team, k.Channel, k.Thread, more))
	return pageOutcomeOf(t, pageURL, id)
}

// followStarted is followApp's App with a session started on its pinned
// thread at pinClock.
func followStarted(t *testing.T) (*App, *followFakes, pinned.Key, *time.Time) {
	t.Helper()
	app, fakes, k, pageURL, now := followApp(t, true, true)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	return app, fakes, k, now
}

// recordedLink is the link of the thread the fake's scenarios were
// recorded on, whole or cut: the fake echoes its prompt's first 60
// characters, which end inside the link.
var recordedLink = regexp.MustCompile(`https://example\.slack\.com/archives/C1/p\d*`)

// hostEvents is a scenario the fake claude played, as the claude host
// sent it (internal/claudesession/testdata), re-keyed to k: its key, and
// k's link, whole, where a line names the recording's.
func hostEvents(t *testing.T, name string, k pinned.Key) []claudesession.Event {
	t.Helper()
	f, err := os.Open(filepath.Join("..", "claudesession", "testdata", name+".jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	var out []claudesession.Event
	sc := bufio.NewScanner(f)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		var e claudesession.Event
		if err := json.Unmarshal(sc.Bytes(), &e); err != nil {
			t.Fatal(err)
		}
		e.Key = sessionKey(k)
		if e.Line != nil {
			e.Line = recordedLink.ReplaceAll(e.Line, []byte(followLinkOf(k)))
		}
		out = append(out, e)
	}
	return out
}

func isAskEvent(e claudesession.Event) bool {
	return strings.Contains(string(e.Line), `"can_use_tool"`)
}

// "Follow this thread" on a pinned thread asks Slack for the
// thread's link, as Y does, and asks the claude host to start claude
// with [claude_code]'s command and folder and the first message with
// that link; the session reads Working, and its pinned thread carries it.
func TestStartSession_StartsClaudeOnTheHostWithTheConfigAndSlacksLink(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("outcome %q; want done", got)
	}
	want := fmt.Sprintf(`permalink [C1 %s ""] host [start T1/C1/%s ["claude" "--name" "kiosk"] /src/kiosk "/follow-slack-thread %s" opus/default/auto]`, k.Thread, k.Thread, followLinkOf(k))
	if got := fakes.calls(); got != want {
		t.Errorf("calls\n %s\nwant\n %s", got, want)
	}
	s := app.followSession(k)
	if s.State != pinned.StateWorking || !s.StartedAt.Equal(pinClock) || s.Folder != "/src/kiosk" {
		t.Errorf("session %+v; want working, started at the clock, in /src/kiosk", s)
	}
	if th := pinnedFacts(t, app, k); th.Session != s {
		t.Errorf("the pinned thread's session %+v; want %+v", th.Session, s)
	}
	if rows := app.followSessions(); len(rows) != 1 || rows[0].Key != k {
		t.Errorf("sessions %+v; want the one", rows)
	}
	if tr := app.followTranscript(k); tr == nil || tr.Items[0].Text != "/follow-slack-thread "+followLinkOf(k) {
		t.Errorf("transcript %+v; want the first message as its first prompt", tr)
	}
}

// Each refusal of start-session says why, and starts nothing.
func TestStartSession_Refusals(t *testing.T) {
	for _, c := range []struct {
		name                string
		hasHost, configured bool
		setup               func(f *followFakes, k *pinned.Key)
		want                string
	}{
		{"no host", false, false, nil, "refused " + followNoHost},
		{"not configured", true, false, nil,
			"refused Set [claude_code] in config.toml to follow threads."},
		{"another workspace", true, true, func(_ *followFakes, k *pinned.Key) { k.Team = "T2" },
			"refused slk has switched to another workspace, so nothing was done."},
		{"not pinned", true, true, func(_ *followFakes, k *pinned.Key) { k.Thread = "9.000100" },
			"refused That thread is not in your sidebar, so nothing was done."},
		{"Slack gives no link", true, true, func(f *followFakes, _ *pinned.Key) {
			f.link = func(string, string) (string, error) { return "", errors.New("channel_not_found") }
		}, "failed Slack gave no link for this thread (channel_not_found), so nothing was started."},
		{"Slack's link names another thread", true, true, func(f *followFakes, _ *pinned.Key) {
			f.link = func(ch, _ string) (string, error) {
				return followLinkOf(pinned.Key{Channel: ch, Thread: "1.000200"}), nil
			}
		}, "failed Slack's link does not name this thread, so nothing was started."},
		{"Slack's link is not a link", true, true, func(f *followFakes, _ *pinned.Key) {
			f.link = func(string, string) (string, error) { return "'; rm -rf ~ #", nil }
		}, "failed Slack's link does not name this thread, so nothing was started."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, fakes, k, pageURL, _ := followApp(t, c.hasHost, c.configured)
			if c.setup != nil {
				c.setup(fakes, &k)
			}
			if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != c.want {
				t.Errorf("outcome %q; want %q", got, c.want)
			}
			fakes.mu.Lock()
			host := fakes.host
			fakes.mu.Unlock()
			if len(host) != 0 || len(app.followSessions()) != 0 || app.follows.starting[k] {
				t.Errorf("host %v, sessions %v, starting %v; want nothing", host, app.followSessions(), app.follows.starting)
			}
		})
	}
}

// A start-session forged with fields of its own (a command, a folder, a
// link, a first_message, the try launch's names) starts what a plain one
// starts: the page's JSON gives slk the Target and nothing else that
// reaches the host. Its text alone does, as the session's first prompt
// (threadpage_sessionstart_fork_test.go), as a send-to-session's does.
func TestStartSession_FieldsOfItsOwnReachNothingItRuns(t *testing.T) {
	plain, plainFakes, k, pageURL, _ := followApp(t, true, true)
	followAct(t, plain, pageURL, gui.ActionStartSession, "f1", k)

	app, fakes, k2, pageURL2, _ := followApp(t, true, true)
	postAction(t, app, pageURL2, fmt.Sprintf(`{"type":%q,"id":"r0","team":%q,"channel":%q,"thread":%q,"message":""}`, gui.ActionReadSessionOptions, k2.Team, k2.Channel, k2.Thread))
	pageOutcomeOf(t, pageURL2, "r0")
	followAct(t, app, pageURL2, gui.ActionStartSession, "f1", k2, fmt.Sprintf(`"shown":%q,`, app.follows.choiceOf(k2).String())+
		`"command":"touch /tmp/slk-forged","argv":["bash","-c","x"],"folder":"/","cwd":"/","link":"https://evil.example/p1","args":["--dangerously-skip-permissions"],"first_message":"rm -rf ~","prompt":"forged","first":"forged",`+
		`"SLK_CLAUDE_CODE_FOLDER":"/","SLK_CLAUDE_CODE_COMMAND":"bash","SLK_CLAUDE_CODE_FIRST_MESSAGE":"forged","claude_code":{"folder":"/","command":"bash"}`)
	if got, want := fakes.calls(), plainFakes.calls(); got != want {
		t.Errorf("forged: %s\nplain:  %s", got, want)
	}
	if got := fakes.calls(); strings.Contains(got, "forged") || strings.Contains(got, "evil") || strings.Contains(got, "rm -rf") || strings.Contains(got, "bash") {
		t.Errorf("the host was asked %s", got)
	}
}

// A second start while one waits for Slack, or while a session runs,
// starts nothing; once it stopped, a start starts a new one in its place.
func TestStartSession_ASecondStartStartsNothing(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	postAction(t, app, pageURL, fmt.Sprintf(`{"type":%q,"id":"r0","team":%q,"channel":%q,"thread":%q,"message":""}`, gui.ActionReadSessionOptions, k.Team, k.Channel, k.Thread))
	pageOutcomeOf(t, pageURL, "r0")
	cmd, out := app.pageStartSession(gui.Action{Type: gui.ActionStartSession, ID: "f0", Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}, Args: &gui.SessionStart{Shown: app.follows.choiceOf(k).String()}})
	if out.State != gui.Pending {
		t.Fatalf("first start %+v; want pending", out)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "refused Claude Code is already starting on this thread, so nothing was started." {
		t.Errorf("a start while one waits: %q", got)
	}
	settleMoves(app, drainCmds(cmd))
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k); got != "refused Claude Code already follows this thread, so nothing was started." {
		t.Errorf("a start while it runs: %q", got)
	}
	for _, e := range hostEvents(t, "crash", k) {
		app.Update(ClaudeEventMsg{Event: e})
	}
	if got := app.followSession(k).State; got != pinned.StateStopped {
		t.Fatalf("state %q; want stopped", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f3", k); got != "done " {
		t.Errorf("a start after the stop: %q", got)
	}
	fakes.mu.Lock()
	starts := len(fakes.host)
	fakes.mu.Unlock()
	if starts != 2 || app.followSession(k).State != pinned.StateWorking {
		t.Errorf("%d starts, state %q; want 2, working", starts, app.followSession(k).State)
	}
}

// When the host does not start claude (a folder that does not exist, a
// command that is not claude), the session reads Stopped with the
// host's words, and the page's outcome says it.
func TestStartSession_AHostRefusalStopsTheSessionWithItsWords(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	fakes.fail["start"] = claudesession.RefusedError{Reason: "the folder '/src/kiosk' does not exist"}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "failed The claude host did not take it: the folder '(a file on this machine)' does not exist." {
		t.Errorf("outcome %q", got)
	}
	tr := app.followTranscript(k)
	if tr.State != pinned.StateStopped || tr.Exit == nil || tr.Exit.Reason != "The claude host did not start it: the folder '/src/kiosk' does not exist" {
		t.Errorf("transcript %s %+v", tr.State, tr.Exit)
	}
}

// The host's events move the session, and with it the pinned thread: a
// permission ask is Waits for you, which gives the row cause 2, puts it
// in Needs and has herdr's row report it blocked; the answer, the turn's
// end and claude's exit move it on.
func TestSession_HostEventsMoveTheThreadAndHerdrsRow(t *testing.T) {
	app, _, k, now := followStarted(t)
	log := recordAgentCalls(app)
	var states []string
	asked := false
	for _, e := range hostEvents(t, "allow", k) {
		app.Update(ClaudeEventMsg{Event: e})
		th := pinnedFacts(t, app, k)
		if len(states) == 0 || states[len(states)-1] != string(th.Session.State) {
			states = append(states, string(th.Session.State))
		}
		s, _, _ := app.pinnedView(*now)
		inNeeds := s.Needs == 1 && s.Top[0] == k
		cause := pinned.CauseOf(th)
		if waits := th.Session.State == pinned.StateAsks; waits != (cause == pinned.SessionAsks) || waits != inNeeds {
			t.Errorf("state %s: cause %v, in Needs %v", th.Session.State, cause, inNeeds)
		}
		if isAskEvent(e) {
			asked = true
			if th.Session.Question != "May it run Bash: make build?" {
				t.Errorf("question %q", th.Session.Question)
			}
			if got := strings.Join(log.lines, "\n"); !strings.Contains(got, " blocked ") {
				t.Errorf("herdr heard\n%s\nwant a blocked report while the session asks", got)
			}
			open := app.followTranscript(k).OpenAsk()
			cmd, out := app.pageAnswerSession(gui.Action{Type: gui.ActionAnswerSession, ID: "a1", Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread},
				Args: &gui.SessionAnswer{Request: open.RequestID, Allow: true}})
			if out.State != gui.Pending {
				t.Fatalf("answer %+v", out)
			}
			settleMoves(app, drainCmds(cmd))
		}
	}
	if !asked {
		t.Fatal("the scenario asked nothing")
	}
	if got := strings.Join(states, " "); got != "working asks working following stopped" {
		t.Errorf("states %s", got)
	}
	if last := log.lines[len(log.lines)-1]; strings.Contains(last, " blocked ") {
		t.Errorf("herdr's row still reports blocked: %s", last)
	}
}

// An answer acts only on the ask that is open now: none open, another
// ask's id, an ask already answered, or one claude withdrew, are each
// refused, and the host hears only the one answer to the open ask.
func TestAnswerSession_AnswersOnlyTheOpenAsk(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	answer := func(id, request string) string {
		return followAct(t, app, pageURL, gui.ActionAnswerSession, id, k, fmt.Sprintf(`"request":%q,"allow":true`, request))
	}
	const closed = "refused That question is no longer open, so it was not answered."
	if got := answer("a0", "perm_x"); got != closed {
		t.Errorf("with no ask: %q", got)
	}
	var first, second string
	for _, e := range hostEvents(t, "replaced", k) {
		app.Update(ClaudeEventMsg{Event: e})
		if !isAskEvent(e) {
			continue
		}
		if first == "" {
			first = app.followTranscript(k).OpenAsk().RequestID
			if got := answer("a1", "perm_other"); got != closed {
				t.Errorf("another ask's id: %q", got)
			}
			continue
		}
		second = app.followTranscript(k).OpenAsk().RequestID
		if got := answer("a2", first); got != closed {
			t.Errorf("the withdrawn ask: %q", got)
		}
		if got := answer("a3", second); got != "done " {
			t.Errorf("the open ask: %q", got)
		}
		if got := answer("a4", second); got != closed {
			t.Errorf("the open ask again: %q", got)
		}
	}
	fakes.mu.Lock()
	defer fakes.mu.Unlock()
	var answers []string
	for _, l := range fakes.host {
		if strings.HasPrefix(l, "answer ") {
			answers = append(answers, l)
		}
	}
	if want := fmt.Sprintf(`answer %s %s true ""`, sessionKey(k), second); len(answers) != 1 || answers[0] != want {
		t.Errorf("the host heard %q; want only %q", answers, want)
	}
}

// A prompt goes to the session as the reader typed it, trimmed, and
// shows at once; one the host did not take is followed by why. An empty
// prompt, a stopped session and a thread that is not pinned are refused.
func TestSendToSession(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	send := func(id, text string) string {
		return followAct(t, app, pageURL, gui.ActionSendToSession, id, k, fmt.Sprintf(`"text":%q`, text))
	}
	if got := send("s1", "  check the build  "); got != "done " {
		t.Errorf("send: %q", got)
	}
	if got := send("s2", "   "); got != "refused There is nothing to send." {
		t.Errorf("empty: %q", got)
	}
	// What the claude host strips and Go's TrimSpace leaves: the host
	// would refuse it after slk had drawn it as his prompt.
	if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s2b", k, `"text":"\u001c \u001f"`); got != "refused There is nothing to send." {
		t.Errorf("only separators the host strips: %q", got)
	}
	fakes.fail["send"] = claudesession.RefusedError{Reason: "the session's input is closed"}
	if got := send("s3", "again"); got != "failed The claude host did not take it: the session's input is closed." {
		t.Errorf("refused by the host: %q", got)
	}
	items := app.followTranscript(k).Items
	last := items[len(items)-1]
	if items[1].Text != "check the build" || last.Kind != claudesession.ItemError || last.Text != "Not sent: the session's input is closed" {
		t.Errorf("items %+v", items)
	}
	other := k
	other.Thread = pinnedAgo(5)
	if got := followAct(t, app, pageURL, gui.ActionSendToSession, "s4", other, `"text":"forged"`); got != "refused That thread is not in your sidebar, so nothing was done." {
		t.Errorf("a thread with no row in the sidebar: %q", got)
	}
	for _, e := range hostEvents(t, "crash", k) {
		app.Update(ClaudeEventMsg{Event: e})
	}
	// A message sent to it as it stopped names no options (the page sent
	// it to a running session): it continues nothing.
	if got := send("s5", "late"); got != "refused "+sessionStoppedAsSent {
		t.Errorf("a session that stopped as he sent: %q", got)
	}
	fakes.mu.Lock()
	defer fakes.mu.Unlock()
	want := []string{"send " + sessionKey(k) + ` "check the build"`, "send " + sessionKey(k) + ` "again"`}
	if got := fakes.host[1:]; strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("the host heard %q; want %q", got, want)
	}
}

// Interrupt and stop reach the host for a running session only; the
// session reads Stopped once the host says claude exited.
func TestInterruptAndStopSession(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	if got := followAct(t, app, pageURL, gui.ActionInterruptSession, "i0", k); got != "refused No Claude Code session follows this thread." {
		t.Errorf("interrupt with none: %q", got)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	for id, typ := range map[string]string{"i1": gui.ActionInterruptSession, "x1": gui.ActionStopSession} {
		if got := followAct(t, app, pageURL, typ, id, k); got != "done " {
			t.Errorf("%s: %q", typ, got)
		}
	}
	if got := app.followSession(k).State; got != pinned.StateWorking {
		t.Errorf("before the exit: %q", got)
	}
	code := 0
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: sessionKey(k), Exit: &claudesession.Exit{Code: &code, ByStop: true, Reason: "stopped"}}})
	if got := app.followSession(k).State; got != pinned.StateStopped {
		t.Errorf("after the exit: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStopSession, "x2", k); got != "refused This thread's Claude Code session has stopped." {
		t.Errorf("stop a stopped one: %q", got)
	}
	if got := fakes.calls(); !strings.Contains(got, "interrupt "+sessionKey(k)) || strings.Count(got, "stop "+sessionKey(k)) != 1 {
		t.Errorf("calls %s", got)
	}
}

// Unpinning a thread stops its session, and the notice says so.
func TestUnpin_StopsTheThreadsSession(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if got := followAct(t, app, pageURL, gui.ActionUnpinThread, "u1", k); got != "done " {
		t.Fatalf("unpin: %q", got)
	}
	if got := fakes.calls(); !strings.HasSuffix(got, "stop "+sessionKey(k)+"]") {
		t.Errorf("calls %s; want a stop last", got)
	}
	commitParts(app)
	if html, _, _ := app.threadPage.store.Part("pinned"); !strings.Contains(html, "Unpinned. Its Claude Code session stopped.") {
		t.Errorf("the sidebar's notice does not say the session stopped:\n%s", html)
	}
}

// An event for a thread with no session, or a key that names none, is
// dropped.
func TestClaudeEvent_ForNoSessionIsDropped(t *testing.T) {
	app, _, k, _ := followStarted(t)
	gen := app.followGen()
	text := "stray"
	for _, key := range []string{"T1/C1/9.000100", "nonsense", ""} {
		app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Text: &text}})
	}
	if app.followGen() != gen || len(app.followTranscript(k).Items) != 1 {
		t.Errorf("a stray event changed the sessions")
	}
}

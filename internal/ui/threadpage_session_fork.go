package ui

import (
	"context"
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slackurl"
)

// Claude Code sessions that follow pinned threads (docs/fork.md, "The
// Claude Code session panel"): the page's start-session asks the claude
// host on the Mac to run claude for the thread, with the command and
// folder from [claude_code] and the first message from Slack's link;
// send-to-session, answer-session, interrupt-session and stop-session
// act on it. slk keeps each session's transcript and state from the
// host's events (internal/claudesession), and the state is the pinned
// thread's session, which the sidebar, the sentence and herdr's row
// read. Unpinning a thread stops its session.

// SessionHost is the claude host as slk uses it: claudesession.Client's
// requests. Each blocks until the host answers, so slk calls them from
// commands, never from its update loop.
type SessionHost interface {
	Start(ctx context.Context, key string, argv []string, folder, first string) error
	Send(ctx context.Context, key, text string) error
	Interrupt(ctx context.Context, key string) error
	Answer(ctx context.Context, key, requestID string, allow bool, text string) error
	Stop(ctx context.Context, key string) error
}

// SessionConfig is [claude_code]: the command as words (its first must
// be "claude", which the host checks), the folder on the Mac, and the
// first message, whose {link} is the thread's link. The zero value is
// not configured.
type SessionConfig struct {
	Argv         []string
	Folder       string
	FirstMessage string
}

// SetSessionHost installs the claude host and [claude_code]. Without a
// host (slk not launched by tools/run-docker.sh, or no claude on the
// Mac) no session starts.
func (a *App) SetSessionHost(h SessionHost, c SessionConfig) {
	a.follows.host, a.follows.cfg = h, c
}

// sessionHostTimeout bounds one request to the host.
const sessionHostTimeout = 10 * time.Second

// maxPrompt bounds a prompt the page sends.
const maxPrompt = 20000

// follows is App's Claude Code sessions (appFork.follows).
type follows struct {
	host SessionHost
	cfg  SessionConfig
	// byKey is each thread's latest session, running or stopped; a new
	// start replaces a stopped one.
	byKey map[pinned.Key]*claudesession.Transcript
	// starting is a start-session waiting on Slack's link: a second
	// press meanwhile would start a second session.
	starting map[pinned.Key]bool
	// gen moves with every change to byKey and the transcripts in it:
	// the page's feeders' key.
	gen uint64
}

// followRow is one session in the sessions list.
type followRow struct {
	Key     pinned.Key
	Session pinned.Session
}

// sessionKey is k as the host names a session, "<team>/<channel>/<thread>".
func sessionKey(k pinned.Key) string { return k.Team + "/" + k.Channel + "/" + k.Thread }

// keyOfSession is the pinned key the host's key names.
func keyOfSession(s string) (pinned.Key, bool) {
	parts := strings.Split(s, "/")
	if len(parts) != 3 || parts[0] == "" || parts[1] == "" || parts[2] == "" {
		return pinned.Key{}, false
	}
	return pinned.Key{Team: parts[0], Channel: parts[1], Thread: parts[2]}, true
}

// followHost says slk has a claude host to start sessions with.
func (a *App) followHost() bool { return a.follows.host != nil }

// followConfigured says start-session can start a session: slk has a
// claude host and [claude_code] is set. When it has a host but no
// config, the page's button says "Set [claude_code] in config.toml to
// follow threads".
func (a *App) followConfigured() bool {
	c := a.follows.cfg
	return a.followHost() && len(c.Argv) > 0 && strings.HasPrefix(c.Folder, "/") && strings.Contains(c.FirstMessage, "{link}")
}

// followSession is thread k's session as internal/pinned reads it: its
// State is NoSession when slk started none for k.
func (a *App) followSession(k pinned.Key) pinned.Session {
	if t := a.follows.byKey[k]; t != nil {
		return t.Session()
	}
	return pinned.Session{}
}

// followTranscript is thread k's session's transcript, nil with none.
func (a *App) followTranscript(k pinned.Key) *claudesession.Transcript {
	return a.follows.byKey[k]
}

// followSessions is every session of the active workspace, for the
// sessions line and list: a session that asks first, then working, then
// following, then stopped ones; newest start first within each.
func (a *App) followSessions() []followRow {
	var rows []followRow
	for k, t := range a.follows.byKey {
		if k.Team == a.activeTeamID {
			rows = append(rows, followRow{Key: k, Session: t.Session()})
		}
	}
	rank := map[pinned.SessionState]int{pinned.StateAsks: 0, pinned.StateWorking: 1, pinned.StateFollowing: 2, pinned.StateStopped: 3}
	slices.SortFunc(rows, func(x, y followRow) int {
		if r := rank[x.Session.State] - rank[y.Session.State]; r != 0 {
			return r
		}
		if c := y.Session.StartedAt.Compare(x.Session.StartedAt); c != 0 {
			return c
		}
		return compareKeys(x.Key, y.Key)
	})
	return rows
}

// followGen moves with every change to the sessions.
func (a *App) followGen() uint64 { return a.follows.gen }

// compareKeys orders keys by channel, then thread.
func compareKeys(x, y pinned.Key) int {
	if c := strings.Compare(x.Channel, y.Channel); c != 0 {
		return c
	}
	return strings.Compare(x.Thread, y.Thread)
}

// running says a session runs for k: started and not stopped.
func (f *follows) running(k pinned.Key) bool {
	t := f.byKey[k]
	return t != nil && t.State != pinned.StateStopped
}

// followNoHost is the refusal of a start with no claude host.
const followNoHost = "slk has no claude host on this Mac, so no session was started: launch slk with tools/run-docker.sh, with claude installed."

// pageStartSession is the page's "Follow with Claude Code": once the
// thread passes the checks, slk asks Slack for its link, as `Y` does.
// The session starts when the link comes back and still names the
// thread (followLinked).
func (a *App) pageStartSession(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	f := &a.follows
	switch {
	case !a.followHost():
		return nil, refused(followNoHost)
	case !a.followConfigured():
		return nil, refused("Set [claude_code] in config.toml to follow threads.")
	case f.starting[k]:
		return nil, refused("Claude Code is already starting on this thread, so nothing was started.")
	case f.running(k):
		return nil, refused("Claude Code already follows this thread, so nothing was started.")
	}
	if f.starting == nil {
		f.starting = map[pinned.Key]bool{}
	}
	f.starting[k] = true
	svc, id := a.messageSvc, act.ID
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		link, err := svc.Permalink(ctx, ids.ChannelID(k.Channel), ids.MessageTS(k.Thread), "")
		return followLinkMsg{id: id, key: k, link: link, err: err}
	}, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: id}
}

// followLinkMsg is Slack's link to a thread a start-session asked for.
type followLinkMsg struct {
	id   string // the action's
	key  pinned.Key
	link string
	err  error
}

// sessionReplyMsg is the host's answer to one of slk's requests.
type sessionReplyMsg struct {
	id  string // the action's
	key pinned.Key
	op  string
	err error
}

// ClaudeEventMsg is one event from the claude host.
type ClaudeEventMsg struct{ Event claudesession.Event }

// ClaudeHostLostMsg says slk's connection to the claude host ended. The
// host stops every session when slk's connection closes, so none runs.
type ClaudeHostLostMsg struct{}

// followLinked starts the session once Slack's link names the thread,
// and the thread is still pinned with no session following it. Only the
// config and the link reach the host.
func (a *App) followLinked(m followLinkMsg) tea.Cmd {
	f := &a.follows
	delete(f.starting, m.key)
	why := ""
	switch {
	case m.err != nil:
		why = "Slack gave no link for this thread (" + m.err.Error() + "), so nothing was started."
	case !linkNamesThread(m.link, m.key):
		why = "Slack's link does not name this thread, so nothing was started."
	case m.key.Team != a.activeTeamID:
		why = "slk has switched to another workspace, so nothing was started."
	case !a.followPinned(m.key):
		why = "That thread is not pinned, so nothing was started."
	case f.running(m.key):
		why = "Claude Code already follows this thread, so nothing was started."
	}
	if why != "" {
		a.threadPage.settleOutcome(m.id, why)
		return nil
	}
	c := f.cfg
	first := strings.ReplaceAll(c.FirstMessage, "{link}", m.link)
	if f.byKey == nil {
		f.byKey = map[pinned.Key]*claudesession.Transcript{}
	}
	// The transcript exists before the host answers: its first events
	// may reach slk before its answer does.
	f.byKey[m.key] = claudesession.NewTranscript(sessionKey(m.key), c.Folder, first, a.now())
	a.followChanged()
	host, key, argv := f.host, sessionKey(m.key), slices.Clone(c.Argv)
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		return sessionReplyMsg{id: m.id, key: m.key, op: "start", err: host.Start(ctx, key, argv, c.Folder, first)}
	}
}

// followPinned says k is pinned in the active workspace.
func (a *App) followPinned(k pinned.Key) bool {
	_, ok := a.pinnedThread(k)
	return ok
}

// linkNamesThread says link is Slack's link to the root of thread k.
func linkNamesThread(link string, k pinned.Key) bool {
	pl, ok := slackurl.Parse(link)
	return ok && string(pl.ChannelID) == k.Channel && string(pl.MessageTS) == k.Thread &&
		(pl.ThreadTS == "" || string(pl.ThreadTS) == k.Thread)
}

// followChanged follows a change of a session onto the page's feeders,
// the pinned threads' order and herdr's row.
func (a *App) followChanged() {
	a.follows.gen++
	a.pinnedThreads.changed()
	a.publishPinnedHerdr()
}

// sessionOf is the running session an action on act's thread acts on,
// or the refusal.
func (a *App) sessionOf(act gui.Action) (*claudesession.Transcript, pinned.Key, string) {
	k := pinnedKeyOf(act.Target)
	t := a.follows.byKey[k]
	switch {
	case t == nil:
		return nil, k, "No Claude Code session follows this thread."
	case t.State == pinned.StateStopped:
		return nil, k, "This thread's Claude Code session has stopped."
	case a.follows.host == nil:
		return nil, k, followNoHost
	}
	return t, k, ""
}

// sessionRequest is a command that sends one request to the host and
// answers with its reply.
func (a *App) sessionRequest(id string, k pinned.Key, op string, call func(ctx context.Context, h SessionHost, key string) error) tea.Cmd {
	host, key := a.follows.host, sessionKey(k)
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		return sessionReplyMsg{id: id, key: k, op: op, err: call(ctx, host, key)}
	}
}

// pageSendToSession sends the reader's prompt to the thread's session.
// The prompt shows in the transcript at once; a prompt the host did not
// take is followed by why.
func (a *App) pageSendToSession(act gui.Action) (tea.Cmd, pageOutcome) {
	t, k, why := a.sessionOf(act)
	text := strings.TrimSpace(act.Args.(*gui.SessionPrompt).Text)
	switch {
	case why != "":
		return nil, refused(why)
	case text == "":
		return nil, refused("There is nothing to send.")
	case len([]rune(text)) > maxPrompt:
		return nil, refused("That prompt is too long to send.")
	}
	t.Prompted(text, a.now())
	a.followChanged()
	return a.sessionRequest(act.ID, k, "send", func(ctx context.Context, h SessionHost, key string) error {
		return h.Send(ctx, key, text)
	}), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// pageAnswerSession answers the permission ask the page drew, only while
// it is the session's open one: an ask claude withdrew, or one already
// answered, is refused here and again by the host.
func (a *App) pageAnswerSession(act gui.Action) (tea.Cmd, pageOutcome) {
	t, k, why := a.sessionOf(act)
	ans := act.Args.(*gui.SessionAnswer)
	if why != "" {
		return nil, refused(why)
	}
	open := t.OpenAsk()
	if open == nil || ans.Request == "" || open.RequestID != ans.Request {
		return nil, refused("That question is no longer open, so it was not answered.")
	}
	words := strings.TrimSpace(ans.Text)
	if len([]rune(words)) > maxPrompt {
		return nil, refused("That answer is too long to send.")
	}
	t.Answered(ans.Request, ans.Allow, words, a.now())
	a.followChanged()
	allow, request := ans.Allow, ans.Request
	return a.sessionRequest(act.ID, k, "answer", func(ctx context.Context, h SessionHost, key string) error {
		return h.Answer(ctx, key, request, allow, words)
	}), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// pageInterruptSession ends the turn the thread's session is in.
func (a *App) pageInterruptSession(act gui.Action) (tea.Cmd, pageOutcome) {
	_, k, why := a.sessionOf(act)
	if why != "" {
		return nil, refused(why)
	}
	return a.sessionRequest(act.ID, k, "interrupt", func(ctx context.Context, h SessionHost, key string) error {
		return h.Interrupt(ctx, key)
	}), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// pageStopSession ends the thread's session. It reads Stopped once the
// host says claude exited.
func (a *App) pageStopSession(act gui.Action) (tea.Cmd, pageOutcome) {
	_, k, why := a.sessionOf(act)
	if why != "" {
		return nil, refused(why)
	}
	return a.sessionRequest(act.ID, k, "stop", func(ctx context.Context, h SessionHost, key string) error {
		return h.Stop(ctx, key)
	}), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// stopFollowOnUnpin stops k's session as k is unpinned: a session
// nobody can see in the sidebar runs nothing. One line in pinnedMove.
func (a *App) stopFollowOnUnpin(k pinned.Key) tea.Cmd {
	if !a.follows.running(k) || a.follows.host == nil {
		return nil
	}
	return a.sessionRequest("", k, "stop", func(ctx context.Context, h SessionHost, key string) error {
		return h.Stop(ctx, key)
	})
}

// sessionReplied takes the host's answer to a request.
func (a *App) sessionReplied(m sessionReplyMsg) {
	failed := ""
	if m.err != nil {
		failed = "The claude host did not take it: " + strings.TrimPrefix(m.err.Error(), "the claude host refused: ") + "."
	}
	if t := a.follows.byKey[m.key]; t != nil && m.err != nil {
		switch m.op {
		case "start":
			t.Ended("The claude host did not start it: "+strings.TrimPrefix(m.err.Error(), "the claude host refused: "), a.now())
		case "send", "answer":
			t.Failed("Not sent: "+strings.TrimPrefix(m.err.Error(), "the claude host refused: "), a.now())
		}
		a.followChanged()
	}
	a.threadPage.settleOutcome(m.id, failed)
}

// claudeEvent records one event from the host in its session's
// transcript. An event for a thread slk started no session for is
// dropped.
func (a *App) claudeEvent(e claudesession.Event) {
	k, ok := keyOfSession(e.Key)
	t := a.follows.byKey[k]
	if !ok || t == nil {
		return
	}
	gen := t.Gen
	t.Apply(e, a.now())
	if t.Gen != gen {
		a.followChanged()
	}
}

// claudeHostLost stops every running session's transcript: the host
// stops them when slk's connection closes.
func (a *App) claudeHostLost() {
	changed := false
	for _, t := range a.follows.byKey {
		if t.State != pinned.StateStopped {
			t.Ended("slk lost its connection to the claude host, which stops every session then", a.now())
			changed = true
		}
	}
	if changed {
		a.followChanged()
	}
}

// reduceFollow takes the sessions' messages (reduceThreadPage's last
// step).
func reduceFollow(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case followLinkMsg:
		return a.followLinked(m), true
	case sessionReplyMsg:
		a.sessionReplied(m)
		return nil, true
	case ClaudeEventMsg:
		a.claudeEvent(m.Event)
		return nil, true
	case ClaudeHostLostMsg:
		a.claudeHostLost()
		return nil, true
	}
	return nil, false
}

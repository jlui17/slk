package ui

import (
	"context"
	"slices"
	"strings"
	"time"
	"unicode"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/slackurl"
)

// Claude Code sessions of pinned threads (docs/fork.md, "The Claude
// Code session panel"): the page's start-session asks the claude host on
// the Mac to run claude for the thread, with the command and folder from
// [claude_code] and, as its first prompt, the reader's first message or,
// for a follow, [claude_code]'s first message with Slack's link
// (startSession); send-to-session, answer-session, interrupt-session and
// stop-session
// act on it. slk keeps each session's transcript and state from the
// host's events (internal/claudesession), and the state is the pinned
// thread's session, which the sidebar, the sentence and herdr's row
// read. Unpinning a thread stops its session.

// SessionHost is the claude host as slk uses it: claudesession.Client's
// requests. Each blocks until the host answers, so slk calls them from
// commands, never from its update loop.
type SessionHost interface {
	Start(ctx context.Context, key string, argv []string, folder, first string, opts claudesession.Options, worktree, sessionID string) error
	Resume(ctx context.Context, key string, argv []string, folder, message string, opts claudesession.Options, worktree, sessionID string) error // threadpage_sessionrecord_fork.go
	// Connect connects, if slk is not connected, saying what slk has of
	// each session (threadpage_sessionhost_fork.go).
	Connect(ctx context.Context, since map[string]claudesession.Since) error
	Send(ctx context.Context, key, text string) error
	Interrupt(ctx context.Context, key string) error
	Answer(ctx context.Context, key, requestID string, allow bool, text string) error
	Stop(ctx context.Context, key string) error
	Set(ctx context.Context, key string, option claudesession.Option, name string) error // threadpage_sessionoptions_fork.go
	About(ctx context.Context) (chrome bool, models claudesession.ModelList, err error)  // threadpage_sessionoptions_fork.go
}

// SessionConfig is [claude_code]: the command as words (its first must
// be "claude", which the host checks), the folder on the Mac, and the
// first message, whose {link} is the thread's link. The zero value is
// not configured.
type SessionConfig struct {
	Argv         []string
	Folder       string
	FirstMessage string
	Defaults     claudesession.Options // a thread's options with no choice of the reader's; "" is Claude Code's own
	// ContinueMessage is the prompt Continue sends a session that stopped
	// in a turn (threadpage_sessionrecord_fork.go).
	ContinueMessage string
	// ContinueAfterRestart is [claude_code] continue_after_restart: slk
	// continues by itself a session whose turn was lost
	// (threadpage_sessionlost_fork.go).
	ContinueAfterRestart bool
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
	// continuing is a continue (Continue, or his message to the stopped
	// session) waiting for the store's answer to the pin it made first
	// (threadpage_sessionpin_fork.go). The thread is pinned here by
	// then, so a second continue or a start meanwhile would reach the
	// host before the pin is stored, and the first would then refuse
	// and take its pin back from under the session: both are refused.
	continuing map[pinned.Key]bool
	// pinnedFor is the move that pinned a thread for the start or the
	// continue of its session, until the host took that request: one
	// that does not happen takes that pin back
	// (threadpage_sessionpin_fork.go).
	pinnedFor map[pinned.Key]int
	// gen moves with every change to byKey and the transcripts in it:
	// the page's feeders' key.
	gen uint64
	// choice is each thread's options as slk last read or set them, and
	// store where they are kept (threadpage_sessionoptions_fork.go).
	choice map[pinned.Key]claudesession.Options
	store  SessionOptionsStore
	// chrome says the claude host found Claude in Chrome on this Mac, as
	// it last said (about); chromeKnown that it has said, since slk
	// started. chromeNext is the reader's choice of Chrome for a thread's
	// next new session, held here alone (threadpage_sessionchrome_fork.go).
	chrome      bool
	chromeKnown bool
	chromeNext  map[pinned.Key]string
	// models is the models Claude Code last listed to a session, as the
	// host last said (about, or its models event): the panel names each
	// alias's model from it (threadpage_sessionmodels_fork.go).
	models claudesession.ModelList
	// fastWentOff is, by thread, the line its row says after a model the
	// reader chose turned fast mode off, until the next choice or start
	// (threadpage_sessionfast_fork.go).
	fastWentOff map[pinned.Key]string
	// changes counts each thread's choices made here: a re-read that
	// began before one does not overwrite it (rereadChoices).
	changes map[pinned.Key]uint64
	// bypassNext marks each thread the reader chose Bypass permissions
	// for, for its next new session, and bypassContinue each whose
	// session he chose it for, on that session's own row, for its
	// continue: two choices, held here alone, never kept
	// (threadpage_sessionbypass_fork.go).
	bypassNext, bypassContinue map[pinned.Key]bool
	// Each thread's latest session as slk keeps it in the cache
	// (threadpage_sessionrecord_fork.go).
	sessionRecords
	// The connection to the host (threadpage_sessionhost_fork.go).
	hostLink
	// The sessions whose process is gone (threadpage_sessionlost_fork.go).
	lostSessions
	// The draw owed to the texts that grew (threadpage_sessioncoming_fork.go).
	comingDraws
}

// followRow is one session in the sessions list.
type followRow struct {
	Key     pinned.Key
	Session pinned.Session
}

// sessionKey is k as the host names a session, "<team>/<channel>/<thread>":
// "<team>//<id>" for a thread with no Slack thread, a key an older slk on
// the same host takes for none of its own (its keyOfSession wants a
// channel), so it neither shows nor stops that session.
func sessionKey(k pinned.Key) string { return k.Team + "/" + k.Channel + "/" + k.Thread }

// keyOfSession is the pinned key the host's key names.
func keyOfSession(s string) (pinned.Key, bool) {
	parts := strings.Split(s, "/")
	if len(parts) != 3 || parts[0] == "" || parts[2] == "" || parts[1] == "" && !pinned.IsThreadID(parts[2]) {
		return pinned.Key{}, false
	}
	return pinned.Key{Team: parts[0], Channel: parts[1], Thread: parts[2]}, true
}

// followHost says slk has a claude host to start sessions with.
func (a *App) followHost() bool { return a.follows.host != nil }

// sessionConfigured says slk can run a session: it has a claude host,
// and [claude_code] has a command and a folder. It is all a session
// started with the reader's own first message needs, and all the panel
// before a session, the read of a thread's options and a continue need.
func (a *App) sessionConfigured() bool {
	c := a.follows.cfg
	return a.followHost() && len(c.Argv) > 0 && strings.HasPrefix(c.Folder, "/")
}

// followConfigured says slk can start a follow: it can run a session,
// and [claude_code] has the first message a follow starts with, which
// holds {link}. When slk has a host and cannot, the header's button
// says "Set [claude_code] in config.toml to follow threads".
func (a *App) followConfigured() bool {
	return a.sessionConfigured() && strings.Contains(a.follows.cfg.FirstMessage, "{link}")
}

// canFollow says a follow can start on thread k: slk can start one, and
// k has a Slack thread for it to follow.
func (a *App) canFollow(k pinned.Key) bool { return a.followConfigured() && k.HasSlack() }

// sessionUnset is the refusal where slk cannot run a session, and
// followUnset the one where it can and cannot start a follow.
const (
	sessionUnset = "Set [claude_code] in config.toml to follow threads."
	followUnset  = "Set first_message in [claude_code] of config.toml, with {link} in it, to follow threads."
)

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
	rank := map[pinned.SessionState]int{pinned.StateHalted: -1, pinned.StateAsks: 0, pinned.StateWorking: 1, pinned.StateFollowing: 2, pinned.StateStopped: 3}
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

// pageStartSession starts a session on the thread, once it passes the
// checks. With the reader's first message (the action's text) the
// session starts with it at once, and slk asks Slack nothing. With none
// it is the panel's "Follow this thread": slk asks Slack for the
// thread's link, as `Y` does, and the session starts when the link comes
// back and still names the thread (followLinked). Either way what starts
// is what the row showed (startRefusal).
func (a *App) pageStartSession(act gui.Action) (tea.Cmd, pageOutcome) {
	k := pinnedKeyOf(act.Target)
	f := &a.follows
	text, typed := startText(act.Args)
	switch {
	case !a.followHost():
		return nil, refused(followNoHost)
	case !a.sessionConfigured():
		return nil, refused(sessionUnset)
	case typed && text == "":
		return nil, refused("There is nothing to send.")
	case len([]rune(text)) > maxPrompt:
		return nil, refused("That prompt is too long to send.")
	case !typed && !a.followConfigured():
		return nil, refused(followUnset)
	case f.starting[k]:
		return nil, refused("Claude Code is already starting on this thread, so nothing was started.")
	case f.continuing[k]:
		return nil, refused("slk is continuing this thread's session, so nothing was started.")
	case f.running(k):
		return nil, refused("Claude Code already follows this thread, so nothing was started.")
	}
	if why := f.startRefusal(k, act.Args); why != "" { // threadpage_sessionoptions_fork.go
		return nil, refused(why)
	}
	if !f.chromeKnown {
		return a.chromeAsked("nothing was started. Start again in a moment.") // threadpage_sessionchrome_fork.go
	}
	// A thread listed without a pin is pinned first: a session needs a
	// pin (threadpage_sessionpin_fork.go).
	pin, pinStored, why := a.pinForSession(k)
	if why != "" {
		return nil, refused(why)
	}
	// The options its row showed (startRefusal checked them), taken before
	// the start is under way: from then on a stopped session beside it
	// cannot be continued, and the row would show the thread's own.
	svc, id, opts := a.messageSvc, act.ID, f.startOptions(k) // threadpage_sessionoptions_fork.go
	delete(f.fastWentOff, k)                                 // threadpage_sessionfast_fork.go
	if typed && pinStored == nil {
		cmd, why := a.startSession(id, k, text, opts)
		if why != "" {
			return nil, refused(why)
		}
		return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: id}
	}
	if f.starting == nil {
		f.starting = map[pinned.Key]bool{}
	}
	f.starting[k] = true
	if typed {
		// His first message on a thread this start pinned first: the
		// session starts once the store took the pin (startPinned,
		// threadpage_sessionpin_fork.go), and the thread is held as
		// starting until then, as a follow's is for Slack's link.
		return tea.Batch(pin, func() tea.Msg {
			return startPinStoredMsg{id: id, key: k, stored: pinStored(), first: text, opts: opts}
		}), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: id}
	}
	return tea.Batch(pin, func() tea.Msg {
		if pinStored != nil && !pinStored() {
			return followLinkMsg{id: id, key: k, pinNotStored: true, opts: opts}
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		link, err := svc.Permalink(ctx, ids.ChannelID(k.Channel), ids.MessageTS(k.Thread), "")
		return followLinkMsg{id: id, key: k, link: link, err: err, opts: opts}
	}), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: id}
}

// startText is the first message a start-session carries, trimmed, and
// whether it carries one: a start with no text (or a null one) is a
// follow. A text that is there and empty is one all the same: the page
// sends the box's words as text, and an empty box starts nothing.
func startText(args any) (text string, typed bool) {
	s, ok := args.(*gui.SessionStart)
	if !ok || s == nil || s.Text == nil {
		return "", false
	}
	return trimPrompt(*s.Text), true
}

// trimPrompt is a prompt the page sent with the white space round it
// gone, as the claude host reads white space (Python's str.strip): what
// Go's TrimSpace takes, and the four separators U+001C to U+001F it
// leaves. A prompt of only those the host refuses as empty, after slk
// drew it as sent, so slk's "nothing to send" asks the same question.
func trimPrompt(s string) string {
	return strings.TrimFunc(s, func(r rune) bool { return unicode.IsSpace(r) || '\x1c' <= r && r <= '\x1f' })
}

// followLinkMsg is Slack's link to a thread a start-session asked for.
type followLinkMsg struct {
	id   string // the action's
	key  pinned.Key
	link string
	err  error
	// opts is the thread's options its row showed.
	opts claudesession.Options
	// pinNotStored says the start pinned the thread first and the store
	// did not take the pin (pinForSession): no link was asked for.
	pinNotStored bool
}

// sessionReplyMsg is the host's answer to one of slk's requests.
type sessionReplyMsg struct {
	id  string // the action's
	key pinned.Key
	op  string
	err error
	// option and name are a set's or a keep's, opts a read's (or what a
	// keep changed), all a reread's (threadpage_sessionoptions_fork.go).
	option claudesession.Option
	name   string
	opts   claudesession.Options
	all    map[pinned.Key]claudesession.Options
	chrome bool // a read's and an about's: the host found Claude in Chrome on this Mac
	// models is a read's too: the models Claude Code last listed.
	models claudesession.ModelList
	// began is a reread's: each thread's count of choices when it began.
	began map[pinned.Key]uint64
}

// ClaudeEventMsg is one event from the claude host.
type ClaudeEventMsg struct{ Event claudesession.Event }

// ClaudeHostLostMsg says slk's connection to the claude host ended. The
// host's sessions run on; slk dials again (threadpage_sessionhost_fork.go).
type ClaudeHostLostMsg struct{}

// followLinked starts the follow once Slack's link names the thread:
// its first prompt is [claude_code]'s first message with that link
// (startSession). Only the config and the link reach the host.
func (a *App) followLinked(m followLinkMsg) tea.Cmd {
	f := &a.follows
	delete(f.starting, m.key)
	why := ""
	switch {
	case m.pinNotStored:
		why = sessionPinNotStored // threadpage_sessionpin_fork.go
	case m.err != nil:
		why = "Slack gave no link for this thread (" + slackSaid(m.err) + "), so nothing was started."
	case !linkNamesThread(m.link, m.key):
		why = "Slack's link does not name this thread, so nothing was started."
	}
	var cmd tea.Cmd
	if why == "" {
		cmd, why = a.startSession(m.id, m.key, strings.ReplaceAll(f.cfg.FirstMessage, "{link}", m.link), m.opts)
	}
	if why != "" {
		a.threadPage.settleOutcome(m.id, why)
		// The pin this start made first goes back with it.
		return a.unpinForSession(m.key) // threadpage_sessionpin_fork.go
	}
	return cmd
}

// startSession starts a session on thread k with first as its first
// prompt, the one path by which slk asks the claude host to start one:
// a follow's first prompt names Slack's link, the reader's own first
// message is his words, and this takes either as it is and asks Slack
// nothing. It starts only while k is still pinned in the active
// workspace with no session, and its row still shows opts, the options
// the reader pressed on, which go to the host as they are. It answers
// the request to the host, whose answer settles the action id, or why
// nothing was started.
func (a *App) startSession(id string, k pinned.Key, first string, opts claudesession.Options) (tea.Cmd, string) {
	f := &a.follows
	why := ""
	switch {
	case k.Team != a.activeTeamID:
		why = "slk has switched to another workspace, so nothing was started."
	case !a.followPinned(k):
		why = "That thread is not pinned, so nothing was started."
	case f.running(k):
		why = "Claude Code already follows this thread, so nothing was started."
	case opts != f.startOptions(k): // threadpage_sessionoptions_fork.go
		// Bypass permissions among them: startRefusal passed these options
		// at the press, and a choice withdrawn since changes the row.
		why = startChanged
	default:
		why = optionsRefusal(opts)
	}
	worktree, bad := worktreeOf(k, opts) // threadpage_sessionoptions_fork.go
	if why == "" {
		why = bad
	}
	if why != "" {
		return nil, why
	}
	c := f.cfg
	if f.byKey == nil {
		f.byKey = map[pinned.Key]*claudesession.Transcript{}
	}
	// The transcript exists before the host answers: its first events
	// may reach slk before its answer does. Its record is kept once the
	// host says it started (threadpage_sessionrecord_fork.go).
	f.byKey[k] = claudesession.NewTranscript(sessionKey(k), c.Folder, first, a.now())
	// The row names the mode slk asks for until the host's first event
	// does: the thread's choice no longer says it when it is Bypass
	// permissions, and its warning shows from the press on.
	f.byKey[k].Options.Mode = opts.Mode
	sid := claudesession.NewSessionID()
	delete(f.records, k)
	delete(f.restored, k)
	// An End session pressed for the session before is not for this one
	// (threadpage_sessionlost_fork.go).
	delete(f.stopAsked, k)
	setRecord(&f.launching, k, claudesession.Record{Team: k.Team, Channel: k.Channel, Thread: k.Thread,
		SessionID: sid, Folder: c.Folder, Worktree: worktree, Options: opts, StartedAt: a.now()})
	if f.choice == nil {
		f.choice = map[pinned.Key]claudesession.Options{}
	}
	// Bypass permissions was chosen for this session alone: the thread's
	// choice keeps its mode (threadpage_sessionbypass_fork.go).
	// Nor does it take the start's Chrome, which on a thread that had a
	// session is the default or his choice for this start alone
	// (threadpage_sessionchrome_fork.go).
	was := f.choiceOf(k)
	f.choice[k] = withoutNextChrome(withoutBypass(opts, was), was)
	f.bypassSpent(k)
	a.followChanged()
	host, key, argv := f.host, sessionKey(k), slices.Clone(c.Argv)
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		return sessionReplyMsg{id: id, key: k, op: "start", err: host.Start(ctx, key, argv, c.Folder, first, opts, worktree, sid)}
	}, ""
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
	a.follows.grew = false // drawn with it (threadpage_sessioncoming_fork.go)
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
// take is followed by why. A session no process runs starts again with
// it (pageWakeSession, threadpage_sessionlost_fork.go): one that comes
// back, and a stopped one slk can continue.
func (a *App) pageSendToSession(act gui.Action) (tea.Cmd, pageOutcome) {
	if k := pinnedKeyOf(act.Target); a.follows.comesBack(k) || a.follows.canContinue(k) {
		return a.pageWakeSession(act)
	}
	t, k, why := a.sessionOf(act)
	text := trimPrompt(act.Args.(*gui.SessionPrompt).Text)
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
	send := a.sessionRequest(act.ID, k, "send", func(ctx context.Context, h SessionHost, key string) error {
		return h.Send(ctx, key, text)
	})
	return tea.Batch(func() tea.Msg {
		m := send().(sessionReplyMsg)
		m.name = text // a failure takes back its echo (sessionReplied)
		return m
	}, a.keepSession(k)), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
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
	return tea.Batch(a.sessionRequest(act.ID, k, "answer", func(ctx context.Context, h SessionHost, key string) error {
		return h.Answer(ctx, key, request, allow, words)
	}), a.keepSession(k)), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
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
// host says claude exited; slk keeps that the reader ended it from the
// press on (endedByReader, threadpage_sessionlost_fork.go), and a session
// that comes back is ended here, with no process to stop.
func (a *App) pageStopSession(act gui.Action) (tea.Cmd, pageOutcome) {
	if k := pinnedKeyOf(act.Target); a.follows.comesBack(k) {
		return a.endedByReader(k), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	_, k, why := a.sessionOf(act)
	if why != "" {
		return nil, refused(why)
	}
	kept := a.endedByReader(k)
	return tea.Batch(kept, a.sessionRequest(act.ID, k, "stop", func(ctx context.Context, h SessionHost, key string) error {
		return h.Stop(ctx, key)
	})), pageOutcome{Outcome: gui.Outcome{State: gui.Pending}, awaits: act.ID}
}

// stopFollowOnUnpin stops k's session as k is unpinned: a session
// nobody can see in the sidebar runs nothing. The stop goes whether or
// not slk shows the session running (the host may run one slk shows
// stopped), and the host says "no session" harmlessly; one that does not
// reach the host is stopped at the next welcome (sessionsUnpinned). One
// line in pinnedMove.
//
// The reader ended it: slk keeps that from the unpin on, so a session
// whose stop did not reach the host, or that was lost already, stays
// ended when its thread is pinned again (endedByReader,
// threadpage_sessionlost_fork.go).
func (a *App) stopFollowOnUnpin(k pinned.Key) tea.Cmd {
	kept := a.endedByReader(k)
	if a.follows.host == nil {
		return kept
	}
	return tea.Batch(kept, a.sessionRequest("", k, "stop", func(ctx context.Context, h SessionHost, key string) error {
		return h.Stop(ctx, key)
	}))
}

// sessionReplied takes the host's answer to a request.
func (a *App) sessionReplied(m sessionReplyMsg) tea.Cmd {
	failed := ""
	if m.err != nil {
		failed = "The claude host did not take it: " + strings.TrimSuffix(strings.TrimPrefix(m.err.Error(), "the claude host refused: "), ".") + "."
	}
	var cmd tea.Cmd
	if m.err == nil && (m.op == "start" || m.op == "continue") {
		a.chromeSpent(m.key) // threadpage_sessionchrome_fork.go
	}
	if (m.op == "start" || m.op == "continue") && m.err == nil {
		// The host took the start or the continue: the pin made for it
		// stays, and its notice's Undo is his.
		delete(a.follows.pinnedFor, m.key)
	}
	if t := a.follows.byKey[m.key]; t != nil && m.err != nil {
		switch m.op {
		case "start":
			delete(a.follows.launching, m.key)
			t.Ended("The claude host did not start it: "+strings.TrimPrefix(m.err.Error(), "the claude host refused: "), a.now())
			// Nothing started, so an End session pressed meanwhile has
			// nothing to end, and is not kept for the thread's next session.
			delete(a.follows.stopAsked, m.key)
			// Nor does the pin this start made first stay.
			cmd = a.unpinForSession(m.key) // threadpage_sessionpin_fork.go
		case "continue":
			var takenUp, unsent bool
			cmd, takenUp, unsent = a.continueFailed(m.key, m.err) // threadpage_sessionrecord_fork.go
			switch {
			case unsent:
				// The action fails, so the page gives his words back.
				failed = "The session still runs, so your message was not sent. Send it again."
			case takenUp:
				failed = ""
			}
			// The pin this continue made first stays only with a session
			// that runs: one the host runs already keeps it (takenUp),
			// any other continue that did not happen takes it back.
			if takenUp {
				delete(a.follows.pinnedFor, m.key)
			} else {
				cmd = tea.Batch(cmd, a.unpinForSession(m.key)) // threadpage_sessionpin_fork.go
			}
			// His End session, pressed while this continue was on its way,
			// stands now that nothing started: a session that comes back
			// is ended as his, one that had ended stays so. The press ends
			// here either way, and is not kept for a later run
			// (threadpage_sessionlost_fork.go).
			if !takenUp && a.follows.stopAsked[m.key] {
				if a.follows.comesBack(m.key) {
					cmd = tea.Batch(cmd, a.lostEndedByReader(m.key))
				}
				delete(a.follows.stopAsked, m.key)
			}
		case "stop":
			var stands bool
			switch cmd, stands = a.stopFailed(m.key, m.err); { // threadpage_sessionlost_fork.go
			case stands:
				failed = ""
			case a.follows.stopAsked[m.key]:
				failed += " " + endKept
			}
		case "send":
			t.Unsent(m.name)
			t.Failed("Not sent: "+strings.TrimPrefix(m.err.Error(), "the claude host refused: "), a.now())
		case "answer":
			t.Failed("Not sent: "+strings.TrimPrefix(m.err.Error(), "the claude host refused: "), a.now())
		}
		a.followChanged()
	}
	a.threadPage.settleOutcome(m.id, failed)
	return tea.Batch(cmd, a.keepSession(m.key), a.continueUndone(m.key)) // threadpage_sessionlost_fork.go
}

// claudeEvent records one event from the host in its session's
// transcript. An event for a thread slk started no session for is
// dropped.
func (a *App) claudeEvent(e claudesession.Event) tea.Cmd {
	k, ok := keyOfSession(e.Key)
	if !ok {
		return nil
	}
	a.sessionStartedElsewhere(k, e) // threadpage_sessionhost_fork.go
	a.modelsListed(e.Models)        // threadpage_sessionmodels_fork.go
	t := a.follows.byKey[k]
	if t == nil {
		return nil
	}
	gen, prev, grown := t.Gen, t.State, t.Grown
	t.Apply(e, a.now())
	var draw tea.Cmd
	switch {
	case t.Gen == gen:
	case t.Gen-gen == t.Grown-grown:
		draw = a.comingGrew() // threadpage_sessioncoming_fork.go
	default:
		a.sessionMoved(k, prev, e) // threadpage_unitstatus_fork.go
		a.followChanged()
	}
	if prev != pinned.StateStopped && t.ComesBack() {
		// The host's own end stopped it: lost, not ended.
		return tea.Batch(a.sessionLost(k, e.Exit != nil && e.Exit.ByRequest), a.continueUndone(k)) // threadpage_sessionlost_fork.go
	}
	kept := tea.Batch(a.keepSession(k), a.continueUndone(k)) // threadpage_sessionrecord_fork.go, threadpage_sessionlost_fork.go
	if e.Started != nil {
		// It runs at the host now: an End session he pressed while it was
		// on its way there is sent (endAsked).
		kept = tea.Batch(a.sessionStarted(k, e.Started.SessionID), a.endAsked(k)) // threadpage_sessionlost_fork.go
	}
	if e.Options != nil {
		kept = tea.Batch(kept, a.sessionTook(k, eventNames(e)))
	}
	return tea.Batch(draw, kept, a.sessionLateChoice(k, e)) // threadpage_sessionoptions_fork.go
}

// reduceFollow takes the sessions' messages (reduceThreadPage's last
// step).
func reduceFollow(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case followLinkMsg:
		return a.followLinked(m), true
	case sessionPinStoredMsg:
		return a.continuePinned(m), true // threadpage_sessionpin_fork.go
	case startPinStoredMsg:
		return a.startPinned(m), true // threadpage_sessionpin_fork.go
	case undoPinStoredMsg:
		return a.undoPinStored(m), true // threadpage_sessionlost_fork.go
	case sessionReplyMsg:
		if cmd, ok := a.sessionOptionReplied(m); ok { // threadpage_sessionoptions_fork.go
			return cmd, true
		}
		return a.sessionReplied(m), true
	case ClaudeEventMsg:
		return a.claudeEvent(m.Event), true
	case ClaudeHostLostMsg:
		return a.claudeHostLost(), true // threadpage_sessionhost_fork.go
	case ClaudeWelcomeMsg:
		return a.sessionWelcomed(m.Welcome), true
	case claudeReconnectMsg:
		return a.claudeReconnect(), true
	case claudeDialedMsg:
		return a.claudeDialed(m), true
	case sessionRecordsMsg:
		return a.sessionRecordsRead(m), true // threadpage_sessionrecord_fork.go
	case continueKeptMsg:
		return a.continueKept(m), true // threadpage_sessionlost_fork.go
	case comingDrawMsg:
		a.comingDraw() // threadpage_sessioncoming_fork.go
		return nil, true
	}
	return nil, false
}

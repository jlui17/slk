package ui

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// The session panel on the page (docs/fork.md, "The Claude Code session
// panel (P3)"): the session part, the transcript of the session that
// follows the open pinned thread, from what threadpage_session_fork.go
// keeps. slk words it all; session.js draws it beside the thread.

// sessionPanelItems is how many of a transcript's last items the part
// draws: a session of a day runs to a thousand, and the page redraws the
// part at every event.
const sessionPanelItems = 200

// sessionPanelFed is what the part was last fed from: the open thread,
// the sessions' generation and the minute (the age in the foot), then
// what the draw reads that moves without the sessions' generation:
// whether the thread is pinned (the pinned threads' generation), whether
// a start of it waits on Slack's link, and whether the host found Claude
// in Chrome. A cursor move changes none of it. What buildSessionPanel
// reads newly goes here: drawing on every update instead was measured
// and rejected (docs/fork.md, "Claude Code beside the thread").
type sessionPanelFed struct {
	team     string
	ch, ts   string
	gen      uint64
	minute   int64
	pins     uint64
	starting bool
	chrome   bool
	// chromeKnown: the host has said whether it found it.
	chromeKnown bool
}

// sessionPanelPart feeds the session part.
type sessionPanelPart struct {
	fed bool
	key sessionPanelFed
}

func (g *sessionPanelPart) forget() { g.fed = false }

func (g *sessionPanelPart) feed(a *App) {
	now := a.threadPage.now
	key := sessionPanelFed{team: a.activeTeamID, gen: a.followGen(), minute: now.Unix() / 60}
	if open, ok := a.openThread(); ok {
		key.ch, key.ts = open.Channel, open.Thread
	}
	key.pins, key.chrome, key.chromeKnown = a.pinnedThreads.gen, a.follows.chrome, a.follows.chromeKnown
	key.starting = a.follows.starting[pinned.Key{Team: key.team, Channel: key.ch, Thread: key.ts}]
	if g.fed && key == g.key {
		return
	}
	g.fed, g.key = true, key
	a.threadPage.store.SetSessionPanel(a.buildSessionPanel(key, now))
}

// openThread is the id of the thread that is open, if one is. A thread's
// session shows, and comes back, for the thread this names, and nothing
// else in the sessions' code asks which thread is open. Today a thread is
// open when slk's thread panel shows it; a thread with no Slack thread
// gets its answer here (the key is the thread's id, never a Slack
// address to open).
func (a *App) openThread() (pinned.Key, bool) {
	if !a.pinnedActive() || !a.threadVisible || a.threadPanel.IsEmpty() {
		return pinned.Key{}, false
	}
	return pinned.Key{Team: a.activeTeamID, Channel: a.threadPanel.ChannelID(), Thread: a.threadPanel.ThreadTS()}, true
}

// buildSessionPanel is the part for the open thread key names: its
// session's transcript, or none.
func (a *App) buildSessionPanel(key sessionPanelFed, now time.Time) gui.SessionPanel {
	if key.ts == "" {
		return gui.SessionPanel{}
	}
	k := pinned.Key{Team: key.team, Channel: key.ch, Thread: key.ts}
	v := gui.SessionPanel{TeamID: key.team, ChannelID: key.ch, ThreadTS: key.ts, CanFollow: a.canFollow(k)}
	if v.CanFollow {
		v.FollowSays = followSays(a.follows.cfg.FirstMessage)
	}
	t := a.followTranscript(k)
	if t == nil {
		return a.sessionPrestart(v) // threadpage_sessionoptions_fork.go
	}
	thread := v
	v = sessionPanelOf(v, t, now)
	canContinue := a.sessionConfigured() && a.follows.canContinue(k) // threadpage_sessionrecord_fork.go
	if v.Stopped != nil {
		v.Stopped.Continue = canContinue
	}
	// A session that comes back takes his message only where slk can
	// resume it; where it cannot, it reads stopped, with why.
	if v.ComesBack && !canContinue {
		v.ComesBack, v.Halted = false, nil
		v.Stopped = &gui.SessionStopped{Why: "Claude Code is not running, and slk cannot start it again here."}
		v.Placeholder = sessionPlaceholder(pinned.StateStopped)
	}
	v = sessionMessageOf(v, canContinue, a.sessionConfigured() && a.inSidebar(k)) // unpinnedthreads_fork.go
	// What Continue, or his message, resumes it with: the page names it
	// back as he presses. A stopped session slk can continue is the
	// thread's session still, as one that comes back is: its row shows
	// that, as it ran, and the new session he may start in its place has
	// a panel of its own, the thread's as before a session.
	shown := a.follows.shownChoice(k) // threadpage_sessionoptions_fork.go
	if canContinue {
		with, notes := a.follows.continueOptions(k)
		v.Continues = with.String()
		switch {
		case v.Halted != nil:
			v.Halted.Notes = notes
		case v.Stopped != nil:
			v.Stopped.Notes, shown = notes, with
			next := a.sessionPrestart(thread)
			v.New = &next
		}
	}
	// A follow's start that waits for Slack's link: nothing continues the
	// stopped session meanwhile, and the new session's panel, where he
	// pressed Follow, stays in the part until the session is drawn, so the
	// page keeps showing it (session.js, asNew).
	if !canContinue && v.Stopped != nil && a.follows.starting[k] && a.sessionConfigured() && a.follows.continuable(k) {
		next := a.sessionPrestart(thread)
		v.New = &next
	}
	v.For = sessionRowFor(v, canContinue)
	v.HostNote = a.follows.hostNote(v.Running || v.ComesBack)                                                                       // threadpage_sessionhost_fork.go
	v.OptionsNote = a.follows.fastWentOff[k]                                                                                        // threadpage_sessionfast_fork.go
	v = sessionOptionsPanel(v, t, shown, a.follows.chrome, a.follows.chromeKnown, a.follows.models, a.follows.defaultChoice().Mode) // threadpage_sessionoptions_fork.go
	return a.follows.bypassToChoose(k, v)                                                                                           // threadpage_sessionbypass_fork.go
}

// sessionMessageOf says on v what his message does while no process
// runs its session (docs/fork.md, "A session starts on his first
// message"), and in the box: it resumes a session slk can continue
// (canContinue), and starts a new one beside a stopped one slk cannot,
// where slk can run a session on the thread (canStart). A session that
// comes back keeps the box's words of a session that waits for him, and
// so does a box whose message starts one: one sentence wherever it does,
// before a session too (sessionPrestart).
func sessionMessageOf(v gui.SessionPanel, canContinue, canStart bool) gui.SessionPanel {
	switch {
	case v.Running || v.Connecting:
	case canContinue:
		v.Message = gui.SessionMessageResumes
		if v.Stopped != nil {
			v.Placeholder = "Write to continue this session"
		}
	case canStart:
		v.Message, v.Placeholder = gui.SessionMessageStarts, sessionPlaceholder(pinned.StateFollowing)
	}
	return v
}

// sessionRowFor names whose options v's row holds, which a choice on it
// names back (gui.SessionOption.For): the session's own, by its start,
// where it runs or slk can run it again, else a new session's.
func sessionRowFor(v gui.SessionPanel, canContinue bool) string {
	if v.Running || v.Connecting || canContinue {
		return v.Began
	}
	return gui.SessionForNew
}

// sessionPanelOf fills v with the transcript t at now.
func sessionPanelOf(v gui.SessionPanel, t *claudesession.Transcript, now time.Time) gui.SessionPanel {
	s := t.Session()
	v.Word = pinned.SessionWord(s, now)
	v.Running = t.State != pinned.StateStopped
	v.Folder = t.Folder
	v.Started = pinned.SessionStarted(s, now)
	v.Began = strconv.FormatInt(t.StartedAt.Unix(), 10)
	items := t.Items
	if len(items) > sessionPanelItems {
		v.Earlier = len(items) - sessionPanelItems
		items = items[v.Earlier:]
	}
	v.Earlier += t.Dropped
	v.Prompts = t.Prompts
	for _, it := range items {
		v.Items = append(v.Items, sessionItemOf(it))
	}
	v = sessionTurnsOf(v, t, len(t.Items)-len(items), now) // threadpage_sessionitems_fork.go
	if ask := t.OpenAsk(); ask != nil {
		v.Ask = &gui.SessionAsk{Request: ask.RequestID, Tool: ask.Tool, Detail: ask.Detail}
	}
	v.Placeholder = sessionPlaceholder(t.State)
	switch {
	case v.Running:
	case t.ComesBack() && t.AwaitsHost:
		// Until the host says whether it runs: what slk kept of it, with
		// nothing to press and nothing slk does not know yet
		// (threadpage_sessionlost_fork.go). The line where slk lost it is
		// drawn once the host said it is gone. The box alone says slk is
		// connecting.
		v.Connecting = true
		v.Placeholder = "Connecting to the claude host…"
		if n := len(v.Items); n > 0 && v.Items[n-1].Kind == gui.SessionItemLost {
			v.Items = v.Items[:n-1]
		}
	case t.Halted():
		v.ComesBack = true
		v.Halted = &gui.SessionHalted{Asked: t.LostQuestion, Why: t.HaltWhy, Work: t.Lost == claudesession.LostWork}
		// No letter: s puts the cursor in this box, where c is a letter.
		v.Placeholder = "Write what it should do, or press Continue"
	case t.Asleep():
		v.ComesBack = true
		v.Placeholder = sessionPlaceholder(pinned.StateFollowing)
	case t.Exit != nil && t.Exit.Gone:
		v.Stopped = &gui.SessionStopped{Why: sessionGone, More: sessionGoneMore, Failed: true}
	default:
		v.Stopped = &gui.SessionStopped{Why: stoppedWhy(t.Exit), Failed: stoppedFailed(t.Exit)}
		if t.Exit != nil {
			v.Stopped.Stderr, v.Stopped.ByReader = t.Exit.Stderr, t.Exit.ByStop
		}
	}
	if v.Stopped != nil && v.Stopped.Failed {
		v.Word = pinned.FailedWord()
	}
	return sessionWorkOf(v, t, now) // threadpage_sessionwork_fork.go
}

// The card of a session Claude Code no longer has (the host refused its
// resume with hostSessionGone, threadpage_sessionrecord_fork.go): what
// that means for him in the bold sentence, the host's reason under it.
const (
	sessionGone     = "Claude Code no longer has this session, so it cannot continue."
	sessionGoneMore = "Its file is gone, perhaps past its 30 days."
)

var sessionItemKind = map[claudesession.ItemKind]gui.SessionItemKind{
	claudesession.ItemPrompt:  gui.SessionItemYou,
	claudesession.ItemText:    gui.SessionItemText,
	claudesession.ItemTool:    gui.SessionItemTool,
	claudesession.ItemTurnEnd: gui.SessionItemTurn,
	claudesession.ItemError:   gui.SessionItemError,
	claudesession.ItemNote:    gui.SessionItemNote,
	claudesession.ItemAnswer:  gui.SessionItemAnswer,
	claudesession.ItemInfo:    gui.SessionItemInfo,
	claudesession.ItemLost:    gui.SessionItemLost,
	claudesession.ItemWorkEnd: gui.SessionItemWork,
}

// stoppedWhy says why a session stopped (stoppedCause) and, when a
// process it started still held its output then, that this one was
// running: the host did not end it, and it may be work the reader wants.
// The sentence is of that moment, since slk is not told when the process
// ends, and it is kept with the session's record as written.
func stoppedWhy(e *claudesession.Exit) string {
	why := stoppedCause(e)
	if e != nil && e.OutputHeld {
		why += " A process it started was still running then."
	}
	return why
}

// followSays is what a follow's first message says before slk has the
// thread's link (gui.SessionPanel.FollowSays): first, [claude_code]'s
// first_message, with an ellipsis where the link comes.
func followSays(first string) string { return strings.ReplaceAll(first, "{link}", "…") }

// stoppedFailed says the session e ended needs the reader's look: it did
// not end by his stop, nor by Claude Code's own exit with code 0. Of a
// session slk restored it knows who ended it and slk's sentence for why.
func stoppedFailed(e *claudesession.Exit) bool {
	switch {
	case e == nil || e.ByStop:
		return false
	case e.Words != "":
		return !strings.HasPrefix(e.Words, exitedClean)
	case e.Code != nil:
		return *e.Code != 0
	}
	return true
}

// sessionFailed says the stopped session of transcript t stopped by
// failing: Claude Code no longer has it, or it ended as stoppedFailed
// says. The panel's card and the thread header's chip read it.
func sessionFailed(t *claudesession.Transcript) bool {
	return t != nil && t.Exit != nil && (t.Exit.Gone || stoppedFailed(t.Exit))
}

// chipWordOf is the word of the thread header's chip for a session whose
// word is w and transcript t: a session that stopped by failing has the
// sign its panel's header has (pinned.FailedWord), and one he ended
// keeps the grey square.
func chipWordOf(w pinned.Word, t *claudesession.Transcript) pinned.Word {
	if w.Kind == pinned.KindStopped && sessionFailed(t) {
		return pinned.FailedWord()
	}
	return w
}

// exitedClean is slk's sentence for a Claude Code that exited with code 0.
const exitedClean = "Claude Code exited."

// stoppedCause says why a session stopped: the reader stopped it, claude
// could not start, exited or was killed, or slk's own reason, which
// slk words as a sentence.
func stoppedCause(e *claudesession.Exit) string {
	switch {
	case e == nil:
		return "Claude Code is not running."
	case e.Words != "": // a session slk restored (threadpage_sessionrecord_fork.go)
		return e.Words
	case e.ByStop:
		return stoppedByReader // threadpage_sessionrecord_fork.go
	case e.Code != nil && *e.Code == 0:
		return exitedClean
	case e.Code != nil:
		return fmt.Sprintf("Claude Code exited with code %d.", *e.Code)
	case e.Signal != nil:
		return fmt.Sprintf("Claude Code was killed by signal %d.", *e.Signal)
	case strings.HasPrefix(e.Reason, "could not start"):
		return "Claude Code " + e.Reason + "."
	case e.Reason != "":
		return e.Reason + "."
	}
	return "Claude Code is not running."
}

// sessionPlaceholder is the box's words in state s. A stopped session's
// are for the box that takes nothing; where his message continues it or
// starts a new one the box says that (buildSessionPanel).
func sessionPlaceholder(s pinned.SessionState) string {
	switch s {
	case pinned.StateWorking:
		return "It is working. Your message waits for its turn."
	case pinned.StateAsks:
		return "Write why to deny it, or press y or n"
	case pinned.StateStopped:
		return "The session stopped"
	}
	return "Tell it what to do on this computer"
}

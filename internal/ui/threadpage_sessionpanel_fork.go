package ui

import (
	"fmt"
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
	v := gui.SessionPanel{TeamID: key.team, ChannelID: key.ch, ThreadTS: key.ts}
	t := a.followTranscript(pinned.Key{Team: key.team, Channel: key.ch, Thread: key.ts})
	if t == nil {
		return a.sessionPrestart(v) // threadpage_sessionoptions_fork.go
	}
	k := pinned.Key{Team: key.team, Channel: key.ch, Thread: key.ts}
	v = sessionPanelOf(v, t, now)
	canContinue := a.followConfigured() && a.follows.canContinue(k) // threadpage_sessionrecord_fork.go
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
	// What Continue, or his message to a session that comes back, resumes
	// it with: the page names it back as he presses.
	if canContinue {
		with, notes := a.follows.continueOptions(k)
		v.Continues = with.String()
		switch {
		case v.Halted != nil:
			v.Halted.Notes = notes
		case v.Stopped != nil:
			v.Stopped.Notes, v.Stopped.ContinueBypass = append(notes, a.follows.chromeNote(k, with)...), with.Mode == claudesession.ModeBypass // threadpage_sessionchrome_fork.go
		}
	}
	v.HostNote = a.follows.hostNote(v.Running || v.ComesBack)                                                          // threadpage_sessionhost_fork.go
	v.OptionsNote = a.follows.fastWentOff[k]                                                                           // threadpage_sessionfast_fork.go
	v = sessionOptionsPanel(v, t, a.follows.shownChoice(k), a.follows.chrome, a.follows.chromeKnown, a.follows.models) // threadpage_sessionoptions_fork.go
	return a.follows.bypassToChoose(k, v)                                                                              // threadpage_sessionbypass_fork.go
}

// sessionPanelOf fills v with the transcript t at now.
func sessionPanelOf(v gui.SessionPanel, t *claudesession.Transcript, now time.Time) gui.SessionPanel {
	s := t.Session()
	v.Word = pinned.SessionWord(s, now)
	v.Running = t.State != pinned.StateStopped
	v.Folder = t.Folder
	v.Started = pinned.SessionStarted(s, now)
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
		v.Placeholder = "Write what it should do, or press c to continue"
	case t.Asleep():
		v.ComesBack = true
		v.Placeholder = sessionPlaceholder(pinned.StateFollowing)
	case t.Exit != nil && t.Exit.Gone:
		v.Stopped = &gui.SessionStopped{Why: sessionGone, More: sessionGoneMore}
	default:
		v.Stopped = &gui.SessionStopped{Why: stoppedWhy(t.Exit)}
		if t.Exit != nil {
			v.Stopped.Stderr = t.Exit.Stderr
		}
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
		return "Claude Code exited."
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

// sessionPlaceholder is the box's words in state s.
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

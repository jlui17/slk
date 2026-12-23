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
	if a.pinnedActive() && a.threadVisible && !a.threadPanel.IsEmpty() {
		key.ch, key.ts = a.threadPanel.ChannelID(), a.threadPanel.ThreadTS()
	}
	key.pins, key.chrome = a.pinnedThreads.gen, a.follows.chrome
	key.starting = a.follows.starting[pinned.Key{Team: key.team, Channel: key.ch, Thread: key.ts}]
	if g.fed && key == g.key {
		return
	}
	g.fed, g.key = true, key
	a.threadPage.store.SetSessionPanel(a.buildSessionPanel(key, now))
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
	if v.Stopped != nil {
		v.Stopped.Continue = a.followConfigured() && a.follows.canContinue(k) // threadpage_sessionrecord_fork.go
		if v.Stopped.Continue {
			var with claudesession.Options
			with, v.Stopped.Notes = a.follows.continueOptions(k)
			v.Continues, v.Stopped.ContinueBypass = with.String(), with.Mode == claudesession.ModeBypass
		}
	}
	v.HostNote = a.follows.hostNote(v.Running)                                                  // threadpage_sessionhost_fork.go
	v.OptionsNote = a.follows.fastWentOff[k]                                                    // threadpage_sessionfast_fork.go
	v = sessionOptionsPanel(v, t, a.follows.shownChoice(k), a.follows.chrome, a.follows.models) // threadpage_sessionoptions_fork.go
	return a.follows.bypassToChoose(k, v)                                                       // threadpage_sessionbypass_fork.go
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
	for _, it := range items {
		v.Items = append(v.Items, sessionItemOf(it))
	}
	if ask := t.OpenAsk(); ask != nil {
		v.Ask = &gui.SessionAsk{Request: ask.RequestID, Tool: ask.Tool, Detail: ask.Detail}
	}
	if !v.Running {
		v.Stopped = &gui.SessionStopped{Why: stoppedWhy(t.Exit)}
		if t.Exit != nil {
			v.Stopped.Stderr = t.Exit.Stderr
		}
	}
	v.Placeholder = sessionPlaceholder(t.State)
	return sessionWorkOf(v, t, now) // threadpage_sessionwork_fork.go
}

var sessionItemKind = map[claudesession.ItemKind]gui.SessionItemKind{
	claudesession.ItemPrompt:  gui.SessionItemYou,
	claudesession.ItemText:    gui.SessionItemText,
	claudesession.ItemTool:    gui.SessionItemTool,
	claudesession.ItemTurnEnd: gui.SessionItemTurn,
	claudesession.ItemError:   gui.SessionItemError,
	claudesession.ItemNote:    gui.SessionItemNote,
	claudesession.ItemAnswer:  gui.SessionItemAnswer,
	claudesession.ItemInfo:    gui.SessionItemTurn,
	claudesession.ItemWorkEnd: gui.SessionItemWork,
}

// stoppedWhy says why a session stopped: the reader stopped it, claude
// could not start, exited or was killed, or slk's own reason, which
// slk words as a sentence.
func stoppedWhy(e *claudesession.Exit) string {
	switch {
	case e == nil:
		return "Claude Code is not running."
	case e.Words != "": // a session slk restored (threadpage_sessionrecord_fork.go)
		return e.Words
	case e.ByStop:
		return "Stopped by you."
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
		return "It is working. What you send now waits for its turn to end."
	case pinned.StateAsks:
		return "Write why to deny it, or press y or n"
	case pinned.StateStopped:
		return "The session stopped"
	}
	return "Tell it what to do on this computer"
}

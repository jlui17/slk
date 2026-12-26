package ui

import (
	"context"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/pinned"
)

// The claude host outlives slk (docs/fork.md, "The claude host outlives
// slk"): slk says hello as it connects, naming what it has of each
// session, and the host's welcome names every session it runs, followed
// by the events slk missed. slk takes up a session it restored from its
// cache, or one another slk started; a session the welcome lacks is lost
// (its process went with the host that ran it) and comes back
// (threadpage_sessionlost_fork.go), and one whose thread is pinned
// nowhere is stopped. A lost connection stops nothing: slk dials again
// every second, and only after 30 s without the host does it show its
// sessions lost; it dials on every 10 s, so a host that comes back has
// its sessions taken up.

// ClaudeWelcomeMsg is the host's welcome as slk connects. The events slk
// missed follow it, then the live ones.
type ClaudeWelcomeMsg struct{ Welcome claudesession.Welcome }

// claudeReconnectMsg is a tick of slk's redial after it lost the host;
// claudeDialedMsg is how one dial went.
type claudeReconnectMsg struct{}
type claudeDialedMsg struct{ err error }

const (
	reconnectEvery = time.Second
	reconnectFor   = 30 * time.Second
	// reconnectSlowly is how often slk dials once it showed its sessions
	// stopped.
	reconnectSlowly = 10 * time.Second
	// hostStopped is why a session slk ran stopped when the host went;
	// stoppedWhy makes it a sentence.
	hostStopped = "The claude host stopped"
)

// hostLink is follows' part of the connection to the host.
type hostLink struct {
	// lostAt is when slk lost the host: zero while connected. gaveUp
	// says slk showed its sessions stopped since, and dials slowly.
	lostAt time.Time
	gaveUp bool
	// hostStale says the host runs older code than its file on disk
	// (its welcome's word): it updates once no session runs.
	hostStale bool
	// dialed says slk connected once, as it read its records.
	dialed bool
	// welcomed is the sessions the host's last welcome named; welcomedOnce
	// says there was one.
	welcomed     []claudesession.HostSession
	welcomedOnce bool
}

// sessionSince is what slk has of each session's events, for the hello.
func (f *follows) sessionSince() map[string]claudesession.Since {
	out := map[string]claudesession.Since{}
	for k, t := range f.byKey {
		if t != nil && t.Run != "" {
			out[sessionKey(k)] = claudesession.Since{Run: t.Run, N: t.Seen}
		}
	}
	return out
}

// connectHost connects to the host, off the update loop, saying what slk
// has; the welcome comes as a ClaudeWelcomeMsg.
func (a *App) connectHost() tea.Cmd {
	host := a.follows.host
	if host == nil {
		return nil
	}
	since := a.follows.sessionSince()
	return func() tea.Msg {
		ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
		defer cancel()
		return claudeDialedMsg{err: host.Connect(ctx, since)}
	}
}

// connectOnce connects as slk first reads its records, so the hello names
// what the cache kept.
func (a *App) connectOnce() tea.Cmd {
	if a.follows.dialed {
		return nil
	}
	a.follows.dialed = true
	return a.connectHost()
}

func redialTick(every time.Duration) tea.Cmd {
	return tea.Tick(every, func(time.Time) tea.Msg { return claudeReconnectMsg{} })
}

// claudeHostLost starts the redial: the host's sessions run on, and the
// panel says slk is reconnecting.
func (a *App) claudeHostLost() tea.Cmd {
	f := &a.follows
	if f.lostAt.IsZero() {
		f.lostAt = a.now()
	}
	a.followChanged()
	return redialTick(reconnectEvery)
}

// claudeReconnect dials again. 30 s after the loss every session slk ran
// shows lost; slk dials on, slowly, and the welcome of a host that comes
// back takes up the sessions it still runs and decides about the rest.
func (a *App) claudeReconnect() tea.Cmd {
	f := &a.follows
	if f.lostAt.IsZero() {
		return nil
	}
	if !f.gaveUp && a.now().Sub(f.lostAt) >= reconnectFor {
		f.gaveUp = true
		return tea.Batch(a.sessionsGone(nil), a.connectHost()) // threadpage_sessionlost_fork.go
	}
	return a.connectHost()
}

// claudeDialed dials again while slk is reconnecting: in a second, or
// once it gave up, in 10.
func (a *App) claudeDialed(m claudeDialedMsg) tea.Cmd {
	f := &a.follows
	if m.err != nil {
		a.hostSilent() // threadpage_sessionlost_fork.go
	}
	switch {
	case m.err == nil || f.lostAt.IsZero():
		return nil
	case f.gaveUp:
		return redialTick(reconnectSlowly)
	}
	return redialTick(reconnectEvery)
}

// sessionWelcomed takes the host's welcome: each session it names is
// taken up, each session slk ran that it does not name is lost, each
// lost session is decided about (it comes back at the reader's message,
// slk continues it by itself, or it waits: afterLosses), and each the
// host runs whose thread is pinned nowhere is stopped.
func (a *App) sessionWelcomed(w claudesession.Welcome) tea.Cmd {
	f := &a.follows
	if !f.welcomedOnce || !f.lostAt.IsZero() {
		f.hostBackAt = a.now() // threadpage_sessionlost_fork.go
	}
	f.lostAt, f.gaveUp, f.hostStale, f.welcomed, f.welcomedOnce = time.Time{}, false, w.Stale, w.Sessions, true
	a.modelsListed(w.Models) // threadpage_sessionmodels_fork.go
	present := map[pinned.Key]bool{}
	cmds := []tea.Cmd{a.askAbout()} // threadpage_sessionoptions_fork.go
	for _, s := range w.Sessions {
		k, ok := keyOfSession(s.Key)
		if !ok {
			continue
		}
		present[k] = true
		cmds = append(cmds, a.sessionJoined(k, s))
		if s.Exit == nil {
			// A thread that is not pinned has its session stopped below
			// (sessionsUnpinned): one stop.
			if _, pinnedHere := a.pinnedThread(k); pinnedHere {
				cmds = append(cmds, a.endAsked(k)) // threadpage_sessionlost_fork.go
			}
			cmds = append(cmds, a.decisionOver(k))
		}
	}
	// In this order: what went is lost, what an asked stop ended is
	// marked, and only then is each lost session decided about.
	cmds = append(cmds, a.sessionsGone(present), a.stoppedOnRequest(w.Stopped), a.afterLosses(present), a.sessionsUnpinned(w.Sessions)) // threadpage_sessionlost_fork.go
	// A session an Undo asked to continue, which the welcome found
	// stopped, is continued now (continueUndone).
	cmds = append(cmds, a.continueAllUndone())
	a.followChanged()
	return tea.Batch(cmds...)
}

// sessionsUnpinned stops each running session of sessions whose thread
// is not pinned and that this cache keeps a record of: an unpin whose
// stop did not reach the host, or whose session slk did not show
// running. A session this cache has no record of is another cache's (a
// slk on another state volume, attached to the same host), which this
// slk's pins say nothing about. The pins and records are read from the
// cache, in order after this slk's own writes, so a thread another slk
// pinned and started just now is pinned. One line in sessionWelcomed.
func (a *App) sessionsUnpinned(sessions []claudesession.HostSession) tea.Cmd {
	svc, store, host := a.pinnedThreads.svc, a.follows.recordStore, a.follows.host
	byTeam := map[string][]claudesession.HostSession{}
	for _, s := range sessions {
		if k, ok := keyOfSession(s.Key); ok && s.Exit == nil {
			byTeam[k.Team] = append(byTeam[k.Team], s)
		}
	}
	if svc == nil || store == nil || host == nil || len(byTeam) == 0 {
		return nil
	}
	return a.pinnedThreads.writes().enqueue(func() tea.Msg {
		for team, running := range byTeam {
			pins, err := svc.Pins(team)
			if err != nil {
				debuglog.General("claude sessions: pins of %s: %v", team, err)
				continue
			}
			recs, err := store.SessionRecords(team)
			if err != nil {
				debuglog.General("claude sessions: records of %s: %v", team, err)
				continue
			}
			pinnedHere, kept := map[pinned.Key]bool{}, map[string]bool{}
			for _, p := range pins {
				pinnedHere[p.Key] = true
			}
			for _, r := range recs {
				kept[r.SessionID] = true
			}
			for _, s := range running {
				k, _ := keyOfSession(s.Key)
				if pinnedHere[k] || !kept[s.SessionID] {
					continue
				}
				ctx, cancel := context.WithTimeout(context.Background(), sessionHostTimeout)
				if err := host.Stop(ctx, sessionKey(k)); err != nil {
					debuglog.General("claude sessions: stop of unpinned %s: %v", sessionKey(k), err)
				}
				cancel()
			}
		}
		return nil
	})
}

// welcomedUntaken says the last welcome named a running session of team
// whose thread is pinned here and that slk shows stopped or not at all:
// one of a workspace slk switched to since, which a new hello takes up.
func (a *App) welcomedUntaken(team string) bool {
	f := &a.follows
	for _, s := range f.welcomed {
		k, ok := keyOfSession(s.Key)
		if !ok || k.Team != team || s.Exit != nil {
			continue
		}
		_, launching := f.launching[k]
		if _, pinnedHere := a.pinnedThread(k); !pinnedHere || launching || f.starting[k] {
			continue
		}
		if t := f.byKey[k]; t == nil || t.State == pinned.StateStopped {
			return true
		}
	}
	return false
}

// sessionsGone loses each session slk runs that the host does not
// (present lacks it): its process went with the host that ran it, and
// nobody ended it (sessionLost, threadpage_sessionlost_fork.go).
func (a *App) sessionsGone(present map[pinned.Key]bool) tea.Cmd {
	f := &a.follows
	var cmds []tea.Cmd
	for k, t := range f.byKey {
		if _, on := f.launching[k]; on || f.starting[k] || present[k] || t.State == pinned.StateStopped {
			continue
		}
		t.LoseNow(a.now())
		cmds = append(cmds, a.sessionLost(k, false))
	}
	if len(cmds) > 0 {
		a.followChanged()
	}
	return tea.Batch(cmds...)
}

// sessionJoined takes up k's session as the host names it, when slk
// does not follow it already: slk's stopped copy of the same session
// (after a restart, or once slk gave the host up), slk's running copy of
// it when the host names a new run (another slk continued it while this
// one was away), or a new transcript for one another slk started; only
// for a thread pinned in the active workspace, and an ended one only as
// slk's copy of it. The record takes the options the welcome names.
// Whether or not slk takes it up, a session it did not hold already
// withdraws the reader's choice of Bypass permissions for the thread,
// which was not made beside it (threadpage_sessionbypass_fork.go), and
// his choice of Chrome for its next new session
// (threadpage_sessionchrome_fork.go).
func (a *App) sessionJoined(k pinned.Key, s claudesession.HostSession) tea.Cmd {
	f := &a.follows
	t, r := f.byKey[k], f.records[k]
	_, launching := f.launching[k]
	ours := t != nil && r.SessionID == s.SessionID
	switch {
	case launching || f.starting[k]:
		return nil
	case t != nil && t.State != pinned.StateStopped && t.Run == s.Run:
		t.Rejoined(s, a.now()) // its own: the replay goes on
		return nil
	case t != nil && s.Exit != nil && t.Run == s.Run && t.Seen >= s.N:
		return nil // it has all of it
	}
	if f.bypassChosen(k) || f.bypassForContinue(k) {
		f.bypassSpent(k) // threadpage_sessionbypass_fork.go
		a.followChanged()
	}
	a.chromeSpent(k) // threadpage_sessionchrome_fork.go
	if k.Team != a.activeTeamID || (s.Exit != nil && !ours) {
		return nil
	}
	if _, pinnedHere := a.pinnedThread(k); !pinnedHere {
		return nil
	}
	now := a.now()
	if !ours {
		t = claudesession.Joined(sessionKey(k), s, now)
		if f.byKey == nil {
			f.byKey = map[pinned.Key]*claudesession.Transcript{}
		}
		f.byKey[k] = t
		setRecord(&f.records, k, claudesession.RecordOf(k.Team, k.Channel, k.Thread, s, now))
	}
	delete(f.restored, k)
	delete(f.undecided, k) // it runs: nothing was lost
	t.Adopted(s, now)
	a.followChanged()
	return tea.Batch(a.sessionTook(k, s.Options), a.keepSession(k)) // threadpage_sessionrecord_fork.go
}

// sessionStartedElsewhere takes up a session another slk started (or
// continued) on k while this one is connected: its started event names
// it.
func (a *App) sessionStartedElsewhere(k pinned.Key, e claudesession.Event) {
	f := &a.follows
	t := f.byKey[k]
	if _, on := f.launching[k]; on || e.Started == nil || (t != nil && t.State != pinned.StateStopped) {
		return
	}
	s := claudesession.HostSession{Key: e.Key, Run: e.Started.Run, SessionID: e.Started.SessionID, Folder: e.Started.Folder,
		Worktree: e.Started.Worktree, Options: e.Started.Options, StartedAt: a.now().Unix()}
	a.sessionJoined(k, s)
}

// hostNote is the panel foot's word on the host: slk is reconnecting to
// it, or it runs older code than its file on disk (and exits once no
// session runs). Before the host's first answer the box says slk is
// connecting, and the foot says nothing more.
func (f *follows) hostNote(running bool) string {
	switch {
	case !f.lostAt.IsZero() && running:
		return "Reconnecting to the claude host…"
	case f.hostStale && running:
		return "The claude host runs older code; it updates once no session runs."
	}
	return ""
}

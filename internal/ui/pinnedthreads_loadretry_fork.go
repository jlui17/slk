package ui

import (
	"errors"
	"fmt"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A first read of the active workspace's pins that fails (the cache
// locked or unreadable) is said and read again: the terminal says it
// once, as a failed write does; the page's sidebar says it on its
// status line until a read works; Pin names it when it refuses; and the
// timer reads again after a wait that doubles with each failure.

const (
	pinnedLoadRetryFirst = 2 * time.Second
	pinnedLoadRetryMost  = time.Minute
)

var errPinnedLoading = errors.New("slk is still reading the pinned threads")

// pinnedLoadRetryMsg is the timer of the next read of team's pins.
type pinnedLoadRetryMsg struct{ team string }

// pinnedLoadFailed takes m, a failed read of the active workspace's pins.
func (a *App) pinnedLoadFailed(m PinnedThreadsLoadedMsg) tea.Cmd {
	p := &a.pinnedThreads
	debuglog.General("pinned threads: load %s: %v", m.Team, m.Err)
	first := p.loadErr == nil
	p.loadErr = m.Err
	p.loadRetry = min(max(2*p.loadRetry, pinnedLoadRetryFirst), pinnedLoadRetryMost)
	team := m.Team
	retry := p.after.Tick(p.loadRetry, func(time.Time) tea.Msg { return pinnedLoadRetryMsg{team: team} })
	if !first {
		return retry
	}
	return tea.Batch(toastWithClear(a, pinnedLoadFailedWords(m.Err), 4*time.Second), retry)
}

// pinnedLoadRetry reads m.team's pins again, unless they loaded since or
// slk switched workspace.
func (a *App) pinnedLoadRetry(m pinnedLoadRetryMsg) tea.Cmd {
	p := &a.pinnedThreads
	if p.loadErr == nil || p.team != "" || m.team != a.activeTeamID {
		return nil
	}
	return a.loadPinnedThreads(m.team)
}

// pinnedNotLoaded is why a move on a thread of the active workspace
// waits: its pins could not be read, or are being read.
func (a *App) pinnedNotLoaded() error {
	if err := a.pinnedThreads.loadErr; err != nil {
		return fmt.Errorf("slk could not read the pinned threads (%v)", err)
	}
	return errPinnedLoading
}

func pinnedLoadFailedWords(err error) string {
	return "slk could not read the pinned threads: " + err.Error()
}

// pinnedInactiveSidebar is what the page's sidebar draws while the
// active workspace's pins are not loaded, and the key it is fed from:
// nothing, or after a failed read the sidebar with no rows and the
// failure on its status line.
func (a *App) pinnedInactiveSidebar() (pinnedFed, gui.PinnedSidebar) {
	p := &a.pinnedThreads
	if p.svc == nil || p.loadErr == nil || a.activeTeamID == "" {
		return pinnedFed{}, gui.PinnedSidebar{}
	}
	now := a.threadPage.now
	key := pinnedFed{team: a.activeTeamID, workspace: a.activeTeamName(), slack: a.slackCount(), failed: p.loadErr.Error()}
	v := pinnedSidebarOf(pinned.Sidebar{}, nil, nil, pinned.Key{}, now, a.pinnedOptions())
	v.Empty = ""
	v.TeamID, v.Workspace, v.SlackCount = key.team, key.workspace, key.slack
	v.Offline = pageSafeText(pinnedLoadFailedWords(p.loadErr)) + ". It keeps trying."
	v.Titles.Thread = pinned.TabTitle(nil, a.pinnedThreadViewName(nil), now)
	return key, v
}

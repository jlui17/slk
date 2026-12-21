package main

import (
	"os"
	"strings"
	"time"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/herdr"
	slackclient "github.com/gammons/slk/internal/slack"
	"github.com/gammons/slk/internal/slackurl"
	"github.com/gammons/slk/internal/ui"
)

// agentUserInfo is agent-thread detection's user lookup. It goes
// straight to the DB: detection needs IsBot, which the in-memory name map
// doesn't carry. A bot message's author ID is core.BotAuthorID
// ("B…/username"), and its users row exists only once bots.info has
// answered for that sender, so an author ID with a username part is a bot
// whatever the cache holds: named by its row, else by the bot_id's row,
// else by the username it was posted under.
func agentUserInfo(db *cache.DB) func(userID string) (string, bool, bool) {
	return func(userID string) (string, bool, bool) {
		if u, err := db.GetUser(userID); err == nil {
			return u.BestName(), u.IsBot, true
		}
		botID := core.AuthorBotID(userID)
		if botID == userID {
			return "", false, false
		}
		if u, err := db.GetUser(botID); err == nil && u.BestName() != "" {
			return u.BestName(), true, true
		}
		_, username, _ := strings.Cut(userID, "/")
		return username, true, true
	}
}

// wireHerdr connects app's agent-thread reporting, the O keybinding's
// tab opener, alt+o's pane opener, w's thread page pane and the pane's
// resume command to the herdr pane slk is running in, when there is one;
// tokens name the workspaces whose threads the resume command links to.
// The returned client is for wiring that must wait for the tea program
// (the focus watcher's Send); the close func releases the pane's sidebar
// entry and resume command, closes the thread page's pane, and must be
// deferred by the caller. Both are nil when herdr is absent or disabled.
// The page's Inbox reads db with or without herdr.
func wireHerdr(app *ui.App, db *cache.DB, cfg config.Herdr, tokens []slackclient.Token) (*herdr.Client, func()) {
	app.SetInboxStore(db)
	hr := herdr.NewClientFromEnv()
	if hr == nil || cfg.Disabled {
		return nil, nil
	}
	paneKey := os.Getenv("HERDR_PANE_ID")
	hr.SetPaneIDCache(herdrPaneCache(paneKey, "pane id", db.GetHerdrPaneID, db.RecordHerdrPaneID))
	hr.SetTabLabelCache(herdrPaneCache(paneKey, "tab label", db.GetHerdrTabLabel, db.RecordHerdrTabLabel))
	report := func(agent, displayName, title string, state ui.AgentState, statusMessage string) {
		hr.Report(agent, displayName, title, string(state), statusMessage)
	}
	app.SetAgentReporter(report, hr.ReportUnread, hr.NameTab, agentUserInfo(db))
	app.SetAgentThreadMarks(db)
	app.SetAgentTabForceNamer(hr.ForceNameTab)
	openCommand := cfg.ResolveOpenCommand()
	if hr.CanOpenTab() {
		app.SetHerdrTabOpener(func(url, label string, focus bool) error {
			return hr.OpenTab(label, openCommand, url, focus)
		})
	}
	// A split needs only slk's own pane id, which every client has.
	app.SetHerdrPaneOpener(func(url, splitPaneID string, focus bool) (string, error) {
		return hr.OpenPane(splitPaneID, openCommand, url, focus)
	})
	browserCommand := cfg.ResolveBrowserCommand()
	app.SetThreadPagePane(ui.ThreadPagePane{
		Open: func(url string, focus bool) (string, error) {
			return hr.OpenPane("", browserCommand, url, focus)
		},
		Reveal: hr.RevealPane,
		Running: func(paneID string) ([]string, error) {
			info, err := hr.PaneProcessInfo(paneID)
			if err != nil {
				return nil, err
			}
			var running []string
			for _, p := range info.Foreground {
				if p.PID != info.ShellPID {
					running = append(running, p.Cmdline)
				}
			}
			return running, nil
		},
		Close: hr.ClosePane,
		Zoom:  hr.ZoomPane,
	})
	domains := map[string]string{}
	for _, t := range tokens {
		domains[t.TeamID] = t.Domain
	}
	launcher := resumeLauncher(openCommand, os.Getenv)
	app.SetPaneResumeReporter(func(teamID, channelID, threadTS, title string) {
		link := slackurl.ThreadPermalink(domains[teamID], channelID, threadTS)
		hr.ReportResume(herdr.ResumeArgv(launcher, link), title)
	})
	// A crash skips this, leaving a stale sidebar entry (and the thread
	// page's pane) until herdr's own pane detection reclaims the pane;
	// only clean exits release.
	return hr, func() {
		app.CloseThreadPagePane()
		hr.Close(time.Second)
	}
}

// herdrPaneCache returns one of the client's per-pane cache hooks
// (pane id, tab label) over the DB row get and put read and write,
// keyed by the launch env's pane id (non-empty whenever the client
// is): what the row remembers is about that id's pane wherever it
// ended up. what names the value in the read-error log line.
func herdrPaneCache(paneKey, what string, get func(paneKey string) (string, bool, error), put func(paneKey, value string) error) (load func() (string, bool), save func(string) error) {
	load = func() (string, bool) {
		v, ok, err := get(paneKey)
		if err != nil {
			// A read error looks identical to a cold cache from the
			// recovery path; the log line is the only way to tell a row
			// existed but could not be read.
			debuglog.Notify("herdr: %s cache read: %v", what, err)
			return "", false
		}
		return v, ok
	}
	save = func(v string) error {
		return put(paneKey, v)
	}
	return load, save
}

// resumeLauncher is the host command that starts this slk again, for the
// resume command herdr runs after a restart. tools/run-docker.sh names
// itself and its role (SLK_HOST_LAUNCHER, SLK_ROLE), so a pane comes back
// on the checkout and role it ran; slk run any other way comes back
// through openCommand, the launcher O uses.
func resumeLauncher(openCommand string, getenv func(string) string) []string {
	if launcher := getenv("SLK_HOST_LAUNCHER"); launcher != "" {
		return []string{"env", "SLK_ROLE=" + getenv("SLK_ROLE"), launcher}
	}
	return strings.Fields(openCommand)
}

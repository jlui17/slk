package main

import (
	"context"
	"slices"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui"
)

// labelTimeout bounds one tab-label request. Nothing blocks on it — the
// deterministic label is already on the tab — so it only exists to reap
// the goroutine when the API hangs.
const labelTimeout = 20 * time.Second

// credentialTimeout bounds the first ant login token fetch at startup,
// which holds up the TUI's start. The host bridge fetches the token as it
// starts, ahead of slk, so it usually has one ready.
const credentialTimeout = 5 * time.Second

// wireAgentTabLabeler installs the model-backed assists — tab labels (at
// thread open and on :retitle) and the working judge, each with its own
// model and effort — when configured (herdr.tab_name_model) and
// credentialed (tablabel.ResolveCredential). Results
// re-enter the program loop as ui messages; a failed label request is
// logged and dropped, leaving the deterministic label standing, and a
// failed judge request is logged and re-enters as a failed verdict. A
// pinned thread's verdict is asked once among the slks on claims' cache.
func wireAgentTabLabeler(app *ui.App, cfg config.Herdr, claims verdictClaims, send func(tea.Msg)) {
	cred, ok := labelCredential(cfg)
	if !ok {
		return
	}
	labeler := tablabel.New(cfg.TabNameModel, cfg.ResolveTabNameEffort(), cred)
	judge := tablabel.New(cfg.ResolveAgentStatusJudgeModel(), cfg.ResolveAgentStatusJudgeEffort(), cred)
	request := func(call func(context.Context) (tea.Msg, error)) {
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), labelTimeout)
			defer cancel()
			msg, err := call(ctx)
			if err != nil {
				debuglog.Notify("tablabel: %v", err)
				return
			}
			send(msg)
		}()
	}
	app.SetAgentTabRelabeler(func(teamID, channelID, threadTS, transcript, fallbackTaskID string, retitleGen uint64, reviewOpen bool) {
		request(func(ctx context.Context) (tea.Msg, error) {
			id, label, err := labeler.Relabel(ctx, transcript, relabelHints(cfg.TabNameHints, reviewOpen))
			return ui.AgentTabRelabelMsg{TeamID: teamID, ChannelID: channelID, ThreadTS: threadTS, TaskID: id, FallbackTaskID: fallbackTaskID, RetitleGen: retitleGen, ReviewOpen: reviewOpen, Label: label}, err
		})
	})
	app.SetPinnedTitler(pinnedTitler(labeler, cfg.TabNameHints, send)) // pinnedtitles_wiring.go
	app.SetAgentWorkingJudge(agentWorkingJudge(judge, claims, send))   // pinnedjudge_wiring.go
}

// labelCredential is the credential the label model's calls use, when
// herdr.tab_name_model is set and a key or the ant login resolves.
func labelCredential(cfg config.Herdr) (tablabel.Credential, bool) {
	if cfg.TabNameModel == "" {
		return tablabel.Credential{}, false
	}
	ctx, cancel := context.WithTimeout(context.Background(), credentialTimeout)
	cred, err := tablabel.ResolveCredential(ctx, cfg, antLoginTokens())
	cancel()
	if err != nil {
		debuglog.Notify("tablabel: tab_name_model set but %v; deterministic labels only", err)
		return tablabel.Credential{}, false
	}
	debuglog.Notify("tablabel: model calls authenticate with %s", cred.Source)
	return cred, true
}

// relabelHints is the user's tab_name_hints, followed by
// tablabel.ReviewOpenHints for a !review-open thread's request. The
// review-open list is a fresh slice: requests run concurrently and must not
// append into the config's backing array.
func relabelHints(userHints []string, reviewOpen bool) []string {
	if !reviewOpen {
		return userHints
	}
	return slices.Concat(userHints, tablabel.ReviewOpenHints)
}

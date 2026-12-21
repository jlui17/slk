package main

import (
	"context"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/cache"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/tablabel"
	"github.com/gammons/slk/internal/ui"
)

// The agent status judge (docs/fork.md, "Pinned threads", "One verdict
// per message"): one request per message of a pinned thread among every
// slk sharing the cache, and the judge installed with or without herdr.

// verdictClaims is the store's claim on a pinned thread's verdict.
type verdictClaims interface {
	ClaimPinnedThreadVerdict(k pinned.Key, key string, now time.Time, stale time.Duration) (cache.PinnedVerdictClaim, error)
	ReleasePinnedThreadVerdict(k pinned.Key, key string) error
}

// verdictJudge is the model the judge asks (tablabel.Client).
type verdictJudge interface {
	Judge(ctx context.Context, message string, earlier []string, author tablabel.Author, usersClaudeCodePost string) (tablabel.Verdict, error)
}

const (
	// verdictClaimStale is the age of a claim whose slk is taken to have
	// quit: twice a request's bound, so a live request never goes stale.
	verdictClaimStale = 2 * labelTimeout
	// verdictPoll is how often a slk that lost the claim reads the store
	// for the verdict.
	verdictPoll = time.Second
)

// agentWorkingJudge asks judge for a verdict through the store's claim
// and answers into the loop, a failure too: only the loop can end the
// request in flight.
func agentWorkingJudge(judge verdictJudge, claims verdictClaims, send func(tea.Msg)) ui.AgentWorkingJudgeFunc {
	return func(teamID, channelID, threadTS, key, message string, earlier []string, author tablabel.Author, usersClaudeCodePost string) {
		go func() {
			k := pinned.Key{Team: teamID, Channel: channelID, Thread: threadTS}
			verdict, err := askVerdictOnce(claims, k, key, verdictPoll, func() (tablabel.Verdict, error) {
				ctx, cancel := context.WithTimeout(context.Background(), labelTimeout)
				defer cancel()
				start := time.Now()
				verdict, err := judge.Judge(ctx, message, earlier, author, usersClaudeCodePost)
				// key is the message ts, the author's side and a hash of the
				// text; the text itself is never logged.
				debuglog.Notify("tablabel: working judge key=%s author=%q text_len=%d earlier=%d users_claude_code_post_len=%d verdict=%s err=%v duration=%s",
					key, author, len(message), len(earlier), len(usersClaudeCodePost), verdict, err, time.Since(start).Round(time.Millisecond))
				return verdict, err
			})
			send(ui.AgentWorkingVerdictMsg{TeamID: teamID, ChannelID: channelID, ThreadTS: threadTS, Key: key, State: ui.AgentState(verdict), Failed: err != nil})
		}()
	}
}

// askVerdictOnce is the verdict on message key of thread k: the store's
// when another slk has it; ask's when this slk wins the claim, or the
// thread is not pinned (the herdr pane's own thread), or the store
// fails. A slk that lost the claim reads the store every poll until the
// verdict lands or the claim is let go or goes stale, then claims again.
// A request that fails lets its claim go.
func askVerdictOnce(claims verdictClaims, k pinned.Key, key string, poll time.Duration, ask func() (tablabel.Verdict, error)) (tablabel.Verdict, error) {
	for {
		c, err := claims.ClaimPinnedThreadVerdict(k, key, time.Now(), verdictClaimStale)
		switch {
		case err != nil:
			debuglog.Notify("tablabel: working judge key=%s: %v; asking", key, err)
			return ask()
		case c.Verdict != "":
			return tablabel.Verdict(c.Verdict), nil
		case c.Claimed:
			verdict, err := ask()
			if err != nil {
				if rerr := claims.ReleasePinnedThreadVerdict(k, key); rerr != nil {
					debuglog.Notify("tablabel: working judge key=%s: %v", key, rerr)
				}
			}
			return verdict, err
		case !c.Pinned:
			return ask()
		}
		time.Sleep(poll)
	}
}

// wirePinnedAssists installs the pinned threads' model assists where slk
// runs with no herdr client, as slk gui does (wireAgentTabLabeler
// installs them in herdr, beside the tab labels): their titles and the
// agent status judge need the label model, not herdr.
func wirePinnedAssists(app *ui.App, cfg config.Herdr, claims verdictClaims, send func(tea.Msg)) {
	if title, judge := pinnedAssistsFor(cfg, claims, send); title != nil {
		app.SetPinnedTitler(title)
		app.SetAgentWorkingJudge(judge)
	}
}

// pinnedAssistsFor is the titler and the judge of the configured label
// model, or nils when there is none (no herdr.tab_name_model, or no key
// and no login).
func pinnedAssistsFor(cfg config.Herdr, claims verdictClaims, send func(tea.Msg)) (ui.PinnedTitleFunc, ui.AgentWorkingJudgeFunc) {
	cred, ok := labelCredential(cfg)
	if !ok {
		return nil, nil
	}
	return pinnedTitler(tablabel.New(cfg.TabNameModel, cfg.ResolveTabNameEffort(), cred), cfg.TabNameHints, send),
		agentWorkingJudge(tablabel.New(cfg.ResolveAgentStatusJudgeModel(), cfg.ResolveAgentStatusJudgeEffort(), cred), claims, send)
}

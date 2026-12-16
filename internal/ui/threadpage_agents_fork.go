package ui

import (
	"cmp"
	"slices"
	"time"

	"github.com/gammons/slk/internal/gui"
)

// agentsFed is what the agents part last fed from.
type agentsFed struct {
	team         string
	agent        inboxAgent
	composingGen uint64
	minute       int64 // a composing thread that went quiet leaves
}

// agentsPart feeds the threads where slk knows an agent and its state,
// which the page marks with a pill under the thread's first message and
// a strip over the open thread: the tracked agent thread in its state
// (working, waits for the reader, finished), and every thread an
// assistant composes in now (working). All of it is in memory.
type agentsPart struct {
	fed bool
	key agentsFed
}

func (g *agentsPart) forget() { g.fed = false }

func (g *agentsPart) feed(a *App) {
	p := &a.threadPage.inbox
	now := a.threadPage.now
	key := agentsFed{team: a.activeTeamID, agent: a.trackedAgent(), composingGen: p.composingGen, minute: now.Unix() / 60}
	if g.fed && key == g.key {
		return
	}
	g.fed, g.key = true, key
	a.threadPage.store.SetAgents(a.pageAgents(key.agent, now))
}

// agentStates is the page's word for each state of the tracked thread.
var agentStates = map[AgentState]string{
	AgentWorking: gui.AgentWorking,
	AgentBlocked: gui.AgentWaits,
	AgentIdle:    gui.AgentFinished,
}

// pageAgents is the threads of the active workspace with an agent slk
// knows the state of.
func (a *App) pageAgents(agent inboxAgent, now time.Time) gui.Agents {
	v := gui.Agents{TeamID: a.activeTeamID}
	for k, c := range a.threadPage.inbox.composingNow(a.activeTeamID, now) {
		if agent.tracked && k.channel == agent.channel && k.thread == agent.thread {
			continue
		}
		v.Threads = append(v.Threads, gui.AgentThread{ChannelID: k.channel, ThreadTS: k.thread, State: gui.AgentWorking, Status: c.status})
	}
	if agent.tracked {
		v.Threads = append(v.Threads, gui.AgentThread{
			ChannelID: agent.channel, ThreadTS: agent.thread, State: agentStates[agent.state], Agent: agent.name,
			Title: agentSnippet(agent.title, a.channelNames[agent.channel]), Status: agent.status,
		})
	}
	slices.SortFunc(v.Threads, func(x, y gui.AgentThread) int {
		return cmp.Or(cmp.Compare(x.ChannelID, y.ChannelID), cmp.Compare(x.ThreadTS, y.ThreadTS))
	})
	return v
}

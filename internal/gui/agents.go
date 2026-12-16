package gui

import (
	"fmt"
	"strings"
)

// Agents is the threads of the workspace slk shows where slk knows an
// agent and its state, for the page to mark (agents.js): a pill on the
// replies line under the thread's first message in the channel, and a
// strip at the top of the thread when it is open. The zero Agents marks
// nothing.
type Agents struct {
	TeamID  string
	Threads []AgentThread
}

// The states the page shows an agent in.
const (
	AgentWorking  = "working"  // it works now
	AgentWaits    = "waits"    // it waits for the reader
	AgentFinished = "finished" // it finished its turn
)

// AgentThread is one thread with an agent.
type AgentThread struct {
	ChannelID, ThreadTS string
	State               string
	// Agent is the agent's name, "" when slk does not know it.
	Agent string
	// Title is what slk calls the thread (its first message, short, in
	// mrkdwn; the page shows it as plain text), Status what the agent
	// says it is doing now ("is thinking…"); each "" when slk has none.
	Title, Status string
}

const partAgents = "agents"

// SetAgents renders v into the agents part and keeps it when it differs
// from the one held.
func (s *Store) SetAgents(v Agents) {
	emptied := s.since()
	s.keep(emptied, s.render(partAgents, "the agents", func() (string, map[string]imageRef) { return renderAgents(v), nil }))
}

// renderAgents is the agents part: data for the page's script, never
// shown as it is.
func renderAgents(v Agents) string {
	if v.TeamID == "" || len(v.Threads) == 0 {
		return ""
	}
	var b strings.Builder
	fmt.Fprintf(&b, `<div class="agents" data-team="%s">`, esc(v.TeamID))
	for _, t := range v.Threads {
		fmt.Fprintf(&b, `<i data-thread="%s" data-state="%s" data-agent="%s" data-title="%s" data-status="%s"></i>`,
			esc(t.ChannelID+"/"+t.ThreadTS), esc(t.State), esc(t.Agent), esc(plainLine(t.Title)), esc(t.Status))
	}
	b.WriteString(`</div>`)
	return b.String()
}

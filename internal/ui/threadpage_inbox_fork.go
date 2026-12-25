package ui

import (
	"cmp"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/activityview"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// The page's Inbox: what waits for the reader in the workspace slk
// shows, drawn from what slk already knows (docs/fork.md, "The Inbox").
// A row waits while a reason on it is open: someone mentioned the
// reader, a direct message came, the agent in a thread waits for them
// or finished. A reason closes when the reader answers it (a later
// message of theirs in the conversation or thread, or their reaction on
// the message that asked), or when they mark the row done by hand; a
// newer ask opens it again. Reading closes nothing.

// InboxStore is what the Inbox reads from slk's cache, and where it
// keeps the rows marked done by hand. *cache.DB implements it.
type InboxStore interface {
	InboxAsks(workspaceID, since string) ([]core.InboxMessage, error)
	InboxWritten(workspaceID, userID, since string) ([]core.InboxMessage, error)
	InboxReacted(userID, since string) ([]core.InboxMessage, error)
	InboxNewest(channelIDs []string) ([]core.InboxMessage, error)
	InboxDone(workspaceID string) ([]core.InboxDone, error)
	MarkInboxDone(workspaceID, channelID, threadTS, askTS string) (replaced *core.InboxDone, err error)
	UnmarkInboxDone(workspaceID, channelID, threadTS, askTS string, replaced *core.InboxDone) error
}

// SetInboxStore installs the cache the Inbox reads. Unset, the Inbox
// shows only what slk holds in memory: unread conversations, the
// Activity feed's mentions and the agents.
func (a *App) SetInboxStore(s InboxStore) { a.threadPage.inbox.store = s }

// inboxWindow is how far back the Inbox looks for an ask: the day
// counted_mentions keeps.
const inboxWindow = 24 * time.Hour

// inboxComposingFor is how long a thread stays in Agents working after
// the last "assistant is composing" event without one that clears it.
const inboxComposingFor = 10 * time.Minute

// pageInbox is the Inbox's state that lives between feeds.
type pageInbox struct {
	store InboxStore
	// msgGen moves with every message of the active workspace and every
	// reaction of the reader's (note): what the cache answers may have
	// changed, so the next feed reads it again. doneGen moves with each
	// row marked done.
	msgGen, doneGen uint64
	// composing is the threads where an assistant said it is composing,
	// from AssistantStatusMsg, which slk otherwise reads only for the
	// tracked agent thread; composingGen moves with it.
	composing    map[inboxThread]inboxComposing
	composingGen uint64
	// finished is the threads whose agent finished with replies the
	// reader had not read, by the newest of those replies: kept until
	// the reader answers or marks it done, since reading it must not
	// close it.
	finished map[inboxThread]string
	// undo is the newest mark made by hand, which its notice's Undo
	// takes back; nil once it is taken back.
	undo *inboxUndo
	// waiting is how many rows wait, for the list's Inbox row; rows is
	// every row fed, by key, for the actions on them.
	waiting int
	rows    map[string]gui.InboxRow
	// feed is the Activity feed's mentions as the page's own read of it
	// brought them (pageInboxFetch), in workspace feedTeam: the read
	// never reaches slk's Activity view. feedGen moves with it. fetching
	// says a read is out, and fetchAgain that the page asked again since.
	feed                 []activityview.PageRow
	feedTeam             string
	feedGen              uint64
	fetching, fetchAgain bool
	// waitingPinned is how many of the rows that wait are pinned
	// threads, which the t3 look leaves out (threadpage_picker_fork.go).
	waitingPinned int
}

// inboxThread names a thread, or with thread "" a conversation, in a
// workspace.
type inboxThread struct{ team, channel, thread string }

type inboxComposing struct {
	status, bot string // what the assistant says it does, and its user ID
	since, seen time.Time
}

// note follows the messages the Inbox keys on. It runs after every
// Update (followThreadPage), before the page starts too, so a thread an
// assistant composes in before the first `w` is known.
func (p *pageInbox) note(a *App, msg tea.Msg) {
	switch m := msg.(type) {
	case NewMessageMsg:
		if m.TeamID == "" || m.TeamID == a.activeTeamID {
			p.msgGen++
		}
	case WSMessageDeletedMsg:
		if m.TeamID == "" || m.TeamID == a.activeTeamID {
			p.msgGen++
		}
	case ReactionAddedMsg:
		if m.UserID == a.currentUserID {
			p.msgGen++
		}
	case ReactionRemovedMsg:
		if m.UserID == a.currentUserID {
			p.msgGen++
		}
	case AssistantStatusMsg:
		p.noteComposing(a, m, time.Now())
	}
}

func (p *pageInbox) noteComposing(a *App, m AssistantStatusMsg, now time.Time) {
	team := cmp.Or(m.TeamID, a.activeTeamID)
	k := inboxThread{team, m.ChannelID, m.ThreadTS}
	c, ok := p.composing[k]
	if m.Status == "" {
		if ok {
			delete(p.composing, k)
			p.composingGen++
		}
		return
	}
	if p.composing == nil {
		p.composing = map[inboxThread]inboxComposing{}
	}
	if !ok {
		c.since = now
	}
	c.status, c.bot, c.seen = m.Status, m.BotUserID, now
	p.composing[k] = c
	p.composingGen++
}

// composingNow is the threads of team an assistant composes in now,
// dropping those that said nothing for inboxComposingFor.
func (p *pageInbox) composingNow(team string, now time.Time) map[inboxThread]inboxComposing {
	out := map[inboxThread]inboxComposing{}
	for k, c := range p.composing {
		if now.Sub(c.seen) > inboxComposingFor {
			delete(p.composing, k)
			continue
		}
		if k.team == team {
			out[k] = c
		}
	}
	return out
}

// inboxAgent is what the Inbox and the agents part know of the tracked
// agent thread: enough to tell when it changed.
type inboxAgent struct {
	tracked                         bool
	channel, thread, name, title    string
	state                           AgentState
	status, lastTS, lastText, newTS string
	lastBy                          string // who wrote lastText
}

// trackedAgent is the tracked agent thread when it is in the active
// workspace.
func (a *App) trackedAgent() inboxAgent {
	g := &a.agentSidebar
	t := g.thread
	if !t.active || t.teamID != a.activeTeamID {
		return inboxAgent{}
	}
	state := g.effectiveState()
	newest := ""
	for ts := range g.unread {
		newest = max(newest, ts)
	}
	ag := inboxAgent{tracked: true, channel: t.channelID, thread: t.threadTS, name: t.agentName, title: t.title,
		state: state, lastTS: g.lastMsg.ts, lastText: g.lastMsg.text, lastBy: g.lastMsg.authorID, newTS: newest}
	if state == AgentWorking {
		ag.status = g.statusText
	}
	return ag
}

// inboxFed is what the Inbox part last fed from. The first six decide
// what the cache is asked again; the rest are in memory.
type inboxFed struct {
	team, self              string
	msgGen, readGen, doneGn uint64
	day                     int
	agent                   inboxAgent
	composingGen            uint64
	activity                int64 // the Activity view's Version: a cursor move there moves it too
	feedGen                 uint64
	hidden                  *core.Suppression // the hidden authors' rules, a new set with each change
	badge                   int
	minute                  int64  // "working for 3 min", and the window's edge
	pinned                  uint64 // the pinned threads' generation: which rows are pinned
}

// inboxRead is the Inbox's last read of the cache and of the read
// state, taken again only when a message, a reaction of the reader's,
// the read state or a done mark moved.
type inboxRead struct {
	asks, written, reacted []core.InboxMessage
	newest                 map[string]core.InboxMessage
	done                   map[inboxThread]core.InboxDone
	state                  map[string]core.ReadState
	items                  map[string]sidebar.ChannelItem
}

// inboxPart feeds the Inbox, while a page reads. A cursor move anywhere
// changes none of its keys but the Activity view's version, and there
// it compares the feed's mentions before it builds: it reads the cache
// only when a key the cache answers for moved.
type inboxPart struct {
	fed      bool
	key      inboxFed
	read     inboxRead
	mentions []activityview.PageRow
}

func (i *inboxPart) forget() { i.fed = false }

func (i *inboxPart) feed(a *App) {
	p := &a.threadPage.inbox
	now := a.threadPage.now
	key := inboxFed{
		team: a.activeTeamID, self: a.currentUserID,
		msgGen: p.msgGen, readGen: a.threadPage.readStateGen, doneGn: p.doneGen, day: a.threadPage.day,
		agent: a.trackedAgent(), composingGen: p.composingGen,
		activity: a.activityView.Version(), feedGen: p.feedGen, hidden: a.suppression.Rules(a.activeTeamID), badge: a.activityBadgeTotals[a.activeTeamID], minute: now.Unix() / 60,
		pinned: a.pinnedThreads.gen,
	}
	if i.fed && key == i.key {
		return
	}
	last := i.key
	if !i.fed || key.team != last.team || key.self != last.self || key.msgGen != last.msgGen ||
		key.readGen != last.readGen || key.doneGn != last.doneGn || key.day != last.day {
		i.read = a.readInbox(now)
	}
	if !i.fed || key.activity != last.activity || key.team != last.team || key.feedGen != last.feedGen {
		mentions := inboxMentions(a.activityView.PageRows())
		if p.feedTeam == key.team {
			mentions = append(mentions, p.feed...)
		}
		if i.fed && key.activity != last.activity && key.team == last.team && slices.Equal(mentions, i.mentions) &&
			sameButActivity(key, last) {
			i.key = key // only a cursor move in slk's Activity view
			return
		}
		i.mentions = mentions
	}
	i.fed, i.key = true, key
	a.threadPage.store.SetInbox(a.buildInbox(i.read, i.mentions, key.agent, now))
}

// sameButActivity says only the Activity view's version moved.
func sameButActivity(k, last inboxFed) bool {
	k.activity = last.activity
	return k == last
}

// inboxMentions is the Activity feed's mentions of the reader.
func inboxMentions(rows []activityview.PageRow) []activityview.PageRow {
	var out []activityview.PageRow
	for _, r := range rows {
		switch r.Item.Type {
		case "at_user", "at_user_group", "at_channel", "at_everyone":
			if r.Item.ChannelID != "" && r.Item.TS != "" {
				out = append(out, r)
			}
		}
	}
	return out
}

// slackSeconds is t as the seconds of a Slack ts, which compares with a
// ts as a string (countedMentionsCutoff's rule).
func slackSeconds(t time.Time) string { return strconv.FormatInt(t.Unix(), 10) }

// readInbox reads what the Inbox needs from the cache and the read
// state: the asks, what the reader wrote and reacted to in the window,
// the rows marked done, and the newest message of each unread
// conversation.
func (a *App) readInbox(now time.Time) inboxRead {
	r := inboxRead{newest: map[string]core.InboxMessage{}, done: map[inboxThread]core.InboxDone{}, items: map[string]sidebar.ChannelItem{}}
	if a.readStateReader != nil {
		r.state = a.readStateReader()
	}
	for _, it := range a.sidebar.Items() {
		r.items[it.ID] = it
	}
	s, team := a.threadPage.inbox.store, a.activeTeamID
	if s == nil || team == "" {
		return r
	}
	since := slackSeconds(now.Add(-inboxWindow))
	note := func(what string, err error) {
		if err != nil {
			debuglog.General("inbox: %s: %v", what, err)
		}
	}
	var err error
	r.asks, err = s.InboxAsks(team, since)
	note("asks", err)
	if a.currentUserID != "" {
		r.written, err = s.InboxWritten(team, a.currentUserID, since)
		note("written", err)
		r.reacted, err = s.InboxReacted(a.currentUserID, since)
		note("reacted", err)
	}
	done, err := s.InboxDone(team)
	note("done", err)
	for _, d := range done {
		r.done[inboxThread{team, d.ChannelID, d.ThreadTS}] = d
	}
	var unread []string
	for id, it := range r.items {
		if st := r.state[id]; it.IsVisiblyUnread(st) || it.MentionBadge(st) > 0 {
			unread = append(unread, id)
		}
	}
	slices.Sort(unread)
	newest, err := s.InboxNewest(unread)
	note("newest", err)
	for _, m := range newest {
		r.newest[m.ChannelID] = m
	}
	return r
}

// inboxAsk is one reason a row waits.
type inboxAsk struct {
	reason      string
	at          inboxThread
	ts          string // the message that asked
	whoID, who  string
	text, title string
	// guessed is an ask whose message slk does not know: ts is the
	// conversation's read mark.
	guessed bool
}

// inboxReasonOrder is the order of Waiting: the strongest reason first.
var inboxReasonOrder = []string{gui.InboxAgentWaits, gui.InboxMention, gui.InboxDM, gui.InboxAgentFinished}

// threadOf is the thread a message is in, "" for one in the
// conversation (a thread's first message included).
func threadOf(m core.InboxMessage) string {
	if m.ThreadTS == m.TS {
		return ""
	}
	return m.ThreadTS
}

// buildInbox sorts what slk knows into the Inbox's four groups.
func (a *App) buildInbox(r inboxRead, mentions []activityview.PageRow, agent inboxAgent, now time.Time) gui.Inbox {
	p := &a.threadPage.inbox
	team := a.activeTeamID
	since := slackSeconds(now.Add(-inboxWindow))
	// hides says the terminal's panes hide what author wrote in channel,
	// so the Inbox leaves it out too: it does not wait, and no row shows
	// its words. The reader's own messages never are.
	rules := a.suppression.Rules(team)
	hides := func(channel, author string) bool { return author != a.currentUserID && rules.Hides(channel, author) }
	lastText := agent.lastText
	if hides(agent.channel, agent.lastBy) {
		lastText = ""
	}

	// What the reader wrote, newest per conversation and per thread.
	wrote := map[inboxThread]string{}
	for _, m := range r.written {
		k := inboxThread{team, m.ChannelID, threadOf(m)}
		wrote[k] = max(wrote[k], m.TS)
	}
	reacted := map[inboxThread]bool{}
	for _, m := range r.reacted {
		reacted[inboxThread{team, m.ChannelID, m.TS}] = true
	}
	// answered says the reader answered ask: wrote after it where it
	// was asked (in the conversation, or in the thread it starts), or
	// reacted to it, or marked its row done since.
	answered := func(ask inboxAsk) bool {
		if wrote[ask.at] > ask.ts || reacted[inboxThread{team, ask.at.channel, ask.ts}] {
			return true
		}
		if ask.at.thread == "" && wrote[inboxThread{team, ask.at.channel, ask.ts}] > ask.ts {
			return true
		}
		d, ok := r.done[ask.at]
		return ok && d.AskTS >= ask.ts
	}

	var asks []inboxAsk
	seen := map[inboxThread]bool{} // asks by message, so the feed and the count do not double one
	inConv := map[string]bool{}    // conversations with an ask of the cache's
	add := func(ask inboxAsk) {
		msg := inboxThread{team, ask.at.channel, ask.ts}
		if seen[msg] {
			return
		}
		seen[msg] = true
		asks = append(asks, ask)
	}
	for _, m := range r.asks {
		it, ok := r.items[m.ChannelID]
		if !ok || it.Type == "app" {
			continue
		}
		reason := gui.InboxMention
		if it.Type == "dm" || it.Type == "group_dm" {
			reason = gui.InboxDM
		}
		inConv[m.ChannelID] = true
		if hides(m.ChannelID, m.UserID) {
			continue
		}
		add(inboxAsk{reason: reason, at: inboxThread{team, m.ChannelID, threadOf(m)}, ts: m.TS, whoID: m.UserID, text: m.Text})
	}
	// The feed's mentions inside the window only, unread or not: the
	// reader's answers are read back for the window, so an older one
	// answered before it would wait again.
	for _, row := range mentions {
		it := row.Item
		if _, ok := r.items[it.ChannelID]; !ok || it.TS < since || hides(it.ChannelID, row.AuthorID) {
			continue
		}
		thread := it.ThreadTS
		if thread == it.TS {
			thread = ""
		}
		add(inboxAsk{reason: gui.InboxMention, at: inboxThread{team, it.ChannelID, thread}, ts: it.TS, whoID: row.AuthorID, text: row.Text})
	}
	// A conversation unread with a mention or a direct message the cache
	// holds no ask for (it came before slk ran): the read state says it
	// waits, and its newest message is the best slk knows of what asked.
	for id, it := range r.items {
		st := r.state[id]
		if inConv[id] || it.Type == "app" || it.MentionBadge(st) == 0 {
			continue
		}
		ask := inboxAsk{reason: gui.InboxMention, at: inboxThread{team, id, ""}, ts: cmp.Or(st.LastReadTS, "0"), guessed: true}
		if it.Type == "dm" || it.Type == "group_dm" {
			ask.reason = gui.InboxDM
			if m, ok := r.newest[id]; ok && m.UserID != a.currentUserID && !hides(id, m.UserID) {
				ask.ts, ask.whoID, ask.text, ask.guessed = m.TS, m.UserID, m.Text, false
			}
		}
		add(ask)
	}
	if agent.tracked {
		at := inboxThread{team, agent.channel, agent.thread}
		switch agent.state {
		case AgentBlocked:
			add(inboxAsk{reason: gui.InboxAgentWaits, at: at, ts: agent.lastTS, who: agent.name, text: lastText, title: agent.title})
		case AgentIdle:
			if agent.newTS != "" && agent.newTS > p.finished[at] {
				if p.finished == nil {
					p.finished = map[inboxThread]string{}
				}
				p.finished[at] = agent.newTS
			}
		}
	}
	for at, ts := range p.finished {
		if at.team != team {
			continue
		}
		ask := inboxAsk{reason: gui.InboxAgentFinished, at: at, ts: ts}
		if agent.tracked && agent.channel == at.channel && agent.thread == at.thread {
			if agent.state != AgentIdle {
				delete(p.finished, at) // it works again, or waits
				continue
			}
			ask.who, ask.text, ask.title = agent.name, lastText, agent.title
		}
		if answered(ask) {
			delete(p.finished, at)
			continue
		}
		add(ask)
	}

	// Waiting: each conversation or thread with an open ask, under its
	// strongest reason, showing that reason's newest ask.
	type waiting struct {
		show inboxAsk
		ask  string // the newest open ask of any reason
	}
	open := map[inboxThread]*waiting{}
	rank := func(reason string) int { return slices.Index(inboxReasonOrder, reason) }
	for _, ask := range asks {
		if answered(ask) {
			continue
		}
		w := open[ask.at]
		if w == nil {
			open[ask.at] = &waiting{show: ask, ask: ask.ts}
			continue
		}
		w.ask = max(w.ask, ask.ts)
		if rank(ask.reason) < rank(w.show.reason) || rank(ask.reason) == rank(w.show.reason) && ask.ts > w.show.ts {
			w.show = ask
		}
	}

	rows := map[string]gui.InboxRow{}
	v := gui.Inbox{TeamID: team, Activity: a.activityBadgeTotals[team]}
	place := func(k inboxThread) (string, string) {
		it, ok := r.items[k.channel]
		if !ok {
			return cmp.Or(a.channelNames[k.channel], k.channel), "channel"
		}
		return it.Name, it.Type
	}
	keep := func(row gui.InboxRow, ask string) gui.InboxRow {
		row.Presence = r.items[row.ChannelID].Presence
		row.Ask = ask
		rows[row.Key()] = row
		return row
	}
	for k, w := range open {
		conv, kind := place(k)
		row := gui.InboxRow{ChannelID: k.channel, ThreadTS: k.thread, MessageTS: w.show.ts, Conv: conv, ConvType: kind,
			Reason: w.show.reason, WhoID: w.show.whoID, Who: w.show.who, Text: w.show.text, When: w.show.ts}
		if w.show.guessed {
			row.MessageTS, row.When = "", "" // slk knows the conversation, not the message
		}
		if w.show.title != "" {
			row.Note = agentSnippet(w.show.title, conv)
		}
		v.Waiting = append(v.Waiting, keep(row, w.ask))
	}
	slices.SortFunc(v.Waiting, func(x, y gui.InboxRow) int {
		return cmp.Or(cmp.Compare(rank(x.Reason), rank(y.Reason)), cmp.Compare(y.When, x.When), cmp.Compare(x.Key(), y.Key()))
	})

	// Agents working: the tracked thread while it works, and every
	// thread an assistant composes in.
	working := map[inboxThread]gui.InboxRow{}
	for k, c := range p.composingNow(team, now) {
		if open[k] != nil || hides(k.channel, c.bot) {
			continue
		}
		conv, kind := place(k)
		working[k] = gui.InboxRow{ChannelID: k.channel, ThreadTS: k.thread, MessageTS: k.thread, Conv: conv, ConvType: kind,
			Reason: gui.InboxWorking, Note: workingFor(now.Sub(c.since)), WhoID: c.bot, Text: c.status, When: slackSeconds(c.since)}
	}
	if agent.tracked && agent.state == AgentWorking {
		k := inboxThread{team, agent.channel, agent.thread}
		if open[k] == nil {
			conv, kind := place(k)
			row := working[k]
			row.ChannelID, row.ThreadTS, row.MessageTS, row.Conv, row.ConvType, row.Reason = k.channel, k.thread, k.thread, conv, kind, gui.InboxWorking
			row.Who, row.Text = agent.name, cmp.Or(agent.status, row.Text, agentSnippet(agent.title, conv))
			row.When = cmp.Or(row.When, agent.lastTS)
			working[k] = row
		}
	}
	for _, row := range working {
		v.Working = append(v.Working, keep(row, ""))
	}
	slices.SortFunc(v.Working, func(x, y gui.InboxRow) int { return cmp.Or(cmp.Compare(y.When, x.When), cmp.Compare(x.Key(), y.Key())) })

	// New in Slack: every other unread conversation.
	for id, it := range r.items {
		st := r.state[id]
		if _, ok := rows[id+"/"]; ok || !(it.IsVisiblyUnread(st) || it.MentionBadge(st) > 0) {
			continue
		}
		row := gui.InboxRow{ChannelID: id, Conv: it.Name, ConvType: it.Type, Reason: gui.InboxNew, When: st.LatestTS}
		if n := it.MentionBadge(st); n > 0 {
			row.Note = fmt.Sprintf("%d new", n)
		}
		if m, ok := r.newest[id]; ok && !hides(id, m.UserID) {
			row.WhoID, row.Text, row.When = m.UserID, m.Text, max(row.When, m.TS)
		}
		v.New = append(v.New, keep(row, ""))
	}
	slices.SortFunc(v.New, func(x, y gui.InboxRow) int { return cmp.Or(cmp.Compare(y.When, x.When), cmp.Compare(x.Key(), y.Key())) })

	// Earlier today: where the reader wrote, or marked a row done, since
	// midnight, and nothing waits or works now.
	y, mo, d := now.Date()
	midnight := time.Date(y, mo, d, 0, 0, 0, 0, now.Location())
	earlier := map[inboxThread]gui.InboxRow{}
	taken := func(k inboxThread) bool {
		_, ok := rows[k.channel+"/"+k.thread]
		return ok
	}
	for k, ts := range wrote {
		if ts < slackSeconds(midnight) || taken(k) {
			continue
		}
		conv, kind := place(k)
		earlier[k] = gui.InboxRow{ChannelID: k.channel, ThreadTS: k.thread, MessageTS: ts, Conv: conv, ConvType: kind, Reason: gui.InboxReplied, When: ts}
	}
	for k, done := range r.done {
		at := time.Unix(done.DoneAt, 0)
		ts := slackSeconds(at) + ".000000"
		if at.Before(midnight) || taken(k) || earlier[k].When > ts {
			continue
		}
		conv, kind := place(k)
		earlier[k] = gui.InboxRow{ChannelID: k.channel, ThreadTS: k.thread, MessageTS: k.thread, Conv: conv, ConvType: kind, Reason: gui.InboxDone, When: ts}
	}
	for _, row := range earlier {
		v.Earlier = append(v.Earlier, keep(row, ""))
	}
	slices.SortFunc(v.Earlier, func(x, y gui.InboxRow) int { return cmp.Or(cmp.Compare(y.When, x.When), cmp.Compare(x.Key(), y.Key())) })

	a.markPinnedInbox(v.Waiting, v.Working, v.New, v.Earlier) // threadpage_picker_fork.go
	p.rows, p.waiting, p.waitingPinned = rows, len(v.Waiting), pinnedWaiting(v.Waiting)
	v.UserNames, v.ChannelNames, v.UserGroups, v.EmojiCustoms = a.threadPanel.UserNames(), a.threadPanel.ChannelNames(), a.userGroups, a.emojiCustoms
	v.Now, v.Clock24, v.SelfID = now, messages.Clock24(), a.currentUserID
	return v
}

// agentSnippet is the tracked thread's title without the conversation
// it starts with (agentThreadTitle's "#channel " or "name ").
func agentSnippet(title, conv string) string {
	if snippet, ok := strings.CutPrefix(title, "#"+conv+" "); ok {
		return snippet
	}
	return strings.TrimPrefix(title, conv+" ")
}

// workingFor says how long an agent has worked, in whole minutes.
func workingFor(d time.Duration) string {
	if m := int(d.Minutes()); m >= 1 {
		return fmt.Sprintf("%d min", m)
	}
	return "just now"
}

// inboxListView is the Inbox's row at the top of the page's list, with
// the count of rows that wait.
func inboxListView(p *threadPage) gui.ListView {
	return gui.ListView{Name: "inbox", Label: "Inbox", Count: p.inbox.waiting, Waits: true, Pinned: p.inbox.waitingPinned}
}

// pageInboxRow is the row of the Inbox the page names, as last fed.
func (a *App) pageInboxRow(act gui.Action) (gui.InboxRow, string) {
	row, ok := a.threadPage.inbox.rows[act.Args.(*gui.InboxPick).Key]
	if !ok || row.ChannelID != act.ChannelID || row.ThreadTS != act.ThreadTS {
		return gui.InboxRow{}, "That row is no longer in the Inbox, so nothing was done."
	}
	return row, ""
}

// pageInboxOpen is Enter on a row of the Inbox: slk goes to the row's
// message (its thread, for a row that is one) by the path a search
// result's Enter takes, or opens the row's conversation as the list's
// Enter does. Each path refuses while slk is busy in the terminal. slk's
// focus and mode stay where they are.
func (a *App) pageInboxOpen(act gui.Action) (tea.Cmd, pageOutcome) {
	row, why := a.pageInboxRow(act)
	if why != "" {
		return nil, refused(why)
	}
	to := gui.Target{TeamID: a.activeTeamID, ChannelID: row.ChannelID, ThreadTS: row.ThreadTS, MessageTS: cmp.Or(row.MessageTS, row.ThreadTS)}
	if to.MessageTS != "" {
		return a.pageOpenSearchResult(gui.Action{Type: gui.ActionOpenSearchResult, ID: act.ID, Target: to, Args: &gui.OpenSearchResult{Name: row.Conv}})
	}
	if why := a.refuseConversationTarget(to); why != "" {
		return nil, refused(why)
	}
	return a.pageOpenConversation(gui.Action{Type: gui.ActionOpenConversation, ID: act.ID, Target: to, Args: &gui.OpenConversation{}})
}

// pageInboxDone is e on a row of Waiting: slk records the row done with
// the newest ask it holds, so it leaves Waiting until a newer one comes,
// and says so in the sidebar's notice, whose Undo takes the mark back
// (undoInboxDone).
// The page names the ask the row held as it showed it, and slk refuses
// when the row holds another now: a newer ask the reader has not seen
// is never marked done. It moves nothing in the terminal, so it is not
// refused while slk is busy there.
func (a *App) pageInboxDone(act gui.Action) (tea.Cmd, pageOutcome) {
	row, why := a.pageInboxRow(act)
	if why != "" {
		return nil, refused(why)
	}
	p := &a.threadPage.inbox
	if row.Ask == "" {
		return nil, refused("That row does not wait for you, so there is nothing to mark done.")
	}
	if row.Ask != act.Args.(*gui.InboxPick).Ask {
		return nil, refused("That row changed since the page showed it, so nothing was done.")
	}
	if p.store == nil {
		return nil, refused("slk has no cache to keep the mark in, so nothing was done.")
	}
	replaced, err := p.store.MarkInboxDone(a.activeTeamID, row.ChannelID, row.ThreadTS, row.Ask)
	if err != nil {
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: "slk could not keep the mark: " + err.Error()}}
	}
	at := inboxThread{a.activeTeamID, row.ChannelID, row.ThreadTS}
	u := inboxUndo{at: at, ask: row.Ask, replaced: replaced}
	if row.Reason == gui.InboxAgentFinished {
		u.finished = p.finished[at]
		delete(p.finished, at)
	}
	p.doneGen++
	a.pinnedThreads.lastMove++
	u.id = a.pinnedThreads.lastMove
	p.undo = &u
	a.showPinnedNotice(gui.PinnedNotice{ID: u.id, What: "Marked done", Title: inboxNoticeTitle(row), Ring: row.Key(), Undo: true})
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// inboxUndo is a row marked done by hand, as its notice's Undo takes it
// back: the notice's id, the row, the ask the mark recorded, the earlier
// mark of the row it replaced (nil for none), and the agent's finished
// reply the mark closed ("" for none).
type inboxUndo struct {
	id       int
	at       inboxThread
	ask      string
	replaced *core.InboxDone
	finished string
}

// inboxNoticeTitle names row in the notice of its mark: the agent's
// task for an agent's row, as the Inbox draws it (one plain line), and
// the conversation for the rest, as the row's where line names it.
func inboxNoticeTitle(row gui.InboxRow) string {
	if task := row.NoteLine(); (row.Reason == gui.InboxAgentWaits || row.Reason == gui.InboxAgentFinished) && task != "" {
		return task
	}
	if row.ConvType == "channel" || row.ConvType == "private" {
		return "#" + row.Conv
	}
	return row.Conv
}

// undoInboxDone takes back the mark notice id confirms: the mark leaves
// the cache, only while it still records the ask it was made for, the
// earlier mark it replaced is back in its place, and an agent's
// finished reply it closed is open again. ok is false when
// id is not the Inbox's notice.
func (a *App) undoInboxDone(id int) (out pageOutcome, ok bool) {
	p := &a.threadPage.inbox
	u := p.undo
	if u == nil || u.id != id {
		return pageOutcome{}, false
	}
	if u.at.team != a.activeTeamID {
		return refused("slk has switched to another workspace, so nothing was undone."), true
	}
	if err := p.store.UnmarkInboxDone(u.at.team, u.at.channel, u.at.thread, u.ask, u.replaced); err != nil {
		return pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: "slk could not take the mark back: " + err.Error()}}, true
	}
	if u.finished != "" && u.finished > p.finished[u.at] {
		if p.finished == nil {
			p.finished = map[inboxThread]string{}
		}
		p.finished[u.at] = u.finished
	}
	p.undo = nil
	p.doneGen++
	return pageOutcome{Outcome: gui.Outcome{State: gui.Done}}, true
}

// pageInboxFetch has slk read the Activity feed by the calls its
// Activity view's opening makes, for the Inbox's mentions in threads.
// What it reads feeds the Inbox only: slk's Activity view keeps its list
// and the keyboard's place, so a read by the page never moves what the
// next key in the terminal acts on. One read is out at a time; a post
// while it is out has slk read once more when it lands.
func (a *App) pageInboxFetch(gui.Action) (tea.Cmd, pageOutcome) {
	done := pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	p := &a.threadPage.inbox
	if p.fetching {
		p.fetchAgain = true
		return nil, done
	}
	return a.readInboxFeed(), done
}

// pageInboxFeedMsg is the page's read of the Activity feed: its items
// and their messages, ok false when Slack answered neither.
type pageInboxFeedMsg struct {
	team   string
	ok     bool
	items  []core.ActivityItem
	bodies map[string]core.ActivityMessage
}

// readInboxFeed reads the feed and its messages as one command, by the
// calls slk's Activity view makes, with its filter.
func (a *App) readInboxFeed() tea.Cmd {
	a.threadPage.inbox.fetching = true
	activity := a.activity
	team := ids.TeamID(a.activeTeamID)
	unreadOnly := a.activityView.UnreadOnly()
	return func() tea.Msg {
		got := pageInboxFeedMsg{team: string(team)}
		l, ok := activity.Fetch(team, activityFeedPageLimit, unreadOnly).(ActivityListLoadedMsg)
		if !ok {
			return got
		}
		got.ok, got.items = true, l.Items
		if refs := activityRefs(l.Items); len(refs) > 0 {
			if b, ok := activity.Hydrate(team, refs).(ActivityBodiesLoadedMsg); ok {
				got.bodies = b.Bodies
			}
		}
		return got
	}
}

// reducePageInboxFeed keeps the mentions of a read for the Inbox, and
// reads again when the page asked while it was out.
func (a *App) reducePageInboxFeed(m pageInboxFeedMsg) tea.Cmd {
	p := &a.threadPage.inbox
	p.fetching = false
	if m.ok && m.team == a.activeTeamID {
		rows := make([]activityview.PageRow, len(m.items))
		for i, it := range m.items {
			body := m.bodies[core.ActivityMsgKey(it.ChannelID, it.TS)]
			rows[i] = activityview.PageRow{Item: it, AuthorID: cmp.Or(it.AuthorID, body.UserID), Text: body.Text}
		}
		p.feed, p.feedTeam = inboxMentions(rows), m.team
		p.feedGen++
	}
	if !p.fetchAgain {
		return nil
	}
	p.fetchAgain = false
	return a.readInboxFeed()
}

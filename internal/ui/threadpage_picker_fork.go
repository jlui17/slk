package ui

import (
	"context"
	"fmt"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
	"github.com/gammons/slk/internal/ui/messages"
)

// The page's picker (docs/fork.md, "Pinned threads", P1.5): the
// thread-preview part and the actions that preview and pin a thread.
//
// A preview reads only slk's cache, and Slack only when the cache holds
// none of a thread's replies, through the store package's ReadThread,
// which marks nothing read; it never opens the thread in slk's thread
// panel, whose open marks it read. At most one ReadThread of a preview
// is in flight: the one for the thread the page wants when it starts.

// threadPreviewPart feeds the thread-preview part and keeps what the
// preview has read.
type threadPreviewPart struct {
	fed  bool
	key  previewFed
	want pinned.Key // the thread the page asked for last
	// got is the thread th holds, read from the cache, and from Slack
	// when slackRead is got; failed is why nothing could be read.
	got       pinned.Key
	th        CachedThread
	failed    string
	slackRead pinned.Key
	// reading is the thread a ReadThread is in flight for, zero for none.
	reading pinned.Key
	// asked is the cache read in flight for want, so its answer is known
	// for the one asked last.
	asked uint64
	gen   uint64
}

// previewFed is what the part was last fed from: the preview's own
// generation, the pinned threads' (a pin changes its button and word),
// the day ("Today") and the workspace.
type previewFed struct {
	gen, pinned uint64
	day         int
	team        string
}

func (g *threadPreviewPart) forget() { g.fed = false }

func (g *threadPreviewPart) feed(a *App) {
	key := previewFed{gen: g.gen, pinned: a.pinnedThreads.gen, day: a.threadPage.day, team: a.activeTeamID}
	if g.fed && key == g.key {
		return
	}
	g.fed, g.key = true, key
	a.threadPage.store.SetThreadPreview(a.buildThreadPreview(g))
}

// buildThreadPreview is the preview of the thread the page wants, from
// what has been read of it so far.
func (a *App) buildThreadPreview(g *threadPreviewPart) gui.ThreadPreview {
	k := g.want
	if k == (pinned.Key{}) || k.Team != a.activeTeamID {
		return gui.ThreadPreview{}
	}
	v := gui.ThreadPreview{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}
	var kind pinned.ChannelKind
	v.Channel, kind = a.pinnedChannel(k.Channel)
	v.Glyph = map[pinned.ChannelKind]string{pinned.Private: "lock", pinned.Direct: "person"}[kind]
	if v.Glyph == "" {
		v.Glyph = "hash"
	}
	if svc := a.pinnedThreads.svc; svc != nil && !svc.Member(k.Team, k.Channel) {
		v.NotMember = pinNotMember(v.Channel)
	}
	root, replies := a.previewMessages(g)
	switch {
	case g.got != k && g.failed == "":
		v.Loading = true
	case g.got != k:
		v.Failed = g.failed
	case g.reading == k:
		v.Loading = true
	}
	v.Title = a.flattenWith(a.pinnedUserInfo, root.Text)
	v.Replies = max(root.ReplyCount, len(replies))
	v.People = previewPeople(a, root, replies)
	if t, ok := a.pinnedThread(k); ok {
		v.Pinned = true
		v.Word = pinned.WordOf(t, a.threadPage.now)
		if v.Title == "" {
			v.Title = t.Facts.Title
		}
	}
	v.Thread = gui.Thread{
		TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread, Parent: root, Replies: replies,
		UserNames: a.threadPanel.UserNames(), ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups: a.userGroups, EmojiCustoms: a.emojiCustoms,
		Now: time.Now(), Clock24: messages.Clock24(), SelfID: a.currentUserID, Images: a.imageCtx.Policy,
		Statuses: a.pageStatuses(root, replies),
	}
	return v
}

// previewMessages is the root and replies the preview shows of the
// thread it wants: what was read of it, else the root as the focused
// pane or the Inbox has it while the read is on its way.
func (a *App) previewMessages(g *threadPreviewPart) (core.MessageItem, []core.MessageItem) {
	k := g.want
	if g.got == k && g.th.Root.TS != "" {
		replies := make([]core.MessageItem, 0, len(g.th.Replies))
		for _, r := range g.th.Replies {
			if r.TS != g.th.Root.TS && !r.Ephemeral {
				replies = append(replies, r)
			}
		}
		return g.th.Root, replies
	}
	if m, ok := a.shownRoot(k); ok {
		return m, nil
	}
	return core.MessageItem{TS: k.Thread}, nil
}

// previewPeople names who wrote in a thread: "1 person", "3 people",
// and its agent, "2 people and Claude".
func previewPeople(a *App, root core.MessageItem, replies []core.MessageItem) string {
	if root.UserID == "" && len(replies) == 0 {
		return ""
	}
	bot, agent, _ := threadBotWith(a.pinnedUserInfo, root, replies)
	seen := map[string]bool{}
	for _, m := range append([]core.MessageItem{root}, replies...) {
		who := m.UserID
		if who == "" {
			who = m.UserName
		}
		if who != "" && who != bot {
			seen[who] = true
		}
	}
	words := "1 person"
	if len(seen) != 1 {
		words = fmt.Sprintf("%d people", len(seen))
	}
	if agent != "" {
		words += " and " + agent
	}
	return words
}

// pinNotMember is the refusal of a pin in a conversation the user has
// not joined (plan decision 6).
func pinNotMember(channel string) string {
	return "Join #" + channel + " first. slk gets no live news from a channel you have not joined."
}

// pickedKey is the thread an action of the picker names: its target's
// thread, or, for a reply that was also sent to the channel and that
// the focused pane shows, the thread that reply is in.
func (a *App) pickedKey(t gui.Target) pinned.Key {
	k := pinned.Key{Team: t.TeamID, Channel: t.ChannelID, Thread: t.ThreadTS}
	if m, ok := a.paneMessage(k.Channel, k.Thread); ok && m.ThreadTS != "" && m.ThreadTS != m.TS {
		k.Thread = m.ThreadTS
	}
	return k
}

// paneMessage is the message ts of the focused pane, when it shows
// channel.
func (a *App) paneMessage(channel, ts string) (core.MessageItem, bool) {
	if a.messagepane == nil || a.activeChannelID != channel {
		return core.MessageItem{}, false
	}
	for _, m := range a.messagepane.Messages() {
		if m.TS == ts {
			return m, true
		}
	}
	return core.MessageItem{}, false
}

// shownRoot is k's root as slk shows it now: in the focused pane, in
// the thread panel, or as a row of the Inbox (the page's list of
// threads elsewhere).
func (a *App) shownRoot(k pinned.Key) (core.MessageItem, bool) {
	if m, ok := a.paneMessage(k.Channel, k.Thread); ok {
		return m, true
	}
	if a.threadPanel.ChannelID() == k.Channel && a.threadPanel.ThreadTS() == k.Thread && !a.threadPanel.IsEmpty() {
		return a.threadPanel.ParentMsg(), true
	}
	if row, ok := a.threadPage.inbox.rows[k.Channel+"/"+k.Thread]; ok && row.ThreadTS != "" {
		return core.MessageItem{TS: k.Thread, UserID: row.WhoID, Text: row.Text}, true
	}
	return core.MessageItem{}, false
}

// threadPreviewMsg is a preview's read of one thread: from slk's cache,
// or with slack from Slack.
type threadPreviewMsg struct {
	key   pinned.Key
	th    CachedThread
	err   error
	slack bool
	asked uint64
}

// pagePreviewThread is the picker's cursor resting on a thread: slk
// reads it from its cache, off the update loop, and the preview follows
// in the thread-preview part. It is quiet, and moves nothing: no
// keyboard, no cursor, no thread panel, no read mark.
func (a *App) pagePreviewThread(act gui.Action) (tea.Cmd, pageOutcome) {
	g := partOf[*threadPreviewPart](&a.threadPage)
	svc := a.pinnedThreads.svc
	k := a.pickedKey(act.Target)
	if g == nil || k == g.want {
		return nil, pageOutcome{}
	}
	g.want, g.failed = k, ""
	g.gen++
	if svc == nil || k.Thread == "" {
		return nil, pageOutcome{}
	}
	g.asked++
	asked := g.asked
	return func() tea.Msg {
		th, err := svc.CachedThread(k)
		return threadPreviewMsg{key: k, th: th, err: err, asked: asked}
	}, pageOutcome{}
}

// reduceThreadPreview takes a preview's read. A read for a thread the
// page no longer wants is kept for nothing: the preview shows only the
// thread under the cursor now.
func (a *App) reduceThreadPreview(m threadPreviewMsg) tea.Cmd {
	g := partOf[*threadPreviewPart](&a.threadPage)
	if g == nil {
		return nil
	}
	if m.slack {
		g.reading = pinned.Key{}
	}
	if m.key == g.want && (m.slack || m.asked == g.asked) {
		switch {
		case m.err == nil:
			g.got, g.th, g.failed = m.key, m.th, ""
			if m.slack {
				g.slackRead = m.key
			}
		case m.slack && g.got == m.key:
			g.slackRead = m.key // the cache's copy stays; Slack did not answer
		case !m.slack:
			if root, ok := a.shownRoot(m.key); ok {
				g.got, g.th = m.key, CachedThread{Root: root}
			} else {
				g.failed = "slk has nothing of this thread yet."
			}
		}
		g.gen++
	}
	return a.readPreviewFromSlack(g)
}

// readPreviewFromSlack starts the one ReadThread a preview may have in
// flight: for the thread the page wants, once the cache answered for it
// with none of the replies its root counts, and not read from Slack
// already.
func (a *App) readPreviewFromSlack(g *threadPreviewPart) tea.Cmd {
	svc, k := a.pinnedThreads.svc, g.want
	if svc == nil || g.reading != (pinned.Key{}) || g.got != k || g.slackRead == k {
		return nil
	}
	root, replies := a.previewMessages(g)
	if root.ReplyCount <= 0 || len(replies) > 0 {
		return nil
	}
	g.reading = k
	g.gen++
	return func() tea.Msg {
		th, err := svc.ReadThread(context.Background(), k)
		return threadPreviewMsg{key: k, th: th, err: err, slack: true}
	}
}

// refusePin says why slk will not pin k, or "": the active workspace's
// (the action's targets checked that), in a conversation the user has
// joined, and a root slk shows (the focused pane, the thread panel, an
// Inbox row) or holds from its read for the preview or for a command
// from a shell (readForPin). A read whose root is a reply (a link to a
// reply, before the command follows it to its thread) pins nothing.
func (a *App) refusePin(k pinned.Key) string {
	svc := a.pinnedThreads.svc
	if svc == nil || !a.pinnedActive() {
		return "slk cannot pin threads here, so nothing was done."
	}
	if k.Channel == "" || k.Thread == "" {
		return "That is not a thread, so nothing was pinned."
	}
	if !svc.Member(k.Team, k.Channel) {
		name, _ := a.pinnedChannel(k.Channel)
		return pinNotMember(name)
	}
	if _, ok := a.shownRoot(k); ok {
		return ""
	}
	if th, ok := a.readForPin(k); ok && th.Root.TS == k.Thread && (th.Root.ThreadTS == "" || th.Root.ThreadTS == th.Root.TS) { // threadpage_cli_fork.go
		return ""
	}
	// A thread the sidebar lists without a pin is one he opened: its row
	// is what he pins (unpinnedthreads_fork.go).
	if a.unpinnedIndex(k) >= 0 {
		return ""
	}
	return "slk does not show that message, so nothing was pinned."
}

// pagePinThread pins the thread the picker's cursor is on and opens it
// as a pinned row's Enter does (pageOpenPinnedThread). A thread pinned
// already is opened. The notice goes to the sidebar's slot. A request
// with "open": false is the pin that stays, as a tab loaded before
// pin-thread-in-place came sends it: it moves that reader nowhere.
func (a *App) pagePinThread(act gui.Action) (tea.Cmd, pageOutcome) {
	if open := act.Args.(*gui.PinThread).Open; open != nil && !*open {
		return a.pagePinThreadInPlace(act)
	}
	k := a.pickedKey(act.Target)
	if why := a.refusePin(k); why != "" {
		return nil, refused(why)
	}
	opened := gui.Action{Type: gui.ActionOpenPinnedThread, Target: gui.Target{TeamID: k.Team, ChannelID: k.Channel, ThreadTS: k.Thread}}
	if _, ok := a.pinnedThread(k); ok {
		return a.pageOpenPinnedThread(opened)
	}
	if why := a.pageThreadBusy(); why != "" {
		return nil, refused(why)
	}
	cmd, why := a.pinPicked(k)
	if why != "" {
		return nil, refused(why)
	}
	openCmd, out := a.pageOpenPinnedThread(opened)
	return tea.Batch(cmd, openCmd), out
}

// pagePinThreadInPlace pins the thread and moves nothing: slk's place
// stays, so the request holds no key of the reader's. A thread pinned
// already is refused.
func (a *App) pagePinThreadInPlace(act gui.Action) (tea.Cmd, pageOutcome) {
	k := a.pickedKey(act.Target)
	if why := a.refusePin(k); why != "" {
		return nil, refused(why)
	}
	if _, ok := a.pinnedThread(k); ok {
		return nil, refused("That thread is pinned already, so nothing was done.")
	}
	cmd, why := a.pinPicked(k)
	if why != "" {
		return nil, refused(why)
	}
	return cmd, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pinPicked writes the pin of k and shows its notice, or says why the
// store refused it.
func (a *App) pinPicked(k pinned.Key) (tea.Cmd, string) {
	n, cmd, err := a.pinnedMove(pinned.MovePin, k, "")
	if err != nil {
		return nil, pinnedRefusal(err)
	}
	a.seedPinFromPreview(k, &n)
	a.showPinnedNotice(n)
	return cmd, ""
}

// seedPinFromPreview fills a thread just pinned from the read slk made
// for the pin (readForPin), when the screen had nothing of it (an Inbox
// row's thread, a link from a shell), so its row and notice have its
// title at once.
func (a *App) seedPinFromPreview(k pinned.Key, n *gui.PinnedNotice) {
	th, ok := a.readForPin(k)
	e := a.pinnedThreads.entries[k]
	if !ok || e == nil || e.title != "" {
		return
	}
	a.seedPinned(e, th, false)
	a.pinnedThreads.changed()
	t := a.pinnedThreadOf(e)
	n.What, n.Title = pinned.Notice(pinned.MovePin, t, pinned.GroupOf(t, a.now()), a.now())
}

// notePinnedReplies gives each pinned thread among msgs, in channelID,
// its pinned row's word on the replies line under its root.
func (a *App) notePinnedReplies(notes map[string]gui.ThreadNote, channelID string, msgs []core.MessageItem) {
	if !a.pinnedActive() || len(a.pinnedThreads.entries) == 0 {
		return
	}
	now := a.threadPage.now
	for _, m := range msgs {
		if m.ThreadTS != "" && m.ThreadTS != m.TS {
			continue
		}
		t, ok := a.pinnedThread(pinned.Key{Team: a.activeTeamID, Channel: channelID, Thread: m.TS})
		if !ok {
			continue
		}
		n := notes[m.TS]
		n.Pinned, n.Word = true, pinned.WordOf(t, now)
		notes[m.TS] = n
	}
}

// markPinnedInbox marks the Inbox's rows that are pinned threads, which
// the t3 look leaves out (gui.InboxRow.Pinned), and says how many of
// the rows that wait are.
func (a *App) markPinnedInbox(groups ...[]gui.InboxRow) {
	if !a.pinnedActive() || len(a.pinnedThreads.entries) == 0 {
		return
	}
	for _, rows := range groups {
		for i, r := range rows {
			if r.ThreadTS == "" {
				continue
			}
			if _, ok := a.pinnedThreads.entries[pinned.Key{Team: a.activeTeamID, Channel: r.ChannelID, Thread: r.ThreadTS}]; ok {
				rows[i].Pinned = true
			}
		}
	}
}

// pinnedWaiting is how many of the Inbox's rows that wait are pinned
// threads.
func pinnedWaiting(rows []gui.InboxRow) int {
	n := 0
	for _, r := range rows {
		if r.Pinned {
			n++
		}
	}
	return n
}

// slackCount is the sidebar's Slack row's count: the Inbox's rows that
// wait, outside the pinned threads (spec 2.1).
func (a *App) slackCount() int {
	return a.threadPage.inbox.waiting - a.threadPage.inbox.waitingPinned
}

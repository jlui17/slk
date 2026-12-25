package ui

import (
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// refuseChannelTarget says why slk will not act on t, a target with no
// thread, or "" when slk still shows its conversation: slk shows a
// conversation (not Threads, Activity, Drafts, an app's Home or search
// results), it is t's (the focused pane's, with splits), and t's
// message, when it names one, is in it.
func (a *App) refuseChannelTarget(t gui.Target) string {
	switch {
	case a.pageNotice() != "" || t.ChannelID == "" || t.ChannelID != a.activeChannelID:
		return "This conversation is no longer open in slk, so nothing was sent."
	case t.MessageTS != "":
		if _, ok := a.pageMessage(t); !ok {
			return "That message is no longer in the conversation, so nothing was sent."
		}
	}
	return ""
}

// pageNotice is what slk shows in place of a conversation, in a sentence
// for the page's channel column, or "" when it shows one.
func (a *App) pageNotice() string {
	if a.mode == ModeWorkspaceSearch {
		return "slk is showing search results, which this page can't show yet."
	}
	if v := a.shownPageView(); v != nil {
		return "slk is showing " + v.title + "." // the page draws the view over this line (threadpage_views_fork.go)
	}
	return ""
}

// channelWindow is how many of the newest messages slk holds the page
// shows of a conversation at first, and how many more each time the
// reader reaches the top of them (pageOlder). A channel can hold
// thousands of loaded messages; the page renders on slk's update loop,
// so it renders a window of them (docs/fork.md).
const channelWindow = 200

// channelPageFed is what the channel part last fed.
type channelPageFed struct {
	notice    string
	teamID    string
	channelID string
	pane      *messages.Model // the focused pane's: a window change swaps it
	content   int64           // its ContentVersion: a cursor move leaves it
	name      string
	topic     string
	window    int
	threads   int64  // the Threads view's version: its last-reply times and unread marks
	thread    string // the open thread and its newest reply: its last-reply time
	today     int    // yyyymmdd: a day's change moves "Today" and the last-reply times
	pinned    uint64 // the pinned threads' generation: their words on the replies line
	folds     uint64 // the rules of Folded messages: a change of them folds other rows
}

// channelPart feeds the channel column's header and messages: the
// conversation of slk's focused messages pane.
type channelPart struct {
	fed channelPageFed
	// window is how many of the newest messages the page shows, for the
	// conversation in fed.
	window int
}

func (c *channelPart) forget() { c.fed = channelPageFed{} }

func (c *channelPart) feed(a *App) {
	pane := a.messagepane
	fed := channelPageFed{
		notice:    a.pageNotice(),
		teamID:    a.activeTeamID,
		channelID: a.activeChannelID,
		pane:      pane,
		today:     a.threadPage.day,
		folds:     a.threadPage.folds.gen,
	}
	if fed.teamID != c.fed.teamID || fed.channelID != c.fed.channelID || fed.pane != c.fed.pane {
		c.window = channelWindow
	}
	if fed.notice == "" && pane != nil {
		fed.content = pane.ContentVersion()
		fed.name, fed.topic = pane.ChannelName(), pane.ChannelTopic()
		fed.window = c.window
		fed.threads = a.threadsView.Version()
		fed.pinned = a.pinnedThreads.gen
		if a.threadVisible && a.threadPanel.ChannelID() == fed.channelID {
			fed.thread = a.threadPanel.ThreadTS() + "/" + newestReplyTS(a.threadPanel.Replies())
		}
	}
	if fed == c.fed {
		return
	}
	c.fed = fed
	store := a.threadPage.store
	switch {
	case fed.notice != "":
		store.SetChannel(gui.Channel{Notice: fed.notice})
		return
	case pane == nil || fed.channelID == "":
		store.SetChannel(gui.Channel{})
		return
	}
	msgs := pane.Messages()
	window := msgs[max(0, len(msgs)-c.window):]
	// SetChannel renders before it returns, so the pane's messages and
	// the maps are read here, on the UI goroutine, and never after.
	store.SetChannel(gui.Channel{
		TeamID:       fed.teamID,
		ChannelID:    fed.channelID,
		Name:         fed.name,
		Topic:        fed.topic,
		Type:         pane.ChannelType(),
		Messages:     window,
		More:         true, // slk holds older messages, or may load them, as its own scroll up does
		Wide:         c.window > channelWindow,
		NewTS:        pane.NewLineTS(),
		Threads:      a.pageThreadNotes(fed.channelID, window),
		UserNames:    a.threadPanel.UserNames(),
		ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups:   a.userGroups,
		EmojiCustoms: a.emojiCustoms,
		Now:          time.Now(),
		Clock24:      messages.Clock24(),
		SelfID:       a.currentUserID,
		SelfName:     a.userNameFor(a.currentUserID),
		Images:       a.imageCtx.Policy,
		Statuses:     a.pageStatuses(core.MessageItem{}, window), // threadpage_status_fork.go
		Folds:        a.pageFolds(),                              // threadpage_foldrules_fork.go
	})
}

// today is t's local date as yyyymmdd, without allocating.
func today(t time.Time) int {
	y, m, d := t.Date()
	return y*10000 + int(m)*100 + d
}

// newestReplyTS is the ts of the newest of replies, "" for none.
func newestReplyTS(replies []core.MessageItem) string {
	if len(replies) == 0 {
		return ""
	}
	return replies[len(replies)-1].TS
}

// pageThreadNotes is what slk knows of the threads among msgs in
// channelID beyond their reply counts: the Threads view's rows (threads
// the reader takes part in, once that view has loaded) and the thread
// open in slk. slk's messages carry no last-reply time of their own.
func (a *App) pageThreadNotes(channelID string, msgs []core.MessageItem) map[string]gui.ThreadNote {
	notes := map[string]gui.ThreadNote{}
	parents := map[string]bool{}
	for _, m := range msgs {
		if m.ReplyCount > 0 {
			parents[m.TS] = true
		}
	}
	for _, s := range a.threadsView.Summaries() {
		if s.ChannelID == channelID && parents[s.ThreadTS] {
			notes[s.ThreadTS] = gui.ThreadNote{LastReplyTS: s.LastReplyTS, Unread: s.Unread}
		}
	}
	a.notePinnedReplies(notes, channelID, msgs) // threadpage_picker_fork.go
	if ts := a.threadPanel.ThreadTS(); a.threadVisible && a.threadPanel.ChannelID() == channelID && parents[ts] {
		n := notes[ts]
		if last := newestReplyTS(a.threadPanel.Replies()); last > n.LastReplyTS && !strings.HasPrefix(last, "local:") {
			n.LastReplyTS = last
		}
		notes[ts] = n
	}
	return notes
}

// pageOlder is the reader reaching the top of what the page shows of the
// conversation: the page's window takes channelWindow more of the
// messages slk holds, and once it holds them all, slk loads older ones
// by its own scroll-up path (maybeFetchOlderHistory), which the window
// then takes in.
func (a *App) pageOlder(gui.Action) (tea.Cmd, pageOutcome) {
	c := partOf[*channelPart](&a.threadPage)
	if c == nil {
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	held := len(a.messagepane.Messages())
	if c.window < held {
		c.window += channelWindow
		return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
	}
	c.window = held + channelWindow
	return a.maybeFetchOlderHistory(true), pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// pageNewest is the reader back at the newest message after older ones
// came in: the page's window is the newest channelWindow again, so a
// change renders as few as before.
func (a *App) pageNewest(gui.Action) (tea.Cmd, pageOutcome) {
	if c := partOf[*channelPart](&a.threadPage); c != nil {
		c.window = channelWindow
	}
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done}}
}

// channelBoxFed is what the channel box part last fed.
type channelBoxFed struct {
	notice    bool
	teamID    string
	channelID string
	name      string
	chType    string
	disabled  bool         // composeDisabled
	draft     pageDraftFed // slk's box and the page's writes into it
}

// channelBoxPart feeds the channel's message box: the conversation a
// message goes to, what slk's box holds for it, and why it takes no
// message, if it does not.
type channelBoxPart struct{ fed channelBoxFed }

func (b *channelBoxPart) forget() { b.fed = channelBoxFed{} }

func (b *channelBoxPart) feed(a *App) {
	fed := channelBoxFed{notice: a.pageNotice() != "", teamID: a.activeTeamID, channelID: a.activeChannelID}
	if !fed.notice && a.messagepane != nil {
		fed.name, fed.chType = a.messagepane.ChannelName(), a.messagepane.ChannelType()
		fed.disabled = a.composeDisabled
		fed.draft = a.pageDraftFed(&a.compose)
	}
	if fed == b.fed {
		return
	}
	b.fed = fed
	store := a.threadPage.store
	if fed.notice || fed.channelID == "" {
		store.SetChannelBox(gui.ChannelBox{})
		return
	}
	blocked := ""
	if fed.disabled {
		blocked = a.composeBlockedText()
	}
	name := fed.name
	if name == "" {
		name = fed.channelID
	}
	key := core.DraftKey{TeamID: fed.teamID, ChannelID: fed.channelID}
	draft, _ := a.pageDraftText(key)
	store.SetChannelBox(gui.ChannelBox{
		TeamID:        fed.teamID,
		ChannelID:     fed.channelID,
		Name:          name,
		DirectMessage: core.IsDirectMessage(fed.chType),
		Draft:         draft,
		Hold:          a.pageDraftHold(key),
		Acks:          a.threadPage.drafts.acksFor(key),
		Blocked:       blocked,
		Files:         a.pageBoxFiles(&a.compose, key),
	})
}

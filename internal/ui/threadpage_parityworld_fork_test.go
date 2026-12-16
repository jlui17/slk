package ui

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"net/url"
	"reflect"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/mentionpicker"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
	"github.com/gammons/slk/internal/ui/workspace"
	"github.com/gammons/slk/internal/usernames"
)

// This file is the world TestPageDoesWhatTheKeyDoes runs in: one App
// with every service slk calls replaced by a fake that writes one line
// per call into an outside log, the way to act on it through the page's
// HTTP entry, and the snapshot of slk's state the two sides compare.
// Every name and text in it is invented.

// parityOutside is every call slk made outside itself, in order: Slack's
// methods by their API names, and the clipboard, the browser, herdr,
// slk's config and files. Local reads (caches, lookups, frecency
// reads) are not in it. The calls slk makes from a goroutine of their
// own, a conversation's member list and the typing ping, are in async,
// kept from the App's start: their order against the rest, and whether
// a setup's call lands before or after the row starts, is the
// scheduler's, so a row compares the two sides' whole async lists as
// sets once both have settled (settledAsync).
type parityOutside struct {
	mu    sync.Mutex
	lines []string
	async []string
	// fail makes the named call fail with the error's text, as Slack
	// refusing it.
	fail map[string]string
	// hidden is slk's rules for hiding authors, which :suppress writes to
	// config.toml.
	hidden *core.Suppression
}

func (o *parityOutside) note(format string, args ...any) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.lines = append(o.lines, fmt.Sprintf(format, args...))
}

// noteAsync is a call slk makes from a goroutine of its own.
func (o *parityOutside) noteAsync(format string, args ...any) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.async = append(o.async, fmt.Sprintf(format, args...))
}

// calls is the calls o has seen in order since the row began.
func (o *parityOutside) calls() []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	return slices.Clone(o.lines)
}

// asyncCalls is its goroutines' calls since the App was built, sorted.
func (o *parityOutside) asyncCalls() []string {
	o.mu.Lock()
	defer o.mu.Unlock()
	return slices.Sorted(slices.Values(o.async))
}

// forget clears the calls o has seen in order, once a row's setup is
// done.
func (o *parityOutside) forget() {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.lines = nil
}

// settledAsync waits until k's and p's goroutine calls agree and stay
// so for a few polls, or two seconds pass, and gives both.
func settledAsync(k, p *parityOutside) (key, page []string) {
	deadline := time.Now().Add(2 * time.Second)
	same := 0
	for {
		key, page = k.asyncCalls(), p.asyncCalls()
		if slices.Equal(key, page) {
			same++
		} else {
			same = 0
		}
		if same == 3 || time.Now().After(deadline) {
			return key, page
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// failing is the error the named call fails with, or nil.
func (o *parityOutside) failing(call string) error {
	if why, ok := o.fail[call]; ok {
		return errors.New(why)
	}
	return nil
}

// parityWorld is one side of a row: the App, its page's URL, what it did
// outside itself, and the herdr pane the page opened in.
type parityWorld struct {
	app *App
	url string
	out *parityOutside
	t   *testing.T
	// timers is how many timers its commands started, which the drain
	// does not wait for.
	timers int
	seq    int // the page's next action id
	// steps is every Update the world ran, in order (update), and types
	// the type of each action the page posted, by its id.
	steps []parityStep
	types map[string]string
}

// parityStep is one Update the world ran: what it handled, who the
// commit names as its author, and whether slk's place moved in it.
type parityStep struct {
	msg string // the message's type, a held message's own type after "caused "
	// by is who made the step (pageAuthor), and mayMove whether a move
	// of slk's place may go out under that name.
	by      string
	mayMove bool
	moved   bool
	// settled is the ids of the page's actions whose outcome left
	// Pending (or came) in the step, with the state it came to.
	settled []string
}

// noteType notes that the page's action id is of type typ.
func (w *parityWorld) noteType(id, typ string) {
	if w.types == nil {
		w.types = map[string]string{}
	}
	w.types[id] = typ
}

// update runs one Update of slk's and notes it as a step.
func (w *parityWorld) update(m tea.Msg) tea.Cmd {
	p := &w.app.threadPage
	gen := p.placeGen
	was := map[string]gui.OutcomeState{}
	for _, o := range p.outcomes {
		was[o.ID] = o.State
	}
	_, cmd := w.app.Update(m)
	name := fmt.Sprintf("%T", m)
	if c, ok := m.(pageCausedMsg); ok {
		name = fmt.Sprintf("caused %T", c.msg)
	}
	if c, ok := m.(terminalCausedMsg); ok {
		name = fmt.Sprintf("terminal %T", c.msg)
	}
	by, _, mayMove := pageAuthor(m, time.Time{})
	step := parityStep{msg: name, by: by, mayMove: mayMove, moved: p.placeGen != gen}
	for _, o := range p.outcomes {
		if o.State != gui.Pending && was[o.ID] != o.State {
			step.settled = append(step.settled, o.ID+" "+string(o.State))
		}
	}
	w.steps = append(w.steps, step)
	return cmd
}

const (
	parityLaunchLink = "https://acme.slack.com/archives/C2/p1700000000000100"
	parityReplyLink  = "https://acme.slack.com/archives/C2/p1700000000000200"
)

// paritySidebar is the active workspace's conversations: #general (C1,
// shown), #launches (C2, unread, one mention), #random (C3, unread) and
// a direct message with Nadia (D2).
var paritySidebar = []sidebar.ChannelItem{
	{ID: "C1", Name: "general", Type: "channel"},
	{ID: "C2", Name: "launches", Type: "channel"},
	{ID: "C3", Name: "random", Type: "channel"},
	{ID: "D2", Name: "Nadia Reyes", Type: "dm", DMUserID: "U9"},
}

// parityFinder is slk's channel finder: the sidebar's conversations and
// #browse-only (C4), which the user is not in.
var parityFinder = []core.ChannelFinderItem{
	{ID: "C1", Name: "general", Type: "channel", Joined: true, LastVisited: 50},
	{ID: "C2", Name: "launches", Type: "channel", Joined: true, LastVisited: 40},
	{ID: "C3", Name: "random", Type: "channel", Joined: true, LastVisited: 30},
	{ID: "D2", Name: "Nadia Reyes", Type: "dm", DMUserID: "U9", Joined: true, LastVisited: 45},
	{ID: "C4", Name: "browse-only", Type: "channel"},
}

// parityChannel is #general as slk's pane holds it:
//
//   - 1.0, Nadia's, a thread's parent with two replies: a code block, a
//     link to a message in #launches, a link outside Slack, and her
//     :eyes: reaction.
//   - 5.0, the reader's own: a link with its preview, and a code block.
//   - 6.0, Nadia's: two channel mentions, #launches (joined) and
//     #browse-only (not joined).
//   - 7.0, an app's card with two buttons, the second asking first.
func parityChannel() []messages.MessageItem {
	return []messages.MessageItem{
		{TS: "1.0", UserID: "U9", UserName: "Nadia", ReplyCount: 2, Timestamp: "9:00 AM",
			Text:      "totals are off, see ```fmt.Println(total)``` and <" + parityLaunchLink + "|the launch> or <https://example.com/doc|the doc>",
			Reactions: []messages.ReactionItem{{Emoji: "eyes", UserIDs: []string{"U9"}, Count: 1}}},
		{TS: "5.0", UserID: "U1", UserName: "Owen", Timestamp: "9:05 AM", Text: "shipped <https://example.com/post> ```make ship```",
			LegacyAttachments: []blocks.LegacyAttachment{{ID: 1, FromURL: "https://example.com/post", Title: "The post"}}},
		{TS: "6.0", UserID: "U9", UserName: "Nadia", Timestamp: "9:06 AM", Text: "ask in <#C2|launches> or <#C4|browse-only>"},
		{TS: "7.0", UserID: "UBOT", UserName: "Pilot", BotID: "B01", Timestamp: "9:07 AM", Text: "open cards", Blocks: cardRow("*1. fix the receipt total*", "card1")},
	}
}

// parityThread is the thread of 1.0: the reader's own reply 2.0, which
// mentions Priya, and Nadia's 3.0, a link to a message in #launches.
func parityThread() (messages.MessageItem, []messages.MessageItem) {
	return parityChannel()[0], []messages.MessageItem{
		{TS: "2.0", ThreadTS: "1.0", UserID: "U1", UserName: "Owen", Timestamp: "9:01 AM", Text: "looking <@U7>"},
		{TS: "3.0", ThreadTS: "1.0", UserID: "U9", UserName: "Nadia", Timestamp: "9:02 AM", Text: "see <" + parityReplyLink + ">"},
	}
}

// parityHistory is what Slack answers for a conversation's history.
var parityHistory = map[string][]messages.MessageItem{
	"C2": {{TS: "100.0", UserID: "U9", UserName: "Nadia", Text: "launch day"}, {TS: "200.0", UserID: "U9", UserName: "Nadia", Text: "launch went out"}},
	"C3": {{TS: "300.0", UserID: "U7", UserName: "Priya", Text: "lunch?"}},
	"C4": {{TS: "400.0", UserID: "U7", UserName: "Priya", Text: "nothing here yet"}},
	"D2": {{TS: "500.0", UserID: "U9", UserName: "Nadia", Text: "got a minute?"}},
	// D5 is an app's direct message (openHome), hidden behind the app's
	// Home: the app's message with buttons, and the reader's own message
	// with a link preview.
	"D5": {{TS: "599.0", UserID: "UBOT", UserName: "Pilot", BotID: "B01", Text: "open cards", Blocks: cardRow("*3. count the till*", "card3")},
		{TS: "600.0", UserID: "U1", UserName: "Owen", Text: "restock <https://example.com/kiosk>", Blocks: cardRow("*2. restock the kiosk*", "card2"),
			LegacyAttachments: []blocks.LegacyAttachment{{ID: 1, FromURL: "https://example.com/kiosk", Title: "The kiosk"}}}},
}

// parityApp builds one side: the App in workspace T1 (acme.slack.com,
// with a second workspace T2), signed in as Owen (U1), showing #general
// with the thread of 1.0 open beside it, slk's boxes on both, the page
// opened with w and reading, and every outside call recorded in out.
// slk's mode is normal and its focus on the messages pane.
func parityApp(t *testing.T, out *parityOutside) *parityWorld {
	t.Helper()
	w := &parityWorld{out: out, t: t}
	reads := map[string]core.ReadState{"C2": {HasUnread: true, MentionCount: 1}, "C3": {HasUnread: true}}
	app := newTestApp(t, withSize(180, 50), withActiveTeam("T1"), withActiveChannel("C1"),
		withWorkspaces(workspace.WorkspaceItem{ID: "T1", Name: "Acme"}, workspace.WorkspaceItem{ID: "T2", Name: "Birch"}),
		withChannels(paritySidebar...), withMessages(parityChannel()...))
	w.app = app
	fixed := time.Date(2026, 11, 3, 9, 30, 0, 0, time.UTC)
	app.SetNowFunc(func() time.Time { return fixed })
	app.readStateReader = func() map[string]core.ReadState { return reads }
	app.sidebar.SetReadStateReader(func() map[string]core.ReadState { return reads })
	app.sidebar.SetActiveChannelID("C1")
	app.SetCurrentUserID("U1")
	app.workspaceDomains["T1"] = "acme"
	app.userNames = usernames.FromMap(map[string]string{"U1": "Owen", "U9": "Nadia", "U7": "Priya", "UBOT": "Pilot"})
	people := []mentionpicker.User{{ID: "U7", DisplayName: "Priya", Username: "priya"}, {ID: "U9", DisplayName: "Nadia", Username: "nadia"}}
	app.compose.SetUsers(people)
	app.threadCompose.SetUsers(people)
	app.SetChannelFinderItems(slices.Clone(parityFinder))
	pane := installThreadPagePane(t, app)
	showChannel(app, "general", "Receipts and refunds", "channel")
	parent, replies := parityThread()
	app.threadPanel.SetThread(parent, replies, "C1", "1.0")
	app.threadVisible = true
	app.threadCompose.SetDraftContext("T1", "C1", "1.0")
	w.install()
	app.focusedPanel = PanelMessages
	app.View()
	_, cmd := app.Update(keyPress('W'))
	w.drain(cmd)
	w.url = pane.opens[0].url
	readThreadPage(t, app, w.url)
	return w
}

// install puts the recording fakes in every service slk calls.
func (w *parityWorld) install() {
	a, o := w.app, w.out
	a.SetThreadService(parityThreads{o})
	a.SetMessageService(parityMessages{o})
	a.SetReactionService(parityReactions{o})
	a.SetChannelService(parityChannels{o})
	a.SetInteractionService(parityInteractions{o})
	a.SetCommandService(parityCommands{o})
	a.SetDraftService(parityDrafts{o})
	a.SetActivityService(parityActivity{o})
	a.SetSearchService(paritySearch{o})
	a.SetFileService(parityFiles{o})
	a.SetDesktopService(parityDesktop{o})
	a.SetPresenceService(parityPresence{o})
	a.SetWorkspaceService(parityWorkspaces{o})
	o.hidden = core.NewSuppression(nil)
	a.SetSuppressionService(core.NewSuppressionService(
		func(team string) *core.Suppression {
			if team != "T1" {
				return nil
			}
			return o.hidden
		},
		func(team string, r core.SuppressRule) error {
			o.note("config hide %s author=%s in=%q note=%q", team, r.AuthorID, r.ChannelID, r.Note)
			if err := o.failing("config"); err != nil {
				return err
			}
			o.hidden = o.hidden.With(r)
			return nil
		},
		func(team string, r core.SuppressRule) error {
			o.note("config unhide %s author=%s in=%q", team, r.AuthorID, r.ChannelID)
			if err := o.failing("config unhide"); err != nil {
				return err
			}
			o.hidden = o.hidden.Without(r)
			return nil
		},
	))
	a.SetReloader(func() { o.note("reload connections") })
	a.SetClipboardWriter(func(text string) tea.Cmd {
		return func() tea.Msg {
			o.note("clipboard %q", text)
			return nil
		}
	})
	a.browserOpener = func(u string) tea.Cmd {
		o.note("browser %s", u)
		return nil
	}
	a.SetHerdrTabOpener(func(u, label string, focus bool) error {
		o.note("herdr tab %s %q focus=%v", u, label, focus)
		return o.failing("herdr")
	})
	a.SetHerdrPaneOpener(func(u, split string, focus bool) (string, error) {
		o.note("herdr pane %s %s focus=%v", u, split, focus)
		return "w1:p2", o.failing("herdr")
	})
}

// The fakes. Each writes its call as one line and answers as Slack's
// adapter does, or with the failure out.fail names for it.

type parityThreads struct{ o *parityOutside }

func (f parityThreads) Fetch(ch ids.ChannelID, ts ids.ThreadTS) core.Msg {
	f.o.note("conversations.replies %s %s", ch, ts)
	if ch == "C1" && ts == "1.0" {
		_, replies := parityThread()
		return ThreadRepliesLoadedMsg{ThreadTS: string(ts), Replies: replies}
	}
	return ThreadRepliesLoadedMsg{ThreadTS: string(ts)}
}
func (f parityThreads) CacheRead(ids.ChannelID, ids.ThreadTS) []core.MessageItem { return nil }
func (f parityThreads) Mark(ch ids.ChannelID, thread ids.ThreadTS, ts ids.MessageTS) core.Cmd {
	f.o.note("subscriptions.thread.mark %s %s %s", ch, thread, ts)
	return func() core.Msg {
		return ThreadMarkedLocalMsg{ChannelID: string(ch), ThreadTS: string(thread), TS: string(ts)}
	}
}
func (f parityThreads) SendReply(ch ids.ChannelID, ts ids.ThreadTS, text string, broadcast bool) core.Msg {
	f.o.note("chat.postMessage %s thread=%s broadcast=%v %q", ch, ts, broadcast, text)
	if err := f.o.failing("chat.postMessage"); err != nil {
		return ThreadReplySendFailedMsg{ChannelID: string(ch), ThreadTS: string(ts), Reason: err.Error(), Broadcast: broadcast}
	}
	return ThreadReplySentMsg{ChannelID: string(ch), ThreadTS: string(ts), Broadcast: broadcast,
		Message: messages.MessageItem{TS: "50.0", ThreadTS: string(ts), UserID: "U1", UserName: "Owen", Text: text}}
}
func (f parityThreads) ListFetch(team ids.TeamID, cursor string) core.Msg {
	f.o.note("subscriptions.thread.getView %s %q", team, cursor)
	if cursor == "c2" { // the second page, after a first that named it
		return ThreadsListLoadedMsg{TeamID: string(team), Cursor: cursor, Summaries: []core.ThreadSummary{
			{ChannelID: "C2", ChannelName: "launches", ChannelType: "channel", ThreadTS: "200.0", ParentTS: "200.0", ParentText: "launch went out", ParentUserID: "U9", ReplyCount: 1, LastReplyTS: "201.0", LastReplyBy: "U7"},
		}}
	}
	return ThreadsListLoadedMsg{TeamID: string(team), Cursor: cursor, Summaries: []core.ThreadSummary{
		{ChannelID: "C1", ChannelName: "general", ChannelType: "channel", ThreadTS: "1.0", ParentTS: "1.0", ParentText: "totals are off", ParentUserID: "U9", ReplyCount: 2, LastReplyTS: "3.0", LastReplyBy: "U9"},
	}}
}
func (f parityThreads) ThreadLastRead(ids.ChannelID, ids.ThreadTS) string { return "" }

type parityMessages struct{ o *parityOutside }

func (f parityMessages) Send(ch ids.ChannelID, text string) core.Msg {
	f.o.note("chat.postMessage %s %q", ch, text)
	if err := f.o.failing("chat.postMessage"); err != nil {
		return MessageSendFailedMsg{ChannelID: string(ch), Reason: err.Error()}
	}
	return MessageSentMsg{ChannelID: string(ch), Message: messages.MessageItem{TS: "60.0", UserID: "U1", UserName: "Owen", Text: text}}
}
func (f parityMessages) Forward(_ context.Context, team string, ch ids.ChannelID, ts ids.MessageTS, thread ids.ThreadTS, dest ids.ChannelID) (core.ForwardResult, error) {
	f.o.note("chat.shareMessage %s %s %s thread=%s to=%s", team, ch, ts, thread, dest)
	if err := f.o.failing("chat.shareMessage"); err != nil {
		return core.ForwardResult{}, err
	}
	return core.ForwardResult{TS: "70.0", Text: parityLaunchLink}, nil
}
func (f parityMessages) Edit(ch ids.ChannelID, ts ids.MessageTS, text string) core.Msg {
	f.o.note("chat.update %s %s %q", ch, ts, text)
	return MessageEditedMsg{ChannelID: string(ch), TS: string(ts), Err: f.o.failing("chat.update")}
}
func (f parityMessages) Delete(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
	f.o.note("chat.delete %s %s", ch, ts)
	return MessageDeletedMsg{ChannelID: string(ch), TS: string(ts), Err: f.o.failing("chat.delete")}
}
func (f parityMessages) RemoveAttachment(team string, ch ids.ChannelID, ts ids.MessageTS, id int) core.Msg {
	f.o.note("chat.deleteAttachment %s %s %s %d", team, ch, ts, id)
	var err error
	if why := f.o.failing("chat.deleteAttachment"); why != nil {
		err = &core.AttachmentRefusedError{Reason: why.Error()}
	}
	return AttachmentRemovedMsg{ChannelID: string(ch), TS: string(ts), Err: err}
}
func (f parityMessages) MarkUnread(ch ids.ChannelID, thread ids.ThreadTS, boundary ids.MessageTS, n int) core.Msg {
	f.o.note("mark unread %s thread=%s boundary=%s count=%d", ch, thread, boundary, n)
	return MessageMarkedUnreadMsg{ChannelID: string(ch), ThreadTS: string(thread), BoundaryTS: string(boundary), UnreadCount: n, Err: f.o.failing("mark unread")}
}
func (f parityMessages) Permalink(_ context.Context, ch ids.ChannelID, ts ids.MessageTS, thread ids.ThreadTS) (string, error) {
	f.o.note("chat.getPermalink %s %s thread=%s", ch, ts, thread)
	if err := f.o.failing("chat.getPermalink"); err != nil {
		return "", err
	}
	return "https://acme.slack.com/archives/" + string(ch) + "/p" + strings.ReplaceAll(string(ts), ".", ""), nil
}
func (f parityMessages) Preview(context.Context, ids.ChannelID, ids.MessageTS, ids.ThreadTS) (string, string, error) {
	return "", "", nil
}

type parityReactions struct{ o *parityOutside }

func (f parityReactions) Add(ch ids.ChannelID, ts ids.MessageTS, emoji string) error {
	f.o.note("reactions.add %s %s %s", ch, ts, emoji)
	return f.o.failing("reactions.add")
}
func (f parityReactions) Remove(ch ids.ChannelID, ts ids.MessageTS, emoji string) error {
	f.o.note("reactions.remove %s %s %s", ch, ts, emoji)
	return f.o.failing("reactions.remove")
}
func (f parityReactions) LoadFrecent(int) []core.EmojiEntry { return nil }
func (f parityReactions) RecordFrecent(emoji string)        { f.o.note("emoji history %s", emoji) }

type parityChannels struct{ o *parityOutside }

func (f parityChannels) Fetch(ch ids.ChannelID, _ string) core.Msg {
	f.o.note("conversations.history %s", ch)
	return MessagesLoadedMsg{ChannelID: string(ch), Messages: slices.Clone(parityHistory[string(ch)])}
}
func (f parityChannels) FetchOlder(ch ids.ChannelID, oldest ids.MessageTS) core.Msg {
	f.o.note("conversations.history %s older than %s", ch, oldest)
	var older []messages.MessageItem
	for _, m := range parityOlder[string(ch)] {
		if m.TS < string(oldest) {
			older = append(older, m)
		}
	}
	return OlderMessagesLoadedMsg{ChannelID: string(ch), AnchorTS: string(oldest), Messages: older}
}

// parityOlder is what Slack holds before a conversation's first page.
var parityOlder = map[string][]messages.MessageItem{
	"C1": {{TS: "0.5", UserID: "U9", UserName: "Nadia", Text: "the totals came in"}, {TS: "0.7", UserID: "U7", UserName: "Priya", Text: "counting them now"}},
}

// parityLinked is the older messages the parity world's links and its
// Activity mention name (parityLaunchLink, parityReplyLink, viewActivity's
// a1): not in a conversation's first page, found by a window around them.
var parityLinked = map[string][]messages.MessageItem{
	"C2": {{TS: "10.0", UserID: "U1", UserName: "Owen", Text: "<@U1> the launch"}, {TS: "1700000000.000100", UserID: "U9", UserName: "Nadia", Text: "launch checklist"}, {TS: "1700000000.000200", UserID: "U9", UserName: "Nadia", Text: "launch retro"}},
}

// FetchAround answers as Slack does, with the conversation's window,
// holding the message when it exists (parityLinked), so a link's
// navigation ends, found or not, as it does against Slack: a request
// that waits for its navigation's end then settles (settleNavLanded).
// With "conversations.history around" failing, the message is gone: the
// window comes without it.
func (f parityChannels) FetchAround(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
	f.o.note("conversations.history %s around %s", ch, ts)
	window := slices.Clone(parityHistory[string(ch)])
	for _, m := range parityLinked[string(ch)] {
		if m.TS == string(ts) && f.o.failing("conversations.history around") == nil {
			window = append(window, m)
		}
	}
	slices.SortFunc(window, func(x, y messages.MessageItem) int {
		a, _ := strconv.ParseFloat(x.TS, 64)
		b, _ := strconv.ParseFloat(y.TS, 64)
		return cmp.Compare(a, b)
	})
	return MessagesAroundLoadedMsg{ChannelID: string(ch), TargetTS: string(ts), Messages: window}
}
func (f parityChannels) ReadCache(ids.ChannelID) []core.MessageItem { return nil }
func (f parityChannels) ReadCacheRange(ids.ChannelID, ids.MessageTS, ids.MessageTS) []core.MessageItem {
	return nil
}
func (f parityChannels) SyncedAt(ids.ChannelID) int64 { return 0 }
func (f parityChannels) MarkRead(ch ids.ChannelID, ts ids.MessageTS) core.Msg {
	f.o.note("conversations.mark %s %s", ch, ts)
	return nil
}
func (f parityChannels) Lookup(ch ids.ChannelID) (string, string, bool) {
	for _, it := range parityFinder {
		if it.ID == string(ch) {
			return it.Name, it.Type, true
		}
	}
	return "", "", false
}
func (f parityChannels) Join(ch ids.ChannelID, name string) core.Msg {
	f.o.note("conversations.join %s", ch)
	if err := f.o.failing("conversations.join"); err != nil {
		return ChannelJoinFailedMsg{ID: string(ch), Name: name, Err: err}
	}
	return ChannelJoinedMsg{ID: string(ch), Name: name}
}
func (f parityChannels) RecordVisit(ch ids.ChannelID) { f.o.note("visit %s", ch) }
func (f parityChannels) MembershipFetch(ch ids.ChannelID) {
	f.o.noteAsync("conversations.members %s", ch)
}

// OpenConversation answers as Slack does: Nadia's direct message is D2,
// already open; anyone else is no one Slack knows. With
// "conversations.open" failing, Slack never answers.
func (f parityChannels) OpenConversation(users []string, id uint64) core.Cmd {
	f.o.note("conversations.open %v", users)
	if f.o.failing("conversations.open") != nil {
		return nil
	}
	return func() core.Msg {
		if slices.Equal(users, []string{"U9"}) {
			return NewMessageOpenedMsg{ChannelID: "D2", AlreadyOpen: true, UserIDs: users, RequestID: id}
		}
		return NewMessageFailedMsg{RequestID: id, Err: errors.New("user_not_found")}
	}
}
func (f parityChannels) SearchRemote(q string) []core.ChannelFinderItem {
	f.o.note("search channels %q", q)
	return nil
}
func (f parityChannels) MessagingCapability(ch ids.ChannelID) core.Cmd {
	f.o.note("messaging capability %s", ch)
	return nil
}
func (f parityChannels) SetStarred(team ids.TeamID, ch ids.ChannelID, starred bool) core.Cmd {
	f.o.note("stars %s %s starred=%v", team, ch, starred)
	err := f.o.failing("stars")
	return func() core.Msg {
		return ChannelStarSetMsg{TeamID: string(team), ChannelID: string(ch), Starred: starred, Err: err}
	}
}

type parityInteractions struct{ o *parityOutside }

func (f parityInteractions) PressAttachmentAction(ch ids.ChannelID, ts ids.MessageTS, att int, cb, svc string, act blocks.LegacyAction, eph bool) error {
	act.Confirm = nil
	f.o.note("chat.attachmentAction %s %s att=%d callback=%s service=%s ephemeral=%v %+v", ch, ts, att, cb, svc, eph, act)
	return f.o.failing("press")
}
func (f parityInteractions) PressBlockAction(team string, ch ids.ChannelID, ts ids.MessageTS, svc, block string, act blocks.ActionElement) error {
	act.Confirm = nil
	f.o.note("blocks.actions %s %s %s service=%s block=%s action=%s value=%s", team, ch, ts, svc, block, act.ActionID, act.Value)
	return f.o.failing("press")
}

type parityCommands struct{ o *parityOutside }

func (f parityCommands) Run(team string, ch ids.ChannelID, thread ids.ThreadTS, command, args string) error {
	f.o.note("chat.command %s %s thread=%s %s %q", team, ch, thread, command, args)
	return f.o.failing("chat.command")
}
func (f parityCommands) List() []core.SlashCommand {
	return []core.SlashCommand{{Name: "/deploy"}}
}

type parityDrafts struct{ o *parityOutside }

func (f parityDrafts) Load(team string) ([]core.Draft, error) {
	f.o.note("drafts.list %s", team)
	if team != "T1" {
		return nil, nil
	}
	return listDrafts(), nil
}
func (f parityDrafts) Save(key core.DraftKey, text string, _ time.Time, _ func() bool) (core.DraftSaveResult, error) {
	f.o.note("drafts.save %s/%s/%s %q", key.TeamID, key.ChannelID, key.ThreadTS, text)
	return core.DraftSaveResult{Draft: core.Draft{ID: "Dr9", Key: key, Text: text}}, nil
}
func (f parityDrafts) Discard(key core.DraftKey) error {
	f.o.note("drafts.delete %s/%s/%s", key.TeamID, key.ChannelID, key.ThreadTS)
	return nil
}
func (f parityDrafts) Delete(team, id string) error {
	f.o.note("drafts.delete %s %s", team, id)
	return f.o.failing("drafts.delete")
}

type parityActivity struct{ o *parityOutside }

func (f parityActivity) Fetch(team ids.TeamID, limit int, unreadOnly bool) core.Msg {
	f.o.note("activity.feed %s limit=%d unread=%v", team, limit, unreadOnly)
	return ActivityListLoadedMsg{TeamID: string(team), Items: viewActivity()}
}
func (f parityActivity) Hydrate(team ids.TeamID, refs map[string][]string) core.Msg {
	f.o.note("activity bodies %s %v", team, refs)
	return nil
}
func (f parityActivity) SetRead(team ids.TeamID, item core.ActivityItem, read bool) core.Msg {
	f.o.note("activity mark %s %s read=%v", team, item.Key, read)
	return ActivityReadSetMsg{TeamID: string(team), Key: item.Key, Read: read, Err: f.o.failing("activity mark")}
}

type paritySearch struct{ o *parityOutside }

func (f paritySearch) SearchChannel(ch ids.ChannelID, q string) core.Msg {
	f.o.note("search cache %s %q", ch, q)
	return nil
}
func (f paritySearch) SearchWorkspace(q string) core.Msg {
	f.o.note("search.messages %q", q)
	return nil
}

type parityFiles struct{ o *parityOutside }

func (f parityFiles) Upload(ch, thread, caption string, atts []core.PendingAttachment) core.Cmd {
	var names []string
	for _, a := range atts {
		names = append(names, fmt.Sprintf("%s(%d)", a.Filename, a.Size))
	}
	f.o.note("files.upload %s thread=%s %q %v", ch, thread, caption, names)
	err := f.o.failing("files.upload")
	return func() core.Msg { return UploadResultMsg{Err: err} }
}
func (f parityFiles) Download(_ context.Context, u, name string) (string, error) {
	f.o.note("files.download %s %s", u, name)
	return "/downloads/" + name, f.o.failing("files.download")
}

type parityDesktop struct{ o *parityOutside }

func (f parityDesktop) Open(target string) error {
	f.o.note("open %s", target)
	return nil
}
func (f parityDesktop) ReadClipboard(core.ClipboardFormat) []byte { return nil }
func (f parityDesktop) Stat(string) (fs.FileInfo, error)          { return nil, fs.ErrNotExist }
func (f parityDesktop) SaveThread(parent core.MessageItem, replies []core.MessageItem, _, _ map[string]string, channel string) (string, error) {
	f.o.note("save thread %s %s replies=%d", channel, parent.TS, len(replies))
	return "/exports/slk-thread-" + channel + ".md", f.o.failing("save thread")
}
func (f parityDesktop) ReportStatus(int, int, int, string, string) {}

type parityPresence struct{ o *parityOutside }

func (f parityPresence) SetStatus(action core.PresenceAction, minutes int) {
	f.o.note("presence %v %d", action, minutes)
}
func (f parityPresence) SetCustomStatus(text, emoji string, exp int64) {
	f.o.note("users.profile.set %q %s %d", text, emoji, exp)
}
func (f parityPresence) RecentStatuses(string) ([]core.RecentStatus, error) { return nil, nil }
func (f parityPresence) SendTyping(ch string)                               { f.o.noteAsync("user_typing %s", ch) }

type parityWorkspaces struct{ o *parityOutside }

func (f parityWorkspaces) Switch(team string) core.Msg {
	f.o.note("switch workspace %s", team)
	return WorkspaceSwitchedMsg{TeamID: team, TeamName: "Birch"}
}

// Driving a side.

// drain runs cmd and hands what it answers back to the App, and what that
// answers, to the end, as bubbletea's loop does, in order. A timer
// (tea.Tick, tea.Every, a text cursor's blink, a spinner's tick) is not
// waited for: it is counted. The page's
// listener is not run: the page path takes actions off the server's queue
// itself.
func (w *parityWorld) drain(cmd tea.Cmd) {
	w.t.Helper()
	queue := w.run(cmd)
	for n := 0; len(queue) > 0; n++ {
		if n > 2000 {
			w.t.Fatalf("the App never settled: %T keeps coming", queue[0])
		}
		m := queue[0]
		queue = queue[1:]
		if _, ok := m.(threadPageReaderMsg); ok {
			continue
		}
		queue = append(queue, w.run(w.update(m))...)
	}
}

// run is the messages cmd answers, through tea.Batch and tea.Sequence.
func (w *parityWorld) run(cmd tea.Cmd) []tea.Msg {
	if cmd == nil {
		return nil
	}
	name := runtime.FuncForPC(reflect.ValueOf(cmd).Pointer()).Name()
	if strings.HasPrefix(name, "charm.land/bubbletea/v2.Tick") || strings.HasPrefix(name, "charm.land/bubbletea/v2.Every") ||
		strings.HasPrefix(name, "charm.land/bubbles/v2/cursor.") || strings.HasPrefix(name, "charm.land/bubbles/v2/spinner.") {
		w.timers++
		return nil
	}
	if strings.Contains(name, "listenThreadPage") {
		return nil
	}
	done := make(chan tea.Msg, 1)
	go func() { done <- cmd() }()
	var msg tea.Msg
	select {
	case msg = <-done:
	case <-time.After(3 * time.Second):
		w.t.Fatalf("a command blocked: %s", name)
	}
	if cmds, ok := cmdListOf(msg); ok {
		var out []tea.Msg
		for _, c := range cmds {
			out = append(out, w.run(c)...)
		}
		return out
	}
	if msg == nil {
		return nil
	}
	return []tea.Msg{msg}
}

// key presses each key in slk's terminal and runs everything it starts.
func (w *parityWorld) key(keys ...tea.KeyMsg) {
	w.t.Helper()
	for _, k := range keys {
		w.drain(w.update(k))
	}
}

// typeText types s into whatever has slk's keys, one key at a time.
func (w *parityWorld) typeText(s string) {
	w.t.Helper()
	for _, r := range s {
		k := tea.KeyPressMsg{Code: r, Text: string(r)}
		if r == '\n' {
			k = tea.KeyPressMsg{Code: tea.KeyEnter, Mod: tea.ModShift}
		}
		w.key(k)
	}
}

// act sends one action the way the page sends it: a JSON POST to the
// page's server from its origin, which the server checks, decodes and
// queues; slk's update loop then takes it off the queue as its listener
// does. It returns the action's id.
func (w *parityWorld) act(typ string, target gui.Target, args any) string {
	w.t.Helper()
	w.seq++
	id := fmt.Sprintf("p%d", w.seq)
	w.post(typ, id, target, args)
	return id
}

// actionBody is the JSON the page posts for an action, naming slk's
// place counter at counter.
func actionBody(t testing.TB, typ, id string, counter gui.PlaceCounter, target gui.Target, args any) []byte {
	t.Helper()
	body := map[string]any{}
	for _, part := range []any{gui.Action{Type: typ, ID: id, PlaceCounter: counter, Target: target}, args} {
		b, err := json.Marshal(part)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(b, &body); err != nil {
			t.Fatal(err)
		}
	}
	b, _ := json.Marshal(body)
	return b
}

// post is act with the id given, as the page sends one again when its
// answer was lost.
func (w *parityWorld) post(typ, id string, target gui.Target, args any) {
	w.t.Helper()
	b := actionBody(w.t, typ, id, w.app.threadPage.placeCounter(), target, args)
	u, _ := url.Parse(w.url)
	req, _ := http.NewRequest(http.MethodPost, w.url+"action", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		w.t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		w.t.Fatalf("the page's %s was not taken: %d (%s)", typ, resp.StatusCode, b)
	}
	var got gui.Action
	select {
	case got = <-w.app.threadPage.server.Actions():
	case <-time.After(3 * time.Second):
		w.t.Fatalf("the page's %s never reached slk", typ)
	}
	w.noteType(id, typ)
	if !reflect.DeepEqual(got.Args, args) {
		w.t.Fatalf("the page's %s reached slk as %+v, sent %+v", typ, got.Args, args)
	}
	w.drain(w.update(threadPageActionMsg{act: got}))
}

// write is the page's box writing text into slk's box for target, as the
// page does as one types and before it sends.
func (w *parityWorld) write(target gui.Target, text string) {
	w.t.Helper()
	key := core.DraftKey{TeamID: target.TeamID, ChannelID: target.ChannelID, ThreadTS: target.ThreadTS}
	base, _ := w.app.pageDraftText(key)
	if base == text {
		return
	}
	seq := w.app.threadPage.drafts.ack(testPage, key).Taken + 1
	w.act(gui.ActionDraft, gui.Target{TeamID: key.TeamID, ChannelID: key.ChannelID, ThreadTS: key.ThreadTS},
		&gui.Draft{Page: testPage, Seq: seq, Base: base, Text: text, Typed: true})
}

// outcome is where the page's action id stands: its state and reason.
// slk keeps one outcome per id; an id it took twice reads as "more than
// one", which no row expects.
func (w *parityWorld) outcome(id string) gui.Outcome {
	var found []gui.Outcome
	for _, o := range w.app.threadPage.outcomes {
		if o.ID == id {
			found = append(found, o.Outcome)
		}
	}
	switch len(found) {
	case 0:
		return gui.Outcome{ID: id, State: "none"}
	case 1:
		return found[0]
	}
	return gui.Outcome{ID: id, State: "more than one", Reason: fmt.Sprintf("%+v", found)}
}

// Targets as the page names them.
var (
	onThreadOf = func(ts string) gui.Target {
		return gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: ts}
	}
	onChannelOf = func(ts string) gui.Target { return gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: ts} }
	theThread   = gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}
	theChannel  = gui.Target{TeamID: "T1", ChannelID: "C1"}
	theTeam     = gui.Target{TeamID: "T1"}
)

// parityState is slk's state after a row, field by field, in words. The
// row compares every field but the ones the page leaves alone by design,
// which it checks are as they were before the page acted.
type parityState map[string]string

const (
	fMode          = "mode"
	fFocus         = "focus"
	fChannelCursor = "channel cursor"
	fThreadCursor  = "thread cursor"
	fSidebarCursor = "sidebar cursor"
)

// state is slk's state now.
func (w *parityWorld) state() parityState {
	a := w.app
	s := parityState{}
	s["where"] = fmt.Sprintf("team %s, conversation %s, view %v, thread open %v %s/%s", a.activeTeamID, a.activeChannelID, a.view,
		a.threadVisible, a.threadPanel.ChannelID(), a.threadPanel.ThreadTS())
	s["channel messages"] = parityMessagesOf(a.messagepane.Messages())
	parent := a.threadPanel.ParentMsg()
	s["thread messages"] = parityMessagesOf(append([]messages.MessageItem{parent}, a.threadPanel.Replies()...))
	s["boxes"] = fmt.Sprintf("channel %q files %v; thread %q files %v broadcast %v", a.compose.Value(), parityFiles2(a.compose.Attachments()),
		a.threadCompose.Value(), parityFiles2(a.threadCompose.Attachments()), a.threadCompose.Broadcast())
	var drafts []string
	for _, key := range []core.DraftKey{{TeamID: "T1", ChannelID: "C1"}, {TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}} {
		_, synced := a.drafts.synced[key]
		_, observed := a.drafts.observed[key]
		drafts = append(drafts, fmt.Sprintf("%s/%s gen %d synced %v observed %v touched %v", key.ChannelID, key.ThreadTS,
			a.drafts.genPtr(key).Load(), synced, observed, a.drafts.touched[key] > 0))
	}
	s["drafts"] = strings.Join(drafts, "; ") + fmt.Sprintf("; rows %d", len(a.drafts.rows["T1"]))
	s["toast"] = a.statusbar.Toast()
	s["edit"] = fmt.Sprintf("%+v", *a.editing)
	s["forward"] = fmt.Sprintf("%v", a.pendingForward != nil)
	s["hidden authors"] = fmt.Sprintf("%+v", w.out.hidden.Rules())
	starred, section, _ := a.sidebar.ItemStarState("C1")
	s["star"] = fmt.Sprintf("#general starred %v in %q", starred, section)
	s[fMode] = fmt.Sprintf("%v", a.mode)
	s[fFocus] = fmt.Sprintf("%v", a.focusedPanel)
	if m, ok := a.messagepane.SelectedMessage(); ok {
		s[fChannelCursor] = m.TS
	}
	s[fThreadCursor] = selectedReplyTS(a)
	s[fSidebarCursor] = a.sidebar.SelectedID()
	return s
}

// parityMessagesOf is a pane's messages in words: each one's ts, author,
// text, reactions and previews.
func parityMessagesOf(ms []messages.MessageItem) string {
	var b strings.Builder
	for _, m := range ms {
		fmt.Fprintf(&b, "[%s %s %q", m.TS, m.UserID, m.Text)
		for _, r := range m.Reactions {
			fmt.Fprintf(&b, " :%s:%d%v", r.Emoji, r.Count, r.HasReacted)
		}
		if n := len(m.LegacyAttachments); n > 0 {
			fmt.Fprintf(&b, " previews %d", n)
		}
		if m.ReplyCount > 0 {
			fmt.Fprintf(&b, " replies %d", m.ReplyCount)
		}
		b.WriteString("] ")
	}
	return b.String()
}

func parityFiles2(atts []core.PendingAttachment) []string {
	var out []string
	for _, a := range atts {
		out = append(out, fmt.Sprintf("%s(%d)", a.Filename, a.Size))
	}
	return out
}

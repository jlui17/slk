package ui

import (
	"slices"
	"strings"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/debuglog"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/settings"
	"github.com/gammons/slk/internal/ui/messages"
)

// threadPage is the `W` key's state: the thread page's store and server,
// both started by the first press, and the browser pane showing the page.
type threadPage struct {
	pane   ThreadPagePane
	store  *gui.Store
	server *gui.Server
	paneID string
	joined chan struct{} // see joinedCh
	// opening is a press whose pane is still being opened or revealed: a
	// second press meanwhile would open a second pane.
	opening bool
	// parts feed the page's parts, made from threadPageParts when the
	// server starts.
	parts []pagePart
	// now and day (the local date as yyyymmdd) are the clock as the
	// parts read it, once per update: a clock read costs as much as a
	// feeder's whole early return.
	now time.Time
	day int
	// outcomes is where the page's actions stand
	// (threadpage_actions_fork.go); outcomesGen moves with every change
	// to it.
	outcomes    []pageOutcome
	outcomesGen uint64
	// noEdit is, for each message Slack said it takes no edit of any
	// more, the words that say so (settleEdit), by noEditKey.
	noEdit map[string]string
	// taken is the ids of the page's last pageIDsKept actions, oldest
	// first, and takenSet the same ids, for noteOutcome and took.
	taken    []string
	takenSet map[string]struct{}
	// readStateGen moves with every change to the read state slk's
	// sidebar draws (notifyReadStateChanged), for the channel list
	// (threadpage_list_fork.go).
	readStateGen uint64
	drafts       pageDrafts // where the pages' draft writes stand (threadpage_draft_fork.go)
	looks        pageLooks  // what someone is looking at on a page (threadpage_look_fork.go)
	files        pageFiles  // slk's upload, and the downloads' source (threadpage_files_fork.go)
	// linkNav is the move of the last link the page opened, which keeps
	// slk's focus where it is while it lands (threadpage_links_fork.go):
	// a move is that one while it is slk's pendingLinkNav.
	linkNav *pendingLinkNav
	// slackLink is the Slack link the page last opened, until it lands
	// (threadpage_linklands_fork.go).
	slackLink pageSlackLink
	header    pageHeader // slk's commands on the headers (threadpage_commands_fork.go)
	toasts    pageToasts // slk's toasts about the page's actions (threadpage_toasts_fork.go)
	cli       pageCLI    // the commands a shell sent (threadpage_cli_fork.go)
	// folds is the reader's rules of Folded messages
	// (threadpage_foldrules_fork.go).
	folds   pageFoldRules
	inbox   pageInbox    // the Inbox (threadpage_inbox_fork.go)
	pinned  pagePinned   // the pinned threads' sidebar (threadpage_pinned_fork.go)
	preview pagePreviews // the draft preview's conversions (threadpage_draftpreview_fork.go)
	// settings answers what each setting of the page's Settings is now
	// and takes its writes (threadpage_settings_fork.go).
	settings *settings.Resolver
	// statusFailed is Slack's failures of status changes not yet laid at
	// one of the page's (threadpage_presence_fork.go).
	statusFailed []string
	// pinnedWrites counts the writes to the pinned threads' store of the
	// action whose do is running (threadpage_pinnedwrites_fork.go).
	pinnedWrites pagePinnedWrites
	// place is what the page's keys act on as of the last commit, and
	// placeGen moves with it (threadpage_commit_fork.go).
	place    pagePlace
	placeGen uint64
	// tiedTo is the page's request this update's commit is made by,
	// when what the update did ties it to one its message does not name:
	// a form a run or an ask of the page's opens.
	tiedTo string
	// closeLater is a thread close the update put off to its own update
	// (threadpage_closelater_fork.go).
	closeLater *threadClosedLaterMsg
	// navLanding is an outcome waiting for the end of the link navigation
	// its switch began (threadpage_lands_fork.go).
	navLanding pageNavLanding
	// updateAt is slk's clock when App.Update took the message it is
	// handling, before any reducer ran: the time of a terminal key
	// (threadpage_commit_fork.go).
	updateAt time.Time
}

// pagePart feeds one part of the page, or a few drawn from the same
// state, from slk's state. A part is its own file: its feeder here, its
// rendering in internal/gui, its script in internal/gui/assets.
type pagePart interface {
	// feed hands the store the part when what it shows may have changed
	// since the last feed. It runs after every Update while a page
	// reads, so it compares cheap keys and renders only on a difference.
	feed(a *App)
	// forget drops what the part last fed, so its next feed renders: a
	// page that joins finds the store emptied.
	forget()
}

// threadPageParts makes the feeders of every part of the page, one row
// per feeder.
var threadPageParts = []func() pagePart{
	func() pagePart { return &threadPart{} },
	func() pagePart { return &boxPart{} },
	func() pagePart { return &outcomesPart{} },
	func() pagePart { return &channelPart{} },
	func() pagePart { return &channelBoxPart{} },
	func() pagePart { return &inboxPart{} }, // ahead of the list, which shows its count
	func() pagePart { return &listPart{} },
	func() pagePart { return &emojiPart{} },
	func() pagePart { return &editPart{} },
	func() pagePart { return &gonePart{} },
	func() pagePart { return &linksPart{} },
	func() pagePart { return &jumpPart{} },
	func() pagePart { return &searchPart{} },
	func() pagePart { return &threadsViewPart{} },
	func() pagePart { return &activityViewPart{} },
	func() pagePart { return &draftsViewPart{} },
	func() pagePart { return &morePart{} },
	func() pagePart { return &forwardPart{} },
	func() pagePart { return &livePart{} },
	func() pagePart { return &commandsPart{} },
	func() pagePart { return &hiddenPart{} },
	func() pagePart { return &workspacesPart{} },
	func() pagePart { return &paneSwitchPart{} },
	func() pagePart { return &marksPart{} },
	func() pagePart { return &foldRulesPart{} },
	func() pagePart { return &profilePart{} }, // threadpage_people_fork.go
	func() pagePart { return &peoplePart{} },
	func() pagePart { return &presencePart{} },
	func() pagePart { return &pinsPart{} },
	func() pagePart { return &landingPart{} },
	func() pagePart { return &searchHerePart{} },
	func() pagePart { return &formPart{} },
	func() pagePart { return &shortcutsPart{} },
	func() pagePart { return &appHomePart{} },
	func() pagePart { return &toastsPart{} },
	func() pagePart { return &commandLinePart{} },
	func() pagePart { return &agentsPart{} },
	func() pagePart { return &pinnedPart{} },        // threadpage_pinned_fork.go
	func() pagePart { return &threadPreviewPart{} }, // threadpage_picker_fork.go
	func() pagePart { return &threadStatePart{} },   // threadpage_threadstate_fork.go
	func() pagePart { return &sessionPanelPart{} },  // threadpage_sessionpanel_fork.go
}

// partOf is p's feeder of type T, which holds that part's state.
func partOf[T pagePart](p *threadPage) T {
	for _, part := range p.parts {
		if t, ok := part.(T); ok {
			return t
		}
	}
	var none T
	return none
}

// ThreadPagePane opens and finds the herdr pane the thread page shows in.
type ThreadPagePane struct {
	// Open runs the browser on url in a new pane split beside slk's and
	// returns the pane's id; focus moves herdr's focus to it.
	Open func(url string, focus bool) (string, error)
	// Reveal returns nil when paneID is still open, after focusing it
	// when focus is set.
	Reveal func(paneID string, focus bool) error
	// Running lists the command lines paneID runs in front of its shell:
	// none when the shell is at its prompt. An error means the pane is
	// gone.
	Running func(paneID string) ([]string, error)
	// Close closes paneID.
	Close func(paneID string) error
	// Zoom with on fills the tab with paneID, slk's own pane when empty,
	// and focuses it; without on the tab shows its panes side by side
	// (threadpage_paneswitch_fork.go).
	Zoom func(paneID string, on bool) error
}

// SetThreadPagePane installs the herdr pane the `W` key opens. Installed
// whenever slk runs in a herdr pane; unset, `W` only says why it can't.
func (a *App) SetThreadPagePane(p ThreadPagePane) { a.threadPage.pane = p }

// threadPageCloseWait is how long slk's quit waits on herdr to close the
// page's pane; past it the pane stays open.
const threadPageCloseWait = time.Second

// CloseThreadPagePane lets go of the page's pane when slk quits, by the
// rule `W` follows too (slkOwns): it closes the pane only when it still
// runs the browser slk started or the shell that browser left.
func (a *App) CloseThreadPagePane() {
	p := &a.threadPage
	if p.paneID == "" || p.server == nil {
		return
	}
	pane, paneID, url := p.pane, p.paneID, p.server.URL()
	p.paneID = ""
	done := make(chan struct{})
	go func() {
		defer close(done)
		if pane.holds(paneID, url).slkOwns() {
			if err := pane.Close(paneID); err != nil {
				debuglog.Notify("thread page: close its pane: %v", err)
			}
		}
	}()
	select {
	case <-done:
	case <-time.After(threadPageCloseWait):
		debuglog.Notify("thread page: herdr did not close the page's pane within %v", threadPageCloseWait)
	}
}

// paneHolds is what the page's pane runs now.
type paneHolds int

const (
	paneGone    paneHolds = iota // herdr no longer has it
	paneBrowser                  // the browser slk started, on the page
	paneShell                    // its shell at the prompt: the browser was quit
	paneOther                    // anything else: the user's now
)

// holds tells what paneID runs, from the command lines in front of its
// shell. herdr reports only the foreground, so a shell holding a
// suspended or background job looks bare (docs/fork.md).
func (p ThreadPagePane) holds(paneID, url string) paneHolds {
	running, err := p.Running(paneID)
	switch {
	case err != nil:
		return paneGone
	case slices.ContainsFunc(running, func(c string) bool { return strings.Contains(c, url) }):
		return paneBrowser
	case len(running) == 0:
		return paneShell
	}
	return paneOther
}

// slkOwns reports whether slk may close a pane that holds h: the browser
// it started, or the shell that browser left. Any other pane is the
// user's, and slk leaves it and forgets it.
func (h paneHolds) slkOwns() bool { return h == paneBrowser || h == paneShell }

// threadPageOpenedMsg ends a press: paneID is the pane showing the page,
// empty when none could be opened.
type threadPageOpenedMsg struct{ paneID string }

// openThreadPage is the `W` key: what slk shows (the conversation, and the
// open thread) as slk's own web page in a browser pane beside slk, or
// that pane again when it is still open.
func (a *App) openThreadPage() tea.Cmd { return a.showThreadPage(false) }

// showThreadPage opens or reveals the page's pane, and in the tab on
// screen has it fill the tab when full is set (alt+w) and stand beside
// slk when not (`W`, which undoes alt+w's zoom).
func (a *App) showThreadPage(full bool) tea.Cmd {
	p := &a.threadPage
	if p.pane.Open == nil {
		return toastCmd("The thread page opens in a herdr pane: run slk inside herdr")
	}
	if p.opening {
		return nil
	}
	listen, err := a.startThreadPage()
	if err != nil {
		return toastCmd("Failed to start the thread page")
	}
	// Focus follows only a press in the tab on screen: herdr moves its
	// focus to a hidden tab whose pane is focused, and a key sent to a
	// hidden slk (an agent driving it) must not move the user's view.
	pane, paneID, url, focus := p.pane, p.paneID, p.server.URL(), a.PaneViewed()
	p.opening = true
	return tea.Batch(listen, func() tea.Msg {
		id, err := pane.show(paneID, url, focus)
		if err != nil {
			debuglog.Notify("thread page: open pane: %v", err)
			return tea.BatchMsg{
				func() tea.Msg { return threadPageOpenedMsg{} },
				toastCmd("Failed to open the thread page"),
			}
		}
		if focus {
			return pane.zoomed(id, full) // threadpage_paneswitch_fork.go
		}
		return threadPageOpenedMsg{paneID: id}
	})
}

// startThreadPage starts the page's server and store the first time a
// page is asked for (`W`, or `w` in threadpage_browser_fork.go), and
// returns the command that listens for its readers and actions; nil when
// it runs already.
func (a *App) startThreadPage() (tea.Cmd, error) {
	p := &a.threadPage
	if p.server != nil {
		return nil, nil
	}
	store := gui.NewStore()
	store.NotifyReaders(p.joinedCh())
	store.Batch() // one commit per Update (threadpage_commit_fork.go)
	// The fetcher holds the Slack credentials images need; the page
	// gets only the bytes.
	images, _ := a.imageFetcher.(gui.ImageSource)
	server, err := a.serveThreadPage(store, images) // gui_fork.go
	if err != nil {
		debuglog.Notify("thread page: %v", err)
		return nil, err
	}
	p.store, p.server = store, server
	server.SetFiles(p.files.source)
	server.SetMoves(pageMoves())
	server.SetSettings(p.settings) // threadpage_settings_fork.go
	for _, newPart := range threadPageParts {
		p.parts = append(p.parts, newPart())
	}
	// From here on a page may start reading or send an action;
	// nothing ran before.
	return a.listenThreadPage(), nil
}

// show reveals paneID while it still runs the browser on url, and
// otherwise opens url in a new pane, after the old one is let go by the
// rule quitting follows (slkOwns). It returns the pane showing the page.
func (p ThreadPagePane) show(paneID, url string, focus bool) (string, error) {
	if paneID != "" {
		holds := p.holds(paneID, url)
		if holds == paneBrowser && p.Reveal(paneID, focus) == nil {
			return paneID, nil
		}
		if holds.slkOwns() {
			if err := p.Close(paneID); err != nil {
				debuglog.Notify("thread page: close its pane: %v", err)
			}
		}
	}
	return p.Open(url, focus)
}

// threadPageReaderMsg says a page started reading the store.
type threadPageReaderMsg struct{}

// joinedCh carries the store's signal that a page started reading.
func (p *threadPage) joinedCh() chan struct{} {
	if p.joined == nil {
		p.joined = make(chan struct{}, 1)
	}
	return p.joined
}

// listenThreadPage delivers a page starting to read as a
// threadPageReaderMsg and an action the page sent as a
// threadPageActionMsg, whichever comes first. The first `w` or `W` starts it,
// so nothing runs until then; reduceThreadPage starts it again, so one
// listener runs at a time and actions arrive in the order sent.
func (a *App) listenThreadPage() tea.Cmd {
	joined := a.threadPage.joinedCh()
	var actions <-chan gui.Action // nil, which never delivers, before the server starts
	if s := a.threadPage.server; s != nil {
		actions = s.Actions()
	}
	return func() tea.Msg {
		select {
		case <-joined:
			return threadPageReaderMsg{}
		case act := <-actions:
			return threadPageActionMsg{act: act}
		}
	}
}

var reduceThreadPage reducerFunc = func(a *App, msg tea.Msg) (tea.Cmd, bool) {
	switch m := msg.(type) {
	case threadPageReaderMsg:
		return a.listenThreadPage(), true
	case threadPageActionMsg:
		return tea.Batch(a.listenThreadPage(), a.reducePageAction(m.act)), true
	case pageJumpJoinedMsg:
		return a.reducePageJumpJoined(m), true
	case pageMentionNamedMsg:
		return a.reducePageMentionNamed(m), true
	case pageCommandMsg:
		return a.reducePageCommand(m), true
	case pageMarkFlushMsg:
		return a.flushPageSeenMarks(), true
	case pageHeaderMsg:
		return a.reducePageHeader(m), true
	case pageSwitchedMsg:
		return a.reducePageSwitched(m), true
	case pageSwitchMsg:
		return a.reducePageSwitch(m), true
	case pageLandedMsg:
		return a.reducePageLanded(m), true
	case pageSwitchFailedMsg:
		return a.reducePageSwitchFailed(m), true
	case pageProfileLoadedMsg:
		return a.reducePageProfile(m), true
	case pagePreviewMsg:
		return a.reducePagePreview(m), true
	case pageSearchHereMsg:
		return a.reducePageSearchHere(m), true
	case pageCausedMsg:
		return a.reducePageCaused(m), true
	case terminalCausedMsg:
		return a.reduceTerminalCaused(m), true
	case threadClosedLaterMsg:
		a.reduceThreadClosedLater(m)
		return nil, true
	case pageInboxFeedMsg:
		return a.reducePageInboxFeed(m), true
	case threadPreviewMsg:
		return a.reduceThreadPreview(m), true // threadpage_picker_fork.go
	case CLIRequestMsg:
		return a.reduceCLIRequest(m), true // threadpage_cli_fork.go
	case cliStepMsg:
		return a.cliStep(), true
	case cliReadMsg:
		a.reduceCLIRead(m)
		return nil, true
	case cliFoldReadMsg:
		return a.reduceCLIFoldRead(m), true // threadpage_clifold_fork.go
	}
	return reduceFollow(a, msg) // threadpage_session_fork.go
}

// followThreadPage runs after every Update: it records the pane `w`
// opened, and has each part feed the store when what it shows may have
// changed. Free until `w` starts the page.
func (a *App) followThreadPage(msg tea.Msg) {
	caused := msg
	msg = terminalCausedInner(pageCausedInner(msg)) // threadpage_toasts_fork.go, threadpage_terminalcause_fork.go
	if m, ok := msg.(pageLandedMsg); ok {
		msg = m.msg // threadpage_lands_fork.go
	}
	p := &a.threadPage
	p.inbox.note(a, msg)
	if m, ok := msg.(threadPageOpenedMsg); ok {
		p.paneID, p.opening = m.paneID, false
	}
	if p.server == nil {
		return
	}
	a.settleNavLanded() // threadpage_lands_fork.go
	p.settlePageActions(msg)
	a.notePageToast()
	if len(p.drafts.held) > 0 {
		a.applyHeldDrafts()
	}
	// With no page reading, render nothing. A page that joins
	// (threadPageReaderMsg) is fed whether or not anything changed: the
	// store empties its parts when the last reader leaves, so a reload
	// finds them empty, and waits for Fed to tell the page the versions.
	reading := p.store.Reading()
	_, joined := msg.(threadPageReaderMsg)
	if joined || !reading {
		for _, part := range p.parts {
			part.forget()
		}
	}
	if !reading {
		a.commitThreadPage(caused)
		return
	}
	p.now = a.now()
	p.day = today(p.now)
	for _, part := range p.parts {
		part.feed(a)
	}
	a.commitThreadPage(caused)
	if joined {
		p.store.Fed()
	}
}

// threadPageFed is what the thread part last fed, enough to tell when
// the thread panel may show something else.
type threadPageFed struct {
	open      bool
	teamID    string
	channelID string
	threadTS  string
	chType    string // the header names a direct message without a #
	content   int64  // the panel's ContentVersion: a cursor move leaves it
	day       int    // so "Today" and "Yesterday" move on at midnight
	folds     uint64 // the rules of Folded messages: a change of them folds other rows
}

// threadPart feeds the thread's header and messages.
type threadPart struct{ fed threadPageFed }

func (t *threadPart) forget() { t.fed = threadPageFed{} }

func (t *threadPart) feed(a *App) {
	fed := threadPageFed{
		open:      a.threadVisible && !a.threadPanel.IsEmpty(),
		teamID:    a.activeTeamID,
		channelID: a.threadPanel.ChannelID(),
		threadTS:  a.threadPanel.ThreadTS(),
		chType:    a.threadPanel.ChannelType(),
		content:   a.threadPanel.ContentVersion(),
		day:       a.threadPage.day,
		folds:     a.threadPage.folds.gen,
	}
	if fed == t.fed {
		return
	}
	t.fed = fed
	store := a.threadPage.store
	if !fed.open {
		store.SetThread(gui.Thread{})
		return
	}
	// SetThread renders before it returns, so the panel's live maps and
	// messages are read here, on the UI goroutine, and never after.
	store.SetThread(gui.Thread{
		TeamID:       fed.teamID,
		ChannelID:    fed.channelID,
		ThreadTS:     fed.threadTS,
		ChannelType:  fed.chType,
		Parent:       a.threadPanel.ParentMsg(),
		Replies:      a.threadPanel.Replies(),
		UserNames:    a.threadPanel.UserNames(),
		ChannelNames: a.threadPanel.ChannelNames(),
		UserGroups:   a.userGroups,
		EmojiCustoms: a.emojiCustoms,
		Now:          time.Now(),
		Clock24:      messages.Clock24(),
		SelfID:       a.currentUserID,
		SelfName:     a.userNameFor(a.currentUserID),
		Images:       a.imageCtx.Policy,
		Statuses:     a.pageStatuses(a.threadPanel.ParentMsg(), a.threadPanel.Replies()), // threadpage_status_fork.go
		Folds:        a.pageFolds(),                                                      // threadpage_foldrules_fork.go
	})
}

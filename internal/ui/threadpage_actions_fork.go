package ui

import (
	"slices"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// threadPageActionMsg is an action the thread page sent.
type threadPageActionMsg struct{ act gui.Action }

// pageAction is what slk does for one type of action from the page. Each
// action is its own file (threadpage_<action>_fork.go) and one row in
// pageActions.
type pageAction struct {
	// do does what the page asked, once the action's target passed
	// refusePageTarget, and says where the action stands: Done, Refused
	// with a reason, or Pending until settle hears Slack's answer.
	do func(a *App, act gui.Action) (tea.Cmd, pageOutcome)
	// settle, for an action that can be Pending, ends an outcome of its
	// type from the message that carries Slack's answer. It sees every
	// message slk's update loop takes while the page runs.
	settle func(p *threadPage, msg tea.Msg)
	// targets is where the action's target may be, which
	// refusePageTarget checks before do runs.
	targets pageTargets
	// quiet is an action whose result reaches the page another way (a
	// draft write: the box parts' acks), so it takes none of the
	// outcomes and ids kept, which a page typing would wear through.
	quiet bool
	// again is an action whose second identical post, while the first
	// waits for Slack, is one the reader meant; every other action makes
	// the same change once (threadpage_samechange_fork.go).
	again bool
	// reads is an action that writes nothing to Slack and nothing the
	// reader keeps: it only asks slk for what to show. internal/gui's
	// postedAlone may list only these, the page's own saves (draft) and
	// what the reader sees (look).
	reads bool
	// moves is an action that may change slk's place (pagePlace), in its
	// own update or a later one its commands lead to. The page is told
	// which (pageMoves), and an action not marked never moves it
	// (TestPageActionsNotMarkedMovesLeaveThePlace).
	moves bool
	// anyCounter is why slk takes the action whatever place counter it
	// names; "" for every action that must name slk's present one
	// (refuseOldCounter). TestEveryPageActionNamesSlksCounter walks
	// every row.
	anyCounter string
}

// pageTargets is where an action's target may be (pageAction.targets).
type pageTargets int

const (
	threadTargets          pageTargets = iota // the thread open in slk, and a message in it
	channelTargets                            // the conversation slk shows, with no thread, and a message in it
	threadOrChannelTargets                    // either: an action on any message the page shows
	conversationTargets                       // any conversation in slk's sidebar for the active workspace
	workspaceTargets                          // the active workspace: do checks the rest (a conversation slk knows, the view it shows)
	draftTargets                              // any thread or conversation: a draft, or a box's lists, go to that box wherever slk is
	herdrTargets                              // none of slk's: herdr's panes, which do checks
	pinnedTargets                             // a thread pinned in the active workspace (refusePinnedTarget)
	pinnedSlackTargets                        // one of those that has a Slack thread (refusePinnedSlackTarget, pinnedthreads_noslack_fork.go)
	sidebarTargets                            // a thread in the active workspace's sidebar: pinned, or listed without a pin (refuseSidebarTarget, unpinnedthreads_fork.go)
	sidebarSlackTargets                       // one of those that has a Slack thread (refuseSidebarSlackTarget)
	settingsTargets                           // none: a setting and a theme file belong to no workspace (threadpage_settings_fork.go)
)

// pageActions is every action slk takes from the page, by the type the
// page names it with.
var pageActions = map[string]pageAction{
	// The boxes, and the thread's place.
	gui.ActionReply:       {do: (*App).pageReply, settle: (*threadPage).settleReply, again: true},
	gui.ActionSend:        {do: (*App).pageSend, settle: (*threadPage).settleSend, targets: channelTargets, again: true},
	gui.ActionOpenThread:  {do: (*App).pageOpenThread, targets: channelTargets, moves: true},
	gui.ActionCloseThread: {do: (*App).pageCloseThread, moves: true},
	gui.ActionOlder:       {do: (*App).pageOlder, targets: channelTargets, reads: true},
	gui.ActionNewest:      {do: (*App).pageNewest, targets: channelTargets, reads: true},

	// The boxes' text, which is slk's own boxes' text, and their
	// completion lists.
	gui.ActionDraft:        {do: (*App).pageDraft, targets: draftTargets, quiet: true, anyCounter: toItsBox},
	gui.ActionCompleteList: {do: (*App).pageCompleteList, targets: draftTargets, quiet: true, reads: true, anyCounter: toItsBox},
	gui.ActionAttach:       {do: (*App).pageAttach, settle: (*threadPage).settleUpload, targets: threadOrChannelTargets, again: true},
	gui.ActionDetach:       {do: (*App).pageDetach, targets: threadOrChannelTargets},

	// The channel list.
	gui.ActionOpenConversation: {do: (*App).pageOpenConversation, targets: conversationTargets, moves: true},

	// Jump and search.
	gui.ActionJumpList:         {do: (*App).pageJumpList, targets: workspaceTargets, reads: true},
	gui.ActionJump:             {do: (*App).pageJump, settle: (*threadPage).settleJump, targets: workspaceTargets, moves: true},
	gui.ActionOpenSearchResult: {do: (*App).pageOpenSearchResult, targets: workspaceTargets, moves: true},

	// A message, in the thread or the channel.
	gui.ActionReact:      {do: (*App).pageReact, settle: (*threadPage).settleReact, targets: threadOrChannelTargets, again: true},
	gui.ActionEmojiList:  {do: (*App).pageEmojiList, targets: threadOrChannelTargets, reads: true},
	gui.ActionBeginEdit:  {do: (*App).pageBeginEdit, targets: threadOrChannelTargets, moves: true},
	gui.ActionEdit:       {do: (*App).pageEdit, settle: (*threadPage).settleEdit, targets: threadOrChannelTargets},
	gui.ActionDelete:     {do: (*App).pageDelete, settle: (*threadPage).settleDelete, targets: threadOrChannelTargets},
	gui.ActionPress:      {do: (*App).pagePress, settle: (*threadPage).settlePress, targets: threadOrChannelTargets, moves: true},
	gui.ActionOpenLink:   {do: (*App).pageOpenLink, targets: threadOrChannelTargets, moves: true},
	gui.ActionLoadImages: {do: (*App).pageLoadImages, targets: threadOrChannelTargets},

	// The message's More menu.
	gui.ActionMessageMore:   {do: (*App).pageMessageMore, targets: threadOrChannelTargets},
	gui.ActionCopy:          {do: (*App).pageCopy, settle: (*threadPage).settleCopy, targets: threadOrChannelTargets},
	gui.ActionOpenLinkIn:    {do: (*App).pageOpenLinkIn, settle: (*threadPage).settleOpenLinkIn, targets: threadOrChannelTargets},
	gui.ActionForwardList:   {do: (*App).pageForwardList, targets: threadOrChannelTargets},
	gui.ActionForward:       {do: (*App).pageForward, settle: (*threadPage).settleForward, targets: threadOrChannelTargets},
	gui.ActionRemovePreview: {do: (*App).pageRemovePreview, settle: (*threadPage).settleRemovePreview, targets: threadOrChannelTargets},

	// The views slk shows in place of a conversation.
	gui.ActionOpenView:           {do: (*App).pageOpenView, targets: workspaceTargets, moves: true},
	gui.ActionThreadsOpen:        {do: (*App).pageThreadsOpen, targets: workspaceTargets, moves: true},
	gui.ActionThreadsMore:        {do: (*App).pageThreadsMore, targets: workspaceTargets, reads: true},
	gui.ActionActivityOpen:       {do: (*App).pageActivityOpen, targets: workspaceTargets, moves: true},
	gui.ActionActivityRead:       {do: (*App).pageActivityRead, settle: (*threadPage).settleActivityRead, targets: workspaceTargets},
	gui.ActionActivityUnreadOnly: {do: (*App).pageActivityUnreadOnly, targets: workspaceTargets},
	gui.ActionDraftsOpen:         {do: (*App).pageDraftsOpen, targets: workspaceTargets, moves: true},
	gui.ActionDraftsDelete:       {do: (*App).pageDraftsDelete, settle: (*threadPage).settleDraftsDelete, targets: workspaceTargets},

	// The page's Inbox (threadpage_inbox_fork.go).
	gui.ActionInboxOpen:  {do: (*App).pageInboxOpen, targets: workspaceTargets, moves: true},
	gui.ActionInboxDone:  {do: (*App).pageInboxDone, targets: workspaceTargets},
	gui.ActionInboxFetch: {do: (*App).pageInboxFetch, targets: workspaceTargets, quiet: true, reads: true},

	// Pinned threads (threadpage_pinned_fork.go) and the picker
	// (threadpage_picker_fork.go). Undo names a thread that its move may
	// have unpinned, and the picker's a thread not pinned yet: do checks
	// them.
	gui.ActionUnpinThread:      {do: (*App).pageUnpinThread, targets: pinnedTargets},
	gui.ActionSettleThread:     {do: (*App).pageSettleThread, targets: pinnedTargets},
	gui.ActionUnsettleThread:   {do: (*App).pageUnsettleThread, targets: pinnedTargets},
	gui.ActionSnoozeThread:     {do: (*App).pageSnoozeThread, targets: pinnedTargets},
	gui.ActionWakeThread:       {do: (*App).pageWakeThread, targets: pinnedTargets},
	gui.ActionOpenPinnedThread: {do: (*App).pageOpenPinnedThread, targets: sidebarSlackTargets, moves: true},
	// Threads listed without a pin (unpinnedthreads_fork.go).
	gui.ActionShowThreadFull:      {do: (*App).pageShowThreadFull, targets: threadTargets},
	gui.ActionCloseUnpinnedThread: {do: (*App).pageCloseUnpinnedThread, targets: workspaceTargets},
	gui.ActionUndoThreadMove:      {do: (*App).pageUndoThreadMove, targets: workspaceTargets},
	gui.ActionRenameThread:        {do: (*App).pageRenameThread, targets: pinnedTargets}, // pinnedthreads_titles_fork.go
	gui.ActionAutoRenameThread:    {do: (*App).pageAutoRenameThread, targets: pinnedSlackTargets},
	// Thread groups (pinnedthreads_groups_fork.go).
	gui.ActionSetThreadGroup:  {do: (*App).pageSetThreadGroup, targets: pinnedTargets},
	gui.ActionNewThreadGroup:  {do: (*App).pageNewThreadGroup, targets: pinnedTargets},
	gui.ActionEditThreadGroup: {do: (*App).pageEditThreadGroup, targets: workspaceTargets},
	gui.ActionUngroupThreads:  {do: (*App).pageUngroupThreads, targets: workspaceTargets},
	// A place given by hand (pinnedthreads_place_fork.go).
	gui.ActionPlaceThread:      {do: (*App).pagePlaceThread, targets: pinnedTargets},
	gui.ActionPlaceThreadGroup: {do: (*App).pagePlaceThreadGroup, targets: workspaceTargets},
	gui.ActionPinThread:        {do: (*App).pagePinThread, targets: workspaceTargets, moves: true},
	gui.ActionPinThreadInPlace: {do: (*App).pagePinThreadInPlace, targets: workspaceTargets},
	gui.ActionPreviewThread:    {do: (*App).pagePreviewThread, targets: workspaceTargets, quiet: true, reads: true},
	// Claude Code sessions (threadpage_session_fork.go): none moves slk's
	// place.
	gui.ActionStartSession:     {do: (*App).pageStartSession, targets: sidebarSlackTargets},
	gui.ActionSendToSession:    {do: (*App).pageSendToSession, targets: sidebarTargets},
	gui.ActionAnswerSession:    {do: (*App).pageAnswerSession, targets: pinnedTargets},
	gui.ActionInterruptSession: {do: (*App).pageInterruptSession, targets: pinnedTargets},
	gui.ActionStopSession:      {do: (*App).pageStopSession, targets: pinnedTargets},
	gui.ActionSetSessionOption: {do: (*App).pageSetSessionOption, targets: sidebarTargets},
	gui.ActionContinueSession:  {do: (*App).pageContinueSession, targets: sidebarTargets}, // threadpage_sessionrecord_fork.go

	// A thread's session options, read before its first session.
	gui.ActionReadSessionOptions: {do: (*App).pageReadSessionOptions, targets: sidebarTargets, reads: true},

	// Read state.
	gui.ActionMarkUnread: {do: (*App).pageMarkUnread, settle: (*threadPage).settleMarkUnread, targets: threadOrChannelTargets},

	// slk's own commands (threadpage_commands_fork.go).
	gui.ActionCommand:    {do: (*App).pageRunCommand, targets: workspaceTargets, moves: true},
	gui.ActionStar:       {do: (*App).pageStar, settle: (*threadPage).settleStar, targets: channelTargets},
	gui.ActionHideAuthor: {do: (*App).pageHideAuthor, targets: threadOrChannelTargets},
	gui.ActionHiddenList: {do: (*App).pageHiddenList, targets: workspaceTargets, quiet: true},
	gui.ActionUnhide:     {do: (*App).pageUnhide, targets: workspaceTargets},
	// Moving between conversations and workspaces.
	gui.ActionWalkUnread:           {do: (*App).pageWalkUnread, targets: workspaceTargets, moves: true},
	gui.ActionWalkMentions:         {do: (*App).pageWalkMentions, targets: workspaceTargets, moves: true},
	gui.ActionWalkHistory:          {do: (*App).pageWalkHistory, targets: workspaceTargets, moves: true},
	gui.ActionOpenSlackLink:        {do: (*App).pageOpenSlackLink, targets: workspaceTargets, moves: true},
	gui.ActionToggleActivity:       {do: (*App).pageToggleActivity, targets: workspaceTargets, moves: true},
	gui.ActionSwitchWorkspace:      {do: (*App).pageSwitchWorkspace, targets: workspaceTargets, moves: true},
	gui.ActionOpenMentionedChannel: {do: (*App).pageOpenMentionedChannel, targets: threadOrChannelTargets, moves: true},

	// herdr's panes (threadpage_paneswitch_fork.go).
	gui.ActionShowPane: {do: (*App).pageShowPane, settle: (*threadPage).settleShowPane, targets: herdrTargets, anyCounter: "herdr's panes are none of slk's place, and slk's moves do not change them"},

	// slk's marks (threadpage_marks_fork.go).
	gui.ActionSetMark:        {do: (*App).pageSetMark, targets: threadOrChannelTargets},
	gui.ActionSetChannelMark: {do: (*App).pageSetChannelMark, targets: workspaceTargets},
	gui.ActionJumpToMark:     {do: (*App).pageJumpToMark, targets: workspaceTargets, moves: true},
	gui.ActionBackJump:       {do: (*App).pageBackJump, targets: workspaceTargets, moves: true},
	gui.ActionDeleteMark:     {do: (*App).pageDeleteMark, targets: workspaceTargets},
	gui.ActionMarksList:      {do: (*App).pageMarksList, targets: workspaceTargets},

	// People (threadpage_people_fork.go).
	gui.ActionProfile:           {do: (*App).pageProfile, targets: threadOrChannelTargets},
	gui.ActionCopyProfile:       {do: (*App).pageCopyProfile, targets: workspaceTargets},
	gui.ActionPeopleList:        {do: (*App).pagePeopleList, targets: workspaceTargets},
	gui.ActionOpenDirectMessage: {do: (*App).pageOpenDirectMessage, targets: workspaceTargets, moves: true},

	// Your status and presence (threadpage_presence_fork.go).
	gui.ActionPresence:        {do: (*App).pagePresence, settle: (*threadPage).settlePresence, targets: workspaceTargets},
	gui.ActionSetStatus:       {do: (*App).pageSetStatus, targets: workspaceTargets},
	gui.ActionPresenceOpen:    {do: (*App).pagePresenceOpen, targets: workspaceTargets, quiet: true},
	gui.ActionStatusEmojiList: {do: (*App).pageEmojiList, targets: workspaceTargets, reads: true},

	// Pins and bookmarks, the conversation's search and the order of the
	// direct messages.
	gui.ActionPinsList:   {do: (*App).pagePinsList, targets: channelTargets},
	gui.ActionPinsOpen:   {do: (*App).pagePinsOpen, targets: channelTargets, moves: true},
	gui.ActionDMOrder:    {do: (*App).pageDMOrder, targets: workspaceTargets},
	gui.ActionSearchHere: {do: (*App).pageSearchHere, targets: channelTargets},
	gui.ActionSearchStep: {do: (*App).pageSearchStep, targets: channelTargets},

	// Apps (threadpage_forms_fork.go, threadpage_shortcuts_fork.go,
	// threadpage_apphome_fork.go). A form names itself, team and view,
	// and do checks it is the one open on the page.
	gui.ActionFormSubmit:      {do: (*App).pageFormSubmit, settle: (*threadPage).settleForm, targets: draftTargets, moves: true},
	gui.ActionFormClose:       {do: (*App).pageFormClose, targets: draftTargets, moves: true},
	gui.ActionFormOpenInSlack: {do: (*App).pageFormOpenInSlack, targets: draftTargets, moves: true},
	gui.ActionShortcutList:    {do: (*App).pageShortcutList, settle: (*threadPage).settleShortcuts, targets: threadOrChannelTargets},
	gui.ActionShortcutRun:     {do: (*App).pageShortcutRun, targets: threadOrChannelTargets, moves: true},
	gui.ActionAppHomeTab:      {do: (*App).pageAppHomeTab, targets: workspaceTargets, moves: true},
	gui.ActionAppHomePress:    {do: (*App).pageAppHomePress, settle: (*threadPage).settleAppHomePress, targets: workspaceTargets, moves: true},

	// slk's command line and the draft preview (threadpage_cmdline_fork.go,
	// threadpage_draftpreview_fork.go).
	gui.ActionCommandLine:  {do: (*App).pageCommandLine, targets: workspaceTargets, moves: true},
	gui.ActionDraftPreview: {do: (*App).pageDraftPreview, targets: draftTargets, quiet: true, reads: true, anyCounter: toItsBox},

	// Settings and its theme picker (threadpage_settings_fork.go).
	gui.ActionSetSetting:   {do: (*App).pageSetSetting, targets: settingsTargets, anyCounter: settingsAreNoPlace},
	gui.ActionResetSetting: {do: (*App).pageResetSetting, targets: settingsTargets, anyCounter: settingsAreNoPlace},
	gui.ActionAddTheme:     {do: (*App).pageAddTheme, targets: settingsTargets, anyCounter: settingsAreNoPlace},
	gui.ActionRemoveTheme:  {do: (*App).pageRemoveTheme, targets: settingsTargets, anyCounter: settingsAreNoPlace},

	// Folded messages (threadpage_foldpage_fork.go): the target names
	// the workspace, and the rule its own channel and thread.
	gui.ActionSaveFoldRule:    {do: (*App).pageSaveFoldRule, targets: workspaceTargets, anyCounter: foldRulesAreNoPlace},
	gui.ActionSetFoldRuleOn:   {do: (*App).pageSetFoldRuleOn, targets: workspaceTargets, anyCounter: foldRulesAreNoPlace},
	gui.ActionRemoveFoldRule:  {do: (*App).pageRemoveFoldRule, targets: workspaceTargets, anyCounter: foldRulesAreNoPlace},
	gui.ActionMoveFoldRule:    {do: (*App).pageMoveFoldRule, targets: workspaceTargets, anyCounter: foldRulesAreNoPlace},
	gui.ActionUndoFoldRule:    {do: (*App).pageUndoFoldRule, targets: workspaceTargets, anyCounter: foldRulesAreNoPlace},
	gui.ActionFoldRulePreview: {do: (*App).pageFoldRulePreview, targets: workspaceTargets, quiet: true, reads: true, anyCounter: foldRulesAreNoPlace},
}

// pageActionMoves says act, as the page sent it, may move slk's place:
// its type is marked moves, or it is a send or a reply whose text is a
// slash command (pageSlashCommand), which may open a conversation or an
// app's form. A commit that moves slk's place is a request's only when
// this held as slk took the request (commitThreadPage).
func pageActionMoves(act gui.Action) bool {
	if pageActions[act.Type].moves {
		return true
	}
	switch a := act.Args.(type) {
	case *gui.ChannelMessage:
		return a != nil && pageSlashCommand(a.Text)
	case *gui.Reply:
		return a != nil && pageSlashCommand(a.Text)
	}
	return false
}

// pageMoves is the types of the actions marked moves, sorted, for the
// page's template. A send or a reply moves by its text
// (pageActionMoves), which the page tells by the same rule.
func pageMoves() []string {
	var out []string
	for typ, h := range pageActions {
		if h.moves {
			out = append(out, typ)
		}
	}
	slices.Sort(out)
	return out
}

// pageOutcomesKept is how many of the page's actions slk keeps the
// outcome of, for the page to read.
const pageOutcomesKept = 16

// pageIDsKept is how many of the page's action ids slk remembers taking,
// so an id the page sends again is not done twice after its outcome is
// no longer kept.
const pageIDsKept = 256

// pageOutcome is where an action from the page stands.
type pageOutcome struct {
	gui.Outcome
	// awaits is what settle knows a Pending action's answer by: for a
	// reply, the ts of the placeholder it shows as while it is sent.
	awaits string
	// change names the change a Pending action makes (pageChange, or the
	// action's own), so the same change is refused while it is pending.
	change string
	// writes is how many of a Pending action's writes to the pinned
	// threads' store are still to be answered (pinnedWriteEnded,
	// threadpage_pinnedwrites_fork.go).
	writes int
	// notice is the ID of the pinned notice of the move the action
	// made, 0 for none: a write the store refuses takes it down.
	notice int
}

// changePending says whether an action making change to Slack is still
// pending: a held key or a request sent twice then does it once.
func (p *threadPage) changePending(change string) bool {
	return slices.ContainsFunc(p.outcomes, func(o pageOutcome) bool { return o.State == gui.Pending && o.change == change })
}

// noteOutcome records where an action of the page's stands, for the
// page, and that slk took its id. With pageOutcomesKept kept, the oldest
// that is no longer Pending goes, so a reply waiting on Slack keeps its
// place while actions that settle at once come and go. The outcomes and
// ids of a command from a shell are kept over those counts for as long
// as the command needs them (cli.kept, threadpage_cli_fork.go), so they
// push none of the page's out.
func (p *threadPage) noteOutcome(o pageOutcome) {
	if len(p.outcomes) >= pageOutcomesKept+p.cli.kept {
		i := max(0, slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.State != gui.Pending }))
		p.outcomes = slices.Delete(p.outcomes, i, i+1)
	}
	p.outcomes = append(p.outcomes, o)
	p.outcomesGen++
	if len(p.taken) >= pageIDsKept+p.cli.kept {
		delete(p.takenSet, p.taken[0])
		p.taken = slices.Delete(p.taken, 0, 1)
	}
	if p.takenSet == nil {
		p.takenSet = make(map[string]struct{}, pageIDsKept)
	}
	p.taken = append(p.taken, o.ID)
	p.takenSet[o.ID] = struct{}{}
}

// took reports whether slk took the action id already, among the last
// pageIDsKept.
func (p *threadPage) took(id string) bool {
	_, ok := p.takenSet[id]
	return ok
}

// pageOutcomes is what the page reads its actions' outcomes from.
func (p *threadPage) pageOutcomes() []gui.Outcome {
	out := make([]gui.Outcome, len(p.outcomes))
	for i, o := range p.outcomes {
		out[i] = o.Outcome
		out[i].Reason = pageSafeText(o.Reason)
	}
	return out
}

// settleOutcome ends the oldest Pending outcome that awaits key, as Done
// or, with a reason, as Failed. A key may come again once its outcome
// settled (the same reaction added a second time), so it settles one
// outcome.
func (p *threadPage) settleOutcome(key, failed string) {
	i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.awaits == key && o.State == gui.Pending })
	if key == "" || i < 0 {
		return
	}
	p.outcomes[i].State, p.outcomes[i].Reason = gui.Done, ""
	if failed != "" {
		p.outcomes[i].State, p.outcomes[i].Reason = gui.Failed, failed
	}
	p.outcomesGen++
}

// requestPending reports whether slk still waits on the page's request
// id: its outcome is Pending.
func (p *threadPage) requestPending(id string) bool {
	return slices.ContainsFunc(p.outcomes, func(o pageOutcome) bool { return o.ID == id && o.State == gui.Pending })
}

// settleRequest ends the page's request id, while Pending, as Done: a
// form tied to it opened, which is its last move
// (threadpage_forms_fork.go).
func (p *threadPage) settleRequest(id string) {
	i := slices.IndexFunc(p.outcomes, func(o pageOutcome) bool { return o.ID == id && o.State == gui.Pending })
	if i < 0 {
		return
	}
	p.outcomes[i].State, p.outcomes[i].Reason = gui.Done, ""
	p.outcomesGen++
}

// awaiting reports whether an outcome that awaits key is still Pending.
func (p *threadPage) awaiting(key string) bool {
	return slices.ContainsFunc(p.outcomes, func(o pageOutcome) bool { return o.awaits == key && o.State == gui.Pending })
}

// pageSettles is every action's settle, gathered once: settlePageActions
// runs on every message slk takes while the page is open, and ranging
// over the pageActions map there cost a cursor move about 70 ns.
var pageSettles = func() (s []func(*threadPage, tea.Msg)) {
	for _, act := range pageActions {
		if act.settle != nil {
			s = append(s, act.settle)
		}
	}
	return s
}()

// settlePageActions hands msg to every action that can be Pending.
func (p *threadPage) settlePageActions(msg tea.Msg) {
	for _, settle := range pageSettles {
		settle(p, msg)
	}
}

// reducePageAction does what the page asked, or records why it did not.
// An id slk took already (took) is ignored: the page sends the same id
// again when slk's answer to it was lost, and reads where it stands from
// what slk keeps.
func (a *App) reducePageAction(act gui.Action) tea.Cmd {
	p := &a.threadPage
	if act.Type == gui.ActionLook {
		return a.pageLook(act) // a report, not an action: no outcome, no id kept
	}
	h, ok := pageActions[act.Type]
	if !ok || p.took(act.ID) {
		return nil
	}
	if why := p.refuseOldCounter(act, h); why != "" {
		if !h.quiet {
			p.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: act.ID, State: gui.Refused, Reason: why}})
		}
		return nil
	}
	if why := a.refusePageTarget(act.Target, h.targets); why != "" {
		if !h.quiet {
			p.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: act.ID, State: gui.Refused, Reason: why}})
		}
		return nil
	}
	change := pageChange(act, h)
	if change != "" && p.changePending(change) {
		p.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: act.ID, State: gui.Refused, Reason: sameChangeWaits}})
		return nil
	}
	cmd, out := a.doPageAction(h, act) // threadpage_pinnedwrites_fork.go
	if h.quiet {
		return cmd
	}
	out.ID = act.ID
	if out.State == gui.Pending && out.change == "" {
		out.change = change
	}
	p.noteOutcome(out)
	return a.pageCaused(cmd, act) // threadpage_toasts_fork.go
}

// toItsBox is why a box's own actions take any counter.
const toItsBox = "a draft, and a box's lists, go to the box the target names wherever slk is"

// slkMoved is the reason slk refuses an action that names a counter not
// its present one.
const slkMoved = "slk moved; nothing was sent."

// refuseOldCounter says why slk refuses act before any other check: it
// names a place counter that is not slk's present one (another slk's, an
// old one, or none), so the page chose it where slk no longer is. A row
// with anyCounter takes any.
func (p *threadPage) refuseOldCounter(act gui.Action, h pageAction) string {
	if h.anyCounter != "" || act.PlaceCounter == p.placeCounter() {
		return ""
	}
	return slkMoved
}

// refused is a pageOutcome refusing an action for why.
func refused(why string) pageOutcome {
	return pageOutcome{Outcome: gui.Outcome{State: gui.Refused, Reason: why}}
}

// refusePageTarget says why slk will not act on t, as the page says it,
// or "" when slk still shows it: t's workspace is the active one, its
// thread the one open in the thread panel, and its message, when it
// names one, in that thread. A target with no thread, for an action
// whose targets allow one, names the conversation slk shows instead
// (refuseChannelTarget); an action on conversationTargets names any
// conversation of the workspace's (refuseConversationTarget).
func (a *App) refusePageTarget(t gui.Target, in pageTargets) string {
	switch {
	case in == draftTargets, in == herdrTargets, in == settingsTargets:
		return ""
	case in == conversationTargets:
		return a.refuseConversationTarget(t)
	case in == workspaceTargets:
		return a.refuseWorkspaceTarget(t)
	case in == pinnedTargets:
		return a.refusePinnedTarget(t)
	case in == pinnedSlackTargets:
		return a.refusePinnedSlackTarget(t)
	case in == sidebarTargets:
		return a.refuseSidebarTarget(t) // unpinnedthreads_fork.go
	case in == sidebarSlackTargets:
		return a.refuseSidebarSlackTarget(t)
	case t.TeamID != a.activeTeamID:
		return "slk has switched to another workspace, so nothing was sent."
	case t.ThreadTS == "" && in != threadTargets:
		return a.refuseChannelTarget(t)
	case t.ThreadTS != "" && in == channelTargets:
		return "That is not in the conversation slk shows, so nothing was sent."
	case !a.threadVisible || a.threadPanel.IsEmpty() ||
		t.ChannelID != a.threadPanel.ChannelID() || t.ThreadTS != a.threadPanel.ThreadTS():
		return "This thread is no longer open in slk, so nothing was sent."
	case t.MessageTS != "":
		if _, ok := a.pageMessage(t); !ok {
			return "That message is no longer in the thread, so nothing was sent."
		}
	}
	return ""
}

// pageMessage is the message t names, from the pane slk shows it in: the
// thread panel when t names a thread, the conversation's pane when it
// names none. ok is false when that pane does not hold it. Every action
// on a message finds it here.
func (a *App) pageMessage(t gui.Target) (core.MessageItem, bool) {
	if t.MessageTS == "" {
		return core.MessageItem{}, false
	}
	if t.ThreadTS == "" {
		if a.messagepane == nil {
			return core.MessageItem{}, false
		}
		msgs := a.messagepane.Messages()
		if i := slices.IndexFunc(msgs, func(m core.MessageItem) bool { return m.TS == t.MessageTS }); i >= 0 {
			return msgs[i], true
		}
		return core.MessageItem{}, false
	}
	if p := a.threadPanel.ParentMsg(); p.TS == t.MessageTS {
		return p, true
	}
	replies := a.threadPanel.Replies()
	if i := slices.IndexFunc(replies, func(m core.MessageItem) bool { return m.TS == t.MessageTS }); i >= 0 {
		return replies[i], true
	}
	return core.MessageItem{}, false
}

// pageWhere is what t's message is in, in the words of a refusal.
func pageWhere(t gui.Target) string {
	if t.ThreadTS == "" {
		return "conversation"
	}
	return "thread"
}

// outcomesPart feeds where the page's actions stand.
type outcomesPart struct{ fed uint64 } // the outcomesGen it last fed, plus one; 0: none

func (o *outcomesPart) forget() { o.fed = 0 }

func (o *outcomesPart) feed(a *App) {
	p := &a.threadPage
	if o.fed == p.outcomesGen+1 {
		return
	}
	o.fed = p.outcomesGen + 1
	p.store.SetOutcomes(p.pageOutcomes())
}

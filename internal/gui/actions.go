package gui

import (
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"slices"
	"strings"
)

// Action is one thing the page asks slk to do. It names its target as
// the page showed it, so slk can refuse it when it shows something else
// by the time the action arrives. The page never sends keys: what a key
// does depends on the terminal's mode, focus and selection, which the
// page cannot see.
type Action struct {
	Type string `json:"type"`
	// ID is the page's own name for the action, which its Outcome
	// carries back.
	ID string `json:"id"`
	// PlaceCounter is slk's place counter where the page chose the
	// action, as a commit's place names it: slk refuses an action whose
	// PlaceCounter is not its present one, unless its row says why it
	// may (internal/ui's pageAction.anyCounter).
	PlaceCounter PlaceCounter `json:"place"`
	Target
	// Args is the action's own fields, decoded into the type its row in
	// actionArgs makes: *Reply for a reply.
	Args any `json:"-"`
}

// Target is what an action acts on.
type Target struct {
	TeamID    string `json:"team"`
	ChannelID string `json:"channel"`
	ThreadTS  string `json:"thread"`
	// MessageTS is the message acted on, "" for an action on the thread
	// itself, as a reply is.
	MessageTS string `json:"message"`
}

// actionArgs is every action the page may send, one row each: its type,
// and a new value of the type its own fields decode into. An action
// that is not here is refused before slk sees it.
var actionArgs = map[string]func() any{
	// The boxes, and the thread's place.
	ActionReply:       func() any { return new(Reply) },
	ActionSend:        func() any { return new(ChannelMessage) },
	ActionOpenThread:  func() any { return new(OpenThread) },
	ActionCloseThread: func() any { return new(CloseThread) },
	ActionOlder:       func() any { return new(Older) },
	ActionNewest:      func() any { return new(Newest) },

	// The boxes' text, which is slk's own boxes' text, and their
	// completion lists.
	ActionDraft:        func() any { return new(Draft) },
	ActionCompleteList: func() any { return new(struct{}) },
	ActionDetach:       func() any { return new(Detach) }, // a file's bytes come only by upload (files.go)

	// The channel list.
	ActionOpenConversation: func() any { return new(OpenConversation) },

	// Jump and search.
	ActionJumpList:         func() any { return new(struct{}) },
	ActionJump:             func() any { return new(JumpTo) },
	ActionOpenSearchResult: func() any { return new(OpenSearchResult) },

	// A message, in the thread or the channel.
	ActionReact:      func() any { return new(React) },
	ActionEmojiList:  func() any { return new(struct{}) },
	ActionBeginEdit:  func() any { return new(BeginEdit) },
	ActionEdit:       func() any { return new(Edit) },
	ActionDelete:     func() any { return new(Delete) },
	ActionPress:      func() any { return new(Press) },
	ActionOpenLink:   func() any { return new(OpenLink) },
	ActionLoadImages: func() any { return new(LoadImages) },

	// The message's More menu (more.go, copy.go, openin.go, forward.go,
	// preview.go).
	ActionMessageMore:   func() any { return new(MessageMore) },
	ActionCopy:          func() any { return new(Copy) },
	ActionOpenLinkIn:    func() any { return new(OpenLinkIn) },
	ActionForwardList:   func() any { return new(struct{}) },
	ActionForward:       func() any { return new(ForwardTo) },
	ActionRemovePreview: func() any { return new(RemovePreview) },

	// The views slk shows in place of a conversation (views.go).
	ActionOpenView:           func() any { return new(OpenView) },
	ActionThreadsOpen:        func() any { return new(ThreadsOpen) },
	ActionThreadsMore:        func() any { return new(ThreadsMore) },
	ActionActivityOpen:       func() any { return new(ActivityOpen) },
	ActionActivityRead:       func() any { return new(ActivityRead) },
	ActionActivityUnreadOnly: func() any { return new(ActivityUnreadOnly) },
	ActionDraftsOpen:         func() any { return new(DraftsOpen) },
	ActionDraftsDelete:       func() any { return new(DraftsDelete) },

	// The page's Inbox (inbox.go).
	ActionInboxOpen:  func() any { return new(InboxPick) },
	ActionInboxDone:  func() any { return new(InboxPick) },
	ActionInboxFetch: func() any { return new(struct{}) },

	// Pinned threads and the picker (pinned.go, threadpreview.go).
	ActionPinThread:        func() any { return new(PinThread) },
	ActionPinThreadInPlace: func() any { return new(struct{}) },
	ActionPreviewThread:    func() any { return new(struct{}) },
	ActionUnpinThread:      func() any { return new(UnpinThread) }, // unpinned.go
	ActionSettleThread:     func() any { return new(struct{}) },
	ActionUnsettleThread:   func() any { return new(struct{}) },
	ActionSnoozeThread:     func() any { return new(SnoozeThread) },
	ActionWakeThread:       func() any { return new(struct{}) },
	ActionOpenPinnedThread: func() any { return new(struct{}) },
	ActionUndoThreadMove:   func() any { return new(UndoThreadMove) },
	// Threads listed without a pin (unpinned.go).
	ActionShowThreadFull:      func() any { return new(struct{}) },
	ActionCloseUnpinnedThread: func() any { return new(struct{}) },
	ActionRenameThread:        func() any { return new(RenameThread) }, // pinnedtitles.go
	ActionAutoRenameThread:    func() any { return new(struct{}) },
	ActionSetThreadGroup:      func() any { return new(SetThreadGroup) }, // pinnedgroups.go
	ActionNewThreadGroup:      func() any { return new(NewThreadGroup) },
	ActionEditThreadGroup:     func() any { return new(EditThreadGroup) },
	ActionUngroupThreads:      func() any { return new(UngroupThreads) },
	ActionPlaceThread:         func() any { return new(PlaceThread) }, // pinnedplace.go
	ActionPlaceThreadGroup:    func() any { return new(PlaceThreadGroup) },
	ActionStartSession:        func() any { return new(SessionStart) }, // session.go
	ActionSendToSession:       func() any { return new(SessionPrompt) },
	ActionAnswerSession:       func() any { return new(SessionAnswer) },
	ActionInterruptSession:    func() any { return new(struct{}) },
	ActionStopSession:         func() any { return new(struct{}) },
	ActionSetSessionOption:    func() any { return new(SessionOption) },
	ActionContinueSession:     func() any { return new(SessionStart) },

	// A thread's session options, read before its first session.
	ActionReadSessionOptions: func() any { return new(struct{}) },

	// Read state.
	ActionLook:       func() any { return new(Look) },
	ActionMarkUnread: func() any { return new(MarkUnread) },

	// slk's own commands (commands.go).
	ActionCommand:    func() any { return new(Command) },
	ActionStar:       func() any { return new(Star) },
	ActionHideAuthor: func() any { return new(HideAuthor) },
	ActionHiddenList: func() any { return new(struct{}) },
	ActionUnhide:     func() any { return new(Unhide) },
	// Moving between conversations and workspaces (moves.go,
	// workspaces.go, channelmention.go).
	ActionWalkUnread:           func() any { return new(Walk) },
	ActionWalkMentions:         func() any { return new(Walk) },
	ActionWalkHistory:          func() any { return new(Walk) },
	ActionOpenSlackLink:        func() any { return new(OpenSlackLink) },
	ActionToggleActivity:       func() any { return new(ToggleActivity) },
	ActionSwitchWorkspace:      func() any { return new(SwitchWorkspace) },
	ActionOpenMentionedChannel: func() any { return new(OpenMentionedChannel) },

	// herdr's panes: the page or the terminal full size (paneswitch.go).
	ActionShowPane: func() any { return new(ShowPane) },

	// slk's marks (marks.go).
	ActionSetMark:        func() any { return new(SetMark) },
	ActionSetChannelMark: func() any { return new(SetMark) },
	ActionJumpToMark:     func() any { return new(JumpToMark) },
	ActionBackJump:       func() any { return new(BackJump) },
	ActionDeleteMark:     func() any { return new(DeleteMark) },
	ActionMarksList:      func() any { return new(struct{}) },

	// People (people.go).
	ActionProfile:           func() any { return new(ProfileOf) },
	ActionCopyProfile:       func() any { return new(CopyProfile) },
	ActionPeopleList:        func() any { return new(struct{}) },
	ActionOpenDirectMessage: func() any { return new(OpenDirectMessage) },

	// Your status and presence (presence.go).
	ActionPresence:        func() any { return new(PresenceChoice) },
	ActionSetStatus:       func() any { return new(StatusForm) },
	ActionPresenceOpen:    func() any { return new(struct{}) },
	ActionStatusEmojiList: func() any { return new(struct{}) },

	// Pins and bookmarks (pins.go), the conversation's search
	// (searchhere.go) and the order of the direct messages (listsort.go).
	ActionPinsList:   func() any { return new(struct{}) },
	ActionPinsOpen:   func() any { return new(PinsOpen) },
	ActionDMOrder:    func() any { return new(DMOrder) },
	ActionSearchHere: func() any { return new(SearchHere) },
	ActionSearchStep: func() any { return new(SearchStep) },

	// Apps: their forms, message shortcuts and Home tabs (form.go,
	// shortcuts.go, apphome.go).
	ActionFormSubmit:      func() any { return new(FormSubmit) },
	ActionFormClose:       func() any { return new(FormClose) },
	ActionFormOpenInSlack: func() any { return new(FormClose) },
	ActionShortcutList:    func() any { return new(struct{}) },
	ActionShortcutRun:     func() any { return new(ShortcutRun) },
	ActionAppHomeTab:      func() any { return new(AppHomeTab) },
	ActionAppHomePress:    func() any { return new(AppHomePress) },

	// slk's command line and the draft preview (cmdline.go, draftpreview.go).
	ActionCommandLine:  func() any { return new(CommandLine) },
	ActionDraftPreview: func() any { return new(DraftPreviewAsk) },

	// Settings and its theme picker (settings.go).
	ActionSetSetting:   func() any { return new(SetSetting) },
	ActionResetSetting: func() any { return new(ResetSetting) },
	ActionAddTheme:     func() any { return new(AddThemeFile) },
	ActionRemoveTheme:  func() any { return new(RemoveThemeFile) },

	// Folded messages (foldpage.go).
	ActionSaveFoldRule:    func() any { return new(SaveFoldRule) },
	ActionSetFoldRuleOn:   func() any { return new(SetFoldRuleOn) },
	ActionRemoveFoldRule:  func() any { return new(RemoveFoldRule) },
	ActionMoveFoldRule:    func() any { return new(MoveFoldRule) },
	ActionUndoFoldRule:    func() any { return new(UndoFoldRule) },
	ActionFoldRulePreview: func() any { return new(FoldRulePreviewAsk) },
}

// postedAlone is every action the page posts with no act of the reader's
// behind it, and why. The page refuses every other type unless the
// reader's own key or click is being handled, or the request answers one
// of his whose token is still live (page.js, slk.post): an action added to
// actionArgs is guarded until it is listed here.
//
// It is what the page may send with no act of the reader's: reads; the
// page's own saves (draft writes slk's box for that conversation, which
// slk's draft sync then saves to Slack, as the terminal's box does); and
// what the reader sees (look marks read what the page shows, as the
// terminal's focus does). internal/ui's
// TestPostedAloneOnlyReadsSavesOrReportsWhatTheReaderSees posts each with
// real arguments and fails on what its kind may not do.
var postedAlone = map[string]string{
	ActionDraft:           "a box's text is saved as it changes, after a pause, and when the page goes away",
	ActionLook:            "what the reader sees is reported as the page scrolls and draws, on a heartbeat, and when the page goes away",
	ActionOlder:           "older messages are asked for when the stream scrolls to its top, by any means",
	ActionNewest:          "the newest messages are asked for when the stream scrolls back to its end, by any means",
	ActionCompleteList:    "an open completion list asks again when slk empties the complete part (it let the lists go, as on a reconnect), and a box asks which names in its text are mentions as the text arrives or its typing pauses",
	ActionDraftPreview:    "the draft preview asks again a moment after the reader stops typing, and when the page changes the box's text (a send that empties it, slk's box)",
	ActionInboxFetch:      "the Inbox reads the feed again when slk says the activity changed",
	ActionThreadsMore:     "the Threads view asks for more rows when its end scrolls into view, by any means",
	ActionJumpList:        "an open Jump asks again when slk empties the jump part (it let the list go, as on a reconnect)",
	ActionEmojiList:       "an open emoji picker asks again when slk empties the emoji part (it let the list go, as on a reconnect)",
	ActionStatusEmojiList: "the status's emoji picker asks again when slk empties the emoji part, as a message's picker does",
	ActionPreviewThread:   "the picker's preview asks for the thread under its cursor once the cursor rests there for 150 ms",
	ActionFoldRulePreview: "the dialog of Folded messages counts again a moment after the reader stops typing a condition's words",
}

// PostedAloneTypes is postedAlone's types, sorted, for the page's template.
func PostedAloneTypes() []string {
	types := make([]string, 0, len(postedAlone))
	for t := range postedAlone {
		types = append(types, t)
	}
	slices.Sort(types)
	return types
}

// Outcome is where an action the page sent stands, as the page shows it
// near where the user acted.
type Outcome struct {
	ID    string // the Action's
	State OutcomeState
	// Reason says, in a sentence, why a Refused or Failed action did
	// nothing.
	Reason string
	// Copied is what a copy put on slk's clipboard, for the page to put
	// on the browser's: slk gui has no terminal to copy through.
	Copied string
	// Made is what the action made, for the page to show in the commit
	// that settles it: the theme add-theme saved, as GET themes gives
	// one, without its css (pagethemes.go).
	Made string
	// Blocks says a Failed action fails the same way from now on (Slack
	// no longer takes an edit of the message): the page turns the action
	// off where he would press it again, as a conversation that takes no
	// message turns its box off (Box.Blocked).
	Blocks bool
}

// OutcomeState is an Outcome's progress.
type OutcomeState string

const (
	Pending OutcomeState = "pending" // slk did it and waits on Slack's answer, or on its own store's; a reply shows as sending
	Done    OutcomeState = "done"
	Refused OutcomeState = "refused" // slk did nothing: what the page showed is gone, or slk could not
	Failed  OutcomeState = "failed"  // Slack, or slk's store, did not take it
)

const partOutcomes = "outcomes"

// SetOutcomes renders where the page's actions stand, oldest first, into
// the outcomes part and keeps it when it differs from the one held.
func (s *Store) SetOutcomes(os []Outcome) {
	emptied := s.since()
	s.keep(emptied, s.render(partOutcomes, "the outcomes", func() (string, map[string]imageRef) { return renderOutcomes(os), nil }))
}

// renderOutcomes is the outcomes part: data for the page's script, never
// shown as it is.
func renderOutcomes(os []Outcome) string {
	var b strings.Builder
	b.WriteString(`<div>`)
	for _, o := range os {
		copied := ""
		if o.Copied != "" {
			copied = ` data-copied="` + esc(o.Copied) + `"`
		}
		made := ""
		if o.Made != "" {
			made = ` data-made="` + esc(o.Made) + `"`
		}
		blocks := ""
		if o.Blocks {
			blocks = ` data-blocks="1"`
		}
		fmt.Fprintf(&b, `<i data-id="%s" data-state="%s"%s%s%s>%s</i>`, esc(o.ID), esc(string(o.State)), copied, made, blocks, esc(o.Reason))
	}
	b.WriteString(`</div>`)
	return b.String()
}

const (
	// actionQueue is how many actions wait for slk at most; past it the
	// page is told slk is busy.
	actionQueue = 32
	// maxActionBody holds a Slack message (40,000 characters at most)
	// in any UTF-8 with room to spare.
	maxActionBody = 1 << 20
	maxActionID   = 64
)

// Actions delivers the page's actions in the order they arrived.
func (s *Server) Actions() <-chan Action { return s.actions }

// action queues one action from the page: 202 once queued, 503 when the
// queue is full. It reads nothing of slk's state; slk checks the action
// against its own when it takes it.
func (s *Server) action(w http.ResponseWriter, r *http.Request) {
	if code, why := s.refuseWrite(r); code != 0 {
		http.Error(w, why, code)
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxActionBody))
	var act Action
	if err == nil {
		err = json.Unmarshal(body, &act)
	}
	if err != nil {
		http.Error(w, "The page sent something slk could not read.", http.StatusBadRequest)
		return
	}
	newArgs, ok := actionArgs[act.Type]
	if !ok || act.ID == "" || len(act.ID) > maxActionID {
		http.Error(w, "The page asked for something slk does not do.", http.StatusBadRequest)
		return
	}
	act.Args = newArgs()
	if err := json.Unmarshal(body, act.Args); err != nil {
		http.Error(w, "The page sent something slk could not read.", http.StatusBadRequest)
		return
	}
	select {
	case s.actions <- act:
		w.WriteHeader(http.StatusAccepted)
	default:
		http.Error(w, "slk is busy. Try again in a moment.", http.StatusServiceUnavailable)
	}
}

// refuseWrite is the status and reason a write is refused with, or 0
// when it passes every check. The token in the path keeps out anyone
// without the URL; these keep out other pages in the same browser and
// DNS rebinding, even with it:
//   - Host must name this server as the page's URL does (rebinding),
//     which behind a relay is the relay's address, not the listener's.
//   - The request must come from the page's own origin: Origin says so,
//     or, with no Origin, Sec-Fetch-Site does.
//   - The body must be JSON, which no other page can send here without
//     a CORS preflight, and the server answers none.
func (s *Server) refuseWrite(r *http.Request) (int, string) {
	return s.refuseWriteOf(r, "application/json")
}

// refuseWriteOf is refuseWrite for a body of mediaType, which must be
// one no other page can send without a preflight: not a form, not
// multipart/form-data and not text/plain (files.go sends a file's bytes
// as application/octet-stream).
func (s *Server) refuseWriteOf(r *http.Request, mediaType string) (int, string) {
	self := s.public
	app := s.isApp(r.Host) // the app's host: Origin is always required (apphost.go)
	if app {
		self = s.app
	}
	if r.Host != self && !app {
		return http.StatusForbidden, "Wrong host."
	}
	switch origin := r.Header.Get("Origin"); {
	case origin == "http://"+self:
	case origin == "" && !app && r.Header.Get("Sec-Fetch-Site") == "same-origin":
	default:
		return http.StatusForbidden, "Only the thread page may write."
	}
	if mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type")); err != nil || mt != mediaType {
		if mediaType == "application/octet-stream" {
			return http.StatusUnsupportedMediaType, "The page sends a file as its bytes only."
		}
		return http.StatusUnsupportedMediaType, "The page writes JSON only."
	}
	return 0, ""
}

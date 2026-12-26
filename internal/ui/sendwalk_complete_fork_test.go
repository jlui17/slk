package ui

import (
	"go/ast"
	"go/parser"
	"go/printer"
	"go/token"
	"os"
	"reflect"
	"slices"
	"sort"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/compose"
)

// The tests that keep the send walk (sendwalk_fork_test.go) whole. The
// walk can only hold what it makes moves for; each test here reads the
// code for a kind of thing the walk must know (a place that sends, a
// call to Slack, an action of the page, a field of the drafts' state)
// and fails on one that has no row below. A row says which move of the
// walk covers it, or, under "left out:", why the walk does not.

const swLeftOut = "left out: "

// sendWalkSendSites is every place in internal/ui that carries text he
// typed towards Slack, as "function: what it does there".
var sendWalkSendSites = map[string]string{
	// The terminal's Enter.
	"handleInsertMode: makes a SendMessageMsg":     "swEnter in the conversation's box",
	"handleInsertMode: makes a SendThreadReplyMsg": "swEnter and swAltEnter in the thread's box",
	"handleInsertMode: calls noteDraftSent":        "swEnter: checkQuiet holds Slack's draft to the box after it",
	"handleInsertMode: calls submitEdit":           "swEnter in an edit (swBeginEdit)",
	"submitEdit: makes a EditMessageMsg":           "swEnter in an edit",
	"reduceSend: calls reduceSendMessage":          "swEnter and swPageSend: the update loop's way to the call",
	"reduceSendMessage: calls messageSvc.Send":     "swEnter and swPageSend: the fake Slack's post",
	"reduceSend: calls messageSvc.Edit":            "swEnter in an edit and swPageEdit: the fake Slack's edit",
	"reduceThreads: calls threads.SendReply":       "swEnter and swPageSend in the thread: the fake Slack's post",

	// The page's sends: slk sends only what its own box holds.
	"pageSend: calls pageCompose":           "swPageSend and swPageResend",
	"pageSend: makes a SendMessageMsg":      "swPageSend",
	"pageSend: calls reduceSend":            "swPageSend",
	"pageReply: calls pageCompose":          "swPageSend and swPageResend in the thread",
	"pageReply: makes a SendThreadReplyMsg": "swPageSend in the thread",
	"pageReply: calls reduceThreads":        "swPageSend in the thread",
	"pageCompose: calls noteDraftSent":      "swPageSend: checkQuiet holds Slack's draft to the box after it",
	"pageEdit: makes a EditMessageMsg":      "swPageEdit",
	"pageEdit: calls reduceSend":            "swPageEdit",

	// Text that leaves the box another way.
	"handleInsertMode: calls trySlashCommand":       swLeftOut + "a slash command: no word of the walk begins with a slash",
	"pageSlash: calls trySlashCommand":              swLeftOut + "a slash command from the page's box, as above",
	"trySlashCommand: calls runRemoteCommand":       swLeftOut + "a slash command, as above",
	"runRemoteCommand: calls svc.Run":               swLeftOut + "a slash command, as above",
	"offerTypedBack: calls OfferDraft":              swLeftOut + "a slash command that did not run gives the text back to its box",
	"handleInsertMode: calls submitWithAttachments": swLeftOut + "a send with files: the walk attaches none",
	"pageUpload: calls submitWithAttachments":       swLeftOut + "the page's send with files, as above",
	"submitWithAttachments: calls files.Upload":     swLeftOut + "a send with files, as above",
	"reduceNewMessagePicker: calls OfferDraft":      swLeftOut + "the text a new-message picker hands to the box: the walk opens no picker",
	"pageConversationOpened: calls OfferDraft":      swLeftOut + "the same, from the page's people picker",

	// No text he typed.
	"pageDelete: calls reduceSend":          swLeftOut + "deletes a message",
	"pageJump: calls reduceThreads":         swLeftOut + "opens a thread",
	"pageViews: calls reduceThreads":        swLeftOut + "loads the Threads view",
	"handleAppShortcutsMode: calls svc.Run": swLeftOut + "runs a shortcut of an app",
	"pageShortcutRun: calls svc.Run":        swLeftOut + "the same, from the page",
}

// swSendLiterals are the messages that ask slk to send or to save an
// edit, swSendCalls the calls that hand text to Slack or note it sent,
// by the selector as the code writes it.
var (
	swSendLiterals = []string{"SendMessageMsg", "SendThreadReplyMsg", "EditMessageMsg"}
	swSendCalls    = []string{
		"messageSvc.Send", "messageSvc.Edit", "threads.SendReply", "files.Upload", "svc.Run",
		"noteDraftSent", "submitEdit", "submitWithAttachments", "pageCompose", "reduceSend", "reduceSendMessage", "reduceThreads",
		"trySlashCommand", "runRemoteCommand", "OfferDraft",
	}
)

// swSendSitesIn reads dir's Go files that are not tests and returns every
// send site, as sendWalkSendSites names them, with the file it is in.
func swSendSitesIn(t *testing.T, dir string) map[string]string {
	t.Helper()
	fset := token.NewFileSet()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]string{}
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".go") || strings.HasSuffix(e.Name(), "_test.go") {
			continue
		}
		file := e.Name()
		parsed, err := parser.ParseFile(fset, dir+"/"+file, nil, parser.SkipObjectResolution)
		if err != nil {
			t.Fatal(err)
		}
		for _, d := range parsed.Decls {
			// A function, or a reducer kept in a variable (reduceSend).
			var name string
			var body ast.Node
			switch d := d.(type) {
			case *ast.FuncDecl:
				name, body = d.Name.Name, d.Body
			case *ast.GenDecl:
				if d.Tok == token.VAR && len(d.Specs) == 1 {
					if spec := d.Specs[0].(*ast.ValueSpec); len(spec.Values) == 1 {
						name, body = spec.Names[0].Name, spec.Values[0]
					}
				}
			}
			if body == nil || reflect.ValueOf(body).IsNil() {
				continue
			}
			ast.Inspect(body, func(n ast.Node) bool {
				switch n := n.(type) {
				case *ast.CompositeLit:
					if id, ok := n.Type.(*ast.Ident); ok && slices.Contains(swSendLiterals, id.Name) {
						found[name+": makes a "+id.Name] = file
					}
				case *ast.CallExpr:
					var b strings.Builder
					printer.Fprint(&b, fset, n.Fun)
					sel := b.String()
					for _, c := range swSendCalls {
						if sel == c || strings.HasSuffix(sel, "."+c) {
							found[name+": calls "+c] = file
						}
					}
				}
				return true
			})
		}
	}
	return found
}

// TestSendWalk_KnowsEverySendSite fails when internal/ui gains a place
// that sends, saves an edit, or notes a draft sent, and the walk has no
// row for it.
func TestSendWalk_KnowsEverySendSite(t *testing.T) {
	found := swSendSitesIn(t, ".")
	var names []string
	for site := range found {
		names = append(names, site)
	}
	sort.Strings(names)
	for _, site := range names {
		if _, ok := sendWalkSendSites[site]; !ok {
			t.Errorf("internal/ui/%s has a way to send that the send walk does not know: %s.\nGive the walk a move that goes through it (swWorld.do in internal/ui/sendwalk_fork_test.go, with what the model expects), and add the row %q to sendWalkSendSites in internal/ui/sendwalk_complete_fork_test.go naming that move. If it carries no text he typed, the row says \"left out: \" and why.", found[site], site, site)
		}
	}
	for site := range sendWalkSendSites {
		if _, ok := found[site]; !ok {
			t.Errorf("sendWalkSendSites lists %q, which internal/ui no longer has: take the row out (internal/ui/sendwalk_complete_fork_test.go), and the move that covered it if nothing else needs it", site)
		}
	}
}

// sendWalkServiceCalls is every call to Slack of the services a send or
// a draft goes through.
var sendWalkServiceCalls = map[string]string{
	"MessageServiceFuncs.Send":             swLeftOut + "names no workspace: slk's sends go through SendIn",
	"MessageServiceFuncs.SendIn":           "the fake Slack's post (swSlack.take), in the workspace the call names",
	"MessageServiceFuncs.Edit":             swLeftOut + "names no workspace: slk's edits go through EditIn",
	"MessageServiceFuncs.EditIn":           "the fake Slack's edit, in the workspace the call names",
	"MessageServiceFuncs.Forward":          swLeftOut + "forwards a message that exists: no text he typed",
	"MessageServiceFuncs.Delete":           swLeftOut + "deletes a message: no text he typed",
	"MessageServiceFuncs.DeleteIn":         swLeftOut + "deletes a message: no text he typed. TestCallsNameTheWorkspaceHeIsIn holds its workspace",
	"MessageServiceFuncs.RemoveAttachment": swLeftOut + "removes a preview from a message: no text he typed",
	"MessageServiceFuncs.MarkUnread":       swLeftOut + "read state",
	"MessageServiceFuncs.Permalink":        swLeftOut + "reads",
	"MessageServiceFuncs.Preview":          swLeftOut + "reads",
	"ThreadServiceFuncs.SendReply":         swLeftOut + "names no workspace: slk's replies go through SendReplyIn",
	"ThreadServiceFuncs.SendReplyIn":       "the fake Slack's post, with a thread, in the workspace the call names",
	"ThreadServiceFuncs.Fetch":             swLeftOut + "reads",
	"ThreadServiceFuncs.CacheRead":         swLeftOut + "reads",
	"ThreadServiceFuncs.Mark":              swLeftOut + "read state",
	"ThreadServiceFuncs.ListFetch":         swLeftOut + "reads",
	"ThreadServiceFuncs.ThreadLastRead":    swLeftOut + "reads",
	"DraftServiceFuncs.Load":               "the fake Slack's list of the drafts (swList)",
	"DraftServiceFuncs.Save":               "the fake Slack's save (the draft tick, swTick)",
	"DraftServiceFuncs.Discard":            "the fake Slack's discard (the draft tick after swClear)",
	"DraftServiceFuncs.Delete":             swLeftOut + "deletes a draft he picked in the Drafts view, by its id: the walk opens no view (its fake Slack answers the call all the same)",
	"CommandServiceFuncs.Run":              swLeftOut + "a slash command: no word of the walk begins with a slash",
	"CommandServiceFuncs.List":             swLeftOut + "reads",
}

// TestSendWalk_KnowsEveryServiceCall fails when a service a send or a
// draft goes through gains a call the walk's fake Slack does not answer.
func TestSendWalk_KnowsEveryServiceCall(t *testing.T) {
	found := map[string]bool{}
	for _, funcs := range []any{core.MessageServiceFuncs{}, core.ThreadServiceFuncs{}, core.DraftServiceFuncs{}, core.CommandServiceFuncs{}} {
		typ := reflect.TypeOf(funcs)
		for i := range typ.NumField() {
			name := typ.Name() + "." + typ.Field(i).Name
			found[name] = true
			if _, ok := sendWalkServiceCalls[name]; !ok {
				t.Errorf("core.%s is a call the send walk does not know.\nIf it carries text he typed or changes a draft, give the walk's fake Slack an answer for it (swWorld.boot and swSlack.take in internal/ui/sendwalk_fork_test.go) and a move that makes slk call it; then add the row %q to sendWalkServiceCalls in internal/ui/sendwalk_complete_fork_test.go. If it does neither, the row says \"left out: \" and why.", name, name)
			}
		}
	}
	for name := range sendWalkServiceCalls {
		if !found[name] {
			t.Errorf("sendWalkServiceCalls lists %q, which core no longer has: take the row out (internal/ui/sendwalk_complete_fork_test.go)", name)
		}
	}
}

// sendWalkPageActions is the page's actions that carry text he typed or
// change a box. Every other action of pageActions needs a row in
// sendWalkPageActionsLeftOut.
var sendWalkPageActions = map[string]string{
	"reply": "swPageSend and swPageResend in the thread",
	"send":  "swPageSend and swPageResend",
	"draft": "swPageType",
	"edit":  "swPageEdit",
}

// sendWalkPageActionsLeftOut is the page's other actions, by why the
// walk makes no move for them.
var sendWalkPageActionsLeftOut = map[string][]string{
	"text he typed that leaves the box another way (sendWalkSendSites says why each is left out)": {
		"attach", "detach", "begin-edit", "draft-preview", "complete-list",
	},
	"a draft deleted from the Drafts view, by its id: the walk opens no view (TestSendWalk_KnowsEveryServiceCall, DraftServiceFuncs.Delete)": {
		"drafts-delete",
	},
	"text he typed that is no message: a status, a form of an app, a search, a name, a line of slk's command line": {
		"set-status", "form-submit", "search-here", "search-step", "rename-thread", "new-thread-group", "edit-thread-group", "command-line",
	},
	"what goes to a Claude Code session, not to Slack": {
		"start-session", "send-to-session", "answer-session", "continue-session", "interrupt-session", "stop-session",
		"set-session-option", "read-session-options",
	},
	"a setting of slk's, or a theme file in slk's own folder: nothing of it goes to Slack": {
		"set-setting", "reset-setting", "add-theme", "remove-theme",
	},
	"a rule of Folded messages, which changes how this page draws a message: nothing of it goes to Slack": {
		"save-fold-rule", "set-fold-rule-on", "remove-fold-rule", "move-fold-rule", "undo-fold-rule", "fold-rule-preview",
	},
	"it reads, or moves what slk shows, or changes something that is no text of his": {
		"activity-open", "activity-read", "activity-unread-only", "apphome-press", "apphome-tab", "auto-rename-thread",
		"back-jump", "close-thread", "command", "copy", "copy-profile", "delete", "delete-mark", "dm-order",
		"drafts-open", "emoji-list", "form-close", "form-open-in-slack", "forward", "forward-list", "hidden-list",
		"hide-author", "inbox-done", "inbox-fetch", "inbox-open", "jump", "jump-list", "jump-to-mark", "load-images",
		"mark-unread", "marks-list", "message-more", "newest", "older", "open-conversation", "open-direct-message",
		"open-link", "open-link-in", "open-mentioned-channel", "open-pinned-thread", "open-search-result",
		"open-slack-link", "open-thread", "open-view", "people-list", "pin-thread", "pin-thread-in-place", "pins-list", "pins-open",
		"place-thread", "place-thread-group", "show-thread-full", "close-unpinned-thread",
		"presence", "presence-open", "press", "preview-thread", "profile", "react", "remove-preview", "set-channel-mark",
		"set-mark", "set-thread-group", "settle-thread", "shortcut-list", "shortcut-run", "show-pane", "snooze-thread",
		"star", "status-emoji-list", "switch-workspace", "threads-more", "threads-open", "toggle-activity",
		"undo-thread-move", "ungroup-threads", "unhide-author", "unpin-thread", "unsettle-thread", "wake-thread",
		"walk-history", "walk-mentions", "walk-unread",
	},
}

// TestSendWalk_KnowsEveryPageAction fails when the page gains an action
// and nothing says whether it carries text he typed. An action that
// sends is also caught where it sends (TestSendWalk_KnowsEverySendSite).
func TestSendWalk_KnowsEveryPageAction(t *testing.T) {
	out := map[string]bool{}
	for _, names := range sendWalkPageActionsLeftOut {
		for _, name := range names {
			if out[name] {
				t.Errorf("sendWalkPageActionsLeftOut names %q twice: keep one", name)
			}
			out[name] = true
		}
	}
	for name := range pageActions {
		_, walked := sendWalkPageActions[name]
		switch {
		case !walked && !out[name]:
			t.Errorf("the page's action %q is one the send walk does not know.\nIf it carries text he typed into a box, changes a box, or sends, give the walk a move that posts it (see swPageSend in swWorld.do, internal/ui/sendwalk_fork_test.go) and add it to sendWalkPageActions in internal/ui/sendwalk_complete_fork_test.go. If it does none of these, add it to sendWalkPageActionsLeftOut there, under the reason that fits.", name)
		case walked && out[name]:
			t.Errorf("the page's action %q is in both sendWalkPageActions and sendWalkPageActionsLeftOut: keep one", name)
		}
	}
	for name := range sendWalkPageActions {
		if _, ok := pageActions[name]; !ok {
			t.Errorf("sendWalkPageActions lists %q, which is no action of the page: take the row out (internal/ui/sendwalk_complete_fork_test.go)", name)
		}
	}
	for name := range out {
		if _, ok := pageActions[name]; !ok {
			t.Errorf("sendWalkPageActionsLeftOut lists %q, which is no action of the page: take it out (internal/ui/sendwalk_complete_fork_test.go)", name)
		}
	}
}

// sendWalkDraftState is every field of the state a draft or an edit
// lives in, with what in the walk reads it or moves it.
var sendWalkDraftState = map[string]string{
	// internal/ui's draftSync: what slk believes Slack holds.
	"draftSync.ticking":         "swTick stands in for the timer",
	"draftSync.loaded":          "swList and swSwitchLand: a workspace's first list",
	"draftSync.synced":          "checkQuiet: Slack's draft of each conversation is what its box holds; a send Slack refuses, then swClear and swOpenConv: Slack's draft of the text goes too (sendWalkFixed)",
	"draftSync.observed":        "swTick: the box he types in is saved once he has paused",
	"draftSync.inflight":        "swLetIn of a save: a list that lands while one is on its way",
	"draftSync.wire":            "a send refused while he is in another workspace, then swRestart: the text put back is saved (sendWalkFixed)",
	"draftSync.gen":             "swEnter and swClear while a save is on its way: its late answer is dropped",
	"draftSync.retry":           "swLetIn of a save Slack refuses, then swTick with seventy seconds",
	"draftSync.handsOff":        "TestSendWalk_AListDuringASendStillLiftsHandsOff sets it: the fake Slack has no draft slk may not write over",
	"draftSync.rows":            swLeftOut + "the Drafts view's rows: the walk opens no view",
	"draftSync.seq":             "swList after a move of his: a list issued before it does not undo it",
	"draftSync.touched":         "the same, per conversation; the fixed breach of sendWalkFixed turns on it",
	"draftSync.deletedAt":       swLeftOut + "a draft deleted in the Drafts view",
	"draftSync.deleting":        swLeftOut + "the same",
	"draftSync.unknown":         swLeftOut + "set only by a failed delete in the Drafts view",
	"draftSync.loadRetry":       "swLetIn of a list Slack refuses",
	"draftSync.loadSeq":         "swDeliver of two lists in either order",
	"draftSync.lastLoadApplied": "the same",
	"draftSends.onTheirWay":     "swList between swEnter and the answer to its send (sendWalkFixed)",
	"draftSends.echoes":         "swEcho between swEnter and an answer with an error: the message shows and the text is not put back",
	"draftSends.failed":         "swEcho after an answer with an error: the text put back leaves the box again",
	"draftSends.owed":           swLeftOut + "a message of his no answer accounted for: every word of the walk reads as it was sent, and its fake Slack has no other device. TestOwnMessageDuringASend_ShowsOnceTheSendIsAnswered holds it",
	"draftSends.gone":           "two slks: a list that no longer shows the draft the other slk sent, with what he typed on in the box (TestSendWalk_TwoSlksInEveryOrder)",
	"draftSends.goneDrafts":     swLeftOut + "a count that names each gone draft slk keeps",
	"draftSends.slackClock":     "swWorld.boot sets it to the fake Slack's clock at every read; TestSlackClock_ReadsSlacksTimeFromStampsHeardAsTheyWereMade and TestShownEcho_WithNoStampOfSlacksHeardTheTextStays hold the rest",
	// One send on its way, and one Slack refused.
	"draftSend.key":         "swList between swEnter and the answer to its send: the box the list leaves alone",
	"draftSend.localTS":     "two swEnter in one conversation, the second answered first: each answer ends its own send (sendWalkFixed)",
	"draftSend.text":        "a send Slack refuses: the text that goes back in its box",
	"draftSend.page":        "swPageSend that Slack refuses: the page puts its own text back, and slk's box stays as it is",
	"draftSend.back":        "swEnter on a box that holds a failed send's text, swEcho of that send, then a refusal: the text Slack has stays out of the box (sendWalkFixed)",
	"draftSend.carries":     "swEnter on a failed send's text, then a word that begins as it does sent and refused, then swEcho of the first: the word stays whole (sendWalkFixed)",
	"draftSend.since":       "swReconnect after an answer with an error: Slack made the message slk loads after he pressed Enter, and the text leaves the box (sendWalkFixed); TestShownEcho_AnEarlierMessageOfHisThePaneDidNotShowAtEnterIsNotTheEcho holds the other side",
	"draftSend.notIts":      swLeftOut + "a message that reads as two sends do: every word of the walk is typed once. TestShownEcho_TheMessageOfAnotherSendIsNotTheEchoAlsoOnceSelfSendForgotIt holds it",
	"failedSend.draftSend":  "swEcho after an answer with an error: the send the echo is of",
	"failedSend.put":        "swType after an answer with an error, then swEcho: the text put back leaves the box and what he typed stays",
	"failedSend.left":       "swClear on the text put back, swType of a word that begins as it did, then swEcho: the word is his and stays whole (sendWalkFixed)",
	"failedSend.rides":      "swEnter on a box that holds a failed send's text, swEcho of that send, then a refusal: the text Slack has stays out of the box (sendWalkFixed)",
	"failedSend.gone":       "two slks: a draft the other slk sent, typed on here; its text leaves the box when its message shows (TestSendWalk_TwoSlksInEveryOrder)",
	"failedSend.savedAgain": "TestDraftSentElsewhere_ADraftSlkMadeOfTheSentTextGoesWithIt",
	// The terminal's saves of an edit that Slack has yet to answer.
	"editSaves.onTheirWay": "two swEnter in one edit, the first answered while the second is on its way: the edit stays open (sendWalkFixed)",
	"editSaves.open":       "swEnter in an edit, swEsc, swBeginEdit: the answer to the first edit's save leaves the second open (sendWalkFixed)",
	"editSaves.saved":      "the same: the edit begun again has sent no save",
	"editSaves.text":       "swType between swEnter in an edit and the answer: the edit stays open with what he typed",
	"editSaves.refused":    "two swEnter in one edit, the second refused and its answer heard first: the first save's answer leaves the edit open (sendWalkFixed)",
	"editSaves.openedWith": "swBeginEdit, then swEnter: the edit closes and Slack gets no save (checkEdit, and checkCalls for the save); with swType between them the save goes out",
	"editSaves.picks":      swLeftOut + "a name picked from a picker: the walk types words and picks none. TestEditNamePickedSinceItOpened_EnterSaves holds it",

	// An edit in the terminal.
	"editController.active":       "checkEdit",
	"editController.channelID":    "checkEdit: the edit stays the edit of the message he began it on",
	"editController.ts":           "checkEdit",
	"editController.panel":        "checkEdit",
	"editController.stashedDraft": "checkBoxes reads the box's text from it while an edit is open",

	// A box of a composer, and Slack's record of a draft.
	"Slot.TeamID":              "checkPlace and checkBoxes: a box is its workspace's, conversation's and thread's",
	"Slot.ChannelID":           "the same",
	"Slot.ThreadTS":            "the same",
	"Slot.Text":                "checkBoxes",
	"Slot.Visible":             "checkPlace: the box he sees is the box of the place he is in",
	"DraftKey.TeamID":          "the two workspaces of the walk share the conversation C1",
	"DraftKey.ChannelID":       "checkBoxes",
	"DraftKey.ThreadTS":        "checkBoxes",
	"Draft.ID":                 "the fake Slack's drafts have one",
	"Draft.Key":                "checkQuiet",
	"Draft.Text":               "checkQuiet",
	"Draft.Updated":            "the fake Slack stamps it with its own clock, between the messages it took before and after: the message that sends a draft is newer than the draft (TestSendWalk_TwoSlksInEveryOrder)",
	"Draft.Scheduled":          swLeftOut + "a scheduled message is no box's draft (Draft.Writable)",
	"Draft.FileCount":          swLeftOut + "a draft with files is no box's draft (Draft.Writable)",
	"Draft.Saved":              swLeftOut + "a draft kept with Save as draft is no box's draft (Draft.Writable)",
	"DraftSaveResult.Draft":    "the fake Slack's answer to a save",
	"DraftSaveResult.Replaced": "TestSendWalk_ASaveAfterAnotherSlkSentTheDraftWritesOverItsNewOne: the toast of the slk whose save wrote over another slk's draft",
	"DraftChange.Key":          "swRestart: what the quit saves",
	"DraftChange.Text":         "swRestart",
	"DraftChange.Edited":       swLeftOut + "a time Slack orders devices by: the walk has one device",
}

// TestSendWalk_KnowsEveryFieldOfADraft fails when the state a draft or
// an edit lives in gains a field the walk has no word on.
func TestSendWalk_KnowsEveryFieldOfADraft(t *testing.T) {
	found := map[string]bool{}
	for _, v := range []any{draftSync{}, draftSends{}, draftSend{}, failedSend{}, editController{}, editSaves{}, compose.Slot{}, core.Draft{}, core.DraftKey{}, core.DraftSaveResult{}, core.DraftChange{}} {
		typ := reflect.TypeOf(v)
		for i := range typ.NumField() {
			name := typ.Name() + "." + typ.Field(i).Name
			found[name] = true
			if _, ok := sendWalkDraftState[name]; !ok {
				t.Errorf("%s.%s is a field of a draft's state the send walk does not know.\nSay in sendWalkDraftState (internal/ui/sendwalk_complete_fork_test.go) which sentence of the walk reads it or which move changes it; if none does, give the walk one (swWorld.check and swWorld.do in internal/ui/sendwalk_fork_test.go) or write \"left out: \" and why.", typ.PkgPath(), name)
			}
		}
	}
	for name := range sendWalkDraftState {
		if !found[name] {
			t.Errorf("sendWalkDraftState lists %q, which is no longer a field: take the row out (internal/ui/sendwalk_complete_fork_test.go)", name)
		}
	}
}

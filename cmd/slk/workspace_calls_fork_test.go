package main

import (
	"errors"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/ui"
)

// A call for a workspace that was removed since the key answers with an
// error, so slk says so and stops waiting for the answer. Upstream's
// edit, delete and upload answer nothing there.
func TestCallsInAWorkspaceThatIsGoneAnswerWithAnError(t *testing.T) {
	router := newWorkspaceRouter()
	if got, ok := sendIn(router, "")("T1", "C1", "hello").(ui.MessageSendFailedMsg); !ok || got.ChannelID != "C1" || got.Reason != errWorkspaceGone.Error() {
		t.Errorf("the send answered %+v, want it failed, with the reason", got)
	}
	if got, ok := sendReplyIn(router, "")("T1", "C1", "1.0", "hello", false).(ui.ThreadReplySendFailedMsg); !ok || got.ChannelID != "C1" || got.ThreadTS != "1.0" || got.Reason != errWorkspaceGone.Error() {
		t.Errorf("the reply answered %+v, want it failed, with the reason", got)
	}
	if got, ok := editIn(router)("T1", "C1", "1.0", "changed").(ui.MessageEditedMsg); !ok || got.ChannelID != "C1" || got.TS != "1.0" || !errors.Is(got.Err, errWorkspaceGone) {
		t.Errorf("the edit answered %+v, want it refused, with the reason", got)
	}
	if got, ok := deleteIn(router)("T1", "C1", "1.0").(ui.MessageDeletedMsg); !ok || got.ChannelID != "C1" || got.TS != "1.0" || !errors.Is(got.Err, errWorkspaceGone) {
		t.Errorf("the delete answered %+v, want it refused, with the reason", got)
	}
	upload := uploadIn(router, func(tea.Msg) { t.Error("the upload said how far it was, with no workspace to upload to") })
	if got, ok := upload("T1", "C1", "", "look", nil)().(ui.UploadResultMsg); !ok || !errors.Is(got.Err, errWorkspaceGone) {
		t.Errorf("the upload answered %+v, want it failed, with the reason", got)
	}
}

// The same for the other calls that change something at Slack. A
// reaction and a press answer the error, where upstream's reaction
// answers that all went well and the reaction stays drawn; a join and a
// mark as unread answer that they failed. A mark as read answers
// nothing, as a mark Slack refused does, and the conversation stays
// unread.
func TestOtherCallsInAWorkspaceThatIsGoneAnswerWithAnError(t *testing.T) {
	router := newWorkspaceRouter()
	ctx := t.Context()
	noProgram := new(*tea.Program)
	if err := addReactionIn(ctx, router)("T1", "C1", "1.0", "tada"); !errors.Is(err, errWorkspaceGone) {
		t.Errorf("the reaction answered %v, want it refused, with the reason", err)
	}
	if err := removeReactionIn(ctx, router)("T1", "C1", "1.0", "tada"); !errors.Is(err, errWorkspaceGone) {
		t.Errorf("the reaction taken off answered %v, want it refused, with the reason", err)
	}
	if err := pressAttachmentActionIn(ctx, router)("T1", "C1", "1.0", 1, "cb", "B1", blocks.LegacyAction{}, true); !errors.Is(err, errWorkspaceGone) {
		t.Errorf("the press answered %v, want it refused, with the reason", err)
	}
	if got, ok := joinIn(router)("T1", "C9", "random").(ui.ChannelJoinFailedMsg); !ok || got.ID != "C9" || got.Name != "random" || !errors.Is(got.Err, errWorkspaceGone) {
		t.Errorf("the join answered %+v, want it failed, with the reason", got)
	}
	if got, ok := markUnreadIn(router, nil)("T1", "C1", "", "3.0", 2).(ui.MessageMarkedUnreadMsg); !ok || got.ChannelID != "C1" || got.BoundaryTS != "3.0" || !errors.Is(got.Err, errWorkspaceGone) {
		t.Errorf("the mark as unread answered %+v, want it failed, with the reason", got)
	}
	if got := markReadIn(ctx, router, nil, noProgram)("T1", "C1", "5.0"); got != nil {
		t.Errorf("the mark as read answered %+v, want nothing: no mark was made", got)
	}
	if got := markThreadIn(router, nil)("T1", "C1", "1.0", "6.0"); got != nil {
		t.Error("the mark of a thread answered a command, want none: the App takes one to mean a mark is on its way")
	}
	setCustomStatusIn(router, noProgram)("T1", "at lunch", ":bento:", 0) // says it in a toast once there is a program
}

// A send Slack refuses answers with the error itself beside its text:
// the text carries the client's words before Slack's code ("sending
// reply: channel_not_found"), and the page says Slack's code alone,
// which it reads from the error (internal/ui's slackSaid).
func TestAFailedSendCarriesItsError(t *testing.T) {
	srv := newFakeSlack(t, map[string]string{"/api/chat.postMessage": `{"ok":false,"error":"channel_not_found"}`})
	router := newWorkspaceRouter()
	router.Add(&WorkspaceContext{TeamID: "T1", Client: newTestClient(t, srv.Server)})
	slacks := func(err error) string {
		var refused slack.SlackErrorResponse
		if !errors.As(err, &refused) {
			return ""
		}
		return refused.Err
	}
	sent, ok := sendIn(router, "")("T1", "C1", "hello").(ui.MessageSendFailedMsg)
	if !ok || sent.Reason != "sending message: channel_not_found" || slacks(sent.Err) != "channel_not_found" {
		t.Errorf("the send answered %+v, want the client's text and Slack's error", sent)
	}
	reply, ok := sendReplyIn(router, "")("T1", "C1", "1.0", "hello", false).(ui.ThreadReplySendFailedMsg)
	if !ok || reply.Reason != "sending reply: channel_not_found" || slacks(reply.Err) != "channel_not_found" {
		t.Errorf("the reply answered %+v, want the client's text and Slack's error", reply)
	}
}

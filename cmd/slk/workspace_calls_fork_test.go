package main

import (
	"errors"
	"testing"

	tea "charm.land/bubbletea/v2"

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

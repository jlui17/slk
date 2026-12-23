package ui

import "github.com/gammons/slk/internal/core"

// A send, a reply, an edit and a delete go to the workspace he typed
// them in. The key that makes one reads the workspace slk shows beside
// the conversation, and its message carries both (TeamID on
// SendMessageMsg, SendThreadReplyMsg, EditMessageMsg and
// DeleteMessageMsg), since the message is taken one update later and a
// switch of workspace can land in between. The reducer binds the call to
// that workspace, so it goes there whatever workspace cmd/slk's router
// names by the time it runs (internal/core/workspace_calls_fork.go).

// workspaceTypedIn is the workspace a message of the four was typed in.
// One that names none was made by a test, in the update that takes it,
// and is of the workspace slk shows.
func (a *App) workspaceTypedIn(teamID string) string {
	if teamID == "" {
		return a.activeTeamID
	}
	return teamID
}

// messageServiceOf is the message service for a send, an edit or a
// delete typed in teamID's workspace.
func (a *App) messageServiceOf(teamID string) core.MessageService {
	return core.MessageServiceIn(a.messageSvc, a.workspaceTypedIn(teamID))
}

// threadServiceOf is the same for a reply.
func (a *App) threadServiceOf(teamID string) core.ThreadService {
	return core.ThreadServiceIn(a.threads, a.workspaceTypedIn(teamID))
}

// SetUploadIn makes the upload of a send with files go to the workspace
// he pressed Enter in. The key asks the file service for the upload
// (submitWithAttachments), on the update loop, and the upload runs
// later, when cmd/slk's router can name another workspace: so the
// workspace is read when the upload is asked for. Call it after
// SetFileService, whose service it wraps.
func (a *App) SetUploadIn(uploadIn core.FileUploadInFunc) {
	a.files = uploadsInHisWorkspace{FileService: a.files, app: a, uploadIn: uploadIn}
}

type uploadsInHisWorkspace struct {
	core.FileService
	app      *App
	uploadIn core.FileUploadInFunc
}

func (u uploadsInHisWorkspace) Upload(channelID, threadTS, caption string, attachments []core.PendingAttachment) core.Cmd {
	return u.uploadIn(u.app.activeTeamID, channelID, threadTS, caption, attachments)
}

package ui

import (
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit/blockkittest"
)

// "Open the message in $EDITOR" hands the editor the message as text:
// upstream's mrkdwn for its rich text, with "-" list markers and the
// literal < > &, not the text the pane draws (• and ◦ heads, &lt; and
// zero-width spaces where a style meets a word).
func TestOpenMessageInEditor_BufferIsTheMessageText(t *testing.T) {
	msg := messages.MessageItem{TS: "3.0", UserName: "alice", UserID: "U1", Timestamp: "1:02 PM", Text: "fallback",
		Blocks: blockkittest.FromJSON(`[{"type":"rich_text","elements":[
			{"type":"rich_text_section","elements":[{"type":"text","text":"if a < b && c > d then "},
				{"type":"text","text":"bo","style":{"bold":true}},{"type":"text","text":"ld word\n"}]},
			{"type":"rich_text_list","style":"bullet","indent":0,"elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"first"}]}]},
			{"type":"rich_text_list","style":"bullet","indent":1,"elements":[{"type":"rich_text_section","elements":[{"type":"text","text":"nested"}]}]}]}]`)}
	a := newTestApp(t, withSize(120, 30), withMessages(msg), withRender())
	a.focusedPanel = PanelMessages
	a.composeEditor = []string{"true"} // the Cmd is never run
	var buffer string
	a.SetEditorService(core.NewEditorService(
		func(text string) (string, error) { buffer = text; return "/nonexistent", nil },
		func([]string, string, func(error) core.Msg) core.Cmd { return nil },
		func(string) (string, error) { return "", nil },
	))

	a.openMessageInEditor()

	if want := "if a < b && c > d then *bo*ld word\n- first\n  - nested"; buffer != want {
		t.Errorf("editor buffer = %q, want %q", buffer, want)
	}
}

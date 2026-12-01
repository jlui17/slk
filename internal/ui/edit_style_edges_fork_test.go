package ui

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/slack-go/slack"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/core/blocks"
	"github.com/gammons/slk/internal/editor"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// midWordBold is a stored block with bold "believ" inside "unbelievable".
func midWordBold() []slack.RichTextElement {
	return []slack.RichTextElement{&slack.RichTextSection{Type: slack.RTESection, Elements: []slack.RichTextSectionElement{
		slack.NewRichTextSectionTextElement("quite un", nil),
		slack.NewRichTextSectionTextElement("believ", &slack.RichTextSectionTextStyle{Bold: true}),
		slack.NewRichTextSectionTextElement("able", nil),
	}}}
}

func editMidWordBold(t *testing.T) *App {
	t.Helper()
	app := newTestApp(t,
		withActiveChannel("C1"),
		withMessages(messages.MessageItem{TS: "1.0", UserID: "U_ME", Text: "quite un*believ*able",
			Blocks: []blocks.Block{blockkit.RichTextBlock{Elements: midWordBold()}}}),
	)
	app.SetCurrentUserID("U_ME")
	app.focusedPanel = PanelMessages
	return app
}

func sentJSON(t *testing.T, app *App) string {
	t.Helper()
	sent := mrkdwn.Convert(app.compose.TranslateMentionsForSend(app.compose.Value()))
	got, _ := json.Marshal(sent.Elements)
	return string(got)
}

// E on a message with a style that starts inside a word seeds the edit
// box with style edges (messages.EditBoxSource), and the box keeps
// them, so saving it unchanged sends the same bold run.
func TestBeginEditOfSelected_SeedsStyleEdges(t *testing.T) {
	app := editMidWordBold(t)

	app.beginEditOfSelected()

	e := mrkdwn.StyleEdge
	if got, want := app.compose.Value(), "quite un"+e+"*believ*"+e+"able"; got != want {
		t.Fatalf("compose = %q, want %q", got, want)
	}
	want, _ := json.Marshal(midWordBold())
	if got := sentJSON(t, app); got != string(want) {
		t.Errorf("saved unchanged:\n got  %s\n want %s", got, want)
	}
}

// The edit box's text never reaches Slack's drafts: while an edit is
// open, the draft sync reports the draft held aside, and cancelling
// puts that draft back. Neither holds a style edge.
func TestBeginEditOfSelected_DraftSyncNeverSeesStyleEdges(t *testing.T) {
	app := editMidWordBold(t)
	app.compose.SetDraftContext("T1", "C1", "")
	app.compose.SetValue("draft in progress")

	app.beginEditOfSelected()
	if !strings.Contains(app.compose.Value(), mrkdwn.StyleEdge) {
		t.Fatalf("compose = %q, want the seed with style edges", app.compose.Value())
	}
	visited := 0
	app.eachDraftSlot(func(key core.DraftKey, text string, visible bool) {
		visited++
		if strings.Contains(text, mrkdwn.StyleEdge) {
			t.Errorf("draft slot %v reports %q, holds a style edge", key, text)
		}
		if visible && key.ChannelID == "C1" && text != "draft in progress" {
			t.Errorf("visible slot reports %q, want the stashed draft", text)
		}
	})
	if visited == 0 {
		t.Fatal("no draft slot visited")
	}

	app.cancelEdit()
	if got := app.compose.Value(); got != "draft in progress" {
		t.Errorf("after cancel compose = %q, want the stashed draft", got)
	}
}

// Ctrl+X hands the edit box to $EDITOR without its style edges, which
// an editor would show (vim draws U+FEFF as <feff>), and puts them back
// when the editor returns where the text around them came back
// unchanged: saving after changing another word keeps the bold.
func TestOpenComposeInEditor_RoundTripKeepsStyleEdges(t *testing.T) {
	app := editMidWordBold(t)
	var path string
	app.SetEditorService(core.NewEditorService(
		func(text string) (string, error) {
			p, err := editor.WriteDraft(text)
			path = p
			return p, err
		},
		editor.Edit, editor.TakeDraft))
	app.composeEditor = []string{"true"} // the Cmd is never run
	app.beginEditOfSelected()

	app.openComposeInEditor()
	written, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(written) != "quite un*believ*able" {
		t.Fatalf("file for $EDITOR = %q, want the text without style edges", written)
	}
	// The user changes another word in the editor.
	if err := os.WriteFile(path, []byte("truly un*believ*able\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	reduceComposeEditorFinished(app, ComposeEditorFinishedMsg{Panel: PanelMessages, Path: path})

	e := mrkdwn.StyleEdge
	if got, want := app.compose.Value(), "truly un"+e+"*believ*"+e+"able"; got != want {
		t.Fatalf("compose after $EDITOR = %q, want %q", got, want)
	}
	want := `[{"type":"rich_text_section","elements":[{"type":"text","text":"truly un"},` +
		`{"type":"text","text":"believ","style":{"bold":true}},{"type":"text","text":"able"}]}]`
	if got := sentJSON(t, app); got != want {
		t.Errorf("saved after $EDITOR:\n got  %s\n want %s", got, want)
	}
}

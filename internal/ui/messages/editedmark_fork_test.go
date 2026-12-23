package messages

import (
	"slices"
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"
	"github.com/gammons/slk/internal/config"
	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ui/styles"
)

// Slack draws "(edited)" only on a message a person edited. An app
// rewrites its own messages as a matter of course, and Slack changes a
// huddle's notice when the huddle ends: both carry Slack's edited stamp
// and neither shows the label, in a name row or after a continuation's
// text.
func TestEditedMarkOnlyOnAPersonsMessage(t *testing.T) {
	styles.Apply("dark", config.Theme{})
	t.Cleanup(func() { styles.Apply("dark", config.Theme{}) })
	msgs := []MessageItem{
		{TS: tsAt(15, 0, 0), UserID: "B1", UserName: "Deploys", BotID: "B1", Timestamp: "3:00 PM", Text: "app-one", IsEdited: true},
		{TS: tsAt(15, 1, 0), UserID: "B1", UserName: "Deploys", BotID: "B1", Timestamp: "3:01 PM", Text: "app-two", IsEdited: true},
		{TS: tsAt(15, 2, 0), UserID: "USLACKBOT", UserName: "Slackbot", Timestamp: "3:02 PM", Subtype: core.SubtypeHuddleThread, Text: "A huddle happened", IsEdited: true},
		{TS: tsAt(15, 3, 0), UserID: "U1", UserName: "alice", Timestamp: "3:03 PM", Text: "a-one", IsEdited: true},
		{TS: tsAt(15, 4, 0), UserID: "U1", UserName: "alice", Timestamp: "3:04 PM", Text: "a-two", IsEdited: true},
	}
	m := New(slices.Clone(msgs), "general")
	m.SetFocused(true)
	m.SelectByIndex(0) // keep the long timestamp off the rows asserted on
	rows := strings.Split(ansi.Strip(m.View(60, 100)), "\n")
	var marked []string
	for _, r := range rows {
		if strings.Contains(r, "(edited)") {
			marked = append(marked, strings.Join(strings.Fields(strings.TrimPrefix(r, "▌")), " "))
		}
	}
	if want := []string{"alice 3:03 PM (edited)", "3:04 a-two (edited)"}; !slices.Equal(marked, want) {
		t.Errorf("rows with \"(edited)\" = %q, want %q:\n%s", marked, want, strings.Join(rows, "\n"))
	}
}

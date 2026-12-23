package ui

import (
	"net/http"
	"slices"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/compose"
)

// The page asks which names in a box's text a send turns into a mention
// (the lists mention-names and channel-names) and which emoji names are
// the workspace's own (emoji-names): slk answers from the box's own
// lists, and every name it answers is one the box's send rewrites.
func TestPageComplete_NamesASendMakesAMention(t *testing.T) {
	app, pageURL := completeApp(t)
	for _, box := range []struct {
		name, thread string
		c            *compose.Model
	}{{"thread", "1.0", &app.threadCompose}, {"channel", "", &app.compose}} {
		askComplete(t, app, box.thread)
		for _, tt := range []struct {
			list, trigger, word string
			want                []string
		}{
			{gui.CompleteMentionNames, "@", "Owen", []string{"Owen Pike"}},
			{gui.CompleteMentionNames, "@", "ops-team,", []string{"ops-team"}},
			{gui.CompleteMentionNames, "@", "here", []string{"here"}},
			{gui.CompleteMentionNames, "@", "Ow", nil},
			{gui.CompleteMentionNames, "@", "kiosk-app", nil},
			{gui.CompleteChannelNames, "#", "kiosk-app", []string{"kiosk-app"}},
			{gui.CompleteChannelNames, "#", "kiosk", nil},
			{gui.CompleteEmojiNames, ":", "tadaa", []string{"tadaa"}},
			{gui.CompleteEmojiNames, ":", "tada", nil},
		} {
			code, rows := pageComplete(t, pageURL, box.name, tt.list, tt.word)
			var got []string
			for _, r := range rows {
				got = append(got, r.Name)
			}
			if code != http.StatusOK || !slices.Equal(got, tt.want) {
				t.Errorf("%s box, %s for %q: %d %q, want %q", box.name, tt.list, tt.word, code, got, tt.want)
			}
			if tt.list == gui.CompleteEmojiNames {
				continue
			}
			for _, name := range got {
				typed := tt.trigger + name
				if sent := box.c.TranslateMentionsForSend(typed); sent == typed {
					t.Errorf("%s box, %s answers %q, which the box's send leaves as typed", box.name, tt.list, name)
				}
			}
		}
	}
}

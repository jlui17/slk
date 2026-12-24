package threadsview

import (
	"strings"
	"testing"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/usernames"
)

// A row's glyph is its conversation's in the channel list: "#" before a
// channel only, and before a direct message the glyph of its kind, an
// app's included.
func TestRowGlyphOfADirectMessageIsNoHash(t *testing.T) {
	for _, c := range []struct{ chType, name, want string }{
		{"channel", "eng", "# eng"},
		{"private", "eng-leads", "◆ eng-leads"},
		{"dm", "Dana Kim", "● Dana Kim"},
		{"group_dm", "Dana Kim, Robin Vale", "● Dana Kim, Robin Vale"},
		{"app", "Tally", "▣ Tally"},
	} {
		m := New(usernames.FromMap(map[string]string{}), "USELF")
		m.SetSummaries([]core.ThreadSummary{{
			ChannelID: "X1", ChannelName: c.name, ChannelType: c.chType,
			ThreadTS: "1700000000.000000", ParentUserID: "U1", ParentText: "The van rota for Saturday", ParentTS: "1700000000.000000",
			ReplyCount: 1, LastReplyTS: "1700000100.000000", LastReplyBy: "U1",
		}})
		if out := ansi.Strip(m.View(10, 80)); !strings.Contains(out, c.want) {
			t.Errorf("the row of a %s lacks %q:\n%s", c.chType, c.want, out)
		}
	}
}

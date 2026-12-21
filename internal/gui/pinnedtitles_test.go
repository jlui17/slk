package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// A title is text wherever the sidebar or the header shows it: the row,
// its tooltip (the root's line), the notice, the tab's title and the
// header's tooltip escape markup and quotes, and keep emoji and
// right-to-left text as they are. The title items show in the row menu.
func TestPinnedTitlesAreEscapedEverywhere(t *testing.T) {
	title := `<img src=x onerror="alert(1)"> & 🖨 ספירת מלאי`
	root := `the "wide" <labels> jam`
	k := pinned.Key{Team: "T1", Channel: "C1", Thread: "1.0"}
	v := PinnedSidebar{
		TeamID: "T1",
		Top: []PinnedRow{{Key: k, Glyph: "hash", Where: "kiosk-app", Title: title, Root: root, Rank: "quiet",
			Menu: []PinnedMenuItem{{Action: ActionRenameThread, Label: "Rename…"}, {Action: ActionAutoRenameThread, Label: "Auto rename"}}}},
		Notice: &PinnedNotice{ID: 1, What: "Settled", Title: title, Ring: "C1/1.0"},
		Titles: PinnedTitles{Thread: title, Slack: title, Pick: title},
	}
	html := renderPinned(v)
	head := renderThreadState(ThreadState{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", Title: title, Root: root, Where: "kiosk-app", Glyph: "hash", Pinned: true})
	escTitle := `&lt;img src=x onerror=&#34;alert(1)&#34;&gt; &amp; 🖨 ספירת מלאי`
	escRoot := `the &#34;wide&#34; &lt;labels&gt; jam`
	for _, c := range []struct {
		name, html, want string
	}{
		{"row text", html, `<span class="ttl">` + escTitle + `</span>`},
		{"row tooltip", html, `title="` + escRoot + `"`},
		{"notice", html, `<span class="tt">` + escTitle + `</span>`},
		{"tab title", html, `data-title-thread="` + escTitle + `"`},
		{"rename item", html, `data-action="rename-thread"`},
		{"auto rename item", html, `data-action="auto-rename-thread"`},
		{"header", head, `<span class="tt" title="` + escRoot + `">` + escTitle + `</span>`},
	} {
		if !strings.Contains(c.html, c.want) {
			t.Errorf("%s: no %s in\n%s", c.name, c.want, c.html)
		}
	}
	for _, h := range []string{html, head} {
		if strings.Contains(h, "<img") || strings.Contains(h, `"alert`) {
			t.Errorf("unescaped title in\n%s", h)
		}
	}
}

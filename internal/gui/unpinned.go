package gui

import (
	"strings"

	"github.com/gammons/slk/internal/pinned"
)

// Threads the sidebar lists without a pin (docs/fork.md, "Open threads
// show in the sidebar"): a thread he opened in the thread view and did
// not pin, under the label "Not pinned", above the pinned ones. slk
// decides which are listed and each word; pinned.js draws them and sends
// the actions below.

// ActionShowThreadFull says the thread view now shows the thread slk's
// panel shows (t in the Slack view): one that is not pinned is listed in
// the sidebar. ActionCloseUnpinnedThread takes a thread listed without a
// pin out of the sidebar (its row's Close thread, and q on the thread,
// beside close-thread): its row goes, and nothing else. Each names the
// thread in its Target.
const (
	ActionShowThreadFull      = "show-thread-full"
	ActionCloseUnpinnedThread = "close-unpinned-thread"
)

// UnpinThread is unpin-thread's own field: Stay says the page shows the
// thread in its thread view, so it stays in the sidebar, listed without
// a pin. Its session stops, as at any unpin.
type UnpinThread struct {
	Stay bool `json:"stay"`
}

// UnpinnedRow is one row under "Not pinned": where the thread is and
// its title. It has no word for a session: a thread listed without a pin
// has none (pinned.UnpinnedKept).
type UnpinnedRow struct {
	Key                 pinned.Key
	Glyph, Where, Title string
}

// unpinnedLabel is the part's label: the words the thread's header says
// of it.
const unpinnedLabel = "Not pinned"

// unpinnedHTML is the part between the nav rows and "Pinned": its label
// and one row a thread, the one listed last first; nothing with no row.
// A row is one line: the conversation's glyph and the title, then Pin
// and Close thread, which pinned.js sends. It
// is a row of the sidebar as a pinned one is (pn-row pn-stop), so the
// keys and the pointer take it the same way, and data-unpinned names
// what it is where a rule must tell the two apart.
func unpinnedHTML(rows []UnpinnedRow, open string) string {
	if len(rows) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString(`<div class="pn-lab pn-unlab">` + unpinnedLabel + `</div><div class="pn-unpinned">`)
	for _, r := range rows {
		key := PinnedKey(r.Key)
		attrs := ""
		if key == open {
			attrs = ` aria-current="true"`
		}
		b.WriteString(`<div class="pn-row pn-stop" role="button" data-unpinned data-key="` + esc(key) + `" data-channel="` + esc(r.Key.Channel) +
			`" data-thread="` + esc(r.Key.Thread) + `"` + attrs + ` title="` + esc(r.Title+" · "+r.Where) + `">`)
		b.WriteString(`<span class="top">` + pinnedIcon(r.Glyph, "g") + `<span class="ttl">` + esc(r.Title) + `</span>` +
			`</span><span class="pn-acts">` +
			`<button type="button" class="pn-act" tabindex="-1" data-act="` + ActionPinThreadInPlace + `" aria-label="Pin">` + pinnedIcon(string(pinned.ShapePin), "") + `</button>` +
			`<button type="button" class="pn-act" tabindex="-1" data-act="` + ActionCloseUnpinnedThread + `" aria-label="` + esc(pinned.UnpinnedClose) + `">` + pinnedIcon("close", "") + `</button>` +
			`</span></div>`)
	}
	b.WriteString(`</div>`)
	return b.String()
}

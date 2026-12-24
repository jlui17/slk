package gui

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/slack/mrkdwn"
	"github.com/gammons/slk/internal/ui/messages/blockkit"
)

// sentLooks is texts as he types them in a message box, one for each
// style a message has: the page shows a message of his before slk has a
// message for it (box.js) with the body slk draws for its text, and the
// page's check (tools/pagetest/sent-looks.mjs) holds that message to the
// pixels of slk's own, drawn from the render this test writes beside
// each text.
var sentLooks = []struct{ Name, Text string }{
	{"plain", "Fixed, the totals are right now."},
	{"two lines", "The totals are right now.\nThe export is next."},
	{"bold", "The fix is *live* now."},
	{"slanted", "It was _never_ the cache."},
	{"struck", "Ship ~Thursday~ Friday."},
	{"bold in slanted", "_It is *really* done._"},
	{"inline code", "Run `make totals` once."},
	{"code block", "```\nfmt.Println(total)\n```"},
	{"quote", "> the totals are wrong\nNot any more."},
	{"numbered list", "1. Pier 9\n2. Dockside"},
	{"bullet list", "- Pier 9\n- Dockside"},
	{"bare address", "See https://example.invalid/totals for more."},
	{"named link", "See [the totals](https://example.invalid/totals) for more."},
	{"emoji character", "Done 🎉"},
	{"wraps", "The receipts screen read last week's totals because the export job wrote its file before the nightly close had finished, so the fix is to run the export after the close and to read the totals from the closed day only."},
	{"wraps with marks", "The export ran *before* the close, so `totals.csv` held _last week's_ numbers: run it after the close, read the closed day only, and the receipts screen shows the right totals again for every till in the shop."},
}

// The fixture the page's check reads: each text, and the body slk draws
// for the message a send of it makes (the conversion the send uses,
// convertForPlaceholder in internal/ui, and the thread's render).
//
//	tools/go.sh test ./internal/gui -run TestSentLooksFixture -args -write-fixtures
func TestSentLooksFixture(t *testing.T) {
	type look struct {
		Name string `json:"name"`
		Text string `json:"text"`
		HTML string `json:"html"`
	}
	var out []look
	for _, c := range sentLooks {
		m := core.MessageItem{TS: "local:1", UserID: "U2", UserName: "Owen Pike", Text: c.Text}
		if block := mrkdwn.Convert(c.Text); block != nil {
			m.Text = blockkit.RichTextToMrkdwn(blockkit.RichTextBlock{Elements: block.Elements})
			m.Blocks = blockkit.ParseSent(block)
		}
		page, _ := renderThread(Thread{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", SelfID: "U2", SelfName: "Owen Pike",
			Now:    time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC),
			Parent: core.MessageItem{TS: "1.0", UserID: "U1", UserName: "Nadia Brook", Text: "p"}, Replies: []core.MessageItem{m}})
		_, body, ok := strings.Cut(page[strings.Index(page, `id="m-local:1"`):], `<div class="body">`)
		if !ok {
			t.Fatalf("%s: no body in %s", c.Name, page)
		}
		out = append(out, look{c.Name, c.Text, strings.TrimSuffix(body, `</div></div></article></div>`)})
	}
	js, err := json.MarshalIndent(out, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	checkFixture(t, "sentlooks", "looks.json", string(js)+"\n")
}

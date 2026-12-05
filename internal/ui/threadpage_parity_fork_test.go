package ui

import (
	"context"
	"html"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/messages"
)

// emphasisCases are mrkdwn lines whose bold, italic and strike the
// thread page and the terminal must agree on: the terminal renderer's
// own emphasis cases (emphasis_fork_test.go) and the ones a review found
// the page drawing differently. Runs that cross ("*bold _mix* end_")
// are left out: the terminal styles each pass over the last one's
// output, and HTML cannot cross two runs, so the page keeps the inner
// markers literal.
var emphasisCases = []string{
	"*bold*", "(*bold*)", "a *bold run* b", "*Sent using* Claude", "see `x` *then* go", "*see `x` here*",
	"the cron moved to 37 10 * * * today", "2 * 3 * 4", "a*b*c", "*not bold *", "* not bold*",
	"a _ b _ c", "_not italic _", "_ not italic_", "*5 * 3 = 15*", "~a ~ b~",
	"`*bold*`", "`_italic_`", "`~struck~`", "`a *b* c` and `d* e *f`",
	"_italic_", "~struck~", "*_both_*", "_*both*_", "~*both*~",
	"foo\u200b*bar*\u200bbaz", "\u201c*quoted*\u201d", "\u2014*dash*\u2014", "*a*b c*", "*caf\u00e9*", "\u00e9*x*",
}

var pageText = regexp.MustCompile(`(?s)<article class="msg" id="m-1.0">.*?<div class="body">(.*?)</div>`)
var anyTag = regexp.MustCompile(`<[^>]*>`)

// pageRender is how the thread page draws text as a thread's parent:
// its plain text and whether it is bold, italic or struck anywhere.
func pageRender(t *testing.T, store *gui.Store, text string) (plain string, bold, italic, strike bool) {
	t.Helper()
	store.Set(gui.Thread{ChannelID: "C1", ThreadTS: "1.0", Parent: messages.MessageItem{TS: "1.0", UserName: "Nadia", Text: text}, Now: time.Unix(1, 0)})
	page, _ := store.Page()
	m := pageText.FindStringSubmatch(page)
	if m == nil {
		t.Fatalf("no text for %q in %s", text, page)
	}
	return html.UnescapeString(anyTag.ReplaceAllString(m[1], "")), strings.Contains(m[1], "<strong>"), strings.Contains(m[1], "<em>"), strings.Contains(m[1], "<del>")
}

var sgr = regexp.MustCompile(`\x1b\[([0-9;]*)m`)

func terminalRender(text string) (plain string, bold, italic, strike bool) {
	out := messages.RenderSlackMarkdown(text, nil, nil)
	on := map[string]bool{}
	for _, m := range sgr.FindAllStringSubmatch(out, -1) {
		for _, p := range strings.Split(m[1], ";") {
			on[p] = true
		}
	}
	return ansi.Strip(out), on["1"], on["3"], on["9"]
}

// readStore is a store a page reads, as Set keeps a page only then: its
// server's event stream held open until the test ends.
func readStore(t *testing.T) *gui.Store {
	t.Helper()
	t.Setenv(gui.HostEnv, "")
	store := gui.NewStore()
	srv, err := gui.Serve(store, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, srv.URL()+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cancel()
		resp.Body.Close()
	})
	return store
}

// The thread page and the terminal pane bold, italicize and strike the
// same text: both renderers are driven from one table so their rules
// cannot drift apart again.
func TestThreadPageEmphasisMatchesTheTerminal(t *testing.T) {
	store := readStore(t)
	for _, in := range emphasisCases {
		pp, pb, pi, ps := pageRender(t, store, in)
		tp, tb, ti, ts := terminalRender(in)
		// The terminal drops zero-width spaces; a browser draws nothing
		// for them.
		pp = strings.ReplaceAll(pp, "\u200b", "")
		if pp != tp || pb != tb || pi != ti || ps != ts {
			t.Errorf("%q:\n page     %q bold=%v italic=%v strike=%v\n terminal %q bold=%v italic=%v strike=%v", in, pp, pb, pi, ps, tp, tb, ti, ts)
		}
	}
}

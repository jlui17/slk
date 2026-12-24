package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// The assistant's text is Markdown, rendered in Go: the page gets HTML
// and runs no script (and no WebAssembly) to format it.
func TestRenderSessionPanel_AssistantMarkdown(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemText, Text: "## Plan\n\nThe build **passes**.\n\n- [x] cache\n- read [the doc](https://example.com/doc)\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n```go\nfunc f() {}\n```"}}
	got := renderSessionPanel(v)
	for _, h := range []string{
		`<div class="sp-text"><h2>Plan</h2><p>The build <strong>passes</strong>.</p>`,
		`<li class="md-task"><span class="md-box md-done" role="img" aria-label="Done"></span>cache</li>`,
		`<a href="https://example.com/doc" target="_blank" rel="noopener noreferrer" title="https://example.com/doc">the doc</a>`,
		`<div class="md-table"><table><thead><tr><th>a</th><th class="md-r">b</th></tr></thead>`,
		`<div class="md-code"><span class="md-lang">go</span><pre><code><span class="hl-k">func</span> <span class="hl-f">f</span>() {}</code></pre><button type="button" class="md-copy" title="Copy the code">Copy</button></div>`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("the panel has no %s:\n%s", h, got)
		}
	}
}

// The reader's own prompt is shown as typed: its marks stay marks, its
// line breaks stay, and nothing in it is markup.
func TestRenderSessionPanel_ReaderTextAsTyped(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "**not bold** and `not code`\n# not a heading\n<b>x</b> [a](https://e.com)"}}
	got := renderSessionPanel(v)
	if want := "<div class=\"sp-you\"><p>**not bold** and `not code`<br># not a heading<br>&lt;b&gt;x&lt;/b&gt; [a](https://e.com)</p></div>"; !strings.Contains(got, want) {
		t.Errorf("the prompt is not as typed:\n%s\nwant\n%s", got, want)
	}
}

// Hostile text in the assistant's reply draws no element the renderer
// did not mean and no link outside http, https and mailto.
func TestRenderSessionPanel_HostileMarkdown(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemText, Text: "<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) [y](JaVaScRiPt:alert(1)) <a href=\"javascript:alert(1)\">z</a>\n\n```\"><script>\nx\n```"}}
	got := renderSessionPanel(v)
	for _, bad := range []string{"<script", "<img", `href="javascript`, `href="JaVa`, "<a href=\"javascript"} {
		if strings.Contains(got, bad) {
			t.Errorf("the panel holds %s:\n%s", bad, got)
		}
	}
}

// A text that is still coming is drawn as every text is, the Markdown of
// what has come so far, and says that it is coming: the page grows it in
// place. Markdown cut in its middle (a mark not closed, a list's last
// entry, a code block with no end) draws as what it is so far, and
// hostile marks in it draw no element.
func TestRenderSessionPanel_ATextThatIsStillComing(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "go"},
		{Kind: SessionItemText, Text: "A whole text."},
		{Kind: SessionItemText, Coming: true, Text: "The build **passes** and *one\n\n- a list\n- of tw\n\n<script>alert(1)</script> [x](javascript:al\n\n```go\nfunc f() {"},
	}
	got := renderSessionPanel(v)
	for _, h := range []string{
		`<div class="sp-text"><p>A whole text.</p></div>`,
		`<div class="sp-text" data-coming="true"><p>The build <strong>passes</strong> and *one</p><ul><li>a list</li><li>of tw</li></ul>`,
		`<div class="md-code"><span class="md-lang">go</span><pre><code><span class="hl-k">func</span> <span class="hl-f">f</span>() {</code></pre>`,
	} {
		if !strings.Contains(got, h) {
			t.Errorf("the panel has no %s:\n%s", h, got)
		}
	}
	if n := strings.Count(got, "data-coming"); n != 1 {
		t.Errorf("%d texts say they are coming, want 1", n)
	}
	for _, bad := range []string{"<script", `href="javascript`} {
		if strings.Contains(got, bad) {
			t.Errorf("the panel holds %s:\n%s", bad, got)
		}
	}
}

// While a text comes the line of what runs now says so: "Writing" under
// the arc, in the element and the place "Thinking" has, which it says
// again once the text is whole.
func TestRenderSessionPanel_TheLineOfWhatRunsNowSaysWritingWhileATextComes(t *testing.T) {
	line := func(word string) string {
		return `<p class="sp-working">` + pinnedIcon(string(pinned.ShapeArc), "spin") + `<span class="sp-verb">` + word + `</span></p>`
	}
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "go"}, {Kind: SessionItemText, Coming: true, Text: "The build pas"}}
	coming := renderSessionPanel(v)
	if !strings.Contains(coming, line("Writing")) || strings.Contains(coming, "Thinking") {
		t.Errorf("while a text comes the line does not say Writing alone:\n%s", coming)
	}
	v.Items[1] = SessionItem{Kind: SessionItemText, Text: "The build passes."}
	whole := renderSessionPanel(v)
	if !strings.Contains(whole, line("Thinking")) || strings.Contains(whole, "Writing") {
		t.Errorf("after the text's whole line the line does not say Thinking alone:\n%s", whole)
	}
	// The same line in the same place: after the text, the transcript's last.
	if at := strings.Index(coming, line("Writing")); at < strings.Index(coming, "The build pas") || strings.Replace(coming[at:], line("Writing"), line("Thinking"), 1) != whole[strings.Index(whole, line("Thinking")):] {
		t.Errorf("what follows the text is not the same but for the word:\n%s\n%s", coming, whole)
	}
	// With an ask open the line is the ask's, whatever comes.
	v.Items[1] = SessionItem{Kind: SessionItemText, Coming: true, Text: "The build pas"}
	v.Ask = &SessionAsk{Tool: "Bash", Detail: "git push"}
	if got := renderSessionPanel(v); strings.Contains(got, "Writing") {
		t.Errorf("with an ask open the line says Writing:\n%s", got)
	}
}

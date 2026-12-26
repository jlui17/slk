package gui

import (
	"strings"
	"testing"

	"github.com/gammons/slk/internal/pinned"
)

// comingTable is a reply with a table in its middle, as a model writes
// one.
const comingTable = "The timings, before and after:\n\n" +
	"| Read | Before | After |\n|---|---|---|\n| cold | 41 ms | 41 ms |\n| warm | 9 ms | 2 ms |\n\n" +
	"I will run the cache tests next."

// comingPanel is the panel with text as the text that is still coming,
// or with whole as the text's whole line.
func comingPanel(text string, coming bool) string {
	v := sessionPanelOf(pinned.StateWorking)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "go"}, {Kind: SessionItemText, Coming: coming, Text: text}}
	return renderSessionPanel(v)
}

// A table's first line, and its rule row while that is not whole, are
// never drawn while the text comes: at every character of the reply the
// panel holds no bar and no rule as text. The table is there from the
// character that ends its rule row, with its head, and "Writing" stands
// through all of it.
func TestRenderSessionPanel_ATableThatComesIsHeldUntilItsRuleRowIsWhole(t *testing.T) {
	rule := strings.Index(comingTable, "|---|---|---|\n") + len("|---|---|---|\n")
	head := strings.Index(comingTable, "| Read")
	for n := 1; n <= len(comingTable); n++ {
		got := comingPanel(comingTable[:n], true)
		text := got[strings.Index(got, `<div class="sp-you">`):]
		if strings.Contains(text, "| ") || strings.Contains(text, "|-") || strings.Contains(text, "<p>|") {
			t.Fatalf("after %d characters (%q) the panel draws a bar as text:\n%s", n, comingTable[max(0, n-30):n], text)
		}
		if has := strings.Contains(text, `<div class="md-table"><table><thead><tr><th>Read</th><th>Before</th><th>After</th></tr></thead>`); has != (n >= rule) {
			t.Fatalf("after %d characters (%q) the table is drawn: %v, want %v\n%s", n, comingTable[max(0, n-30):n], has, n >= rule, text)
		}
		if n > head && n < rule && !strings.HasSuffix(strings.Split(text, `<p class="sp-working">`)[0], `<p>The timings, before and after:</p></div>`) {
			t.Fatalf("after %d characters the text does not end at the line before the table:\n%s", n, text)
		}
		if !strings.Contains(got, `<span class="sp-verb">Writing</span>`) {
			t.Fatalf("after %d characters the line does not say Writing:\n%s", n, got)
		}
	}
}

// What is held is shown as the text it is as soon as it is no table: at
// the character of the line under it that no rule row has, at a blank
// line, and when the text ends or its turn is interrupted there.
func TestRenderSessionPanel_ALineOfBarsThatIsNoTableIsDrawnAsText(t *testing.T) {
	for _, c := range []struct {
		name, text string
		coming     bool
		want, not  string
	}{
		{"the line under it is text", "Ways:\n\n| a | b |\nN", true, "<p>| a | b |\nN</p>", ""},
		{"the line under it is text, a character before", "Ways:\n\n| a | b |\n", true, "<p>Ways:</p></div>", "| a"},
		{"a blank line under it", "Ways:\n\n| a | b |\n\n", true, "<p>| a | b |</p>", ""},
		// The line under it is no rule row, and starts with a bar itself: it
		// may be a head, and is held in its turn.
		{"a rule row that turns out to be none", "Ways:\n\n| a | b |\n|--x", true, "<p>| a | b |</p></div>", "|--x"},
		{"and the line under that", "Ways:\n\n| a | b |\n|--x |\nNo", true, "<p>| a | b |\n|--x |\nNo</p>", ""},
		{"the text's whole line ends in the head", "Ways:\n\n| a | b", false, "<p>| a | b</p>", ""},
		{"the text's whole line ends in the rule row", "Ways:\n\n| a | b |\n|--", false, "| a | b |\n|--", ""},
		{"a row of a table that stands", "| a | b |\n|---|---|\n| c", true, "<td>c</td>", ""},
		{"a second table after a first", "| a | b |\n|---|---|\n| c | d |\n\n| e | f", true, "<td>d</td></tr></tbody></table></div></div>", "| e"},
		{"a bar in a code block", "```sh\ncat log \\\n| grep x", true, "| grep x", ""},
		{"a bar inside a line", "It reads a | b", true, "a | b", ""},
		// A code block ends at a fence of the character that opened it, at
		// least as long: a shorter fence, or one of the other character, is
		// a line of the code.
		{"a bar in a four-backtick block that holds a three-backtick line", "````md\n```\n| a | b", true, "```\n| a | b</code></pre>", ""},
		{"a bar in a tilde block that holds a backtick line", "~~~\n```sh\n| a | b", true, "```sh\n| a | b</code></pre>", ""},
		{"a head after a four-backtick block that held a three-backtick line", "````md\n```\n````\n\n| a | b", true, "</pre>", "| a"},
		{"a head after a tilde block that held a backtick line", "~~~\n```sh\n~~~\n\n| a | b", true, "</pre>", "| a"},
	} {
		got := comingPanel(c.text, c.coming)
		got = got[strings.Index(got, `<div class="sp-you">`):]
		if !strings.Contains(got, c.want) || (c.not != "" && strings.Contains(got, c.not)) {
			t.Errorf("%s (%q): want %q and no %q in\n%s", c.name, c.text, c.want, c.not, got)
		}
	}
}

// A reply whose lines end in CRLF holds its table as one whose lines end
// in LF does: at none of its characters is a bar or a rule drawn as
// text, and the table is there from the character that ends its rule row.
func TestRenderSessionPanel_ATableWhoseLinesEndInCRLFIsHeld(t *testing.T) {
	const text = "Intro:\r\n\r\n| a | b |\r\n|---|---|\r\n| 1 | 2 |"
	rule := strings.Index(text, "|---|---|\r\n") + len("|---|---|\r\n")
	for n := 1; n <= len(text); n++ {
		got := comingPanel(text[:n], true)
		got = got[strings.Index(got, `<div class="sp-you">`):]
		if strings.Contains(got, "| ") || strings.Contains(got, "|-") || strings.Contains(got, "<p>|") {
			t.Fatalf("after %d characters (%q) the panel draws a bar as text:\n%s", n, text[max(0, n-30):n], got)
		}
		if has := strings.Contains(got, `<th>a</th><th>b</th>`); has != (n >= rule) {
			t.Fatalf("after %d characters (%q) the table is drawn: %v, want %v\n%s", n, text[max(0, n-30):n], has, n >= rule, got)
		}
	}
}

// A text that starts with a table has no element until the table is
// there, and "Writing" stands meanwhile.
func TestRenderSessionPanel_ATextThatStartsWithATableHasNoElementUntilTheTable(t *testing.T) {
	got := comingPanel("| Read | Bef", true)
	if strings.Contains(got, `class="sp-text"`) || !strings.Contains(got, `<span class="sp-verb">Writing</span>`) {
		t.Errorf("a held head alone: want no text and Writing:\n%s", got)
	}
	got = comingPanel("| Read | Before |\n|---|---|\n", true)
	if !strings.Contains(got, `<div class="sp-text" data-coming="true"><div class="md-table">`) {
		t.Errorf("the table is not the text's first block:\n%s", got)
	}
}

// The store's draw is the full build while a table is held: the kept
// HTML is of what is drawn, and the text's whole line is rendered. A
// draw while the head is held renders nothing: what is drawn is what
// the last draw drew.
func TestSessionTexts_ADrawWithAHeldTableEqualsAFullBuild(t *testing.T) {
	s := sessionReadStore()
	v := sessionPanelOf(pinned.StateWorking)
	rule := strings.Index(comingTable, "|---|---|---|\n") + len("|---|---|---|\n")
	for _, n := range []int{20, 40, 50, rule - 1, rule, rule + 10, len(comingTable)} {
		for _, coming := range []bool{true, false} {
			v.Items = []SessionItem{{Kind: SessionItemYou, Text: "go"}, {Kind: SessionItemText, Coming: coming, Text: comingTable[:n]}}
			if got, want := sessionPartOf(t, s, v), renderSessionPanelLines(v); got != want {
				t.Fatalf("after %d characters (coming %v) the store's draw is not the full build:\n%s\n%s", n, coming, got, want)
			}
		}
	}
	rendered := renderedTexts(t)
	for _, n := range []int{40, 50, rule - 1} {
		v.Items = []SessionItem{{Kind: SessionItemYou, Text: "go"}, {Kind: SessionItemText, Coming: true, Text: comingTable[:n]}}
		sessionPartOf(t, s, v)
		if n > 40 && len(*rendered) != 1 {
			t.Errorf("after %d characters, with the head held, the draws rendered %q: want the first alone", n, *rendered)
		}
	}
	if got := *rendered; len(got) != 1 || got[0] != "The timings, before and after:\n\n" {
		t.Errorf("the draws with the head held rendered %q, want the text before the table once", got)
	}
}

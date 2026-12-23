package mrkdwn

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"math/rand/v2"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gammons/slk/internal/threadcpu"
	pstrings "github.com/okneniz/parsec/strings"
	"github.com/slack-go/slack"
)

// repeatTo repeats unit until the text is n bytes long, cutting the last
// copy short.
func repeatTo(unit string, n int) string {
	return strings.Repeat(unit, n/len(unit)+1)[:n]
}

// convertWithin converts text on its own goroutine and gives the CPU
// time the conversion took (threadcpu.Of), so a budget on it holds on a
// loaded machine. It gives up after deadline of wall-clock time, so
// a conversion that would take minutes fails the test in seconds. A
// conversion given up on keeps running until the test binary exits.
func convertWithin(text string, deadline time.Duration) (time.Duration, bool) {
	done := make(chan time.Duration, 1)
	go func() { done <- threadcpu.Of(func() { Convert(text) }) }()
	select {
	case took := <-done:
		return took, true
	case <-time.After(deadline):
		return deadline, false
	}
}

// Texts that took exponential or quadratic time to convert. Before
// parseMemo, "~_*" sixteen times took over three minutes and the mixed
// openers a second; 40 KB of "*a " took 2.5 s, of "_*" 0.5 s, and of
// each of the others did not finish in 10 s.
func TestConvertTakesTimeLinearInTheText(t *testing.T) {
	const kb40 = 40000
	for _, c := range []struct {
		name, text string
		budget     time.Duration
	}{
		{"~_* x16", strings.Repeat("~_*", 16), 50 * time.Millisecond},
		{"mixed openers", "a *b _c ~d *e _f ~g *h _i ~j *k _l ~m *n _o ~p", 50 * time.Millisecond},
		{"40 KB of ~_*", repeatTo("~_*", kb40), 2 * time.Second},
		{"40 KB of *a ", repeatTo("*a ", kb40), 2 * time.Second},
		{"40 KB of ~a_", repeatTo("~a_", kb40), 2 * time.Second},
		{"40 KB of _*", repeatTo("_*", kb40), 2 * time.Second},
		{"40 KB of mixed openers", repeatTo("a *b _c ~d ", kb40), 2 * time.Second},
		{"40 KB of a dotted host", repeatTo("a.", kb40), 2 * time.Second},
		// A fence that closes far away, met from inside each of
		// thousands of runs that fail (untilFence), and fences that
		// each close at the next.
		{"20 KB of *a  and a fence 20 KB long", repeatTo("*a ", kb40/2) + "```" + repeatTo("a ", kb40/2) + "```", 2 * time.Second},
		{"40 KB of fences", repeatTo("a ``` ", kb40), 2 * time.Second},
	} {
		t.Run(c.name, func(t *testing.T) {
			took, done := convertWithin(c.text, 20*time.Second)
			if !done {
				t.Fatalf("%d bytes: not converted after %v", len(c.text), took)
			}
			t.Logf("%d bytes: %v of CPU", len(c.text), took)
			if took > c.budget {
				t.Errorf("%d bytes took %v of CPU, want at most %v", len(c.text), took, c.budget)
			}
		})
	}
}

// The memo changes no conversion: every text converts to the same block
// with it as without it, on every string in the tests of the packages
// that convert text, every short text over the style markers and over
// the characters URLs, links and mentions are made of, and random texts
// strung from all of those.
func TestMemoChangesNoConversion(t *testing.T) {
	t.Parallel()
	var texts []string
	texts = append(texts, testInputs(t)...)
	everyText([]string{"*", "_", "~", "`", ">", " ", "\n", "a"}, 5, func(s string) { texts = append(texts, s) })
	everyText([]string{"a", ".", "/", "(", ")", ":", "@", "<", ">", "|", "*", " ", "["}, 4, func(s string) { texts = append(texts, s) })
	texts = append(texts, randomTexts(3000, 24)...)
	// Some 70,000 texts, each converted twice: one worker per CPU, and
	// a garbage collector that runs a quarter as often, since at the
	// default the workers spent most of their time waiting on it.
	defer debug.SetGCPercent(debug.SetGCPercent(400))
	diffs := make([]string, len(texts))
	var wg sync.WaitGroup
	workers := runtime.GOMAXPROCS(0)
	for w := range workers {
		wg.Go(func() {
			for i := w; i < len(texts); i += workers {
				want, got := mustJSON(convertUnmemoized(texts[i])), mustJSON(Convert(texts[i]))
				if got != want {
					diffs[i] = fmt.Sprintf("%q\n with memo %s\n without   %s", texts[i], got, want)
				}
			}
		})
	}
	wg.Wait()
	differ := 0
	for _, d := range diffs {
		if d != "" {
			if differ++; differ <= 10 {
				t.Error(d)
			}
		}
	}
	t.Logf("%d texts, %d differ", len(texts), differ)
}

// mustJSON is jsonOf for a goroutine other than the test's.
func mustJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return string(b)
}

// convertUnmemoized is Convert on the upstream parser as it is, with no
// parseMemo.
func convertUnmemoized(input string) *slack.RichTextBlock {
	if strings.TrimSpace(input) == "" {
		return nil
	}
	blk, _ := block(&mdState{parseAngled: true}, pstrings.Buffer([]rune(input)))
	blk = dropStyleEdges(blk)
	if len(blk.Elements) == 0 {
		return nil
	}
	return blk
}

// testInputs is every string literal in the tests of the packages that
// convert text, this one's included.
func testInputs(t *testing.T) []string {
	t.Helper()
	var files []string
	for _, glob := range []string{
		"*_test.go",
		"../../ui/messages/blockkit/*_test.go",
		"../../ui/messages/*_test.go",
		"../../ui/compose/preview_test.go",
		"../../ui/edit_style_edges_fork_test.go",
		"../../ui/selfsent_blocks_fork_test.go",
		"../link_chips_test.go",
	} {
		matches, err := filepath.Glob(glob)
		if err != nil || len(matches) == 0 {
			t.Fatalf("no test files match %s (%v)", glob, err)
		}
		files = append(files, matches...)
	}
	seen := map[string]bool{}
	var inputs []string
	fset := token.NewFileSet()
	for _, f := range files {
		file, err := parser.ParseFile(fset, f, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(file, func(n ast.Node) bool {
			lit, ok := n.(*ast.BasicLit)
			if !ok || lit.Kind != token.STRING {
				return true
			}
			s, err := strconv.Unquote(lit.Value)
			if err == nil && !seen[s] {
				seen[s] = true
				inputs = append(inputs, s)
			}
			return true
		})
	}
	return inputs
}

// everyText calls f with every text of up to n runes over alphabet.
func everyText(alphabet []string, n int, f func(string)) {
	var grow func(prefix string, left int)
	grow = func(prefix string, left int) {
		f(prefix)
		if left == 0 {
			return
		}
		for _, a := range alphabet {
			grow(prefix+a, left-1)
		}
	}
	grow("", n)
}

// randomPieces are what randomTexts strings together: style markers,
// quote and list heads, code fences, words, links, mentions and emoji,
// typed and in Slack's wire form.
var randomPieces = []string{
	"*", "_", "~", "`", "```", ">", "> ", "\n", " ", "  ", "\t",
	"a", "word", "x1", "é", "日本", "​", StyleEdge,
	"*bold*", "_it_", "~st~", "`code`",
	".", ",", ":", ";", "!", "?", "(", ")", "[", "]", "{", "}", "-", "/", "#", "&", "@", "+", "=", "|", "<", ">",
	"- ", "* ", "1. ", "  - ", "\n> ",
	"https://", "http://example.com", "example.com", "a.md", "x.com/a_b", "https://en.wikipedia.org/wiki/Mercury_(planet)",
	"?q=1&r=2", "#frag", ":8080", "user@example.com", "+15551234567",
	"[text](https://example.com)", "[a", "](", "<https://example.com|label>", "<https://example.com>",
	"<@U123>", "<@U123|name>", "<#C123|general>", "<#C123>", "<!here>", "<!channel>", "<!subteam^S123|@team>", "<mailto:a@b.co>",
	":smile:", ":+1::skin-tone-2:", ":a", "::",
}

// randomTexts are n texts of up to maxPieces randomPieces each, the
// same on every run.
func randomTexts(n, maxPieces int) []string {
	r := rand.New(rand.NewPCG(1, 2))
	texts := make([]string, n)
	for i := range texts {
		var b strings.Builder
		for range r.IntN(maxPieces) + 1 {
			b.WriteString(randomPieces[r.IntN(len(randomPieces))])
		}
		texts[i] = b.String()
	}
	return texts
}

// Markers with nothing between them are text, as in the Slack app: two
// of a marker side by side were read as an empty run and dropped, so
// three ticks no fence closes were sent as one.
func TestMarkersWithNothingBetweenStayText(t *testing.T) {
	for _, in := range []string{
		"see ``` this",
		"see ```",
		"``` this",
		"```",
		"````",
		"a `` b",
		"a ** b",
		"a __ b",
		"a ~~ b",
	} {
		want := `{"type":"rich_text","elements":[{"type":"rich_text_section","elements":[{"type":"text","text":` + strconv.Quote(in) + `}]}]}`
		if got := mustJSON(Convert(in)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", in, got, want)
		}
	}
}

// A fence opened after text on its line is a block, as in the Slack
// app, with its code on that line or on the lines below: the text
// before it and the text after it are paragraphs of their own.
func TestFenceOpenedAfterTextIsABlock(t *testing.T) {
	section := func(text string) string {
		return `{"type":"rich_text_section","elements":[{"type":"text","text":` + strconv.Quote(text) + `}]}`
	}
	pre := func(text string) string {
		return `{"type":"rich_text_preformatted","elements":[{"type":"text","text":` + strconv.Quote(text) + `}],"border":0}`
	}
	for _, c := range []struct {
		in   string
		want []string
	}{
		{"see ```x y``` this", []string{section("see "), pre("x y"), section(" this")}},
		{"see ```\ncode\nmore\n``` this", []string{section("see "), pre("code\nmore"), section(" this")}},
		{"see ```\ncode\n```\nnext", []string{section("see "), pre("code"), section("next")}},
		{"a ```b``` c ```d``` e", []string{section("a "), pre("b"), section(" c "), pre("d"), section(" e")}},
		{"word```x```", []string{section("word"), pre("x")}},
		{"*a ```x``` b*", []string{section("*a "), pre("x"), section(" b*")}},
		// No fence closes it: text, as typed.
		{"see ``` this\nand more", []string{section("see ``` this\nand more")}},
	} {
		want := `{"type":"rich_text","elements":[` + strings.Join(c.want, ",") + `]}`
		if got := mustJSON(Convert(c.in)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
	}
}

// blockOf is the JSON of a block that holds elements.
func blockOf(elements ...string) string {
	return `{"type":"rich_text","elements":[` + strings.Join(elements, ",") + `]}`
}

func jsonText(s string) string { return `{"type":"text","text":` + strconv.Quote(s) + `}` }
func jsonCode(s string) string {
	return `{"type":"text","text":` + strconv.Quote(s) + `,"style":{"code":true}}`
}
func jsonSection(elements ...string) string {
	return `{"type":"rich_text_section","elements":[` + strings.Join(elements, ",") + `]}`
}
func jsonPre(s string) string {
	return `{"type":"rich_text_preformatted","elements":[` + jsonText(s) + `],"border":0}`
}
func jsonList(style string, items ...string) string {
	return `{"type":"rich_text_list","elements":[` + strings.Join(items, ",") + `],"style":"` + style + `","indent":0,"border":0,"offset":0}`
}

// A list item that starts with a fence closed on its line holds the
// fence's text as code, as before fences opened blocks after text: the
// item was sent empty, with the block after the list. No item is sent
// empty: a fence that starts an item and closes on a line below is a
// block after the item's marker.
func TestListItemThatStartsWithAFence(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"- ```x```", blockOf(jsonList("bullet", jsonSection(jsonCode("x"))))},
		{"* ```x```", blockOf(jsonList("bullet", jsonSection(jsonCode("x"))))},
		{"1. ```x```", blockOf(jsonList("ordered", jsonSection(jsonCode("x"))))},
		{"1. ```x``` done", blockOf(jsonList("ordered", jsonSection(jsonCode("x"), jsonText(" done"))))},
		{"- ```x```\n- ```y```", blockOf(jsonList("bullet", jsonSection(jsonCode("x")), jsonSection(jsonCode("y"))))},
		{"- a\n- ```x```\n- b", blockOf(jsonList("bullet", jsonSection(jsonText("a")), jsonSection(jsonCode("x")), jsonSection(jsonText("b"))))},
		{"- ``` x ```", blockOf(jsonList("bullet", jsonSection(jsonCode(" x "))))},
		{"- ```\nx\n```", blockOf(jsonSection(jsonText("- ")), jsonPre("x"))},
		// After the item's first text a fence opens a block.
		{"- item ```x```", blockOf(jsonList("bullet", jsonSection(jsonText("item "))), jsonPre("x"))},
	} {
		got := mustJSON(Convert(c.in))
		if got != c.want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, c.want)
		}
		if strings.Contains(got, `"elements":null`) || strings.Contains(got, `"elements":[]`) {
			t.Errorf("Convert(%q) holds an empty element: %s", c.in, got)
		}
	}
	if code, _ := CodeAndLinkSpans("- ```x @here```"); len(code) != 1 || code[0] != [2]int{5, 12} {
		t.Errorf("CodeAndLinkSpans of an item's fence = %v, want [[5 12]]", code)
	}
}

// A fence opens a block after text only when it holds more than white
// space, and the text after the fence that closes a block opened after
// text goes on as its line: it starts no list and no quote.
func TestFenceAfterTextHoldsTextAndItsLineGoesOn(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"x ```\n\n``` y", blockOf(jsonSection(jsonText("x ```\n\n``` y")))},
		{"x ``` ``` y", blockOf(jsonSection(jsonText("x ``` ``` y")))},
		{"a ``` ``` ``` b", blockOf(jsonSection(jsonText("a ``` ``` ``` b")))},
		{"use ```foo()``` - it works", blockOf(jsonSection(jsonText("use ")), jsonPre("foo()"), jsonSection(jsonText(" - it works")))},
		{"x ```a``` 2. two", blockOf(jsonSection(jsonText("x ")), jsonPre("a"), jsonSection(jsonText(" 2. two")))},
		{"x ```a``` > q", blockOf(jsonSection(jsonText("x ")), jsonPre("a"), jsonSection(`{"type":"text","text":" \u003e q"}`))},
		{"x ```a``` - b ```c``` - d", blockOf(jsonSection(jsonText("x ")), jsonPre("a"), jsonSection(jsonText(" - b ")), jsonPre("c"), jsonSection(jsonText(" - d")))},
		// The next line starts as a line does.
		{"x ```a```\n- b", blockOf(jsonSection(jsonText("x ")), jsonPre("a"), jsonList("bullet", jsonSection(jsonText("b"))))},
		// A fence at a line's start is upstream's, as it was.
		{"```a``` - b", blockOf(jsonPre("a"), jsonList("bullet", jsonSection(jsonText("b"))))},
	} {
		if got := mustJSON(Convert(c.in)); got != c.want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, c.want)
		}
	}
}

// Ticks in a row before code are kept, every one of them: six of them
// are no fence that holds nothing, and CodeAndLinkSpans gives where
// the code is.
func TestTicksInARowBeforeCodeStayText(t *testing.T) {
	text := func(s string) string { return `{"type":"text","text":` + strconv.Quote(s) + `}` }
	code := func(s string) string { return `{"type":"text","text":` + strconv.Quote(s) + `,"style":{"code":true}}` }
	section := func(elements ...string) string {
		return `{"type":"rich_text_section","elements":[` + strings.Join(elements, ",") + `]}`
	}
	pre := func(s string) string {
		return `{"type":"rich_text_preformatted","elements":[` + text(s) + `],"border":0}`
	}
	for _, c := range []struct {
		in, code string
		want     []string
	}{
		{"a ```````x` b", "x", []string{section(text("a ``````"), code("x"), text(" b"))}},
		{"a ```````x @here` b", "x @here", []string{section(text("a ``````"), code("x @here"), text(" b"))}},
		{"a `````` `x` b", "x", []string{section(text("a `````` "), code("x"), text(" b"))}},
		{"a ``````", "", []string{section(text("a ``````"))}},
		{"a ```\n``` b", "", []string{section(text("a ```\n``` b"))}},
		// The first fence that holds something: two ticks are its code.
		{"a `````````x``` b", "``x", []string{section(text("a ````")), pre("``x"), section(text(" b"))}},
	} {
		want := `{"type":"rich_text","elements":[` + strings.Join(c.want, ",") + `]}`
		if got := mustJSON(Convert(c.in)); got != want {
			t.Errorf("Convert(%q)\n got  %s\n want %s", c.in, got, want)
		}
		var held string
		spans, _ := CodeAndLinkSpans(c.in)
		for _, span := range spans {
			held += c.in[span[0]:span[1]]
		}
		if len(spans) > 1 || held != c.code {
			t.Errorf("CodeAndLinkSpans(%q) = %v, which hold %q, want %q", c.in, spans, held, c.code)
		}
	}
}

// CodeAndLinkSpans names the code and the links Convert makes, no more
// and no less, on every text of TestMemoChangesNoConversion: the text
// in its code spans is the text of the block's code, each of its link
// spans holds the text of one of the block's links, in order, and the
// spans of each kind come in order, none inside another.
func TestCodeAndLinkSpansAreWhatConvertMakes(t *testing.T) {
	t.Parallel()
	texts := testInputs(t)
	everyText([]string{"*", "_", "~", "`", ">", " ", "\n", "a"}, 5, func(s string) { texts = append(texts, s) })
	everyText([]string{"a", ".", "/", "(", ")", ":", "@", "<", ">", "|", "*", " ", "["}, 4, func(s string) { texts = append(texts, s) })
	texts = append(texts, randomTexts(3000, 24)...)
	// Ticks in a row, of every length up to ten.
	for n := 2; n <= 10; n++ {
		everyText([]string{strings.Repeat("`", n), "`", "x", " ", "\n"}, 5, func(s string) { texts = append(texts, s) })
	}
	withCode, withLinks, wrong := 0, 0, 0
	for _, text := range texts {
		if strings.TrimSpace(text) == "" {
			continue
		}
		code, links := CodeAndLinkSpans(text)
		// A tick lies between two code spans; two links can touch.
		for apart, spans := range [][][2]int{links, code} {
			end := -1
			for _, span := range spans {
				if span[0] < end+apart || span[1] < span[0] {
					t.Fatalf("CodeAndLinkSpans(%q) = %v, %v, want each in order and apart", text, code, links)
				}
				end = span[1]
			}
		}
		var inSpans strings.Builder
		for _, span := range code {
			// A block drops the line break before its closing fence.
			inSpans.WriteString(strings.TrimSuffix(text[span[0]:span[1]], "\n"))
		}
		var inBlock strings.Builder
		var blockLinks []string
		plainTicks := 0
		var walk func(elements []slack.RichTextElement)
		inline := func(elements []slack.RichTextSectionElement, all bool) {
			for _, e := range elements {
				switch v := e.(type) {
				case *slack.RichTextSectionTextElement:
					if all || v.Style != nil && v.Style.Code {
						inBlock.WriteString(v.Text)
					} else {
						plainTicks += strings.Count(v.Text, "`")
					}
				case *slack.RichTextSectionLinkElement:
					blockLinks = append(blockLinks, v.Text)
				}
			}
		}
		walk = func(elements []slack.RichTextElement) {
			for _, e := range elements {
				switch v := e.(type) {
				case *slack.RichTextSection:
					inline(v.Elements, false)
				case *slack.RichTextQuote:
					inline(v.Elements, false)
				case *slack.RichTextPreformatted:
					inline(v.Elements, true)
				case *slack.RichTextList:
					walk(v.Elements)
				}
			}
		}
		walk(parseBlock(text, true).Elements)
		if len(code) > 0 {
			withCode++
		}
		if len(links) > 0 {
			withLinks++
		}
		ok := inSpans.String() == inBlock.String() && len(links) == len(blockLinks)
		for i := 0; ok && i < len(links); i++ {
			ok = strings.Contains(text[links[i][0]:links[i][1]], blockLinks[i])
		}
		if !ok {
			if wrong++; wrong <= 10 {
				t.Errorf("CodeAndLinkSpans(%q) = %v, %v: the code spans hold %q and the block's code is %q, its links %q", text, code, links, inSpans.String(), inBlock.String(), blockLinks)
			}
		}
		// No tick is dropped, in the texts of ticks in a row (the
		// others hold links, whose ticks are not counted here): each
		// is text, code, or one of the ticks around a span, which are
		// two for a run and six for a block.
		around := strings.Count(text, "`") - strings.Count(inBlock.String(), "`") - plainTicks - 2*len(code)
		if strings.Trim(text, "`x \n") == "" && (around < 0 || around%4 != 0 || around > 4*len(code)) {
			if wrong++; wrong <= 10 {
				t.Errorf("Convert(%q) keeps %d ticks as text and %d as code around %d spans, of %d", text, plainTicks, strings.Count(inBlock.String(), "`"), len(code), strings.Count(text, "`"))
			}
		}
	}
	t.Logf("%d texts, %d with code, %d with links, %d wrong", len(texts), withCode, withLinks, wrong)
}

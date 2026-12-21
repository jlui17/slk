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

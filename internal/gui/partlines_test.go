package gui

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// put is what a page has of a part once it takes l, was being its lines
// before, and sent how many lines came as HTML.
func (l sentLines) put(was []string) (html string, lines []string, sent int) {
	for _, line := range l.Lines {
		switch line := line.(type) {
		case int:
			lines = append(lines, was[line])
		case float64: // as JSON has it
			lines = append(lines, was[int(line)])
		case string:
			lines = append(lines, line)
			if line != "" {
				sent++
			}
		}
	}
	return strings.Replace(l.HTML, PartLine, PartLine+strings.Join(append(slices.Clone(lines), ""), PartLine), 1), lines, sent
}

// Whatever changes in the panel, the lines that changed put among those
// the page has are the part, byte for byte; and what a reply that grows
// sends is its own line. The steps are the page's too (session-lines.mjs,
// fixture/wire/lines.json); write them again with
//
//	tools/go.sh test ./internal/gui -run TestChangedLines -args -write-fixtures
func TestChangedLines_PutAmongThoseBeforeAreThePart(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "fix <!--line--> it"}, {Kind: SessionItemText, Text: "Looking. <!--line-->\n\n```html\n<!--line-->\n```"}, tool("Read", "/a.go"), tool("Bash", "go vet"),
		{Kind: SessionItemText, Text: "Done."}, {Kind: SessionItemText, Text: "Done."}, {Kind: SessionItemTurn},
		{Kind: SessionItemYou, Text: "and now?"}, tool("Read", "/b.go"), {Kind: SessionItemText, Text: "It", Coming: true},
	}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 12 s", End: 6, Key: 0}, {At: 7, Under: true, Text: "Working for", Took: "4 s", Since: 1, Now: 5, End: 10, Live: true, Key: 7}}
	was := renderSessionPanelLines(v)
	_, lines, _ := cutLines(was)
	type sentStep struct {
		Step string `json:"step"`
		Sent any    `json:"sent"`
		HTML string `json:"html"`
	}
	shown := func(html string) string { return strings.ReplaceAll(html, PartLine, "") }
	whole, _ := changedLines("", was)
	sent := []sentStep{{"the whole part", whole, shown(was)}}
	steps := []struct {
		name string
		do   func()
		sent int
	}{
		{"the reply grows", func() { v.Items[9].Text = "It works" }, 1},
		{"nothing", func() {}, 0},
		{"a second goes by", func() { v.Turns[1].Took, v.Turns[1].Now = "5 s", 6 }, 1},
		{"another text comes", func() {
			v.Items = append(v.Items, SessionItem{Kind: SessionItemText, Text: "And", Coming: true})
			v.Items[9].Coming, v.Turns[1].End = false, 11
		}, 2},
		{"a text comes that says what two above say", func() {
			v.Items = append(v.Items, SessionItem{Kind: SessionItemText, Text: "Done."})
			v.Turns[1].End = 12
		}, 1},
		{"the first items leave", func() {
			v.Items, v.Earlier = v.Items[7:], 7
			v.Turns = []SessionTurn{v.Turns[1]}
			v.Turns[0].At, v.Turns[0].End = 0, 5
		}, 0},
		{"the first item leaves and a text comes", func() {
			v.Items, v.Earlier = append(v.Items[1:], SessionItem{Kind: SessionItemText, Text: "Last."}), 8
			v.Turns[0].Under, v.Turns[0].End = false, 5
		}, 2},
		{"the first item leaves and another text comes", func() {
			v.Items, v.Earlier, v.Turns = append(v.Items[1:], SessionItem{Kind: SessionItemText, Text: "Done."}), 9, nil
		}, 1},
		{"no item is left", func() { v.Items, v.Turns = nil, nil }, 0},
		{"one comes", func() { v.Items = []SessionItem{{Kind: SessionItemText, Text: "Hello"}} }, 1},
	}
	for _, st := range steps {
		st.do()
		html := renderSessionPanelLines(v)
		l, ok := changedLines(was, html)
		if !ok {
			t.Fatalf("%s: the part has no lines", st.name)
		}
		var got string
		var n int
		if got, lines, n = l.put(lines); got != html {
			t.Errorf("%s: the lines put among those before are not the part:\n%s\nwant\n%s", st.name, got, html)
		}
		if n != st.sent {
			t.Errorf("%s: %d lines sent, want %d: %v", st.name, n, st.sent, l.Lines)
		}
		sent = append(sent, sentStep{st.name, l, shown(html)})
		was = html
	}
	fixture, err := json.MarshalIndent(sent, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join("..", "..", "tools", "pagetest", "fixture", "wire", "lines.json")
	if *writeFixtures {
		if err := os.WriteFile(path, fixture, 0o644); err != nil {
			t.Fatal(err)
		}
	} else if got, err := os.ReadFile(path); err != nil || string(got) != string(fixture) {
		t.Errorf("%s is not what slk sends (err %v); write it again with -write-fixtures", path, err)
	}
	if l, ok := changedLines("", was); !ok || !slices.Equal(l.Lines, []any{lines[0]}) {
		t.Errorf("a part that had no lines is not sent with all of its own: %v %v", l, ok)
	}
	if _, ok := changedLines(was, "<p>none</p>"); ok {
		t.Error("a part that has no lines is sent as lines")
	}
}

// Every line is whole by itself: what it opens, it closes.
func TestSessionPanelLines_EachIsWholeByItself(t *testing.T) {
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "a"}, tool("Read", "/a.go"), {Kind: SessionItemText, Text: "one"}, tool("Bash", "go vet"), {Kind: SessionItemText, Text: "two"}, {Kind: SessionItemTurn},
		{Kind: SessionItemText, Text: "alone"}, tool("Read", "/b.go"), {Kind: SessionItemText, Text: "three"}, {Kind: SessionItemTurn},
		{Kind: SessionItemYou, Text: "b"}, {Kind: SessionItemText, Text: "four"}, tool("Bash", "go test"),
	}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 1 s", End: 5, Key: 0}, {At: 6, Text: "Worked for 2 s", End: 9, Key: 6}, {At: 10, Under: true, Text: "Working", End: 13, Live: true, Key: 10}}
	rest, lines, _ := cutLines(renderSessionPanelLines(v))
	// The page puts the lines at the first comment, whatever it says.
	if n := strings.Count(rest, "<!--"); n != 1 {
		t.Errorf("the part around its lines holds %d comments, want the one where they go: %s", n, rest)
	}
	if len(lines) < 7 {
		t.Fatalf("%d lines, want the messages, the folds and the texts apart: %q", len(lines), lines)
	}
	for _, l := range lines {
		for _, tag := range []string{"details", "div", "p", "summary"} {
			depth := 0
			for i := range l {
				if strings.HasPrefix(l[i:], "<"+tag+">") || strings.HasPrefix(l[i:], "<"+tag+" ") {
					depth++
				}
				if strings.HasPrefix(l[i:], "</"+tag+">") {
					if depth--; depth < 0 {
						break
					}
				}
			}
			if depth != 0 {
				t.Errorf("a line does not close each %s it opens: %s", tag, l)
			}
		}
	}
}

// A page that says lines=2 gets each commit's changed lines, from the
// commit that set the part before it, and in a snapshot all of them; every
// other part comes whole, one that holds the mark itself too. A page that
// says anything else gets every part whole: one an older slk served says
// lines=1, and reads another form of the lines.
func TestServerSendsTheChangedLinesToAPageThatTakesThem(t *testing.T) {
	s := batchedStore()
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemYou, Text: "hello"}, {Kind: SessionItemText, Text: "A", Coming: true}}
	s.SetSessionPanel(v)
	s.Commit("", time.Time{}, 0, 0)
	from := s.Version()
	const marked = "<p>a" + PartLine + "b" + PartLine + "c</p>"
	htmls := []string{s.parts[partSession].html}
	for _, text := range []string{"A re", "A reply"} {
		v.Items = []SessionItem{v.Items[0], {Kind: SessionItemText, Text: text, Coming: true}}
		s.SetSessionPanel(v)
		s.pending[partThread] = rendered{name: partThread, html: marked}
		s.Commit("p1", time.Time{}, 0, 0)
		htmls = append(htmls, s.parts[partSession].html)
		s.SetToasts([]Toast{{ID: 1, Text: text}})
		s.Commit("", time.Time{}, 0, 0) // one that changes no line
	}
	srv := &Server{store: s}
	get := func(q string) (out struct {
		Snapshot bool
		Commits  []struct {
			Version uint64
			By      string
			Parts   map[string]json.RawMessage
		}
	}) {
		t.Helper()
		rec := httptest.NewRecorder()
		srv.commits(rec, httptest.NewRequest(http.MethodGet, "/commits?"+q, nil))
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	whole := func(raw json.RawMessage) (html string) { _ = json.Unmarshal(raw, &html); return html }
	got := get(fmt.Sprintf("since=%d&lines=2", from))
	if got.Snapshot || len(got.Commits) != 4 {
		t.Fatalf("got %d commits (snapshot %v), want 4", len(got.Commits), got.Snapshot)
	}
	_, lines, _ := cutLines(htmls[0])
	for i, set := range []uint64{from, from + 1} {
		c := got.Commits[2*i]
		var l sentLines
		if err := json.Unmarshal(c.Parts[partSession], &l); err != nil || c.By != "p1" || whole(c.Parts[partThread]) != marked {
			t.Fatalf("commit %d is not by p1 with its thread whole and its session part's lines: %v %s", c.Version, err, c.Parts)
		}
		if l.From != set {
			t.Errorf("commit %d says its lines are from commit %d, and %d set the part before it", c.Version, l.From, set)
		}
		var html string
		var n int
		if html, lines, n = l.put(lines); html != htmls[i+1] || n != 1 {
			t.Errorf("commit %d sends %d lines, which put among those before give\n%s\nwant\n%s", c.Version, n, html, htmls[i+1])
		}
	}
	for _, q := range []string{"since=99&lines=2", "lines=2"} {
		got := get(q)
		var l sentLines
		if err := json.Unmarshal(got.Commits[0].Parts[partSession], &l); err != nil || !got.Snapshot || l.From != 0 {
			t.Fatalf("GET commits?%s is not a snapshot with every line: %v %+v", q, err, l)
		}
		if html, _, _ := l.put(nil); html != htmls[2] || whole(got.Commits[0].Parts[partThread]) != marked {
			t.Errorf("GET commits?%s sends another part:\n%s\nwant\n%s", q, html, htmls[2])
		}
	}
	for _, q := range []string{fmt.Sprintf("since=%d", from), fmt.Sprintf("since=%d&lines=1", from), "", "lines=1", "lines=true"} {
		cs := get(q).Commits
		if html := whole(cs[max(0, len(cs)-2)].Parts[partSession]); html != htmls[2] {
			t.Errorf("GET commits?%s does not send the part whole: %.80s", q, html)
		}
	}
}

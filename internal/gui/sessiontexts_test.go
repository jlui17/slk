package gui

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/gammons/slk/internal/pinned"
)

// renderedTexts is the texts whose Markdown is rendered from here on, in
// the order of the renders.
func renderedTexts(t *testing.T) *[]string {
	t.Helper()
	render := sessionMarkdown
	var texts []string
	sessionMarkdown = func(src string) (string, bool) {
		texts = append(texts, src)
		return render(src)
	}
	t.Cleanup(func() { sessionMarkdown = render })
	return &texts
}

// sessionPartOf is the session part after s drew v.
func sessionPartOf(t *testing.T, s *Store, v SessionPanel) string {
	t.Helper()
	s.SetSessionPanel(v)
	html, _, _ := s.Part(partSession)
	return html
}

// sessionReadStore is a store a page reads, so it keeps what it draws.
func sessionReadStore() *Store {
	s := NewStore()
	s.join()
	return s
}

// While a text comes, a draw renders that text's Markdown and no other:
// the texts above it are the last draw's. Its whole line renders nothing
// when it is the text as it came, and itself when it is not.
func TestSessionTexts_ATextThatComesRendersOnlyItself(t *testing.T) {
	v := sessionPanelOf(pinned.StateWorking)
	for i := range 199 {
		v.Items = append(v.Items, SessionItem{Kind: SessionItemText, Text: fmt.Sprintf("Text **%d** of the reply.", i)})
	}
	v.Items = append(v.Items, SessionItem{Kind: SessionItemText, Coming: true, Text: "It"})
	last := len(v.Items) - 1
	s := sessionReadStore()
	rendered := renderedTexts(t)
	draw := func(what string, want ...string) {
		t.Helper()
		*rendered = nil
		if got, full := sessionPartOf(t, s, v), renderSessionPanelLines(v); got != full {
			t.Errorf("%s: the draw is not a full build's\n%s\nwant\n%s", what, got, full)
		}
		// The full build above rendered every text; the draw's own are
		// the renders before those.
		own := (*rendered)[:len(*rendered)-len(v.Items)]
		if !slices.Equal(own, want) {
			t.Errorf("%s: the draw rendered %d texts %q, want %q", what, len(own), own, want)
		}
	}
	*rendered = nil
	sessionPartOf(t, s, v)
	if n := len(*rendered); n != 200 {
		t.Fatalf("the first draw rendered %d texts, want all 200", n)
	}
	v.Items = slices.Clone(v.Items)
	v.Items[last].Text = "It comes"
	draw("the text grew", "It comes")
	v.Items = slices.Clone(v.Items)
	v.Items[last].Text = "It comes in `pieces`."
	draw("the text grew again", "It comes in `pieces`.")
	v.Items = slices.Clone(v.Items)
	v.Items[last].Coming = false
	draw("its whole line is the text as it came")
	v.Items = slices.Clone(v.Items)
	v.Items[last].Text = "It came in `pieces`, and whole."
	draw("its whole line is another text", "It came in `pieces`, and whole.")
	draw("nothing changed")
}

// sessionEveryItem is a panel with an item of every kind, and of every
// shape a kind draws in.
func sessionEveryItem() SessionPanel {
	v := sessionPanelOf(pinned.StateWorking)
	bash := tool("Bash", "go test ./...")
	bash.HasOutput, bash.Output = true, "ok **pkg**\nPASS"
	edit := tool("Edit", "/a.go")
	edit.Added, edit.Removed, edit.Diff = 2, 1, " func Hit() {\n-\treturn m[k] != nil\n+\te := m[k]\n+\treturn e != nil\n }"
	todo := tool("TodoWrite", "")
	todo.Todos = []SessionTodo{{Text: "Fix it", Status: "completed"}, {Text: "Push it", Status: "in_progress"}}
	failed := tool("Bash", "false")
	failed.Failed = true
	stopped := tool("Bash", "sleep 100")
	stopped.Stopped = true
	long := tool("Bash", "one line")
	long.Whole = "one line\nand another"
	v.Items = []SessionItem{
		{Kind: SessionItemYou, Text: "Fix **it**\nand push."},
		{Kind: SessionItemText, Text: "## Plan\n\nThe build **passes**.\n\n- [x] cache\n- read [the doc](https://example.com/doc)\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n```go\nfunc f() {}\n```\n\n```diff\n-a\n+b\n```"},
		tool("Read", "/a.go"), bash, edit, todo, failed, stopped, long,
		{Kind: SessionItemAnswer, Text: "Allowed", Tool: "Bash", Detail: "git push"},
		tool("Bash", "git push"),
		{Kind: SessionItemError, Text: "The API said <no>."},
		{Kind: SessionItemNote, Text: "a line that is no JSON"},
		{Kind: SessionItemWork, Text: "The agent finished.", WorkKind: "agent"},
		{Kind: SessionItemText, Text: "Pushed."},
		{Kind: SessionItemTurn},
		{Kind: SessionItemLost, Text: "slk lost the session here.", Work: []SessionWork{{Kind: "command", What: "npm run dev"}, {Kind: "agent", What: "Review & fix"}}},
		{Kind: SessionItemYou, Text: "Continue.", BySlk: true, Note: "Note from slk."},
		{Kind: SessionItemYou, Text: "And tell me.", Note: "Note two"},
		{Kind: SessionItemTurn, Text: "Stopped by you"},
		{Kind: SessionItemYou, Text: "Say it twice."},
		{Kind: SessionItemText, Text: "Pushed."},
		{Kind: SessionItemText, Coming: true, Text: "The build **passes** and *one\n\n- a list\n- of tw\n\n```go\nfunc f() {"},
	}
	v.Turns = []SessionTurn{{At: 0, Under: true, Text: "Worked for 12 s"}, {At: 20, Under: true, Text: "Working for", Took: "3 s", Since: 100, Now: 103}}
	v.Work = []SessionWork{{Kind: "command", What: "npm run dev", Started: "started 2 min ago", ID: "w1"}}
	v.Earlier, v.Prompts = 3, 9
	return v
}

// A draw that takes its texts from the last draw is the full build of
// the same panel, byte for byte (docs/fork.md, "Render caches"), over
// every kind of item and every way a draw differs from the one before:
// a text grows, its whole line takes its place or says another text, a
// text above changes, items come and go above the texts, two texts say
// the same, the session's state and cards change, and another thread's
// session is drawn and then this one again. Nothing else reaches a
// text's HTML: its Markdown is drawn with classes the page's stylesheet
// colours (no theme), wrapped by the browser (no width), and resolves no
// emoji and no name.
func TestSessionTexts_ADrawEqualsAFullBuild(t *testing.T) {
	s := sessionReadStore()
	v := sessionEveryItem()
	last := len(v.Items) - 1
	other := sessionPanelOf(pinned.StateFollowing)
	other.ThreadTS = "2.000200"
	other.Items = []SessionItem{{Kind: SessionItemYou, Text: "hi"}, {Kind: SessionItemText, Text: "Pushed."}, {Kind: SessionItemText, Text: "Another *session*."}}
	steps := []struct {
		name string
		to   func()
	}{
		{"the first draw", func() {}},
		{"the same again", func() {}},
		{"the coming text grew", func() { v.Items[last].Text += " return 1\n}\n```\n\nAnd **more" }},
		{"its whole line is the text as it came", func() { v.Items[last].Coming = false }},
		{"its whole line says another text", func() { v.Items[last].Text = "The build **passes**.\n\n```go\nfunc f() { return 1 }\n```" }},
		{"a text above changed", func() { v.Items[1].Text = "## Plan\n\nThe build *fails*." }},
		{"one of two equal texts changed", func() { v.Items[14].Text = "Pushed, twice." }},
		{"both say the first's text again", func() { v.Items[14].Text, v.Items[21].Text = "Pushed.", "Pushed, twice." }},
		{"the first items left the panel", func() {
			v.Items, v.Earlier, v.Turns = v.Items[2:], v.Earlier+2, []SessionTurn{{At: 18, Under: true, Text: "Working"}}
		}},
		{"a prompt and a text that comes", func() {
			v.Items = append(v.Items, SessionItem{Kind: SessionItemYou, Text: "more"}, SessionItem{Kind: SessionItemText, Coming: true, Text: "Mo"})
		}},
		{"a call after the text that came", func() {
			v.Items[len(v.Items)-1] = SessionItem{Kind: SessionItemText, Text: "More."}
			v.Items = append(v.Items, tool("Bash", "ls"))
		}},
		{"it asks", func() {
			v.Word = pinned.SessionWord(pinned.Session{State: pinned.StateAsks}, time.Time{})
			v.Ask = &SessionAsk{Request: "r1", Tool: "Bash", Detail: "ls"}
		}},
		{"it stopped", func() {
			v.Word, v.Running, v.Ask = pinned.SessionWord(pinned.Session{State: pinned.StateStopped}, time.Time{}), false, nil
			v.Stopped = &SessionStopped{Why: "Claude Code exited.", Stderr: []string{"error: unknown option"}, Continue: true}
		}},
		{"another thread's session", func() { v, other = other, v }},
		{"this one again", func() { v, other = other, v }},
		{"a text left the panel", func() {
			v.Items = slices.DeleteFunc(v.Items, func(it SessionItem) bool { return strings.HasPrefix(it.Text, "## Plan") })
		}},
		{"no session", func() { v = SessionPanel{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.000100"} }},
		{"no thread", func() { v = SessionPanel{} }},
		{"the session again", func() { v = sessionEveryItem() }},
	}
	for _, step := range steps {
		v.Items, v.Turns = slices.Clone(v.Items), slices.Clone(v.Turns)
		step.to()
		got := sessionPartOf(t, s, v)
		for i, it := range v.Items {
			if it.html != nil {
				t.Fatalf("%s: the draw wrote its HTML into the caller's item %d", step.name, i)
			}
		}
		if full := renderSessionPanelLines(v); got != full {
			t.Errorf("%s: the draw is not a full build's\n%s\nwant\n%s", step.name, got, full)
		}
	}
}

// What a draw does not show is not kept: a text that left the panel and
// comes again is rendered again, so the store holds the HTML of no more
// texts than the part it drew last shows.
func TestSessionTexts_ATextTheDrawDoesNotShowLeaves(t *testing.T) {
	s := sessionReadStore()
	v := sessionPanelOf(pinned.StateFollowing)
	a, b := SessionItem{Kind: SessionItemText, Text: "A."}, SessionItem{Kind: SessionItemText, Text: "B."}
	rendered := renderedTexts(t)
	for _, step := range []struct {
		items []SessionItem
		want  []string
	}{
		{[]SessionItem{a, b}, []string{"A.", "B."}},
		{[]SessionItem{b}, nil},
		{[]SessionItem{a, b}, []string{"A."}},
		{[]SessionItem{b, a, b, a}, nil},
		{nil, nil},
		{[]SessionItem{a, a}, []string{"A."}},
	} {
		v.Items = step.items
		*rendered = nil
		sessionPartOf(t, s, v)
		if !slices.Equal(*rendered, step.want) {
			t.Errorf("a draw of %d texts rendered %q, want %q", len(step.items), *rendered, step.want)
		}
		if len(s.sessionTexts) > len(step.items) {
			t.Errorf("after a draw of %d texts the store keeps %d", len(step.items), len(s.sessionTexts))
		}
	}
}

// A render whose highlighting ran out of time is not what the text alone
// gives, so it is drawn and not kept: the next draw renders the text
// again.
func TestSessionTexts_ARenderThatRanOutOfTimeIsNotKept(t *testing.T) {
	s := sessionReadStore()
	v := sessionPanelOf(pinned.StateFollowing)
	v.Items = []SessionItem{{Kind: SessionItemText, Text: "```go\nx := 1\n```"}}
	render := sessionMarkdown
	t.Cleanup(func() { sessionMarkdown = render })
	renders, inTime := 0, false
	sessionMarkdown = func(src string) (string, bool) {
		renders++
		if inTime {
			return "<p>highlighted</p>", true
		}
		return "<p>plain</p>", false
	}
	for i, want := range []struct {
		inTime  bool
		html    string
		renders int
	}{{false, "<p>plain</p>", 1}, {false, "<p>plain</p>", 2}, {true, "<p>highlighted</p>", 3}, {false, "<p>highlighted</p>", 3}} {
		inTime = want.inTime
		// The part differs by one attribute a draw, so every draw is kept.
		v.Prompts = i
		if got := sessionPartOf(t, s, v); !strings.Contains(got, `<div class="sp-text">`+want.html+`</div>`) || renders != want.renders {
			t.Errorf("draw %d: %d renders, want %d, and %s in\n%s", i, renders, want.renders, want.html, got)
		}
	}
}

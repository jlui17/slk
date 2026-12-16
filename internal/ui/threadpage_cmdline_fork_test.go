package ui

import (
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
)

// Every command in slk's table has its decision for the page, and the
// table names no command slk does not have.
func TestPageCommandLineDecidesEveryCommand(t *testing.T) {
	for name := range commands {
		if _, ok := pageCommandRules[name]; !ok {
			t.Errorf(":%s has no decision for the page", name)
		}
	}
	for name := range pageCommandRules {
		if _, ok := commands[name]; !ok {
			t.Errorf("the page's table names :%s, which slk does not have", name)
		}
	}
}

// The commands the table routes are the ones cmdline.js has routes for.
func TestPageCommandLineRoutesAreThePages(t *testing.T) {
	src, err := os.ReadFile("../gui/assets/cmdline.js")
	if err != nil {
		t.Fatal(err)
	}
	body := regexp.MustCompile(`(?s)const routes = \{(.*?)\n  \};`).FindSubmatch(src)
	if body == nil {
		t.Fatal("no routes in cmdline.js")
	}
	var page []string
	for _, m := range regexp.MustCompile(`(?m)^    (\w+):`).FindAllSubmatch(body[1], -1) {
		page = append(page, string(m[1]))
	}
	slices.Sort(page)
	var routed []string
	for n, r := range pageCommandRules {
		if r.kind() == gui.CommandRoutes {
			routed = append(routed, n)
		}
	}
	slices.Sort(routed)
	if !slices.Equal(page, routed) {
		t.Errorf("cmdline.js routes %v, slk's table routes %v", page, routed)
	}
}

// The command-line part lists slk's names in the order Tab completes
// them, each with its decision.
func TestPageCommandLinePartListsSlksNames(t *testing.T) {
	_, _, pageURL := headerApp(t)
	part := fetchPart(t, pageURL, "command-line")
	var got []string
	for _, m := range regexp.MustCompile(`<i data-name="([^"]+)" data-kind="([a-z]+)"></i>`).FindAllStringSubmatch(part, -1) {
		got = append(got, m[1]+"="+m[2])
	}
	var want []string
	for _, n := range matchingCommands("") {
		want = append(want, n+"="+pageCommandRules[n].kind())
	}
	if !slices.Equal(got, want) || len(want) != len(commands) {
		t.Errorf("part %v, want %v", got, want)
	}
}

// :version runs through slk's handler, and the outcome says what slk's
// toast says; a refused command and an unknown one change nothing and
// say why, the unknown one in slk's prompt's words.
func TestPageCommandLine(t *testing.T) {
	app, _, pageURL := headerApp(t)
	app.buildInfo = "slk 1.4.0 (abc1234)"
	before := terminalOf(app)
	run := func(id, line string) string {
		pageRun(t, app, onWorkspace(gui.ActionCommandLine, id, "T1", &gui.CommandLine{Line: line}))
		return pageOutcomeOf(t, pageURL, id)
	}
	if got := run("c1", "version"); got != "done slk 1.4.0 (abc1234)." {
		t.Errorf(":version: %q", got)
	}
	if got := app.statusbar.Toast(); got != "slk 1.4.0 (abc1234)" {
		t.Errorf("slk's own toast is %q, as :version in the terminal says it", got)
	}
	for line, want := range map[string]string{
		"sp":        "refused " + notWindows,
		"  compact": "refused Compact changes the terminal's look; the page keeps its own.",
		"pins":      "refused The page runs :pins itself; slk was asked nothing.",
		"frob now":  "refused Unknown command: frob.",
		"huddle":    "refused The page runs :huddle itself; slk was asked nothing.",
		"":          "refused Type a command after the colon.",
	} {
		if got := run("c-"+strings.TrimSpace(line), line); got != want {
			t.Errorf("%q: %q, want %q", line, got, want)
		}
	}
	if after := terminalOf(app); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
	if got := pageToastsOf(t, pageURL); len(got) != 0 {
		t.Errorf("the page has toasts %q: the outcomes say them", got)
	}
}

// :delmarks from the page deletes what the terminal's :delmarks deletes,
// letters run together or apart, in the one store both read, and says
// nothing, as the terminal says nothing.
func TestPageCommandLineDelMarksIsTheTerminals(t *testing.T) {
	set := func(app *App) {
		for _, l := range []string{"A", "b", "c"} {
			app.marks.Set("T1", l, Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: l})
		}
	}
	kept := func(app *App) (out string) {
		for _, l := range []string{"A", "b", "c"} {
			if _, ok := loadMark(t, app, l); ok {
				out += l
			}
		}
		return out
	}
	for _, line := range []string{"delmarks Ab", "delmarks A b"} {
		key, _ := marksApp(t)
		set(key)
		executeCommand(key, line)
		page, pageURL := marksApp(t)
		set(page)
		pageRun(t, page, onWorkspace(gui.ActionCommandLine, "d1", "T1", &gui.CommandLine{Line: line}))
		if got, want := kept(page), kept(key); got != want || want != "c" {
			t.Errorf("%q: the page kept %q, the terminal %q; want c", line, got, want)
		}
		if got := pageOutcomeOf(t, pageURL, "d1"); got != "done " {
			t.Errorf("%q: outcome %q", line, got)
		}
	}
}

// The command line names the workspace slk shows, as every move does.
func TestPageCommandLineRefusesAnotherWorkspace(t *testing.T) {
	app, _, pageURL := headerApp(t)
	pageRun(t, app, onWorkspace(gui.ActionCommandLine, "c1", "T2", &gui.CommandLine{Line: "version"}))
	if got := pageOutcomeOf(t, pageURL, "c1"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("outcome %q", got)
	}
}

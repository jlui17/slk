package claudesession

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The transcript's options are what the host started the session with,
// then what claude said: its init, each turn's model, each change the
// host says it took. options.jsonl started on opus, high, plan, then
// took acceptEdits, sonnet and low.
func TestTranscript_OptionsAreWhatTheHostAndClaudeSaid(t *testing.T) {
	var seen []Options
	tr, _ := replay(t, "options", func(i int, e Event, tr *Transcript) {
		if len(seen) == 0 || seen[len(seen)-1] != tr.Options {
			seen = append(seen, tr.Options)
		}
	})
	want := []Options{
		{Model: "opus", Effort: "high", Mode: "plan", Where: "folder", Chrome: "off"},               // the host's start
		{Model: "fake-opus", Effort: "high", Mode: "plan", Where: "folder", Chrome: "off"},          // claude's init
		{Model: "fake-opus", Effort: "high", Mode: "acceptEdits", Where: "folder", Chrome: "off"},   // a set the host says it took
		{Model: "fake-sonnet", Effort: "high", Mode: "acceptEdits", Where: "folder", Chrome: "off"}, // and another
		{Model: "fake-sonnet", Effort: "low", Mode: "acceptEdits", Where: "folder", Chrome: "off"},  // and another
	}
	if !slices.Equal(seen, want) {
		t.Errorf("options went\n%v\nwant\n%v", seen, want)
	}
	if tr.Options != want[len(want)-1] {
		t.Errorf("at the end %+v", tr.Options)
	}
}

// A mode claude changes by itself (leaving plan mode, a model without
// auto mode) comes as a system status line; an empty one changes
// nothing, and a long one is cut to one line.
func TestTranscript_ClaudesOwnModeChangeShows(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/w", "first", t0)
	tr.Apply(Event{Key: fixtureKey, Started: &Started{Folder: "/w", Options: map[string]string{"model": "default", "effort": "default", "mode": "plan"}}}, t0)
	tr.Apply(Event{Key: fixtureKey, Line: []byte(`{"type":"system","subtype":"status","status":null,"permissionMode":"default"}`)}, t0)
	if tr.Options.Mode != "default" {
		t.Errorf("after a status line: %+v", tr.Options)
	}
	tr.Apply(Event{Key: fixtureKey, Line: []byte(`{"type":"system","subtype":"status","status":"compacting"}`)}, t0)
	if tr.Options.Mode != "default" {
		t.Errorf("a status line with no mode changed it: %+v", tr.Options)
	}
	tr.Apply(Event{Key: fixtureKey, Options: map[string]string{"model": strings.Repeat("x", 500) + "\nsecond"}}, t0)
	if r := []rune(tr.Options.Model); len(r) > maxOption || strings.Contains(tr.Options.Model, "\n") {
		t.Errorf("a long model name: %q", tr.Options.Model)
	}
	tr.Apply(Event{Key: fixtureKey, Line: []byte(`{"type":"assistant","message":{"model":"<synthetic>","content":[]}}`)}, t0)
	if strings.Contains(tr.Options.Model, "synthetic") {
		t.Errorf("a synthetic message named the model: %q", tr.Options.Model)
	}
}

// Every value outside the tables is refused, without repeating it: the
// names a hostile page could send, bypassPermissions first.
func TestCheckOption_RefusesEveryOtherValue(t *testing.T) {
	for opt, choices := range OptionChoices {
		for _, c := range choices {
			if err := CheckOption(opt, c.Name); err != nil {
				t.Errorf("%s %s: %v", opt, c.Name, err)
			}
		}
		for _, bad := range []string{"bypassPermissions", "dontAsk", "manual", "--dangerously-skip-permissions",
			"opus --permission-mode bypassPermissions", "high --permission-mode=bypassPermissions", "--permission-mode",
			"op us", `op"us`, "-opus", "opus\n", "OPUS", strings.Repeat("x", 10000), ""} {
			err := CheckOption(opt, bad)
			if err == nil {
				t.Errorf("%s %q was taken", opt, bad)
				continue
			}
			if len(bad) > 3 && strings.Contains(err.Error(), bad) {
				t.Errorf("%s: the refusal repeats the value: %v", opt, err)
			}
		}
	}
	if err := CheckOption("permission_mode", "plan"); err == nil {
		t.Error("an unknown option was taken")
	}
	if err := (Options{Model: "opus", Effort: "high", Mode: "bypassPermissions"}).Check(); err == nil {
		t.Error("Options.Check took bypassPermissions")
	}
	if err := DefaultOptions.Check(); err != nil || DefaultOptions.Mode != "auto" {
		t.Errorf("the default options %+v: %v", DefaultOptions, err)
	}
}

// The three tables agree: Go's, the claude host's (host.py) and the
// page's (session.js). Each is the one its place checks against.
func TestOptionTablesAgree(t *testing.T) {
	read := func(parts ...string) string {
		b, err := os.ReadFile(filepath.Join(append([]string{"..", ".."}, parts...)...))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	host, page := read("tools", "claude-host", "host.py"), read("internal", "gui", "assets", "session.js")
	names := func(cs []Choice) []string {
		var out []string
		for _, c := range cs {
			out = append(out, c.Name)
		}
		return out
	}
	keys := func(src, pattern string) []string {
		m := regexp.MustCompile(pattern).FindStringSubmatch(src)
		if m == nil {
			t.Fatalf("no %s", pattern)
		}
		var out []string
		for _, k := range regexp.MustCompile(`"(\w+)":|'(\w+)'`).FindAllStringSubmatch(m[1], -1) {
			out = append(out, k[1]+k[2])
		}
		return out
	}
	for _, row := range []struct {
		opt       Option
		hostTable string
	}{{OptionModel, "MODELS"}, {OptionEffort, "EFFORTS"}, {OptionMode, "MODES"}, {OptionWhere, "WHERES"}, {OptionChrome, "CHROMES"}} {
		want := names(OptionChoices[row.opt])
		if got := keys(host, `(?m)^`+row.hostTable+` = \{(.*)\}$`); !slices.Equal(got, want) {
			t.Errorf("host.py's %s %v, Go's %v", row.hostTable, got, want)
		}
		if got := keys(page, `(?m)^\s*`+string(row.opt)+`: \[(.*)\],?$`); !slices.Equal(got, want) {
			t.Errorf("session.js's %s %v, Go's %v", row.opt, got, want)
		}
	}
}

// A thread's worktree name comes from its key alone, the same every
// time, and matches the pattern the host checks again; a key that would
// make anything else makes no name at all.
func TestWorktreeName(t *testing.T) {
	got, err := WorktreeName("C0123ABC", "1700000000.000100")
	if err != nil || got != "slack-c0123abc-1700000000000100" {
		t.Errorf("%q %v", got, err)
	}
	if again, _ := WorktreeName("C0123ABC", "1700000000.000100"); again != got {
		t.Errorf("again %q", again)
	}
	for _, k := range [][2]string{
		{"C1/../x", "1.2"}, {"C1", "../../etc"}, {"C 1", "1.2"}, {"C1", "1.2\n"}, {"C1", "1.2.3"}, {"-C1", "1.2"},
		{"C1", strings.Repeat("9", 10000)}, {"C1", "1.2;rm"}, {"C1é", "1.2"}, {"C1", "--worktree=x"},
	} {
		if name, err := WorktreeName(k[0], k[1]); err == nil {
			t.Errorf("%q makes %q", k, name)
		}
	}
	if err := (Options{Model: "opus", Effort: "high", Mode: "auto", Where: "../x"}).Check(); err == nil {
		t.Error("Options.Check took a place to run outside the table")
	}
}

// The host's worktree pattern is Go's.
func TestWorktreePatternAgrees(t *testing.T) {
	b, err := os.ReadFile(filepath.Join("..", "..", "tools", "claude-host", "host.py"))
	if err != nil {
		t.Fatal(err)
	}
	m := regexp.MustCompile(`WORKTREE_RE = re\.compile\(r"([^"]+)"\)`).FindSubmatch(b)
	if m == nil || "^"+string(m[1])+"$" != worktreeName.String() {
		t.Errorf("host.py's %q, Go's %q", m, worktreeName.String())
	}
}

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
// names a hostile page could send. bypassPermissions is a permission mode
// and nothing else: no model, effort, place or Chrome setting.
func TestCheckOption_RefusesEveryOtherValue(t *testing.T) {
	for opt, choices := range OptionChoices {
		for _, c := range choices {
			if err := CheckOption(opt, c.Name); err != nil {
				t.Errorf("%s %s: %v", opt, c.Name, err)
			}
		}
		for _, bad := range []string{"bypassPermissions", "dontAsk", "manual", "--dangerously-skip-permissions",
			"opus --permission-mode bypassPermissions", "high --permission-mode=bypassPermissions", "--permission-mode",
			"bypasspermissions", "bypassPermissions ", "bypass", "--permission-mode=bypassPermissions",
			"op us", `op"us`, "-opus", "opus\n", "OPUS", strings.Repeat("x", 10000), ""} {
			if opt == OptionMode && bad == ModeBypass {
				continue
			}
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
	// The mode is the last one offered, by its own label; the same options
	// with a mode slk does not offer are refused.
	if last := Modes[len(Modes)-1]; last.Name != ModeBypass || last.Label != "Bypass permissions" || LabelOf(OptionMode, ModeBypass) != "Bypass permissions" {
		t.Errorf("the last mode is %+v", last)
	}
	with := Options{Model: "opus", Effort: "high", Mode: ModeBypass, Where: "folder", Chrome: "off", Fast: "off"}
	if err := with.Check(); err != nil {
		t.Errorf("Options.Check refused bypassPermissions: %v", err)
	}
	if err := with.With(OptionMode, "dontAsk").Check(); err == nil {
		t.Error("Options.Check took dontAsk")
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
	host := read("tools", "claude-host", "host.py")
	parts, err := filepath.Glob(filepath.Join("..", "..", "internal", "gui", "assets", "session", "*.js"))
	if err != nil || len(parts) == 0 {
		t.Fatalf("no parts of session.js: %v", err)
	}
	var js []byte
	for _, p := range parts {
		b, err := os.ReadFile(p)
		if err != nil {
			t.Fatal(err)
		}
		js = append(js, b...)
	}
	page := string(js)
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
	}{{OptionModel, "MODELS"}, {OptionEffort, "EFFORTS"}, {OptionMode, "MODES"}, {OptionWhere, "WHERES"}, {OptionChrome, "CHROMES"}, {OptionFast, "FASTS"}} {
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

// Fast mode is named only when it is on: in what the row shows and a
// start sends back, and in the host's start request, so a session at
// standard speed is asked for as it was before slk offered fast mode.
func TestOptions_FastIsNamedOnlyWhenOn(t *testing.T) {
	o := Options{Model: "fable", Effort: "high", Mode: "auto", Where: "folder", Chrome: "on", Fast: "off"}
	if got := o.String(); got != "fable/high/auto/folder/on" {
		t.Errorf("at standard speed the row reads %q", got)
	}
	if _, named := o.Map()["fast"]; named || len(o.Map()) != 5 {
		t.Errorf("at standard speed the start names %v", o.Map())
	}
	o = o.With(OptionFast, "on")
	if got := o.String(); got != "fable/high/auto/folder/on/fast" {
		t.Errorf("with fast on the row reads %q", got)
	}
	if m := o.Map(); m["fast"] != "on" || len(m) != 6 || o.Get(OptionFast) != "on" {
		t.Errorf("with fast on the start names %v", m)
	}
	if DefaultOptions.Fast != "off" {
		t.Errorf("fast mode is %q by default", DefaultOptions.Fast)
	}
}

// What claude says of fast mode in its answer to the host's initialize
// request is kept when it is one of its three states, and nothing else
// is: the panel says it on the session's button.
func TestTranscript_FastIsWhatClaudeSaidOfIt(t *testing.T) {
	for said, want := range map[string]string{`"on"`: "on", `"off"`: "off", `"cooldown"`: "cooldown", `"<b>on</b>"`: "", `"ON"`: "", `true`: "", `""`: ""} {
		tr := NewTranscript(fixtureKey, "/w", "first", t0)
		tr.Apply(Event{Key: fixtureKey, Started: &Started{Folder: "/w", Options: map[string]string{"model": "fable", "fast": "on"}}}, t0)
		if tr.Options.Fast != "on" || tr.Fast != "" {
			t.Fatalf("at the start: asked %q, said %q", tr.Options.Fast, tr.Fast)
		}
		tr.Apply(Event{Key: fixtureKey, Line: []byte(`{"type":"control_response","response":{"subtype":"success","response":{"fast_mode_state":` + said + `}}}`)}, t0)
		if tr.Fast != want {
			t.Errorf("claude said %s: kept %q, want %q", said, tr.Fast, want)
		}
	}
}

// Claude Code says it again at the top of every init and result line,
// and that is where a change shows: a session that runs fast and is set
// to a model without fast mode says "off" from the next turn (lines as a
// real session wrote them, Claude Code 2.1.355), and a rate limit pauses
// it. A value that is no word costs neither the line nor what was kept.
func TestTranscript_FastFollowsWhatEveryTurnSays(t *testing.T) {
	tr := NewTranscript(fixtureKey, "/w", "first", t0)
	tr.Apply(Event{Key: fixtureKey, Started: &Started{Folder: "/w", Options: map[string]string{"model": "fable", "fast": "on"}}}, t0)
	line := func(raw string) {
		t.Helper()
		tr.Apply(Event{Key: fixtureKey, Line: []byte(raw)}, t0)
	}
	line(`{"type":"control_response","response":{"subtype":"success","response":{"fast_mode_state":"on"}}}`)
	line(`{"type":"system","subtype":"init","model":"claude-fable-5-2","permissionMode":"auto","fast_mode_state":"on"}`)
	line(`{"type":"result","subtype":"success","is_error":false,"duration_ms":1203,"fast_mode_state":"on"}`)
	if tr.Fast != "on" {
		t.Fatalf("after the first turn: %q, want on", tr.Fast)
	}
	// set_model opus: its answer names the model alone.
	line(`{"type":"control_response","response":{"subtype":"success","response":{"model":"claude-opus-5-6"}}}`)
	if tr.Fast != "on" {
		t.Errorf("after the answer to a model set, which says nothing of it: %q, want on", tr.Fast)
	}
	gen := tr.Gen
	line(`{"type":"system","subtype":"init","model":"claude-opus-5-6","permissionMode":"auto","fast_mode_state":"off"}`)
	if tr.Fast != "off" || tr.Gen == gen || tr.Options.Model != "claude-opus-5-6" {
		t.Errorf("after the next turn's init on a model without fast mode: said %q, model %q, redrawn %v; want off", tr.Fast, tr.Options.Model, tr.Gen != gen)
	}
	line(`{"type":"result","subtype":"success","is_error":false,"duration_ms":1313,"fast_mode_state":"cooldown"}`)
	if tr.Fast != "cooldown" {
		t.Errorf("after a result that says cooldown: %q", tr.Fast)
	}
	turns := 0
	for _, it := range tr.Items {
		if it.Kind == ItemTurnEnd {
			turns++
		}
	}
	for _, odd := range []string{`true`, `"ON"`, `{"state":"on"}`, `"<b>on</b>"`} {
		line(`{"type":"result","subtype":"success","is_error":false,"duration_ms":1405,"fast_mode_state":` + odd + `}`)
		turns++
		got := 0
		for _, it := range tr.Items {
			if it.Kind == ItemTurnEnd {
				got++
			}
		}
		if tr.Fast != "cooldown" || got != turns {
			t.Errorf("a result that says %s: kept %q (want cooldown), %d turn ends (want %d: the line still counts)", odd, tr.Fast, got, turns)
		}
	}
}

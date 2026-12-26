package ui

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/gammons/slk/internal/claudesession"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// sessionScript is the page's script for the Claude Code panel.
func sessionScript(t *testing.T) string {
	t.Helper()
	parts, err := filepath.Glob("../gui/assets/session/*.js")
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
	return string(js)
}

// The page refuses a start itself when the row was drawn again as the
// reader pressed, in the sentence slk refuses a start with when its row
// is not the thread's: one sentence for a start refused over the row.
func TestSessionOptions_ThePageRefusesAStartInSlksSentence(t *testing.T) {
	if want := `const startChanged = "` + startChanged + `";`; !strings.Contains(sessionScript(t), want) {
		t.Errorf("session.js has no %s", want)
	}
}

// fakeOptionsStore is the cache's pinned_thread_session_options, in
// memory, recording every read and write.
type fakeOptionsStore struct {
	mu   sync.Mutex
	rows map[string]claudesession.Options
	log  []string
	fail error // every write's answer while set
}

func (s *fakeOptionsStore) SessionOptions(team, ch, ts string) (string, string, string, string, string, string, bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.log = append(s.log, "read "+ts)
	o, ok := s.rows[team+"/"+ch+"/"+ts]
	return o.Model, o.Effort, o.Mode, o.Where, o.Chrome, o.Fast, ok, nil
}

func (s *fakeOptionsStore) SaveSessionOption(team, ch, ts, option, model, effort, mode, where, chrome, fast string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.log = append(s.log, fmt.Sprintf("save %s %s/%s/%s/%s", ts, model, effort, mode, where))
	if s.fail != nil {
		return s.fail
	}
	key := team + "/" + ch + "/" + ts
	o, ok := s.rows[key]
	if !ok {
		o = claudesession.Options{Model: model, Effort: effort, Mode: mode, Where: where, Chrome: chrome, Fast: fast}
	}
	given := claudesession.Options{Model: model, Effort: effort, Mode: mode, Where: where, Chrome: chrome, Fast: fast}
	s.rows[key] = o.With(claudesession.Option(option), given.Get(claudesession.Option(option)))
	return nil
}

func (s *fakeOptionsStore) writes() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []string
	for _, l := range s.log {
		if strings.HasPrefix(l, "save ") {
			out = append(out, l)
		}
	}
	return out
}

func optionsApp(t *testing.T) (*App, *followFakes, *fakeOptionsStore, pinned.Key, string) {
	t.Helper()
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	store := &fakeOptionsStore{rows: map[string]claudesession.Options{}}
	app.SetSessionOptionsStore(store)
	return app, fakes, store, k, pageURL
}

// setOption posts the reader's choice of option as the page does from
// the panel the thread shows: the session's own row where it has one,
// else a new session's (gui.SessionPanel.For).
func setOption(t *testing.T, app *App, pageURL, id string, k pinned.Key, option, value string) string {
	t.Helper()
	return setOptionFor(t, app, pageURL, id, k, option, value, panelOf(app, k).For)
}

// setOptionNext posts it as made for the thread's next new session: in
// the new session's panel where the thread's own row is a stopped
// session's, else in the row the thread shows.
func setOptionNext(t *testing.T, app *App, pageURL, id string, k pinned.Key, option, value string) string {
	t.Helper()
	v := panelOf(app, k)
	if v.New != nil {
		return setOptionFor(t, app, pageURL, id, k, option, value, gui.SessionForNew)
	}
	return setOptionFor(t, app, pageURL, id, k, option, value, v.For)
}

// setOptionFor posts it as made in the panel named panel: when a session
// began, for its own row, or gui.SessionForNew.
func setOptionFor(t *testing.T, app *App, pageURL, id string, k pinned.Key, option, value, panel string) string {
	t.Helper()
	b, _ := json.Marshal(map[string]string{"option": option, "value": value, "for": panel})
	return followAct(t, app, pageURL, gui.ActionSetSessionOption, id, k, strings.Trim(string(b), "{}"))
}

// readOptions posts read-session-options for k as the page does when the
// reader shows the panel of a thread with no session.
func readOptions(t *testing.T, app *App, pageURL string, k pinned.Key) {
	t.Helper()
	if got := followAct(t, app, pageURL, gui.ActionReadSessionOptions, "r"+k.Thread, k); got != "done " {
		t.Fatalf("read-session-options: %q", got)
	}
}

func hostCalls(f *followFakes) []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.host...)
}

// A start reads the thread's own kept choice: another thread's choice
// is never the one it starts with, and a thread with none starts with
// [claude_code]'s defaults.
func TestSessionOptions_AStartTakesOnlyItsThreadsChoice(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	other := k
	other.Thread = "1700000000.999900"
	store.rows[sessionKey(other)] = claudesession.Options{Model: "fable", Effort: "max", Mode: "acceptEdits", Where: "worktree"}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("start: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/default/auto") {
		t.Errorf("with another thread's choice kept: %v; want [claude_code]'s defaults", calls)
	}

	app, fakes, store, k, pageURL = optionsApp(t)
	store.rows[sessionKey(k)] = claudesession.Options{Model: "sonnet", Effort: "high", Mode: "plan", Where: "folder"}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " sonnet/high/plan") {
		t.Errorf("with its own choice kept: %v", calls)
	}
	if got := app.follows.choiceOf(k); got != (claudesession.Options{Model: "sonnet", Effort: "high", Mode: "plan", Where: "folder", Chrome: "off", Fast: "off"}) {
		t.Errorf("slk's choice %+v", got)
	}
}

// A choice slk does not offer, kept in the cache or set in config.toml,
// refuses the start with a sentence: nothing starts, and nothing is
// swapped for another value.
func TestSessionOptions_AStartWithAValueSlkDoesNotOfferIsRefused(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	store.rows[sessionKey(k)] = claudesession.Options{Model: "opus", Effort: "high", Mode: "dontAsk", Where: "folder"}
	want := "failed The thread's options are not ones slk offers (that is not a permission mode slk offers; see [claude_code] in config.toml), so nothing was started."
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != want {
		t.Errorf("a kept dontAsk: %q", got)
	}
	app2, fakes2, k2, pageURL2, _ := followApp(t, true, false)
	c := testSessionConfig
	c.Defaults = claudesession.Options{Model: "claude --dangerously-skip-permissions"}
	app2.SetSessionHost(fakeSessionHost{fakes2}, c)
	if got := followAct(t, app2, pageURL2, gui.ActionStartSession, "f1", k2); !strings.Contains(got, "not a model slk offers") {
		t.Errorf("a config model with a flag in it: %q", got)
	}
	if calls := append(hostCalls(fakes), hostCalls(fakes2)...); len(calls) != 0 {
		t.Errorf("the host was asked %v", calls)
	}
}

// With no session running, a choice is kept for the thread's next
// session: in slk at once and in the cache; the panel's row says "Next
// session" and shows it.
func TestSessionOptions_AChoiceWithNoSessionIsKeptForTheNext(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	if got := setOption(t, app, pageURL, "o1", k, "mode", "plan"); got != "done " {
		t.Fatalf("set: %q", got)
	}
	if got := store.writes(); len(got) != 1 || got[0] != "save "+k.Thread+" opus/default/plan/folder" {
		t.Errorf("writes %v", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Errorf("the host was asked %v with no session", calls)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " opus/default/plan") {
		t.Errorf("the next start: %v", calls)
	}
}

// While the session runs, a choice goes to the host, and is kept only
// once the host says claude took it; the row shows what the session
// runs with, from the host's events, not what was asked.
func TestSessionOptions_AChoiceWhileItRunsGoesToTheHostFirst(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	fakes.mu.Lock()
	fakes.fail["set"] = claudesession.RefusedError{Reason: "Claude Code refused it: no"}
	fakes.mu.Unlock()
	if got := setOption(t, app, pageURL, "o1", k, "model", "sonnet"); got != "failed The claude host did not take it: Claude Code refused it: no." {
		t.Errorf("a refused set: %q", got)
	}
	if got := store.writes(); len(got) != 0 || app.follows.choiceOf(k).Model != "opus" {
		t.Errorf("a refused set was kept: %v %+v", got, app.follows.choiceOf(k))
	}
	fakes.mu.Lock()
	delete(fakes.fail, "set")
	fakes.mu.Unlock()
	if got := setOption(t, app, pageURL, "o2", k, "mode", "acceptEdits"); got != "done " {
		t.Errorf("a set: %q", got)
	}
	calls := hostCalls(fakes)
	if last := calls[len(calls)-1]; last != fmt.Sprintf(`set %s mode "acceptEdits"`, sessionKey(k)) {
		t.Errorf("the host was asked %q", last)
	}
	if got := store.writes(); len(got) != 1 || got[0] != "save "+k.Thread+" opus/default/acceptEdits/folder" {
		t.Errorf("writes %v", got)
	}
	// The row shows the host's word: until it says acceptEdits, auto.
	row := func() map[string]string {
		v := app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
		out := map[string]string{}
		for _, r := range v.Options {
			out[r.Option] = r.Value
		}
		if v.OptionsNext {
			out["next"] = "yes"
		}
		return out
	}
	for _, e := range hostEvents(t, "options", k)[:3] { // started, the initialize answer, init
		app.Update(ClaudeEventMsg{Event: e})
	}
	if got := row(); got["mode"] != "Plan" || got["model"] != "fake-opus" || got["effort"] != "High" || got["next"] != "" {
		t.Errorf("after the init: %v", got)
	}
	for _, e := range hostEvents(t, "options", k)[3:16] {
		app.Update(ClaudeEventMsg{Event: e})
	}
	if got := row(); got["mode"] != "Accept edits" || got["model"] != "fake-sonnet" || got["effort"] != "Low" {
		t.Errorf("after the host's changes: %v", got)
	}
}

// A value or an option slk does not offer, as a hostile page could send
// it, is refused with a sentence that does not repeat it; it reaches
// neither the host nor the cache.
func TestSessionOptions_HostileChoicesAreRefused(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	before := len(hostCalls(fakes))
	n := 0
	id := func() string { n++; return fmt.Sprintf("h%d", n) }
	for _, option := range []string{"model", "effort", "mode", "where", "chrome"} {
		for _, bad := range []string{"bypassPermissions", "dontAsk", "--dangerously-skip-permissions",
			"opus --permission-mode bypassPermissions", "high --permission-mode=bypassPermissions", "op us", `op"us`,
			"-opus", "opus\n", "OPUS", strings.Repeat("x", 10000), ""} {
			got := setOption(t, app, pageURL, id(), k, option, bad)
			want := "refused That is not a " + claudesession.OptionNoun[claudesession.Option(option)] + " slk offers, so nothing changed."
			// The one mode a running session is never changed to
			// (threadpage_sessionbypass_fork_test.go).
			if option == "mode" && bad == claudesession.ModeBypass {
				want = "refused " + bypassWhileRunning
			}
			if got != want {
				t.Errorf("%s %.40q: %q", option, bad, got)
			}
		}
	}
	for _, option := range []string{"permission_mode", "argv", "", "mode --x"} {
		if got := setOption(t, app, pageURL, id(), k, option, "plan"); got != "refused There is no such option, so nothing changed." {
			t.Errorf("option %q: %q", option, got)
		}
	}
	if calls := hostCalls(fakes); len(calls) != before || len(store.writes()) != 0 {
		t.Errorf("host %v, writes %v", calls[before:], store.writes())
	}
}

// A mode chosen while an ask waits changes the mode and leaves the ask
// open: the reader still answers it.
func TestSessionOptions_AModeChangeWhileAnAskWaitsAnswersNothing(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	for _, e := range hostEvents(t, "allow", k) {
		app.Update(ClaudeEventMsg{Event: e})
		if isAskEvent(e) {
			break
		}
	}
	ask := app.followTranscript(k).OpenAsk()
	if ask == nil {
		t.Fatal("no ask open")
	}
	if got := setOption(t, app, pageURL, "o1", k, "mode", "acceptEdits"); got != "done " {
		t.Errorf("set: %q", got)
	}
	for _, c := range hostCalls(fakes) {
		if strings.HasPrefix(c, "answer ") {
			t.Errorf("the host was asked %q", c)
		}
	}
	if open := app.followTranscript(k).OpenAsk(); open == nil || open.RequestID != ask.RequestID {
		t.Errorf("the ask after the mode change: %+v", open)
	}
}

// A thread whose choice is a new worktree starts in the worktree slk
// names from its key; a name the page sends is no part of the request.
func TestSessionOptions_AWorktreeStartTakesSlksNameOnly(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	b, _ := json.Marshal(map[string]string{"option": "where", "value": "worktree", "worktree": "../evil", "name": "-x"})
	if got := followAct(t, app, pageURL, gui.ActionSetSessionOption, "w1", k, strings.Trim(string(b), "{}")); got != "done " {
		t.Fatalf("set: %q", got)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	want, _ := claudesession.WorktreeName(k.Channel, k.Thread)
	calls := hostCalls(fakes)
	if len(calls) != 1 || !strings.HasSuffix(calls[0], fmt.Sprintf(` where worktree %q`, want)) || strings.Contains(calls[0], "evil") {
		t.Errorf("start %v; want the worktree %q", calls, want)
	}
	// Where is fixed while it runs: a set is refused, and the row names
	// the worktree the host says it started in.
	if got := setOption(t, app, pageURL, "w2", k, "where", "folder"); got != "refused Where it runs is set when a session starts: stop this one, choose, then start a new one." {
		t.Errorf("a set while it runs: %q", got)
	}
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: sessionKey(k), Seq: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"where": "worktree"}, Worktree: want}}})
	v := app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
	var where gui.SessionOptionRow
	for _, r := range v.Options {
		if r.Option == "where" {
			where = r
		}
	}
	if !where.Fixed || where.Value != "Worktree "+want || len(where.Choices) != 0 {
		t.Errorf("the where row %+v", where)
	}
}

// A thread whose key makes no worktree name does not start, and never
// in the plain folder instead: worktreeOf says why, and followLinked
// refuses with it.
func TestWorktreeOf(t *testing.T) {
	if name, why := worktreeOf(pinned.Key{Team: "T1", Channel: "C1", Thread: "1700000000.000100"}, claudesession.Options{Where: "worktree"}); name != "slack-c1-1700000000000100" || why != "" {
		t.Errorf("a plain key: %q %q", name, why)
	}
	for _, ch := range []string{"C1/..", "C 1", "-C1", "C1\n"} {
		if name, why := worktreeOf(pinned.Key{Team: "T1", Channel: ch, Thread: "1.2"}, claudesession.Options{Where: "worktree"}); name != "" || why == "" {
			t.Errorf("channel %q made %q", ch, name)
		}
	}
	if name, why := worktreeOf(pinned.Key{Channel: "C1/..", Thread: "1.2"}, claudesession.Options{Where: "folder"}); name != "" || why != "" {
		t.Errorf("the folder: %q %q", name, why)
	}
}

// prestartPanel is the session part slk feeds for k with no session.
func prestartPanel(app *App, k pinned.Key) gui.SessionPanel {
	return app.buildSessionPanel(sessionPanelFed{team: k.Team, ch: k.Channel, ts: k.Thread}, pinClock)
}

// Before a thread's first session its panel reads its kept options:
// until slk has them, no Start and no row; then the row shows them, and
// Start starts with what the row shows, a choice made in it included.
// Nothing reaches the host before Start.
func TestSessionPrestart_ChooseThenStart(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	store.rows[sessionKey(k)] = claudesession.Options{Model: "sonnet", Effort: "high", Mode: "plan", Where: "folder"}
	if v := prestartPanel(app, k); !v.Prestart || !v.Loading || len(v.Options) != 0 {
		t.Errorf("before the read: %+v", v)
	}
	if got := setOption(t, app, pageURL, "o0", k, "mode", "auto"); got != "refused slk has not read this thread's options yet, so nothing changed. Show its Claude Code panel first." {
		t.Errorf("a choice before the read: %q", got)
	}
	readOptions(t, app, pageURL, k)
	v := prestartPanel(app, k)
	row := map[string]string{}
	for _, r := range v.Options {
		row[r.Option] = r.Value
	}
	if !v.Prestart || v.Loading || v.OptionsNext || row["model"] != "Sonnet" || row["mode"] != "Plan" || row["where"] != "In the folder" || v.Folder != "/src/kiosk" {
		t.Errorf("after the read: %+v %v", v, row)
	}
	if got := setOption(t, app, pageURL, "o1", k, "where", "worktree"); got != "done " {
		t.Errorf("a choice in the panel: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Errorf("the host was asked %v before Start", calls)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	name, _ := claudesession.WorktreeName(k.Channel, k.Thread)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.Contains(calls[0], " sonnet/high/plan where worktree "+fmt.Sprintf("%q", name)) {
		t.Errorf("the start: %v", calls)
	}
	if v := prestartPanel(app, k); v.Prestart {
		t.Error("the panel of a started session still says no session yet")
	}
}

// Hiding the panel before Start starts nothing and keeps the choice: a
// second read changes nothing, and the next start takes it.
func TestSessionPrestart_ClosingStartsNothingAndKeepsTheChoice(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	setOption(t, app, pageURL, "o1", k, "effort", "max")
	store.rows[sessionKey(k)] = claudesession.Options{Model: "haiku", Effort: "low", Mode: "default", Where: "folder"} // another slk wrote since
	if got := followAct(t, app, pageURL, gui.ActionReadSessionOptions, "r2", k); got != "done " {
		t.Errorf("a second read: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Errorf("the host was asked %v", calls)
	}
	if got := app.follows.choiceOf(k); got.Effort != "max" || got.Model != "opus" {
		t.Errorf("the choice after a second read: %+v", got)
	}
}

// Not configured, or no host: the read is refused with start's words.
func TestSessionPrestart_NotConfigured(t *testing.T) {
	app, _, k, pageURL, _ := followApp(t, true, false)
	if got := followAct(t, app, pageURL, gui.ActionReadSessionOptions, "r1", k); got != "refused Set [claude_code] in config.toml to follow threads." {
		t.Errorf("%q", got)
	}
	if v := prestartPanel(app, k); v.Prestart {
		t.Error("an unconfigured slk draws the panel before a session")
	}
}

// A change claude has not answered in the host's wait shows "not
// confirmed", not the last value as fact; its late answer shows what
// claude took, says it came late, and keeps the choice.
func TestSessionOptions_ALateAnswerUpdatesThePanelAndTheChoice(t *testing.T) {
	app, _, store, k, pageURL := optionsApp(t)
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	key := sessionKey(k)
	row := func() map[string]string {
		out := map[string]string{}
		for _, r := range prestartPanel(app, k).Options {
			out[r.Option] = r.Value
		}
		return out
	}
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"model": "opus", "effort": "default", "mode": "default", "where": "folder"}}}})
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 2, OptionWaiting: &claudesession.OptionWaiting{Option: "mode"}}})
	if got := row()["mode"]; got != "not confirmed" {
		t.Errorf("with no answer the mode reads %q", got)
	}
	for _, m := range drainBatch(app.claudeEvent(claudesession.Event{Key: key, Seq: 3, Options: map[string]string{"mode": "auto"}, Late: map[string]string{"mode": "auto"}})) {
		app.Update(m)
	}
	if got := row()["mode"]; got != "Auto" {
		t.Errorf("after the late answer the mode reads %q", got)
	}
	tr := app.followTranscript(k)
	if last := tr.Items[len(tr.Items)-1]; last.Text != "Claude Code took the change late: permission mode Auto." {
		t.Errorf("the transcript's last line %+v", last)
	}
	if got := app.follows.choiceOf(k).Mode; got != "auto" {
		t.Errorf("the kept choice after the late answer: %q", got)
	}
	if w := store.writes(); len(w) != 1 || !strings.HasSuffix(w[0], "/auto/folder") {
		t.Errorf("writes %v", w)
	}
}

// A start sends what the row showed. Another slk changes the kept
// options: the pins' version moves, slk reads them again and the row
// shows them; a start that names the row as it was is refused, one that
// names it as it is now starts with exactly that.
func TestSessionOptions_AStartSendsExactlyWhatTheRowShowed(t *testing.T) {
	app, fakes, store, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	before := prestartPanel(app, k).Choice
	store.rows[sessionKey(k)] = claudesession.Options{Model: "fable", Effort: "max", Mode: "auto", Where: "worktree"} // the other slk
	_, cmd := app.Update(PinnedVersionMsg{Version: 99})
	for _, m := range drainBatch(cmd) {
		if r, ok := m.(sessionReplyMsg); ok {
			app.Update(r)
		}
	}
	after := prestartPanel(app, k).Choice
	if before != "opus/default/auto/folder/off" || after != "fable/max/auto/worktree/off" {
		t.Fatalf("the row went %q to %q", before, after)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k, fmt.Sprintf(`"shown":%q`, before)); got != "refused "+startChanged {
		t.Errorf("a start naming the old row: %q", got)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f2", k, `"shown":""`); !strings.HasPrefix(got, "refused The thread's options changed") {
		t.Errorf("a start naming no row: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Fatalf("the host was asked %v", calls)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f3", k, fmt.Sprintf(`"shown":%q`, after))
	name, _ := claudesession.WorktreeName(k.Channel, k.Thread)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.Contains(calls[0], fmt.Sprintf(" fable/max/auto where worktree %q", name)) {
		t.Errorf("the start: %v", calls)
	}
}

// Before slk has read a thread's options a start is refused: it would
// run options nobody saw.
func TestSessionOptions_AStartBeforeTheReadIsRefused(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k, `"shown":"opus/default/auto/folder/off"`); got != "refused slk has not read this thread's options yet, so nothing was started. Show its Claude Code panel first." {
		t.Errorf("%q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 0 {
		t.Errorf("the host was asked %v", calls)
	}
}

// A write that fails puts the option back as it was and says so: the row
// never shows a choice the cache does not hold.
func TestSessionOptions_AFailedWriteRollsBack(t *testing.T) {
	app, _, store, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	store.fail = errors.New("database is locked")
	if got := setOption(t, app, pageURL, "o1", k, "mode", "plan"); got != "failed slk could not keep the choice (database is locked), so the row shows the kept one again." {
		t.Errorf("%q", got)
	}
	if got := app.follows.choiceOf(k); got.Mode != "auto" || prestartPanel(app, k).Choice != "opus/default/auto/folder/off" {
		t.Errorf("after the failed write: %+v %q", got, prestartPanel(app, k).Choice)
	}
}

// rowOf is the row a new session of k starts with, option by option: the
// part's own, or beside a stopped session slk can continue, whose row is
// that session's, the row of the new session's panel.
func rowOf(app *App, k pinned.Key) map[string]gui.SessionOptionRow {
	v := prestartPanel(app, k)
	if v.New != nil {
		v = *v.New
	}
	return rowsOf(v) // threadpage_sessionstopped_fork_test.go
}

// The claude host says whether this Mac has Claude in Chrome (about):
// with it, Chrome is on by default and the start passes it; without, the
// row says it is not available and nothing turns it on.
func TestSessionOptions_ChromeFollowsWhatTheHostFinds(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	if r := rowOf(app, k)["chrome"]; !r.Fixed || r.Value != "Not available on this Mac" || len(r.Choices) != 0 {
		t.Errorf("no Chrome on this Mac: %+v", r)
	}
	if got := setOption(t, app, pageURL, "c1", k, "chrome", "on"); got != "refused Claude in Chrome is not set up on this Mac, so nothing changed." {
		t.Errorf("Chrome on with none: %q", got)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || strings.Contains(calls[0], " chrome") {
		t.Errorf("the start: %v", calls)
	}

	app, fakes, _, k, pageURL = optionsApp(t)
	fakes.chrome = true
	readOptions(t, app, pageURL, k)
	if r := rowOf(app, k)["chrome"]; r.Fixed || r.Value != "On" {
		t.Errorf("Chrome on this Mac: %+v", r)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "f1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasSuffix(calls[0], " chrome") {
		t.Errorf("the start: %v", calls)
	}
	// While it runs: set at start, and On only when claude's init offers
	// the claude-in-chrome server.
	if got := setOption(t, app, pageURL, "c2", k, "chrome", "off"); got != "refused Chrome is set when a session starts: stop this one, choose, then start a new one." {
		t.Errorf("a change while it runs: %q", got)
	}
	key := sessionKey(k)
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 1, Started: &claudesession.Started{Folder: "/src/kiosk", Options: map[string]string{"chrome": "on"}}}})
	if r := rowOf(app, k)["chrome"]; r.Value != "Asked" {
		t.Errorf("before claude's init: %+v", r)
	}
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 2, Line: []byte(`{"type":"system","subtype":"init","model":"m","permissionMode":"auto","mcp_servers":[]}`)}})
	if r := rowOf(app, k)["chrome"]; r.Value != "Asked, not offered" {
		t.Errorf("an init with no Chrome server: %+v", r)
	}
	app.Update(ClaudeEventMsg{Event: claudesession.Event{Key: key, Seq: 3, Line: []byte(`{"type":"system","subtype":"init","model":"m","permissionMode":"auto","mcp_servers":[{"name":"claude-in-chrome","status":"connected"}]}`)}})
	if r := rowOf(app, k)["chrome"]; r.Value != "On" || !r.Fixed {
		t.Errorf("an init with Chrome connected: %+v", r)
	}
}

// [claude_code] chrome = false turns it off for a thread with no choice,
// even on a Mac that has it.
func TestSessionOptions_ConfigChromeOffWins(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	fakes.chrome = true
	c := testSessionConfig
	c.Defaults.Chrome = "off"
	app.SetSessionHost(fakeSessionHost{fakes}, c)
	readOptions(t, app, pageURL, k)
	if got := app.follows.choiceOf(k).Chrome; got != "off" {
		t.Errorf("the default with chrome = false: %q", got)
	}
}

// slk asks the host whether this Mac has Claude in Chrome as it connects,
// not only when a panel with no session is shown. After a restart of slk
// the options of a thread with a stopped session come from its record,
// with no read of the page's: its row says Chrome On, as the session ran
// and as set, a new session's row says On, to choose, and a new session
// started beside it starts with Chrome.
func TestSessionOptions_ChromeIsKnownOnceTheHostWelcomes(t *testing.T) {
	app, fakes, _, k, pageURL := restoredApp(t, pinned.StateFollowing, ranWith)
	fakes.chrome = true
	welcome(app)
	if _, read := app.follows.choice[k]; !read {
		t.Fatal("the thread's options did not come from its record, so the page would read them")
	}
	if r := rowsOf(panelOf(app, k))["chrome"]; !r.Fixed || r.Value != "On" {
		t.Errorf("the stopped session's Chrome row after the welcome: %+v", r)
	}
	if r := chromeRowOf(app, k); r.Fixed || r.Value != "On" {
		t.Errorf("a new session's Chrome row after the welcome: %+v", r)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k); got != "done " {
		t.Fatalf("the new session: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "start ") || !strings.HasSuffix(calls[0], " chrome") {
		t.Errorf("the new session beside one that ran with Chrome: %v", calls)
	}
}

// A re-read whose read ran before the reader's newest choice, and whose
// answer lands after it, leaves that choice: the row and a Start keep
// what the reader chose (the checker's order).
func TestSessionOptions_AStaleRereadKeepsTheNewestChoice(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	fakes.mu.Lock()
	fakes.chrome = true
	fakes.mu.Unlock()
	readOptions(t, app, pageURL, k)
	stale := app.rereadChoices()() // its read, before the choice
	if got := setOption(t, app, pageURL, "c1", k, "chrome", "off"); got != "done " {
		t.Fatalf("set: %q", got)
	}
	app.Update(stale) // its answer, after the choice
	if got := app.follows.choiceOf(k).Chrome; got != "off" {
		t.Errorf("after the stale re-read the row says Chrome %q", got)
	}
	followAct(t, app, pageURL, gui.ActionStartSession, "s1", k)
	if calls := hostCalls(fakes); len(calls) != 1 || strings.Contains(calls[0], " chrome") {
		t.Errorf("the start: %v", calls)
	}
	// A re-read that begins after the choice takes the cache's word again.
	fresh := app.rereadChoices()()
	app.Update(fresh)
	if got := app.follows.choiceOf(k).Chrome; got != "off" {
		t.Errorf("a fresh re-read: Chrome %q", got)
	}
}

// The effort has no button and no key: it is in the model's, which says
// it after the model unless it is Claude Code's own.
func TestSessionOptions_TheEffortIsInTheModelsButton(t *testing.T) {
	app, _, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	effort := func() gui.SessionOptionRow {
		for _, r := range prestartPanel(app, k).Options {
			if r.Option == "effort" {
				return r
			}
		}
		return gui.SessionOptionRow{}
	}
	if r := effort(); r.In != "model" || r.Key != "" || r.Said || len(r.Choices) != len(claudesession.Efforts) {
		t.Errorf("with Claude Code's own effort: %+v", r)
	}
	if got := setOption(t, app, pageURL, "o1", k, "effort", "xhigh"); got != "done " {
		t.Fatalf("choosing xhigh: %q", got)
	}
	if r := effort(); r.In != "model" || !r.Said || r.Value != "Extra high" {
		t.Errorf("with an effort chosen: %+v", r)
	}
}

// A permission_mode in config.toml that names no mode slk offers is not
// "the default": the row says the name it was given and its chip shows,
// so a typing mistake there is seen in the box.
func TestSessionOptions_AnUnknownModeInTheConfigShowsItsChip(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	c := testSessionConfig
	c.Defaults.Mode = "yolo"
	app.SetSessionHost(fakeSessionHost{fakes}, c)
	readOptions(t, app, pageURL, k)
	r := rowOf(app, k)["mode"]
	if r.Name != "yolo" {
		t.Fatalf("with permission_mode yolo in the config the mode's row is %q; want the name the config gives", r.Name)
	}
	if r.AtDefault {
		t.Errorf("with permission_mode yolo in the config the row says the mode is at its default, which leaves its chip out: only a mode slk offers can be the default")
	}
}

// The mode's chip is not drawn in the box while the mode is the one a
// new session starts in with no choice of his: [claude_code]'s
// permission_mode, else Claude Code's own (Auto). The row says so
// (AtDefault) and the page leaves the chip out. Bypass permissions is
// never that: it is seen wherever it is chosen, also where the config
// names it.
func TestSessionOptions_TheModeAtItsDefaultIsMarked(t *testing.T) {
	app, fakes, _, k, pageURL := optionsApp(t)
	readOptions(t, app, pageURL, k)
	if r := rowOf(app, k)["mode"]; r.Name != "auto" || !r.AtDefault {
		t.Errorf("with no choice of his the mode's row is %q, at its default %t; want auto, true", r.Name, r.AtDefault)
	}
	if got := setOption(t, app, pageURL, "o1", k, "mode", "plan"); got != "done " {
		t.Fatalf("set: %q", got)
	}
	if r := rowOf(app, k)["mode"]; r.Name != "plan" || r.AtDefault {
		t.Errorf("after Plan was chosen the mode's row is %q, at its default %t; want plan, false", r.Name, r.AtDefault)
	}
	for _, row := range rowOf(app, k) {
		if row.Option != "mode" && row.AtDefault {
			t.Errorf("the %s row says it is at its default: only the mode's chip is left out", row.Option)
		}
	}
	// The config names Plan: Plan is the default, and Auto is not.
	c := testSessionConfig
	c.Defaults.Mode = "plan"
	app.SetSessionHost(fakeSessionHost{fakes}, c)
	if r := rowOf(app, k)["mode"]; r.Name != "plan" || !r.AtDefault {
		t.Errorf("with permission_mode plan in the config the row is %q, at its default %t; want plan, true", r.Name, r.AtDefault)
	}
	if got := setOption(t, app, pageURL, "o2", k, "mode", "auto"); got != "done " {
		t.Fatalf("set: %q", got)
	}
	if r := rowOf(app, k)["mode"]; r.Name != "auto" || r.AtDefault {
		t.Errorf("with permission_mode plan in the config, Auto chosen: the row is %q, at its default %t; want auto, false", r.Name, r.AtDefault)
	}
	// Bypass permissions, chosen by him, and named by the config.
	if got := setOption(t, app, pageURL, "o3", k, "mode", claudesession.ModeBypass); got != "done " {
		t.Fatalf("set: %q", got)
	}
	if r := rowOf(app, k)["mode"]; r.Name != claudesession.ModeBypass || r.AtDefault {
		t.Errorf("Bypass permissions chosen: the row is %q, at its default %t; want it shown", r.Name, r.AtDefault)
	}
	c.Defaults.Mode = claudesession.ModeBypass
	app.SetSessionHost(fakeSessionHost{fakes}, c)
	if r := rowOf(app, k)["mode"]; r.Name == claudesession.ModeBypass && r.AtDefault {
		t.Errorf("with Bypass permissions in the config and chosen, the row says it is at its default: its chip must show")
	}
}

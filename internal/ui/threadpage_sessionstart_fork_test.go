package ui

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/pinned"
)

// A session that starts with the reader's own first message (docs/fork.md,
// "A session starts with a first message"): start-session's text.

// sessionOnlyConfig is a [claude_code] with a command and a folder and no
// first_message: slk can run a session and cannot start a follow.
var sessionOnlyConfig = SessionConfig{Argv: testSessionConfig.Argv, Folder: testSessionConfig.Folder,
	Defaults: testSessionConfig.Defaults, ContinueMessage: testSessionConfig.ContinueMessage}

// startWith posts a start-session on k with text as the reader's first
// message, naming the options k's row shows.
func startWith(t *testing.T, app *App, pageURL, id string, k pinned.Key, text string) string {
	t.Helper()
	return followAct(t, app, pageURL, gui.ActionStartSession, id, k, fmt.Sprintf(`"shown":%q,"text":%q`, app.follows.shownChoice(k).String(), text))
}

// A start-session with the reader's first message starts claude with
// that message as its first prompt, trimmed, with [claude_code]'s
// command and folder and the options the row showed, and asks Slack for
// no link.
func TestStartSession_WithAFirstMessageStartsWithItAndAsksSlackNothing(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	readOptions(t, app, pageURL, k)
	if got := startWith(t, app, pageURL, "f1", k, "  Add a rain warning to the unlock screen\n"); got != "done " {
		t.Fatalf("outcome %q; want done", got)
	}
	want := fmt.Sprintf(`permalink [] host [start T1/C1/%s ["claude" "--name" "kiosk"] /src/kiosk "Add a rain warning to the unlock screen" opus/default/auto]`, k.Thread)
	if got := fakes.calls(); got != want {
		t.Errorf("calls\n %s\nwant\n %s", got, want)
	}
	s := app.followSession(k)
	if s.State != pinned.StateWorking || !s.StartedAt.Equal(pinClock) || s.Folder != "/src/kiosk" {
		t.Errorf("session %+v; want working, started at the clock, in /src/kiosk", s)
	}
	if tr := app.followTranscript(k); tr == nil || tr.Items[0].Text != "Add a rain warning to the unlock screen" {
		t.Errorf("transcript %+v; want his message as its first prompt", tr)
	}
	if app.follows.starting[k] {
		t.Error("the thread reads as starting; a start with a first message waits for nothing")
	}
}

// The options the row showed go to the host as they are: a choice made
// before the first message is what the session starts with.
func TestStartSession_WithAFirstMessageStartsWithTheOptionsTheRowShowed(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	readOptions(t, app, pageURL, k)
	for i, o := range [][2]string{{"effort", "high"}, {"mode", "plan"}, {"where", "worktree"}} {
		if got := setOption(t, app, pageURL, fmt.Sprintf("o%d", i), k, o[0], o[1]); got != "done " {
			t.Fatalf("set %s: %q", o[0], got)
		}
	}
	if got := startWith(t, app, pageURL, "f1", k, "Add a rain warning"); got != "done " {
		t.Fatalf("outcome %q; want done", got)
	}
	calls := hostCalls(fakes)
	if len(calls) != 1 || !strings.Contains(calls[0], ` "Add a rain warning" opus/high/plan where worktree "slack-c1-`) {
		t.Errorf("the host was asked %v; want one start with opus/high/plan in the thread's worktree", calls)
	}
}

// A session with the reader's own first message needs no first_message
// in [claude_code]: its panel shows before a session, its options are
// read, and it starts. A follow there is refused in words that name the
// key, and starts nothing.
func TestStartSession_WithAFirstMessageNeedsNoFollowPrompt(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, false)
	app.SetSessionHost(fakeSessionHost{fakes}, sessionOnlyConfig)
	readOptions(t, app, pageURL, k)
	if v := panelOf(app, k); !v.Prestart || v.Loading || v.Choice == "" {
		t.Errorf("the panel before a session: prestart %v, loading %v, choice %q; want its row of options", v.Prestart, v.Loading, v.Choice)
	}
	if got := followAct(t, app, pageURL, gui.ActionStartSession, "f0", k, fmt.Sprintf(`"shown":%q`, app.follows.shownChoice(k).String())); got != "refused "+followUnset {
		t.Errorf("a follow: %q; want refused %s", got, followUnset)
	}
	if got := fakes.calls(); got != "permalink [] host []" {
		t.Fatalf("after the refused follow: %s; want nothing asked", got)
	}
	if got := startWith(t, app, pageURL, "f1", k, "Add a rain warning"); got != "done " {
		t.Fatalf("outcome %q; want done", got)
	}
	want := fmt.Sprintf(`permalink [] host [start T1/C1/%s ["claude" "--name" "kiosk"] /src/kiosk "Add a rain warning" opus/default/auto]`, k.Thread)
	if got := fakes.calls(); got != want {
		t.Errorf("calls\n %s\nwant\n %s", got, want)
	}
}

// Each refusal of a start with a first message says why, and starts
// nothing: no message but spaces, an empty one, one of only what the
// claude host strips, one too long, one sent while a follow waits for
// Slack's link, options that are not the row's, options slk has not
// read, a thread that is not pinned, a session that runs already.
func TestStartSession_WithAFirstMessage_Refusals(t *testing.T) {
	for _, c := range []struct {
		name  string
		read  bool
		key   func(k pinned.Key) pinned.Key
		extra func(app *App, k pinned.Key) string
		want  string
	}{
		{"only spaces", true, nil, func(app *App, k pinned.Key) string {
			return fmt.Sprintf(`"shown":%q,"text":" \n\t "`, app.follows.shownChoice(k).String())
		}, "refused There is nothing to send."},
		// A text that is there and empty is no follow: the box's words
		// go as text, and an empty box must start nothing.
		{"empty", true, nil, func(app *App, k pinned.Key) string {
			return fmt.Sprintf(`"shown":%q,"text":""`, app.follows.shownChoice(k).String())
		}, "refused There is nothing to send."},
		// What the claude host strips and Go's TrimSpace leaves
		// (U+001C to U+001F): the host would refuse it as no first
		// message, after slk had drawn a session.
		{"only separators the host strips", true, nil, func(app *App, k pinned.Key) string {
			return fmt.Sprintf(`"shown":%q,"text":"\u001c \u001d\u001e\u001f"`, app.follows.shownChoice(k).String())
		}, "refused There is nothing to send."},
		{"while a follow waits for Slack's link", true, nil, func(app *App, k pinned.Key) string {
			app.follows.starting = map[pinned.Key]bool{k: true}
			return fmt.Sprintf(`"shown":%q,"text":"Add a rain warning"`, app.follows.shownChoice(k).String())
		}, "refused Claude Code is already starting on this thread, so nothing was started."},
		{"too long", true, nil, func(app *App, k pinned.Key) string {
			return fmt.Sprintf(`"shown":%q,"text":%q`, app.follows.shownChoice(k).String(), strings.Repeat("a", maxPrompt+1))
		}, "refused That prompt is too long to send."},
		{"not the row's options", true, nil, func(*App, pinned.Key) string {
			return `"shown":"haiku/low/plan/folder/off","text":"Add a rain warning"`
		}, "refused " + startChanged},
		{"options not read", false, nil, func(*App, pinned.Key) string {
			return `"shown":"opus/default/auto/folder/off","text":"Add a rain warning"`
		}, "refused slk has not read this thread's options yet, so nothing was started. Show its Claude Code panel first."},
		{"not in the sidebar", true, func(k pinned.Key) pinned.Key { k.Thread = "9.000100"; return k }, func(*App, pinned.Key) string {
			return `"shown":"opus/default/auto/folder/off","text":"Add a rain warning"`
		}, "refused That thread is not in your sidebar, so nothing was done."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, fakes, k, pageURL, _ := followApp(t, true, true)
			if c.read {
				readOptions(t, app, pageURL, k)
			}
			extra := c.extra(app, k)
			if c.key != nil {
				k = c.key(k)
			}
			if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k, extra); got != c.want {
				t.Errorf("outcome %q; want %q", got, c.want)
			}
			if got := fakes.calls(); got != "permalink [] host []" || len(app.followSessions()) != 0 {
				t.Errorf("%s, sessions %v; want nothing asked and no session", got, app.followSessions())
			}
		})
	}

	app, fakes, k, pageURL, _ := followApp(t, true, true)
	readOptions(t, app, pageURL, k)
	startWith(t, app, pageURL, "f1", k, "Add a rain warning")
	if got := startWith(t, app, pageURL, "f2", k, "And a wind warning"); got != "refused Claude Code already follows this thread, so nothing was started." {
		t.Errorf("a second start: %q", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 {
		t.Errorf("the host was asked %v; want the one start", calls)
	}
}

// The host's refusal of a start with a first message stops the session
// with the host's words, as a follow's does.
func TestStartSession_WithAFirstMessage_AHostRefusalStopsTheSession(t *testing.T) {
	app, fakes, k, pageURL, _ := followApp(t, true, true)
	fakes.fail["start"] = fmt.Errorf("8 sessions run already; stop one first")
	readOptions(t, app, pageURL, k)
	if got := startWith(t, app, pageURL, "f1", k, "Add a rain warning"); !strings.HasPrefix(got, "failed ") {
		t.Errorf("outcome %q; want failed with the host's words", got)
	}
	if s := app.followSession(k); s.State != pinned.StateStopped {
		t.Errorf("session %+v; want stopped", s)
	}
}

// The panel's part says whether a follow can start on its thread: with
// a first_message that holds {link}, on a thread that has a Slack
// thread. A [claude_code] with no first_message offers none, before a
// session and beside one.
func TestSessionPanel_SaysWhetherAFollowCanStart(t *testing.T) {
	app, _, k, pageURL, _ := followApp(t, true, true)
	readOptions(t, app, pageURL, k)
	if v := panelOf(app, k); !v.Prestart || !v.CanFollow {
		t.Errorf("before a session: prestart %v, can follow %v; want both", v.Prestart, v.CanFollow)
	}
	startWith(t, app, pageURL, "f1", k, "Add a rain warning")
	if v := panelOf(app, k); v.Prestart || !v.CanFollow {
		t.Errorf("beside a session: prestart %v, can follow %v; want a session's panel that can follow", v.Prestart, v.CanFollow)
	}

	plain, fakes, k2, plainURL, _ := followApp(t, true, false)
	plain.SetSessionHost(fakeSessionHost{fakes}, sessionOnlyConfig)
	readOptions(t, plain, plainURL, k2)
	if v := panelOf(plain, k2); !v.Prestart || v.CanFollow {
		t.Errorf("no first_message, before a session: prestart %v, can follow %v; want the panel and no follow", v.Prestart, v.CanFollow)
	}
	startWith(t, plain, plainURL, "f1", k2, "Add a rain warning")
	if v := panelOf(plain, k2); v.Prestart || v.CanFollow {
		t.Errorf("no first_message, beside a session: prestart %v, can follow %v; want no follow", v.Prestart, v.CanFollow)
	}
}

// A stopped session is continued with no first_message in [claude_code]:
// a continue runs the session that is there and follows nothing anew.
func TestContinueSession_NeedsNoFollowPrompt(t *testing.T) {
	app, fakes, store, k, pageURL := restoredApp(t, pinned.StateFollowing, ranWith)
	app.follows.cfg.FirstMessage = ""
	if v := panelOf(app, k); v.Stopped == nil || !v.Stopped.Continue {
		t.Fatalf("the stopped session's card %+v; want Continue offered", v.Stopped)
	}
	shown, _ := app.follows.continueOptions(k)
	if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k, fmt.Sprintf(`"shown":%q`, shown.String())); got != "done " {
		t.Fatalf("continue: %q; want done", got)
	}
	if calls := hostCalls(fakes); len(calls) != 1 || !strings.HasPrefix(calls[0], "resume "+sessionKey(k)+" "+store.recs[k].SessionID+" ") {
		t.Errorf("the host was asked %v; want the one resume", calls)
	}
}

// A start with no text, or with a null one, is a follow, as before text
// was a field: only a text that is there starts with the reader's words.
func TestStartSession_NoTextOrANullOneIsAFollow(t *testing.T) {
	for _, text := range []string{``, `,"text":null`} {
		app, fakes, k, pageURL, _ := followApp(t, true, true)
		readOptions(t, app, pageURL, k)
		if got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k, fmt.Sprintf(`"shown":%q%s`, app.follows.shownChoice(k).String(), text)); got != "done " {
			t.Fatalf("with %q: outcome %q; want done", text, got)
		}
		want := fmt.Sprintf(`permalink [C1 %s ""] host [start T1/C1/%s ["claude" "--name" "kiosk"] /src/kiosk "/follow-slack-thread %s" opus/default/auto]`, k.Thread, k.Thread, followLinkOf(k))
		if got := fakes.calls(); got != want {
			t.Errorf("with %q: calls\n %s\nwant\n %s", text, got, want)
		}
	}
}

// Nothing but text and shown reaches what starts: every other field the
// page could add beside them (a command, a folder, options, a mode, a
// worktree, a session to resume) gives the host the call a plain start
// with the same text gives.
func TestStartSession_WithAFirstMessage_ForgedFieldsBesideItReachNothing(t *testing.T) {
	plain, plainFakes, k, pageURL, _ := followApp(t, true, true)
	readOptions(t, plain, pageURL, k)
	startWith(t, plain, pageURL, "f1", k, "Add a rain warning")

	app, fakes, k, pageURL, _ := followApp(t, true, true)
	readOptions(t, app, pageURL, k)
	got := followAct(t, app, pageURL, gui.ActionStartSession, "f1", k, fmt.Sprintf(`"shown":%q,`, app.follows.shownChoice(k).String())+
		`"command":"touch /tmp/slk-forged","argv":["bash","-c","x"],"folder":"/","cwd":"/","link":"https://kiosk.invalid/p1","args":["--dangerously-skip-permissions"],"first_message":"forged","text":"Add a rain warning","prompt":"forged","first":"forged",`+
		`"options":{"mode":"bypassPermissions"},"mode":"bypassPermissions","worktree":"../../x","where":"worktree","session_id":"forged","resume":"forged","model":"haiku","chrome":"on","fast":"on",`+
		`"SLK_CLAUDE_CODE_FOLDER":"/","SLK_CLAUDE_CODE_COMMAND":"bash","SLK_CLAUDE_CODE_FIRST_MESSAGE":"forged","claude_code":{"folder":"/","command":"bash"}`)
	if got != "done " {
		t.Fatalf("outcome %q; want done", got)
	}
	if got, want := fakes.calls(), plainFakes.calls(); got != want {
		t.Errorf("with forged fields the calls are\n %s\na plain start's are\n %s", got, want)
	}
	if r := app.follows.launching[k]; r.Worktree != "" || r.Folder != "/src/kiosk" {
		t.Errorf("the session slk keeps is %+v; want [claude_code]'s folder and no worktree", r)
	}
}

// A text that is no string is no request slk takes: the page's server
// answers 400 and nothing is asked of Slack or the host.
func TestStartSession_ATextOfAnotherTypeIsNoRequest(t *testing.T) {
	for _, text := range []string{`5`, `{"a":1}`, `["x"]`, `true`} {
		app, fakes, k, pageURL, _ := followApp(t, true, true)
		readOptions(t, app, pageURL, k)
		body := fmt.Sprintf(`{"type":%q,"id":"p1","team":%q,"channel":%q,"thread":%q,"message":"","shown":%q,"text":%s}`,
			gui.ActionStartSession, k.Team, k.Channel, k.Thread, app.follows.shownChoice(k).String(), text)
		u, _ := url.Parse(pageURL)
		req, _ := http.NewRequest(http.MethodPost, pageURL+"action", strings.NewReader(withCounter(t, app, body)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://"+u.Host)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusBadRequest {
			t.Errorf("text %s: HTTP %d; want 400", text, resp.StatusCode)
		}
		if got := fakes.calls(); got != "permalink [] host []" || len(app.followSessions()) != 0 {
			t.Errorf("text %s: %s, sessions %v; want nothing asked and no session", text, got, app.followSessions())
		}
	}
}

// The limit of a first message counts runes, after the trim, as a later
// prompt's does: 20000 of two bytes each start, one more is refused.
func TestStartSession_WithAFirstMessage_TheLimitCountsRunes(t *testing.T) {
	for _, c := range []struct{ name, text, want string }{
		{"20000 two-byte runes", strings.Repeat("é", maxPrompt), "done "},
		{"20001 two-byte runes", strings.Repeat("é", maxPrompt+1), "refused That prompt is too long to send."},
		{"20000 runes between spaces", strings.Repeat(" ", 500) + strings.Repeat("a", maxPrompt) + strings.Repeat("\n", 500), "done "},
	} {
		app, fakes, k, pageURL, _ := followApp(t, true, true)
		readOptions(t, app, pageURL, k)
		if got := startWith(t, app, pageURL, "f1", k, c.text); got != c.want {
			t.Errorf("%s: %q; want %q", c.name, got, c.want)
		}
		if n, want := len(hostCalls(fakes)), map[bool]int{true: 1, false: 0}[c.want == "done "]; n != want {
			t.Errorf("%s: the host was asked %d times; want %d", c.name, n, want)
		}
	}
}

// continue-session shares start-session's fields and reads shown alone:
// a text forged beside it resumes the session as a plain Continue does,
// with none of its words.
func TestContinueSession_AForgedTextReachesNothing(t *testing.T) {
	calls := func(text string) []string {
		app, fakes, _, k, pageURL := restoredApp(t, pinned.StateFollowing, ranWith)
		shown, _ := app.follows.continueOptions(k)
		if got := followAct(t, app, pageURL, gui.ActionContinueSession, "c1", k, fmt.Sprintf(`"shown":%q%s`, shown.String(), text)); got != "done " {
			t.Fatalf("continue-session%s: %q; want done", text, got)
		}
		got := hostCalls(fakes)
		for i := range got { // each App's session has an id of its own
			f := strings.Fields(got[i])
			f[2] = "ID"
			got[i] = strings.Join(f, " ")
		}
		return got
	}
	plain, forged := calls(``), calls(`,"text":"forged words"`)
	if len(plain) != 1 || !strings.HasPrefix(plain[0], "resume ") || strings.Join(forged, "\n") != strings.Join(plain, "\n") {
		t.Errorf("with a forged text the host was asked\n %v\na plain Continue asks\n %v", forged, plain)
	}
	if strings.Contains(strings.Join(forged, " "), "forged") {
		t.Errorf("the forged words reached the host: %v", forged)
	}
}

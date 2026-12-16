package ui

import (
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// The message shortcutApp's channel shows, as the page names it.
var shortcutTarget = gui.Target{TeamID: "T1", ChannelID: "C1", MessageTS: "1700000000.000100"}

func shortcutList(id string) gui.Action {
	return gui.Action{Type: gui.ActionShortcutList, ID: id, Target: shortcutTarget, Args: &struct{}{}}
}

func shortcutRun(id, app, action string) gui.Action {
	return gui.Action{Type: gui.ActionShortcutRun, ID: id, Target: shortcutTarget, Args: &gui.ShortcutRun{App: app, Action: action}}
}

// shortcutPageApp is formPageApp with the terminal's 10 s wait recorded
// instead of slept.
func shortcutPageApp(t *testing.T) (*App, *fakeShortcutService, string, *[]time.Duration) {
	t.Helper()
	a, svc, pageURL := formPageApp(t)
	var waits []time.Duration
	a.appShortcuts.after = func(d time.Duration, fn func(time.Time) tea.Msg) tea.Cmd {
		waits = append(waits, d)
		return nil
	}
	return a, svc, pageURL, &waits
}

// `.` on the page lists what the terminal's `.` lists, loaded once for
// the workspace whichever asked first, and a pick runs the shortcut with
// the call Enter in the terminal's menu makes: the same team, message,
// shortcut and client token, and the same 10 s wait for the app's form,
// which then opens on the page while the terminal stays as it was.
func TestPageShortcutRunMatchesTheDotKey(t *testing.T) {
	term, termSvc, termWaits := shortcutApp(t)
	sendAll(term, shortcutKey("."))
	sendAll(term, shortcutKey("enter"))

	page, svc, pageURL, waits := shortcutPageApp(t)
	runAll(page, pageAct(t, page, shortcutList("l1")))
	list := fetchPart(t, pageURL, "shortcuts")
	for _, want := range []string{`data-team="T1" data-state="ready"`, `data-app="A00000APP01" data-action="10000000000001" data-app-name="Colony"><span class="sc-name">Annotate</span><span class="sc-app">Colony</span>`} {
		if !strings.Contains(list, want) {
			t.Errorf("shortcuts part lacks %q:\n%s", want, list)
		}
	}
	sendAll(page, shortcutKey("."))
	sendAll(page, shortcutKey("esc"))
	runAll(page, pageAct(t, page, shortcutList("l2")))
	if svc.lists != 1 {
		t.Errorf("apps.actions.list called %d times, want once for the workspace", svc.lists)
	}

	runAll(page, pageAct(t, page, shortcutRun("r1", "A00000APP01", "10000000000001")))
	if len(termSvc.runs) != 1 || len(svc.runs) != 1 || termSvc.runs[0] != svc.runs[0] {
		t.Fatalf("runs\n terminal %+v\n     page %+v", termSvc.runs, svc.runs)
	}
	if len(*waits) != 1 || (*waits)[0] != (*termWaits)[0] {
		t.Errorf("waits %v, the terminal's %v", *waits, *termWaits)
	}
	if o := pageOutcomeOf(t, pageURL, "r1"); o != "pending " {
		t.Errorf("outcome %q before the app answers", o)
	}
	if toasts := runAll(page, []tea.Msg{capturedViewOpened(t, svc.runs[0].token)}); len(toasts) != 0 {
		t.Errorf("the terminal said %q", toasts)
	}
	if f := fetchPart(t, pageURL, "form"); !strings.Contains(f, `data-view="V00000VIEW1"`) || !strings.Contains(f, `data-app="Colony"`) {
		t.Errorf("form part:\n%s", f)
	}
	if o := pageOutcomeOf(t, pageURL, "r1"); o != "done " {
		t.Errorf("outcome %q once the form opened", o)
	}
	if page.mode != ModeNormal || page.appShortcuts.model.IsVisible() {
		t.Errorf("the terminal moved: mode %v, overlay %v", page.mode, page.appShortcuts.model.IsVisible())
	}
}

// The list says what the terminal's menu says while it loads, when it
// failed, and when the workspace has none; a list that failed loads
// again on the next ask.
func TestPageShortcutList_LoadingFailedAndEmpty(t *testing.T) {
	a, svc, pageURL, _ := shortcutPageApp(t)
	svc.shortcuts = nil
	cmds := pageAct(t, a, shortcutList("l1"))
	if p := fetchPart(t, pageURL, "shortcuts"); !strings.Contains(p, `data-state="loading"`) || !strings.Contains(p, "Loading shortcuts…") {
		t.Errorf("loading:\n%s", p)
	}
	runAll(a, []tea.Msg{appShortcutsListedMsg{teamID: "T1", err: errString("ratelimited")}})
	if p := fetchPart(t, pageURL, "shortcuts"); !strings.Contains(p, "Could not load shortcuts") {
		t.Errorf("failed:\n%s", p)
	}
	runAll(a, cmds) // the first ask's answer comes late: none
	runAll(a, pageAct(t, a, shortcutList("l2")))
	if p := fetchPart(t, pageURL, "shortcuts"); !strings.Contains(p, `data-state="ready"`) || !strings.Contains(p, "No app shortcuts in this workspace") {
		t.Errorf("empty:\n%s", p)
	}
}

// A run slk refuses calls nothing: a message gone from the
// conversation, and a shortcut not in the workspace's list.
func TestPageShortcutRun_RefusesWhatSlkDoesNotList(t *testing.T) {
	for _, c := range []struct {
		name   string
		act    gui.Action
		reason string
	}{
		{"a shortcut the list lacks", shortcutRun("r1", "A00000APP01", "99"), "refused That shortcut is not in this workspace's list"},
		{"a message slk lacks", func() gui.Action {
			act := shortcutRun("r1", "A00000APP01", "10000000000001")
			act.Target.MessageTS = "1700000000.999999"
			return act
		}(), "refused That message is no longer in the conversation"},
	} {
		a, svc, pageURL, _ := shortcutPageApp(t)
		runAll(a, pageAct(t, a, shortcutList("l1")))
		runAll(a, pageAct(t, a, c.act))
		if len(svc.runs) != 0 {
			t.Errorf("%s: ran %+v", c.name, svc.runs)
		}
		if o := pageOutcomeOf(t, pageURL, "r1"); !strings.HasPrefix(o, c.reason) {
			t.Errorf("%s: outcome %q, want %q", c.name, o, c.reason)
		}
	}
}

// A run that fails, or whose app opens no form in time, says so as the
// terminal's toast does, and a form that comes after the wait is closed
// in Slack, as the terminal closes one for a run it gave up on.
func TestPageShortcutRun_FailsAndTimesOutAsTheTerminalSays(t *testing.T) {
	a, svc, pageURL, _ := shortcutPageApp(t)
	svc.runErr = errString("not_in_channel")
	runAll(a, pageAct(t, a, shortcutList("l1")))
	runAll(a, pageAct(t, a, shortcutRun("r1", "A00000APP01", "10000000000001")))
	if o := pageOutcomeOf(t, pageURL, "r1"); o != "failed Annotate failed: not_in_channel." {
		t.Errorf("outcome %q", o)
	}

	a, svc, pageURL, _ = shortcutPageApp(t)
	runAll(a, pageAct(t, a, shortcutList("l1")))
	runAll(a, pageAct(t, a, shortcutRun("r1", "A00000APP01", "10000000000001")))
	token := svc.runs[0].token
	runAll(a, []tea.Msg{pageFormRunTimeoutMsg{token: token}})
	if o := pageOutcomeOf(t, pageURL, "r1"); o != "failed Colony did not open a form." {
		t.Errorf("outcome %q", o)
	}
	runAll(a, []tea.Msg{capturedViewOpened(t, token)})
	if f := fetchPart(t, pageURL, "form"); f != "" {
		t.Errorf("a late form opened:\n%s", f)
	}
	if len(svc.closes) != 1 || svc.closes[0][1] != "V00000VIEW1" {
		t.Errorf("closes %v, want the late form closed", svc.closes)
	}
}

// Every name in the list came from Slack and is escaped.
func TestPageShortcutList_EscapesTheNames(t *testing.T) {
	a, svc, pageURL, _ := shortcutPageApp(t)
	svc.shortcuts = []appshortcuts.Shortcut{{AppID: `A"1`, AppName: "<b>Bot</b>", ActionID: "x", Name: `<img src=x onerror=alert(1)>`}}
	runAll(a, pageAct(t, a, shortcutList("l1")))
	p := fetchPart(t, pageURL, "shortcuts")
	if strings.Contains(p, "<img") || strings.Contains(p, "<b>") || !strings.Contains(p, `data-app="A&#34;1"`) {
		t.Errorf("shortcuts part:\n%s", p)
	}
}

// Another workspace's list is not shown once slk has switched away.
func TestPageShortcutList_GoesWithItsWorkspace(t *testing.T) {
	a, _, pageURL, _ := shortcutPageApp(t)
	runAll(a, pageAct(t, a, shortcutList("l1")))
	a.activeTeamID = "T2"
	runAll(a, []tea.Msg{struct{}{}}) // any message: the page follows slk after each
	if p := fetchPart(t, pageURL, "shortcuts"); p != "" {
		t.Errorf("T1's shortcuts after the switch:\n%s", p)
	}
}

package ui

import (
	"encoding/json"
	"html"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// formPageApp is shortcutApp (a message in C1 of T1, the fake shortcut
// service, the clock at web-1700000000000) with the page reading.
func formPageApp(t *testing.T) (*App, *fakeShortcutService, string) {
	t.Helper()
	a, svc, _ := shortcutApp(t)
	calls := installThreadPagePane(t, a)
	pressKey(t, a, keyPress('W'))
	pageURL := calls.opens[0].url
	readThreadPage(t, a, pageURL)
	return a, svc, pageURL
}

// openPageAnnotateForm opens the captured Annotate form on the page, as
// the answer to a press the page just sent on the message.
func openPageAnnotateForm(t *testing.T) (*App, *fakeShortcutService, string) {
	t.Helper()
	a, svc, pageURL := formPageApp(t)
	a.notePageFormAsk("p0", "T1", "C1", "1700000000.000100")
	if toasts := sendAll(a, capturedViewOpened(t, "web-1700000000000")); len(toasts) != 0 {
		t.Fatalf("toasts %q", toasts)
	}
	if !strings.Contains(fetchPart(t, pageURL, "form"), `data-view="V00000VIEW1"`) {
		t.Fatalf("form part:\n%s", fetchPart(t, pageURL, "form"))
	}
	return a, svc, pageURL
}

// askPending is a slash command the page sent, id, that slk still waits
// on, as pageSlash leaves a remote one: a form with no token is its only
// while slk waits (pageFormAsked).
func askPending(a *App, id string) {
	a.threadPage.noteOutcome(pageOutcome{Outcome: gui.Outcome{ID: id, State: gui.Pending}, awaits: "command " + id})
	a.notePageFormAsk(id, "T1", "C1", "")
}

// formGen is the Gen the page's form was drawn at.
func formGen(t *testing.T, pageURL string) uint64 {
	t.Helper()
	m := regexp.MustCompile(`data-gen="(\d+)"`).FindStringSubmatch(fetchPart(t, pageURL, "form"))
	if m == nil {
		t.Fatalf("no form on the page")
	}
	n, _ := strconv.ParseUint(m[1], 10, 64)
	return n
}

// formSubmit is the page's submit of view drawn at gen, with each value
// as "block/action=value".
func formSubmit(id, view string, gen uint64, values ...string) gui.Action {
	sub := &gui.FormSubmit{View: view, Gen: gen, Values: []gui.FormValue{}}
	for _, v := range values {
		ids, value, _ := strings.Cut(v, "=")
		block, action, _ := strings.Cut(ids, "/")
		sub.Values = append(sub.Values, gui.FormValue{Block: block, Action: action, Value: value})
	}
	return gui.Action{Type: gui.ActionFormSubmit, ID: id, Target: gui.Target{TeamID: "T1"}, Args: sub}
}

func formClose(id, typ, view string) gui.Action {
	return gui.Action{Type: typ, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.FormClose{View: view}}
}

// A form the app opens in answer to the page's press opens on the page,
// and the terminal stays as it was, saying nothing: before, the terminal
// toasted that it could not show the form. The same form with no press
// from the page, or with a token made before the press, is the
// terminal's, which still says it cannot show it.
func TestPageForm_APressFromThePageOpensItsFormOnThePage(t *testing.T) {
	app, _, pageURL := pressPageApp(t, nil)
	svc := &fakeShortcutService{}
	app.SetAppShortcutService(svc)
	app.SetNowFunc(func() time.Time { return time.UnixMilli(1700000000000) })
	parent, _ := pressThread()
	runAll(app, pageAct(t, app, pagePressOf("p1", parent, 0, false)))
	if o := pageOutcomeOf(t, pageURL, "p1"); o != "done " {
		t.Fatalf("press outcome %q", o)
	}
	app.SetNowFunc(func() time.Time { return time.UnixMilli(1700000001500) })
	if toasts := runAll(app, []tea.Msg{capturedViewOpened(t, "web-1700000000200")}); len(toasts) != 0 {
		t.Errorf("the terminal said %q", toasts)
	}
	form := fetchPart(t, pageURL, "form")
	for _, want := range []string{`data-view="V00000VIEW1"`, "Annotate Claude&#39;s work", `data-block="note" data-action="text"`, `value="positive"`, `class="btn main form-submit">Submit<`} {
		if !strings.Contains(form, want) {
			t.Errorf("form part lacks %q:\n%s", want, form)
		}
	}
	if app.mode != ModeNormal || app.appShortcuts.model.IsVisible() {
		t.Errorf("the terminal moved: mode %v, overlay %v", app.mode, app.appShortcuts.model.IsVisible())
	}

	for name, at := range map[string]int64{"no press": 0, "a token from before the press": 1699999990000} {
		app, _, pageURL := formPageApp(t)
		if at != 0 {
			app.notePageFormAsk("p0", "T1", "C1", "1700000000.000100")
		}
		token := "web-" + strconv.FormatInt(max(at, 1699999990000), 10)
		toasts := runAll(app, []tea.Msg{capturedViewOpened(t, token)})
		if len(toasts) != 1 || !strings.Contains(toasts[0], "slk can't show yet") {
			t.Errorf("%s: toasts %q", name, toasts)
		}
		if f := fetchPart(t, pageURL, "form"); f != "" {
			t.Errorf("%s: the page shows a form:\n%s", name, f)
		}
	}
}

// A slash command run from the page whose app answers with a form opens
// it on the page.
func TestPageForm_ASlashCommandFromThePageOpensItsFormOnThePage(t *testing.T) {
	a, _, pageURL := formPageApp(t)
	askPending(a, "p0") // what pageSlash leaves for a remote command
	runAll(a, []tea.Msg{capturedViewOpened(t, "")})
	if !strings.Contains(fetchPart(t, pageURL, "form"), `data-view="V00000VIEW1"`) {
		t.Errorf("form part:\n%s", fetchPart(t, pageURL, "form"))
	}
}

// The page's Submit sends what the terminal's ctrl+s sends for the same
// values: the same views.submit, team, view and state.
func TestPageFormSubmitMatchesCtrlSInTheTerminal(t *testing.T) {
	term, termSvc := openAnnotateForm(t)
	typeShortcutKeys(term, "looks good")
	sendAll(term, shortcutKey("tab"))
	sendAll(term, shortcutKey("j"))
	sendAll(term, shortcutKey("space"))
	sendAll(term, shortcutKey("ctrl+s"))

	page, pageSvc, pageURL := openPageAnnotateForm(t)
	runAll(page, pageAct(t, page, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=looks good", "sign/pick=negative")))

	if len(termSvc.submits) != 1 || len(pageSvc.submits) != 1 {
		t.Fatalf("terminal %v, page %v", termSvc.submits, pageSvc.submits)
	}
	if termSvc.submits[0] != pageSvc.submits[0] {
		t.Errorf("submit\n terminal %v\n     page %v", termSvc.submits[0], pageSvc.submits[0])
	}
	if o := pageOutcomeOf(t, pageURL, "s1"); o != "done " {
		t.Errorf("outcome %q", o)
	}
	if f := fetchPart(t, pageURL, "form"); f != "" {
		t.Errorf("the form stays after Slack took it:\n%s", f)
	}
}

// A submit slk refuses sends nothing: a form no longer open or replaced,
// one drawn before a change, fields that are not the form's, a choice
// that is not one, a required field left empty (which shows the form's
// own check under it), and a second submit while the first is sent.
func TestPageFormSubmit_RefusesWhatTheFormDoesNotHold(t *testing.T) {
	ok := []string{"note/text=fine", "sign/pick=positive"}
	for _, c := range []struct {
		name   string
		act    func(gen uint64) gui.Action
		reason string
		shows  string
	}{
		{"another view", func(gen uint64) gui.Action { return formSubmit("s1", "V0OTHER", gen, ok...) }, "refused The app replaced that form", ""},
		{"a stale draw", func(gen uint64) gui.Action { return formSubmit("s1", "V00000VIEW1", gen-1, ok...) }, "refused The form changed since the page drew it", ""},
		{"a field it lacks", func(gen uint64) gui.Action {
			return formSubmit("s1", "V00000VIEW1", gen, "note/text=fine", "sign/pick=positive", "x/y=z")
		}, "refused The page's form did not match slk's", ""},
		{"a field left out", func(gen uint64) gui.Action { return formSubmit("s1", "V00000VIEW1", gen, "note/text=fine") }, "refused The page's form did not match slk's", ""},
		{"a choice it lacks", func(gen uint64) gui.Action {
			return formSubmit("s1", "V00000VIEW1", gen, "note/text=fine", "sign/pick=maybe")
		}, "refused The page's form did not match slk's", ""},
		{"a required field empty", func(gen uint64) gui.Action {
			return formSubmit("s1", "V00000VIEW1", gen, "note/text=", "sign/pick=positive")
		}, "refused Some fields need a look.", `<p class="ff-err" id="ff-0-err">`},
	} {
		a, svc, pageURL := openPageAnnotateForm(t)
		runAll(a, pageAct(t, a, c.act(formGen(t, pageURL))))
		if len(svc.submits) != 0 {
			t.Errorf("%s: submitted %v", c.name, svc.submits)
		}
		if o := pageOutcomeOf(t, pageURL, "s1"); !strings.HasPrefix(o, c.reason) {
			t.Errorf("%s: outcome %q, want %q", c.name, o, c.reason)
		}
		if f := fetchPart(t, pageURL, "form"); !strings.Contains(f, c.shows) || !strings.Contains(f, "V00000VIEW1") {
			t.Errorf("%s: form part lacks %q:\n%s", c.name, c.shows, f)
		}
	}

	a, svc, pageURL := openPageAnnotateForm(t)
	gen := formGen(t, pageURL)
	pageAct(t, a, formSubmit("s1", "V00000VIEW1", gen, ok...)) // Slack has not answered
	if !strings.Contains(fetchPart(t, pageURL, "form"), "Sending") {
		t.Errorf("the form does not say it is sent:\n%s", fetchPart(t, pageURL, "form"))
	}
	runAll(a, pageAct(t, a, formSubmit("s2", "V00000VIEW1", formGen(t, pageURL), ok...)))
	runAll(a, pageAct(t, a, formClose("c1", gui.ActionFormClose, "V00000VIEW1")))
	if o := pageOutcomeOf(t, pageURL, "s2"); o != "refused The form is being sent. Wait for the app's answer." {
		t.Errorf("a second submit: %q", o)
	}
	if o := pageOutcomeOf(t, pageURL, "c1"); !strings.HasPrefix(o, "refused The form is being sent") || len(svc.closes) != 0 {
		t.Errorf("a close while sending: %q, closes %v", o, svc.closes)
	}
}

// The app's answer to a submit shows as the terminal's form shows it:
// its message under the field it names, or Slack's error under the
// form; the form stays, with what slk holds in it.
func TestPageFormSubmit_TheAppsErrorsShowUnderTheFields(t *testing.T) {
	a, svc, pageURL := openPageAnnotateForm(t)
	svc.submitRes = appshortcuts.SubmitResult{FieldErrors: map[string]string{"note": "Say more <b>please</b>"}}
	runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=x", "sign/pick=positive")))
	f := fetchPart(t, pageURL, "form")
	if !strings.Contains(f, "Say more &lt;b&gt;please&lt;/b&gt;") || !strings.Contains(f, ">x</textarea>") || strings.Contains(f, "Sending") {
		t.Errorf("form part:\n%s", f)
	}
	if o := pageOutcomeOf(t, pageURL, "s1"); o != "failed The app did not take the form. Look under its fields." {
		t.Errorf("outcome %q", o)
	}
	svc.submitRes = appshortcuts.SubmitResult{Error: "view_not_found"}
	runAll(a, pageAct(t, a, formSubmit("s2", "V00000VIEW1", formGen(t, pageURL), "note/text=more", "sign/pick=positive")))
	if f := fetchPart(t, pageURL, "form"); !strings.Contains(f, `<p class="form-err" role="alert">`) || !strings.Contains(f, "view_not_found") {
		t.Errorf("form part:\n%s", f)
	}
}

// Cancel closes the form on the page and in Slack, as Esc does in the
// terminal's form.
func TestPageFormCloseMatchesEscInTheTerminal(t *testing.T) {
	term, termSvc := openAnnotateForm(t)
	sendAll(term, shortcutKey("esc"))
	a, svc, pageURL := openPageAnnotateForm(t)
	runAll(a, pageAct(t, a, formClose("c1", gui.ActionFormClose, "V00000VIEW1")))
	if len(svc.closes) != 1 || svc.closes[0] != termSvc.closes[0] {
		t.Errorf("closes: page %v, terminal %v", svc.closes, termSvc.closes)
	}
	if f := fetchPart(t, pageURL, "form"); f != "" || pageOutcomeOf(t, pageURL, "c1") != "done " {
		t.Errorf("form %q, outcome %q", f, pageOutcomeOf(t, pageURL, "c1"))
	}
}

// The app's update of the page's form shows on the page under a new
// Gen; a submit drawn before it is refused.
func TestPageForm_TheAppsUpdateShowsAndStalesAnOlderDraw(t *testing.T) {
	a, svc, pageURL := openPageAnnotateForm(t)
	gen := formGen(t, pageURL)
	upd := capturedViewOpened(t, "")
	upd.Updated = true
	upd.View = []byte(strings.Replace(string(upd.View), "Annotate Claude's work", "Annotate again", 1))
	runAll(a, []tea.Msg{upd})
	if f := fetchPart(t, pageURL, "form"); !strings.Contains(f, "Annotate again") || formGen(t, pageURL) == gen {
		t.Fatalf("form part:\n%s", f)
	}
	runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", gen, "note/text=x", "sign/pick=positive")))
	if len(svc.submits) != 0 {
		t.Errorf("a submit drawn before the update went: %v", svc.submits)
	}
}

// The view the page's form shows, sent again by its app, is the step he
// is on drawn again: the form is the same one, under the same Gen, slk's
// place does not move, and no commit carries the form.
func TestPageForm_TheSameViewAgainMovesNothing(t *testing.T) {
	a, _, pageURL := openPageAnnotateForm(t)
	gen, place, v := formGen(t, pageURL), a.pagePlace(), a.threadPage.store.Version()
	upd := capturedViewOpened(t, "")
	upd.Updated = true
	runAll(a, []tea.Msg{upd})
	if formGen(t, pageURL) != gen || a.pagePlace() != place {
		t.Errorf("gen %d, was %d; the place moved: %v", formGen(t, pageURL), gen, a.pagePlace() != place)
	}
	for _, c := range fetchCommits(t, pageURL, v).Commits {
		if _, ok := c.Parts["form"]; ok {
			t.Errorf("a commit carries the form: %+v", c)
		}
	}
}

// A form with a part slk cannot draw shows the terminal's fallback, and
// "Open in Slack" closes it there and opens where it came from.
func TestPageForm_AFormSlkCannotDrawOffersSlack(t *testing.T) {
	a, svc, pageURL := formPageApp(t)
	askPending(a, "p0")
	v := capturedViewOpened(t, "")
	var view map[string]any
	_ = json.Unmarshal(v.View, &view)
	view["blocks"] = []any{map[string]any{"type": "input", "block_id": "d", "label": map[string]any{"type": "plain_text", "text": "When"}, "element": map[string]any{"type": "datepicker", "action_id": "day"}}}
	v.View, _ = json.Marshal(view)
	runAll(a, []tea.Msg{v})
	f := fetchPart(t, pageURL, "form")
	if !strings.Contains(f, "This form needs Slack.") || !strings.Contains(f, "form-slack") || strings.Contains(f, "form-submit") {
		t.Fatalf("form part:\n%s", f)
	}
	runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL))))
	if len(svc.submits) != 0 {
		t.Errorf("submitted %v", svc.submits)
	}
	runAll(a, pageAct(t, a, formClose("o1", gui.ActionFormOpenInSlack, "V00000VIEW1")))
	if len(svc.closes) != 1 || fetchPart(t, pageURL, "form") != "" {
		t.Errorf("closes %v, form %q", svc.closes, fetchPart(t, pageURL, "form"))
	}
}

// What the page does with its form leaves the terminal as it was: its
// mode, its focus and the text typed in its box.
func TestPageForm_LeavesTheTerminalAsItIs(t *testing.T) {
	a, _, pageURL := openPageAnnotateForm(t)
	a.SetMode(ModeInsert)
	a.compose.Focus()
	a.compose.SetValue("half a thought")
	runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=x", "sign/pick=positive")))
	if a.mode != ModeInsert || a.focusedPanel != PanelMessages || a.compose.Value() != "half a thought" {
		t.Errorf("mode %v, focus %v, box %q", a.mode, a.focusedPanel, a.compose.Value())
	}
}

// Every string of the app's form is escaped.
func TestPageForm_EscapesTheAppsText(t *testing.T) {
	a, _, pageURL := formPageApp(t)
	askPending(a, "p0") // the form comes with no token: the ask's while slk waits on it
	v := capturedViewOpened(t, "")
	evil := `<img src=x onerror=alert(1)>`
	v.View = []byte(strings.NewReplacer("Annotate Claude's work", evil, "Write annotation here", evil, "Positive", evil, `"Label"`, strconv.Quote(evil)).Replace(string(v.View)))
	runAll(a, []tea.Msg{v})
	f := fetchPart(t, pageURL, "form")
	if strings.Contains(f, "<img") || strings.Count(f, html.EscapeString(evil)) < 4 {
		t.Errorf("form part:\n%s", f)
	}
}

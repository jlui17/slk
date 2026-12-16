package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// A form that opens for the page arrives from Slack's socket, not as an
// answer of the request's commands, but slk knows whose it is: the
// commit that opens it names the run, or the press or slash command,
// that asked, and moves slk's place. The commit that settles the
// request's outcome is the request's too, its answers kept as their
// cause holds them.
func TestPageFormOpensInItsRequestsCommit(t *testing.T) {
	t.Run("a shortcut's run", func(t *testing.T) {
		page, svc, pageURL, _ := shortcutPageApp(t)
		runAll(page, pageAct(t, page, shortcutList("l1")))
		before := page.threadPage.store.Version()
		runCaused(page, heldAnswers(page, shortcutRun("r1", "A00000APP01", "10000000000001")))
		v, place := page.threadPage.store.Version(), page.threadPage.placeGen
		runCaused(page, []tea.Msg{capturedViewOpened(t, svc.runs[0].token)})
		checkFormCommit(t, pageURL, v, place, "r1")
		checkSettleCommit(t, pageURL, before, "r1")
	})
	t.Run("a press's answer", func(t *testing.T) {
		a, _, pageURL := formPageApp(t)
		a.notePageFormAsk("p7", "T1", "C1", "1700000000.000100")
		v, place := a.threadPage.store.Version(), a.threadPage.placeGen
		sendAll(a, capturedViewOpened(t, "web-1700000000000"))
		checkFormCommit(t, pageURL, v, place, "p7")
	})
	t.Run("a press on an app's Home", func(t *testing.T) {
		a, svc, pageURL := homePageApp(t)
		a.SetAppShortcutService(&fakeShortcutService{})
		view, start := homeStop(t, a, 2)
		before := a.threadPage.store.Version()
		runCaused(a, heldAnswers(a, homePress("h1", view, start, "", false)))
		if o := pageOutcomeOf(t, pageURL, "h1"); o != "done " {
			t.Errorf("the press's outcome once Slack took the click: %q, want done", o)
		}
		checkSettleCommit(t, pageURL, before, "h1")
		v, place := a.threadPage.store.Version(), a.threadPage.placeGen
		sendAll(a, capturedViewOpened(t, svc.clicks[0].ClientToken))
		checkFormCommit(t, pageURL, v, place, "h1")
	})
	t.Run("the same press in the terminal", func(t *testing.T) {
		a, svc, pageURL := homePageApp(t)
		a.SetAppShortcutService(&fakeShortcutService{})
		homeKey(a, "j")
		homeKey(a, "j")
		homeKey(a, "enter") // Start review, as homeStop(t, a, 2)
		if len(svc.clicks) != 1 {
			t.Fatalf("%d clicks", len(svc.clicks))
		}
		v := a.threadPage.store.Version()
		sendAll(a, capturedViewOpened(t, svc.clicks[0].ClientToken))
		if !a.appShortcuts.model.IsVisible() {
			t.Fatal("the terminal's form did not open")
		}
		for _, c := range fetchCommits(t, pageURL, v).Commits {
			if c.By != "" || c.Age != nil {
				t.Errorf("the terminal's form, from Slack's socket, committed by %q (age %v), want no one", c.By, c.Age)
			}
		}
	})
}

// checkSettleCommit holds the first commit since since that shows id's
// outcome done to be id's own.
func checkSettleCommit(t *testing.T, pageURL string, since uint64, id string) {
	t.Helper()
	for _, c := range fetchCommits(t, pageURL, since).Commits {
		if strings.Contains(c.Parts["outcomes"], `data-id="`+id+`" data-state="done"`) {
			if c.By != id {
				t.Errorf("%s settled done in a commit by %q", id, c.By)
			}
			return
		}
	}
	t.Errorf("no commit since %d settled %s done", since, id)
}

func checkFormCommit(t *testing.T, pageURL string, since, place uint64, by string) {
	t.Helper()
	got := fetchCommits(t, pageURL, since)
	for _, c := range got.Commits {
		if _, ok := c.Parts["form"]; ok {
			if c.By != by || c.Place.N != place+1 {
				t.Errorf("the form opened in a commit by %q at place %d, want %q at %d", c.By, c.Place.N, by, place+1)
			}
			return
		}
	}
	t.Errorf("no commit since %d opened the form: %+v", since, got.Commits)
}

// The form redrawn with what is wrong in it is the submit's: slk's own
// check of a required field, in the submit's own update, and the app's
// errors, in the later update its answer lands in, each commit by the
// submit's request. An update the app sends on its own is no one's.
// (Slack's views.submit answer carries only errors: a next step the app
// pushes or updates to comes on the socket as view_opened or
// view_updated, which slk cannot tell from an update of the app's own.)
func TestPageFormRedrawIsTheSubmitsCommit(t *testing.T) {
	formBy := func(t *testing.T, pageURL string, since uint64) []string {
		t.Helper()
		var by []string
		for _, c := range fetchCommits(t, pageURL, since).Commits {
			if _, ok := c.Parts["form"]; ok {
				by = append(by, c.By)
			}
		}
		return by
	}
	t.Run("a required field empty, in the submit's own update", func(t *testing.T) {
		a, _, pageURL := openPageAnnotateForm(t)
		v := a.threadPage.store.Version()
		runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=", "sign/pick=positive")))
		if by := formBy(t, pageURL, v); len(by) != 1 || by[0] != "s1" || !strings.Contains(fetchPart(t, pageURL, "form"), `class="ff-err"`) {
			t.Errorf("the form's redraws were by %q, want one by s1, showing the error", by)
		}
	})
	t.Run("the app's errors, in a later update", func(t *testing.T) {
		a, svc, pageURL := openPageAnnotateForm(t)
		svc.submitRes = appshortcuts.SubmitResult{FieldErrors: map[string]string{"note": "Say more"}}
		// The answers as slk's loop gets them: held as the submit's
		// (pageCausedMsg), which pageAct's drain takes off.
		_, cmd := a.Update(pageActionMsg(a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=x", "sign/pick=positive")))
		v := a.threadPage.store.Version() // the submit's own update drew "Sending"
		for answers := drainCaused(cmd); len(answers) > 0; answers = answers[1:] {
			if _, ok := answers[0].(threadPageReaderMsg); !ok {
				_, next := a.Update(answers[0])
				answers = append(answers, drainCaused(next)...)
			}
		}
		if by := formBy(t, pageURL, v); len(by) != 1 || by[0] != "s1" || !strings.Contains(fetchPart(t, pageURL, "form"), "Say more") {
			t.Errorf("the form's redraws after the submit's own update were by %q, want one by s1, showing the app's error", by)
		}
	})
	t.Run("the app's own update", func(t *testing.T) {
		a, _, pageURL := openPageAnnotateForm(t)
		v := a.threadPage.store.Version()
		upd := capturedViewOpened(t, "")
		upd.Updated = true
		upd.View = []byte(strings.Replace(string(upd.View), "Annotate Claude's work", "Annotate again", 1))
		runAll(a, []tea.Msg{upd})
		if by := formBy(t, pageURL, v); len(by) != 1 || by[0] != "" {
			t.Errorf("the app's own update redrew the form in commits by %q, want one by no one", by)
		}
	})
}

// A form with no client token is the page's ask's only while slk still
// waits on the ask (its outcome Pending), and then it settles the ask in
// the commit that opens it, its last move. Once the ask settled, the
// time alone (pageFormWithin) ties nothing: the form is no one's, as any
// form no one claims, and does not open on the page.
func TestPageFormWithNoTokenIsTheAsksOnlyWhileSlkWaits(t *testing.T) {
	t.Run("while slk waits", func(t *testing.T) {
		a, _, pageURL := formPageApp(t)
		askPending(a, "p0")
		v, place := a.threadPage.store.Version(), a.threadPage.placeGen
		runAll(a, []tea.Msg{capturedViewOpened(t, "")})
		checkFormCommit(t, pageURL, v, place, "p0")
		checkSettleCommit(t, pageURL, v, "p0")
	})
	t.Run("after slk's wait ended", func(t *testing.T) {
		a, _, pageURL := formPageApp(t)
		askPending(a, "p0")
		a.threadPage.settleOutcome("command p0", "")
		toasts := runAll(a, []tea.Msg{capturedViewOpened(t, "")})
		if f := fetchPart(t, pageURL, "form"); f != "" {
			t.Errorf("the form opened on the page after its ask settled:\n%s", f)
		}
		if len(toasts) != 1 || !strings.Contains(toasts[0], "slk can't show yet") {
			t.Errorf("toasts %q, want the terminal's for a form no one claims", toasts)
		}
	})
	t.Run("an ask slk never waited on", func(t *testing.T) {
		a, _, pageURL := formPageApp(t)
		a.notePageFormAsk("p0", "T1", "C1", "") // noted, with no outcome pending
		toasts := runAll(a, []tea.Msg{capturedViewOpened(t, "")})
		if f := fetchPart(t, pageURL, "form"); f != "" {
			t.Errorf("the form opened on the page for an ask slk never waited on:\n%s", f)
		}
		if len(toasts) != 1 || !strings.Contains(toasts[0], "slk can't show yet") {
			t.Errorf("toasts %q, want the terminal's for a form no one claims", toasts)
		}
	})
}

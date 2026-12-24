package ui

import (
	"errors"
	"html"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// The two sentences the page showed with most of a d cookie left in them.
func TestPageOutcomeMasksACookieWhole(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	p := &app.threadPage
	for id, err := range map[string]string{
		"c1": "bad xoxd-AbC%2FdEf%2Bghi%3D%3D end",
		"c2": "bad xoxd-AbC/dEf+ghi== end",
	} {
		p.outcomes = append(p.outcomes, pageOutcome{Outcome: gui.Outcome{ID: id, State: gui.Failed,
			Reason: "Slack did not take the message (sending message: " + err + ")."}})
	}
	p.outcomesGen++
	app.Update(ToastMsg{Text: "Fed."})
	for _, id := range []string{"c1", "c2"} {
		if o := pageOutcomeOf(t, pageURL, id); o != "failed Slack did not take the message (sending message: bad (a Slack token) end)." {
			t.Errorf("outcome %q", o)
		}
	}
}

// errLeaky is an error that names a file of the machine and holds a d
// cookie, and leakySafe is what the page may say of it.
var errLeaky = errors.New("open /home/kiosk/slk/state.db: refused for xoxd-AbC%2FdEf%2Bghi%3D%3D")

const leakySafe = "open (a file on this machine): refused for (a Slack token)"

// An error slk shows on the page outside an outcome or a toast (the
// pins dialog, the search's answer, the profile card, a form's footer,
// the pinned sidebar's status line) names no path of the machine and no
// Slack token either.
func TestPagePartsSayNoPathOrToken(t *testing.T) {
	says := func(t *testing.T, where, got string) {
		t.Helper()
		got = html.UnescapeString(got)
		if !strings.Contains(got, leakySafe) {
			t.Errorf("%s does not say %q:\n%s", where, leakySafe, got)
		}
		for _, secret := range []string{"kiosk", "state.db", "xoxd", "AbC", "dEf", "ghi"} {
			if strings.Contains(got, secret) {
				t.Errorf("%s holds %q:\n%s", where, secret, got)
			}
		}
	}
	t.Run("pins dialog", func(t *testing.T) {
		says(t, "the list's state", pageListState(listRead{err: errLeaky}).Err)
	})
	t.Run("search", func(t *testing.T) {
		says(t, "the search's answer", pageSearchFound("van", WorkspaceSearchResultsMsg{Err: errLeaky}).Err)
	})
	t.Run("profile card", func(t *testing.T) {
		app, _, pageURL := peoplePage(t)
		pageAct(t, app, profileAct("m1", "4.0", "U3"))
		app.Update(pageProfileLoadedMsg{id: "m1", loaded: UserProfileLoadedMsg{TeamID: "T1", UserID: "U3", Err: errLeaky}})
		says(t, "the card", pageParts(t, pageURL, "profile"))
	})
	t.Run("form footer", func(t *testing.T) {
		a, svc, pageURL := openPageAnnotateForm(t)
		svc.submitRes = appshortcuts.SubmitResult{Error: errLeaky.Error()}
		runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=more", "sign/pick=positive")))
		says(t, "the form", fetchPart(t, pageURL, "form"))
	})
	t.Run("pinned sidebar", func(t *testing.T) {
		a, _, _ := pageApp(t, nil)
		a.pinnedThreads.after = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
		a.SetPinnedThreadService(newFakePinned())
		runPinned(a, reducePinnedOnly(a, PinnedThreadsLoadedMsg{Team: "T1", Err: errLeaky}))
		a.Update(threadPageNoopMsg{})
		got, _ := pinnedHTML(a)
		says(t, "the sidebar", got)
	})
}

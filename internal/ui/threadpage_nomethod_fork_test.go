package ui

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// A forward Slack refuses says Slack's code alone on the page, though
// the client writes the refusal as one text with its method in it and
// no body. The terminal's toast keeps the client's words.
func TestPageForwardSlackRefusesSaysTheCodeWithoutTheMethod(t *testing.T) {
	app, _, pageURL := moreApp(t)
	app.SetMessageService(core.NewMessageService(core.MessageServiceFuncs{
		Forward: func(context.Context, string, ids.ChannelID, ids.MessageTS, ids.ThreadTS, ids.ChannelID) (core.ForwardResult, error) {
			// As Client.ForwardMessage writes chat.shareMessage's refusal.
			return core.ForwardResult{}, fmt.Errorf("forwarding message: chat.shareMessage: %s", "restricted_action")
		},
	}))
	runBack(app, pageAct(t, app, moreOn(gui.ActionForward, "f1", "", "6.0", &gui.ForwardTo{To: "C2"})))
	if o, want := pageOutcomeOf(t, pageURL, "f1"), "failed Slack did not forward it (restricted_action)."; o != want {
		t.Errorf("outcome %q, want %q", o, want)
	}
	if toast, want := app.statusbar.Toast(), "Failed to forward message: forwarding message: chat.shareMessage: restricted_action"; toast != want {
		t.Errorf("the terminal toasts %q, want the key's toast %q", toast, want)
	}
}

// A draft's delete Slack refuses says Slack's code alone, though the
// client's error for it is one text, "drafts.delete: code", with nothing
// to unwrap (*slackclient.DraftRejectedError, which this package may
// not import: boundary_test.go; TestATypedRefusalGivesSlacksCode builds
// the type itself).
func TestPageDraftsDeleteSlackRefusesSaysTheCodeWithoutTheMethod(t *testing.T) {
	app, calls, pageURL := viewsApp(t)
	showView(app, "drafts")
	calls.deleteErr = errors.New("drafts.delete: draft_has_conflict")
	act := draftsDelete(app, "Dr1")
	act.ID = "v1"
	update(app, pageAct(t, app, act))
	if got, want := pageOutcomeOf(t, pageURL, "v1"), "failed Slack did not delete the draft: draft_has_conflict"; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}
}

// A submit Slack refuses with no field errors says Slack's code in the
// usual sentence, and the code shows under the form. "Look under its
// fields" is said only when the app's words are under a field; words
// for a field the form does not hold show under the form, and the
// sentence says that.
func TestPageFormSubmit_TheSentenceSaysWhereTheRefusalShows(t *testing.T) {
	for _, c := range []struct {
		name   string
		res    appshortcuts.SubmitResult
		want   string
		shows  string
		footer bool
	}{
		{"Slack's code, no field named", appshortcuts.SubmitResult{Error: "kiosk_closed"},
			"failed Slack did not take the form (kiosk_closed).", "kiosk_closed", true},
		{"a field the form holds", appshortcuts.SubmitResult{Error: "refused", FieldErrors: map[string]string{"note": "Say more"}},
			"failed The app did not take the form. Look under its fields.", "Say more", false},
		{"only a field the form does not hold", appshortcuts.SubmitResult{Error: "refused", FieldErrors: map[string]string{"gone": "Pick a day"}},
			"failed The app did not take the form. Look under the form.", "Pick a day", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			a, svc, pageURL := openPageAnnotateForm(t)
			svc.submitRes = c.res
			runAll(a, pageAct(t, a, formSubmit("s1", "V00000VIEW1", formGen(t, pageURL), "note/text=x", "sign/pick=positive")))
			if o := pageOutcomeOf(t, pageURL, "s1"); o != c.want {
				t.Errorf("outcome %q, want %q", o, c.want)
			}
			f := fetchPart(t, pageURL, "form")
			footer, _, _ := strings.Cut(strings.SplitN(f+`<p class="form-err" role="alert">`, `<p class="form-err" role="alert">`, 2)[1], "</p>")
			if !strings.Contains(f, c.shows) || strings.Contains(footer, c.shows) != c.footer {
				t.Errorf("%q shows under the form: %v, want %v; form part:\n%s", c.shows, strings.Contains(footer, c.shows), c.footer, f)
			}
		})
	}
}

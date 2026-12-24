package ui

import (
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
)

// pageToastsOf is the toasts part's text, oldest first.
func pageToastsOf(t *testing.T, pageURL string) []string {
	t.Helper()
	var out []string
	for _, m := range regexp.MustCompile(`<i data-id="[0-9a-f]{16}-\d+">([^<]*)</i>`).FindAllStringSubmatch(fetchPart(t, pageURL, "toasts"), -1) {
		out = append(out, m[1])
	}
	return out
}

// keepToasts leaves slk's toasts up for the rest of the test.
func keepToasts(t *testing.T) {
	oldTick := toastTick
	toastTick = func(time.Duration, func(time.Time) tea.Msg) tea.Cmd { return nil }
	t.Cleanup(func() { toastTick = oldTick })
}

// runToEnd runs cmd and hands what it answers back to app, to the end,
// as the program would, keeping each answer to a page's action the
// page's (drainCaused). The page's listener, started again, is left.
func runToEnd(app *App, cmd tea.Cmd) {
	for msgs := drainCaused(cmd); len(msgs) > 0; msgs = msgs[1:] {
		if _, ok := msgs[0].(threadPageReaderMsg); ok {
			continue
		}
		_, next := app.Update(msgs[0])
		msgs = append(msgs, drainCaused(next)...)
	}
}

// markUnreadFromPage hands the page's mark unread to app and runs it to
// the end.
func markUnreadFromPage(t *testing.T, app *App, act gui.Action) {
	t.Helper()
	keepToasts(t)
	_, cmd := app.Update(pageActionMsg(app, act))
	runToEnd(app, cmd)
}

// What slk says in its status bar because of the page's mark unread
// ("Marked unread", a step after Slack's answer settled the outcome)
// reaches the page, once.
func TestPageToasts_SlksToastForThePagesActionReachesThePage(t *testing.T) {
	app, _, pageURL := unreadApp(t, nil)
	markUnreadFromPage(t, app, markUnreadOf("", "5.0"))
	if got := app.statusbar.Toast(); got != "Marked unread" {
		t.Fatalf("slk's toast is %q: the mark unread did not run", got)
	}
	if got := pageToastsOf(t, pageURL); strings.Join(got, "|") != "Marked unread." {
		t.Errorf("the page has %q, want slk's toast once", got)
	}
	markUnreadFromPage(t, app, func() gui.Action { a := markUnreadOf("", "6.0"); a.ID = "u2"; return a }())
	if got := pageToastsOf(t, pageURL); strings.Join(got, "|") != "Marked unread.|Marked unread." {
		t.Errorf("after a second mark unread the page has %q", got)
	}
}

// The same toast from the terminal's own U key stays in the terminal.
func TestPageToasts_TheTerminalsOwnToastStaysThere(t *testing.T) {
	app, _, pageURL := unreadApp(t, nil)
	app.focusedPanel = PanelMessages
	if !app.messagepane.SelectByTS("5.0") {
		t.Fatal("no message 5.0")
	}
	keepToasts(t)
	_, cmd := app.Update(keyPress('U'))
	runToEnd(app, cmd)
	if got := app.statusbar.Toast(); got != "Marked unread" {
		t.Fatalf("slk's toast is %q: U did not run", got)
	}
	if got := pageToastsOf(t, pageURL); len(got) != 0 {
		t.Errorf("the terminal's toast reached the page: %q", got)
	}
}

// A failure is said where the user acted, in the outcome's reason, so
// slk's toast for it ("Mark unread failed: …") is not said again.
func TestPageToasts_AFailureIsSaidOnce(t *testing.T) {
	app, _, pageURL := unreadApp(t, errors.New("channel_not_found"))
	markUnreadFromPage(t, app, markUnreadOf("", "5.0"))
	if got := app.statusbar.Toast(); !strings.HasPrefix(got, "Mark unread failed") {
		t.Fatalf("slk's toast is %q", got)
	}
	if got := pageOutcomeOf(t, pageURL, "u1"); !strings.HasPrefix(got, "failed ") {
		t.Fatalf("outcome %q", got)
	}
	if got := pageToastsOf(t, pageURL); len(got) != 0 {
		t.Errorf("the failure's toast reached the page too: %q", got)
	}
}

// A command whose outcome says slk's toast ("Copied huddle link") and an
// action whose script says what it did (save, copy) put no toast on the
// page.
func TestPageToasts_WhatThePageSaysItselfIsNotSaidTwice(t *testing.T) {
	app, _, pageURL := headerApp(t)
	pageRun(t, app, onChannel(gui.ActionCommand, "h1", "", command(gui.CommandHuddle)))
	if got := pageOutcomeOf(t, pageURL, "h1"); got != "done Copied huddle link." {
		t.Fatalf("outcome %q", got)
	}
	pageRun(t, app, onThread(gui.ActionCommand, "s1", "", command(gui.CommandSave)))
	if got := app.statusbar.Toast(); !strings.HasPrefix(got, "Saved ") {
		t.Fatalf("slk's toast is %q: the save did not run", got)
	}
	if got := pageToastsOf(t, pageURL); len(got) != 0 {
		t.Errorf("the page has %q", got)
	}
}

// The card says "Copied the email" itself, so slk's toast for the copy does
// not reach the page as well.
func TestPageToasts_ACopyFromTheCardIsSaidOnce(t *testing.T) {
	app, _, pageURL := peoplePage(t)
	keepToasts(t)
	runOn(app, pageAct(t, app, profileAct("k1", "1.0", "")))
	_, cmd := app.Update(pageActionMsg(app, gui.Action{Type: gui.ActionCopyProfile, ID: "c1", Target: gui.Target{TeamID: "T1"},
		Args: &gui.CopyProfile{User: "U1", What: gui.CopyEmail}}))
	runToEnd(app, cmd)
	if got := app.statusbar.Toast(); got != "Copied email" {
		t.Fatalf("slk's toast is %q: the copy did not run", got)
	}
	if got := pageToastsOf(t, pageURL); len(got) != 0 {
		t.Errorf("the page has %q", got)
	}
}

// The search bar says "Search wrapped" itself, so slk's toast for the
// step (N on the first match) does not reach the page as well.
func TestPageToasts_AWrappedSearchIsSaidOnce(t *testing.T) {
	app, _, pageURL := searchHereApp(t)
	keepToasts(t)
	_, cmd := app.Update(pageActionMsg(app, searchHere("s1", "O")))
	runToEnd(app, cmd)
	if s := app.search; s == nil || s.idx != 0 {
		t.Fatalf("slk's search is %+v, want on its first match", s)
	}
	_, cmd = app.Update(pageActionMsg(app, searchStepAct("n1", "O", 0, -1)))
	runToEnd(app, cmd)
	if got := app.statusbar.Toast(); got != "Search wrapped" {
		t.Fatalf("slk's toast is %q: the step did not wrap", got)
	}
	if got := pageToastsOf(t, pageURL); len(got) != 0 {
		t.Errorf("the page has %q", got)
	}
}

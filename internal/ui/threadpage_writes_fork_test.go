package ui

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/presencemenu"
)

// What an action carries, through the page's real write path: the page's
// address, its Origin and Host, slk's listener, then App.Update.

// pageHTTPBody is act as the page's scripts send it: the target's fields
// and the action's own fields in one JSON object.
func pageHTTPBody(t *testing.T, act gui.Action) string {
	t.Helper()
	m := map[string]any{}
	if act.Args != nil {
		raw, err := json.Marshal(act.Args)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, &m); err != nil {
			t.Fatal(err)
		}
	}
	m["type"], m["id"], m["place"] = act.Type, act.ID, act.PlaceCounter
	m["team"], m["channel"], m["thread"], m["message"] = act.TeamID, act.ChannelID, act.ThreadTS, act.MessageTS
	raw, _ := json.Marshal(m)
	return string(raw)
}

// pageHTTPAct posts act to the page's server from the page's origin, hands
// what the listener hears to the App, and returns what its commands
// answered, not yet run back, each held as the action's as slk's loop
// holds it. It fails the test unless the server took the action.
func pageHTTPAct(t *testing.T, app *App, pageURL string, act gui.Action) []tea.Msg {
	t.Helper()
	app.threadPage.joined = make(chan struct{}, 1) // only the action can wake the listener
	listen := app.listenThreadPage()
	u, _ := url.Parse(pageURL)
	act.PlaceCounter = app.threadPage.placeCounter() // sent from where slk is
	req, _ := http.NewRequest(http.MethodPost, pageURL+"action", strings.NewReader(pageHTTPBody(t, act)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+u.Host)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	text, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("POST %s: %d %s", act.Type, resp.StatusCode, text)
	}
	heard := make(chan tea.Msg, 1)
	go func() { heard <- listen() }()
	select {
	case m := <-heard:
		_, cmd := app.Update(m)
		app.threadPage.joined <- struct{}{} // lets the listener the action starts again return
		var out []tea.Msg
		for _, m := range drainCaused(cmd) {
			if _, ok := pageCausedInner(m).(threadPageReaderMsg); !ok {
				out = append(out, m)
			}
		}
		return out
	case <-time.After(2 * time.Second):
		t.Fatal("the action never reached the App")
	}
	return nil
}

// redrawnHome is the Home the app publishes again: the same view id, and
// its fifth control (the button that asks first) at the same block and
// action ids, now with another value, label and question.
func redrawnHome(t *testing.T) []byte {
	t.Helper()
	var v map[string]any
	if err := json.Unmarshal(colonyHomeView(t), &v); err != nil {
		t.Fatal(err)
	}
	b := v["blocks"].([]any)[9].(map[string]any)
	e := b["elements"].([]any)[0].(map[string]any)
	e["value"] = "EVERY-ONE"
	e["text"].(map[string]any)["text"] = "Do all 40"
	q := e["confirm"].(map[string]any)
	q["title"].(map[string]any)["text"] = "Do 40 of them?"
	q["text"].(map[string]any)["text"] = "Each one is sent at once."
	raw, _ := json.Marshal(v)
	return raw
}

// A press on the Home carries what the page drew of the control, and slk
// presses only the control as drawn: after the app redrew the button
// under the page's question, a confirmed press sends nothing, as the
// terminal's Enter sends nothing once the redraw closed its question.
// A press with no question after a relabel is refused the same way.
func TestPageAppHomePress_CarriesWhatThePageDrew(t *testing.T) {
	term, termSvc, _ := appHomeApp(t)
	selectColony(term)
	for range 4 {
		homeKey(term, "j")
	}
	homeKey(term, "enter")
	sendAll(term, AppViewMsg{TeamID: "T1", Updated: true, View: redrawnHome(t)})
	homeKey(term, "enter")
	if len(termSvc.clicks) != 0 {
		t.Fatalf("the terminal pressed after the redraw: %d clicks", len(termSvc.clicks))
	}

	page, svc, pageURL := homePageApp(t)
	view, asked := homeStop(t, page, 4)
	if !strings.Contains(fetchPart(t, pageURL, "view-apphome"), `data-drawn="`+asked.Drawn+`"`) {
		t.Fatalf("the page was not given the control's fingerprint %q", asked.Drawn)
	}
	sendAll(page, AppViewMsg{TeamID: "T1", Updated: true, View: redrawnHome(t)})
	if _, now := homeStop(t, page, 4); now.BlockID != asked.BlockID || now.ActionID != asked.ActionID || now.Drawn == asked.Drawn {
		t.Fatalf("the redraw kept the ids %s/%s -> %s/%s, fingerprint %s -> %s", asked.BlockID, asked.ActionID, now.BlockID, now.ActionID, asked.Drawn, now.Drawn)
	}
	runAll(page, pageHTTPAct(t, page, pageURL, homePress("p1", view, asked, "", true)))
	if len(svc.clicks) != 0 {
		t.Errorf("a confirmed press after the redraw sent %s", svc.clicks[0].Action)
	}
	if o := pageOutcomeOf(t, pageURL, "p1"); !strings.HasPrefix(o, "refused The app changed that button") {
		t.Errorf("outcome %q", o)
	}

	// The button the redraw relabelled, with no question.
	page, svc, pageURL = homePageApp(t)
	view, start := homeStop(t, page, 2)
	relabelled := strings.Replace(string(colonyHomeView(t)), `"Start review"`, `"Close every one"`, 1)
	sendAll(page, AppViewMsg{TeamID: "T1", Updated: true, View: []byte(relabelled)})
	runAll(page, pageHTTPAct(t, page, pageURL, homePress("p2", view, start, "", false)))
	if len(svc.clicks) != 0 || !strings.HasPrefix(pageOutcomeOf(t, pageURL, "p2"), "refused The app changed that button") {
		t.Errorf("a press of the relabelled button: %d clicks, outcome %q", len(svc.clicks), pageOutcomeOf(t, pageURL, "p2"))
	}
	// The control as now drawn presses.
	_, start = homeStop(t, page, 2)
	runAll(page, pageHTTPAct(t, page, pageURL, homePress("p3", view, start, "", false)))
	if len(svc.clicks) != 1 || !strings.Contains(string(svc.clicks[0].Action), "Close every one") {
		t.Errorf("a press of the button as drawn now: %d clicks, outcome %q", len(svc.clicks), pageOutcomeOf(t, pageURL, "p3"))
	}
}

// open-direct-message names each person by slk's name for them. slk's
// name for a person it does not know is the id itself, so a request
// naming an id by itself must still be refused: slk opens a conversation
// only with people it knows, as its picker and /msg reach only them.
func TestPageOpenDirectMessage_RefusesAPersonSlkDoesNotKnow(t *testing.T) {
	for _, c := range []struct {
		name         string
		users, names []string
	}{
		{"one person", []string{"U0NOTSHOWN"}, []string{"U0NOTSHOWN"}},
		{"a group with one", []string{"U1", "W0OTHERORG"}, []string{"Nadia", "W0OTHERORG"}},
	} {
		app, f, pageURL := peoplePage(t)
		settleMoves(app, pageHTTPAct(t, app, pageURL, openDMAct("o1", c.users, c.names)))
		if len(f.opened) != 0 || app.activeChannelID != "C1" {
			t.Errorf("%s: conversations.open %v; slk shows %s", c.name, f.opened, app.activeChannelID)
		}
		if o := pageOutcomeOf(t, pageURL, "o1"); o != "refused slk does not know that person, so nothing was opened." {
			t.Errorf("%s: outcome %q", c.name, o)
		}
	}
}

// startWriting is the terminal starting a message in C1's box.
func startWriting(a *App) {
	a.focusedPanel = PanelMessages
	a.SetMode(ModeInsert)
	a.compose.Focus()
	a.compose.SetValue("half a thought")
}

// stepOnce hands msgs to the App, as the program loop does, and returns
// what they answered, not yet handed back.
func stepOnce(app *App, msgs []tea.Msg) []tea.Msg {
	var out []tea.Msg
	for _, m := range msgs {
		if _, ok := pageCausedInner(m).(threadPageReaderMsg); ok {
			continue
		}
		_, cmd := app.Update(m)
		for _, next := range drainSkippingTimers(cmd) {
			if _, ok := pageCausedInner(next).(threadPageReaderMsg); !ok {
				out = append(out, next)
			}
		}
	}
	return out
}

// A switch of conversation the page asked for, whose switch lands a step
// or more after the action, checks the busy rule again when it lands: the
// terminal started writing meanwhile, so slk stays where it is, keeps the
// writing, and says why where the page shows it.
func TestPageSwitchLandingChecksTheBusyRuleAgain(t *testing.T) {
	t.Run("a bookmark (pins-open)", func(t *testing.T) {
		a, _, _, pageURL := pinsPageApp(t)
		pinsPageAct(t, a, pinsList("p1"))
		msgs := pageHTTPAct(t, a, pageURL, pinsOpen("p2", gui.ListBookmarks, 2, "https://acme.slack.com/archives/C2", ""))
		if a.activeChannelID != "C1" || len(msgs) == 0 {
			t.Fatalf("the switch landed in the action's own step (active %s), or never comes (%d messages)", a.activeChannelID, len(msgs))
		}
		startWriting(a)
		settleAll(a, msgs)
		switchRefused(t, a, pageURL, "p2", "#")
	})
	t.Run("a link (open-link)", func(t *testing.T) {
		a, _, _, pageURL := pinsPageApp(t)
		msgs := pageHTTPAct(t, a, pageURL, gui.Action{Type: gui.ActionOpenLink, ID: "l1", Target: gui.Target{TeamID: "T1", ChannelID: "C1"},
			Args: &gui.OpenLink{URL: "https://acme.slack.com/archives/C2/p1700000000000100"}})
		startWriting(a)
		settleAll(a, msgs)
		switchRefused(t, a, pageURL, "l1", "#")
		if a.pendingLinkNav != nil || a.threadPage.linkNav != nil {
			t.Errorf("the link's navigation still waits: %+v", a.pendingLinkNav)
		}
	})
	t.Run("a direct message (open-direct-message)", func(t *testing.T) {
		a, f, pageURL := peoplePage(t)
		msgs := pageHTTPAct(t, a, pageURL, openDMAct("o1", []string{"U1"}, []string{"Nadia"}))
		msgs = stepOnce(a, msgs) // Slack opened it: slk adds it and asks to switch
		if len(f.opened) != 1 || a.activeChannelID != "C1" {
			t.Fatalf("opened %v, active %s", f.opened, a.activeChannelID)
		}
		startWriting(a)
		settleAll(a, msgs)
		if a.activeChannelID != "C1" || a.mode != ModeInsert || a.compose.Value() != "half a thought" {
			t.Errorf("slk switched to %s while the terminal wrote (mode %v, box %q)", a.activeChannelID, a.mode, a.compose.Value())
		}
		if o := pageOutcomeOf(t, pageURL, "o1"); !strings.HasPrefix(o, "done slk did not switch to ") || !strings.Contains(o, "slk is writing a message in the terminal.") {
			t.Errorf("outcome %q", o)
		}
	})
}

// switchRefused checks slk stayed in C1 with the terminal's writing, and
// told the page why: the action id, which waited for its switch to land
// (landsLater), failed with slk's reason.
func switchRefused(t *testing.T, a *App, pageURL, id, glyph string) {
	t.Helper()
	if a.activeChannelID != "C1" || a.mode != ModeInsert || a.compose.Value() != "half a thought" {
		t.Errorf("slk switched to %s while the terminal wrote (mode %v, box %q)", a.activeChannelID, a.mode, a.compose.Value())
	}
	if o := pageOutcomeOf(t, pageURL, id); !strings.HasPrefix(o, "failed slk did not switch to "+glyph) || !strings.Contains(o, "slk is writing a message in the terminal.") {
		t.Errorf("the page was not told: outcome %q, slk's toast %q", o, a.statusbar.Toast())
	}
}

// A change to Slack identical to one slk still waits on is refused, so a
// held Enter or a request sent twice makes it once. Once Slack answered,
// the same change may be made again.
func TestPageChangeIdenticalToAPendingOneIsRefused(t *testing.T) {
	t.Run("presence and status", func(t *testing.T) {
		app, pageURL, calls := presencePageApp(t)
		pageHTTPAct(t, app, pageURL, choose("a1", "T1", "away", "Away", 0))
		pageHTTPAct(t, app, pageURL, choose("a2", "T1", "away", "Away", 0))
		pageHTTPAct(t, app, pageURL, setStatus("s1", "Riding", "bike", presencemenu.ClearToday))
		pageHTTPAct(t, app, pageURL, setStatus("s2", "Riding", "bike", presencemenu.ClearToday))
		if len(calls.set) != 1 || len(calls.custom) != 1 {
			t.Errorf("Slack was called %d times for presence and %d for status, want once each", len(calls.set), len(calls.custom))
		}
		for _, id := range []string{"a2", "s2"} {
			if o := pageOutcomeOf(t, pageURL, id); o != "refused "+sameChangeWaits {
				t.Errorf("%s: outcome %q", id, o)
			}
		}
		// Another status is another change.
		pageHTTPAct(t, app, pageURL, setStatus("s3", "Riding", "bike", presencemenu.DontClear))
		app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: ":bike:", Text: "Riding"})
		pageHTTPAct(t, app, pageURL, setStatus("s4", "Riding", "bike", presencemenu.ClearToday))
		if len(calls.custom) != 3 || pageOutcomeOf(t, pageURL, "s4") != "pending " {
			t.Errorf("after Slack's echo: %d status calls, outcome %q", len(calls.custom), pageOutcomeOf(t, pageURL, "s4"))
		}
	})
	t.Run("a press on an app's Home", func(t *testing.T) {
		page, svc, pageURL := homePageApp(t)
		view, start := homeStop(t, page, 2)
		first := pageHTTPAct(t, page, pageURL, homePress("p1", view, start, "", false))
		runAll(page, pageHTTPAct(t, page, pageURL, homePress("p2", view, start, "", false)))
		if o := pageOutcomeOf(t, pageURL, "p2"); o != "refused "+sameChangeWaits {
			t.Errorf("a second press while the first waits: outcome %q", o)
		}
		runAll(page, first)
		runAll(page, pageHTTPAct(t, page, pageURL, homePress("p3", view, start, "", false)))
		if len(svc.clicks) != 2 {
			t.Errorf("%d clicks, want the first press and the one after Slack answered it", len(svc.clicks))
		}
	})
}

// Slack's failure toast does not say which status change failed. slk
// lays it at a change only once it can tell: here the away echo comes,
// so the status was the change that failed.
func TestPageStatusFailureIsLaidAtTheChangeThatFailed(t *testing.T) {
	app, pageURL, _ := presencePageApp(t)
	away := pageHTTPAct(t, app, pageURL, choose("a1", "T1", "away", "Away", 0))
	status := pageHTTPAct(t, app, pageURL, setStatus("s1", "Riding", "bike", presencemenu.ClearToday))
	app.Update(ToastMsg{Text: "Status change failed: too_long"})
	if a, s := pageOutcomeOf(t, pageURL, "a1"), pageOutcomeOf(t, pageURL, "s1"); a != "pending " || s != "pending " {
		t.Errorf("before slk can tell which failed: away %q, status %q", a, s)
	}
	app.Update(StatusChangeMsg{TeamID: "T1", Presence: "away"})
	update(app, away)
	update(app, status)
	if a, s := pageOutcomeOf(t, pageURL, "a1"), pageOutcomeOf(t, pageURL, "s1"); a != "done " || s != "failed Slack did not change your status (too_long)." {
		t.Errorf("away %q, status %q", a, s)
	}
}

// The page's ":" line names an unknown command in its refusal as typed,
// but at most 32 characters of it, and a control character as its
// escape, so a line of any length or bytes shows as one short line.
func TestPageCommandLineShowsAnUnknownNameSafely(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	for i, c := range []struct{ line, want string }{
		{"ver\x00sion", `refused Unknown command: ver\x00sion.`},
		{"bell\a\x1b[2J", `refused Unknown command: bell\a\x1b[2J.`},
		{strings.Repeat("x", 4000), "refused Unknown command: " + strings.Repeat("x", 32) + "…."},
		{"frob now", "refused Unknown command: frob."},
	} {
		id := fmt.Sprintf("c%d", i)
		update(app, pageHTTPAct(t, app, pageURL, gui.Action{Type: gui.ActionCommandLine, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.CommandLine{Line: c.line}}))
		if o := pageOutcomeOf(t, pageURL, id); o != c.want {
			t.Errorf("%.20q: outcome %.80q", c.line, o)
		}
	}
}

// A hide that slk could not save says why in the page's words: the
// cause, not the os error's path of slk's config file.
func TestPageHideAuthorFailureNamesNoPath(t *testing.T) {
	app, f, pageURL := headerApp(t)
	f.hidden.err = errors.New("open /home/kiosk/.config/slk/config.toml: permission denied")
	update(app, pageHTTPAct(t, app, pageURL, onThread(gui.ActionHideAuthor, "h1", "3.0", &gui.HideAuthor{})))
	if o := pageOutcomeOf(t, pageURL, "h1"); o != "failed slk could not hide Pilot (permission denied)." {
		t.Errorf("outcome %q", o)
	}
	if part := fetchPart(t, pageURL, "outcomes"); strings.Contains(part, "config.toml") {
		t.Errorf("the outcomes part names slk's config file: %s", part)
	}
}

// What slk tells the page in an outcome or a toast names no path of the
// machine and no Slack token, whatever error it passes on.
func TestPageSaysNoPathOrToken(t *testing.T) {
	keepToasts(t)
	app, _, pageURL := pageApp(t, nil)
	p := &app.threadPage
	p.outcomes = append(p.outcomes, pageOutcome{Outcome: gui.Outcome{ID: "z1", State: gui.Failed,
		Reason: "Slack did not take the files (open /Users/kiosk/Downloads/a.png: permission denied, with xoxc-1234-5678-abcd)."}})
	p.outcomesGen++
	p.toasts.cause = &pageCause{id: "z2", kind: gui.ActionCommandLine, own: true, at: time.Now()}
	app.Update(ToastMsg{Text: "Wrote ~/notes/slk/thread.md"})
	if o := pageOutcomeOf(t, pageURL, "z1"); o != "failed Slack did not take the files (open (a file on this machine): permission denied, with (a Slack token))." {
		t.Errorf("outcome %q", o)
	}
	if got := pageToastsOf(t, pageURL); !slices.Equal(got, []string{"Wrote (a file on this machine)."}) {
		t.Errorf("toasts %q", got)
	}
	for in, want := range map[string]string{
		"https://slack.com/api/chat.postMessage failed": "https://slack.com/api/chat.postMessage failed",
		"Type /msg or /dm":                     "Type /msg or /dm",
		"C:/x/y and /a/b, then xapp-1-A0-9-f.": "C:(a file on this machine) and (a file on this machine), then (a Slack token).",
	} {
		if got := pageSafeText(in); got != want {
			t.Errorf("%q: %q, want %q", in, got, want)
		}
	}
}

// A form whose token was made seconds after the page's press is not the
// press's answer: slk makes the press's token as it sends the press, so
// that form was opened by something else, such as the Slack app,
// and stays the terminal's, which says it cannot show it. One whose
// token was made as the press was sent opens on the page.
func TestPageFormClaimsOnlyATokenMadeWithItsAsk(t *testing.T) {
	for _, c := range []struct {
		name   string
		madeMS int64
		claims bool
	}{
		{"made as the press went", 1700000000150, true},
		{"made 1.5 s after it", 1700000001500, true},
		{"made 5 s after it", 1700000005000, false},
	} {
		app, _, pageURL := formPageApp(t)
		app.notePageFormAsk("p0", "T1", "C1", "1700000000.000100")
		app.SetNowFunc(func() time.Time { return time.UnixMilli(1700000006000) })
		toasts := runAll(app, []tea.Msg{capturedViewOpened(t, fmt.Sprintf("web-%d", c.madeMS))})
		if claimed := fetchPart(t, pageURL, "form") != ""; claimed != c.claims || claimed == (len(toasts) == 1) {
			t.Errorf("%s: the page took it %v, the terminal said %q", c.name, claimed, toasts)
		}
	}
}

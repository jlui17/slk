package ui

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// lookApp is an App in team T1 showing #general (C1) with thread C1/1.0
// open beside it, wide enough that slk's layout draws both, the page
// reading, slk's terminal without focus, and fake mark services that
// record each mark as "ch:<channel>/<ts>" or "th:<channel>/<thread>/<ts>".
// The page's clock is *now, which a test moves.
func lookApp(t *testing.T) (app *App, calls *[]string, now *time.Time) {
	t.Helper()
	app, calls, now, _ = lookAppLeaving(t)
	return app, calls, now
}

// lookAppLeaving is lookApp with the page's event stream in the test's
// hands: leave closes it, as a page that goes away does, and returns once
// slk's store has no reader.
func lookAppLeaving(t *testing.T) (app *App, calls *[]string, now *time.Time, leave func()) {
	t.Helper()
	app = newTestApp(t, withSize(200, 40), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(channelMessages()...))
	pane := installThreadPagePane(t, app)
	showChannel(app, "general", "Receipts and refunds", "channel")
	app.threadPanel.SetThread(channelMessages()[0], []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "looking"}}, "C1", "1.0")
	app.threadVisible = true
	pressKey(t, app, keyPress('W'))
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, pane.opens[0].url+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cancel()
		resp.Body.Close()
	})
	app.Update(threadPageNoopMsg{})
	leave = func() {
		cancel()
		resp.Body.Close()
		for deadline := time.Now().Add(5 * time.Second); app.threadPage.store.Reading(); time.Sleep(time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("the store still has a reader after the page left")
			}
		}
	}
	calls = wireMarkCapture(t, app)
	clock := time.Unix(1_700_000_000, 0)
	now = &clock
	app.threadPage.looks.now = func() time.Time { return *now }
	app.Update(tea.BlurMsg{}) // the keyboard is in the browser's pane
	if c, th := app.contentPanesDrawn(); !c || !th {
		t.Fatalf("slk's layout draws channel %v, thread %v; the tests need both", c, th)
	}
	return app, calls, now, leave
}

// look is page's report that someone is looking at seen ("C1/", "C1/1.0").
func look(page string, seen ...string) gui.Action {
	return gui.Action{Type: gui.ActionLook, ID: "look-" + page, Target: gui.Target{TeamID: "T1"}, Args: &gui.Look{Page: page, Seen: seen}}
}

// report hands the page's report to slk as its listener does, and runs
// what it starts (a flush tick) to the end.
func report(t *testing.T, app *App, act gui.Action) {
	t.Helper()
	feed(t, app, app.reducePageAction(act), 0)
}

// arriveSeen is a message from someone else arriving in C1, or in thread
// C1/1.0 when thread is set, run to the end with every tick it arms.
func arriveSeen(t *testing.T, app *App, ts string, thread bool) {
	t.Helper()
	m := messages.MessageItem{TS: ts, UserID: "U2", UserName: "Nadia", Text: "one more"}
	if thread {
		m.ThreadTS = "1.0"
	}
	_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: m})
	feed(t, app, cmd, 0)
}

func wantMarks(t *testing.T, calls *[]string, want ...string) {
	t.Helper()
	if len(*calls) != len(want) {
		t.Fatalf("marks %v, want %v", *calls, want)
	}
	for i := range want {
		if (*calls)[i] != want[i] {
			t.Fatalf("marks %v, want %v", *calls, want)
		}
	}
}

// A message arriving in the conversation a page shows at its newest
// message, while someone is looking at the page and slk's terminal has
// no focus, is marked read by slk's rule: one mark after the debounce.
func TestPageLook_MarksAnArrivalReadWhileTheTerminalHasNoFocus(t *testing.T) {
	app, calls, _ := lookApp(t)
	report(t, app, look("p1", "C1/"))
	arriveSeen(t, app, "5.0", false)
	wantMarks(t, calls, "ch:C1/5.0")
}

// The same arrival with no page looking waits for the terminal's focus,
// as before the page existed; the focus then sends it.
func TestPageLook_NoLookWaitsForFocus(t *testing.T) {
	for _, tc := range []struct {
		name string
		look gui.Action
	}{
		{"no report", gui.Action{}},
		{"nobody looking", look("p1")},
		{"the channel not at its newest", look("p1", "C1/1.0")},
		{"another conversation", look("p1", "C2/")},
		{"another workspace", gui.Action{Type: gui.ActionLook, ID: "x", Target: gui.Target{TeamID: "T2"}, Args: &gui.Look{Page: "p1", Seen: []string{"C1/"}}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			app, calls, _ := lookApp(t)
			if tc.look.Type != "" {
				report(t, app, tc.look)
			}
			arriveSeen(t, app, "5.0", false)
			wantMarks(t, calls)
			if app.pendingChannelMark.ts != "5.0" {
				t.Fatalf("pendingChannelMark = %+v, want the arrival staged", app.pendingChannelMark)
			}
			_, cmd := app.Update(tea.FocusMsg{})
			feed(t, app, cmd, 0)
			wantMarks(t, calls, "ch:C1/5.0")
		})
	}
}

// A page's look counts only while slk's herdr tab is viewed: the page's
// pane sits in that tab, so a hidden tab hides it whatever the browser
// reports.
func TestPageLook_CountsOnlyWhileSlksTabIsViewed(t *testing.T) {
	app, calls, _ := lookApp(t)
	app.Update(HerdrTabViewMsg{Viewed: false})
	report(t, app, look("p1", "C1/"))
	var reports int
	app.setStatusReporterForTest(func(int, int, int, string, string) { reports++ })
	arriveSeen(t, app, "5.0", false)
	wantMarks(t, calls)
	if reports == 0 {
		t.Error("the arrival in a hidden tab did not re-read read state, so its dot never shows")
	}
	_, cmd := app.Update(HerdrTabViewMsg{Viewed: true})
	feed(t, app, cmd, 0)
	wantMarks(t, calls, "ch:C1/5.0")
}

// A look the page does not renew stops counting after pageLookLasts: a
// page that died marks nothing. The next report catches up on what
// waited, as the terminal's focus does.
func TestPageLook_EndsWhenTheHeartbeatStops(t *testing.T) {
	app, calls, now := lookApp(t)
	report(t, app, look("p1", "C1/"))
	*now = now.Add(pageLookLasts - time.Second)
	arriveSeen(t, app, "5.0", false)
	wantMarks(t, calls, "ch:C1/5.0")

	*now = now.Add(pageLookLasts)
	arriveSeen(t, app, "6.0", false)
	wantMarks(t, calls, "ch:C1/5.0")
	if len(app.threadPage.looks.byPage) != 0 {
		t.Errorf("a look past its time is still kept: %v", app.threadPage.looks.byPage)
	}

	report(t, app, look("p1", "C1/"))
	wantMarks(t, calls, "ch:C1/5.0", "ch:C1/6.0")
}

// A look that ends inside the debounce keeps the mark staged, and the
// conversation's unread dot shows, which the arrival did not draw.
func TestPageLook_EndingBeforeTheTickKeepsTheMarkStaged(t *testing.T) {
	app, calls, _ := lookApp(t)
	report(t, app, look("p1", "C1/"))
	var reports int
	app.setStatusReporterForTest(func(int, int, int, string, string) { reports++ })
	_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
	if reports != 0 {
		t.Errorf("a looked-at arrival re-read read state %d times: the dot would flash", reports)
	}
	report(t, app, look("p1"))
	feed(t, app, cmd, 0)
	wantMarks(t, calls)
	if app.pendingChannelMark.ts != "5.0" {
		t.Fatalf("pendingChannelMark = %+v, want it kept", app.pendingChannelMark)
	}
	if reports == 0 {
		t.Error("the kept mark did not re-read read state, so the dot never shows")
	}
}

// Two pages report apart: either one looked at counts, and the look ends
// only when neither is.
func TestPageLook_TwoPages(t *testing.T) {
	app, calls, _ := lookApp(t)
	report(t, app, look("p1", "C1/"))
	report(t, app, look("p2"))
	arriveSeen(t, app, "5.0", false)
	wantMarks(t, calls, "ch:C1/5.0")

	report(t, app, look("p1"))
	report(t, app, look("p2", "C1/"))
	arriveSeen(t, app, "6.0", false)
	wantMarks(t, calls, "ch:C1/5.0", "ch:C1/6.0")

	report(t, app, look("p2"))
	arriveSeen(t, app, "7.0", false)
	wantMarks(t, calls, "ch:C1/5.0", "ch:C1/6.0")
}

// A page looking at the open thread at its newest reply marks a reply
// that arrives there; the conversation, not at its newest on the page,
// keeps its arrival staged.
func TestPageLook_AThread(t *testing.T) {
	app, calls, _ := lookApp(t)
	report(t, app, look("p1", "C1/1.0"))
	arriveSeen(t, app, "5.0", true)
	wantMarks(t, calls, "th:C1/1.0/5.0")

	arriveSeen(t, app, "6.0", false)
	wantMarks(t, calls, "th:C1/1.0/5.0")
	if app.pendingChannelMark.ts != "6.0" {
		t.Fatalf("pendingChannelMark = %+v, want the channel's arrival staged", app.pendingChannelMark)
	}

	report(t, app, look("p1", "C1/", "C1/1.0"))
	wantMarks(t, calls, "th:C1/1.0/5.0", "ch:C1/6.0")
}

// A thread fetched while the terminal has no focus (opened from the page)
// is marked read once the page shows it to someone.
func TestPageLook_AThreadOpenedFromThePage(t *testing.T) {
	app, calls, _ := lookApp(t)
	report(t, app, look("p1", "C1/1.0"))
	cmd := app.markFetchedThreadRead("C1", "1.0", []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserID: "U2"}})
	feed(t, app, cmd, 0)
	wantMarks(t, calls, "th:C1/1.0/2.0")
}

// A crafted report can mark only what slk staged for the conversation
// and thread it shows: a message in another conversation stays unread.
func TestPageLook_MarksNothingSlkDidNotStage(t *testing.T) {
	app, calls, _ := lookApp(t)
	report(t, app, look("p1", "C2/", "C1/"))
	_, cmd := app.Update(NewMessageMsg{ChannelID: "C2", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
	feed(t, app, cmd, 0)
	wantMarks(t, calls)
}

// A page that leaves (its pane closed) takes its look with it at once:
// with no page reading, a report left behind counts for nothing.
func TestPageLook_EndsWhenThePageLeaves(t *testing.T) {
	app, calls, _, leave := lookAppLeaving(t)
	report(t, app, look("p1", "C1/"))
	leave()
	arriveSeen(t, app, "5.0", false)
	wantMarks(t, calls)
}

// slk keeps a few pages' reports at most.
func TestPageLook_KeepsAFewPages(t *testing.T) {
	app, _, _ := lookApp(t)
	for i := range pageLooksKept + 3 {
		report(t, app, look(string(rune('a'+i)), "C1/"))
	}
	if n := len(app.threadPage.looks.byPage); n != pageLooksKept {
		t.Errorf("kept %d pages' reports, want %d", n, pageLooksKept)
	}
}

// A report keeps no outcome and no id, so reports never push an action's
// outcome out of the 16 kept.
func TestPageLook_KeepsNoOutcome(t *testing.T) {
	app, _, _ := lookApp(t)
	for range 40 {
		report(t, app, look("p1", "C1/"))
	}
	if n := len(app.threadPage.outcomes); n != 0 {
		t.Errorf("reports left %d outcomes", n)
	}
}

// The channel list follows the page's reading: an arrival in the
// conversation the page shows to someone draws no unread dot on it,
// and the mark that goes out leaves the conversation read. With nobody
// looking, the dot shows as before.
func TestPageLook_TheListFollows(t *testing.T) {
	for _, looking := range []bool{true, false} {
		t.Run(map[bool]string{true: "looked at", false: "nobody looking"}[looking], func(t *testing.T) {
			reads := &listReads{state: map[string]core.ReadState{}}
			app, _ := listApp(t, reads, listItems...)
			app.markFlushDebounce = time.Millisecond
			marks := 0
			setChannelFuncsForTest(app, core.ChannelServiceFuncs{
				MarkRead: func(ch ids.ChannelID, _ ids.MessageTS) core.Msg {
					marks++
					delete(reads.state, string(ch))
					return ChannelMarkedReadMsg{ChannelID: string(ch)}
				},
			})
			app.Update(tea.BlurMsg{})
			if looking {
				report(t, app, look("p1", "C1/"))
			}
			_, before := pageListHTML(t, app)
			reads.state["C1"] = core.ReadState{HasUnread: true} // what the socket's handler writes first
			_, cmd := app.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
			html, after := pageListHTML(t, app)
			if looking && after != before {
				t.Errorf("the list was drawn again on a looked-at arrival, so the dot flashes:\n%s", html)
			}
			if !looking && !c1Unread(html) {
				t.Errorf("with nobody looking the list does not show the conversation unread:\n%s", html)
			}
			feed(t, app, cmd, 0)
			html, _ = pageListHTML(t, app)
			if looking && (marks != 1 || c1Unread(html)) {
				t.Errorf("marks %d; the list after the mark:\n%s", marks, html)
			}
			if !looking && (marks != 0 || !c1Unread(html)) {
				t.Errorf("marks %d with nobody looking; the list:\n%s", marks, html)
			}
		})
	}
}

// c1Unread is whether the list draws conversation C1 unread.
func c1Unread(list string) bool {
	return strings.Contains(list, `class="lrow unread" tabindex="-1" data-id="C1"`)
}

// The "New" line stays where it was when the page's reading marks the
// conversation read, as the terminal's does when its focus does.
func TestPageLook_TheNewLineFollowsAsInTheTerminal(t *testing.T) {
	app, calls, _ := lookApp(t)
	app.messagepane.SetLastReadTS("1.0")
	app.Update(threadPageNoopMsg{})
	newLineBefore := func(ts string) bool {
		html, _, _ := app.threadPage.store.Part("channel")
		return strings.Contains(html, `<div class="newline" id="c-new">New</div><article class="msg" id="c-`+ts+`">`)
	}
	if !newLineBefore("2.0") {
		html, _, _ := app.threadPage.store.Part("channel")
		t.Fatalf("no New line before 2.0:\n%s", html)
	}
	report(t, app, look("p1", "C1/"))
	arriveSeen(t, app, "5.0", false)
	wantMarks(t, calls, "ch:C1/5.0")
	if !newLineBefore("2.0") || app.messagepane.LastReadTS() != "1.0" {
		t.Errorf("the New line moved when the page's reading marked the conversation read (slk's line at %q)", app.messagepane.LastReadTS())
	}
}

// BenchmarkPageLookReport is the update loop's cost of one report from
// the page, as a heartbeat brings it: the same page seeing the same
// places, nothing staged to flush.
func BenchmarkPageLookReport(b *testing.B) {
	app := newTestApp(b, withSize(200, 40), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(channelMessages()...))
	calls := installThreadPagePane(b, app)
	showChannel(app, "general", "", "channel")
	_, cmd := app.Update(keyPress('W'))
	for _, m := range drainCmds(cmd) {
		app.Update(m)
	}
	readThreadPage(b, app, calls.opens[0].url)
	msg := threadPageActionMsg{act: look("p1", "C1/")}
	b.ResetTimer()
	for b.Loop() {
		app.Update(msg)
	}
}

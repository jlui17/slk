package ui

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/presencemenu"
)

// presenceCalls is what a fake presence service was asked.
type presenceCalls struct {
	set     []presenceSetCall
	custom  []customStatusCall
	fetched int
}

type presenceSetCall struct {
	action  core.PresenceAction
	minutes int
}

// withPresenceService gives app a presence service that records every
// call and answers RecentStatuses with testRecent, as user U1 of T1 who
// is active, and slk holding testRecent already (an earlier Ctrl+S).
func withPresenceService(t testing.TB, app *App) *presenceCalls {
	t.Helper()
	calls := &presenceCalls{}
	app.SetCurrentUserID("U1")
	app.SetPresenceService(core.NewPresenceService(
		func(action core.PresenceAction, minutes int) {
			calls.set = append(calls.set, presenceSetCall{action, minutes})
		},
		nil,
		func(text, emoji string, expiration int64) {
			calls.custom = append(calls.custom, customStatusCall{text, emoji, expiration})
		},
		func(string) ([]core.RecentStatus, error) {
			calls.fetched++
			return testRecent, nil
		},
	))
	app.Update(StatusChangeMsg{TeamID: "T1", Presence: "active"})
	app.recentStatuses = map[string][]core.RecentStatus{"T1": testRecent}
	wait := pagePresenceWait
	pagePresenceWait = time.Millisecond
	t.Cleanup(func() { pagePresenceWait = wait })
	return calls
}

// presencePageApp is pageApp's App and page with withPresenceService.
func presencePageApp(t *testing.T) (*App, string, *presenceCalls) {
	t.Helper()
	app, _, pageURL := pageApp(t, nil)
	calls := withPresenceService(t, app)
	app.Update(nil)
	return app, pageURL, calls
}

func choose(id, team, kind, label string, minutes int) gui.Action {
	return gui.Action{Type: gui.ActionPresence, ID: id, Target: gui.Target{TeamID: team}, Args: &gui.PresenceChoice{Kind: kind, Label: label, Minutes: minutes}}
}

func setStatus(id, text, emoji string, clear presencemenu.ClearAfter) gui.Action {
	return gui.Action{Type: gui.ActionSetStatus, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.StatusForm{Text: text, Emoji: emoji, Clear: int(clear)}}
}

// presenceOf is slk's presence and do not disturb, its end to the
// minute.
func presenceOf(app *App) string {
	pres, dnd, end, _ := app.presence.Status("T1")
	return fmt.Sprintf("presence %q dnd %t end %s", pres, dnd, end.Round(time.Minute).Format(time.TimeOnly))
}

// presenceState is presenceOf with the terminal's mode, focus and typed
// text.
func presenceState(app *App) string {
	return fmt.Sprintf("%s | %+v", presenceOf(app), terminalOf(app))
}

// sameCalls compares two fakes' calls, an expiry or a snooze to within a
// few seconds' or a minute's drift between the two runs.
func sameCalls(a, b *presenceCalls) bool {
	if len(a.set) != len(b.set) || len(a.custom) != len(b.custom) {
		return false
	}
	for i := range a.set {
		if a.set[i].action != b.set[i].action || abs(a.set[i].minutes-b.set[i].minutes) > 1 {
			return false
		}
	}
	for i := range a.custom {
		x, y := a.custom[i], b.custom[i]
		if x.text != y.text || x.emoji != y.emoji || abs(int(x.expiration-y.expiration)) > 2 {
			return false
		}
	}
	return true
}

func abs(n int) int { return max(n, -n) }

// Every row of the status menu does from the page what Enter on it does
// in slk's Ctrl+S menu: the same call reaches the presence service, and
// slk's presence and do not disturb end the same. Two states between
// them show every row: active with a status set, and away in do not
// disturb with none.
func TestPagePresenceMatchesTheCtrlSMenu(t *testing.T) {
	type state struct {
		name  string
		setup func(app *App)
	}
	// One time for both halves, read once: each slk ends a snooze at its
	// own clock plus the minutes, and presenceOf rounds the end to the
	// minute, so the key's slk and the page's reading the wall clock
	// either side of a half minute ended a minute apart.
	at := time.Now().Truncate(time.Minute)
	termAt, pageAt := at, at
	clock := func(app *App, at time.Time) { app.presence.SetNowFunc(func() time.Time { return at }) }
	states := []state{
		{"active with a status", func(app *App) {
			app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: ":coffee:", Text: "On a break"})
		}},
		{"away in do not disturb", func(app *App) {
			app.Update(StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: at.Add(time.Hour)})
		}},
	}
	seen := map[string]bool{}
	for _, st := range states {
		probe := newTestApp(t, withActiveTeam("T1"))
		withPresenceService(t, probe)
		clock(probe, at)
		st.setup(probe)
		for i, row := range probe.pagePresenceRows(at) {
			if row.Kind == "set-status" {
				continue // the form: TestPageSetStatusMatchesTheStatusDialog
			}
			seen[row.Kind] = true
			t.Run(st.name+"/"+row.Label, func(t *testing.T) {
				term := newTestApp(t, withActiveTeam("T1"))
				termCalls := withPresenceService(t, term)
				clock(term, termAt)
				st.setup(term)
				pressKey(t, term, keyMod('s', tea.ModCtrl))
				for range i {
					pressKey(t, term, keyCode(tea.KeyDown))
				}
				pressKey(t, term, keyCode(tea.KeyEnter))
				if row.Kind == "snooze-custom" {
					typeAppKeys(t, term, "45")
					pressKey(t, term, keyCode(tea.KeyEnter))
				}

				page, pageURL, pageCalls := presencePageApp(t)
				clock(page, pageAt)
				st.setup(page)
				before := terminalOf(page)
				msgs := pageAct(t, page, choose("p1", "T1", row.Kind, row.Label, 45))
				if o := pageOutcomeOf(t, pageURL, "p1"); o != "pending " {
					t.Errorf("before Slack answers: outcome %q", o)
				}
				if !sameCalls(termCalls, pageCalls) || len(pageCalls.set)+len(pageCalls.custom) != 1 {
					t.Errorf("the key called %+v, the page %+v", termCalls, pageCalls)
				}
				if presenceOf(term) != presenceOf(page) {
					t.Errorf("the key left %s\nthe page left %s", presenceOf(term), presenceOf(page))
				}
				if after := terminalOf(page); after != before {
					t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
				}
				update(page, msgs) // the wait passes with no word from Slack
				if o := pageOutcomeOf(t, pageURL, "p1"); o != "failed "+presenceUnconfirmed {
					t.Errorf("after the wait with no echo: outcome %q", o)
				}
			})
		}
	}
	for _, kind := range []string{"active", "away", "wfh", "vacation", "recent", "snooze", "snooze-custom", "clear-status", "end-dnd"} {
		if !seen[kind] {
			t.Errorf("no state showed a %s row", kind)
		}
	}
}

// The form's Save is the status dialog's Enter: the same text, emoji and
// expiry reach SetCustomStatus, and the emoji goes into the history.
func TestPageSetStatusMatchesTheStatusDialog(t *testing.T) {
	term, termCalls := statusDialogApp(t)
	termUsed := recordEmojiUses(term)
	pressKey(t, term, keyCode(tea.KeyTab))
	typeAppKeys(t, term, "coffee")
	pressKey(t, term, keyCode(tea.KeyEnter))
	typeAppKeys(t, term, "  On a break ")
	for range 3 {
		pressKey(t, term, keyCode(tea.KeyUp)) // Today, then three rows up: 30 minutes
	}
	pressKey(t, term, keyCode(tea.KeyEnter))

	page, pageURL, pageCalls := presencePageApp(t)
	pageUsed := recordEmojiUses(page)
	before := terminalOf(page)
	pageAct(t, page, setStatus("s1", "  On a break ", "coffee", presencemenu.ClearIn30Minutes))
	if !sameCalls(&presenceCalls{custom: *termCalls}, pageCalls) || len(pageCalls.custom) != 1 {
		t.Errorf("the dialog set %+v, the page %+v", *termCalls, pageCalls.custom)
	}
	if !slices.Equal(*termUsed, []string{"coffee"}) || !slices.Equal(*pageUsed, *termUsed) {
		t.Errorf("the dialog recorded the emoji %v, the page %v", *termUsed, *pageUsed)
	}
	if after := terminalOf(page); after != before {
		t.Errorf("the terminal changed:\nbefore %+v\nafter  %+v", before, after)
	}
	// Slack's echo of the status, before the wait, says it took.
	page.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: ":coffee:", Text: "On a break"})
	if o := pageOutcomeOf(t, pageURL, "s1"); o != "done " {
		t.Errorf("after the echo: outcome %q", o)
	}
}

// Only Slack's echo of the change asked for says it took: StatusChangeMsg
// for presence and do not disturb, UserStatusChangeMsg for a status set
// or cleared. Another echo leaves the choice waiting, and the wait
// passing with no echo says slk did not confirm it, never that it took,
// while the part keeps showing the status slk holds.
func TestPagePresenceIsDoneOnlyOnSlacksEcho(t *testing.T) {
	end := time.Now().Add(time.Hour)
	setup := func(app *App) {
		app.Update(StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: end})
		app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: ":fork_and_knife:", Text: "Lunch"})
	}
	status := func(emoji, text string) tea.Msg {
		return UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: emoji, Text: text}
	}
	probe := newTestApp(t, withActiveTeam("T1"))
	withPresenceService(t, probe)
	setup(probe)
	rowOf := func(kind string) presencemenu.PageRow {
		for _, r := range probe.pagePresenceRows(time.Now()) {
			if r.Kind == kind {
				return r
			}
		}
		t.Fatalf("no %s row", kind)
		return presencemenu.PageRow{}
	}
	recent := rowOf("recent").Recent
	for _, c := range []struct {
		kind        string
		act         gui.Action
		other, echo tea.Msg
	}{
		{"active", choose("e1", "T1", "active", "Active", 0),
			StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: end},
			StatusChangeMsg{TeamID: "T1", Presence: "active", DNDEnabled: true, DNDEndTS: end}},
		{"away", choose("e1", "T1", "away", "Away", 0),
			StatusChangeMsg{TeamID: "T2", Presence: "away"},
			StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: end}},
		{"snooze", choose("e1", "T1", "snooze", rowOf("snooze").Label, 0),
			StatusChangeMsg{TeamID: "T2", Presence: "away", DNDEnabled: true},
			StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: end.Add(time.Hour)}},
		{"snooze-custom", choose("e1", "T1", "snooze-custom", "Snooze custom...", 45),
			StatusChangeMsg{TeamID: "T2", Presence: "away", DNDEnabled: true},
			StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: time.Now().Add(45 * time.Minute)}},
		{"end-dnd", choose("e1", "T1", "end-dnd", "End snooze / DND", 0),
			StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: end},
			StatusChangeMsg{TeamID: "T1", Presence: "away"}},
		{"wfh", choose("e1", "T1", "wfh", "Working from home", 0),
			status(":palm_tree:", "On vacation"), status(":house:", "Working from home")},
		{"vacation", choose("e1", "T1", "vacation", "On vacation", 0),
			UserStatusChangeMsg{TeamID: "T1", UserID: "U2", Emoji: ":palm_tree:", Text: "On vacation"}, status(":palm_tree:", "On vacation")},
		{"recent", choose("e1", "T1", "recent", rowOf("recent").Label, 0),
			status(":fork_and_knife:", "Lunch"), status(recent.Emoji, recent.Text)},
		{"clear-status", choose("e1", "T1", "clear-status", "Clear status", 0),
			status(":fork_and_knife:", "Lunch"), status("", "")},
		{"set-status", setStatus("e1", "Riding", "bike", presencemenu.ClearToday),
			status(":bike:", "Riding later"), status(":bike:", "Riding")},
	} {
		t.Run(c.kind, func(t *testing.T) {
			app, pageURL, _ := presencePageApp(t)
			setup(app)
			pageAct(t, app, c.act)
			app.Update(c.other)
			if o := pageOutcomeOf(t, pageURL, "e1"); o != "pending " {
				t.Errorf("after another echo: outcome %q", o)
			}
			app.Update(c.echo)
			if o := pageOutcomeOf(t, pageURL, "e1"); o != "done " {
				t.Errorf("after Slack's echo: outcome %q", o)
			}

			app, pageURL, _ = presencePageApp(t)
			setup(app)
			update(app, pageAct(t, app, c.act)) // the wait passes and Slack said nothing
			if o := pageOutcomeOf(t, pageURL, "e1"); o != "failed "+presenceUnconfirmed {
				t.Errorf("after the wait with no echo: outcome %q", o)
			}
			if part := pageParts(t, pageURL, "presence"); !strings.Contains(part, `<span class="t">Lunch</span>`) {
				t.Errorf("the part stopped showing the status slk holds:\n%s", part)
			}
		})
	}
}

// recordEmojiUses gives app a reaction service that records the emoji
// it is told were used.
func recordEmojiUses(app *App) *[]string {
	used := &[]string{}
	app.SetReactionService(core.NewReactionService(nil, nil, nil, func(name string) { *used = append(*used, name) }))
	return used
}

// What slk refuses calls nothing: another workspace, a row its menu no
// longer offers (the state moved since the page drew it), a snooze of
// no minutes, a form with nothing to set or an emoji slk does not know.
func TestPagePresenceRefusesWhatSlkWouldNotDo(t *testing.T) {
	for _, c := range []struct {
		name string
		act  gui.Action
		why  string
	}{
		{"another workspace", choose("r1", "T2", "away", "Away", 0), "slk has switched to another workspace, so nothing was done."},
		{"end a snooze that ended", choose("r1", "T1", "end-dnd", "End snooze / DND", 0), "That choice is no longer in slk's status menu, so nothing was changed. The menu shows what it offers now."},
		{"clear a status that is gone", choose("r1", "T1", "clear-status", "Clear status", 0), "That choice is no longer in slk's status menu, so nothing was changed. The menu shows what it offers now."},
		{"a recent status Slack dropped", choose("r1", "T1", "recent", ":tea: Gone fishing", 0), "That choice is no longer in slk's status menu, so nothing was changed. The menu shows what it offers now."},
		{"a kind under another row's label", choose("r1", "T1", "away", "Active", 0), "That choice is no longer in slk's status menu, so nothing was changed. The menu shows what it offers now."},
		{"a snooze of no minutes", choose("r1", "T1", "snooze-custom", "Snooze custom...", 0), "Type a number of minutes from 1 to 999999."},
		{"a snooze of seven digits", choose("r1", "T1", "snooze-custom", "Snooze custom...", 1000000), "Type a number of minutes from 1 to 999999."},
		{"the form's row", choose("r1", "T1", "set-status", "Set a status...", 0), "Fill in the form and press Save to set a status."},
		{"an empty form", setStatus("r1", "   ", "", presencemenu.ClearToday), "A status needs text or an emoji."},
		{"an unknown emoji", setStatus("r1", "Out", "not_an_emoji_anywhere", presencemenu.ClearToday), "slk knows no emoji named :not_an_emoji_anywhere:, so your status was not set."},
		{"a clear-after past the list", setStatus("r1", "Out", "", presencemenu.ClearAfter(len(presencemenu.ClearAfterChoices))), "Pick when your status clears."},
		{"another workspace's form", gui.Action{Type: gui.ActionSetStatus, ID: "r1", Target: gui.Target{TeamID: "T2"}, Args: &gui.StatusForm{Text: "Out"}}, "slk has switched to another workspace, so nothing was done."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL, calls := presencePageApp(t)
			before := presenceState(app)
			update(app, pageAct(t, app, c.act))
			if o := pageOutcomeOf(t, pageURL, "r1"); o != "refused "+c.why {
				t.Errorf("outcome %q, want refused %q", o, c.why)
			}
			if len(calls.set)+len(calls.custom) != 0 {
				t.Errorf("a refused choice called %+v", calls)
			}
			if after := presenceState(app); after != before {
				t.Errorf("slk changed:\nbefore %s\nafter  %s", before, after)
			}
		})
	}
}

// A failure slk's setter toasts shows its reason as the outcome, and the
// part keeps showing what slk shows: the status, never shown before
// Slack's echo, is not shown at all.
func TestPagePresenceFailureSaysWhy(t *testing.T) {
	app, pageURL, _ := presencePageApp(t)
	msgs := pageAct(t, app, choose("f1", "T1", "wfh", "Working from home", 0))
	app.Update(ToastMsg{Text: "Status change failed: not_authed"})
	if o := pageOutcomeOf(t, pageURL, "f1"); o != "failed Slack did not change your status (not_authed)." {
		t.Errorf("outcome %q", o)
	}
	update(app, msgs) // the wait passing changes nothing now
	if o := pageOutcomeOf(t, pageURL, "f1"); !strings.HasPrefix(o, "failed ") {
		t.Errorf("after the wait: outcome %q", o)
	}
	if part := pageParts(t, pageURL, "presence"); strings.Contains(part, `<span class="t">Working from home`) || !strings.Contains(part, `<span class="me-st none">No status</span>`) {
		t.Errorf("the part shows a status Slack refused:\n%s", part)
	}
	// Another toast fails nothing.
	app2, pageURL2, _ := presencePageApp(t)
	pageAct(t, app2, choose("f2", "T1", "away", "Away", 0))
	app2.Update(ToastMsg{Text: "Copied"})
	if o := pageOutcomeOf(t, pageURL2, "f2"); o != "pending " {
		t.Errorf("after another toast: outcome %q", o)
	}
	app2.Update(StatusChangeMsg{TeamID: "T1", Presence: "away"})
	if o := pageOutcomeOf(t, pageURL2, "f2"); o != "done " {
		t.Errorf("after the echo: outcome %q", o)
	}
}

// A status change undoes nothing typed in the terminal: it is not
// refused while slk writes, edits or has a prompt open, and leaves the
// terminal's mode, focus and text, and its own status dialog, alone.
func TestPagePresenceWorksWhileTheTerminalIsBusy(t *testing.T) {
	for _, busy := range []struct {
		name string
		set  func(t *testing.T, app *App)
	}{
		{"writing", func(_ *testing.T, app *App) {
			app.focusedPanel = PanelThread
			app.SetMode(ModeInsert)
			app.threadCompose.SetValue("half a reply")
		}},
		{"in its own status dialog", func(t *testing.T, app *App) {
			pressKey(t, app, keyMod('s', tea.ModCtrl))
			typeAppKeys(t, app, "set")
			pressKey(t, app, keyCode(tea.KeyEnter))
			typeAppKeys(t, app, "Lunch")
		}},
		{"in its snooze field", func(_ *testing.T, app *App) {
			app.SetMode(ModePresenceCustomSnooze)
			app.presence.AppendSnoozeDigit("3")
		}},
	} {
		t.Run(busy.name, func(t *testing.T) {
			app, pageURL, calls := presencePageApp(t)
			busy.set(t, app)
			before := fmt.Sprintf("%+v dialog %q %q buf %q", terminalOf(app), app.statusDialog.Text(), app.statusDialog.Emoji(), app.presence.SnoozeBuf())
			pageAct(t, app, choose("b1", "T1", "away", "Away", 0))
			pageAct(t, app, setStatus("b2", "Out", "", presencemenu.DontClear))
			app.Update(StatusChangeMsg{TeamID: "T1", Presence: "away"})
			app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Text: "Out"})
			for _, id := range []string{"b1", "b2"} {
				if o := pageOutcomeOf(t, pageURL, id); o != "done " {
					t.Errorf("%s: outcome %q", id, o)
				}
			}
			if len(calls.set) != 1 || len(calls.custom) != 1 {
				t.Errorf("calls %+v", calls)
			}
			after := fmt.Sprintf("%+v dialog %q %q buf %q", terminalOf(app), app.statusDialog.Text(), app.statusDialog.Emoji(), app.presence.SnoozeBuf())
			if after != before {
				t.Errorf("the terminal changed:\nbefore %s\nafter  %s", before, after)
			}
		})
	}
}

// The control follows slk: a change made in the terminal or in Slack
// shows on the page, presence, do not disturb and status alike, and the
// menu's rows follow (End snooze, Clear status, the check on the state
// in force, the recent statuses once they land).
func TestPagePresencePartFollowsSlk(t *testing.T) {
	app, pageURL, calls := presencePageApp(t)
	part := func() string { return pageParts(t, pageURL, "presence") }
	has := func(when string, want ...string) {
		t.Helper()
		p := part()
		for _, w := range want {
			if !strings.Contains(p, w) {
				t.Errorf("%s: the part lacks %s:\n%s", when, w, p)
			}
		}
	}
	lacks := func(when string, gone ...string) {
		t.Helper()
		p := part()
		for _, g := range gone {
			if strings.Contains(p, g) {
				t.Errorf("%s: the part still has %s:\n%s", when, g, p)
			}
		}
	}
	has("at first", `<span class="w">Active</span>`, `data-kind="active" data-label="Active" aria-current="true"`, `<span class="me-st none">No status</span>`,
		`data-kind="recent" data-label=":coffee: On a break"`, `<span class="nm">On a break</span>`, `<div class="me-clear" data-default="4"><i data-i="0">Don&#39;t clear</i>`)
	lacks("at first", `data-kind="end-dnd"`, `data-kind="clear-status"`)

	// Away from the terminal's own menu.
	pressKey(t, app, keyMod('s', tea.ModCtrl))
	pressKey(t, app, keyCode(tea.KeyDown))
	pressKey(t, app, keyCode(tea.KeyEnter))
	has("after Away in the terminal", `<span class="w">Away</span>`, `data-kind="away" data-label="Away" aria-current="true"`)
	if calls.fetched != 1 {
		t.Errorf("Ctrl+S fetched the recent statuses %d times", calls.fetched)
	}

	// Do not disturb from Slack, for two hours.
	now := time.Now()
	end := now.Add(2 * time.Hour)
	clock, day := end.Format("3:04 PM"), ""
	if end.Day() != now.Day() {
		day = end.Format("Monday")
	}
	app.Update(StatusChangeMsg{TeamID: "T1", Presence: "away", DNDEnabled: true, DNDEndTS: end})
	has("in do not disturb", `<span class="w">Do not disturb</span><span class="until">until `+strings.TrimSpace(day+" "+clock)+`</span>`, `data-kind="end-dnd"`)
	clears := "at " + clock
	if day != "" {
		clears = "on " + day + " at " + clock
	}

	// A status from Slack, with a custom emoji and markup in its text.
	app.emojiCustoms = map[string]string{"shipit": "https://emoji.example/shipit.png"}
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1", Emoji: ":shipit:", Text: "<b>Shipping</b> & more", Expires: end})
	has("with a status", `<span class="t">&lt;b&gt;Shipping&lt;/b&gt; &amp; more</span>`, `<img class="emoji" src="img/gui-`, `Your status clears `+clears, `data-kind="clear-status"`)
	lacks("with a status", "<b>Shipping")

	// Another user's status is not the reader's.
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U2", Emoji: ":tea:", Text: "Not me"})
	lacks("after another's status", "Not me")

	// The recent statuses Slack answers replace the list.
	app.Update(RecentStatusesMsg{Seq: app.recentStatusSeq, TeamID: "T1", Statuses: []core.RecentStatus{{Text: "Commuting", Emoji: ":bus:"}}})
	has("after a fetch", `data-label=":bus: Commuting"`)
	lacks("after a fetch", `data-label=":coffee: On a break"`)

	// Cleared and active again, from Slack.
	app.Update(UserStatusChangeMsg{TeamID: "T1", UserID: "U1"})
	app.Update(StatusChangeMsg{TeamID: "T1", Presence: "active"})
	has("cleared", `<span class="w">Active</span>`, `<span class="me-st none">No status</span>`)
	lacks("cleared", "Shipping", `data-kind="end-dnd"`, `data-kind="clear-status"`)
}

// Opening the menu fetches the recent statuses, as Ctrl+S does; the
// form's emoji picker gets slk's list for the workspace even while slk
// shows no conversation the page could name.
func TestPagePresenceOpenFetchesAndThePickerHasItsList(t *testing.T) {
	app, pageURL, calls := presencePageApp(t)
	msgs := pageAct(t, app, gui.Action{Type: gui.ActionPresenceOpen, ID: "o1", Target: gui.Target{TeamID: "T1"}, Args: &struct{}{}})
	if !slices.ContainsFunc(msgs, func(m tea.Msg) bool { _, ok := m.(RecentStatusesMsg); return ok }) || calls.fetched != 1 {
		t.Errorf("opening fetched %d times, answered %+v", calls.fetched, msgs)
	}
	if o := pageOutcomeOf(t, pageURL, "o1"); o != "" {
		t.Errorf("a quiet action took an outcome %q", o)
	}
	app.view = ViewThreads
	update(app, pageAct(t, app, gui.Action{Type: gui.ActionStatusEmojiList, ID: "e1", Target: gui.Target{TeamID: "T1"}, Args: &struct{}{}}))
	if o := pageOutcomeOf(t, pageURL, "e1"); o != "done " {
		t.Errorf("emoji list outcome %q", o)
	}
	if p := pageParts(t, pageURL, "emoji"); !strings.Contains(p, "data-gen") {
		t.Errorf("the emoji part was not fed: %q", p)
	}
}

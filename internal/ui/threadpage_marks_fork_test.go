package ui

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// marksChannels is what each conversation holds in marksApp's cache.
var marksChannels = map[ids.ChannelID][]messages.MessageItem{
	"C1": {
		{TS: "0.5", UserName: "Ines", Text: "the kiosk froze at noon"},
		{TS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong", ReplyCount: 1},
	},
	"C2": {
		{TS: "10.0", UserName: "Owen", Text: "checklist <b>step</b> one"},
		{TS: "11.0", UserName: "Ines", Text: "step two"},
	},
}

// marksApp is moveApp's App (thread C1/1.0 open with one reply, 2.0, the
// page reading) with C1 shown in the messages pane, a marks database,
// each conversation's messages in the cache, and the thread's replies
// in the thread cache.
func marksApp(t *testing.T) (*App, string) {
	t.Helper()
	app, pageURL, _ := moveApp(t)
	app.SetMarksPersistStore(marksPersistForTest(t))
	app.setChannelCacheReaderForTest(func(id ids.ChannelID) []messages.MessageItem { return marksChannels[id] })
	app.setChannelSyncedAtReaderForTest(func(ids.ChannelID) int64 { return time.Now().Unix() })
	app.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) {
		for _, it := range jumpFinder {
			if it.ID == string(id) {
				return it.Name, it.Type, true
			}
		}
		return "", "", false
	})
	app.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{
		CacheRead: func(ids.ChannelID, ids.ThreadTS) []messages.MessageItem {
			return []messages.MessageItem{
				{TS: "1.0", ThreadTS: "1.0", UserName: "Nadia", Text: "the receipt total is wrong", ReplyCount: 1},
				{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "looking"},
			}
		},
	}))
	app.messagepane.SetMessages(marksChannels["C1"])
	return app, pageURL
}

func setMarkAct(id, letter string, t gui.Target) gui.Action {
	return gui.Action{Type: gui.ActionSetMark, ID: id, Target: t, Args: &gui.SetMark{Letter: letter}}
}

func jumpMarkAct(id, letter string, from gui.Target) gui.Action {
	return gui.Action{Type: gui.ActionJumpToMark, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.JumpToMark{Letter: letter, From: from}}
}

func backJumpAct(id string, from gui.Target) gui.Action {
	return gui.Action{Type: gui.ActionBackJump, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.BackJump{From: from}}
}

var (
	inThread = func(ts string) gui.Target {
		return gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0", MessageTS: ts}
	}
	inChannel = func(ch, ts string) gui.Target { return gui.Target{TeamID: "T1", ChannelID: ch, MessageTS: ts} }
)

func loadMark(t *testing.T, app *App, letter string) (Mark, bool) {
	t.Helper()
	m, ok, err := app.marks.Load("T1", letter)
	if err != nil {
		t.Fatal(err)
	}
	return m, ok
}

// m from the page stores the mark m then the same letter stores in the
// terminal for the same message selected there: the same location and
// the same snapshot, in the same store, for a reply, a thread's first
// message, a message in the conversation and a row of the list, lower
// and upper case.
func TestPageSetMarkMatchesTheMKey(t *testing.T) {
	for _, c := range []struct {
		name   string
		letter string
		pick   func(*App) // the terminal's selection, for the key
		act    gui.Action
	}{
		{"reply", "a", func(a *App) {
			a.focusedPanel = PanelThread
			a.threadPanel.SelectByIndex(0)
		}, setMarkAct("s1", "a", inThread("2.0"))},
		{"thread's first message", "B", func(a *App) {
			a.focusedPanel = PanelThread
			a.threadPanel.SelectParent()
		}, setMarkAct("s1", "B", inThread("1.0"))},
		{"conversation", "c", func(a *App) {
			a.focusedPanel = PanelMessages
			a.messagepane.SelectByTS("0.5")
		}, setMarkAct("s1", "c", inChannel("C1", "0.5"))},
		{"list row", "D", func(a *App) {
			a.focusedPanel = PanelSidebar
			a.sidebar.SelectByID("D1")
		}, gui.Action{Type: gui.ActionSetChannelMark, ID: "s1", Target: gui.Target{TeamID: "T1", ChannelID: "D1"}, Args: &gui.SetMark{Letter: "D"}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			byKey, _ := marksApp(t)
			byPage, pageURL := marksApp(t)
			c.pick(byKey)
			byKey.Update(keyPress('m'))
			_, cmd := byKey.Update(keyPress(rune(c.letter[0])))
			drainCmds(cmd)
			update(byPage, pageAct(t, byPage, c.act))
			want, ok := loadMark(t, byKey, c.letter)
			got, _ := loadMark(t, byPage, c.letter)
			if !ok || got != want {
				t.Errorf("the key stored %+v (set %v)\nthe page stored %+v", want, ok, got)
			}
			if out := pageOutcomeOf(t, pageURL, "s1"); out != "done " {
				t.Errorf("outcome %q", out)
			}
		})
	}
}

// A mark set on the page is one the terminal's ' jumps to, and one set in
// the terminal is one the page's jump finds: one store.
func TestPageMarksAreTheTerminalsMarks(t *testing.T) {
	app, pageURL := marksApp(t)
	app.focusedPanel = PanelMessages
	update(app, pageAct(t, app, setMarkAct("s1", "a", inChannel("C1", "0.5"))))
	app.messagepane.SelectByTS("1.0")
	_, cmd := app.Update(keyPress('\''))
	drainCmds(cmd)
	_, cmd = app.Update(keyPress('a'))
	drainCmds(cmd)
	if sel, _ := app.messagepane.SelectedMessage(); sel.TS != "0.5" {
		t.Errorf("the terminal's 'a selected %q, want 0.5, the message the page marked", sel.TS)
	}

	app.messagepane.SelectByTS("1.0")
	app.Update(keyPress('m'))
	app.Update(keyPress('b'))
	app.messagepane.SelectByTS("0.5")
	update(app, pageAct(t, app, jumpMarkAct("j1", "b", gui.Target{})))
	if sel, _ := app.messagepane.SelectedMessage(); sel.TS != "1.0" {
		t.Errorf("the page's jump to b selected %q, want 1.0, the message the terminal marked", sel.TS)
	}
	if out := pageOutcomeOf(t, pageURL, "j1"); out != "done " {
		t.Errorf("outcome %q", out)
	}
}

// A mark the page cannot set is refused with the reason, and nothing is
// stored: another workspace, a message no longer in its column, a thread
// slk no longer shows, a conversation not in the list, a letter that is
// not one, and an uppercase mark slk cannot save.
func TestPageSetMarkRefusals(t *testing.T) {
	for _, c := range []struct {
		name  string
		setup func(*App)
		act   gui.Action
		why   string
	}{
		{"another workspace", nil, setMarkAct("s1", "a", gui.Target{TeamID: "T2", ChannelID: "C1", ThreadTS: "1.0", MessageTS: "2.0"}),
			"slk has switched to another workspace, so nothing was sent."},
		{"message gone", nil, setMarkAct("s1", "a", inThread("9.0")), "That message is no longer in the thread, so nothing was sent."},
		{"thread closed", func(a *App) { a.CloseThread() }, setMarkAct("s1", "a", inThread("2.0")), "This thread is no longer open in slk, so nothing was sent."},
		{"not a letter", nil, setMarkAct("s1", "1", inThread("2.0")), notAMarkLetter},
		{"two letters", nil, setMarkAct("s1", "ab", inThread("2.0")), notAMarkLetter},
		{"no such conversation", nil, gui.Action{Type: gui.ActionSetChannelMark, ID: "s1", Target: gui.Target{TeamID: "T1", ChannelID: "C99"}, Args: &gui.SetMark{Letter: "a"}},
			"slk has no such conversation in this workspace, so no mark was set."},
		{"cannot save", func(a *App) {
			a.SetMarksPersistStore(NewMarksPersistStore(MarksPersistStoreFuncs{
				Upsert: func(string, string, Mark) error { return errors.New("disk full") },
			}))
		}, setMarkAct("s1", "A", inThread("2.0")), "slk could not save mark A, so it is not set."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL := marksApp(t)
			if c.setup != nil {
				c.setup(app)
			}
			update(app, pageAct(t, app, c.act))
			if got, want := pageOutcomeOf(t, pageURL, "s1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
			if stored, _ := app.marks.List("T1"); len(stored) != 0 {
				t.Errorf("stored %+v", stored)
			}
		})
	}
}

// Setting a mark moves nothing in the terminal: its mode, its focus, its
// selection and the text typed in its box stay, even while it writes.
func TestPageSetMarkLeavesTheTerminalAlone(t *testing.T) {
	app, pageURL := marksApp(t)
	app.focusedPanel = PanelMessages
	app.messagepane.SelectByTS("1.0")
	app.SetMode(ModeInsert)
	app.compose.SetValue("half a thought")
	sel := func() string { m, _ := app.messagepane.SelectedMessage(); return m.TS }
	before := fmt.Sprint(moveState(app), app.compose.Value(), sel(), selectedReplyTS(app))
	update(app, pageAct(t, app, setMarkAct("s1", "a", inThread("2.0"))))
	if after := fmt.Sprint(moveState(app), app.compose.Value(), sel(), selectedReplyTS(app)); after != before {
		t.Errorf("slk moved: %s, was %s", after, before)
	}
	if _, ok := loadMark(t, app, "a"); !ok || pageOutcomeOf(t, pageURL, "s1") != "done " {
		t.Errorf("mark a set %v, outcome %q", ok, pageOutcomeOf(t, pageURL, "s1"))
	}
}

// markLanding is where slk shows the message a jump went to: the
// conversation, the thread and the selected message of the pane it is in.
func markLanding(a *App) string {
	if a.threadVisible && a.threadPanel.ThreadTS() != "" {
		return fmt.Sprintf("%s thread %s reply %s", a.threadPanel.ChannelID(), a.threadPanel.ThreadTS(), selectedReplyTS(a))
	}
	m, _ := a.messagepane.SelectedMessage()
	return fmt.Sprintf("%s message %s", a.activeChannelID, m.TS)
}

// ' then a letter from the page goes where the terminal's ' goes for the
// same mark: another conversation's message, a message in the one slk
// shows, a reply in a thread, and a conversation with no message. The
// page keeps slk's focus where it was; the terminal's own jump moves it,
// as it always has.
func TestPageJumpToMarkMatchesTheKey(t *testing.T) {
	for _, c := range []struct {
		name string
		mark Location
		want string
	}{
		{"another conversation", Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, "C2 message 10.0"},
		{"this conversation", Location{TeamID: "T1", ChannelID: "C1", MessageTS: "0.5"}, "C1 message 0.5"},
		{"a reply", Location{TeamID: "T1", ChannelID: "C1", MessageTS: "2.0", ThreadTS: "1.0"}, "C1 thread 1.0 reply 2.0"},
		{"a conversation", Location{TeamID: "T1", ChannelID: "C2"}, "C2 message 11.0"},
	} {
		t.Run(c.name, func(t *testing.T) {
			byKey, _ := marksApp(t)
			byPage, pageURL := marksApp(t)
			for _, a := range []*App{byKey, byPage} {
				a.CloseThread()
				a.focusedPanel = PanelSidebar
				a.messagepane.SelectByTS("1.0")
				if err := a.marks.Set("T1", "a", Mark{Location: c.mark, Letter: "a"}); err != nil {
					t.Fatal(err)
				}
			}
			byKey.Update(keyPress('\''))
			_, cmd := byKey.Update(keyPress('a'))
			settleMoves(byKey, drainCmds(cmd))
			settleMoves(byPage, pageAct(t, byPage, jumpMarkAct("j1", "a", gui.Target{})))
			if markLanding(byKey) != markLanding(byPage) {
				t.Errorf("the key landed on %s\nthe page on %s", markLanding(byKey), markLanding(byPage))
			}
			if markLanding(byPage) != c.want {
				t.Errorf("landed on %s, want %s", markLanding(byPage), c.want)
			}
			if byPage.focusedPanel != PanelSidebar || byPage.mode != ModeNormal {
				t.Errorf("the page's jump left focus %v mode %v; want the sidebar, normal", byPage.focusedPanel, byPage.mode)
			}
			if out := pageOutcomeOf(t, pageURL, "j1"); out != "done " {
				t.Errorf("outcome %q", out)
			}
		})
	}
}

// A jump is refused while slk is busy in the terminal, for a mark not
// set, for a conversation slk cannot open and for another workspace:
// nothing moves, the mark stays, the back-jump slot keeps its place, and
// the terminal's mode, focus and typed text stay.
func TestPageJumpToMarkRefusals(t *testing.T) {
	for _, c := range []struct {
		name   string
		letter string
		team   string
		setup  func(*App)
		why    string
	}{
		{"writing", "a", "T1", func(a *App) {
			a.focusedPanel = PanelMessages
			a.SetMode(ModeInsert)
			a.compose.Focus() // insert mode has the cursor in its box
			a.compose.SetValue("half a thought")
		}, "slk is writing a message in the terminal. Send it or press Esc there first."},
		{"editing", "a", "T1", func(a *App) { a.editing.Begin("C1", "0.5", PanelMessages, "") },
			"slk is editing a message. Finish or cancel the edit there first."},
		{"marks list open", "a", "T1", func(a *App) { a.Update(keyPress('\'')) }, "slk has a prompt or picker open. Close it there first."},
		{"not set", "q", "T1", nil, "Mark q is not set."},
		{"cannot open", "z", "T1", nil, "slk cannot open the conversation of mark z."},
		{"another workspace", "a", "T2", nil, "slk has switched to another workspace, so nothing was done."},
	} {
		t.Run(c.name, func(t *testing.T) {
			app, pageURL := marksApp(t)
			app.marks.Set("T1", "a", Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: "a"})
			app.marks.Set("T1", "z", Mark{Location: Location{TeamID: "T1", ChannelID: "C404", MessageTS: "1.0"}, Letter: "z"})
			back := &Location{TeamID: "T1", ChannelID: "C1", MessageTS: "0.5"}
			app.backJump = back
			if c.setup != nil {
				c.setup(app)
			}
			act := jumpMarkAct("j1", c.letter, inChannel("C1", "1.0"))
			act.TeamID = c.team
			before, text := moveState(app), app.compose.Value()
			if msgs := pageAct(t, app, act); len(msgs) != 0 {
				t.Errorf("a refused jump sent %v", msgs)
			}
			if moveState(app) != before || app.compose.Value() != text || app.backJump != back {
				t.Errorf("slk moved: %s (was %s), text %q, back %+v", moveState(app), before, app.compose.Value(), app.backJump)
			}
			if _, ok := loadMark(t, app, "a"); !ok {
				t.Error("mark a went")
			}
			if got, want := pageOutcomeOf(t, pageURL, "j1"), "refused "+c.why; got != want {
				t.Errorf("outcome %q, want %q", got, want)
			}
		})
	}
}

// A jump lands in the step slk checked it is not busy in: text the
// terminal starts typing after the page's jump stays with the
// conversation the jump went to, and no switch arrives behind it.
func TestPageJumpLandsInTheStepItIsChecked(t *testing.T) {
	app, _ := marksApp(t)
	app.marks.Set("T1", "a", Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: "a"})
	msgs := pageAct(t, app, jumpMarkAct("j1", "a", gui.Target{}))
	if app.activeChannelID != "C2" {
		t.Fatalf("after the page's jump slk shows %s, want C2 at once", app.activeChannelID)
	}
	for _, m := range msgs {
		if _, ok := m.(ChannelSelectedMsg); ok {
			t.Errorf("the jump left a switch to land later: %+v", m)
		}
	}
}

// ” from the page goes back to the message the page had selected when
// it jumped, which the terminal's cursor need not be on, and a second ”
// returns, as in slk. With nowhere to go back to, the page says so.
func TestPageBackJumpReturnsToThePagesMessage(t *testing.T) {
	app, pageURL := marksApp(t)
	update(app, pageAct(t, app, backJumpAct("b0", gui.Target{})))
	if got, want := pageOutcomeOf(t, pageURL, "b0"), "refused There is no place to go back to yet: a jump to a mark leaves one."; got != want {
		t.Errorf("outcome %q, want %q", got, want)
	}

	app.marks.Set("T1", "a", Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: "a"})
	app.threadPanel.SelectParent() // the terminal's cursor is on the thread's first message; the page's on the reply
	settleMoves(app, pageAct(t, app, jumpMarkAct("j1", "a", inThread("2.0"))))
	if markLanding(app) != "C2 message 10.0" {
		t.Fatalf("the jump landed on %s", markLanding(app))
	}
	settleMoves(app, pageAct(t, app, backJumpAct("b1", inChannel("C2", "11.0"))))
	if got := markLanding(app); got != "C1 thread 1.0 reply 2.0" {
		t.Errorf("'' landed on %s, want the reply the page had selected", got)
	}
	settleMoves(app, pageAct(t, app, backJumpAct("b2", gui.Target{})))
	if got := markLanding(app); got != "C2 message 11.0" {
		t.Errorf("a second '' landed on %s, want the message the page had selected in C2", got)
	}
	for _, id := range []string{"j1", "b1", "b2"} {
		if out := pageOutcomeOf(t, pageURL, id); out != "done " {
			t.Errorf("%s: outcome %q", id, out)
		}
	}
}

// The marks part carries how marks behave from the start, and the
// workspace's marks once the page asked: each row's letter, where, who
// and how it began, escaped, lowercase first as slk lists them. A mark
// the terminal sets after that reaches it, and a cursor move reads
// nothing.
func TestPageMarksPartListsTheMarks(t *testing.T) {
	app, _ := marksApp(t)
	part := func() string { html, _, _ := app.threadPage.store.Part("marks"); return html }
	if got := part(); !strings.Contains(got, "data-jump-list") || strings.Contains(got, "data-listed") || strings.Contains(got, "<i ") {
		t.Errorf("before an ask the part is %s", got)
	}
	update(app, pageAct(t, app, setMarkAct("s1", "B", inChannel("C1", "0.5"))))
	app.marks.Set("T1", "a", Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: "a",
		ChannelName: "launch-checklist", ChannelType: "channel", AuthorName: "Owen", Excerpt: "checklist <b>step</b>\none"})
	update(app, pageAct(t, app, gui.Action{Type: gui.ActionMarksList, ID: "l1", Target: gui.Target{TeamID: "T1"}, Args: &struct{}{}}))
	for _, want := range []string{
		`<i data-letter="a" data-where="#launch-checklist" data-author="Owen" data-at="T1 C2/ 10.0">checklist &lt;b&gt;step&lt;/b&gt; one</i>`,
		`<i data-letter="B" data-where="#kiosk-app" data-author="Ines" data-at="T1 C1/ 0.5">the kiosk froze at noon</i>`,
	} {
		if !strings.Contains(part(), want) {
			t.Errorf("the part lacks %s\n%s", want, part())
		}
	}
	if strings.Index(part(), `data-letter="a"`) > strings.Index(part(), `data-letter="B"`) {
		t.Errorf("lowercase comes after uppercase: %s", part())
	}

	app.focusedPanel = PanelMessages
	app.messagepane.SelectByTS("1.0")
	app.Update(keyPress('m'))
	app.Update(keyPress('c'))
	if !strings.Contains(part(), `data-letter="c"`) {
		t.Errorf("the terminal's m c did not reach the part: %s", part())
	}

	_, v, _ := app.threadPage.store.Part("marks")
	reads := 0
	app.SetMarksPersistStore(NewMarksPersistStore(MarksPersistStoreFuncs{List: func(string) ([]Mark, error) { reads++; return nil, nil }}))
	app.Update(keyPress('k'))
	app.Update(keyPress('j'))
	if _, v2, _ := app.threadPage.store.Part("marks"); v2 != v || reads != 0 {
		t.Errorf("a cursor move read the marks %d times, part version %d -> %d", reads, v, v2)
	}
}

// A jump from the page tells the page where it went, so the page selects
// the message there once it shows.
func TestPageMarksPartSaysWhereAJumpLanded(t *testing.T) {
	app, _ := marksApp(t)
	app.marks.Set("T1", "a", Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: "a"})
	settleMoves(app, pageAct(t, app, jumpMarkAct("j1", "a", gui.Target{})))
	html, _, _ := app.threadPage.store.Part("marks")
	if !strings.Contains(html, `data-landed="1" data-landed-at="T1 C2/ 10.0"`) {
		t.Errorf("the part does not say where the jump went: %s", html)
	}
}

// Delete from the page's list deletes the mark its row showed, as
// Backspace in slk's list does; a mark the terminal set again elsewhere
// since, or one gone, is refused and kept.
func TestPageDeleteMark(t *testing.T) {
	shown := inChannel("C2", "10.0")
	del := func(id string, at gui.Target) gui.Action {
		return gui.Action{Type: gui.ActionDeleteMark, ID: id, Target: gui.Target{TeamID: "T1"}, Args: &gui.DeleteMark{Letter: "A", Shown: at}}
	}
	app, pageURL := marksApp(t)
	app.marks.Set("T1", "A", Mark{Location: Location{TeamID: "T1", ChannelID: "C2", MessageTS: "10.0"}, Letter: "A"})
	update(app, pageAct(t, app, del("d1", inChannel("C2", "11.0"))))
	if _, ok := loadMark(t, app, "A"); !ok || pageOutcomeOf(t, pageURL, "d1") != "refused Mark A was set again in slk. The list shows where it is now." {
		t.Errorf("a stale delete: kept %v, outcome %q", ok, pageOutcomeOf(t, pageURL, "d1"))
	}
	update(app, pageAct(t, app, del("d2", shown)))
	if _, ok := loadMark(t, app, "A"); ok || pageOutcomeOf(t, pageURL, "d2") != "done " {
		t.Errorf("delete: kept %v, outcome %q", ok, pageOutcomeOf(t, pageURL, "d2"))
	}
	update(app, pageAct(t, app, del("d3", shown)))
	if got := pageOutcomeOf(t, pageURL, "d3"); got != "refused Mark A is no longer set." {
		t.Errorf("delete of a gone mark: %q", got)
	}
}

// A cursor move with the page reading costs a comparison of the marks
// part's key: compare with BenchmarkThreadPageCursorMove.
func BenchmarkThreadPageCursorMoveWithMarksListed(b *testing.B) {
	app, _, _ := moveApp(b)
	app.focusedPanel = PanelMessages
	app.messagepane.SetMessages(marksChannels["C1"])
	app.Update(pageActionMsg(app, gui.Action{Type: gui.ActionMarksList, ID: "l1", Target: gui.Target{TeamID: "T1"}, Args: &struct{}{}}))
	keys := []tea.KeyMsg{keyPress('k'), keyPress('j')}
	b.ResetTimer()
	for i := range b.N {
		app.Update(keys[i%2])
	}
}

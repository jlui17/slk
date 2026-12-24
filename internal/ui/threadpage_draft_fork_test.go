package ui

import (
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
)

// testPage is the page the tests' draft writes come from.
const testPage = "page-a"

// pageWriteFor writes a send's text into slk's box as the page's box
// does before it sends: from what the box part last said slk's box
// holds. Any other action writes nothing.
func pageWriteFor(app *App, act gui.Action) {
	var text string
	switch args := act.Args.(type) {
	case *gui.Reply:
		text = args.Text
	case *gui.ChannelMessage:
		text = args.Text
	default:
		return
	}
	key := core.DraftKey{TeamID: act.TeamID, ChannelID: act.ChannelID, ThreadTS: act.ThreadTS}
	base, _ := app.pageDraftText(key)
	if base == text {
		return
	}
	app.Update(threadPageActionMsg{act: draftWrite(app, key, testPage, 0, base, text)})
}

// draftWrite is page's next draft write for key.
func draftWrite(app *App, key core.DraftKey, page string, after uint64, base, text string) gui.Action {
	seq := app.threadPage.drafts.ack(page, key).Taken + 1
	return gui.Action{
		Type: gui.ActionDraft, ID: "d-" + page,
		Target: gui.Target{TeamID: key.TeamID, ChannelID: key.ChannelID, ThreadTS: key.ThreadTS},
		Args:   &gui.Draft{Page: page, Seq: seq, After: after, Base: base, Text: text, Typed: true},
	}
}

// threadKey is the thread pageApp opens; chanKey the conversation
// channelApp shows.
var (
	threadKey = core.DraftKey{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}
	chanKey   = core.DraftKey{TeamID: "T1", ChannelID: "C1"}
)

// write hands app one draft write, as the page's listener does.
func write(app *App, key core.DraftKey, page string, after uint64, base, text string) {
	app.Update(threadPageActionMsg{act: draftWrite(app, key, page, after, base, text)})
}

// What the page types reaches slk's box for the thread or conversation,
// and the draft tick saves it to Slack as it saves the terminal's.
func TestPageDraft_ReachesSlksBoxAndSlack(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	var saved []string
	app.setDraftServiceForTest(core.DraftServiceFuncs{
		Save: func(k core.DraftKey, text string, _ time.Time, _ func() bool) (core.DraftSaveResult, error) {
			saved = append(saved, k.ChannelID+"/"+k.ThreadTS+" "+text)
			return core.DraftSaveResult{Draft: core.Draft{ID: "Dr1", Key: k, Text: text}}, nil
		},
	})
	app.Update(draftsLoadedMsg{teamID: "T1"})
	write(app, threadKey, testPage, 0, "", "@Nadia on it")
	if v := app.threadCompose.Value(); v != "@Nadia on it" {
		t.Fatalf("slk's thread box holds %q", v)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-draft="@Nadia on it"`) || !strings.Contains(page, `data-acks="page-a:1:1"`) {
		t.Errorf("box part does not show the write taken:\n%s", page)
	}
	now := app.now()
	for range 2 { // the tick waits one interval for typing in a visible box to stop
		for _, c := range app.syncDrafts(now) {
			app.Update(c())
		}
		now = now.Add(draftTickInterval)
	}
	if !slices.Equal(saved, []string{"C1/1.0 <@U7> on it"}) {
		t.Errorf("Slack was sent %q", saved)
	}

	capp, _, _ := channelApp(t, nil)
	write(capp, chanKey, testPage, 0, "", "for the channel")
	if v := capp.compose.Value(); v != "for the channel" {
		t.Errorf("slk's channel box holds %q", v)
	}
}

// Typing in both boxes of one thread, in turn and at once: each write
// builds on what slk's box holds, and a write made from text the
// terminal changed since keeps the terminal's change too.
func TestPageDraft_KeepsTheTerminalsTyping(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()

	write(app, threadKey, testPage, 0, "", "fix the receipt")
	pressKey(t, app, tea.KeyPressMsg{Code: '!', Text: "!"}) // the terminal types on, in turn
	if v := app.threadCompose.Value(); v != "fix the receipt!" {
		t.Fatalf("slk's box holds %q after typing in turn", v)
	}
	// The page wrote again before it saw the terminal's "!".
	write(app, threadKey, testPage, 1, "fix the receipt", "please fix the receipt")
	if v := app.threadCompose.Value(); v != "please fix the receipt!" {
		t.Errorf("slk's box holds %q, want both changes", v)
	}
	if app.mode != ModeInsert || app.focusedPanel != PanelThread {
		t.Errorf("mode %v, focus %v: the page's write moved the terminal", app.mode, app.focusedPanel)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-draft="please fix the receipt!"`) {
		t.Errorf("box part does not show the merged text:\n%s", page)
	}
}

// A write built on one slk did not take is not taken either: the page
// writes its text again from what slk last took, so a late or held
// write never undoes another.
func TestPageDraft_LateWritesAreNotTaken(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	write(app, threadKey, testPage, 0, "", "one")
	app.threadCompose.SetUploading(true) // held: slk is sending a file from the box
	write(app, threadKey, testPage, 1, "one", "one two")
	app.threadCompose.SetUploading(false)
	write(app, threadKey, testPage, 2, "one two", "one two three") // built on the held write
	if v := app.threadCompose.Value(); v != "one" {
		t.Fatalf("slk's box holds %q, want only the write taken", v)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-acks="page-a:3:1"`) {
		t.Errorf("acks do not say the last two were not applied:\n%s", page)
	}
	write(app, threadKey, testPage, 1, "one", "one two three") // the page writes again from what slk took
	if v := app.threadCompose.Value(); v != "one two three" {
		t.Errorf("slk's box holds %q after the page wrote again", v)
	}
	// A write slk took already, delivered again late, is not taken again,
	// however it would apply.
	for _, late := range []gui.Draft{{Seq: 2, After: 1, Base: "one", Text: "one two"}, {Seq: 3, Base: "one two three", Text: "one two three four"}} {
		late.Page = testPage
		app.Update(threadPageActionMsg{act: gui.Action{Type: gui.ActionDraft, ID: "late", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &late}})
		if v := app.threadCompose.Value(); v != "one two three" {
			t.Errorf("a late write (seq %d) changed slk's box to %q", late.Seq, v)
		}
	}
}

// The write a page makes as it leaves follows the write that was on its
// way (After), on a request of its own: slk's box holds the whole text
// whichever of the two reaches slk first.
func TestPageDraft_ALeavingWriteBeforeTheWriteItFollows(t *testing.T) {
	onItsWay := gui.Draft{Page: testPage, Seq: 1, Base: "", Text: "first part", Typed: true}
	leaving := gui.Draft{Page: testPage, Seq: 3, After: 1, Base: "first part", Text: "first part second part", Gone: true}
	deliver := func(app *App, w gui.Draft) {
		app.Update(threadPageActionMsg{act: gui.Action{Type: gui.ActionDraft, ID: "d", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &w}})
	}
	for name, order := range map[string][]gui.Draft{
		"the write on its way first": {onItsWay, leaving},
		"the leaving write first":    {leaving, onItsWay},
	} {
		app, _, pageURL := pageApp(t, nil)
		for _, w := range order {
			deliver(app, w)
		}
		if v := app.threadCompose.Value(); v != "first part second part" {
			t.Errorf("%s: slk's box holds %q, want the whole text", name, v)
		}
		if page := pageThread(t, pageURL); !strings.Contains(page, `data-acks="page-a:3:3"`) {
			t.Errorf("%s: the acks do not say both were taken and applied:\n%s", name, page)
		}
	}
	// One whose write never comes waits, and gives way to the page's
	// next write from what slk's box holds.
	app, _, _ := pageApp(t, nil)
	deliver(app, leaving)
	if v := app.threadCompose.Value(); v != "" {
		t.Fatalf("slk's box holds %q before the write the leaving one follows came", v)
	}
	deliver(app, gui.Draft{Page: testPage, Seq: 4, Base: "", Text: "typed again"})
	if v := app.threadCompose.Value(); v != "typed again" {
		t.Errorf("slk's box holds %q, want the page's next write", v)
	}
	deliver(app, onItsWay)
	if v := app.threadCompose.Value(); v != "typed again" {
		t.Errorf("a write older than the last taken changed slk's box to %q", v)
	}
}

// While slk hands its box to something that writes it back (a file
// being sent, an external editor), the part says so and writes wait.
// slk forgets where a page's writes stand (a restart, 16 other boxes
// written since) while the page lives on. Its next write follows one slk
// no longer knows: slk takes it without applying it, and the ack tells
// the page to write its text again.
func TestPageDraft_AWriteAfterSlkForgotThePage(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	w := gui.Draft{Page: testPage, Seq: 6, After: 5, Base: "one", Text: "one two"}
	app.Update(threadPageActionMsg{act: gui.Action{Type: gui.ActionDraft, ID: "d", Target: gui.Target{TeamID: "T1", ChannelID: "C1", ThreadTS: "1.0"}, Args: &w}})
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-acks="page-a:6:0"`) {
		t.Errorf("the acks do not say the write was taken and not applied:\n%s", page)
	}
}

func TestPageDraft_HoldsWhileTheBoxIsBusy(t *testing.T) {
	for name, busy := range map[string]func(*App, bool){
		"uploading":       func(app *App, on bool) { app.threadCompose.SetUploading(on) },
		"external editor": func(app *App, on bool) { app.threadCompose.SetEditingExternally(on) },
	} {
		app, _, pageURL := pageApp(t, nil)
		app.threadCompose.SetValue("in slk")
		busy(app, true)
		write(app, threadKey, testPage, 0, "in slk", "in slk, and the page")
		if v := app.threadCompose.Value(); v != "in slk" {
			t.Errorf("%s: slk's box holds %q", name, v)
		}
		if page := pageThread(t, pageURL); !strings.Contains(page, `data-hold="slk `) {
			t.Errorf("%s: box part does not say why writes wait:\n%s", name, page)
		}
		busy(app, false)
		app.Update(threadPageNoopMsg{})
		if page := pageThread(t, pageURL); !strings.Contains(page, `data-hold=""`) {
			t.Errorf("%s: box part still holds writes:\n%s", name, page)
		}
	}
}

// A page that goes away (a reload) while slk holds its box back hands
// slk what it typed there, and slk writes it into the box when the hold
// ends, as the page's note says: merged with what the box then holds, so
// a file sent with the box's text leaves only what the page typed after
// it. A write from a page still open waits for that page to write again.
func TestPageDraft_AGonePagesTextGoesInWhenTheHoldEnds(t *testing.T) {
	for _, c := range []struct {
		name  string
		gone  bool
		after string // slk's box when the hold ends
		want  string
	}{
		{"gone, the box kept", true, "in slk", "in slk, and the page"},
		{"gone, the box sent with the file", true, "", ", and the page"},
		{"still open", false, "in slk", "in slk"},
	} {
		app, _, _ := pageApp(t, nil)
		app.threadCompose.SetValue("in slk")
		app.threadCompose.SetUploading(true)
		act := draftWrite(app, threadKey, testPage, 0, "in slk", "in slk, and the page")
		act.Args.(*gui.Draft).Gone = c.gone
		app.Update(threadPageActionMsg{act: act})
		if v := app.threadCompose.Value(); v != "in slk" {
			t.Errorf("%s: during the hold slk's box holds %q", c.name, v)
		}
		app.threadCompose.SetValue(c.after)
		app.threadCompose.SetUploading(false)
		app.Update(threadPageNoopMsg{})
		if v := app.threadCompose.Value(); v != c.want {
			t.Errorf("%s: after the hold slk's box holds %q, want %q", c.name, v, c.want)
		}
	}
}

// While the terminal edits a message in the thread box, a write goes to
// the draft the edit put aside, which comes back when the edit ends.
func TestPageDraft_WritesTheDraftAnEditPutAside(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	app.editing.Begin("C1", "2.0", PanelThread, "half a reply")
	app.threadCompose.SetValue("the message being edited")
	write(app, threadKey, testPage, 0, "half a reply", "half a reply, finished")
	if v := app.threadCompose.Value(); v != "the message being edited" {
		t.Errorf("the edit's text became %q", v)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-draft="half a reply, finished"`) {
		t.Errorf("box part does not show the draft put aside:\n%s", page)
	}
	app.cancelEdit()
	if v := app.threadCompose.Value(); v != "half a reply, finished" {
		t.Errorf("the edit ended with %q in slk's box", v)
	}
}

// A write made just before slk switched to another conversation lands in
// the box it was typed for, and is there when slk comes back.
func TestPageDraft_SwitchInTheMiddleOfTyping(t *testing.T) {
	app, _, _ := channelApp(t, nil)
	write(app, chanKey, testPage, 0, "", "half")
	app.compose.SetDraftContext("T1", "C2", "") // slk moved on
	write(app, chanKey, testPage, 1, "half", "half typed")
	if v := app.compose.Value(); v != "" {
		t.Errorf("the other conversation's box holds %q", v)
	}
	app.compose.SetDraftContext("T1", "C1", "")
	if v := app.compose.Value(); v != "half typed" {
		t.Errorf("back in the conversation, slk's box holds %q", v)
	}
}

// Two pages (or one reloaded) write one box: the second page's write,
// made from text the first changed since, keeps both.
func TestPageDraft_TwoPages(t *testing.T) {
	app, _, pageURL := pageApp(t, nil)
	write(app, threadKey, "page-a", 0, "", "from a")
	write(app, threadKey, "page-b", 0, "", "from b")
	if v := app.threadCompose.Value(); v != "from a\nfrom b" {
		t.Errorf("slk's box holds %q, want both pages' text", v)
	}
	if page := pageThread(t, pageURL); !strings.Contains(page, `data-acks="page-a:1:1 page-b:1:1"`) {
		t.Errorf("acks do not name both pages:\n%s", page)
	}
}

// A terminal send while the page's box holds more text: slk's box
// empties with the send, and the page's next write keeps only what it
// typed after the text that went.
func TestPageDraft_TerminalSendWhileThePageTypes(t *testing.T) {
	app, posted, _ := pageApp(t, nil)
	write(app, threadKey, testPage, 0, "", "ship it")
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()
	_, cmd := app.Update(tea.KeyPressMsg{Code: tea.KeyEnter})
	for _, m := range drainCmds(cmd) {
		if m, ok := m.(SendThreadReplyMsg); ok {
			_, c := app.Update(m)
			update(app, drainCmds(c))
		}
	}
	if len(*posted) != 1 || (*posted)[0].text != "ship it" {
		t.Fatalf("the Enter key posted %+v", *posted)
	}
	write(app, threadKey, testPage, 1, "ship it", "ship it, then the notes")
	if v := app.threadCompose.Value(); v != ", then the notes" {
		t.Errorf("slk's box holds %q, want only what was typed after the send", v)
	}
}

// Draft writes take none of the outcomes or action ids slk keeps for the
// page: a page typing for minutes leaves a reply's outcome and id there.
func TestPageDraft_TakesNoOutcomes(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	update(app, pageAct(t, app, reply("on it")))
	for i := range pageIDsKept + 1 {
		write(app, threadKey, testPage, 0, app.threadCompose.Value(), strings.Repeat("x", i+1))
	}
	if !app.threadPage.took("p1") || len(app.threadPage.outcomes) != 1 {
		t.Errorf("draft writes wore through the reply's id or outcome: took %v, %d outcomes", app.threadPage.took("p1"), len(app.threadPage.outcomes))
	}
}

// Typing in the page tells Slack the user is typing in the conversation
// the box writes to, as typing in slk's box does, under the same
// throttle the terminal's typing is under: one "typing" every few
// seconds from both boxes together. A write slk does not apply tells
// Slack nothing.
func TestPageDraft_SendsTypingAsTheTerminalDoes(t *testing.T) {
	app, _, _ := pageApp(t, nil)
	clock := time.Unix(1_800_000_000, 0)
	app.typing.now = func() time.Time { return clock }
	app.typing.SetEnabled(true)
	sent := make(chan string, 8)
	app.typingOut.SetSender(func(ch string) { sent <- ch })
	wantSent := func(step, ch string) {
		t.Helper()
		select {
		case got := <-sent:
			if got != ch {
				t.Errorf("%s: typing sent for %s, want %s", step, got, ch)
			}
		case <-time.After(2 * time.Second):
			t.Errorf("%s: no typing sent, want one for %s", step, ch)
		}
	}
	// quiet does what step does, which must send nothing.
	quiet := func(step string, do func()) {
		t.Helper()
		before := app.typingOut.lastSent
		do()
		if !app.typingOut.lastSent.Equal(before) {
			t.Errorf("%s: typing sent", step)
		}
	}

	quiet("a write slk did not apply", func() { write(app, threadKey, testPage, 5, "", "a write slk does not apply") })

	write(app, threadKey, testPage, 0, "", "on it")
	wantSent("the first write", "C1")
	clock = clock.Add(time.Second)
	quiet("a write a second later", func() { write(app, threadKey, testPage, 2, "on it", "on it now") })
	if v := app.threadCompose.Value(); v != "on it now" {
		t.Fatalf("slk's box holds %q: the write a second later was not applied", v)
	}

	// The terminal types, then the page: the terminal's "typing" stands
	// for both.
	clock = clock.Add(typingThrottle)
	app.focusedPanel = PanelThread
	app.SetMode(ModeInsert)
	app.threadCompose.Focus()
	pressKey(t, app, tea.KeyPressMsg{Code: '!', Text: "!"})
	wantSent("the terminal's key press", "C1")
	quiet("a write after the terminal's key press", func() { write(app, threadKey, testPage, 3, app.threadCompose.Value(), "on it now!?") })
	if v := app.threadCompose.Value(); v != "on it now!?" {
		t.Fatalf("slk's box holds %q: the write after the key press was not applied", v)
	}

	// A box writing to a conversation slk is not showing.
	clock = clock.Add(typingThrottle)
	write(app, core.DraftKey{TeamID: "T1", ChannelID: "C2"}, testPage, 0, "", "elsewhere")
	wantSent("a write to another conversation", "C2")

	// Writes that are not the user typing, or not here, tell Slack
	// nothing, past the throttle as they are: a write the page makes on
	// leaving a box, on a reload or with a failed send's text (Typed
	// false), a write that leaves the text as it was, and a write for a
	// conversation of another workspace, which the active workspace's
	// connection must not announce.
	clock = clock.Add(typingThrottle)
	untyped := draftWrite(app, threadKey, testPage, 0, app.threadCompose.Value(), "on it now!? soon")
	untyped.Args.(*gui.Draft).Typed = false
	quiet("a write the user did not type", func() { app.Update(threadPageActionMsg{act: untyped}) })
	if v := app.threadCompose.Value(); v != "on it now!? soon" {
		t.Fatalf("slk's box holds %q: the untyped write was not applied", v)
	}
	clock = clock.Add(typingThrottle)
	quiet("a write that changes nothing", func() { write(app, threadKey, testPage, 0, "on it now!? soon", "on it now!? soon") })
	clock = clock.Add(typingThrottle)
	quiet("a write for another workspace", func() { write(app, core.DraftKey{TeamID: "T9", ChannelID: "C9"}, testPage, 0, "", "x") })
}

// BenchmarkPageDraftWrite is one draft write from a page open on a
// 1000-reply thread: what each write, every 300ms at most while the
// page types, costs slk's update loop.
func BenchmarkPageDraftWrite(b *testing.B) {
	app := newTestApp(b, withSize(160, 50))
	calls := installThreadPagePane(b, app)
	bigThread(app, 1000)
	app.View()
	_, cmd := app.Update(keyPress('W'))
	for _, m := range drainCmds(cmd) {
		app.Update(m)
	}
	readThreadPage(b, app, calls.opens[0].url)
	key := core.DraftKey{TeamID: app.activeTeamID, ChannelID: app.threadPanel.ChannelID(), ThreadTS: app.threadPanel.ThreadTS()}
	texts := [2]string{"checking the receipt", "checking the receipts"}
	write(app, key, testPage, 0, "", texts[0])
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		write(app, key, testPage, uint64(i+1), texts[i%2], texts[(i+1)%2])
	}
	b.StopTimer()
	if got, _ := app.pageDraftText(key); got != texts[b.N%2] {
		b.Fatalf("slk's box holds %q: the writes did not apply", got)
	}
}

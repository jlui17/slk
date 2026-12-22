package ui

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
)

// guiLookApp is lookApp in slk gui: the same App in team T1 showing #general
// (C1) with thread C1/1.0 open, its page started as slk gui starts it
// (GUIStartMsg) and read, and no terminal at all, so no focus message
// ever comes.
func guiLookApp(t *testing.T) (app *App, calls *[]string) {
	t.Helper()
	t.Setenv(gui.AddrEnv, "")
	app = newTestApp(t, withSize(200, 40), withActiveTeam("T1"), withActiveChannel("C1"), withMessages(channelMessages()...))
	app.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
	showChannel(app, "general", "Receipts and refunds", "channel")
	app.threadPanel.SetThread(channelMessages()[0], []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserName: "Owen", Text: "looking"}}, "C1", "1.0")
	app.threadVisible = true
	_, cmd := app.Update(GUIStartMsg{})
	if app.threadPage.server == nil || cmd == nil {
		t.Fatalf("GUIStartMsg started no page: %v", app.GUIError())
	}
	ctx, cancel := context.WithCancel(context.Background())
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, app.threadPage.server.URL()+"events", nil)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cancel()
		resp.Body.Close()
		app.threadPage.server.Close()
	})
	app.Update(threadPageNoopMsg{})
	calls = wireMarkCapture(t, app)
	return app, calls
}

// slk gui's page serves under the token and at the port slk gui gives it.
func TestGUI_ThePageServesUnderItsOwnToken(t *testing.T) {
	app, _ := guiLookApp(t)
	if url := app.threadPage.server.URL(); !strings.HasSuffix(url, "/ABCDEFGHIJKLMNOPQRSTUVWXYZ/") {
		t.Errorf("URL %q, want slk gui's token", url)
	}
	if addr := app.GUIAddress(); !strings.HasPrefix(addr, "localhost:") || strings.Contains(addr, "ABCDEFGH") {
		t.Errorf("GUIAddress %q, want localhost:<port> and no token", addr)
	}
}

// A reply arriving in the open thread, or a message in the conversation,
// is not marked read by slk gui on its own: no terminal shows it. It
// waits, staged, for a page someone looks at, as in a slk whose terminal
// has no focus, and goes out then. A terminal slk (no SetGUI, focus
// assumed) marks the same arrival at once.
func TestGUI_AnArrivalWaitsForAPageLook(t *testing.T) {
	app, calls := guiLookApp(t)
	arriveSeen(t, app, "5.0", false)
	arriveSeen(t, app, "6.0", true)
	wantMarks(t, calls)
	if app.pendingChannelMark.ts != "5.0" || app.pendingThreadMark.ts != "6.0" {
		t.Fatalf("staged %+v %+v, want both arrivals staged", app.pendingChannelMark, app.pendingThreadMark)
	}
	report(t, app, look("p1", "C1/", "C1/1.0"))
	slices.Sort(*calls)
	wantMarks(t, calls, "ch:C1/5.0", "th:C1/1.0/6.0")

	terminal, tcalls := markCapture(t)
	terminal.activeChannelID = "C1"
	_, cmd := terminal.Update(NewMessageMsg{ChannelID: "C1", Message: messages.MessageItem{TS: "5.0", UserID: "U2"}})
	feed(t, terminal, cmd, 0)
	if !slices.Contains(*tcalls, "ch:C1/5.0") {
		t.Errorf("a terminal slk marked %v, want the arrival marked at once (the control)", *tcalls)
	}
}

// A thread slk gui fetched is marked read only once a page someone looks
// at shows it.
func TestGUI_AFetchedThreadWaitsForAPageLook(t *testing.T) {
	app, calls := guiLookApp(t)
	cmd := app.markFetchedThreadRead("C1", "1.0", []messages.MessageItem{{TS: "2.0", ThreadTS: "1.0", UserID: "U2"}})
	feed(t, app, cmd, 0)
	wantMarks(t, calls)
	report(t, app, look("p1", "C1/1.0"))
	wantMarks(t, calls, "th:C1/1.0/2.0")
}

// Entering a conversation marks it read in a terminal slk, as upstream
// does. In slk gui only an entry a page asked for marks it (the page's
// open, which a reader on the page sees), once; an entry slk gui made on
// its own (its start, a restore) marks nothing. Both legs: the fresh
// cache's mark in the App, and the fetch's in cmd/slk (EntryMarkAllowed).
func TestGUI_AnEntryMarksOnlyWhenAPageAskedForIt(t *testing.T) {
	entry := func(gui bool) (*App, *[]string) {
		var marks []string
		a := newTestApp(t, withActiveTeam("T1"), withChannelService(core.ChannelServiceFuncs{
			// C1's cache is fresh (its entry marks in the App); C2 has
			// none (its entry fetches, and the fetch marks in cmd/slk).
			ReadCache: func(c ids.ChannelID) []messages.MessageItem {
				if c == "C1" {
					return []messages.MessageItem{{TS: "100.0"}}
				}
				return nil
			},
			SyncedAt: func(c ids.ChannelID) int64 {
				if c == "C1" {
					return time.Now().Unix()
				}
				return 0
			},
			MarkRead: func(_ ids.ChannelID, ts ids.MessageTS) core.Msg {
				marks = append(marks, string(ts))
				return nil
			},
		}))
		if gui {
			a.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
		}
		return a, &marks
	}

	terminal, marks := entry(false)
	_, cmd := terminal.Update(ChannelSelectedMsg{ID: "C1", Name: "general"})
	drainCmd(cmd)
	if !slices.Equal(*marks, []string{"100.0"}) || !terminal.EntryMarkAllowed("C1") {
		t.Errorf("terminal slk: marks %v, fetch may mark %v; want the entry marked, as upstream", *marks, terminal.EntryMarkAllowed("C1"))
	}

	own, marks := entry(true)
	_, cmd = own.Update(ChannelSelectedMsg{ID: "C1", Name: "general"})
	drainCmd(cmd)
	if len(*marks) != 0 {
		t.Errorf("slk gui's own entry marked %v, want nothing", *marks)
	}
	own.Update(ChannelSelectedMsg{ID: "C2", Name: "random"})
	if own.EntryMarkAllowed("C2") {
		t.Error("slk gui's own entry let its fetch mark the conversation")
	}

	asked, marks := entry(true)
	cause := pageCause{id: "a1", kind: gui.ActionOpenConversation, at: time.Now()}
	_, cmd = asked.Update(pageCausedMsg{msg: ChannelSelectedMsg{ID: "C1", Name: "general"}, cause: cause})
	drainCmd(cmd)
	if !slices.Equal(*marks, []string{"100.0"}) {
		t.Errorf("slk gui's entry a page asked for marked %v, want [100.0]", *marks)
	}
	asked.Update(pageCausedMsg{msg: ChannelSelectedMsg{ID: "C2", Name: "random"}, cause: cause})
	if !asked.EntryMarkAllowed("C2") {
		t.Error("the fetch of an entry a page asked for may not mark it")
	}
	if asked.EntryMarkAllowed("C2") {
		t.Error("one entry let the fetch mark twice (a refetch would mark what no one asked for)")
	}
}

// No terminal ever has focus in slk gui: a focus report that should never
// come (no input is read) is the only thing that could say otherwise.
func TestGUI_NoTerminalFocus(t *testing.T) {
	a := newTestApp(t)
	a.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
	if a.terminalFocused {
		t.Error("slk gui starts with the terminal focused")
	}
}

// fakeRunningGUI is slk gui as `w` finds it.
type fakeRunningGUI struct {
	running bool
	url     string
	opened  []string
	refuses error // what Open answers
}

func (f *fakeRunningGUI) Running() bool { return f.running }
func (f *fakeRunningGUI) URL() string   { return f.url }
func (f *fakeRunningGUI) Open(url string) error {
	if f.refuses != nil {
		return f.refuses
	}
	f.opened = append(f.opened, url)
	return nil
}

// runEach runs each command cmd batches, giving up on one that has not
// answered within a moment (the page's listener waits for a reader).
func runEach(cmd tea.Cmd) {
	cmds, ok := cmdListOf(cmd())
	if !ok {
		return
	}
	for _, c := range cmds {
		done := make(chan struct{})
		go func() {
			defer close(done)
			if c != nil {
				c()
			}
		}()
		select {
		case <-done:
		case <-time.After(200 * time.Millisecond):
		}
	}
}

// `w` opens slk gui's page through slk gui's opener when slk gui runs,
// and starts no page of its own; when it does not run, `w` opens this
// slk's own page as before.
func TestGUI_WOpensTheRunningApp(t *testing.T) {
	t.Setenv(gui.AddrEnv, "")
	app := newTestApp(t, withSize(120, 30))
	openTestThread(app)
	running := &fakeRunningGUI{running: true, url: "http://localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/"}
	app.SetRunningGUI(running)
	var desktop []string
	app.SetDesktopService(core.NewDesktopService(core.DesktopServiceFuncs{Open: func(u string) error {
		desktop = append(desktop, u)
		return nil
	}}))
	_, cmd := app.Update(keyPress('w'))
	probed := cmd()
	if m, ok := probed.(guiProbedMsg); !ok || !m.running {
		t.Fatalf("w answered %#v, want the probe's answer", probed)
	}
	_, cmd = app.Update(probed)
	if cmd != nil {
		cmd()
	}
	if !slices.Equal(running.opened, []string{running.url}) || app.threadPage.server != nil || len(desktop) != 0 {
		t.Errorf("w with slk gui running: app opened %v, own page %v, desktop opener %v; want the app's URL through its opener alone", running.opened, app.threadPage.server != nil, desktop)
	}

	running.running, running.opened = false, nil
	_, cmd = app.Update(keyPress('w'))
	_, cmd = app.Update(cmd())
	runEach(cmd)
	if app.threadPage.server == nil {
		t.Fatal("w with no slk gui started no page of its own")
	}
	t.Cleanup(func() { app.threadPage.server.Close() })
	if len(running.opened) != 0 || !slices.Equal(desktop, []string{app.threadPage.server.URL()}) {
		t.Errorf("w with no slk gui: app opened %v, desktop %v; want this slk's own page", running.opened, desktop)
	}
}

var _ = tea.Quit

// When the app's opener cannot open slk gui's page (no spool and no
// osascript), `w` opens this slk's own page instead of only saying it
// failed.
func TestGUI_WFallsBackWhenTheAppCannotBeOpened(t *testing.T) {
	t.Setenv(gui.AddrEnv, "")
	app := newTestApp(t, withSize(120, 30))
	openTestThread(app)
	running := &fakeRunningGUI{running: true, url: "http://localhost:7740/ABCDEFGHIJKLMNOPQRSTUVWXYZ/", refuses: errors.New("no opener")}
	app.SetRunningGUI(running)
	var desktop []string
	app.SetDesktopService(core.NewDesktopService(core.DesktopServiceFuncs{Open: func(u string) error {
		desktop = append(desktop, u)
		return nil
	}}))
	_, cmd := app.Update(keyPress('w'))
	_, cmd = app.Update(cmd())
	failed := cmd()
	if _, ok := failed.(ToastMsg); ok {
		t.Fatalf("w toasted %q, want this slk's own page", failed.(ToastMsg).Text)
	}
	_, cmd = app.Update(failed)
	runEach(cmd)
	if app.threadPage.server == nil {
		t.Fatal("w started no page of its own when the app could not be opened")
	}
	t.Cleanup(func() { app.threadPage.server.Close() })
	if !slices.Equal(desktop, []string{app.threadPage.server.URL()}) {
		t.Errorf("desktop opener got %v, want this slk's own page", desktop)
	}
}

// slk gui's page is opened at its own host name: the way in is
// http://t3slack.localhost:<port>/<token>/, and the address slk says has
// no token.
func TestGUI_ThePageIsAtTheAppsHostName(t *testing.T) {
	t.Setenv(gui.AddrEnv, "")
	app := newTestApp(t)
	app.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, gui.AppHost, false)
	app.Update(GUIStartMsg{})
	if app.threadPage.server == nil {
		t.Fatalf("no page: %v", app.GUIError())
	}
	t.Cleanup(func() { app.threadPage.server.Close() })
	addr := app.GUIAddress()
	if !strings.HasPrefix(addr, "t3slack.localhost:") || strings.Contains(addr, "ABCDEFGH") {
		t.Errorf("GUIAddress %q, want t3slack.localhost:<port>", addr)
	}
	if url := app.threadPage.server.URL(); url != "http://"+addr+"/ABCDEFGHIJKLMNOPQRSTUVWXYZ/" {
		t.Errorf("the way in %q", url)
	}
}

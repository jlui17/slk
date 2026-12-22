package ui

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// savedPlaceBoot starts an App the way cmd/slk starts one on a saved
// place, the conversation C2 with its thread 100.0 open: the thread
// queued as the startup navigation (resolveStartupWorkspace), then the
// workspace's WorkspaceReadyMsg with C2 as the conversation to open, and
// every command that follows run to its end. In slk gui (asGUI) the page
// is started and one page reads it, as an open tab that redialed does.
//
// Its services stand where cmd/slk's do for every mark that can reach
// Slack, each recorded in marks: the conversation's fetch marks it read
// when EntryMarkAllowed says so ("ch:", as main.go's Fetch does), the
// fresh cache's entry mark goes through MarkRead ("ch:"), and a thread's
// through Mark ("th:"). With fresh set C2's cache is fresh, so its entry
// takes the App's own mark leg and makes no fetch. places is every place
// the App reported for saving.
func savedPlaceBoot(t *testing.T, asGUI, fresh bool) (app *App, marks, places *[]string) {
	t.Helper()
	t.Setenv(gui.AddrEnv, "")
	marks, places = &[]string{}, &[]string{}
	inC2 := []messages.MessageItem{
		{TS: "100.0", UserID: "U1", UserName: "Nadia", Text: "the receipt total is wrong", ReplyCount: 1},
		{TS: "300.0", UserID: "U2", UserName: "Owen", Text: "newer, and not read"},
	}
	app = newTestApp(t, withSize(200, 40))
	app.markFlushDebounce = time.Millisecond
	if asGUI {
		app.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
		if _, cmd := app.Update(GUIStartMsg{}); app.threadPage.server == nil || cmd == nil {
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
	}
	setChannelFuncsForTest(app, core.ChannelServiceFuncs{
		ReadCache: func(c ids.ChannelID) []messages.MessageItem {
			if fresh && c == "C2" {
				return inC2
			}
			return nil
		},
		SyncedAt: func(c ids.ChannelID) int64 {
			if fresh && c == "C2" {
				return time.Now().Unix()
			}
			return 0
		},
		Fetch: func(c ids.ChannelID, _ string) core.Msg {
			marked := ""
			if app.EntryMarkAllowed(string(c)) {
				marked = inC2[len(inC2)-1].TS
				*marks = append(*marks, "ch:"+string(c)+"/"+marked)
			}
			return MessagesLoadedMsg{ChannelID: string(c), Messages: inC2, MarkedTS: marked}
		},
		MarkRead: func(c ids.ChannelID, ts ids.MessageTS) core.Msg {
			*marks = append(*marks, "ch:"+string(c)+"/"+string(ts))
			return nil
		},
	})
	app.SetThreadService(core.NewThreadService(core.ThreadServiceFuncs{
		Fetch: func(_ ids.ChannelID, threadTS ids.ThreadTS) core.Msg {
			return ThreadRepliesLoadedMsg{ThreadTS: string(threadTS), Replies: []messages.MessageItem{
				{TS: "200.0", ThreadTS: "100.0", UserID: "U2", UserName: "Owen", Text: "a reply, and not read"},
			}}
		},
		Mark: func(c ids.ChannelID, threadTS ids.ThreadTS, ts ids.MessageTS) core.Cmd {
			*marks = append(*marks, "th:"+string(c)+"/"+string(threadTS)+"/"+string(ts))
			return func() core.Msg {
				return ThreadMarkedLocalMsg{ChannelID: string(c), ThreadTS: string(threadTS), TS: string(ts)}
			}
		},
	}))
	app.SetPaneStateRecorder(func(teamID, channelID, threadTS string) {
		*places = append(*places, teamID+"/"+channelID+"/"+threadTS)
	})

	app.SetStartupLink("C2", "100.0", "100.0")
	startAndSettle(t, app, WorkspaceReadyMsg{
		TeamID:        "T1",
		TeamName:      "Acme",
		InitialActive: true,
		Channels: []sidebar.ChannelItem{
			{ID: "C1", Name: "general", Type: "channel"},
			{ID: "C2", Name: "random", Type: "channel"},
		},
		FinderItems: []core.ChannelFinderItem{
			{ID: "C1", Name: "general", Type: "channel", Joined: true},
			{ID: "C2", Name: "random", Type: "channel", Joined: true},
		},
		LastChannelID: "C2",
	})
	return app, marks, places
}

// startAndSettle hands msg to app and then every message its commands
// answer with, and theirs, until none is left. The spinner's tick is
// dropped, and a command that has not answered within a moment is a
// timer.
func startAndSettle(t *testing.T, app *App, msg tea.Msg) {
	t.Helper()
	queue := []tea.Msg{msg}
	for n := 0; len(queue) > 0; n++ {
		if n > 500 {
			t.Fatal("the start never settled")
		}
		_, cmd := app.Update(queue[0])
		queue = append(queue[1:], startAnswers(cmd)...)
	}
}

func startAnswers(cmd tea.Cmd) []tea.Msg {
	if cmd == nil {
		return nil
	}
	done := make(chan tea.Msg, 1)
	go func() { done <- cmd() }()
	select {
	case msg := <-done:
		if cmds, ok := cmdListOf(msg); ok {
			var out []tea.Msg
			for _, c := range cmds {
				out = append(out, startAnswers(c)...)
			}
			return out
		}
		if _, tick := msg.(SpinnerTickMsg); msg == nil || tick {
			return nil
		}
		return []tea.Msg{msg}
	case <-time.After(300 * time.Millisecond):
		return nil
	}
}

// slk gui that starts on a saved place opens that conversation and that
// thread, and sends Slack no read mark for either: no page asked for
// them. The conversation's entry marks nothing by either leg (the
// fetch's, the fresh cache's), though it holds a message not read. The
// thread's replies are staged, as every thread slk gui fetches is, and
// stay staged while no one looks at them.
//
// A terminal slk on the same saved place marks both at once (the
// control: these services do record a mark that is sent).
func TestGUI_ASavedPlaceOpensAndMarksNothingRead(t *testing.T) {
	for _, fresh := range []bool{false, true} {
		name := "the conversation fetched"
		if fresh {
			name = "the conversation's cache fresh"
		}
		t.Run(name, func(t *testing.T) {
			app, marks, places := savedPlaceBoot(t, true, fresh)
			if app.activeTeamID != "T1" || app.activeChannelID != "C2" || !app.threadVisible || app.threadPanel.ChannelID() != "C2" || app.threadPanel.ThreadTS() != "100.0" {
				t.Fatalf("slk gui came back in %s/%s, thread open %v on %s/%s; want T1/C2 with thread 100.0 open",
					app.activeTeamID, app.activeChannelID, app.threadVisible, app.threadPanel.ChannelID(), app.threadPanel.ThreadTS())
			}
			if got := app.threadPanel.Replies(); len(got) != 1 || got[0].TS != "200.0" {
				t.Errorf("the thread shows %v, want its fetched reply", got)
			}
			if len(*marks) != 0 {
				t.Errorf("slk gui sent the marks %v as it came back; want none, no page asked for the place", *marks)
			}
			if app.pendingChannelMark.ts != "" {
				t.Errorf("the conversation's mark is staged (%+v); its entry marks nothing", app.pendingChannelMark)
			}
			if pt := app.pendingThreadMark; pt.channelID != "C2" || pt.threadTS != "100.0" || pt.ts != "200.0" {
				t.Errorf("staged thread mark %+v, want the fetched thread's, staged", pt)
			}
			if last := (*places)[len(*places)-1]; last != "T1/C2/100.0" {
				t.Errorf("the place saved after the start is %q (all: %v), want the same place", last, *places)
			}

			terminal, marks, _ := savedPlaceBoot(t, false, fresh)
			slices.Sort(*marks)
			if !terminal.threadVisible || !slices.Equal(*marks, []string{"ch:C2/300.0", "th:C2/100.0/200.0"}) {
				t.Errorf("a terminal slk on the same place: thread open %v, marks %v; want the conversation and the thread marked (the control)", terminal.threadVisible, *marks)
			}
		})
	}
}

// The thread slk gui opened from its saved place is marked read by the
// page's rule and no other: once a page someone is looking at shows it
// at its newest reply. A page that shows only the conversation sends
// nothing, and the conversation itself is not marked by a look: its
// entry staged nothing.
func TestGUI_ASavedPlacesThreadWaitsForAPageLook(t *testing.T) {
	app, marks, _ := savedPlaceBoot(t, true, false)
	report(t, app, look("p1", "C2/"))
	wantMarks(t, marks)
	report(t, app, look("p1", "C2/", "C2/100.0"))
	wantMarks(t, marks, "th:C2/100.0/200.0")
}

// A saved place whose conversation the workspace no longer lists opens
// the conversation the start would open with no saved place, with no
// thread, and marks nothing. cmd/slk leaves such a conversation out of
// LastChannelID (paneChannelIn); the thread queued for it finds no
// conversation.
func TestGUI_ASavedPlaceThatIsGoneFallsBack(t *testing.T) {
	app := newTestApp(t, withSize(200, 40))
	app.SetGUI("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 0, "", false)
	calls := wireMarkCapture(t, app)
	var places []string
	app.SetPaneStateRecorder(func(teamID, channelID, threadTS string) {
		places = append(places, teamID+"/"+channelID+"/"+threadTS)
	})
	app.SetStartupLink("CGONE", "100.0", "100.0")
	startAndSettle(t, app, WorkspaceReadyMsg{
		TeamID:        "T1",
		InitialActive: true,
		Channels: []sidebar.ChannelItem{
			{ID: "C1", Name: "general", Type: "channel"},
			{ID: "C2", Name: "random", Type: "channel"},
		},
		LastChannelID: "C2",
	})
	if app.activeChannelID != "C2" || app.threadVisible || app.pendingLinkNav != nil || app.startupLinkNav != nil {
		t.Errorf("came back in %q, thread open %v, navigation still queued %v; want C2 with no thread", app.activeChannelID, app.threadVisible, app.pendingLinkNav != nil || app.startupLinkNav != nil)
	}
	if !slices.Equal(places, []string{"T1/C2/"}) {
		t.Errorf("places saved %v, want the conversation it fell back to", places)
	}
	if allowed := app.EntryMarkAllowed("C2"); len(*calls) != 0 || allowed {
		t.Errorf("marks %v, the fetch may mark C2 %v; want nothing marked", *calls, allowed)
	}
}

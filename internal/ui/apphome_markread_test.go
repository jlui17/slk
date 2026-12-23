package ui

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/ids"
	"github.com/gammons/slk/internal/ui/apphome"
	"github.com/gammons/slk/internal/ui/messages"
)

// marksOf records every mark as read a sends, as "team channel ts".
func marksOf(a *App) *[]string {
	var marks []string
	a.callsIn.MarkRead = func(teamID string, channelID ids.ChannelID, ts ids.MessageTS) core.Msg {
		marks = append(marks, teamID+" "+string(channelID)+" "+string(ts))
		return ChannelMarkedReadMsg{ChannelID: string(channelID)}
	}
	return &marks
}

// arrivesBehindHome is a message from the app arriving in its DM, as the
// socket's handler delivers one: in the cache first, then to the App.
func arrivesBehindHome(a *App, svc *fakeAppHomeService, ts string) {
	msg := messages.MessageItem{TS: ts, UserID: "UBOT", UserName: "Colony", Text: "Your review is ready."}
	svc.dm = append(svc.dm, msg)
	sendAll(a, NewMessageMsg{TeamID: "T1", ChannelID: "D1", Message: msg})
}

// A message that arrives while the Home covers the app's DM stays
// unread. Showing the Messages tab shows it, and marks the DM read up
// to its newest message, as entering a conversation does.
func TestAppHome_MessagesTabShownMarksTheDMRead(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	marks := marksOf(a)
	selectColony(a)
	*marks = nil // the entry's own mark, if it made one
	const behind = "1700000100.000200"
	arrivesBehindHome(a, svc, behind)
	if len(*marks) != 0 || a.pendingChannelMark.ts != "" {
		t.Fatalf("behind the Home: marks %v, staged %q; want none", *marks, a.pendingChannelMark.ts)
	}

	homeKey(a, "m")
	if a.view != ViewChannels {
		t.Fatalf("m left view %v, want the Messages tab", a.view)
	}
	if want := []string{"T1 D1 " + behind}; !slices.Equal(*marks, want) {
		t.Errorf("marks after m showed the Messages tab = %v, want %v", *marks, want)
	}

	// Back to the Home: nothing is shown, nothing is marked.
	*marks = nil
	homeKey(a, "m")
	if a.view != ViewAppHome || len(*marks) != 0 {
		t.Errorf("m back to the Home: view %v, marks %v; want the Home and no mark", a.view, *marks)
	}
}

// The page's Messages tab shows the DM as m does, and marks it read as
// m does.
func TestPageAppHomeTab_MessagesMarksTheDMRead(t *testing.T) {
	a, svc, pageURL := homePageApp(t)
	marks := marksOf(a)
	arrivesBehindHome(a, svc, "1700000100.000200")
	if len(*marks) != 0 {
		t.Fatalf("behind the Home: marks %v, want none", *marks)
	}
	runAll(a, pageAct(t, a, homeTab("t1", "messages")))
	if o := pageOutcomeOf(t, pageURL, "t1"); !strings.HasPrefix(o, "done") {
		t.Fatalf("outcome %q, want done", o)
	}
	if want := []string{"T1 D1 1700000100.000200"}; !slices.Equal(*marks, want) {
		t.Errorf("marks after the page showed the Messages tab = %v, want %v", *marks, want)
	}
}

// slk gui marks a conversation read only for a page's request, as it
// does on entry: the Messages tab shown by anything else marks nothing.
func TestPageAppHomeTab_SlkGUIMarksOnlyForAPage(t *testing.T) {
	a, svc, pageURL := homePageApp(t)
	marks := marksOf(a)
	a.gui.on = true
	arrivesBehindHome(a, svc, "1700000100.000200")

	homeKey(a, "m") // a key is no page's request
	if a.view != ViewChannels || len(*marks) != 0 {
		t.Fatalf("with no page asking: view %v, marks %v; want the Messages tab and no mark", a.view, *marks)
	}
	homeKey(a, "m")
	runAll(a, pageAct(t, a, homeTab("t1", "messages")))
	if o := pageOutcomeOf(t, pageURL, "t1"); !strings.HasPrefix(o, "done") {
		t.Fatalf("outcome %q, want done", o)
	}
	if want := []string{"T1 D1 1700000100.000200"}; !slices.Equal(*marks, want) {
		t.Errorf("marks for a page's request = %v, want %v", *marks, want)
	}
}

// The mark lands on the newest message the pane holds, which is what
// the tab draws: not on a cached row this slk never received (another
// slk writes the same cache), and not on a row Slack does not know as a
// message, an ephemeral or a send still on its way.
func TestAppHome_MessagesTabMarksWhatThePaneHolds(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	marks := marksOf(a)
	selectColony(a)
	const behind = "1700000100.000200"
	arrivesBehindHome(a, svc, behind)
	svc.dm = append(svc.dm, messages.MessageItem{TS: "1700000200.000300", UserID: "UBOT", UserName: "Colony", Text: "Written by another slk."})
	a.messagepane.AppendMessage(messages.MessageItem{TS: "1700000150.000250", UserName: "Colony", Text: "Only you can see this.", Ephemeral: true})
	a.messagepane.AppendMessage(messages.MessageItem{TS: "local:1", UserName: "Robin", Text: "On its way."})
	*marks = nil

	homeKey(a, "m")
	if want := []string{"T1 D1 " + behind}; !slices.Equal(*marks, want) {
		t.Errorf("marks after m showed the Messages tab = %v, want %v, the newest message the pane holds", *marks, want)
	}
}

// homeLoadFails is an app whose Home cannot be read.
type homeLoadFails struct{ *fakeAppHomeService }

func (homeLoadFails) Load(context.Context, string, string) (apphome.Home, error) {
	return apphome.Home{}, errors.New("no answer")
}

// A message that arrives while the Home is loading is behind it. When
// the load fails, or the app turns out to have no Home, the messages
// take the Home's place and are marked read as m marks them.
func TestAppHome_MessagesInPlaceOfAHomeAreMarkedRead(t *testing.T) {
	for _, tc := range []string{"the load fails", "the app has no Home"} {
		t.Run(tc, func(t *testing.T) {
			a, svc, _ := appHomeApp(t)
			if tc == "the load fails" {
				a.SetAppHomeService(homeLoadFails{svc})
			} else {
				svc.home = apphome.Home{AppID: "A00000APP02"}
			}
			marks := marksOf(a)
			_, load := a.Update(ChannelSelectedMsg{ID: "D1", Name: "Colony", Type: "app"})
			if a.view != ViewAppHome {
				t.Fatalf("while the Home loads: view %v, want the Home", a.view)
			}
			const behind = "1700000100.000200"
			arrivesBehindHome(a, svc, behind)
			*marks = nil
			for _, m := range drainCmd(load) {
				sendAll(a, m)
			}
			if a.view != ViewChannels {
				t.Fatalf("view %v, want the messages", a.view)
			}
			if want := []string{"T1 D1 " + behind}; !slices.Equal(*marks, want) {
				t.Errorf("marks once the messages took the Home's place = %v, want %v", *marks, want)
			}
		})
	}
}

// The mark goes to the workspace the Home was opened in, whichever one
// slk has on screen by then.
func TestAppHome_MarkGoesToTheHomesWorkspace(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	marks := marksOf(a)
	selectColony(a)
	const behind = "1700000100.000200"
	arrivesBehindHome(a, svc, behind)
	*marks = nil
	a.activeTeamID = "T2" // another workspace's first ready, which leaves the Home open

	homeKey(a, "m")
	if want := []string{"T1 D1 " + behind}; !slices.Equal(*marks, want) {
		t.Errorf("marks = %v, want %v", *marks, want)
	}
}

// A link in the Home that leads into the app's own DM shows the
// Messages tab, and marks the DM read as m does.
func TestAppHome_HomeLinkIntoTheDMMarksItRead(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	a.setChannelLookupFuncForTest(func(id ids.ChannelID) (string, string, bool) { return "Colony", "app", id == "D1" })
	svc.home.View = []byte(strings.Replace(string(colonyHomeView(t)),
		"https://example.slack.com/archives/C0C6ZMJJT1U/p1791343906925689",
		"https://example.slack.com/archives/D1/p1700000000000100", 1))
	marks := marksOf(a)
	selectColony(a)
	const behind = "1700000100.000200"
	arrivesBehindHome(a, svc, behind)
	*marks = nil

	homeKey(a, "o") // Open review, the first stop
	if a.view != ViewChannels {
		t.Fatalf("view %v, want the Messages tab", a.view)
	}
	if want := []string{"T1 D1 " + behind}; !slices.Equal(*marks, want) {
		t.Errorf("marks after the link showed the Messages tab = %v, want %v", *marks, want)
	}
}

// Slack sends the mark back to the slk that made it. The line that
// shows where the reader had read to stays where it was.
func TestAppHome_OwnMarkComingBackLeavesTheNewLine(t *testing.T) {
	a, svc, _ := appHomeApp(t)
	marksOf(a)
	selectColony(a)
	const behind = "1700000100.000200"
	arrivesBehindHome(a, svc, behind)
	homeKey(a, "m")
	a.messagepane.SetLastReadTS("1700000000.000100")

	sendAll(a, ChannelMarkedRemoteMsg{ChannelID: "D1", TS: behind})
	if got := a.messagepane.LastReadTS(); got != "1700000000.000100" {
		t.Errorf("the pane's read line moved to %q when slk's own mark came back, want it left at 1700000000.000100", got)
	}
}

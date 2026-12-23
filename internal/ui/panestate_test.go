package ui

import (
	"reflect"
	"testing"

	"github.com/gammons/slk/internal/ui/messages"
	"github.com/gammons/slk/internal/ui/sidebar"
)

func newPaneStateTestApp(t *testing.T) (*App, *[]paneReport) {
	t.Helper()
	var got []paneReport
	a := newHarnessApp(t,
		withHarnessSize(200, 60),
		withApp(func(a *App) {
			a.SetPaneStateRecorder(func(teamID, channelID, threadTS string) {
				got = append(got, paneReport{teamID, channelID, threadTS})
			})
		}),
		withWorkspace("T1", sidebar.ChannelItem{ID: "C1", Name: "general", Type: "channel"}),
	)
	return a, &got
}

// TestPaneStateReporting is the headline of the pane-state restore
// feature's write side: every open-state change (channel select, thread
// open, thread close) reaches the recorder exactly once, so the
// persisted row always matches what's on screen.
func TestPaneStateReporting(t *testing.T) {
	a, got := newPaneStateTestApp(t)

	_, _ = a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	_ = a.openThreadPanel(messages.MessageItem{TS: "111.222"}, "C1", "111.222")
	// Replies reloading re-enters setThreadPanel with the same thread;
	// the recorder must not re-fire.
	a.setThreadPanel(messages.MessageItem{TS: "111.222"}, nil, "C1", "111.222")
	a.CloseThread()

	want := []paneReport{
		{"T1", "C1", ""},
		{"T1", "C1", "111.222"},
		{"T1", "C1", ""},
	}
	if !reflect.DeepEqual(*got, want) {
		t.Errorf("reports = %v, want %v", *got, want)
	}
}

// TestPaneStateReportingWorkspaceSwitch: reduceWorkspaceSwitched closes
// the thread panel before reassigning activeTeamID, so the close report
// must carry the OLD workspace with the old channel — recording the new
// workspace against the old workspace's channel would persist a channel
// the new workspace doesn't have.
func TestPaneStateReportingWorkspaceSwitch(t *testing.T) {
	a, got := newPaneStateTestApp(t)

	_, _ = a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	_ = a.openThreadPanel(messages.MessageItem{TS: "111.222"}, "C1", "111.222")
	_, _ = a.Update(WorkspaceSwitchedMsg{
		TeamID:   "T2",
		Channels: []sidebar.ChannelItem{{ID: "C9", Name: "other", Type: "channel"}},
	})
	// The switch queues a ChannelSelectedMsg for the new workspace's
	// restored channel; the test harness delivers it by hand.
	_, _ = a.Update(ChannelSelectedMsg{ID: "C9", Name: "other", Type: "channel"})

	want := []paneReport{
		{"T1", "C1", ""},
		{"T1", "C1", "111.222"},
		{"T1", "C1", ""}, // thread close during the switch: still T1
		{"T2", "C9", ""},
	}
	if !reflect.DeepEqual(*got, want) {
		t.Errorf("reports = %v, want %v", *got, want)
	}
}

// TestPaneStateReportingSkipsEmptyChannel: CloseThread runs before any
// channel is open at boot; an empty channelID must not reach the
// recorder (it would clobber the persisted state being restored).
func TestPaneStateReportingSkipsEmptyChannel(t *testing.T) {
	a := NewApp()
	called := false
	a.SetPaneStateRecorder(func(teamID, channelID, threadTS string) { called = true })
	a.CloseThread()
	if called {
		t.Error("recorder called with no channel open")
	}
}

// TestPaneResumeReporting: the resume reporter sees the same open-state
// changes as the recorder, once each, with the open channel as the
// title, and runs without a recorder installed.
func TestPaneResumeReporting(t *testing.T) {
	type resumeReport struct {
		pane  paneReport
		title string
	}
	var got []resumeReport
	a := newHarnessApp(t,
		withHarnessSize(200, 60),
		withApp(func(a *App) {
			a.SetPaneResumeReporter(func(teamID, channelID, threadTS, title string) {
				got = append(got, resumeReport{paneReport{teamID, channelID, threadTS}, title})
			})
		}),
		withWorkspace("T1", sidebar.ChannelItem{ID: "C1", Name: "general", Type: "channel"}),
	)

	_, _ = a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	_ = a.openThreadPanel(messages.MessageItem{TS: "111.222"}, "C1", "111.222")
	a.setThreadPanel(messages.MessageItem{TS: "111.222"}, nil, "C1", "111.222")
	a.CloseThread()

	want := []resumeReport{
		{paneReport{"T1", "C1", ""}, "#general"},
		{paneReport{"T1", "C1", "111.222"}, "#general"},
		{paneReport{"T1", "C1", ""}, "#general"},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("reports = %v, want %v", got, want)
	}
}

// TestAgentThreadOpenReportsPlaceBeforeRow: every row slk reports carries
// the command that brings slk back to the place it is in, so opening an
// agent's thread hands herdr the place before the thread's first row.
// The other way round, that row carried the command of the place before
// the thread opened, without the thread's link.
func TestAgentThreadOpenReportsPlaceBeforeRow(t *testing.T) {
	var got []string
	a := newHarnessApp(t,
		withHarnessSize(200, 60),
		withApp(func(a *App) {
			a.SetAgentReporter(
				func(agent, displayName, title string, state AgentState, statusMessage string) {
					got = append(got, "row "+agent)
				},
				func(agent, displayName, title, statusMessage string) {},
				func(label string) {},
				func(userID string) (string, bool, bool) { return "Claude", userID == "UBOT", userID == "UBOT" },
			)
			a.SetPaneResumeReporter(func(teamID, channelID, threadTS, title string) {
				got = append(got, "place "+channelID+" "+threadTS)
			})
		}),
		withWorkspace("T1", sidebar.ChannelItem{ID: "C1", Name: "general", Type: "channel"}),
	)

	_, _ = a.Update(ChannelSelectedMsg{ID: "C1", Name: "general", Type: "channel"})
	_ = a.openThreadPanel(messages.MessageItem{TS: "111.222", UserID: "UBOT", Text: "on it"}, "C1", "111.222")

	want := []string{"place C1 ", "place C1 111.222", "row slack-claude"}
	if len(got) < len(want) || !reflect.DeepEqual(got[:len(want)], want) {
		t.Errorf("reports = %q, want them to start %q", got, want)
	}
}

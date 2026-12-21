package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/demo"
	"github.com/gammons/slk/internal/ui"
	"github.com/gammons/slk/internal/ui/presencemenu"
)

// TestFailedStatusChangeShowsWhatSlackHolds picks each presence and DND
// row of the status menu (ctrl+s) against a fake Slack that refuses the
// call. slk changes the status bar before Slack answers; after the
// refusal it must show what Slack still holds, in the status bar and in
// the menu's rows, and toast the failure. End snooze / DND makes two
// calls and has failed only when both were refused.
func TestFailedStatusChangeShowsWhatSlackHolds(t *testing.T) {
	skipDemoTimers(t)
	var mu sync.Mutex
	var calls []string
	var answers map[string]string // by method; any other is refused
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_ = r.ParseForm()
		mu.Lock()
		calls = append(calls, strings.TrimPrefix(r.URL.Path, "/api/")+r.Form.Get("presence"))
		answer, ok := answers[strings.TrimPrefix(r.URL.Path, "/api/")]
		mu.Unlock()
		if !ok {
			answer = `{"ok":false,"error":"fake_refused"}`
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(answer))
	}))
	defer srv.Close()

	type slackState struct {
		presence string
		dnd      bool
	}
	cases := []struct {
		name      string
		holds     slackState // what Slack holds before and after the refused call
		answers   map[string]string
		succeeds  bool   // the change worked: no toast
		filter    string // typed into the menu to pick the row
		wantCalls []string
		wantBar   string   // the status bar's presence or DND segment
		noBar     string   // text the status bar must not show
		wantRows  []string // menu rows that must be there
		noRows    []string // menu rows that must not be there
	}{
		{
			name: "away", holds: slackState{presence: "active"}, filter: "away",
			wantCalls: []string{"users.setPresenceaway"},
			wantBar:   "● Active",
			wantRows:  []string{"✓ Active"}, noRows: []string{"✓ Away", "End snooze / DND"},
		},
		{
			name: "active", holds: slackState{presence: "away"}, filter: "active",
			wantCalls: []string{"users.setPresenceauto"},
			wantBar:   "○ Away",
			wantRows:  []string{"✓ Away"}, noRows: []string{"✓ Active", "End snooze / DND"},
		},
		{
			name: "snooze", holds: slackState{presence: "active"}, filter: "20",
			wantCalls: []string{"dnd.setSnooze"},
			wantBar:   "● Active",
			wantRows:  []string{"✓ Active"}, noRows: []string{"End snooze / DND"},
		},
		{
			name: "end snooze", holds: slackState{presence: "active", dnd: true}, filter: "end",
			wantCalls: []string{"dnd.endSnooze", "dnd.endDnd"},
			wantBar:   "🌙 DND",
			wantRows:  []string{"End snooze / DND"}, noRows: []string{"✓ Active"},
		},
		{
			// A plain snooze: once endSnooze ends it, endDnd finds no
			// DND to end.
			name: "end snooze, endDnd not_in_dnd", holds: slackState{presence: "active", dnd: true}, filter: "end",
			answers: map[string]string{
				"dnd.endSnooze": `{"ok":true,"dnd_enabled":false,"snooze_enabled":false}`,
				"dnd.endDnd":    `{"ok":false,"error":"not_in_dnd"}`,
			},
			succeeds:  true,
			wantCalls: []string{"dnd.endSnooze", "dnd.endDnd"},
			wantBar:   "● Active",
			wantRows:  []string{"✓ Active"}, noRows: []string{"End snooze / DND"},
		},
		{
			// Scheduled DND: no snooze to end, endDnd ends the session.
			name: "end DND, endSnooze refused", holds: slackState{presence: "active", dnd: true}, filter: "end",
			answers:   map[string]string{"dnd.endDnd": `{"ok":true}`},
			succeeds:  true,
			wantCalls: []string{"dnd.endSnooze", "dnd.endDnd"},
			wantBar:   "● Active",
			wantRows:  []string{"✓ Active"}, noRows: []string{"End snooze / DND"},
		},
		{
			// A custom status is shown only once Slack's event says so,
			// so a refused one never shows.
			name: "working from home", holds: slackState{presence: "active"}, filter: "home",
			wantCalls: []string{"users.profile.set"},
			wantBar:   "● Active", noBar: "Working from home",
			wantRows: []string{"✓ Active"}, noRows: []string{"✓ Working from home", "Clear status"},
		},
	}
	bars := []string{"● Active", "○ Away", "🌙 DND"}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			mu.Lock()
			calls, answers = nil, tc.answers
			mu.Unlock()

			d, err := demo.New("hero", time.Now())
			if err != nil {
				t.Fatal(err)
			}
			app := ui.NewApp()
			d.Install(app)
			deliverDemo(t, app, tea.WindowSizeMsg{Width: 200, Height: 40}, 0)
			for _, msg := range d.StartupMsgs() {
				deliverDemo(t, app, msg, 0)
			}

			wctx := &WorkspaceContext{Client: newTestClient(t, srv), TeamID: "T0LUMEN", UserID: "USELF"}
			wctx.selfStatus.SetPresence(tc.holds.presence)
			if tc.holds.dnd {
				wctx.selfStatus.SetDND(true, time.Now().Add(time.Hour))
			}
			st := wctx.selfStatus.Snapshot()
			deliverDemo(t, app, ui.StatusChangeMsg{TeamID: wctx.TeamID, Presence: st.Presence, DNDEnabled: st.DNDEnabled, DNDEndTS: st.DNDEndTS}, 0)

			// A copy of the switch in main.go's setStatus (a closure in
			// run() the test cannot reach), run in line so the test can
			// hand what it sends to the app. The End snooze arm's result
			// and the failure path are the real helpers.
			var sent []tea.Msg
			send := sendFunc(func(msg tea.Msg) { sent = append(sent, msg) })
			app.SetPresenceService(core.NewPresenceService(func(action core.PresenceAction, minutes int) {
				ctx := context.Background()
				var err error
				switch action {
				case presencemenu.ActionSetActive:
					err = wctx.Client.SetUserPresence(ctx, "auto")
				case presencemenu.ActionSetAway:
					err = wctx.Client.SetUserPresence(ctx, "away")
				case presencemenu.ActionSnooze:
					_, err = wctx.Client.SetSnooze(ctx, minutes)
				case presencemenu.ActionSetWFH:
					err = wctx.Client.SetCustomStatus(ctx, "Working from home", ":house:", presencemenu.EndOfDay(time.Now()))
				case presencemenu.ActionEndDND:
					_, snoozeErr := wctx.Client.EndSnooze(ctx)
					dndErr := wctx.Client.EndDND(ctx)
					err = endDNDError(snoozeErr, dndErr)
				default:
					t.Fatalf("unexpected action %v", action)
				}
				if err != nil {
					reportStatusChangeFailure(send, wctx, err)
				}
			}, nil, nil, nil))

			pressCtrlS(t, app)
			for _, r := range tc.filter {
				deliverDemo(t, app, tea.KeyPressMsg{Code: r, Text: string(r)}, 0)
			}
			deliverDemo(t, app, tea.KeyPressMsg{Code: tea.KeyEnter}, 0)
			for _, msg := range sent {
				deliverDemo(t, app, msg, 0)
			}

			mu.Lock()
			gotCalls := append([]string(nil), calls...)
			mu.Unlock()
			if strings.Join(gotCalls, " ") != strings.Join(tc.wantCalls, " ") {
				t.Fatalf("Slack calls = %v, want %v", gotCalls, tc.wantCalls)
			}

			frame := strings.TrimRight(ansi.Strip(app.View().Content), "\n ")
			bar := frame[strings.LastIndex(frame, "\n")+1:]
			if toast := strings.Contains(bar, "Status change failed"); toast == tc.succeeds {
				t.Errorf("failure toast %v, want %v: %q", toast, !tc.succeeds, bar)
			}
			var shown []string
			for _, b := range bars {
				if strings.Contains(bar, b) {
					shown = append(shown, b)
				}
			}
			if len(shown) != 1 || shown[0] != tc.wantBar {
				t.Errorf("status bar shows %q after Slack answered, want %q: %q", shown, tc.wantBar, bar)
			}
			if tc.noBar != "" && strings.Contains(bar, tc.noBar) {
				t.Errorf("status bar shows %q after Slack refused: %q", tc.noBar, bar)
			}

			pressCtrlS(t, app)
			menu := ansi.Strip(app.View().Content)
			for _, row := range tc.wantRows {
				if !strings.Contains(menu, row) {
					t.Errorf("menu after the answer has no %q row", row)
				}
			}
			for _, row := range tc.noRows {
				if strings.Contains(menu, row) {
					t.Errorf("menu after the answer has a %q row", row)
				}
			}
		})
	}
}

func pressCtrlS(t *testing.T, app *ui.App) {
	t.Helper()
	deliverDemo(t, app, tea.KeyPressMsg{Code: 's', Mod: tea.ModCtrl}, 0)
}

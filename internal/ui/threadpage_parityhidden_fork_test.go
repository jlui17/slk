package ui

import (
	"context"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/appshortcuts"
)

// The rows of TestPageDoesWhatTheKeyDoes for a key on a message while a
// view hides the conversation (hiddenpane_fork.go, target.js): the
// terminal swallows the key, and the page sends nothing; were it to send
// the action, slk refuses it, since it shows no conversation (pageNotice),
// and calls nothing. One row per message action the page has, under each
// view that fills the messages slot. Each acts on a message it could act
// on in the conversation, so only pageNotice refuses it: D and E on the
// reader's own 5.0, the rest on Nadia's 1.0, and slk reaches the
// workspace's apps for `.` (reachApps).
func hiddenPaneRows() []parityGroup {
	views := []struct {
		name string
		show func(w *parityWorld)
	}{
		{"Threads", func(w *parityWorld) { w.showViewByKey(func(a *App) { a.sidebar.SelectThreadsRow() }) }},
		{"Drafts", func(w *parityWorld) { w.showViewByKey(func(a *App) { a.sidebar.SelectDraftsRow() }) }},
		{"Activity", func(w *parityWorld) { w.showViewByKey(func(a *App) { a.sidebar.SelectActivityRow() }) }},
	}
	keys := []struct {
		key  rune
		typ  string
		args any
	}{
		{'U', gui.ActionMarkUnread, &gui.MarkUnread{}},
		{'D', gui.ActionDelete, &gui.Delete{}},       // on the reader's own message
		{'E', gui.ActionBeginEdit, &gui.BeginEdit{}}, // on the reader's own message
		{'r', gui.ActionReact, &gui.React{Emoji: "tada"}},
		{'y', gui.ActionCopy, &gui.Copy{What: "text"}},
		{'K', gui.ActionProfile, &gui.ProfileOf{}},
		{'.', gui.ActionShortcutList, &struct{}{}},
	}
	var groups []parityGroup
	for _, v := range views {
		var rows []parityRow
		for _, k := range keys {
			if v.name == "Activity" && (k.key == 'U' || k.key == 'y') {
				continue // the Activity view's own keys: its card's read state and text
			}
			ts := "1.0"
			if k.key == 'D' || k.key == 'E' {
				ts = "5.0"
			}
			rows = append(rows, parityRow{name: string(k.key) + " on the hidden message", outcome: gui.Refused,
				setup: func(w *parityWorld) {
					w.reachApps()
					w.selectIn(false, ts)
					v.show(w)
				},
				key:  func(w *parityWorld) { w.key(keyPress(k.key)) },
				page: func(w *parityWorld) string { return w.act(k.typ, onChannelOf(ts), k.args) }})
		}
		groups = append(groups, parityGroup{"Under the " + v.name + " view", rows})
	}
	return append(groups, homeHiddenRows(keys))
}

// homeHiddenRows: an app's Home hides its direct message's messages, and
// the terminal swallows a key on the one selected behind it (homeSwallows),
// b, F and x as much as the keys every view swallows. Each key acts on a
// message it would act on in the conversation: b on the app's 599.0, which
// has buttons, the rest on the reader's own 600.0, which has a link preview.
func homeHiddenRows(keys []struct {
	key  rune
	typ  string
	args any
}) parityGroup {
	keys = append(keys, []struct {
		key  rune
		typ  string
		args any
	}{
		{'b', gui.ActionPress, &gui.Press{Index: 0, Block: "card3", Action: "verify"}},
		{'F', gui.ActionForward, &gui.ForwardTo{To: "C2"}},
		{'x', gui.ActionRemovePreview, &gui.RemovePreview{Preview: 1, URL: "https://example.com/kiosk"}},
	}...)
	var rows []parityRow
	for _, k := range keys {
		ts := "600.0"
		if k.key == 'b' {
			ts = "599.0"
		}
		rows = append(rows, parityRow{name: string(k.key) + " on the hidden message", outcome: gui.Refused,
			setup: func(w *parityWorld) {
				w.reachApps()
				w.openHome()
				w.app.messagepane.SelectByTS(ts)
				if m, ok := w.app.messagepane.SelectedMessage(); !ok || m.TS != ts || w.app.view != ViewAppHome {
					w.t.Fatalf("the Home is not over %s: view %v, selected %q", ts, w.app.view, m.TS)
				}
			},
			key: func(w *parityWorld) { w.key(keyPress(k.key)) },
			page: func(w *parityWorld) string {
				target, args := gui.Target{TeamID: "T1", ChannelID: "D5", MessageTS: ts}, k.args
				if p, ok := args.(*gui.Press); ok { // the buttons as the page drew them
					m, _ := w.app.pageMessage(target)
					drawn := *p
					drawn.Drawn = gui.ButtonsDrawn(m)
					args = &drawn
				}
				return w.act(k.typ, target, args)
			}})
	}
	return parityGroup{"Under an app's Home", rows}
}

// parityShortcuts is the workspace's apps in Slack: one message shortcut,
// and every list and run recorded.
type parityShortcuts struct {
	fakeShortcutService
	o *parityOutside
}

func (f *parityShortcuts) List(ctx context.Context, teamID string) ([]appshortcuts.Shortcut, error) {
	f.o.note("shortcuts.list %s", teamID)
	return f.fakeShortcutService.List(ctx, teamID)
}

func (f *parityShortcuts) Run(ctx context.Context, teamID string, s appshortcuts.Shortcut, channelID, messageTS, token string) error {
	f.o.note("shortcut run %s %s %s %s", teamID, s.ActionID, channelID, messageTS)
	return f.fakeShortcutService.Run(ctx, teamID, s, channelID, messageTS, token)
}

// reachApps gives slk the workspace's apps, so `.` would list their
// shortcuts.
func (w *parityWorld) reachApps() {
	w.app.SetAppShortcutService(&parityShortcuts{fakeShortcutService{shortcuts: []appshortcuts.Shortcut{colonyAnnotate}}, w.out})
}

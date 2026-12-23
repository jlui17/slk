package ui

import (
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"
)

// While an app's Home is loading, Esc moves the keyboard to the channel
// list and every other key of the Home does nothing: none of them is
// left to normal mode, where m starts "set mark".
func TestAppHome_LoadingTakesNoOtherKey(t *testing.T) {
	keys := map[string]tea.KeyPressMsg{
		"up": {Code: tea.KeyUp}, "down": {Code: tea.KeyDown},
		"pgup": {Code: tea.KeyPgUp}, "pgdown": {Code: tea.KeyPgDown},
		"ctrl+u": {Code: 'u', Mod: tea.ModCtrl}, "ctrl+d": {Code: 'd', Mod: tea.ModCtrl},
	}
	for _, k := range []string{"m", "j", "k", "enter", "o", "O", "g", "G"} {
		keys[k] = shortcutKey(k)
	}
	for name, k := range keys {
		t.Run(name, func(t *testing.T) {
			a, svc, opened := appHomeApp(t)
			a.Update(ChannelSelectedMsg{ID: "D1", Name: "Colony", Type: "app"}) // the load is never run
			before := ansi.Strip(a.View().Content)
			if !strings.Contains(before, "Loading Colony's Home") {
				t.Fatalf("the Home is not loading:\n%s", before)
			}
			toasts := sendAll(a, k)
			after := ansi.Strip(a.View().Content)
			if after != before {
				t.Errorf("the screen changed:\n%s", after)
			}
			if a.pendingMark || a.view != ViewAppHome || a.focusedPanel != PanelMessages || a.mode != ModeNormal {
				t.Errorf("pendingMark %v, view %v, focus %v, mode %v", a.pendingMark, a.view, a.focusedPanel, a.mode)
			}
			if len(toasts) != 0 || len(svc.clicks) != 0 || len(*opened) != 0 {
				t.Errorf("toasts %v, clicks %v, opened %v", toasts, svc.clicks, *opened)
			}
		})
	}
}

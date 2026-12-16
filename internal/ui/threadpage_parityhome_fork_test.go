package ui

import (
	"context"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/ui/apphome"
)

// The rows of TestPageDoesWhatTheKeyDoes for an app's Home that the app
// redraws: what Enter does in the terminal after the redraw, and what the
// page's press does with what it drew before it.

// parityHome is the app's Home in Slack: the view Load gives, and every
// click recorded.
type parityHome struct {
	o    *parityOutside
	view []byte
}

func (f parityHome) Load(context.Context, string, string) (apphome.Home, error) {
	return apphome.Home{AppID: "A00000APP01", TeamID: "T1", Enabled: true, MessagesTab: true, View: f.view}, nil
}

func (f parityHome) Opened(context.Context, string, string, string) error {
	f.o.note("apphome opened")
	return nil
}

func (f parityHome) Click(_ context.Context, team string, c apphome.Click) error {
	f.o.note("apphome click %s view=%s %s", team, c.ViewID, c.Action)
	return nil
}

// openHome shows the app's direct message D5 on its Home tab, the focus
// in the messages pane, as Enter on its sidebar row leaves it.
func (w *parityWorld) openHome() {
	w.app.SetAppHomeService(parityHome{o: w.out, view: colonyHomeView(w.t)})
	w.drain(func() tea.Msg { return ChannelSelectedMsg{ID: "D5", Name: "Pilot", Type: "app"} })
	w.app.focusedPanel = PanelMessages
}

// redrawHome is the app publishing its Home again with view.
func (w *parityWorld) redrawHome(view []byte) {
	w.drain(func() tea.Msg { return AppViewMsg{TeamID: "T1", Updated: true, View: view} })
}

var theHomeDM = gui.Target{TeamID: "T1", ChannelID: "D5"}

// homeRedrawRows: the app redraws the button the page's question asked
// about, and a press after a redraw.
func homeRedrawRows() []parityGroup {
	return []parityGroup{{"An app's Home the app redraws", []parityRow{
		{
			name:  "a confirmed press of a button the app redrew under its question sends nothing",
			setup: (*parityWorld).openHome,
			key: func(w *parityWorld) {
				for range 4 {
					w.key(shortcutKey("j"))
				}
				w.key(kEnter) // the question
				w.redrawHome(redrawnHome(w.t))
				w.key(kEnter) // asks again, in the new words
			},
			page: func(w *parityWorld) string {
				view, asked := homeStop(w.t, w.app, 4)
				w.redrawHome(redrawnHome(w.t))
				return w.act(gui.ActionAppHomePress, theHomeDM, &gui.AppHomePress{View: view, Block: asked.BlockID, Action: asked.ActionID, Drawn: asked.Drawn, Confirmed: true})
			},
			outcome: gui.Refused,
		},
		{
			name:  "a confirmed press after the redraw presses the button as the app redrew it",
			setup: (*parityWorld).openHome,
			key: func(w *parityWorld) {
				w.redrawHome(redrawnHome(w.t))
				for range 4 {
					w.key(shortcutKey("j"))
				}
				w.key(kEnter, kEnter) // the question in the new words, and its yes
			},
			page: func(w *parityWorld) string {
				w.redrawHome(redrawnHome(w.t))
				view, asked := homeStop(w.t, w.app, 4)
				return w.act(gui.ActionAppHomePress, theHomeDM, &gui.AppHomePress{View: view, Block: asked.BlockID, Action: asked.ActionID, Drawn: asked.Drawn, Confirmed: true})
			},
		},
	}}}
}

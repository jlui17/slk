package ui

import (
	"encoding/json"
	"errors"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/settings"
)

// The page's Settings (docs/fork.md, "Settings"): the page reads the
// settings from the server (GET settings, which asks the resolver), and
// writes through the four actions here. slk checks each write against
// the list of settings and the theme files' rules; the page decides
// nothing.

// SetSettings wires the one lookup of the settings the page's Settings
// can change (internal/settings).
func (a *App) SetSettings(r *settings.Resolver) {
	a.threadPage.settings = r
	if a.threadPage.server != nil {
		a.threadPage.server.SetSettings(r)
	}
}

// settingsAreNoPlace is why a write of a setting takes any place
// counter.
const settingsAreNoPlace = "a setting and a theme file are none of slk's place, and slk's moves do not change them"

// settingsOutcome is where a write of the setting key stands after err:
// done, refused with the registry's sentence, or failed when the cache
// did not take it. Done carries the setting's row as it is now, so the
// page shows it (its value, Changed, Reset) in the commit that settles
// the request: Reset has a key cap, and a cap that came or went with a
// later read would be a key that changed with no act of the reader's.
func settingsOutcome(r *settings.Resolver, key string, err error) pageOutcome {
	var refusal *settings.Refusal
	switch {
	case err == nil:
		return pageOutcome{Outcome: gui.Outcome{State: gui.Done, Made: gui.PageSettingJSON(r, key)}}
	case errors.As(err, &refusal):
		return refused(refusal.Why)
	}
	return pageOutcome{Outcome: gui.Outcome{State: gui.Failed, Reason: "slk could not save the setting. Nothing changed."}}
}

// applySetting does at once what this slk can for the setting key, as
// it is now: the Direct Messages' order. The theme and the look are the
// page's to draw, and the time format is read when slk starts.
func (a *App) applySetting(key string) {
	if key != settings.SortDMsByRecency {
		return
	}
	if v, err := a.threadPage.settings.Effective(key); err == nil {
		a.sidebar.SetSortDMsByRecency(v.Value == "true")
	}
}

// pageSetSetting makes a setting the value the reader chose in Settings.
func (a *App) pageSetSetting(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.SetSetting)
	r := a.threadPage.settings
	if r == nil {
		return nil, refused("This slk has no settings.")
	}
	err := r.Set(args.Key, args.Value)
	if err == nil {
		a.applySetting(args.Key)
	}
	return nil, settingsOutcome(r, args.Key, err)
}

// pageResetSetting takes the reader's change of a setting away.
func (a *App) pageResetSetting(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.ResetSetting)
	r := a.threadPage.settings
	if r == nil {
		return nil, refused("This slk has no settings.")
	}
	err := r.Reset(args.Key)
	if err == nil {
		a.applySetting(args.Key)
	}
	return nil, settingsOutcome(r, args.Key, err)
}

// pageAddTheme saves the theme file the reader chose into slk's own
// folder, when it is one slk would load from there. The outcome carries
// the theme, so the page shows its tile and puts the cursor on it in
// the commit that settles the request: a tile that came later, from the
// page's next read of the themes, would move the reader's keys with no
// act of his behind it. Its css stays behind: the page reads the whole
// theme before it can be chosen.
func (a *App) pageAddTheme(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.AddThemeFile)
	theme, why := gui.AddTheme(args.File, []byte(args.Text))
	if why != "" {
		return nil, refused(why)
	}
	theme.CSS = ""
	made, _ := json.Marshal(theme)
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done, Made: string(made)}}
}

// pageRemoveTheme deletes a file from slk's own folder of theme files.
// When the theme setting names the theme that went, its row goes too:
// the setting has its default again, not a value that is not there.
// The outcome carries the theme setting's row as it is then.
func (a *App) pageRemoveTheme(act gui.Action) (tea.Cmd, pageOutcome) {
	args := act.Args.(*gui.RemoveThemeFile)
	if why := gui.RemoveTheme(args.File); why != "" {
		return nil, refused(why)
	}
	made := ""
	if r := a.threadPage.settings; r != nil {
		if v, err := r.Effective(settings.PageTheme); err == nil && v.Unavailable != "" && v.Unavailable+".json" == args.File {
			_ = r.Reset(settings.PageTheme)
		}
		made = gui.PageSettingJSON(r, settings.PageTheme)
	}
	return nil, pageOutcome{Outcome: gui.Outcome{State: gui.Done, Made: made}}
}

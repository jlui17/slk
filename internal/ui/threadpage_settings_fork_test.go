package ui

import (
	"encoding/json"
	"html"
	"io"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	tea "charm.land/bubbletea/v2"

	"github.com/gammons/slk/internal/core"
	"github.com/gammons/slk/internal/gui"
	"github.com/gammons/slk/internal/settings"
	"github.com/gammons/slk/internal/ui/sidebar"
)

// settingRows is the changed settings in memory, as the cache keeps
// them.
type settingRows map[string]string

func (s settingRows) SettingOverrides() (map[string]string, error) { return maps.Clone(s), nil }
func (s settingRows) SetSettingOverride(key, value string) error   { s[key] = value; return nil }
func (s settingRows) ResetSettingOverride(key string) error        { delete(s, key); return nil }

// settingsApp is listApp with Settings wired: its rows, with config.toml
// saying the Direct Messages are A to Z, and slk's own themes folder,
// which holds nothing.
func settingsApp(t *testing.T) (app *App, pageURL string, rows settingRows, themes string) {
	t.Helper()
	cfg := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", cfg)
	t.Setenv(gui.ThemesEnv, "")
	reads := &listReads{state: map[string]core.ReadState{"D2": {HasUnread: true}}}
	app, pageURL = listApp(t, reads,
		sidebar.ChannelItem{ID: "C1", Name: "kiosk-app", Type: "channel"},
		sidebar.ChannelItem{ID: "D1", Name: "Ada Brennan", Type: "dm"},
		sidebar.ChannelItem{ID: "D2", Name: "Zeno Park", Type: "dm"},
	)
	rows = settingRows{}
	r, err := settings.NewResolver(rows, map[string]string{settings.TimestampFormat: "3:04 PM", settings.SortDMsByRecency: "false"})
	if err != nil {
		t.Fatal(err)
	}
	r.Allow(settings.PageTheme, gui.PageThemeIDs)
	app.SetSettings(r)
	return app, pageURL, rows, filepath.Join(cfg, "slk", "page-themes")
}

func settingAct(typ, id string, args any) gui.Action {
	return gui.Action{Type: typ, ID: id, Args: args}
}

// A setting the page writes is checked against the registry, kept in
// the store, and shown by GET settings; a reset takes it away. The
// request names no workspace, conversation or place.
func TestPageSetSetting_WritesWhatTheRegistryAllows(t *testing.T) {
	app, pageURL, rows, _ := settingsApp(t)

	pageAct(t, app, settingAct(gui.ActionSetSetting, "s1", &gui.SetSetting{Key: settings.PageLook, Value: "slk"}))
	if got := pageOutcomeOf(t, pageURL, "s1"); got != "done " {
		t.Errorf("the look: outcome %q, want done", got)
	}
	// The outcome carries the row as it is now: the page shows Changed
	// and Reset in the commit that settles the request.
	if made := madeSetting(t, pageURL, "s1"); made.Key != settings.PageLook || made.Value != "slk" || made.Source != settings.FromOverride {
		t.Errorf("the look: the outcome's row is %+v; want the look slk, an override", made)
	}
	if rows[settings.PageLook] != "slk" {
		t.Errorf("the store holds %v; want the look slk", rows)
	}
	resp, err := http.Get(pageURL + "settings")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if !strings.Contains(string(body), `"key":"page.look"`) || !strings.Contains(string(body), `"value":"slk","source":"override"`) {
		t.Errorf("GET settings does not show the change: %s", body)
	}

	for id, c := range map[string]struct {
		args *gui.SetSetting
		why  string
	}{
		"s2": {&gui.SetSetting{Key: "claude_code.permission_mode", Value: "bypassPermissions"}, `Settings has no setting named "claude_code.permission_mode".`},
		"s3": {&gui.SetSetting{Key: settings.PageLook, Value: "t4"}, `Look cannot be "t4".`},
		"s4": {&gui.SetSetting{Key: settings.PageTheme, Value: "no-such-theme"}, `Theme cannot be "no-such-theme".`},
		"s5": {&gui.SetSetting{}, `Settings has no setting named "".`},
	} {
		pageAct(t, app, settingAct(gui.ActionSetSetting, id, c.args))
		if got := pageOutcomeOf(t, pageURL, id); got != "refused "+c.why {
			t.Errorf("%+v: outcome %q, want refused %s", c.args, got, c.why)
		}
	}
	if len(rows) != 1 {
		t.Errorf("the refused writes left %v", rows)
	}

	pageAct(t, app, settingAct(gui.ActionResetSetting, "s6", &gui.ResetSetting{Key: settings.PageLook}))
	if got := pageOutcomeOf(t, pageURL, "s6"); got != "done " || len(rows) != 0 {
		t.Errorf("the reset: outcome %q, rows %v", got, rows)
	}
	if made := madeSetting(t, pageURL, "s6"); made.Key != settings.PageLook || made.Value != "t3" || made.Source != settings.FromDefault {
		t.Errorf("the reset: the outcome's row is %+v; want the look t3, the default", made)
	}
	// A value that is what Reset gives leaves no override, and the
	// outcome's row says so: Reset goes in the same commit.
	pageAct(t, app, settingAct(gui.ActionSetSetting, "s8", &gui.SetSetting{Key: settings.PageMode, Value: "dark"}))
	pageAct(t, app, settingAct(gui.ActionSetSetting, "s9", &gui.SetSetting{Key: settings.PageMode, Value: "system"}))
	if a, b := madeSetting(t, pageURL, "s8"), madeSetting(t, pageURL, "s9"); a.Value != "dark" || a.Source != settings.FromOverride || b.Value != "system" || b.Source != settings.FromDefault || len(rows) != 0 {
		t.Errorf("the mode set to dark and back: rows %+v then %+v, store %v", a, b, rows)
	}
	pageAct(t, app, settingAct(gui.ActionResetSetting, "s7", &gui.ResetSetting{Key: "gui.port"}))
	if got := pageOutcomeOf(t, pageURL, "s7"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("a reset of what is no setting: outcome %q, want refused", got)
	}
}

// The Direct Messages' order is one state: Settings changes the
// sidebar's order at once and keeps it, the control on the list's
// header keeps its choice the same way, and a reset gives config.toml's
// order back.
func TestPageSetSetting_TheDMOrderIsTheSidebarsAndIsKept(t *testing.T) {
	app, pageURL, rows, _ := settingsApp(t)
	if got := dmRows(t, app); got != "az D1 D2" {
		t.Fatalf("before: %s, want az D1 D2", got)
	}
	pageAct(t, app, settingAct(gui.ActionSetSetting, "o1", &gui.SetSetting{Key: settings.SortDMsByRecency, Value: "true"}))
	if got := dmRows(t, app); got != "recent D2 D1" || rows[settings.SortDMsByRecency] != "true" {
		t.Errorf("Recent first in Settings: list %s, rows %v", got, rows)
	}
	pageAct(t, app, settingAct(gui.ActionResetSetting, "o2", &gui.ResetSetting{Key: settings.SortDMsByRecency}))
	if got := dmRows(t, app); got != "az D1 D2" || len(rows) != 0 {
		t.Errorf("after Reset: list %s, rows %v; want config.toml's A to Z and no row", got, rows)
	}

	// The control on the list's header.
	pageAct(t, app, dmOrder("o3", "T1", true))
	if got := pageOutcomeOf(t, pageURL, "o3"); got != "done " || rows[settings.SortDMsByRecency] != "true" {
		t.Errorf("the header's control: outcome %q, rows %v; want its choice kept", got, rows)
	}
	pageAct(t, app, dmOrder("o4", "T1", false))
	if _, kept := rows[settings.SortDMsByRecency]; kept {
		t.Errorf("back to config.toml's order: rows %v; want no row", rows)
	}
}

// A click on the terminal's own sort control is kept as the page's is,
// so Settings shows it and the next slk starts with it.
func TestTerminalDMSortClick_IsKeptAsTheSetting(t *testing.T) {
	app, _, rows, _ := settingsApp(t)
	app.View()
	x, y := -1, -1
	for row := 0; row < 50 && x < 0; row++ {
		for col := 0; col < 60; col++ {
			if app.sidebar.HitTestSectionSort(row, col) {
				x, y = col+app.layout.RailWidth()+1, row+1
				break
			}
		}
	}
	if x < 0 {
		t.Fatal("the sidebar draws no sort control")
	}
	app.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseLeft})
	if got := dmRows(t, app); got != "recent D2 D1" || rows[settings.SortDMsByRecency] != "true" {
		t.Errorf("a click on the control: list %s, rows %v; want recent first, kept", got, rows)
	}
	app.Update(tea.MouseClickMsg{X: x, Y: y, Button: tea.MouseLeft})
	if _, kept := rows[settings.SortDMsByRecency]; kept || dmRows(t, app) != "az D1 D2" {
		t.Errorf("a second click: list %s, rows %v; want config.toml's A to Z and no row", dmRows(t, app), rows)
	}
}

// Add saves a theme file slk would load into slk's own folder and
// refuses any other with the reason; Remove deletes one there, and
// with it the theme setting's row when it named that theme.
// madeSetting is the setting's row the outcome of the request id
// carries.
func madeSetting(t *testing.T, pageURL, id string) gui.PageSetting {
	t.Helper()
	var made gui.PageSetting
	m := regexp.MustCompile(`<i data-id="` + id + `" [^>]*data-made="([^"]*)"`).FindStringSubmatch(pageThread(t, pageURL))
	if m == nil || json.Unmarshal([]byte(html.UnescapeString(m[1])), &made) != nil {
		t.Fatalf("the outcome of %s carries no setting: %q", id, m)
	}
	return made
}

func TestPageAddAndRemoveTheme(t *testing.T) {
	app, pageURL, rows, themes := settingsApp(t)
	const night = `{"name": "Night", "appearance": "dark", "colors": {"canvas": "#101820", "text": "#e6edf3"}}`

	pageAct(t, app, settingAct(gui.ActionAddTheme, "a1", &gui.AddThemeFile{File: "night.json", Text: night}))
	if got := pageOutcomeOf(t, pageURL, "a1"); got != "done " {
		t.Fatalf("Add: outcome %q, want done", got)
	}
	if got, err := os.ReadFile(filepath.Join(themes, "night.json")); err != nil || string(got) != night {
		t.Errorf("the saved file: %q %v", got, err)
	}
	// The outcome carries the theme, for the page to show its tile in
	// the commit that settles the request.
	var made gui.PageTheme
	m := regexp.MustCompile(`<i data-id="a1" [^>]*data-made="([^"]*)"`).FindStringSubmatch(pageThread(t, pageURL))
	if m == nil || json.Unmarshal([]byte(html.UnescapeString(m[1])), &made) != nil {
		t.Fatalf("Add: the outcome carries no theme: %q", m)
	}
	if made.ID != "night" || made.Name != "Night" || made.Appearance != "dark" || made.Vars["--ground"] != "#101820" || made.Origin != gui.ThemeInSlk || made.Path != filepath.Join(themes, "night.json") || made.CSS != "" {
		t.Errorf("Add: the outcome's theme is %+v", made)
	}
	pageAct(t, app, settingAct(gui.ActionAddTheme, "a2", &gui.AddThemeFile{File: "night.json", Text: night}))
	if got := pageOutcomeOf(t, pageURL, "a2"); got != "refused slk already has a theme from a file named night.json (Night). Remove it first, or rename this file." {
		t.Errorf("Add of a name slk has: outcome %q", got)
	}
	pageAct(t, app, settingAct(gui.ActionAddTheme, "a3", &gui.AddThemeFile{File: "broken.json", Text: "{"}))
	if got := pageOutcomeOf(t, pageURL, "a3"); got != "refused Its JSON does not parse." {
		t.Errorf("Add of a broken file: outcome %q", got)
	}
	pageAct(t, app, settingAct(gui.ActionAddTheme, "a4", &gui.AddThemeFile{}))
	if got := pageOutcomeOf(t, pageURL, "a4"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("Add with no file: outcome %q, want refused", got)
	}

	// The added theme can be chosen, and removing it takes the choice
	// away with it.
	pageAct(t, app, settingAct(gui.ActionSetSetting, "a5", &gui.SetSetting{Key: settings.PageTheme, Value: "night"}))
	if rows[settings.PageTheme] != "night" {
		t.Fatalf("choosing the added theme: rows %v, outcome %q", rows, pageOutcomeOf(t, pageURL, "a5"))
	}
	pageAct(t, app, settingAct(gui.ActionRemoveTheme, "a6", &gui.RemoveThemeFile{File: "../night.json"}))
	if got := pageOutcomeOf(t, pageURL, "a6"); !strings.HasPrefix(got, "refused ") {
		t.Errorf("Remove of a path: outcome %q, want refused", got)
	}
	pageAct(t, app, settingAct(gui.ActionRemoveTheme, "a7", &gui.RemoveThemeFile{File: "night.json"}))
	if got := pageOutcomeOf(t, pageURL, "a7"); got != "done " {
		t.Errorf("Remove: outcome %q, want done", got)
	}
	if _, err := os.Lstat(filepath.Join(themes, "night.json")); !os.IsNotExist(err) {
		t.Errorf("the file is still there: %v", err)
	}
	if _, kept := rows[settings.PageTheme]; kept {
		t.Errorf("the theme setting still names the removed theme: %v", rows)
	}
}

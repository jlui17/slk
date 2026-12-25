package gui

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/gammons/slk/internal/settings"
)

// The page's Settings (settings.js; docs/fork.md, "Settings"). The page
// reads every setting with GET settings, which asks the resolver as the
// request arrives, so it shows another slk's write too; it writes with
// the four actions below, which slk checks against the list of settings
// (internal/settings) and the theme files' rules (pagethemes.go).
const (
	// ActionSetSetting makes Value the setting Key's.
	ActionSetSetting = "set-setting"
	// ActionResetSetting takes the reader's change of the setting Key
	// away.
	ActionResetSetting = "reset-setting"
	// ActionAddTheme saves a theme file the reader chose into slk's own
	// folder of theme files.
	ActionAddTheme = "add-theme"
	// ActionRemoveTheme deletes a file from slk's own folder of theme
	// files.
	ActionRemoveTheme = "remove-theme"
)

// SetSetting is ActionSetSetting's fields.
type SetSetting struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// ResetSetting is ActionResetSetting's fields.
type ResetSetting struct {
	Key string `json:"key"`
}

// AddThemeFile is ActionAddTheme's fields: the file's own name and its
// text, as the reader's browser read it.
type AddThemeFile struct {
	File string `json:"file"`
	Text string `json:"text"`
}

// RemoveThemeFile is ActionRemoveTheme's field: the file's own name in
// slk's own folder.
type RemoveThemeFile struct {
	File string `json:"file"`
}

// PageSetting is one setting as GET settings gives it: what Settings
// draws its row from, and what the setting is now.
type PageSetting struct {
	Key     string            `json:"key"`
	Section string            `json:"section"`
	Label   string            `json:"label"`
	Help    string            `json:"help"`
	Choices []settings.Choice `json:"choices"`
	// Value is the value in effect and Source where it comes from
	// (settings.FromOverride, FromConfig, FromDefault).
	Value  string `json:"value"`
	Source string `json:"source"`
	// Unavailable is a saved value the setting may not be any more.
	Unavailable string `json:"unavailable,omitempty"`
	// Restart says the setting is read when slk starts, and Started is
	// the value this slk started with.
	Restart bool   `json:"restart,omitempty"`
	Started string `json:"started,omitempty"`
	// Attr is the attribute of the page's root element that holds the
	// value (settings.Setting, PageAttr), and OnFailedRead the value the
	// page has when slk could not read the settings (OnFailedRead).
	Attr         string `json:"attr,omitempty"`
	OnFailedRead string `json:"onFailedRead,omitempty"`
	// Words is the value in a reader's words, where it is none of the
	// choices: what a clock layout of config.toml shows.
	Words string `json:"words,omitempty"`
}

// SetSettings gives the server the lookup GET settings and the page's
// first paint read.
func (s *Server) SetSettings(r *settings.Resolver) { s.resolver.Store(r) }

// SettingsAnswer is what GET settings answers.
type SettingsAnswer struct {
	Settings []PageSetting `json:"settings"`
	// Failed says the cache did not answer, so Settings are what a
	// reset gives and not what the reader changed.
	Failed string `json:"failed,omitempty"`
}

// PageSettings is every setting as it is now, in the registry's order.
func PageSettings(r *settings.Resolver) SettingsAnswer {
	a := SettingsAnswer{Settings: make([]PageSetting, 0, len(settings.Registry))}
	for _, st := range settings.Registry {
		row, err := pageSetting(r, st)
		if err != nil {
			a.Failed = "slk could not read the settings you changed. These are the ones it starts with."
		}
		a.Settings = append(a.Settings, row)
	}
	return a
}

// PageSettingJSON is the setting key as GET settings gives it now, for
// the outcome of a write (Outcome.Made): the page shows what its write
// changed of the row in the commit that settles the request. "" for a
// key that is no setting, and when the cache did not answer: the row
// would be what a reset gives, shown over the value the write just
// saved. The page keeps what it shows and reads again.
func PageSettingJSON(r *settings.Resolver, key string) string {
	st, ok := settings.Find(key)
	if !ok {
		return ""
	}
	setting, err := pageSetting(r, st)
	if err != nil {
		return ""
	}
	row, _ := json.Marshal(setting)
	return string(row)
}

// pageSetting is the setting as it is now. With an error (the cache did
// not answer) it is what a reset gives.
func pageSetting(r *settings.Resolver, st settings.Setting) (PageSetting, error) {
	v, err := r.Effective(st.Key)
	choices := st.Choices
	if choices == nil {
		choices = []settings.Choice{}
	}
	row := PageSetting{
		Key: st.Key, Section: st.Section, Label: st.Label, Help: st.Help, Choices: choices,
		Value: v.Value, Source: v.Source, Unavailable: v.Unavailable, Restart: st.Restart, Started: v.Started, Attr: st.PageAttr, OnFailedRead: st.OnFailedRead,
	}
	if words := st.LabelOf(v.Value); len(st.Choices) > 0 && words != v.Value && !slices.ContainsFunc(st.Choices, func(c settings.Choice) bool { return c.Value == v.Value }) {
		row.Words = words
	}
	return row, err
}

// settingsRoute answers GET settings. A server with no resolver (a
// test's) has no settings.
func (s *Server) settingsRoute(w http.ResponseWriter, r *http.Request) {
	answer := SettingsAnswer{Settings: []PageSetting{}}
	if resolver := s.resolver.Load(); resolver != nil {
		answer = PageSettings(resolver)
	}
	body, _ := json.Marshal(answer)
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

// Before Settings the page kept the look and the theme in two cookies
// of its own: lookCookie holds a look's name, themeCookie "light",
// "dark" or a theme file's id.
const (
	lookCookie  = "slk.page.look"
	themeCookie = "slk.page.theme"
)

// carryCookiesOver writes what r's two old cookies hold as settings and
// drops them, so the page slk serves after the update that brought
// Settings is the one the reader had, from its first paint. The look is
// the Look; light and dark are the Mode now, and any other theme the
// Theme. A setting he changed in Settings since stands (for the theme's
// cookie, the Mode or the Theme), and a value the setting may not be (a
// theme whose file is gone) is not written: the cookie is dropped all
// the same, so each is read once, and so is one that holds the value
// already in effect, with no write. A cache that did not answer leaves
// it for the next load. Only a GET carries them: a HEAD of the page
// changes nothing.
//
// Assumed: a cookie reaches slk from any page of the same host name, on
// any port, so another program's page on this machine can choose the
// look and the theme this way, whenever one arrives while the setting
// is at its default (Reset, or choosing the default, leaves no row, so
// nothing marks a setting as carried once). It can choose only a value
// the setting may be.
func (s *Server) carryCookiesOver(w http.ResponseWriter, r *http.Request) {
	resolver := s.resolver.Load()
	if resolver == nil || r.Method != http.MethodGet {
		return
	}
	changed := func(keys ...string) (bool, error) {
		for _, key := range keys {
			v, err := resolver.Effective(key)
			if err != nil {
				return false, err
			}
			if v.Source == settings.FromOverride || v.Unavailable != "" {
				return true, nil
			}
		}
		return false, nil
	}
	for _, old := range []struct {
		cookie string
		key    func(value string) string
		stands []string // the settings that, changed, stand in its place
	}{
		{lookCookie, func(string) string { return settings.PageLook }, []string{settings.PageLook}},
		{themeCookie, func(value string) string {
			if value == "light" || value == "dark" {
				return settings.PageMode
			}
			return settings.PageTheme
		}, []string{settings.PageMode, settings.PageTheme}},
	} {
		c, err := r.Cookie(old.cookie)
		if err != nil {
			continue
		}
		stands, err := changed(old.stands...)
		if err != nil {
			continue
		}
		if !stands && c.Value != "" {
			key := old.key(c.Value)
			now, err := resolver.Effective(key)
			if err != nil {
				continue
			}
			var refused *settings.Refusal
			if now.Value == c.Value {
				// Already so: no call to the store.
			} else if err := resolver.Set(key, c.Value); err != nil && !errors.As(err, &refused) {
				continue
			}
		}
		http.SetCookie(w, &http.Cookie{Name: old.cookie, Path: "/", MaxAge: -1, SameSite: http.SameSiteStrictMode})
	}
}

// rootLook is the root element's look as index.html has it.
var rootLook = []byte(`data-look="t3"`)

// withSettings is the page's frame with every setting the page's files
// read on its root element, each under the attribute the registry names
// for it (PageAttr), so the first paint has them: the page keeps no
// cookie for a setting. The look's attribute, which index.html holds
// for a server with no settings, is where they go. The values are ones
// the registry allows (a look's name, a theme's id), and are escaped
// all the same.
//
// With a cache that does not answer a setting is what a reset gives,
// unless it names another value for that (settings.Setting,
// OnFailedRead). What Enter does in a message box does: a reset gives
// "sends", and someone who chose "starts a new line" would send a
// message with the Enter he meant a line by. When slk cannot say what
// Enter does, the root says it starts a line: the key caps then name
// the key that sends, and nothing goes out by surprise.
func (s *Server) withSettings(page []byte) []byte {
	resolver := s.resolver.Load()
	if resolver == nil {
		return page
	}
	var attrs []string
	for _, st := range settings.Registry {
		if st.PageAttr == "" {
			continue
		}
		v, err := resolver.Effective(st.Key)
		if err != nil && st.OnFailedRead != "" {
			v.Value = st.OnFailedRead
		}
		attrs = append(attrs, st.PageAttr+`="`+esc(v.Value)+`"`)
	}
	return bytes.Replace(page, rootLook, []byte(strings.Join(attrs, " ")), 1)
}

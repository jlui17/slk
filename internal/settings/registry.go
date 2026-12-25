// Package settings is the list of what the reader can change in the
// page's Settings, and the one lookup of what each setting is now
// (docs/fork.md, "Settings"). Every slk reads these settings through a
// Resolver, the terminal one included, so they cannot differ about one.
package settings

import "strings"

// The settings' keys. One that config.toml also holds has its name
// there; one that only the page has starts with "page.".
const (
	PageMode         = "page.mode"
	PageTheme        = "page.theme"
	PageLook         = "page.look"
	TimestampFormat  = "appearance.timestamp_format"
	SortDMsByRecency = "sidebar.sort_dms_by_recency"
	PageComposeEnter = "page.compose_enter"
)

// PageComposeEnter's values: Enter sends what a message box holds, or
// starts a new line in it.
const (
	ComposeEnterSends   = "send"
	ComposeEnterNewLine = "newline"
)

// DefaultTheme is the theme of the page's own stylesheet: its colours in
// light and in dark, which the mode chooses between.
const DefaultTheme = "default"

// The sections of Settings, in the order it shows them.
const (
	SectionAppearance = "Appearance"
	SectionGeneral    = "General"
	SectionMessages   = "Messages"
)

// Choice is one value a setting may be, and the words Settings shows
// for it.
type Choice struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// Setting is one thing the reader can change in Settings.
type Setting struct {
	Key     string
	Section string
	Label   string
	// Help is the one line under the label.
	Help string
	// Choices is every value the setting may be, in the order its
	// control shows them. A setting with none has values known only
	// while slk runs (the theme: the theme files of the moment), which
	// the Resolver is told (Allow).
	Choices []Choice
	Default string
	// Restart says slk reads the setting when it starts, so a change
	// shows after the next start.
	Restart bool
	// Config says config.toml holds the setting under Key, and its
	// value there comes before Default.
	Config bool
	// PageAttr names the attribute of the page's root element that
	// holds the value, for a setting the page's own files read: slk
	// writes it as it serves the page, so the first paint has the
	// value, and the page writes it again with each change it learns
	// of (settings.js, show). Every setting only the page has names
	// one.
	PageAttr string
	// OnFailedRead is the value the page has for the setting when slk
	// could not read what the reader chose, for a setting whose reset
	// value would then act by surprise: slk serves the page with it
	// (withSettings), and the page takes it from an answer that says
	// `failed` (settings.js, refresh). A setting with none is what a
	// reset gives as slk serves the page, and what the page shows
	// already after that.
	OnFailedRead string
}

// Registry is every setting, in the order Settings shows them.
//
// What may never be one is in registry_test.go: anything that widens
// what a Claude Code session may do, a command slk runs, a token, a
// port.
var Registry = []Setting{
	{
		Key: PageMode, Section: SectionAppearance, Label: "Mode",
		Help:    "Light, dark, or as the system is set.",
		Choices: []Choice{{"system", "System"}, {"light", "Light"}, {"dark", "Dark"}},
		Default: "system", PageAttr: "data-theme-mode",
	},
	{
		Key: PageTheme, Section: SectionAppearance, Label: "Theme",
		Help:    "The colours of the whole page.",
		Default: DefaultTheme, PageAttr: "data-theme-id",
	},
	{
		Key: PageLook, Section: SectionAppearance, Label: "Look",
		Help:    "How the page is drawn: like T3 Code, or slk's first design.",
		Choices: []Choice{{"t3", "T3"}, {"slk", "slk"}},
		Default: "t3", PageAttr: "data-look",
	},
	{
		Key: TimestampFormat, Section: SectionGeneral, Label: "Time format",
		Help:    "The clock on every message.",
		Choices: []Choice{{"3:04 PM", "12-hour"}, {"15:04", "24-hour"}},
		Default: "3:04 PM", Restart: true, Config: true,
	},
	{
		Key: SortDMsByRecency, Section: SectionGeneral, Label: "Direct messages order",
		Help:    "The order of Direct Messages in the sidebar.",
		Choices: []Choice{{"true", "Recent first"}, {"false", "A to Z"}},
		Default: "true", Config: true,
	},
	{
		Key: PageComposeEnter, Section: SectionMessages, Label: "When writing a message, Enter",
		Help:    "Either way, Shift+Enter starts a new line, and ⌘+Enter or Ctrl+Enter sends, or chooses the row of an open list.",
		Choices: []Choice{{ComposeEnterSends, "Sends the message"}, {ComposeEnterNewLine, "Starts a new line"}},
		Default: ComposeEnterSends, PageAttr: "data-compose-enter",
		// When slk cannot say what Enter does, Enter does not send.
		OnFailedRead: ComposeEnterNewLine,
	},
}

// Find is the setting named key.
func Find(key string) (Setting, bool) {
	for _, s := range Registry {
		if s.Key == key {
			return s, true
		}
	}
	return Setting{}, false
}

// LabelOf is the words Settings shows for value: its choice's label; for
// a clock layout config.toml holds that is none of the choices, what the
// layout shows; else the value itself (a theme's id).
func (s Setting) LabelOf(value string) string {
	for _, c := range s.Choices {
		if c.Value == value {
			return c.Label
		}
	}
	if s.Key == TimestampFormat {
		return clockWords(value)
	}
	return value
}

// clockWords says what a clock layout shows (Go's reference time: 15 is
// the hour of a 24-hour clock, 05 the seconds).
func clockWords(layout string) string {
	words := "12-hour clock"
	if strings.Contains(layout, "15") {
		words = "24-hour clock"
	}
	if strings.Contains(layout, "05") {
		words += " with seconds"
	}
	return words
}

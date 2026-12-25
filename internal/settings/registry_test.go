package settings

import (
	"regexp"
	"slices"
	"strings"
	"testing"
)

// neverSettable is what Settings may never hold, whoever asks: a
// setting here would let a page (or whoever reaches it) widen what a
// Claude Code session may do, run a command, read a token or move a
// port. They stay in config.toml.
var neverSettable = []string{
	"claude_code.permission_mode",
	"claude_code.chrome",
	"claude_code.command",
	"claude_code.folder",
	"general.trusted_image_hosts",
	"gui.port",
	"herdr.anthropic_api_key",
}

// neverSettableParts is a part of a key that marks one of the same kind.
var neverSettableParts = []string{"command", "token", "api_key", "secret", "password", "port", "permission"}

func TestRegistry_HoldsNothingThePageMayNeverSet(t *testing.T) {
	for _, s := range Registry {
		if slices.Contains(neverSettable, s.Key) {
			t.Errorf("%s is in the registry: it may never be set from the page", s.Key)
		}
		for _, part := range neverSettableParts {
			if strings.Contains(s.Key, part) {
				t.Errorf("%s is in the registry: a key with %q in it may never be set from the page", s.Key, part)
			}
		}
	}
}

// settable is every setting Settings holds, each by its name as it is
// written in the store. A new setting is a new line here, added on
// purpose: neverSettable names what was thought of, and this list holds
// against what was not (claude_code.model is fine, claude_code.bypass
// and claude_code.allowed_tools are not, and no pattern tells them
// apart). The Claude Code section may hold a default model and a
// default effort only: permission mode, Bypass, allowed tools, Chrome
// and Where are never settings.
var settable = []string{
	"page.mode",
	"page.theme",
	"page.look",
	"appearance.timestamp_format",
	"sidebar.sort_dms_by_recency",
	"page.compose_enter",
}

func TestRegistry_HoldsExactlyTheSettableKeys(t *testing.T) {
	var got []string
	for _, s := range Registry {
		got = append(got, s.Key)
	}
	if !slices.Equal(got, settable) {
		t.Errorf("the registry holds %v; this test allows %v. A setting the page can write is added to both on purpose.", got, settable)
	}
}

var pageAttrPattern = regexp.MustCompile(`^data-[a-z]+(-[a-z]+)*$`)

func TestRegistry_EverySettingIsWhole(t *testing.T) {
	seen := map[string]bool{}
	// What themes.js keeps on the root for itself is no setting's.
	attrs := map[string]string{"data-theme": "themes.js (light or dark)"}
	for _, s := range Registry {
		if seen[s.Key] {
			t.Errorf("%s is in the registry twice", s.Key)
		}
		seen[s.Key] = true
		if s.Label == "" || s.Help == "" || s.Default == "" {
			t.Errorf("%s lacks a label, a help line or a default: %+v", s.Key, s)
		}
		if s.Section != SectionAppearance && s.Section != SectionGeneral && s.Section != SectionMessages {
			t.Errorf("%s is in the section %q, which Settings does not show", s.Key, s.Section)
		}
		if strings.HasPrefix(s.Key, "page.") == s.Config {
			t.Errorf("%s: a setting config.toml holds has its name there, and one only the page has starts with page.", s.Key)
		}
		if strings.HasPrefix(s.Key, "page.") && s.PageAttr == "" {
			t.Errorf("%s: a setting only the page has is read by the page's files, and names the root attribute they read it from", s.Key)
		}
		if s.PageAttr != "" {
			if !pageAttrPattern.MatchString(s.PageAttr) {
				t.Errorf("%s: its root attribute %q is not data- and lowercase words joined by dashes", s.Key, s.PageAttr)
			}
			if attrs[s.PageAttr] != "" {
				t.Errorf("%s and %s share the root attribute %q", attrs[s.PageAttr], s.Key, s.PageAttr)
			}
			attrs[s.PageAttr] = s.Key
		}
		if len(s.Choices) == 0 {
			continue // values known only while slk runs
		}
		if !slices.ContainsFunc(s.Choices, func(c Choice) bool { return c.Value == s.Default }) {
			t.Errorf("%s: its default %q is none of its choices", s.Key, s.Default)
		}
		if s.OnFailedRead != "" && (s.PageAttr == "" || !slices.ContainsFunc(s.Choices, func(c Choice) bool { return c.Value == s.OnFailedRead })) {
			t.Errorf("%s: its value for a read that failed, %q, is one of its choices, on a setting the page's root holds", s.Key, s.OnFailedRead)
		}
		for _, c := range s.Choices {
			if c.Label == "" {
				t.Errorf("%s: its choice %q has no label", s.Key, c.Value)
			}
		}
	}
	clock, _ := Find(TimestampFormat)
	for layout, want := range map[string]string{"3:04 PM": "12-hour", "15:04": "24-hour", "15:04:05": "24-hour clock with seconds", "3:04:05 PM": "12-hour clock with seconds", "Jan 2 15:04": "24-hour clock"} {
		if got := clock.LabelOf(layout); got != want {
			t.Errorf("the clock layout %q reads %q, want %q", layout, got, want)
		}
	}
	if s, ok := Find(PageMode); !ok || s.Default != "system" || len(s.Choices) != 3 {
		t.Errorf("the mode: %+v; want System, Light and Dark, System the default", s)
	}
	if s, ok := Find(PageTheme); !ok || s.Default != DefaultTheme {
		t.Errorf("the theme's default is %q, want the page's own colours (%s)", s.Default, DefaultTheme)
	}
	if s, ok := Find(PageTheme); !ok || len(s.Choices) != 0 {
		t.Errorf("the theme has fixed choices %v; its values are the themes of the moment", s.Choices)
	}
	if _, ok := Find("claude_code.permission_mode"); ok {
		t.Error("Find gave a setting that is not in the registry")
	}
}

package gui

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"testing"
)

// The bands a theme file is judged by are the page's own
// (tools/pagetest/color/rule.mjs), read from it so the two cannot differ,
// and a colour written in each form the rule reads is judged as
// static.mjs's samples of the rule are.
func TestColourRule_IsThePages(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "tools", "pagetest", "color", "rule.mjs"))
	if err != nil {
		t.Fatal(err)
	}
	for line, want := range map[string]string{
		`export const RED = \[([0-9.]+), ([0-9.]+)\];`:         fmt.Sprint(ruleRedFrom, ruleRedTo),
		`export const GREEN = \[([0-9.]+), ([0-9.]+)\];`:       fmt.Sprint(ruleGreenFrom, ruleGreenTo),
		`export const CHROMA = ([0-9.]+)();`:                   fmt.Sprint(ruleChroma) + " ",
		`export const OKLCH_RED = \[([0-9.]+), ([0-9.]+)\];`:   fmt.Sprint(ruleOklchRedFrom, ruleOklchRedTo),
		`export const OKLCH_GREEN = \[([0-9.]+), ([0-9.]+)\];`: fmt.Sprint(ruleOklchGreenFrom, ruleOklchGreenTo),
		`export const OKLCH_CHROMA = ([0-9.]+)();`:             fmt.Sprint(ruleOklchChroma) + " ",
	} {
		m := regexp.MustCompile(line).FindStringSubmatch(string(src))
		if m == nil {
			t.Fatalf("tools/pagetest/color/rule.mjs has no line %s", line)
		}
		if got := m[1] + " " + m[2]; got != want {
			t.Errorf("rule.mjs %s gives %q, colorrule.go has %q", line, got, want)
		}
	}
	for colour, want := range map[string]string{
		"#e5534b": "red", "#2DA44E": "green", "#f00": "red", "#3fb950": "green", "#cf222e": "red",
		"rgba(46, 160, 67, .15)": "green", "rgb(90% 10% 10%)": "red",
		"hsl(0 70% 50%)": "red", "hsla(120deg, 60%, 40%, 0.5)": "green",
		"hsl(0 70 50)": "red", "hsl(120, 60, 40)": "green", "hsl(217 91 60)": "",
		"oklch(62% 0.2 142)": "green", "oklch(0.516323 0.161628 24.82)": "red",
		"#93bbf0": "", "#eab562": "", "#d97b57": "", "#2f2824": "",
		"oklch(0.423198 0.217165 264.376)": "", "oklch(0.836654 0.040284 165.149)": "", "hsl(217 91% 60%)": "",
	} {
		if !colourPattern.MatchString(colour) {
			t.Errorf("%s is no colour a theme file may give", colour)
		}
		if got := redOrGreen(colour); got != want {
			t.Errorf("%s is %q, want %q", colour, got, want)
		}
	}
}

// A file whose accent or warning is a red or a green is offered, and
// says which: the page draws state in those two.
func TestParseTheme_SaysARedOrGreenStateColour(t *testing.T) {
	for file, want := range map[string][]string{
		`{"name":"Plain","appearance":"dark","canvas":"#202020","accent":"#74a7fb"}`:                                            nil,
		`{"name":"Leaf","appearance":"dark","canvas":"#202020","accent":"#3fb950"}`:                                             {"green"},
		`{"name":"Alarm","appearance":"light","colors":{"canvas":"#ffffff","accent":"#1d4ed8","warning":"#cf222e"}}`:            {"red"},
		`{"name":"Both","appearance":"light","colors":{"canvas":"#ffffff","accent":"#2da44e","warningForeground":"#cf222e"}}`:   {"red", "green"},
		`{"name":"Tint","appearance":"light","colors":{"canvas":"#f0fff0","accent":"#1d4ed8","warningSurface":"#2da44e"}}`:      nil,
		`{"name":"Faint","appearance":"dark","colors":{"canvas":"#202020","accent":"oklch(0.8 0.04 150)","warning":"#eab562"}}`: nil,
	} {
		theme, why := parseTheme("a-theme", []byte(file))
		if why != "" {
			t.Errorf("%s is not offered: %s", file, why)
			continue
		}
		if !reflect.DeepEqual(theme.RedGreen, want) {
			t.Errorf("%s: red and green are %v, want %v", file, theme.RedGreen, want)
		}
	}
}

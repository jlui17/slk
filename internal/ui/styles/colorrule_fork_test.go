package styles

import (
	"image/color"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strconv"
	"testing"

	"github.com/gammons/slk/internal/core"
)

// The repo's colour rule (CLAUDE.md): a colour that carries meaning
// (presence, state) is blue against yellow or orange, never red against
// green. A stock theme that sets no role of its own draws online in its
// primary (blue in the default, nord) and the new-messages line in its
// warning (yellow), where it drew them in accent (green) and error (red).
func TestColorRule_OnlineIsPrimaryAndNewMessagesIsWarning(t *testing.T) {
	t.Cleanup(func() { Apply("dark", core.Theme{}) })
	for key, th := range builtinThemes {
		if th.Colors.ThemeRoles != (ThemeRoles{}) {
			continue // a theme that sets its own roles (coffee)
		}
		Apply(key, core.Theme{})
		if !sameColor(Online, Primary) || !sameColor(PresenceOnline.GetForeground(), Primary) {
			t.Errorf("%s: online is %v, want primary %v", key, Online, Primary)
		}
		if !sameColor(NewMessages, Warning) {
			t.Errorf("%s: the new-messages line is %v, want warning %v", key, NewMessages, Warning)
		}
	}
}

// stateColor is one colour the terminal tells a state from another by.
type stateColor struct {
	role  string
	draws string
	color color.Color
}

// stateColors lists them all, read after Apply. Error is not one: no state
// is drawn in it (the status bar's Disconnected and a failed workspace are
// warning).
func stateColors() []stateColor {
	return []stateColor{
		{"online", "online presence, Active, Connected, a workspace signed in", Online},
		{"primary", "a toast, the status menu's current row, a workspace still connecting", Primary},
		{"new_messages", "the new-messages line", NewMessages},
		{"warning", "Connecting, Disconnected, do not disturb, a failed workspace, a warning toast", Warning},
	}
}

// rolesCarryingState says of every optional theme role whether it carries
// state; one that does is a row of stateColors.
var rolesCarryingState = map[string]bool{
	"Name": false, "TextBody": false, "Code": false, "CodeBackground": false,
	"FocusBorder": false, "Time": false,
	"NewMessages": true, "Online": true,
}

// redAgainstGreenToday lists the stock themes that break the rule and are
// left as they are, each with why. None today.
var redAgainstGreenToday = map[string]string{}

// No stock theme draws one state in a red and another in a green. A theme
// file a reader writes is theirs to colour, and is not checked.
func TestColorRule_NoStockThemeDrawsStateInRedAgainstGreen(t *testing.T) {
	t.Cleanup(func() { Apply("dark", core.Theme{}) })
	band := hueBands(t)
	for key := range builtinThemes {
		Apply(key, core.Theme{})
		red, green := statesIn(band, "red"), statesIn(band, "green")
		breaks := len(red) > 0 && len(green) > 0
		_, listed := redAgainstGreenToday[key]
		switch {
		case breaks && !listed:
			t.Errorf("theme %s draws %v in a red and %v in a green: a colour that carries state is blue against yellow or orange. "+
				"Give the theme an online or new_messages role of another hue in a fork file's init, as themes_fork.go gives coffee its roles",
				key, red, green)
		case !breaks && listed:
			t.Errorf("theme %s is listed in redAgainstGreenToday and no longer breaks the rule: take it off the list", key)
		}
	}
}

// The test above is known to see a breach: the default theme with online
// set to a green and the new-messages line to a red has one of each.
func TestColorRule_SeesRedAgainstGreen(t *testing.T) {
	t.Cleanup(func() { Apply("dark", core.Theme{}) })
	Apply("dark", core.Theme{ThemeRoles: core.ThemeRoles{Online: "#2DA44E", NewMessages: "#CF222E"}})
	band := hueBands(t)
	if red, green := statesIn(band, "red"), statesIn(band, "green"); len(red) != 1 || len(green) != 1 {
		t.Errorf("with online #2DA44E and new_messages #CF222E: red %v, green %v; want one of each", red, green)
	}
}

// statesIn names the state colours of the theme applied now that band
// reads as hue.
func statesIn(band func(color.Color) string, hue string) []string {
	var out []string
	for _, sc := range stateColors() {
		if band(sc.color) == hue {
			out = append(out, sc.role+" ("+sc.draws+")")
		}
	}
	return out
}

// Where the fork picks the colours (the default theme's fallbacks, and a
// theme that sets roles of its own, as coffee does), blue is against
// yellow or orange: online and primary are a blue, the new-messages line
// and warning a yellow or an orange.
func TestColorRule_ForkColoursAreBlueAgainstYellowOrOrange(t *testing.T) {
	t.Cleanup(func() { Apply("dark", core.Theme{}) })
	want := map[string]string{"online": "blue", "primary": "blue", "new_messages": "yellow or orange", "warning": "yellow or orange"}
	band := hueBands(t)
	for key, th := range builtinThemes {
		if key != "dark" && th.Colors.ThemeRoles == (ThemeRoles{}) {
			continue
		}
		Apply(key, core.Theme{})
		for _, sc := range stateColors() {
			if got := band(sc.color); got != want[sc.role] {
				t.Errorf("theme %s: %s (%s) is %v, a %s; want a %s", key, sc.role, sc.draws, sc.color, got, want[sc.role])
			}
		}
	}
}

func TestColorRule_EveryRoleSaysWhetherItCarriesState(t *testing.T) {
	roles := reflect.TypeOf(ThemeRoles{})
	for i := 0; i < roles.NumField(); i++ {
		name := roles.Field(i).Name
		carries, ok := rolesCarryingState[name]
		if !ok {
			t.Errorf("theme role %s is not in rolesCarryingState: say whether it carries state (presence, a connection, something new), and if it does, add its colour to stateColors", name)
			continue
		}
		tag := roles.Field(i).Tag.Get("toml")
		listed := false
		for _, sc := range stateColors() {
			listed = listed || sc.role == tag
		}
		if carries != listed {
			t.Errorf("theme role %s: rolesCarryingState says %v, and stateColors lists it: %v", name, carries, listed)
		}
	}
}

// hueBands is the colour rule's reading of a colour: "red", "green",
// "blue", "yellow or orange", or "" for a grey or any other hue. Red, green
// and the least chroma that counts as a colour are the page rule's
// (tools/pagetest/color/rule.mjs), read from it so the two cannot differ.
func hueBands(t *testing.T) func(color.Color) string {
	t.Helper()
	src, err := os.ReadFile(filepath.Join("..", "..", "..", "tools", "pagetest", "color", "rule.mjs"))
	if err != nil {
		t.Fatal(err)
	}
	read := func(pattern string) []float64 {
		m := regexp.MustCompile(pattern).FindSubmatch(src)
		if m == nil {
			t.Fatalf("tools/pagetest/color/rule.mjs has no line %s", pattern)
		}
		var out []float64
		for _, s := range m[1:] {
			f, err := strconv.ParseFloat(string(s), 64)
			if err != nil {
				t.Fatal(err)
			}
			out = append(out, f)
		}
		return out
	}
	red := read(`(?m)^export const RED = \[(\d+), (\d+)\];`)
	green := read(`(?m)^export const GREEN = \[(\d+), (\d+)\];`)
	chroma := read(`(?m)^export const CHROMA = ([\d.]+);`)[0]
	return func(c color.Color) string {
		r16, g16, b16, _ := c.RGBA()
		r, g, b := float64(r16)/65535, float64(g16)/65535, float64(b16)/65535
		hi, lo := max(r, g, b), min(r, g, b)
		if hi-lo < chroma {
			return ""
		}
		var h float64
		switch hi {
		case r:
			h = math.Mod((g-b)/(hi-lo), 6)
		case g:
			h = (b-r)/(hi-lo) + 2
		default:
			h = (r-g)/(hi-lo) + 4
		}
		h = math.Mod(h*60+360, 360)
		switch {
		case h >= red[0] || h < red[1]:
			return "red"
		case h >= green[0] && h <= green[1]:
			return "green"
		case h >= 190 && h <= 260:
			return "blue"
		case h >= red[1] && h < 70:
			return "yellow or orange"
		}
		return ""
	}
}

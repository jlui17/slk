package gui

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/gammons/slk/internal/settings"
)

// Each line firstPaintCSS may write outside the dark token rules, which
// are the page's own stylesheets' text: the root's rule, its colour
// scheme, one colour of a theme, and the query that leaves a choice to
// the browser.
var firstPaintLine = regexp.MustCompile(`^(?:` +
	`:root\[data-look\]:not\(\[data-theme\]\) \{` +
	`|color-scheme: (?:light|dark);` +
	`|@supports \(color: ([^;{}]+)\) \{ --[a-z-]+: ([^;{}]+); \}` +
	`|@media (?:not )?\(prefers-color-scheme: dark\) \{` +
	`|\}` +
	`)$`)

// The two lines more of a theme file in the slk look, which is written
// whole or not at all: the one condition round its rule, of every
// colour in it, and a colour with no condition of its own.
var (
	firstPaintAllLine = regexp.MustCompile(`^@supports \(color: [^;{}]+\)(?: and \(color: [^;{}]+\))* \{$`)
	firstPaintOneLine = regexp.MustCompile(`^--[a-z-]+: ([^;{}]+);$`)
)

// valuesWritten is each value a line of the stylesheet holds, and
// whether the line is one the stylesheet writes.
func valuesWritten(line string) ([]string, bool) {
	if m := firstPaintLine.FindStringSubmatch(line); m != nil {
		if m[1] == "" {
			return nil, true
		}
		return []string{m[1], m[2]}, m[1] == m[2]
	}
	if m := firstPaintOneLine.FindStringSubmatch(line); m != nil {
		return []string{m[1]}, true
	}
	if firstPaintAllLine.MatchString(line) {
		conds := strings.Split(strings.TrimSuffix(strings.TrimPrefix(line, "@supports (color: "), ") {"), ") and (color: ")
		return conds, true
	}
	return nil, false
}

// snowMissingComma is a light theme file that gives every variable,
// with one colour slk's pattern takes and Chrome does not: the text's,
// a comma short. The checks' stand-in serves it too
// (fixture/first-paint/snow-missing-comma.json).
func snowMissingComma(t *testing.T) PageTheme {
	t.Helper()
	theme, why := parseTheme("snow-missing-comma", []byte(`{"name": "Snow", "appearance": "light", "colors": {
		"canvas": "#ffffff", "chrome": "#ffffff", "sidebar": "#f4f4f5", "surface": "#ffffff", "surfaceRaised": "#fafafa", "surfaceOverlay": "#ffffff",
		"text": "rgb(34, 32 28)", "textMuted": "#52525b", "border": "#e4e4e7", "input": "#d4d4d8", "focus": "#2563eb",
		"accent": "#2563eb", "accentForeground": "#ffffff", "accentSurface": "#eff6ff", "secondary": "#f4f4f5", "muted": "#f4f4f5", "mutedForeground": "#52525b",
		"warning": "#b45309", "warningForeground": "#92400e", "warningSurface": "#fffbeb", "messageAction": "#2563eb", "messageActionForeground": "#ffffff",
		"codeBackground": "#f4f4f5", "sidebarRowHover": "#e4e4e7", "sidebarRowSelected": "#d4d4d8", "toolbarControl": "#f4f4f5", "toolbarControlHover": "#e4e4e7",
		"toolbarBorder": "#d4d4d8", "terminalCursor": "#18181b", "chartStripe": "#000000"}}`))
	if why != "" {
		t.Fatalf("Snow does not load: %s", why)
	}
	for _, v := range themeVars {
		if theme.Vars[v.name] == "" {
			t.Fatalf("Snow gives no %s", v.name)
		}
	}
	return theme
}

// linesOutsideTheDarkTokens is css's lines with the dark token rules
// taken out.
func linesOutsideTheDarkTokens(css string) []string {
	return strings.Split(strings.TrimSuffix(strings.ReplaceAll(css, darkTokenRules(), ""), "\n"), "\n")
}

// bareCSS is css with its comments and the insides of its strings taken
// out, by another hand than the reader's (rulesStarting): what is left
// of a brace or of a selector is one the browser reads as such.
var cssCommentOrString = regexp.MustCompile(`(?s)/\*.*?(?:\*/|$)|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'`)

func bareCSS(css string) string { return cssCommentOrString.ReplaceAllString(css, "") }

// darkTokenRulesWrong says why darkTokenRules would not serve css's
// dark tokens as css has them ("" when it would): every selector that
// names data-theme is one rule the reader read; none stands inside
// another rule, whose condition the reader would not serve with it;
// and each rule read is whole, from darkTokens to the brace that closes
// it, with no comment in it.
func darkTokenRulesWrong(css string) string {
	bare := bareCSS(css)
	rules := rulesStarting(css, darkTokens)
	if named := strings.Count(bare, "[data-theme"); named != len(rules) {
		return fmt.Sprintf("it names data-theme in a selector %d times and %d rules were read", named, len(rules))
	}
	for at := 0; ; at++ {
		i := strings.Index(bare[at:], "[data-theme")
		if i < 0 {
			break
		}
		at += i
		if strings.Count(bare[:at], "{") != strings.Count(bare[:at], "}") {
			return "it names data-theme inside another rule, at: " + strings.SplitN(bare[at:], "\n", 2)[0]
		}
	}
	for _, rule := range rules {
		b := bareCSS(rule)
		if !strings.HasPrefix(rule, darkTokens) || !strings.HasSuffix(rule, "}") || strings.Count(b, "{") == 0 || strings.Count(b, "{") != strings.Count(b, "}") || strings.Contains(rule, "/*") {
			return "a rule read is not whole:\n" + rule
		}
	}
	return ""
}

// The stylesheets hold the dark palette once, under darkTokens, and
// darkTokenRules reads every rule of it: one it missed (nested in
// another rule, not at the start of a line, or naming data-theme in
// another way) would leave a page with a token of the other appearance
// in its first frames.
func TestFirstPaint_EveryDarkTokenRuleIsRead(t *testing.T) {
	named := 0
	for _, name := range styles {
		css, err := assets.ReadFile("assets/" + name)
		if err != nil {
			t.Fatal(err)
		}
		named += strings.Count(bareCSS(string(css)), "[data-theme")
		if why := darkTokenRulesWrong(string(css)); why != "" {
			t.Errorf("%s: %s: write each rule of an appearance as %s ..., at the start of a line, outside any other rule", name, why, darkTokens)
		}
	}
	rules := darkTokenRules()
	if read := strings.Count(rules, darkTokensUnnamed); named == 0 || read != named {
		t.Errorf("the stylesheets name data-theme in a selector %d times and darkTokenRules read %d rules", named, read)
	}
	if strings.Contains(rules, darkTokens) || strings.Contains(rules, "/*") || !strings.Contains(rules, "--ground:") {
		t.Errorf("the rules read are not whole rules for the unnamed root:\n%s", rules)
	}
}

// Two ways a stylesheet could write a dark token rule that the reader
// once got wrong, each made of look-t3.css. A rule inside a query (a
// rule at the start of a line all the same) was read and served without
// the query: it is not read, and the test above names it. A closing
// brace in a comment in a rule's block ended the rule there, and what
// was served then ended in a comment left open, which took the rest of
// first-paint.css with it: comments are no part of what is read.
func TestFirstPaint_ADarkTokenRuleInAQueryOrWithABraceInACommentIsNotServedWrong(t *testing.T) {
	sheet, err := assets.ReadFile("assets/look-t3.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(sheet)
	was := rulesStarting(css, darkTokens)
	if len(was) == 0 {
		t.Fatal("look-t3.css has no dark token rule")
	}
	first := strings.Index(css, "\n"+darkTokens) + 1
	inQuery := css[:first] + "@media (min-width: 1px) {\n" + css[first:] + "\n}\n"
	if read := rulesStarting(inQuery, darkTokens); len(read) != 0 {
		t.Errorf("with its dark token rules inside a query, %d of them were read, to be served without the query", len(read))
	}
	if why := darkTokenRulesWrong(inQuery); !strings.Contains(why, "inside another rule") && !strings.Contains(why, "rules were read") {
		t.Errorf("with its dark token rules inside a query, the stylesheet passes: %q", why)
	}
	block := first + strings.IndexByte(css[first:], '{') + 1
	commented := css[:block] + "/* a brace in a comment: } */" + css[block:]
	read := rulesStarting(commented, darkTokens)
	if strings.Join(read, "\n") != strings.Join(was, "\n") {
		t.Errorf("with a closing brace in a comment in its first dark token rule, the rules read are not the rules; the first:\n%s", strings.Join(read[:min(1, len(read))], ""))
	}
	if why := darkTokenRulesWrong(commented); why != "" {
		t.Errorf("with a closing brace in a comment: %s", why)
	}
}

// What firstPaintCSS writes for each choice, as themes.js shows it once
// it runs (shown, appearanceOf, paint).
func TestFirstPaint_FollowsTheChoice(t *testing.T) {
	night := PageTheme{ID: "harbor-night", Appearance: "dark", Vars: map[string]string{"--ground": "#101820", "--blue-wash": "color-mix(in srgb, #6cb4ff 12%, transparent)"}}
	paper := PageTheme{ID: "paper-light", Appearance: "light", Vars: map[string]string{"--ground": "#faf8f2"}}
	// A file that gives every variable, as Harbor Night of the checks' theme files does.
	whole := PageTheme{ID: "whole-night", Appearance: "dark", Vars: map[string]string{}}
	for _, v := range themeVars {
		whole.Vars[v.name] = "#101820"
	}
	files := []PageTheme{night, paper, whole}
	dark := darkTokenRules()
	const (
		ifDark  = "@media (prefers-color-scheme: dark) {\n"
		ifLight = "@media not (prefers-color-scheme: dark) {\n"
		root    = ":root[data-look]:not([data-theme])"
	)
	grove := BuiltinThemes()[1]
	if grove.ID != "grove" {
		t.Fatalf("the second built-in theme is %s", grove.ID)
	}
	groveGround := func(vars map[string]string) string {
		return "@supports (color: " + vars["--ground"] + ") { --ground: " + vars["--ground"] + "; }\n"
	}
	for _, c := range []struct {
		name              string
		look, theme, mode string
		want              func(css string) bool
	}{
		{"Default in the t3 look, Mode system: the dark tokens when the browser prefers dark", "t3", "default", "system", func(css string) bool { return css == ifDark+dark+"}\n" }},
		{"Default, Mode dark: the dark tokens", "t3", "default", "dark", func(css string) bool { return css == dark }},
		{"Default, Mode light: the stylesheets' own light tokens", "t3", "default", "light", func(css string) bool { return css == "" }},
		{"Default in the slk look: that look's one palette, whatever the Mode", "slk", "default", "dark", func(css string) bool { return css == "" }},
		{"an id no theme has is Default", "t3", "gone", "dark", func(css string) bool { return css == dark }},
		{"a dark theme file: the dark tokens, then its colours over them, whatever the Mode", "t3", "harbor-night", "light", func(css string) bool {
			return strings.HasPrefix(css, dark+root+" {\ncolor-scheme: dark;\n@supports (color: #101820) { --ground: #101820; }\n") &&
				strings.HasSuffix(css, "@supports (color: color-mix(in srgb, #6cb4ff 12%, transparent)) { --blue-wash: color-mix(in srgb, #6cb4ff 12%, transparent); }\n}\n") && !strings.Contains(css, "@media")
		}},
		{"a light theme file under Mode dark: its colours on the light tokens", "t3", "paper-light", "dark", func(css string) bool {
			return css == root+" {\ncolor-scheme: light;\n@supports (color: #faf8f2) { --ground: #faf8f2; }\n}\n"
		}},
		// One condition round the whole rule: the browser takes every colour
		// of the file or none, where a colour it refused left the look's own
		// ink on the file's ground.
		{"a theme file that gives every variable, in the slk look: its colours, all or none, and no token of the t3 look", "slk", "whole-night", "system", func(css string) bool {
			cond := "@supports (color: #101820)" + strings.Repeat(" and (color: #101820)", len(themeVars)-1) + " {\n"
			return strings.HasPrefix(css, cond+root+" {\ncolor-scheme: dark;\n--ground: #101820;\n") && strings.HasSuffix(css, ";\n}\n}\n") &&
				strings.Count(css, "@supports") == 1 && strings.Count(css, ": #101820;") == len(themeVars) && !strings.Contains(css, darkTokensUnnamed)
		}},
		// The slk look's one palette is dark, and a variable the file leaves
		// out keeps it until themes.js fills it from the file: the file's
		// light ground under that palette's light ink could not be read.
		{"a theme file that leaves a variable out, in the slk look: nothing, the look's own palette", "slk", "paper-light", "system", func(css string) bool { return css == "" }},
		{"... a dark one too", "slk", "harbor-night", "system", func(css string) bool { return css == "" }},
		{"a built-in theme, Mode system: one of its two palettes, as the browser prefers", "t3", "grove", "system", func(css string) bool {
			light, rest, ok := strings.Cut(css, "}\n"+ifDark)
			return ok && strings.HasPrefix(light, ifLight+root+" {\ncolor-scheme: light;\n") && strings.Contains(light, groveGround(grove.Light)) && !strings.Contains(light, darkTokensUnnamed) &&
				strings.HasPrefix(rest, dark+root+" {\ncolor-scheme: dark;\n") && strings.Contains(rest, groveGround(grove.Dark)) && strings.HasSuffix(rest, "}\n}\n")
		}},
		{"a built-in theme, Mode dark: its dark palette over the dark tokens", "t3", "grove", "dark", func(css string) bool {
			return strings.HasPrefix(css, dark+root+" {\ncolor-scheme: dark;\n") && strings.Contains(css, groveGround(grove.Dark)) && !strings.Contains(css, "@media")
		}},
	} {
		if css := firstPaintCSS(c.look, c.theme, c.mode, files); !c.want(css) {
			t.Errorf("%s:\n%s", c.name, strings.ReplaceAll(css, dark, "<the dark token rules>\n"))
		}
	}
}

// No colour of a built-in theme or of the checks' theme files is left
// out of the stylesheet: each is a value it may hold.
func TestFirstPaint_EveryColourOfAThemeIsServed(t *testing.T) {
	palettes := map[string]map[string]string{}
	for _, b := range BuiltinThemes() {
		palettes[b.ID+" light"], palettes[b.ID+" dark"] = b.Light, b.Dark
	}
	files, _ := ReadThemes(filepath.Join("..", "..", "tools", "pagetest", "fixture", "themes", "files"))
	for _, f := range files {
		palettes[f.ID] = f.Vars
	}
	if len(palettes) < 12 {
		t.Fatalf("%d palettes read", len(palettes))
	}
	for name, vars := range palettes {
		for v, value := range vars {
			if !servedColour.MatchString(value) {
				t.Errorf("%s %s = %q is not a value first-paint.css may hold", name, v, value)
			}
		}
	}
}

// onlyAColoursBytes says value holds nothing but what a colour slk
// serves is written with: the names of the colour functions, the words
// of a mix, and digits, hex digits and the marks between them. It is
// not the writer's pattern (servedColour), and knows no grammar: a
// value it passes can name no other function, no word and no mark that
// ends a declaration, a rule or a comment. Its brackets close in the
// order they open: one left open would take the rest of the stylesheet
// into the value.
func onlyAColoursBytes(value string) bool {
	open := 0
	for _, c := range value {
		switch c {
		case '(':
			open++
		case ')':
			open--
		}
		if open < 0 {
			return false
		}
	}
	for _, word := range []string{"color-mix", "transparent", "in srgb", "oklch", "rgba", "hsla", "rgb", "hsl", "deg"} {
		value = strings.ReplaceAll(value, word, "")
	}
	return open == 0 && strings.Trim(value, " #%()+,-./0123456789abcdefABCDEF") == ""
}

// A theme file is text slk did not write. A value that would end its
// declaration or its rule, close a style element, load something, open
// a comment or import a stylesheet never reaches the stylesheet: the
// loader drops the role (parseTheme, colourPattern), and the writer
// takes only a colour all the same (servedColour), so a theme that did
// not come through the loader cannot either.
func TestFirstPaint_AThemesValueCannotLeaveItsDeclaration(t *testing.T) {
	hostile := []string{
		"#fff} html{display:none",
		"red;background:url(//x.example/)",
		"#fff;}</style><script>",
		"url(http://x.example/a.png)",
		"#fff/*",
		`@import "//x.example/a.css"`,
		"rgb(0 0 0);@import url(x)",
		"color-mix(in srgb, #fff 12%, url(x))",
		"#fff\n} body { color: red",
		`#fff\7d `,
		"var(--ground)",
		"red",
		"rgb(0 0 0) !important",
		"env(safe-area-inset-top)",
	}
	roles := []string{"canvas", "sidebar", "surface", "border", "text", "textMuted", "accent", "warning", "warningSurface", "muted", "focus", "secondary", "surfaceRaised", "surfaceOverlay"}
	colors := map[string]string{"input": "#445566"}
	for i, v := range hostile {
		colors[roles[i]] = v
	}
	data, err := json.Marshal(map[string]any{"name": "</style><script>alert(1)</script>", "appearance": "dark", "colors": colors})
	if err != nil {
		t.Fatal(err)
	}
	loaded, why := parseTheme("hostile", data)
	if why != "" {
		t.Fatalf("the file does not load: %s", why)
	}
	// The same values put where the loader would have put colours.
	direct := PageTheme{ID: "direct", Appearance: "dark", Vars: map[string]string{}}
	for i, v := range hostile {
		direct.Vars[themeVars[i].name] = v
	}
	direct.Vars["--line-strong"] = "#445566"
	for _, theme := range []PageTheme{loaded, direct} {
		css := firstPaintCSS("t3", theme.ID, "system", []PageTheme{theme})
		if !strings.Contains(css, "{ --line-strong: #445566; }") {
			t.Errorf("%s: the one colour of the file is not written:\n%s", theme.ID, css)
		}
		for _, line := range linesOutsideTheDarkTokens(css) {
			values, ok := valuesWritten(line)
			if !ok {
				t.Errorf("%s: a line that is none the stylesheet writes: %q", theme.ID, line)
			}
			for _, v := range values {
				if !servedColour.MatchString(v) {
					t.Errorf("%s: a value that is no colour the stylesheet may hold: %q", theme.ID, v)
				}
				// By another measure than the writer's own pattern.
				if !onlyAColoursBytes(v) {
					t.Errorf("%s: a value with more in it than a colour's words and bytes: %q", theme.ID, v)
				}
			}
		}
		// In the slk look the same file, with a colour for every other
		// variable: a file is written whole there or not at all, and this
		// one is not whole.
		filled := PageTheme{ID: theme.ID, Appearance: theme.Appearance, Vars: map[string]string{}}
		for _, v := range themeVars {
			filled.Vars[v.name] = "#445566"
		}
		for name, value := range theme.Vars {
			filled.Vars[name] = value
		}
		if css := firstPaintCSS("slk", filled.ID, "system", []PageTheme{filled}); theme.ID == "direct" && css != "" {
			t.Errorf("%s, filled to every variable, in the slk look wrote:\n%s", theme.ID, css)
		}
		own := strings.ReplaceAll(css, darkTokenRules(), "") // less the page's own stylesheets' text
		for _, bad := range []string{"</", "url(", "/*", "@import", "display", "x.example", "script", "\\"} {
			if strings.Contains(own, bad) {
				t.Errorf("%s: the stylesheet holds %q:\n%s", theme.ID, bad, css)
			}
		}
	}
	// The measure is one: it passes no hostile value, and every colour of
	// the built-in themes and of the checks' theme files.
	// A value whose brackets do not close would take what follows it in
	// the stylesheet as its own.
	for _, v := range append(hostile, "rgb(0 0 0", "rgb(0 0 0))", ")rgb(0 0 0(", "color-mix(in srgb, #fff 12%, transparent") {
		if onlyAColoursBytes(v) {
			t.Errorf("onlyAColoursBytes passes %q", v)
		}
	}
	files, _ := ReadThemes(filepath.Join("..", "..", "tools", "pagetest", "fixture", "themes", "files"))
	files = append(files, snowMissingComma(t))
	for _, look := range []string{"t3", "slk"} {
		for _, id := range []string{"harbor-night", "paper-light", "snow-missing-comma", "t3-chat", "grove", "ocean", "ember", "iris"} {
			for _, mode := range []string{"light", "dark"} {
				css := firstPaintCSS(look, id, mode, files)
				if look == "slk" && id == "paper-light" && css == "" {
					continue // a file that leaves a variable out
				}
				lines := linesOutsideTheDarkTokens(css)
				if len(lines) < 5 {
					t.Errorf("%s in the %s look under Mode %s writes %d lines", id, look, mode, len(lines))
				}
				for _, line := range lines {
					values, ok := valuesWritten(line)
					if !ok {
						t.Errorf("%s in the %s look under Mode %s: %q", id, look, mode, line)
					}
					for _, v := range values {
						if !onlyAColoursBytes(v) {
							t.Errorf("%s in the %s look under Mode %s: %q in %q", id, look, mode, v, line)
						}
					}
				}
			}
		}
	}
	// An appearance that is neither of the two writes nothing.
	if css := firstPaintCSS("t3", "odd", "dark", []PageTheme{{ID: "odd", Appearance: "dark; } html { display: none", Vars: map[string]string{"--ground": "#000000"}}}); css != "" {
		t.Errorf("a theme of no appearance wrote:\n%s", css)
	}
}

// GET first-paint.css is the page's own, behind the token as its other
// files are, and reads the choice and the theme folder as each request
// arrives: a reload after a change of the theme gets the new one.
func TestFirstPaintRouteReadsTheChoiceEachTime(t *testing.T) {
	dir := writeThemes(t, map[string]string{
		"harbor-night.json": `{"name": "Harbor Night", "appearance": "dark", "colors": {"canvas": "#101820", "accent": "#6cb4ff"}}`,
	})
	t.Setenv(ThemesEnv, dir)
	t.Setenv("XDG_CONFIG_HOME", t.TempDir()) // slk's own folder: none
	_, srv := serveTest(t, nil)
	read := func() string {
		resp, body := get(t, srv.URL()+"first-paint.css")
		if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/css; charset=utf-8" || resp.Header.Get("Cache-Control") != "no-store" {
			t.Fatalf("%d %s %s", resp.StatusCode, resp.Header.Get("Content-Type"), resp.Header.Get("Cache-Control"))
		}
		return body
	}
	if css := read(); css != firstPaintCSS("t3", "default", "system", nil) || !strings.Contains(css, "@media (prefers-color-scheme: dark)") {
		t.Errorf("a server with no settings: not Default under Mode system:\n%s", css)
	}
	rows := rowStore{}
	srv.SetSettings(testResolver(t, rows, nil))
	if css := read(); css != firstPaintCSS("t3", "default", "system", nil) {
		t.Errorf("with nothing changed:\n%s", css)
	}
	rows[settings.PageTheme] = "harbor-night"
	if css := read(); !strings.Contains(css, "{ --ground: #101820; }") || !strings.Contains(css, "color-scheme: dark") {
		t.Errorf("after the theme was chosen:\n%s", css)
	}
	rows[settings.PageTheme], rows[settings.PageMode] = "default", "dark"
	if css := read(); css != darkTokenRules() {
		t.Errorf("after Default and Mode dark were chosen:\n%s", css)
	}
	if err := os.Remove(filepath.Join(dir, "harbor-night.json")); err != nil {
		t.Fatal(err)
	}
	rows[settings.PageTheme], rows[settings.PageLook] = "harbor-night", "slk"
	if css := read(); css != "" {
		t.Errorf("a theme whose file is gone, in the slk look: not Default:\n%s", css)
	}
	if resp, _ := get(t, strings.TrimSuffix(srv.URL(), "/")+"x/first-paint.css"); resp.StatusCode != 404 {
		t.Errorf("without the token: %d", resp.StatusCode)
	}
	page := func() string { _, body := get(t, srv.URL()); return body }
	if body := page(); !strings.Contains(body, "<link rel=\"stylesheet\" href=\"first-paint.css\">\n<script ") || strings.Contains(body, "<style") || strings.Contains(body, " style=") {
		t.Error("the page does not link first-paint.css after its other stylesheets, or holds style of its own")
	}
}

// The stylesheet for each choice the page's checks make, which the
// checks' stand-in slk serves (tools/pagetest/lib.mjs): each Mode of
// Default, of the built-in themes and of the checks' theme files in the
// t3 look, and of Default, the theme files and Snow (snowMissingComma)
// in the slk look. A key is "look theme mode".
//
//	tools/go.sh test ./internal/gui -run TestFirstPaintFixture -args -write-fixtures
func TestFirstPaintFixture(t *testing.T) {
	files, _ := ReadThemes(filepath.Join("..", "..", "tools", "pagetest", "fixture", "themes", "files"))
	ids := map[string][]string{"t3": {settings.DefaultTheme}, "slk": {settings.DefaultTheme}}
	for _, b := range BuiltinThemes() {
		ids["t3"] = append(ids["t3"], b.ID)
	}
	for _, f := range files {
		ids["t3"], ids["slk"] = append(ids["t3"], f.ID), append(ids["slk"], f.ID)
	}
	snow := snowMissingComma(t)
	files = append(files, snow)
	ids["slk"] = append(ids["slk"], snow.ID)
	sheets := map[string]string{}
	for _, look := range []string{"t3", "slk"} {
		for _, id := range ids[look] {
			for _, mode := range []string{"system", "light", "dark"} {
				sheets[look+" "+id+" "+mode] = firstPaintCSS(look, id, mode, files)
			}
		}
	}
	body, err := json.MarshalIndent(sheets, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	checkFixture(t, "first-paint", "answer.json", string(body)+"\n")
	theme, err := json.MarshalIndent(snow, "", " ")
	if err != nil {
		t.Fatal(err)
	}
	checkFixture(t, "first-paint", "snow-missing-comma.json", string(theme)+"\n")
}

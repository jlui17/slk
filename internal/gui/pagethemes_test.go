package gui

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// writeThemes makes a theme folder holding files (name to content).
func writeThemes(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, body := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func skippedNames(s []SkippedTheme) []string {
	out := []string{}
	for _, x := range s {
		out = append(out, x.File)
	}
	return out
}

// The full form (every role in colors) and the short form (canvas and
// accent seeds, a few colors) both load, and their colours land on the
// page's variables by themeVars.
func TestReadThemesTakesBothForms(t *testing.T) {
	dir := writeThemes(t, map[string]string{
		"harbor-night.json": `{"version": 1, "name": "  Harbor Night  ", "appearance": "dark", "colors": {
			"canvas": "#101820", "sidebar": "#0c131a", "surface": "#16202a", "text": "#e6edf3",
			"textMuted": "#8b98a5", "border": "#24313d", "accent": "#5aa9ff", "warning": "#f0a030",
			"warningForeground": "#f5c060", "warningSurface": "#2a2214", "terminalCursor": "#ffffff"}}`,
		"paper-mint.json": `{"name": "Paper", "appearance": "light", "canvas": "#fafaf7", "accent": "#2255cc",
			"colors": {"text": "rgb(30, 30, 30)", "border": "hsl(40 10% 85%)", "inventedRole": "#123456"}}`,
	})
	themes, skipped := ReadThemes(dir)
	if len(skipped) != 0 || len(themes) != 2 {
		t.Fatalf("themes %+v, skipped %+v", themes, skipped)
	}
	night, paper := themes[0], themes[1]
	if night.ID != "harbor-night" || night.Name != "Harbor Night" || night.Appearance != "dark" {
		t.Errorf("full form: %+v", night)
	}
	for name, want := range map[string]string{
		"--ground":       "#101820",
		"--sunk":         "#0c131a",
		"--card":         "#16202a",
		"--ink-bold":     "#e6edf3",
		"--ink":          "color-mix(in srgb, #e6edf3 88%, #101820)",
		"--ink-muted":    "#8b98a5",
		"--line":         "#24313d",
		"--line-strong":  "#24313d",
		"--blue":         "#5aa9ff",
		"--primary":      "#5aa9ff",
		"--amber":        "#f5c060",
		"--amber-dot":    "#f0a030",
		"--amber-wash":   "#2a2214",
		"--pn-amber-row": "color-mix(in srgb, #2a2214 60%, #0c131a)",
		"--amber-edge":   "color-mix(in srgb, #f0a030 45%, transparent)",
	} {
		if got := night.Vars[name]; got != want {
			t.Errorf("full form %s = %q, want %q", name, got, want)
		}
	}
	if _, ok := night.Vars["--on-primary"]; ok {
		t.Errorf("full form sets --on-primary with no role for it: %q", night.Vars["--on-primary"])
	}
	if paper.ID != "paper-mint" || paper.Appearance != "light" || paper.Vars["--ground"] != "#fafaf7" ||
		paper.Vars["--card"] != "#fafaf7" || paper.Vars["--blue"] != "#2255cc" ||
		paper.Vars["--ink-bold"] != "rgb(30, 30, 30)" || paper.Vars["--line"] != "hsl(40 10% 85%)" {
		t.Errorf("short form: %+v", paper)
	}
	if _, ok := paper.Vars["--amber"]; ok {
		t.Errorf("short form sets --amber with no warning role")
	}
}

// A colour outside colourPattern drops its role only; the file loads.
func TestReadThemesDropsABadColourOnly(t *testing.T) {
	cases := map[string]bool{
		"#abc": true, "#abcd": true, "#a1b2c3": true, "#A1B2C3D4": true,
		"rgb(10, 20, 30)": true, "rgba(10,20,30,0.5)": true, "rgb(10 20 30 / 50%)": true,
		"hsl(210deg 40% 50%)": true, "hsla(210, 40%, 50%, .4)": true, "oklch(62% 0.12 250)": true,
		"oklch(0.62 0.12 250 / 0.8)": true,
		"RGB(1,2,3)":                 false, "h\u017fl(210 40% 50%)": false, "o\u212Alch(62% 0.12 250)": false,
		"rgb(1,\n2,3)": false, "rgb(1,\t2,3)": false, "rgb(1,\f2,3)": false, "rgb(1,\r2,3)": false,
		"rgb(\u0661,2,3)": false,
		"red":             false, "transparent": false, "#abcde": false, "#ggg": false, "var(--ground)": false,
		"rgb(1,2,3);color:red": false, "rgb(1,2)": false, "url(x.png)": false, "rgb(1,2,3) }": false,
		"color-mix(in srgb, #fff 50%, #000)": false, "oklch(calc(1) 2 3)": false, "": false,
	}
	for value, ok := range cases {
		if colourPattern.MatchString(value) != ok {
			t.Errorf("colourPattern(%q) = %v, want %v", value, !ok, ok)
		}
	}
	dir := writeThemes(t, map[string]string{
		"dusk.json": `{"name": "Dusk", "appearance": "dark", "colors": {"canvas": "red", "text": "#eeeeee",
			"border": "rgb(1,2,3);} body{background:url(//x)}", "accent": "#3366ff"}}`,
	})
	themes, skipped := ReadThemes(dir)
	if len(themes) != 1 || len(skipped) != 0 {
		t.Fatalf("themes %+v, skipped %+v", themes, skipped)
	}
	v := themes[0].Vars
	if _, ok := v["--ground"]; ok {
		t.Errorf("a named colour reached --ground: %q", v["--ground"])
	}
	if _, ok := v["--line"]; ok {
		t.Errorf("a value with more than a colour reached --line: %q", v["--line"])
	}
	if v["--ink-bold"] != "#eeeeee" || v["--blue"] != "#3366ff" || v["--ink"] != "#eeeeee" {
		t.Errorf("the good colours: %+v", v)
	}
}

// A file that breaks a rule is skipped with a reason, and the others
// still load: broken JSON, too large, no name, a bad appearance, a bad
// seed, no colours, a bad version, a reserved or badly formed file name,
// a link, a folder. An empty file is skipped without a word.
func TestReadThemesSkipsABrokenFileAndKeepsTheRest(t *testing.T) {
	good := `{"name": "Good", "appearance": "light", "colors": {"canvas": "#ffffff"}}`
	dir := writeThemes(t, map[string]string{
		"a-good.json":        good,
		"broken.json":        `{"name": "Broken", "appearance": "light", "colors": {`,
		"too-big.json":       `{"name": "Big", "appearance": "light", "colors": {"canvas": "#fff"}}` + strings.Repeat(" ", maxThemeBytes),
		"no-name.json":       `{"name": "   ", "appearance": "light", "colors": {"canvas": "#fff"}}`,
		"long-name.json":     `{"name": "` + strings.Repeat("n", maxThemeName+1) + `", "appearance": "light", "colors": {"canvas": "#fff"}}`,
		"sepia.json":         `{"name": "Sepia", "appearance": "sepia", "colors": {"canvas": "#fff"}}`,
		"bad-seed.json":      `{"name": "Seed", "appearance": "dark", "canvas": "#11223344", "accent": "#123"}`,
		"one-seed.json":      `{"name": "One", "appearance": "dark", "canvas": "#112233"}`,
		"version-two.json":   `{"version": 2, "name": "V2", "appearance": "dark", "colors": {"canvas": "#000"}}`,
		"number-colour.json": `{"name": "N", "appearance": "dark", "colors": {"canvas": 12}}`,
		"bad-key.json":       `{"name": "K", "appearance": "dark", "colors": {"9lives": "#000"}}`,
		"array.json":         `[1, 2]`,
		"dark.json":          good,
		"Upper.json":         good,
		"empty.json":         "  \n ",
		"notes.txt":          "not a theme",
	})
	if err := os.Symlink(filepath.Join(dir, "a-good.json"), filepath.Join(dir, "linked.json")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(dir, "folder.json"), 0o755); err != nil {
		t.Fatal(err)
	}
	themes, skipped := ReadThemes(dir)
	if len(themes) != 1 || themes[0].ID != "a-good" {
		t.Errorf("themes %+v, want only a-good", themes)
	}
	want := []string{"Upper.json", "array.json", "bad-key.json", "bad-seed.json", "broken.json", "dark.json",
		"folder.json", "linked.json", "long-name.json", "no-name.json", "number-colour.json", "one-seed.json",
		"sepia.json", "too-big.json", "version-two.json"}
	if got := skippedNames(skipped); strings.Join(got, " ") != strings.Join(want, " ") {
		t.Errorf("skipped %q,\nwant    %q", got, want)
	}
	for _, s := range skipped {
		if s.Why == "" || strings.ContainsAny(s.Why, "<>") {
			t.Errorf("%s: why %q", s.File, s.Why)
		}
	}
}

// A missing folder holds no themes and says nothing.
func TestReadThemesWithNoFolder(t *testing.T) {
	themes, skipped := ReadThemes(filepath.Join(t.TempDir(), "not-there"))
	if len(themes) != 0 || len(skipped) != 0 || themes == nil || skipped == nil {
		t.Errorf("themes %#v, skipped %#v", themes, skipped)
	}
}

// T3 Code's caps: the first 32 files are examined, and the accepted
// files together stay within 2 MiB.
func TestReadThemesCaps(t *testing.T) {
	files := map[string]string{}
	for i := range maxThemeFiles + 2 {
		files[fmt.Sprintf("t%02d.json", i)] = `{"name": "T", "appearance": "dark", "colors": {"canvas": "#000"}}`
	}
	themes, skipped := ReadThemes(writeThemes(t, files))
	if len(themes) != maxThemeFiles || len(skipped) != 1 || skipped[0].Why != "2 more theme files are not read: slk reads the first 32." {
		t.Errorf("%d themes, skipped %q", len(themes), skipped)
	}

	files = map[string]string{}
	pad := strings.Repeat(" ", 600_000)
	for i := range 4 {
		files[fmt.Sprintf("big%d.json", i)] = `{"name": "B", "appearance": "dark", "colors": {"canvas": "#000"}}` + pad
	}
	themes, skipped = ReadThemes(writeThemes(t, files))
	if len(themes) != 3 || strings.Join(skippedNames(skipped), " ") != "big3.json" {
		t.Errorf("%d themes, skipped %q", len(themes), skippedNames(skipped))
	}
}

// GET themes reads the folder ThemesEnv names on each request, so a file
// added shows on the next one; a name with markup in it goes out as JSON
// text, which the page shows as text (themes.js), and no "<" leaves raw.
func TestThemesRouteReadsTheFolderEachTime(t *testing.T) {
	dir := writeThemes(t, map[string]string{
		"tags.json": `{"name": "<img src=x onerror=alert(1)>", "appearance": "dark", "colors": {"canvas": "#000000"}}`,
	})
	t.Setenv(ThemesEnv, dir)
	_, srv := serveTest(t, nil)
	type answer struct {
		Names   []string
		Themes  []PageTheme
		Skipped []SkippedTheme
	}
	read := func() (answer, string) {
		resp, body := get(t, srv.URL()+"themes")
		var a answer
		if resp.StatusCode != 200 || json.Unmarshal([]byte(body), &a) != nil {
			t.Fatalf("%d %s", resp.StatusCode, body)
		}
		return a, body
	}
	a, body := read()
	if strings.Contains(body, "<") || len(a.Themes) != 1 || a.Themes[0].Name != "<img src=x onerror=alert(1)>" {
		t.Errorf("first answer: %s", body)
	}
	if len(a.Names) != len(themeVars) || a.Names[0] != "--ground" {
		t.Errorf("names %q", a.Names)
	}
	if err := os.WriteFile(filepath.Join(dir, "later.json"), []byte(`{"name": "Later", "appearance": "light", "canvas": "#ffffff", "accent": "#0044aa"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if a, body = read(); len(a.Themes) != 2 || a.Themes[0].ID != "later" {
		t.Errorf("after a file was added: %s", body)
	}
	if resp, _ := get(t, strings.TrimSuffix(srv.URL(), "/")+"x/themes"); resp.StatusCode != 404 {
		t.Errorf("without the token: %d", resp.StatusCode)
	}
}

// ThemesDir is ThemesEnv, else page-themes in slk's config folder.
func TestThemesDir(t *testing.T) {
	t.Setenv(ThemesEnv, "/srv/themes")
	if got := ThemesDir(); got != "/srv/themes" {
		t.Errorf("with %s: %q", ThemesEnv, got)
	}
	t.Setenv(ThemesEnv, "")
	t.Setenv("XDG_CONFIG_HOME", "/cfg")
	if got := ThemesDir(); got != filepath.Join("/cfg", "slk", "page-themes") {
		t.Errorf("with XDG_CONFIG_HOME: %q", got)
	}
	t.Setenv("XDG_CONFIG_HOME", "")
	t.Setenv("HOME", "/home/reader")
	if got := ThemesDir(); got != filepath.Join("/home/reader", ".config", "slk", "page-themes") {
		t.Errorf("with HOME: %q", got)
	}
}

// The answer GET themes gives for the invented theme files the page's
// check serves (tools/pagetest/themes.mjs).
//
//	tools/go.sh test ./internal/gui -run TestThemesFixture -args -write-fixtures
func TestThemesFixture(t *testing.T) {
	themes, skipped := ReadThemes(filepath.Join("..", "..", "tools", "pagetest", "fixture", "themes", "files"))
	names := make([]string, len(themeVars))
	for i, v := range themeVars {
		names[i] = v.name
	}
	body, err := json.MarshalIndent(map[string]any{"names": names, "themes": themes, "skipped": skipped}, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	checkFixture(t, "themes", "answer.json", string(body)+"\n")
}

// However many files the folder holds, the answer names at most the 32
// read and one line for the rest, so the page's line about them has a
// bound (themes.js names three of them at most).
func TestReadThemesBoundsTheSkippedList(t *testing.T) {
	files := map[string]string{}
	for i := range 2000 {
		files[fmt.Sprintf("broken-%04d.json", i)] = "{"
	}
	_, skipped := ReadThemes(writeThemes(t, files))
	if len(skipped) != maxThemeFiles+1 || skipped[maxThemeFiles].Why != "1968 more theme files are not read: slk reads the first 32." {
		t.Errorf("%d skipped, last %+v", len(skipped), skipped[len(skipped)-1])
	}
}

// A file's css goes to the page unchanged, tab and newline included; a
// file whose css holds any other control character, or is over the
// cap, is skipped and named with why. A file with no css sends none.
func TestReadThemesSendsTheCSS(t *testing.T) {
	file := func(css string) string {
		b, _ := json.Marshal(css)
		return `{"name": "C", "appearance": "dark", "colors": {"canvas": "#000000"}, "css": ` + string(b) + `}`
	}
	decor := "[data-chat-composer-form]::after{content:'';\n\twidth:8px}\n@keyframes k{to{opacity:0}}"
	dir := writeThemes(t, map[string]string{
		"a-plain.json":   `{"name": "P", "appearance": "dark", "colors": {"canvas": "#000000"}}`,
		"b-decor.json":   file(decor),
		"c-nul.json":     file("a::after{content:''}\x00"),
		"d-escape.json":  file("a::after{content:'\x1b[2J'}"),
		"e-deep.json":    file("a::after{" + strings.Repeat("&{", 2000) + strings.Repeat("}", 2001)),
		"f-delete.json":  file("a::after{content:'\x7f'}"),
		"g-c1.json":      file("a::after{content:'\u0085'}"),
		"h-too-big.json": file(strings.Repeat("a", maxThemeCSS+1)),
		"i-number.json":  `{"name": "N", "appearance": "dark", "colors": {"canvas": "#000000"}, "css": 12}`,
	})
	themes, skipped := ReadThemes(dir)
	if len(themes) != 2 || themes[0].CSS != "" || themes[1].CSS != decor {
		t.Fatalf("themes %+v", themes)
	}
	why := map[string]string{}
	for _, s := range skipped {
		why[s.File] = s.Why
	}
	control := "Its css holds a control character: only tab, newline and carriage return may be in it."
	tooBig := fmt.Sprintf("Its css must be text of at most %d characters.", maxThemeCSS)
	want := map[string]string{"c-nul.json": control, "d-escape.json": control, "e-deep.json": "Its css holds more than 2000 { characters.",
		"f-delete.json": control, "g-c1.json": control, "h-too-big.json": tooBig, "i-number.json": tooBig}
	if len(why) != len(want) {
		t.Errorf("skipped %+v", skipped)
	}
	for f, w := range want {
		if why[f] != w {
			t.Errorf("%s: why %q, want %q", f, why[f], w)
		}
	}

	t.Setenv(ThemesEnv, dir)
	_, srv := serveTest(t, nil)
	_, body := get(t, srv.URL()+"themes")
	var a struct{ Themes []map[string]any }
	if err := json.Unmarshal([]byte(body), &a); err != nil || len(a.Themes) != 2 {
		t.Fatalf("%v %s", err, body)
	}
	if _, ok := a.Themes[0]["css"]; ok {
		t.Errorf("a file with no css sends css: %v", a.Themes[0])
	}
	if a.Themes[1]["css"] != decor {
		t.Errorf("css sent %q, want %q", a.Themes[1]["css"], decor)
	}
}

// The page's CSP lets in a data: image, which a theme's decoration
// draws and which makes no request, and nothing else it did not before.
func TestPageCSPAllowsDataImages(t *testing.T) {
	_, srv := serveTest(t, nil)
	resp, _ := get(t, srv.URL())
	want := "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
	if got := resp.Header.Get("Content-Security-Policy"); got != want {
		t.Errorf("CSP %q,\nwant %q", got, want)
	}
}

// A file saved on Windows (CR LF) loads with its css as written. A css
// with up to 2,000 { loads, however they sit; one more is refused, counted
// raw: Chrome kills the page's renderer on 6,000 nested blocks, and each
// recipe below hides them from a counter that reads strings, comments or
// url() as Chrome might not.
func TestReadThemesCSSReturnsAndBraces(t *testing.T) {
	file := func(css string) string {
		b, _ := json.Marshal(css)
		return `{"name": "C", "appearance": "dark", "colors": {"canvas": "#000000"}, "css": ` + string(b) + `}`
	}
	host := "[data-chat-composer-form]::before{"
	deep := strings.Repeat("&{", 6000) + strings.Repeat("}", 6000)
	crlf := "a::after{content:''}\r\n@media all{a::before{content:''}}\r\n"
	in2000 := "a::after{" + strings.Repeat("&{", 1999) + strings.Repeat("}", 2000)
	inURL := "a::after{background:url(" + strings.Repeat("{", 20) + ")}"
	dir := writeThemes(t, map[string]string{
		"a-crlf.json":       file(crlf),
		"b-2000.json":       file(in2000),
		"c-2001.json":       file(in2000 + "b{}"),
		"d-url-braces.json": file(inURL),
		"e-newline.json":    file(host + "content:\"x\n;" + deep + "}"),
		"f-return.json":     file(host + "content:\"x\r;" + deep + "}"),
		"g-url-quote.json":  file(host + "background:url(x\"y);" + deep + "}/*\"*/"),
		"h-url-apos.json":   file(host + "background:url(x'y);" + deep + "}/*'*/"),
	})
	themes, skipped := ReadThemes(dir)
	got := map[string]string{}
	for _, th := range themes {
		got[th.ID] = th.CSS
	}
	if got["a-crlf"] != crlf || got["b-2000"] != in2000 || got["d-url-braces"] != inURL || len(themes) != 3 {
		t.Errorf("themes %d: %v", len(themes), func() []string {
			ids := []string{}
			for id := range got {
				ids = append(ids, id)
			}
			return ids
		}())
	}
	braces := "Its css holds more than 2000 { characters."
	want := []string{"c-2001.json", "e-newline.json", "f-return.json", "g-url-quote.json", "h-url-apos.json"}
	if len(skipped) != len(want) {
		t.Fatalf("skipped %+v", skipped)
	}
	for i, s := range skipped {
		if s.File != want[i] || s.Why != braces {
			t.Errorf("skipped %d: %+v, want %s: %q", i, s, want[i], braces)
		}
	}
}

// The same raw cap holds for ( and [: Chrome's selector, @supports and
// @media parsers recurse on nested parentheses, and a css of one or two {
// killed the page's renderer at every load. 2,000 of each loads.
func TestReadThemesCapsParenthesesAndBrackets(t *testing.T) {
	file := func(css string) string {
		b, _ := json.Marshal(css)
		return `{"name": "C", "appearance": "dark", "colors": {"canvas": "#000000"}, "css": ` + string(b) + `}`
	}
	L := "[data-chat-composer-form]"
	r := strings.Repeat
	decor := L + `::after{content:"";bottom:100%;left:24px;width:48px;height:48px}`
	in2000 := r(":is(", 1999) + "a" + r(")", 1999) + "::after{}" + L + "::before{}"
	dir := writeThemes(t, map[string]string{
		"a-is-2000.json":  file(in2000),
		"b-is.json":       file(r(":is(", 16000) + L + r(")", 16000) + "::after{opacity:1}" + decor),
		"c-not.json":      file(L + r(":not(", 15000) + ".zz" + r(")", 15000) + "::after{opacity:1}" + decor),
		"d-where.json":    file(r(":where(", 12400) + L + r(")", 12400) + "::after{opacity:1}"),
		"e-supports.json": file("@supports " + r("(", 40000) + "display:block" + r(")", 40000) + "{" + decor + "}"),
		"f-selector.json": file("@supports selector(" + r(":is(", 18000) + "a" + r(")", 18000) + "){" + decor + "}"),
		"g-media.json":    file("@media " + r("(", 40000) + "width > 1px" + r(")", 40000) + "{" + decor + "}"),
		"h-brackets.json": file(r("[", 2001) + "{}"),
		"i-brackets.json": file(r("[x]", 2000) + "{}"),
	})
	themes, skipped := ReadThemes(dir)
	if len(themes) != 2 || themes[0].ID != "a-is-2000" || themes[1].ID != "i-brackets" {
		t.Errorf("themes %d, want a-is-2000 and i-brackets", len(themes))
	}
	paren := "Its css holds more than 2000 ( characters."
	want := map[string]string{"b-is.json": paren, "c-not.json": paren, "d-where.json": paren, "e-supports.json": paren,
		"f-selector.json": paren, "g-media.json": paren, "h-brackets.json": "Its css holds more than 2000 [ characters."}
	if len(skipped) != len(want) {
		t.Errorf("skipped %+v", skipped)
	}
	for _, s := range skipped {
		if want[s.File] != s.Why {
			t.Errorf("%s: why %q, want %q", s.File, s.Why, want[s.File])
		}
	}
}

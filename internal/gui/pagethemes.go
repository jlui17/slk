package gui

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Theme files: a reader drops a T3 Code theme file (its JSON, unchanged)
// into slk's page-themes folder, and Ctrl+Y on the page reaches it
// (themes.js). slk reads the folder each time the page asks, so a new
// file shows after a page reload. Every string in a file is untrusted:
// a colour reaches the page only when it matches colourPattern, and the
// page sets it with the CSSOM, never as style text. A file that breaks a
// rule is skipped, and the page names it and why in one line. A file's
// css goes to the page as text, and the page keeps only its decorations
// (themes.js, applyCSS). docs/fork.md, "Theme files", has the format and
// the limits.

// ThemesEnv names the folder the page's theme files are read from. Unset,
// it is page-themes in slk's config folder.
const ThemesEnv = "SLK_PAGE_THEMES"

// T3 Code's own limits on its theme folder (environmentTheme.ts), kept so
// a file one accepts the other does too.
const (
	maxThemeFiles  = 32                  // files examined, in name order
	maxThemeBytes  = 6*100_000 + 16*1024 // one file; tools/run-docker.sh copies one byte past it, keep the two together
	maxThemesBytes = 2 << 20             // every accepted file together
	maxThemeName   = 48                  // characters, once trimmed
	maxThemeValue  = 64                  // characters in one colour
	maxThemeCSS    = 100_000             // characters in the css field
	maxCSSBrackets = 2000                // each of {, ( and [ in the css, raw (themes.js, bracketMax): Chrome's parsers die on thousands nested
)

var (
	themeIDPattern   = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,47}$`)
	themeRolePattern = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9]{0,63}$`)
	themeSeedPattern = regexp.MustCompile(`^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$`)
	// colourPattern is every colour a theme file may give: hex with or
	// without alpha, or rgb(), rgba(), hsl(), hsla() or oklch() of plain
	// numbers, in ASCII only: a function name in lower case, spaces as
	// the only blank. Nothing else can sit in a value that matches it, so
	// no value can end a declaration or load anything. A named colour, or
	// a function of other words (var(), color-mix(), ...), drops its role.
	colourPattern = regexp.MustCompile(`^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(?:rgba?|hsla?|oklch)\( *` +
		colourNumber + `(?: *, *| +)` + colourNumber + `(?: *, *| +)` + colourNumber + `(?: *[,/] *` + colourNumber + `)? *\))$`)
	// T3 Code's ids for its own themes, which a file may not take.
	reservedThemeIDs = map[string]bool{
		"system": true, "light": true, "dark": true, "t3-chat": true, "grove": true, "ocean": true,
		"ember": true, "iris": true, "t3-chat-dark": true, "t3-grove": true, "t3-ocean": true,
		"t3-ember": true, "t3-iris": true, "t3-code": true,
	}
)

const colourNumber = `[+-]?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:%|deg)?`

// PageTheme is one theme file as the page takes it: Vars holds a value
// for each page variable the file's colours give (themeVars), and CSS
// the file's css, which the page filters down to decorations.
type PageTheme struct {
	ID         string            `json:"id"`
	Name       string            `json:"name"`
	Appearance string            `json:"appearance"`
	Vars       map[string]string `json:"vars"`
	CSS        string            `json:"css,omitempty"`
}

// SkippedTheme is a file the page does not offer, and why, in words.
type SkippedTheme struct {
	File string `json:"file"`
	Why  string `json:"why"`
}

// themeVar is one of the page's colour variables and how a theme's roles
// give it: the first role of from the theme has, or, with mix set, a
// mix of the first and an optional second role (see value).
type themeVar struct {
	name string
	from []string
	mix  string // "": the role itself; else color-mix's percentage of the role
	over string // the role mixed in at mix, after from's; "" is transparent
}

// themeVars maps T3 Code's roles onto the page's variables, those of
// page.css, look-t3.css and pinned.css. A variable no role gives keeps
// the built-in look's value of the theme's appearance (themes.js).
var themeVars = []themeVar{
	{name: "--ground", from: []string{"canvas"}},
	{name: "--sunk", from: []string{"sidebar", "canvas"}},
	{name: "--card", from: []string{"surface", "canvas"}},
	{name: "--float", from: []string{"surfaceOverlay", "surface"}},
	{name: "--well", from: []string{"codeBackground", "surface"}},
	{name: "--raised", from: []string{"accentSurface", "secondary", "muted"}},
	{name: "--soft", from: []string{"muted", "secondary"}},
	{name: "--line", from: []string{"border"}},
	{name: "--line-strong", from: []string{"input", "border"}},
	{name: "--ink-bold", from: []string{"text"}},
	{name: "--ink-name", from: []string{"text"}},
	{name: "--ink", from: []string{"text"}, mix: "88%", over: "canvas"},
	{name: "--ink-quote", from: []string{"textMuted", "mutedForeground"}},
	{name: "--ink-muted", from: []string{"textMuted", "mutedForeground"}},
	{name: "--blue", from: []string{"accent"}},
	{name: "--blue-wash", from: []string{"accent"}, mix: "12%"},
	{name: "--primary", from: []string{"messageAction", "accent"}},
	{name: "--on-primary", from: []string{"messageActionForeground", "accentForeground"}},
	{name: "--amber", from: []string{"warningForeground", "warning"}},
	{name: "--amber-on-wash", from: []string{"warningForeground", "warning"}},
	{name: "--amber-dot", from: []string{"warning"}},
	{name: "--amber-wash", from: []string{"warningSurface"}},
	{name: "--amber-edge", from: []string{"warning"}, mix: "45%"},
	{name: "--pn-amber", from: []string{"warningForeground", "warning"}},
	{name: "--pn-amber-wash", from: []string{"warningSurface"}},
	{name: "--pn-amber-row", from: []string{"warningSurface"}, mix: "60%", over: "sidebar"},
	{name: "--pn-amber-edge", from: []string{"warning"}, mix: "50%"},
	{name: "--sel", from: []string{"accentSurface", "sidebarRowHover"}},
	{name: "--hover", from: []string{"toolbarControlHover", "sidebarRowHover"}},
	{name: "--sb-hover", from: []string{"sidebarRowHover"}},
	{name: "--sb-open", from: []string{"sidebarRowSelected", "sidebarRowActive"}},
	{name: "--pn-open", from: []string{"sidebarRowSelected", "sidebarRowActive"}},
	{name: "--kbd", from: []string{"toolbarControl", "secondary"}},
	{name: "--kbd-edge", from: []string{"toolbarBorder", "border"}},
	{name: "--composer-edge", from: []string{"border"}},
	{name: "--inline-code", from: []string{"text"}, mix: "10%"},
}

// t3Roles is T3 Code's 63 colour roles (themePalettes.ts); a file's role
// outside it is ignored, as T3 Code ignores it.
var t3Roles = map[string]bool{}

func init() {
	for _, r := range strings.Fields(`canvas chrome toolbar toolbarForeground toolbarBorder toolbarControl
		toolbarControlForeground toolbarControlHover surface surfaceRaised surfaceOverlay text textMuted
		border input focus accent accentForeground secondary secondaryForeground muted mutedForeground
		placeholder secondaryLabel iconMuted error errorForeground errorSurface warning warningForeground
		warningSurface update updateForeground updateSurface accentSurface accentSurfaceForeground
		messageSurface messageForeground messageAction messageActionForeground messageActionHover
		codeBackground codeForeground searchMatchBackground searchMatchForeground
		searchMatchActiveBackground searchMatchActiveForeground sidebar sidebarForeground
		sidebarMutedForeground sidebarControlSurface sidebarRowHover sidebarRowActive sidebarRowSelected
		sidebarBorder terminalBackground terminalForeground terminalCursor terminalSelection
		terminalScrollbar terminalScrollbarHover`) {
		t3Roles[r] = true
	}
}

// value is v's value for a theme's roles, or "" when none of its roles
// is there. A mix's second role falls back to canvas.
func (v themeVar) value(roles map[string]string) string {
	first := ""
	for _, r := range v.from {
		if c, ok := roles[r]; ok {
			first = c
			break
		}
	}
	if first == "" || v.mix == "" {
		return first
	}
	over := "transparent"
	if v.over != "" {
		over = roles[v.over]
		if over == "" {
			over = roles["canvas"]
		}
		if over == "" {
			return first
		}
	}
	return fmt.Sprintf("color-mix(in srgb, %s %s, %s)", first, v.mix, over)
}

// ThemesDir is the folder theme files are read from: ThemesEnv, else
// page-themes in slk's config folder ($XDG_CONFIG_HOME/slk, else
// ~/.config/slk, as cmd/slk's xdgConfig), else "" when there is no home.
func ThemesDir() string {
	if dir := os.Getenv(ThemesEnv); dir != "" {
		return dir
	}
	if dir := os.Getenv("XDG_CONFIG_HOME"); dir != "" {
		return filepath.Join(dir, "slk", "page-themes")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".config", "slk", "page-themes")
}

// ReadThemes reads every theme file in dir, in name order. A missing
// folder holds no themes and is no error.
func ReadThemes(dir string) (themes []PageTheme, skipped []SkippedTheme) {
	themes, skipped = []PageTheme{}, []SkippedTheme{}
	if dir == "" {
		return
	}
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return
	}
	if err != nil {
		return themes, append(skipped, SkippedTheme{"", "The theme folder could not be read."})
	}
	examined, total, past := 0, 0, 0
	for _, e := range entries {
		name := e.Name()
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		if examined++; examined > maxThemeFiles {
			past++ // counted, and named in one line below, so the answer has a bound
			continue
		}
		data, why := readThemeFile(filepath.Join(dir, name))
		if why == "" && len(bytes.TrimSpace(data)) == 0 {
			continue // an empty file is no theme, and no mistake
		}
		if why == "" && total+len(data) > maxThemesBytes {
			why = "The theme files together are over 2 MiB."
		}
		var th PageTheme
		if why == "" {
			th, why = parseTheme(strings.TrimSuffix(name, ".json"), data)
		}
		if why != "" {
			skipped = append(skipped, SkippedTheme{name, why})
			continue
		}
		total += len(data)
		themes = append(themes, th)
	}
	if past > 0 {
		skipped = append(skipped, SkippedTheme{"", fmt.Sprintf("%d more theme files are not read: slk reads the first %d.", past, maxThemeFiles)})
	}
	return themes, skipped
}

// readThemeFile reads path when it is a regular file, not a link, of at
// most maxThemeBytes.
func readThemeFile(path string) ([]byte, string) {
	info, err := os.Lstat(path)
	if err != nil {
		return nil, "It could not be read."
	}
	if !info.Mode().IsRegular() {
		return nil, "It is not a plain file (a link, a folder or a device)."
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, "It could not be read."
	}
	defer f.Close()
	// The file opened must be the one looked at: a link swapped in
	// between is refused.
	if opened, err := f.Stat(); err != nil || !os.SameFile(info, opened) {
		return nil, "It changed while it was read."
	}
	data, err := io.ReadAll(io.LimitReader(f, maxThemeBytes+1))
	if err != nil {
		return nil, "It could not be read."
	}
	if len(data) > maxThemeBytes {
		return nil, fmt.Sprintf("It is over %d bytes.", maxThemeBytes)
	}
	return data, ""
}

// parseTheme checks data against T3 Code's theme file schema and turns
// its colours into page variables. Its keys match exactly, as T3 Code's
// do; a key neither knows is ignored.
func parseTheme(id string, data []byte) (PageTheme, string) {
	if !themeIDPattern.MatchString(id) {
		return PageTheme{}, "Its file name must be lowercase letters, digits and dashes, at most 48, then .json."
	}
	if reservedThemeIDs[id] {
		return PageTheme{}, "Its file name is one T3 Code keeps for its own themes."
	}
	if !json.Valid(data) {
		return PageTheme{}, "Its JSON does not parse."
	}
	var raw map[string]json.RawMessage
	if json.Unmarshal(data, &raw) != nil || raw == nil {
		return PageTheme{}, "It is not a JSON object."
	}
	field := func(key string, into any) bool {
		v, ok := raw[key]
		return ok && json.Unmarshal(v, into) == nil
	}
	if v, ok := raw["version"]; ok {
		var n float64
		if json.Unmarshal(v, &n) != nil || n != 1 {
			return PageTheme{}, "Its version is not 1."
		}
	}
	var name, appearance, canvas, accent, css string
	if !field("name", &name) || strings.TrimSpace(name) == "" || utf8.RuneCountInString(strings.TrimSpace(name)) > maxThemeName {
		return PageTheme{}, fmt.Sprintf("It needs a name of 1 to %d characters.", maxThemeName)
	}
	name = strings.TrimSpace(name)
	if !field("appearance", &appearance) || appearance != "light" && appearance != "dark" {
		return PageTheme{}, `Its appearance must be "light" or "dark".`
	}
	for _, seed := range []struct {
		key  string
		into *string
	}{{"canvas", &canvas}, {"accent", &accent}} {
		if _, ok := raw[seed.key]; ok && (!field(seed.key, seed.into) || !themeSeedPattern.MatchString(*seed.into)) {
			return PageTheme{}, fmt.Sprintf("Its %s must be a colour like #1a2b3c.", seed.key)
		}
	}
	if _, ok := raw["css"]; ok && (!field("css", &css) || utf8.RuneCountInString(css) > maxThemeCSS) {
		return PageTheme{}, fmt.Sprintf("Its css must be text of at most %d characters.", maxThemeCSS)
	}
	if strings.ContainsFunc(css, controlInCSS) {
		return PageTheme{}, "Its css holds a control character: only tab, newline and carriage return may be in it."
	}
	for _, bracket := range []string{"{", "(", "["} {
		if strings.Count(css, bracket) > maxCSSBrackets {
			return PageTheme{}, fmt.Sprintf("Its css holds more than %d %s characters.", maxCSSBrackets, bracket)
		}
	}
	colors := map[string]string{}
	if _, ok := raw["colors"]; ok && !field("colors", &colors) {
		return PageTheme{}, "Its colors must be an object of colour names to text."
	}
	roles := map[string]string{}
	if canvas != "" {
		roles["canvas"] = canvas
	}
	if accent != "" {
		roles["accent"] = accent
	}
	for key, value := range colors {
		value = strings.TrimSpace(value)
		if !themeRolePattern.MatchString(key) || value == "" || utf8.RuneCountInString(value) > maxThemeValue {
			return PageTheme{}, fmt.Sprintf("Its colors must be names of letters and digits, each with a value of 1 to %d characters.", maxThemeValue)
		}
		if t3Roles[key] && colourPattern.MatchString(value) {
			roles[key] = value
		}
	}
	if len(colors) == 0 && (canvas == "" || accent == "") {
		return PageTheme{}, "It has no colours: it needs both canvas and accent, or colors."
	}
	vars := map[string]string{}
	for _, v := range themeVars {
		if value := v.value(roles); value != "" {
			vars[v.name] = value
		}
	}
	return PageTheme{ID: id, Name: name, Appearance: appearance, Vars: vars, CSS: css}, ""
}

// controlInCSS says r may not be in a theme's css: a control character
// (NUL, the C0 and C1 controls, DEL) other than tab, newline and the
// carriage return of a file saved on Windows.
func controlInCSS(r rune) bool {
	return unicode.IsControl(r) && r != '\t' && r != '\n' && r != '\r'
}

// themes answers GET themes with the theme files, the files skipped, and
// the names of every variable a theme may set, so the page can clear
// them all and fill the ones a theme leaves out.
func (s *Server) themes(w http.ResponseWriter, r *http.Request) {
	themes, skipped := ReadThemes(ThemesDir())
	names := make([]string, len(themeVars))
	for i, v := range themeVars {
		names[i] = v.name
	}
	body, _ := json.Marshal(struct {
		Names   []string       `json:"names"`
		Themes  []PageTheme    `json:"themes"`
		Skipped []SkippedTheme `json:"skipped"`
	}{names, themes, skipped})
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

package gui

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/gammons/slk/internal/settings"
)

// Theme files: a T3 Code theme file (its JSON, unchanged) in one of two
// folders is a custom theme of the page, which Settings' theme picker
// offers beside the built-in ones (themes.js, builtinthemes.go). slk's
// own folder is where Settings' Add saves a file and Remove deletes one;
// ThemesEnv's folder, when set, is only read. slk reads both each time
// the page asks. Every string in a file is untrusted, from either folder
// and through Add alike: a colour reaches the page only when it matches
// colourPattern, and the page sets it with the CSSOM, never as style
// text; the stylesheet slk serves for the first paint (firstpaint.go)
// holds the same checked colours and nothing else of a file. A file
// that breaks a rule is skipped, and the picker names it and why. A
// file's css goes to the page as text, and the page keeps
// only its decorations (themes.js, applyCSS). docs/fork.md, "Theme
// files", has the format and the limits.

// ThemesEnv names a second folder of theme files, read beside slk's own
// (OwnThemesDir) and never written: tools/run-docker.sh sets it to its
// copy of the host's folder, which the container cannot reach.
const ThemesEnv = "SLK_PAGE_THEMES"

// Where a theme file is.
const (
	ThemeInSlk    = "slk"    // slk's own folder: Add saved it or the reader put it there, and Remove deletes it
	ThemeInFolder = "folder" // ThemesEnv's folder, which slk only reads
)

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
	// slk's id for the page's own colours and T3 Code's ids for its own
	// themes, which a file may not take.
	reservedThemeIDs = map[string]bool{
		settings.DefaultTheme: true, "system": true, "light": true, "dark": true, "t3-chat": true, "grove": true, "ocean": true,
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
	// RedGreen lists "red" and "green", each when the file gives the
	// page a state colour that is one (redGreenOf). The file is offered
	// all the same, and the picker says so on its tile.
	RedGreen []string `json:"redGreen,omitempty"`
	// Origin is where the file is (ThemeInSlk, ThemeInFolder) and Path
	// the file itself.
	Origin string `json:"origin"`
	Path   string `json:"path"`
	// Over says ThemesEnv's folder holds a file of the same name, which
	// this one in slk's own folder is shown instead of.
	Over bool `json:"over,omitempty"`
}

// SkippedTheme is a file the page does not offer, and why, in words.
// File is "" for the one line about the files past the limit.
type SkippedTheme struct {
	File   string `json:"file"`
	Why    string `json:"why"`
	Origin string `json:"origin,omitempty"`
	Path   string `json:"path,omitempty"`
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

// OwnThemesDir is slk's own folder of theme files: page-themes in its
// config folder ($XDG_CONFIG_HOME/slk, else ~/.config/slk, as cmd/slk's
// xdgConfig), else "" when there is no home. Settings' Add saves there
// and Remove deletes there.
func OwnThemesDir() string {
	if dir := os.Getenv("XDG_CONFIG_HOME"); dir != "" {
		return filepath.Join(dir, "slk", "page-themes")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, ".config", "slk", "page-themes")
}

// FolderThemesDir is ThemesEnv's folder, "" when it names none or
// names slk's own.
func FolderThemesDir() string {
	dir := os.Getenv(ThemesEnv)
	if dir == "" || filepath.Clean(dir) == filepath.Clean(OwnThemesDir()) {
		return ""
	}
	return dir
}

// themeBudget is T3 Code's limits as the folders read so far used them:
// the files examined, the bytes of those accepted, and the files past
// the limit.
type themeBudget struct{ examined, total, past int }

// PageThemes reads the theme files of slk's own folder and then of
// ThemesEnv's, under one count of the limits, in the order of their
// ids. A file in slk's own folder is shown instead of one of the same
// name in the other, and says so (Over).
func PageThemes() (themes []PageTheme, skipped []SkippedTheme) {
	themes, skipped = []PageTheme{}, []SkippedTheme{}
	var budget themeBudget
	readThemeFolder(OwnThemesDir(), ThemeInSlk, &budget, &themes, &skipped)
	own := len(themes)
	readThemeFolder(FolderThemesDir(), ThemeInFolder, &budget, &themes, &skipped)
	for i := len(themes) - 1; i >= own; i-- {
		if at := slices.IndexFunc(themes[:own], func(t PageTheme) bool { return t.ID == themes[i].ID }); at >= 0 {
			themes[at].Over = true
			themes = slices.Delete(themes, i, i+1)
		}
	}
	slices.SortStableFunc(themes, func(a, b PageTheme) int { return strings.Compare(a.ID, b.ID) })
	return themes, budget.close(skipped)
}

// ReadThemes reads every theme file in dir, in name order, as a folder
// of slk's own. A missing folder holds no themes and is no error.
func ReadThemes(dir string) (themes []PageTheme, skipped []SkippedTheme) {
	themes, skipped = []PageTheme{}, []SkippedTheme{}
	var budget themeBudget
	readThemeFolder(dir, ThemeInSlk, &budget, &themes, &skipped)
	return themes, budget.close(skipped)
}

// close adds the one line about the files past the limit, so the answer
// has a bound however many files a folder holds.
func (b themeBudget) close(skipped []SkippedTheme) []SkippedTheme {
	if b.past == 0 {
		return skipped
	}
	return append(skipped, SkippedTheme{Why: fmt.Sprintf("%d more theme files are not read: slk reads the first %d.", b.past, maxThemeFiles)})
}

// readThemeFolder reads every theme file in dir, in name order, onto
// themes and skipped, counting against budget.
func readThemeFolder(dir, origin string, budget *themeBudget, themes *[]PageTheme, skipped *[]SkippedTheme) {
	if dir == "" {
		return
	}
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return
	}
	if err != nil {
		*skipped = append(*skipped, SkippedTheme{Why: "The theme folder could not be read.", Origin: origin, Path: dir})
		return
	}
	for _, e := range entries {
		name := e.Name()
		if !strings.HasSuffix(name, ".json") {
			continue
		}
		if budget.examined++; budget.examined > maxThemeFiles {
			budget.past++ // counted, and named in one line (close)
			continue
		}
		path := filepath.Join(dir, name)
		data, why := readThemeFile(path)
		if why == "" && len(bytes.TrimSpace(data)) == 0 {
			continue // an empty file is no theme, and no mistake
		}
		if why == "" && budget.total+len(data) > maxThemesBytes {
			why = "The theme files together are over 2 MB."
		}
		var th PageTheme
		if why == "" {
			th, why = parseTheme(strings.TrimSuffix(name, ".json"), data)
		}
		if why != "" {
			*skipped = append(*skipped, SkippedTheme{File: name, Why: why, Origin: origin, Path: path})
			continue
		}
		budget.total += len(data)
		th.Origin, th.Path = origin, path
		*themes = append(*themes, th)
	}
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
		return nil, fmt.Sprintf("It is over %d KB.", maxThemeBytes/1000)
	}
	return data, ""
}

// hiddenRune reports a character a theme's name may not hold, since the
// name is shown as it is written: a control character, a format
// character (the ones that turn the direction of text, and the ones of
// no width) or a line or paragraph separator.
func hiddenRune(r rune) bool {
	return unicode.IsControl(r) || unicode.In(r, unicode.Cf, unicode.Zl, unicode.Zp)
}

// parseTheme checks data against T3 Code's theme file schema and turns
// its colours into page variables. Its keys match exactly, as T3 Code's
// do; a key neither knows is ignored.
func parseTheme(id string, data []byte) (PageTheme, string) {
	if !themeIDPattern.MatchString(id) {
		return PageTheme{}, "Its file name must be lowercase letters, digits and dashes, at most 48, then .json."
	}
	if reservedThemeIDs[id] {
		return PageTheme{}, "Its file name is one slk and T3 Code keep for their own themes."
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
	if strings.ContainsFunc(name, hiddenRune) {
		return PageTheme{}, "Its name holds a character that does not show: a control character, or one that turns the direction of the text."
	}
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
		return PageTheme{}, `Its "colors" field must be an object of colour names to text.`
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
			return PageTheme{}, fmt.Sprintf(`Its "colors" field must hold names of letters and digits, each with a value of 1 to %d characters.`, maxThemeValue)
		}
		if t3Roles[key] && colourPattern.MatchString(value) {
			roles[key] = value
		}
	}
	if len(colors) == 0 && (canvas == "" || accent == "") {
		return PageTheme{}, `It has no colours: it needs both "canvas" and "accent", or a "colors" field.`
	}
	vars := map[string]string{}
	for _, v := range themeVars {
		if value := v.value(roles); value != "" {
			vars[v.name] = value
		}
	}
	return PageTheme{ID: id, Name: name, Appearance: appearance, Vars: vars, CSS: css, RedGreen: redGreenOf(vars)}, ""
}

// controlInCSS says r may not be in a theme's css: a control character
// (NUL, the C0 and C1 controls, DEL) other than tab, newline and the
// carriage return of a file saved on Windows.
func controlInCSS(r rune) bool {
	return unicode.IsControl(r) && r != '\t' && r != '\n' && r != '\r'
}

// ThemesAnswer is GET themes' answer: everything the page needs to
// show a theme and to draw the picker.
type ThemesAnswer struct {
	// Names is every variable a theme may set, so the page can clear
	// them all and fill the ones a theme leaves out.
	Names []string `json:"names"`
	// Builtin is the built-in themes with colours of their own
	// (builtinthemes.go); Light and Dark are the page's stylesheet.
	Builtin []BuiltinTheme `json:"builtin"`
	Themes  []PageTheme    `json:"themes"`
	Skipped []SkippedTheme `json:"skipped"`
	// Saved is slk's own folder, where Add saves a file; Folder is the
	// second folder slk reads and never writes (ThemesEnv), "" when
	// there is none; Limit is how many theme files slk reads, and
	// MaxFileKB the size one may have, as the refusal says it.
	Saved     string `json:"saved"`
	Folder    string `json:"folder,omitempty"`
	Limit     int    `json:"limit"`
	MaxFileKB int    `json:"maxFileKB"`
}

func themesAnswer() ThemesAnswer {
	themes, skipped := PageThemes()
	names := make([]string, len(themeVars))
	for i, v := range themeVars {
		names[i] = v.name
	}
	return ThemesAnswer{Names: names, Builtin: BuiltinThemes(), Themes: themes, Skipped: skipped, Saved: OwnThemesDir(), Folder: FolderThemesDir(), Limit: maxThemeFiles, MaxFileKB: maxThemeBytes / 1000}
}

// themes answers GET themes.
func (s *Server) themes(w http.ResponseWriter, r *http.Request) {
	body, _ := json.Marshal(themesAnswer())
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

// PageThemeIDs is the id of every theme the page can show now: the
// page's own colours, the built-in themes and the theme files that
// load. It is what the theme setting may be (internal/settings,
// PageTheme); light, dark and following the system are the mode's
// (PageMode).
func PageThemeIDs() []string {
	ids := []string{settings.DefaultTheme}
	for _, b := range BuiltinThemes() {
		ids = append(ids, b.ID)
	}
	themes, _ := PageThemes()
	for _, t := range themes {
		ids = append(ids, t.ID)
	}
	return ids
}

// AddTheme saves a theme file the reader chose in Settings into slk's
// own folder, as fileName, when it is one slk would load from there: it
// passes the same checks as a file in the folder (parseTheme), under
// the same limits. Nothing is overwritten: a name any theme already has,
// loaded or broken, in either folder, is refused, naming it. why is ""
// when the file was saved, else the reason nothing was written.
func AddTheme(fileName string, data []byte) (theme PageTheme, why string) {
	dir := OwnThemesDir()
	if dir == "" {
		return PageTheme{}, "slk has no config folder to save a theme in."
	}
	if fileName != filepath.Base(fileName) || !strings.HasSuffix(fileName, ".json") {
		return PageTheme{}, "Add takes one theme file whose name ends in .json."
	}
	if len(data) > maxThemeBytes {
		return PageTheme{}, fmt.Sprintf("It is over %d KB.", maxThemeBytes/1000)
	}
	id := strings.TrimSuffix(fileName, ".json")
	theme, why = parseTheme(id, data)
	if why != "" {
		return PageTheme{}, why
	}
	themes, skipped := PageThemes()
	if at := slices.IndexFunc(themes, func(t PageTheme) bool { return t.ID == id }); at >= 0 {
		return PageTheme{}, fmt.Sprintf("slk already has a theme from a file named %s (%s). Remove it first, or rename this file.", fileName, themes[at].Name)
	}
	if slices.ContainsFunc(skipped, func(k SkippedTheme) bool { return k.File == fileName }) {
		return PageTheme{}, fmt.Sprintf("The themes folder already holds a file named %s, which does not load. Remove it first, or rename this file.", fileName)
	}
	files, total := 0, 0
	for _, t := range themes {
		if info, err := os.Lstat(t.Path); err == nil {
			total += int(info.Size())
		}
	}
	for _, folder := range []string{dir, FolderThemesDir()} {
		if folder == "" {
			continue
		}
		entries, _ := os.ReadDir(folder)
		for _, e := range entries {
			if strings.HasSuffix(e.Name(), ".json") {
				files++
			}
		}
	}
	if files >= maxThemeFiles {
		return PageTheme{}, fmt.Sprintf("slk reads %d theme files and the folders hold %d. Remove one first.", maxThemeFiles, files)
	}
	if total+len(data) > maxThemesBytes {
		return PageTheme{}, "The theme files together would be over 2 MB. Remove one first."
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return PageTheme{}, "slk could not make its themes folder."
	}
	path := filepath.Join(dir, fileName)
	// O_EXCL: a file that appeared meanwhile is not written over.
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if errors.Is(err, fs.ErrExist) {
		// No list names it, so it is an empty file (which is no theme
		// and no mistake) or one that appeared just now.
		what := "a new file"
		if info, err := os.Lstat(path); err == nil && info.Size() == 0 {
			what = "an empty file"
		}
		return PageTheme{}, fmt.Sprintf("slk's themes folder already holds %s named %s: %s. Delete it, or rename this file.", what, fileName, path)
	}
	if err != nil {
		return PageTheme{}, "slk could not save the file in its themes folder."
	}
	_, err = f.Write(data)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(path)
		return PageTheme{}, "slk could not save the file in its themes folder."
	}
	theme.Origin, theme.Path = ThemeInSlk, path
	return theme, ""
}

// RemoveTheme deletes fileName from slk's own folder of theme files: a
// theme the picker shows, or a file there that does not load. A name
// that is not a file's own name in that folder is refused, so nothing
// outside it can be named. why is "" when the file is gone.
func RemoveTheme(fileName string) (why string) {
	dir := OwnThemesDir()
	if dir == "" || fileName == "" || fileName != filepath.Base(fileName) || !strings.HasSuffix(fileName, ".json") || strings.ContainsRune(fileName, 0) {
		return "That is no theme file in slk's own folder."
	}
	path := filepath.Join(dir, fileName)
	if info, err := os.Lstat(path); err != nil || info.IsDir() {
		return "That is no theme file in slk's own folder."
	}
	if err := os.Remove(path); err != nil {
		return "slk could not delete the file."
	}
	return ""
}

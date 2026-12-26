package gui

import (
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"sync"

	"github.com/gammons/slk/internal/settings"
)

// The first paint's colours: GET first-paint.css, the last stylesheet
// index.html links. The chosen theme's colours reach the page from a
// script (themes.js), which runs after the first paint and asks slk for
// the themes: until it has, the root has no data-theme and no colour of
// a theme, and the page drew the look's light tokens, then Default, then
// the chosen theme. This stylesheet gives a root with no data-theme what
// themes.js will give it, so the first frame has the chosen theme's
// colours and the script changes none of them: every rule here is of
// that root alone and stops applying when the script names the
// appearance. The page's policy allows no style attribute, no style
// element and no script in the page, so it is a stylesheet of the
// page's own origin. docs/fork.md, "The first paint shows the chosen
// theme".

// firstPaintRoot is the root element until themes.js names its
// appearance, as specific as a dark token rule made for it
// (darkTokenRules), so a theme's colour, written after those, is over
// them.
const firstPaintRoot = `:root[data-look]:not([data-theme])`

// darkTokens is how the page's stylesheets name the t3 look's dark
// tokens (look-t3.css, pinned.css, richview.css), and darkTokensUnnamed
// is the same root before themes.js has named its appearance.
const (
	darkTokens        = `[data-look="t3"][data-theme="dark"]`
	darkTokensUnnamed = `:root[data-look="t3"]:not([data-theme])`
)

// darkTokenRules is every rule of the page's stylesheets for the t3
// look's dark tokens, each for the root before themes.js names its
// appearance: the stylesheets hold the dark palette once, and this
// reads it from them, without their comments. A rule is found at the
// start of a line, outside any other rule
// (TestFirstPaint_EveryDarkTokenRuleIsRead fails on one in another
// place).
var darkTokenRules = sync.OnceValue(func() string {
	var b strings.Builder
	for _, name := range styles {
		css, _ := assets.ReadFile("assets/" + name)
		for _, rule := range rulesStarting(string(css), darkTokens) {
			b.WriteString(strings.ReplaceAll(rule, darkTokens, darkTokensUnnamed))
			b.WriteByte('\n')
		}
	}
	return b.String()
})

// rulesStarting is each rule of css whose selector starts a line with
// start, outside any other rule, whole: its selector and its block, to
// the brace that closes it, without css's comments. A rule inside
// another (a query) is not one: its condition would not come with it. A
// brace in a string is none.
func rulesStarting(css, start string) []string {
	css = withoutComments(css)
	var rules []string
	depth, from := 0, -1 // from: where the rule being read starts
	for i := 0; i < len(css); i++ {
		switch c := css[i]; {
		case c == '"' || c == '\'':
			i = stringEnd(css, i)
		case c == '{':
			depth++
		case c == '}':
			depth--
			if depth == 0 && from >= 0 {
				rules = append(rules, css[from:i+1])
				from = -1
			}
		case depth == 0 && from < 0 && (i == 0 || css[i-1] == '\n') && strings.HasPrefix(css[i:], start):
			from = i
		}
	}
	return rules
}

// withoutComments is css with each comment taken out; one left open
// takes the rest. What looks like a comment in a string is the string's.
func withoutComments(css string) string {
	var b strings.Builder
	for i := 0; i < len(css); i++ {
		switch {
		case css[i] == '"' || css[i] == '\'':
			end := stringEnd(css, i)
			b.WriteString(css[i : end+1])
			i = end
		case strings.HasPrefix(css[i:], "/*"):
			end := strings.Index(css[i+2:], "*/")
			if end < 0 {
				return b.String()
			}
			i += end + 3
		default:
			b.WriteByte(css[i])
		}
	}
	return b.String()
}

// stringEnd is where the string that opens at css[open] closes: its
// closing quote, or css's last byte when it has none.
func stringEnd(css string, open int) int {
	for i := open + 1; i < len(css); i++ {
		switch css[i] {
		case '\\':
			i++
		case css[open]:
			return i
		}
	}
	return len(css) - 1
}

// servedColour is a value this stylesheet may hold: a colour a theme
// file may give (colourPattern), or the mix of such colours that
// themeVar.value writes. Nothing else can sit in a value that matches
// it, so no value ends its declaration or its rule, or loads anything.
var servedColour = func() *regexp.Regexp {
	colour := strings.TrimSuffix(strings.TrimPrefix(colourPattern.String(), "^"), "$")
	return regexp.MustCompile(`^(?:` + colour + `|color-mix\(in srgb, ` + colour + ` [0-9]{1,3}%, (?:` + colour + `|transparent)\))$`)
}()

// firstPaintCSS is the stylesheet for a page slk serves in look with
// the theme of id themeID chosen under mode ("system", "light",
// "dark"), files being the theme files that load. It follows themes.js
// (shown, appearanceOf, paint): a theme file has one appearance; a
// built-in theme and Default in the t3 look have two, which the mode
// picks, and "system" leaves to the browser's prefers-color-scheme;
// Default in the slk look is that look's one palette; an id no theme
// has is Default.
//
// In the slk look a theme file is written only when it gives every
// variable (themeVars). That look has one palette, a dark one, and no
// tokens of the file's appearance for what the file leaves out:
// themes.js fills those with the t3 look's values once it has the
// themes. Written in part, a light file's ink stood on the look's dark
// grounds until then, and could not be read; a file that leaves a
// variable out is drawn in the look's palette until the script runs, as
// before this stylesheet. A file that gives every variable stands
// inside one condition of all its colours (whole), so the browser takes
// the file's colours together or none of them: a colour slk's pattern
// takes and the browser does not would leave the same mix.
func firstPaintCSS(look, themeID, mode string, files []PageTheme) string {
	t3 := look != "slk"
	// one is what a root shown in appearance has: the t3 look's dark
	// tokens, then the theme's colours (none for Default).
	one := func(appearance string, vars map[string]string) string {
		var b strings.Builder
		if t3 && appearance == "dark" {
			b.WriteString(darkTokenRules())
		}
		if vars == nil {
			return b.String()
		}
		fmt.Fprintf(&b, "%s {\ncolor-scheme: %s;\n", firstPaintRoot, appearance)
		for _, v := range themeVars {
			// A colour the browser does not take leaves the look's own
			// token, as themes.js's paint does (CSS.supports).
			if value := vars[v.name]; servedColour.MatchString(value) {
				fmt.Fprintf(&b, "@supports (color: %s) { %s: %s; }\n", value, v.name, value)
			}
		}
		b.WriteString("}\n")
		return b.String()
	}
	// both is a theme of two appearances under mode: "system" leaves the
	// choice to the browser, one of the two and never both.
	both := func(light, dark map[string]string) string {
		switch mode {
		case "light":
			return one("light", light)
		case "dark":
			return one("dark", dark)
		}
		var b strings.Builder
		for _, of := range []struct{ query, rules string }{
			{"not (prefers-color-scheme: dark)", one("light", light)},
			{"(prefers-color-scheme: dark)", one("dark", dark)},
		} {
			if of.rules != "" {
				fmt.Fprintf(&b, "@media %s {\n%s}\n", of.query, of.rules)
			}
		}
		return b.String()
	}
	if i := slices.IndexFunc(files, func(t PageTheme) bool { return t.ID == themeID }); i >= 0 {
		a, vars := files[i].Appearance, files[i].Vars
		if a != "light" && a != "dark" {
			return ""
		}
		if t3 {
			return one(a, vars)
		}
		return whole(a, vars)
	}
	builtins := BuiltinThemes()
	if i := slices.IndexFunc(builtins, func(t BuiltinTheme) bool { return t.ID == themeID }); i >= 0 {
		return both(builtins[i].Light, builtins[i].Dark)
	}
	if !t3 {
		return ""
	}
	return both(nil, nil)
}

// whole is the rule for a theme file of appearance in the slk look: every
// variable's colour, inside one condition that the browser takes each
// of them; nothing when the file leaves a variable out.
func whole(appearance string, vars map[string]string) string {
	var conds, rule strings.Builder
	for i, v := range themeVars {
		value := vars[v.name]
		if !servedColour.MatchString(value) {
			return ""
		}
		if i > 0 {
			conds.WriteString(" and ")
		}
		fmt.Fprintf(&conds, "(color: %s)", value)
		fmt.Fprintf(&rule, "%s: %s;\n", v.name, value)
	}
	return fmt.Sprintf("@supports %s {\n%s {\ncolor-scheme: %s;\n%s}\n}\n", conds.String(), firstPaintRoot, appearance, rule.String())
}

// firstPaint answers GET first-paint.css with the settings as
// withSettings writes them on the root, read as the request arrives.
// Like every answer it is not stored (handler), so a reload after a
// change of the theme or the Mode gets the new one.
func (s *Server) firstPaint(w http.ResponseWriter, r *http.Request) {
	look, theme, mode := "t3", settings.DefaultTheme, "system" // a server with no settings: index.html's own root
	if resolver := s.resolver.Load(); resolver != nil {
		for key, into := range map[string]*string{settings.PageLook: &look, settings.PageTheme: &theme, settings.PageMode: &mode} {
			v, _ := resolver.Effective(key) // with an error, what a reset gives: as withSettings
			*into = v.Value
		}
	}
	themes, _ := PageThemes()
	w.Header().Set("Content-Type", "text/css; charset=utf-8")
	_, _ = w.Write([]byte(firstPaintCSS(look, theme, mode, themes)))
}

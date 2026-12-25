package gui

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"testing"
)

// srgb is a colour as linear sRGB, each part 0 to 1.
type srgb [3]float64

// oklch reads "oklch(L C h)", the only form the built-in palettes use,
// as linear sRGB, clipped to the gamut as a screen shows it.
func oklch(t *testing.T, c string) srgb {
	t.Helper()
	var l, ch, h float64
	if _, err := fmt.Sscanf(c, "oklch(%g %g %g)", &l, &ch, &h); err != nil {
		t.Fatalf("%q is not oklch(L C h): %v", c, err)
	}
	a, b := ch*math.Cos(h*math.Pi/180), ch*math.Sin(h*math.Pi/180)
	lc := math.Pow(l+0.3963377774*a+0.2158037573*b, 3)
	mc := math.Pow(l-0.1055613458*a-0.0638541728*b, 3)
	sc := math.Pow(l-0.0894841775*a-1.2914855480*b, 3)
	out := srgb{
		4.0767416621*lc - 3.3077115913*mc + 0.2309699292*sc,
		-1.2684380046*lc + 2.6097574011*mc - 0.3413193965*sc,
		-0.0041960863*lc - 0.7034186147*mc + 1.7076147010*sc,
	}
	for i := range out {
		out[i] = math.Min(1, math.Max(0, out[i]))
	}
	return out
}

// mixed is color-mix(in srgb, top share, under): the browser mixes the
// encoded values, not the linear ones.
func mixed(top srgb, share float64, under srgb) srgb {
	enc := func(v float64) float64 {
		if v <= 0.0031308 {
			return 12.92 * v
		}
		return 1.055*math.Pow(v, 1/2.4) - 0.055
	}
	dec := func(v float64) float64 {
		if v <= 0.04045 {
			return v / 12.92
		}
		return math.Pow((v+0.055)/1.055, 2.4)
	}
	var out srgb
	for i := range out {
		out[i] = dec(enc(top[i])*share + enc(under[i])*(1-share))
	}
	return out
}

// contrast is WCAG's ratio of two colours.
func contrast(a, b srgb) float64 {
	lum := func(c srgb) float64 { return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2] }
	hi, lo := lum(a), lum(b)
	if hi < lo {
		hi, lo = lo, hi
	}
	return (hi + 0.05) / (lo + 0.05)
}

// The rule the built-in palettes keep, and the reason a colour in
// builtinthemes.go differs from T3 Code's: each of the page's text
// colours reads at 4.5:1 or more on each fill the page puts text on, in
// each palette. The page draws its text and its fills from these
// variables alone, so a palette that passes here has no text pair under
// 4.5:1 on the page. A wash holds its own text only: the accent's wash a
// mention, the inline-code tint code.
func TestBuiltinThemes_EveryTextReadsOnEveryFill(t *testing.T) {
	byName := map[string]themeVar{}
	for _, v := range themeVars {
		byName[v.name] = v
	}
	texts := []string{"--ink-bold", "--ink-name", "--ink", "--ink-quote", "--ink-muted", "--blue", "--amber", "--amber-on-wash", "--pn-amber"}
	fills := []string{"--ground", "--sunk", "--card", "--float", "--well", "--raised", "--soft", "--sel", "--hover", "--sb-hover", "--sb-open", "--pn-open", "--kbd", "--amber-wash", "--pn-amber-wash", "--pn-amber-row"}
	// What a message, and so a mention or inline code in it, can lie on.
	under := []string{"--ground", "--sunk", "--card", "--float", "--sel"}
	washes := map[string][]string{"--blue-wash": {"--blue", "--ink-name"}, "--inline-code": {"--ink-bold", "--ink"}}

	for _, p := range builtinPalettes {
		for _, mode := range []struct {
			name  string
			roles map[string]string
		}{{"light", p.light}, {"dark", p.dark}} {
			// colour is the variable name as the page computes it, over
			// below where the variable is a mix with nothing.
			colour := func(name string, below srgb) srgb {
				v, ok := byName[name]
				if !ok {
					t.Fatalf("%s is no page variable", name)
				}
				first := ""
				for _, r := range v.from {
					if c := mode.roles[r]; c != "" {
						first = c
						break
					}
				}
				if first == "" {
					t.Fatalf("%s %s gives %s no colour", p.id, mode.name, name)
				}
				if v.mix == "" {
					return oklch(t, first)
				}
				share, err := strconv.ParseFloat(strings.TrimSuffix(v.mix, "%"), 64)
				if err != nil {
					t.Fatalf("%s mixes %q", name, v.mix)
				}
				if v.over != "" {
					below = oklch(t, mode.roles[v.over])
				}
				return mixed(oklch(t, first), share/100, below)
			}
			need := func(text, fill string, a, b srgb) {
				if r := contrast(a, b); r < 4.5 {
					t.Errorf("%s %s: %s on %s is %.2f:1, under 4.5:1", p.id, mode.name, text, fill, r)
				}
			}
			for _, text := range texts {
				for _, fill := range fills {
					need(text, fill, colour(text, srgb{}), colour(fill, srgb{}))
				}
			}
			for _, u := range under {
				below := colour(u, srgb{})
				for wash, held := range washes {
					for _, text := range held {
						need(text, wash+" over "+u, colour(text, srgb{}), colour(wash, below))
					}
				}
			}
			need("--on-primary", "--primary", colour("--on-primary", srgb{}), colour("--primary", srgb{}))
		}
	}
}

// The page tells one state from another by its accent (--blue) against
// its warning (--amber), and a colour that carries meaning is blue
// against yellow or orange, never red against green (CLAUDE.md). So in
// every built-in palette the accent is a blue or a violet and the warning
// an orange or a yellow, by oklch's hue: blue sits near 264 and violet
// near 294, orange near 45 and yellow near 85 (red is 29, green 142).
func TestBuiltinThemes_StateIsBlueAgainstAmber(t *testing.T) {
	bands := map[string][2]float64{"accent": {200, 300}, "warningForeground": {40, 110}, "warning": {40, 110}}
	for _, p := range builtinPalettes {
		for mode, roles := range map[string]map[string]string{"light": p.light, "dark": p.dark} {
			for role, band := range bands {
				var l, c, h float64
				if _, err := fmt.Sscanf(roles[role], "oklch(%g %g %g)", &l, &c, &h); err != nil {
					t.Fatalf("%s %s: %s is %q, not oklch(L C h): %v", p.id, mode, role, roles[role], err)
				}
				if h < band[0] || h > band[1] {
					t.Errorf("%s %s: %s has hue %.0f, outside %.0f to %.0f", p.id, mode, role, h, band[0], band[1])
				}
			}
		}
	}
}

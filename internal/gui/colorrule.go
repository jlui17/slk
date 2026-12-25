package gui

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// The colour rule for a theme file. A colour that carries meaning is blue
// against yellow or orange, never red against green (CLAUDE.md), and the
// page draws state in a theme's accent (--blue) against its warning
// (--amber). The page's own files are held to it by
// tools/pagetest/color/rule.mjs; these are its bands, and
// TestColourRule_IsThePages keeps the two the same. A theme file may give
// a colour in the four forms that rule reads and no other (colourPattern),
// so every colour of a file can be judged here.
const (
	ruleRedFrom, ruleRedTo     = 345.0, 15.0 // a hue from, through 0, to
	ruleGreenFrom, ruleGreenTo = 75.0, 165.0
	ruleChroma                 = 0.2 // the least share of full chroma a red or a green has

	// oklch's hue circle is its own (red sits near 29, green near 142),
	// and so is its chroma.
	ruleOklchRedFrom, ruleOklchRedTo     = 350.0, 40.0
	ruleOklchGreenFrom, ruleOklchGreenTo = 125.0, 165.0
	ruleOklchChroma                      = 0.07
)

// stateVars are the page variables state is drawn in that take a file's
// colour as it is written.
var stateVars = []string{"--blue", "--amber", "--amber-on-wash", "--amber-dot", "--pn-amber"}

var colourNumberPattern = regexp.MustCompile(colourNumber)

// redGreenOf lists "red" and "green", each when one of the theme's state
// colours is one.
func redGreenOf(vars map[string]string) []string {
	found := map[string]bool{}
	for _, name := range stateVars {
		found[redOrGreen(vars[name])] = true
	}
	var out []string
	for _, hue := range []string{"red", "green"} {
		if found[hue] {
			out = append(out, hue)
		}
	}
	return out
}

// redOrGreen is "red", "green" or "" for a colour a theme file may give.
func redOrGreen(value string) string {
	if hex, ok := strings.CutPrefix(value, "#"); ok {
		if len(hex) < 6 {
			hex = string([]byte{hex[0], hex[0], hex[1], hex[1], hex[2], hex[2]})
		}
		n, err := strconv.ParseUint(hex[:6], 16, 32)
		if err != nil {
			return ""
		}
		return hueOf(float64(n>>16), float64(n>>8&0xff), float64(n&0xff))
	}
	open := strings.IndexByte(value, '(')
	if open < 0 {
		return ""
	}
	var n [3]float64
	var percent [3]bool
	parts := colourNumberPattern.FindAllString(value[open:], -1)
	if len(parts) < 3 {
		return ""
	}
	for i := range n {
		number := strings.TrimSuffix(strings.TrimSuffix(parts[i], "deg"), "%")
		n[i], _ = strconv.ParseFloat(number, 64)
		percent[i] = strings.HasSuffix(parts[i], "%")
	}
	switch strings.TrimSuffix(value[:open], "a") {
	case "rgb":
		scale := 1.0
		if percent[0] {
			scale = 2.55
		}
		return hueOf(n[0]*scale, n[1]*scale, n[2]*scale)
	case "hsl":
		// hsl(0 70 50) is hsl(0 70% 50%): CSS reads a plain number
		// there as a percentage.
		h, s, l := math.Mod(math.Mod(n[0], 360)+360, 360), n[1]/100, n[2]/100
		a := s * math.Min(l, 1-l)
		f := func(k float64) float64 {
			k = math.Mod(k+h/30, 12)
			return 255 * (l - a*math.Max(-1, math.Min(math.Min(k-3, 9-k), 1)))
		}
		return hueOf(f(0), f(8), f(4))
	case "oklch":
		chroma := n[1]
		if percent[1] {
			chroma *= 0.004
		}
		h := math.Mod(math.Mod(n[2], 360)+360, 360)
		switch {
		case chroma < ruleOklchChroma:
			return ""
		case h >= ruleOklchRedFrom || h < ruleOklchRedTo:
			return "red"
		case h >= ruleOklchGreenFrom && h <= ruleOklchGreenTo:
			return "green"
		}
	}
	return ""
}

// hueOf is "red", "green" or "" for a colour of channels 0 to 255.
func hueOf(r, g, b float64) string {
	hi, lo := math.Max(r, math.Max(g, b)), math.Min(r, math.Min(g, b))
	if (hi-lo)/255 < ruleChroma {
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
	case h >= ruleRedFrom || h < ruleRedTo:
		return "red"
	case h >= ruleGreenFrom && h <= ruleGreenTo:
		return "green"
	}
	return ""
}

package gui

import "sync"

// The built-in themes with colours of their own: T3 Code's five
// maintained themes (T3 Chat, Grove, Ocean, Ember, Iris), each with a
// light and a dark palette. One follows the system's setting between
// its two, as the theme System does between Light and Dark, which are
// the page's own stylesheet (look-t3.css) and have no row here.
//
// The palettes are T3 Code's (packages/shared/src/themePalettes.ts at
// 90b91e17, MIT: NOTICE.md beside this file), cut to the roles the
// page's variables read (themeVars). A colour with a "T3 Code:" note
// differs from T3 Code's, which the note gives: it is a text colour that
// read under 4.5:1 on a fill of its palette, and its lightness alone was
// moved, by the least that makes it read at 4.5:1 or more on every fill
// the page puts text on (TestBuiltinThemes_EveryTextReadsOnEveryFill has
// the rule; themes.mjs measures each palette in the browser).
//
// The accent of T3 Chat, Grove and Ember is not T3 Code's either. The
// page draws state in the accent (--blue) against the warning (--amber),
// and a colour that carries meaning is blue against yellow or orange,
// never red against green (CLAUDE.md): T3 Chat's accent is a red, Grove's
// a green, and Ember's the orange of its own warning. Theirs is the
// page's own blue of the appearance (look-t3.css), its lightness moved
// by the same contrast rule. Each keeps its fills, its inks and its main
// button (messageAction), which tell no state
// (TestBuiltinThemes_StateIsBlueAgainstAmber; tools/pagetest/color/rule.mjs
// lists the reds among those).
//
// No fill and no other role was changed. The ids are T3 Code's, which no
// theme file may take (reservedThemeIDs).

// BuiltinTheme is one of them as the page takes it: a value for each
// page variable its colours give, in each appearance.
type BuiltinTheme struct {
	ID    string            `json:"id"`
	Name  string            `json:"name"`
	Light map[string]string `json:"light"`
	Dark  map[string]string `json:"dark"`
}

// builtinPalette is one of them as T3 Code's roles.
type builtinPalette struct {
	id, name    string
	light, dark map[string]string
}

// BuiltinThemes is the built-in themes with colours of their own, in the
// order the picker shows them.
var BuiltinThemes = sync.OnceValue(func() []BuiltinTheme {
	vars := func(roles map[string]string) map[string]string {
		out := map[string]string{}
		for _, v := range themeVars {
			if value := v.value(roles); value != "" {
				out[v.name] = value
			}
		}
		return out
	}
	out := make([]BuiltinTheme, len(builtinPalettes))
	for i, p := range builtinPalettes {
		out[i] = BuiltinTheme{ID: p.id, Name: p.name, Light: vars(p.light), Dark: vars(p.dark)}
	}
	return out
})

var builtinPalettes = []builtinPalette{
	{
		id: "t3-chat", name: "T3 Chat",
		light: map[string]string{
			"canvas":                  "oklch(0.982446 0.010114 325.653)",
			"sidebar":                 "oklch(0.928886 0.031178 322.592)",
			"surface":                 "oklch(0.971835 0.012884 321.894)",
			"surfaceOverlay":          "oklch(1 0 0)",
			"codeBackground":          "oklch(0.953855 0.019695 315.668)",
			"accentSurface":           "oklch(0.939552 0.024286 321.664)",
			"secondary":               "oklch(0.869588 0.06751 334.899)",
			"muted":                   "oklch(0.802407 0.090963 345.892)",
			"border":                  "oklch(0.923531 0.021247 328.096)",
			"input":                   "oklch(0.851713 0.055822 336.6)",
			"text":                    "oklch(0.325698 0.116116 325.037)",
			"textMuted":               "oklch(0.422254 0.190937 354.544)", // T3 Code: oklch(0.494754 0.190937 354.544)
			"accent":                  "oklch(0.423198 0.217165 264.376)", // T3 Code: oklch(0.591646 0.217985 0.584)
			"messageAction":           "oklch(0.591646 0.217985 0.584)",
			"messageActionForeground": "oklch(1 0 0)",
			"accentForeground":        "oklch(1 0 0)",
			"warningForeground":       "oklch(0.41862 0.143036 48.949)", // T3 Code: oklch(0.54612 0.143036 48.949)
			"warning":                 "oklch(0.76859 0.164659 70.08)",
			"warningSurface":          "oklch(0.962901 0.015297 48.56)",
			"sidebarRowHover":         "oklch(0.978851 0.001321 106.424)",
			"toolbarControlHover":     "oklch(0.884525 0.041658 337.177)",
			"sidebarRowSelected":      "oklch(0.978851 0.001321 106.424)",
			"sidebarRowActive":        "oklch(0.978851 0.001321 106.424)",
			"toolbarControl":          "oklch(0.939552 0.024286 321.664)",
			"toolbarBorder":           "oklch(0.856784 0.082879 328.911)",
		},
		dark: map[string]string{
			"canvas":                  "oklch(0.22813 0.020366 307.469)",
			"sidebar":                 "oklch(0.185778 0.019368 322.159)",
			"surface":                 "oklch(0.267101 0.02016 311.799)",
			"surfaceOverlay":          "oklch(0.154761 0.01316 338.901)",
			"codeBackground":          "oklch(0.22813 0.020366 307.469)",
			"accentSurface":           "oklch(0.364912 0.050794 308.491)",
			"secondary":               "oklch(0.313674 0.030572 310.061)",
			"muted":                   "oklch(0.360924 0.021469 316.83)",
			"border":                  "oklch(0.266943 0.015262 302.425)",
			"input":                   "oklch(0.266817 0.02897 344.461)",
			"text":                    "oklch(0.980735 0.004092 301.426)",
			"textMuted":               "oklch(0.880303 0.03077 342.696)",
			"accent":                  "oklch(0.810616 0.134482 259.973)", // T3 Code: oklch(0.460685 0.185347 4.099)
			"messageAction":           "oklch(0.460685 0.185347 4.099)",
			"messageActionForeground": "oklch(0.901233 0.057189 343.694)",
			"accentForeground":        "oklch(0.901233 0.057189 343.694)",
			"warningForeground":       "oklch(0.836861 0.164422 84.429)",
			"warning":                 "oklch(0.76859 0.164659 70.08)",
			"warningSurface":          "oklch(0.321706 0.036256 60.806)",
			"sidebarRowHover":         "oklch(0.23366 0.026081 338.196)",
			"toolbarControlHover":     "oklch(0.364912 0.050794 308.491)",
			"sidebarRowSelected":      "oklch(0.23366 0.026081 338.196)",
			"sidebarRowActive":        "oklch(0.23366 0.026081 338.196)",
			"toolbarControl":          "oklch(0.313674 0.030572 310.061)",
			"toolbarBorder":           "oklch(0.266943 0.015262 302.425)",
		},
	},
	{
		id: "grove", name: "Grove",
		light: map[string]string{
			"canvas":                  "oklch(0.972369 0.005497 157.15)",
			"sidebar":                 "oklch(0.936464 0.014601 163.554)",
			"surface":                 "oklch(0.972369 0.005497 157.15)",
			"surfaceOverlay":          "oklch(0.932695 0.003778 160.944)",
			"codeBackground":          "oklch(0.955888 0.004783 158.391)",
			"accentSurface":           "oklch(0.909438 0.021521 164.612)",
			"secondary":               "oklch(0.936464 0.014601 163.554)",
			"muted":                   "oklch(0.945455 0.012308 162.879)",
			"border":                  "oklch(0.864831 0.01312 167.255)",
			"input":                   "oklch(0.829746 0.016084 168.234)",
			"text":                    "oklch(0.222003 0.03479 328.979)",
			"textMuted":               "oklch(0.450472 0.014944 326.176)", // T3 Code: oklch(0.540472 0.014944 326.176)
			"accent":                  "oklch(0.463198 0.217165 264.376)", // T3 Code: oklch(0.523295 0.112292 158.089)
			"messageAction":           "oklch(0.535028 0.106403 77.549)",
			"messageActionForeground": "oklch(0.990339 0.008411 325.64)",
			"accentForeground":        "oklch(0.990339 0.008411 325.64)",
			"warningForeground":       "oklch(0.462536 0.155019 45.359)", // T3 Code: oklch(0.545036 0.155019 45.359)
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.953175 0.02009 93.379)",
			"sidebarRowHover":         "oklch(0.886676 0.027374 164.983)",
			"toolbarControlHover":     "oklch(0.909438 0.021521 164.612)",
			"sidebarRowSelected":      "oklch(0.836654 0.040284 165.149)",
			"sidebarRowActive":        "oklch(0.85335 0.03597 165.158)",
			"toolbarControl":          "oklch(0.936464 0.014601 163.554)",
			"toolbarBorder":           "oklch(0.909438 0.021521 164.612)",
		},
		dark: map[string]string{
			"canvas":                  "oklch(0.260865 0.02152 162.75)",
			"sidebar":                 "oklch(0.309925 0.032827 160.944)",
			"surface":                 "oklch(0.260865 0.02152 162.75)",
			"surfaceOverlay":          "oklch(0.411828 0.014378 166.627)",
			"codeBackground":          "oklch(0.312979 0.018942 164.082)",
			"accentSurface":           "oklch(0.437021 0.060312 158.962)",
			"secondary":               "oklch(0.380487 0.048313 159.608)",
			"muted":                   "oklch(0.339728 0.039456 160.274)",
			"border":                  "oklch(0.457475 0.044046 160.971)",
			"input":                   "oklch(0.519849 0.049896 160.863)",
			"text":                    "oklch(0.990339 0.008411 325.64)",
			"textMuted":               "oklch(0.836747 0.004239 187.292)", // T3 Code: oklch(0.666747 0.004239 187.292)
			"accent":                  "oklch(0.940616 0.134482 259.973)", // T3 Code: oklch(0.796228 0.133058 157.319)
			"messageAction":           "oklch(0.791603 0.129713 83.299)",
			"messageActionForeground": "oklch(0.222003 0.03479 328.979)",
			"accentForeground":        "oklch(0.222003 0.03479 328.979)",
			"warningForeground":       "oklch(0.849017 0.171221 81.038)", // T3 Code: oklch(0.829017 0.171221 81.038)
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.345524 0.046882 99.736)",
			"sidebarRowHover":         "oklch(0.374959 0.047124 159.686)",
			"toolbarControlHover":     "oklch(0.437021 0.060312 158.962)",
			"sidebarRowSelected":      "oklch(0.437466 0.060406 158.958)",
			"sidebarRowActive":        "oklch(0.41688 0.056069 159.165)",
			"toolbarControl":          "oklch(0.380487 0.048313 159.608)",
			"toolbarBorder":           "oklch(0.464636 0.066083 158.72)",
		},
	},
	{
		id: "ocean", name: "Ocean",
		light: map[string]string{
			"canvas":                  "oklch(0.974199 0.002856 241.597)",
			"sidebar":                 "oklch(0.939254 0.01193 241.729)",
			"surface":                 "oklch(0.974199 0.002856 241.597)",
			"surfaceOverlay":          "oklch(0.934442 0.003181 269.1)",
			"codeBackground":          "oklch(0.957684 0.002906 253.68)",
			"accentSurface":           "oklch(0.91295 0.018827 241.836)",
			"secondary":               "oklch(0.939254 0.01193 241.729)",
			"muted":                   "oklch(0.948004 0.009649 241.695)",
			"border":                  "oklch(0.867646 0.013482 252.362)",
			"input":                   "oklch(0.832939 0.017389 252.598)",
			"text":                    "oklch(0.222003 0.03479 328.979)",
			"textMuted":               "oklch(0.451555 0.017468 323.531)", // T3 Code: oklch(0.541555 0.017468 323.531)
			"accent":                  "oklch(0.446684 0.120219 247.01)",  // T3 Code: oklch(0.536684 0.120219 247.01)
			"messageAction":           "oklch(0.493961 0.08175 201.584)",
			"messageActionForeground": "oklch(0.990339 0.008411 325.64)",
			"accentForeground":        "oklch(0.990339 0.008411 325.64)",
			"warningForeground":       "oklch(0.464427 0.155556 45.359)", // T3 Code: oklch(0.546927 0.155556 45.359)
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.954846 0.016009 81.731)",
			"sidebarRowHover":         "oklch(0.890798 0.024681 241.933)",
			"toolbarControlHover":     "oklch(0.91295 0.018827 241.836)",
			"sidebarRowSelected":      "oklch(0.842113 0.037689 242.174)",
			"sidebarRowActive":        "oklch(0.858363 0.033325 242.089)",
			"toolbarControl":          "oklch(0.939254 0.01193 241.729)",
			"toolbarBorder":           "oklch(0.91295 0.018827 241.836)",
		},
		dark: map[string]string{
			"canvas":                  "oklch(0.242641 0.024125 250.573)",
			"sidebar":                 "oklch(0.290387 0.032043 247.274)",
			"surface":                 "oklch(0.242641 0.024125 250.573)",
			"surfaceOverlay":          "oklch(0.398517 0.018232 255.72)",
			"codeBackground":          "oklch(0.29661 0.021883 251.968)",
			"accentSurface":           "oklch(0.413315 0.051874 243.855)",
			"secondary":               "oklch(0.358725 0.043145 244.911)",
			"muted":                   "oklch(0.319287 0.036766 246.065)",
			"border":                  "oklch(0.438653 0.039496 245.44)",
			"input":                   "oklch(0.500905 0.043574 244.781)",
			"text":                    "oklch(0.990339 0.008411 325.64)",
			"textMuted":               "oklch(0.799727 0.01149 273.31)",   // T3 Code: oklch(0.652227 0.01149 273.31)
			"accent":                  "oklch(0.881433 0.105833 241.548)", // T3 Code: oklch(0.758933 0.105833 241.548)
			"messageAction":           "oklch(0.793363 0.105022 199.893)",
			"messageActionForeground": "oklch(0.222003 0.03479 328.979)",
			"accentForeground":        "oklch(0.222003 0.03479 328.979)",
			"warningForeground":       "oklch(0.829017 0.171221 81.038)",
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.329449 0.028712 84.495)",
			"sidebarRowHover":         "oklch(0.353381 0.042285 245.043)",
			"toolbarControlHover":     "oklch(0.413315 0.051874 243.855)",
			"sidebarRowSelected":      "oklch(0.413744 0.051943 243.848)",
			"sidebarRowActive":        "oklch(0.393878 0.048778 244.179)",
			"toolbarControl":          "oklch(0.358725 0.043145 244.911)",
			"toolbarBorder":           "oklch(0.439946 0.0561 243.479)",
		},
	},
	{
		id: "ember", name: "Ember",
		light: map[string]string{
			"canvas":                  "oklch(0.976527 0.002685 60.725)",
			"sidebar":                 "oklch(0.942267 0.01151 50.785)",
			"surface":                 "oklch(0.976527 0.002685 60.725)",
			"surfaceOverlay":          "oklch(0.936659 0.002879 29.96)",
			"codeBackground":          "oklch(0.959965 0.002668 47.512)",
			"accentSurface":           "oklch(0.916502 0.01832 49.597)",
			"secondary":               "oklch(0.942267 0.01151 50.785)",
			"muted":                   "oklch(0.950842 0.009273 51.528)",
			"border":                  "oklch(0.870631 0.013204 39.431)",
			"input":                   "oklch(0.836213 0.017153 38.661)",
			"text":                    "oklch(0.222003 0.03479 328.979)",
			"textMuted":               "oklch(0.453023 0.017316 331.964)", // T3 Code: oklch(0.543023 0.017316 331.964)
			"accent":                  "oklch(0.465698 0.217165 264.376)", // T3 Code: oklch(0.552831 0.129438 44.656)
			"messageAction":           "oklch(0.516323 0.161628 24.82)",
			"messageActionForeground": "oklch(0.990339 0.008411 325.64)",
			"accentForeground":        "oklch(0.990339 0.008411 325.64)",
			"warningForeground":       "oklch(0.464154 0.156188 45.359)", // T3 Code: oklch(0.549154 0.156188 45.359)
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.957148 0.020843 76.702)",
			"sidebarRowHover":         "oklch(0.894819 0.024151 49.073)",
			"toolbarControlHover":     "oklch(0.916502 0.01832 49.597)",
			"sidebarRowSelected":      "oklch(0.84723 0.037292 48.403)",
			"sidebarRowActive":        "oklch(0.863104 0.032855 48.586)",
			"toolbarControl":          "oklch(0.942267 0.01151 50.785)",
			"toolbarBorder":           "oklch(0.916502 0.01832 49.597)",
		},
		dark: map[string]string{
			"canvas":                  "oklch(0.245899 0.019144 42.044)",
			"sidebar":                 "oklch(0.293349 0.029554 46.882)",
			"surface":                 "oklch(0.245899 0.019144 42.044)",
			"surfaceOverlay":          "oklch(0.401111 0.014308 34.896)",
			"codeBackground":          "oklch(0.299662 0.017229 39.973)",
			"accentSurface":           "oklch(0.416048 0.055354 50.484)",
			"secondary":               "oklch(0.361499 0.044052 49.515)",
			"muted":                   "oklch(0.322144 0.03574 48.309)",
			"border":                  "oklch(0.44099 0.040202 48.807)",
			"input":                   "oklch(0.503003 0.045721 49.44)",
			"text":                    "oklch(0.990339 0.008411 325.64)",
			"textMuted":               "oklch(0.796517 0.009505 13.287)",  // T3 Code: oklch(0.654017 0.009505 13.287)
			"accent":                  "oklch(0.883116 0.134482 259.973)", // T3 Code: oklch(0.762174 0.124117 52.082)
			"messageAction":           "oklch(0.747955 0.135578 29.432)",
			"messageActionForeground": "oklch(0.222003 0.03479 328.979)",
			"accentForeground":        "oklch(0.222003 0.03479 328.979)",
			"warningForeground":       "oklch(0.829017 0.171221 81.038)",
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.339137 0.055638 66.911)",
			"sidebarRowHover":         "oklch(0.356163 0.042933 49.385)",
			"toolbarControlHover":     "oklch(0.416048 0.055354 50.484)",
			"sidebarRowSelected":      "oklch(0.416477 0.055442 50.489)",
			"sidebarRowActive":        "oklch(0.396617 0.051353 50.201)",
			"toolbarControl":          "oklch(0.361499 0.044052 49.515)",
			"toolbarBorder":           "oklch(0.442681 0.0608 50.795)",
		},
	},
	{
		id: "iris", name: "Iris",
		light: map[string]string{
			"canvas":                  "oklch(0.976531 0.003855 303.226)",
			"sidebar":                 "oklch(0.941387 0.014687 300.474)",
			"surface":                 "oklch(0.976531 0.003855 303.226)",
			"surfaceOverlay":          "oklch(0.936665 0.005041 310.132)",
			"codeBackground":          "oklch(0.95997 0.004338 306.542)",
			"accentSurface":           "oklch(0.914882 0.022965 299.986)",
			"secondary":               "oklch(0.941387 0.014687 300.474)",
			"muted":                   "oklch(0.950194 0.011956 300.733)",
			"border":                  "oklch(0.869608 0.018226 303.859)",
			"input":                   "oklch(0.834773 0.023405 303.676)",
			"text":                    "oklch(0.222003 0.03479 328.979)",
			"textMuted":               "oklch(0.448042 0.018894 325.652)", // T3 Code: oklch(0.543042 0.018894 325.652)
			"accent":                  "oklch(0.462848 0.15373 294.176)",  // T3 Code: oklch(0.525348 0.15373 294.176)
			"messageAction":           "oklch(0.516084 0.185229 340.776)",
			"messageActionForeground": "oklch(0.990339 0.008411 325.64)",
			"accentForeground":        "oklch(0.990339 0.008411 325.64)",
			"warningForeground":       "oklch(0.461654 0.156188 45.359)", // T3 Code: oklch(0.549154 0.156188 45.359)
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.957054 0.016197 69.932)",
			"sidebarRowHover":         "oklch(0.892522 0.030022 299.704)",
			"toolbarControlHover":     "oklch(0.914882 0.022965 299.986)",
			"sidebarRowSelected":      "oklch(0.843236 0.045818 299.198)",
			"sidebarRowActive":        "oklch(0.85971 0.040501 299.36)",
			"toolbarControl":          "oklch(0.941387 0.014687 300.474)",
			"toolbarBorder":           "oklch(0.914882 0.022965 299.986)",
		},
		dark: map[string]string{
			"canvas":                  "oklch(0.225975 0.031062 293.741)",
			"sidebar":                 "oklch(0.266743 0.044689 294.138)",
			"surface":                 "oklch(0.225975 0.031062 293.741)",
			"surfaceOverlay":          "oklch(0.386739 0.024023 297.509)",
			"codeBackground":          "oklch(0.281873 0.028308 295.193)",
			"accentSurface":           "oklch(0.372436 0.07841 294.204)",
			"secondary":               "oklch(0.325405 0.063614 294.23)",
			"muted":                   "oklch(0.291515 0.05276 294.209)",
			"border":                  "oklch(0.40874 0.058536 295.893)",
			"input":                   "oklch(0.46756 0.065775 296.265)",
			"text":                    "oklch(0.990339 0.008411 325.64)",
			"textMuted":               "oklch(0.765465 0.016197 304.171)", // T3 Code: oklch(0.640465 0.016197 304.171)
			"accent":                  "oklch(0.869212 0.169136 293.929)", // T3 Code: oklch(0.671712 0.169136 293.929)
			"messageAction":           "oklch(0.789904 0.130063 337.621)",
			"messageActionForeground": "oklch(0.222003 0.03479 328.979)",
			"accentForeground":        "oklch(0.222003 0.03479 328.979)",
			"warningForeground":       "oklch(0.829017 0.171221 81.038)",
			"warning":                 "oklch(0.772406 0.172798 65.367)",
			"warningSurface":          "oklch(0.318952 0.033845 51.646)",
			"sidebarRowHover":         "oklch(0.320808 0.062152 294.23)",
			"toolbarControlHover":     "oklch(0.372436 0.07841 294.204)",
			"sidebarRowSelected":      "oklch(0.372806 0.078525 294.203)",
			"sidebarRowActive":        "oklch(0.355677 0.073167 294.217)",
			"toolbarControl":          "oklch(0.325405 0.063614 294.23)",
			"toolbarBorder":           "oklch(0.395417 0.085554 294.182)",
		},
	},
}

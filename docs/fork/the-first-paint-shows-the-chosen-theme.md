## The first paint shows the chosen theme

The first frame of the page has the colours of the theme that is
chosen, under the Mode that is set, on a first load and on a reload,
and the script that sets a theme changes none of them as it runs.

**What went wrong.** A theme's colours reach the page from a script
(`themes.js`), deferred like every script of the page, which names the
appearance on the root (`data-theme`) and then asks slk for the themes.
The stylesheets' tokens are light unless `data-theme` says dark, so the
page was drawn up to three times in three colours. Frames of a first
load in headless Chrome, the ground read from each frame's pixels
(`tools/pagetest/first-paint.mjs` against the page before this):

| Choice, system | Frames |
|---|---|
| Default, Mode system, dark | 128 and 195 ms `#fcfcfc`, 211 ms `#000000` |
| a dark theme file, dark | 151 ms `#fcfcfc`, 170 ms `#000000`, 187 ms `#101820` |
| a dark theme file, light | 115 and 181 ms `#fcfcfc`, 231 ms `#101820` |
| a light theme file, dark | 129 ms `#fcfcfc`, 179 ms `#faf8f2` (a reload: 116 ms `#000000` first) |
| T3 Chat, Mode system, dark | 140 ms `#fcfcfc`, 190 ms `#000000`, 257 ms `#1f1a24` |

Default in a light system was right, and Default under Mode dark was
right or wrong by a race between the script and the first frame.

**What slk serves.** `first-paint.css` (`internal/gui/firstpaint.go`),
the last stylesheet `index.html` links: it blocks the first paint as the
others do, and the right colours wait on no request a script makes. It
gives the root what `themes.js` will give it, read from the same
settings and the same theme files as the request arrives:

- Every rule is of the root while it has no `data-theme`
  (`:root[data-look]:not([data-theme])`). When the script names the
  appearance the rules stop applying and the script's own values, which
  are the same, take their place: nothing of this stylesheet is left to
  go stale while the page is open.
- The t3 look's dark tokens are in the stylesheets once, under
  `[data-look="t3"][data-theme="dark"]` (`look-t3.css`, `pinned.css`,
  `richview.css`). slk reads those rules from its own stylesheets and
  writes each for the unnamed root (`darkTokenRules`): at once for a
  dark choice, and inside `@media (prefers-color-scheme: dark)` when the
  Mode is system, so the browser picks with no script. The rules are
  read without the stylesheets' comments, and a brace in a string is
  none: a closing brace in a comment once ended a rule there. A rule
  inside another (a query) is not read, since its condition would not
  come with it, and a Go test fails on a stylesheet that names the dark
  tokens in such a rule, or anywhere the reader misses.
- A theme's colours follow, one custom property each, after the dark
  tokens so they stand over them. A built-in theme under Mode system
  has its light palette inside `@media not (prefers-color-scheme:
  dark)` and its dark one inside the other, one and never both. Each
  colour is inside `@supports (color: …)`, as `themes.js` asks
  `CSS.supports`: a colour the browser does not take leaves the look's
  token of that appearance, which is what the script fills in.
- `themes.js` leaves a page with a theme chosen as slk served it until
  it has read slk's themes. Before, it showed Default in between,
  knowing no other theme yet.

**A theme file is text slk did not write.** The stylesheet holds a
value only when it is a colour a theme file may give (`colourPattern`,
the loader's own check) or the mix of such colours slk itself writes
(`servedColour`), under a property name from slk's own list; the
file's name, its id and its css are not in it. Nothing that matches
can end a declaration or a rule, open a comment or load anything, and
a test gives the writer values that would, through the loader and past
it. The page's policy is as it was: no style attribute, no style
element, no script in the page.

**No copy stays.** Every answer of the server is `no-store`, this one
too, and it is read from the settings as the request arrives: a reload
after a change of the theme or the Mode has the new colours in its
first frame (a row of `first-paint.mjs`).

**Not covered.** In the slk look, a theme file that leaves a variable
out is not in this stylesheet at all. That look has one palette, a dark
one, and no tokens of the file's appearance: what the file leaves out
the script fills with the t3 look's values once it has read the themes.
Written in part, a light file's ink stood on the slk palette's dark
grounds until then: with Paper Light of the checks, the ink on the
raised ground at 1.07:1 in every frame before the themes were read. So
the first frames of such a file are the slk look's own palette, whole,
and then the theme, as before this stylesheet; a file that gives every
variable (Harbor Night of the checks) is in the first frame, inside one
`@supports` of all its colours, so the browser takes them together or
not at all: a colour slk's pattern takes and Chrome refuses (a comma
short in `rgb()`, Snow of the checks) left the file's white ground
under the slk palette's ink at 1.63:1, and such a file is now drawn as
one that leaves a variable out. The t3
look has no such gap, its tokens being of both appearances
(`first-paint.mjs`: the ink and the bold ink on the ground and the ink
on the raised ground, at least 4.5:1 at every animation frame). A theme
file's decoration (its css)
comes when the script has checked it, as before. A setting changed
between the page's request and the stylesheet's: the first frames have
the new choice's colours, and once the script has read the themes the
page shows the choice it was served with, the older one.

**Not built.** A style attribute on the root or a style element in the
page (the policy allows neither, and stays). A small script that is not
deferred (it fits the policy, and was the second choice: the stylesheet
needs no script at all, and the Mode system comes right by the
browser's own query). The dark tokens written a second time in the
stylesheets under the media query (two copies of one palette to keep
equal).

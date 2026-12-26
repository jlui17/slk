## Theme files for the thread page

The page's themes are the ones slk ships (Built-in) and the reader's own
T3 Code theme files (Custom); a file written for T3 Code works
unchanged. Settings' theme picker shows a picture of each and chooses
one ("Settings: the view on the page", below). A reader's own themes are
files of his, never part of slk: to share one he sends the file, and the
other reader adds it. The colours apply in both looks; the t3 and slk
looks keep their own faces, sizes and shapes. A file's `css` keeps only
its decorations: a picture on the thread's reply box ("A theme's css",
below).

**Built-in.** A theme is a palette. Default is the t3 look's own
stylesheet. Five more are T3 Code's own themes, T3 Chat, Grove, Ocean,
Ember and Iris (`builtinthemes.go`, generated from
`packages/shared/src/themePalettes.ts` at pingdotgg/t3code 90b91e17, MIT;
the notice is `internal/gui/NOTICE.md`). Each of the six has a light and
a dark palette, so each is one tile. A built-in theme has no `css`.

**The Mode.** Which of its two palettes a built-in theme shows is a
second setting, `page.mode`: System (as the system is set, the
default), Light or Dark. It is T3 Code's split, and it is what lets
Ocean be always dark; before, Light and Dark were themes, and a palette
could only follow the system. A theme file has one appearance and
shows it whatever the Mode says: while one is chosen, the Mode's row
says so ("Harbor Night is always dark.") and its other choices are
dimmed and do nothing, so the Mode he chose is still there when he
picks a palette again. `themes.js` reads the Mode from the page's root
(`data-theme-mode`) each time it paints.

**Default in the slk look.** Default is the look's own stylesheet. The
t3 look's has a light and a dark palette; the slk look's (`page.css`)
has one, dark. So in the slk look Default is a theme of one appearance:
the root's `data-theme` is `dark` whatever the Mode says, the Mode's
row says "Default is always dark in the slk look." with its other
choices dimmed, and Default's tile says "Always dark" under a picture
in that palette (`page.css`'s tokens' rule names the picture beside the
root, and `settings.css` gives it what the slk look draws for the roles
only the t3 look has a token for). Every other theme paints its colours
on the root in either look, and one with two palettes follows the Mode
there too, so the Theme row and the Mode under such a theme are as in
the t3 look. Before, the root said `light` under a light Mode while the
page stayed dark, and the Mode offered two choices that changed
nothing. Checked by `settings-states.mjs` (`look-changed`,
`look-slk-theme`) and `settings.mjs`.
- Rejected: dimming the Theme row in the slk look. A theme does change
  the page there (`themes.mjs` holds it for both looks).
- Rejected: a light palette for the slk look. It is slk's first design,
  kept as it was.

T3 Code's palettes put some text under 4.5:1 on their own fills: muted
text on a selected row is 2.5:1 in Grove's dark palette, and T3 Chat's
dark accent, which T3 Code uses as a button's fill, is 1.4:1 as a
link on the selection. The page draws every text and every fill from
the same variables, so the rule is on the palette
(`TestBuiltinThemes_EveryTextReadsOnEveryFill`): each text colour (the
ink, the muted ink, the accent as text, the amber text) reads at 4.5:1
or more on each fill the page puts text on (the ground, the sidebar, a
card, a menu, a code block, the selection, a hovered and an open row, a
key cap, the amber washes), the accent also on its own wash (a mention)
and the ink on the inline-code tint, over each of those a message can
lie on. Where one did not, its lightness alone was moved, by the least
that passes: 25 colours over the ten palettes (the muted ink, the
accent and the amber text), each with T3 Code's value beside it in
`builtinthemes.go`. No fill was changed, and the Send button keeps T3
Code's colour. So muted text and links are darker in a light palette
and lighter in a dark one than in T3 Code. `themes.mjs` then measures
the page in the browser under each palette. Rejected: moving the fills
instead (smaller moves, but the selection and the menus are what tell
these themes apart); the rule only for the pairs a few scenes show
(every scene not measured would be a guess).

**State is blue against amber in every built-in theme.** The page draws
state in a theme's accent (`--blue`: a thread's state word in its blue
tone, and every link) against its warning (`--amber`: one in its amber
tone), and
a colour that carries meaning is blue against yellow or orange, never
red against green. T3 Chat's accent is a red, Grove's a green, and
Ember's the orange of its own warning, so the accent of those three is
not T3 Code's: it is the page's own blue of the appearance
(`look-t3.css`), its lightness moved by the contrast rule above. They
keep their fills, their inks and their main button, which is what
tells them apart on a tile. `TestBuiltinThemes_StateIsBlueAgainstAmber`
holds every built-in palette's accent to a blue or a violet and its
warning to an orange or a yellow; `static.mjs`'s colour rule reads
`builtinthemes.go` with the page's files, and the five reds left in it
(T3 Chat's muted ink in light, T3 Chat's and Ember's main button) are
rows of the rule's `notState`, each with why it is no state. Rejected:
leaving the three themes out (five became two, for a colour the page
uses in one role); a second variable for state, apart from the accent
(every rule of the page that draws state would name it, for three
themes); a stated reason for the three accents (they do carry state).

**A theme file is judged by the same rule and offered all the same**
(`colorrule.go`, `redGreenOf`). A file may give a colour as hex,
`rgb()`, `hsl()` or `oklch()` and nothing else, which are the four
forms the rule reads, so Go can judge every colour of a file as it
validates it; the bands are read from `tools/pagetest/color/rule.mjs`
by `TestColourRule_IsThePages`. A file whose accent or warning is a red
or a green carries `redGreen` in `GET themes`, and its tile says
"states in green" (or red, or both) on its second line. It is not
skipped: the file is the reader's own, and only a file slk cannot read
is.

**The two folders.** slk's own is `page-themes` in its config folder
(`$XDG_CONFIG_HOME/slk`, else `~/.config/slk`): Add in Settings saves a
file there and Remove deletes one there. `themes` in that folder is the
terminal's own theme folder, hence the other name. `SLK_PAGE_THEMES`
names a second folder slk only reads: its themes show under Custom with
"from" and that folder's path, and no Remove. A file in slk's own folder
is shown instead of one of the same name in the other, and its tile says
so ("over the copy in" and the path). Settings never says "your themes
folder": the line under Custom names each folder slk reads by its path
(`GET themes`, `saved` and `folder`). T3 Code's limits count the two folders
together, slk's own first. slk reads both each time the page asks
(`GET <token>/themes`, `pagethemes.go`), and the page asks when it
loads, when its window gets the focus, and when Settings opens, so a new
or changed file shows with no restart. A missing folder is no error.

In docker (`tools/run-docker.sh`) slk's config folder is in the state
volume, so a theme added in Settings is kept there (Settings shows the
container's path), and the backend mounts no host config folder: a new
mount would recreate the backends. So each launch still copies the
host's folder (`$HOME/.config/slk/page-themes`, or `SLK_PAGE_THEMES` on
the host) into its own directory under the launch folder the backend
already mounts, and passes `SLK_PAGE_THEMES` pointing at the copy: the
host's files are the folder slk only reads. The cost: in docker a file
put into the host's folder shows only once slk starts again. The copy
takes the first 33 `*.json` entries, copies a link as a link (never
following it, so slk skips it), copies a file up to one byte past slk's
cap (so slk names it as too large), and leaves anything else out.

**Add and Remove** (`AddTheme`, `RemoveTheme`; the page's `add-theme`
and `remove-theme` requests). Add takes the file's name and text from
the page and saves the bytes as they came, under that name, in slk's own
folder, only when the file is one slk would load from there: the same
parser, the same limits, counted with the files already in both folders.
Nothing is ever written over. A name any theme already has, in either
folder, is refused naming it ("slk already has a theme from a file named
night.json (Night). Remove it first, or rename this file."), a file of
that name that does not load too, and the file is created with `O_EXCL`,
so one that appeared meanwhile stays. The name must be the file's own
(no folder in it) and end in `.json`. Remove deletes one file of slk's
own folder by its own name, a theme's or one that does not load, and
nothing else: a name with a folder in it, a folder, and any file of the
other folder are refused. Removing the chosen theme also takes the
`page.theme` override away, so the page shows Default and Settings names
no missing theme. An empty file in slk's own folder is no theme and no
mistake, so no list names it; Add of its name is refused by the open
itself (`O_EXCL`), saying an empty file of that name is there, with its
path.

**The file.** T3 Code's format (`EnvironmentThemeFile` at
pingdotgg/t3code 90b91e17), both forms:

- the full form: `version` (optional, 1), `name`, `appearance`
  (`"light"` or `"dark"`) and `colors`, a role name to a colour for
  each role it sets;
- the short form: `canvas` and `accent` seeds (`#rgb` or `#rrggbb`)
  with or without a few `colors`.

The id is the file name without `.json`, `[a-z0-9][a-z0-9-]{0,47}`, and
none of slk's and T3 Code's own ids (`default`, `light`, `dark`,
`system`, the built-ins).
Keys match exactly; a key neither T3 Code nor slk knows is ignored.
T3 Code's caps hold: 32 files examined, 616,384 bytes a file (said to
the reader as "over 616 KB"), 2 MiB in all ("over 2 MB"), a name of 1 to
48 characters once trimmed, 64 characters a colour, 100,000 a `css`
field. slk adds one rule to the name, which it shows as written: a
file whose name holds a control character, a format character (the
ones that turn the direction of text, and the ones of no width) or a
line or paragraph separator is refused
(`TestParseThemeRefusesANameWithHiddenCharacters`). A link, a folder or a device (a named pipe, which would hang the
read if it were opened) is skipped and named as no plain file, and an
empty file is skipped without a word.

**Untrusted.** Every string in a file is untrusted. A colour reaches the
page only when it matches `colourPattern`: hex (`#rgb`, `#rgba`,
`#rrggbb`, `#rrggbbaa`) or `rgb()`, `rgba()`, `hsl()`, `hsla()` and
`oklch()` of plain numbers, with `%` or `deg`, in ASCII only: the
function name in lower case and plain spaces as the only blank. Nothing that matches can
end a declaration or load anything. The page sets each value with the
CSSOM (`style.setProperty`), never as style text, and only after
`CSS.supports` takes it; the page's CSP still allows no inline style
element. The same checked colours are also in a stylesheet slk serves
for the first paint ("The first paint shows the chosen theme"). The name, the file's name, its path and slk's reason show as
text (`textContent` on the tile, the broken file's line and the
question before a Remove). The `css` goes to the page as text, refused
when it holds a control character other than tab or newline. A file
that comes through Add is the same untrusted file: it is parsed in Go
before it is saved and again each time the folder is read, and the page
treats what `GET themes` answers the same way whichever folder it came
from.

**A broken file.** One file that breaks a rule is skipped, and the
others load. Settings names each skipped file under Custom, with its
whole path and why ("broken.json does not load. Its JSON does not
parse."): the first three, then a fold as the sidebar's, a chevron and
"Show N more that do not load", which takes the cursor and opens the
rest in place on Enter. The words say which files it counts: the line
on the files slk does not read at all stands right under it with a
count of its own, and "Show 2 more" over "2 more theme files are not
read" read as the same two. The end of the list, the fold and that
line, comes into view with any stop of the list it fits in the sheet
with. The cursor reaches each line, and `D` removes a file of slk's own
folder after asking (Remove, the word a custom tile has: both delete a
theme file). slk answers with the 32 files it reads and one line of its
own for the files past them ("2 more theme files are not read: slk
reads the first 32."), so the answer does not grow with the folders;
that line has no file to act on, so it is said under the list, outside
the fold and its count, whatever is folded. Only the "!" of a line is
amber: the reason is in the page's ink and the path in the muted ink,
so nine lines do not outrank the picker above them. A file Add refuses
is not a broken file: nothing was saved, so its line (the file's name
and slk's reason, under the Custom hint) goes at the reader's next key,
where a broken file's line stays until the file is fixed or removed. T3 Code only logs a warning; a
reader of the page has no log to read.

**Roles to the page.** `themeVars` in `pagethemes.go` maps T3 Code's
roles onto the page's colour variables (`page.css`, `look-t3.css`,
`pinned.css`). Each variable takes the first role of its list that the
file gives; the seeds count as `canvas` and `accent`:

| Variable | Roles |
|---|---|
| `--ground` | canvas |
| `--sunk` | sidebar, canvas |
| `--card` | surface, canvas |
| `--float` | surfaceOverlay, surface |
| `--well` | codeBackground, surface |
| `--raised` | accentSurface, secondary, muted |
| `--soft` | muted, secondary |
| `--line`, `--composer-edge` | border |
| `--line-strong` | input, border |
| `--ink-bold`, `--ink-name` | text |
| `--ink` | text at 88% over canvas |
| `--ink-quote`, `--ink-muted` | textMuted, mutedForeground |
| `--blue` | accent |
| `--blue-wash` | accent at 12% |
| `--primary` | messageAction, accent |
| `--on-primary` | messageActionForeground, accentForeground |
| `--amber`, `--amber-on-wash`, `--pn-amber` | warningForeground, warning |
| `--amber-dot` | warning |
| `--amber-wash`, `--pn-amber-wash` | warningSurface |
| `--amber-edge`, `--pn-amber-edge` | warning at 45%, 50% |
| `--pn-amber-row` | warningSurface at 60% over sidebar (else canvas) |
| `--sel` | accentSurface, sidebarRowHover |
| `--hover` | toolbarControlHover, sidebarRowHover |
| `--sb-hover` | sidebarRowHover |
| `--sb-open`, `--pn-open` | sidebarRowSelected, sidebarRowActive |
| `--kbd` | toolbarControl, secondary |
| `--kbd-edge` | toolbarBorder, border |
| `--inline-code` | text at 10% |

Ignored: chrome, toolbar, toolbarForeground, toolbarControlForeground,
surfaceRaised, focus, secondaryForeground, placeholder, secondaryLabel,
iconMuted, the error, update and searchMatch roles,
accentSurfaceForeground, messageSurface, messageForeground,
messageActionHover, codeForeground, sidebarForeground,
sidebarMutedForeground, sidebarControlSurface, sidebarBorder and the
terminal roles. The page has no place that would show them.

`accent` is also the colour of the mark for the part that has the keys;
an `accent` under 3:1 against the header's ground gives way to `text`
there ("One mark for the part that has the keys").

**Gaps.** A variable no role of the file gives takes the t3 look's
built-in value for the file's appearance, in either look (`themes.js`
reads it from a hidden element the t3 tokens apply to). So a light file
over the slk look, whose own palette is dark, leaves no dark gap. The
root's `data-theme` is the file's appearance, and `color-scheme` with it.

**Choosing.** Which theme is chosen is the setting `page.theme`
("Settings", below): the theme's id, `default` by default. Its values are
the themes slk can show now (`PageThemeIDs`: the built-in ids and the
files that load). slk writes the id on the page's root as it serves the
page (`data-theme-id`) and serves its colours in a stylesheet ("The
first paint shows the chosen theme"), so the first paint is in the
chosen theme, and Enter or a click on a tile in Settings chooses at once. An id no file
has any more shows Default; the override stays, Settings names the
missing theme with what shows in its place, and the file shows again if
it comes back.

**The cookies before Settings.** The page once kept the look and the
theme in two cookies (`slk.page.look`: `t3` or `slk`; `slk.page.theme`:
`light`, `dark` or a theme file's id). slk carries them over as it
serves the page (`internal/gui/settings.go`, `carryCookiesOver`), so the
first page after the update that brought Settings opens as the reader
had it, from its first paint: a cookie the request holds is written as
the setting (the look as the Look, `light` and `dark` as the Mode, any
other theme as the Theme) and dropped in the same answer, so each is
read once. A setting changed in Settings since is the reader's choice
(for the theme's cookie, the Mode or the Theme), and a value the
setting may not be (a theme whose file is gone) is not written: the
cookie is dropped all the same, and nothing is said. A cookie that
holds the value already in effect is dropped with no call to the
store. A cache that did not answer leaves the cookie for the next
load. Only a GET of the page carries them; a HEAD changes nothing. The
page's files read and write neither.

- Rejected: the page writing them as settings on its first read. The
  page posts a write only with an act of the reader's behind it
  (`slk.post`; the types in `postedAlone` read, save a draft or report
  what he sees), and a setting's write is not one to let through
  without him. It would also show the default look and theme for a
  moment first.
- Assumed: a cookie reaches slk from any page of the same host name on
  any port, so another program's page on this machine can choose the
  look and the theme this way, whenever one arrives while the setting
  is at its default: Reset, or choosing the default, leaves no row, so
  a cookie that arrives again is written again, and slk keeps no mark
  of having carried one. It can choose only a value the setting may
  be. The page writing its own cookie as a setting had the same hole.

Checked by `TestIndexCarriesTheOldCookiesOver`,
`TestIndexCarryOverWritesNothingForTheValueInEffect` and
`TestIndexCarriesCookiesOverOnGetOnly` (`internal/gui`) and a
row of `tools/pagetest/settings.mjs` (a page that opens with them
writes no setting itself).

**A theme's css.** A file's `css` may draw a picture in a band on the
thread's reply box's top edge and animate it, as a T3 Code theme can on
its composer, and nothing else: it cannot hide, move, resize, restyle or
cover with a click a real control or real text, cannot draw outside the
band, and cannot load anything. `themes.js` parses it into a sheet of
its own (`new CSSStyleSheet`, `replaceSync`), cuts it down with the
CSSOM, measures its images, and only then puts it in
`document.adoptedStyleSheets`, while the theme is chosen; another theme
takes it out, and a sheet checked after its theme was left is dropped.
The colours apply at once. None of its text goes into the document,
and the CSP keeps `style-src 'self'`. What stays:

- A style rule whose every selector ends in `::before` or `::after` of
  the decoration's host, `[data-chat-composer-form]`, named in the
  selector's last compound outside any function (`:has()` and the like
  may read the page). No `::` may come before the last one (so no
  `::part(x)::before` or `::details-content::before`), and the rest of
  the selector must be one `querySelector` takes. A rule nested in it
  goes.
- On each such rule the page forces `position: absolute`,
  `pointer-events: none`, `max-width: 128px` and `max-height: 64px`
  (the band's tallest), all `!important`: out of the flow (nothing
  moves) and never takes a press.
- In it and in a keyframe, only `content`, `top`, `right`, `bottom`,
  `left`, `width`, `height`, `opacity`, `image-rendering`,
  `transform-origin`, `translate`, `rotate`, `scale` (at most 1 each
  way, so `-1 1` mirrors), `background-*` and `animation-*`. Every
  other property goes, among them `transform`, `zoom`, `box-shadow`,
  `outline`, `border`, `padding`, `min-*`, `z-index`, `display`,
  `cursor`, `mask*` and custom properties.
- A value goes when it holds a `url(` other than a `data:` PNG, GIF,
  WebP or JPEG image, or `image-set(`, `image(`, `src(`, `element(`,
  `paint(`, `cross-fade(`, `var(`, `env(` or `attr(`, or reads empty (a
  shorthand waiting on a variable), or holds a backslash (an escape a
  url could hide behind), or lists more than 16 items at its
  top level (49,900 animation names froze the page for minutes; a
  picture needs a few). `data:image/svg+xml` goes: an SVG can hold
  references of its own.
- A declaration goes when an image it names is over 1024 px either way,
  does not load, or is past the theme's first 8 different images: a
  lossless WebP of 67 characters decodes to 16383 x 16383 pixels (1.5
  GB). Each image is measured by its header (an `Image`'s natural
  size, under `img-src data:`), never drawn, before the sheet is
  adopted. The measure fails closed: the filter and the measure read
  urls through one scan (`urlsOf`), which takes only the CSSOM's own
  form, `url("…")` with no quote or backslash inside, and a
  declaration goes unless every `url(` in it was read, measured and
  passed. (A quote in a data URL's parameters once hid an image from a
  second, looser reader, and the 1.5 GB image was kept unmeasured.)
- `content` stays only as `""`, `none` or `normal`: a theme draws no
  words, so it cannot write a false message, label or button over the
  page.
- `@keyframes`, unless the page's own sheets define or use its name (a
  theme's `pn-spin` would animate the page's spinners).
- `@media` and `@supports` whose condition names no `url(` and none of
  the functions above, cut down the same way inside.

Everything else goes: `@import`, `@font-face`, `@namespace`,
`@property`, `@layer`, `@page`, `@container`, `@scope` and any rule on
a real element.

**The band and its lane.** The host is not the box: a picture on the
box could be moved by `top`, `left` or `translate` over any control on
the page (the session's Allow and Deny, a pinned row, Send), and a
click on it acted on the control under it. So the thread's box
(`#box-shell`) holds a band (`.decor` in `index.html` and `page.css`):
the box's width with its 1 px border, as tall as the chosen theme's
picture stands (the room, below: 64 px at most), standing on the box's
top edge, `overflow: clip` and `pointer-events: none`. Nothing drawn in
it shows outside it or makes any box scrollable (`clip-path` was
tried: it left the overflow, and a picture 5000 px off made the frame
scrollable). The host is the band's empty child, the lane: the box's
width and no height, on the box's top edge, so T3 Code's
`bottom: 100%` (or `calc(100% - 0px)`) puts a picture on the edge and
`right: 24px` measures from the box's right. 64 px is the cap: the
dock has no empty zone of 48 px or more above the box to use (its
padding and fade are about 16 px). The channel's box, a copy of the
thread's, drops the band, so there is one picture, in the Slack view
and the thread view, in both looks. The page draws nothing of its own
in the band, so a theme restyles nothing of the page's; `#box-shell`
is `position: relative`, which moves nothing (`theme-css.mjs` measures
the page with and without it). T3 Code's own host rule
(`[data-chat-composer-form]{position:relative}`) goes with every other
rule on a real element.

**The reserve.** A picture in the band could lie over the newest
message (an app's Approve and Hold buttons sat under it at the thread's
end), and a press went through to the button under a picture that read
otherwise. So the box keeps the resting picture's height clear above
itself: `#box-shell`'s top margin is the room (`--decor-room` on the
root), and the band is the room, or for a sprite with a taller pose at
most the fade (12 px) more. The resting picture lies over that empty
room, never the thread, and never what slk puts above the box (the
draft preview, Ctrl+R; a waiting session's line), at any scroll, width,
look and view. (The dock's padding was tried first: the preview and the
line then sat inside the band.)

The room is how far the chosen theme's picture draws over the box's
top edge as it rests, 64 px at most, and none for Light, Dark, a theme
without css, or one whose css draws nothing on the box. `keepRoom` in
`themes.js` measures it when a theme's sheet is adopted, for the lane's
`::before` and `::after`, the taller of the two, and nothing for one
with no `content` (it makes no box): the used `top` gives how far the
picture's box stands over the edge, and the picture's pixels how much
of that it draws. A sprite's frame is as tall as its tallest pose, and
the rows it leaves empty over the resting pose read as a gap between
the thread and the picture (a 48 px frame whose resting pose draws 36
px kept 12 px of nothing). So the page reads the image once on a canvas
(the one `cutImages` measured; plain JavaScript) and takes the first
row the resting pose draws in its box. The resting pose is the
`background-position` the sheet's rules give before any animation: it
is read from a twin of the lane that is never shown, where no animation
runs, so the room is one number whatever pose shows, and nothing moves
as the picture moves. Every other `background-position` the sheet
names, in a rule or a keyframe, is a pose too: `--decor-over` is how
much higher the tallest draws than the rest, and the band is the room
plus that, the fade at most. A taller pose then stands over the dock's
padding and the fade over the stream's foot, where text is fading out;
it reaches no text: at its end a stream keeps 28 px under its last
message, and the draft preview and a session's line keep 8 px of margin
and their own padding. The band is drawn over the typing line, whose
ground would cut a taller pose flat while it shows (it shows while the
agent works, when a sprite sits up): the pose's top lies over that
line's ground where the picture stands, and over its words only if
they run that far. It is drawn under the new-messages button, a control,
which a pose may reach by 4 px. Past the fade it is clipped, as is
what a theme lifts above its picture's rest (a `translate` up in an
animation). A picture is read only when it is one image, not repeated,
sized and placed in px over no colour, neither turned, flipped nor
moved up or down; any other keeps the room of its box, as does one the
canvas cannot read. (A fixed 64 px came first: under a 48 px sprite it
left an empty strip taller than the sprite. Then the box's height: the
empty strip was the frame's.) Rejected: the room of the tallest pose,
with nothing ever over the fade (for a sprite whose walk fills its
frame that is the frame again, the gap unchanged); the room following
the pose shown (the thread would move as the picture moves); the
measured room under a band left 64 px tall (a lifted picture then lies
over the thread); and reading the height from the sheet's rules
(`bottom`, `height` and `top` may sit in different rules, under
`@media` and `:has()`, and only the cascade says which hold). The
measure needs the box laid out, so
`keepRoom` runs again whenever the box changes size (a
`ResizeObserver`): a theme applied before the box first shows gets its
room when it does. A theme checked earlier in the load gets its room in
the same step as its colours, and one chosen for the first time once
its images are measured, a moment later; the thread moves once either
way, and twice from one decorated theme to another not yet checked (the
room goes, then comes). The cost: the picture's height of thread while
a decorated theme is chosen. A reader at the thread's end
stays there when the reserve comes or goes, and the press rule takes
the rows it moved as moved (a press on them waits out the still time).
A reader scrolled up keeps his place by the page's rule for any change
of the stream's height (the box growing as he writes, the Claude Code
panel): what sat at the view's bottom edge stays there, so the top
message moves up by the room. Keeping the top instead would
fight that rule's observer in `page.js` (`notePlaces` and
`givePlacesBack` were tried: the observer moves the stream again after
them); it happens only on a theme change, so it is left.

T3 Code's hooks on this page:

| T3 Code | slk |
|---|---|
| `[data-chat-composer-form]` | the lane on the thread's reply box's top edge |
| `[data-timeline-row-kind]` | each message row of the open thread (`message`) |
| `button[aria-label='Stop generation']`, `button[aria-label='Steer message']` | rewritten to `[data-agent-working]`, which an empty element in the lane carries while slk words the open thread Working or its Claude Code session works on a turn (the state `x` interrupts) |

slk draws no false Stop or Steer button; the rewrite table sits in one
place in `themes.js`. The mark is never on a control: on the box's
field it changed the field's identity for the press rule, so a click
on the reply box was refused for about 350 ms each time the thread went
Working or back, for every reader, with no theme. A pseudo-element is no element, so the press
rule's measures do not see the picture move, and an animated picture
makes no press on the box wait.

The CSP is `img-src 'self' data:` for the picture: a data image makes
no request, and nothing slk renders from Slack has a `data:` source
(every image of a message is `img/<id>`, slk's own route).

`parseTheme` in Go, and `themes.js` again before `replaceSync`, refuse
a css holding more than 2,000 `{`, more than 2,000 `(` or more than
2,000 `[` characters, each counted raw, with no regard for strings,
comments or escapes. Chrome's parsers kill the page's renderer on
6,000 nested `&{` (an 18,000-character css) and, with one or two `{`,
on 12,000 nested `:is(` in a selector or 40,000 `(` in an `@supports`
or `@media` condition, and again at every load while the theme is the
chosen one; 4,000 nested blocks is safe; a rich real theme holds about
250 `{` and a dozen `(`. A counter that read
strings and `url(` as Chrome might (tried) was fooled: a newline ends a
string for Chrome and not for it, a quote in an unquoted `url(` starts
none for Chrome and one for it, and it refused a valid url holding
braces. Not parsing like Chrome is the rule; the page checks too, so it
does not die from what any server hands it. A skipped file is no theme, so a setting that names it names nothing and the
page shows Default (the override stays, as for any file
that is gone, and the file shows again once fixed). A css may hold tab,
newline and carriage return (a file saved on Windows), no other control
character.

Left open: a picture up to 128 x 64 px in the band, over the dock's
empty room, may be a drawing of words. Its selector
may read the page's state (`body:has(.sp-ask)`), so a picture can
change with it; with no request possible that tells nothing to anyone. Rejected: a `<style>` element (the CSP refuses it, and it
would be the whole untrusted text); applying the css whole (it is
written for another page and could hide or cover any control, or load
from anywhere).

**Limits.**

- `variants` (a palette for the other appearance) is ignored: a file is
  one theme of one appearance.
- A named colour (`red`), and any function but the five above, drops its
  role.
- A short-form file's gaps come from the page's built-in, not T3 Code's
  generator (`createVividThemeColors`, about 150 lines of oklch maths
  that tints every surface from the seeds), so a short-form file looks
  plainer here than in T3 Code. A file that lists its colours looks the
  same.
- A theme's colours are the file author's, including the ones that
  carry meaning. The page keeps every shape and word beside them.
- The page reads the folders when it loads, when its window gets the
  focus and when Settings opens, not live: a file put into a folder
  while Settings is open shows after the next of those.
- A tile's picture shows a theme's colours, not its `css`: the picture
  on the reply box shows once the theme is chosen.
- The five built-in themes follow the system's setting; none can be
  held to its light or its dark palette alone.
- A process that swaps a theme file for a FIFO between the reader's
  Lstat and its Open can hang that one `GET themes` request: it needs a
  live process racing inside the reader's own theme folder. A FIFO that
  lies still is skipped.

**Rejected.** A docker mount of the host folder (it changes the
backend's arguments, which recreates the backends other sessions share);
the host bridge serving the folder (a second server and secret for a
read the copy does); porting T3 Code's generator (a large piece of colour
maths to keep in step, for short-form files only); a key that steps
through the themes (Ctrl+Y did, until Settings: a reader saw one theme
at a time and no file's name until he landed on it); Add writing over a
file of the same name (a second file would silently replace the first's
colours and `css`); Remove for the folder slk only reads (in docker it
is a copy the next launch makes again, so the theme would come back).

Checks: `pagethemes_test.go` (both forms, a bad colour, a too-large file,
a name with markup, broken JSON, a missing folder, T3 Code's caps, the
route reading the folder each time, the css sent and its control
characters refused, a carriage return taken, more than 2,000 `{`
refused, four ways of hiding 6,000 nested blocks, more than 2,000 `(`
or `[` refused,
the CSP; the two folders, the one count of the limits, a file of slk's
own shown over the other folder's, Add's refusals and Remove's);
`builtinthemes_test.go` (every text colour of each built-in palette on
every fill of it);
`themes.mjs` (in both looks: each file chosen in Settings gives the
file's computed colours; each built-in theme in light and in dark gives
its palette, with every text at 4.5:1 or more on the page, with a
message selected and under Settings; a file taken
away falls back and comes back; a name with markup is text; 2,000
skipped files draw three lines and the rest on demand); `settings.mjs`
(the picker, Add, Remove, a refused Add, broken files); `theme-css.mjs` (in both looks: the picture on the
thread's box and not the channel's, gone with the next theme, the
Working and session hooks, an empty thread, no layout change, no wait
on a press, and one attack row per refused thing, each with no request
made; a picture aimed by `translate` at each of 15 controls draws
nothing over it, a 48 px sprite shows at 0, 100 and 200 px of walk in
both views, a press in the band acts as with no theme, a picture 5000
px off grows no scroller, the working mark makes no press on the field
wait, and the caps on lists, images and pseudo-elements; the reserve:
at 800, 1440 and 1600 px, both looks and views, the thread at its end
and 10, 30, 60 px up, nothing of the thread under the band, the end
kept and the move seen by the press rule, a reader scrolled up keeping
his place; the draft preview and the session's line clear of the band;
the room: none, 48 and 64 px for a picture of no height, 48 px, and 64
px or more, a picture placed or lifted higher cut at the band, the room
of a theme chosen before the box shows, and the fade's one height at
both boxes;
quoted images dropped; css of nested blocks, selectors and conditions
refused on the page).

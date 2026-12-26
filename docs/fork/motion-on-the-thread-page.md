## Motion on the thread page

What fades is in one stylesheet, `internal/gui/assets/motion.css`, so the
next thing that fades takes the same times and the same limits.
`tools/pagetest/motion.mjs` holds each rule below, and reads every
stylesheet of the page for the first; `tools/pagetest/views.mjs` has the
row for a view's row.

The rules:

- **Nothing eases its place or its size.** No transition and no keyframes
  of a stylesheet change a width, a height, a margin, a padding or an
  inset, and none moves or scales anything by a transform. So a control
  is in its place and takes a press from the first frame, the still rule
  (the click guard, `internal/gui/assets/page.js`) judges it as it would
  with no motion, and no press is late. What may turn is a glyph about its own
  centre, in a control whose box stays as it is: a fold's chevron
  (120 ms, in its fold's own stylesheet: `pinned.css`, `list.css`,
  `workspaces.css`, `session-tools.css`) and a spinner. The arc of a
  press slk has not answered is such a spinner (`pending.css`,
  `taken-spin`, 1.2 s a turn, still under reduced motion), in a place
  that is there already; the pressed fill under it comes in one frame,
  with no transition ("One sign for a press slk has not answered").
- **What comes into view fades by opacity alone, and its rule is in
  motion.css.** One time, 120 ms, ease-out (`--reveal`): for what the
  pointer or the keys bring out on a row, a message or a line, and for
  the dimming of the page under what a key or a press raises. It comes
  in softly and goes at once: a sidebar row's title takes the buttons'
  room back in the frame they go, and a layer he closes is out of his
  way in that frame.
- **What a key or a press raises over the page arrives whole in the
  press's frame.** Everything of it that takes a press is there at full
  strength from that frame; only the dimming of the page behind it is
  soft. The picture viewer is a cut: its ground is its shade.
- **A fade is a transition, never an animation.** A transition's end
  names the property it changed, and the click guard, which measures
  after every transition that ends, skips the end of opacity's: nothing
  moved. With the fades in and that skip out, each fade cost one measure
  of every control in view about 120 ms after the pointer came to rest
  (25 more measures over six sidebar rows and five messages crossed, 3.9
  to 21 ms of script for the six rows), and marked the page as changed,
  which takes a control his scroll brought into view away from him. A
  toast coming in (`toasts.css`, 150 ms) is older than this rule and is
  an animation still: the guard measures at its end.
- **Off under reduced motion.** Every fade of motion.css stands inside
  `@media (prefers-reduced-motion: no-preference)`, and what eases in
  another stylesheet has a rule that stops it (the sidebar's, the
  channel list's and the workspace picker's chevrons had none: theirs is
  in motion.css). Under it no element keeps a transition with a time,
  and no spinner, ring or toast animates.
- **A theme change stays one frame.** No transition is on a colour that
  a theme sets on what stands in view. Two colours ease from or to
  nothing: the divider's line under the pointer (`resize.css`, 100 ms
  after 150 ms, so a pointer crossing it draws no line) and a move's
  ring as it goes (`pinned.css`, 2.4 s).
- **One thing at a time, and no ornament**: no bounce, no overshoot, no
  loop but a spinner.

Three motions of the Claude Code panel are run from script
(`internal/gui/assets/session.js`) and keep their own rules, each in its
own section above: a turn's work closes under its line over 180 ms, the
one size on the page that eases ("A turn's work folds under its line"),
a block that starts while a reply comes fades in over 600 ms ("A
reply grows in place"), and the transcript goes to a new line at its
end over `--reveal`, the one place on the page that eases ("The
transcript follows a new line by a short glide"). No other script of
the page animates anything, and `motion.mjs` holds that by what each
call animates and by which functions scroll frame by frame: the glide,
and the list a row is dragged near the edge of, which scrolls a set
step a frame while he holds it there.

What fades today: a sidebar row's buttons and a group's, the action bar
of a message or of a view's row, the chevron of a line of work in the
Claude Code panel, and the dimming of the page under what is raised
behind a shade.

What is raised behind a shade is whole in the frame of the press that
raised it: the panel in its place, its field with the cursor and taking
what he types, its rows taking a press. Only the dimming of the page
behind it fades in, over the same 120 ms, and it goes at once. So it is
for the command palette, Jump, All keys, Settings, the marks, Forward,
a profile and New message, an app's form and its shortcuts, and the
dialog of a Folded messages rule and All rules. The picture viewer
comes as a cut: its ground is its shade, and nothing shows behind it to
dim. The dimming is the shade's `::before`, under the panel: each
shade's stylesheet gives its colour there, in both looks, and the shade
itself draws none, so the dimming fades alone. motion.css names the
page's shades as `internal/gui/assets/look.js` lists them, all but the
viewer, and `motion.mjs` holds the two lists equal and that no
stylesheet has a shade draw its colour itself, so a new shade joins the
rule or fails there. What hangs on the thing that opened it (a menu,
the emoji picker, the Claude Code panel's pickers) opens at once, as T3
Code's menus do.

A layer raised where a shade already stood comes with its dimming
whole: a row of the command palette that opens Settings, All keys, a
new message or the marks takes the palette away and raises the dialog in
one task, and a dimming that faded from nothing would show the page
undimmed for a frame between two shades. `look.js`, which hears each
shade open and close, keeps whether a shade stood when they last
changed, and ends the fade of the new shade's dimming before a frame is
drawn, so the page behind is never lighter than under a shade. It
starts no motion: it ends one. All rules and a rule's dialog join the
page as they first open, after `look.js` listed the shades: it hears a
shade that joins the page later too, so All rules from Settings, a
rule's dialog from All rules and All rules again from the dialog come
with their dimming whole, and each counts as covering the columns, as
every shade does (nobody reads a thread through it).

A bar fades once for each time the pointer or the keys come to its
message. A bar that stays as it was is the same element: a reply
arriving under a resting pointer does not touch it. A bar drawn again
where a bar was is no new thing, and shows whole in its first frame:
slk drew the message again under the resting pointer (an edit of it),
after his own press on the bar (his reaction on it), or under the keys.
`select.js` keeps which messages had a bar when it last drew the bars,
takes the pointer's message drawn again to be the one of its id, and
marks the new bar (`data-again`) while `placeBar` measures it, which
gives the bar its first style: the starting style that a fade begins
from skips a marked bar. `views.js` does the same for the bar of the
keyboard's row. The mark is off again in the same task, so a bar is as
slk's own drawing of it and stays through the next redraw.

Not covered: a view's row that slk draws again under a resting pointer,
when it is not also the keyboard's row. The browser takes the new row to
be under the pointer a moment after it is drawn, so its bar is gone for
that moment, as before, and then fades in once more: a view's row is
under the pointer by the stylesheet's `:hover`, which no script of the
page follows. A sidebar row keeps its element when slk changes it, so
its buttons stay.

What it costs: the fade's frames restyle and paint the buttons, about
1 ms more of style and paint a reveal in headless Chrome with no GPU,
spread over the 120 ms; script is as before (3.9 to 4.4 ms for six rows
crossed) and no task is longer. A view's row drawn again under the keys
takes one style pass in `views.js`, as it is drawn.

What was left instant on purpose, as T3 Code leaves it: hover and
selected grounds, a thread opening, the Claude Code panel opening and
closing, a fold opening, menus, a theme change. T3 Code fades and
scales its dialogs and its command palette over 150 to 200 ms; this
page brings its own whole in the press's frame, fades only the dimming
behind them, in 120 ms, and scales nothing. T3 Code fades its
sidebar row's actions and its message bars (150 and 200 ms), as this
page now does, and scales what it raises over the page from 0.98; this
page scales nothing.

Rejected: the shade and its panel fading in as one (40 ms in, the
panel's text stood half drawn over the page's text behind it); a fade
out as the pointer leaves a sidebar row (the title's
text would lie under the going buttons for its length); an animation
with keyframes for the bar (its end names no property, so the click
guard could not tell it from one that moved something); a delay before
the fade so a pointer crossing rows shows nothing (a control would come
late); ending the second fade of a bar drawn again from script
(`getAnimations` and `finish`: the fade still starts, and its events
still run); a mark left on the bar or on its message (a bar must equal
slk's drawing of it to stay through a redraw, and a mark that stays
would stop the fade the next time the pointer came); moving the
chevrons' turn and the divider's line into motion.css (five stylesheets
other work is in, for no change in what shows).

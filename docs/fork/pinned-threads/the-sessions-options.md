### The session's options

The panel's composer has its controls where T3 Code's composer has its
own (`ComposerControlsBar`, in the composer's foot row): at the right
end of the box's foot row, before Send, a chip for the model with its
effort and, before it, one for the permission mode while the mode is
not the default ("The mode is in the model's picker", below); under the
box, on the folder's line, where it runs and Chrome (together on a line of their own where
the panel is too narrow for the folder and them; the two lines are 6 px
apart, the gap a menu opens over its chip with, so a menu over those
chips covers the folder's line whole, where at 2 px its edge ran
through the folder's letters). A chip says its value
alone ("Opus 5.6
High", "Auto") behind a small shape (Claude's mark, the mode's own),
and ends in a 12 px chevron, which says it opens a menu:
its noun and its key are in its title and its aria-label ("Model and
effort (m)", "Model: Opus 5.6, High"), and the key line names the keys
(`m`, `p`, `W`, `b` while the keys are in the panel). The two under the
box have no shape, so each says its noun, quiet, before its value
("Where In the folder", "Chrome Off"). Under the pointer, and while its
menu is open, a chip has a ground and an edge (the strong line); the
keyboard's focus is the blue ring. Each opens
its menu, a layer (`session-option`): j and k move, Enter or a click
chooses, Esc closes, any other key closes it and does nothing else (in
the model's picker it does nothing and the picker stays: "The model's
picker is searched", below). The mode has no menu of its own: its chip
and its key open the model's picker.
What the panel has to say about the options is at the foot row's left,
in words: "Next session" once the session stopped, a line when a choice
turned fast mode off, the Bypass warning while a session runs in it.
While a session runs, Where and Chrome cannot change: they are plain
words with no ground and no chevron, each has "set at start" in its
title, and `W` and `b` say so in a toast, in the panel's words ("Where
is set at start.", "Chrome is set at start."): a plain toast, since
nothing was refused and amber here is the Bypass warning's. The line
itself does not say "set at start" (it did, once, after Where: beside
the session's age and Chrome's value the phrase read as a third value),
and without it the folder, Where and Chrome are one line in the 517 px
panel.
A session that comes back ("A session comes back when its thread is
opened" above) has Where alone set so, and Chrome, after it, keeps its
menu and its chevron.
All keys names `m` as "Model, effort and speed", `p` as "Permission
mode", and `W` `b` as "Where it runs and Chrome, before a session
starts".

**The controls fold by what fits** (`fitControls` in `session.js`), as
T3 Code's footer does (`composerFooterLayout.ts`): the chips and Send
stay on one line, each whole. A row too narrow for all their words
first gives up the chips' chevrons, then the effort's word and the word
"Fast" (its bolt stays), then the mode's name (its shape stays; its
title and aria-label keep the name), then cuts the model's name with an
ellipsis, at a word's end where one fits ("Opus 5.6 (1M context…"), as
the box's hint is cut (`fitPlaceholder`); the picker's row cuts a name
too long for it the same way (`cutAtWord`), and its title says the name
whole. It is measured,
not a breakpoint: the panel is as narrow as 360 px beside the thread
and as wide as the window under it, and a long model name or a second
Interrupt beside Queue takes the same room at any width. Rejected: a
single "more" menu holding the folded controls, T3 Code's way
(`CompactComposerControlsMenu`): `m` and `p` would then open a menu
inside a menu at one width and a picker at another.

**What a press shows, at once.** A press on a chip, on a menu's row or
on the box's round buttons draws it one step further than the pointer
over it, the same way (a fill goes toward the text's colour, an empty
ground takes more of it), in both themes: Send's and Queue's press was a
mix toward the page's well, paler than at rest in the light theme, and
read as a control turned off. A choice in a menu shows on its chip at
once, in the item's own words and shape, dim (`aria-busy`) as what is on
its way, until slk draws the chip or its menus again or refuses
(`showPick`, `unpick` in `session.js`); it is what the chip and the open
menu show and nothing else. Each chip has its own: a refusal
puts back the chip of the choice it refuses and leaves another chip's
choice on its way (with one for the whole row, the refusal of a mode
took a model's choice off its chip and left the refused mode there, dim,
for good). The open menu shows the same choice (`markPicks`): from the press on the
check is on the row chosen, dim, and off the row slk still marks, and a
refusal puts it back. Before, the chip named the new model while the
picker, still open over it, kept the check on the old one and the row
pressed showed nothing. The rows are marked where they are, none drawn
anew, so none starts its still time over. Enter on the row with the dim
check sends nothing more, and Enter on the row slk still marks sends
that choice, which takes the first one back. slk may take both and draw
nothing new, its drawing being as it began: then its word that the
second is done ends what is on its way, where the chip and the check
would have stayed dim until slk next drew the chip.
The row's pieces are matched by their chip's option, old to
new (`pieceOf`), not by their place in the row: by place, a piece taken
out for its fresh drawing moved the next chip's piece into its place and
that chip lost its own choice. A refusal's toast ends with what the
option still is ("Mode is still Auto.", read from slk's own drawing of
the menu), since a message sent while the chip showed the choice went by
what slk had; a refusal that arrives with another thread's panel showing
says slk's reason alone, since the menu there is that thread's and its
mode is not the one the refusal is about. An
interrupt on its way shows on the
button (the dotted ring, dim, its title "Interrupting…"), in the empty
box, which says "Interrupting…" where its hint was, and on the key line,
which no longer names `x`: the line names only keys that act, and a
second `x` or click sends nothing more; with words typed, when the box
has no hint to say it, the foot row's left says "Interrupting…". It is
waited for 10 s, as the page's other waits for slk are: a turn that goes
on after the host took the interrupt would else leave `x` and both
buttons dead for its rest. The end of that wait, and a failure slk
reports, end only the interrupt they belong to: a late failure of an
earlier one leaves a newer one's sign up. While a
turn runs the key line's word for Enter in the box is "Queue", the word
of the button's title, where it said "Send" for a press that queues.
With an ask open and words typed
the foot row's left says what Enter does with them, the key and the
words of the key line's own hint and of the button's title ("↵ Deny with
these words"): the button keeps Send's arrow, which alone does not say
that the words deny.

**No option key is a sidebar key.** A key that opens an option's menu
is never one that acts on a thread in the sidebar (`slk.pinned.keys`:
`e` settles, `w` snoozes), so no letter means two things a column
apart. The effort has no key: it is in the model's menu (`m`, then →).
Where it runs is `W` (it was `w`): no key of the sidebar, of the panel,
or of the page anywhere else, and capital as the panel's `X` is. In the
panel `e` and `w` now do nothing. `tools/pagetest/static.mjs` fails
when a key of the page's `optionKeys` is one of `slk.pinned.keys`, or
when slk's rows name other keys than the page's. The panel's `n` (Deny)
and the sidebar's `n` (New thread) stay as they were.

**The model and its effort are one control**, as in T3 Code's composer
(its `ComposerControlsBar` gives the model picker the effort as a
suffix of its trigger and a column of its popup). The chip says the
model and then the effort, quieter ("Opus 5.6 High"; Claude Code's own
effort is not named), and its picker lists both side by side, Model
then Effort on a quieter ground behind a line, with the speed in a foot
row under both ("Fast mode" below), in the same layer: ← → (or h l)
move between the lists, ↑ ↓ (or j k) inside one. The thread's choice
has a check at its row's end, in a place every row keeps, so a choice
moves no name; no row says "chosen". A model chosen keeps the picker
open and takes the keyboard to the effort, as T3 Code's does; an effort
chosen closes it, where T3 Code's stays open until Esc: slk draws the
chosen row again with its check, and a row drawn again under the
keyboard takes no key for the still time, so the picker ends on the
choice instead. The choice the thread already has sends nothing. Left
out, since one provider with five models needs none of it: T3 Code's
provider rail, favourites, "New" badges and jump keys; and → does not
choose the model it leaves, since the efforts are the same for every
model here. The place and Chrome menus are one list each.

**The mode is in the model's picker** (`modeBtn`, `showModes`,
`sayMode`, `pickerOf` in `session.js`), as T3 Code's picker has its
access control in its foot: one picker for the model, the effort, the
speed and the mode, where the mode had a chip and a menu of its own. At
the right end of the picker's foot, on the speed's switch's line, a
button says the mode by its shape and its name, with a chevron that
points up ("Mode: Auto" to a screen reader). It has the strong line's
edge at rest, as a chip has under the pointer: while the mode is the
default it is the one place that says the mode.

The foot is one line at every width: the speed's noun and switch at the
left, the button at the right, and the speed's line whole under the
switch, ending before the button, so it never reads as the mode's. A
name too long for the room beside the switch is said by its shape
alone, with the chevron ("Ask first", "Accept edits" and "Bypass
permissions" at 1100), and whole in the button's title and `aria-label`
(`fitMode`, `data-fold`). It is never said by a part of the name: an
earlier form said its first word, and "Accept" on a bordered button at
the bottom right of a popup read as the button that confirms the popup.
What a running session's speed is set to stands where the switch does, and the
button folds for those words as for the switch, so none of them is cut
short. In the narrowest window (480 px: the picker is 244 px wide) the
shape alone has no room beside the speed's noun: there the noun goes
and the switch and the button are whole on the line, the speed's line
takes a second line before the button where it has no room on one, and
"set at start" goes under a running session's speed. The foot folds
before the picker is placed (`drawMenu`), since a fold can give the
speed's line a second line: placed by its height before the fold, the
picker lay 9 px on the box's chips until the next draw. The
speed's line is always under the switch, where main had it beside the
switch in a picker wide enough. Measured: the foot is 62 px tall, where
main's was 48 with the line beside the switch (a picker 484 px wide in
a window 1440 wide, 524 at 760, where the panel is under the thread)
and 60 with the line under it (378 px at 1200, 334 at 1100); in a
window up to 560 px tall it is 56 px, where main's was 40 (960x520,
760x420) and 56 (1100x520).

The button shows the mode's list in a box over the lists, above itself,
their right edges in line. The box lies in the picker's grid and takes
no room of it, so the picker is one size with the list shown or not. It
is 288 px wide (T3 Code's access menu's width) where that leaves every
model's name whole beside it, and else the picker's inner width, 12 px
in at both sides, so no name shows in part beside it (`fitModes`,
`sp-mfull`: at 1100 the picker is 334 px and the box 308). Its bottom
edge lies on the foot's top line, and its shadow is cut at that edge
(`clip-path`), so the foot's button is not dimmed while its box is
open. The box is as tall as what is in it: 101 px with one line under
the name, which is three of the lists' rows (32 px each, the last
ending 4 px over the foot) and the line it lies on, so its top edge
stands at the top of a row of both lists. Where it does not (the 28 px
rows of a window up to 560 px tall, a list that scrolled, words on two
lines in the 480 px window) the edge goes up to the top of the next row
that shows under the lists' headings, never across a row's words, again
when a list under it scrolls (`fitModes`). Its heading, its shapes, the
name and the line stay together at its top at one set of distances, and
the room it gains, under a row's height, is its padding under the
words: 16 px at 960x520, where the box is 117 px, and 15 px at 480
wide, where it is 133 px. In a window under some 365 px tall the lists
are shorter than the box, which then lies over the lower part of the
search field too; under some 330 px it scrolls inside itself, to its
shapes and words. An earlier form kept the shapes in place and put the
room over them: it was 132 px at 1440 with an empty line under the
words, and in a short window it went up to the lists' top with its
heading on the headings' line and up to 72 px empty between the heading
and the shapes. It covers the lower rows of the
effort's list and the right ends of the models' rows (the word Default
and the check), whole words only; the button is under the effort's
column, so a box over the button cannot leave that column clear.

The list is its noun, one row of shapes, a mode each with no word, and
under the row the name and the line ("Asks before each edit and
command.") of the shape the keyboard or the pointer is on, or of the
session's mode while the keyboard is in another list. Every mode's
words lie in the one place, one of them showing (`sayMode`, `.sp-mof`),
so the place is as tall as the tallest of them at the box's width and
no shape moves as the keyboard does: one line under the name in the
288 px box, where every mode's line fits ("Edits without asking. Asks
before commands." is the longest), and two in the 480 px window. An
earlier form kept the room of two lines at every width, which stood
empty under four modes of five. Before a session a list that marks no
mode says so beside its noun, "Mode · none chosen yet": a config.toml
that names Bypass permissions, which he has not chosen, starts nothing
until he chooses a mode here. A shape says its mode's name in its title and its
`aria-label` and the line in its `aria-description`. The name is quiet
while it is not the session's mode (`data-preview`). The row is drawn
as the speed's switch is, so one sign says "chosen" in the whole
picker: equal parts behind one edge, the session's mode with the
switch's check before its shape and its fill; a part under the pointer
or the keyboard is drawn as a row of the lists is, and the keyboard's
bar stands 3 px inside the part's own edge, 16 px tall, on the speed's
switch too (`haskeys.css`). Bypass permissions is the last part, the
amber triangle and no word, also while it is the session's mode: its
name is under the row, on the foot's button and on its chip.
In the row ← and → (or h and l, ↑ and ↓, k and j) move and stay at its
ends, Enter or a click chooses, and every other key does nothing (1 to
5, a letter, `/`: the search field shows no `/` key while the keyboard
is in the row). A choice closes the picker and sends
`set-session-option` as the mode's menu did, with the panel it was made
in (`for`). A click on a model beside the box chooses the model and takes
the keyboard to the effort's list, as any choice of a model does: the
box lies over that list, so it goes and the key line names the lists'
keys again (`choose`), where the box stayed with the keyboard's row
under it.

Three rules keep a press on the row to the mode he read, since the row
holds the one option that widens what a session may do. The words under
the row name the part a press would choose: a pointer that moves inside
a part the keyboard is not on (the list came to show under a pointer at
rest, or an arrow key took the keyboard away) puts the keyboard on it.
A press waits when the name under the row was changed by something
other than the device he presses with. A click on a part the words do
not name (a pointer at rest) names it, says so in a toast and chooses
nothing, and the name that click put there has the still time too, so
the second click of a double click chooses nothing either (`namedAt`).
Enter chooses the keyboard's part, which the pointer can change under
his key: inside the still time from when the pointer last changed the
name, by coming onto a part or by that click, Enter chooses nothing and
says "The name under the row just changed. Read it, then press Enter
again." (`pointedAt`, `enterShape`). A click on a part the pointer came
onto waits for neither: it is his own aim at a part he sees, and a
"click again" there would be one he never asked for. And the search
field's keys never reach the
row: when the field takes the cursor (a click, Tab) the list goes and
the keyboard is on the session's model, as after `/`, and a press on
the foot's button with the cursor in the field takes the cursor out of
it; ↑, ↓ and Enter in the field act among the models only.

The list has four ways in, and Esc goes back the way he came. `m` opens
the picker on the model with the list hidden; → from the last list
shows it, a click on the foot's button shows it, and from there Esc (or
the button again) hides it and goes back to the picker ("Esc Back"). `p`, a click on the mode's chip and the row "Choose the
permission mode…" of the list of actions open the picker with the list
shown and the keyboard on the session's mode, and Esc there closes the
picker ("Esc Close"), as it closed the mode's menu (`modeDoor`). While
the list shows, the mode's chip, where the box has it, is marked open
as the model's chip is (`aria-expanded`: the ground and the edge). The
list's rows are hidden rows of the picker until it shows, so the
keyboard reaches none of them before, and a shape that came to show
takes no press and no Enter for the still time: `choose` refuses Enter
on a row `slk.keyStill` does not pass, a row that came to show has its
still time from then (`page.js`, `stillLeft`), and the page's press
gate judges the click.

**The mode's chip shows only a mode that is not the default**, as T3
Code's composer shows its access control only away from its default.
"The default" is the mode a new session starts in with no choice of
his: `[claude_code]`'s `permission_mode`, else Claude Code's Auto
(`follows.defaultChoice().Mode`, which `sessionOptionsPanel` is given;
`SessionOptionRow.AtDefault`, drawn as `data-default`). slk reads the
key when it starts and no setting of the page changes it, so the value
compared is the same for as long as slk runs; a change of the key
counts from slk's next start, and a thread whose kept mode is then no
longer the default shows its chip. The page's stylesheet takes the
chip out (`display: none`), so the row is drawn the same by slk in
both states and the chip is still what a choice is shown on. Three
cases always show it: Bypass permissions, which is never the default
for this (also where the config names it) and keeps its triangle in
every row it is chosen in, running or stopped; a choice on its way
(`aria-busy`), from the press on; and a mode Claude Code has not
confirmed ("not confirmed"). A `permission_mode` that names no mode slk
offers is not the default either (`CheckOption`): its chip shows the
name, so the mistake is seen. A choice on its way carries the page's
sign on its chip, on every option's chip: dim, with the pressed fill
and the turning arc in its chevron's place (`slk.sign.on` with the
chevron as the arc's place, so the chip's shape, Bypass permissions'
triangle among them, stays drawn); a chip folded to no chevron has the
fill alone. With no chip the mode is read on the
picker's foot (`m` or `p`) and changed by `p`, by the foot's button and
by the row of the list of actions. The key line names `m` and `p`
("m p Model, mode"; before a session with `W` and `b`) and keeps them
in a narrow line: Tab's hint for the follow, whose button is in sight,
stands after them and goes first, and "Esc Back to the thread", the
line's last, goes before them beside a stopped session too (at 760:
"i Write", "c Continue", "m p Model, mode"). In the new session's
panel beside a stopped session "Esc Back to the stopped session" stays
and the line at 760 has no room for the options' keys.
The chip stands before the model's chip, so the model's chip and Send
keep their boxes when it comes or goes, and a press on either right
after acts at once; a press on the chip itself waits out its still
time as any control that came does.

A chip that is not shown still counts for the still rule of a start.
Enter with a first message is refused while any chip of the row
changed inside the still time (`rowStill`), and a chip with no box has
no still record: the page's rule reads such a control as come that
moment, which refused the first Enter after the mode went back to the
default however long he waited. `noteUnshown` keeps, for a chip the
box does not show, when it stopped showing, and `rowStill` counts the
still time from then.

In a window too short for the list whole (under 360 px tall at 960
wide) the box is over the search field too, and the list scrolls inside
itself and shows its end, the shapes and
the words, with its noun out of view (`reveal`); it is never cut by the
picker's edge. The shapes and the words are both whole in view down to
a window 320 px tall; in a shorter one the list's own scroll cuts the
top of the shapes.

Rejected: the modes as named rows with a line under each, as the mode's
menu was and as this list was first built, and the chip always shown,
built first too (Justin chose T3 Code's way for both from pictures of
the two, 2026-12-25: one row of shapes, and no chip at the default);
the chip after the model's (the model's chip would move each time the
mode changed, under a pointer on its way to it).

**A menu is a popover over its chip** (`drawMenu` in `session.js`,
placed by `slk.placeLayer`), with its own edge and shadow, as T3
Code's pickers are. Its bottom edge is 6 px above its chip at every
window size, so the chip it belongs to stays in view under it. Its left
edge is at the chip's where it then ends inside the box, else its right
edge is at the box's; it is never wider than the box, so it never hangs
off the panel. The model's picker has one size in every state, 552 px
(T3 Code's picker's width), or the box's width in a box narrower than
that, where it is flush with the box's two edges (the effort's column
narrows with it, and the line beside the switch goes whole under it;
at 520 px it stood 4 px inside the 524 px box of a 760 px window, with
the box's round corner beside it); a menu of
one list is as wide as its longest row. Where's menu and Chrome's have
no heading over their list, since the chip right under the menu says
the noun: without it the menu's top is clear of the card's buttons in a
window of the usual height, where with it the menu's edge ran through
a button of the card. It keeps 8 px from the window's
top and starts 4 px under the thread's header where the header is over
it, and a menu taller than that room scrolls inside itself, with the
keyboard's row kept in view (`reveal`). A list's heading stays in place
over it (`position: sticky`). In the model's picker the speed's row
keeps its height at the picker's foot and the two lists share the room
over it, each scrolling on its own when it is longer than that: in a
960x400 window the five efforts scroll and the four models, which fit, do
not move. As one scroller, the picker took the headings off its top and
cut the switch through its middle at its edge. An edge of a list that
hides rows says so: a small arrow on a band of the list's ground, ▴
under the heading or ▾ at the foot (`sayMore` marks the edges,
`session.css` draws them), and a row brought into view stops short of
it. The picker itself never scrolls, so it draws no arrow of its own: an
arrow left marked on it by a menu that scrolled before it was a row of
the picker's grid, which put the lists over the search field while
`reveal` measured them, and the picker opened with the session's model
under its list's foot. The band takes the pointer: a click on an arrow shows the next row
it hides and chooses nothing (`showHidden`), so no row under an arrow is
chosen by a pointer (drawn over the rows and letting clicks through, the
arrow down of the menu the mode then had chose Bypass permissions, the
row under it), and the row it brings under the pointer is judged by the still time
as any moved control. The system's scroll bar is no such sign: it shows only while the
list moves, and a list that ends exactly at a row's edge shows nothing
of the row under it (the effort list ended at "Extra high" with "Max"
hidden). A fade alone shows as little there, since what it fades is the
space between two rows; a scroll bar the page draws needs a height and
a place set by script for each list. In a window up to 560 px tall
its rows are 28 px, not 32, and a list's heading has less space around
it, so the model's picker is whole between the header and its chip at
960x520. The box's hint is not drawn while a menu lies over the box:
`fitPlaceholder` alone writes the hint, and writes none then. (The
menu's code wrote it too; a draw of the panel or a change of the
field's width under an open menu put the words back, and a menu that
closed left them uncut.)
Dropped with the popover: the rules that a menu covers each button and
each line of words near it whole or not at all, that its top edge runs
through no box, and that it never starts inside the card. They were
for a menu drawn as a flat piece of the panel, where a cut word read
as a fault of the page; a popover with an edge and a shadow lies over
what is under it, as every picker of T3 Code's does.
Rejected: a menu under its chip, over the path line and the key line;
a menu that keeps its height and lies away from its chip, which shows
a strip of the box between them; and a menu over the thread's header,
which hid the thread's title in a short window. The `session-options`
check looks at every picture it takes with a menu open (`lies`,
`hintUnder`), and at each of the panel's menus over each kind of card
at four window sizes.

**The model's picker is searched** (`search`, `narrow`, `endSearch` in
`session.js`), by the list filter's habits, as All keys is: a field
across the picker's top (`label.lfilter`, the list filter's look) that
says "Search models", with a cap at its end, `/` at rest and Esc while
the cursor is in it; a click on the cap is its key. The picker opens as
before, the cursor on the picker and the keyboard on the session's
model, so `j`, `k`, `h`, `l` and the arrows move at once; `/` or a click
puts the cursor in the field. Text there leaves the models whose whole
name holds every word typed, case aside (a name the row cuts is read
whole), in their order, and the keyboard goes to the one he named
(`landOn`): the first one left whose name starts with what he typed,
else the first one left. "s" lands on Sonnet 5.5, not on Opus 5.6 above
it, which holds an s too, so "s", Enter sets the model he named; "5.5",
which no name starts with, lands on Sonnet 5.5. The word beside a name
is read after it: "default" finds the model Default runs. A field emptied again
puts the keyboard on the session's model, as the picker opens: nothing
is named, and Enter must not set the first row. When slk takes the
keyboard's row out of the list during a search the keyboard goes to a
model that is left by the same rule, where a list of the page leaves it
on none (`slk.rows`): Enter did nothing there under a key line that said
Choose. slk put that row under the keyboard, so Enter waits out its
still time. When none is left the list says "No models found." and the
key line names Esc alone. In the field ↑ and ↓ move among the models
left and Enter chooses; every other key types. Esc in the field clears
the search and leaves the field, with the picker open and every model
back; the next Esc closes the picker. A model chosen ends the search and
the keyboard goes on to the efforts, as with none. Enter in the field
acts at once on a model his own typing left (`leftByTyping`), as Jump's
and All keys' Enter does on what a search found: the row is where his
own letters put it, and "son", Enter refused while "def", Enter chose
(its row had not moved) was a difference no reader could predict. Only
his input event in the field clears the still time, and only for a row
that is still where that input left it; the input records every model it
left (`typedLeft`), so the one the keyboard landed on and any that ↑ or
↓ then takes it to. Every other cause keeps it (`menuChangedAt`, a shown
stamp: the time counts from when the change is on screen, as the page's
rule counts it, not from the draw): Enter inside the still time of the
picker opening, of the picker moving (a resize), or of a row slk drew
anew coming on screen is refused with the menu's toast whatever he typed
since, and so is a click on a row the search moved under the pointer,
which the page's own rule judges. Only the models are searched: the
efforts and the speed's row stay as they are, so the picker keeps its
size (the efforts' list is the taller). A key that is not the picker's
does nothing in the model's picker, where in the other menus it closes
the menu: a letter there may be one he meant for the field (he cleared
the search with Esc and types the next name), and closing on its first
letter gave the rest of the word to the panel, whose `s` hides the panel
or starts a session. It starts no search either: `/` is the way in, and
`j`, `k`, `h`, `l` move. The field is the panel's own, so the cursor in
it leaves the keyboard in the panel (the panel's rule that the cursor in
another field takes the keyboard out does not count the open menu), and
the picker closes with the keys in the panel after a search as without
one. Where's and Chrome's menus have no field; `/` there
closes the menu, as any key that is not the menu's does. In the mode's
row it does nothing, as any key that is not the row's. While the
cursor is in the field the keyboard's edge is the field's and the picker
has none (`haskeys.css`), as All keys'. The field is the picker's first
child, so the stylesheet and the checks count the picker's lists with
`:nth-of-type`, not `:nth-child`.
Rejected: the cursor in the field as the picker opens, which makes `j`
and `k` letters where they move the list in every other menu of the
panel.

**The values** are names from one fixed set per option: model
`default` (no flag: Claude Code's own), `opus`, `sonnet`, `haiku`,
`fable` (Claude Code's aliases, which follow its latest model, so the
list does not go stale; Claude Code lists its models only to a running
session); effort `default` (no flag), `low`, `medium`, `high`, `xhigh`,
`max`; permission mode `default` ("Ask first"), `acceptEdits`, `plan`,
`auto`, `bypassPermissions` ("Bypass permissions", last, and under a
rule of its own: "Bypass permissions is chosen for one session" below);
where `folder` ("In the folder") or `worktree` ("In a new
worktree"). A session with no choice starts in `auto`, in the folder,
as before.

**The models' names.** The menu and the button name the model each
alias means ("Opus 5.6"; Default reads as the model it runs, "Fable
5.2"), and a running or stored session reads as the model it said it ran
on. The names are Claude
Code's own: its answer to the `initialize` request the host sends every
session lists each alias with the model id it stands for
(`models[].value` and `resolvedModel`). The host keeps what the lists
said (`models.json` in its folder), answers it in `about` and in its
welcome, and sends slk a `models` event; slk makes the name from the id
(`claudesession.ModelName`: `claude-opus-5-6` is "Opus 5.6"). An id is
kept only when it is letters, digits, dots and dashes
(`[A-Za-z0-9][A-Za-z0-9.-]{0,79}`, checked by the host and again in Go),
and it is only shown: the value sent stays the alias. Until a session
has answered once on a Mac the row reads as the plain alias ("Opus"),
and an id slk cannot name shows as it is, never with a guessed version.

One list does not say it all (Claude Code 2.1.355, read from real
sessions). Where the reader's own Claude Code settings name a model, a
session started with no `--model` runs on that model, and its list names
that model by its id in place of the alias that resolves to it (`fable`
was gone from it) and gives as `default` the account's default, which is
not what the session runs on. So the host keeps an alias a list leaves
out as the last list said it; it takes a list's `default` only while it
knows none; and a session started on Default says what Default is, in
its init line's `model`, when its list has a row for that model (the
row's `supportsFastMode` is then Default's). Only while it is still on
Default: Claude Code prints an init line at every turn, and after a
model change that line names the model set, so a set claude took changes
the model the host holds for the session (`Session.took`). Until a
session has run on Default on such a Mac, Default still reads as the
account's default. The `models` event is the host's list, not a
session's: it is sent to every slk and not kept in the session's buffer,
so a replay after a welcome never puts an older list back.
Rejected: the newest list alone (a session on Default took Fable's name
and its fast mode from the panel, and Default read "Opus 5.5" while its
sessions ran Fable 5.2); never taking `default` from a list (Default
would have no version and no fast mode until a session ran on it).

**Default is a word beside a row, not a row.** Neither list has a row
called Default: "Default" told him nothing of what a session would run.
The model's list has one row per model, and the row of the model a
session with none named runs says Default at its end, quiet
(`claudesession.ModelList.Rows`, `.sp-otag`): with nothing chosen the
check stands on that row and the chip says its name ("Fable 5.2"). That
row sends `default`, not its alias, so the thread keeps following what
Claude Code runs with none named (his own setting, which may change);
a thread that kept the alias itself (`fable`) shows the same row
checked. While Default's model is none of the aliases' it has a row of
its own by the model's name, and while no session has said what Default
runs (a new Mac) the row reads Default alone, since slk names no model
it was not told. The effort's list is the same (`menuChoices`): the
level the row's model runs at with none named says Default beside it,
sends `default`, and is the checked one until he chooses another; the
chip then says that level ("Opus 5.6 Medium"), where it named none.
That row sends `default` for a session that runs too, and `default` is
what slk keeps for the thread, so its later sessions start with no
level named whatever the table said (a row that sent its own name
there kept that name: nothing chosen, Low picked, then "Medium Default"
picked, and every later session of the thread started with `--effort
medium`). What claude is told is the claude host's to say
(`set_option`): for a session started with no level named it clears the
level, which is exact; for one started with a level, Claude Code would
take that as the start's level again (he would press Medium and get
High), so the host names the level the model runs at with none named,
from what a session said of that model, else from its table.
While slk does not know the level of the row's model (a model newer
than the host's own table, below, that no session ran) the row Default
stays and the chip names no level. The word is no
part of the name: the chip never says it, the search reads it after the
name, and it gives way before a name is cut, so a row too narrow for
both has the name alone (`drawMenu`). The effort's column is never
narrower than its longest level with the word and the check need (172
px, where it went down to 130): at 1200 px wide "High" was cut to "H…"
beside the word. The values sent are
unchanged, the three checks of a name too.

The level comes from Claude Code itself. No list of it says the level a
model runs at with none named (its `models` rows say only which levels a
model takes), and it is the model's own, his settings' (`effortLevel`)
or his organization's, so no table could. A running session says it:
the host asks `get_settings` and reads `applied` (the model and the
effort the next message runs with, after all of those), at the start
and after each change of the model or the effort that claude took, and
only while the session has no level named, when the answer is the
model's level with none named (`Session.ask_applied`; Claude Code
2.1.358, read from two real processes); a level named before the answer
comes is what the answer then says, so nothing is kept from it
(`Session.applied`). The answer is his merged Claude Code settings
(`effective`, `sources`), which can hold his environment's values: the
host reads the one level from it and drops the line, which reaches no
slk, no replay and no log (`Session.take`). It keeps the level by model id
(`efforts.json` in its folder) and gives it beside each alias's model
(`effort`, in `about`, the welcome and the `models` event); slk takes it
only when it is one of its own level names (`ModelList.Checked`).

Until a session says a model's level the host says the one in its own
table (`SEED_EFFORTS` in `host.py`: Fable 5.2 high, Opus 5.6, Sonnet 5.5
and Haiku 5.5 medium, Opus 5.5 high, as Claude Code 2.1.358 answered
after `set_model` to each on his Mac). Without it every model he had not
yet run kept a row Default with the check, the row he asked to be rid
of, on every model at a fresh start. What a session says replaces the
table's level for that model and is kept as before. **Limit:** the
table is a reading of one Mac on one day. Where Claude Code, his
settings or his organization give a model another level, the word
Default stands beside the wrong level until the first session on that
model with no level named. Before a start only the word is wrong: the
row sends `default`, so the session runs at Claude Code's own level,
and the host's answer moves the word. In one case the table's level is
sent: he picks the Default level for a running session that started
with a level named, on a model no session has said. That session then
runs at the table's level, which may be stale; slk still keeps
`default` for the thread, so no later session starts with it. A model
in neither (newer than the table, never run) has no level, and its row
Default stays; Default picked for a session started with a level then
falls back to that start's level, and the panel says that level.
Rejected: a claude started only to ask, at the host's start (it runs his
session hooks, and is a process he did not ask for); the table alone,
with nothing asked of a session (Fable 5.2 ran at High and Opus 5.6 at
Medium on one Mac the same day, and his own setting moves both).

**Default chosen while a session runs.** Claude Code's own `set_model`
`default` runs the account's default model, which is not what a start
with no `--model` runs where his settings name a model (Opus 5.5 against
Fable 5.2, seen twice). The row says the second, so the host sends that
(`Host.default_sends`): the model the row Default shows, in the words a
session started with no model named said at its init
(`default-runs-on.json`, an id and at most the context suffix,
`RAN_MODEL_RE`; `set_model` takes both). Only the first init line of a
new session started on Default says it (`Session.says_default`): the
later ones name the model set, and a session that has run for days
would say again at each turn what Default ran on when it started; a
continued session keeps its conversation's model. That one line writes
both records, the row's model (`models.json`) and the words to send
(`Host.default_runs`), so they cannot part there. Where they still name
different models (one file is older, or was written by a host from
before the second), or no words are kept, the host sends the id of the
row's model, so the row never says one model while the set sends
another; it sends `default` only while no row says what Default is.
**Limit:** the row's model can be a list's word that no session has
confirmed (a Mac where no session started on Default yet), and that id
is then sent where `default`, the account's default, went before.

Rejected for the names: a table in slk's code (an alias moved from Opus 5.5 to 5.6
with no new Claude Code release, and Claude Code's docs and its own
catalog named different Sonnets the same day); reading Claude Code's
catalog cache (a private file format, one file per account); a claude
started only to ask, as T3 Code does (a process the reader did not ask
for). Claude Code has no command that lists models without a session.

**Fast mode.** Claude Code's fast mode is the same model answering
faster at a higher price per token, so it is off unless the reader turns
it on for a thread, and the chip says so in words when it is on: the
model's chip reads "Fable 5.2 High ⚡ Fast" (a bolt and the word, never
a colour alone; a row too narrow keeps the bolt), and the model's
picker has the speed in a foot row under its two lists, as T3 Code's
has its own (`ComposerModelEffort.tsx`): the word Speed, Standard and
Fast as one switch with a check before the chosen one, and what Fast
costs beside it ("Faster answers, at a higher price."). That line is
never broken in two: it is one line beside the switch, or one line
under it where the picker has no room beside, and the room it asks for
is one width whichever line it is (this one, or a model's "This model
has no fast mode."), so the row is one height whatever is chosen. It
has no key of its own: `m` opens the picker it is in, and → reaches it
from the effort. It is
one more name checked in the three places (`fast`: `off` or `on`), kept
per thread as the model and the effort are (the thread's row in the
cache; a thread with none is off, and config.toml has no key for it),
and kept in the session's record, so Continue resumes at the speed the
row shows.

It is set when a session starts and at no other time: the host puts
`"fastMode": true` in the session's `--settings` value, the way Claude
Code's docs give for a session started with `-p`, and `"fastMode":
false` otherwise, so that a `/fast` the reader once typed in a terminal
(Claude Code keeps it across sessions) never makes a session of slk's
fast. The host writes that one key from its own table and nothing else
of the settings changes. While a session runs the speed is not offered
(the page's `/fast` is a prompt to an interactive session, which slk's
is not); the button then says what claude last said of it
(`fast_mode_state`, in its answer to `initialize` and at the top of
every init and result line, which is where a change shows): "Fast",
"Fast paused" (its cooldown), "Fast unavailable" when it was asked for
and claude says off, "Fast pending" until claude has answered. The
model's picker says it in the speed's row, in words that cannot be
chosen, with "set at start" after them; under the last two a quiet line
says why ("Claude Code did not turn it on.", "Claude Code
has not confirmed it yet."). A session at standard speed
on a model with fast mode says "Standard" there and nothing on the
button. A session set to a model without fast mode says off from its
next turn, and then names no speed. A continued session forgets what
claude said of the run before.

It is offered only for a model Claude Code lists with it
(`models[].supportsFastMode`, kept beside the model's id as `fast`).
For a model without it, and with no list yet, the speed's row keeps its
switch, drawn off (dim, Standard chosen with its check, no item of the
menu, so no key and no click reaches it) beside "This model has no fast
mode.": the row stays, so the picker is one size and a model chosen
moves nothing in it. (The sentence alone, in a row named Speed, read as
a control that failed to draw.) Choosing
a model without it turns it off, in what the thread keeps too, and the
box's foot row says "Fast mode is off: Opus 5.6 has none." until the
next choice; going back to a
model with it leaves it off. If the list stops naming the thread's model
with it, the row shows no speed and the start is at standard speed. A
start goes out only if the row still shows the speed, the model and the
effort the press named, as it does for the mode (`followLinked`,
`startChanged`, "Bypass permissions is chosen for one session" below):
a choice of any of them made while the start waits for Slack's link, or
a list come in that wait that takes fast mode from the model, refuses
the start with a sentence.
Rejected: typing `/fast` into the running session (a prompt the reader
did not write, and no answer to check); a key in config.toml (a default
that bills more for every thread); leaving `fastMode` out when off (the
reader's saved `/fast` would then decide the price of slk's sessions).

**Three allowlists, one per place.** The page is the least trusted
piece, so nothing from it becomes a command-line word. The page's
`session.js` (`offered`) sends only its names; slk's
`internal/claudesession/options.go` refuses any other in the action
(`set-session-option {option, value}`), in config.toml and in the cache,
with a sentence that does not repeat the value; the claude host's
`MODELS`, `EFFORTS` and `MODES` refuse any other in `start` and `set`,
and build each flag and control request from their own values, never
from the text they got. `TestOptionTablesAgree` holds the three
together. A value with spaces, quotes, a leading dash, a newline, 10,000
characters, or a flag inside it is refused at each of the three
(`TestCheckOption_RefusesEveryOtherValue`,
`TestSessionOptions_HostileChoicesAreRefused`,
`test_hostile_options_at_start_are_refused`,
`test_hostile_sets_are_refused_and_change_nothing`, the
`session-options` page check).

**No skip-permissions flag.** The host still refuses
`--dangerously-skip-permissions` and
`--allow-dangerously-skip-permissions` in the command, and adds neither
itself. Adding a mode later is one row in each table.

**What applies when.** At start the host adds `--permission-mode`,
`--model` and `--effort` from its table. While the session runs, each
option changes through Claude Code's own control
requests (the Agent SDK's `setPermissionMode`, `setModel`,
`applyFlagSettings`): `set_permission_mode {mode}`, `set_model {model}`
(`"default"` for default), `apply_flag_settings {settings:
{effortLevel}}` (`null` for default, which falls back to the start's
`--effort`; the host says that effort). The host waits for claude's
answer (8 s at most), and only then answers slk and sends `options`,
naming what claude says it took (a mode can differ from the one asked:
Claude Code drops auto to default on a model without it). A change
claude refuses is refused, and nothing is kept. A mode change while an
ask waits answers nothing: the ask stays open. A model change does not
wait for the next turn: sent while a turn ran a tool, the rest of that
turn's answer came from the new model (one real session, Claude Code
2.1.355; the mode and the effort were not measured inside a turn). So
the panel says nothing of when a change applies.

**What the row shows** is what the session runs with, in words, not
what was asked (a choice shows on its chip, dim, only from the press
until slk answers, and a refusal says what the option still is: "What a
press shows, at once"): the model from claude's init line and each turn's
`message.model` (a full name, `claude-opus-5-5`), the mode from the
init, `system/status` lines and the host's confirmations, the effort
from what the host started with or confirmed (claude's init does not
name it to a host). Once the session stopped, the box's foot row says
"Next session" at its left and the chips show the thread's choice.

**A press, never by itself.** A choice acts only inside the reader's
own act and only on a menu item that has held still for the press's
still time (`slk.keyStill`), so a key or a click as the menu opens or
as slk draws it again changed chooses nothing. The menus open only from
the panel's keys or a click on a chip, never from the box, where m, e
and p are text. Nothing chooses on a redraw, a restart or another
thread's choice. The reader's own trusted event is enforced by the page
(`slk.inAct`, the event's `isTrusted`). The server accepts a pick and a
start from anything that holds the page's token and sends the right
Origin, the same boundary as sending a prompt to a session: it does not
prove a keypress.

**Where it runs** is set when a session starts, as T3 Code's
"Current checkout" or "New worktree" is, and it sits under the box as
T3 Code's does (`BranchToolbarEnvModeSelector`): while one runs, it
opens nothing, names the worktree ("Worktree slack-c1-… set at
start"), and the foot names the folder claude says it runs in (its init
line's `cwd`). A new worktree is Claude Code's own `--worktree=<name>`,
which makes a git worktree under `<folder>/.claude/worktrees/<name>`, or
takes the one of that name made before. slk makes the name from the
thread's key alone, `slack-<channel id>-<thread ts without its dot>`,
lower case (`claudesession.WorktreeName`): the same thread gets the same
worktree every time, nothing is kept for it, and no Slack words (a
title is other people's text) go into it. The name must match
`^[a-z0-9][a-z0-9-]{0,63}$` (no dot, no slash, no leading dash, no upper
case), checked in Go and again by the host (`WORKTREE_RE`), which
refuses a name in a start that asks for the folder, and a worktree
flag in the command; a key that makes no such name refuses the start.
The page sends only `folder` or `worktree`, never a name.

**The command is the program.** `[claude_code] command` may hold
`claude` and the options' own flags (`--model`, `--effort`,
`-w`/`--worktree`, which slk takes out as defaults) and nothing else:
any other word (`--add-dir`, `--plugin-dir`, `--setting-sources`,
`--bare`, `--safe-mode`, a subcommand) could loosen what a mode means,
so `config.Load` refuses it with a sentence naming the word, and the
host takes only `["claude"]` (`command_error`). The host's own flags
come first and in one order (`test_the_hosts_flags_come_in_one_order`).

**What starts is what the row showed.** The part names the row's
options (`data-choice`), and a start sends them back: slk starts only when
they are still the thread's options as it holds them, else refuses
(`startChanged`: "The thread's options changed as it started, so
nothing was started. Look at them, then start again."). The page says
the same sentence of a start it refuses itself, because the row was
drawn again within the still time of the press, so the reader meets one
sentence for a start refused over the row; it said "The options just
changed" there, which read as another refusal. Continue sends
what the part says it resumes with (`data-continues`: the row's options,
but in Bypass permissions when the stopped session ran in it, which its
card says), checked the same way, and so does the reader's message to
a session that comes back (`pageWakeSession`). A new session beside a stopped one
takes its options before slk marks the thread as starting, so it starts
with what its row showed. A thread's
options are read before its first session (`read-session-options`,
when its panel shows) and again whenever the pins' version moves, which
every write of them moves, so another slk's change redraws the row; the
page refuses a start while the row's buttons have not held still. A
write stores only the option that changed, and a failed one puts it
back and says so.

**One change at a time.** The host refuses a set while another for the
session waits for Claude Code's answer ("one change at a time"), tells
slk what Claude Code took from the reader of its answers, in its order,
and when the 8 s wait ends unanswered says the option is not confirmed:
the row reads "Mode not confirmed" until the answer, which still comes
through, marked late ("Claude Code took the change late"), and is kept. A folder that
is not a git repository makes Claude Code exit with "Can only use
--worktree in a git repository": the panel shows Stopped with its
words, and nothing starts in the plain folder.

What Claude Code does with a worktree (its docs, worktrees.md, read by
the docs agent; no session ran): it is made on a new branch
`worktree-<name>`, from the remote's default branch (`origin/HEAD`;
local `HEAD` only with no remote), not from the folder's checkout. A
later start with the same name reopens it, at its old tip, or resets it
to the default branch when it is clean and has no commits of its own.
Sessions run with `-p`, as slk's are, never clean their worktree up,
and leave the lock they took on it until a later session's sweep. And:
"If you remove a worktree with `git worktree remove` and later reuse
its name, Claude Code overwrites the `worktree-<name>` branch without
checking for unmerged commits." slk keeps the name a pure function of
the thread, because reopening the thread's worktree is what following a
thread again means; so before removing one, push or merge its branch.
The panel's Where menu says it in one line: "Starts from the default
branch. Kept between sessions."

**slk never deletes a worktree.** They pile up under
`<folder>/.claude/worktrees/`, one per thread followed that way, each on
its branch `worktree-<name>`; `git worktree list` in the folder shows
them. To remove one safely: push or merge its branch first, then
`git worktree remove .claude/worktrees/<name>` (`git worktree unlock`
first if git says it is locked), then `git branch -D worktree-<name>`.

A known limit: each slk's host refuses only its own second session for
a thread, so two slk processes on one Mac (two panes of one role) can
each start a session for the same thread, in the same worktree. The
session-persistence work that follows gives one host per role.

Another: "Ask first" is the main session's mode. A subagent defined in
the folder's `.claude/agents` with its own `permissionMode` runs in
that mode while the main session is in Ask first (Claude Code's
sub-agents docs: in auto or Accept edits a subagent follows the main
session, and in plan it stays in plan).

**The same tools as a terminal.** A session slk starts runs `claude
-p`, and two tool families a terminal session has were missing there
(found and measured with the stream-json `mcp_status` request, no
prompt). The Slack plugin's server: in `-p` sessions Claude Code ranks
a claude.ai connector above a plugin's server at the same URL, even a
connector not signed in, so `plugin:slack:slack` was dropped and the
`claude.ai Slack` connector sat waiting for a sign-in. The host adds, to
every start, `--settings {"deniedMcpServers":[{"serverName":"claude.ai
Slack"}]}` from its own table (`DENIED_MCP_SERVERS`, one row; a second
such duplicate is one more): it applies to that session only and writes
nothing to the reader's config, the effort change keeps it, and the
warning Claude Code prints for it ("claude.ai MCP server blocked by
enterprise policy: claude.ai Slack") is left out of the stderr the panel
shows. `--settings` from the config's command stays refused. Claude in
Chrome: the reader's `claudeInChromeDefaultEnabled` applies to the
interactive CLI only, so a `-p` session needs the flag: the fifth
option, **Chrome** (`b` in the panel; `c` is Continue), passes
`--chrome` or `--no-chrome` (a word both ways, so no setting or
inherited variable decides it), set when a session starts. Its default is on where the host finds Claude in
Chrome's native messaging host
(`~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json`;
the host answers slk's `about`, since slk in docker cannot see the
Mac), else off, and the row then says "Not available on this Mac";
`[claude_code] chrome = true|false` sets it for every thread with no
choice of the reader's. The row says "On" only when claude's init lists
the `claude-in-chrome` server, else "Asked, not offered" ("Asked"
before the init). The menu says under On what the word alone does not:
"Claude Code can use your browser for this session." Claude Code
loads the tools whether or not Chrome runs; whether a browser answers is
known only when a tool runs. Still different from a terminal, and not
forced: `mcp__claude-artifacts__*` is off in SDK sessions with no switch
found; sign-ins for claude.ai connectors happen in a terminal (`/mcp`),
and a session started here uses the ones already signed in;
`mcp__easel__chart` could not be checked without a prompt.

**What these give the agent.** With them a session, in auto mode too,
can read and search Slack and send messages as the reader through the
Slack plugin, and drive the reader's signed-in Chrome (navigate, click,
fill forms, run a page's JavaScript). Every call still passes the
permission mode's checks: in Ask first every tool call asks the reader,
but in Auto only Claude Code's own classifier stands between the
followed thread's text (other people's words) and a message posted to
Slack as the reader. To turn Chrome off for a thread, choose Chrome:
Off in its panel before its session starts (on a thread that had a
session, that is for the one start: below); for every thread, set
`chrome = false` under `[claude_code]`.

Chrome is on by default wherever the host finds the extension, for a
thread whose other options were kept before Chrome was an option too:
the owner asked for sessions to start with Claude in Chrome. The row
says "Chrome On" before Start, so the reader sees it before anything
runs.

What Auto asks about a browser call is Claude Code's to say (its docs,
the Chrome and permission modes pages, read Dec 24): in Auto and Bypass
permissions "Claude Code can run most browser actions without asking
you"; in Auto, "when the classifier itself approves a browser call to a
site, the extension can skip its own per-site check for that call", and
the classifier blocks by default "browser actions that could send page
content, cookies, or credentials off-origin". So in Auto the reader's
browser is driven with no prompt wherever that classifier approves; the
option adds the tools and changes nothing about what a mode asks.

slk asks the host's `about` as it connects, at every welcome
(`askAbout`), and again when the page reads a thread's options. It asked
only at that read, which the page sends for a thread with no session:
after a restart of slk, a thread whose options came from its stopped
session's record said "Not available on this Mac" on a Mac that has it,
and a new session started there got `--no-chrome`, until the panel of a
thread with no session had been shown
(`TestSessionOptions_ChromeIsKnownOnceTheHostWelcomes`). Rejected: the
answer in the host's welcome, which a host started before the change
does not send, so slk would ask anyway.

**A new session starts with Chrome, whatever the one before it ran
with** (`threadpage_sessionchrome_fork.go`). On a thread that had a
session, a new one starts with the default (on where the host found the
extension, unless `[claude_code]` says off), not with the stopped
session's setting and not with the thread's kept row: the owner asked
for every new session to start with Chrome, and neither of those says
whether its "off" was his choice. A session started through the gap
above ran without it, and the first choice of any option kept them all,
Chrome's value of that moment with them (it still does on a thread with
no session yet). His choice of Chrome in such a
thread's row is for that start alone: slk holds it in memory
(`follows.chromeNext`) and writes it nowhere but in the record of the
session that starts with it, as what that session ran with. The thread's
choice does not take a start's Chrome, and on a thread that had a session
a choice of another option writes no Chrome setting with a new row
(`keptChrome`), so the row slk reads back says the default, after a
restart too. slk forgets the held choice once the host took a start or a
continue of the thread's, when a session another slk started takes the
thread, and when slk restarts; a start or a continue the host refused
spends nothing, and the row still says what he chose. Continue resumes the
session with the setting it ran with, which its own row says, fixed as
while it ran ("A session he ended has no card", below; while a stopped
session's row was the next session's, its card said "Continue resumes
it without Chrome, as it ran."). The row of a session that comes back
by itself is that session's own, as before, and a thread with no
session yet starts with its kept choice, as before. Rejected: a kept "Chrome was his choice" mark beside the kept
options, a column and a migration for a choice he makes again with one
key, and one that lets an Off outlive the start it was chosen for.

Until the host has answered `about` (`follows.chromeKnown`), nothing
says whether this Mac has Claude in Chrome, and the row says "Checking…"
where it said "Not available on this Mac". A start pressed then, or a
choice of Chrome, is refused with a sentence that says slk is still
asking, and asks again: it starts nothing without Chrome that an answer
a moment later would have started with it
(`TestSessionChrome_NothingStartsBeforeTheHostAnswered`). A read of a
thread's options asks again too while the host has not said, which the
page sends as it shows the panel of a thread with no session; the panel
of a thread with a stopped session sends slk nothing as it opens, so its
row says "Checking…" until one of those, a start pressed there, or the
next connect. Rejected:
holding the start until the answer, which is a second pending state of
the Start button for a wait of well under a second.

A new session still starts without Chrome, with no choice of the
reader's against it, where the Mac has no extension file (the row says
so), and where `[claude_code]` says off. A continue asks `about` itself,
and continues without Chrome when that answer is an error.

**Computer use is not offered.** The owner asked for sessions to start
with computer use as well. Claude Code has no switch for it in a session
a program starts. Its docs (the computer use page, read Dec 24): "In the
CLI, computer use requires macOS 14 or later and an interactive
session", and "Computer use isn't available in non-interactive mode with
the `-p` flag". It is the built-in MCP server `computer-use`, turned on
in an interactive session's `/mcp` menu, and `claude --help` (2.1.358)
names no flag for it. Measured, with one session through a test host in
an empty folder, in Auto with `--chrome`: the init line lists
`claude-in-chrome` connected with
its 20 tools, and no `computer-use` server and no tool of one; the
session starts as any other. Its approvals would not reach the page
either: each app is approved at a prompt in the terminal, and macOS
grants Accessibility and Screen Recording to the terminal app. So the
panel has no option for it, which could never read On. Sessions with
computer use would have to run in a pseudo-terminal, not with `-p`: a
different host from this one.

A limit not known: the host's `--settings` names `deniedMcpServers`.
Whether that list adds to or replaces a `deniedMcpServers` list in the
reader's own settings is not known (it needs a session to find out);
the owner's settings have none today.

**Remembered per thread.** slk keeps each pinned thread's choice in
the cache's `pinned_thread_session_options` (workspace, channel,
thread, model, effort, permission_mode, where_to_run), a table of its own beside
`agent_thread_marks` so the pins' columns stay untouched. A start reads
only its thread's row; a choice with no session running is kept at
once, one made while it runs once the host says claude took it. A
thread with none starts with `[claude_code]`'s `model`, `effort` and
`permission_mode` and `worktree` (true: a new worktree); a `--model`
or `--effort` in `command` is taken out of its words and is that
option's default unless the key is set, and a `-w` or `--worktree` is
taken out and makes a new worktree the default (its name dropped: slk
names each thread's worktree). A
value slk does not offer, from config.toml or the cache, refuses the
start with a sentence; it is never swapped for another value.
`bypassPermissions` as a default or a kept choice refuses it too (next
section).

Rejected: options as free text checked by a pattern (a pattern lets a
flag through that a fixed set never does); a restart of claude for
each change, as T3 Code does for the permission mode (the control
requests change it in place and keep the conversation); the options as
columns of `agent_thread_marks` (other changes add columns there, and a
table of its own keeps an older binary's writes untouched).

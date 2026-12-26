### The transcript follows a new line by a short glide

While he has the transcript at its end, the page put it at its new end
in one frame each time slk drew a line there. Measured on main at
79ea17c7 (headless Chrome, the captured reply of `stream-coming` drawn
a piece every 50 ms): 11 of the reply's 30 draws make the transcript
taller, by 24 to 68 px, and the transcript moved 9 times in 1.2 s, 24
to 98 px in one frame each; of a turn's tool lines, 7 of 28 draws, 23
to 169 px. Everything he was reading jumped up a line or three, several
times a second. T3 Code's transcript follows the agent smoothly while
it works and at once at every other time; this is that, by this page's
rules.

**The line is drawn at once; only the place the transcript is scrolled
to eases** (`follow` and `glideStep` in `assets/session.js`). A draw
that leaves the end further away starts a glide: from where the
transcript stands to where it rests at the new end, over the page's one
time (`--reveal`, motion.css: 120 ms, read from the root when the glide
starts, so there is no second number), easing out (a cubic), one step a
frame. Each step is a scroll of the page's own (`slk.ownScroll`). A
line that comes while it glides aims it again from where it is, over
`--reveal` from then; a draw that adds no line (words that join one, a
batch for another part of the page) leaves it on its way.

**Where it goes is where a cut would leave it.** At its end the
transcript may rest up to 4 px short (`trimTop` shows the line at the
top edge whole, or not at all). `follow` puts the transcript at its
end, lets `trimTop` rest it, reads the place, and puts it back, all
before a frame is drawn. Aimed at the scroll height instead, a glide of
39 px stood at its rest at 55% of its time, stopped there with speed
left: `trimTop` took it over once it came within the slack.

**Through a glide the transcript counts as at its end**: the button to
the end stays away, a line that comes is seen, and the top edge cuts no
line in any frame (`seeEnd`, `trimTop`, which clips for where the
transcript stands in each frame and scrolls nothing while it glides).

**The transcript's last lines hold their place through a glide.** The
line that says what runs now ("Writing", or the ask it waits on) and
the line of the background work over it are none of the transcript's
text, and a cut leaves them on the px they stood on. A glide alone took
them under the lower edge with every line that came and brought them
back: of 14 pictures 25 ms apart of a reply at a piece every 50 ms,
the line was gone or cut in half in 6, at the spot he looks at while a
reply comes. So `follow` says, on each of them, how far over the
transcript's lower edge it stands where the glide will rest (`hold` in
`assets/session.js`: `--hold` on the line, and the class `sp-holds` on
the transcript), and the styles keep each there (`position: sticky`,
session-tools.css) on the panel's ground, from 3 px over the line to
the lower edge and from side to side. The lines that came are drawn at
once, as before, behind that ground, and come up from behind it. No
step writes anything for it. They are let go where a glide ends: at its
last step, at a cut (`toEnd`), and in the frame a scroll of his ends
it, where they are again where his scroll leaves them, as every line.
The ground is a shadow of the line, which adds nothing to what the
transcript scrolls over; a shadow takes no press, so a press on the
15 px under the line goes to what stands behind, which is moving and
waits by the still rule.

The guard reads a line held in place as what it is on screen, a control
that did not move: the line of the background work, which opens at a
press, takes one through a glide as it does after a cut on main, where
it does not move either (asked at every frame: a wait of 0 ms; without
the hold the glide moved it and it waited 400). The line that says what
runs now is no control. Where the transcript rests may differ from one
line to the next by up to the slack (4 px): the held lines take the new
place in the draw's frame, as at a cut, and wait as after any move.

**What the hold says is written on the lines it holds, not on the
transcript.** As the glide landed, `hold` wrote two custom properties
on the transcript (`--hold-row`, `--hold-work`) and the held lines read
them. A custom property inherits, so Chrome restyles every element
under the one it is written on when its value changes: here the whole
transcript, at the first line of a reply and at every line that rests
on another px than the one before (the slack: 3 px and -1 px by turns
in 6 lines of 24 of a reply with headings and code). Beside a
transcript of 802 KB (13,021 elements; three runs of each, the median
line of a run) such a line's style recalc took 78 to 111 ms and its
longest task 92 to 132 ms, where a line that said nothing new took
0.3 ms and 16 to 19 ms. Written on the line itself (`stand`), the same
lines take 0.4 to 0.5 ms and 22 to 23 ms and restyle 115 to 121
elements, as the others do, where they restyled 42,500. A draw during
a glide that changes a held line puts another element in its place
(`slk.keyed`); when the end the glide goes to stands, `follow` starts
nothing and has `stand` write on the lines as they are now. Not
chosen: the two properties registered as not inherited (`@property`)
and asked for by the held lines (`inherit`). A change of value then
restyles the transcript's own children only, but so does every step of
a glide, since each step clips the transcript's top edge on the
transcript itself (`trimTop`): about 390 elements a frame beside that
transcript, 1,700 a line (one run) where main and this restyle 120.

**A cut at the top edge is a new value of a clip the transcript always
has.** `trimTop` clips the transcript from its top to the foot of the
line its top edge runs through, and through a glide the edge passes
lines and the gaps between blocks, so the clip came (a line to take
off) and went (none) several times a line. A clip that comes to a box,
or goes from it, has Chrome go through every box under it before the
next frame to work out its paint again (its PrePaint); a new value of a
clip that is there does not. By Chrome's own count
(`PaintInvalidator::InvalidatePaint()` in a trace) a line that takes
the clip from none to an inset goes through 5,400 boxes beside a
transcript of 2,213 elements and 31,000 to 62,000 beside one of 13,000,
and a line that changes one inset to another 170 to 260. Beside the
transcript of 802 KB that was 4 to 12 PrePaints of 4.6 to 8.5 ms in 10
lines (three runs), in the frames after a line's draw, a glide's
first. So the transcript's rule keeps a clip there that takes nothing
off (`clip-path: inset(-100vmax)`, session.css), and `trimTop` sets its
inset or gives the clip back to that rule. The same 10 lines then have
no PrePaint over 1 ms (three runs, in turn with the three before), and
a line's painting takes 1.6 to 1.9 ms of the page's thread where it
took 2.0 to 9.5. His wheel is as
it was (12 notches up from the end 34 ms in all where 38, the longest
task 2.7 ms where 2.5, one run). The transcript is a stacking context
at all times for it, where it was one while a line was cut; each of its
blocks is isolated already, so nothing changes order. Not chosen: a
strip of the panel's ground over the transcript's top in the clip's
place. It measured the same (no such PrePaint, one run), but it is a
second element with its own place in the layers, its own colour and its
own answer to a pointer, where the clip is the one that cut the line
before. `tail` reads the transcript's last two children; asked for by
selector, each call went through every element of the transcript
(0.8 ms a line, profiled).

**It is one step, as before**:

- with reduced motion set;
- when the end is more than the view's height away, in the draw or at
  any frame of a glide (what the transcript holds grew by itself): a
  glide never falls behind what comes;
- when the end is no further than the 4 px slack;
- while a turn's work folds, and a turn that ends during a glide ends
  it first (the fold's is the one motion);
- while a scroll of his may be on its way: his wheel or a scroll key of
  his on the transcript within the time its scrolls are his
  (`hisScrollMs`), a press he holds (a drag of the scroll bar is one).
  The guard answers (`slk.hisScrollOn`, page.js). A glide would pull
  against his hand;
- every other way to the end but his own (next): another thread, a
  change of the panel's size, his own message, a fold he opens.

**G and the button to the end go there by the same glide** (`goEnd`).
They cut: G from 200 px above the end moved the transcript 200 px in
one frame, and from its top 1783 px, with nothing to say which way it
had gone. T3 Code scrolls there on a press of its button. Here the
transcript goes from where it stands when the end is no further than
the view's height, and from the view's height short of the end when it
is further: a cut to there in the press's frame, and the glide from
there. So no glide is longer than what the view shows and none takes
more than the page's one time, however long the transcript is; the
browser's own smooth scroll takes longer the further it goes. From the
press itself the transcript counts as at its end, as through any
glide: the button is gone in the press's frame, the last lines stand
where they will rest, and a line that comes is followed. `goEnd` says
so (`seeEnd`) and does not leave it to the event of the scroll it made:
a draw of slk's that came before that event found the transcript not
at its end, followed nothing and left the browser's scroll anchoring
on; when the draw took a line off above the view (a long transcript
loses an old line with every new one) the anchoring moved the
transcript, and the glide's first step read that as a scroll of his and
ended where it stood, 248 px short of the end from 180 px above it and
742 px short from 1500 px, with no button and following nothing (3 of
48 presses with a draw sent beside them had it in that gap). It is one
step where a line's glide is: with reduced motion set, within the slack, while a turn's
work folds, and while a scroll of his may be on its way (G within
half a second of his wheel on the transcript; not of k or j, the
page's own scrolls, which keep nothing of his on its way: G while a
step of k's is on its way ends the step and glides from where the
transcript stands); and G or the button during a line's glide is a cut,
as before, since the transcript counted as at its end already. Not chosen: the glide from a quarter of the view's
height short of the end when the end is far. The last screen is then
most of the first frame, but a press from just over a view away and
one from just under it start from places three quarters of a view
apart.

**k and j go a step by the same glide** (`stepBy`, `strideStep`). Each
moved the transcript 64 px in one frame, while a new line and G glided:
the one move of the panel's that still jumped. T3 Code glides its page
keys over 150 ms and scrolls on while one is held. Here a press goes a
step from where the transcript stands, over the page's one time,
easing out. A press that comes while a step is on its way goes a step
from where that one was going, so the steps add up as the cuts did: as
many k as j leave the transcript where it was. A key he holds keeps it
going. A repeat that comes inside the page's time of the key before it
is a step more, and the transcript goes from where it stands to there
at one speed, in one and a half times what his keyboard's repeats take
(`runMs`: the middle of the last three, 16 ms at least, a tap's time at
most). It settles half a step behind his key, at the speed the keyboard
repeats at, the same px a second as by cuts, and it stops with the last
step: a release the page never got leaves it no further than his last
repeat sent it. Half a step behind is what keeps it even, since a
repeat that comes late by less than half a repeat finds the transcript
still on its way. Built first and taken out: each repeat's step gone in
the time that repeat took to come. With repeats 33.3 ms apart that went
1.81 to 2.05 px a ms (even is 1.92), and with one repeat 10 ms late the
transcript had arrived and stood 8.5 ms, went on at 1.38 and caught up
at 2.90. Now it goes 1.84 to 1.94 from the third repeat on, and through
the late one 1.90, then 1.57, 2.08 and 1.99, never standing. The middle
of three keeps one late repeat, and the early one after it, out of the
speed. Easing each repeat out as a press is would stop and start it at
every repeat. Any other press eases out as a tap: the hold's first
press, its first repeat, which comes after the keyboard's delay (the
second starts from where that step stands, so nothing catches up: 1.2
px a ms, then 1.7, then even), and the repeats of a keyboard slower
than a step. A step starts where the step on its way has the transcript
at that moment by its own clock (`strideAt`), not where the last frame
put it: a key comes between two frames, and from the frame's place
every repeat lost the time since that frame, up to 16 of its 33 ms. A
step no frame has drawn yet has the transcript where it stands, so a j
in the frame of a k leaves it there.
A step that reaches the end is his way to the end
(`goEnd`). While a step is on its way the transcript is not at its end
(`seeEnd`, `trimTop`): he left it with the key, and a line that comes
is not followed, where a distance from the end would still count the
first frames of a k as at it and a line coming then would pull it back.
It is one step, as before, with reduced motion set, while a turn's
work folds, and within half a second of his wheel on the transcript
(`slk.hisScrollOn`): a trackpad's tail is another scroll than the
step's own and ended it short of its 64 px, and G cuts there too.
Another scroll than its own (his wheel, the browser holding
the scroll in range) ends a step where the transcript stands. The step
learns that at its next frame, so `stepBy` counts a step as on its way
only while the transcript stands where the step's last frame left it:
a key that comes after such a scroll and before that frame (a draw that
takes a line off the top while he holds the key) goes a step from where
the transcript stands, where it went to the old step's target, 172 px
back down after a scroll of 300 px up. A panel drawn anew (another
thread's, or this one's hidden and shown again) opens at its end and
ends a step (`toEnd`). The
guard measures once for a step, at its end, as for a line's glide
(`slk.ownGlide`), so a control a step moves takes a press the still
time after the step's last scroll.

**His scroll ends it.** A step that finds the transcript elsewhere than
the last step left it (his wheel, his key) ends the glide. Away from the
end (his wheel up, k), it ends where the transcript stands (k goes its
own step from there), and whether
that is the end is read as after any scroll. Toward the end (his wheel
down, j), it ends at the end, in one step: that is where he sends it
and where it was going. Left where a small scroll down put it, it stood
short of its end, no longer at it, and followed nothing more (a wheel
of 6 px during a glide: 12 to 19 px short, and 42 to 49 after the next
line; j with more than its 64 px left the same). When he has scrolled
away from the end nothing moves, as before.

A step asks for its next frame before it scrolls, so a step that throws
leaves the glide on its way: it was stuck short of its end, counted as
at it.

**What moves with it takes no press until it has stood still**, by the
still rule (the click guard, `internal/gui/assets/page.js`): a control
in the transcript refuses a press from the frame the glide has moved it
from under the pointer's place, and takes one again the still time
(400 ms) after the step that last moved it, which is no later than the
glide's last. After a cut it took one again 400 ms after the cut: the
glide costs up to its own length more, about 120 ms after the last
line. A control outside the transcript (End session, the box) does not
move and never waits.

**The guard measures once for a glide, at its end.** Each step is a
scroll of the page's own (`slk.ownScroll`) made through `slk.ownGlide`,
and the glide's end, however it ends, is told to the guard
(`slk.ownGlideEnd`). A step asks for no measure and marks nothing as
changed, neither its scroll nor the clip it sets on the transcript;
the end asks for the one measure. What the still rule then rests on:

- A press during a glide is judged where the control stands at the
  press: it finds the control elsewhere than its record and measures
  there (`stillLeft`, as for any change not measured yet).
- From its first step to its end the transcript counts as scrolled by a
  script now (`scrolledAt`), so nothing that comes into view in it is
  taken as brought there by his scroll. Without that, his wheel on the
  list beside the panel during a glide, all the guard had heard of,
  made a control the glide brought into view his to press at once
  (probed: a wait of 0 ms, where it is 400).
- The end's measure, in the frame after the last step, stamps what the
  glide moved as moved then; the transcript is stamped as scrolled by a
  script at the last step.
- His wheel elsewhere during a glide is all the guard hears of in that
  frame (probed: the measure after it had his scroll and no change),
  so what it brings into view in the other pane is his, as when
  nothing glides. With a measure at every step each frame of a glide
  was marked as changed. Read from the code; no press there was tried.
- A scroll of the gliding scroller itself asks for nothing while it
  glides (`scrolledBy` returns), a step's or his own on top of one: a
  scroll of his ends the glide in the same frame, and the end's measure
  judges what both moved as moved by the page.
- **A glide is shorter than the still time.** A measure in the middle
  of a glide (a press asks for one) records where a control stands
  then. At the end of a glide longer than 400 ms that record is 400 ms
  old, and the end's measure takes its place for one the control stood
  still at, where a press acts: with `--reveal` at 1200 ms a press
  99 ms after the last step copied a code block the glide had just
  moved. At 120 ms it cannot arise. `static.mjs` holds `--reveal`
  under `clickStill`, and names the glide's one caller: another glide
  is another case to read these rules against. The checks and the
  judges' pictures slow a glide past the still time to read its
  frames; a press sent there is not judged as he is.

Why: a scroll of the page's own asks for a measure, and a glide makes
one each frame. With a measure at every step a reply at a piece every
50 ms cost 2.6 times the script it costs with cuts, nearly all of it
the guard's (the table under Limits; before the marker was left out,
1.6 to 2.4 times on a busy machine). One measure a glide needs the
guard to leave its own paint marker out of the page's changes (above,
`isMarker`): with the marker counted, one measure during a glide
stamped what it found moved, the stamp's marker asked for the next,
and so on through every frame (probed: 25 requests in a glide of
1.2 s, all the marker's).

**The browser does not anchor the transcript's scroll while it is at
its end** (`overflow-anchor: none`, set as a draw begins and as his
scroll comes back to the end; above the end it anchors, from his scroll
on, and what he reads keeps its place as lines above it change, as on
main). Set only as a draw begins, it stayed off after he scrolled up
until slk's next draw: a box above the view that grew by 150 px moved
his line by 150 px, and a window 260 px narrower by 44 px, where main
moved it by none. In the transcript's scroll listener it is set as his
hover is (`slk.hisHover`, which the guard takes for no change of the
page): set plainly there, a change of the page takes what his scroll
brought into view away from him for the still time
(a check since gone, panel-clipped, failed with it set as the
panel saw the scroll). Every other caller of `seeEnd` sets it plainly:
`slk.hisHover` hands every change waiting to the guard as the page's
own, and a draw of slk's reaches `seeEnd` too (a turn that ends with
reduced motion folds its work inside the draw), where what waits is
slk's apply's. No press got through by it, since slk closes his act
before its apply; a row of `session-glide.mjs` takes the stack of each
call and fails on one under `slkApplies`. Chrome's anchoring made up for height the
transcript had lost at its end, which a turn's work does when it folds,
at every turn's end: once a draw had made the transcript shorter, a box
of 10 px put in after its last line moved it 10 px by the browser's own
hand, where before only one put in above the first line in view did,
and each line that came after was followed by the browser in the draw
itself, with no way left to glide. On main this showed nowhere: the
page cut to the same place.

**Two callers that put the transcript at its end leave a glide alone.**
The box's fit runs after every batch of slk's and put the transcript
at its end when it was there: it ended a glide in its first frame. It
now keeps the place while a glide is on its way. The observer of the
transcript's own size still cuts: a change of the panel's size is one
of the cuts above.

Not used, and not tried: the browser's own smooth scroll
(`scroll-behavior`, or `behavior: 'smooth'`). Its time and its curve
are the browser's, not `--reveal`'s, and `motion.mjs` holds that no
script asks for it.

Limits.

- In a tab he does not see, no frame comes: a glide waits there, the
  transcript up to a view's height short of its end, and goes to the
  end in its first frame when he comes back. Not checked in a browser.
- A glide goes to the end as it was when the last line came. What the
  transcript holds growing by itself during one (nothing in a
  transcript does today) is reached in the glide's last step, a cut of
  that growth.
- What a glide costs at 60 Hz is not measured. Headless Chrome drew 12
  to 18 frames a second, on a quiet machine as on a busy one: two steps
  a glide where 60 Hz has seven. There, on a quiet machine (CPU 75 to
  95% idle), in threes, with the marker left out in all three, script
  for one reply of 29 draws, median and range:

  | | cuts | a measure at every step | one measure at the end |
  |---|---|---|---|
  | a piece every 50 ms | 167 ms (143 to 285) | 439 (410 to 483) | 198 (179 to 283) |
  | a piece every 250 ms | 588 (583 to 698) | 594 (559 to 660) | 539 (482 to 756) |
  | a turn's work, a line every 50 ms | 171 (169 to 193) | 265 (242 to 291) | 210 (192 to 310) |

  What is left over a cut, 30 to 40 ms a reply at the fast pace, is the
  panel's own: each step reads the lines at the top edge for the clip
  (`trimTop`, about 2 ms a step, timed), once a frame; the event of a
  step's scroll no longer reads them a second time (`seeEnd`). Both
  the saving and what is left grow with the steps a glide has. These
  were measured before the last lines were held: the hold adds, to a
  draw that starts or aims a glide, two boxes read and up to three
  writes on the transcript, and nothing to a step. Not measured again.
- Each line that comes while it glides starts the ease anew at its
  top speed, so a reply moves in pulses (per 25 ms: 26, 16, 18, 9, 5,
  5, 10, 7, 3, 8, 28, 17, 9, 2 px). Starting the new aim from the
  speed the glide has was worked out, not built: at 60 steps a second,
  by the two curves, a line every 50 ms leaves the transcript 41 px
  short of its end on average where it is 22 now (70 at most where it
  is 47), so what came stays behind the lower edge about twice as
  long. The last lines no longer move with the pulses.
- A line the glide had not yet brought over the lower edge when his
  wheel or key ended it counts as seen, as it does from the draw on
  while the transcript is at its end: the button to the end does not
  show for it. It shows with the next line that comes. On main the
  cut had the line in view before any scroll of his.

Checks: `tools/pagetest/session-glide.mjs` replays the reply of
`stream-coming` under an earlier turn and reads every frame after the
frame's own callbacks: the line whole in the first frame, each frame
within 1 px of the curve (with `--reveal` set to 1200 ms on the root,
which is also the row that the time is `--reveal`'s; and at 120 ms),
no step back, no button to the end and no cut line in any frame, a
line that comes in the middle, a draw that adds none and the box's fit,
the Copy of a code block and End session asked at every frame how long
a press would wait, how many times the guard measured through a glide's
steps (none) and after its end, a Copy the glide brought into view
asked while his wheel turns the list beside the panel, a transcript
that got shorter, each cut above, G
and k and his wheel during a glide, a line after he scrolled away, the
4 px rest, and the last lines: where the line that says what runs now
stands at every frame of one glide and of two, whether its words are
in front, the line of the background work over it with how long a press
on it would wait, that they are let go at the glide's end and in the
frame his wheel ends it, a draw during a glide that puts another word
in the line that says what runs now (the element in its place stands
where the first did: fails with `stand` out of `follow`), and that no
hold outlasts its glide; his
wheel and his j toward the end during a glide; a line he reads above
the end while a box above it grows and while the window narrows; the
guard's two calls asked directly (a step asks for no measure and marks
nothing it wrote on the transcript, what it changes elsewhere is
measured, the end asks for the one measure, and stamps the transcript
as scrolled by a script: each fails with its line taken out); a step
that throws; and a press on the line of the background work during a
glide, which opens it and cuts. What the first line at the end of a
transcript of 200 blocks restyles is counted in
`tools/pagetest/gesture-restyle.mjs` (Chrome's own count of each style
recalc, in a trace: 108 to 122 elements, 4,553 with the hold written on
the transcript, which has 2,213), and `static.mjs` has the rule that no
script writes a custom property on the transcript. The same check
counts the boxes Chrome goes through to work out their paint for four
lines that leave the transcript with a line cut at its top edge and
with none (208 to 257 each; 5,440 to 10,699 with no clip in the
transcript's rule), `static.mjs` has the rule that the transcript's
rule keeps its clip and that `trimTop`'s is the one line that writes
it, and `session-work.mjs` that the transcript has a clip with a line
gone, scrolled up, and back at its end. A row judges by the
page's clock and
the frames the page drew, never by when its own reads came or by a
count of frames in a time: under a landing's load headless Chrome drew
two frames in a 1200 ms glide and answered the check a second late. A
glide's last step is in the first frame drawn once its time is up; an
act of the check's came during a glide when the curve still had px to
go at the page's time the act was done. A row that cannot judge (too
few frames, an act that came late) says nothing and is run again, eight
times at most (the row at 120 ms more: it needs a frame inside that
time), and fails if it never could. G and the button to the end have
rows of their own: G from 200 px above the end and from the
transcript's top, the button once lines came under where he reads (each
step on the curve, no frame further than the view's height from the
end, no button in any frame from the press, the next line followed),
G with reduced motion set and within the time his wheel's scrolls are
his (one step), G while a step of his k is on its way (the step ends, a
glide from where it stood), G from 180 and from
1500 px above the end with a draw of slk's before the event of its
scroll, which takes a line off the transcript's top (the tab hidden, so
that no frame comes between: each fails with `seeEnd` out of `goEnd`,
248 and 742 px short), and a Copy asked on its way. k and j have
theirs, each step read against where the keys the page took send the
transcript: k from the end (on the curve, a step in each frame, no
measure of the guard's between its first scroll and its last) and j
back (his way to the end, the next line followed); a second k, and k, k
and j, while a step is on its way; k and j in one frame above the end
(the transcript stays where it stood; it went the k's step with the
j's taken for nowhere to go); a k he holds (eight repeats the page's
own timers send, one of them 1.2 times as long after the one before as
was usual: the first repeat a tap, each after it a step at one speed,
and from the third on every repeat finds the transcript still on its
way and its step's px a ms are 0.65 to 1.45 of the speed the key
repeats at, 0.84 to 1.04 where the timers are on time; with each step
gone in the time its repeat took to come the late repeat finds the
transcript arrived); a line that
comes during a step, and one that comes after the key and before the
step's first frame, the transcript still standing at its end (the tab
hidden: neither is followed; the second is with a step's first frames
counted as at the end); his wheel during one (it ends); k within the
half second after his wheel (one step: it glided, 21 steps); k, a
scroll of the page's own 300 px up and k in one task (it rests 364 px
up: 128 with a step counted as on its way whatever moved the
transcript); a Copy his wheel brings into view after a step has ended
(a press waits 0 ms: 400 with the guard not told of the step's end);
the panel hidden and shown again after his k and before the frame of
its first step, the tab hidden (it stands at its end: a step up with
`toEnd` leaving the step on its way);
k during a line's glide (the glide ends, the step goes from there); and
k with reduced motion set (one step). The static rules that name
every write of a scroll place and every loop that steps one a frame
name the step's (`static.mjs`, `motion.mjs`). The row of the Copy
that his wheel on the list finds during a glide is asked by the page itself, in the
frame that has his wheel's scroll and before the guard measures it, and
is run again unless his wheel was all the guard had heard of, no measure
had had the Copy in what the transcript shows, the transcript's last
script scroll came on screen more than the still time before, and the
glide was not over: only then is `scrolledAt`'s line for a gliding
scroller all that keeps the Copy from him. Asked by the check a frame
after his wheel's, as it was at first, the row passed with that line
taken out when the first frame after the draw came 135 ms late: a
glide's first step runs before the guard's first measure after the draw,
so the Copy, 70 px under the view's lower edge, was in view at that
measure, a control that moved, which waits whoever scrolled. The reply
now grows from its first frame, which leaves the Copy 118 px under.
`tools/pagetest/motion.mjs` names the functions of the page that scroll
frame by frame.

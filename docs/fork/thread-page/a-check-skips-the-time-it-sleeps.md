## A check skips the time it sleeps

A check skips the time it sleeps (`tools/pagetest/clock/`): about three
quarters of a check's time was sleep, its own or the page's (the 400 ms
still time, a toast's life, a held write), so the page's checks were
slow however fast the machine.

- **What it does.** Time runs as always, in the check and in its page.
  When both only wait for a timer and nothing real is under way, both
  clocks go ahead to the next timer due, and it fires. Every timer on
  the way fires in its order at its own time, so a rule of 400 ms is
  still 400 ms on every clock the page or the check reads. Before a
  jump `clock.mjs` waits for the check's calls to Chrome, for what its
  servers have begun to answer, for the page's fetches and the bodies
  it reads, for the frames the page asked for (a second's worth at
  most), and for Chrome's word that it showed what the page asked to be
  told of. Without the last, a press waited for a paint whose report the
  clock had run past.
- **The page has no seam for it.** `inpage.mjs` goes into each document
  before the page's scripts, as the clipboard's stand-in does, and maps
  the clocks they read: `performance.now`, `Date`, timers, an event's
  `timeStamp`, a frame's time, element timing, and an animation's own
  time. slk serves none of it.
- **Its Chrome draws a frame when asked**, not every 20 to 150 ms
  (`chromeFlags`, each switch with what it turns off). Every change is
  still drawn, in its order and none before it was made:
  `clock-skips.mjs` holds that for 40 lines added in 40 frames. On a
  loaded machine Chrome now and then shows two frames at one time: 1 or
  2 of 320 with its everyday settings, 8 to 26 with these, and none of
  200 changes had its paint left unreported with either.
- **Which checks.** `checks.mjs` names them: so far only `clock-skips`,
  the clock's own. A check comes in when every row of it passes on both
  clocks and, for each timer its rows depend on, that timer cut to a
  middle value (100 to 150 ms) and to one just under the rule (350 for
  the 400 ms still time) fails on this clock every row it fails on the
  real one. Each cut is run three times on each clock, and a row that
  fails in any real run counts: `pointer`'s failed in one real run of
  two. The table of those runs goes with the change that adds the
  check. A timer cut to 0 shows little: it fails however long the steps
  take. A check that measures Chrome's own time, or whose page this
  Chrome cannot draw, is under `realOnly`, with why.
  `PAGE_TEST_CLOCK=real` runs any of them on the real clock but
  `clock-skips`, which has only its own, and `=jump` tries one not
  listed.
- **A check that fails is run again on the real clock**, in a landing
  and with `--failed-again`. One that passes there is said to have
  failed only while skipping its sleep, so a fault of the clock is not
  taken for one of the page's.
- **What it can hide.** A step between two waits takes a few ms here
  where it took 30 to 300, so a row that leaned on slow steps to come
  after a timer comes before it. With the page's 10 s wait for an answer
  cut to 100 ms, `feedback` failed 3 to 6 of its 40 rows on the real
  clock and none on this one; with the 400 ms still time cut to 150,
  `pointer` failed 2 of 40 in one real run of two and none here. A row
  that holds a timed rule therefore states its moment (a press at the
  paint and 350 ms, a sleep before slk's answer), which holds on both
  clocks. The other way round, a row that passed only because something
  was slow fails here: rows of pinned, session-chips and feedback were
  found so, and wait for what they mean.
- **Chrome's own timers stay real.** After the page's event stream
  dropped, Chrome dialed again 262 ms later (its `retry`), before a
  timer of the page's of 1000 ms; on this clock that timer fired first,
  and the stream was not back 3 s later. A check that waits for one of
  Chrome's own timers stays on the real clock. A fault that shows only
  while a real wait goes on (work the page does in a tight loop for
  seconds) has less time to show too; the counts of a check's posts and
  ticks are the same, as every timer still fires.
- **Rejected**: Chrome's own virtual time
  (`Emulation.setVirtualTimePolicy`), which stops `performance.now` and
  the timers and leaves frames, animations and event stamps on the real
  clock, so the still time compares two clocks; and shorter times in
  the page for checks, which would test other rules than the reader has.

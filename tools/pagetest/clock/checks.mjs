// Which clock each check runs on (clock.mjs): the real one, but for those
// that say they skip.

// The clock's own check, which has no other clock to run on: also when
// it runs again after a failure, or is told PAGE_TEST_CLOCK=real.
export const always = new Set(['clock-skips']);

// saysSkips says whether a check skips the time it sleeps: it says so in its
// own file ("// page-test: skips areas=NAME", tools/page-test-tiers.mjs).
// One says it once it passes whole on the real clock, and each page timer
// it depends on, cut to 0, fails a row of it on this one
// (docs/fork/thread-page/a-check-skips-the-time-it-sleeps.md).
// text is the check's file. It reads the line itself, as every check runs
// this: with page-test-tiers.mjs, which names the folder of the checks,
// each would be chosen for a change to any other (tools/page-test-lists.mjs).
export const saysSkips = (text) => /^\/\/ page-test: (.* )?skips( |$)/m.test(text);

// The checks that stay on the real clock, each with why. Most measure
// Chrome's own time: on a clock of the check's making they would measure
// that. clock.mjs refuses to try one.
export const realOnly = new Map([
  ...['still-clock', 'still-clock-busy', 'still-clock-stamp', 'still-clock-over-hold'].map((n) => [n, "the page's stamps and its presses against Chrome's own presentation times"]),
  ['resize', 'how long the frames are while an edge is dragged'],
  ['sidebar-drag', "a finger scrolls its list, and after that a Chrome with the clock's switches (clock.mjs, chromeFlags) stops drawing for good"],
  ['theme-css', 'how soon the page draws its next frame under a theme with 49,900 animation names'],
  ['pointer-cost', "the ms the page's work takes for a move of the pointer"],
]);

// What each page check (tools/pagetest/*.mjs) says of when it runs, in a
// line of its own anywhere in its file, so a new check edits no list (the
// checks from before it was so have it last, as static.mjs names lines of
// theirs by number):
//
//   // page-test: gate areas=composer,thread
//
//   gate    a landing's gate chooses from these (tools/gate.sh). A check
//           says it only if a miss would send or act when the reader did
//           not mean it, lose what he typed or a session, break the page
//           as a whole, or break a rule of CLAUDE.md; and only if it takes
//           under about two minutes and passes on a loaded machine.
//   fast    every round of a builder's work (tools/page-test.sh --fast):
//           a few that guard what must never go wrong.
//   skips   on the clock that skips the time a check sleeps
//           (tools/pagetest/clock/checks.mjs says when it may).
//   alone   on a quiet slot, with no other check of its run beside it.
//   areas=  the areas of the page it guards (tools/page-test-areas.txt),
//           one at least: tools/page-test.sh --area NAME.
//
// Every check runs in the full pass on main (tools/page-test-full-pass.sh).
import fs from 'node:fs';
import path from 'node:path';

const tools = import.meta.dirname;

// checkNames is every check: the .mjs files of the folder, in git or not.
export const checkNames = () => fs.readdirSync(path.join(import.meta.dirname, 'pagetest')).filter((f) => f.endsWith('.mjs') && f !== 'lib.mjs' && f !== 'slots.mjs').map((f) => f.slice(0, -4)).sort();

// tierOf is what a check's line says: { gate, fast, skips, alone, areas, wrong },
// wrong what is not right about it, for static.mjs: a word of it that is
// none of those, or a second such line, which says nothing.
export function tierOf(name) {
  const lines = [...fs.readFileSync(path.join(tools, 'pagetest', `${name}.mjs`), 'utf8').matchAll(/^\/\/ page-test: (.*)$/gm)];
  const words = lines.length ? lines[0][1].trim().split(/\s+/) : [];
  const areas = words.filter((w) => w.startsWith('areas=')).flatMap((w) => w.slice(6).split(',')).filter(Boolean);
  const wrong = [...words.filter((w) => !['gate', 'fast', 'skips', 'alone'].includes(w) && !w.startsWith('areas=')).map((w) => `${w} is no word of its page-test line`), ...(lines.length > 1 ? ['a second page-test line'] : [])];
  return { gate: words.includes('gate'), fast: words.includes('fast'), skips: words.includes('skips'), alone: words.includes('alone'), areas, wrong };
}

// areaNames is the areas there are, as tools/page-test-areas.txt names them.
export const areaNames = () => [...fs.readFileSync(path.join(tools, 'page-test-areas.txt'), 'utf8').matchAll(/^\[([a-z-]+)\]/gm)].map((m) => m[1]);

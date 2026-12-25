// declared() is every behavior test the repo holds, read from the test
// files without running them: { id, area, sentence, todo, file, chrome },
// where todo is the reason of a behavior.todo and chrome says the test's
// file takes a Chrome (page.mjs), so every test in it waits in the
// machine's queue of headless Chromes. The tests are the catalogue:
// the catalogue's own files stay outside the repo, and this is what
// compares the two.
//
//   node behavior/harness/declared.mjs list [area…]
//       every test, tab-separated: its id, "chrome" when its file takes
//       a Chrome and "-" when not, its sentence, and "todo: <why>" for an
//       entry declared but not tested
//   node behavior/harness/declared.mjs files [--slow] [area…]
//       the test files a run takes (runFiles), a line each
//   node behavior/harness/declared.mjs missing <catalogue file>
//       the entries of that file (its "### <area>/<entry-id>" headings)
//       that no test declares, each with the entry's own "Shows at", and
//       the tests of its areas that are no entry of it; exit 1 when
//       there is either
import fs from 'node:fs';
import path from 'node:path';

export const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const TESTS = 'behavior/tests';

// A string literal: quoted one way, with no ${} in it.
const LITERAL = String.raw`(?:'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|` + '`((?:\\\\.|[^`\\\\$])*)`)';
const CALL = new RegExp(String.raw`(?<!\.)\bbehavior(\.todo)?\(\s*${LITERAL}\s*,\s*${LITERAL}\s*,(?:\s*${LITERAL})?`, 'g');
const text = (...quoted) => quoted.find((q) => q !== undefined).replace(/\\(.)/gs, (_, c) => (c === 'n' ? '\n' : c));

const HARNESS_TESTS = 'behavior/harness/test';
const filesUnder = (dir) => fs.readdirSync(path.join(repo, dir), { recursive: true }).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(dir, f)).sort();

export function testFiles(area) {
  const dir = path.join(TESTS, area || '');
  return fs.existsSync(path.join(repo, dir)) ? filesUnder(dir) : [];
}

// A slow file is a test file named <name>.slow.test.mjs: its tests wait
// a minute or more of real time. The mark is read here and nowhere else.
// A run of everything takes the slow files; a run of named areas leaves
// them out unless it is asked for them (tools/behavior-test.sh --slow);
// a mutants run leaves them out (mutants.mjs). No tool adds --slow to a
// landing's gate: whoever writes the gate does (behavior/README.md).
export const slow = (file) => file.endsWith('.slow.test.mjs');

// runFiles is the test files a run takes, and those it left out for
// being slow: of no area, every file of the harness's own tests and of
// every area; of named areas ('harness' is the harness's own tests),
// theirs, the slow ones only with takeSlow. An area with no folder
// throws.
export function runFiles(areas, takeSlow) {
  if (!areas.length) return { files: [...filesUnder(HARNESS_TESTS), ...filesUnder(TESTS)], leftOut: [] };
  const all = areas.flatMap((area) => {
    const dir = area === 'harness' ? HARNESS_TESTS : path.join(TESTS, area);
    if (!fs.existsSync(path.join(repo, dir))) throw new Error(`no area ${dir}`);
    return filesUnder(dir);
  });
  return { files: all.filter((f) => takeSlow || !slow(f)), leftOut: takeSlow ? [] : all.filter(slow) };
}

// declarations answers one file's tests, read from its source. A call of
// another thing's behavior (o.behavior(…)) is none.
export function declarations(source, file) {
  const found = [];
  const chrome = /\bchromeForThisFile\s*\(/.test(source);
  for (const m of source.matchAll(CALL)) {
    const id = text(m[2], m[3], m[4]);
    found.push({ id, area: id.split('/')[0], sentence: text(m[5], m[6], m[7]), todo: m[1] ? (m[8] ?? m[9] ?? m[10] ?? '') && text(m[8], m[9], m[10]) : undefined, file, chrome });
  }
  return found;
}

export function declared(area) {
  return testFiles(area).flatMap((file) => declarations(fs.readFileSync(path.join(repo, file), 'utf8'), file));
}

// entries is the ids of a catalogue file's entries.
export function entries(file) {
  return [...fs.readFileSync(file, 'utf8').matchAll(/^### ([a-z-]+\/[A-Za-z0-9-]+)[ \t]*$/gm)].map((m) => m[1]);
}

// showsAt is, for each entry of a catalogue file, what its "Shows at"
// field says: the interfaces a test of it would look at.
export function showsAt(file) {
  const out = new Map();
  for (const part of fs.readFileSync(file, 'utf8').split(/^(?=### )/m)) {
    const id = /^### ([a-z-]+\/[A-Za-z0-9-]+)[ \t]*$/m.exec(part)?.[1];
    const field = /^- \*\*Shows at:?\*\*:?\s*([\s\S]*?)(?=^- \*\*|^#|(?![\s\S]))/m.exec(part)?.[1];
    if (id && field) out.set(id, field.replace(/\s+/g, ' ').trim());
  }
  return out;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'list') {
    const all = args.length ? args.flatMap((a) => declared(a)) : declared();
    for (const d of all) console.log(`${d.id}\t${d.chrome ? 'chrome' : '-'}\t${d.sentence}${d.todo !== undefined ? `\ttodo: ${d.todo}` : ''}`);
  } else if (command === 'files') {
    const takeSlow = args[0] === '--slow';
    let run;
    try {
      run = runFiles(takeSlow ? args.slice(1) : args, takeSlow);
    } catch (e) {
      console.error(`behavior-test: ${e.message}`);
      process.exit(2);
    }
    if (run.leftOut.length) console.error(`behavior-test: ${run.leftOut.length} slow file${run.leftOut.length > 1 ? 's' : ''} left out, which --slow runs: ${run.leftOut.join(', ')}`);
    for (const f of run.files) console.log(f);
  } else if (command === 'missing' && args.length === 1) {
    const ids = entries(args[0]);
    if (!ids.length) {
      console.error(`behavior-test: ${args[0]} holds no entry (a heading "### <area>/<entry-id>")`);
      process.exit(2);
    }
    const areas = [...new Set(ids.map((id) => id.split('/')[0]))];
    const tests = areas.flatMap((a) => declared(a));
    const have = new Set(tests.map((d) => d.id));
    const missing = ids.filter((id) => !have.has(id));
    const stray = tests.filter((d) => !ids.includes(d.id));
    const shows = showsAt(args[0]);
    for (const id of missing) console.log(`${id}${shows.has(id) ? `\tshows at: ${shows.get(id)}` : ''}`);
    for (const d of stray) console.log(`not an entry of this file: ${d.id} (${d.file})`);
    const todo = tests.filter((d) => d.todo !== undefined && ids.includes(d.id)).length;
    console.error(`behavior-test: ${ids.length - missing.length} of ${ids.length} entries of ${areas.join(', ')} have a test (${todo} of them todo, ${tests.filter((d) => d.chrome && d.todo === undefined && ids.includes(d.id)).length} in a file that takes a Chrome), ${missing.length} have none${stray.length ? `, and ${stray.length} tests are no entry of this file` : ''}`);
    process.exit(missing.length || stray.length ? 1 : 0);
  } else {
    console.error('usage: node behavior/harness/declared.mjs list [area…] | files [--slow] [area…] | missing <catalogue file>');
    process.exit(2);
  }
}

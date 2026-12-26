// Prints a change's three lists of page checks: run, known to fail, and
// not run, so that no check of tools/pagetest is in none of them. The
// checks are what tools/page-test.sh runs: every tools/pagetest/*.mjs in
// the directory but lib.mjs and slots.mjs, in git or not. A check that reaches a file
// the change touches must be in run, and the script fails naming it: a
// check reaches a file when it, or a module it imports (directly or
// through a helper, by import … from or by await import), imports it,
// names its path to read it (as fixture('inbox', 'list.html'),
// path.join(here, 'layers', 'setup.mjs') or its name, for a file outside
// tools/pagetest), or lists the folder it is in (fs.readdirSync, the
// folder read whole). A page asset
// (internal/gui/assets) is reached by every check: the script says so,
// and counts the checks not run as owed to the full pass after the
// commit.
//
//   node tools/page-test-lists.mjs RUN KNOWN [BASE]
//   node tools/page-test-lists.mjs --reaches PATH...
//   node tools/page-test-lists.mjs --unseen READS
//
// RUN has a line per check run on the change's bytes: its name, then its
// tally, passed/failed ("hold-gate 6/0 rt38"). A check whose tally fails,
// or that has none, must be in KNOWN. KNOWN has a line per check known
// to fail: its name, a colon, why. BASE is the commit the change is on
// (HEAD by default): the files it touches are git diff BASE's, working
// tree and untracked files included.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// --reaches PATH... prints, a line each, the checks that reach one of the
// PATHs (repository paths), with no git and no lists: the question asked
// by hand, by static.mjs, and by tools/page-test.sh --changed.
// --unseen READS checks this script against what checks really read:
// READS is a JSON file of each check's name and the repository files its
// run opened (tools/pagetest/reads.mjs), and a line "NAME: PATH" says a
// file it opened that the script does not see it reach, which fails.
const readsFile = process.argv[2] === '--unseen' ? process.argv[3] : null;
const reads = readsFile ? JSON.parse(fs.readFileSync(readsFile, 'utf8')) : null;
const asked = process.argv[2] === '--reaches' ? process.argv.slice(3) : reads ? [...new Set(Object.values(reads).flat())] : null;
const [runFile, knownFile, base = 'HEAD'] = asked === null ? process.argv.slice(2) : [];
if (asked === null ? !runFile || !knownFile : !asked.length && !reads) {
  console.error('usage: node tools/page-test-lists.mjs RUN KNOWN [BASE]\n       node tools/page-test-lists.mjs --reaches PATH...\n       node tools/page-test-lists.mjs --unseen READS');
  process.exit(2);
}
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const git = (...a) => execFileSync('git', ['-C', repo, ...a], { encoding: 'utf8' });
const dir = path.join(repo, 'tools/pagetest');
const checks = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs') && f !== 'lib.mjs' && f !== 'slots.mjs').map((f) => path.basename(f, '.mjs')).sort();
const name = (s) => path.basename(s.trim(), '.mjs');
const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const run = new Map(asked === null ? lines(runFile).map((l) => [name(l.split(/\s+/)[0]), l.split(/\s+/).slice(1).join(' ')]) : []);
const known = new Map(asked === null ? lines(knownFile).map((l) => [name(l.split(':')[0]), l.slice(l.indexOf(':') + 1).trim()]) : []);
let bad = false;
for (const n of [...run.keys(), ...known.keys()]) {
  if (checks.includes(n)) continue;
  console.log(`FAIL not a check: ${n}`);
  bad = true;
}

// The modules each check reaches through its relative imports, static
// (import … from './x.mjs') or dynamic (await import('./x.mjs')),
// or each file of a folder (await import(`./static/${f}`)).
const eachOf = (file) => [...fs.readFileSync(file, 'utf8').matchAll(/\bimport\(`(\.\/[\w/-]+)\/\$\{\w+\}`\)/g)].flatMap((m) => { const d = path.resolve(path.dirname(file), m[1]); return fs.readdirSync(d).map((f) => path.join(d, f)); });
const importsOf = (file) => [...eachOf(file), ...[...fs.readFileSync(file, 'utf8').matchAll(/^import[^'"]*['"](\.{1,2}\/[^'"]+)['"]|\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/gm)].filter((m) => !(m[1] || m[2]).includes('${')).map((m) => path.resolve(path.dirname(file), m[1] || m[2]))];
// An import of no file fails: what imports it is not what the script
// can read.
const reach = (file, seen = new Set()) => {
  for (const m of importsOf(file)) {
    if (seen.has(m)) continue;
    if (!fs.existsSync(m)) {
      console.log(`FAIL ${path.relative(repo, file)} imports ${path.relative(repo, m)}, which is no file`);
      bad = true;
      continue;
    }
    reach(m, seen.add(m));
  }
  return seen;
};

// The folders a module lists (fs.readdirSync), each read whole. A folder
// is placed when the module builds it with path.join or path.resolve from
// strings, its own folder (import.meta) and the consts it defines or
// imports from a relative module (lib.mjs's here and assets); a
// process.env override is read as its default. Any other is in
// placedByHand, by its module and the listing's argument: the folder it
// lists (tree: with every folder below it), or none with the reason it
// is no folder of the repository. One the script cannot place fails it.
const placedByHand = {
  'tools/pagetest/lib.mjs folder': { at: 'internal/gui/assets', tree: true, why: "the parts of a page script kept as a folder" },
  'tools/pagetest/static/92-files-and-assets.mjs assets, { recursive: true }': { at: 'internal/gui/assets', tree: true, why: 'every file of the assets, the parts of a script too' },
  "tools/pagetest/guard-long-transcript.mjs fixture('session')": { at: 'tools/pagetest/fixture/session', tree: true, why: 'it reads the session.html of every folder there' },
  "tools/pagetest/session-lines.mjs fixture('session')": { at: 'tools/pagetest/fixture/session', tree: true, why: 'it reads the session.html of every stream- folder there' },
  'tools/pagetest/static/80-what-a-check-may-do.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/static/82-a-check-waits-by-a-clock.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/static/84-a-timed-press.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/static/86-a-check-and-the-clock.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/static/90-the-still-clocks.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/static/92-files-and-assets.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/static/94-colours.mjs dir, { withFileTypes: true }': { at: 'tools/pagetest', tree: true, why: 'walk(here) lists every folder below tools/pagetest' },
  'tools/pagetest/files.mjs downloads': { why: "the browser's downloads, in the check's own temp folder" },
  'tools/pagetest/chrome-leaves-no-folder.mjs tmp': { why: "the TMPDIR its check's Chrome ran in, a temp folder of its own" },
  'tools/pagetest/chrome-leaves-no-folder.mjs own': { why: 'the TMPDIR of a check it starts and ends, a temp folder of its own' },
  'tools/pagetest/chrome-leaves-no-folder.mjs process.env.TMPDIR': { why: 'the same TMPDIR, listed by the check it starts' },
  'tools/pagetest/slots.mjs path.join(dir, sub)': { why: "the machine's slots for page checks, under the home folder" },
  'tools/pagetest/slots-test.mjs path.join(dir, sub)': { why: "the slots test's own temp folders" },
  'tools/pagetest/slots-test.mjs tools, { recursive: true }': { at: 'tools', tree: true, why: 'every file under tools/, read for the one that asks for a landing\'s place in the queue of slots' },
  "tools/pagetest/picker.mjs fixture('picker')": { at: 'tools/pagetest/fixture/picker', tree: true, why: "the picker's fixture folder" },
  "tools/pagetest/threadstate.mjs fixture('threadstate')": { at: 'tools/pagetest/fixture/threadstate', tree: true, why: "the thread state's fixture folder, one folder of parts per state" },
};
const rel = (f) => path.relative(repo, f);
// args splits a call's arguments at its top-level commas.
const args = (s) => {
  const out = [''];
  let depth = 0;
  for (const c of s) {
    if (c === ',' && depth === 0) out.push('');
    else {
      if (c === '(') depth++;
      if (c === ')') depth--;
      out[out.length - 1] += c;
    }
  }
  return out.map((a) => a.trim());
};
// callArgs is the text inside the parentheses that open at i.
const callArgs = (s, i) => {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '(') depth++;
    if (s[j] === ')' && --depth === 0) return s.slice(i + 1, j);
  }
  return null;
};
// valueOf is expression e of file as a path or a string, or null.
const valueOf = (file, e, consts) => {
  e = e.trim().replace(/^process\.env\.\w+\s*\|\|\s*/, '');
  if (/^(['"])[^'"]*\1$/.test(e)) return e.slice(1, -1);
  if (e === 'import.meta.dirname' || e === 'path.dirname(new URL(import.meta.url).pathname)') return path.dirname(file);
  if (consts.has(e)) return consts.get(e);
  const call = e.match(/^path\.(join|resolve)\(/);
  if (!call || callArgs(e, call[0].length - 1)?.length !== e.length - call[0].length - 1) return null;
  const parts = args(callArgs(e, call[0].length - 1)).map((a) => valueOf(file, a, consts));
  return parts.includes(null) ? null : path[call[1]](...parts);
};
const foldersSeen = new Map();
// consts is a module's consts that hold a path, its own and those it
// imports.
const consts = (file) => {
  if (foldersSeen.has(file)) return foldersSeen.get(file);
  const out = new Map();
  foldersSeen.set(file, out);
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/^import\s*\{([^}]*)\}\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/gm)) {
    if (!fs.existsSync(path.resolve(path.dirname(file), m[2]))) continue;
    const from = consts(path.resolve(path.dirname(file), m[2]));
    for (const [n, as = n] of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/))) if (from.has(n)) out.set(as, from.get(n));
  }
  for (const m of src.matchAll(/^\s*(?:export\s+)?const (\w+) = ([^;\n]+);$/gm)) {
    const v = valueOf(file, m[2], out);
    if (v !== null && path.isAbsolute(v)) out.set(m[1], v);
  }
  return out;
};
const foldersRead = new Map();
const handUsed = new Set();
const foldersOf = (file) => {
  if (foldersRead.has(file)) return foldersRead.get(file);
  const src = fs.readFileSync(file, 'utf8');
  const out = [];
  foldersRead.set(file, out);
  for (const m of src.matchAll(/\bfs\.readdirSync\(/g)) {
    const a = callArgs(src, m.index + m[0].length - 1);
    const at = a === null ? null : valueOf(file, a, consts(file));
    const hand = placedByHand[`${rel(file)} ${a}`];
    if (hand) handUsed.add(`${rel(file)} ${a}`);
    if (at !== null && path.isAbsolute(at)) out.push({ at, tree: false });
    else if (hand?.at) out.push({ at: path.join(repo, hand.at), tree: !!hand.tree });
    else if (!hand) {
      console.log(`FAIL ${rel(file)} lists a folder the script cannot place: fs.readdirSync(${a}); place it or add it to placedByHand`);
      bad = true;
    }
  }
  return out;
};
// lists says whether one of folders holds repository file f.
const lists = (folders, f) => folders.some(({ at, tree }) => (tree ? path.join(repo, f).startsWith(at + path.sep) : path.dirname(path.join(repo, f)) === at));
const touched = asked !== null ? asked : [...new Set([
  ...git('diff', '--name-only', '--no-renames', '-z', base).split('\0'),
  ...git('ls-files', '--others', '--exclude-standard', '-z').split('\0'),
].filter(Boolean))];
const isAsset = (f) => f.startsWith('internal/gui/assets/');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const q = (s) => `['"\`]${esc(s)}['"\`]`;
// names says whether source src names repo file f by its path: the path
// below tools/pagetest (or below its fixture folder) in a string, or its
// folders and name as the first arguments of a call (fixture(), a path
// join, or a check's own wrapper of them, as read('session', st,
// `${n}.html`)): all of them, or its folders alone, read whole or with
// the rest of the path not a plain string (a variable or a template);
// a file outside tools/pagetest by its name in a string.
const names = (src, f) => {
  if (!f.startsWith('tools/pagetest/')) return new RegExp(q(path.basename(f))).test(src);
  const rel = f.slice('tools/pagetest/'.length);
  const segsOf = [rel.split('/'), ...(rel.startsWith('fixture/') ? [rel.split('/').slice(1)] : [])];
  return segsOf.some((segs) => {
    if (new RegExp(`(?:^|['"\`/])${esc(segs.join('/'))}['"\`]`, 'm').test(src)) return true;
    const call = (k) => `[\\w.]+\\((?:\\s*[\\w.]+\\s*,)?\\s*${segs.slice(0, k).map(q).join('\\s*,\\s*')}`;
    for (let k = 1; k <= segs.length; k++) if (new RegExp(`${call(k)}\\s*\\)`).test(src)) return true;
    for (let k = 1; k < segs.length; k++) if (new RegExp(`${call(k)}\\s*,\\s*(?!['"][^'"]*['"]\\s*[,)])`).test(src)) return true;
    return false;
  });
};
// With --unseen, only the checks asked, each against the files it read.
const reaches = new Map((reads ? checks.filter((n) => reads[n]) : checks).map((n) => {
  const file = path.join(dir, `${n}.mjs`);
  const files = [file, ...reach(file)];
  const srcs = files.map((m) => fs.readFileSync(m, 'utf8'));
  const folders = files.flatMap((m) => foldersOf(m));
  const by = (reads ? reads[n] : touched).filter((f) => !isAsset(f) && (files.includes(path.join(repo, f)) || lists(folders, f) || srcs.some((s) => names(s, f))));
  return [n, by];
}));
for (const k of reads ? [] : Object.keys(placedByHand).filter((k) => !handUsed.has(k))) {
  console.log(`FAIL placedByHand names a listing no check makes: ${k}`);
  bad = true;
}
const mustRun = checks.filter((n) => reaches.get(n)?.length);
if (reads) {
  for (const [n, files] of Object.entries(reads)) {
    for (const f of files.filter((f) => !isAsset(f) && !reaches.get(n)?.includes(f))) {
      console.log(`FAIL ${n}: ${f}`);
      bad = true;
    }
  }
  process.exit(bad ? 1 : 0);
}
if (asked !== null) {
  for (const n of asked.some(isAsset) ? checks : mustRun) console.log(n);
  process.exit(bad ? 1 : 0);
}
const assets = touched.filter(isAsset);

const notRun = checks.filter((n) => !run.has(n));
const tally = (t) => t.match(/\b(\d+)\/(\d+)\b/);
const failing = (t) => !tally(t) || +tally(t)[2] > 0;
console.log(`run (${run.size}):`);
for (const [n, t] of run) console.log(`  ${n} ${t}${known.has(n) ? ` (known to fail: ${known.get(n)})` : ''}`);
console.log(`known to fail (${known.size}):`);
for (const [n, why] of known) console.log(`  ${n}: ${why}${run.has(n) ? '' : ' (not run)'}`);
console.log(`not run (${notRun.length}):`);
for (const n of notRun) console.log(`  ${n}`);
if (run.size + notRun.length !== checks.length) {
  console.log(`FAIL ${run.size} run and ${notRun.length} not run are not the ${checks.length} checks`);
  bad = true;
}
const unknown = [...run].filter(([n, t]) => failing(t) && !known.has(n));
if (unknown.length) {
  console.log(`FAIL these failed (or have no passed/failed tally) and are not in known to fail with a reason: ${unknown.map(([n, t]) => `${n} ${t}`).join('; ')}`);
  bad = true;
}
const missed = mustRun.filter((n) => !run.has(n));
if (missed.length) {
  console.log(`FAIL these reach a file the change touches, and did not run: ${missed.map((n) => `${n} (${reaches.get(n).join(', ')})`).join('; ')}`);
  bad = true;
}
if (assets.length) console.log(`${checks.length} checks; all ${checks.length} reach the page assets the change touches (since ${base}: ${assets.join(', ')}); ${mustRun.length} reach another file it touches by import or by path and must run before the commit; ${notRun.length} not run, owed to the full pass after the commit`);
else console.log(`${checks.length} checks; ${mustRun.length} reach a file the change touches by import or by path (since ${base})`);
process.exit(bad ? 1 : 0);

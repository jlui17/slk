// No file of the harness may name what could put the owner's real Slack
// behind a test: the launcher and its helpers, which seed a volume with
// his real tokens; the two shared backend containers and the go wrapper
// that runs inside one; the two signed-in state volumes; and his config
// and data folders on the Mac. A file that needs slk running uses the
// harness's own container (world.mjs) instead. Nor may one name the
// Mac's two commands for its clipboard: no test reads or writes it
// (page.mjs's copied and paste, terminal.mjs's copied).
//
// It also keeps behavior/tests and behavior/mutants to the catalogue's
// areas (a test of the harness itself lives in behavior/harness/test),
// and holds the rules that let many people write tests at once without
// meeting in a file: a test is declared with behavior() under its entry's
// id, once in the repo, in its own area's folder; a file of an area loads
// only the harness, node's assert and files of its own area, so it reads
// no Go and nothing of another area; it waits on what it can observe, not
// on a timer; and a mutant is one file under its area's folder, whose
// lines to find stand once in the file it changes.
//
// This catches a mistake, not an attack: a name written in pieces gets
// past it. The doctor (doctor.mjs) is what checks the running container.
//
//   node behavior/harness/static-check.mjs    exits 1 on any finding
import fs from 'node:fs';
import path from 'node:path';
import { asksForClock, namesTheClock } from './clock.mjs';
import { declarations } from './declared.mjs';
import { change, parseMutant } from './mutant-file.mjs';
import { areaFile, mutantFile, resolved } from './writers-file.mjs';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
// This file is the one place the names are written down.
const SELF = 'behavior/harness/static-check.mjs';

export const FORBIDDEN = [
  'run-docker.sh', 'backend.sh', 'go.sh', 'go-check.sh', 'refresh-sessions.sh', 'gui-refresh.sh', 'sync-host-config.sh', 'host-bridge.py', 'smoke.sh',
  'slk-agent-backend', 'slk-user-backend',
  'slk-agent-state', 'slk-test-state',
  '.config/slk', '.local/share/slk',
  'pbcopy', 'pbpaste',
];
// The DevTools calls that hand Chrome a file of the Mac's by its path, to
// a file input and in a drag: page.mjs's pick alone makes the first,
// with files it wrote itself under the world's folder, and nothing makes
// the second, so no test has Chrome read another.
export const HANDS_CHROME_A_PATH = ['setFileInputFiles', 'dispatchDragEvent'];
const PICKER = 'behavior/harness/page.mjs';
// Any slk binary under bin/ but the harness's own, slk-linux-behavior.
export const OTHER_BINARY = /bin\/slk-linux(?!-behavior)/;
// The areas of the behavior catalogue: the only folders behavior/tests holds.
export const AREAS = [
  'composer', 'config', 'conversation', 'gate', 'groups-and-drag', 'herdr', 'inbox', 'keys-and-commands', 'launch-and-dev-tools', 'list', 'message-acts', 'pinned-sidebar', 'search-and-jump',
  'session-host', 'session-options-and-resume', 'session-panel', 'shared-cache', 'slack-wire', 'snooze-and-settle', 'themes-and-looks', 'thread-status', 'tui-apps', 'tui-reading', 'views', 'way-in', 'wire',
];
// Two names it must find and one it must let by, for the check's own test.
export const BINARY_SAMPLES = { found: ['bin/slk-linux-agent', 'bin/slk-linux'], allowed: ['bin/slk-linux-behavior'] };

function files(dir) {
  return fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

// findings is every forbidden name in the harness's files, as
// "file:line names <name>", and every entry of behavior/tests that is not
// one of the catalogue's areas.
export function findings() {
  const out = [];
  for (const dir of ['behavior/tests', 'behavior/mutants']) {
    if (!fs.existsSync(path.join(repo, dir))) continue;
    for (const e of fs.readdirSync(path.join(repo, dir))) if (!AREAS.includes(e)) out.push(`${dir}/${e} is not an area of the catalogue`);
  }
  const ids = new Map();
  for (const file of files('behavior/tests')) out.push(...testFileFindings(file, fs.readFileSync(path.join(repo, file), 'utf8'), ids));
  if (fs.existsSync(path.join(repo, 'behavior/mutants'))) for (const file of files('behavior/mutants')) if (file.endsWith('.mutant.mjs')) out.push(...mutantFileFindings(file, fs.readFileSync(path.join(repo, file), 'utf8')));
  if (fs.existsSync(path.join(repo, 'behavior/mutants'))) for (const file of files('behavior/mutants')) if (/^behavior\/mutants\/[a-z-]+\/[a-z0-9-]+\.mutant$/.test(file)) out.push(...mutantChangeFindings(file, fs.readFileSync(path.join(repo, file), 'utf8')));
  if (fs.existsSync(path.join(repo, 'behavior/mutants'))) for (const file of files('behavior/mutants')) if (!/^behavior\/mutants\/[a-z-]+\/[a-z0-9-]+\.mutant(\.mjs)?$/.test(file)) out.push(`${file} is not a mutant: one file each, behavior/mutants/<area>/<name>.mutant or <name>.mutant.mjs`);
  for (const file of [...files('behavior'), 'tools/behavior-test.sh']) {
    if (file === SELF) continue;
    const lines = fs.readFileSync(path.join(repo, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const name of FORBIDDEN) if (line.includes(name)) out.push(`${file}:${i + 1} names ${name}`);
      if (OTHER_BINARY.test(line)) out.push(`${file}:${i + 1} names a binary that is not the harness's own`);
      for (const call of HANDS_CHROME_A_PATH) if (file !== PICKER && line.includes(call)) out.push(`${file}:${i + 1} hands Chrome a file by its path (${call}): page.mjs's pick alone does, with files it wrote itself`);
    });
  }
  out.push(...namesTheClock(repo));
  return out;
}

// What a file under behavior/tests may load: node's assert, the four
// files of the harness that are meant for tests, and files of its own
// area. docker.mjs, doctor.mjs and the rest are the harness's own. A
// name of a file holds letters, digits, . _ - and / and ends as code
// does, and is judged by the file it resolves to from the file that
// loads it.
const FOR_TESTS = ['world', 'behavior', 'page', 'terminal'].map((name) => `behavior/harness/${name}.mjs`);
const mayLoad = (file, from) => /^node:assert(\/strict)?$/.test(from) || (/^\.\.?\/[A-Za-z0-9_.\/-]+\.[cm]?js$/.test(from) && (FOR_TESTS.includes(resolved(file, from)) || resolved(file, from).startsWith(`${file.split('/').slice(0, 3).join('/')}/`)));
// What an area's folder holds, by ending, and nothing else: code, which
// is read as JavaScript, and data. node runs other endings too
// (TypeScript), which the check does not read.
const JAVASCRIPT = /\.[cm]?js$/;
const DATA = /\.(json|md|tsv|txt)$/;

// A writer's own JavaScript (a file of an area, a mutant of the fake)
// runs on the Mac as the owner. These are the ways it would reach past
// the harness without loading anything: node's globals that speak to the
// network, and the ones that lead to every other module. A check in the
// same process catches a mistake, not an attack.
const REACHES = ['fetch', 'WebSocket', 'EventSource', 'process', 'globalThis', 'global', 'require', 'Function', 'eval'].map((name) => [new RegExp(`\\b${name}\\b`), name]);
// The catalogue's own words are not code, and an entry may be named for
// one of these ("another-users-process-is-refused"). So no check reads
// the literals that are an entry's id and sentence and a todo's reason,
// nor, in a mutant of the fake, what it breaks and the tests and words
// it kills. Everywhere else in the file, code, string or comment, the
// words are found as before. The catalogue is not in the repo, so an id
// and a sentence are not compared with it.
//
// Which literals those are, what a file loads and what it declares come
// from the file read as JavaScript (writers-file.mjs, where each rule
// is), not from its text.
const blanked = (source, spans) => spans.reduce((text, [from, to]) => text.slice(0, from) + ' '.repeat(to - from) + text.slice(to), source);
const reaches = (file, source) => REACHES.filter(([re]) => re.test(source)).map(([, name]) => `${file} uses ${name}: a writer's file speaks to slk and to the fake Slack through the harness, and to nothing else`);

// mutantFileFindings is what a mutant of the fake (<name>.mutant.mjs)
// breaks of the writers' rules: it is given the fake Slack and loads
// nothing.
export function mutantFileFindings(file, source) {
  const facts = mutantFile(source);
  const out = reaches(file, blanked(source, facts.unread));
  if (facts.error) out.push(`${file} does not read as JavaScript: ${facts.error}`);
  if (facts.loads.length) out.push(`${file} loads a file: a mutant of the fake is given the fake Slack (answer, adjust, http) and loads nothing`);
  return out;
}

// mutantChangeFindings says when a mutant of slk's source (<name>.mutant)
// changes nothing: its lines to find stand once in the file it names.
// A change to slk that rewrites those lines leaves the mutant breaking
// nothing, and no gate runs the mutants, so this is where it shows. read
// answers a file of the checkout by its path.
export function mutantChangeFindings(file, text, read = (name) => fs.readFileSync(path.join(repo, name), 'utf8')) {
  try {
    const m = parseMutant(text);
    change(read(m.file), m.find, m.replace);
  } catch (e) {
    return [`${file} changes nothing: ${e.code === 'ENOENT' ? 'the file it names is not in the checkout' : e.message}`];
  }
  return [];
}

// testFileFindings is what one file under behavior/tests breaks of the
// writers' rules. ids collects every id declared so far, by file. A data
// file holds no load, timer or declaration, and the refused words no
// more than code does.
export function testFileFindings(file, source, ids = new Map()) {
  if (!JAVASCRIPT.test(file)) return DATA.test(file) ? reaches(file, source) : [`${file} is not a file an area holds: its code is .mjs, .js or .cjs, and its data .json, .md, .tsv or .txt`];
  const out = [];
  const area = file.split('/')[2];
  const facts = areaFile(source, file);
  const read = blanked(source, facts.unread);
  for (const from of facts.loads) {
    if (from === null) out.push(`${file} loads a file whose name is not written out`);
    else if (!mayLoad(file, from)) out.push(`${file} loads ${from}: a file of an area loads node:assert, the harness's world.mjs, behavior.mjs, page.mjs and terminal.mjs, and files of its own area`);
  }
  out.push(...reaches(file, read));
  if (facts.error) out.push(`${file} does not read as JavaScript: ${facts.error}`);
  if (facts.own.length) out.push(`${file} holds the name behavior, or the harness's behavior.mjs, where it is not the harness's (${facts.own.join(', ')}): a file of an area takes behavior from the harness's behavior.mjs by import { behavior, … }, under that name, calls it, behavior(…) and behavior.todo(…), and uses the name for nothing else but a property`);
  if (/\bclock\s*\.\s*forward\b/.test(read) && !asksForClock(source)) out.push(`${file} moves a clock (clock.forward) and does not say clock: true: world(t, { clock: true }) is what has the run build a slk with a clock`);
  if (/\bset(Timeout|Interval)\b/.test(read)) out.push(`${file} uses a timer: a test waits on what it can observe (until), or says what must stay so and for how long (stays)`);
  if (!file.endsWith('.test.mjs')) {
    if (facts.calls) out.push(`${file} declares a test and is not named <name>.test.mjs`);
    return out;
  }
  if (file.split('/').length !== 4) out.push(`${file} is a test file in a folder under behavior/tests/${area}: an entry's test lives in its own area's folder`);
  // What the file declares (the parse) against what the listing reads
  // from its text (declared.mjs), id by id: a call whose id or sentence
  // is not written out, and one the listing cannot read (a comment
  // inside the call).
  const found = declarations(source, file);
  const missed = facts.declared.filter((id) => !found.some((d) => d.id === id));
  const unread = facts.calls - facts.declared.length + missed.length;
  if (unread) out.push(`${file} declares ${unread} tests whose id and sentence are not plain string literals, so they cannot be listed${missed.length ? `: ${missed.join(', ')}` : ''}`);
  // The listing reads the text (declared.mjs), where a call in a comment
  // or a string reads as one: a test commented out would stay declared.
  const stray = [...new Set(found.map((d) => d.id).filter((id) => !facts.declared.includes(id)))];
  if (stray.length && !facts.error) out.push(`${file} lists ${stray.join(', ')}, which the file does not declare: a call of behavior in a comment or a string is listed as a test and never runs`);
  if (!found.length && !facts.calls) out.push(`${file} declares no test: a test is behavior('<area>/<entry-id>', '<sentence>', …)`);
  for (const d of found) {
    if (!/^[a-z-]+\/[A-Za-z0-9-]+$/.test(d.id)) out.push(`${file} declares "${d.id}": an id is <area>/<entry-id>`);
    else if (d.area !== area) out.push(`${file} declares ${d.id}, an entry of another area`);
    if (ids.has(d.id)) out.push(`${d.id} is declared twice: in ${ids.get(d.id)} and in ${file}`);
    ids.set(d.id, file);
    if (d.todo !== undefined && !d.todo.trim()) out.push(`${file} declares ${d.id} todo without saying why`);
  }
  return out;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const found = findings();
  for (const f of found) console.error(`behavior-test: ${f}`);
  if (found.length) {
    console.error('behavior-test: a behavior test never uses the launcher, a shared backend, a signed-in volume or the owner\'s folders (start slk through behavior/harness/world.mjs) and never names the Mac\'s clipboard commands (page.copied() and page.paste(text), tui.copied()), and behavior/tests holds only the catalogue\'s areas and tests written by the rules of behavior/README.md, "Writing a test".');
    process.exit(1);
  }
}

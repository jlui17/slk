// No file of the harness may name what could put the owner's real Slack
// behind a test: the launcher and its helpers, which seed a volume with
// his real tokens; the two shared backend containers and the go wrapper
// that runs inside one; the two signed-in state volumes; and his config
// and data folders on the Mac. A file that needs slk running uses the
// harness's own container (world.mjs) instead.
//
// It also keeps behavior/tests and behavior/mutants to the catalogue's
// areas (a test of the harness itself lives in behavior/harness/test),
// and holds the rules that let many people write tests at once without
// meeting in a file: a test is declared with behavior() under its entry's
// id, once in the repo, in its own area's folder; a file of an area loads
// only the harness, node's assert and files of its own area, so it reads
// no Go and nothing of another area; it waits on what it can observe, not
// on a timer; and a mutant is one file under its area's folder.
//
// This catches a mistake, not an attack: a name written in pieces gets
// past it. The doctor (doctor.mjs) is what checks the running container.
//
//   node behavior/harness/static-check.mjs    exits 1 on any finding
import fs from 'node:fs';
import path from 'node:path';
import { declarations } from './declared.mjs';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
// This file is the one place the names are written down.
const SELF = 'behavior/harness/static-check.mjs';

export const FORBIDDEN = [
  'run-docker.sh', 'backend.sh', 'go.sh', 'go-check.sh', 'refresh-sessions.sh', 'gui-refresh.sh', 'sync-host-config.sh', 'host-bridge.py', 'smoke.sh',
  'slk-agent-backend', 'slk-user-backend',
  'slk-agent-state', 'slk-test-state',
  '.config/slk', '.local/share/slk',
];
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
  if (fs.existsSync(path.join(repo, 'behavior/mutants'))) for (const file of files('behavior/mutants')) if (!/^behavior\/mutants\/[a-z-]+\/[a-z0-9-]+\.mutant(\.mjs)?$/.test(file)) out.push(`${file} is not a mutant: one file each, behavior/mutants/<area>/<name>.mutant or <name>.mutant.mjs`);
  for (const file of [...files('behavior'), 'tools/behavior-test.sh']) {
    if (file === SELF) continue;
    const lines = fs.readFileSync(path.join(repo, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const name of FORBIDDEN) if (line.includes(name)) out.push(`${file}:${i + 1} names ${name}`);
      if (OTHER_BINARY.test(line)) out.push(`${file}:${i + 1} names a binary that is not the harness's own`);
    });
  }
  return out;
}

// What a file under behavior/tests may load: node's assert, the four
// files of the harness that are meant for tests, and files beside it.
// docker.mjs, doctor.mjs and the rest are the harness's own.
const LOADS = /^(node:assert(\/strict)?|\.\.\/\.\.\/harness\/(world|behavior|page|terminal)\.mjs|\.\/[A-Za-z0-9_.\/-]+)$/;

// A writer's own JavaScript (a file of an area, a mutant of the fake)
// runs on the Mac as the owner. These are the ways it would reach past
// the harness without loading anything: node's globals that speak to the
// network, and the ones that lead to every other module. A check in the
// same process catches a mistake, not an attack.
const REACHES = ['fetch', 'WebSocket', 'EventSource', 'process', 'globalThis', 'global', 'require', 'Function', 'eval'].map((name) => [new RegExp(`\\b${name}\\b`), name]);
const reaches = (file, source) => REACHES.filter(([re]) => re.test(source)).map(([, name]) => `${file} uses ${name}: a writer's file speaks to slk and to the fake Slack through the harness, and to nothing else`);

// mutantFileFindings is what a mutant of the fake (<name>.mutant.mjs)
// breaks of the writers' rules: it is given the fake Slack and loads
// nothing.
export function mutantFileFindings(file, source) {
  const out = reaches(file, source);
  if (/^\s*import\b|\bimport\s*\(|\bfrom\s*['"]/m.test(source)) out.push(`${file} loads a file: a mutant of the fake is given the fake Slack (answer, adjust, http) and loads nothing`);
  return out;
}

// testFileFindings is what one file under behavior/tests breaks of the
// writers' rules. ids collects every id declared so far, by file.
export function testFileFindings(file, source, ids = new Map()) {
  const out = [];
  const area = file.split('/')[2];
  for (const m of source.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(?\s*['"]([^'"]+)['"]/g)) {
    const what = m[1] || m[2];
    if (!LOADS.test(what) || what.includes('..', 1) && !what.startsWith('../../harness/')) out.push(`${file} loads ${what}: a file of an area loads node:assert, the harness's world.mjs, behavior.mjs, page.mjs and terminal.mjs, and files of its own area`);
  }
  out.push(...reaches(file, source));
  if (/\bimport\s*\(\s*[^'"\s]/.test(source)) out.push(`${file} loads a file whose name is not written out`);
  if (/\bset(Timeout|Interval)\b/.test(source)) out.push(`${file} uses a timer: a test waits on what it can observe (until), or says what must stay so and for how long (stays)`);
  if (!file.endsWith('.test.mjs')) {
    if (/\bbehavior(\.todo)?\(/.test(source)) out.push(`${file} declares a test and is not named <name>.test.mjs`);
    return out;
  }
  const { found, unread } = declarations(source, file);
  if (unread) out.push(`${file} declares ${unread} tests whose id and sentence are not plain string literals, so they cannot be listed`);
  if (!found.length && !unread) out.push(`${file} declares no test: a test is behavior('<area>/<entry-id>', '<sentence>', …)`);
  for (const d of found) {
    if (!/^[a-z-]+\/[a-z0-9-]+$/.test(d.id)) out.push(`${file} declares "${d.id}": an id is <area>/<entry-id>`);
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
    console.error('behavior-test: a behavior test never uses the launcher, a shared backend, a signed-in volume or the owner\'s folders (start slk through behavior/harness/world.mjs), and behavior/tests holds only the catalogue\'s areas and tests written by the rules of behavior/README.md, "Writing a test".');
    process.exit(1);
  }
}

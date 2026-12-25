import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as check from '../static-check.mjs';
import { findings, FORBIDDEN, BINARY_SAMPLES, testFileFindings } from '../static-check.mjs';
import { behavior } from '../behavior.mjs';
import { declarations, entries, showsAt } from '../declared.mjs';

test('no file of the harness names the launcher, a shared backend, a signed-in volume or the owner\'s folders, and behavior/tests holds only areas of the catalogue', () => {
  assert.deepEqual(findings(), []);
});

test('the check finds each name when a file does hold it', () => {
  // The check reads the repo's files, so this plants one and takes it away.
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const notAnArea = path.join(dir, `tests/planted-${process.pid}`);
  const planted = path.join(dir, `planted-${process.pid}.txt`);
  const strays = [`planted-${process.pid}.txt`, `planted-${process.pid}.mutnat`, `Planted_${process.pid}.mutant`, `planted-${process.pid}/nested.mutant.mjs`].map((name) => `mutants/slack-wire/${name}`);
  try {
    fs.writeFileSync(planted, [...FORBIDDEN, ...BINARY_SAMPLES.found, ...BINARY_SAMPLES.allowed].join(os.EOL));
    const found = findings().filter((f) => f.startsWith(`behavior/planted-${process.pid}.txt`));
    // Every name, and each binary that is not the harness's own.
    assert.equal(found.length, FORBIDDEN.length + BINARY_SAMPLES.found.length, found.join('\n'));
    // A folder under behavior/tests that the catalogue does not name.
    fs.mkdirSync(notAnArea);
    assert.ok(findings().includes(`behavior/tests/planted-${process.pid} is not an area of the catalogue`));
    // A file under an area's mutants that is no mutant by its name: the
    // mutants run would pass it by without a word.
    fs.mkdirSync(path.join(dir, path.dirname(strays.at(-1))));
    for (const stray of strays) fs.writeFileSync(path.join(dir, stray), 'breaks: nothing\n');
    for (const stray of strays) assert.ok(findings().includes(`behavior/${stray} is not a mutant: one file each, behavior/mutants/<area>/<name>.mutant or <name>.mutant.mjs`), `${stray} is refused`);
  } finally {
    fs.rmSync(planted, { force: true });
    fs.rmSync(notAnArea, { recursive: true, force: true });
    for (const stray of strays) fs.rmSync(path.join(dir, stray), { force: true });
    fs.rmSync(path.join(dir, path.dirname(strays.at(-1))), { recursive: true, force: true });
  }
});

test('a mutant of slk\'s source whose lines to find do not stand once in the file it names is found: a run of it would break nothing', () => {
  const FILE = 'behavior/mutants/slack-wire/planted.mutant';
  const source = 'package x\n\nfunc a() int {\n\treturn 1\n}\n\nfunc b() int {\n\treturn 1\n}\n';
  const mutant = (find) => `breaks: a answers 2\nkills: slack-wire/a | the answer 1\nfile: internal/x/x.go\n--- find\n${find}\n--- replace\n\treturn 2\n`;
  const found = (text, read = () => source) => check.mutantChangeFindings(FILE, text, read);
  assert.deepEqual(found(mutant('func a() int {\nreturn 1')), [], 'lines that stand once, whatever their indent');
  assert.deepEqual(found(mutant('return 3')), [`${FILE} changes nothing: the lines to find are in the file 0 times, not once`], 'lines a change to slk took away');
  assert.deepEqual(found(mutant('return 1')), [`${FILE} changes nothing: the lines to find are in the file 2 times, not once`], 'lines that came to stand twice');
  assert.deepEqual(found(mutant('return 1'), () => { throw Object.assign(new Error('no such file'), { code: 'ENOENT' }); }), [`${FILE} changes nothing: the file it names is not in the checkout`]);
  assert.deepEqual(found('breaks: nothing\n'), [`${FILE} changes nothing: it needs a "--- find" line and, after it, a "--- replace" line`]);
  // In the repo: one planted beside the real ones, and taken away.
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const planted = `mutants/slack-wire/planted-${process.pid}.mutant`;
  try {
    fs.writeFileSync(path.join(dir, planted), 'breaks: nothing\nkills: slack-wire/a | words\nfile: cmd/slk/main.go\n--- find\nno line of slk reads so\n--- replace\nnor so\n');
    assert.ok(findings().includes(`behavior/${planted} changes nothing: the lines to find are in the file 0 times, not once`));
  } finally {
    fs.rmSync(path.join(dir, planted), { force: true });
  }
});

test('a file that hands Chrome a file by its path is found, but for the page door, whose pick hands it files the door wrote itself', () => {
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const planted = path.join(dir, `planted-${process.pid}.txt`);
  try {
    const [toAnInput, inADrag] = check.HANDS_CHROME_A_PATH;
    fs.writeFileSync(planted, `await chrome.cdp('DOM.${toAnInput}', { files: ['/etc/hosts'] });\nawait chrome.cdp('Input.${inADrag}', { type: 'drop', data: { files: ['/etc/hosts'] } });\n`);
    assert.deepEqual(findings(), [toAnInput, inADrag].map((call, i) => `behavior/planted-${process.pid}.txt:${i + 1} hands Chrome a file by its path (${call}): page.mjs's pick alone does, with files it wrote itself`));
  } finally {
    fs.rmSync(planted, { force: true });
  }
  assert.ok(fs.readFileSync(path.join(dir, 'harness/page.mjs'), 'utf8').includes(check.HANDS_CHROME_A_PATH[0]), 'the page door names the first');
});

// A writer's own JavaScript runs on the Mac, as the owner, with docker.
// The check cannot seal it; it refuses the ways a careless file reaches
// past the harness.
test('a writer\'s file that reaches past the harness is refused: a global that speaks to the network or the process, the harness\'s own docker, and a mutant that loads anything', () => {
  const file = 'behavior/tests/slack-wire/planted.test.mjs';
  const head = "import { behavior } from '../../harness/behavior.mjs';\nimport { world } from '../../harness/world.mjs';\nimport { saidBy } from '../../harness/terminal.mjs';\nimport { chromeForThisFile } from '../../harness/page.mjs';\n";
  const test = (body) => `${head}behavior('slack-wire/planted', 'a sentence', async (t) => {\n  ${body}\n});\n`;
  assert.deepEqual(testFileFindings(file, test('const w = await world(t);')), [], 'the four harness files a test is meant to load, and nothing else, pass');
  const refused = (source, what) => assert.ok(testFileFindings(file, source).some((f) => f.includes(what)), `a finding with "${what}" for:\n${source}\ngot: ${testFileFindings(file, source).join('; ') || 'none'}`);
  refused(test("await fetch('https://example.invalid/');"), 'uses fetch');
  refused(test("new WebSocket('wss://example.invalid/');"), 'uses WebSocket');
  refused(test("process.getBuiltinModule('node:child_process'); process.env.HOME;"), 'uses process');
  refused(test("globalThis['fe' + 'tch']('https://example.invalid/');"), 'uses globalThis');
  refused(test("require('node:child_process');"), 'uses require');
  refused(test('const { env } = process;'), 'uses process');
  refused(test('const f = fetch;'), 'uses fetch');
  refused(test("fetch.call(null, 'https://example.invalid/');"), 'uses fetch');
  refused(test("global['fe' + 'tch']('https://example.invalid/');"), 'uses global');
  refused(test("new EventSource('https://example.invalid/');"), 'uses EventSource');
  refused(test("Function('return process')();"), 'uses Function');
  refused(test("eval('pro' + 'cess');"), 'uses eval');
  refused(`import { inside } from '../../harness/inside.mjs';\n${test('')}`, 'loads ../../harness/inside.mjs');
  refused(`import { docker } from '../../harness/docker.mjs';\n${test("await docker(['ps']);")}`, 'loads ../../harness/docker.mjs');
  refused(`import { doctor } from '../../harness/doctor.mjs';\n${test('')}`, 'loads ../../harness/doctor.mjs');

  const mutant = 'behavior/mutants/slack-wire/planted.mutant.mjs';
  const breaks = "export const breaks = 'Slack keeps every event off the socket';\nexport const kills = { 'slack-wire/planted': 'words' };\nexport default (slack) => slack.adjust('event', () => null);\n";
  assert.deepEqual(check.mutantFileFindings(mutant, breaks), [], 'a mutant that loads nothing passes');
  const refusedMutant = (source, what) => assert.ok(check.mutantFileFindings(mutant, source).some((f) => f.includes(what)), `a finding with "${what}" for:\n${source}`);
  refusedMutant(`import { execFileSync } from 'node:child_process';\nimport fs from 'node:fs';\n${breaks}`, 'loads a file');
  refusedMutant(`${breaks}const cp = await import('node:child_process');\n`, 'loads a file');
  refusedMutant(`${breaks}await fetch('https://example.invalid/');\n`, 'uses fetch');
  refusedMutant(`${breaks}process.kill(1);\n`, 'uses process');
});

// The catalogue's own words are not code: an entry may be named for a
// word the check refuses ("another-users-process-is-refused"). The
// check leaves unread the id and the sentence of a call of the harness's
// behavior, and a todo's reason, and nothing else.
const FILE = 'behavior/tests/slack-wire/planted.test.mjs';
const HEAD = "import assert from 'node:assert/strict';\nimport { behavior, stays } from '../../harness/behavior.mjs';\nimport { world } from '../../harness/world.mjs';\n";
const entry = (id, sentence, body = '') => `${HEAD}behavior('slack-wire/${id}', '${sentence}', async (t) => {\n  ${body}\n});\n`;
const refuses = (source, what, file = FILE, of = testFileFindings) => assert.ok(of(file, source).some((f) => f.includes(what)), `a finding with "${what}" for:\n${source}\ngot: ${of(file, source).join('; ') || 'none'}`);

test('an entry whose id, sentence or todo reason holds a refused word is declared, and the word is still found in code and in any other string', () => {
  assert.deepEqual(testFileFindings(FILE, entry('another-users-process-is-refused', 'a connection from another user\\\'s process is refused (no "fetch", eval or require of the global is made)')), []);
  assert.deepEqual(testFileFindings(FILE, `${HEAD}// A todo, as a writer lays one out.\nbehavior.todo(\n  "slack-wire/card-fetch",\n  \`the card's fetch\`,\n  'needs the process of another user',\n);\n`), []);
  refuses(entry('card-fetch', 'the card is asked for once', "await fetch('https://example.invalid/');"), 'uses fetch');
  refuses(entry('card-fetch', 'the card is asked for once', "const name = 'process';"), 'uses process');
  refuses(entry('card-fetch', 'the card is asked for once', "await w.exec(['sh', '-c', 'eval \"$1\"']);"), 'uses eval');
  refuses(entry('card-fetch', 'the card is asked for once', "const id = 'slack-wire/card-fetch';"), 'uses fetch');
  refuses(`${HEAD}behavior.todo('slack-wire/a', 'a sentence', 'a reason', 'process');\n`, 'uses process');
  refuses(`${HEAD}behavior.todo('slack-wire/a', 'a sentence', 'a reason' + process.pid);\n`, 'uses process');
  // An id that is not an entry of the file's own area is read.
  refuses(`${HEAD}behavior('composer/process', 'a sentence', async () => {});\n`, 'uses process');
  refuses(`${HEAD}behavior('process', 'a sentence', async () => {});\n`, 'uses process');
  refuses(`${HEAD}behavior('slack-wire/a b; process', 'a sentence', async () => {});\n`, 'uses process');
});

test('only a call of the harness\'s own behavior goes unread: a file of an area binds that name in no form', () => {
  const call = "behavior('slack-wire/a', 'process', (name) => name);\n";
  const world = "import { world } from '../../harness/world.mjs';\n";
  // Without the harness's import, and as another thing's behavior.
  refuses(`${world}${call}`, 'uses process');
  refuses(`${HEAD}const o = {};\no.${call}`, 'uses process');
  refuses(`${HEAD}const o = {};\no . ${call}`, 'uses process');
  refuses(`${HEAD}const o = {};\no./* */${call}`, 'uses process');
  refuses(`${HEAD}const o = {};\no.\n// a comment\n${call}`, 'uses process');
  refuses(`${HEAD}const f = (x) => x;\nf(${call.trim().slice(0, -1)});\n`, 'uses process');
  refuses(`${world}import * as harness from '../../harness/behavior.mjs';\nharness.${call}`, 'uses process');
  // In a string, a template or a comment the same words are no call.
  refuses(`${HEAD}const text = "${call.trim()}";\n`, 'uses process');
  refuses(`${HEAD}const text = \`;\n${call}\`;\n`, 'uses process');
  refuses(`${HEAD}/*\n${call}*/\n`, 'uses process');
  // Inside a function of the file, which can print its own source.
  refuses(`${HEAD}function declare() {\n  ${call}}\ndeclare();\n`, 'uses process');
  refuses(`${HEAD}(() => {\n  ${call}})();\n`, 'uses process');
  refuses(`${HEAD}if (true) {\n  ${call}}\n`, 'uses process');
  // Each form that would give the name to something of the file's own.
  const bound = 'where it is not the harness\'s';
  for (const own of [
    'const behavior = (id, sentence, f) => f(sentence);',
    'let behavior;',
    'var behavior;',
    'function behavior(id, sentence, f) { return f(sentence); }',
    'async function behavior(id, sentence, f) { return f(sentence); }',
    'function* behavior(id, sentence, f) { yield f(sentence); }',
    'class behavior {}',
    '((behavior) => { BODY })((id, sentence, f) => f(sentence));',
    '(behavior => { BODY })((id, sentence, f) => f(sentence));',
    '(function (a, behavior) { BODY })(0, (id, sentence, f) => f(sentence));',
    '((a, behavior = (id, sentence, f) => f(sentence)) => { BODY })();',
    '((...behavior) => { BODY })();',
    '{ const { behavior } = { behavior: (id, sentence, f) => f(sentence) }; BODY }',
    '{ const { run: behavior } = { run: (id, sentence, f) => f(sentence) }; BODY }',
    '{ const [behavior] = [(id, sentence, f) => f(sentence)]; BODY }',
    '(({ behavior }) => { BODY })({ behavior: (id, sentence, f) => f(sentence) });',
    'try { throw (id, sentence, f) => f(sentence); } catch (behavior) { BODY }',
    'for (const behavior of [(id, sentence, f) => f(sentence)]) { BODY }',
    'behavior: for (;;) break behavior;',
    'const beh\\u0061vior = (id, sentence, f) => f(sentence);',
    'const beh\\u{61}vior = (id, sentence, f) => f(sentence);',
    '// a comment\u2028const behavior = (id, sentence, f) => f(sentence);',
    '// a comment\rconst behavior = (id, sentence, f) => f(sentence);',
  ]) {
    refuses(`${world}${own.replace('BODY', call.trim())}\n${own.includes('BODY') ? '' : call}`, bound);
  }
  // And each import that is not the harness's behavior under its own name.
  for (const imported of [
    "import { run as behavior } from './own.mjs';",
    "import { behavior } from './own.mjs';",
    "import behavior from './own.mjs';",
    "import * as behavior from './own.mjs';",
    "import { stays as behavior } from '../../harness/behavior.mjs';",
    "import { behavior as declare } from '../../harness/behavior.mjs';",
  ]) {
    refuses(`${world}${imported}\n${call}`, bound);
  }
  // A file of an area that is no test file is held to the same.
  refuses('export const behavior = (id, sentence, f) => f(sentence);\n', bound, 'behavior/tests/slack-wire/own.mjs');
  // The word in a hyphenated name, as in the fake workspace's address, is no name of the file's.
  assert.deepEqual(testFileFindings(FILE, entry('a', 'a sentence', "const link = 'https://kiosk-behavior.slack.com/archives/C0LAUNCH';")), []);
});

// A behavior test is a node test: it is given node's own context, so
// t.skip and t.test work in it as in any other.
behavior('test/a-behavior-test-is-given-nodes-context', 'a behavior test is given node\'s own test context', (t) => {
  assert.equal(t.name, 'test/a-behavior-test-is-given-nodes-context: a behavior test is given node\'s own test context');
  assert.deepEqual([typeof t.skip, typeof t.test, typeof t.after, typeof t.diagnostic], ['function', 'function', 'function', 'function']);
});

test('a mutant of the fake names what it breaks and kills in the catalogue\'s words', () => {
  const mutant = 'behavior/mutants/tui-apps/planted.mutant.mjs';
  const named = "export const breaks = 'Slack refuses the fetch of a card';\nexport const kills = {\n  'tui-apps/card-fetch': 'the process of another user',\n  \"tui-apps/b\": `eval`,\n};\n";
  const breaksIt = "export default (slack) => slack.adjust('event', () => null);\n";
  assert.deepEqual(check.mutantFileFindings(mutant, `${named}${breaksIt}`), []);
  const refusesMutant = (source, what) => refuses(source, what, mutant, check.mutantFileFindings);
  refusesMutant(`${named}export default (slack) => slack.answer('fetch', () => null);\n`, 'uses fetch');
  refusesMutant(`export const breaks = 'x';\nexport const kills = { 'tui-apps/a': 'words', ['pro' + 'cess']: process.pid };\n${breaksIt}`, 'uses process');
  refusesMutant(`export const breaks = 'x' + process.pid;\nexport const kills = { 'tui-apps/a': 'words' };\n${breaksIt}`, 'uses process');
  // A kills that is worked out is read whole, and is the mutant's to write so.
  assert.deepEqual(check.mutantFileFindings(mutant, "export const breaks = 'nothing: a writer looking at slk';\nexport const kills = Object.fromEntries(['a', 'b'].map((id) => [`tui-apps/${id}`, 'never said']));\nexport default () => {};\n"), []);
  refusesMutant(`export const breaks = 'x';\nexport const kills = Object.fromEntries([['tui-apps/a', 'the process of another user']]);\n${breaksIt}`, 'uses process');
  // A key that is no entry's id is read.
  refusesMutant(`export const breaks = 'x';\nexport const kills = { 'process': 'words' };\n${breaksIt}`, 'uses process');
  // Its code may read them: that is the mutant's own business.
  assert.deepEqual(check.mutantFileFindings(mutant, `${named}export default (slack) => slack.answer(Object.keys(kills)[0], () => breaks);\n`), []);
});

// What the check knows of a file it takes from the file read as
// JavaScript, not from its text: a comment between import and a name
// hides nothing, and the catalogue's words are no load and no timer.
test('a load is found in the parsed file, whatever stands between import and the name, and the harness is the file an import resolves to', () => {
  const body = "behavior('slack-wire/a', 'a sentence', async () => {});\n";
  refuses(`${HEAD}const fs = await import/**/('node:fs');\n${body}`, 'loads node:fs');
  refuses(`import fs from/**/'node:fs';\n${HEAD}${body}`, 'loads node:fs');
  refuses(`export * from/**/'node:fs';\n${HEAD}${body}`, 'loads node:fs');
  refuses(`export { readFileSync } from/* */'node:fs';\n${HEAD}${body}`, 'loads node:fs');
  refuses(`${HEAD}const name = './own.mjs';\nconst own = await import/**/(name);\n${body}`, 'whose name is not written out');
  refuses(`${HEAD}import { other } from '../composer/own.mjs';\n${body}`, 'loads ../composer/own.mjs');
  refuses(`${HEAD}import { other } from 'file:///tmp/own.mjs';\n${body}`, 'loads file:///tmp/own.mjs');
  // The catalogue's words are no load and no timer; code is.
  assert.deepEqual(testFileFindings(FILE, entry('alice-replies', 'a reply from "alice" is shown, before any setTimeout or import("x") of the page')), []);
  refuses(entry('a', 'a sentence', 'setTimeout(() => {}, 5);'), 'uses a timer');
  // Two folders down, the text that names the harness from an area's
  // folder names a file of the area's own; the harness is four up.
  // S4. A test file lives in its area's folder itself: behavior.mjs takes
  // the area from the test file's folder, so one further down cannot run.
  const nested = 'behavior/tests/slack-wire/a/b/planted.test.mjs';
  const call = "behavior('slack-wire/a', 'process', async () => {});\n";
  refuses(`import { behavior } from '../../../../harness/behavior.mjs';\n${call}`, 'behavior/tests/slack-wire/a/b/planted.test.mjs is a test file in a folder under behavior/tests/slack-wire: an entry\'s test lives in its own area\'s folder', nested);
  // A helper may: from two folders down, the text that names the harness
  // from an area's folder names a file of the area's own, and the harness
  // is four up.
  const helper = 'behavior/tests/slack-wire/a/b/own.mjs';
  assert.deepEqual(testFileFindings(helper, "import { world } from '../../../../harness/world.mjs';\nimport { other } from '../other.mjs';\nexport const open = (t) => world(t);\n"), []);
  refuses("import { behavior } from '../../harness/behavior.mjs';\nexport const declare = behavior;\n", 'where it is not the harness\'s', helper);
  refuses("import { other } from '../../../composer/own.mjs';\n", 'loads ../../../composer/own.mjs', helper);
  // S3. A name of the area's own holds letters, digits, . _ - and /, as on main.
  refuses(`${HEAD}import { secret } from './%2e%2e/%2e%2e/harness/inside.mjs';\n${body}`, 'loads ./%2e%2e/%2e%2e/harness/inside.mjs');
  refuses(`${HEAD}import { secret } from './..\\\\..\\\\harness\\\\inside.mjs';\n${body}`, 'loads ./..\\..\\harness\\inside.mjs');
  refuses(`import { behavior } from '../../harness/behavior.mjs?again';\n${body}`, 'loads ../../harness/behavior.mjs?again');
  // S1. What is loaded is code by its ending: a data file or TypeScript is not loaded.
  refuses(`${HEAD}import { listing } from './helper.ts';\n${body}`, 'loads ./helper.ts');
  refuses(`${HEAD}import data from './workspace.json' with { type: 'json' };\n${body}`, 'loads ./workspace.json');
  refuses(`${HEAD}const notes = await import('./NOTES.md');\n${body}`, 'loads ./NOTES.md');

  const mutant = 'behavior/mutants/tui-apps/planted.mutant.mjs';
  const kills = "export const kills = { 'tui-apps/a': 'words' };\nexport default (slack) => slack.adjust('event', () => null);\n";
  const refusesMutant = (source, what) => refuses(source, what, mutant, check.mutantFileFindings);
  refusesMutant(`export const breaks = 'x'; import fs from/**/'node:fs';\n${kills}`, 'loads a file');
  refusesMutant(`export const breaks = 'x';\n${kills}const me = await import/**/(import.meta.url);\n`, 'loads a file');
  refusesMutant(`export const breaks = 'x';\n${kills}export * from/**/'node:fs';\n`, 'loads a file');
  assert.deepEqual(check.mutantFileFindings(mutant, `export const breaks = 'a reply from "alice" is lost before the import("x") of the page';\n${kills}`), []);
});

test('a file of an area that is not JavaScript is data: it is not parsed, and holds the refused words no more than code does', () => {
  assert.deepEqual(testFileFindings('behavior/tests/slack-wire/workspace.json', '{"channels": ["general"], "people": 3}\n'), []);
  assert.deepEqual(testFileFindings('behavior/tests/slack-wire/NOTES.md', '# Notes\n\nA reply from "alice" is shown; behavior(\'x\') is how a test is declared, and setTimeout is not used.\n'), []);
  refuses('{"text": "the process ended"}\n', 'uses process', 'behavior/tests/slack-wire/workspace.json');
  // A file node would run is held to every rule, whatever its ending.
  refuses("import fs from 'node:fs';\n", 'loads node:fs', 'behavior/tests/slack-wire/own.js');
  refuses('const fs = require("node:fs");\n', 'uses require', 'behavior/tests/slack-wire/own.cjs');
  // S1. The endings are a closed list: node runs TypeScript too, and the
  // check does not read it, so an area holds none.
  for (const name of ['entries.tsv', 'words.txt']) assert.deepEqual(testFileFindings(`behavior/tests/slack-wire/${name}`, 'a\tb\n'), []);
  const typescript = "import fs from 'node:fs';\nexport const listing: string[] = fs.readdirSync('.');\nexport const later = (f: () => void) => setTimeout(f, 10);\n";
  for (const name of ['helper.ts', 'helper2.mts', 'helper.cts', 'helper.tsx', 'addon.node', 'module.wasm', 'Makefile', 'own.mjs.bak']) {
    refuses(typescript, `behavior/tests/slack-wire/${name} is not a file an area holds: its code is .mjs, .js or .cjs, and its data .json, .md, .tsv or .txt`, `behavior/tests/slack-wire/${name}`);
  }
});

// S2. Two mistakes in one file must not cancel: what the file declares
// and what the listing reads are compared id by id, not count by count.
test('a call whose id is not written out is refused by itself, and a declared id the listing cannot read is named', () => {
  const commented = "// behavior('slack-wire/old-entry', 'the old thing still holds', async (t) => {\n//   assert.ok(false);\n// });\n";
  refuses(`${HEAD}${commented}const id = 'slack-wire/new-entry';\nbehavior(id, 'the new thing', async (t) => {});\n`, 'declares 1 tests whose id and sentence are not plain string literals, so they cannot be listed');
  refuses(`${HEAD}// as in behavior('slack-wire/example', 'an example', fn)\nbehavior(/* the id */ 'slack-wire/a', 'a sentence', async () => {});\n`, 'declares 1 tests whose id and sentence are not plain string literals, so they cannot be listed: slack-wire/a');
  refuses(`${HEAD}${commented}behavior.todo('slack-wire/a', \`a ${'${1}'} sentence\`, 'why');\n`, 'declares 1 tests whose id and sentence are not plain string literals');
});

// The listing reads a file's text (declared.mjs), so the same words in a
// comment are listed as a test: one that was commented out would still
// count as declared, and never run.
test('a call of behavior in a comment or a string, which the listing would count and nothing runs, is refused', () => {
  const one = "behavior('slack-wire/a', 'one', async () => {});\n";
  const two = "behavior('slack-wire/b', 'two', async () => {});\n";
  assert.deepEqual(testFileFindings(FILE, `${HEAD}${one}${two}`), []);
  const listed = 'lists slack-wire/b, which the file does not declare: a call of behavior in a comment or a string is listed as a test and never runs';
  refuses(`${HEAD}${one}// ${two}`, listed);
  refuses(`${HEAD}${one}/*\n${two}*/\n`, listed);
  refuses(`${HEAD}${one}const text = \`\n${two}\`;\n`, listed);
  // S2. With a second mistake in the file the first is still named: a
  // count against a count came out even.
  const commented = "// behavior('slack-wire/old-entry', 'the old thing still holds', async (t) => {\n//   assert.ok(false);\n// });\n";
  refuses(`${HEAD}${commented}const id = 'slack-wire/new-entry';\nbehavior(id, 'the new thing', async (t) => {});\n`, 'lists slack-wire/old-entry, which the file does not declare');
  refuses(`${HEAD}// as in behavior('slack-wire/example', 'an example', fn)\nbehavior(/* the id */ 'slack-wire/a', 'a sentence', async () => {});\n`, 'lists slack-wire/example, which the file does not declare');
  refuses(`${HEAD}// ${one}// ${two}behavior('slack-wire/c', 'three', async () => {});\n`, 'lists slack-wire/a, slack-wire/b, which the file does not declare');
});

test('a call of something else\'s behavior is no declaration, and the harness\'s behavior.mjs is taken by its names alone', () => {
  // A property or a method named behavior is the file's own business.
  assert.deepEqual(testFileFindings(FILE, entry('a', 'a sentence', "const o = { behavior() { return 1; } };\n  o.behavior('x', 'y');\n  o.behavior('x', 'y', 1);")), []);
  assert.deepEqual(testFileFindings('behavior/tests/slack-wire/own.mjs', "export const o = { behavior() { return 1; } };\no.behavior('x', 'y', 1);\n"), []);
  assert.deepEqual(declarations("o.behavior('slack-wire/z', 'words', 1);\n", FILE), []);
  refuses(`${HEAD}behavior('slack-wire/' + 'a', 'a sentence', async () => {});\n`, 'declares 1 tests whose id and sentence are not plain string literals');
  refuses(`${HEAD}behavior('slack-wire/a', 'a sentence', async () => {});\n`, 'declares a test and is not named', 'behavior/tests/slack-wire/own.mjs');
  // A second way to the harness's behavior.mjs would hand the file the
  // function itself, to give it a todo of its own.
  const todo = "behavior.todo('slack-wire/a', 'process', 'why');\n";
  assert.deepEqual(testFileFindings(FILE, `${HEAD}import { until } from '../../harness/behavior.mjs';\n${todo}`), []);
  for (const second of [
    "import * as h from '../../harness/behavior.mjs';\nh.behavior.todo = (...words) => words;",
    "import { 'behavior' as b } from '../../harness/behavior.mjs';\nb.todo = (...words) => words;",
    "import h from '../../harness/behavior.mjs';",
    "const { behavior: b } = await import('../../harness/behavior.mjs');\nb.todo = (...words) => words;",
    "export * from '../../harness/behavior.mjs';",
    "export { until } from '../../harness/behavior.mjs';",
  ]) {
    refuses(`${HEAD}${second}\n${todo}`, 'where it is not the harness\'s');
    refuses(`${HEAD}${second}\n${todo}`, 'uses process');
  }
});

// Keys are case-sensitive, so an entry's id may hold a capital letter:
// O is not o. An area's name is a folder's, and stays in lower case.
test('an id whose entry part holds a capital letter is declared, listed and read from the catalogue; an area\'s name stays in lower case', (t) => {
  const source = entry('O-opens-link-in-new-tab', 'O opens the link in a new tab (no fetch of the page)');
  assert.deepEqual(testFileFindings(FILE, source), []);
  assert.deepEqual(declarations(source, FILE).map((d) => d.id), ['slack-wire/O-opens-link-in-new-tab']);
  assert.deepEqual(check.mutantFileFindings('behavior/mutants/slack-wire/planted.mutant.mjs', "export const breaks = 'O opens nothing';\nexport const kills = { 'slack-wire/O-opens-link-in-new-tab': 'no fetch of the page' };\nexport default (slack) => slack;\n"), []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-catalogue-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const catalogue = path.join(dir, 'catalogue.md');
  fs.writeFileSync(catalogue, '### slack-wire/O-opens-link-in-new-tab\n- **Shows at:** the terminal\n\n### slack-wire/o-opens-link\n- **Shows at:** the page\n\n### Slack-wire/o-opens-link\n');
  assert.deepEqual(entries(catalogue), ['slack-wire/O-opens-link-in-new-tab', 'slack-wire/o-opens-link']);
  assert.deepEqual([...showsAt(catalogue)], [['slack-wire/O-opens-link-in-new-tab', 'the terminal'], ['slack-wire/o-opens-link', 'the page']]);
  refuses(`${HEAD}behavior('Slack-wire/o-opens-link', 'o opens the link', async (t) => {});\n`, 'declares "Slack-wire/o-opens-link": an id is <area>/<entry-id>');
  assert.throws(() => behavior('Test/o-opens-link', 'o opens the link', () => {}), /a behavior's id is <area>\/<entry-id>/);
});

behavior('test/O-is-not-o', 'an entry\'s id may hold a capital letter, as the name of a key does', (t) => {
  assert.equal(t.name, 'test/O-is-not-o: an entry\'s id may hold a capital letter, as the name of a key does');
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as check from '../static-check.mjs';
import { findings, FORBIDDEN, BINARY_SAMPLES, testFileFindings } from '../static-check.mjs';

test('no file of the harness names the launcher, a shared backend, a signed-in volume or the owner\'s folders, and behavior/tests holds only areas of the catalogue', () => {
  assert.deepEqual(findings(), []);
});

test('the check finds each name when a file does hold it', () => {
  // The check reads the repo's files, so this plants one and takes it away.
  const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
  const notAnArea = path.join(dir, `tests/planted-${process.pid}`);
  const planted = path.join(dir, `planted-${process.pid}.txt`);
  try {
    fs.writeFileSync(planted, [...FORBIDDEN, ...BINARY_SAMPLES.found, ...BINARY_SAMPLES.allowed].join(os.EOL));
    const found = findings().filter((f) => f.startsWith(`behavior/planted-${process.pid}.txt`));
    // Every name, and each binary that is not the harness's own.
    assert.equal(found.length, FORBIDDEN.length + BINARY_SAMPLES.found.length, found.join('\n'));
    // A folder under behavior/tests that the catalogue does not name.
    fs.mkdirSync(notAnArea);
    assert.ok(findings().includes(`behavior/tests/planted-${process.pid} is not an area of the catalogue`));
  } finally {
    fs.rmSync(planted, { force: true });
    fs.rmSync(notAnArea, { recursive: true, force: true });
  }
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

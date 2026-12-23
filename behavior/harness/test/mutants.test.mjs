import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import crypto from 'node:crypto';
import { buildContainer, change, loadMutants, parseMutant } from '../mutants.mjs';
import { declarations, repo } from '../declared.mjs';
import { docker, Ledger } from '../docker.mjs';
import { testFileFindings } from '../static-check.mjs';

test('a mutant file names what it breaks, what it kills and one place of slk\'s source', () => {
  const m = parseMutant('breaks: the boot asks twice\nkills: slack-wire/a | got 2\nkills: slack-wire/b | no | pipe lost\nfile: internal/x/y.go\n--- find\n  a := 1\n--- replace\n  a := 2\n');
  assert.deepEqual(m, { breaks: 'the boot asks twice', kills: { 'slack-wire/a': 'got 2', 'slack-wire/b': 'no | pipe lost' }, file: 'internal/x/y.go', find: '  a := 1', replace: '  a := 2\n' });
  assert.throws(() => parseMutant('breaks: x\nfile: tools/a.sh\n--- find\na\n--- replace\nb\n'), /under cmd\/ or internal\//);
  assert.throws(() => parseMutant('breaks: x\nfile: internal/../../etc/passwd\n--- find\na\n--- replace\nb\n'), /under cmd\/ or internal\//);
  assert.throws(() => parseMutant('breaks: x\nfile: internal/a_test.go\n--- find\na\n--- replace\nb\n'), /under cmd\/ or internal\//);
  assert.throws(() => parseMutant('breaks: x\nfile: internal/a.go\n--- replace\nb\n'), /--- find/);
});

test('a change is made at the one place that reads as the lines to find, whatever their indent', () => {
  const source = 'func a() {\n\tif x {\n\t\treturn 1\n\t}\n\treturn 2\n}\n';
  assert.equal(change(source, 'if x {\n  return 1\n}', '\tif !x {\n\t\treturn 1\n\t}'), 'func a() {\n\tif !x {\n\t\treturn 1\n\t}\n\treturn 2\n}\n');
  assert.equal(change(source, '\n\nreturn 2\n', ''), 'func a() {\n\tif x {\n\t\treturn 1\n\t}\n\n}\n');
  assert.throws(() => change(source, 'return 3', 'return 4'), /in the file 0 times/);
  assert.throws(() => change('a\nb\na\n', 'a', 'c'), /in the file 2 times/);
  assert.throws(() => change(source, 'return 2', '  return 2  '), /the same/);
});

test('the tests of a file are listed from its text, and a file that breaks a writer\'s rule is found', () => {
  const file = 'behavior/tests/slack-wire/x.test.mjs';
  const ok = `import assert from 'node:assert/strict';\nimport { behavior } from '../../harness/behavior.mjs';\nimport { helper } from './helper.mjs';\nbehavior('slack-wire/a-b', 'it\\'s so', async (t) => {});\nbehavior.todo(\n  "slack-wire/c",\n  \`later\`,\n  'needs the clock',\n);\n`;
  assert.deepEqual(declarations(ok, file).found.map((d) => [d.id, d.sentence, d.todo]), [['slack-wire/a-b', 'it\'s so', undefined], ['slack-wire/c', 'later', 'needs the clock']]);
  assert.deepEqual(testFileFindings(file, ok), []);
  // A file that takes a Chrome marks every test in it.
  assert.deepEqual(declarations(ok, file).found.map((d) => d.chrome), [false, false]);
  assert.deepEqual(declarations(`import { chromeForThisFile } from '../../harness/page.mjs';\nconst chrome = chromeForThisFile();\n${ok}`, file).found.map((d) => d.chrome), [true, true]);

  const finds = (source, what) => assert.ok(testFileFindings(file, source, new Map([['slack-wire/taken', 'another file']])).some((f) => f.includes(what)), `a finding with "${what}"`);
  finds(`import fs from 'node:fs';\n${ok}`, 'loads node:fs');
  finds(`import test from 'node:test';\n${ok}`, 'loads node:test');
  finds(`import { x } from '../composer/data.mjs';\n${ok}`, 'loads ../composer/data.mjs');
  finds(`import { x } from './../composer/data.mjs';\n${ok}`, 'loads ./../composer/data.mjs');
  finds(`${ok}const go = await import(name);\n`, 'whose name is not written out');
  finds(`${ok}await new Promise((r) => setTimeout(r, 500));\n`, 'uses a timer');
  finds(`${ok}behavior(id, 'a sentence', async () => {});\n`, 'not plain string literals');
  finds(`${ok}behavior('composer/x', 'a sentence', async () => {});\n`, 'an entry of another area');
  finds(`${ok}behavior('slack-wire/taken', 'a sentence', async () => {});\n`, 'declared twice');
  finds(`${ok}behavior.todo('slack-wire/d', 'a sentence', '');\n`, 'todo without saying why');
  finds('export const x = 1;\n', 'declares no test');
});

test('an interrupt while a mutant\'s binary is copied out ends the run with the interrupt\'s status', async (t) => {
  // docker here is a stand-in that makes and builds nothing, knows no
  // name, and at the copy interrupts the run it was started by, as
  // Ctrl+C reaches the run and its docker client together.
  const own = fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR || os.tmpdir(), 'interrupt-test-'));
  t.after(() => fs.rmSync(own, { recursive: true, force: true }));
  fs.mkdirSync(path.join(own, 'bin'));
  fs.mkdirSync(path.join(own, 'run'));
  fs.writeFileSync(
    path.join(own, 'bin/docker'),
    `#!/bin/sh
case "$1" in
  cp) kill -INT "$PPID"; echo "docker: interrupted" >&2; exit 1 ;;
  inspect | network | volume) echo "Error: No such object" >&2; exit 1 ;;
  exec) [ "$2" != -i ] || cat >/dev/null ;;
esac
`,
    { mode: 0o755 },
  );
  const area = 'slack-wire';
  const mutant = (await loadMutants(area)).find((m) => m.source && !m.error);
  const run = spawnSync(process.execPath, [path.join(repo, 'behavior/harness/mutants.mjs'), 'no-image', '1', area, mutant.name], {
    env: { ...process.env, PATH: `${path.join(own, 'bin')}:${process.env.PATH}`, SLK_BEHAVIOR_RUN_DIR: path.join(own, 'run') },
    encoding: 'utf8',
    timeout: 60_000,
  });
  assert.equal(run.status, 130, `the run ended with status ${run.status}, saying:\n${run.stderr}`);
  assert.equal(run.stderr, '');
});

test('a mutants run\'s build container has no network, no capability and no way to gain one, a limit on memory and on processes, and mounts the two go caches alone', async (t) => {
  const dir = process.env.SLK_BEHAVIOR_RUN_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'slk-behavior-build-test-'));
  const run = crypto.randomBytes(4).toString('hex');
  const ledger = new Ledger(path.join(dir, `${run}.ledger`), run);
  const name = `slk-behavior-${run}-build`;
  // The container goes by its ledger first, then a folder made here.
  t.after(() => {
    ledger.removeAll({ settled: true });
    if (!process.env.SLK_BEHAVIOR_RUN_DIR) fs.rmSync(dir, { recursive: true, force: true });
  });
  const goImage = fs.readFileSync(path.join(repo, 'tools/behavior-test.sh'), 'utf8').match(/^go_image=(\S+)$/m)[1];
  ledger.record('container', name);
  await docker(buildContainer(name, run, goImage));
  const [c] = JSON.parse((await docker(['inspect', name])).stdout);
  const h = c.HostConfig;
  assert.deepEqual(
    { network: h.NetworkMode, privileged: h.Privileged, dropped: h.CapDrop, added: h.CapAdd || [], options: h.SecurityOpt, memory: h.Memory, processes: h.PidsLimit, mounts: c.Mounts.map((m) => `${m.Type}:${m.Name}->${m.Destination}`).sort() },
    { network: 'none', privileged: false, dropped: ['ALL'], added: [], options: ['no-new-privileges'], memory: 4 * 2 ** 30, processes: 1024, mounts: ['volume:slk-gobuildcache->/root/.cache/go-build', 'volume:slk-gomodcache->/go/pkg/mod'] },
  );
  // Without a capability it still takes the source and may write the caches.
  const made = await docker(['exec', '-i', name, 'sh', '-c', 'tar -C /src --no-same-owner -xf - && cat /src/go.mod >/dev/null && [ -w /root/.cache/go-build ] && [ -r /go/pkg/mod ] && grep CapEff /proc/self/status'], { input: spawnSync('tar', ['-C', repo, '-cf', '-', 'go.mod'], { env: { ...process.env, COPYFILE_DISABLE: '1' } }).stdout });
  assert.match(made.stdout, /^CapEff:\s+0+\n$/);
});

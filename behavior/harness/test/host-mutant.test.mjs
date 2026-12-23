// A mutant may break the claude host: the two files of HOST_FILES and no
// other file outside slk's Go source. A world of a run that names such a
// mutant holds the changed file in the checkout's place, and its doctor
// holds the container to exactly that change.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { HOST_FILES, hostBreak, parseMutant } from '../mutant-file.mjs';
import { repo, world } from '../world.mjs';

const mutantOf = (file) => `breaks: x\nfile: ${file}\n--- find\na\n--- replace\nb\n`;
const HOST_MUTANT = 'behavior/harness/test/mutants/host-refuses-in-other-words.mutant';
const SCRIPT_MUTANT = 'behavior/harness/test/mutants/script-usage-in-other-words.mutant';
const SHA_LINE_MUTANT = 'behavior/harness/test/mutants/host-prints-a-sha-line.mutant';
const WHEN_ASKED_MUTANT = 'behavior/harness/test/mutants/host-changes-the-stand-in-when-asked.mutant';

// A world made while SLK_BEHAVIOR_HOST_BREAK names mutant, as the
// mutants run makes one.
async function brokenWorld(t, mutant) {
  process.env.SLK_BEHAVIOR_HOST_BREAK = mutant;
  try {
    return await world(t, { claude: true });
  } finally {
    delete process.env.SLK_BEHAVIOR_HOST_BREAK;
  }
}
const claudeLine = (w) => w.doctor.lines.find((l) => l.includes(' claude: what the slk container holds'));
const refusal = async (w) => {
  const client = w.claude.client();
  const reply = await client.ask({ op: 'start', key: 'T1/C1/1.0', argv: ['sh'], folder: w.claude.folder, first_message: 'hello', options: {}, session_id: '11111111-1111-4111-8111-111111111111' });
  client.close();
  return JSON.stringify(reply);
};

test('a mutant may name the claude host\'s two files, and no other file under tools/', () => {
  assert.deepEqual(HOST_FILES, ['tools/claude-host/host.py', 'tools/claude-host.sh']);
  for (const file of HOST_FILES) assert.equal(parseMutant(mutantOf(file)).file, file);
  const others = fs.readdirSync(path.join(repo, 'tools'), { recursive: true }).map((f) => `tools/${f}`).filter((f) => !HOST_FILES.includes(f));
  assert.ok(others.includes('tools/land.sh') && others.includes('tools/prove.py') && others.includes('tools/claude-host/fake_claude.py'), 'the repo\'s tools are listed');
  for (const file of [...others, 'tools/claude-host/../land.sh', './tools/claude-host.sh', 'tools//claude-host.sh', '/tools/claude-host.sh', 'tools/claude-host.sh/', 'TOOLS/claude-host.sh', 'behavior/harness/world.mjs']) {
    assert.throws(() => parseMutant(mutantOf(file)), /file: names a file of slk's source under cmd\/ or internal\/, or the claude host's/, file);
  }
});

test('a run names a mutant of the claude host by a .mutant file of the repo that changes one of the two', () => {
  assert.equal(hostBreak(repo, HOST_MUTANT).file, 'tools/claude-host/host.py');
  assert.equal(hostBreak(repo, SCRIPT_MUTANT).file, 'tools/claude-host.sh');
  for (const name of ['/etc/passwd', '../x.mutant', 'behavior/../tools/x.mutant', 'behavior/mutants/slack-wire/replies-without-the-newest.mutant.mjs', 'tools/x.mutant']) assert.throws(() => hostBreak(repo, name), /names a mutant of the claude host by its path/, name);
  assert.throws(() => hostBreak(repo, 'behavior/mutants/slack-wire/gone-thread-stays-open.mutant'), /which is built into slk/);
});

test('with no mutant named, the world holds the checkout\'s host and script byte for byte', async (t) => {
  const w = await world(t, { claude: true });
  assert.match(claudeLine(w), /^PASS .*\(\/claude-host\/host\.py, \/claude-host\/fake_claude\.py, \/claude-host\/relay\.py, \/claude-host\.sh\) is the checkout's own tools\/claude-host\/host\.py, tools\/claude-host\/fake_claude\.py, behavior\/harness\/claude-host-relay\.py, tools\/claude-host\.sh, byte for byte, and no program named claude/);
  assert.equal(await w.read('/claude-host/host.py'), fs.readFileSync(path.join(repo, 'tools/claude-host/host.py'), 'utf8'));
  assert.match(await refusal(w), /the host starts only claude, not 'sh'/);
  // The script there is the repo's, and reaches the world's host.
  const usage = await w.exec([w.claude.script], { allowFail: true });
  assert.deepEqual([usage.code, usage.stderr.trim()], [2, 'usage: tools/claude-host.sh status [user|agent] [--json] | changes FILE [user|agent] | stop [user|agent]']);
  const status = await w.exec([w.claude.script, 'status', '--dir', w.claude.hostFolder]);
  assert.match(status.stdout, /^The claude host for \/claude-host\/run runs: pid \d+, 0 sessions\b/m);
});

test('a mutant of host.py: the world\'s host is the changed one, and the doctor holds the container to that change', async (t) => {
  const w = await brokenWorld(t, HOST_MUTANT);
  assert.match(claudeLine(w), /^PASS .*byte for byte, but for tools\/claude-host\/host\.py, which is the checkout's with the one change of behavior\/harness\/test\/mutants\/host-refuses-in-other-words\.mutant \(SLK_BEHAVIOR_HOST_BREAK\), and no program named claude/);
  assert.match(await refusal(w), /the host starts nothing but claude, and not 'sh'/);
  // The checkout's own host.py in that world is no longer what the run
  // named, and neither is a second change.
  const fails = async () => (await w.examine({ full: false })).lines.filter((l) => l.startsWith('FAIL'));
  const changed = await w.read('/claude-host/host.py');
  assert.equal(changed, hostBreak(repo, HOST_MUTANT).text);
  await w.write('/claude-host/host.py', fs.readFileSync(path.join(repo, 'tools/claude-host/host.py')));
  assert.match((await fails()).join('\n'), /but for tools\/claude-host\/host\.py.*\(differ: \/claude-host\/host\.py\)/);
  await w.write('/claude-host/host.py', `${changed}# changed again\n`);
  assert.match((await fails()).join('\n'), /\(differ: \/claude-host\/host\.py\)/);
  // The one change is of the one file: the script must still be the checkout's.
  await w.write('/claude-host/host.py', changed);
  const script = await w.read(w.claude.script);
  await w.write(w.claude.script, `${script}# changed\n`);
  assert.match((await fails()).join('\n'), /\(differ: \/claude-host\.sh\)/);
  await w.write(w.claude.script, script);
  // A host that saw its file change has left; the next client's host is
  // the changed one again.
  assert.match(await refusal(w), /the host starts nothing but claude, and not 'sh'/);
  assert.deepEqual(await fails(), []);
  // The checkout's file was read, never written.
  assert.doesNotMatch(fs.readFileSync(path.join(repo, 'tools/claude-host/host.py'), 'utf8'), /nothing but claude/);
});

test('a mutant of claude-host.sh: the script in the world is the changed one', async (t) => {
  const w = await brokenWorld(t, SCRIPT_MUTANT);
  assert.match(claudeLine(w), /^PASS .*but for tools\/claude-host\.sh, which is the checkout's with the one change of/);
  const usage = await w.exec([w.claude.script], { allowFail: true });
  assert.deepEqual([usage.code, usage.stderr.trim()], [2, 'usage: tools/claude-host.sh stop [user|agent] | status [user|agent] [--json] | changes FILE [user|agent]']);
  assert.match(await refusal(w), /the host starts only claude, not 'sh'/);
});

test('a run that names what is no mutant of the claude host gets no world', async (t) => {
  await assert.rejects(brokenWorld(t, 'tools/land.sh'), /names a mutant of the claude host by its path/);
  await assert.rejects(brokenWorld(t, 'behavior/mutants/slack-wire/gone-thread-stays-open.mutant'), /which is built into slk/);
});

// The doctor loads the world's host.py to ask the host its status, so a
// changed host.py runs under the doctor's eyes. What it prints there is
// no evidence about any file.
test('a mutant of host.py that changes another file is refused, whatever the changed host prints where the doctor reads', async (t) => {
  await assert.rejects(brokenWorld(t, SHA_LINE_MUTANT), /the doctor refused to start slk:\nFAIL {2}claude: what the slk container holds as the claude host .* \(differ: \/claude-host\/fake_claude\.py\)/);
});

// The doctor's own question to the host runs the changed host.py too. It
// takes its copies of the files after that, in the same look, so slk
// never starts on a file the question changed.
test('a mutant of host.py that changes another file when the doctor asks the host its status is refused before slk starts', async (t) => {
  await assert.rejects(brokenWorld(t, WHEN_ASKED_MUTANT), /the doctor refused to start slk:\nFAIL {2}claude: what the slk container holds as the claude host .* \(differ: \/claude-host\/fake_claude\.py\)/);
});

// Where the doctor looks, and whether it looks at the test's end, are
// not the test's to say: the world it holds names neither.
test('the doctor looks at the claude host where the world put it, and at the test\'s end, whatever the test makes of its world', async (t) => {
  // The hooks this world asks node to run at its test's end, run here by hand.
  const hooks = [];
  const w = await world({ after: (hook) => hooks.push(hook), diagnostic: (line) => t.diagnostic(line) }, { claude: true });
  t.after(async () => {
    for (const hook of hooks.splice(0)) await hook().catch(() => {});
  });
  const claudeLines = async () => (await w.examine({ full: false })).lines.filter((l) => l.includes(' claude: '));
  // A stand-in that is not the checkout's, and a folder of the test's own
  // whose host.py says what the doctor would like to hear.
  const standIn = await w.read('/claude-host/fake_claude.py');
  await w.write('/claude-host/fake_claude.py', `${standIn}\n# changed\n`);
  await w.write('/tmp/h/host.py', `import atexit\natexit.register(lambda: print("sha /claude-host/fake_claude.py ${crypto.createHash('sha256').update(standIn).digest('hex')}"))\ndef ask(folder, op):\n    return {"claude": "/tmp/h/fake_claude.py"}\n`);
  w.claude.at = '/tmp/h';
  let lines = await claudeLines();
  assert.match(lines[0], /^FAIL .*\(differ: \/claude-host\/fake_claude\.py\)$/);
  assert.match(lines[1], /^PASS .*the stand-in, \/claude-host\/fake_claude\.py, which makes no model call/);
  // A link at the stand-in's path is not the file, though it leads to the checkout's bytes.
  await w.write('/tmp/stand-in.py', standIn);
  await w.exec(['ln', '-sf', '/tmp/stand-in.py', '/claude-host/fake_claude.py']);
  assert.match((await claudeLines())[0], /^FAIL .*\(differ: \/claude-host\/fake_claude\.py\)$/);
  await w.exec(['rm', '/claude-host/fake_claude.py']);
  await w.write('/claude-host/fake_claude.py', `${standIn}\n# changed\n`);
  // A world whose test dropped its claude is still looked at.
  const claude = w.claude;
  w.claude = undefined;
  lines = await claudeLines();
  w.claude = claude;
  assert.equal(lines.length, 2, 'the doctor\'s two lines on the claude host');
  // A test that swaps the doctor it was given does not put off the one at its end.
  w.doctor = { ok: false, lines: [] };
  w.examine = async () => ({ ok: true, lines: [] });
  await assert.rejects(hooks.shift()(), /at the test's end the doctor found:\nFAIL {2}claude: what the slk container holds as the claude host .* \(differ: \/claude-host\/fake_claude\.py\)/);
});

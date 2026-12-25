import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { configFile, ended, guiCannotStart, held, lockFile, signIn } from './slk.mjs';

// The owner's file before a workspace is added.
const OWNERS = '# Mine.\n[herdr]\nopen_command = "launch-slk"\n';

// Slack's answer to auth.test for a sign-in to another workspace: the
// fake's own, with that workspace's name, id and address. Two workspaces
// named Acme give one short name, acme.
const acme = (standard, n) => ({ ...standard, team: 'Acme', team_id: `T0ACME${n}`, url: 'https://acme.slack.com/' });

behavior('config/two-add-workspace-runs-get-two-blocks', 'two slk --add-workspace runs that reach config.toml at the same moment, for workspaces whose names give the same short name, leave one block for each under names that differ ([workspaces.acme] and [workspaces.acme-2]), each with its own team_id; what the file held before is kept and the file loads', async (t) => {
  const w = await world(t);
  await w.write(configFile(w), OWNERS);
  // Slack answers the two sign-ins together, once both have asked.
  let asked = 0;
  let answer;
  const both = new Promise((resolve) => (answer = resolve));
  await w.slack.adjust('auth.test', async (standard) => {
    const n = ++asked;
    if (n === 2) answer();
    await both;
    return acme(standard, n);
  });

  // Another program holds the lock until both runs have kept their token,
  // which each does right before it goes for the file, and a moment more:
  // both runs wait for the lock at once.
  const tokens = `${w.paths.data}/tokens`;
  await w.exec(['sh', '-c', 'exec 9>"$1"; flock 9; while [ ! -e "$2/T0ACME1.json" ] || [ ! -e "$2/T0ACME2.json" ]; do sleep 0.01; done; sleep 0.08', 'sh', lockFile(w), tokens], { detach: true });
  await held(w);

  const runs = [await signIn(w), await signIn(w)];
  for (const run of runs) {
    const screen = await ended(run, 'the end of an --add-workspace run');
    assert.ok(screen.includes('Added Acme') && !screen.includes('Note:'), `each run says "Added Acme" and no more, got:\n${screen}`);
  }

  const text = await w.read(configFile(w));
  assert.ok(text.startsWith(OWNERS), `what the file held before is kept, got:\n${text}`);
  const blocks = [...text.slice(OWNERS.length).matchAll(/^\[workspaces\.([^\]]+)\]\nteam_id = "([^"]+)"$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(blocks.map(([name]) => name), ['acme', 'acme-2'], `one block for each workspace, under names that differ, got:\n${text}`);
  assert.deepEqual(blocks.map(([, team]) => team).sort(), ['T0ACME1', 'T0ACME2'], 'each block has its own team_id');
  assert.equal(text.match(/^\[/gm).length, 3, `no other block was added, got:\n${text}`);
  const gui = await guiCannotStart(w, 7740);
  assert.match(gui.stderr, /could not start at [^ :]+:7740:/, `the file loads, got: ${gui.stderr}`);
});

behavior('config/add-workspace-writes-nothing-while-the-lock-is-held', 'while another program holds the lock on config.toml.lock, slk --add-workspace does not write config.toml: it keeps the new token and prints "Added <name>" and "Note: could not write config.toml: another slk is saving its settings", with no word of deleting the lock file"', async (t) => {
  const w = await world(t);
  await w.write(configFile(w), OWNERS);
  await w.slack.adjust('auth.test', (standard) => acme(standard, 1));
  await w.exec(['flock', lockFile(w), 'sleep', '600'], { detach: true });
  await held(w);

  const run = await signIn(w);
  const screen = await ended(run, 'the end of the --add-workspace run');
  assert.equal(await w.read(configFile(w)), OWNERS, 'config.toml is not written while another program holds the lock');
  assert.ok(screen.includes('Added Acme'), `the run says "Added Acme", got:\n${screen}`);
  assert.ok(screen.includes('Note: could not write config.toml: another slk is saving its settings'), `the run says why the file was not written, got:\n${screen}`);
  assert.ok(!screen.includes('.lock') && !/delete/i.test(screen), `the run does not name the lock file or say to delete it, got:\n${screen}`);
  assert.match(await w.read(`${w.paths.data}/tokens/T0ACME1.json`), /"team_id": "T0ACME1"/, 'the new token is kept');
});

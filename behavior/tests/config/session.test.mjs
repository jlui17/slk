import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { reader } from './byhand.mjs';

const UNSET = 'Set [claude_code] in config.toml to follow threads';

behavior('config/try-environment-command-with-another-word-starts-nothing', 'with a claude host, no [claude_code] in config.toml and a good folder and first message in the environment, a SLK_CLAUDE_CODE_COMMAND that holds a word slk refuses in [claude_code] command (--add-dir, --dangerously-skip-permissions, another program) does not stop the start; the pinned thread\'s follow control reads "Set [claude_code] in config.toml to follow threads", the page\'s start-session is refused with that sentence, and the claude host hears no start', async (t) => {
  const w = await world(t, { claude: true });
  const thread = w.workspace.history('general').find((m) => m.text.includes('Who is on site to sign for the delivery?'));
  const target = { team: w.workspace.team.id, channel: w.workspace.channel('general').id, thread: thread.ts };
  const host = w.claude.client();

  // Each command holds one refused word and no other: another program
  // alone, a flag after a flag slk takes and its value, a flag right
  // after claude.
  for (const command of ['sh', 'claude --model opus --add-dir /', 'claude --dangerously-skip-permissions']) {
    const app = await w.gui({ env: { SLK_CLAUDE_CODE_COMMAND: command } });
    const page = await reader(w, app);
    // The thread pinned, and open in its own view.
    assert.equal((await page.act({ type: 'pin-thread', ...target, open: true })).state, 'done', 'the thread is pinned and opened');
    await until(async () => (await page.part('thread-state')).includes(`title="${UNSET}"`), `the pinned thread's follow control reading "${UNSET}", with the command ${command}`);
    assert.deepEqual(await page.act({ type: 'start-session', ...target, shown: '' }), { state: 'refused', reason: `${UNSET}.` }, `with the command ${command}, start-session is refused with the sentence`);
    await app.stop();
  }

  const welcome = await host.ask({ op: 'hello', since: {} });
  assert.deepEqual(welcome.sessions, [], 'the claude host runs no session');
  assert.deepEqual(host.events.filter((e) => e.started), [], 'the claude host heard no start');
  host.close();
});

behavior.todo('config/in-flight-settings-override-sits-above-the-file', 'a row changed in the Settings view for claude_code.model, claude_code.effort, appearance.timestamp_format or sidebar.sort_dms_by_recency is the value slk uses, whatever config.toml says, until the row is Reset; Settings never writes config.toml, and permission_mode, chrome and folder have no row there', 'in flight: the Settings view is on the settings branch and not in the slk these tests run, so there is no row to change');

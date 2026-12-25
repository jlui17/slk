// keys-and-commands, beside a terminal: slk runs in a terminal with its
// page open beside it, and the page's commands are sent by hand. What
// they do is held against what the terminal shows.
import assert from 'node:assert/strict';
import { behavior, until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';
import { BUSY, focusThread, herdrFor, inTerminal, mode, openThread } from './byhand.mjs';

// The terminal's screen without its status bar, where slk's toasts show.
const aboveTheBar = (screen) => {
  const lines = screen.split('\n');
  const bar = lines.findLastIndex((line) => line.trim());
  return lines.slice(0, bar).join('\n');
};

behavior('keys-and-commands/every-slk-command-has-a-decision', 'every command the command-line part names has a decision: posted as a command-line, version and delmarks are done, a command the page runs itself is refused with "The page runs :<name> itself; slk was asked nothing.", a command of the terminal\'s windows or look is refused with its sentence, and any other name is listed as refused and is refused with "The page cannot run :<name>."; whichever it is, nothing opens or changes in the terminal above its status bar, and it stays in NORMAL mode', async (t) => {
  const { tui, r } = await inTerminal(t);
  const WINDOWS = 'slk\'s windows split and close in the terminal; the page shows its own columns.';
  const DECIDED = {
    version: 'run', delmarks: 'run',
    sp: WINDOWS, vsp: WINDOWS, q: WINDOWS, only: WINDOWS, on: WINDOWS,
    compact: 'Compact changes the terminal\'s look; the page keeps its own.',
    ...Object.fromEntries(['ws', 'activity', 'drafts', 'help', 'huddle', 'reload', 'agent', 'retitle', 'suppress', 'suppressed', 'marks', 'pins', 'bookmarks'].map((name) => [name, 'route'])),
  };
  const part = await until(async () => {
    const html = await r.part('command-line');
    return html.includes('data-name=') && html;
  }, 'the command-line part with slk\'s commands');
  const names = [...part.matchAll(/<i data-name="([^"]*)" data-kind="([^"]*)"><\/i>/g)].map(([, name, kind]) => ({ name, kind }));
  // The commands that would open a dialog or move a window in the terminal are among them.
  for (const name of ['sp', 'q', 'only', 'compact', 'help', 'ws', 'suppress']) assert.ok(names.some((n) => n.name === name), `the part names slk's command ${name}`);

  const posts = async (line, what) => {
    const before = await tui.screen();
    const o = await r.settled(await r.act({ type: 'command-line', line }), `the outcome of ${what}`);
    const now = await tui.screen();
    assert.equal(aboveTheBar(now), aboveTheBar(before), `${what} changes nothing in the terminal above its status bar`);
    assert.equal(mode(now), 'NORMAL', `${what} leaves the terminal in NORMAL mode`);
    return o;
  };
  for (const { name, kind } of names) {
    const decision = DECIDED[name];
    const what = `the line "${name}"`;
    if (decision === 'run') {
      assert.equal(kind, 'run', `the part says slk runs :${name}`);
      assert.equal((await posts(name, what)).state, 'done', `${what} is done`);
      continue;
    }
    // A name nobody decided is refused, and listed so.
    const why = decision === 'route' ? `The page runs :${name} itself; slk was asked nothing.` : decision || `The page cannot run :${name}.`;
    assert.equal(kind, decision === 'route' ? 'route' : 'refuse', `the part says what :${name} does from the page`);
    const o = await posts(name, what);
    if (o.state !== 'refused') throw new Error(`${what} was not refused: its outcome is ${o.state} "${o.reason}"`);
    assert.equal(o.reason, why, `${what} is refused with its sentence`);
  }
  // With what the terminal's prompt would take after the name.
  for (const [line, why] of [['sp launch', WINDOWS], ['q!', 'Unknown command: q!.'], ['compact on', DECIDED.compact], ['help keys', 'The page runs :help itself; slk was asked nothing.']]) {
    const o = await posts(line, `the line "${line}"`);
    assert.deepEqual([o.state, o.reason], ['refused', why], `the line "${line}" is refused`);
  }
});

behavior('keys-and-commands/commands-run-while-the-terminal-writes', 'while the terminal is writing "half a reply" in its thread box, the page\'s huddle, agent, save-thread and reload commands and its star are each done, and retitle is not refused for a busy terminal; after each the terminal is still writing in the thread box with the text it had, and what is typed next joins it: the terminal then sends the whole reply', async (t) => {
  // A bot has spoken in the kiosk's thread, so :agent has a thread to mark.
  const data = kiosk();
  data.users.push({ id: 'U0HELPER', name: 'helper', real_name: 'Helper', slack: { is_bot: true, is_app_user: true, profile: { bot_id: 'B0HELPER', api_app_id: 'A0HELPER' } } });
  data.channels[0].messages.find((m) => m.replies).replies.push({ from: 'helper', text: 'Noted: delivery on Thursday.' });
  const s = await inTerminal(t, { workspace: data }, (w) => herdrFor(w));
  const { w, tui, r, general } = s;
  await s.extra.until(() => s.extra.sent('events.subscribe').length, 'slk\'s subscription to herdr\'s events');
  const parent = await openThread(s);
  const here = { channel: general.id, thread: parent.ts };
  await focusThread(tui);
  await tui.keys('i');
  await tui.type('half a reply');
  const writing = (screen) => mode(screen) === 'INSERT' && screen.includes('half a reply') && /┃# general › Thread/.test(screen);
  await tui.until(writing, 'half a reply in the terminal\'s thread box');

  const busy = Object.values(BUSY);
  for (const [fields, wants] of [
    [{ type: 'command', name: 'huddle', ...here }, 'done'],
    [{ type: 'command', name: 'agent', ...here, marked: false }, 'done'],
    [{ type: 'star', channel: general.id, starred: true }, 'done'],
    [{ type: 'command', name: 'save-thread', ...here }, 'done'],
    [{ type: 'command', name: 'retitle', ...here }, ''],
    [{ type: 'command', name: 'reload' }, 'done'],
  ]) {
    const what = fields.name || fields.type;
    const o = await r.settled(await r.act(fields), `the outcome of ${what}`);
    assert.ok(!busy.includes(o.reason), `${what} is not refused for a busy terminal: ${o.reason}`);
    if (wants) assert.equal(o.state, wants, `${what} is ${wants} while the terminal writes: ${o.state} "${o.reason}"`);
    const screen = await tui.screen();
    assert.ok(writing(screen), `after ${what} the terminal is still writing in its thread box, with its text:\n${screen}`);
  }

  // What is typed next joins the text, and the terminal sends it whole.
  await tui.until((screen) => screen.includes('● Connected'), 'the terminal connected again after its reload');
  await tui.type(' to the end');
  await tui.until((screen) => screen.includes('half a reply to the end'), 'the rest of the reply in the terminal\'s thread box');
  await tui.keys('Enter');
  const sent = await w.slack.until(() => w.slack.sent('chat.postMessage').at(-1), 'the terminal\'s reply reaching Slack');
  assert.deepEqual([sent.fields.channel, sent.fields.thread_ts, sent.fields.text], [general.id, parent.ts, 'half a reply to the end'], 'Slack gets the whole reply, in the thread');
});

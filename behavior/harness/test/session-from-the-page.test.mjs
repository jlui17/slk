// A world with a claude host comes up with a session a reader can start
// from the page by its key: the pinned thread's own view offers Follow
// with Claude Code, s shows the panel, s on a Start that has been still
// starts the session, and what runs is the repo's stand-in.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

test('in a world with a claude host, s on a pinned thread starts a session of the stand-in, and the page shows what it says', async (t) => {
  const w = await world(t, { claude: true });
  const app = await w.gui();
  const page = await chrome.open(w, app);
  const labels = async () => (await page.buttons()).map((b) => b.label);
  // A key or a click acts only on what has been still for a moment (the
  // page refuses a press on what just changed), so each is pressed again
  // until what it must bring is there. None is pressed once that is so:
  // f and s would undo what they did.
  // A refusal shows for a moment only, so every line the page showed
  // while a press was waited on is kept for the failure's message.
  const act = async (press, came, what, wait = 3000, within = 30_000) => {
    const end = Date.now() + within;
    const first = new Set((await page.text()).split('\n'));
    const passing = new Set();
    while (!(await came())) {
      if (Date.now() > end) throw new Error(`the page never showed ${what}. It shows:\n${(await page.text()).replace(/\n{2,}/g, '\n').slice(0, 3000)}\nWhat it showed in passing:\n${[...passing].join('\n')}\nThe fake Slack was asked: ${w.slack.summary()}\nThe claude host's log:\n${await w.claude.log()}\nslk gui said:\n${await app.log()}`);
      await press();
      for (const until = Date.now() + wait; Date.now() < until && !(await came()); ) {
        for (const line of (await page.text()).split('\n')) if (line.trim() && !first.has(line)) passing.add(line);
        await new Promise((r) => setTimeout(r, 50));
      }
    }
  };

  // Open the thread, pin it, and open it from the pinned list: the
  // session's control is the pinned thread's own.
  await page.until((s) => /^#general$/m.test(s), '#general');
  await act(() => page.press('2 replies'), async () => (await page.text()).includes('I will bring the mounting kit.'), 'the thread');
  await act(() => page.key('f'), async () => (await labels()).includes('Unpin'), 'the thread pinned');
  await act(() => page.press('Who is on site to sign for the delivery?'), async () => (await labels()).includes('Follow with Claude Code'), 'the pinned thread\'s own view, with Follow with Claude Code');

  // s shows the panel; s again, on a Start that has been still, starts.
  // The first s has up to 75 s: slk draws the panel of a thread that was
  // pinned while it was open only when its clock's minute next changes,
  // and until then s does nothing there (seen in 2 of 4 runs, reported
  // 2026-12-22).
  await act(() => page.key('s'), async () => (await labels()).includes('Start\ns'), 'the panel with its Start', 3000, 75_000);
  const client = w.claude.client();
  const welcome = await client.ask({ op: 'hello', since: {} });
  assert.deepEqual(welcome.sessions, [], 'the host runs no session before the key');
  await act(() => page.key('s'), async () => client.events.some((e) => e.started) || !(await page.text()).includes('No session yet'), 'a session started', 8000);

  // In the host: the session's folder is the world's, its prompt is the
  // thread's link in Slack, and the stand-in ends its turn.
  await client.until(() => client.events.some((e) => e.line?.type === 'result'), 'the stand-in\'s turn ending');
  assert.equal(client.events.find((e) => e.started).started.folder, w.claude.folder);
  assert.match(client.events.find((e) => e.prompt).prompt.text, new RegExp(`^https://kiosk-behavior\\.slack\\.com/archives/${w.workspace.channel('general').id}/p\\d+`));
  assert.equal(client.events.find((e) => e.line?.subtype === 'init').line.model, 'fake-model');
  client.close();
  assert.equal(w.slack.sent('chat.getPermalink').length, 1, 'slk asked Slack for the thread\'s link once');

  // In the page: the panel shows what the stand-in said.
  const text = await page.until((s) => s.includes('Done. You asked:'), 'the stand-in\'s answer in the panel');
  assert.match(text, /Reading the thread first\./);
});

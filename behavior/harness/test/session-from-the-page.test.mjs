// A world with a claude host comes up with a session a reader can start
// from the page: the pinned thread's own view offers Claude Code, s shows
// the panel, which starts nothing, a press on a Follow this thread that
// has been still starts the session, and what runs is the repo's stand-in.
// His own words in the panel's box and Enter start one too, with exactly
// those words and no call to Slack.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeForThisFile } from '../page.mjs';
import { world } from '../world.mjs';

const chrome = chromeForThisFile();

// pinnedThread is a world with a claude host, its page on a pinned
// thread's own view, where the session's control is.
async function pinnedThread(t) {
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
  await act(() => page.press('Who is on site to sign for the delivery?'), async () => (await labels()).includes('Claude Code'), 'the pinned thread\'s own view, with its Claude Code button');
  return { w, page, act };
}

test('in a world with a claude host, s on a pinned thread shows the panel, its Follow this thread starts a session of the stand-in, and the page shows what it says', async (t) => {
  const { w, page, act } = await pinnedThread(t);

  // s shows the panel and starts nothing; a press on Follow this thread,
  // once it has been still, starts. The button is found by its words (its
  // label is its title, which says what a follow sends).
  const follow = async () => (await page.buttons()).find((b) => b.text === 'Follow this thread')?.label;
  await act(() => page.key('s'), async () => Boolean(await follow()), 'the panel with Follow this thread');
  const client = w.claude.client();
  const welcome = await client.ask({ op: 'hello', since: {} });
  assert.deepEqual(welcome.sessions, [], 'the host runs no session before the key');
  // The button goes when the session starts, so a press that finds it
  // gone is a press that was not needed.
  const pressFollow = async () => {
    const label = await follow();
    if (label) await page.press(label).catch(() => {});
  };
  await act(pressFollow, async () => client.events.some((e) => e.started) || !(await follow()), 'a session started', 8000);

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

test('in a world with a claude host, s on a pinned thread, then his words and Enter, start a session of the stand-in with exactly those words', async (t) => {
  const { w, page, act } = await pinnedThread(t);
  const words = 'Say which files changed today';
  // s shows the panel with the cursor in its box, so what is typed next
  // is his message. The panel has come when its Follow this thread has.
  const shown = async () => (await page.buttons()).some((b) => b.text === 'Follow this thread');
  await act(() => page.key('s'), shown, 'the panel');
  const client = w.claude.client();
  const welcome = await client.ask({ op: 'hello', since: {} });
  assert.deepEqual(welcome.sessions, [], 'the host runs no session before his message');
  await page.type(words);
  // Enter starts nothing until the row of options has come and held
  // still, and keeps his words in the box then: it is pressed until the
  // host starts a session. An Enter in the box he emptied starts none.
  await act(() => page.key('Enter'), async () => client.events.some((e) => e.started), 'a session started', 8000);

  // In the host: one session, in the world's folder, whose prompt is his
  // words and nothing else; slk asked Slack for no link.
  await client.until(() => client.events.some((e) => e.line?.type === 'result'), 'the stand-in\'s turn ending');
  assert.equal(client.events.filter((e) => e.started).length, 1, 'one session started');
  assert.equal(client.events.find((e) => e.started).started.folder, w.claude.folder);
  assert.equal(client.events.find((e) => e.prompt).prompt.text, words);
  client.close();
  assert.equal(w.slack.sent('chat.getPermalink').length, 0, 'slk asked Slack for no link');

  // In the page: his words stand in the panel, and the stand-in's answer to them.
  await page.until((s) => s.includes(`Done. You asked: ${words}`), 'the stand-in\'s answer to his words in the panel');
});

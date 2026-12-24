import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, DEBUG, held, logSays, of, statusBar, withLog } from './terminal.mjs';

// worlds makes n worlds before any slk starts in one: while a world is
// made the test answers nothing for seconds at a time, and an answer it
// is timing would come late.
const worlds = (t, n) => Promise.all(Array.from({ length: n }, () => world(t)));

// unanswered starts slk in a world whose Slack takes one boot call and
// never answers it, waits until slk has given the call up, and hands the
// world and the terminal to then.
async function unanswered(w, method, then) {
  const call = held();
  let askedAt;
  // Kept back where Slack's answer is ready: to the fake a request cut
  // off before that is one it had no answer to.
  await w.slack.adjust(method, async (answer) => {
    askedAt ??= Date.now();
    await call.back;
    return answer;
  });
  try {
    const tui = await w.terminal({ env: DEBUG });
    await w.slack.until(() => askedAt, `${method}, asked`);
    await w.slack.until(() => of(w.slack.requests, method).length, `${method} given up by slk within 15 s of asking it`, 17_000);
    const waited = Date.now() - askedAt;
    assert.ok(waited >= 14_000, `${method} is not given up before its 15 s, got ${waited} ms`);
    await then(w, tui);
  } finally {
    call.letGo();
  }
}

behavior('slack-wire/boot-call-gives-up-after-15s', 'a boot call Slack takes and never answers is given up after 15 seconds: for auth.test and client.userBoot the log says the workspace failed to connect, and without client.counts the boot goes on to the channel', async (t) => {
  const [first, second, third] = await worlds(t, 3);
  await Promise.all([
    unanswered(first, 'auth.test', (w) => logSays(w, /workspace Kiosk failed to connect: /, '"workspace Kiosk failed to connect: …" for auth.test')),
    unanswered(second, 'client.userBoot', (w) => logSays(w, /workspace Kiosk failed to connect: .*timed out after 15s/, '"workspace Kiosk failed to connect: …" with "timed out after 15s" for client.userBoot')),
    unanswered(third, 'client.counts', async (w, tui) => {
      const screen = await connected(tui);
      assert.match(screen, /# general/, 'the boot goes on without the unread counts: the list is there');
      assert.ok(screen.includes(w.workspace.history('general')[0].text), 'and the channel\'s messages');
    }),
  ]);
});

behavior('slack-wire/boot-conversations-walk-bounded-per-page', 'each page of users.conversations has its own 15 seconds: a walk of three pages that takes 18 seconds ends with every conversation, and after a page Slack never answers the list is the one client.userBoot gave and the log says so', async (t) => {
  const page = (all, name, next) => ({ ...all, channels: all.channels.filter((c) => c.name === name), response_metadata: { next_cursor: next } });
  const [walked, cut] = await worlds(t, 2);

  const slow = (async () => {
    const w = walked;
    // client.userBoot names #general alone: #launch comes with the walk's last page.
    await w.slack.adjust('client.userBoot', (boot) => ({ ...boot, channels: boot.channels.filter((c) => c.name !== 'launch') }));
    const pages = { '': ['general', 'page-2'], 'page-2': ['', 'page-3'], 'page-3': ['launch', ''] };
    // 6 s is also how long the fake Slack lets a connection idle before it
    // closes it, so about one start in ten the second page is written on
    // a connection as it closes. slk asks that page again.
    await w.slack.adjust('users.conversations', async (all, fields) => {
      await w.slack.late(6000);
      return page(all, ...pages[fields.cursor || '']);
    });
    const tui = await w.terminal({ env: DEBUG });
    const screen = await withLog(w, /users\.conversations/, tui.until((s) => /# launch/.test(s) && statusBar(s).includes('● Connected'), '#launch in the list, which the walk\'s third page named 18 s into it', 35_000));
    assert.match(screen, /# general/, 'and #general, of its first page');
    assert.deepEqual(of(w.slack.requests, 'users.conversations').map((r) => r.fields.cursor || ''), ['', 'page-2', 'page-3'], 'the three pages, each asked once');
  })();

  const hung = (async () => {
    const w = cut;
    const second = held();
    let askedAt;
    await w.slack.adjust('users.conversations', async (all, fields) => {
      if (!fields.cursor) return page(all, 'general', 'page-2');
      askedAt ??= Date.now();
      await second.back;
      return page(all, 'launch', '');
    });
    try {
      const tui = await w.terminal({ env: DEBUG });
      await w.slack.until(() => askedAt, 'the walk\'s second page, asked');
      await w.slack.until(() => of(w.slack.requests, 'users.conversations').length === 2, 'the unanswered page given up by slk within 15 s of asking it', 17_000);
      // The first page named #general alone, client.userBoot both.
      await tui.until((s) => /# launch/.test(s) && /# general/.test(s), 'the list as client.userBoot gave it, #launch with #general');
      await logSays(w, /users\.conversations failed .*falling back to the conversations client\.userBoot returned/, '"users.conversations failed" and that it fell back');
    } finally {
      second.letGo();
    }
  })();

  await Promise.all([slow, hung]);
});

// An action resolves its message when it acts (page.js slk.runAction,
// target.js): a key line hint drawn while a message was on screen, and a
// control inside a message that has the keyboard, act on nothing once the
// message is lost. The walk takes every kind of message the stub shows
// (one of each set of hints the key table gives it), every hint the key
// line drew for it, and every control in it that can take the keyboard,
// and loses the message each way: a wheel scroll, a script scroll, a
// pinch zoom and a cover. No hand list: the hints come from the key line.
import { setup, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('hints');
const { js, page } = h;
const housekeeping = ['look', 'draft', 'jump-list', 'complete-list', 'forward-list', 'people-list', 'emoji-list', 'shortcut-list', 'message-more', 'marks-list', 'presence-open', 'inbox-fetch'];
const watch = () => js(`(() => {
  window.sent = [];
  window.opened = 0;
  if (window.watching) return;
  window.watching = true;
  if (slk.posted) slk.posted((a) => sent.push(a));
  else { const post = slk.post.bind(slk); slk.post = (a) => (sent.push(a), post(a)); }
  window.open = () => { opened++; return null; };
})()`);
await watch();
const acted = () => js(`({ sent: sent.filter((p) => !${JSON.stringify(housekeeping)}.includes(p.type)).map((p) => p.type + ' ' + (p.message || '')), opened, layers: slk.layers.filter((l) => l.open()).map((l) => l.name), q: slk.ask.current()?.kind || null })`);
const quiet = (a) => !a.sent.length && !a.opened && !a.layers.length && !a.q;

async function wheel(sel, dy) {
  const [x, y] = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY: dy });
}
// away is the way the stream has more room to scroll: -1 up, 1 down.
const away = () => js("(() => { const s = document.getElementById('chan-stream'); return s.scrollTop > s.scrollHeight - s.clientHeight - s.scrollTop ? -1 : 1; })()");
const losses = {
  'a wheel scroll': async () => { await wheel('#chan-stream', (await away()) * 2500); },
  'a script scroll': async () => js(`(() => { const s = document.getElementById('chan-stream'); s.scrollTop += ${await away()} * s.clientHeight * 2; })()`),
  'a pinch zoom': async () => page.cdp('Emulation.setPageScaleFactor', { pageScaleFactor: 4 }),
  'a cover': async () => js("(() => { const head = document.createElement('div'); head.className = 'head-in'; head.textContent = 'Cover'; const body = document.createElement('div'); body.textContent = 'x'; slk.cover({ key: 'check-cover', head, body }); })()"),
};
const hintLabels = () => js(`[...document.querySelectorAll('#hints > button')].map((b) => b.textContent.trim().replace(/\\s+/g, ' '))`);
async function start(id) {
  try {
    await h.reset({ width: 1440, thread: true });
  } catch {
    // A cell that left the page where reset cannot bring it back: load it again.
    await page.open(h.s.url);
    await h.reset({ width: 1440, thread: true });
  }
  await watch();
  await h.sel(id);
  await sleep(120);
}
const lost = (id) => js(`!slk.target.is(slk.message(document.getElementById('${id}')))`);

// One message of each kind: each set of hints the key line gives.
await h.reset({ width: 1440, thread: true });
const ids = await js("[...document.querySelectorAll('#channel article.msg')].map((m) => m.id)");
const kinds = new Map();
for (const id of ids) {
  await h.sel(id);
  await sleep(60);
  const k = JSON.stringify(await hintLabels());
  if (!kinds.has(k)) kinds.set(k, id);
}
check('the walk finds kinds of message with hints to click', kinds.size >= 3, [...kinds]);

// A pinch zoom into the window's top left corner loses only a message
// outside that corner; a message it keeps on screen is no cell.
let pinchLost = 0;
for (const [k, id] of kinds) {
  for (const [name, lose] of Object.entries(losses)) {
    // The hints drawn for the message: those it drew, less those the key
    // line draws with no message to act on (q, which acts on the thread).
    await start(id);
    await lose(id);
    await sleep(350);
    if (!(await lost(id))) {
      if (name !== 'a pinch zoom') check(`${id}, ${name}: the loss loses it`, false, null);
      continue;
    }
    if (name === 'a pinch zoom') pinchLost++;
    await js('slk.keyline()');
    const free = await hintLabels();
    const labels = JSON.parse(k).filter((l) => !free.includes(l) && !/^j k |^h l |Columns$/.test(l));
    const leaks = [];
    for (const label of labels) {
      await start(id);
      await lose(id);
      await sleep(350);
      await js('sent.length = 0; opened = 0');
      // The key line stays as drawn when no redraw came; a pinch zoom puts
      // it out of the visual viewport, so the click is the script's, as a
      // reader who zooms back out would land it.
      const clicked = await js(`(() => { const b = [...document.querySelectorAll('#hints > button')].find((b) => b.textContent.trim().replace(/\\s+/g, ' ') === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
      await sleep(300);
      const a = await acted();
      if (!quiet(a)) leaks.push({ label, clicked, ...a });
      await h.closeAll();
    }
    check(`${id} (${labels.length} hints), lost by ${name}: no hint drawn for it acts`, !leaks.length, leaks);
  }
  // Every control in it that can take the keyboard: the cursor on it,
  // the message lost, then Enter and Space.
  const controls = await js(`[...document.getElementById('${id}').querySelectorAll('a[href], button, [tabindex]:not([tabindex="-1"]), select, summary')].filter((e) => !e.closest('.acts')).map((e, i) => i)`);
  for (const i of controls) {
    for (const [name, lose] of Object.entries(losses)) {
      const leaks = [];
      for (const key of ['Enter', ' ']) {
        await start(id);
        const what = await (page.asReader || js)(`(() => { const e = [...document.getElementById('${id}').querySelectorAll('a[href], button, [tabindex]:not([tabindex="-1"]), select, summary')].filter((e) => !e.closest('.acts'))[${i}]; e.focus(); return e.tagName + ' ' + e.textContent.trim().slice(0, 30); })()`);
        await lose(id);
        await sleep(350);
        if (!(await lost(id))) continue;
        await js('sent.length = 0; opened = 0');
        await page.key(key);
        await sleep(300);
        const a = await acted();
        if (!quiet(a)) leaks.push({ what, key, ...a });
        await h.closeAll();
      }
      check(`${id}, control ${i} with the keyboard, lost by ${name}: Enter and Space act on nothing`, !leaks.length, leaks);
    }
  }
}

await page.cdp('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
check('a pinch zoom loses some kind of message, so its cells ran', pinchLost > 0, pinchLost);

// ---------- the Inbox (inbox.js) ----------
// Its rows' hints act on the row they were drawn for only while it is
// the selected row, on screen, with the keyboard in the Inbox: the
// Inbox's first row (one that waits) selected, then lost by a wheel
// scroll or a script scroll in a window short enough that the Inbox
// scrolls, or a pinch zoom when it loses the row, and no hint drawn for
// it acts. The row's hints are those the key line draws with it selected
// and not with none.
const inboxRow = 'C1/1796288400.000100';
const inboxKb = "slk.rows.lists.find((l) => l.name === 'view inbox')";
async function inboxStart() {
  await start(ids[0]);
  await h.size(1440, 420);
  await page.asReader("(slk.list?.leave(), slk.ownViews.inbox(), slk.focusColumn(document.getElementById('channel')))");
  await h.until(() => js("document.querySelectorAll('.ilist .irow').length > 3"));
  await page.key('g');
  await page.key('g');
  await sleep(120);
}
const inboxLost = () => js(`(() => { const r = document.querySelector('.ilist .irow[data-key="${inboxRow}"]'); return !r || !slk.ask.onScreen(r); })()`);
const inboxLosses = {
  'a wheel scroll': () => wheel('.vstream', 2500),
  'a script scroll': () => js("(() => { const v = document.querySelector('.vstream'); v.scrollTop = v.scrollHeight; })()"),
  'a pinch zoom': losses['a pinch zoom'],
};
await inboxStart();
const inboxDrawn = await hintLabels();
await js(`(${inboxKb}.set(null), slk.keyline())`);
const inboxFree = await hintLabels();
const inboxLabels = inboxDrawn.filter((l) => !inboxFree.includes(l) && !/^j k /.test(l));
check('the Inbox\'s selected row has hints of its own to click', (await js(`${inboxKb}.key()`)) === null && inboxLabels.length >= 2, { inboxDrawn, inboxFree });
let inboxCells = 0;
for (const [name, lose] of Object.entries(inboxLosses)) {
  const leaks = [];
  for (const label of inboxLabels) {
    await inboxStart();
    if ((await js(`${inboxKb}.key()`)) !== inboxRow) {
      leaks.push({ label, error: 'the first row is not selected' });
      continue;
    }
    await lose();
    await sleep(350);
    if (!(await inboxLost())) {
      if (name !== 'a pinch zoom') leaks.push({ label, error: `${name} did not lose the row` });
      await page.cdp('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
      continue;
    }
    await js('sent.length = 0; opened = 0');
    const clicked = await js(`(() => { const b = [...document.querySelectorAll('#hints > button')].find((b) => b.textContent.trim().replace(/\\s+/g, ' ') === ${JSON.stringify(label)}); if (!b) return false; b.click(); return true; })()`);
    await sleep(300);
    const a = await acted();
    inboxCells++;
    if (!quiet(a)) leaks.push({ label, clicked, ...a });
    await page.cdp('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
  }
  check(`the Inbox's selected row (${inboxLabels.join(', ')}), lost by ${name}: no hint drawn for it acts`, !leaks.length, leaks);
}
check('the Inbox\'s cells ran, a wheel and a script scroll each for every hint', inboxCells >= inboxLabels.length * 2, inboxCells);
await js('slk.cover(null)');
await h.size(1440);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=composer

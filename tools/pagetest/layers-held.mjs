// A held key acts once: over every layer, with a message selected, in
// every view and the sidebar, and every list the page registers
// (slk.rows) is held in some check; the keys that move go on moving.
//
//   node tools/pagetest/layers-held.mjs   (tools/page-test.sh runs every check)
import { check, done, sleep, deadlineIn } from './lib.mjs';
import { P, state, s, page, js, until, isOpen, sel, blur, press, showView, LOOK, pageKeys, layers, closeAll, t3, enterPinned } from './layers/setup.mjs';

// ---------- a held key ----------

// Each key over each layer is pressed once and then held: past lib's
// 480 s beside other checks.
deadlineIn(900_000);

// A held key acts once (page.js drops the repeats): held over every
// layer, each key it takes as its own, and Enter, Space and Esc, post one
// action at most and leave open what the key pressed once leaves (Enter
// in Forward opens its question over it); held with a message selected,
// every page key posts one action at most and leaves one layer open at
// most. The keys that move go on moving while held.
// settle has slk settle every action the walk sent, so the next
// question on the same target opens (slk.ask: one answer at a time).
// A layer an answer closes is slk moving the keys: the hold it starts
// ends as the reader ends it, with Esc.
const settle = async () => {
  state.outcomes = state.outcomes.map(([id, st, why]) => [id, st === 'pending' ? 'done' : st, why]);
  s.push('outcomes');
  await until(() => js(`(() => { const told = ${JSON.stringify(s.versions)}; return [...slk.parts].every(([n, p]) => !(n in told) || p.seen === told[n]); })()`), 4000);
  await sleep(30);
  await page.endHold();
};
const hold = (k, repeat = 3) => (k.startsWith('Ctrl+') ? page.key(k.slice(5).toLowerCase(), { ctrl: true, repeat }) : page.key(k, { repeat }));
const heldOver = [];
for (const L of layers) {
  for (const k of new Set([...L.own, 'Enter', ' ', 'Escape', 'Backspace'])) {
    if (k === 'Tab') continue;
    await closeAll();
    await L.open();
    if (!(await until(() => isOpen(L.name)))) {
      heldOver.push({ layer: L.name, key: k, error: 'it did not open' });
      break;
    }
    // The key pressed once, from the same start.
    await js('sent.length = 0');
    await hold(k, 0);
    await sleep(30);
    const once = await js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
    await settle();
    await closeAll();
    await L.open();
    await until(() => isOpen(L.name));
    await js('sent.length = 0');
    await hold(k);
    await sleep(30);
    const [sent, open] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]');
    if (sent.length > 1 || open.length > Math.max(1, once.length)) heldOver.push({ layer: L.name, key: k, sent, open, once });
    await settle();
  }
}
check('over every layer, its own keys, Enter, Space and Esc held act once at most', !heldOver.length, heldOver);
const heldPage = [];
for (const k of [...pageKeys, 'Enter', ' ']) {
  await closeAll();
  await sel(`m-${P}`);
  await js('sent.length = 0');
  const look = await js(LOOK);
  await hold(k);
  await sleep(30);
  const [sent, open, loaded] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name), !!window.loaded]');
  if (!loaded) throw new Error(`${k} held left the page`);
  // Ctrl+E switches the look once: switched back,
  // so the walks after this one run in the look the run asked for.
  if ((await js(LOOK)) !== look) await press(k);
  const typed = await js("[...document.querySelectorAll('textarea, input:not([type]), input[type=\"text\"], input[type=\"search\"]')].filter((el) => el.value).map((el) => el.value)");
  if (sent.length > 1 || open.length > 1 || typed.length) heldPage.push({ key: k, sent, open, typed });
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
  await settle();
}
check('with a message selected, every page key, Enter and Space held act once at most and type nothing', !heldPage.length, heldPage);
// In every view (the views' lists in slk.rows), with the keyboard on its
// first row: Enter, Space, j, k and every key its key line names, held,
// act once at most and type nothing.
const rowLists = await js('slk.rows.lists.map((l) => l.name)');
const heldView = [];
const viewsHeld = [];
for (const v of rowLists.filter((n) => n.startsWith('view ')).map((n) => n.slice(5))) {
  const into = async () => {
    await closeAll();
    await blur(); // a key before may have left the keyboard in a box
    await showView(v);
    await page.asReader("(slk.list?.leave(), slk.focusColumn(document.getElementById('channel')))");
    await press('j');
    await sleep(50);
  };
  await into();
  const named = await js("[...document.querySelectorAll('#hints > *')].map((h) => h.querySelector('kbd')?.textContent || '').filter((k) => k.length === 1)");
  // In the Inbox, a and A too: the terminal's next and previous unread
  // conversation, which pass through it.
  for (const k of new Set(['Enter', ' ', 'j', 'k', ...named, ...(v === 'inbox' ? ['a', 'A'] : [])])) {
    await into();
    await js('sent.length = 0');
    await hold(k);
    await sleep(30);
    const [sent, open] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]');
    const typed = await js("[...document.querySelectorAll('textarea, input:not([type]), input[type=\"text\"], input[type=\"search\"]')].filter((el) => el.value).map((el) => el.value)");
    if (sent.length > 1 || open.length > 1 || typed.length) heldView.push({ view: v, key: k, sent, open, typed });
    await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
    await settle();
  }
  viewsHeld.push(v);
}
check(`in every view (${viewsHeld.join(', ')}), Enter, Space, j, k and its own keys held act once at most and type nothing`, viewsHeld.length >= 5 && viewsHeld.includes('inbox') && !heldView.length, heldView);
// The sidebar, a list with a row of its own (list.js): the same.
const heldSidebar = [];
for (const k of ['Enter', ' ', 'j', 'k']) {
  await closeAll();
  await blur();
  await page.asReader('slk.list.enter()');
  await js('sent.length = 0');
  await hold(k);
  await sleep(30);
  const [sent, open] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]');
  const typed = await js("[...document.querySelectorAll('textarea, input:not([type]), input[type=\"text\"], input[type=\"search\"]')].filter((el) => el.value).map((el) => el.value)");
  if (sent.length > 1 || open.length > 1 || typed.length) heldSidebar.push({ key: k, sent, open, typed });
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
  await settle();
}
await js('slk.list.active() && slk.list.leave()');
check('in the sidebar, Enter, Space, j and k held act once at most and type nothing', !heldSidebar.length, heldSidebar);
// The pinned sidebar (pinned.js), with the keyboard on its first thread:
// its keys held act once at most (Enter opens, e settles, f unpins, w
// opens Snooze until, [ and ] open a thread). The t3 look's only.
const heldPinned = [];
for (const k of t3 ? ['Enter', ' ', 'j', 'k', 'e', 'f', 'w', '[', ']'] : []) {
  await closeAll();
  await enterPinned();
  await js('sent.length = 0');
  await hold(k);
  await sleep(30);
  const [sent, open] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]');
  const typed = await js("[...document.querySelectorAll('textarea, input:not([type]), input[type=\"text\"], input[type=\"search\"]')].filter((el) => el.value).map((el) => el.value)");
  if (sent.length > 1 || open.length > 1 || typed.length) heldPinned.push({ key: k, sent, open, typed });
  await settle();
}
if (t3) check('in the pinned sidebar, Enter, Space, j, k, e, f, w, [ and ] held act once at most and type nothing', !heldPinned.length, heldPinned);
// Every list the page registers (slk.rows) is held somewhere: a view
// just above, a layer's in the walk over every layer, pins in pins.mjs,
// the box's completion in complete.mjs.
// The pinned lists: the sidebar just above, its menus in the walk over
// every layer; the slk look draws none of them.
const pinnedLists = ['pinned', 'pinned snooze', 'pinned row menu', 'pinned sessions', 'pinned groups', 'pinned group menu', 'session options'];
const listHeldIn = { 'pinned snooze': 'pinned-snooze', 'pinned row menu': 'pinned-row', 'pinned sessions': 'pinned-sessions', 'pinned groups': 'pinned-groups', 'pinned group menu': 'pinned-group', 'session options': 'session-option', forward: 'forward', jump: 'jump', palette: 'palette', commands: 'commands', more: 'more', marks: 'marks-list', emoji: 'react', 'new-message': 'new-message', shortcuts: 'shortcuts', presence: 'presence', workspaces: 'workspaces', settings: 'settings', 'fold-list': 'fold-list', 'fold-all': 'fold-all', pins: 'pins.mjs', complete: 'complete.mjs' };
const unheld = rowLists.filter((n) => !(pinnedLists.includes(n) && (!t3 || n === 'pinned')) && !(n.startsWith('view ') ? viewsHeld.includes(n.slice(5)) : listHeldIn[n] && (listHeldIn[n].endsWith('.mjs') || layers.some((L) => L.name === listHeldIn[n]))));
check('every list the page registers (slk.rows) is held in a check', !unheld.length, { unheld, rowLists });
await closeAll();
// What moves goes on while held: j in the thread (of its four messages),
// ↓ in More, a letter and Backspace in the box.
const firstMsg = await js("document.querySelector('#thread article.msg').id");
await sel(firstMsg);
const order = () => js("[...document.querySelectorAll('#thread article.msg')].indexOf(slk.selected()?.el)");
const fromJ = await order();
await hold('j', 2);
await sleep(50);
const toJ = await order();
await sel(`m-${P}`);
await press('M');
await until(() => js("document.querySelectorAll('.more-row').length > 2"));
const moreAt = () => js("[...document.querySelectorAll('.more-row')].filter((r) => r.getClientRects().length).findIndex((r) => r.classList.contains('at'))");
const fromDown = await moreAt();
await hold('ArrowDown', 2);
await sleep(50);
const toDown = await moreAt();
await closeAll();
await page.asReader("document.getElementById('box').focus()");
await hold('x', 3);
await hold('Backspace', 1);
const typed = await js("document.getElementById('box').value");
await js("(() => { const b = document.getElementById('box'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); b.blur(); })()");
check('held, j moves through the thread, ↓ through More, and a letter and Backspace type in the box', toJ - fromJ === 3 && toDown - Math.max(fromDown, 0) === (fromDown < 0 ? 2 : 3) && typed === 'xx', { fromJ, toJ, fromDown, toDown, typed });
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

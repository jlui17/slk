// Alt+W, the switch to slk's terminal, is the one page key that acts over
// every layer and in every field, and leaves them as they were; Enter
// and Space with Ctrl, Alt or Shift press nothing over any layer, in an
// App Home's select and on an Inbox row; a modifier alone, down and up,
// changes nothing over any layer or wherever the keys are (layers/setup.mjs's
// layers and fields).
//
//   node tools/pagetest/layers-mods.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { check, done, sleep, deadlineIn, assets } from './lib.mjs';
import { page, js, until, isOpen, press, showView, layers, closeAll, fields, sel, blur, P } from './layers/setup.mjs';

// Every layer, field and ground place times each modifier alone: about
// 800 cells.
deadlineIn(1_800_000);

// ---------- the one exception: Alt+W ----------

// Alt+W, the switch to slk's terminal (switch.js), is the one page key
// that acts over a layer and in a field: over every layer, and in every
// field with text typed, it posts one show-pane and leaves the layer
// open, the cursor where it was and the text as it was.
const altW = async () => {
  await page.seen(); // a reader sees what slk changed before he presses
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, modifiers: 1 });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, modifiers: 1 });
  await sleep(30);
};
for (const L of layers) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  const before = await js('[slk.layers.filter((l) => l.open()).map((l) => l.name), document.activeElement?.className || document.activeElement?.id || ""]');
  await js('sent.length = 0');
  await altW();
  const after = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name), document.activeElement?.className || document.activeElement?.id || ""]');
  check(`Alt+W over ${L.name} posts one show-pane and leaves the layer and the cursor as they were`, after[0].length === 1 && after[0][0] === 'show-pane'
    && JSON.stringify(after[1]) === JSON.stringify(before[0]) && after[2] === before[1], { before, after });
}
for (const f of fields) {
  await closeAll();
  await f.focus();
  if (f.text !== false) await page.type('Meet at 2');
  const before = await js('[document.activeElement.value, document.activeElement.selectionStart, slk.layers.filter((l) => l.open()).map((l) => l.name)]');
  await js('sent.length = 0');
  await altW();
  const after = await js('[sent.slice(), document.activeElement.value, document.activeElement.selectionStart, slk.layers.filter((l) => l.open()).map((l) => l.name)]');
  check(`Alt+W in ${f.name} posts one show-pane and leaves the text, the cursor and the layers as they were`, after[0].length === 1 && after[0][0] === 'show-pane'
    && after[1] === before[0] && after[2] === before[1] && JSON.stringify(after[3]) === JSON.stringify(before[2]), { before, after });
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value && el.getClientRects().length) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
}
await closeAll();

// ---------- Enter and Space with a modifier ----------

// Enter or Space with Ctrl, Alt or Shift is no press of a row, a button
// or an answer (page.js): over every layer but the fields (where every
// key types), with the keyboard on a menu's row, they send nothing.
const mods = [['shift', 'Enter'], ['ctrl', 'Enter'], ['alt', 'Enter'], ['shift', ' '], ['ctrl', ' '], ['alt', ' ']];
const modLeaks = [];
let modCells = 0;
for (const L of layers) {
  if (['form', 'command-line', 'list-filter'].includes(L.name)) continue;
  for (const [m, k] of mods) {
    await closeAll();
    await L.open();
    if (!(await until(() => isOpen(L.name), 800))) {
      modLeaks.push({ layer: L.name, error: 'it did not open' });
      break;
    }
    if (['more', 'commands', 'workspaces', 'presence', 'shortcuts'].includes(L.name)) await page.key('j');
    await sleep(150);
    await js('sent.length = 0');
    await page.key(k, { [m]: true });
    await sleep(300);
    const sent = await js('sent.slice()');
    modCells++;
    if (sent.length) modLeaks.push({ layer: L.name, key: `${m}+${k === ' ' ? 'Space' : k}`, sent });
  }
}
check(`over every layer but the fields (${modCells} cells), Enter and Space with Ctrl, Alt or Shift send nothing`, modCells > 100 && !modLeaks.length, modLeaks);
// An App Home's select with the keyboard in it, a choice made with ↓:
// Enter or Space with a modifier sends nothing, as over any row.
for (const [m, k] of [['shift', 'Enter'], ['ctrl', 'Enter'], ['alt', 'Enter'], ['shift', ' ']]) {
  await closeAll();
  await showView('apphome');
  await page.asReader("(slk.focusColumn(document.getElementById('channel')), slk.cursor(document.querySelector('.vin .hrow[data-key=\"sort/order\"] select')))");
  await page.key('ArrowDown');
  await sleep(100);
  await js('sent.length = 0');
  await page.key(k, { [m]: true });
  await sleep(300);
  const sent = await js('sent.slice()');
  check(`an App Home's select with the keyboard in it, ↓, then ${m}+${k === ' ' ? 'Space' : k}: nothing is sent`, !sent.length, sent);
}
// The Inbox (inbox.js), with the keyboard on a row that waits: the same.
for (const [m, k] of mods) {
  await closeAll();
  await showView('inbox');
  await page.asReader("(slk.list?.leave(), slk.focusColumn(document.getElementById('channel')))");
  await page.key('j');
  await sleep(100);
  await js('sent.length = 0');
  await page.key(k, { [m]: true });
  await sleep(300);
  const sent = await js('sent.slice()');
  check(`the Inbox with the keyboard on a row, then ${m}+${k === ' ' ? 'Space' : k}: nothing is sent`, !sent.length, sent);
}
await closeAll();

// ---------- a modifier alone ----------

// A modifier alone, down then up, is no act (page.js, modifierAlone):
// over every layer, in every field and wherever the keys are on the
// ground (a selected message in each column, the channel list, a
// message's Block Kit buttons), it leaves the open layers, the cursor and
// its text, the selection, where his keys are (keysIn) and slk's keyboard
// column (slk.col) as they were, holds nothing and sends nothing. Fn and
// AltGr are the ones a handler's own list of modifiers left out; NumLock,
// ScrollLock, FnLock, Hyper, Super, OS, Symbol and SymbolLock the ones
// modifierKeys left out.
// MODS is page.js's own list of modifier keys (modifierKeys, which
// static.mjs holds to the UI Events list), each with the code, key code
// and modifier bit a keyboard sends with it, and the two names of a key
// the browser does not know (unnamedKeys): '' and 'Unidentified'. Chrome
// gives the one sent as OS no name (key ''), so OS is one of those too.
const keyOf = { Shift: ['ShiftLeft', 16, 8], Control: ['ControlLeft', 17, 2], Alt: ['AltLeft', 18, 1], Meta: ['MetaLeft', 91, 4], CapsLock: ['CapsLock', 20, 0], AltGraph: ['AltRight', 225, 0], NumLock: ['NumLock', 144, 0], ScrollLock: ['ScrollLock', 145, 0], OS: ['OSLeft', 91, 0], '': ['', 0, 0], Unidentified: ['', 0, 0] };
const listIn = (name) => [...fs.readFileSync(path.join(assets, 'page.js'), 'utf8').match(new RegExp(`^const ${name} = new Set\\(\\[(.*)\\]\\);$`, 'm'))[1].matchAll(/'([A-Za-z]*)'/g)].map((m) => m[1]);
const MODS = [...listIn('modifierKeys'), ...listIn('unnamedKeys')].map((k) => [k, ...keyOf[k] || [k, 0, 0]]);
const alone = async ([key, code, vk, bit]) => {
  await page.seen();
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, modifiers: bit });
  await sleep(40);
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, modifiers: 0 });
  await sleep(200);
};
const where = () => js(`JSON.stringify({
  layers: slk.layers.filter((l) => l.open()).map((l) => l.name),
  cursor: (() => { const a = document.activeElement; return a ? [a.tagName, a.id, a.className, a.closest?.('article.msg')?.id || '', a.value ?? null, a.selectionStart ?? null] : null; })(),
  selected: slk.selected?.()?.id || '',
  keysIn: choice.approved().keysIn || null,
  col: slk.col?.id || '',
  holding: slk.holding(),
})`);
const grounds = [
  { name: 'a selected message in the thread', focus: () => sel(`m-${P}`) },
  { name: 'a selected message in the channel', focus: () => sel('c-6.0') },
  { name: 'the channel list', focus: async () => { await blur(); await page.asReader('slk.list.enter()'); } },
  { name: "a message's Block Kit buttons", focus: async () => { await sel('c-7.0'); await press('b'); await until(() => js("!!document.activeElement?.matches?.('button.press')")); } },
];
const loneLeaks = [];
let loneCells = 0;
const places = [...layers.map((L) => ({ name: `over ${L.name}`, focus: async () => { await L.open(); await until(() => isOpen(L.name)); } })),
  ...fields.map((f) => ({ name: `in ${f.name}`, focus: f.focus, text: f.text !== false })),
  ...grounds];
for (const pl of places) {
  for (const m of MODS) {
    await closeAll();
    await pl.focus();
    if (pl.text) await page.type('Meet at 2');
    await sleep(150);
    const before = await where();
    await js('sent.length = 0');
    await alone(m);
    const after = await where();
    const posted = await js('sent.slice()');
    loneCells++;
    if (after !== before || posted.length) loneLeaks.push({ at: pl.name, key: m[0], before: JSON.parse(before), after: JSON.parse(after), posted });
    await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value && el.getClientRects().length) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
  }
}
check(`a modifier alone or a key with no name (${MODS.map((m) => m[0] || "''").join(', ')}), down and up, over every layer, in every field and on the ground changes nothing and sends nothing (${loneCells} cells)`,
  MODS.length >= 17 && loneCells >= MODS.length * (layers.length + fields.length + grounds.length) && !loneLeaks.length, loneLeaks);
await closeAll();

// ---------- Esc with the cursor outside the layer ----------

// Esc closes the layer on top wherever the cursor is (page.js, escTop):
// over every layer, with the cursor taken to the body where the layer
// does not hear it go (no listener of the page's own after the first
// gets that blur, as when a hold stopped the press that moved it), one
// Esc closes it, sends nothing and leaves no hold.
const escLeft = [];
for (const L of layers) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  await page.endHold();
  await page.asReader("(() => { const stop = (e) => e.stopImmediatePropagation(); for (const t of ['blur', 'focusout']) addEventListener(t, stop, true); document.activeElement?.blur?.(); for (const t of ['blur', 'focusout']) removeEventListener(t, stop, true); })()");
  await js('sent.length = 0');
  await page.key('Escape');
  if (L.name === 'form') await until(async () => !(await isOpen('form')), 500);
  await sleep(150);
  const after = await js('[slk.layers.filter((l) => l.open()).map((l) => l.name), slk.holding(), sent.filter((t) => !["form-close"].includes(t))]');
  if (after[0].includes(L.name) || after[1] || after[2].length) escLeft.push({ layer: L.name, open: after[0], held: after[1], sent: after[2] });
}
check(`with the cursor on the body, the layer not told, one Esc closes every layer (${layers.length}), sends nothing and holds nothing`, layers.length >= 25 && !escLeft.length, escLeft);
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

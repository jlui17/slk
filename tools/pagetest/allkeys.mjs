// All keys' search (allkeys.js): / in the sheet puts the cursor in the
// field at its top, and what he types leaves only the rows it finds, as
// / narrows the channel list (listfilter.mjs). The page is
// layers/setup.mjs's, on lib.mjs's stub and headless Chrome; that no page
// key acts while the field has the cursor is layers-keys-fields' row for
// it.
//
//   node tools/pagetest/allkeys.mjs   (tools/page-test.sh runs every check)
import { check, done, sleep } from './lib.mjs';
import { P, page, js, until, isOpen, openLayers, sel, press, closeAll } from './layers/setup.mjs';

// A is the sheet as the reader sees it: where the cursor is, the field's
// text, the rows and groups that show, where the panel and the field
// are, and the edge each of the two draws (the mark of what has the keys).
const A = () => js(`(() => {
  const p = document.querySelector('.allkeys .panel');
  const f = p.querySelector('input');
  const seen = (el) => !!el?.getClientRects().length;
  const box = (el) => { const r = el?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height].map(Math.round) : null; };
  const on = document.activeElement;
  const edge = (el) => { const c = el && getComputedStyle(el); return c && c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 ? [c.outlineStyle, c.outlineWidth, c.outlineColor, c.outlineOffset].join(' ') : ''; };
  return {
    edge: { sheet: edge(p), field: edge(f?.closest('label')) },
    cursor: on === f ? 'field' : on === p ? 'sheet' : on?.tagName || '',
    text: f?.value ?? null,
    placeholder: seen(f) ? f.placeholder : null,
    cap: [...(f?.closest('label').querySelectorAll('kbd') || [])].filter(seen).map((k) => k.textContent).join(' '),
    rows: [...p.querySelectorAll('.row')].filter(seen).map((r) => [...r.querySelectorAll('kbd')].map((k) => k.textContent).join(' ') + ' | ' + r.querySelector('.what').textContent),
    groups: [...p.querySelectorAll('section')].filter(seen).map((g) => g.querySelector('h3').textContent),
    none: [...p.querySelectorAll('p')].filter(seen).map((e) => e.textContent).join(' '),
    panel: box(p), field: box(f?.closest('label')), top: p.scrollTop, tall: p.scrollHeight > p.clientHeight,
    selected: f && on === f ? f.value.slice(f.selectionStart, f.selectionEnd) : '',
  };
})()`);
const line = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')).join(', ')");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const open = async () => {
  await closeAll();
  await sel(`m-${P}`);
  await press('?');
  await until(() => isOpen('all-keys'));
};
// type types text into the field, a key at a time, as he does.
const type = async (text) => {
  for (const k of text) await page.key(k);
  await sleep(30);
};
// search empties the field with Esc and types text into it from /.
const search = async (text) => {
  await page.key('Escape');
  await page.key('/');
  await type(text);
  return A();
};
const what = (row) => row.split(' | ')[1];
const keysOf = (row) => row.split(' | ')[0].split(' ');

await page.size(1440, 900);
await open();
const rest = await A();
const every = rest.rows.length;
check('All keys opens with the cursor on the sheet, every row, and an empty field at its top that says "Search keys" and names /',
  rest.cursor === 'sheet' && every > 100 && rest.text === '' && rest.placeholder === 'Search keys' && rest.cap === '/' && rest.field?.[1] < rest.panel[1] + 60, { ...rest, rows: every });
check('its key line names / Search, before Esc Close', (await line()) === '↑↓ Scroll, / Search, Esc Close', await line());
check('the sheet has the edge of what has the keys, and its field none', !!rest.field && !!rest.edge.sheet && rest.edge.field === '', rest.edge);

await page.key('/');
let a = await A();
check('/ puts the cursor in the field, which now names Esc; nothing is typed and every row still shows', a.cursor === 'field' && a.text === '' && a.cap === 'Esc' && a.rows.length === every, { ...a, rows: a.rows.length });
check('with the cursor in the empty field the key line names Esc alone, as Back: there is nothing to keep or to clear', (await line()) === '↑↓ Scroll, Esc Back', await line());
check('the edge is the field\'s while the cursor is in it, the one the sheet had, and the sheet has none', !!a.edge.field && a.edge.field === rest.edge.sheet && a.edge.sheet === '', { rest: rest.edge, now: a.edge });
await page.key('Enter');
a = await A();
check('Enter in the empty field does nothing: the cursor stays in it', a.cursor === 'field' && a.text === '' && a.rows.length === every, { ...a, rows: a.rows.length });

await type('reply');
a = await A();
check('typing a word of a label leaves only the rows whose label holds it, and only their groups',
  a.rows.length > 0 && a.rows.length < 10 && a.rows.every((r) => /reply/i.test(what(r))) && same(a.groups, ['Write', 'Threads, Activity and Drafts']) && !a.none, a);
check('with rows found the key line says ↵ Done and Esc Clear', (await line()) === '↵ Done, Esc Clear', await line());
check('the panel\'s top and the field stay where they were as the rows narrow', same(a.field, rest.field) && a.panel[1] === rest.panel[1] && a.panel[3] < rest.panel[3], { field: [rest.field, a.field], panel: [rest.panel, a.panel] });
const lower = a.rows;
a = await search('REPLY');
check('case does not matter: REPLY finds what reply does', a.text === 'REPLY' && same(a.rows, lower), a);

a = await search('g g');
check('typing a key as the sheet shows it finds its rows: g g', a.rows.length > 0 && a.rows.every((r) => r.startsWith('g g | ')) && a.rows.includes('g g | First'), a);
a = await search('gg');
check('... or run together: gg finds g g too', a.rows.includes('g g | First') && a.rows.every((r) => r.startsWith('g g | ') || /gg/i.test(what(r))), a);
a = await search('ctrl+b');
check('... and Ctrl+B, typed in small letters', a.rows.length === 1 && a.rows[0].startsWith('Ctrl+B | '), a);
a = await search('enter');
check('a cap no key types is found by its name: enter finds the rows of ↵', a.rows.length > 3 && a.rows.every((r) => keysOf(r).some((k) => k.includes('↵')) || /enter/i.test(what(r))) && a.rows.some((r) => r.startsWith('↵ | ')), a);
a = await search('r');
check('one character is a key: r finds the rows of r, R and Ctrl+R, not every label with an r in it',
  a.rows.length > 1 && a.rows.every((r) => keysOf(r).some((k) => /^(ctrl\+)?r$/i.test(k))) && a.rows.includes('r | React…'), a);

a = await search('/');
check('/ typed with the cursor in the field is text: it finds the rows of the / key', a.cursor === 'field' && a.text === '/' && a.rows.length > 1 && a.rows.every((r) => keysOf(r).includes('/')), a);
a = await search('?');
check('? typed in the field is text, and the sheet stays open', a.cursor === 'field' && a.text === '?' && (await isOpen('all-keys')), { ...a, open: await isOpen('all-keys') });
a = await search('j k');
check('j, k and Space typed in the field are text', a.cursor === 'field' && a.text === 'j k' && a.top === 0, a);

a = await search('marks');
// shownOf is how many rows of a group show, and how many it has.
const shownOf = (name) => js(`(() => { const rs = [...([...document.querySelectorAll('.allkeys section')].find((g) => g.querySelector('h3').textContent === ${JSON.stringify(name)})?.querySelectorAll('.row') || [])]; return [rs.filter((r) => r.getClientRects().length).length, rs.length]; })()`);
const marks = await shownOf('Marks');
check('a group\'s name shows every row of the group', a.groups.includes('Marks') && marks[1] > 3 && marks[0] === marks[1] && a.rows.filter((r) => !/marks/i.test(what(r))).length >= 1, { marks, ...a });
const pins = await shownOf('Pins and bookmarks');
check('... by the start of a word of the name: marks is not Pins and bookmarks, whose rows show only where a label says marks', a.text === 'marks' && pins[1] > 3 && pins[0] < pins[1], { pins, rows: a.rows });

a = await search('no such key');
check('when nothing matches the sheet says "Nothing matches." and shows no row and no group', a.none === 'Nothing matches.' && !a.rows.length && !a.groups.length && same(a.field, rest.field), a);
check('... and the key line names Esc Clear alone', a.text === 'no such key' && (await line()) === 'Esc Clear', await line());
await page.key('Enter');
a = await A();
check('... where Enter does nothing: the cursor stays in the field', a.cursor === 'field' && a.text === 'no such key' && a.none === 'Nothing matches.', a);

// Esc: first the search, then the sheet.
await page.key('Escape');
a = await A();
let cleared = a.cursor === 'sheet' && a.text === '' && a.rows.length === every && !a.none && (await isOpen('all-keys'));
check('Esc in the field clears the search and leaves the field: every row is back, the cursor on the sheet, the sheet still open', cleared, { ...a, rows: a.rows.length });
check('... and the key line says / Search and Esc Close again', (await line()) === '↑↓ Scroll, / Search, Esc Close', await line());
await page.key('Escape');
check('Esc again, once the first has cleared the search, closes the sheet', cleared && !(await isOpen('all-keys')), { cleared, open: await isOpen('all-keys') });

// In the field the arrows and the page keys still scroll the sheet.
await open();
await page.key('/');
const steps = [];
for (const k of ['ArrowDown', 'PageDown', 'ArrowUp', 'PageUp']) {
  await page.key(k);
  await sleep(30);
  steps.push((await A()).top);
}
a = await A();
check('with the cursor in the field ↓ and PgDn scroll the sheet down and ↑ and PgUp back, and the field stays in view at its place',
  steps[0] === 40 && steps[1] > 40 && steps[2] === steps[1] - 40 && steps[3] === 0 && a.cursor === 'field', { steps, a: a.cursor });
await page.key('PageDown');
await sleep(30);
a = await A();
check('the sheet\'s name and its field stay at its top while its rows scroll under them', a.top > 100 && !!a.field && same(a.field, rest.field), { top: a.top, field: [rest.field, a.field] });

// Enter keeps the rows and gives the keys back to the sheet. A window
// 480 high, where the rows "thread" finds are more than it shows.
await page.key('Escape');
a = await A();
check('Esc in the empty field only leaves it: the sheet stays open with the cursor and the edge on it', !!a.field && a.cursor === 'sheet' && a.edge.sheet === rest.edge.sheet && a.edge.field === '' && (await isOpen('all-keys')), { ...a, rows: a.rows.length });
await page.key('Escape');
await page.size(1440, 480);
await open();
await page.key('/');
await type('thread');
const found = await A();
await page.key('Enter');
a = await A();
check('Enter leaves the field and keeps the rows: the cursor is on the sheet, the text still in the field, which names / again',
  a.cursor === 'sheet' && a.text === 'thread' && a.cap === '/' && found.rows.length > 5 && same(a.rows, found.rows) && found.tall, { ...a, rows: a.rows.length, found: found.rows.length });
check('... and the edge is the sheet\'s again, the field with its kept text has none', !!found.edge.field && found.edge.sheet === '' && a.edge.sheet === found.edge.field && a.edge.field === '', { typing: found.edge, after: a.edge });
check('... and the key line says / Search and Esc Clear', (await line()) === '↑↓ Scroll, / Search, Esc Clear', await line());
await page.key('j');
await sleep(30);
const down = (await A()).top;
await page.key('k');
await sleep(30);
a = await A();
check('after Enter j and k scroll the rows the search left', down === 40 && a.top === 0 && a.text === 'thread' && same(a.rows, found.rows), { down, top: a.top, text: a.text });
await page.key('/');
a = await A();
check('/ again puts the cursor back in the field with its text selected, so typing starts a new search', a.cursor === 'field' && a.selected === 'thread', a);
await type('pin');
a = await A();
check('... and what he types then replaces it', a.text === 'pin' && a.rows.length > 0 && !same(a.rows, found.rows), { text: a.text, rows: a.rows.length });
await page.key('Enter');
await page.key('Escape');
a = await A();
cleared = a.cursor === 'sheet' && a.text === '' && a.rows.length === every && (await isOpen('all-keys'));
check('Esc after Enter clears the search and keeps the sheet open', cleared, { ...a, rows: a.rows.length });
await page.key('Escape');
check('... and Esc again, once the first has cleared it, closes the sheet', cleared && !(await isOpen('all-keys')), { cleared, open: await isOpen('all-keys') });
await page.size(1440, 900);

// Opened again, the sheet starts with no search.
await open();
await page.key('/');
await type('reply');
await page.key('Enter');
await page.key('?');
const closed = !(await isOpen('all-keys'));
await press('?');
await until(() => isOpen('all-keys'));
a = await A();
check('? closes the sheet with a search kept in it, and the sheet opened again starts with an empty field, every row, and the cursor on the sheet',
  closed && a.cursor === 'sheet' && a.text === '' && a.rows.length === every && !a.none && a.top === 0, { closed, ...a, rows: a.rows.length });

// The mouse: the field is there to click, and so is the key line's hint.
const clicked = (await js("!!document.querySelector('.allkeys .panel input')")) && (await page.click('.allkeys .panel input'), await A());
await page.click('.allkeys section .row');
a = await A();
check('a click on the field puts the cursor and the edge in it, and a click on the rows gives the keys and the edge back to the sheet',
  clicked?.cursor === 'field' && !!clicked.edge.field && clicked.edge.sheet === '' && a.cursor === 'sheet' && !!a.edge.sheet && a.edge.field === '' && (await isOpen('all-keys')), { clicked: clicked && { cursor: clicked.cursor, edge: clicked.edge }, after: { cursor: a.cursor, edge: a.edge } });
// The field's cap is its key.
const capClick = async () => { if (await js("!!document.querySelector('.allkeys .lfilter kbd')")) await page.click('.allkeys .lfilter kbd:not([hidden])' + (await js("document.activeElement === document.querySelector('.allkeys input')") ? ':last-of-type' : ':first-of-type')); return A(); };
const bySlash = await capClick();
await type('reply');
const typed = await A();
a = await capClick();
check('a click on the field\'s cap is its key: on / it puts the cursor in the field, on Esc it clears the search and leaves the field, the sheet still open',
  bySlash.cursor === 'field' && typed.text === 'reply' && typed.rows.length === 2 && a.cursor === 'sheet' && a.text === '' && a.rows.length === every && (await isOpen('all-keys')), { bySlash: bySlash.cursor, typed: typed.text, after: { cursor: a.cursor, text: a.text, rows: a.rows.length } });
const hint = await js("(() => { const h = [...document.querySelectorAll('#hints button')].find((b) => b.textContent.trim().replace(/\\s+/g, ' ') === '/ Search'); const r = h?.getBoundingClientRect(); return r ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()");
if (hint) await page.mouse(hint[0], hint[1], true);
a = await A();
check('a click on the key line\'s / Search puts the cursor in the field', !!hint && a.cursor === 'field', { hint, a });
// His wheel with the pointer on the field scrolls the rows and not the
// field (scrollers/table.mjs's reason for the sheet), so a click at once
// after it is a click on the field. The rows' scroll comes when Chrome
// gets to it, after the click on a busy machine, so the row waits for it.
await page.key('Escape');
const at = a.field && [a.field[0] + 60, a.field[1] + a.field[3] / 2];
const mouse = (type) => page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: 'mouse' });
if (at) {
  await mouse('mouseMoved');
  await sleep(300);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: 400, pointerType: 'mouse' });
  await mouse('mousePressed');
  await mouse('mouseReleased');
  await until(async () => (await js("document.querySelector('.allkeys .panel').scrollTop")) === 400);
}
const wheeled = await A();
check('his wheel with the pointer on the field scrolls the rows under it and leaves the field where it was, and a click at once after it puts the cursor in the field',
  !!at && wheeled.top === 400 && same(wheeled.field, a.field) && wheeled.cursor === 'field', { before: a.field, after: wheeled.field, top: wheeled.top, cursor: wheeled.cursor });

// A paste, and a key held down.
await page.type('reply');
await sleep(30);
const pasted = await A();
await page.key('Backspace', { repeat: 3 });
await sleep(30);
a = await A();
check('text pasted into the field narrows the sheet as typed text does, and Backspace held there deletes on', pasted.text === 'reply' && pasted.rows.length === 2 && a.text === 'r', { pasted: pasted.text, rows: pasted.rows, held: a.text });
await page.key('Escape');
await page.key('/', { repeat: 4 });
a = await A();
check('/ held puts the cursor in the field and types nothing', a.cursor === 'field' && a.text === '', { cursor: a.cursor, text: a.text });

// The keys with Ctrl that open something (Jump, New message, search) do
// nothing from the field.
await js('sent.length = 0');
for (const k of ['Ctrl+P', 'Ctrl+N', 'Ctrl+F']) await press(k);
a = await A();
check('Ctrl+P, Ctrl+N and Ctrl+F in the field open nothing and post nothing', same(await openLayers(), ['all-keys']) && a.cursor === 'field' && !(await js('sent.length')), { layers: await openLayers(), a: a.cursor, sent: await js('sent.slice()') });
await closeAll();

// At 760, where the sheet has one column.
await page.size(760, 900);
await open();
await page.key('/');
await type('reply');
a = await A();
const fits = a.field && a.field[0] >= a.panel[0] && a.field[0] + a.field[2] <= a.panel[0] + a.panel[2];
check('at 760 the field is inside the sheet beside its name, and a search narrows its one column', fits && a.rows.length > 0 && a.rows.every((r) => /reply/i.test(what(r))), a);
await page.shot('allkeys-760-reply.png');
await closeAll();
await page.size(1440, 900);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=keyline

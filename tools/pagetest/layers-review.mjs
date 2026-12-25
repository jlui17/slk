// What the page's review found about its layers: a question opened under
// the viewer, a question that outlives its message or its column, Enter
// off a question's focused button, a question's focus across a part
// update, the workspace menu while typing, a menu whose message a
// narrower window hides, one bar at a time, All keys taller than the
// window, a long channel mention at 600.
//
//   node tools/pagetest/layers-review.mjs   (tools/page-test.sh runs every check)
import { check, done, sleep } from './lib.mjs';
import { P, R, state, s, page, js, openLayers, until, frames, isOpen, sel, blur, press, layers, closeAll, t3 } from './layers/setup.mjs';

// ---------- what the review found ----------

// A question, then the viewer over it: Enter on the viewer's Close
// closes the viewer and answers nothing, and the key line is the
// viewer's.
for (const q of layers.filter((l) => ['delete', 'load-images', 'remove-preview'].includes(l.name))) {
  await closeAll();
  await q.open();
  await until(() => isOpen(q.name));
  // The click lands on the part of the image the reader sees, with no
  // scroll: in the t3 look a scroll to show all of it takes the question
  // out of view, which ends it. Where none of it shows, the reader
  // scrolls to it first.
  const at = await js(`(() => { const r = document.getElementById('m-${R}').querySelector('img').getBoundingClientRect(); const v = document.getElementById('stream').getBoundingClientRect(); const top = Math.max(r.top, v.top), bottom = Math.min(r.bottom, v.bottom); return bottom - top >= 8 ? [r.left + r.width / 2, (top + bottom) / 2] : null; })()`);
  if (at) await page.mouse(at[0], at[1], true);
  else await page.click(`#m-${R.replace('.', '\\.')} img`, { scroll: true });
  const line = await js(`[...document.getElementById('hints').children].map((e) => e.textContent.trim())`);
  await js('sent.length = 0');
  for (const k of ['Ctrl+H', 'Ctrl+A', 'Ctrl+P', 'y', 'a']) await press(k);
  const kept = await openLayers();
  await page.key('Enter');
  const after = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]');
  check(`the viewer over the ${q.name} question: its key line, and Ctrl+H, Ctrl+A, Ctrl+P, y, a and Enter on its Close act on nothing under it`, line.some((h) => /Close/.test(h)) && !line.some((h) => /Delete|Load|Remove/.test(h))
    && kept.includes('viewer') && !after[0].length && !after[1].includes('viewer') && after[1].every((n) => n === q.name), { at, line, kept, after });
}
await closeAll();

// While the viewer is open, nobody can see the columns: the look says so.
await sel(`m-${R}`);
await press('v');
const looks = s.looks.length;
await page.key('l');
await until(() => s.looks.length > looks);
check('while the viewer covers the page, the look reports nothing seen', s.looks.at(-1)?.seen.length === 0, s.looks.at(-1));
await closeAll();

// A question never outlives what it asks about. Each one: its message
// hidden (as a narrower window hides a column) cancels it, the selection
// moving to another message cancels it, and Enter then posts nothing.
const questions = layers.filter((l) => ['delete', 'load-images', 'remove-preview', 'join', 'hide', 'confirm'].includes(l.name));
const questionEl = () => js(`[...document.querySelectorAll('.stream-in .notice[role="alertdialog"]')].find((n) => n.getClientRects().length)?.closest('article.msg')?.id || ''`);
for (const q of questions) {
  await closeAll();
  await q.open();
  await until(() => isOpen(q.name));
  const id = await questionEl();
  await js(`document.getElementById(${JSON.stringify(id)}).style.display = 'none'; dispatchEvent(new Event('resize'))`);
  await until(async () => !(await isOpen(q.name)), 5000);
  const hidden = await isOpen(q.name);
  await js('sent.length = 0');
  await page.key('Enter');
  const hiddenSent = (await js('sent.slice()')).filter((t) => t !== 'open-thread'); // the page's own Enter, once the question is gone
  await js(`document.getElementById(${JSON.stringify(id)}).style.display = ''`);
  await closeAll();
  await q.open();
  await until(() => isOpen(q.name));
  // The question scrolls itself into view once more on the next frame:
  // the click is aimed after that, and at what it is meant to hit.
  await frames();
  // The message aimed at is the nearest one with a time, scrolled only as
  // far as it takes to show it: a scroll that took the question off the
  // screen would end it first, and, being no act of his, hold the keys.
  const other = await js(`(() => { const a = document.getElementById(${JSON.stringify(id)}); const at = a.getBoundingClientRect().top; return [...a.closest('.stream-in').querySelectorAll('article.msg')].filter((m) => m !== a && m.querySelector('.time')).sort((m, n) => Math.abs(m.getBoundingClientRect().top - at) - Math.abs(n.getBoundingClientRect().top - at))[0]?.id; })()`);
  await js(`document.getElementById(${JSON.stringify(other)}).querySelector('.time').scrollIntoView({ block: 'nearest' })`);
  await frames();
  const [x, y, aimed] = await js(`(() => { const t = document.getElementById(${JSON.stringify(other)}).querySelector('.time'); const r = t.getBoundingClientRect(); const x = r.left + 3; const y = r.top + r.height / 2; return [x, y, t.contains(document.elementFromPoint(x, y))]; })()`);
  await page.mouse(x, y, true);
  await until(async () => !(await isOpen(q.name)), 5000);
  const moved = await isOpen(q.name);
  await js('sent.length = 0');
  await page.key('Enter');
  await sleep(50);
  const movedSent = (await js('sent.slice()')).filter((t) => t !== 'open-thread');
  check(`the ${q.name} question ends when its message is hidden or the selection moves, and Enter then posts nothing`, !!id && !hidden && !hiddenSent.length && !!other && aimed && !moved && !movedSent.length, { id, hidden, hiddenSent, other, aimed, moved, movedSent });
}
await closeAll();

// The reported case: Delete on your own channel message, Tab to Keep,
// a narrower window hides the channel; Enter deletes nothing. The same
// for removing a preview.
// P1.5 and P1.6 joined: in the t3 look's Slack view a narrow window
// shows the keyboard's column (P1.5's rooms) and no rule moves the
// keyboard, so 760 keeps the channel there: the question or menu stays
// on its message, which is drawn, and is still open at 1440 again.
const drawn = (css) => js(`!!document.querySelector(${JSON.stringify(css)})?.getClientRects().length`);
for (const [name, key] of [['delete', 'D'], ['remove-preview', 'x']]) {
  await closeAll();
  await page.size(1440, 900);
  await sel('c-6.0');
  await press(key);
  await until(() => isOpen(name));
  await page.key('Tab');
  await page.size(760, 900);
  await sleep(100);
  const open = await isOpen(name);
  const line = await js(`[...document.getElementById('hints').children].map((e) => e.textContent.trim())`);
  if (t3) {
    const shown = await drawn('#c-6\\.0');
    await page.size(1440, 900);
    await sleep(100);
    const wide = await isOpen(name);
    await js('sent.length = 0');
    await page.key('Enter');
    await sleep(50);
    check(`the ${name} question on a channel message stays on it when 760 keeps the channel, and Enter on Keep posts nothing`, open && shown && line.some((h) => /Delete|Remove/.test(h)) && wide && !(await js('sent.slice()')).length, { open, shown, line, wide, sent: await js('sent.slice()') });
    continue;
  }
  await js('sent.length = 0');
  await page.key('Enter');
  await sleep(50);
  check(`the ${name} question on a channel message ends when 760 hides the channel, and Enter then posts nothing`, !open && !line.some((h) => /Delete|Remove/.test(h)) && !(await js('sent.slice()')).length, { open, line, sent: await js('sent.slice()') });
  await page.size(1440, 900);
}
await closeAll();

// Enter answers only on the focused button: with the focus off it, the
// key line offers the question's letter, and Enter posts nothing.
for (const [name, word] of [['delete', 'Delete'], ['remove-preview', 'Remove'], ['load-images', 'Load']]) {
  await closeAll();
  await layers.find((l) => l.name === name).open();
  await until(() => isOpen(name));
  const onYes = await js(`[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
  // Off the yes button, inside the question (the cursor never leaves an
  // open layer: page.js, cursorToTop): Shift+Tab to its last button, the
  // one that dismisses it.
  await page.key('Tab', { shift: true });
  const off = await js(`[...document.getElementById('hints').children].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
  await js('sent.length = 0');
  await page.key('Enter');
  await sleep(50);
  check(`the ${name} question: ↵ ${word} only while ${word} has the focus, y ${word} without it, and Enter off it posts nothing`, onYes.includes(`↵ ${word}`) && off.some((h) => h.startsWith(`y ${word}`)) && !off.includes(`↵ ${word}`) && !(await js('sent.slice()')).length, { onYes, off, sent: await js('sent.slice()') });
}
await closeAll();

// A question keeps the focus across a part update: Tab to its second
// button, a typing line arrives, Enter presses that button.
for (const [q, second] of [['remove-preview', 'Keep'], ['load-images', 'Trust'], ['hide', 'Everywhere'], ['delete', 'Keep']]) {
  await closeAll();
  await layers.find((l) => l.name === q).open();
  await until(() => isOpen(q));
  await page.key('Tab');
  const before = await js('document.activeElement.textContent.trim()');
  state.live = `Atlas is thinking ${q}...`;
  s.push('live');
  await until(() => js(`document.querySelector('.live')?.textContent.includes(${JSON.stringify(q)}) ?? true`));
  await sleep(150);
  const after = await js('document.activeElement.textContent.trim()');
  check(`the ${q} question keeps its focus on ${second} across an update`, before.startsWith(second) && after === before, { before, after });
}
await closeAll();

// The workspace menu while typing: i (or any key) closes it, and the
// digits typed in the box stay text.
await blur();
await page.click('#list .ws-pick');
await js('sent.length = 0');
await page.key('i');
const shut = !(await isOpen('workspaces'));
// He clicks into the box: a cursor no act of his moved holds his next key.
await page.click('#box');
await page.endHold();
for (const c of 'Meet at 2') await page.key(c);
check('the workspace menu closes on another key, and "Meet at 2" in the box is text', shut
  && (await js("document.getElementById('box').value")) === 'Meet at 2' && !(await js('sent.slice()')).length, { shut, box: await js("document.getElementById('box').value"), sent: await js('sent.slice()') });
await js("document.getElementById('box').value = ''");
// A field slk puts the cursor in while the menu is open (as the box does
// after a swap): its keys are its own, and a digit is text.
await blur();
await page.click('#list .ws-pick');
await until(() => isOpen('workspaces'));
await js("document.getElementById('box').focus()");
await js('sent.length = 0');
// The cursor moved by no act of his, under an open layer: the page says
// nothing of it, and his key is the menu's (the cursor is always inside
// the top layer at his act): nothing is typed in the box.
await page.key('2');
const wsKey = { notice: await js("document.body.innerText.match(/Keys held|slk moved|on its own|Go on/g) || []"), box: await js("document.getElementById('box').value"), sent: await js('sent.slice()'), open: await isOpen('workspaces'), cursor: await js("document.activeElement?.closest('.ws-menu') ? 'the menu' : document.activeElement?.id || document.activeElement?.tagName") };
console.log('INFO the workspace menu, the cursor put in the box by no act of his, then 2: ' + JSON.stringify(wsKey));
check('with the workspace menu open and the cursor put in the box by no act of his, the page says nothing of it, and at his 2 the cursor is in the menu, which stays open: nothing is typed in the box', !wsKey.notice.length && wsKey.box === '' && wsKey.cursor === 'the menu' && wsKey.open, wsKey);
await js("document.getElementById('box').value = ''");
await closeAll();

// A menu whose message or button a narrower window hides closes, and
// the next Enter does nothing; one still shown stays open.
for (const [name, open, of] of [
  ['more', async () => { await sel('c-1764927660.000100'); await press('M'); }, '#c-1764927660\\.000100'],
  ['commands', async () => { await blur(); await page.click('#chan-head .cmd-more'); }, '#chan-head .cmd-more'],
  ['react', async () => { await sel('c-1764927660.000100'); await press('r'); }, '#c-1764927660\\.000100'],
]) {
  await closeAll();
  await page.size(1440, 900);
  await open();
  const was = await until(() => isOpen(name));
  await page.size(760, 900);
  await sleep(100);
  const after = await isOpen(name);
  if (t3) {
    const shown = await drawn(of);
    await page.size(1440, 900);
    await sleep(100);
    const wide = await isOpen(name);
    check(`the ${name} menu of the channel at 1440 stays open when 760 keeps the channel, and at 1440 again`, was && after && shown && wide, { was, after, shown, wide });
    continue;
  }
  await js('sent.length = 0');
  await page.key('Enter');
  check(`the ${name} menu of the channel at 1440 closes when 760 hides the channel, and Enter then does nothing`, was && !after && !(await js('sent.slice()')).length, { was, after, sent: await js('sent.slice()') });
}
await closeAll();
await page.size(760, 900);
await sleep(100);
await sel(`m-${P}`);
// In the t3 look's Slack view the thread's column shows at 760 only once
// the keyboard is in it (P1.5's rooms), after sel's scroll ran: the
// second sel scrolls the message into view, as the reader sees it.
await frames();
await sel(`m-${P}`);
await press('M');
await until(() => isOpen('more'));
await page.size(1440, 900);
await sleep(100);
check("the thread's More menu stays open when the window widens", await isOpen('more'));
await closeAll();

// One message has its bar at a time, in either column: the mouse's
// while it is over a message and no menu is open; while a menu is open,
// only the menu's message.
const shownBars = () => js(`[...document.querySelectorAll('.msg > .acts')].filter((b) => getComputedStyle(b).display !== 'none').map((b) => b.parentElement.id)`);
const centre = (id) => js(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
for (const [col, picked] of [['thread', `m-${P}`], ['channel', 'c-1764927660.000100']]) {
  await closeAll();
  await sel(picked);
  const other = await js(`(() => { const a = document.getElementById(${JSON.stringify(picked)}); const all = [...a.closest('.stream-in').querySelectorAll('article.msg')].filter((m) => m !== a && !m.classList.contains('pending')); const r = a.closest('.stream-in').getBoundingClientRect(); return all.find((m) => { const b = m.getBoundingClientRect(); return b.top > r.top + 30 && b.bottom < r.bottom - 30; })?.id; })()`);
  const [x, y] = await centre(other);
  await page.mouse(x, y);
  await sleep(50);
  const hovering = await shownBars();
  await page.mouse(5, 5);
  await sleep(50);
  await sel(picked);
  await press('M');
  await until(() => isOpen('more'));
  const [x2, y2] = await centre(other);
  await page.mouse(x2, y2);
  await sleep(50);
  const menu = await shownBars();
  check(`in the ${col} column, the mouse's message alone has a bar, and with More open only More's message has one`,
    hovering.length === 1 && hovering[0] === other && menu.length === 1 && menu[0] === picked, { other, hovering, menu });
  await page.mouse(5, 5);
}
await closeAll();

// All keys is taller than a 900 px window: the keys scroll it, and the
// key line says so.
for (const w of [1440, 760]) {
  await closeAll();
  await page.size(w, 900);
  await blur();
  // At 760 the thread can take the column the keys were in: the reader
  // goes on with Esc first (page.js, the hold).
  await page.endHold();
  await press('?');
  await until(() => isOpen('all-keys'));
  const top = () => js("document.querySelector('.allkeys .panel').scrollTop");
  const tall = await js("(() => { const p = document.querySelector('.allkeys .panel'); return p.scrollHeight > p.clientHeight; })()");
  const hint = (await js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`)).includes('↑↓ Scroll');
  const steps = [];
  for (const k of ['ArrowDown', 'j', ' ', 'PageDown', 'End', 'k', 'PageUp', 'Home']) {
    await page.key(k);
    await sleep(30);
    steps.push(await top());
  }
  const lastSeen = await js("(() => { const p = document.querySelector('.allkeys .panel').getBoundingClientRect(); const g = [...document.querySelectorAll('.allkeys section')].at(-1).getBoundingClientRect(); return g.bottom <= p.bottom + 1; })()");
  await press('End');
  await sleep(30);
  const endSeen = await js("(() => { const p = document.querySelector('.allkeys .panel').getBoundingClientRect(); const g = [...document.querySelectorAll('.allkeys section')].at(-1).getBoundingClientRect(); return g.bottom <= p.bottom + 1; })()");
  const bottom = await js("(() => { const p = document.querySelector('.allkeys .panel'); return p.scrollHeight - p.clientHeight; })()");
  const ok = steps[0] === 40 && steps[1] === 80 && steps[2] > 80 && steps[4] === bottom && steps[5] === bottom - 40 && steps[6] < steps[5] && steps[7] === 0;
  check(`at ${w}x900, All keys opens at its top, ↓ j Space PgDn End scroll it down, k PgUp Home back up, and the key line says ↑↓ Scroll`, tall && hint && ok && !lastSeen && endSeen, { tall, hint, steps, bottom, lastSeen, endSeen });
  await press('Escape');
}
// All keys ends above the key line, which draws over every shade: its
// last rows would sit under it. At every size, a short window too.
const allKeysEnds = {};
for (const [w, h] of [[1440, 900], [1100, 640], [760, 900], [1440, 480]]) {
  await closeAll();
  await page.size(w, h);
  await blur();
  await press('?');
  await until(() => isOpen('all-keys'));
  allKeysEnds[`${w}x${h}`] = await js("[document.querySelector('.allkeys .panel').getBoundingClientRect().bottom, document.getElementById('keyline').getBoundingClientRect().top].map(Math.round)");
  await press('Escape');
}
check('All keys ends above the key line at 1440x900, 1100x640, 760x900 and 1440x480', Object.values(allKeysEnds).every(([bottom, top]) => bottom <= top), allKeysEnds);
await page.size(1440, 900);
await closeAll();

// A channel mention longer than the column breaks inside it at 600.
await closeAll();
await page.size(600, 900);
await sleep(100);
// The keyboard in the thread, so its column is the one shown (P1.5's
// rooms in the t3 look's Slack view).
await sel(`m-${P}`);
await frames();
const long = await js(`(() => { const p = document.getElementById('m-${P}').querySelector('.body p'); const b = document.createElement('button'); b.type = 'button'; b.className = 'mention'; b.dataset.channel = 'C9'; b.dataset.name = 'launch-retro-and-a-very-long-channel-name-for-the-postmortem'; b.textContent = '#launch-retro-and-a-very-long-channel-name-for-the-postmortem'; p.append(' ', b); const r = b.getBoundingClientRect(); const c = p.getBoundingClientRect(); const out = [Math.round(r.right), Math.round(c.right), Math.round(r.height)]; b.remove(); return out; })()`);
check('a long channel mention breaks inside its column at 600', long[0] <= long[1] && long[2] > 20, long);
await page.size(1440, 900);
await sleep(100);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

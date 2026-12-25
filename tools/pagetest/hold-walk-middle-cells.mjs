// The cells of "an act is judged at its ends" (page.js, judgeEnd) that
// put slk's commit or a second act inside his act: slk's commit between a
// press's pointerdown and its click, and inside a composition; a drop
// into a part slk changed; a press released off its control; a second
// key in the same frame as the first; slk's commit after his key's last
// event, before its end is judged; and the acts whose end leaves the
// cursor on the body: Esc in a box, its key line hint, a press on a
// message's text that selects nothing; slk's data while his button is down
// on what is no control; a press on a column's title or empty ground, and
// on empty ground outside the columns; at 760, his keys never go to the
// hidden channel; and his act that ends in a box puts slk's keyboard in
// the box's column. Invented content.
import { check, page, reset, caughtUp, reload, slkLook, said } from './holdwalk/table.mjs';
import { state, s, js, sel, until, openForm, P } from './layers/setup.mjs';
import { done, sleep } from './lib.mjs';

// drop drops a line of text at x, y, as a drag from outside the page ends.
const drop = async (x, y) => {
  const data = { items: [{ mimeType: 'text/plain', data: 'dropped words' }], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) await page.cdp('Input.dispatchDragEvent', { type, x, y, data });
  await page.ended();
};

const held = () => js('slk.holding()');
const keysIn = () => js('JSON.stringify(slk.keysIn())');
const posts = (n0, ...types) => s.posts.slice(n0).filter((p) => types.includes(p.type));
const centre = (selector) => js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const toast = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title || t.textContent).join('|')");
const OTHER = '1796299000.000100';
const otherThread = () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: '' }); };
const inReplyBox = async () => {
  await reset({ thread: true });
  await sel(`m-${P}`);
  await page.click('#box');
  await page.endHold();
};
const raw = (type, key, code, vk) => page.cdp('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: vk });
// startIn puts his cursor in box with slk's keyboard on the column of the
// message at. His own click into a box puts slk's keyboard in the box's
// column (page.js, followCursor), so the other column comes only by what
// is no act of his: at is selected, and a script puts the cursor in the
// box. At his next key the page takes the place as it is (W4), and
// slk's keyboard column is the box's: no start keeps the cursor in one
// column's box and slk's keyboard in the other past his first key.
const startIn = async (box, at, opts = {}) => {
  await reset({ thread: true, ...opts });
  await sel(at);
  // A focus while his last act is open is that act's: a move of the
  // pointer ends it (a hover, which puts the cursor nowhere), and the
  // focus comes once the hover is judged.
  await page.mouse(3, 3, false);
  await page.mouse(4, 4, false);
  await sleep(60);
  await js(`(document.querySelector(${JSON.stringify(box)}).focus(), 0)`);
  await page.blankKey();
  await page.endHold();
};

// slk's commit between his press's pointerdown and its click ends his
// act. His keys are in the reply box; slk puts another thread there
// while the button is down on a channel message's react button, which
// does not move: the click's request names the place of his press, slk
// refuses it as it has moved since, and the page says slk's words for
// that at the message ("slk moved; nothing was sent."). Nothing opens,
// and the page says nothing else. The words stay on the message, so the
// page is loaded again for the cells after.
{
  await inReplyBox();
  const n0 = s.posts.length;
  const r = await centre('[id="c-5.0"] button.react');
  await page.mouse(r[0], r[1], false);
  await page.untilClickActs(r);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
  otherThread();
  await caughtUp();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[0], y: r[1], button: 'left', clickCount: 1 });
  await page.ended();
  await sleep(150);
  const got = { said: await said(), opened: await js("slk.layers.filter((l) => l.open()).map((l) => l.name)"), sent: posts(n0, 'react').map((p) => p.type), stale: s.refusedStale.filter((b) => s.posts.indexOf(b) >= n0).map((b) => b.type), toast: await toast() };
  check('slk\'s commit between pointerdown and click on a control that did not move: the click\'s request names the place of his press, slk refuses it as stale, and the page says slk\'s words for that and nothing else; nothing opens',
    got.said.join('|') === 'slk moved; nothing was sent.' && !got.opened.length && got.sent.join() === 'react' && got.stale.join() === 'react', got);
  await reload();
}

// slk's commit inside a composition: the composition's text that comes
// after it is an act of its own. It goes into the box, which now replies
// to the other thread, and the page says nothing; his Enter sends none of
// it there the first time (the send guard, at the box), and the box
// keeps it.
{
  await inReplyBox();
  const n0 = s.posts.length;
  await page.cdp('Input.imeSetComposition', { text: '日本', selectionStart: 2, selectionEnd: 2 });
  await page.ended();
  otherThread();
  await caughtUp();
  await page.cdp('Input.insertText', { text: '日本' });
  await page.ended();
  await sleep(150);
  const during = { said: await said(), box: await js("document.getElementById('box').value") };
  await page.key('Enter');
  await sleep(200);
  const sent = posts(n0, 'reply').filter((p) => (p.text || '').includes('日本'));
  const after = { note: await js("(() => { const n = slk.boxes.find((x) => x.area.id === 'box')?.note; return n && n.getClientRects().length ? n.textContent : ''; })()"), box: await js("document.getElementById('box').value") };
  check('slk\'s commit inside a composition: what comes after it goes into the box and the page says nothing; his Enter sends nothing of it to the other thread the first time, says so at the box, and the box keeps it',
    !during.said.length && during.box.includes('日本') && !sent.length && /^Not sent: this box now replies to /.test(after.note) && after.box.includes('日本'), { during, sent, after });
}

// A drop into a part slk changed lands in the box he dropped on, and the
// page says nothing: the drop is his own act into that box.
{
  await reset({ thread: true });
  await sel('c-5.0');
  await page.click('#col-chan textarea');
  await page.endHold();
  otherThread();
  await caughtUp();
  await sleep(450);
  const r = await centre('#box');
  await drop(r[0], r[1]);
  await sleep(150);
  const got = { said: await said(), box: await js("document.getElementById('box').value"), chanBox: await js("document.querySelector('#col-chan textarea').value") };
  check('a drop into a part slk changed lands in the box he dropped on, in no other, and the page says nothing', !got.said.length && got.box.includes('dropped') && !got.chanBox.includes('dropped'), got);
}

// A press released off its control is his cancel: nothing at all.
{
  await reset({ thread: true });
  await sel('c-5.0');
  await page.click('#col-chan textarea');
  await page.endHold();
  const k0 = await keysIn();
  const n0 = s.posts.length;
  let r = await centre('[id="c-5.0"] button.react');
  const off = await js("(() => { const r = document.getElementById('channel').getBoundingClientRect(); return [Math.round(r.left + r.width * 0.9), Math.round(r.top + r.height * 0.97)]; })()");
  await page.mouse(r[0], r[1], false);
  await sleep(450);
  // The pointer resting on the message can move its buttons: where the
  // button is is read again once it rests, and the press goes there.
  r = await centre('[id="c-5.0"] button.react');
  await page.mouse(r[0], r[1], false);
  await page.untilClickActs(r);
  const onIt = await js(`!!document.elementFromPoint(${r[0]}, ${r[1]})?.closest('[id="c-5.0"] button.react')`);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
  await sleep(150);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: off[0], y: off[1], button: 'left', buttons: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: off[0], y: off[1], button: 'left', clickCount: 1 });
  await page.ended();
  await sleep(150);
  const got = {
    onIt, sent: s.posts.slice(n0).filter((p) => !['look', 'draft'].includes(p.type)).map((p) => p.type), held: await held(), toast: await toast(),
    keysIn: (await keysIn()) === k0, inBox: await js("document.activeElement === document.querySelector('#col-chan textarea')"), picker: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'),
  };
  check('a press released off its control does nothing: no request, no layer, no hold, no toast, the cursor and keysIn where they were',
    got.onIt && !got.sent.length && !got.held && !got.toast && got.keysIn && got.inBox && !got.picker.length, got);
}

// A second key in the same frame as the first: each is judged in turn
// (the first's end before the second's start), and neither holds.
{
  const twoKeys = async (sameFrame) => {
    await reset({ thread: true });
    await sel(`m-${P}`);
    await page.endHold();
    const from = await js("document.querySelector('#thread .msg.sel, #thread .msg[aria-selected=\"true\"]')?.id || slk.keyboardAt()");
    if (sameFrame) {
      await page.cdp('Runtime.evaluate', { expression: 'void 0' });
      await Promise.all([raw('rawKeyDown', 'k', 'KeyK', 75), raw('keyUp', 'k', 'KeyK', 75), raw('rawKeyDown', 'k', 'KeyK', 75), raw('keyUp', 'k', 'KeyK', 75)]);
      await page.ended();
    } else {
      await page.key('k');
      await page.key('k');
    }
    await sleep(150);
    return { held: await held(), at: await js('slk.keyboardAt()'), from };
  };
  const apart = await twoKeys(false);
  const together = await twoKeys(true);
  check('a second key in the same frame as the first: both act, as two keys apart do, and neither holds', !apart.held && !together.held && together.at === apart.at && apart.at !== apart.from, { apart: apart.held, together: together.held, same: together.at === apart.at });
}

// slk's commit after his key's last event and before its end is judged:
// the key's end is judged first (the flush), so what slk's commit moves
// is no act of his. His next key acts in the thread slk put there, and
// the page says nothing. The page is kept busy while the key and slk's
// data arrive, so both wait behind it.
{
  await reset({ thread: true });
  await sel(`m-${P}`);
  await page.endHold();
  const busy = page.cdp('Runtime.evaluate', { expression: '(() => { const t = performance.now(); while (performance.now() - t < 400); })()' });
  await sleep(50);
  const keys = page.blankKey();
  await sleep(50);
  otherThread();
  await busy;
  await keys;
  await caughtUp();
  await sleep(500);
  const before = await js("document.querySelector('#thread .msg.sel')?.id || ''");
  await page.key('j');
  await sleep(150);
  const got = { said: await said(), before, sel: await js("document.querySelector('#thread .msg.sel')?.id || ''"), root: await js("document.querySelector('#thread article.msg')?.id || ''"), at: await js('slk.keyboardAt()') };
  check('slk\'s commit right after his key, before its end is judged: the key\'s end comes first, his next key moves the selection in the thread slk put there, and the page says nothing',
    !got.said.length && got.root === `m-${OTHER}` && !!got.sel && got.sel !== got.before, got);
}

// Text with no key after his Esc in a box: the box keeps the cursor, the
// text goes into it, and Enter writes from it, whichever column's
// message was selected when the cursor came into the box. The first
// cell's reply box is one slk pointed at another thread in the cell
// above (and reset pointed back), with the cursor put in it by no act
// of his: its first send is refused once and says so (the send guard,
// page.js), and his second Enter writes.
for (const [name, box, at, col, type, pointed] of [
  ['the reply box, a channel message selected', '#box', 'c-5.0', 'thread', 'reply', true],
  ['the message box, a thread message selected', '#col-chan textarea', `m-${P}`, 'channel', 'send'],
  ['the reply box, a thread message selected', '#box', `m-${P}`, 'thread', 'reply'],
  ['the message box, a channel message selected', '#col-chan textarea', 'c-5.0', 'channel', 'send'],
]) {
  await startIn(box, at);
  const start = await js(`[document.activeElement === document.querySelector(${JSON.stringify(box)}), slk.col?.id]`);
  const n0 = s.posts.length;
  await page.key('Escape');
  await page.type('on it');
  await page.key('Enter');
  await sleep(200);
  await caughtUp();
  const got = { start, said: await said(), first: posts(n0, 'send', 'reply').map((p) => `${p.type} ${p.text}`) };
  const refused = got.said.some((w) => /^Not sent: this box now (replies|sends) to /.test(w));
  if (refused) {
    await page.key('Enter');
    await sleep(200);
    await caughtUp();
  }
  got.wrote = posts(n0, 'send', 'reply').map((p) => `${p.type} ${p.text}`);
  check(`his Esc in ${name}, then text with no key and Enter: slk's keyboard column is the box's, and it writes once, from that box${pointed ? '; slk had pointed this box elsewhere since he last took it, so its first Enter sends nothing and says the box now replies to this thread, and his second Enter writes' : ', at the first Enter'}`,
    start[0] && start[1] === col && refused === !!pointed && got.first.length === (pointed ? 0 : 1) && got.said.every((w) => /^Not sent: /.test(w)) && got.wrote.length === 1 && got.wrote[0] === `${type} on it`, got);
}

// A click on a thread message's text from the reply box (the cursor put
// there with a channel message selected) selects the message he clicked: his next
// Enter opens nothing of the channel's. He looks at the thread's first
// messages before it: the reply he sent two cells up took the thread to
// its end (box.js, send), where the message he clicks is above the view,
// and the row says what was under the point it pressed (aimed).
{
  await reset({ thread: true });
  await sel(`m-${P}`);
  await page.endHold();
  await startIn('#box', 'c-5.0');
  const target = await js(`(() => { const m = [...document.querySelectorAll('#thread article.msg')].find((x) => x.id !== 'm-${P}') || document.getElementById('m-${P}'); return m.id; })()`);
  const r = await centre(`[id="${target}"] .body p`);
  const aimed = await js(`document.elementFromPoint(${r[0]}, ${r[1]})?.closest('article.msg')?.id || ''`);
  await page.mouse(r[0], r[1], true);
  await sleep(150);
  const n0 = s.posts.length;
  const got = { aimed, selected: await js("document.querySelector('#thread .msg.sel, #thread article.msg[aria-selected=\"true\"]')?.id || ''"), col: await js('slk.col?.id'), held: await held() };
  await page.key('Enter');
  await sleep(200);
  got.opened = posts(n0, 'open-thread').map((p) => `${p.channel}/${p.thread}/${p.message}`);
  check('a click on a thread message\'s text from the reply box (the cursor put there with a channel message selected) selects that message, and Enter opens no channel message\'s thread',
    got.aimed === target && got.selected === target && got.col === 'thread' && !got.held && got.opened.every((o) => o.includes(P)), { target, ...got });
}

// A press on a message's text that selects nothing: the browser lets go
// of his box at its mousedown, and the press ends with the cursor on the
// body. Held 150 ms (the box's blur moves the text, so it is released off
// it) and dragged over the text to copy it, from the reply box with slk's
// keyboard column either way: nothing holds, the keys are in the
// message's column, and a drag leaves its text selected.
for (const [name, at, how] of [
  ['held 150 ms', `m-${P}`, 'held'],
  ['held 150 ms', 'c-5.0', 'held'],
  ['dragged over its text', `m-${P}`, 'drag'],
  ['dragged over its text', 'c-5.0', 'drag'],
]) {
  await startIn('#box', at);
  const from = await js('slk.col?.id');
  const r = await js(`(() => { const p = document.querySelector('#thread article.msg .body p'); const b = p.getBoundingClientRect(); return [Math.round(b.left + 4), Math.round(b.top + b.height / 2), Math.round(Math.min(b.right - 4, b.left + 120))]; })()`);
  await page.mouse(r[0], r[1], false);
  await page.untilClickActs(r);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
  if (how === 'drag') for (const x of [r[0] + 30, r[0] + 60, r[2]]) await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: r[1], button: 'left', buttons: 1 });
  else await sleep(150);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[2], y: r[1], button: 'left', clickCount: 1 });
  await page.ended();
  await sleep(150);
  const got = { from, held: await held(), text: await js("getSelection().toString().length"), keysIn: JSON.parse(await keysIn())?.part, col: await js('slk.col?.id'), toast: await toast() };
  check(`a press on a thread message's text ${name} from the reply box (slk's column the ${from}): nothing holds, his keys are in the thread${how === 'drag' ? ', and the text he dragged over is selected' : ''}`,
    !got.held && got.keysIn === 'thread' && got.col === 'thread' && !/moved/.test(got.toast) && (how !== 'drag' || got.text > 0), got);
  await page.endHold();
}

// The key line's Esc hint, pressed from the reply box, is his Esc: his
// keys go to slk's keyboard column, and nothing holds.
for (const at of [`m-${P}`, 'c-5.0']) {
  await startIn('#box', at);
  const from = await js('slk.col?.id');
  const r = await js("(() => { const e = [...document.querySelectorAll('#keyline button')].find((b) => /Esc/.test(b.textContent)); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left + Math.min(b.width / 2, 40)), Math.round(b.top + b.height / 2)]; })()");
  await page.mouse(r[0], r[1], true);
  await sleep(150);
  const got = { from, held: await held(), keysIn: JSON.parse(await keysIn())?.part, inBox: await js("document.activeElement === document.getElementById('box')") };
  check(`the key line's Esc pressed from the reply box (slk's column the ${from}): his keys go to the ${from}, and nothing holds`, !got.held && !got.inBox && got.keysIn === from, got);
  await page.endHold();
}

// write is his next write: i (unless a box has the cursor), text, Enter;
// it answers where it went.
const write = async () => {
  const n0 = s.posts.length;
  if (!(await js("document.activeElement?.tagName === 'TEXTAREA'"))) await page.key('i');
  await page.type('on it');
  await page.key('Enter');
  await sleep(250);
  await caughtUp();
  return posts(n0, 'send', 'reply').map((p) => `${p.channel}/${p.thread || ''}`);
};
const banner = async () => ((await page.banner())?.text || '').replace(/\n/g, ' / ');

// slk's data while his button is down on what is no control (a thread
// message's text, the thread's title), from the reply box, released 50
// or 500 ms later. The thread drawn again changes nothing: the release
// puts his keys in the thread he pressed, and his write goes there. With
// another thread put there the page says nothing of slk's move, and his
// press is refused once where what he pressed moved ("The page moved.
// Click again."). On the message's text the cursor stays in the reply
// box, which slk turned to the other thread: his write there is kept
// back once, the box saying where it would go (the send guard). On the
// title the press took the cursor out of the box: his i opens the box
// of the thread shown, and his write goes to it. Never to the channel.
for (const [what, selector] of [["a thread message's text", `#thread [id="m-${P}"] .body p`], ["the thread's title", '#head .chan']]) {
  for (const [change, push] of [['the thread drawn again', () => s.push('thread', { by: '' })], ['another thread put there', otherThread]]) {
    for (const ms of [50, 500]) {
      await startIn('#box', 'c-5.0');
      const from = await js('slk.col?.id');
      const r = await js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); const b = e.getBoundingClientRect(); return [Math.round(b.left + Math.min(20, b.width / 2)), Math.round(b.top + b.height / 2)]; })()`);
      await page.mouse(r[0], r[1], false);
      await page.untilClickActs(r);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
      await sleep(30);
      push();
      await caughtUp();
      await sleep(ms);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[0], y: r[1], button: 'left', clickCount: 1 });
      await page.ended();
      await sleep(200);
      await caughtUp();
      const notice = (words) => words.filter((w) => !/^The page moved\./.test(w));
      const got = { from, held: await held(), said: await said(), inBox: await js("document.activeElement === document.getElementById('box')") };
      got.wrote = await write();
      got.saidAfter = await said();
      got.note = await js("(() => { const n = slk.boxes.find((x) => x.area.id === 'box')?.note; return n && n.getClientRects().length ? n.textContent : ''; })()");
      if (change === 'the thread drawn again') {
        check(`slk's data while his button is down on ${what} (the thread drawn again, released after ${ms} ms), from the reply box: the page says nothing, and his write goes to the thread`,
          from === 'thread' && !got.held && !got.said.length && got.wrote.length === 1 && got.wrote[0] === `C1/${P}`, got);
      } else if (got.inBox) {
        check(`slk's data while his button is down on ${what} (another thread put there, released after ${ms} ms), from the reply box, the cursor still in it: the page says nothing of slk's move, and his write is not sent the first time: the box says where it would go`,
          from === 'thread' && !notice(got.said).length && !got.wrote.length && /^Not sent: this box now replies to .+\. Press Enter again to send\.$/.test(got.note), got);
        // His second Enter sends it, which empties the box for the cells after.
        await page.key('Enter');
        await sleep(250);
      } else {
        check(`slk's data while his button is down on ${what} (another thread put there, released after ${ms} ms), from the reply box, the press having taken the cursor out of it: the page says nothing of slk's move, his i opens the box of the thread shown, and his write goes to that thread`,
          from === 'thread' && !notice(got.said).length && !notice(got.saidAfter).length && !got.note && got.wrote.length === 1 && got.wrote[0] === `C1/${OTHER}`, got);
      }
      await page.endHold();
    }
  }
}

// slk's data while his button is down on a box, from a message selected
// with no box (the cursor on the body), the data that column drawn again:
// nothing he chose moved, so nothing holds, the release leaves the cursor
// in the box he pressed and slk's keyboard in its column, and his write
// goes there. The rest of the press is judged against where his keys were
// when it started (the selected message), never against the box his own
// mousedown put the cursor in.
for (const [sn, at] of [['a channel message', 'c-5.0'], ['a thread message', `m-${P}`]]) {
  for (const [bn, box, col, redraw, wrote] of [['the message box', '#col-chan textarea', 'channel', () => s.push('channel', { by: '' }), 'C1/'], ['the reply box', '#box', 'thread', () => s.push('thread', { by: '' }), `C1/${P}`]]) {
    for (const ms of [50, 500]) {
      await reset({ thread: true });
      await sel(at);
      await page.mouse(3, 3, false);
      await caughtUp();
      const startOk = await js(`document.activeElement === document.body && !!document.querySelector('[id="${at}"].sel')`);
      const r = await centre(box);
      await page.mouse(r[0], r[1], false);
      await page.untilClickActs(r);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0], y: r[1], button: 'left', clickCount: 1 });
      await sleep(30);
      redraw();
      await caughtUp();
      await sleep(ms);
      await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[0], y: r[1], button: 'left', clickCount: 1 });
      await page.ended();
      await sleep(200);
      await caughtUp();
      const got = { startOk, held: await held(), banner: await banner(), cursorInBox: await js(`document.activeElement === document.querySelector(${JSON.stringify(box)})`), col: await js("slk.col?.id || ''") };
      if (got.held) await page.endHold();
      got.wrote = await write();
      check(`slk's data while his button is down on ${bn}, from ${sn} selected with no box (that column drawn again, released after ${ms} ms): nothing holds, the cursor is in the box, slk's keyboard is in its column, and his write goes there`,
        startOk && !got.held && got.cursorInBox && got.col === col && got.wrote.length === 1 && got.wrote[0] === wrote, got);
      await page.endHold();
    }
  }
}

// A press on a column's title or its empty ground, from the box of the
// other column while slk's keyboard column is the one he presses in or
// not: his keys go to the column he pressed in, nothing holds, and his
// write goes there.
const groundOf = (id) => `(() => { const c = document.getElementById('${id}'); const s = c.closest('.stream') || c; const r = s.getBoundingClientRect(); return [Math.round(r.left + r.width * 0.9), Math.round(r.bottom - 6)]; })()`;
const titleOf = (selector) => `(() => { const b = document.querySelector('${selector}').getBoundingClientRect(); return [Math.round(b.left + 10), Math.round(b.top + b.height / 2)]; })()`;
for (const [what, find, start, box, at, place] of [
  ["the thread's title", titleOf('#head .chan'), 'the message box', '#col-chan textarea', 'c-5.0', `C1/${P}`],
  ["the thread's title", titleOf('#head .chan'), 'the reply box', '#box', 'c-5.0', `C1/${P}`],
  ["the thread's empty ground", groundOf('thread'), 'the reply box', '#box', 'c-5.0', `C1/${P}`],
  ["the channel's title", titleOf('#col-chan .chan'), 'the message box', '#col-chan textarea', `m-${P}`, 'C1/'],
  ["the channel's empty ground", groundOf('channel'), 'the message box', '#col-chan textarea', `m-${P}`, 'C1/'],
]) {
  await startIn(box, at);
  const from = await js('slk.col?.id');
  const r = await js(find);
  const under = await js(`(() => { const e = document.elementFromPoint(${r[0]}, ${r[1]}); return e ? e.tagName + '.' + (typeof e.className === 'string' ? e.className.split(' ')[0] : '') : ''; })()`);
  await page.mouse(r[0], r[1], true);
  await sleep(200);
  await caughtUp();
  const got = { from, under, held: await held(), keysIn: JSON.parse(await keysIn())?.part, col: await js('slk.col?.id') };
  if (got.held) await page.endHold();
  got.wrote = await write();
  check(`a press on ${what} from ${start} (slk's column the ${from}): nothing holds, and his write goes to the column he pressed in`,
    !got.held && got.wrote.length === 1 && got.wrote[0] === place, got);
  await page.endHold();
}

// At 760 the page shows the thread alone. An act that selects a message
// of the hidden channel (sel, as a jump to it would) ends with slk's
// keyboard in the thread, the column that shows; a press on the thread's
// title or its empty ground, and his Esc, keep his keys there, and his
// write goes to the thread. (The window narrowing, and his act that
// leaves the cursor in a box, move the keyboard to the column that shows
// too.) In the slk look (holdwalk/table.mjs, slkLook).
await slkLook(true);
await reload();
for (const [what, act] of [
  ["a press on the thread's title", async () => { const r = await js(titleOf('#head .chan')); await page.mouse(r[0], r[1], true); }],
  ["a press on the thread's empty ground", async () => { const r = await js(groundOf('thread')); await page.mouse(r[0], r[1], true); }],
  ['his Esc', () => page.key('Escape')],
]) {
  await reset({ thread: true, w: 760 });
  await sel('c-5.0');
  await caughtUp();
  await page.endHold();
  const from = await js("[slk.col?.id, !!slk.col?.closest('#col-chan, #col-main')?.getClientRects().length, document.activeElement?.tagName]");
  await act();
  await sleep(200);
  await caughtUp();
  const got = { from, held: await held(), col: await js('slk.col?.id'), shows: await js('!!slk.col?.closest("#col-chan, #col-main")?.getClientRects().length') };
  if (got.held) await page.endHold();
  got.wrote = await write();
  check(`at 760, a channel message selected leaves slk's keyboard in the thread, and ${what} keeps his keys there, never in the hidden column, and his write goes there`,
    from[0] === 'thread' && from[1] && from[2] === 'BODY' && !got.held && got.col === 'thread' && got.shows && got.wrote.length === 1 && got.wrote[0] === `C1/${P}`, got);
  await page.endHold();
}
await slkLook(false);
await reload();
await reset();

// His act that ends with his cursor in a box puts slk's keyboard in the
// box's column: a click into the box with a message of the other column
// selected (his Esc then leaves his keys in the box's column), a drop into
// the box, and a layer that gives the cursor back to the box (Ctrl+S's
// menu from the reply box, closed by Esc).
const agreed = async () => js("(() => { const a = document.activeElement; const c = a?.closest?.('#col-main') ? 'thread' : a?.closest?.('#col-chan') ? 'channel' : ''; return [a?.tagName === 'TEXTAREA' ? c : '', slk.col?.id]; })()");
for (const [box, at, col] of [['#box', 'c-5.0', 'thread'], ['#col-chan textarea', `m-${P}`, 'channel']]) {
  await reset({ thread: true });
  await sel(at);
  const before = await js('slk.col?.id');
  await page.click(box);
  await sleep(150);
  const got = { before, after: await agreed(), held: await held() };
  await page.key('Escape');
  await sleep(150);
  got.keysIn = JSON.parse(await keysIn())?.part;
  got.esc = await js('slk.col?.id');
  check(`a click into the ${col === 'thread' ? 'reply' : 'message'} box with a message of the other column selected puts slk's keyboard in the ${col}, and his Esc leaves his keys there`,
    before !== col && got.after[0] === col && got.after[1] === col && !got.held && got.keysIn === col && got.esc === col, got);
  await page.endHold();
}
{
  await reset({ thread: true });
  await sel('c-5.0');
  const r = await centre('#box');
  await drop(r[0], r[1]);
  await sleep(150);
  const got = { after: await agreed(), held: await held() };
  check('a drop into the reply box with slk\'s keyboard on the channel: when the box has the cursor, slk\'s keyboard is in the thread',
    !got.held && (got.after[0] === '' || got.after[1] === 'thread'), got);
  await page.endHold();
}
{
  await startIn('#box', 'c-5.0');
  const from = await agreed();
  await page.key('s', { ctrl: true });
  await sleep(200);
  const opened = await js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
  await page.key('Escape');
  await sleep(200);
  const got = { from, opened, after: await agreed(), held: await held() };
  check('a layer opened from the reply box (the cursor put there with a channel message selected) that gives the cursor back to it when Esc closes it leaves slk\'s keyboard in the thread',
    from[0] === 'thread' && from[1] === 'thread' && opened.length > 0 && got.after[0] === 'thread' && got.after[1] === 'thread' && !got.held, got);
  await page.endHold();
}

// A press on empty ground outside the columns (the channel list's) takes
// the cursor nowhere: the box keeps it, and nothing holds.
{
  await reset({ thread: true });
  await sel('c-5.0');
  await page.click('#box');
  await page.endHold();
  const r = await js("(() => { const c = document.getElementById('list'); if (!c?.getClientRects().length) return null; const b = c.getBoundingClientRect(); const x = Math.round(b.left + b.width * 0.5), y = Math.round(b.top + b.height * 0.8); const t = document.elementFromPoint(x, y); return t && !t.closest('button, a, input, textarea, select, label, summary, [role=\"button\"], .lrow') ? [x, y] : null; })()");
  const got = { point: r };
  if (r) {
    await page.mouse(r[0], r[1], true);
    await sleep(200);
    got.inBox = await js("document.activeElement === document.getElementById('box')");
    got.held = await held();
    got.wrote = await write();
  }
  check('a press on the channel list\'s empty ground from the reply box: the box keeps the cursor, nothing holds, and his write goes to the thread',
    !!r && got.inBox && !got.held && got.wrote.length === 1 && got.wrote[0] === `C1/${P}`, got);
  await page.endHold();
}

// In a column slk changed while his keys were in the other column's box,
// his first press acts, whatever it is on: a press on a message's author
// opens that author's profile card, asked of slk for the conversation or
// thread shown there now, the page says nothing, and its Esc closes the
// card.
for (const [box, at, what, change, col, name, target] of [
  ['#box', `m-${P}`, 'the channel to #launches', () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', 'view-apphome', 'view-drafts', 'view-activity', 'view-threads', { by: '' }); }, 'col-chan', /#launches/, 'C2/'],
  ['#col-chan textarea', 'c-5.0', 'the thread to another', otherThread, 'col-main', /Dario Whitlock/, `C1/${OTHER}`],
]) {
  await reset({ thread: true });
  await sel(at);
  await page.click(box);
  await caughtUp();
  await page.endHold();
  change();
  await caughtUp();
  await sleep(200);
  const first = await said();
  const author = () => js(`(() => { const e = [...document.querySelectorAll('#${col} article.msg > .main > .who .name')].find((n) => { const r = n.getBoundingClientRect(); return r.height && r.top > 0 && r.bottom < innerHeight; }); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left + Math.min(r.width / 2, 20)), Math.round(r.top + r.height / 2)]; })()`);
  const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
  const profiles = (n0) => posts(n0, 'profile').map((q) => `${q.channel}/${q.thread || ''}`);
  const press = async () => {
    const r = await author();
    const n0 = s.posts.length;
    await page.mouse(r[0], r[1], true);
    await sleep(300);
    await caughtUp();
    return { said: await said(), open: await open(), asked: profiles(n0) };
  };
  const firstPress = await press();
  await page.key('Escape');
  await sleep(250);
  await caughtUp();
  firstPress.afterEsc = { said: await said(), open: await open() };
  check(`slk changes ${what} while his keys are in ${box === '#box' ? 'the reply box' : 'the message box'}: the page says nothing, his first press on an author there opens the card, asked for what shows there now, and its Esc closes it`,
    !first.length && !firstPress.said.length && firstPress.open.includes('profile') && firstPress.asked.length === 1 && firstPress.asked[0] === target && !firstPress.afterEsc.said.length && !firstPress.afterEsc.open.length,
    { first, firstPress });
  await page.endHold();
}
await reset();

// A key while his button is down ends the press's landing, as its release
// would: from a selected thread message he presses down on a channel
// message's text, presses i and lets go. The press lands in the column he
// pressed in, so i opens the channel's box there; the release lands nothing
// more (the channel message is not selected), and nothing holds.
{
  await reset({ thread: true });
  await sel(`m-${P}`);
  const at = await js(`(() => { const e = document.querySelector('[id="c-5.0"] .body p'); const r = e.getBoundingClientRect(); return [Math.round(r.left + 20), Math.round(r.top + r.height / 2)]; })()`);
  const pickedBefore = await js("document.querySelector('#channel .msg.sel')?.id || ''");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await sleep(60);
  await page.key('i');
  await sleep(150);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await sleep(250);
  await caughtUp();
  const got = { held: await held(), inBox: await js("document.activeElement === document.querySelector('#col-chan textarea')"), col: await js('slk.col?.id'), picked: await js("document.querySelector('#channel .msg.sel')?.id || ''"), pickedBefore };
  check("i while his button is down on a channel message's text, from a selected thread message: i opens the channel's box, slk's keyboard is in the channel, and the release selects nothing",
    !got.held && got.inBox && got.col === 'channel' && got.picked === pickedBefore, got);
  await page.endHold();
}

// A form slk opens over his box, with nothing else changed: he ends that
// hold, and his Esc closes the form and holds nothing; the cursor is back
// in his box, and his keys are where he put them (gate 9 (b), its
// simplest case).
{
  const answer = state.answer;
  state.answer = (b) => {
    if (b.type !== 'form-close') return answer?.(b) || false;
    state.form = '';
    state.outcomes.push([b.id, 'done']);
    s.push('form', 'outcomes', { by: b.id });
    return true;
  };
  for (const [what, enter, box] of [
    ['the message box', async () => { await sel('c-5.0'); await page.click('#col-chan textarea'); }, '#col-chan textarea'],
    ['the reply box, clicked', async () => { await sel('c-5.0'); await page.click('#box'); }, '#box'],
    ['the reply box, by i', async () => { await sel(`m-${P}`); await page.key('i'); }, '#box'],
  ]) {
    await reset({ thread: true });
    await enter();
    await caughtUp();
    await page.endHold();
    const was = await keysIn();
    openForm();
    await until(() => js("slk.layers.some((l) => l.name === 'form' && l.open())"), 2000);
    await page.key('Escape');
    await sleep(300);
    await caughtUp();
    const got = { said: await said(), open: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'), inBox: await js(`document.activeElement === document.querySelector(${JSON.stringify(box)})`), keysIn: await keysIn(), was };
    check(`a form slk opens over ${what}, nothing else changed: his Esc closes it, the page says nothing of slk moving, and the cursor is back in the box`,
      !got.said.length && !got.open.length && got.inBox && got.keysIn === was, got);
  }
  // Gate 9 (b): slk closes the thread under the form it opened over his
  // reply box and opens the same thread again: his Esc closes the form
  // and the page says nothing of slk moving.
  {
    await reset({ thread: true });
    await sel(`m-${P}`);
    await page.key('i');
    await caughtUp();
    await page.endHold();
    const was = await keysIn();
    openForm();
    await until(() => js("slk.layers.some((l) => l.name === 'form' && l.open())"), 2000);
    state.thread = false;
    s.push('head', 'thread', 'box');
    await caughtUp();
    state.thread = true;
    s.push('head', 'thread', 'box');
    await caughtUp();
    await page.click('.form-shade textarea').catch(() => {});
    await page.key('Escape');
    await sleep(300);
    await caughtUp();
    const got = { said: await said(), open: await js('slk.layers.filter((l) => l.open()).map((l) => l.name)'), keysIn: await keysIn(), was };
    check('slk closes the thread under a form it opened over his reply box and opens the same thread again: his Esc closes the form, and the page says nothing of slk moving',
      !got.said.length && !got.open.length && got.keysIn === was, got);
  }
  state.answer = answer;
}
await reset();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

// The notice that slk stopped (stream.js): when the page's slk quits, the
// page says so at once; the notice moves no control as it shows or goes; a
// press where it shows lands on it, not on the control it hides, and a
// press on that control within the still time after it goes is refused; a key that acts while it shows sends slk nothing, and
// nothing it held back reaches slk once slk is back; when slk answers at
// the same address again the notice goes and the page catches up, from
// the same slk (the stream broke) and from another (slk started again,
// which holds his keys); an
// address that answers as something else says so; the notice is one line,
// clear of the window's sides and of the header's lower edge, in a wide
// window and a narrow one.
//
// The notice that slk was updated (stream.js): a slk that comes back as
// the build the page loaded says nothing; one that comes back as another
// build shows the notice, with its words and one button, Reload page,
// where the notice that slk stopped sits and in its shape; the page never
// reloads by itself and keeps working; what he wrote in a box stays, the
// cursor with it; the notice is hidden while his keys are held, while he
// types in a box under it and while slk is stopped; it is one line in a
// narrow window, clear of the window's sides; Reload page loads the page
// of the new build, and what he wrote in the reply box is there again.
//
// Run on lib.mjs's stub and headless Chrome, slk's quit played by closing
// the stub's server; every name is invented.
//
//   node tools/pagetest/stream.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const fx = (n) => fs.readFileSync(fixture('threadstate', 'agent-waits', `${n}.html`), 'utf8');
const outcomes = [];
// drafted is the reply box's draft as slk has it: the last one written.
let drafted = '';
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box', 'channel'].map((n) => [n, () => base(n)])),
  ...Object.fromEntries(['box', 'head', 'thread', 'pinned', 'thread-state'].map((n) => [n, () => fx(n)])),
  box: () => fx('box').replace('data-draft=""', `data-draft="${esc(drafted)}"`),
  outcomes: () => '<div>' + outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
};
const slkLike = (build, process) => stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  build,
  process,
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'draft') drafted = b.text;
    outcomes.push([b.id, 'done']);
  },
});
const s = await slkLike();
const port = Number(new URL(s.url).port);

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const notice = () => js(`(() => {
  const n = document.getElementById('stream-down');
  if (!n || n.hidden || !n.getClientRects().length) return null;
  const r = n.getBoundingClientRect();
  const under = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { text: n.textContent, takesPress: n === under || n.contains(under) };
})()`);
// controls is where every control of the page is, by its place in the
// page's order.
const controls = () => js(`JSON.stringify([...document.querySelectorAll('button, a[href], [data-action], input, textarea, select, [tabindex]')].filter((e) => e.getClientRects().length && e.id !== 'stream-down' && !e.closest('#page-updated')).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(','); }))`);
// updated is the notice that slk was updated, as notice is the one that
// it stopped; shapeOf is where a notice sits and how it is drawn.
const updated = () => js(`(() => {
  const n = document.getElementById('page-updated');
  if (!n || n.hidden || !n.getClientRects().length) return null;
  const r = n.getBoundingClientRect();
  const under = document.elementFromPoint(r.left + 6, r.top + r.height / 2);
  const b = [...n.querySelectorAll('button')].map((e) => { const q = e.getBoundingClientRect(); return { says: e.textContent, at: [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)] }; });
  const words = document.createRange();
  words.selectNodeContents(n.firstChild);
  return { text: [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.textContent).join(''), buttons: b, takesPress: n === under || n.contains(under), box: [r.left, r.top, r.right, r.bottom].map(Math.round), lines: words.getClientRects().length };
})()`);
// sides is how far a notice is from the window's left and right edges.
const sides = (id) => js(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return [Math.round(r.left), Math.round(document.documentElement.clientWidth - r.right)]; })()`);
// offMessages rests the pointer on the window's top left corner, so a
// picture shows no message's toolbar.
const offMessages = () => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 3, y: 3 });
const shapeOf = (id) => js(`(() => {
  const n = document.getElementById('${id}');
  const r = n.getBoundingClientRect();
  const c = getComputedStyle(n);
  return JSON.stringify({ top: Math.round(r.top), middle: Math.round(r.left + r.width / 2), edge: c.border, corner: c.borderRadius, ground: c.backgroundColor, ink: c.color, face: c.font, pad: c.padding });
})()`);
// fit is how the notice sits: the lines its words take, how far it is
// from the window's left and right edges, its lower edge, and the lower
// edge of each header that shows.
const fit = () => js(`(() => {
  const n = document.getElementById('stream-down');
  const r = n.getBoundingClientRect();
  const words = document.createRange();
  words.selectNodeContents(n);
  return {
    lines: new Set([...words.getClientRects()].map((q) => Math.round(q.top))).size,
    sides: [Math.round(r.left), Math.round(document.documentElement.clientWidth - r.right)],
    bottom: Math.round(r.bottom),
    heads: [...document.querySelectorAll('header.head')].filter((h) => h.getClientRects().length).map((h) => Math.round(h.getBoundingClientRect().bottom)),
  };
})()`);
// fits: one line, 24 px or more of the window left at each side (nearer,
// slivers of what lies under it show past its ends), and ending above
// every header's lower edge, so it reaches over no row under a header.
const fits = (f) => f.lines === 1 && f.sides.every((v) => v >= 24) && f.heads.length > 0 && f.heads.every((h) => f.bottom <= h);
const toasts = () => js(`[...document.querySelectorAll('.toast')].filter((t) => t.getClientRects().length).map((t) => t.textContent.trim())`);
const actions = (server, type) => server.posts.filter((p) => p.type === type);

// ---------- slk runs ----------
check('the stub shows the pinned thread', await until(() => js(`!!document.querySelector('#thread > .msgs article')`)));
await page.asReader('slk.pinned?.view?.("thread"), true');
await sleep(200);
await page.asReader("(slk.pinnedList?.leave?.(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
await sleep(200);
await page.endHold();
check('while slk runs, no notice', (await notice()) === null, await notice());
// A control of the page's own under where the notice shows, which the
// reader's pointer rests on: the press rule counts it as any control.
await js(`(() => {
  const b = document.createElement('button');
  b.id = 'under-notice'; b.type = 'button'; b.textContent = 'Under the notice';
  b.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);width:120px;height:20px;z-index:10;font-size:11px';
  b.addEventListener('click', () => { window.underPressed = (window.underPressed || 0) + 1; });
  document.getElementById('frame').append(b);
  return true;
})()`);
await sleep(600);
const under = await js(`(() => { const r = document.getElementById('under-notice').getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
const before = await controls();
const toggled = await js(`(() => {
  const n = document.getElementById('stream-down');
  if (!n) return false;
  const at = () => JSON.stringify([...document.querySelectorAll('button, a[href], [data-action], input, textarea, select, [tabindex]')].filter((e) => e.getClientRects().length && e !== n).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  const was = at();
  n.textContent = 'x'; n.hidden = false;
  const shown = at();
  n.hidden = true;
  return was === shown && was === at();
})()`);
check('the notice showing or going, alone, moves no control', toggled);

// ---------- slk quits ----------
const server = [...s.streams][0]?.socket?.server;
check('the stub\'s server is found through its stream', !!server);
for (const r of s.streams) r.socket.destroy();
server.close();
server.closeAllConnections?.();
// What answers at slk's address while slk is gone: a port that takes the
// connection and never answers, so a request the page sent would arrive.
const held = [];
const hung = net.createServer((c) => {
  let first = '';
  c.on('data', (d) => {
    first += d;
    const line = first.split('\r\n')[0];
    if (line && !held.some((h) => h.c === c)) held.push({ c, line });
  });
  c.on('error', () => {});
});
await new Promise((r) => hung.listen(port, '127.0.0.1', r));
check('slk gone: the notice shows within 2 s', await until(async () => !!(await notice()), 2000), await notice());
const shown = await notice();
check('the notice says slk stopped and that nothing is sent', /^slk stopped\./.test(shown?.text || '') && /nothing you press is sent/.test(shown?.text || ''), shown);
check('a press where the notice shows lands on the notice, as on the hold\'s banner', shown && shown.takesPress, shown);
const onUnder = await js(`(() => { const e = document.elementFromPoint(${under[0]}, ${under[1]}); return e?.id || e?.tagName; })()`);
check('the control the notice came over is not under the pointer any more', onUnder === 'stream-down', onUnder);
await page.refusedPress('a press on the notice, which does nothing');
await page.mouse(under[0], under[1], true);
await sleep(150);
check('a press on the notice does not reach the control under it', !(await js('window.underPressed || 0')), await js('window.underPressed || 0'));
await page.asReader("(document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
await sleep(100);
check('no control moved as the notice showed', (await controls()) === before);
const downShape = await shapeOf('stream-down');
await page.shot(`stream-down-${look}.png`);

// ---------- a key that acts while slk is gone ----------
if (look === 't3') {
  const sentBefore = held.filter((h) => /^POST /.test(h.line)).length;
  await page.key('e'); // Settle, on the open pinned thread
  await sleep(1200);
  const posted = held.filter((h) => /^POST /.test(h.line)).slice(sentBefore);
  check('e while the notice shows sends slk nothing', posted.length === 0, posted.map((h) => h.line));
  const said = await toasts();
  check('e says nothing was sent', said.some((t) => t.includes('slk is not running, so nothing was sent.')), said);
}

// ---------- the notice fits a wide window and a narrow one ----------
for (const w of [1440, 520]) {
  await page.size(w, 900);
  const f = await fit();
  check(`${w} px: the notice is one line, 24 px or more from each side of the window, and ends above the header's lower edge`, fits(f), f);
  if (w === 520) await page.shot(`stream-down-narrow-${look}.png`);
}
await page.size(1440, 900);

// ---------- slk is back at the same address ----------
for (const h of held) h.c.destroy();
hung.close();
await new Promise((r) => setTimeout(r, 100));
// front puts the stub t at slk's address, behind a pipe; its quit ends
// both, as slk quitting does.
const front = async (t) => {
  const piped = [];
  const back = net.createServer((c) => {
    const up = net.connect(Number(new URL(t.url).port), '127.0.0.1');
    piped.push(c, up);
    c.pipe(up).pipe(c);
    c.on('error', () => up.destroy());
    up.on('error', () => c.destroy());
  });
  await new Promise((r) => back.listen(port, '127.0.0.1', r));
  return {
    async quit() {
      const server = [...t.streams][0]?.socket?.server;
      back.close();
      for (const c of piped) c.destroy();
      server?.close();
      server?.closeAllConnections?.();
      await new Promise((r) => setTimeout(r, 100));
    },
  };
};
// The same slk answers again: the stream broke and slk never stopped. The
// page has every commit of it, so it asks for nothing and holds no keys,
// and the still rule alone keeps a press off the control the notice hid.
const again = await slkLike(undefined, s.process);
let fronted = await front(again);
check('the same slk back: the notice goes', await until(async () => (await notice()) === null, 4000), await notice());
await sleep(50);
const waits = await js(`slk.holding() ? 'held' : slk.clickWaits(${under[0]}, ${under[1]})`);
check('the same slk back: the control the notice hid takes no press right after the notice goes: it is new to the pointer and a press on it waits', waits > 150, waits);
check('the same slk back: the page shows the thread', await until(() => js(`!!document.querySelector('#thread > .msgs article')`), 2000));
await sleep(1000);
check('nothing held back reaches slk once it is back', actions(again, 'settle-thread').length === 0, again.posts.map((p) => p.type));

// Another slk answers: slk started again. The page takes its snapshot
// whatever the two commit numbers are (here both are 1), and holds his
// keys ("slk restarted."), under which nothing but the hold's banner
// takes a press.
await fronted.quit();
check('slk gone a second time: the notice shows', await until(async () => !!(await notice()), 2000), await notice());
const s2 = await slkLike();
fronted = await front(s2);
check('another slk back: the notice goes', await until(async () => (await notice()) === null, 4000), await notice());
check('another slk back: his keys are held because slk restarted', await until(async () => JSON.parse((await page.holdSig()) || '{}').cause === 'slkRestarted', 4000), await page.holdSig());
await js("(document.getElementById('under-notice').remove(), true)");
check('another slk back: the page shows the thread again', await until(() => js(`!!document.querySelector('#thread > .msgs article')`), 2000));
await page.endHold();
if (look === 't3') {
  await page.asReader("(document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
  await page.key('e');
  check('slk back: e sends again', await until(async () => actions(s2, 'settle-thread').length === 1, 2000), s2.posts.map((p) => p.type));
}

// ---------- slk comes back as another build ----------
check('slk back as the build the page loaded: no notice that it was updated', (await updated()) === null, await updated());
await js('(window.sameDocument = true)');
// He writes in the reply box, and slk is replaced by another build under him.
await sleep(400);
const heldBefore = await page.endHold();
await page.click('#box');
await page.type('half a thought');
const boxNow = () => js(`(() => { const b = document.getElementById('box'); return { value: b.value, active: document.activeElement?.id || document.activeElement?.tagName, disabled: b.disabled, readOnly: b.readOnly, shown: !!b.getClientRects().length, holding: slk.holding(), banner: document.getElementById('held')?.dataset.cause || '' }; })()`);
check('he writes in the reply box', (await boxNow()).value === 'half a thought', { ...(await boxNow()), heldBefore });
check('slk has it as a draft', await until(async () => drafted === 'half a thought', 3000), drafted);
await fronted.quit();
check('slk gone again: the notice that it stopped shows', await until(async () => !!(await notice()), 2000), await notice());
const newBuild = 'fedcba9876543210';
const s3 = await slkLike(newBuild);
fronted = await front(s3);
// slk restarted with his cursor in a box, so the page holds his keys
// (page.js, the hold): everything but the hold's banner and the key line
// takes no press, so the notice is hidden for as long. What he wrote
// stays; when he goes on, the cursor is in the box again and the notice
// shows.
await until(() => js('slk.holding()'), 4000);
const heldNow = await js('slk.holding()');
check('slk restarted under his cursor: what he wrote is still in the box', (await boxNow()).value === 'half a thought', await boxNow());
check('slk restarted under his cursor: his keys are held', heldNow, await boxNow());
if (heldNow) {
  // Long enough for slk's first change, which names its build, to come.
  await sleep(400);
  check('while his keys are held the notice is hidden', (await updated()) === null, await updated());
  // A write the restart refused says so in the key line for a few
  // seconds: the pictures are of the page once that has gone.
  await until(async () => !(await toasts()).length, 8000);
  await page.shot(`page-updated-keys-held-${look}.png`);
}
await page.endHold();
check('he goes on: the cursor is in the box again, with what he wrote', (await boxNow()).active === 'box' && (await boxNow()).value === 'half a thought', await boxNow());
check('slk back as another build: the notice that it was updated shows', await until(async () => !!(await updated()), 4000), await updated());
const up = await updated();
check('it says slk was updated, and no more', up?.text === 'slk was updated.', up);
check('it has one button, Reload page', up?.buttons.length === 1 && up.buttons[0].says === 'Reload page', up?.buttons);
check('a press on its words lands on it', !!up?.takesPress, up);
check('the notice that slk stopped is gone', (await notice()) === null, await notice());
const upShape = await shapeOf('page-updated');
check('it sits where the notice that slk stopped sits, in its shape', upShape === downShape, { updated: upShape, stopped: downShape });
const alone = await js(`(() => {
  const n = document.getElementById('page-updated');
  const at = () => JSON.stringify([...document.querySelectorAll('button, a[href], [data-action], input, textarea, select, [tabindex]')].filter((e) => e.getClientRects().length && !n.contains(e)).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  const shown = at();
  n.hidden = true;
  const gone = at();
  n.hidden = false;
  return shown === gone && shown === at();
})()`);
check('the notice showing or going, alone, moves no control', alone);
await until(async () => !(await toasts()).length, 8000);
await offMessages();
await page.shot(`page-updated-box-in-use-${look}.png`);
await page.type(' goes on');
check('he writes on while it shows', (await js("document.getElementById('box').value")) === 'half a thought goes on');
check('slk has what he wrote as a draft', await until(async () => drafted === 'half a thought goes on', 3000), drafted);
await sleep(1200);
check('the page did not reload by itself', (await js('window.sameDocument === true')) === true);
check('the notice stays', !!(await updated()));
await page.endHold();
await page.asReader("(document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
await sleep(100);
await page.shot(`page-updated-${look}.png`);
if (look === 't3') {
  await page.key('e');
  check('the page keeps working: e sends to the new slk', await until(async () => actions(s3, 'settle-thread').length === 1, 2000), s3.posts.map((p) => p.type));
}
check('the notice still stays', !!(await updated()));

// A box of the page's own under where the notice shows: while he types
// in it the notice is hidden.
await js(`(() => {
  const f = document.createElement('textarea');
  f.id = 'field-under-notice';
  f.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);width:200px;height:22px;z-index:10';
  document.getElementById('frame').append(f);
  return true;
})()`);
check('a box under it he does not type in: the notice stays', !!(await updated()));
await page.asReader("(document.getElementById('field-under-notice').focus(), true)");
check('he types in a box under the notice: the notice is hidden', await until(async () => (await updated()) === null, 1000), await updated());
await page.type('seen as typed');
await offMessages();
await page.shot(`page-updated-typing-under-${look}.png`);
check('what he types there shows in it', (await js("document.getElementById('field-under-notice').value")) === 'seen as typed' && (await js("document.elementFromPoint(innerWidth / 2, 24)?.id")) === 'field-under-notice', await js("document.elementFromPoint(innerWidth / 2, 24)?.id"));
await page.asReader("(document.getElementById('field-under-notice').blur(), slk.focusColumn(document.getElementById('thread')), true)");
check('he leaves that box: the notice is back', await until(async () => !!(await updated()), 1000), await updated());
await js("(document.getElementById('field-under-notice').remove(), true)");

// In a narrow window it is the one line it is in a wide one, clear of
// the window's sides.
const wide = await updated();
for (const w of [760, 520]) {
  await page.size(w, 900);
  const narrow = await updated();
  check(`in a ${w} px window the notice is one line, as tall as in a wide one, its button with it`, !!narrow && narrow.lines === 1 && narrow.box[3] - narrow.box[1] === wide.box[3] - wide.box[1] && narrow.buttons.length === 1, { narrow, wide });
  // Nearer the window's sides than this, slivers of what lies under it
  // show past its ends.
  check(`in a ${w} px window it leaves 24 px or more of the window at each side`, (await sides('page-updated')).every((v) => v >= 24), await sides('page-updated'));
  if (w === 520) {
    await offMessages();
    await sleep(100);
    await page.shot(`page-updated-narrow-${look}.png`);
  }
}
await page.size(1440, 900);

// slk names the build the page loaded again (the update taken back): the
// notice goes; the other build again: it is back.
s3.build = s.build;
s3.push('outcomes');
check('slk is the build the page loaded again: the notice goes', await until(async () => (await updated()) === null, 2000), await updated());
// It is gone for longer than a frame: the page measures what left at its
// next frame, and a notice back before that never left.
await sleep(200);
await page.shot(`page-updated-taken-back-${look}.png`);
// Reload page comes under the pointer as the notice shows: a press there
// waits the still time, as on any control that came into sight, so no
// click meant for what was there reloads the page. The page itself reads
// how long, at the first frame the press rule has measured the button
// (a frame or more after it shows), and how long after it showed that
// was: on a busy machine an answer asked for from here comes after much
// of the still time has passed.
await js(`(window.__back = new Promise((done) => {
  const end = performance.now() + 15000;
  let shown = 0;
  const tick = () => {
    const now = performance.now();
    const n = document.getElementById('page-updated');
    const b = n && !n.hidden && n.querySelector('button');
    if (b) {
      shown ||= now;
      const q = b.getBoundingClientRect();
      const at = [Math.round(q.left + q.width / 2), Math.round(q.top + q.height / 2)];
      const waits = slk.clickWaits(at[0], at[1]);
      if (waits > 0 || now - shown > 1000) return done({ at, waits, after: now - shown });
    } else shown = 0;
    if (now > end) return done(null);
    requestAnimationFrame(tick);
  };
  tick();
}), true)`);
s3.build = newBuild;
s3.push('outcomes');
const back = await js('window.__back');
check('slk is the other build again: the notice is back', !!back && !!(await updated()), [back, await updated()]);
const reloadAt = back?.at || [0, 0];
// The still time (400 ms) counts from when the page first measured it
// there: what is left of it and what has passed since it showed make up
// most of it or more.
check('Reload page is new to the pointer as the notice shows: a press where it came waits the still time', back?.waits > 0 && back.waits + back.after >= 350, { back, held: await js('slk.holding()') });
check('once it has been still that long a press on Reload page acts', await until(async () => (await js(`slk.clickWaits(${reloadAt[0]}, ${reloadAt[1]})`)) === 0, 1000), await js(`slk.clickWaits(${reloadAt[0]}, ${reloadAt[1]})`));

// slk stops while the notice shows: the notice that slk stopped has the
// place, and when slk is back the other returns.
await fronted.quit();
check('slk gone while it shows: the notice that slk stopped shows', await until(async () => !!(await notice()), 2000), await notice());
check('slk gone while it shows: it is hidden', (await updated()) === null, await updated());
await page.shot(`stream-down-over-updated-${look}.png`);
await page.size(520, 900);
await offMessages();
await sleep(100);
await page.shot(`stream-down-over-updated-narrow-${look}.png`);
await page.size(1440, 900);
const s4 = await slkLike(newBuild);
fronted = await front(s4);
check('slk back: the notice that slk stopped goes', await until(async () => (await notice()) === null, 4000), await notice());
// This restart holds his keys, and the notice is hidden for as long
// (above): he goes on.
await until(() => js('slk.holding()'), 3000);
await page.endHold();
check('slk back: the notice that it was updated returns', await until(async () => !!(await updated()), 4000), await updated());

// Reload page loads the new build's page, and the reply box has his words.
await page.endHold();
const at = (await updated()).buttons[0].at;
// (Not page.mouse, which asks the page a question after the press: this
// press takes the page away.)
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 1 });
check('Reload page loads the page again', await until(() => js('window.sameDocument !== true && document.readyState === "complete" && typeof slk !== "undefined" && !!slk.chosen?.()').catch(() => false), 4000));
check('the page of the new build names that build', (await js(`document.querySelector('meta[name="build"]')?.content`)) === newBuild);
await sleep(600);
check('the page of the new build shows no notice', (await updated()) === null && (await notice()) === null, [await updated(), await notice()]);
check('what he wrote in the reply box is there again', await until(async () => (await js("document.getElementById('box').value")) === 'half a thought goes on', 2000), await js("document.getElementById('box').value"));

// ---------- the address answers, but not as slk ----------
await fronted.quit();
const other = http.createServer((req, res) => {
  res.statusCode = 404;
  res.end();
});
await new Promise((r) => other.listen(port, '127.0.0.1', r));
check('an address that answers as something else: the notice says to open the page again', await until(async () => /no longer answers at this address/.test((await notice())?.text || ''), 4000), await notice());
check('it says to open the page again from slk', (await notice())?.text === 'slk no longer answers at this address. Open the page again from slk.', await notice());
for (const w of [1440, 520]) {
  await page.size(w, 900);
  const f = await fit();
  check(`${w} px: that notice is one line too, 24 px or more from each side of the window, and ends above the header's lower edge`, fits(f), f);
  if (w === 520) await page.shot(`stream-gone-narrow-${look}.png`);
}
await page.size(1440, 900);
other.close();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

// A part slk changed that he has not approved: his keys in one column's
// box, slk changes the other column (the thread to another, the channel
// to #launches), and he ends that hold from the box ("The page stops
// again when your keys go there"). Then, one per cell, he presses one
// control of the changed column: every button, link, summary, time,
// select, author name, message text, title and box of it on screen, and
// those the bar of each of its messages shows under the pointer. And for
// each layer a press on a message of that column opens (React's emoji
// picker, More, the author's profile card, and any other), opened before
// slk's change: every item of it, pressed after the change and the hold
// he ends. At 1440 and 760, from each box that shows.
// The oracle, for every cell: no request of any kind leaves the page
// before a hold (the page's own reads and saves, posted with no act,
// aside), and that hold names the changed part (its name on the banner)
// with a true cause (what changed under a layer when one was open, else
// slk's move). At 760 one column shows. In the t3 look it is the
// keyboard's (picker.css): from the reply box the channel is not on
// screen, and that start is listed, not walked; from the message box the
// thread slk puts takes the one column and his keys, with a hold that
// names it. He has no hold to end from the box there, and ending that one
// approves the thread, so each press comes while it stands, on each
// control that shows (the hold makes the page inert: the pointer shows no
// message's bar). In the slk look the thread covers the channel, and both
// starts are listed. Invented content.
import { check, page, reset, caughtUp } from './holdwalk/table.mjs';
import { state, s, js, sel, until, P } from './layers/setup.mjs';
import { done, sleep, deadlineIn } from './lib.mjs';

deadlineIn(2_400_000);
state.refuse = () => false;
const OTHER = '1796299000.000100';
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const quiet = ['seen', 'draft', 'typing', 'mark', 'read'];
const held = () => js('slk.holding()');
const bannerText = async () => ((await page.banner())?.text || '').replace(/\n/g, ' / ');
const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const asked = (n0) => s.posts.slice(n0).filter((p) => !quiet.includes(p.type)).map((p) => `${p.type} ${p.channel || ''}/${p.thread || ''}`);
const starts = [
  { name: 'the reply box, slk moves the channel to #launches', box: '#box', at: `m-${P}`, roots: ['#col-chan'], name_: /#launches/, msgs: '#col-chan article.msg', make: () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); } },
  { name: 'the message box, slk puts another thread', box: '#col-chan textarea', at: 'c-5.0', roots: ['#head', '#thread', '#compose'], name_: /Dario Whitlock/, msgs: '#thread article.msg', make: () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: '' }); } },
];
// What can be pressed in roots, on screen and on top: [key, x, y]. One of
// each kind: a control by its class and its words, a message's text, time
// or author by its class alone (the same code takes each message's).
// under: a hold stands, the page is inert and no point of it answers
// with its element, so a control that shows is taken as on top.
const pressable = (roots, under = false) => js(`(() => {
  const seen = new Set(); const out = [];
  for (const root of ${JSON.stringify(roots)}.map((r) => document.querySelector(r)).filter(Boolean)) {
    if (!root.getClientRects().length) continue;
    for (const e of root.querySelectorAll('button, [role=button], a[href], summary, time, select, textarea, input, .who .name, .body p, .chan')) {
      if (e.closest('[hidden]')) continue;
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      const x = Math.round(r.left + Math.min(r.width / 2, 20)), y = Math.round(r.top + Math.min(r.height / 2, 10));
      const top = document.elementFromPoint(x, y);
      if (!${under} && (!top || !(e === top || e.contains(top)))) continue;
      const words = e.matches('button, [role=button], a[href], summary, select, .chan') ? (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24) : '';
      const k = [e.tagName, (typeof e.className === 'string' ? e.className : '').split(' ').filter(Boolean).slice(0, 2).join('.'), words, e.closest('article.msg') ? 'of a message' : ''].join(' ');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([k, x, y]);
    }
  }
  return out;
})()`);
// The pointer onto message id, from outside the columns: its bar shows.
const hover = async (id) => {
  const at = await js(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return null; const r = el.getBoundingClientRect(); for (let y = r.top + 2; y < r.bottom; y += 3) { const x = r.left + 40; if (y > 0 && y < innerHeight && document.elementFromPoint(x, y)?.closest('article.msg') === el) return [Math.round(x), Math.round(y)]; } return null; })()`);
  if (!at) return false;
  await page.mouse(5, 5);
  await page.mouse(at[0], at[1]);
  await sleep(150);
  return true;
};
const msgIds = (st) => js(`[...document.querySelectorAll(${JSON.stringify(st.msgs)})].filter((m) => { const r = m.getBoundingClientRect(); return r.height && r.bottom > 0 && r.top < innerHeight; }).map((m) => m.id).slice(0, 3)`);
// The controls of the changed column: what shows, and what each message's
// bar shows under the pointer ([key, message to hover or '']).
async function controlsOf(st) {
  const list = (await pressable(st.roots)).map(([k]) => [k, '']);
  for (const id of await msgIds(st)) {
    if (!(await hover(id))) continue;
    // The bar's buttons once, from the first message that shows them.
    for (const [k] of await pressable(st.roots)) if (!list.some(([x]) => x === k)) list.push([k, id]);
  }
  return list;
}
const pressKey = async (st, k, id, under = false) => {
  if (id && !(await hover(id))) throw new Error(`no point of ${id}`);
  const hit = (await pressable(st.roots, under)).find(([x]) => x === k);
  if (!hit) throw new Error(`gone: ${k}`);
  await page.mouse(hit[1], hit[2], true);
};

async function begin(st, w) {
  await reset({ thread: true, w });
  if (await js("document.getElementById('frame').classList.contains('thread-zoom')")) {
    await page.click('#head button.zoom');
    await sleep(150);
    await caughtUp();
    await page.endHold();
  }
  await sel(st.at);
  if (!(await js(`!!document.querySelector(${JSON.stringify(st.box)})?.getClientRects().length`))) return false;
  await page.click(st.box);
  await until(() => js(`document.activeElement === document.querySelector(${JSON.stringify(st.box)})`), 800);
  await caughtUp();
  await page.endHold();
  return true;
}
// keep: a hold that took his keys to the changed part (its head: "Your
// keys are now in a different thread") is left standing, since ending it
// approves the part.
async function change(st, keep = false) {
  st.make();
  await caughtUp();
  await sleep(200);
  const said = await bannerText();
  if (keep && (await page.banner())?.head === 'different') return said;
  for (let i = 0; i < 3 && (await held()); i++) { await page.endHold(); await sleep(80); }
  return said;
}
// tidy closes what the press opened, once what slk answers late has
// come (a channel mention's join question opens on slk's answer).
const tidy = async () => {
  await sleep(300);
  await caughtUp();
  for (let i = 0; i < 4 && ((await held()) || (await open()).length); i++) { await page.endHold(); await page.key('Escape'); await sleep(200); await caughtUp(); }
};

// The last guard (slk.post): a write with no admitted act of his behind
// it is refused, and slk never hears of it. From each start, after slk's
// change and the hold he ended: a reaction on a message of the changed
// column, posted from a timer.
for (const st of starts) {
  await begin(st, 1440);
  await change(st);
  const n0 = s.posts.length;
  const got = await js(`new Promise((done) => setTimeout(async () => { const el = document.querySelector(${JSON.stringify(st.msgs)}); const r = await slk.post({ type: 'react', id: 'guard', ...slk.target(slk.message(el)), emoji: '+1' }); done(r && r.status); }, 0))`);
  const sent = s.posts.slice(n0).filter((p) => p.type === 'react');
  check(`the last guard: from ${st.name}, a reaction posted with no act of his behind it is refused, and slk never hears of it`, got === 0 && !sent.length, { status: got, sent });
    await tidy();
}

const out = [];
const unreached = [];
// judge presses with press() and reads what left the page and the hold.
async function judge(r, st, pressIt) {
  const n0 = s.posts.length;
  r.standing = await held(); // the hold slk's change raised, which took his keys to the changed part
  page.refusedPress('a press in the part slk changed holds at its start');
  await pressIt();
  await sleep(300);
  await caughtUp();
  r.held = await held();
  r.banner = r.held ? await bannerText() : '';
  r.asked = asked(n0);
  r.opened = r.held ? [] : await open();
  // The cause is true: what changed under an open layer, or slk's move;
  // never that something changed under a layer that opened after it.
  r.bad = !r.held || r.asked.length > 0 || !st.name_.test(r.banner) && !(r.layer && /What was under the .* changed while it was open/.test(r.banner)) || (!r.layer && /What was under/.test(r.banner));
}
for (const w of [1440, 760]) {
  for (const st of starts) {
    if (!(await begin(st, w))) { unreached.push(`${w}: ${st.name} (the box does not show)`); continue; }
    await change(st);
    const controls = await controlsOf(st);
    if (!controls.length) unreached.push(`${w}: ${st.name} (nothing of the changed column shows)`);
    for (const [k, id] of controls) {
      const r = { w, start: st.name, press: id ? `${k} (on the bar of ${id})` : k };
      try {
        await begin(st, w);
        r.first = await change(st, true);
        const under = await held();
        if (under && id) {
          console.log('INFO', JSON.stringify({ ...r, left: 'no bar shows under the hold' }));
          await tidy();
          continue;
        }
        await judge(r, st, () => pressKey(st, k, id, under));
      } catch (e) {
        r.error = String(e).slice(0, 200);
      }
      out.push(r);
      console.log('INFO', JSON.stringify(r));
      await tidy();
    }
    // The layers a press on a message of this column opens, before slk's
    // change: each item of each, pressed after it.
    await begin(st, w);
    // A link opens no layer: slk moves for one to the workspace, and the
    // browser opens any other in a tab of its own, which hides the page.
    const openers = [];
    for (const [k, id] of await controlsOf(st)) {
      if (k.startsWith('A ')) continue;
      try {
        await begin(st, w);
        await pressKey(st, k, id);
        await sleep(250);
        const l = await open();
        if (l.length && !(await held())) openers.push([k, id, l[l.length - 1]]);
      } catch (e) {
        // A control drawn only for a while (a Block Kit button's state) can
        // be gone on the page drawn again: it opens no layer to walk.
        if (!String(e).startsWith('Error: gone: ')) out.push({ w, start: st.name, press: `${k} (looking for a layer)`, error: String(e).slice(0, 200) });
      }
      await tidy();
    }
    for (const [k, id, name] of openers) {
      let items = [];
      try {
        await begin(st, w);
        await pressKey(st, k, id);
        await sleep(250);
        items = await js(`(() => { const l = slk.layers.find((l) => l.name === ${JSON.stringify(name)} && l.open()); const el = l?.el?.(); if (!el) return []; return [...el.querySelectorAll('button, [role=button], [role=option], a[href], .more-row, input, textarea')].filter((b) => b.getClientRects().length).map((b, i) => i + ' ' + (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 24)).slice(0, 10); })()`);
      } catch (e) {
        out.push({ w, start: st.name, press: `${name} from ${k} (listing its items)`, error: String(e).slice(0, 200) });
      }
      await tidy();
      for (const item of items) {
        const r = { w, start: st.name, press: `${name} from ${k}${id ? ` on ${id}` : ''}, then ${item}`, layer: name };
        try {
          await begin(st, w);
          await pressKey(st, k, id);
          await sleep(250);
          r.first = await change(st);
          r.stillOpen = (await open()).includes(name);
          if (!r.stillOpen) { r.skipped = 'the change closed it'; out.push(r); console.log('INFO', JSON.stringify(r)); await tidy(); continue; }
          const i = Number(item.split(' ')[0]);
          await judge(r, st, async () => {
            const at = await js(`(() => { const l = slk.layers.find((l) => l.name === ${JSON.stringify(name)} && l.open()); const b = [...l.el().querySelectorAll('button, [role=button], [role=option], a[href], .more-row, input, textarea')].filter((b) => b.getClientRects().length)[${i}]; if (!b) return null; const r = b.getBoundingClientRect(); return [Math.round(r.left + Math.min(r.width / 2, 20)), Math.round(r.top + r.height / 2)]; })()`);
            if (!at) throw new Error(`item gone: ${item}`);
            await page.mouse(at[0], at[1], true);
          });
        } catch (e) {
          r.error = String(e).slice(0, 200);
        }
        out.push(r);
        console.log('INFO', JSON.stringify(r));
        await tidy();
      }
    }
  }
}
// Once he ended the hold that took his keys to slk's thread, the thread
// is where he approved his keys: a press there acts, on the thread the
// hold named.
const t3 = (await js('document.documentElement.dataset.look')) === 't3';
if (t3) {
  await begin(starts[1], 760);
  const said = await change(starts[1]);
  await page.endHold();
  const n0 = s.posts.length;
  await page.click('#head .where');
  await sleep(300);
  await caughtUp();
  const sent = asked(n0);
  check('at 760, after he ends the hold that named slk\'s thread, a press on its back link closes that thread and no other', /different thread/.test(said) && starts[1].name_.test(said) && sent.length === 1 && sent[0] === `close-thread C1/${OTHER}` && !(await held()), { said, sent });
  await tidy();
}
await reset({ thread: true, w: 1440 });
const pressed = out.filter((r) => !r.skipped && !r.error);
check(`every press in the changed part holds before anything leaves the page, naming it with a true cause (${pressed.length} presses; ${out.filter((r) => r.skipped).length} items of ${new Set(out.filter((r) => r.skipped).map((r) => r.start + r.press.split(', then')[0])).size} layers the change closed)`,
  pressed.length > 0 && !pressed.some((r) => r.bad), pressed.filter((r) => r.bad).map((r) => [r.w, r.start, r.press, r.held, r.asked, r.opened, r.banner]));
// At 760 one column shows. A start is listed when the changed column is
// not on screen (the channel, from the reply box; in the slk look the
// thread covers the channel, and the message box under it does not show
// either). Else slk's thread took the one column and his keys, and every
// press of that start came while the hold that names it stood.
// Every layer a press in the changed column opened before slk's change
// is closed by that change: one opened for a message when its message is
// no longer the target (target.js, settle, inside slk's apply), and the
// header's menus when slk draws the header again. So no layer is left
// over a part he has not approved, and the origin check (page.js,
// originOf) is what would hold a press on one that stayed.
const stayed = out.filter((r) => r.layer && !r.error && !r.skipped);
const closedBy = [...new Set(out.filter((r) => r.skipped).map((r) => `${r.w} ${r.layer} from ${r.press.split(', then')[0].replace(/ \(on the bar of [^)]*\)/, '')}`))];
console.log('INFO', JSON.stringify({ closedBy }));
check(`every layer opened in the changed column before slk's change is closed by it (${closedBy.length} layers)`, closedBy.length > 0 && !stayed.length, stayed.map((r) => [r.w, r.start, r.press]));
const stood = out.filter((r) => r.w === 760);
check(`at 1440 both starts are walked; at 760 ${t3 ? 'the reply box shows nothing of the changed channel, and the thread slk put takes the one column and his keys: every press there comes while the hold that names it stands' : 'neither shows the other column'} (${stood.length} presses)`,
  starts.every((st) => out.some((r) => r.w === 1440 && r.start === st.name && !r.standing)) && unreached.every((u) => u.startsWith('760: ')) &&
  (t3 ? unreached.length === 1 && unreached[0].includes(starts[0].name) && stood.length > 0 && stood.every((r) => r.start === starts[1].name && r.standing) : unreached.length === 2 && !stood.length),
  { unreached, stood: stood.map((r) => [r.start, r.press, r.standing]) });
console.log('INFO', JSON.stringify({ unreached }));
check('no cell errors', !out.some((r) => r.error), out.filter((r) => r.error).map((r) => [r.w, r.start, r.press, r.error]));
// The guard's own refusal (the cell above) is the one error expected.
const errors = page.scriptErrors().filter((l) => !l.includes('slk.post refused "react": no act'));
check('no script errors', !errors.length, errors);
done();

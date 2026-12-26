// The still rule on the reader's real path: his pointer rests on a spot,
// he nudges it 1 px (a hover act, open for actBackstop, 100 ms), and in
// that act something that is no act of his and no apply of slk's shifts
// a control under the pointer; he clicks at once. The click must do
// nothing and say why. Each case runs REPS times.
//   image       an image slk drew earlier in c-6.0 (no size yet, its bytes
//               held at the server) loads; the stream keeps its bottom, so
//               #launch-retro in c-5.0 above it comes under the pointer
//   font        a font a paragraph waits for finishes loading, and the
//               paragraph's new line breaks push One under the pointer
//   transition  a box's height transition ends and pushes One under it
// Each also runs with no nudge (the pointer at rest throughout): refused.
// A rep whose press acted and may have gone out past the still time (the
// page's clock since the shift began read 380 ms or more right after the
// press: the machine busy) tested nothing and runs again, REPS times at
// most per case; after that it counts as it came out.
// SR_CASES picks cases (default image): font and transition moved nothing
// in this harness (a local() face changed no line; no transitionend came).
import { setup, state, check, sleep } from './questions/stub.mjs';
import { done } from './lib.mjs';

const h = await setup('still-real');
const { js, page } = h;
const SAID = 'The page moved. Click again.';
const REPS = +(process.env.SR_REPS || 10);
const toastNow = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
const clearToast = () => js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
const centre = (expr) => js(`(() => { const r = (${expr})?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null; })()`);
const move = (x, y) => page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
const press = async (p) => {
  page.refusedPress('a click at once on what moved under the pointer (the still rule under test)');
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};
const watchMoves = () => js("(window.__sr || (window.__sr = true, addEventListener('mousemove', (e) => (window.lastMove = e.timeStamp), true)), 0)");

const ship = "[...document.querySelectorAll('[id=\"c-7.0\"] button')].find((b) => b.textContent.trim().startsWith('Ship'))";
const one = "document.querySelector('#probe button[data-action=one]')";
// The stream keeps its bottom in place: an image that loads in c-6.0
// moves what is above it up, as #launch-retro in c-5.0.
const mentionBtn = "document.querySelector('[id=\"c-5.0\"] button.mention')";
let release = () => {};
const hold = () => { state.imgHold = new Promise((r) => (release = r)); };
const imgURL = () => h.s.url.replace(/\/?$/, '/') + 'img/late-' + Math.random().toString(36).slice(2);
const probe = (html) => js(`(() => {
  document.getElementById('probe')?.remove();
  window.hits = [];
  const p = document.createElement('div');
  p.id = 'probe';
  p.style.cssText = 'position: fixed; left: 300px; top: 160px; z-index: 50; background: #222; padding: 8px; display: flex; flex-direction: column; gap: 8px; width: 320px';
  p.innerHTML = ${JSON.stringify(html)};
  document.body.append(p);
  p.addEventListener('mousedown', (e) => e.preventDefault());
  p.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) hits.push(b.dataset.action); });
})()`);
const bt = (a, l) => `<button type="button" data-action="${a}">${l}</button>`;

// Each case: ready() draws the page before the shift and returns the
// target's expression; shift(armed) starts the shift (armed: before his
// nudge, when it must be started ahead, as a transition); shifted() is true
// once it landed; acted(n) says whether the press acted.
const cases = {
  image: {
    ready: async () => {
      await h.reset({ width: 1440, thread: true });
      state.drop.clear();
      hold();
      state.grow = `<p>Map below.</p><img alt="" src="${imgURL()}" style="display: block; width: 120px">`;
      h.s.push('channel');
      await h.until(() => js("!!document.querySelector('[id=\"c-6.0\"] img')"), 4000);
      await h.frame();
      return mentionBtn;
    },
    shift: async (early) => { if (!early) release(); },
    shifted: () => js("(document.querySelector('[id=\"c-6.0\"] img')?.naturalWidth || 0) > 0"),
    acted: (n) => h.s.posts.slice(n).some((p) => !['look', 'draft', 'seen', 'read'].includes(p.type)),
    end: () => { release(); state.imgHold = null; state.grow = ''; },
  },
  font: {
    ready: async () => {
      await js("for (const f of [...document.fonts]) if (f.family.startsWith('Late')) document.fonts.delete(f)");
      const fam = 'Late' + Math.random().toString(36).slice(2);
      await probe(`<p class="late" style="margin: 0; font: 22px/1.3 ${fam}, Georgia, serif; color: #ccc">Bay 2 still needs a sweep</p>${bt('one', 'One')}${bt('two', 'Two')}`);
      await js(`(window.lateFace = new FontFace(${JSON.stringify(fam)}, 'local("Menlo"), local("Courier New")'), 0)`);
      await sleep(600);
      return one;
    },
    // The face joins the document's fonts and loads: no element changes.
    shift: async (early) => { if (!early) await js('(document.fonts.add(window.lateFace), window.lateFace.load(), 0)'); },
    shifted: () => js("window.lateFace.status === 'loaded'"),
    acted: async () => (await js('window.hits.length')) > 0,
    end: () => js("document.getElementById('probe')?.remove()"),
  },
  transition: {
    ready: async () => {
      await probe(`<div class="grow" style="height: 0; background: #555"></div>${bt('one', 'One')}${bt('two', 'Two')}`);
      // The page's sheet takes transitions off: this one is set over it.
      await js("(document.querySelector('#probe .grow').style.setProperty('transition', 'height 70ms linear', 'important'), 0)");
      await sleep(600);
      return one;
    },
    // The transition starts ahead of his nudge and ends 70 ms after.
    shift: async (early) => { if (early) await js("(document.querySelector('#probe .grow').style.height = '44px', window.tEnd = 0, document.querySelector('#probe .grow').addEventListener('transitionend', (e) => (window.tEnd = e.timeStamp), { once: true }), 0)"); },
    shifted: () => js('!!window.tEnd'),
    acted: async () => (await js('window.hits.length')) > 0,
    end: () => js("document.getElementById('probe')?.remove()"),
  },
};

const tally = {};
await h.reset({ width: 1440, thread: true });
const only = (process.env.SR_CASES || 'image').split(',');
for (const [name, c] of Object.entries(cases).filter(([n]) => only.includes(n))) {
  // Where the target lands once the shift is done.
  let target = await c.ready();
  await c.shift(true);
  await c.shift(false);
  await h.until(c.shifted, 3000);
  await sleep(150);
  await h.frame();
  const lands = await centre(target);
  await c.end();
  for (const nudge of [true, false]) {
    const k = `${name}${nudge ? '' : ' (no nudge)'}`;
    const t = (tally[k] = { reps: 0, acted: 0, refusedWithToast: 0, other: 0, gaps: [], notUnder: 0, late: 0 });
    for (let i = 0; i < REPS; i++) {
      target = await c.ready();
      await watchMoves();
      await move(lands.x - 1, lands.y);
      await sleep(600);
      const before = await js(`document.elementFromPoint(${lands.x}, ${lands.y})?.textContent.trim().slice(0, 20) || ''`);
      await js('(window.__srShift = performance.now(), 0)');
      await c.shift(true);
      if (nudge) await move(lands.x, lands.y);
      await c.shift(false);
      await h.until(c.shifted, 3000);
      const gap = await js('Math.round(performance.now() - window.lastMove)');
      await h.frame();
      const under = await js(`(() => { const e = document.elementFromPoint(${lands.x}, ${lands.y}); const t = ${target}; return !!t && (t === e || t.contains(e)); })()`);
      await clearToast();
      const n = h.s.posts.length;
      await press(nudge ? lands : { x: lands.x - 1, y: lands.y });
      const sent = await js('Math.round(performance.now() - window.__srShift)');
      await sleep(150);
      const acted = await c.acted(n);
      const toast = await toastNow();
      if (acted && sent >= 380 && t.late < REPS) {
        t.late++;
        console.log('INFO', k, JSON.stringify({ late: true, sent, gap }));
        await c.end();
        await sleep(450);
        i--;
        continue;
      }
      t.reps++;
      if (!under) t.notUnder++;
      if (acted) t.acted++;
      else if (toast === SAID) t.refusedWithToast++;
      else t.other++;
      t.gaps.push(gap);
      console.log('INFO', k, JSON.stringify({ before, under, gap, sent, acted, toast }));
      await c.end();
      await sleep(450);
    }
  }
}
console.log('INFO tally', JSON.stringify(tally));
for (const [k, t] of Object.entries(tally)) {
  check(`${k}: what came under his resting pointer as the page ${k.split(' ')[0] === 'image' ? 'loaded an image slk drew' : k.startsWith('font') ? 'loaded a font' : 'ended a transition'}${k.includes('no nudge') ? '' : ', inside the act of his 1 px nudge'}: a click at once does nothing and says why`, t.reps > 0 && t.refusedWithToast === t.reps && !t.notUnder, t);
}
done();
// page-test: areas=hold-press

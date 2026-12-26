// The key line fits its hints in a few layouts, and shows the hints a fit
// one at a time shows. It drew every hint and took them off from the end,
// with a layout after each: up to one a hint, at every key, every change
// slk sends and every step of a dragged divider. It measures the hints
// once and takes off together those that cannot fit (page.js, keyline).
//
// The rows, at each width of the window from 1440 down to 420 px, in the
// stream, on a selected message, in the reply box, with a layer open, with
// hints that go before the others (Settings' Move) and on a message whose
// buttons name their keys on the line: the line is the
// one a fit by one hint at a time gives, and a draw lays the page out at
// most BOUND times (Chrome's LayoutCount). Real page on the stub;
// invented content.
//
//   node tools/pagetest/keyline-fit.mjs   (tools/page-test.sh runs every check)
import { setup, check } from './questions/stub.mjs';
import { done } from './lib.mjs';

const BOUND = 5; // two tries (with the offer of the list of actions, then without), and .tight's own
const h = await setup('keyline-fit');
const { js, page } = h;
await page.cdp('Performance.enable');
const layouts = async () => {
  const r = await page.cdp('Performance.getMetrics');
  return (r.result ?? r).metrics.find((m) => m.name === 'LayoutCount').value;
};
// byOne is the fit one hint at a time, of the hints the page has now, with
// the offer of the list of actions beside them and then without.
const byOne = `(() => {
  const line = hints.parentElement, shown = [...hints.childNodes].map((n) => n.textContent);
  const tight = line.classList.contains('tight'), noOffer = line.classList.contains('no-offer');
  line.classList.remove('tight');
  const now = saidOnce(currentHints()), was = [...hints.childNodes];
  const kept = (slk.top() || currentMode()?.keepsEsc) && now.at(-1)?.keys.includes('Esc') ? 1 : 0;
  const some = now.some((x) => x.stays);
  const over = () => hints.scrollWidth > hints.clientWidth;
  let wantNoOffer;
  for (wantNoOffer of [false, true]) {
    line.classList.toggle('no-offer', wantNoOffer);
    const els = now.map(hintElement);
    hints.replaceChildren(...els);
    for (let i = 0; i < now.length - kept && hints.childElementCount > 1 + kept && over(); i++) if (now[i].dropFirst && !now[i].stays) els[i].remove();
    for (let i = now.length - 1 - kept; i >= 0 && over(); i--) if (some ? !now[i].stays : els[i] !== hints.firstElementChild) els[i].remove();
    if (!over()) break;
  }
  const want = [...hints.childNodes].map((n) => n.textContent), wantTight = some && over();
  hints.replaceChildren(...was);
  line.classList.toggle('tight', tight);
  line.classList.toggle('no-offer', noOffer);
  return { same: JSON.stringify(shown) === JSON.stringify(want) && tight === wantTight && noOffer === wantNoOffer, noOffer, shown: shown.length, of: now.length, want: want.length, some, kept };
})()`;
const last = () => js(`[...document.querySelectorAll('#channel article.msg')].at(-1).id`);
const states = {
  'the stream': async () => h.blur(),
  'a selected message': async () => h.sel(await last()),
  'the reply box': async () => page.click('#box'),
  'a layer open': async () => { await h.blur(); await h.sel(await last()); await page.key('m'); },
  'hints that go first': async () => js(`(() => { const m = currentHints; window.__hints = m; currentHints = () => m().map((x, i) => ({ ...x, dropFirst: i === 0 || i === 2 })); })()`),
  'hints that stay': async () => js(`(() => { const m = window.__hints; currentHints = () => m().map((x, i) => ({ ...x, dropFirst: i === 0, stays: i === 1 || i === 3 })); })()`),
};
for (const [name, go] of Object.entries(states)) {
  await h.reset({ width: 1440, thread: true });
  await go();
  const rows = [];
  for (let width = 1440; width >= 420; width -= 60) {
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await h.frame();
    await h.frame();
    const a = await layouts();
    await js('(slk.keyline(), hints.scrollWidth, 0)');
    const n = (await layouts()) - a;
    rows.push({ width, layouts: n, ...(await js(byOne)) });
  }
  const dropped = Math.max(...rows.map((r) => r.of - r.shown));
  console.log('INFO', name, JSON.stringify({ hints: rows[0].of, shownAt1440: rows[0].shown, layoutsAt1440: rows[0].layouts, most: Math.max(...rows.map((r) => r.layouts)), dropped, twoTries: rows.filter((r) => r.noOffer).map((r) => [r.width, r.layouts]) }));
  check(`${name}: at each width from 1440 to 420 px the key line shows the hints a fit one at a time shows`, rows.every((r) => r.same) && dropped > 0, rows.filter((r) => !r.same).slice(0, 4).concat(dropped ? [] : [{ dropped }]));
  check(`${name}: a draw of the key line lays the page out at most ${BOUND} times`, rows.every((r) => r.layouts <= BOUND), rows.filter((r) => r.layouts > BOUND).slice(0, 4));
}
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=keyline

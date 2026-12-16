// A hold drops a chord that waits (page.js, startHold): his g of g g in
// each place that has the chord, then slk changes what he sees (the
// thread changes, the thread closes, the channel changes, a view over
// the channel), the page holds, and he ends the hold with Esc. His next
// single g does nothing (the g after it starts afresh; where it lands is
// listed, not judged). Before, the waiting g survived the hold and the single
// g after Esc went to the first message of the new place (the checker's
// probe on 4153b448, the thread column after every change). Invented
// content, the stub of layers/setup.mjs.
import { reset, caughtUp } from './holdwalk/table.mjs';
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, sel, R, press, showView } from './layers/setup.mjs';

deadlineIn(900_000);
state.refuse = () => false;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const CHANGES = {
  'the thread changes': () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: '' }); },
  'the thread closes': () => { state.thread = false; s.push('head', 'thread', 'box', { by: '' }); },
  'the channel changes': () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); },
  // Over the Drafts view, another view (Activity).
  'a view over the channel': () => { state.view = state.view === 'drafts' ? 'activity' : 'drafts'; s.push(...VIEWS, 'channel-head', 'channel', 'channel-box', { by: '' }); },
};
const focusChannel = () => page.asReader("(slk.list?.active() && slk.list.leave(), slk.focusColumn(document.getElementById('channel')), 0)");
// Each place that has the chord (page.js, inbox.js, pins.js, views.js),
// with his keys on a row below the top, so g g moves them.
const PLACES = [
  { name: 'the thread', arm: async () => { await sel(`m-${R}`); } },
  { name: 'the channel', arm: async () => { await sel('c-6.0'); } },
  { name: 'the Inbox', arm: async () => { await showView('inbox'); await focusChannel(); await press('j'); await press('j'); } },
  { name: 'the pins', arm: async () => { await focusChannel(); await press('p'); await page.key('j'); await page.key('j'); } },
  { name: 'the Drafts view', arm: async () => { await showView('drafts'); await focusChannel(); await press('j'); await press('j'); } },
];
const at = async () => JSON.stringify(JSON.parse(await js('slk.keyboardAt()'))[1]);
const held = () => js('slk.holding()');
const rows = [];
for (const p of PLACES) {
  for (const [cn, change] of Object.entries(CHANGES)) {
    const r = { place: p.name, change: cn };
    try {
      Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
      await showView('');
      await reset({ thread: true, w: 1440 });
      await caughtUp();
      await page.endHold();
      await p.arm();
      await caughtUp();
      await sleep(200);
      await page.key('g');
      change();
      await caughtUp();
      await sleep(250);
      r.held = await held();
      if (r.held) {
        for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
        r.heldAfterEsc = await held();
        r.before = await at();
        await page.key('g');
        await sleep(250);
        r.afterOne = await at();
        await page.key('g');
        await sleep(250);
        r.afterTwo = await at();
      }
    } catch (e) {
      r.error = String(e).slice(0, 200);
    }
    console.log('INFO', JSON.stringify(r));
    rows.push(r);
    for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
    await page.key('Escape');
  }
}
const ok = (r) => !r.error && (!r.held || (!r.heldAfterEsc && r.afterOne === r.before));
for (const p of PLACES) {
  const rs = rows.filter((r) => r.place === p.name);
  check(`${p.name}: his g, then slk's change holds and his Esc ends the hold; his next single g does nothing (${rs.filter((r) => r.held).length} of ${rs.length} changes held)`,
    rs.some((r) => r.held) && rs.every(ok), rs.filter((r) => !ok(r) || !r.held));
}
done();

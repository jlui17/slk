// A header's commands menu works on the place it opened on (header.js):
// when its column shows another place, it closes, or stays open on its
// own place; it never acts on the place that came in under it. Both
// header menus, opened by his press on their button, then a change: the
// thread changes, the thread closes, the channel changes, a view over the
// channel, or none; by a commit of slk's (by no one) or by his own press
// that asks slk for it (the commit by his request). With slk's change
// replacing the menu's place, the change holds first and the banner
// names a part; after he ends the hold, the menu is closed, or open with
// its column showing its own place, and his Enter on its first row sends
// for that place. His press on what would change the place (a replies
// line, the thread's ✕, a conversation or a view in the list) is outside
// the menu: it closes the menu, sends nothing and holds nothing, so no
// act of his changes the place under the open menu. With nothing changed
// nothing holds and Enter sends for the menu's place. Before header.js
// kept the menu's place, slk sending the commands for another thread or
// conversation left the menu open, and it acted on the new one; a view
// over the channel left its menu open over the view. Invented content,
// the stub of layers/setup.mjs.
import fs from 'node:fs';
import { reset, caughtUp } from './holdwalk/table.mjs';
import { check, done, deadlineIn, sleep, fixture } from './lib.mjs';
import { page, js, s, state, sel, P } from './layers/setup.mjs';

deadlineIn(1_200_000);
state.refuse = () => false;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const MENUS = [
  { name: "the thread header's commands", col: 'thread', msg: `m-${P}`, button: '#head .cmd-more' },
  { name: "the channel header's commands", col: 'channel', msg: 'c-5.0', button: '#chan-head .cmd-more' },
];
// Each change as slk makes it; by is '' for slk's own commit, or the id
// of his request it answers.
const CHANGES = {
  'the thread changes': { make: (by) => { state.th = 'other'; s.push('head', 'thread', 'box', { by }); }, request: 'open-thread', press: async () => page.click(await js("(() => { const r = [...document.querySelectorAll('#channel .replies')].find((el) => el.getClientRects().length); if (!r) return '#no-replies-line'; r.id ||= 'hmp-replies'; return '#' + r.id; })()"), { scroll: true }) },
  'the thread closes': { make: (by) => { state.thread = false; s.push('head', 'thread', 'box', { by }); }, request: 'close-thread', press: () => page.click('#head .x') },
  'the channel changes': { make: (by) => { Object.assign(state, { conv: 'C2', thread: false, view: '' }); s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', ...VIEWS, { by }); }, request: 'jump', press: () => page.click('#list .lrow[data-id="C2"]') },
  'a view over the channel': { make: (by) => { state.view = 'drafts'; s.push(...VIEWS, 'channel-head', 'channel', 'channel-box', { by }); }, request: 'open-view', press: () => page.click('#list .lrow[data-view="drafts"]', { scroll: true }) },
  'no change': { make: () => {} },
};
// slk answers his request for a change in the commit it makes.
let answering = null;
state.answer = (b) => {
  if (!answering || b.type !== answering.request) return false;
  state.outcomes.push([b.id, 'done']);
  answering.make(b.id);
  s.push('outcomes');
  return true;
};
// The list with the Drafts view's row, as slk's list has it, for his
// press on a view.
const list = fs.readFileSync(fixture('merged', 'nothread', 'list.html'), 'utf8')
  .replace(/<[a-z]+ [^>]*class="lrow/, (m) => `<button type="button" class="lrow lview" tabindex="-1" data-id="@drafts" data-view="drafts"><span class="nm">Drafts</span></button>${m}`);
const placeOf = (col) => js(`(() => { const r = document.getElementById('${col}').firstElementChild; return r?.dataset.thread && document.getElementById('${col}').getClientRects().length ? slk.place(r) : ''; })()`);
const menuOpen = () => js("!!slk.layers.find((l) => l.name === 'commands')?.open()");
const held = () => js('slk.holding()');
const rows = [];
for (const m of MENUS) {
  for (const [cn, ch] of Object.entries(CHANGES)) {
    for (const by of cn === 'no change' ? ['nothing'] : ["slk's commit", 'his press']) {
      const r = { menu: m.name, change: cn, by };
      try {
        Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '', list });
        await reset({ thread: true, w: 1440 });
        s.push('list', ...VIEWS);
        await caughtUp();
        await page.endHold();
        await sel(m.msg);
        await page.click(m.button);
        await caughtUp();
        await sleep(250);
        r.opened = await menuOpen();
        r.place = await placeOf(m.col);
        const n0 = s.posts.length;
        if (by === 'his press') {
          answering = ch;
          await ch.press();
        } else ch.make('');
        await caughtUp();
        await sleep(300);
        answering = null;
        r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !['look', 'draft', 'seen', 'read', 'typing', 'older'].includes(t));
        r.replaced = (await placeOf(m.col)) !== r.place;
        r.changeHeld = await held();
        r.banner = ((await page.banner())?.text || '').replace(/\n/g, ' / ').slice(0, 200);
        for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
        r.openAfter = await menuOpen();
        r.placeAfter = await placeOf(m.col);
        if (r.openAfter) {
          const n1 = s.posts.length;
          await page.key('Enter');
          await sleep(300);
          await caughtUp();
          const p = s.posts.slice(n1).find((x) => ['command', 'star'].includes(x.type));
          r.actedOn = p ? `${p.team} ${p.channel}/${p.thread || ''}` : '';
        }
        r.heldAtEnd = await held();
      } catch (e) {
        r.error = String(e).slice(0, 200);
      }
      console.log('INFO', JSON.stringify(r));
      rows.push(r);
      for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
      await page.key('Escape');
    }
  }
}
// ok is the rule for one cell.
const ok = (r) => {
  if (r.error || !r.opened || !r.place) return false;
  if (r.openAfter && (r.placeAfter !== r.place || r.actedOn !== r.place)) return false;
  if (r.by === 'nothing') return !r.changeHeld && r.openAfter && !r.heldAtEnd;
  if (r.by === "slk's commit" && r.replaced && !(r.changeHeld && r.banner)) return false;
  if (r.by === 'his press') return !r.sent.length && !r.openAfter && !r.changeHeld && !r.heldAtEnd;
  return true;
};
for (const m of MENUS) {
  const rs = rows.filter((r) => r.menu === m.name);
  check(`${m.name}: with its place replaced by slk's commit, the change holds first and its banner names a part; after the hold the menu is closed or open on its own place, and Enter on it sends for that place; his press that would change the place closes the menu and sends and holds nothing; with nothing changed nothing holds (${rs.length} cells)`,
    rs.length === 9 && rs.every(ok), rs.filter((r) => !ok(r)));
}
done();

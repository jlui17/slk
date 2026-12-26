// The mark prompts and the marks list when slk moves under them: ' waiting
// for a mark's letter, the marks list (' with slk's list), m waiting for
// a letter to mark a message, and m on a list row; then the thread
// changes, the thread closes, the channel changes, a view over the
// channel, or nothing; then his a.
// - The page says nothing of slk's move and holds no key.
// - With the prompt or the list still open, a sends what it sends with
//   nothing changed, once (a jump to the mark from the prompt and from
//   the list alike; a list row's mark for the row he saw); with the
//   prompt gone with its message, nothing of it.
// Invented content, the stub of layers/setup.mjs.
import { reset, caughtUp } from './holdwalk/table.mjs';
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, sel, P, press, blur, showView, until } from './layers/setup.mjs';

deadlineIn(1_800_000);
state.refuse = () => false;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const marks = { jumpList: false, landed: 0 };
// slk's jump to mark a lands in #kiosk-app on its message 5.0, in a
// commit by his request.
state.answer = (b) => {
  if (b.type !== 'jump-to-mark') return false;
  Object.assign(state, { conv: 'C1', view: '' });
  marks.landed++;
  state.outcomes.push([b.id, 'done']);
  s.push('channel-head', 'channel', 'channel-box', ...VIEWS, 'marks', 'outcomes', { by: b.id });
  return true;
};
// ' waits for a letter when slk keeps no marks list (no data-jump-list).
state.parts = { ...(state.parts || {}),
  marks: () => `<div data-team="T1"${marks.jumpList ? ' data-jump-list' : ''} data-listed data-landed="${marks.landed}" data-landed-at="${marks.landed ? 'T1 C1/ 5.0' : ''}"><i data-letter="a" data-where="#kiosk-app" data-author="Owen Pike" data-at="T1 C1/ 5.0">Notes are in #launch-retro.</i></div>`,
};
const CHANGES = {
  'the thread changes': () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: '' }); },
  'the thread closes': () => { state.thread = false; s.push('head', 'thread', 'box', { by: '' }); },
  'the channel changes': () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); },
  // Over the Drafts view, another view (Activity).
  'a view over the channel': () => { state.view = state.view === 'drafts' ? 'activity' : 'drafts'; s.push(...VIEWS, 'channel-head', 'channel', 'channel-box', { by: '' }); },
  'no change': () => {},
};
// The ways he opens each: the key that answers it and the request it
// sends with nothing changed.
const ARMS = {
  'marks.js': [
    { name: "' (a mark's letter to jump to)", arm: async () => { await sel(`m-${P}`); await press("'"); }, key: 'a', sends: 'jump-to-mark' },
    { name: "the marks list (' with slk's list)", arm: async () => { marks.jumpList = true; s.push('marks'); await caughtUp(); await sel(`m-${P}`); await press("'"); await until(() => js("!!document.querySelector('.marks-row')")); }, key: 'a', sends: 'jump-to-mark' },
    { name: 'm (a letter to mark the message)', arm: async () => { await sel(`m-${P}`); await press('m'); }, key: 'a', sends: 'set-mark' },
    { name: 'm in the channel list (a letter to mark the conversation)', arm: async () => { await blur(); await page.asReader('slk.list.enter()'); await press('m'); }, key: 'a', sends: 'set-channel-mark' },
  ],
};
// reads are what the page sends that neither writes nor moves.
const reads = ['look', 'draft', 'seen', 'read', 'typing', 'older'];
const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
// said is every word on the page that tells him slk moved or that a key
// of his was not taken.
const said = () => js("[...document.body.innerText.replace(/\\s+/g, ' ').matchAll(/Keys held|slk moved[^.]*\\.?|on its own|The page moved\\.|Go on/g)].map((m) => m[0])");
const rows = [];
const only = process.env.MP_STATE || '';
for (const [file, arms] of Object.entries(ARMS)) {
  for (const st of arms.filter((x) => !only || x.name.includes(only))) {
    for (const [cn, change] of Object.entries(CHANGES)) {
      {
        const r = { file, state: st.name, change: cn };
        try {
          Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
          await showView('');
          await reset({ thread: true, w: 1440 });
          marks.jumpList = false;
          s.push('marks');
          await caughtUp();
          await st.arm();
          await caughtUp();
          await sleep(200);
          r.armed = await open();
          change();
          await caughtUp();
          await sleep(250);
          r.saidAtChange = await said();
          r.waitOpen = (await open()).filter((n) => n.startsWith('marks')).join(',');
          const n0 = s.posts.length;
          await page.key(st.key);
          await sleep(400);
          await caughtUp();
          r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !reads.includes(t));
          r.marked = s.posts.slice(n0).filter((p) => p.type === 'set-channel-mark').map((p) => p.channel);
          r.said = await said();
        } catch (e) {
          r.error = String(e).slice(0, 200);
        }
        console.log('INFO', JSON.stringify(r));
        rows.push(r);
        await page.key('Escape');
        await page.key('Escape');
      }
    }
  }
}
const ok = (r) => {
  if (r.error || r.saidAtChange.length || r.said.length) return false;
  const st = Object.values(ARMS).flat().find((x) => x.name === r.state);
  if (r.marked?.some((c) => c !== 'C1')) return false;
  if (r.change === 'no change') return JSON.stringify(r.sent) === JSON.stringify([st.sends]);
  return r.waitOpen ? JSON.stringify(r.sent) === JSON.stringify([st.sends]) : !r.sent.includes(st.sends);
};
for (const st of Object.values(ARMS).flat().filter((x) => !only || x.name.includes(only))) {
  const rs = rows.filter((r) => r.state === st.name);
  check(`${st.name}: slk moves under it and the page says nothing; his ${st.key} then sends ${st.sends} once while it stands, for what he saw, else nothing of it; with nothing changed it sends ${st.sends} (${rs.length} cells)`,
    rs.length === Object.keys(CHANGES).length && rs.every(ok), rs.filter((r) => !ok(r)));
}
done();
// page-test: areas=hold-press

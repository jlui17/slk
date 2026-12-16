// The mark prompts and the marks list hold as every layer does when slk
// moves under them, and end alike: ' waiting for a mark's letter, the
// marks list (' with slk's list), m waiting for a letter to mark a
// message, and m on a list row; then the thread changes, the thread
// closes, the channel changes, a view over the channel, or nothing; then
// his a, at once or after he ends the change's hold.
// - The change holds at once. While the prompt or the list stands, the
//   banner says his keys are where they were (the column under it is no
//   place of his keys) and says a part that closed once; m on a list row
//   names the conversation it marks ("for #kiosk-app").
// - At once his a is held and sends nothing.
// - After the hold: nothing holds after his a. With the prompt or the
//   list still open, a sends what it sends with nothing changed, once (a
//   jump to the mark from the prompt and from the list alike, his keys
//   landing as the jump declares; a list row's mark for the row he saw);
//   with the prompt gone with its message, nothing of it.
// - With nothing changed nothing holds, and a sends what it sends.
// Before: on a thread close the banner said "Your keys are now in the
// prompt for a mark letter:" (and "in the list of marks:"); m on a list
// row said only "Prompt for a mark letter"; and the prompt's jump after
// the hold held again, "What was under the prompt for a mark letter
// changed while it was open.", where the list's did not (the checker's
// probe on 4153b448). Invented content, the stub of layers/setup.mjs.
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
// The ways he opens each: the key that answers it, the request it sends
// with nothing changed, and what the banner names it.
const ARMS = {
  'marks.js': [
    { name: "' (a mark's letter to jump to)", arm: async () => { await sel(`m-${P}`); await press("'"); }, key: 'a', sends: 'jump-to-mark' },
    { name: "the marks list (' with slk's list)", arm: async () => { marks.jumpList = true; s.push('marks'); await caughtUp(); await sel(`m-${P}`); await press("'"); await until(() => js("!!document.querySelector('.marks-row')")); }, key: 'a', sends: 'jump-to-mark' },
    { name: 'm (a letter to mark the message)', arm: async () => { await sel(`m-${P}`); await press('m'); }, key: 'a', sends: 'set-mark' },
    { name: 'm in the channel list (a letter to mark the conversation)', arm: async () => { await blur(); await page.asReader('slk.list.enter()'); await press('m'); }, key: 'a', sends: 'set-channel-mark', names: 'Prompt for a mark letter for #kiosk-app' },
  ],
};
// reads are what the page sends that neither writes nor moves.
const reads = ['look', 'draft', 'seen', 'read', 'typing', 'older'];
const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const held = () => js('slk.holding()');
const rows = [];
const only = process.env.MP_STATE || '';
for (const [file, arms] of Object.entries(ARMS)) {
  for (const st of arms.filter((x) => !only || x.name.includes(only))) {
    for (const [cn, change] of Object.entries(CHANGES)) {
      for (const when of ['at once', 'after he ends the hold']) {
        const r = { file, state: st.name, change: cn, when };
        try {
          Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
          await showView('');
          await reset({ thread: true, w: 1440 });
          marks.jumpList = false;
          s.push('marks');
          await caughtUp();
          await page.endHold();
          await st.arm();
          await caughtUp();
          await sleep(200);
          r.armed = await open();
          change();
          await caughtUp();
          await sleep(250);
          r.changeHeld = await held();
          r.openAtChange = (await open()).filter((n) => n.startsWith('marks')).join(',');
          r.changeBanner = ((await page.banner())?.text || '').replace(/\n/g, ' / ');
          if (when !== 'at once') for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
          r.waitOpen = (await open()).filter((n) => n.startsWith('marks')).join(',');
          const n0 = s.posts.length;
          await page.key(st.key);
          await sleep(400);
          await caughtUp();
          r.sent = s.posts.slice(n0).map((p) => p.type).filter((t) => !reads.includes(t));
          r.marked = s.posts.slice(n0).filter((p) => p.type === 'set-channel-mark').map((p) => p.channel);
          r.held = await held();
          r.banner = ((await page.banner())?.text || '').replace(/\n/g, ' / ').slice(0, 160);
        } catch (e) {
          r.error = String(e).slice(0, 200);
        }
        console.log('INFO', JSON.stringify(r));
        rows.push(r);
        for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
        await page.key('Escape');
        await page.key('Escape');
      }
    }
  }
}
const ok = (r) => {
  if (r.error) return false;
  const st = Object.values(ARMS).flat().find((x) => x.name === r.state);
  if (r.marked?.some((c) => c !== 'C1')) return false;
  if (r.change === 'no change') return !r.changeHeld && !r.held && JSON.stringify(r.sent) === JSON.stringify(st.sends ? [st.sends] : []);
  if (!r.changeHeld) return false;
  if (/The (\w+) under it closed\..*The \1 closed too/.test(r.changeBanner)) return false;
  if (r.openAtChange && !r.changeBanner.includes('Your keys are where they were:')) return false;
  if (st.names && r.openAtChange && !r.changeBanner.includes(st.names)) return false;
  if (r.when === 'at once') return r.held && !r.sent.length;
  if (r.held) return false;
  if (!st.sends) return !r.sent.length;
  return r.waitOpen ? JSON.stringify(r.sent) === JSON.stringify([st.sends]) : !r.sent.includes(st.sends);
};
for (const st of Object.values(ARMS).flat().filter((x) => !only || x.name.includes(only))) {
  const rs = rows.filter((r) => r.state === st.name);
  check(`${st.name}: slk moving under it holds at once, his keys where they were while it stands${st.names ? `, named "${st.names}"` : ''}; his ${st.key} then is held and sends nothing; after he ends the hold it sends ${st.sends} once while it stands, else nothing of it, and nothing holds after it; with nothing changed nothing holds (${rs.length} cells)`,
    rs.length === Object.keys(CHANGES).length * 2 && rs.every(ok), rs.filter((r) => !ok(r)));
}
done();

// The same act by a key and by a press ends the same way, however its
// layer opened: a menu opened inside a key act of his (a script's click
// run inside his key, the made case: page.asReader), by his press on its
// button, or by his key (More's M), then his Enter or his press on the
// row his keys are on (both act on one row), with nothing changed. Each
// sends its request once, nothing holds, and his keys end where the
// other way leaves them. Before page.js gave the cursor up as such a
// menu closes with nowhere to give it back (giveFocusBack), the press
// left it on the hidden row, read as the ground column, and held "slk
// moved on its own." 8/8 (the coordinator's checker, 501-504). Invented
// content, the stub of layers/setup.mjs.
import { reset, caughtUp } from './holdwalk/table.mjs';
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, sel, P, clickJS, press } from './layers/setup.mjs';

deadlineIn(600_000);
state.refuse = () => false;
const MENUS = [
  { name: "the thread header's commands", msg: `m-${P}`, button: '#head .cmd-more', type: 'command' },
  { name: "the channel header's commands", msg: 'c-5.0', button: '#chan-head .cmd-more', type: 'star' },
  { name: 'More', msg: `m-${P}`, key: 'M', type: 'copy' },
];
const OPENERS = {
  // The made case: no reader opens these menus by a key, but a script's
  // click inside his key act does, as the tests' opener did.
  "a script's click inside his key": (m) => clickJS(`document.querySelector(${JSON.stringify(m.button)})`),
  'his press on its button': (m) => page.click(m.button),
  'his key': (m) => press(m.key),
};
// rowAt is the middle of the row his keys are on in the top layer.
const rowAt = () => js('(() => { const r = slk.top()?.row?.()?.getBoundingClientRect(); return r ? [Math.round(r.left + Math.min(20, r.width / 2)), Math.round(r.top + r.height / 2)] : null; })()');
const rows = [];
const reps = +(process.env.KO_REPS || 2);
for (const m of MENUS) {
  for (const [on, opener] of Object.entries(OPENERS)) {
    if (!m.key !== (on !== 'his key')) continue;
    for (const way of ['Enter', 'a press on the row his keys are on']) {
      for (let rep = 0; rep < reps; rep++) {
        Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
        await reset({ thread: true, w: 1440 });
        await page.endHold();
        await sel(m.msg);
        await opener(m);
        await caughtUp();
        await sleep(300);
        const open = await js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
        const n0 = s.posts.length;
        if (way === 'Enter') await page.key('Enter');
        else {
          const at = await rowAt();
          if (at) await page.mouse(at[0], at[1], true);
        }
        await sleep(400);
        await caughtUp();
        const r = { menu: m.name, opener: on, way, rep, open, sent: s.posts.slice(n0).map((p) => p.type).filter((t) => t === m.type), held: await js('slk.holding()'), banner: ((await page.banner())?.text || '').replace(/\n/g, ' / ').slice(0, 160), keys: JSON.parse(await js('JSON.stringify(keyboardAt().focus)')) };
        console.log('INFO', JSON.stringify(r));
        rows.push(r);
        for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
        await page.key('Escape');
      }
    }
  }
}
const groups = [...new Set(rows.map((r) => `${r.menu} | ${r.opener}`))];
for (const g of groups) {
  const rs = rows.filter((r) => `${r.menu} | ${r.opener}` === g);
  const keyRows = rs.filter((r) => r.way === 'Enter');
  const pressRows = rs.filter((r) => r.way !== 'Enter');
  const where = (r) => `${r.keys.part} ${r.keys.at}`;
  check(`${g}: his Enter and his press on the row his keys are on each send once and hold nothing, and his keys end in the same place (${rs.length} acts)`,
    rs.length === 2 * reps && rs.every((r) => r.open.length && r.sent.length === 1 && !r.held) && pressRows.every((r) => where(r) === where(keyRows[0])), rs);
}
done();

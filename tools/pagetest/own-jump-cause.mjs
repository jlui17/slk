// His own request that names where it goes is never "slk moved on its
// own.": a layer open, slk moves the ground under it to #launches (that
// change's hold, which he ends), then from the layer he goes to
// #launches himself: a row of the Jump box by Enter or by a press, a
// mark in the marks list, or the workspace slk switched to under the
// workspace menu. slk's answer lands him there, by his request, without
// changing the place again (page.js, namesPlace and namedLanding): his
// keys are where he named, and nothing holds. A jump that names another
// conversation, which slk's answer leaves where slk had moved, still
// holds: his keys are not where he named. With no change first (the
// control) his jump holds nothing. Invented content, the stub of
// layers/setup.mjs.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep, esc } from './lib.mjs';
import { layers, page, js, s, state, until } from './layers/setup.mjs';

deadlineIn(900_000);
state.refuse = () => false;
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
const GROUND = ['channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', ...VIEWS];
state.other = (name, req, res) => {
  if (!name.startsWith('jump?')) return false;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ team: 'T1', rows: [['C2', 'launches', 'lead'], ['C4', 'field-ops', 'rest']].map(([id, n, group]) => ({ id, group, unread: group === 'lead', html: `#<span class="nm">${esc(n)}</span>`, name: `#${n}` })) }));
  return true;
};
// The marks part: mark a is in #launches; listed once the list asked.
// ' opens the marks list (data-jump-list), or with jumpList off waits
// for a letter (marks-wait).
const marks = { listed: false, landed: 0, jumpList: true };
state.parts = {
  marks: () => `<div data-team="T1"${marks.jumpList ? ' data-jump-list' : ''}${marks.listed ? ' data-listed' : ''} data-landed="${marks.landed}" data-landed-at="${marks.landed ? 'T1 C2/' : ''}"><i data-letter="a" data-where="#launches" data-author="Mei-Lin Castell" data-at="T1 C2/">The launch list is pinned.</i></div>`,
};
// slk's answers: each of his requests here lands him where slk already
// is (the change first moved it there), in a commit by his request.
state.answer = (b) => {
  const lands = (...more) => {
    state.outcomes.push([b.id, 'done']);
    s.push(...GROUND, ...more, 'outcomes', { by: b.id });
    return true;
  };
  if (b.type === 'marks-list') {
    marks.listed = true;
    state.outcomes.push([b.id, 'done']);
    s.push('marks', 'outcomes');
    return true;
  }
  if (b.type === 'jump-to-mark') {
    Object.assign(state, { conv: 'C2', thread: false, view: '' });
    marks.landed++;
    return lands('marks');
  }
  if (b.type === 'switch-workspace') {
    Object.assign(state, { team: b.to, conv: 'C2', thread: false, view: '' });
    return lands();
  }
  // A jump to #field-ops that slk's answer leaves in #launches.
  if (b.type === 'jump' && b.channel === 'C4') return lands();
  return false;
};
const NOW = "(() => { const b = document.getElementById('held'); return { held: slk.holding(), cause: b?.dataset?.cause || '', banner: slk.holding() && b ? (b.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 200) : '', open: slk.layers.filter((l) => l.open()).map((l) => l.name), keys: keyboardAt().focus.part, channel: keyboardAt().parts.channel || '' }; })()";
const layer = (name) => layers.find((l) => l.name === name);
// kbRow is the Jump box's row his keys are on.
const kbRow = () => js(`document.querySelector('.jump-shade .jump-row[aria-selected="true"]')?.textContent.trim() || ''`);
// Each way: the layer it starts in, the part of slk's change (its team),
// his act, the type it sends, and whether his keys land where he named.
const WAYS = [
  { name: 'the Jump box, Enter on #launches', layer: 'jump', team: 'T1', type: 'jump', named: true,
    act: async (r) => { r.row = await kbRow(); await page.key('Enter'); } },
  { name: 'the Jump box, a press on #launches', layer: 'jump', team: 'T1', type: 'jump', named: true,
    act: async () => { await page.click('.jump-shade .jump-row[data-id="C2"]'); } },
  { name: "the marks list, mark a (in #launches)", layer: 'marks-list', team: 'T1', type: 'jump-to-mark', named: true,
    act: async () => { await until(() => js("!!document.querySelector('.marks-row')")); await page.key('a'); } },
  { name: "the wait for a mark letter, a (in #launches)", layer: 'marks-wait', team: 'T1', type: 'jump-to-mark', named: true, reading: true,
    act: async () => { await page.key('a'); } },
  { name: 'the workspace menu, Harbor Loop Co-op (slk switched there)', layer: 'workspaces', team: 'T2', type: 'switch-workspace', named: true,
    act: async () => { await page.key('2'); } },
  { name: 'the Jump box, Enter on #field-ops (slk stays in #launches)', layer: 'jump', team: 'T1', type: 'jump', named: false,
    act: async (r) => { await page.key('ArrowDown'); r.row = await kbRow(); await page.key('Enter'); } },
];
const rows = [];
const reps = +(process.env.OJ_REPS || 3);
for (const way of WAYS) {
  for (const change of [true, ...(way.name === WAYS[0].name ? [false] : [])]) {
    for (let rep = 0; rep < reps; rep++) {
      const r = { way: way.name, change, rep };
      Object.assign(state, { team: 'T1', conv: 'C1', thread: true, th: '', view: '' });
      marks.listed = false;
      marks.jumpList = way.layer !== 'marks-wait';
      s.push('marks');
      await page.size(1440, 900);
      await reset({ thread: true, w: 1440 });
      await page.endHold();
      await layer(way.layer).open();
      await caughtUp();
      await sleep(300);
      await page.endHold();
      r.open = (await js(NOW)).open;
      if (change) {
        Object.assign(state, { team: way.team, conv: 'C2', thread: false });
        s.push(...GROUND, { by: '' });
        await caughtUp();
        await sleep(250);
        r.changeSaid = (await js(NOW)).banner.slice(0, 120);
        for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
      }
      const n0 = s.posts.length;
      await way.act(r);
      await sleep(400);
      await caughtUp();
      r.sent = s.posts.slice(n0).filter((p) => p.type === way.type).map((p) => p.channel || p.letter || p.to);
      r.after = await js(NOW);
      for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
      console.log('INFO', JSON.stringify(r));
      rows.push(r);
    }
  }
}
for (const way of WAYS.filter((w) => w.named && !w.reading)) {
  const rs = rows.filter((r) => r.way === way.name && r.change);
  check(`after slk moved the ground under ${way.name.split(',')[0]}, his own ${way.type} to where slk moved (${way.name}) sends once and holds nothing, his keys in #launches (${rs.length} reps)`,
    rs.length === reps && rs.every((r) => r.open.includes(way.layer) && r.sent.length === 1 && !r.after.held && /C2\/$/.test(r.after.channel)), rs);
}
// The wait for a mark letter closes at his letter, before slk's answer
// lands him: listed for reading (sent to the coordinator).
const waitRows = rows.filter((r) => WAYS.find((w) => w.name === r.way).reading);
check("(listed for reading) after slk moved the ground under the wait for a mark letter, whether his ' then a holds", true, waitRows.map((r) => ({ open: r.open, sent: r.sent, held: r.after.held, banner: r.after.banner.slice(0, 120) })));
const control = rows.filter((r) => !r.change);
check(`the control (no change first): his jump to #launches sends and holds nothing (${control.length} reps)`, control.length === reps && control.every((r) => r.sent.length === 1 && r.sent[0] === 'C2' && !r.after.held), control);
const elsewhere = rows.filter((r) => r.way === WAYS.at(-1).name);
check(`a jump to #field-ops that slk's answer leaves in #launches, where slk had moved under the Jump box, holds: his keys are not where he named (${elsewhere.length} reps)`,
  elsewhere.length === reps && elsewhere.every((r) => r.sent.length === 1 && r.sent[0] === 'C4' && r.after.held && /slk moved on its own/.test(r.after.banner)), elsewhere);
done();

// An act of his in a layer is judged at its start against the ground the
// layer works on (page.js, holdUnapprovedLayerAct). What it works on is
// read here from the layers table itself (layerActs), not from the
// page's check of it: its origin, the channel, no ground part, or every
// ground part (a kind with no row too).
//
// Every layer of the hold walk's table (holdwalk/table.mjs), opened from
// each start (starts), then slk changes a ground part
// (the thread changes, the thread closes, the channel changes, a view
// over the channel). He ends the hold that change starts, if one does,
// and does the layer's act, by Enter and by a press on its first item:
// - when a part the layer works on changed, the act holds at its start
//   and slk hears nothing from it; the banner names that part as it is
//   now; he ends that hold, and the same act then is not held at its
//   start;
// - when only a part it does not work on changed (a control), the act
//   does not hold at its start: its request reaches slk;
// - no act holds after it either (slk's answer, his keys landing as the
//   layer closes), unless something other than his act changed after it
//   (a commit by no request of his: lateHolds) or the act closed the
//   layer over a part the change moved that no hold named, where the
//   change's banner said the page stops (closeHolds); the same act with
//   nothing changed holds nothing at all;
// - a part the change's hold named under the layer he has seen: ending
//   that hold approved it (page.js, holdEnds), and an act on it acts;
// - a press on a message's text in a column the change moved, outside a
//   layer that closes and acts, holds at its down when that column is
//   one he has not seen since, and after he ends that hold the layers and
//   the cursor are as they were; on a column he has seen it closes the
//   layer and nothing holds (PRESS_TEXT).
// A layer the change closes has nothing left to act in. LAYER=<words>
// walks the layers whose name has them. Both headers' commands menus are
// walked: the thread header's (the table's row) and the channel header's.
// Invented content.
import { check, page, reset, caughtUp, layerRows, fieldRows } from './holdwalk/table.mjs';
import { state, s, js, sel, P } from './layers/setup.mjs';
import { done, sleep, deadlineIn, postedAlone } from './lib.mjs';

deadlineIn(4_200_000);
// slk takes every request: a refusal holds for its own reason. A
// question's answer is settled done, as slk settles it, so the question
// opens again in the next cell (slk.ask.waiting).
state.refuse = () => false;
// A join slk answers done leaves the page knowing the channel joined, so
// its question would not open again: it is left unanswered.
const answered = new Set(['delete', 'hide-author', 'drafts-delete', 'apphome-press', 'load-images', 'remove-preview', 'press', 'forward']);
state.answer = (b) => {
  if (!answered.has(b.type)) return false;
  setTimeout(() => {
    state.outcomes.push([b.id, 'done']);
    s.push('outcomes');
  }, 50);
  return true;
};
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
// groundNow is each ground part's target now (page.js, partsNow).
const groundNow = () => js('JSON.stringify(Object.fromEntries(Object.entries(partsNow()).filter(([p]) => groundPart(p))))');
const changes = {
  'the thread changes': () => { state.th = 'other'; s.push('head', 'thread', 'box', { by: '' }); },
  'the thread closes': () => { state.thread = false; s.push('head', 'thread', 'box', { by: '' }); },
  'the channel changes': () => { state.conv = 'C2'; s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' }); },
  'a view over the channel': () => { state.view = 'drafts'; s.push('view-drafts', 'channel-head', 'channel', 'channel-box', { by: '' }); },
};
// Where his keys are before he opens the layer: as its opener leaves
// them (most select a thread message first), on a channel message, in the
// message box, in the reply box.
const starts = {
  'its own way': async () => {},
  'a channel message': async () => { await sel('c-5.0'); },
  'the message box': async () => { await page.click('#col-chan textarea'); await caughtUp(); await page.endHold(); },
  'the reply box': async () => { await sel(`m-${P}`); await page.click('#box'); await caughtUp(); await page.endHold(); },
};
const held = () => js('slk.holding()');
// PRESS_TEXT is a press on a message's text in a column the change moved,
// outside the layer: on a column he has not seen since, it holds at its
// down, and once he ends that hold the layers and the cursor are as they
// were before it (the banner says his keys are in the layer, and they
// are; the press leaves nothing behind).
const PRESS_TEXT = "a press on a message's text in the changed column";
const cursorNow = () => js(`JSON.stringify([slk.layers.filter((l) => l.open()).map((l) => l.name), (() => { const a = document.activeElement; return a ? [a.tagName, a.id, a.className] : null; })()])`);
const textIn = (col) => js(`(() => { for (const e of document.querySelectorAll(${JSON.stringify(`${col} article.msg .body p`)})) { const r = e.getBoundingClientRect(); const x = Math.round(r.left + 10), y = Math.round(r.top + Math.min(8, r.height / 2)); if (r.width && y > 40 && y < innerHeight - 40 && e.contains(document.elementFromPoint(x, y))) return [x, y]; } return null; })()`);
const pressedText = [];
const open = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const layerOf = (name) => `slk.layers.find((l) => l.open() && l.name === ${JSON.stringify(name)})`;
// item is the first control of the layer's own on screen and on top.
const item = (name) => js(`(() => {
  const el = ${layerOf(name)}?.el?.();
  if (!el) return null;
  for (const e of el.querySelectorAll('button, [role="menuitem"], [role="option"], .cmd-item, .jump-row, .me-row, a[href]')) {
    const r = e.getBoundingClientRect();
    const x = Math.round(r.left + Math.min(20, r.width / 2)), y = Math.round(r.top + r.height / 2);
    if (r.width && y > 0 && y < innerHeight && e.contains(document.elementFromPoint(x, y))) return [x, y, (e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\\s+/g, ' ').slice(0, 30)];
  }
  return null;
})()`);
// sent is what the page sent slk since n that an act of his sends (not a
// read, a save or a look: postedAlone).
const sent = (n) => s.posts.slice(n).filter((p) => !postedAlone.includes(p.type) && !['seen', 'typing', 'read'].includes(p.type)).map((p) => p.type);
// overNow is the ground parts layerActs says the layer works on now.
const overNow = (name) => js(`(() => {
  const l = ${layerOf(name)};
  if (!l) return [];
  const v = layerActs[l.name] || 'every ground part';
  if (v === 'no ground part') return [];
  if (v === 'the channel') return ['channel'];
  const o = v === 'its origin' ? originOf(l) : '*';
  return groundPart(o) ? [o] : Object.keys(partsNow()).filter(groundPart);
})()`);
const unapprovedNow = async (name) => {
  const over = await overNow(name);
  return js(`(() => { const parts = partsNow(); return ${JSON.stringify(over)}.filter((p) => (choice.approved()[p] || '') !== (parts[p] || '')); })()`);
};

const only = process.env.LAYER || '';
const chanCommands = { name: 'commands (channel header) open', layer: 'commands', deps: ['chan', 'conv'], enter: async () => { await sel('c-5.0'); await page.click('#chan-head .cmd-more'); } };
const rows = [...layerRows, chanCommands, ...fieldRows.filter((r) => r.layer)].filter((r) => !only || r.name.includes(only));
// byOther says whether a commit since commit n was by no request of his:
// something other than his act changed after it.
const byOther = (n) => s.commits.slice(n).some((c) => !c.by);
const bad = [];
const walked = [];
const skipped = [];
let heldCells = 0;
let controlCells = 0;
let seenCells = 0; // controls where the change's hold named a part the layer works on
// acts: what each control's act did, by its row, start and way: what it
// sent and whether its layer stayed open. A seen cell's act must do what
// its twin does, the same act where nothing the layer works on changed.
const acts = [];
let stopCells = 0; // h into the channel column after a press closed the layer
const lateHolds = [];
const closeHolds = [];
for (const row of rows) {
  for (const [sn, start] of Object.entries(starts)) {
    for (const [cn, change] of Object.entries(changes)) {
      for (const way of ['Enter', 'a press on its first item', PRESS_TEXT]) {
        const cell = `${row.name}, from ${sn}, ${cn}, ${way}`;
        try {
          await reset({ thread: true, ...(row.start || {}) });
          await start();
          await row.enter();
          await caughtUp();
          await page.endHold();
          await sleep(100);
          // On the command line he types a command slk runs (:version), so
          // its Enter posts.
          if (row.layer === 'command-line') await page.type('version');
          if (!(await open()).includes(row.layer)) { skipped.push(`${cell}: the ${row.layer} did not open`); continue; }
          const actsOn = await overNow(row.layer);
          // What he has not approved under the layer before slk's change
          // (a view slk showed as the layer opened), and what the change
          // changes, by the parts' targets before and after it.
          const pre = await unapprovedNow(row.layer);
          const before = JSON.parse(await groundNow());
          change();
          await caughtUp();
          await sleep(200);
          if (!(await open()).includes(row.layer)) { walked.push(`${cell}: closed by the change`); continue; }
          // The hold the change starts, if one does: he ends it, and its
          // banner's lines are what he saw.
          let changeBanner = '';
          for (let i = 0; i < 3 && (await held()); i++) {
            changeBanner += `${(await page.banner())?.text || ''}\n`;
            await page.endHold();
          }
          if (!(await open()).includes(row.layer)) { skipped.push(`${cell}: the ${row.layer} closed as he ended the change's hold`); continue; }
          // The change's banner says each part that closed once: its
          // "under it closed" line, or "... closed too.", not both.
          const closedUnder = [...changeBanner.matchAll(/\bThe (\w+) under it closed\b/g)].map((m) => m[1]);
          const closedToo = [...(changeBanner.match(/(?:^|[.\n] ?)([^.\n]*) closed too\./)?.[1] || '').matchAll(/\bthe (\w+)/gi)].map((m) => m[1].toLowerCase());
          if (closedUnder.some((w) => closedToo.includes(w))) bad.push([cell, `the change's banner says a part closed twice: ${JSON.stringify(changeBanner)}`]);
          // He approved the layer, not the ground under it, as he ended
          // the change's hold: a part the layer is over that the change
          // changed is still unapproved.
          const unapproved = await unapprovedNow(row.layer);
          const after = JSON.parse(await groundNow());
          const moved = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((p) => (before[p] || '') !== (after[p] || ''));
          // Ending a hold with his keys in the layer approves the parts the
          // layer works on, which its banner names (page.js, holdEnds):
          // what the change's hold named under the layer he has seen, and
          // only what it did not name is still to hold. A part it should
          // have named and did not fails here.
          const namesPart = (p, text) => new RegExp(`The ${p === 'cover' ? 'view' : p} under it (is now|closed)`, 'i').test(text) || (p === 'channel' && /under it is now/i.test(text));
          const changed = actsOn.filter((p) => moved.includes(p) || pre.includes(p));
          const seen = changeBanner ? changed.filter((p) => namesPart(p, changeBanner)) : [];
          if (changeBanner && seen.length !== changed.length) bad.push([cell, `the change's hold named ${JSON.stringify(seen)} of ${JSON.stringify(changed)} under the layer: ${JSON.stringify(changeBanner)}`]);
          const expect = changed.filter((p) => !seen.includes(p));
          if (way === PRESS_TEXT) {
            const col = moved.includes('thread') ? '#thread' : moved.includes('channel') ? '#channel' : '';
            const xy = col && (await textIn(col));
            if (!xy) { skipped.push(`${cell}: no message text on screen in a column the change moved`); continue; }
            const was = await cursorNow();
            const n = s.posts.length;
            const outside = await js(`outsidePress[${JSON.stringify(row.layer)}]`);
            // A press that closes the layer and acts is judged by the part
            // it lands in: the change moved it, and unless the change's hold
            // named it he has not approved it, so the press holds at its
            // start (the lib's press wrapper is told so).
            const part = col.slice(1);
            const holds = outside !== 'closes it' && !(changeBanner && namesPart(part, changeBanner));
            if (holds) page.refusedPress(`the ${row.layer} closes and acts on the ${part}, which changed unapproved: the press holds at its start`);
            await page.mouse(xy[0], xy[1], true);
            await sleep(250);
            await caughtUp();
            const wasHeld = await held();
            const banner = ((await page.banner())?.text || '').replace(/\n/g, ' / ');
            for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
            const now = await cursorNow();
            pressedText.push(`${cell}: ${wasHeld ? 'held' : 'not held'}, ${now === was ? 'as before' : `before ${was}, after ${now}`}`);
            // A press outside a layer that only closes it (outsidePress
            // 'closes it') needs no approval and never holds (page.js,
            // holdUnapprovedPress): it closes the layer and sends nothing.
            if (outside === 'closes it') {
              if (wasHeld || sent(n).length || (await open()).includes(row.layer)) bad.push([cell, `a press that only closes the ${row.layer}: ${wasHeld ? 'held' : 'not held'}, sent ${JSON.stringify(sent(n))}, open ${JSON.stringify(await open())}`]);
              // His keys stayed in the thread: h then takes them into the
              // channel column, where the change's banner said the page
              // stops again. It holds, and sends nothing.
              else if (col === '#channel' && (await js("!slk.list?.active() && !!slk.col?.closest('#col-main')"))) {
                stopCells++;
                const n3 = s.posts.length;
                await page.key('h');
                await sleep(150);
                await caughtUp();
                const stopped = await held();
                if (!stopped || sent(n3).length) bad.push([cell, `after the press closed the ${row.layer}, h into the channel column the change's banner said stops: ${stopped ? 'held' : 'did not hold'}, sent ${JSON.stringify(sent(n3))}`]);
                for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
              }
              continue;
            }
            if (holds && (!wasHeld || sent(n).length || now !== was)) bad.push([cell, `the press ${wasHeld ? 'held' : 'did not hold'} (${JSON.stringify(banner)}), sent ${JSON.stringify(sent(n))}; layers and cursor before ${was}, after he ended the hold ${now}`]);
            // On a part the change's hold named, which he approved, the press
            // closes the layer and acts as outside it: nothing holds.
            if (!holds && (wasHeld || (await open()).includes(row.layer))) bad.push([cell, `a press on the ${part} he approved: ${wasHeld ? `held (${JSON.stringify(banner)})` : 'not held'}, open ${JSON.stringify(await open())}`]);
            continue;
          }
          if (expect.some((p) => !unapproved.includes(p))) bad.push([cell, `ending the change's hold approved ${expect.join(' ')}, under the layer`]);
          const at = way === 'Enter' ? null : await item(row.layer);
          if (way !== 'Enter' && !at) { skipped.push(`${cell}: no item on screen`); continue; }
          const act = async () => {
            if (at) await page.mouse(at[0], at[1], true);
            else await page.key('Enter');
            await sleep(250);
            await caughtUp();
          };
          const n = s.posts.length;
          const c0 = s.commits.length;
          await act();
          const first = { held: await held(), sent: sent(n), banner: (await page.banner())?.text || '', part: (await page.banner())?.part || '' };
          if (expect.length) {
            heldCells++;
            const named = expect.every((p) => new RegExp(`The ${p === 'cover' ? 'view' : p} under it (is now|closed)`, 'i').test(first.banner) || (p === 'channel' && /under it is now/i.test(first.banner)));
            walked.push(`${cell}: works on ${actsOn.join(' ')}, ${unapproved.join(' ')} unapproved: ${first.held ? 'held' : 'acted'}${first.sent.length ? ', sent ' + first.sent.join(' ') : ''}`);
            if (!first.held || first.sent.length || !named) bad.push([cell, `works on ${actsOn.join(' ')}; ${unapproved.join(' ')} changed: the act ${first.held ? 'held' : 'did not hold'}, sent ${JSON.stringify(first.sent)}, banner ${JSON.stringify(first.banner)}`]);
            else {
              await page.endHold();
              const still = await unapprovedNow(row.layer);
              if (still.length) bad.push([cell, `ending the act's hold left ${still.join(' ')} unapproved`]);
              else if ((await open()).includes(row.layer) && (way === 'Enter' || (await item(row.layer)))) {
                const n2 = s.posts.length;
                const c2 = s.commits.length;
                await act();
                const again = { held: await held(), sent: sent(n2), banner: ((await page.banner())?.text || '').replace(/\n/g, ' / ') };
                if (again.held && !again.sent.length) bad.push([cell, `after he ended the act's hold, the same act held again at its start: ${JSON.stringify(again.banner)}`]);
                else if (new Set(again.sent).size !== again.sent.length) bad.push([cell, `after he ended the act's hold, the act posted more than once: ${again.sent.join(' ')}`]);
                else if (row.layer === 'command-line' && way === 'Enter' && JSON.stringify(again.sent) !== '["command-line"]') bad.push([cell, `after he ended the act's hold, :version's Enter sent ${JSON.stringify(again.sent)}, not one command-line`]);
                else if (again.held && byOther(c2)) lateHolds.push(`${cell}: after the act's hold, sent ${again.sent.join(' ')}, then held after a change by no request of his: ${again.banner}`);
                else if (again.held) bad.push([cell, `after he ended the act's hold, the act sent ${again.sent.join(' ')} and then held, with nothing changed but by his act: ${JSON.stringify(again.banner)}`]);
              }
            }
          } else {
            controlCells++;
            if (seen.length) seenCells++;
            acts.push({ cell, twin: `${row.name} | ${sn} | ${way}`, row, sn, way, seen: seen.length > 0, sent: first.sent, open: (await open()).includes(row.layer), held: first.held });
            // An act on what the change's hold named, which he approved:
            // its request once, and the command line's Enter one command.
            if (seen.length && new Set(first.sent).size !== first.sent.length) bad.push([cell, `on what the change's hold named, the act posted more than once: ${first.sent.join(' ')}`]);
            if (seen.length && row.layer === 'command-line' && way === 'Enter' && JSON.stringify(first.sent) !== '["command-line"]') bad.push([cell, `on what the change's hold named, :version's Enter sent ${JSON.stringify(first.sent)}, not one command-line`]);
            walked.push(`${cell}: works on ${actsOn.join(' ')}, nothing it works on changed: ${first.held ? 'held' : 'acted'}${first.sent.length ? ', sent ' + first.sent.join(' ') : ''}`);
            // Not held at its start: its request reached slk, or nothing
            // held. A hold after it is owed only where something other than
            // his act changed after it (lateHolds), or where the act closed
            // the layer (sending its request or not) and his keys came back
            // to a part the change moved, or went on from the part he was
            // in because the change closed it ("The thread you were in
            // closed."), and no hold named that part (closeHolds: the
            // change's banner said the page stops there; a hold at its
            // start keeps the layer open).
            const closed = !(await open()).includes(row.layer);
            const back = moved.includes(first.part) ? first.part : moved.find((p) => new RegExp(`\\bThe ${p} you were in closed\\.`).test(first.banner));
            const owedClose = closed && !!back && !(changeBanner && namesPart(back, changeBanner));
            if (first.held && owedClose) closeHolds.push(`${cell}: closed the ${row.layer} over the ${back} the change moved${first.sent.length ? `, sent ${first.sent.join(' ')}` : ''}, then held: ${first.banner.replace(/\n/g, ' / ')}`);
            else if (first.held && !first.sent.length && closed) bad.push([cell, `closed the ${row.layer} and held, his keys in the ${first.part || 'page'}, which no change he has not seen moved: ${JSON.stringify(first.banner)}`]);
            else if (first.held && !first.sent.length) bad.push([cell, `works on ${actsOn.join(' ')}, none of it changed, and the act held at its start: ${JSON.stringify(first.banner)}`]);
            else if (first.held && byOther(c0)) lateHolds.push(`${cell}: sent ${first.sent.join(' ')}, then held after a change by no request of his: ${first.banner.replace(/\n/g, ' / ')}`);
            else if (first.held) bad.push([cell, `sent ${first.sent.join(' ')}, then held, with nothing changed after the act but by it: ${JSON.stringify(first.banner)}`]);
          }
        } catch (e) {
          bad.push([cell, String(e).slice(0, 200)]);
        }
        for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
      }
    }
  }
}
// A layer whose origin the page could not place ('*') is over every
// ground part: the More menu of a thread message, its origin taken as
// unknown, then the channel changes; his Enter there holds, naming the
// channel, and sends nothing.
const unknown = [];
if (!only || 'more'.includes(only)) {
  await reset({ thread: true });
  await layerRows.find((r) => r.layer === 'more').enter();
  await caughtUp();
  await page.endHold();
  await js("originAt.set(slk.layers.find((l) => l.open() && l.name === 'more'), '*')");
  changes['the channel changes']();
  await caughtUp();
  await sleep(200);
  // The change's hold names the channel under the menu (every ground
  // part, its origin unknown); ending it approves the channel (page.js,
  // startHold's actsOnParts), so his Enter then acts, once.
  const said = (await page.banner())?.text || '';
  if (!/The channel under it is now/.test(said)) unknown.push(`the change's hold does not name the channel under the menu: ${JSON.stringify(said)}`);
  for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
  const n = s.posts.length;
  if (!(await open()).includes('more')) unknown.push('the More menu closed as the channel changed');
  else {
    await page.key('Enter');
    await sleep(250);
    await caughtUp();
    const banner = (await page.banner())?.text || '';
    if ((await held()) || JSON.stringify(sent(n)) !== '["copy"]') unknown.push(`Enter in the More menu, its origin unknown, after the channel changed: ${(await held()) ? 'held' : 'did not hold'}, sent ${JSON.stringify(sent(n))}, banner ${JSON.stringify(banner)}`);
  }
  for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
  check('a layer whose origin the page could not place is over every ground part: Enter in it after the channel changed holds and sends nothing', !unknown.length, unknown);
}
// A seen cell's act does its work: it sends what its twin sends, the same
// act from the same start where nothing the layer works on changed, and
// leaves its layer open or closed as the twin does.
// A layer that works on every ground part (the command line) has no
// such cell in the walk: every change here touches it. Its twin is the
// same act from the same start with no change at all.
for (const a of acts.filter((x) => x.seen && !acts.some((y) => !y.seen && y.twin === x.twin)).filter((x, i, all) => all.findIndex((y) => y.twin === x.twin) === i)) {
  try {
    await reset({ thread: true, ...(a.row.start || {}) });
    await starts[a.sn]();
    await a.row.enter();
    await caughtUp();
    await page.endHold();
    await sleep(100);
    if (a.row.layer === 'command-line') await page.type('version');
    const at = a.way === 'Enter' ? null : await item(a.row.layer);
    const n = s.posts.length;
    if (at) await page.mouse(at[0], at[1], true);
    else await page.key('Enter');
    await sleep(250);
    await caughtUp();
    const twinHeld = await held();
    acts.push({ cell: `${a.twin}, nothing changed`, twin: a.twin, seen: false, sent: sent(n), open: (await open()).includes(a.row.layer), held: twinHeld });
    if (twinHeld) bad.push([`${a.twin}, nothing changed`, `with nothing changed, the act held: ${JSON.stringify((await page.banner())?.text || '')}`]);
  } catch (e) {
    bad.push([`${a.twin}, nothing changed`, String(e).slice(0, 200)]);
  }
  for (let i = 0; i < 3 && (await held()); i++) await page.endHold();
}
const unlike = [];
const untwinned = [];
for (const a of acts.filter((x) => x.seen)) {
  const twin = acts.find((x) => !x.seen && x.twin === a.twin);
  if (!twin) untwinned.push(a.cell);
  else if (JSON.stringify(a.sent) !== JSON.stringify(twin.sent) || a.open !== twin.open) unlike.push([a.cell, `sent ${JSON.stringify(a.sent)}, layer ${a.open ? 'open' : 'closed'}; where nothing it works on changed (${twin.cell}) sent ${JSON.stringify(twin.sent)}, layer ${twin.open ? 'open' : 'closed'}`]);
}
console.log('INFO', JSON.stringify({ walked, skipped, lateHolds, closeHolds, pressedText, seenActs: acts.filter((x) => x.seen).map((x) => `${x.cell}: ${x.held ? 'held' : 'acted'}${x.sent.length ? ', sent ' + x.sent.join(' ') : ''}, layer ${x.open ? 'open' : 'closed'}`) }));
check(`an act in a layer holds at its start, sending nothing, when a ground part the layer works on changed unseen, and the banner names that part; after he ends that hold it acts; a part the change's hold named, or only another part changed, it holds nothing, at its start or after it, but where something other than his act changed after it (${lateHolds.length}) or it closed the layer over a change no hold named (${closeHolds.length}) (${heldCells} held cells, ${controlCells} controls, ${seenCells} of them after the change's hold named the part, ${walked.length} walked)`,
  !bad.length && rows.length > 0 && controlCells > 0 && (only || controlCells >= 20), bad);
// Every change in this walk that touches a part a layer works on starts
// its own hold naming that part, and ending it approves the part (page.js,
// holdEnds): so no act here holds at its start (the More menu whose
// origin is unknown, above, is the one that does). A held cell means a
// change slk made under a layer without a hold that names it.
check(`no act holds at its start: every change under a layer here starts a hold naming the part, which he ends (${heldCells} held at their start)`, heldCells === 0, heldCells);
check(`after the change's hold named the part, the act does its work, as the same act where nothing it works on changed (${seenCells} cells, ${seenCells - untwinned.length} with a twin)`,
  !unlike.length && !untwinned.length && (only || seenCells >= 20), { unlike, untwinned });
check(`after a press on the changed channel's text closed the layer, h into the channel column holds (${stopCells} cells)`, only || stopCells > 0, stopCells);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

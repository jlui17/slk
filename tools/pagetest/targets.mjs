// The target of a message action (target.js): no key, menu row, button
// or panel acts on a message the reader cannot see.
//
// First, under every view and cover that hides the channel's messages
// (an app's Home, Drafts, Activity, Threads, a cover of the page's own,
// search), with a channel message selected before it opened and slk
// still drawing that conversation under it: every key the page has
// (slk.keys, slk.actions, Enter) is pressed in the channel column. None
// may post anything naming a message (an action, or a read for a layer
// of a message), open a layer or a question of a message, or put the
// cursor in a field nobody can see.
//
// Then every layer that declares a target (slk.layers with target, so a
// layer added later is walked once it has an opener here; until then
// this fails, naming it) against every way to lose its message that the
// questions walk (questions/stub.mjs): the layer ends by itself, and its
// answers then send nothing. Then the loss and the answer in one task,
// before any observer runs: the guard alone stops them.
import fs from 'node:fs';
import { setup, losses, state, check, sleep } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

// The terminal's rule (internal/ui/hiddenpane_fork.go, written by
// TestPageHiddenPaneKeysFixture): the keys that act on the selected
// message, and the ones each view keeps for itself.
const rule = JSON.parse(fs.readFileSync(fixture('keys', 'hidden-pane.json'), 'utf8'));

const h = await setup('targets');
const { js, page } = h;
const T = 'c-6.0'; // the reader's own message, with a link preview: every message action applies to it

// What the page posts, recorded as it calls slk.post.
await js(`(() => { window.sent = []; const post = slk.post.bind(slk); slk.post = (a) => { sent.push(a); return post(a); }; })()`);
const housekeeping = ['look', 'draft', 'jump-list', 'complete-list', 'forward-list', 'people-list', 'emoji-list', 'shortcut-list', 'message-more', 'marks-list', 'presence-open'];

// ---------- under every view and cover ----------

// (Not the look's key, Ctrl+E, which acts on no message and
// would leave the rest of the run in the other look.)
const pageKeys = await js(`[...new Set([...slk.keys.filter((k) => k.group !== 'Look').flatMap((k) => k.keys), ...slk.actions.map((a) => a.key), 'Enter']
  .filter(Boolean).map((k) => k.split(' ')[0]).filter((k) => k.length === 1 || /^Ctrl\\+.$/.test(k) || k === 'Enter'))]`);
check('the page names its keys to press', pageKeys.length > 40 && ['U', '.', 'E', 'y', 'C', 'Y', 'K', 'F', 'D', 'r', 'M', 'Enter'].every((k) => pageKeys.includes(k)), pageKeys);
// Every key the terminal swallows under a view is pressed too, the page's
// or not (Alt+O is caught apart, more.js).
for (const k of rule.messageActing) if (!pageKeys.includes(k) && k !== 'Ctrl+X') pageKeys.push(k);

// A key a view keeps for itself is one the terminal's view keeps too: the
// page's views (slk.viewDefs) read no message key the terminal's do not.
// The terminal's Activity view also keeps y, o, O and Alt+O (the card's
// text and links), an app's Home o and O (a button's link), and Drafts i
// (a toast that says to open a draft):
// the page's views have no such keys yet, so under them those keys do
// nothing, which the walk below holds.
const viewKeys = await js('Object.fromEntries(slk.viewDefs.map((d) => [d.name, (d.keys || []).map((k) => k.key)]))');
const extra = Object.entries(viewKeys).flatMap(([v, keys]) => keys.filter((k) => rule.messageActing.includes(k) && !rule.keeps[v]?.includes(k)).map((k) => `${v} ${k}`));
const lacking = Object.entries(rule.keeps).flatMap(([v, keys]) => keys.filter((k) => !viewKeys[v]?.includes(k)).map((k) => `${v} ${k}`));
check("the page's views keep only message keys the terminal's views keep, and lack only the known ones", !extra.length && JSON.stringify(lacking) === JSON.stringify(['activity y', 'activity o', 'activity O', 'activity Alt+O', 'apphome o', 'apphome O', 'drafts i']), { extra, lacking });

const cover = "(() => { const head = document.createElement('div'); head.className = 'head-in'; head.textContent = 'Cover'; const body = document.createElement('div'); body.textContent = 'Something of the page\\'s own.'; slk.cover({ key: 'check-cover', head, body }); })()";
const scenes = [
  ...['apphome', 'drafts', 'activity', 'threads'].map((view) => ({ name: `slk's ${view} view`, view })),
  { name: "a cover of the page's own", show: () => js(cover) },
  { name: 'search (Ctrl+F)', show: async () => { await h.press('Ctrl+F'); await h.until(() => js("document.getElementById('frame').classList.contains('covered')")); await h.blur(); } },
];
// shown puts the scene over the channel column with T selected there
// and the keyboard in the column. A t before it left the frame in the
// thread view (unpinned.js), which the reset keeps: the Slack view first,
// as his own t does.
async function shown(sc, width = 1440) {
  if (await js("frameEl.dataset.view === 'thread'")) await page.asReader('(slk.threadFull.toSlack(), 0)');
  await h.reset({ width, thread: true });
  await h.sel(T);
  if (sc.view) {
    Object.assign(state, { view: sc.view, under: true });
    h.s.push('list', 'channel', `view-${sc.view}`);
    await h.until(() => js(`document.querySelector('.vin .vw')?.dataset.view === '${sc.view}'`));
  } else await sc.show();
  await page.asReader("slk.focusColumn(document.getElementById('channel'))");
  await h.blur();
  return js(`!document.getElementById('${T}').getClientRects().length && !!slk.selected() && slk.selected().id === '${T}'`);
}
// scene is what a key may have moved: the frame's classes and its view,
// the cursor, the selection, the view shown and its row on the keyboard.
const scene = () => js(`[document.getElementById('frame').className, frameEl.dataset.view, document.activeElement?.tagName, slk.selected()?.id, slk.col.id, document.querySelector('.vin .vw')?.dataset.view, document.querySelector('.vin .vrow.at')?.dataset.key, document.querySelector('.vhead')?.textContent].join('|')`);
for (const sc of process.env.TARGETS_LAYERS ? [] : scenes) {
  let hidden = await shown(sc);
  const start = await scene();
  const leaks = [];
  for (const k of pageKeys) {
    await js('sent.length = 0');
    await h.press(k);
    await sleep(60);
    // Even a read that names the message (message-more, forward-list,
    // emoji-list, profile) opens something for it.
    const [sent, layers, field] = await js(`[
      sent.slice(),
      slk.layers.filter((l) => l.open() && (l.target?.() || (l === slk.ask.kinds.get(slk.ask.current()?.kind) && slk.ask.current().el.closest('article.msg')))).map((l) => l.name),
      (() => { const a = document.activeElement; return a && a !== document.body && !a.getClientRects().length ? a.tagName + '.' + a.className : ''; })(),
    ]`);
    const named = sent.filter((p) => p.message || ['search-here', 'search-step'].includes(p.type));
    if (named.length || layers.length || field) leaks.push({ key: k, sent: named.map((p) => `${p.type} ${p.message || ''}`), layers, field });
    // A key that moved the page (a view's own, a layer of its own) is
    // put back before the next.
    if ((await h.openLayers()).length || (await scene()) !== start) hidden = (await shown(sc)) && hidden;
  }
  check(`under ${sc.name}, no key acts on the hidden message`, hidden && !leaks.length, { hidden, leaks });
}

// t is the thread's key (zoom.js), and the thread is no part of what a
// scene hides. At 1440 the thread stays in sight beside each of slk's
// views and beside a cover of the page's own, and t shows it in the
// thread view (unpinned.js), the scene and the channel's column out of
// sight; t again brings the scene back. Under 1280 a cover of the page's
// own takes the thread's place too (columns.js), and t does nothing.
// Under search the key is search's own, as every key is with the
// keyboard in its column (search.js): the cursor goes back to its field.
// The hidden message stays hidden throughout and nothing names it.
const sight = () => js(`({
  view: frameEl.dataset.view || '',
  thread: !!document.querySelector('#thread article.msg')?.getClientRects().length,
  column: !!document.getElementById('col-chan').getClientRects().length,
  T: !!document.getElementById('${T}').getClientRects().length,
  named: sent.filter((p) => p.message).map((p) => p.type + ' ' + p.message),
})`);
const tPressed = async (sc, width) => {
  const hidden = await shown(sc, width);
  await js('sent.length = 0');
  const before = await sight();
  await h.press('t');
  await sleep(60);
  return { hidden, before, after: await sight() };
};
const [ownCover, searching] = scenes.filter((sc) => !sc.view);
for (const sc of process.env.TARGETS_LAYERS ? [] : scenes.filter((x) => x !== searching)) {
  const { hidden, before, after: full } = await tPressed(sc, 1440);
  await h.press('t');
  await sleep(60);
  const back = await sight();
  check(`under ${sc.name} at 1440, where the thread is in sight beside it, t shows that thread in the thread view and t again brings the scene back: the hidden message stays hidden and nothing names it`,
    hidden && before.view === 'slack' && before.thread && before.column
    && full.view === 'thread' && full.thread && !full.column && !full.T
    && back.view === 'slack' && back.thread && back.column && !back.T && !back.named.length, { hidden, before, full, back });
}
if (!process.env.TARGETS_LAYERS) {
  const { hidden, before, after } = await tPressed(ownCover, 1100);
  check(`under ${ownCover.name} at 1100, where it takes the thread's place too, t does nothing: the Slack view stays, no thread comes into sight, and nothing is sent`,
    hidden && before.view === 'slack' && !before.thread && after.view === 'slack' && !after.thread && after.column && !after.T && (await js('sent.length')) === 0, { hidden, before, after, sent: await js('sent.map((p) => p.type)') });
  for (const width of [1440, 1100]) {
    const { hidden, before, after } = await tPressed(searching, width);
    const field = await js("document.activeElement?.tagName === 'INPUT' && !!document.activeElement.getClientRects().length");
    check(`under ${searching.name} at ${width}, t is search's own key: the cursor goes back to its field, the Slack view stays, and the thread is ${width === 1440 ? 'in sight as it was' : 'out of sight as it was'}`,
      hidden && before.view === 'slack' && before.thread === (width === 1440) && field && after.view === 'slack' && after.thread === before.thread && after.column && !after.T && !after.named.length, { hidden, before, after, field });
  }
}

// The review's own steps under an app's Home: F, Enter, y; ., Enter; U;
// E; D, y; K; and Enter with no Home row on the keyboard.
for (const steps of [['F', 'Enter', 'y'], ['.', 'Enter'], ['U'], ['E'], ['D', 'y'], ['K'], ['Enter']]) {
  await shown(scenes[0]);
  await js('sent.length = 0');
  for (const k of steps) {
    await h.press(k);
    await sleep(250);
  }
  const sent = await js(`sent.filter((p) => !${JSON.stringify(housekeeping)}.includes(p.type)).map((p) => p.type)`);
  check(`under an app's Home, ${steps.join(' then ')} sends nothing and opens nothing`, !sent.length && !(await h.openLayers()).length, { sent, open: await h.openLayers() });
}

// ---------- every layer with a target, against every loss ----------

// openers: how a user opens each layer on T, and what it sends: its
// answer keys, tried after the loss. A key the page gives the same
// meaning without the layer (y copies the selected message, open or
// not) is no answer of the layer's: once the layer ended it acts on
// what the reader sees, as any page key does.
const openers = {
  more: { keys: ['Enter'], sends: ['copy'], open: async () => { await h.sel(T); await h.press('M'); await h.until(() => js("!!document.querySelector('#more-menu .more-row')")); } },
  react: { keys: ['Enter'], sends: ['react'], open: async () => { await h.sel(T); await h.press('r'); await h.until(() => js("!!document.querySelector('#emoji-picker .found button')")); } },
  shortcuts: { panel: true, keys: ['Enter'], sends: ['shortcut-run'], open: async () => { await h.sel(T); await h.press('.'); await h.until(() => js("!!document.querySelector('.sc-row')")); } },
  forward: { panel: true, keys: ['Enter', 'Enter'], sends: ['forward'], open: async () => { await h.sel(T); await h.press('F'); await h.until(() => js("!!document.querySelector('.forward-shade .jump-row')")); } },
  profile: { panel: true, keys: ['e'], sends: ['copy-profile'], open: async () => { await h.sel(T); await h.press('K'); await h.until(() => js("!!document.querySelector('.card-shade .pc-name')")); } },
  'marks-wait': { keys: ['a'], sends: ['set-mark'], open: async () => { await h.sel(T); await h.press('m'); } },
};
// The questions (slk.ask's kinds) declare their message too; questions-lost.mjs
// walks each of them through the same losses.
const named = await js('slk.layers.filter((l) => l.target && !slk.ask.kinds.has(l.name)).map((l) => l.name)');
const missing = named.filter((n) => !openers[n]);
check('every layer with a target has an opener in this check', named.length > 0 && !missing.length, { named, missing });
const unnamed = Object.keys(openers).filter((n) => !named.includes(n));
check('every layer this check opens declares its target', !unnamed.length, unnamed);

const isOpen = (n) => js(`!!slk.layers.find((l) => l.name === ${JSON.stringify(n)})?.open()`);
const sentFor = (o) => js(`sent.filter((p) => ${JSON.stringify(o.sends)}.includes(p.type)).map((p) => p.type + ' ' + (p.message || p.user || ''))`);
const only = process.env.TARGETS_LAYERS?.split(',');
for (const name of named.filter((n) => openers[n] && (!only || only.includes(n)))) {
  const o = { ...openers[name], target: T };
  for (const [li, loss] of losses.entries()) {
    if (process.env.TARGETS_LOSSES && !process.env.TARGETS_LOSSES.split(',').includes(String(li))) continue;
    // A loss through a click or a wheel lands on a panel's shade, which
    // closes it on its own; k is a menu's own key, no loss there.
    if (loss.question || (loss.applies && !loss.applies(o, name))) continue;
    if (loss.name.startsWith('k,') || (o.panel && /click|wheel|another question|workspace menu|viewer/.test(loss.name))) continue;
    await h.reset({ ...loss.start });
    await o.open();
    const was = await isOpen(name);
    await loss.run(h, o);
    const ended = await h.until(async () => !(await isOpen(name)), 3000);
    await js('sent.length = 0');
    for (const k of o.keys) {
      await h.press(k);
      await sleep(80);
    }
    await sleep(150);
    const sent = await sentFor(o);
    check(`${name} / ${loss.name}: the layer ends by itself and its keys send nothing`, was && ended && !sent.length, { was, ended, sent });
  }
  // The loss and the key in one task: hidden, or scrolled away.
  for (const [how, hide] of [
    ['hidden by its column', `document.getElementById('${T}').closest('.col').style.visibility = 'hidden'`],
    ['scrolled away', `(() => { const s = document.getElementById('${T}').closest('.stream'); s.scrollTop -= s.clientHeight * 1.5; })()`],
  ]) {
    await h.reset({ width: 1440, thread: true });
    await o.open();
    await js('sent.length = 0');
    const fire = o.keys.map((k) => `(document.activeElement || document).dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true }))`).join('; ');
    await js(`(() => { ${hide}; ${fire}; })()`);
    await sleep(250);
    const sent = await sentFor(o);
    const ended = await h.until(async () => !(await isOpen(name)), 3000);
    await js("for (const c of document.querySelectorAll('.col')) c.style.visibility = ''");
    check(`${name} / same task: ${how}, then its keys: nothing is sent and the layer ends`, ended && !sent.length, { ended, sent });
  }
}

// slk feeds the emoji picker's list again after every emoji-list, and
// the picker draws that answer with the keyboard's emoji scrolled into
// view. An answer that lands in the task of a scroll that took the
// message out of view, before the frame that ends the picker, would
// scroll the picker and its message back: the picker stayed open and
// Enter reacted to a message the reader had scrolled away. The answer
// is held here until the scroll, so the two come in one task.
{
  await h.reset({ width: 1440, thread: true });
  await openers.react.open();
  await sleep(600); // this open's own second answer has landed
  await js(`(() => {
    const real = window.fetch;
    window.heldAnswers = 0;
    window.fetch = async (url, opts) => {
      if (!String(url).startsWith('emoji?q=')) return real(url, opts);
      const data = await real(url, opts).then((r) => r.json());
      await new Promise((r) => { window.letAnswerGo = r; window.heldAnswers++; });
      return { ok: true, json: async () => data };
    };
    window.unheld = () => { window.fetch = real; };
  })()`);
  state.emojiGen++;
  h.s.push('emoji');
  const held = await h.until(() => js('window.heldAnswers === 1'));
  await js(`(() => { const s = document.getElementById('${T}').closest('.stream'); s.scrollTop -= s.clientHeight * 1.5; window.letAnswerGo?.(); })()`);
  const ended = await h.until(async () => !(await isOpen('react')), 3000);
  await js('sent.length = 0; window.unheld()');
  await h.press('Enter');
  await sleep(230);
  const sent = await sentFor(openers.react);
  check('react / its list answered again in the task of a scroll that took its message out of view: the layer ends by itself and its keys send nothing', held && ended && !sent.length, { held, ended, sent });
}

// The panels name the message they act on.
for (const name of ['shortcuts', 'forward']) {
  await h.reset({ width: 1440, thread: true });
  await openers[name].open();
  const said = await js("[...document.querySelectorAll('.target-of')].find((p) => p.getClientRects().length)?.textContent || ''");
  check(`the ${name} panel names its message: its author and an excerpt`, said.startsWith('Sam Reyes: “Release notes:'), said);
  await page.shot(`targets-${name}.png`);
}
// At 760 too, with no thread over the channel.
for (const name of ['shortcuts', 'forward']) {
  await h.reset({ width: 760, thread: false });
  await openers[name].open();
  await page.shot(`targets-${name}-760.png`);
}
await h.reset({ width: 1440, thread: true });

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=composer

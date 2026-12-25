// What the layers-*.mjs checks share: a stub slk with a thread of files
// and images, a channel with a mention, a preview and a Block Kit card,
// the page in headless Chrome with what it posts recorded (sent, less
// its housekeeping), every layer and how it opens, every field and how
// it takes the cursor. Each check imports it and gets its own stub and
// page. The page's layers and its keys (slk.layer in page.js): while a
// layer is open (a question under a message, a menu, a picker, Jump, All
// keys, the image viewer), no key reaches anything under it; while a
// field has the cursor, no page key acts.
import fs from 'node:fs';
import { stub, browser, sleep, esc, fixture, movers } from '../lib.mjs';

const P = '1796290860.000100'; // a file
const R = '1796291880.000100'; // two images
const M = '1796292720.000100'; // two files, made his own below
const T = '1796293800.000100'; // a held image
const THREAD = `C1/${P}`;
const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const threadHTML = fs.readFileSync(fixture('files', 'thread.html'), 'utf8')
  .replace(`<article class="msg" id="m-${M}"`, `<article class="msg own" id="m-${M}"`);
const mentionMsg = '<article class="msg" id="c-5.0"><time class="time" title="Today">11:52<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Notes are in <button type="button" class="mention" data-channel="C7" data-name="launch-retro">#launch-retro</button>.</p><div class="reacts"><button type="button" class="react" data-emoji="eyes" title=":eyes:" aria-pressed="false"><span class="emoji">👀</span>3</button></div></div></div></article>';
// The mention's 👀 once the reader's reaction is on it (state.eyes).
const eyesPressed = mentionMsg.replace('aria-pressed="false"><span class="emoji">👀</span>3', 'aria-pressed="true"><span class="emoji">👀</span>4');
const ownPreview = '<article class="msg own" id="c-6.0"><time class="time" title="Today">11:58<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Sam Reyes</span></div><div class="body"><p>Release notes: <a href="https://notes.example/r12" target="_blank" rel="noopener noreferrer">notes.example/r12</a></p><div class="att"><b>Release 12</b><p>What changed in the kiosk app.</p></div></div></div></article>';
// A message with Block Kit buttons, one of which Slack has confirm first.
const card = fs.readFileSync(fixture('button', 'thread.html'), 'utf8').match(/<article class="msg" id="m-1764927660\.000100">.*?<\/article>/s)[0].replace('id="m-1764927660.000100"', 'id="c-7.0"');
const WS = [['T1', 'Tidewater Bikes', 'TB'], ['T2', 'Harbor Loop Co-op', 'HL'], ['T3', 'Pier Nine', 'PN']];
const HASH = '<span class="g" aria-hidden="true">#</span>';

// eyes puts the reader's 👀 on the mention (tools/pagetest/choice.mjs).
// thread, th, team, conv, drop and edit are for tools/pagetest/holdwalk:
// whether slk shows the thread, and which ('' the thread of files, or
// 'other'), the workspace and the conversation it shows, the messages it
// no longer shows, and the edit part ([id, message ts, text]). apphome,
// when set, is the App Home slk shows in place of the fixture's.
// state.extra: messages a check adds at the end of the channel (C1), of
// the other conversations (other) and of the thread ({ channel, other,
// thread }, their HTML). state.draft: the thread box's draft as slk saved
// it (tools/pagetest/still-shown.mjs).
const state = { outcomes: [], more: null, forwardGen: 0, live: '', form: '', view: '', thread: true, th: '', team: 'T1', conv: 'C1', drop: new Set(), edit: ['', '', ''], pinned: '' };
const OTHER_THREAD = 'C1/1796299000.000100';
const otherThread = `<div class="msgs" data-team="T1" data-thread="${OTHER_THREAD}"><article class="msg" id="m-1796299000.000100"><time class="time" title="Today">10:30<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Dario Whitlock</span></div><div class="body"><p>Pier Nine's kiosk is back.</p></div></div></article></div>`;
// More threads for tools/pagetest/hold-gate.mjs (state.th): threads whose
// first message reads as the thread of files' does but for one step of
// the banner's ladder (page.js, ladder): from yesterday (twin), a week
// before though its day reads Today too, a few seconds later, with other
// words after its first 40 characters, in the same second; one in
// #launches (C2); one whose first message has no text.
const DOCK = 'The Dockside kiosks dropped rentals again overnight. Log attached.';
const rootAt = (ts, title, text) => [`C1/${ts}`, `<article class="msg" id="m-${ts}"><time class="time" title="${title}">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>${text}</p></div></div></article>`];
const threadOf = (th) => ({
  twin: rootAt('1796200860.000100', 'Yesterday', DOCK),
  'twin-date': rootAt('1795686060.000100', 'Today', DOCK),
  'twin-secs': rootAt('1796290867.000100', 'Today', DOCK),
  'twin-words': rootAt('1796290860.000200', 'Today', 'The Dockside kiosks dropped rentals again overnight. Pier Nine too.'),
  'twin-frac': rootAt('1796290860.000900', 'Today', DOCK),
  c2: ['C2/1796300000.000100', `<article class="msg" id="m-1796300000.000100"><time class="time" title="Today">9:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>The launch list is pinned.</p></div></div></article>`],
  bare: ['C1/1796301000.000100', `<article class="msg" id="m-1796301000.000100"><time class="time" title="Today">11:52<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span><span class="tag">APP</span></div><div class="body"></div></div></article>`],
})[th];
const threadKey = () => (state.th === 'other' ? OTHER_THREAD : threadOf(state.th)?.[0] || THREAD);
// The conversations slk can show in the channel column (state.conv), by
// their header's title.
// D2 is a direct message with another person of D1's name; G2 a group
// with G1's first three people.
const convTitles = { C1: '#kiosk-app', C2: '#launches', D1: 'Mei-Lin Castell', D2: 'Mei-Lin Castell', G1: 'Ana Ruiz, Dario Whitlock, Sam Reyes, Lee Park', G2: 'Ana Ruiz, Dario Whitlock, Sam Reyes, Mei-Lin Castell' };
const other = () => '<div class="msgs" data-team="' + state.team + '" data-thread="' + state.conv + '/"><article class="msg" id="c-1.0"><time class="time" title="Today">9:00<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>The launch list is pinned.</p></div></div></article>' + (state.extra?.other || '') + '</div>';
const dropped = (html) => [...state.drop].reduce((h, id) => h.replace(new RegExp(`<article class="msg[^"]*" id="${id.replace(/\./g, '\\.')}".*?</article>`, 's'), ''), html);
const moreOf = (ts) => (ts === '6.0'
  ? { previews: [{ id: 1, url: 'https://notes.example/r12', label: 'Release 12' }], own: true }
  : { previews: [], own: ts === M });
const parts = {
  // state.list and state.titles (hold-gate-names.mjs): a channel list and
  // conversations of the check's own.
  list: () => state.list || fx('list.html'),
  workspaces: () => '<div class="wss">' + WS.map(([id, name, ini], i) => `<button type="button" class="wsrow" tabindex="-1" data-team="${id}" data-key="${i + 1}"${id === 'T1' ? ' aria-current="true"' : ''}><span class="ini" aria-hidden="true">${ini}</span><span class="nm">${esc(name)}</span><kbd>${i + 1}</kbd></button>`).join('') + '</div>',
  // state.sameHead: every conversation's header reads as #kiosk-app's
  // (two conversations with one name and topic, press-removed-held.mjs).
  'channel-head': () => (state.conv === 'C1' || state.sameHead ? fx('channel-head.html') : `<div class="head-in" data-title="${esc(state.titles?.[state.conv] || convTitles[state.conv] || state.conv)}"><span class="chan">${esc(state.titles?.[state.conv] || convTitles[state.conv] || state.conv)}</span></div>`),
  channel: () => (state.conv === 'C1' ? dropped(fx('channel.html').replace(/<\/div>$/, (state.eyes ? eyesPressed : mentionMsg) + ownPreview + card + (state.extra?.channel || '') + '</div>')) : other()),
  'channel-box': () => fx('channel-box.html').replace('data-team="T1" data-thread="C1/"', `data-team="${state.team}" data-thread="${state.conv}/"`),
  // state.headCount: the thread's header counts its replies at the right,
  // as slk's does (render.go, renderHead).
  head: () => (!state.thread ? fx('head.html') : state.th === 'c2' ? '<div class="head-in" data-title="Thread in #launches"><span class="where">#launches</span><span class="chan">Thread from Mei-Lin Castell</span></div>' : `<div class="head-in" data-title="Thread in ${state.thWhere || '#kiosk-app'}"><span class="where">${state.thWhere || '#kiosk-app'}</span><span class="chan">Thread from Ines Okafor</span>${state.headCount ? `<span class="count">${state.headCount} replies</span>` : ''}</div>`),
  thread: () => (!state.thread ? fx('thread.html') : state.th === 'other' ? otherThread : threadOf(state.th) ? `<div class="msgs" data-team="${state.thTeam || 'T1'}" data-thread="${threadOf(state.th)[0]}">${threadOf(state.th)[1]}</div>` : dropped(state.fileTwin ? threadHTML.replaceAll('totals-week-48.csv', 'dockside-outage.csv') : threadHTML).replace('data-team="T1"', `data-team="${state.thTeam || 'T1'}"`).replace(/<\/div>\s*$/, `${state.extra?.thread || ''}</div>`)),
  box: () => (state.thread ? `<div data-team="${state.thTeam || 'T1'}" data-thread="${threadKey()}" data-draft="${esc(state.draft || '')}" data-hold="" data-acks="" data-blocked="" data-also="Also send to ${state.th === 'c2' ? '#launches' : '#kiosk-app'}"></div>` : fx('box.html')),
  edit: () => `<div data-id="${esc(state.edit[0])}" data-message="${esc(state.edit[1])}">${esc(state.edit[2])}</div>`,
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  more: () => {
    const a = state.more;
    if (!a) return '';
    const m = moreOf(a.ts);
    return `<div data-id="${esc(a.id)}" data-message="${esc(a.ts)}" data-pieces="d1" data-tab="true" data-pane="true" data-own="${m.own}"><ul class="pieces"></ul><ul class="links"></ul><ul class="reacted"></ul><ul class="previews">`
      + m.previews.map((p) => `<li data-preview="${p.id}" data-url="${esc(p.url)}">${esc(p.label)}</li>`).join('') + '</ul></div>';
  },
  forward: () => (state.forwardGen ? `<i data-team="T1" data-gen="${state.forwardGen}"></i>` : ''),
  // slk's emoji list, fed on emoji-list when state.emoji is on (the hold
  // walk's reactions).
  emoji: () => (state.emojiGen ? `<i data-gen="${state.emojiGen}"></i>` : ''),
  live: () => `<div class="live"><p data-place="T1 C1/"></p><p data-place="T1 ${THREAD}">${esc(state.live)}</p></div>`,
  // The headers' commands, for where slk is now: slk sends them again
  // with every change of its place (s.push below).
  commands: () => `<div data-workspace="${esc(WS.find(([id]) => id === state.team)?.[1] || '')}"><i data-col="channel" data-place="${state.team} ${state.conv}/" data-where="in ${esc(convTitles[state.conv] || state.conv)}"></i>`
    + (state.thread ? `<i data-col="thread" data-place="${state.thTeam || 'T1'} ${threadKey()}" data-where="in ${esc(convTitles[threadKey().split('/')[0]] || '')}"></i>` : '') + '</div>',
  jump: () => '<i data-team="T1" data-gen="1" data-wait="300"></i>',
  presence: () => fs.readFileSync(fixture('presence', 'active.html'), 'utf8'),
  form: () => state.form,
  'view-apphome': () => (state.view === 'apphome' ? state.apphome || fs.readFileSync(fixture('apps', 'apphome.html'), 'utf8') : ''),
  'view-drafts': () => (state.view === 'drafts' ? fs.readFileSync(fixture('views', 'view-drafts.html'), 'utf8').replace('data-team="T1"', `data-team="${state.team}"`) : ''),
  'view-activity': () => (state.view === 'activity' ? fs.readFileSync(fixture('views', 'view-activity.html'), 'utf8') : ''),
  'view-threads': () => (state.view === 'threads' ? state.threadsView || fs.readFileSync(fixture('views', 'view-threads.html'), 'utf8') : ''),
  inbox: () => fs.readFileSync(fixture('inbox', 'inbox.html'), 'utf8'),
  // The rules of Folded messages, for a check whose thread has a
  // message one of them folds (state.foldRules; menus-outside.mjs).
  'fold-rules': () => state.foldRules || '<div class="frs" data-team="T1"></div>',
  // A day of pinned threads, or the one with Claude Code sessions while
  // the sessions list is walked.
  pinned: () => state.pinned || fs.readFileSync(fixture('pinned', 'day.html'), 'utf8'),
  // The Claude Code panel's session, for the thread shown, while its
  // option menu is walked (state.session).
  // state.session names another thread whose session it is (a thread's
  // key), or is true for the thread shown at the start.
  session: () => (state.session ? fs.readFileSync(fixture('session', 'following', 'session.html'), 'utf8').replace(/data-team="T1" data-thread="[^"]*"/, `data-team="T1" data-thread="${state.session === true ? THREAD : state.session}"`) : ''),
};
const appForm = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const openForm = () => { state.form = appForm; s.push('form'); };
// openFormAsked opens the app's form as after the reader's press: a form
// that comes after he went on waits for Ctrl+O (forms.js), which he
// presses.
const openFormAsked = async () => {
  openForm();
  if (!(await until(() => isOpen('form'), 300))) await page.key('o', { ctrl: true });
  await until(() => isOpen('form'));
  // slk opened it by no act of his, so the cursor is not in it yet: the
  // page puts it there at the end of his next act (cursorToTop), here one
  // that does nothing else.
  if (!(await js("!!slk.top()?.el?.()?.contains(document.activeElement)"))) await page.asReader('0');
};

// state.parts: parts a check serves beside these (one slk has that the
// layers need no fixture for), by name.
const s = await stub({
  part: (n) => (state.parts?.[n] || parts[n])?.(),
  parts: Object.keys(parts),
  action(b, res) {
    // respond(b, res) (tools/pagetest/hold-notes.mjs) answers the POST
    // itself, later or with no 202, as slk may.
    if (state.respond?.(b, res)) return;
    res.statusCode = 202;
    res.end();
    // answer(b) (the hold walk) answers what it takes, as slk would.
    if (state.answer?.(b)) return;
    if (b.type === 'message-more') {
      state.more = { id: b.id, ts: b.message };
      state.outcomes.push([b.id, 'done']);
      return s.push('more', 'outcomes');
    }
    if (b.type === 'emoji-list' && state.emoji) {
      state.emojiGen = (state.emojiGen || 0) + 1;
      state.outcomes.push([b.id, 'done']);
      return s.push('outcomes', 'emoji');
    }
    if (b.type === 'forward-list') {
      state.forwardGen++;
      state.outcomes.push([b.id, 'done']);
      return s.push('forward', 'outcomes');
    }
    if (b.type === 'begin-edit') {
      state.edit = [b.id, b.message, 'Release notes are up.'];
      state.outcomes.push([b.id, 'done']);
      return s.push('edit', 'outcomes');
    }
    // slk closes the form in the commit by his request (pageFormClose).
    if (b.type === 'form-close') {
      state.form = '';
      return s.push('form', { by: b.id });
    }
    // A jump to a conversation (no thread) switches to it, the one shown
    // too, in the commit by his request; slk closes the thread on every
    // switch (reduceChannelSelected calls CloseThread).
    if (b.type === 'jump' && ['C1', 'C2'].includes(b.channel) && !b.thread && !b.message) {
      Object.assign(state, { conv: b.channel, thread: false, view: '' });
      state.outcomes.push([b.id, 'done']);
      return s.push('channel-head', 'channel', 'channel-box', 'head', 'thread', 'box', 'outcomes', { by: b.id });
    }
    if (b.type === 'open-mentioned-channel' && !b.join) {
      state.outcomes.push([b.id, 'refused', 'You are not in that channel. slk joins it only after you confirm.']);
      return s.push('outcomes');
    }
    // A press is done at once, so its button can be pressed again. What
    // refuse(type) names (the hold walk) is refused at once, so nothing
    // waits into the next cell.
    // A request that moves the keys is done at once, as slk does it in the
    // update that handles it, unless a check names it slow (state.slow: a
    // workspace switch waits on Slack); the stub moves nothing for it.
    state.outcomes.push(state.refuse?.(b.type) ? [b.id, 'refused', 'The check refused it.'] : [b.id, b.type === 'press' || (movers.includes(b.type) && !state.slow?.has(b.type)) ? 'done' : 'pending']);
    s.push('outcomes');
  },
  other(name, req, res) {
    // other(name, req, res) (hold-gate-names.mjs) answers what it takes.
    if (state.other?.(name, req, res)) return true;
    const u = new URL(name, 'http://x/');
    if (req.method === 'GET' && u.pathname === '/forward') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ rows: [['C2', 'launches'], ['C4', 'field-ops']].map(([id, n]) => ({ id, group: 'rest', unread: false, html: `${HASH}<span class="nm">${esc(n)}</span>`, name: `#${n}` })) }));
      return true;
    }
    if (req.method === 'GET' && u.pathname.startsWith('/img/')) {
      res.setHeader('Content-Type', 'image/svg+xml');
      res.end('<svg xmlns="http://www.w3.org/2000/svg" width="720" height="480"><rect width="720" height="480" fill="#dfe6ec"/></svg>');
      return true;
    }
    if (u.pathname === '/emoji' && state.emoji && state.emojiGen) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ used: 2, emoji: [['+1', '👍'], ['eyes', '👀'], ['tada', '🎉']].map(([name, html]) => ({ name, react: name, html })) }));
      return true;
    }
    if (name.startsWith('jump?')) {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ team: 'T1', rows: [] }));
      return true;
    }
    return false;
  },
});
// slk sends the headers' commands again with every commit that changes
// what it shows in a column, as here.
const pushParts = s.push;
const commandsWith = ['channel', 'thread', 'channel-head', 'head', 'box', 'channel-box'];
s.push = (...args) => (args.some((a) => commandsWith.includes(a)) && !args.includes('commands')
  ? pushParts(...args.filter((a) => typeof a === 'string'), 'commands', ...args.filter((a) => typeof a !== 'string'))
  : pushParts(...args));
const page = await browser({ width: 1440, height: 900 });
page.layerRule = true; // every walk checks the page's rule for the cursor and the layers after each act (lib)
const { js } = page;
await page.open(s.url);

// What the page sends while a key is pressed, recorded in the page as it
// calls slk.post, less its housekeeping (again by a check that loads the
// page again). The rule dialog's count is housekeeping as a draft's
// preview is: a key that types in one of its fields has the dialog ask
// slk, 150 ms after the last letter, how many messages the rule would
// fold (fold-rule-preview, folddialog.js), which keeps nothing at slk
// and presses nothing. It leaves 150 ms after the key, so it falls in
// the cell of whichever key the walk presses next.
const housekeeping = ['look', 'draft', 'draft-preview', 'jump-list', 'complete-list', 'forward-list', 'message-more', 'people-list', 'fold-rule-preview'];
const recordSent = () => js(`(() => {
  window.sent = [];
  const post = slk.post.bind(slk);
  slk.post = (a, o) => {
    if (!${JSON.stringify(housekeeping)}.includes(a.type)) sent.push(a.type);
    return post(a, o);
  };
  window.loaded = true;
})()`);
await recordSent();
const openLayers = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
// frames waits until the page has drawn two frames.
const frames = () => js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
const isOpen = (name) => js(`!!slk.layers.find((l) => l.name === ${JSON.stringify(name)})?.open()`);
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
// blur takes the cursor out of a field as the reader would: out of a
// field of the ground by his Esc, which puts his keys in the keyboard's
// column (page.js, declaredBy; a press on the key line's empty space
// leaves the cursor in the field); out of anything else by his own key
// (page.asReader).
const inGroundField = () => js("(() => { const a = document.activeElement; return !!a && a.matches('input, textarea, select') && !!a.closest('#col-chan, #col-main, #list') && !slk.layers.some((l) => l.open() && l.el?.()?.contains(a)); })()");
const blur = async () => {
  if (await inGroundField()) {
    await page.key('Escape');
    if (!(await inGroundField())) return;
  }
  return page.asReader('document.activeElement?.blur?.()');
};
// splitBox says, when a ground box has the cursor and slk's keyboard is
// in another column, [that box's column, slk's keyboard column]; else
// null. His act that ends with the cursor in a box puts slk's keyboard
// there (page.js, followCursor): every walk checks it after each act.
const splitBox = () => js(`(() => { const a = document.activeElement; if (!a?.matches?.('input, textarea, select') || slk.layers.some((l) => l.open() && l.el?.()?.contains(a))) return null; const c = a.closest('#col-main') ? 'thread' : a.closest('#col-chan') ? 'channel' : ''; const k = slk.list?.active() ? 'list' : slk.col?.id || ''; return c && c !== k ? [c, k] : null; })()`);
// landed waits, as the reader does while the key line says Opening…,
// until slk has answered the request his last act sent that moves the
// keys (page.js, chosen): a key before that does nothing.
const landed = () => until(() => js('!slk.chosen()?.waiting'), 1000);
// press presses a page key as slk.keys and slk.actions name it.
const press = async (k) => {
  await (k.startsWith('Ctrl+') ? page.key(k.slice(5).toLowerCase(), { ctrl: true }) : page.key(k));
  await landed();
};
// clickJS is a script's click on what expr finds, run inside a key of
// the reader's (page.asReader): no layer's opener uses it (a reader opens
// one by a press or a key); a cell names it where it is its made case.
const clickJS = async (expr) => {
  const out = await page.asReader(`(${expr}).click()`);
  await landed();
  return out;
};
// showView shows a view in the channel column (apphome, an app's Home,
// drafts, activity or threads; or inbox, the page's own, opened as the
// reader opens it), or with '' takes it away.
const showView = async (view) => {
  await js("frameEl.classList.contains('covered') && slk.cover(null)");
  state.view = view === 'inbox' ? '' : view;
  s.push('view-apphome', 'view-drafts', 'view-activity', 'view-threads');
  if (view === 'inbox') await page.asReader('slk.ownViews.inbox()');
  await until(() => js(`(document.querySelector('.vin .vw')?.dataset.view || '') === '${view}'`));
  // slk showing a view moves the keys the reader left under it: his own
  // key (Shift) shows the hold and Esc ends it, as he would.
  await page.asReader('0');
  await page.endHold();
};

// The page's look and theme: no key over a layer switches them.
const LOOK = 'document.documentElement.dataset.look + " " + document.documentElement.dataset.theme';
const t3 = (await js('document.documentElement.dataset.look')) === 't3';

// Every key the page has: its own and its actions', first keys of a chord.
const pageKeys = await js(`[...new Set([...slk.keys.flatMap((k) => k.keys), ...slk.actions.map((a) => a.key)]
  .filter(Boolean).map((k) => k.split(' ')[0]).filter((k) => k.length === 1 || /^Ctrl\\+.$/.test(k)))]`);

// pressInView is his press on a row of the view slk showed over the
// channel's column. Where he has not approved the view, the press holds
// with his keys put in the view (page.js, holdUnapprovedPress): he ends
// that hold, which approves the view, and presses again.
const pressInView = async (selector) => {
  try {
    await page.click(selector, { scroll: true });
  } catch (e) {
    if (!/press refused at the start .*: a hold/.test(e.message)) throw e;
    await page.endHold();
    await page.click(selector, { scroll: true });
  }
};

// Each layer: how it opens, and its own keys, which the walk leaves out
// (they answer it, as Enter and Esc do).
const layers = [
  { name: 'delete', own: ['y'], open: async () => { await sel(`m-${M}`); await press('D'); } },
  { name: 'load-images', own: ['y', 'a'], open: async () => { await sel(`m-${T}`); await press('I'); } },
  { name: 'remove-preview', own: ['y'], open: async () => { await sel('c-6.0'); await press('x'); } },
  { name: 'join', own: [], open: async () => { await blur(); await page.click('#channel button.mention[data-channel="C7"]', { scroll: true }); } },
  { name: 'confirm', own: [], open: async () => { await sel('c-7.0'); await page.click('[id="c-7.0"] button.press[data-confirm-title]', { scroll: true }); await landed(); } },
  { name: 'hide', own: ['1', '2'], open: async () => { await sel(`m-${R}`); await page.click('#head .cmd-more'); await page.click('.cmd-menu .cmd-item[data-k=":suppress"]'); await landed(); } },
  // A menu's own keys: its rows' keys and its moves.
  // The menu opens saying "Asking slk…" and lists its rows on slk's
  // answer: a key before that moves on from it, and the rows coming then
  // hold the keys (page.js), so the reader waits for them.
  { name: 'more', own: ['j', 'k', 'h', 'y', 'C', 'c', 'O', 'L', 'F', 'x', 'd', 'v', 'Y', '.'], open: async () => { await sel(`m-${P}`); await press('M'); await until(() => js("!!document.querySelector('#more-menu button kbd')")); } },
  { name: 'commands', own: ['j', 'k', 'H', 'S', 'Ctrl+R'], open: async () => { await sel(`m-${P}`); await page.click('#head .cmd-more'); } },
  { name: 'workspaces', own: ['j', 'k', '1', '2', '3'], open: async () => { await blur(); await page.click('#list .ws-pick'); } },
  { name: 'presence', own: ['j', 'k', 'Ctrl+S'], open: async () => { await blur(); await page.click('#list .me-pick'); } },
  { name: 'react', own: [], open: async () => { await sel(`m-${P}`); await press('r'); await blur(); } },
  // He leaves the field once its rows came: rows that come after would
  // put the keys on the first of them, which holds them (page.js).
  { name: 'forward', own: [], open: async () => { await sel(`m-${P}`); await press('F'); await until(() => js("!!document.querySelector('.forward-shade .jump-row')")); await blur(); } },
  { name: 'jump', own: [], open: async () => { await sel(`m-${P}`); await press('Ctrl+P'); await until(() => js("!!document.querySelector('.jump-shade .jump-row')")); await blur(); } },
  { name: 'palette', own: [], open: async () => { await sel(`m-${P}`); await press('Ctrl+K'); await until(() => js("!!document.querySelector('.palette-shade .jump-row')")); await blur(); } },
  { name: 'all-keys', own: ['?', '/'], open: async () => { await sel(`m-${P}`); await press('?'); } },
  { name: 'viewer', own: ['h', 'l', 'q', 'd'], open: async () => { await sel(`m-${R}`); await press('v'); } },
  // m and ' wait for a letter, and a letter in the marks list jumps.
  // Any other key ends the wait, Tab too.
  { name: 'marks-wait', own: [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', 'Tab'], open: async () => { await sel(`m-${P}`); await press('m'); } },
  { name: 'marks-list', own: [...[...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'], "'", '`'], open: async () => { await sel(`m-${P}`); await press("'"); } },
  { name: 'profile', own: ['q', 'K'], open: async () => { await sel(`m-${P}`); await press('K'); } },
  { name: 'new-message', own: [], open: async () => { await blur(); await press('Ctrl+N'); } },
  // An app's form (forms.js): every key types into its first field.
  // A form that comes within 10 s of a press, after the reader went on,
  // waits for Ctrl+O (forms.js).
  { name: 'form', own: [], open: async () => { await sel(`m-${P}`); await openFormAsked(); } },
  // The message shortcuts (shortcuts.js): j and k move in it.
  { name: 'shortcuts', own: ['j', 'k'], open: async () => { await sel(`m-${P}`); await press('.'); } },
  // Two fields that are layers: every key types into them.
  { name: 'command-line', own: [], open: async () => { await sel(`m-${P}`); await press(':'); } },
  { name: 'list-filter', own: [], open: async () => { await blur(); await page.asReader('slk.list.enter()'); await press('/'); } },
  // A view's questions: d on a draft, and an App Home button that asks
  // first. Any key answers them; y and Y say yes.
  // The click also opens the draft, which moves the keys: slk refusing
  // that (the hold walk refuses it) holds them until he goes on.
  { name: 'view-question', own: ['y', 'Y'], open: async () => { await showView('drafts'); await pressInView('.vin .vrow[data-key="Dr1"] .body p'); await landed(); await page.endHold(); await blur(); await press('d'); } },
  { name: 'apphome-confirm', own: ['y', 'Y'], open: async () => { await showView('apphome'); await page.asReader("slk.focusColumn(document.getElementById('channel'))"); await pressInView('.vin .hrow[data-key="acts/close-all"]'); await landed(); } },
  // The pinned sidebar's menus (pinned.js), on its first thread: Snooze
  // until (w), and the row's "…", whose w, e and f are its items. The t3
  // look's only (pinnedOnly names them for the slk look's checks).
  { name: 'pinned-snooze', t3: true, own: ['j', 'k'], open: async () => { await enterPinned(); await press('w'); } },
  { name: 'pinned-row', t3: true, own: ['j', 'k', 'w', 'e', 'T', 'f'], open: async () => { await enterPinned(); await page.click('#pinned .pn-row .pn-more'); await landed(); } },
  // Thread groups: a thread's group menu (T), a group's menu (T on its
  // header, in a sidebar with two groups), whose r and i are its items
  // (Rename… and Icon…), and the field New group… opens, which every
  // key types into.
  { name: 'pinned-groups', t3: true, own: ['j', 'k'], open: async () => { await enterPinned(); await press('T'); } },
  { name: 'pinned-group', t3: true, own: ['j', 'k', 'r', 'i'], open: async () => { await showGroups(); await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-ghead').dataset.key), slk.keyline())"); await press('T'); } },
  { name: 'pinned-field', t3: true, own: [], open: async () => { await enterPinned(); await press('T'); await press('Enter'); } },
  // The sessions list (stage 2), from the sessions line of a sidebar
  // with three Claude Code sessions.
  { name: 'pinned-sessions', t3: true, own: ['j', 'k'], open: async () => { await showSessions(); await page.asReader("(slk.pinnedList.enter('nav:sessions'), slk.keyline())"); await press('Enter'); } },
  // A row's title field (pinnedtitle.js), from its menu's Rename… (r):
  // every key types into it.
  { name: 'pinned-rename', t3: true, own: [], open: openRename },
  // The Claude Code panel's option menu (session.js), m with the keys in
  // the panel beside the thread: the model's picker, where / goes to its
  // search field.
  { name: 'session-option', t3: true, own: ['j', 'k', '/'], open: async () => { await showSession(); await press('m'); } },
  // Settings (settings.js), by its key from anywhere, and its question
  // before a theme's file is deleted: D on the first custom theme's tile,
  // under the three lines of built-in ones, with the fixture's theme
  // files in slk's folders.
  { name: 'settings', own: ['j', 'k', 'h', 'l', 'g', 'G', 'r', 'a', 'D'], open: async () => { await blur(); await press(','); } },
  // Home first: the cursor opens on the chosen theme, and a walk before
  // this one may have chosen another (the hold walk's Enter does).
  // over: the layer the question is asked in, open with it.
  { name: 'settings-remove', over: 'settings', own: ['y'], open: async () => { await showThemes(); await blur(); await press(','); for (const k of ['Home', 'j', 'j', 'j', 'D']) await press(k); } },
  // The rule dialog of Folded messages (folddialog.js), from New rule in
  // all rules: the cursor is in its first field, which every key types
  // into.
  { name: 'fold-rule', own: [], open: openRule },
  // The list of the rules that fold messages here (foldlist.js), which a
  // press on a header's count opens and no key does: with no rule it
  // offers New rule and All rules. Its own keys are its moves and its
  // rows' keys.
  { name: 'fold-list', own: ['j', 'k', 'o', 'e', 'n', 'V', 'u'], open: async () => { await sel(`m-${P}`); await page.asReader('slk.foldlist.open(slk.col)'); await until(() => isOpen('fold-list')); } },
  // All rules (foldall.js), from the list of actions.
  { name: 'fold-all', own: ['j', 'k', 'o', 'e', 'D', 'n', 'u', '/'], open: async () => { await blur(); await page.asReader('slk.foldall.open()'); await until(() => isOpen('fold-all')); } },
].filter((l) => !l.t3 || t3);
// openRule opens the rule dialog empty, from New rule in all rules.
async function openRule() {
  await blur();
  await page.asReader('slk.foldall.open()');
  await until(() => isOpen('fold-all'));
  await press('n');
  await until(() => isOpen('fold-rule'));
}
// The layers only the t3 look can open: its pinned sidebar's menus and
// the session panel's.
const pinnedOnly = ['pinned-snooze', 'pinned-row', 'pinned-sessions', 'pinned-groups', 'pinned-group', 'pinned-field', 'pinned-rename', 'session-option'];
// openRename has slk draw the sidebar with titles and the row menu's
// title items (fixture/pintitles), until closeAll, and opens the first
// row's title field.
async function openRename() {
  state.pinned = fs.readFileSync(fixture('pintitles', 'titles.html'), 'utf8');
  s.push('pinned');
  await until(() => js("!!document.querySelector('#pinned .pn-ri[data-action=\"rename-thread\"]')"));
  await enterPinned();
  await page.click('#pinned .pn-row .pn-more');
  await landed();
  await press('r');
}
// showSession has slk draw a session for the thread shown, in the thread
// view, with the keys in its panel, until closeAll.
async function showSession() {
  state.session = true;
  s.push('session');
  await page.asReader("slk.pinned.view('thread')");
  await until(() => js('slk.session.reachable()'));
  await page.asReader('slk.session.enter()');
  // A key within 400 ms of the menu's last close does nothing
  // (session.js): the reader, like this walk, opens it again after.
  await until(() => js('!slk.session.quiet()'));
}
// enterPinned shows the sidebar and puts the keyboard on its first thread.
// The Slack view it shows lays the channel out again, so the channel's
// Block Kit button (the click-outside walk's) is scrolled back to show.
// showSessions has slk draw the sidebar with three Claude Code sessions
// (fixture/follow/many), until closeAll.
async function showSessions() {
  state.pinned = fs.readFileSync(fixture('follow', 'many', 'pinned.html'), 'utf8');
  s.push('pinned');
  await until(() => js("!!document.querySelector('#pinned .pn-sessline')"));
}
// showGroups has slk draw the sidebar with two thread groups
// (fixture/pinned/groups.html), until closeAll.
async function showGroups() {
  state.pinned = fs.readFileSync(fixture('pinned', 'groups.html'), 'utf8');
  s.push('pinned');
  await until(() => js("!!document.querySelector('#pinned .pn-ghead')"));
}
// showThemes has slk offer the fixture's theme files (fixture/themes),
// until closeAll: a file the walk had slk delete is back.
const themeFiles = JSON.parse(fs.readFileSync(fixture('themes', 'answer.json'), 'utf8'));
const noThemeFiles = s.themes;
async function showThemes() {
  state.themes = true;
  s.themes = themeFiles;
  await js('slk.themes.load()');
}
async function enterPinned() {
  await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-row').dataset.key), slk.keyline())");
  await js("document.getElementById('c-7.0').scrollIntoView({ block: 'center' })");
}
// closeAll closes every layer as the reader does. First, the check every
// walk makes at the end of each cell (its reset runs closeAll): with a
// layer open, the cursor is inside the top one, or one Esc closes it,
// wherever the cursor is (page.js). Else the page is wedged, and the
// cell fails, naming the open layers.
const closeAll = async () => {
  await page.endHold();
  const top = await js("slk.top() && !slk.top().el?.()?.contains(document.activeElement) ? slk.top().name : ''");
  if (top) {
    const was = await openLayers();
    const on = await js("document.activeElement === document.body ? 'the body' : `${document.activeElement?.tagName} ${document.activeElement?.className}`");
    await page.key('Escape');
    if (top === 'form') await until(async () => !(await isOpen('form')), 500);
    if (await isOpen(top)) throw new Error(`the page is wedged: ${JSON.stringify(was)} open, the cursor on ${on}, outside the ${top}, and Esc did not close it`);
  }
  for (let i = 0; i < 4 && (await openLayers()).length; i++) {
    await page.endHold(); // a hold takes the Esc that would close the layer
    await blur();
    await page.key('Escape');
    // An app's form closes when slk says so, not on the key.
    if (await isOpen('form')) await until(async () => !(await isOpen('form')), 500);
  }
  await page.asReader('slk.list.active() && slk.list.leave()'); // the list filter's Esc leaves the keyboard there
  // A hold (typing, then slk moved the field) ends as the reader ends it.
  await page.endHold();
  if (state.view || (await js("frameEl.classList.contains('covered')"))) await showView('');
  // The frame's view back to its first, the Slack view.
  if (await js("frameEl.dataset.view !== 'slack' || slk.pinnedList.active()")) await page.asReader("(slk.pinnedList.leave(), slk.pinned.view('slack'))");
  if (state.pinned) {
    state.pinned = '';
    s.push('pinned');
    await sleep(50);
  }
  if (state.session) {
    state.session = false;
    s.push('session');
    await sleep(50);
  }
  if (state.themes) {
    state.themes = false;
    s.themes = noThemeFiles;
    await js('slk.themes.load()');
  }
  if (state.form) { // a form that waits (forms.js) is no open layer
    state.form = '';
    s.push('form');
    await sleep(50);
  }
  // A pinned field the Esc above closed gave the keyboard back to its row,
  // and the page refuses a key on that row for a while after ("The field
  // just closed. Look, then press again.", pinned.js): the next opener's
  // key comes once the page takes it, as a reader's does.
  await until(() => js('!slk.pinnedList.quiet()'));
};

// Every field: no page key acts while it has the cursor.
const fields = [
  { name: 'the thread box', focus: () => page.asReader("document.getElementById('box').focus()") },
  { name: 'the channel box', focus: () => page.asReader("document.querySelector('#col-chan textarea').focus()") },
  { name: "Jump's field", focus: async () => { await press('Ctrl+P'); await until(() => isOpen('jump')); } },
  { name: "the list of actions' field", focus: async () => { await press('Ctrl+K'); await until(() => isOpen('palette')); } },
  { name: "the forward picker's field", focus: async () => { await sel(`m-${P}`); await press('F'); await until(() => isOpen('forward')); await page.asReader("document.querySelector('.forward-shade input').focus()"); } },
  { name: "the emoji picker's field", focus: async () => { await sel(`m-${P}`); await press('r'); } },
  { name: "the New message picker's field", focus: async () => { await blur(); await press('Ctrl+N'); await until(() => isOpen('new-message')); } },
  { name: "the status form's text", focus: async () => { await blur(); await page.click('#list .me-pick'); await page.click('.me-menu .me-row[data-kind="set-status"]'); } },
  { name: "the snooze's minutes", focus: async () => { await blur(); await page.click('#list .me-pick'); await page.click('.me-menu .me-row[data-kind="snooze-custom"]'); } },
  { name: "the pins' filter", focus: async () => { await page.asReader("slk.focusColumn(document.getElementById('channel'))"); await press('p'); await until(() => js("!!document.querySelector('.pins-in')?.isConnected")); await press('/'); } },
  { name: 'the search field in this conversation', focus: async () => { await page.asReader("(slk.cover(null), slk.focusColumn(document.getElementById('channel')))"); await press('/'); await until(() => js("document.activeElement?.placeholder === 'Search #kiosk-app'")); } },
  { name: "an app form's box", focus: async () => { await openFormAsked(); await page.asReader("document.querySelector('.form-shade textarea').focus()"); } },
  { name: 'the command line', focus: async () => { await sel(`m-${P}`); await press(':'); } },
  { name: "the channel list's filter", focus: async () => { await blur(); await page.asReader('slk.list.enter()'); await press('/'); } },
  { name: "All keys' search field", focus: async () => { await sel(`m-${P}`); await press('?'); await until(() => isOpen('all-keys')); await press('/'); } },
  { name: "the rule dialog's first field", focus: openRule },
  ...(t3 ? [{ name: "a pinned row's title field", focus: openRename }] : []),
  ...(t3 ? [{ name: "the model picker's search field", focus: async () => { await showSession(); await press('m'); await until(() => isOpen('session-option')); await press('/'); } }] : []),
  // A select takes no typed text (Space in it sends the choice).
  { name: "an App Home's select", text: false, focus: async () => { await showView('apphome'); await page.asReader("(slk.focusColumn(document.getElementById('channel')), document.querySelector('.vin .hrow select').focus())"); await page.endHold(); } },
];

const partNames = Object.keys(parts);

export { P, R, M, T, THREAD, state, s, page, js, recordSent, parts, partNames, openLayers, until, frames, isOpen, sel, blur, press, clickJS, landed, showView, LOOK, pageKeys, layers, closeAll, fields, openForm, openFormAsked, splitBox, t3, pinnedOnly, enterPinned };

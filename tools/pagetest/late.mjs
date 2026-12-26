// What slk sends back late: every arrival the page registers (slk.late,
// page.js), walked from that registry, so one added there is walked here
// and one this walk knows that is not registered fails. Each arrives
// 600 ms after the reader asked, and never before his act (gate),
// against a reader who did nothing, typed in the box, pressed a posting
// key (U), clicked another message or
// opened Jump, and against a reader who went on in each view or cover
// over the conversation's column. With nothing done it takes the cursor,
// opens or selects; otherwise the cursor, the text and the selection stay the reader's, and
// what says how to get it says so (a form's Ctrl+O, More's key again, the
// edit's E). A form's close gives the cursor back where it was. Run on
// lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/late.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, movers, deadlineIn, assetNames, assetText } from './lib.mjs';

// With the pinned threads' arrivals and the thread view's sidebar walked
// too, the walk takes about 10 minutes on the real clock.
deadlineIn(900_000);

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const card = fs.readFileSync(fixture('button', 'thread.html'), 'utf8').match(/<article class="msg" id="m-1764927660\.000100">.*?<\/article>/s)[0].replace('id="m-1764927660.000100"', 'id="c-7.0"');
const FORM = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
const A = 'c-1764927660.000100'; // the message a landing goes to
const B = 'c-1764934200.000100'; // the one the reader clicks
const OWN = 'c-9.0'; // the reader's own message, to edit
const own = '<article class="msg own" id="c-9.0"><time class="time" title="Today">11:58<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Sam Reyes</span></div><div class="body"><p>The dock opens at nine.</p></div></div></article>';
const mention = '<article class="msg" id="c-5.0"><time class="time" title="Today">11:52<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Owen Pike</span></div><div class="body"><p>Notes are in <button type="button" class="mention" data-channel="C7" data-name="launch-retro">#launch-retro</button>.</p></div></div></article>';
const TH = '1764927660.000100';
const state = { outcomes: [], pressSlow: false, form: '', landing: 0, landTs: '', marks: { landed: 0, at: '' }, more: null, edit: '', thread: false, th: TH, jumpRows: 0, view: '', pinned: 'day.html', notice: '', preview: '', walks: false };
const view = (name) => fs.readFileSync(fixture(...(name === 'apphome' ? ['apps', 'apphome.html'] : ['views', `view-${name}.html`])), 'utf8');
const parts = {
  list: () => fs.readFileSync(fixture('views', `list-${['threads', 'activity', 'drafts'].includes(state.view) ? state.view : 'channel'}.html`), 'utf8'),
  // The views slk shows in the conversation's column (views-*.js).
  ...Object.fromEntries(['threads', 'activity', 'drafts', 'apphome'].map((v) => [`view-${v}`, () => (state.view === v ? view(v) : '')])),
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html').replace(/<\/div>$/, mention + card + own + '</div>'),
  'channel-box': () => fx('channel-box.html'),
  head: () => (state.thread ? '<div class="head-in" data-title="Thread"><span class="where">#kiosk-app</span><span class="chan">Thread</span></div>' : fx('head.html')),
  thread: () => (state.thread ? `<div class="msgs" data-team="T1" data-thread="C1/${state.th}"><article class="msg" id="m-${state.th}"><time class="time" title="Today">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>Kiosk 4 again.</p></div></div></article></div>` : fx('thread.html')),
  box: () => (state.thread ? `<div data-team="T1" data-thread="C1/${state.th}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : fx('box.html')),
  edit: () => state.edit,
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  form: () => state.form,
  landing: () => (state.landing ? `<div data-gen="${state.landing}" data-place="T1 C1/" data-ts="${state.landTs}"></div>` : ''),
  marks: () => `<div data-team="T1" data-landed="${state.marks.landed}" data-landed-at="${state.marks.at}"><i data-letter="a" data-where="#kiosk-app" data-author="Nadia Brook" data-at="T1 C1/ 1764927660.000100">The dock opens at nine.</i></div>`,
  more: () => (state.more ? `<div data-id="${esc(state.more.id)}" data-message="${esc(state.more.ts)}" data-pieces="" data-tab="false" data-pane="false" data-own="false"><ul class="pieces"></ul><ul class="links"></ul><ul class="reacted"><li data-emoji="eyes" data-count="2"><i>Owen Pike</i><i>Rafa Linde</i></li></ul><ul class="previews"></ul></div>` : ''),
  jump: () => '<i data-team="T1" data-gen="1" data-wait="300"></i>',
  // The Inbox (inbox.js), a view of the page's own.
  inbox: () => fs.readFileSync(fixture('inbox', 'inbox.html'), 'utf8'),
  // The pinned threads' sidebar (pinned.js): a day, or a day with a move's
  // notice.
  pinned: () => fs.readFileSync(fixture('pinned', state.pinned), 'utf8').replace('<div class="pn-snooze"', `${state.notice}<div class="pn-snooze"`),
  // P1.5: the picker's preview of the thread under its cursor.
  'thread-preview': () => state.preview,
};
// later is slk's answer, lateMs after the ask: long enough for the
// reader to go on first. It
// counts from the end of the test's inputs under way when the request
// came (the one that asked), as his next act can only come after that:
// counted from the request, a loaded machine spent the 600 ms inside the
// ask's own last key (its key up and lib's waits after it), and the cell
// missed its moment. An input begun after the request does not move it.
let lateMs = 600;
// inputs are the test's inputs under way: sent, and lib's waits after
// them not yet done (page's input calls, wrapped below).
const inputs = new Set();
// gate, while set, holds slk's late answers back: a cell that acts while
// slk answers opens it once its act is done, so the answer comes at the
// later of lateMs and the act, whatever the act waited for (lib's waits
// before a press). answered is every request whose answer was pushed.
let gate = null;
const answered = new Set();
// jumpAsks is each late Jump search since the last closeAll: the count of
// posts before it, and its id (jumpN counts them all).
const jumpAsks = [];
let jumpN = 0;
// unpushed are the late answers not pushed yet: closeAll waits for them,
// so none comes in the next cell, however slow the inputs before it.
const unpushed = new Set();
const later = (b, fn) => {
  const ms = lateMs;
  const pushed = (async () => {
    await Promise.allSettled([...inputs]);
    await sleep(ms);
    await gate;
    fn();
    answered.add(b.id);
  })();
  unpushed.add(pushed);
  pushed.finally(() => unpushed.delete(pushed));
};
// holdAnswer sets the gate for a reader who acts, and gives what opens it.
const holdAnswer = (who) => {
  if (who === 'did nothing') return () => {};
  let o;
  gate = new Promise((r) => (o = r));
  return () => {
    gate = null;
    o();
  };
};
// earlyOf names the requests of asked whose answer was pushed already:
// the cell then did not act before slk answered.
const earlyOf = (asked) => {
  const e = asked.filter((id) => answered.has(id));
  return e.length ? `slk's answer was pushed before his act was done (${e.join(', ')}): he did not act before slk answered` : '';
};
// What slk answers late, in a commit of the request's own that draws it:
// a pinned thread's open (the thread), and an Undo (the row back).
// P1.5: and the picker's Pin and open (the thread, and the pin's notice
// with its Undo in the sidebar).
const lateDone = { 'open-pinned-thread': ['head', 'thread', 'box'], 'undo-thread-move': ['pinned'], 'pin-thread': ['head', 'thread', 'box', 'pinned'] };
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    // P1.5: the picker's preview is a quiet read: its part comes late,
    // with no outcome.
    if (b.type === 'preview-thread') {
      const k = `${b.channel}/${b.thread}`;
      later(b, () => {
        state.preview = `<div class="pv" data-team="T1" data-key="${esc(k)}" data-channel="${esc(b.channel)}" data-thread="${esc(b.thread)}" data-state="ready" data-draft="A thread in #kiosk-app"><div class="pv-head"><span class="pv-title">A thread in #kiosk-app</span></div><p class="pv-foot">Reading here does not mark it read.</p></div>`;
        s.push('thread-preview', { by: b.id });
      });
      return;
    }
    // A request that moves the keys is pending until slk does it, 600 ms
    // later, in one update with what it changes (answer): the page waits
    // for it (page.js, chosen). Any other is done at once. A press is done
    // when Slack takes the click, at once, and the app's form comes later
    // in a commit of the press (pageAppHomePress, internal/ui). With pressSlow, Slack takes the
    // click only as the form comes, in the same commit: a reader acting
    // while it waits acts while the press is surely pending.
    const pressed = b.type === 'press' || b.type === 'apphome-press';
    const moving = movers.includes(b.type) && (!pressed || state.pressSlow);
    // A pinned move slk answers late (lateDone) is done in the commit of
    // what it changes, as slk settles it in the update that draws it.
    state.outcomes.push([b.id, moving || lateDone[b.type] ? 'pending' : 'done']);
    s.push('outcomes', { by: b.id });
    const answer = (fn, ...names) => later(b, () => {
      fn();
      state.outcomes = state.outcomes.map(([id, st, why]) => (id === b.id ? [id, 'done'] : [id, st, why]));
      s.push(...names, 'outcomes', { by: b.id }); // the update that does it is the request's
    });
    if (b.type === 'open-view') answer(() => { state.view = b.view; }, 'list', 'view-threads', 'view-activity', 'view-drafts', 'view-apphome');
    // A view's row opens a thread (Threads, Activity, a thread's draft).
    if (['threads-open', 'activity-open', 'drafts-open', 'open-thread'].includes(b.type)) answer(() => { state.thread = true; }, 'head', 'thread', 'box');
    // A press on a Home's link button: slk opens the link's thread, in a
    // commit of the press that moves slk's place. The walk's one press
    // stands for every button, so it asks for the thread and the form.
    if (b.type === 'apphome-press') later(b, () => { state.thread = true; s.push('head', 'thread', 'box', { by: b.id, place: s.place + 1 }); });
    // A press: the app's form comes later, in a commit of the press.
    if (pressed && state.pressSlow) answer(() => { state.form = FORM; }, 'form');
    else if (pressed) later(b, () => { state.form = FORM; s.push('form', { by: b.id }); });
    if (b.type === 'form-close') answer(() => { state.form = ''; }, 'form');
    if (b.type === 'jump-to-mark') answer(() => { state.marks = { landed: state.marks.landed + 1, at: `T1 C1/ ${A.slice(2)}` }; }, 'marks');
    if (b.type === 'pins-open') answer(() => { state.landTs = A.slice(2); state.landing++; }, 'landing');
    if (b.type === 'close-thread') answer(() => { state.thread = false; }, 'head', 'thread', 'box');
    // A walk: slk moves to a conversation, and the thread it showed closes.
    // Only in a cell that asks for the walk (state.walks): `a` is also the
    // posting key every other cell's reader presses, and an answer to it
    // there would close the next cell's thread.
    if (state.walks && ['walk-unread', 'walk-mentions', 'walk-history', 'toggle-activity'].includes(b.type)) answer(() => { state.thread = false; }, 'head', 'thread', 'box');
    if (b.type === 'message-more') answer(() => { state.more = { id: b.id, ts: b.message }; }, 'more');
    if (b.type === 'begin-edit') answer(() => { state.edit = `<div data-id="${esc(b.id)}" data-message="${esc(b.message)}">The dock opens at nine.</div>`; }, 'edit');
    if (b.type === 'edit') answer(() => { state.edit = ''; }, 'edit');
    if (b.type === 'inbox-open') answer(() => Object.assign(state, { thread: true, th: b.thread }), 'head', 'thread', 'box');
    if (lateDone[b.type]) {
      answer(() => {
        if (b.type === 'undo-thread-move') Object.assign(state, { pinned: 'day.html', notice: '' });
        else Object.assign(state, { thread: true, th: b.thread });
        // P1.5: a pin's notice, with its Undo, as slk draws it.
        if (b.type === 'pin-thread') state.notice = `<div class="pn-notice" role="status" data-id="41" data-ring="${esc(b.channel)}/${esc(b.thread)}" data-channel="${esc(b.channel)}" data-thread="${esc(b.thread)}" hidden><span class="t"><b>Pinned. It is in your list</b><span class="tt">A thread in #kiosk-app</span></span><button type="button" class="pn-undo" tabindex="-1">Undo</button></div>`;
      }, ...lateDone[b.type]);
    }
    // A mention's open slk asks about first: refused late, which the page
    // answers with the join question.
    if (b.type === 'open-mentioned-channel' && !b.join) {
      later(b, () => { state.outcomes = state.outcomes.map(([id, st]) => (id === b.id ? [id, 'refused', 'You are not in that channel. slk joins it only after you confirm.'] : [id, st])); s.push('outcomes'); });
    } else if (b.type === 'open-mentioned-channel') answer(() => {});
  },
  other(name, req, res) {
    if (!name.startsWith('jump?')) return false;
    // Jump's rows, the same three for every text, answered late after the
    // first: the walk's "results" arrival.
    const rows = ['C2 launches', 'C4 field-ops', 'C6 dock-crew'].map((r) => r.split(' ')).map(([id, nm]) => ({ id, group: 'rest', unread: false, html: `<span class="nm">${esc(nm)}</span>`, name: `#${nm}` }));
    const answer = () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ team: 'T1', rows }));
    };
    // A late search is a request of the walk's as a post is (idsSince).
    if (state.jumpRows++) {
      const id = `jump search ${++jumpN}`;
      jumpAsks.push([s.posts.length, id]);
      setTimeout(async () => {
        await gate;
        answer();
        answered.add(id);
      }, 600);
    } else answer();
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
for (const input of ['key', 'type', 'mouse', 'click', 'asReader']) {
  const send = page[input];
  page[input] = async (...args) => {
    const sent = send(...args);
    inputs.add(sent);
    try {
      return await sent;
    } finally {
      inputs.delete(sent);
    }
  };
}
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
await until(() => js("!!document.getElementById('c-7.0') && !!document.querySelector('#thread article.msg')"));
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
const isOpen = (name) => js(`!!slk.layers.find((l) => l.name === ${JSON.stringify(name)})?.open()`);
const closeAll = async () => {
  // A cell that failed before it opened the gate leaves its answer
  // unpushed: 10 s bounds the wait for that one.
  await Promise.race([Promise.allSettled([...unpushed]), sleep(10_000)]);
  for (let i = 0; i < 4; i++) await page.key('Escape');
  await js('slk.cover(null)'); // the Inbox, search or pins, when the keyboard left it
  // His keys go back from the list, where a view's row he clicked left
  // them when no act of his came after it (a cell that missed its moment).
  await page.asReader('(slk.list?.active() && slk.list.leave(), 0)');
  if (state.view) {
    state.view = '';
    s.push('list', 'view-threads', 'view-activity', 'view-drafts', 'view-apphome');
  }
  if (state.form) {
    state.form = '';
    s.push('form');
  }
  if (state.edit || state.thread) {
    Object.assign(state, { edit: '', thread: false, th: TH });
    s.push('edit', 'head', 'thread', 'box');
  }
  // An edit the page still shows ends as the reader ends it: Cancel,
  // after a key of his own.
  if (await js("!!document.querySelector('.editor')?.isConnected")) {
    await sleep(150);
    await page.asReader('0');
    await page.asReader("document.querySelector('.editor .cancel').click()");
  }
  state.jumpRows = 0;
  // A search before here is no ask of the next cell's, though no post
  // came between (idsSince counts posts).
  jumpAsks.length = 0;
  // The frame's view back to its first, the Slack view.
  if (await js("frameEl.dataset.view !== 'slack' || slk.pinnedList.active()")) await page.asReader("(slk.pinnedList.leave(), slk.pinned.view('slack'))");
  if (state.pinned !== 'day.html' || state.notice) {
    Object.assign(state, { pinned: 'day.html', notice: '' });
    s.push('pinned');
  }
  // P1.5: the picker's preview, gone with the picker.
  if (state.preview) {
    state.preview = '';
    s.push('thread-preview');
  }
  await js("(() => { const b = document.querySelector('#col-chan .dock textarea'); b.value = ''; b.dispatchEvent(new Event('input', { bubbles: true })); document.activeElement?.blur?.(); })()");
  await sleep(150);
  // All this moved the keyboard's place with no act of the reader's: a key
  // of his own that does nothing else follows it there (page.js, W4).
  await page.asReader('0');
  // The Escs above can leave the keyboard in the sidebar (Esc in the
  // Slack view goes to the sidebar, picker.js): out of it once more, now.
  if (await js("frameEl.dataset.view !== 'slack' || slk.pinnedList.active()")) await page.asReader("(slk.pinnedList.leave(), slk.pinned.view('slack'))");
};

// What the reader does while the answer is on its way.
const readers = {
  'did nothing': async () => {},
  'typed in the box': async () => {
    await page.click('#col-chan .dock textarea', { scroll: false });
    await page.key('x');
  },
  'pressed a posting key (U)': () => page.key('U'),
  'clicked another message': () => page.click(`#${B.replace('.', '\\.')} .body`, { scroll: false }),
  'opened Jump': () => page.key('p', { ctrl: true }),
};
// where is where his keys and text are; the cursor by its element's
// classes less waiting, which a press's button drops once it is answered,
// and less the page's sign (pending.js), which goes with slk's answer.
const where = () => js("(() => { const a = document.activeElement; return { box: a?.matches('#col-chan .dock textarea') || false, text: document.querySelector('#col-chan .dock textarea').value, sel: slk.selected()?.id || '', row: document.querySelector('.vin .at')?.dataset.key || '', col: slk.col.id, cursor: a?.tagName + '.' + (a?.className || '').replace(/\\s*\\b(waiting|taken(-\\w+)?)\\b/g, ''), pinned: slk.pinnedList?.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : '' }; })()");
// noteOn is the note under message id, while the reader can see it: on
// screen in its column, under nothing (the box, a layer), and above the
// fade the box lays over the messages' foot (.dock::before, page.css).
const noteOn = (id) => js(`(() => {
  const n = document.getElementById('${id}')?.querySelector('.note');
  if (!n) return '';
  const r = n.getBoundingClientRect();
  const col = n.closest('.stream').getBoundingClientRect();
  const dock = n.closest('.col')?.querySelector('.dock');
  const fade = dock?.getClientRects().length ? dock.getBoundingClientRect().top - (parseFloat(getComputedStyle(dock, '::before').height) || 0) : col.bottom;
  const x = r.left + Math.min(r.width / 2, 40);
  // Within a pixel: a scroll moves by whole pixels, and the t3 look
  // sets a note a quarter pixel off one.
  const seen = r.height > 0 && r.top >= col.top - 1 && r.bottom <= Math.min(col.bottom, fade) + 1 && [r.top + 2, r.bottom - 2].every((y) => n.contains(document.elementFromPoint(x, y)));
  return seen ? n.textContent : 'unseen: ' + n.textContent;
})()`);
// enterPinned shows the sidebar and puts the keyboard on its first thread.
const enterPinned = async () => {
  await until(() => js("!!document.querySelector('#pinned .pn-row')"));
  await page.asReader("(slk.pinnedList.enter(document.querySelector('#pinned .pn-row').dataset.key), slk.keyline())");
};
const pinnedKey = () => js("slk.pinnedList.active() ? slk.rows.lists.find((l) => l.name === 'pinned').key() : ''");
// The readers of the sidebar's arrivals: U is no key there, j is.
const pinnedReaders = {
  'did nothing': async () => {},
  'typed in the box': readers['typed in the box'],
  'pressed a key the sidebar has no use for (U)': () => page.key('U'),
  'moved in the sidebar (j)': () => page.key('j'),
  'clicked another message': readers['clicked another message'],
  'opened Jump': readers['opened Jump'],
};

// P1.5: the picker's readers: the box is plain Slack's and the picker
// hides it, and j moves its cursor.
const pickerReaders = {
  'did nothing': async () => {},
  'moved the cursor (j)': () => page.key('j'),
  'clicked another message': readers['clicked another message'],
  'opened Jump': readers['opened Jump'],
};

// What comes late, by the name it registers under (slk.late): how the
// reader asks for it, whether it came (took the cursor, opened, selected
// or moved the keyboard), and, where the page says how to get it, that it
// says so. readers names the readers it is walked against when not all.
// noWords says the page shows no word of slk moving or of keys held.
const noWords = () => js("!/Keys held|on its own|Go on/.test(document.body.innerText)");
const toastNow = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
const things = {
  form: {
    ask: async () => {
      await sel('c-7.0');
      await page.click('#c-7\\.0 button.press:not([data-confirm-title])');
    },
    // It comes in a commit of his press (slk ties the form to the press
    // that asked): with nothing done since, it is his answer, and the
    // keyboard is in it.
    came: async () => (await isOpen('form')) && (await js("!!document.activeElement?.closest('.form-shade')")),
    waits: async () => /Ctrl\+O/.test(await js("document.getElementById('keyline').textContent + [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('')")),
    // Once he stopped waiting, slk opens the form all the same: it does
    // not open on the page (the toast offers it); his text and selection
    // stay.
    late: true,
  },
  landing: {
    ask: async () => {
      await sel(B);
      await page.asReader("slk.post({ type: 'pins-open', id: newID() })");
    },
    came: async () => (await js('slk.selected()?.id')) === A,
  },
  jump: {
    ask: async () => {
      await sel(B);
      await page.key("'");
      await page.key('a');
    },
    came: async () => (await js('slk.selected()?.id')) === A,
  },
  more: {
    ask: async () => {
      await sel(A);
      await page.key('L');
    },
    came: () => isOpen('more'),
    waits: async () => /Press L to ask again/.test(await noteOn(A)),
  },
  edit: {
    ask: async () => {
      await sel(OWN);
      await page.key('E');
    },
    came: () => js("!!document.activeElement?.closest('.editor')"),
    waits: async () => (await js("!!document.querySelector('.editor')?.isConnected")) && /Press E to go on editing/.test(await noteOn(OWN)),
  },
  'join question': {
    ask: async () => {
      await sel('c-5.0');
      await page.click('#c-5\\.0 button.mention', { scroll: false });
    },
    came: async () => (await isOpen('join')) && (await js("!!document.activeElement?.closest('.notice')")),
    waits: async () => /Open the mention again/.test(await noteOn('c-5.0')),
  },
  thread: {
    ask: async () => {
      await sel(A);
      await page.key('Enter');
    },
    // It came: the keyboard went to it (not while it stays in the pinned
    // sidebar, beside the thread's column).
    came: async () => (await js("!!document.querySelector('#thread .msgs')?.dataset.thread")) && (await js("slk.col.id === 'thread' && !slk.pinnedList.active()")),
    // Once he stopped waiting, the thread shows all the same, and the
    // keyboard stays where he left it.
    moves: true,
  },
  // The Inbox's Enter on a row: slk opens its thread, and the Inbox goes
  // once slk has, unless the reader went on. Its own readers: the
  // conversation's box is under the Inbox, and U is no key there.
  'inbox open': {
    ask: async () => {
      // A thread is open, so the reply box shows beside the Inbox.
      state.thread = true;
      s.push('head', 'thread', 'box');
      await until(() => js("!!document.getElementById('box')?.getClientRects().length"));
      await page.asReader("(slk.list?.leave(), slk.ownViews.inbox(), slk.focusColumn(document.getElementById('channel')))");
      await until(() => js("document.querySelectorAll('.ilist .irow').length > 3"));
      await page.key('g');
      await page.key('g');
      await page.key('Enter');
    },
    // The Inbox's first row is a thread in C1, and the keyboard goes to it.
    came: () => js("!frameEl.classList.contains('covered') && document.querySelector('#thread .msgs')?.dataset.thread === 'C1/1796288400.000100' && slk.col.id === 'thread'"),
    // Once he stopped waiting, the thread shows all the same, and the
    // keyboard stays where he left it.
    moves: true,
    readers: {
      'did nothing': async () => {},
      'typed in the reply box': async () => {
        // slk moved once he stopped waiting: this click, his next input,
        // holds at its start (judged by the cell).
        page.refusedPress('his first input after slk moved holds at its start');
        await page.click('#box', { scroll: false });
        await page.key('x');
      },
      'pressed a posting key (a)': () => page.key('a'),
      'moved in the Inbox (j)': () => page.key('j'),
      'opened Jump': () => page.key('p', { ctrl: true }),
    },
  },
  // A view slk shows for the reader's click on its row in the list: his
  // keys go to it. Once he went on it shows all the same (shown): slk
  // shows one thing in the column, and the page says nothing of it.
  view: {
    ask: () => page.click('.lrow[data-view="activity"]', { scroll: false }),
    came: async () => (await js("document.querySelector('.vin .vw')?.dataset.view || ''")) === 'activity',
    moves: true,
    shown: true,
    readers: {
      'did nothing': async () => {},
      'pressed a posting key (U)': () => page.key('U'),
      'clicked another message': () => page.click(`#${B.replace('.', '\\.')} .body`, { scroll: false }),
    },
  },
  // A form closing on the reader's Esc (form-close): his keys go where
  // the close leaves them, as above.
  'form close': {
    ask: async () => {
      await things.form.ask();
      await until(() => isOpen('form'));
      await page.key('Escape');
    },
    came: async () => !(await isOpen('form')),
    moves: true,
    shown: true,
    readers: {
      'did nothing': async () => {},
      'typed in the form': () => page.key('x'),
    },
  },
  // The thread closing on the reader's q: the keyboard goes back to the
  // channel with it, as above.
  'thread close': {
    ask: async () => {
      state.thread = true;
      s.push('head', 'thread', 'box');
      await until(() => js("!!document.querySelector('#thread .msgs')?.dataset.thread"));
      await page.asReader("slk.focusColumn(document.getElementById('thread'))");
      await page.key('q');
    },
    came: async () => !(await js("!!document.querySelector('#thread .msgs')?.dataset.thread")) && (await js('slk.col.id')) === 'channel',
    moves: true,
    shown: true,
    readers: {
      'did nothing': async () => {},
      'moved in the thread (k)': () => page.key('k'),
    },
  },
  // Enter on a pinned thread's row: once slk has opened it, the thread
  // view shows and the keyboard goes to the thread.
  'pinned open': {
    t3: true,
    ask: async () => {
      await enterPinned();
      await page.key('Enter');
    },
    // It came: the keyboard went to the thread, over nothing (Jump open
    // takes the keyboard from the sidebar without moving it there).
    came: () => js("frameEl.dataset.view === 'thread' && slk.col.id === 'thread' && !slk.pinnedList.active() && !slk.top()"),
    // open-pinned-thread moves slk's place (pageActions).
    // Once he stopped waiting, the thread shows all the same, and the
    // keyboard stays where he left it.
    moves: true,
    readers: pinnedReaders,
  },
  // A walk key (a) from the thread view: once slk has moved, the Slack
  // view shows where it went and the keyboard goes to the conversation.
  // Once he went on, slk moves all the same, and the thread it showed
  // closes: the Slack view shows where slk went all the same (shown), with
  // his keys in the conversation, where the thread view would show nothing.
  walk: {
    t3: true,
    ask: async () => {
      await enterPinned();
      await page.key('Enter');
      await until(() => js("frameEl.dataset.view === 'thread' && slk.col.id === 'thread' && !slk.chosen()?.waiting"));
      state.walks = true;
      await page.key('a');
    },
    came: () => js("frameEl.dataset.view === 'slack' && slk.col.id === 'channel'"),
    moves: true,
    shown: true,
    readers: {
      'did nothing': async () => {},
      'moved in the thread (k)': () => page.key('k'),
    },
  },
  // P1.5: the picker (New thread). Enter on a message pins its thread
  // and opens it: once slk has, the thread view shows and the keyboard
  // goes to the thread.
  'picker pin': {
    t3: true,
    ask: async () => {
      await page.key('n');
      await sel(A);
      await page.key('Enter');
    },
    came: () => js("frameEl.dataset.view === 'thread' && slk.col.id === 'thread' && !slk.top()"),
    // pin-thread moves slk's place (pageActions).
    // Once he stopped waiting, the thread shows all the same, and the
    // keyboard stays where he left it.
    moves: true,
    readers: pickerReaders,
  },
  // P1.5: Undo of that Pin and open: once slk has unpinned it, the
  // picker comes back with the keyboard on the message it was on.
  'picker undo': {
    t3: true,
    ask: async () => {
      await page.key('n');
      await sel(A);
      await page.key('Enter');
      await until(() => js("frameEl.dataset.view === 'thread' && !!document.querySelector('#pn-toast:not([hidden]) .pn-undo')"));
      await page.click('#pn-toast .pn-undo');
    },
    came: () => js(`frameEl.dataset.view === 'pick' && slk.col.id === 'channel' && slk.selected()?.id === ${JSON.stringify(A)} && !slk.top()`),
    readers: { 'did nothing': pickerReaders['did nothing'], 'moved in the thread (j)': pickerReaders['moved the cursor (j)'], 'opened Jump': pickerReaders['opened Jump'] },
  },
  // P1.5: the preview of the thread under the picker's cursor takes
  // nothing: whatever the reader does, it is drawn for the row the
  // cursor is on, and the cursor, the text and the selection stay.
  'picker preview': {
    t3: true,
    takesNothing: true,
    wait: 1500,
    ask: async () => {
      await page.key('n');
      await sel(A);
    },
    shows: () => js("(() => { const pv = document.querySelector('#col-side > .pv:not(.stale)'); const id = slk.selected()?.id; return !!pv && !!id && pv.dataset.key.endsWith('/' + id.slice(2)); })()"),
    readers: pickerReaders,
  },
  // Undo in a move's notice: once slk has undone it and drawn the row
  // back, the keyboard goes to that row.
  'pinned undo': {
    t3: true,
    ask: async () => {
      state.pinned = 'notice-row.html';
      s.push('pinned');
      await until(() => js("!!document.querySelector('#pn-toast:not([hidden]) .pn-undo')"));
      await sleep(200); // he reads it first
      await enterPinned();
      await page.click('#pn-toast .pn-undo');
    },
    came: async () => (await pinnedKey()) === 'C12/1765200007.000100',
    readers: pinnedReaders,
  },
  results: {
    // Jump's rows for new text come late: the keyboard goes to the first
    // of them, unless the reader moved it since. The rows that count come
    // for Slack's ask, sent once typing pauses (300 ms), 600 ms late.
    wait: 1500,
    ask: async () => {
      await page.key('p', { ctrl: true });
      await until(() => js("document.querySelectorAll('.jump-row').length === 3"));
      await page.key('ArrowDown');
      await page.key('ArrowDown');
      await page.key('l');
    },
    came: () => js("document.querySelector('.jump-row.at') === document.querySelector('.jump-row')"),
    readers: {
      'did nothing': async () => {},
      'moved the keyboard in the list': () => page.key('ArrowUp'),
    },
  },
};

const registered = await js('slk.late.all.map((a) => a.name)');
for (const name of registered) check(`the late arrival "${name}" is walked here`, name in things, Object.keys(things));
for (const name of Object.keys(things)) check(`"${name}", walked here, is registered (slk.late)`, registered.includes(name), registered);

// A request that moves the keys makes them wait for slk's answer (page.js,
// chosen): what the reader does meanwhile does nothing, the key line
// names the wait, and the answer comes. Only once he stops waiting (Esc) is
// what he does next his, and the answer then comes as above.
// waitWord is the key line's word for the wait of a thing whose request
// opens nothing (page.js, waitWords); "Opening…" for the rest.
const waitWord = { form: 'Sending…', jump: 'Moving…', walk: 'Moving…', 'form close': 'Closing…', 'thread close': 'Closing…' };
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
// preview-thread is the picker's read of the thread under its cursor,
// posted by a timer (postedAlone), no act of his. older is what a scroll
// up to the column's top asks (channel.js): the ask's own, as it puts
// the message it selects in the middle of the column (sel), made a frame
// later, so it can reach the stand-in after the reader's act began.
const housekeeping = new Set(['look', 'draft', 'jump-list', 'preview-thread', 'older']);
// idsSince is the requests the page made since the nth post: its posts
// and Jump's late searches.
const idsSince = (n) => [...s.posts.slice(n).filter((p) => !housekeeping.has(p.type)).map((p) => p.id), ...jumpAsks.filter(([at]) => at >= n).map(([, id]) => id)];
// stopWaiting is his Esc while the keys wait for slk's answer.
const stopWaiting = async () => {
  if (await js('!!slk.chosen()?.waiting')) await page.key('Escape');
};
// askAgain asks again, and gives what an act after it is judged on: n,
// where its requests start, and prior, those answered already (form
// close's ask has its form come first). The ask's own request is its
// last: answered already, slk answered before the reader could act, and
// missed says so.
const askAgain = async (t) => {
  await closeAll();
  state.more = null;
  state.walks = false;
  s.push('more');
  const n = s.posts.length;
  await t.ask();
  const ids = idsSince(n);
  const own = ids.at(-1);
  const missed = own !== undefined && answered.has(own) ? `slk's answer to the ask (${own}) was pushed before the ask was done: the cell missed its moment, and the reader could not act before slk answered` : '';
  return { n, prior: ids.filter((id) => answered.has(id)), missed };
};
// earlyAfter names a staging miss of the ask, or an answer to what it
// asked since that was pushed before the act was done.
const earlyAfter = ({ n, prior, missed }) => missed || earlyOf(idsSince(n).filter((id) => !prior.includes(id)));
// missedAsk fails a cell whose ask missed its moment, in its own words,
// and says so: his act would land on what slk answered already, which no
// cell stages, and could leave the page where the next cell's ask fails.
const missedAsk = (name, who, asked) => {
  if (!asked.missed || who === 'did nothing') return false;
  check(`${name}, the reader having ${who}: slk's answer is still on its way when the ask is done`, false, { error: asked.missed });
  return true;
};
const t3 = (await js('document.documentElement.dataset.look')) === 't3';
for (const [name, t] of Object.entries(things)) {
  // The slk look draws no pinned sidebar (pinned.mjs checks it).
  if (t.t3 && !t3) {
    check(`${name}: the slk look draws no pinned sidebar, so nothing asks for it`, !(await js('slk.pinnedList.shown()')));
    continue;
  }
  state.pressSlow = name === 'form';
  for (const [who, act] of Object.entries(t.readers || readers)) {
    let asked = await askAgain(t);
    if (missedAsk(name, who, asked)) continue;
    // A reader who acts does so before slk's answer: it waits for his act
    // (gate), however long lib's waits before it took.
    let open = holdAnswer(who);
    const waits0 = await js('!!slk.chosen()?.waiting');
    if (waits0 && who !== 'did nothing') {
      const n0 = s.posts.length;
      await act();
      const early = earlyAfter(asked);
      const line = await keyline();
      const sent = s.posts.slice(n0).filter((p) => !housekeeping.has(p.type)).map((p) => p.type);
      open();
      await sleep(t.wait || 900);
      const came = await t.came();
      const got = early ? { error: early } : { line, sent, came };
      check(`${name}, the reader having ${who} while slk answers: that does nothing, the key line says ${waitWord[name] || 'Opening…'}, and it comes`, !early && line[0] === (waitWord[name] || 'Opening…') && !sent.length && came, got);
      asked = await askAgain(t);
      if (missedAsk(name, who, asked)) continue;
      open = holdAnswer(who);
      await page.key('Escape'); // he stops waiting
    }
    // Once he stopped waiting, slk shows what moves all the same: his first
    // press after it may hold at its start (judged by the cell).
    if (waits0 && t.moves) page.refusedPress('his first input after slk moved holds at its start');
    await act();
    page.refusedPress('');
    const early = who === 'did nothing' ? '' : earlyAfter(asked);
    const before = await where();
    open();
    // A results field says it is searching while the late rows are on
    // their way: as each look draws it.
    if (name === 'results' && who === 'did nothing') {
      await sleep(550);
      await page.shot('late-results-searching-1440.png');
    }
    await sleep(t.wait || 900);
    // P1.5: an arrival that takes nothing is drawn all the same, and
    // leaves the cursor, the text and the selection where they were.
    if (t.takesNothing) {
      const after = await where();
      check(`${name}, the reader having ${who === 'did nothing' ? 'done nothing' : who}: it is drawn for the row under the cursor and takes nothing`, (await t.shows()) && JSON.stringify(before) === JSON.stringify(after), { before, after });
      continue;
    }
    const came = await t.came();
    const after = await where();
    if (who === 'did nothing') {
      const said = await noWords();
      check(`${name}, the reader doing nothing: it comes, and the page says nothing of slk moving`, came && said, { before, after, said });
      continue;
    }
    // What slk shows all the same (moves) changes the place, and takes
    // no key of his. Anything else leaves the cursor, the text and the
    // selection as they were. The page says nothing of slk moving. A
    // view in the column, a form closed and a thread closed (shown) are
    // slk's one state of that part: the page shows it, after his act.
    const same = JSON.stringify(before) === JSON.stringify(after);
    const quiet = await noWords();
    const kept = t.moves || same;
    const waits = (t.waits ? await t.waits() : true) || (!!t.moves && same);
    check(`${name}, the reader having ${waits0 ? 'stopped waiting (Esc) and ' : ''}${who}: ${t.shown ? 'slk shows it all the same, after his act' : 'it does not come'}, the page says nothing of slk moving, and ${t.moves ? 'what slk shows all the same takes no key of his' : 'the cursor, the text and the selection stay'}${t.waits ? ', and it says how to get it' : ''}`, !early && came === !!t.shown && kept && waits && quiet, early ? { error: early } : { came, before, after, waits, quiet, toast: await toastNow() });
    // What says how to get it, as each look draws it.
    if (t.waits && who === 'clicked another message') await page.shot(`late-${name.replace(' ', '-')}-1440.png`);
  }
}

// The same at 760, for the edit's note and the form's toast.
await page.size(760, 900);
for (const name of ['edit', 'form']) {
  state.pressSlow = name === 'form';
  await closeAll();
  const n = s.posts.length;
  await things[name].ask();
  const open = holdAnswer('pressed a posting key (U)');
  await stopWaiting();
  await readers['pressed a posting key (U)']();
  const early = earlyOf(idsSince(n));
  open();
  await sleep(900);
  check(`at 760, ${name}, the reader having pressed a posting key (U): it says how to get it`, !early && (await things[name].waits()), early ? { error: early } : { toast: await toastNow() });
  await page.shot(`late-${name}-760.png`);
}
state.pressSlow = false;
await closeAll();
await page.size(1440, 900);
// The edit's note shows when it comes: at the foot of the column, in a
// window too short for the box under the message, it is not left under
// the box below the fold.
// The form's cell above pressed the app's button and Slack took the
// press: 10 s later a line under the app's message says the app has not
// answered (press.js). That line coming in the middle of a cell moved
// what the cell reads: before the click, the message to click went
// under the channel's header; after the edit's answer, the edit's note
// went under the fold, pushed by a line that came after it. The reader
// waits for the line first.
await until(() => js("!!document.querySelector('#c-7\\\\.0 .note')"), 12_000);
// seenOther is a message other than his own whose body's middle he sees
// in the channel's column: the one the cells above click (B), or in a
// window too short for it, where it is under the channel's header, the
// first one down the column.
const seenOther = () => js(`(() => {
  const seen = (m) => { const b = m?.querySelector('.body'); const r = b?.getBoundingClientRect(); return !!r && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
  const all = [document.getElementById('${B}'), ...document.querySelectorAll('#col-chan article.msg')];
  return all.find((m) => m && m.id !== '${OWN}' && seen(m))?.id || '';
})()`);
const editNotes = {};
for (const [w, h] of [[1440, 900], [1440, 560], [760, 560]]) {
  await page.size(w, h);
  for (const who of ['clicked another message', 'pressed a posting key (U)', 'typed in the box']) {
    await closeAll();
    const n = s.posts.length;
    await things.edit.ask();
    const open = holdAnswer(who);
    await stopWaiting();
    // He clicks a message he sees, and the click selects it: a click
    // that selected nothing is no click on another message.
    let missed = '';
    if (who === 'clicked another message') {
      const id = await seenOther();
      if (id) await page.click(`#${id.replaceAll('.', '\\.')} .body`, { scroll: false });
      const on = await js("slk.selected()?.id || ''");
      if (on !== id) missed = `the click on ${id || 'no message in view'} missed: the selection is on ${on || 'nothing'}`;
      console.log('INFO', `${w}x${h}: the message he clicks is ${id || 'none'}`);
    } else await readers[who]();
    const early = earlyOf(idsSince(n));
    open();
    await sleep(900);
    editNotes[`${w}x${h}, ${who}`] = early || missed || (await noteOn(OWN));
  }
}
await page.size(1440, 900);
check('the edit that came after the reader went on says so where it can be seen, at 1440x900, 1440x560 and 760x560',
  Object.values(editNotes).every((n) => /^slk opened the edit after you went on\. Press E to go on editing\.$/.test(n)), editNotes);

// ---------- Under what hides the conversation's column ----------
// A view slk shows (views-*.js) and a cover of the page's own (slk.cover:
// search, pins) and a view of the frame's (slk.pinned.views) hide the
// conversation's messages while the keyboard is in them, so a rule that asks whether the reader's place shows asks it
// of the column, not of its messages (select.js showing). Every arrival
// is walked against a reader who went on in each of them, and every
// view's Enter asks what it asks (the arrivals that answer its action,
// from slk.late) against a reader who did nothing and one who moved in
// the view. The places come from the page: slk's views from
// slk.viewDefs, the covers from the scripts that call slk.cover, the
// frame's from slk.pinned.views, so one added there and not walked here
// fails.
const views = await js('slk.viewDefs.map((d) => d.name)');
const coverFiles = assetNames().filter((f) => f.endsWith('.js') && assetText(f).split('\n').some((l) => /slk\.cover\((?!null\))/.test(l.split('//')[0])));
const showView = async (v) => {
  state.view = v;
  s.push('list', 'view-threads', 'view-activity', 'view-drafts', 'view-apphome');
  await until(() => js(`(document.querySelector('.vin .vw')?.dataset.view || '') === '${v}'`));
};
const intoView = () => page.asReader("(slk.list?.leave(), slk.focusColumn(document.getElementById('channel')))");
const covers = {
  'search.js': ['search', async () => {
    await page.key('f', { ctrl: true });
    await page.key('x');
  }],
  'pins.js': ['pins', async () => {
    await page.key('p');
    await page.key('j');
  }],
  'inbox.js': ['the Inbox', async () => {
    await page.asReader("(slk.list?.leave(), slk.ownViews.inbox(), slk.focusColumn(document.getElementById('channel')))");
    await until(() => js("document.querySelectorAll('.ilist .irow').length > 3"));
    await page.key('j');
  }],
};
for (const f of coverFiles) check(`${f} covers the conversation's column (slk.cover), and the walk goes on in it`, f in covers, Object.keys(covers));
// The frame's views (slk.pinned.views) that hide the conversation's
// column, found by showing each: in the t3 look the thread view, where
// the reader goes on in the pinned sidebar beside the thread. The view
// comes as it comes for the reader: with a thread open, and the thread's
// column holding the keyboard's place (the conversation's is hidden).
const frameViews = {
  thread: ['the thread view\'s pinned sidebar', async () => {
    if (!state.thread) {
      state.thread = true;
      s.push('head', 'thread', 'box');
      await until(() => js("!!document.querySelector('#thread article.msg')"));
    }
    await page.asReader("(slk.pinned.view('thread'), slk.focusColumn(document.getElementById('thread')))");
    await enterPinned();
    await page.key('j');
  }],
};
const hiding = [];
// A hold the cells above left would stop the views' switches below.
await closeAll();
for (const v of await js('slk.pinned.views')) {
  await page.asReader(`slk.pinned.view(${JSON.stringify(v)})`);
  if (await js("!document.getElementById('col-chan').getClientRects().length")) hiding.push(v);
}
await page.asReader("slk.pinned.view('slack')");
for (const v of hiding) check(`the frame's ${v} view hides the conversation's column, and the walk goes on in it`, v in frameViews, Object.keys(frameViews));
const places = {
  ...Object.fromEntries(views.map((v) => [`went on in the ${v} view (j)`, async () => {
    await showView(v);
    await intoView();
    await page.key('j');
  }])),
  ...Object.fromEntries(Object.values(covers).map(([name, act]) => [`went on in ${name}`, act])),
  ...Object.fromEntries(hiding.filter((v) => v in frameViews).map((v) => [`went on in ${frameViews[v][0]} (j)`, frameViews[v][1]])),
};
const underPlace = [];
lateMs = 1500;
for (const [name, t] of Object.entries(things)) {
  if (t.readers) continue; // Jump's results: Jump is over every column
  // Slack takes the form's press only as the form comes, as in the walk
  // above: he surely stops waiting for it, however soon the check asks.
  state.pressSlow = name === 'form';
  for (const [who, act] of Object.entries(places)) {
    await closeAll();
    state.more = null;
    s.push('more');
    const n = s.posts.length;
    await t.ask();
    const open = holdAnswer(who);
    await stopWaiting();
    await act();
    const early = earlyOf(idsSince(n));
    const before = await where();
    open();
    if (early) {
      underPlace.push({ name, who, error: early });
      continue;
    }
    await sleep((t.wait || 900) + 900);
    const came = await t.came();
    const after = await where();
    const quiet = await noWords();
    const kept = t.moves || JSON.stringify(before) === JSON.stringify(after);
    const waits = (t.waits ? await t.waits() : true) || (!!t.moves && JSON.stringify(before) === JSON.stringify(after));
    if (came || !kept || !waits || !quiet) underPlace.push({ name, who, came, before, after, waits, quiet });
  }
}
state.pressSlow = false;
lateMs = 600;
check(`every arrival, the reader having gone on in ${Object.keys(places).length} places over the column (${views.join(', ')}, ${[...Object.values(covers), ...hiding.map((v) => frameViews[v] || [v])].map(([n]) => n).join(', ')}): it does not come, the page says nothing of slk moving, the cursor, the text, the selection and the view's row stay (but for what slk shows all the same), and it says how to get it`,
  !underPlace.length && views.length >= 4, underPlace);

// What each view's Enter asks: the row it opens with, and the arrival
// it waits for there.
// (Drafts' last row has no recipient, and the App Home's first is a
// select.)
const viewRow = { threads: '', activity: '', drafts: 'Dr1', apphome: 'acts/take' };
const cameAs = {
  thread: () => things.thread.came(),
  form: () => things.form.came(),
};
for (const v of views) check(`the ${v} view's Enter is walked`, v in viewRow, Object.keys(viewRow));
for (const v of views.filter((x) => x in viewRow)) {
  for (const who of ['did nothing', 'moved in the view (j)', 'opened Jump']) {
    await closeAll();
    await showView(v);
    await intoView();
    await page.key('g');
    await page.key('g');
    const rowAt = () => js("document.querySelector('.vin .at')?.dataset.key || ''");
    for (let i = 0; i < 12 && (!(await rowAt()) || (viewRow[v] && (await rowAt()) !== viewRow[v])); i++) await page.key('j');
    const n0 = s.posts.length;
    await page.key('Enter');
    const open = holdAnswer(who);
    const asked = s.posts.slice(n0).map((p) => p.type);
    const by = await js(`slk.late.all.filter((a) => ${JSON.stringify(asked)}.some((type) => a.answers({ type }))).map((a) => a.name)`);
    if (who !== 'did nothing') await stopWaiting();
    if (who === 'moved in the view (j)') await page.key('j');
    if (who === 'opened Jump') await page.key('p', { ctrl: true });
    const early = who === 'did nothing' ? '' : earlyOf(idsSince(n0));
    const before = await where();
    open();
    await sleep(900);
    const came = {};
    for (const n of by) came[n] = cameAs[n] ? await cameAs[n]() : 'not walked';
    const after = await where();
    const all = Object.values(came);
    if (who === 'did nothing') check(`the ${v} view's Enter (${asked.join(', ')}), the reader doing nothing: what it asks (${by.join(', ')}) comes`, by.length && all.every((c) => c === true), { came, after });
    else check(`the ${v} view's Enter (${asked.join(', ')}), the reader having stopped waiting and ${who}: what it asks (${by.join(', ')}) does not come, and the cursor, the selection and the view's row stay`,
      !early && by.length && all.every((c) => c === false) && JSON.stringify(before) === JSON.stringify(after), early ? { error: early } : { came, before, after });
  }
}

// A wait for a mark's letter whose message goes before the letter comes
// says "Not marked." once, and the letter, meant for it, does nothing
// else: here r, which would open the reaction picker.
await closeAll();
await sel(A);
await page.key('m');
const hide = (v) => js(`document.getElementById('${A}').closest('.col').style.visibility = '${v}'`);
await hide('hidden');
await sleep(100);
await hide('');
await sleep(100);
const said = await toastNow();
await page.shot('late-not-marked-1440.png');
const n0 = s.posts.length;
await page.key('r');
await sleep(200);
const after = { top: await js("slk.top()?.name || ''"), marked: s.posts.slice(n0).filter((p) => p.type === 'set-mark').length, toast: await toastNow() };
check('a mark wait whose message went says "Not marked." once, and the letter that comes next does nothing else', said === 'Not marked.' && after.toast === 'Not marked.' && !after.top && !after.marked, { said, after });

// A move of the pointer after his press moves nothing of his: the form
// the press asked for, coming later in a commit of the press, is his
// all the same, and the keyboard goes into it (page.js actEnded, idle).
await closeAll();
await things.form.ask();
await until(async () => !(await js('!!slk.chosen()?.waiting')));
const over = await js("(() => { const r = document.getElementById('c-7.0').getBoundingClientRect(); return [Math.round(r.left + 60), Math.round(r.top + 12)]; })()");
await page.mouse(over[0], over[1]);
await page.mouse(over[0] + 40, over[1] + 6);
await until(() => isOpen('form'));
await sleep(100);
const hovered = { open: await isOpen('form'), inForm: await js("!!document.activeElement?.closest('.form-shade')") };
check('the form his press asked for comes after he moved the pointer: it is his, and the keyboard is in it', hovered.open && hovered.inForm, hovered);

// A form that waited opens on its key, from the box too, and its close
// gives the cursor back to the box with its text.
await closeAll();
state.pressSlow = false;
const nForm = s.posts.length;
await things.form.ask();
const openForm = holdAnswer('typed in the box');
// The press is done at once: he goes on once it is.
await until(async () => !(await js('!!slk.chosen()?.waiting')));
await readers['typed in the box']();
const earlyForm = earlyOf(idsSince(nForm));
openForm();
await sleep(900);
// It came after he went on: it waits for his key, the keyboard where he
// left it.
const waited = { early: earlyForm, waits: await things.form.waits(), inForm: await js("!!document.activeElement?.closest('.form-shade')"), quiet: await noWords() };
await page.key('o', { ctrl: true });
const opened = await until(() => isOpen('form'));
const inForm = await js("!!document.activeElement?.closest('.form-shade')");
await page.key('Escape');
await until(async () => !(await isOpen('form')));
await sleep(100);
const back = await where();
check('a form that waited says so and nothing of slk moving, opens on Ctrl+O from the box once he went on, and its close gives the cursor back to the box with its text', !waited.early && waited.waits && !waited.inForm && waited.quiet && opened && inForm && back.box && back.text === 'x', { waited, opened, inForm, back });
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate skips areas=thread,server

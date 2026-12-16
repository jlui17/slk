// question-stays: an open question stays in the page through slk's
// commits while its message does (ask.js marks), so no commit pulls the
// stream's scroll and the question writes no scroll of its own: the keep
// (page.js keepPlace) is the one writer of a stream's place.
//
// The confirm question open under a message of the channel, the stream at
// its newest (the message is the last) or in the middle (the message in
// view, selected); and the same with nothing open and nothing selected.
// One commit of slk's each: a message above edited longer; the asked
// message deleted (the question ends); both in one commit. Measured: what
// he reads stays where it is (the asked message while the question is
// open, else the nearest message above it once it is gone, else the
// first message fully in view), a stream at its newest stays there, the
// question's element never leaves the page while its message stays, and
// every write of the stream's scroll comes from the keep.
// Then the page's other marks in a stream (a long card's fold row, a
// passing note, the question) with a commit that leaves their messages
// (a message above edited longer, a message in the thread): none of
// their elements leaves the page.
// Invented content, the stub of layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, until, sel } from './layers/setup.mjs';

deadlineIn(+(process.env.QS_DEADLINE || 1_200_000));
state.refuse = () => false;
const W = 1440, H = 900;
const N = 24;
const confirmButton = '<div class="att"><div class="buttons"><button type="button" class="btn press main" data-index="1" data-block="b1" data-action="ship" data-drawn="30b838b8bff8dc35" data-confirm-title="Ship release 4.2?" data-confirm-text="It goes out to every customer now." data-confirm-ok="Ship" data-confirm-dismiss="Not yet">Ship it</button></div></div>';
const LONG = 'The notes are in, and there is more: the crane comes on Thursday, the dock closes at noon, the second crew starts on the north side, and the schedule for the week after moves by a day. Ask Lee for the rest of it before Friday, and read the long thread on the plan first.';
const id = (i) => `c-${1000 + i}.0`;
const CARD = '<div class="att"><b>The dock plan, week 50</b>' + Array.from({ length: 9 }, (_, k) => `<p>Line ${k + 1} of the plan: the crew, the crane and the stand for the day.</p>`).join('') + '</div>';
const msg = (i, { asked = -1, long = -1, card = -1 } = {}) => `<article class="msg" id="${id(i)}"><time class="time" title="Today">12:${String(i).padStart(2, '0')}<span class="ampm">PM</span></time><div class="main"><div class="who"><span class="name">Lee Park</span></div><div class="body"><p>Note ${i} on the plan for the dock.${i === long ? ' ' + LONG : ''}</p>${i === asked ? confirmButton : ''}${i === card ? CARD : ''}</div></div></article>`;
const channel = (o = {}) => Array.from({ length: N }, (_, i) => i).filter((i) => i !== o.gone).map((i) => msg(i, o)).join('');

const PLACES = { 'at its newest': N - 1, 'in the middle': 12 };
const ABOVE = 5; // the message above that a commit edits longer
const COMMITS = {
  'a message above edited longer': (a) => ({ asked: a, long: ABOVE }),
  'the asked message deleted': (a) => ({ asked: a, gone: a }),
  'a message above edited longer and the asked message deleted, in one commit': (a) => ({ asked: a, long: ABOVE, gone: a }),
};
const landed = {
  'a message above edited longer': () => js(`/the crane comes on Thursday/.test(document.getElementById('${id(ABOVE)}')?.textContent || '')`),
  'the asked message deleted': (a) => js(`!document.getElementById('${id(a)}')`),
  'a message above edited longer and the asked message deleted, in one commit': (a) => js(`!document.getElementById('${id(a)}') && /the crane comes on Thursday/.test(document.getElementById('${id(ABOVE)}')?.textContent || '')`),
};

// Where things are on screen in the channel's stream, and who wrote its
// scroll (the stack of each slk.keepScroll and each scroll event).
const SPY = `(() => {
  const st = document.querySelector('#col-chan .stream');
  window.__writes = [];
  if (!window.__keepSpy) {
    window.__keepSpy = 1;
    const k = slk.keepScroll;
    slk.keepScroll = (s, top) => { if (s === document.querySelector('#col-chan .stream')) window.__writes.push((new Error().stack || '').split('\\n').slice(2, 4).map((l) => l.trim()).join(' < ')); return k(s, top); };
  }
  const q = slk.ask.current()?.el || null;
  window.__qOut = false;
  window.__qObs?.disconnect();
  if (q) {
    window.__qObs = new MutationObserver((recs) => { for (const r of recs) for (const n of r.removedNodes) if (n === q || n.contains?.(q)) window.__qOut = true; });
    window.__qObs.observe(document, { childList: true, subtree: true });
  }
  return !!q;
})()`;
const WHERE = `(() => {
  const st = document.querySelector('#col-chan .stream');
  const top = st.getBoundingClientRect().top;
  const at = {};
  let first = '';
  for (const m of st.querySelectorAll('article.msg')) {
    const b = m.getBoundingClientRect();
    at[m.id] = Math.round((b.top - top) * 10) / 10;
    if (!first && b.top >= top && b.bottom <= st.getBoundingClientRect().bottom) first = m.id;
  }
  return { at, first, scrollTop: st.scrollTop, newest: st.scrollTop + st.clientHeight >= st.scrollHeight - 4, asking: slk.ask.current()?.kind || '', sel: document.querySelector('#col-chan article.msg.sel')?.id || '' };
})()`;

async function fresh(asked) {
  await page.size(W, H);
  state.extra = { channel: channel({ asked }), thread: '' };
  state.parts = {};
  await page.cdp('Page.reload', {});
  await sleep(1500);
  state.drop = new Set();
  await reset({ thread: false, w: W });
  s.push('channel');
  await caughtUp();
  await page.endHold();
  await sleep(200);
}

const rows = [];
for (const [place, a] of Object.entries(PLACES)) {
  for (const open of ['the confirm question', 'nothing']) {
    for (const [cname, of] of Object.entries(COMMITS)) {
      const r = { place, open, commit: cname };
      try {
        await fresh(a);
        await sel(id(a));
        await sleep(150);
        if (open === 'the confirm question') {
          await page.asReader(`document.getElementById('${id(a)}').querySelector('button.press[data-confirm-title]').click()`);
          if (!(await until(() => js("slk.ask.current()?.kind === 'confirm'"), 3000))) throw new Error('the confirm question did not open');
        } else {
          // Nothing open and nothing selected: the stream where the
          // selection left it.
          await page.asReader("(() => { for (const m of document.querySelectorAll('article.msg.sel')) m.classList.remove('sel'); slk.unselect?.(); })()");
        }
        if (place === 'at its newest') await page.asReader("(() => { const st = document.querySelector('#col-chan .stream'); slk.keepScroll(st, st.scrollHeight); })()");
        await sleep(400);
        r.spied = await js(SPY);
        r.before = await js(WHERE);
        if (place === 'at its newest' && !r.before.newest) throw new Error('the stream is not at its newest');
        if (place === 'in the middle' && (r.before.newest || r.before.at[id(a)] == null)) throw new Error('the asked message is not in view in the middle');
        if (open !== 'nothing' && !r.before.asking) throw new Error('no question open at the start');
        state.extra = { ...state.extra, channel: channel(of(a)) };
        s.push('channel', { by: '' });
        if (!(await until(() => landed[cname](a), 3000))) throw new Error('the commit did not land');
        await sleep(400);
        r.after = await js(WHERE);
        r.qOut = await js('window.__qOut');
        r.writes = await js('window.__writes');
      } catch (e) {
        r.error = String(e).slice(0, 300);
      }
      console.log('INFO', JSON.stringify(r).slice(0, 1500));
      rows.push(r);
    }
  }
}

// ---------- The page's marks stay ----------
const marks = [];
for (const [cname, go] of Object.entries({
  'a message above edited longer': () => { state.extra = { ...state.extra, channel: channel({ asked: 20, card: 18, long: ABOVE }) }; return ['channel']; },
  'a message in the thread': () => { state.extra = { ...state.extra, thread: (state.extra.thread || '') + msg(40).replaceAll('c-', 'm-') }; return ['thread']; },
})) {
  const r = { part: 'marks', commit: cname };
  try {
    await page.size(W, H);
    state.extra = { channel: channel({ asked: 20, card: 18 }), thread: '' };
    state.parts = {};
    await page.cdp('Page.reload', {});
    await sleep(1500);
    state.drop = new Set();
    await reset({ thread: false, w: W });
    s.push('channel');
    await caughtUp();
    await page.endHold();
    await sel(id(20));
    await sleep(150);
    await page.asReader(`document.getElementById('${id(20)}').querySelector('button.press[data-confirm-title]').click()`);
    if (!(await until(() => js("slk.ask.current()?.kind === 'confirm'"), 3000))) throw new Error('the confirm question did not open');
    await js(`(note('${id(19)}', 'info', 'Copied the text'), 0)`);
    await sleep(300);
    r.start = await js(`(() => ({ fold: !!document.querySelector('[id="${id(18)}"] .fold-row'), note: !!document.querySelector('[id="${id(19)}"] .note'), question: !!slk.ask.current() }))()`);
    if (!r.start.fold || !r.start.note || !r.start.question) throw new Error(`the marks are not all there at the start: ${JSON.stringify(r.start)}`);
    await js(`(() => {
      const els = { fold: document.querySelector('[id="${id(18)}"] .fold-row'), note: document.querySelector('[id="${id(19)}"] .note'), question: slk.ask.current().el };
      window.__marks = els; window.__marksOut = {};
      window.__mObs?.disconnect();
      window.__mObs = new MutationObserver((recs) => { for (const rec of recs) for (const n of rec.removedNodes) for (const [k, el] of Object.entries(els)) if (n === el || n.contains?.(el)) window.__marksOut[k] = true; });
      window.__mObs.observe(document, { childList: true, subtree: true });
      return 0;
    })()`);
    const names = go();
    s.push(...names, { by: '' });
    await sleep(800);
    r.out = await js('window.__marksOut');
    r.after = await js("(() => Object.fromEntries(Object.entries(window.__marks).map(([k, el]) => [k, el.isConnected])))()");
  } catch (e) {
    r.error = String(e).slice(0, 300);
  }
  console.log('INFO', JSON.stringify(r));
  marks.push(r);
}

// What he reads: the asked message while it stays and the question is
// open; else the nearest message above the asked one once it is gone;
// else the first message fully in view before the commit.
const readOf = (r) => {
  const a = id(PLACES[r.place]);
  if (r.open !== 'nothing' && r.after.at[a] != null) return a;
  if (r.after.at[a] == null) return id(PLACES[r.place] - 1);
  return r.before.first;
};
const ran = rows.filter((r) => !r.error);
const shift = (r) => { const k = readOf(r); return r.after.at[k] - r.before.at[k]; };
const newestOk = (r) => r.place !== 'at its newest' || r.after.newest;
const readOk = (r) => r.place === 'at its newest' || Math.abs(shift(r)) <= 1;
check(`(listed for reading) each cell: what he reads, its move, the stream at its newest, the question (${ran.length} ran)`, true, ran.map((r) => [r.place, r.open, r.commit, `reads ${readOf(r)} moved ${r.place === 'at its newest' ? '-' : shift(r)}`, `newest ${r.before.newest} -> ${r.after.newest}`, `asking ${r.before.asking || '-'} -> ${r.after.asking || '-'}`, `writes ${r.writes.length}`]));
check('a stream at its newest stays there through every commit, with the question open and with nothing open', ran.filter((r) => r.place === 'at its newest').length > 0 && ran.every(newestOk), ran.filter((r) => !newestOk(r)).map((r) => [r.place, r.open, r.commit, r.after]));
check('in the middle, what he reads stays where it is within 1 px: the asked message while the question is open, the message above it once it is gone, else the first message in view', ran.filter((r) => r.place === 'in the middle').length > 0 && ran.every(readOk), ran.filter((r) => !readOk(r)).map((r) => [r.place, r.open, r.commit, readOf(r), shift(r)]));
const stays = ran.filter((r) => r.open !== 'nothing' && r.commit === 'a message above edited longer');
check(`the question stays open, and its element never leaves the page, through a commit that leaves its message (${stays.length} cells)`, stays.length > 0 && stays.every((r) => r.after.asking && !r.qOut), stays.filter((r) => !(r.after.asking && !r.qOut)).map((r) => [r.place, r.commit, r.after.asking, r.qOut]));
const ends = ran.filter((r) => r.open !== 'nothing' && r.commit !== 'a message above edited longer');
check(`the question ends with its message (${ends.length} cells)`, ends.length > 0 && ends.every((r) => !r.after.asking), ends.filter((r) => r.after.asking).map((r) => [r.place, r.commit]));
const foreign = ran.flatMap((r) => r.writes.filter((w) => !/keepPlace|slk\.keepPlace/.test(w) && !/ResizeObserver|<anonymous>/.test(w)).map((w) => [r.place, r.open, r.commit, w]));
check("every write of the stream's scroll in a commit comes from the keep (page.js keepPlace): none from ask.js", !ran.some((r) => r.writes.some((w) => /ask\.js/.test(w))), foreign);
const mk = marks.filter((r) => !r.error);
check(`a long card's fold row, a passing note and the question stay in the page through a commit that leaves their messages (${mk.length} commits)`, mk.length === 2 && mk.every((r) => !Object.keys(r.out).length && Object.values(r.after).every(Boolean)), mk.filter((r) => Object.keys(r.out).length || !Object.values(r.after).every(Boolean)).map((r) => [r.commit, r.out, r.after]));
const all = [...rows, ...marks];
check(`no cell errors (${all.filter((r) => r.error).length} of ${all.length})`, !all.some((r) => r.error), all.filter((r) => r.error).map((r) => [r.place || r.part, r.open || '', r.commit, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

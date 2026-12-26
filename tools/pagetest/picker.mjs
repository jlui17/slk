// New thread, the picker, and plain Slack (picker.js, picker.css), drawn
// from the parts slk renders (fixture/picker, written by internal/gui's
// TestPickerFixtures): n opens the picker on the conversation with the
// keyboard in it; the preview follows the cursor after 150 ms of rest,
// is drawn only for the row the cursor is on, and takes no keyboard;
// Enter pins and opens, f pins and stays or unpins, Esc pins nothing and
// goes back; Undo of a pin that opened a thread brings the picker back
// on the same row; the Inbox leaves pinned threads out; Slack's list
// filters; the columns follow the keyboard at 1440, 1100 and 760; the
// page never sends a time or an order; a box keeps the cursor. Every
// state is shot at 1440, 1100 and 760. The slk look draws none of it.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/picker.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import { lookOf, stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const base = (n) => fs.readFileSync(path.join(fixture('merged', 'thread'), `${n}.html`), 'utf8');
const fx = (n) => fs.readFileSync(fixture('picker', n), 'utf8');
// The sidebar's Slack row counts what the list's Inbox row counts, the
// rows that wait outside the pinned threads: three in this check's list
// (list.html), where the pinned check's day says four.
const day = fs.readFileSync(fixture('pinned', 'day.html'), 'utf8').replace('title="4 new in the Inbox">4<', 'title="3 new in the Inbox">3<');
const tss = [...fx('channel.html').matchAll(/id="c-([0-9.]+)"/g)].map((m) => m[1]);
const key = (i) => `C1/${tss[i]}`;
// previews is every preview slk renders here, by the thread it shows.
const previews = new Map();
for (const f of fs.readdirSync(fixture('picker')).filter((f) => f.startsWith('preview-') && f !== 'preview-loading.html')) {
  const html = fx(f);
  previews.set(html.match(/data-key="([^"]*)"/)[1], html);
}

// The notice of a pin of thread k, as slk draws it into the sidebar's
// part (pinned.js shows it as a toast).
const noticeOf = (k, id) => {
  const [ch, ts] = k.split('/');
  return `<div class="pn-notice" role="status" data-id="${id}" data-ring="${esc(k)}" data-channel="${ch}" data-thread="${ts}" hidden><span class="t"><b>Pinned. It is in your list</b><span class="tt">The thread just pinned</span></span><button type="button" class="pn-undo" tabindex="-1">Undo</button></div>`;
};

const state = {
  pinned: day, preview: fx('preview-none.html'), channel: fx('channel.html'), thread: base('thread'), head: base('head'),
  outcomes: [], answer: {}, delay: {}, loading: new Set(),
  // held: the next answer reads pending until the check calls
  // state.settleHeld, as slk's does while its store has not answered the
  // write.
  held: false, settleHeld: null,
};
const parts = {
  box: () => base('box'),
  'channel-box': () => base('channel-box'),
  head: () => state.head,
  thread: () => state.thread,
  list: () => fx('list.html'),
  'channel-head': () => fx('channel-head.html'),
  channel: () => state.channel,
  inbox: () => fx('inbox.html'),
  'thread-preview': () => state.preview,
  pinned: () => state.pinned,
  // Jump's list, as slk's jump part names it.
  jump: () => '<i data-team="T1" data-gen="1" data-wait="300"></i>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
let notices = 40;
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  // A pin given a delay is answered late, by the outcomes part alone.
  answersMovers: () => !!state.delay['pin-thread'],
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'preview-thread') {
      // A quiet read: the part, after the read's time, and no outcome.
      const k = b.thread ? `${b.channel}/${b.thread}` : '';
      setTimeout(() => {
        state.preview = state.loading.has(k) ? fx('preview-loading.html') : previews.get(k) || fx('preview-none.html');
        s.push('thread-preview');
      }, state.delay[k] ?? 20);
      return;
    }
    const [st, why] = state.answer[b.type] || ['done', ''];
    // A pin in place given a delay is slk being slow: its notice comes
    // with its answer, not before.
    const late = b.type === 'pin-thread-in-place' && !!state.delay[b.type];
    const noticed = () => {
      state.pinned = day.replace('<div class="pn-snooze"', `${noticeOf(`${b.channel}/${b.thread}`, ++notices)}<div class="pn-snooze"`);
      s.push('pinned');
    };
    if ((b.type === 'pin-thread' || b.type === 'pin-thread-in-place') && st === 'done' && !late) noticed();
    if (b.type === 'undo-thread-move' && st === 'done') {
      state.pinned = day;
      s.push('pinned');
    }
    if (state.held) {
      const o = [b.id, 'pending', ''];
      state.outcomes.push(o);
      s.push('outcomes');
      state.held = false;
      state.settleHeld = () => {
        o.splice(1, 2, st, why);
        s.push('outcomes');
      };
      return;
    }
    setTimeout(() => {
      if (late && st === 'done') noticed();
      state.outcomes.push([b.id, st, why]);
      s.push('outcomes');
    }, state.delay[b.type] ?? 0);
  },
  // Jump's rows, as slk's server answers them (TestPickerJumpFixtures):
  // with pinned=1 the pinned threads first.
  other(name, req, res) {
    // Slack's list filter (listfilter.js), by the sidebar's rule.
    if (name.startsWith('list-filter?')) {
      const q = new URLSearchParams(name.slice(12)).get('q').toLowerCase();
      const names = [...fx('list.html').matchAll(/data-id="([^"@]+)"[^>]*>.*?class="nm">([^<]*)</g)].map((m) => [m[1], m[2]]);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ team: 'T1', ids: names.filter(([, n]) => n.toLowerCase().includes(q)).map(([id]) => id) }));
      return true;
    }
    if (!name.startsWith('jump?')) return false;
    const q = new URLSearchParams(name.slice(5));
    res.setHeader('Content-Type', 'application/json');
    res.end(fx(q.get('pinned') !== '1' ? 'jump-slack.json' : q.get('q') ? 'jump-pinned-kiosk.json' : 'jump-pinned.json'));
    return true;
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const posted = (from, type) => s.posts.slice(from).filter((p) => !type || p.type === type);
// A pin as the page sends it: pin-thread pins and opens, pin-thread-in-place
// pins and moves nothing. open says which.
const pinsOf = (from) => s.posts.slice(from).filter((p) => p.type === 'pin-thread' || p.type === 'pin-thread-in-place').map((p) => ({ ...p, open: p.type === 'pin-thread' }));
const where = () => js(`(() => { const a = document.activeElement; return {
  view: frameEl.dataset.view ?? null, room: frameEl.dataset.room ?? null, col: slk.col.id, list: slk.list.active(), pinned: slk.pinnedList.active(), preview: slk.picker.active(),
  sel: document.querySelector('#channel article.msg.sel')?.id.slice(2) || '', row: document.querySelector('#col-chan .vrow.at')?.dataset.key || '',
  cursor: a === document.body ? 'body' : a.tagName + (a.id ? '#' + a.id : ''),
  pv: document.querySelector('#col-side > .pv')?.dataset.key ?? null, stale: !!document.querySelector('#col-side > .pv.stale'),
  draft: document.querySelector('#pinned .pn-draft .pn-dttl')?.textContent ?? null,
  hints: [...document.querySelectorAll('#hints > *')].map((h) => h.textContent.trim()),
}; })()`);
const shown = () => js(`(() => { const v = (sel) => { const e = document.querySelector(sel); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none'; };
  // text: each shown column's first message, its text's width and the column's.
  const text = ['#channel', '#col-side .pv', '#thread'].flatMap((sel) => { const m = [...document.querySelectorAll(sel + ' .msg .body')].find((e) => e.getClientRects().length); return m ? [{ sel, body: m.offsetWidth, col: m.closest('.col, #col-side').clientWidth }] : []; });
  return { pinned: v('#pinned'), list: v('#list'), chan: v('#col-chan'), main: v('#col-main'), side: v('#col-side'), bar: v('.pickbar'), text }; })()`);
const selectMsg = (i) => page.asReader(`select(document.getElementById('c-${tss[i]}'))`);
const reset = async () => {
  for (let i = 0; i < 3; i++) await page.key('Escape');
  await page.asReader("(slk.pinnedList.leave(), slk.list.leave(), slk.pinned.view('slack'), slk.focusColumn(channel), document.activeElement?.blur?.(), true)");
  state.pinned = day;
  s.push('pinned');
  await sleep(250);
};
const shotAll = async (name, widths = [1440, 1100, 760]) => {
  if (look !== 't3') return;
  for (const w of widths) {
    await page.size(w, 900);
    await sleep(200);
    await page.shot(`picker-${name}-${w}.png`);
  }
  await page.size(1440, 900);
  await sleep(150);
};
await until(() => js("!!document.querySelector('#channel article.msg') && !!document.querySelector('#pinned .pn-row')"));
await sleep(200);

if (look !== 't3') {
  // ---------- The slk look draws none of it ----------
  const before = s.posts.length;
  await selectMsg(4);
  await page.key('n');
  await sleep(400);
  const w = await where();
  const sh = await shown();
  check('slk look: n opens no picker and asks for no preview', w.view === 'slack' && !sh.bar && posted(before, 'preview-thread').length === 0, { w, sh, posts: posted(before) });
  const drawn = await js(`({
    pinmark: [...document.querySelectorAll('#channel .pinmark, #channel .pw')].some((e) => e.getClientRects().length),
    slack: [...document.querySelectorAll('.sl-head, .sl-find, .sl-back, .pn-draft')].some((e) => e.getClientRects().length),
    none: [...document.querySelectorAll('#channel .replies[data-none]')].some((e) => e.getClientRects().length),
    ws: !!document.querySelector('#list .ls > .ws')?.getClientRects().length,
  })`);
  check('slk look: no pinned words, no Slack list heading, no draft row', !drawn.pinmark && !drawn.slack && !drawn.none && drawn.ws, drawn);
  await page.asReader("(slk.list.enter(), true)");
  await page.click('#list .lrow[data-view="inbox"]');
  await sleep(400);
  const inbox = await js(`({ pinnedRow: !!document.querySelector('#col-chan .irow[data-pinned]')?.getClientRects().length,
    note: [...document.querySelectorAll('.inote-pinned')].some((e) => e.getClientRects().length),
    count: [...document.querySelectorAll('#list .lrow[data-view="inbox"] .pill')].filter((e) => e.getClientRects().length).map((e) => e.textContent),
    head: [...document.querySelectorAll('#col-chan .head-in .count')].filter((e) => e.getClientRects().length).map((e) => e.textContent) })`);
  check('slk look: the Inbox keeps the pinned thread, with its whole count in the list and the header, and no note', inbox.pinnedRow && !inbox.note && JSON.stringify(inbox.count) === '["4"]' && inbox.head.length === 1 && inbox.head[0].startsWith('4 wait for you'), inbox);
  check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
  done();
}

// ---------- Plain Slack, at load ----------
const loaded = await where();
// The workspace row stays, folded to no height, for the New message
// pencil it holds, which sits at the right of "Slack" (picker.css).
check('the Slack list is headed "Slack" with its filter field, and repeats no workspace name or Jump',
  await js(`(() => { const v = (e) => !!e && e.getClientRects().length > 0; const ws = document.querySelector('#list .ls > .ws'); return v(document.querySelector('.sl-head')) && document.querySelector('.sl-head').textContent === 'Slack' && v(document.querySelector('.sl-find')) && !(v(ws) && ws.getBoundingClientRect().height > 0) && !v(document.querySelector('#list .jump-to')); })()`), loaded);
const words = await js(`[...document.querySelectorAll('#channel .replies')].map((r) => [...r.children].filter((c) => c.getClientRects().length).map((c) => c.textContent.trim()).filter(Boolean).join(' · '))`);
check('the replies line of a pinned thread says its word and "Pinned"', words[4]?.endsWith('Waits for you · Pinned') && words[5]?.endsWith('Working · Pinned') && words[6] === 'No replies yet · Pinned' && !words[2].includes('Pinned'), words);
await selectMsg(4);
await shotAll('slack-replies-pinned');
await page.click('#list .lrow[data-view="inbox"]');
await sleep(400);
await page.key('l');
const inbox = await js(`({ pinnedRow: !!document.querySelector('#col-chan .irow[data-pinned]')?.getClientRects().length,
  note: [...document.querySelectorAll('.inote-pinned')].filter((e) => e.getClientRects().length).map((e) => e.textContent),
  count: [...document.querySelectorAll('#list .lrow[data-view="inbox"] .pill')].filter((e) => e.getClientRects().length).map((e) => e.textContent),
  group: [...document.querySelectorAll('#col-chan .igroup[data-group="waiting"] .ihead .n')].filter((e) => e.getClientRects().length).map((e) => e.textContent) })`);
check('the Inbox leaves the pinned thread out, says so, and counts without it', !inbox.pinnedRow && inbox.note[0] === 'Threads you pinned are in your sidebar, so they are not repeated here.' && JSON.stringify(inbox.count) === '["3"]' && JSON.stringify(inbox.group) === '["3"]', inbox);
// The header says the counts without the pinned thread, once, and at
// 1100 they stay inside the Inbox's column.
await page.size(1100, 900);
await sleep(200);
const ihead = await js(`(() => { const c = document.getElementById('col-chan').getBoundingClientRect(); const cs = [...document.querySelectorAll('#col-chan .head-in .count')].filter((e) => e.getClientRects().length); return { counts: cs.map((e) => e.textContent), inside: cs.every((e) => e.getBoundingClientRect().right <= c.right + 0.5) }; })()`);
await page.size(1440, 900);
await sleep(150);
check('the Inbox header gives one count, without the pinned thread, inside its column at 1100', ihead.counts.length === 1 && ihead.counts[0].startsWith('3 wait for you') && ihead.inside, ihead);
await page.key('j');
await page.key('j');
const walked = await where();
check('j and k in the Inbox skip the pinned row', walked.row && walked.row !== key(4), walked);
await shotAll('slack-inbox-note');
await reset();
await page.asReader('(slk.cover(null), true)');
await sleep(150);

// ---------- n opens the picker ----------
await selectMsg(4);
let from = s.posts.length;
// When the page asks for a preview, on its own clock: how long after the
// reader's last key (slk.actedAt). Read after the fact, so the time this
// check's round trips take is no part of it.
await js("(window.__pvAfter = [], slk.post = ((post) => function (b) { if (b?.type === 'preview-thread') window.__pvAfter.push(Math.round(performance.now() - slk.actedAt())); return post.apply(this, arguments); })(slk.post), 0)");
await page.key('n');
await sleep(60);
let w = await where();
check('n opens the picker with the keyboard on the message it was on', w.view === 'pick' && w.col === 'channel' && w.sel === tss[4] && !w.list && !w.pinned, w);
check('the key line names the picker\'s keys', ['↵ Open', 'f Unpin', 'Esc Cancel'].every((t) => w.hints.join(' | ').includes(t)), w.hints);
await until(async () => (await where()).pv === key(4));
const pvAfter = await js('window.__pvAfter');
check('no preview is asked for before the cursor rests 150 ms', pvAfter.length === 1 && pvAfter[0] >= 150, pvAfter);
w = await where();
check('after 150 ms the preview shows the thread under the cursor, and its draft row its title', w.pv === key(4) && w.draft?.startsWith('Already pinned:') && posted(from, 'preview-thread').length === 1, { w, posts: posted(from, 'preview-thread') });
check('the preview takes no keyboard and no cursor', w.col === 'channel' && !w.preview && w.cursor === 'body', w);
await shotAll('pick-already-pinned');

// From the sidebar, while picking, Esc goes back to the picker, and its
// hint says so.
// escShown is each Esc and each Enter the screen shows outside the key
// line, and the New thread row's key: the bar's two sentences, its
// Cancel button's cap, the cap of the preview's button.
const escShown = () => js(`(() => { const v = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; const bar = document.querySelector('.pickbar');
  return { sentence: v(bar.querySelector('.tx .pb-esc')), cap: v(bar.querySelector('.pb-cancel kbd')), cancel: bar.querySelector('.pb-cancel').innerText.replace(/\\s+/g, ' ').trim(), text: bar.querySelector('.tx').innerText.replace(/\\s+/g, ' ').trim(), n: v(document.querySelector('#pinned .pn-nav[data-nav="new"] kbd')),
    go: document.querySelector('.pv-go')?.innerText.replace(/\\s+/g, ' ').trim() || '', goShows: v(document.querySelector('.pv-go')), goCap: v(document.querySelector('.pv-go kbd')) }; })()`);
const escInPicker = await escShown();
await page.asReader("(slk.pinnedList.enter('nav:slack'), true)");
await sleep(100);
const escPicking = (await where()).hints.find((h) => h.startsWith('Esc')) || '';
const escInSidebar = await escShown();
const waitCounts = await js(`[document.querySelector('#pinned .pn-nav[data-nav="slack"] .pn-count')?.textContent, [...document.querySelectorAll('#list .lrow[data-view="inbox"] .pill')].find((p) => p.getClientRects().length)?.textContent]`);
check('the stand-in counts the rows that wait once: the sidebar\'s Slack row says what the list\'s Inbox row shows (its count without the pinned threads)', !!waitCounts[0] && waitCounts[0] === waitCounts[1], waitCounts);
await page.shot('picker-esc-in-the-sidebar-1440.png');
await page.key('Escape');
await sleep(100);
w = await where();
const escBack = await escShown();
check('Esc means one thing on the screen: with the keyboard in the picker the bar says "Esc pins nothing." and its Cancel shows the Esc cap; in the sidebar, where the key line says "Esc Back to the picker", the bar shows neither and Cancel stays; back in the picker both show again',
  escInPicker.sentence && escInPicker.cap && /Esc pins nothing\.$/.test(escInPicker.text) && !escInSidebar.sentence && !escInSidebar.cap && escInSidebar.cancel === 'Cancel' && escBack.sentence && escBack.cap, { escInPicker, escInSidebar, escBack });
// Enter too: in the sidebar the key line's Enter is the sidebar row's
// ("↵ Open"), so the bar's sentence about Enter and the cap on the
// preview's button, which are the picker's, go until the keyboard is
// back; the button stays, for a click.
const enterIn = (e) => /↵ pins it and opens it\./.test(e.text);
check('Enter means one thing on the screen: with the keyboard in the picker the bar says "↵ pins it and opens it." and the preview\'s button shows its ↵ cap; in the sidebar the bar reads only "Pick the Slack thread to pin." and the button stays without the cap; back in the picker both show again',
  enterIn(escInPicker) && escInPicker.goCap && escInSidebar.text === 'Pick the Slack thread to pin.' && escInSidebar.goShows && escInSidebar.go === 'Open' && !escInSidebar.goCap && enterIn(escBack) && escBack.goCap, { escInPicker, escInSidebar, escBack });
check('while the picker is open the New thread row shows no "n": the key line has dropped it and n opens no picker', !escInPicker.n && !escInSidebar.n, { escInPicker, escInSidebar });
check('in the sidebar while picking, the Esc hint reads "Back to the picker" and Esc goes back to its list', escPicking.replace(/\s+/g, ' ') === 'Esc Back to the picker' && w.view === 'pick' && w.col === 'channel' && !w.pinned, { escPicking, w });

// While the picker is open the New thread row offers nothing it cannot
// do: no "↵ Open" and no "n New thread" on the key line, and a press of
// New thread (Enter on its row, n, a click) puts the keyboard back in
// the picker's list, the picker still open.
const backByNew = async (how) => {
  await page.asReader("(slk.pinnedList.enter('nav:new'), true)");
  await sleep(100);
  const hints = (await where()).hints.map((h) => h.replace(/\s+/g, ' '));
  if (how === 'Enter') await page.shot('picker-new-thread-row-while-picking-1440.png');
  if (how === 'click') await page.click('#pinned .pn-nav[data-nav="new"]');
  else await page.key(how);
  await sleep(150);
  const at = await where();
  return { how, hints, view: at.view, col: at.col, pinned: at.pinned };
};
const byNew = [await backByNew('Enter'), await backByNew('n'), await backByNew('click')];
check('on the New thread row while picking, the key line offers neither "↵ Open" nor "n New thread"', byNew.every((b) => !b.hints.some((h) => /^↵ Open|^n New thread/.test(h)) && b.hints.includes('Esc Back to the picker')), byNew.map((b) => b.hints));
check('... and Enter on it, n, or a click on it puts the keyboard back in the picker\'s list, the picker still open', byNew.every((b) => b.view === 'pick' && b.col === 'channel' && !b.pinned), byNew.map(({ how, view, col, pinned }) => ({ how, view, col, pinned })));

// The preview rests: k k k fast asks once, for where the cursor stops. On a
// busy machine this check's keys can come more than 150 ms apart, and the
// page then rightly asks for a row between: so each ask is held to the rest
// before it on the page's clock, and to a row asked once.
from = s.posts.length;
await js('(window.__pvAfter = [], 0)');
await page.key('k');
await page.key('k');
await page.key('k');
await sleep(400);
await until(async () => (await where()).pv === key(1));
w = await where();
const asked = posted(from, 'preview-thread').map((p) => `${p.channel}/${p.thread}`);
const rested = await js('window.__pvAfter');
check('a run of moves asks only for a row the cursor rested 150 ms on, each once, and last for the row it stops on', asked.at(-1) === key(1) && new Set(asked).size === asked.length && rested.length === asked.length && rested.every((ms) => ms >= 150) && w.pv === key(1), { asked, rested, w });
// A cursor move never has slk open a thread: the preview is the only ask.
check('the moves sent slk nothing but the preview: no thread opens in slk', posted(from).every((p) => p.type === 'preview-thread'), posted(from));

// A preview that comes late, for a row the cursor has left, is not drawn.
state.delay[key(3)] = 900;
await page.key('j');
await page.key('j');
await sleep(300); // key(3) asked, slow
await page.key('j');
await until(async () => (await where()).pv === key(4), 1500); // key(4) asked, fast
w = await where();
check('the preview of the row the cursor is on shows', w.pv === key(4) && w.sel === tss[4], w);
await sleep(1000); // key(3)'s answer has arrived
w = await where();
check('a late preview of a row the cursor left replaces nothing and takes nothing', w.pv === key(4) && !w.stale && w.col === 'channel' && w.sel === tss[4] && w.cursor === 'body', w);
delete state.delay[key(3)];

// The preview loading, and a thread with no replies.
state.loading.add(key(2));
await page.key('k');
await page.key('k');
await until(async () => (await where()).pv === key(2));
check('a preview slk is still reading says so', await js("document.querySelector('#col-side .pv')?.dataset.state === 'loading' && !!document.querySelector('#col-side .pv-loading')"), await where());
await shotAll('pick-loading');
state.loading.delete(key(2));
await selectMsg(2);
await sleep(50);
await selectMsg(3);
await until(async () => (await where()).pv === key(3));
await selectMsg(2);
await until(async () => (await where()).pv === key(2));
check('the preview of a thread not pinned offers "Pin and open"', await js("document.querySelector('#col-side .pv-go')?.textContent.startsWith('Pin and open')"), await where());
await shotAll('pick-channel');
await selectMsg(6);
await until(async () => (await where()).pv === key(6));
await shotAll('pick-no-replies');

// A message that arrives keeps the cursor on its message.
await selectMsg(4);
await until(async () => (await where()).pv === key(4));
from = s.posts.length;
state.channel = fx('channel.html').replace('</div></div>', `<article class="msg" id="c-1796291800.000100"><div class="main"><div class="who"><span class="name">Dario Whitlock</span></div><div class="body"><p>Keys are in the drawer.</p></div></div></article></div></div>`);
s.push('channel');
await sleep(500);
w = await where();
check('a message that arrives leaves the cursor and the preview on the same message', w.sel === tss[4] && w.pv === key(4) && posted(from, 'preview-thread').length === 0, { w, posts: posted(from) });
state.channel = fx('channel.html');
s.push('channel');
await sleep(300);

// ---------- f while slk is slow ----------
// A pin in place moves nothing of slk's, so no key waits for it: what he
// pressed f on carries the page's sign from the press (pending.js), f
// again sends nothing more, and the sign goes with slk's answer.
const signedNow = () => js(`[...document.querySelectorAll('[aria-busy="true"].taken')].filter((e) => e.getClientRects().length).map((e) => e.id || e.className)`);
const slowPin = async (i, previewed) => {
  state.delay['pin-thread-in-place'] = 1500;
  await selectMsg(i);
  if (previewed) await until(async () => (await where()).pv === key(i));
  await sleep(200);
  const n = s.posts.length;
  const r = { before: await signedNow() };
  await page.key('f');
  r.pressed = await signedNow();
  await sleep(300);
  r.at300 = await signedNow();
  await page.key('f');
  await sleep(200);
  r.second = await signedNow();
  r.sent = pinsOf(n).map((p) => p.type);
  await until(async () => (await signedNow()).length === 0, 3000);
  r.answered = await signedNow();
  r.view = (await where()).view;
  delete state.delay['pin-thread-in-place'];
  state.pinned = day;
  s.push('pinned');
  await sleep(250);
  return r;
};
const slowPinHolds = (r, i, view) => r.before.length === 0 && r.pressed.join() === `c-${tss[i]}` && r.at300.join() === `c-${tss[i]}` && r.second.join() === `c-${tss[i]}` && r.sent.join() === 'pin-thread-in-place' && r.answered.length === 0 && r.view === view;
let slow = await slowPin(3, true);
check('f in the picker while slk is slow: the message under the cursor carries the page\'s sign from the press, a second f sends nothing more, and the sign goes when slk answers', slowPinHolds(slow, 3, 'pick'), slow);

// ---------- f, Enter, Undo, Esc ----------
await selectMsg(2);
await until(async () => (await where()).pv === key(2));
from = s.posts.length;
await page.key('f');
await sleep(300);
let pins = pinsOf(from);
w = await where();
check('f pins the thread under the cursor and stays in the picker', pins.length === 1 && pins[0].thread === tss[2] && pins[0].open === false && w.view === 'pick' && w.col === 'channel' && w.sel === tss[2], { pins, w });
await shotAll('pick-pinned-stay');
await selectMsg(4);
from = s.posts.length;
await page.key('f');
await sleep(200);
check('f on a pinned thread unpins it', posted(from, 'unpin-thread').length === 1 && pinsOf(from).length === 0, posted(from));

await selectMsg(2);
await until(async () => (await where()).pv === key(2));
from = s.posts.length;
await page.key('Enter');
await until(async () => (await where()).view === 'thread');
pins = pinsOf(from);
w = await where();
check('Enter pins the thread and opens it: the thread view, the keyboard in the thread', pins.length === 1 && pins[0].open === true && pins[0].thread === tss[2] && w.view === 'thread' && w.col === 'thread', { pins, w });
check('nothing sent names a time or an order, or says open: the two pins are two actions', s.posts.filter((p) => ['pin-thread', 'pin-thread-in-place', 'preview-thread'].includes(p.type)).every((p) => Object.keys(p).every((k) => ['type', 'id', 'team', 'channel', 'thread', 'message', 'place'].includes(k))), s.posts.filter((p) => ['pin-thread', 'pin-thread-in-place', 'preview-thread'].includes(p.type)));
await until(() => js("!!document.querySelector('#pn-toast .pn-undo')?.getClientRects().length"));
from = s.posts.length;
// Each that tracks the Undo (its sender, the page's sign, the picker)
// is counted as it hears where the Undo stands.
await js(`(() => { window.undoHeard = []; const track = slk.track; let n = 0; slk.track = function (id, settle) { const who = n++; return track.call(this, id, (...a) => { undoHeard.push(who + ' ' + a[0]); return settle(...a); }); }; })()`);
await page.click('#pn-toast .pn-undo');
await until(async () => (await where()).view === 'pick');
w = await where();
const undoHeard = await js('undoHeard');
check('each that tracks the Undo of Pin and open hears that it is done once', undoHeard.length >= 2 && new Set(undoHeard).size === undoHeard.length, undoHeard);
check('Undo of Pin and open unpins and puts the picker back on the same row', posted(from, 'undo-thread-move').length === 1 && w.view === 'pick' && w.sel === tss[2] && w.col === 'channel', { w, posts: posted(from) });

from = s.posts.length;
await page.key('Escape');
await sleep(200);
w = await where();
check('Esc pins nothing and goes back to the view the picker opened from', w.view === 'slack' && pinsOf(from).length === 0, w);
check('... and with the picker closed the New thread row shows its "n" again', await js(`document.querySelector('#pinned .pn-nav[data-nav="new"] kbd').getClientRects().length > 0`));

// Pinned and opened, for the shots: the notice's toast shows for 5 s.
await page.key('n');
await selectMsg(3);
await until(async () => (await where()).pv === key(3));
await page.key('Enter');
await until(async () => (await where()).view === 'thread');
await shotAll('pinned-and-opened');
await reset();

// Opened from the thread view, Esc goes back to the thread.
await page.asReader("(slk.pinned.view('thread'), slk.focusColumn(thread), true)");
await sleep(150);
await page.key('n');
await sleep(150);
w = await where();
check('n from the thread view opens the picker on the conversation', w.view === 'pick' && w.col === 'channel', w);
await page.key('Escape');
await sleep(150);
w = await where();
check('Esc goes back to the thread view, with the keyboard in the thread', w.view === 'thread' && w.col === 'thread', w);
await reset();

// A late answer to a pin: the reader stopped waiting for it (Esc, as
// for every request that opens something, page.js) and went on, so the
// frame stays.
await page.key('n');
await selectMsg(3);
state.delay['pin-thread'] = 700;
from = s.posts.length;
await page.key('Enter');
await sleep(150);
await page.key('Escape');
await page.key('k');
await sleep(800);
w = await where();
check('a pin answered after the reader stopped waiting and moved on opens no view and takes no keyboard', w.view === 'pick' && w.col === 'channel' && w.sel === tss[2], w);
delete state.delay['pin-thread'];
await reset();

// A pin slk holds pending, then fails: slk answers a pin once its store
// took the write, and failed when the store refused it (internal/ui,
// doPageAction). While it is pending the keys wait, as for every request
// that opens something; the failure gives them back where they were, and
// the picker says slk's reason.
const unsaved = 'slk could not save that change to a pinned thread: database is locked.';
await page.key('n');
await selectMsg(3);
await until(async () => (await where()).pv === key(3));
state.held = true;
state.answer['pin-thread'] = ['failed', unsaved];
from = s.posts.length;
await page.key('Enter');
await until(async () => !!state.settleHeld && (await js('!!slk.chosen()?.waiting')));
await sleep(150); // the page has heard the pin is pending
await page.key('k');
await sleep(150);
const waiting = { ...(await where()), waits: await js('!!slk.chosen()?.waiting') };
check('a pin slk has not answered yet (pending): a key moves nothing, and the key line says "Opening…"',
  pinsOf(from).length === 1 && waiting.waits && waiting.view === 'pick' && waiting.sel === tss[3] && waiting.hints[0] === 'Opening…', waiting);
const failureSaid = () => js(`(() => { const t = document.querySelector('#keyline-right > .toast'); return !!t && !t.hidden && t.dataset.kind === 'failed' && t.title === ${JSON.stringify(unsaved)}; })()`);
state.settleHeld();
state.settleHeld = null;
await until(failureSaid, 2000);
const failed = { ...(await where()), said: await failureSaid(), waits: await js('!!slk.chosen()?.waiting'), notice: await js("!!document.querySelector('#pn-toast .pn-undo')?.getClientRects().length") };
await page.key('k');
await sleep(150);
w = await where();
check('pending, then failed: the keys come back and the failure is said',
  failed.said && !failed.waits && !failed.notice && failed.view === 'pick' && failed.col === 'channel' && failed.sel === tss[3] && w.view === 'pick' && w.sel === tss[2], { failed, after: w });
delete state.answer['pin-thread'];
await reset();

// ---------- The mouse ----------
await page.key('n');
await selectMsg(2);
await until(async () => (await where()).pv === key(2));
from = s.posts.length;
await page.click('#col-side .pv-go');
await until(async () => (await where()).view === 'thread');
check('the preview\'s main button pins and opens', pinsOf(from)[0]?.open === true, posted(from));
await reset();
const textAt = () => js(`(() => { const r = document.getElementById('c-${tss[3]}').querySelector('.body').getBoundingClientRect(); return [r.left + 20, r.top + 8]; })()`);
const pinShown = () => js(`!!document.getElementById('c-${tss[3]}').querySelector('.acts button[data-action="pin-here"]')?.getClientRects().length`);
// The picker draws no action bar on a message (the mock): Enter and f
// pin, and the preview's button pins and opens.
await page.key('n');
await sleep(100);
let at = await textAt();
await page.mouse(at[0], at[1], false);
await sleep(150);
check('in the picker the message under the pointer shows no action bar', !(await js(`!!document.getElementById('c-${tss[3]}').querySelector(':scope > .acts')?.getClientRects().length`)), await where());
// Plain Slack keeps the bar, with Pin.
await reset();
at = await textAt();
await page.mouse(at[0], at[1], false);
await sleep(150);
check('in plain Slack the message under the pointer has a Pin button', await pinShown(), await where());
from = s.posts.length;
await page.click(`[id="c-${tss[3]}"] .acts button[data-action="pin-here"]`);
await sleep(300);
check('its Pin button pins and stays', pinsOf(from)[0]?.open === false && (await where()).view === 'slack', posted(from));
await page.key('n');
await sleep(100);
from = s.posts.length;
// Where the message's text is now, once the preview beside it has come
// and the column has its width: the pin's notice may have moved it.
await until(async () => (await where()).pv === key(3));
await sleep(150);
at = await textAt();
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 1 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 2 });
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 2 });
await until(async () => (await where()).view === 'thread');
check('a double click pins and opens', pinsOf(from).some((p) => p.open === true && p.thread === tss[3]), posted(from));
await reset();
// A double click pins what it was on, never the cursor's thread: with
// the cursor on another message (A), a double click on B's text, its
// second click 80 ms after the first and 650 ms after it (past the
// page's multi-click window), pins B or nothing.
for (const gap of [80, 650]) {
  await page.key('n');
  await sleep(100);
  await selectMsg(2);
  await until(async () => (await where()).pv === key(2));
  await sleep(150);
  from = s.posts.length;
  at = await textAt();
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 1 });
  await sleep(gap);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: 2 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: 2 });
  await sleep(400);
  const pins = pinsOf(from);
  check(`a double click on B with the cursor on A, ${gap} ms between its clicks: it pins B or nothing, never A`, pins.every((p) => p.thread === tss[3]), { pins, where: await where() });
  await reset();
}

// ---------- The Inbox and the filter, in the picker ----------
await page.key('n');
await sleep(100);
await page.key('h');
await sleep(100);
w = await where();
check('h from the middle list goes to Slack\'s list', w.list && w.view === 'pick', w);
await page.asReader("(slk.list.at(document.querySelector('#list .lrow[data-view=\"inbox\"]')), true)");
await page.key('Enter');
await sleep(400);
await page.key('l');
await sleep(100);
await page.key('j');
await until(async () => !!(await where()).pv);
w = await where();
check('the picker on the Inbox: the keyboard on a row, its preview beside it', w.row && w.row !== key(4) && w.col === 'channel' && !w.list, w);
// The row in the channel not joined.
await page.asReader("(slk.rows.lists.find((l) => l.name === 'view inbox').set([...document.querySelectorAll('#col-chan .irow')].find((r) => r.dataset.channel === 'C7')), true)");
await until(async () => (await where()).pv?.startsWith('C7/'));
check('a thread in a channel not joined says so, and offers no pin', await js("document.querySelector('#col-side .pv-why')?.textContent.startsWith('Join #rentals-archive first.') && !document.querySelector('#col-side .pv-go')"), await where());
await shotAll('pick-not-joined');
await page.key('k');
await until(async () => (await where()).pv === '');
await page.key('j');
await sleep(400);
await shotAll('pick-inbox');
from = s.posts.length;
w = await where();
await page.key('Enter');
await sleep(300);
const inboxPin = pinsOf(from)[0];
check('Enter on an Inbox row pins its thread', !!inboxPin && `${inboxPin.channel}/${inboxPin.thread}` === w.row && inboxPin.open === true, { inboxPin, w });
await reset();
await page.asReader('(slk.cover(null), true)');
await sleep(150);

await page.key('n');
await page.key('h');
await sleep(100);
await page.key('/');
await sleep(100);
await page.type('ops');
await sleep(400);
w = await where();
check('/ in Slack\'s list opens its filter at the top, with the cursor in it', w.cursor === 'INPUT' && await js("document.activeElement.closest('.lfilter') && document.activeElement.getBoundingClientRect().top < 120"), w);
await shotAll('pick-filter');
await page.key('Escape');
await reset();

// ---------- Columns at each width ----------
const cols = {};
await page.key('n');
await selectMsg(4);
await until(async () => (await where()).pv === key(4));
for (const width of [1440, 1100, 760]) {
  await page.size(width, 900);
  await sleep(200);
  cols[`pick mid ${width}`] = await shown();
}
// At 760 the bar's words wrap. With the keyboard in the sidebar its
// sentences about Enter and Esc and its Esc cap are unseen, and they keep
// their room: the bar keeps its height, and the conversation under it.
const barAt = async () => ({ ...(await escShown()), ...(await js(`({ bar: Math.round(document.querySelector('.pickbar').getBoundingClientRect().height), stream: chanStream.clientHeight })`)) });
const barInPicker = await barAt();
await page.asReader("(slk.pinnedList.enter('nav:slack'), true)");
await sleep(200);
const barInSidebar = await barAt();
await page.key('Escape');
await sleep(200);
const barBack = await barAt();
check('760: the bar keeps its height with the keyboard in the sidebar, where its sentences about Enter and Esc and its Esc cap are unseen, and the conversation under it keeps its height; back in the picker they show again',
  barInPicker.sentence && barInPicker.cap && !barInSidebar.sentence && !barInSidebar.cap && barInSidebar.text === 'Pick the Slack thread to pin.' && barInSidebar.bar === barInPicker.bar && barInSidebar.stream === barInPicker.stream && barInPicker.stream > 0
  && barBack.sentence && barBack.cap && barBack.bar === barInPicker.bar && (await where()).col === 'channel', { barInPicker, barInSidebar, barBack });
// The middle list leaves the page its plain keys, and the preview takes
// all but a few (h, l, ?, Tab, n): the list of actions shows a row of
// Everywhere its key only where pressing the key runs the row.
const everyKeys = () => js("Object.fromEntries(slk.runnable().at(-1).rows.map((r) => [r.label, r.keys.join()]))");
const keysMid = await everyKeys();
await page.key('l');
await sleep(100);
const keysPreview = await everyKeys();
from = s.posts.length;
await page.key('a');
await sleep(200);
check('with the keyboard in the preview a pressed there does nothing, and the list of actions shows no a on Go to next unread conversation, which has it in the middle list; a key with Ctrl stays',
  (await where()).preview && posted(from, 'walk-unread').length === 0 && keysMid['Go to next unread conversation'] === 'a' && keysPreview['Go to next unread conversation'] === '' && keysPreview['Jump to a conversation…'] === 'Ctrl+P',
  { preview: (await where()).preview, posts: posted(from).map((p) => p.type), mid: keysMid['Go to next unread conversation'], keysPreview });
for (const width of [1100, 760]) {
  await page.size(width, 900);
  await sleep(200);
  cols[`pick preview ${width}`] = await shown();
}
await shotAll('pick-preview-keys', [760]);
await page.key('h');
await page.key('h');
await sleep(100);
for (const width of [1100, 760]) {
  await page.size(width, 900);
  await sleep(200);
  cols[`pick list ${width}`] = await shown();
}
await shotAll('pick-list-keys', [760]);
await page.size(1440, 900);
await reset();
const one = (c, want) => Object.entries(want).every(([k, v]) => c[k] === v);
check('1440: the picker shows Slack\'s list, the middle and the preview', one(cols['pick mid 1440'], { pinned: true, list: true, chan: true, side: true, main: false, bar: true }), cols['pick mid 1440']);
check('1100: the middle and the preview while the keyboard is in the middle', one(cols['pick mid 1100'], { pinned: true, list: false, chan: true, side: true }), cols['pick mid 1100']);
check('1100: Slack\'s list and the middle while the keyboard is in the list', one(cols['pick list 1100'], { pinned: true, list: true, chan: true, side: false }), cols['pick list 1100']);
check('760: the sidebar and the middle alone', one(cols['pick mid 760'], { pinned: true, list: false, chan: true, side: false }), cols['pick mid 760']);
check('760: the sidebar and the preview alone, with the keyboard in it', one(cols['pick preview 760'], { pinned: true, list: false, chan: false, side: true }), cols['pick preview 760']);
check('760: the sidebar and Slack\'s list alone', one(cols['pick list 760'], { pinned: true, list: true, chan: false, side: false }), cols['pick list 760']);

// Plain Slack with a thread open.
await selectMsg(4);
await page.asReader("(slk.pinned.view('slack'), slk.focusColumn(thread), true)");
await sleep(150);
const slackCols = {};
for (const width of [1440, 1100, 760]) {
  await page.size(width, 900);
  await sleep(200);
  slackCols[width] = await shown();
}
await page.size(1440, 900);
check('1440: plain Slack shows its list, the conversation and the thread', one(slackCols[1440], { pinned: true, list: true, chan: true, main: true, bar: false }), slackCols[1440]);
check('1100: the conversation and the thread', one(slackCols[1100], { pinned: true, list: false, chan: true, main: true }), slackCols[1100]);
check('760: the sidebar and the thread alone', one(slackCols[760], { pinned: true, list: false, chan: false, main: true }), slackCols[760]);
// The 696 px measure: no column's text is wider, and a column with the
// room for it gives its text all 696 px.
const measured = [...Object.entries(cols), ...Object.entries(slackCols)].flatMap(([at, c]) => c.text.map((t) => ({ at, ...t })));
check('every column keeps the 696 px measure', measured.length >= 8 && measured.every((t) => t.body <= 696 && (t.col < 760 || t.body === 696)), measured);
await shotAll('slack-thread-open');
await reset();

// ---------- Plain Slack's keys ----------
slow = await slowPin(3, false);
check('f in plain Slack\'s conversation while slk is slow: the selected message carries the page\'s sign from the press, a second f sends nothing more, and the sign goes when slk answers', slowPinHolds(slow, 3, 'slack'), slow);
// slk refuses the pin and says why under the message. Those words are
// about that press: the next f takes them away as it is pressed.
state.answer['pin-thread-in-place'] = ['refused', 'slk could not store the pin. Try again in a moment.'];
await selectMsg(3);
await sleep(200);
const noteUnder = () => js(`document.getElementById('c-${tss[3]}').querySelector(':scope > .main > .note')?.textContent || ''`);
await page.key('f');
await until(async () => (await noteUnder()) !== '');
const again = { refused: await noteUnder() };
delete state.answer['pin-thread-in-place'];
state.delay['pin-thread-in-place'] = 1500;
await page.key('f');
again.pressed = await noteUnder();
await until(async () => (await signedNow()).length === 0, 3000);
again.answered = await noteUnder();
delete state.delay['pin-thread-in-place'];
state.pinned = day;
s.push('pinned');
await sleep(250);
check('a pin slk refuses says why under the message, and the next f takes those words away as it is pressed: they do not stay through its wait and its answer', again.refused.includes('could not store the pin') && again.pressed === '' && again.answered === '', again);
// A click on the message's own Pin button: the button he clicked
// carries the sign, where a key's press, which lands on no control,
// signs the message. A second click sends nothing more and leaves the
// sign on the button (the click draws the message's bar again,
// select.js), and a refusal is still said under the message.
const signedWhat = () => js(`[...document.querySelectorAll('[aria-busy="true"].taken')].filter((e) => e.getClientRects().length).map((e) => e.dataset.action || e.id || e.className)`);
const ownPin = `[id="c-${tss[3]}"] .acts button[data-action="pin-here"]`;
const answeredFrom = (n) => until(async () => pinsOf(n).length > 0 && pinsOf(n).every((p) => state.outcomes.some(([id]) => id === p.id)), 3000);
state.delay['pin-thread-in-place'] = 1500;
await selectMsg(3);
at = await textAt();
await page.mouse(at[0], at[1], false);
await sleep(150);
from = s.posts.length;
await page.click(ownPin);
const clicked = { pressed: await signedWhat() };
await sleep(300);
clicked.at300 = await signedWhat();
await page.click(ownPin);
await sleep(200);
clicked.second = await signedWhat();
clicked.sent = pinsOf(from).map((p) => p.type);
await answeredFrom(from);
await sleep(150);
clicked.answered = await signedWhat();
delete state.delay['pin-thread-in-place'];
state.pinned = day;
s.push('pinned');
await sleep(250);
state.answer['pin-thread-in-place'] = ['refused', 'slk could not store the pin. Try again in a moment.'];
at = await textAt();
await page.mouse(at[0], at[1], false);
await sleep(150);
from = s.posts.length;
await page.click(ownPin);
await until(async () => (await noteUnder()) !== '');
clicked.refused = await noteUnder();
delete state.answer['pin-thread-in-place'];
check('a click on a message\'s own Pin button while slk is slow: the button he clicked carries the page\'s sign, not the message, a second click sends nothing more and the button keeps the sign, the sign goes when slk answers, and a refusal is said under the message',
  [clicked.pressed, clicked.at300, clicked.second].every((x) => x.join() === 'pin-here') && clicked.sent.join() === 'pin-thread-in-place' && clicked.answered.length === 0 && clicked.refused.includes('could not store the pin'), clicked);
await selectMsg(2);
from = s.posts.length;
await page.key('f');
await sleep(200);
check('f in plain Slack\'s conversation pins and stays', pinsOf(from)[0]?.open === false && (await where()).view === 'slack', posted(from));
await page.key('Escape');
await sleep(100);
w = await where();
check('Esc in plain Slack\'s conversation moves the keyboard to the sidebar\'s Slack row', w.pinned && (await js("slk.rows.lists.find((l) => l.name === 'pinned').key()")) === 'nav:slack', w);
await reset();

// ---------- Jump's two groups ----------
const J = () => js(`({ open: !document.querySelector('.jump-panel[aria-label="Jump to a conversation"]').closest('.jump-shade').hidden, place: document.querySelector('.jump-panel[aria-label="Jump to a conversation"] input').placeholder,
  labs: [...document.querySelectorAll('.jump-rows .lab')].map((l) => l.textContent), ids: [...document.querySelectorAll('.jump-row')].map((r) => r.dataset.id),
  words: [...document.querySelectorAll('.jump-row .pin-st .st')].map((w) => w.textContent) })`);
if (look === 't3') {
  await page.key('p', { ctrl: true });
  await until(async () => (await J()).ids.length > 4);
  let jw = await J();
  const pins = (ids) => ids.filter((id) => id.includes('/'));
  check('Jump beside the pinned sidebar: "Pinned threads" first, four of them each with its row\'s word, then "Slack"', jw.place === 'Jump to a pinned thread, a channel or a person' && JSON.stringify(jw.labs) === '["Pinned threads","Slack"]'
    && JSON.stringify(pins(jw.ids)) === JSON.stringify(jw.ids.slice(0, 4)) && pins(jw.ids).length === 4 && jw.words.length === 4 && jw.words.every(Boolean), jw);
  await shotAll('jump-two-groups');
  // A picture is taken at twice the scale, and Chrome then sends a
  // mouseover at half the pointer's place and a later one back at its
  // place, which Jump takes for the pointer moving onto a row. One that
  // comes between the typing and its answer makes that row his, the
  // answer moves the keyboard to its first row, and the page rightly
  // holds the Enter. The pointer rests where neither place is in Jump.
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1300, y: 40 });
  await page.type('kiosk');
  await until(async () => (await J()).ids.length < 6);
  jw = await J();
  check('typed, the pinned threads whose titles match, then Slack\'s', JSON.stringify(jw.labs) === '["Pinned threads","Slack"]' && pins(jw.ids).length === 3 && jw.ids.at(-1) === 'C1', jw);
  from = s.posts.length;
  await page.key('Enter');
  await until(() => js("frameEl.dataset.view === 'thread'"));
  const opened = posted(from, 'open-pinned-thread')[0];
  w = await where();
  check('Enter on a pinned thread opens it as its sidebar row does: Jump closes, the thread view shows, the keyboard is in the thread', !(await J()).open && `${opened?.channel}/${opened?.thread}` === jw.ids[0] && w.view === 'thread' && w.col === 'thread', { opened, w });
  await reset();
  // In the picker, Jump goes to a place in Slack: channels and people.
  await page.key('n');
  await sleep(100);
  await page.key('p', { ctrl: true });
  await until(async () => (await J()).ids.length > 4);
  jw = await J();
  check('Jump in the picker lists Slack\'s channels and people only', jw.place === 'Jump to a channel or a person' && pins(jw.ids).length === 0 && !jw.labs.includes('Pinned threads'), jw);
  await shotAll('pick-jump');
  await page.key('Escape');
  await reset();
}

// ---------- Ease of pinning: every key, each named on the key line ----------
// Three ways to pin a thread, from plain Slack with the keyboard on a
// message of the conversation, by real keys only: each key is checked
// on the key line before it is pressed (a letter typed into the filter
// needs none), and the keys are counted. (From the sidebar the keys are
// the same, but the sidebar's key line, P1.4's, does not name n; its
// New thread row shows the key.)
if (look === 't3') {
  const counts = {};
  const sel = () => js("document.querySelector('#channel article.msg.sel .replies:not([data-pinned]):not([data-none])') ? document.querySelector('#channel article.msg.sel').id.slice(2) : ''");
  async function press(name, k, hint, opts) {
    const line = (await where()).hints;
    (counts[name] ||= { keys: [], unnamed: [] }).keys.push(k);
    if (hint && !line.includes(hint)) counts[name].unnamed.push({ k, hint, line });
    await page.key(k, opts);
    await sleep(160);
  }
  const unpinnedFrom = async (name, k) => {
    for (let i = 0; i < 8 && !(await sel()); i++) await press(name, k, 'jk Move');
  };
  const pinned = (since) => pinsOf(since).filter((p) => p.open === true);

  // A thread in the conversation he is in.
  await reset();
  await selectMsg(4);
  from = s.posts.length;
  await press('here', 'n', 'n New thread');
  await unpinnedFrom('here', 'k');
  const hereTs = await sel();
  await press('here', 'Enter', '↵ Pin and open');
  await sleep(300);
  check(`keys to pin a thread in this conversation: ${counts.here.keys.join(' ')} (${counts.here.keys.length}), each named on the key line`, !counts.here.unnamed.length && pinned(from)[0]?.thread === hereTs && !!hereTs, { counts: counts.here, posts: posted(from) });

  // A thread in another channel, through Slack's list filter.
  await reset();
  await selectMsg(4);
  from = s.posts.length;
  await press('filter', 'n', 'n New thread');
  await press('filter', 'h', 'hl Columns');
  await press('filter', '/', '/ Filter');
  for (const c of 'fiel') await press('filter', c);
  await sleep(300);
  await press('filter', 'Enter', '↵ Open');
  await sleep(300);
  const went = posted(from, 'open-conversation')[0];
  await press('filter', 'l', 'l Columns');
  await unpinnedFrom('filter', 'k');
  const filterTs = await sel();
  await press('filter', 'Enter', '↵ Pin and open');
  await sleep(300);
  check(`keys to pin a thread in another channel through the filter: ${counts.filter.keys.join(' ')} (${counts.filter.keys.length}), each named on the key line (the stub's other channel draws the same messages)`,
    !counts.filter.unnamed.length && went?.channel === 'C5' && pinned(from)[0]?.thread === filterTs && !!filterTs, { counts: counts.filter, went, posts: posted(from) });

  // A thread from the Inbox.
  await reset();
  await selectMsg(4);
  from = s.posts.length;
  await press('inbox', 'n', 'n New thread');
  await press('inbox', 'h', 'hl Columns');
  for (let i = 0; i < 8 && (await js("document.querySelector('#list .kb')?.dataset.id")) !== '@inbox'; i++) await press('inbox', 'k', 'jk Move');
  await press('inbox', 'Enter', '↵ Open');
  await sleep(300);
  await press('inbox', 'l', 'l Columns');
  for (let i = 0; i < 4 && !(await where()).row; i++) await press('inbox', 'j', 'jk Move');
  const row = (await where()).row;
  await press('inbox', 'Enter', '↵ Pin and open');
  await sleep(300);
  const p = pinned(from)[0];
  check(`keys to pin a thread from the Inbox: ${counts.inbox.keys.join(' ')} (${counts.inbox.keys.length}), each named on the key line`, !counts.inbox.unnamed.length && !!row && `${p?.channel}/${p?.thread}` === row, { counts: counts.inbox, row, p });
  console.log('KEYS ' + JSON.stringify(Object.fromEntries(Object.entries(counts).map(([n, c]) => [n, c.keys.join(' ')]))));
  await reset();
  await page.asReader('(slk.cover(null), true)');
  await sleep(150);
}

// ---------- A box keeps the cursor ----------
await page.click('#col-chan textarea');
await page.type('see you');
await sleep(100);
state.pinned = day.replace('<div class="pn-snooze"', `${noticeOf(key(2), ++notices)}<div class="pn-snooze"`);
s.push('pinned', 'thread-preview', 'channel');
await sleep(400);
w = await where();
check('what slk sends leaves the cursor in the box he types in', w.cursor.startsWith('TEXTAREA') && await js("document.activeElement.value === 'see you'"), w);
await page.key('Escape');
await reset();

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();
// page-test: areas=sidebar,keyline

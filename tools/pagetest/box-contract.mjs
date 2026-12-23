// One contract for every message box of the page: the rows below are the
// rules a box he writes a message in must keep, each written once as a
// function of a box's row in boxes/table.mjs and run over every box there
// (the thread's reply box, the channel's box, the edit box, the Claude
// Code panel's box). A box the page gains gets every row by being added
// to the table, which static.mjs holds complete; a rule a box must keep
// is added here once and holds for all of them.
//
// The rows:
//   rests        empty, with the cursor in it, it is as many lines high as
//                its row of the table says (rests): its resting height
//   grows        it grows a line for each line typed, and as text wraps
//   shrinks      it is at its resting height once its text is deleted
//   after-send   it is at its resting height after a send (or closed)
//   placeholder  a placeholder too long for one line never makes it tall
//   refits       when its width changes it fits its text again
//   survives     its text, caret and cursor are kept as its height changes
//   fills        text the page puts in it stands as high as when typed
//   keeps ...    it keeps what he typed when its part is hidden and shown
//                again, when slk draws its part again, when slk shows
//                another thread and then this one (each has its own
//                text), and across a reload
//   send-state   once a send emptied it, its controls are at once as
//                they were before he typed
//   corner       its send control keeps its corner at every height
//   text-above   text scrolled out of view above it fades at the box's
//                top, and nothing fades with the text at its top
//   controls     every control in it is one the table names
//   press ...    a press on each control leaves the caret in the box
//   whole WxH    in that window the box and its hints are whole or gone
//   stream ...   every stream stays at its newest message while lines are
//                typed into the box a frame per key, while they are
//                deleted, and when the page fills the box; the message
//                then sent shows whole above the box
//
// A row that main breaks today is in known, with the fault and the branch
// that fixes it: it passes while the breach is there and fails once the
// row holds, so a fixed breach cannot stay listed (as sendWalkKnown does,
// internal/ui/sendwalk_fork_test.go).
//
// Each box has a scene: how the stub and the reader bring it up with the
// cursor in it, and what slk answers a send with. Run on lib.mjs's stub
// and headless Chrome, one Chrome for every box; every person and message
// is invented.
//
//   node tools/pagetest/box-contract.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, esc, fixture, deadlineIn } from './lib.mjs';
import { messageBoxes, otherTextBoxes } from './boxes/table.mjs';

// known is every breach of a row that the page has today: the box, the
// row, the fault as he sees it, and the branch that fixes it ('' while
// none does).
const known = [
  { box: 'edit', row: 'text-above', branch: '', fault: 'text scrolled out of view above the edit box shows no fade: its textarea draws its own border and background, which the fade would take with the text' },
  { box: 'session', row: 'keeps hidden', branch: 'session-box-keeps-text', fault: 'what he typed is thrown away when the panel is hidden and shown again' },
  { box: 'session', row: 'keeps switch', branch: 'session-box-keeps-text', fault: 'what he typed is thrown away when slk shows another thread' },
  { box: 'session', row: 'keeps reload', branch: 'session-box-keeps-text', fault: 'what he typed is gone after a reload' },
  { box: 'session', row: 'fills', branch: 'session-box-keeps-text', fault: 'what he typed is gone after a reload, so no text comes back to stand at its height' },
  { box: 'session', row: 'stream filled', branch: 'session-box-keeps-text', fault: 'what he typed is gone after a reload, so no text comes back for the streams to be measured under' },
  { box: 'session', row: 'send-state', branch: 'session-box-keeps-text', fault: 'after a send the button keeps the word it had with text in the box until slk next draws the panel' },
];

const q = JSON.stringify;
const SIZES = [[960, 520], [760, 900]];
const BASE = [1440, 900];
const WRAP = 'The totals on the receipts screen are from last week, and the week before shows twice. '.repeat(5).trim();
const TALL = `${WRAP} `.repeat(9).trim();
const KEPT = 'Half a thought about the totals';
const OTHER_TEXT = 'A note for the other one';
const LONG_PLACEHOLDER = 'Write to everyone who is on call this week about what the kiosk at Dockside showed this morning, what the one at Harbor Loop showed the day before, which of the two was right, and who looks at the receipts screen before the next rental opens';

// ---------- the stubs: one slk for each kind of scene ----------

// draftSide is slk's side of a box's text (threadpage_draft_fork.go, as
// composer.mjs plays it): a slot per thread or conversation, and where
// each page's writes into it stand.
function draftSide() {
  const d = { slots: {}, acks: {} };
  d.take = (b) => {
    const key = `${b.channel}/${b.thread}`;
    const a = ((d.acks[key] ||= {})[b.page] ||= { taken: 0, applied: 0 });
    if (b.seq <= a.taken) return;
    a.taken = b.seq;
    if (b.after && b.after !== a.applied) return;
    const now = d.slots[key] ?? '';
    d.slots[key] = now === b.base || now === b.text ? b.text : `${now}\n${b.text}`;
    a.applied = b.seq;
  };
  d.attrs = (key) => `data-draft="${esc(d.slots[key] ?? '')}" data-hold="" data-acks="${esc(Object.entries(d.acks[key] || {}).map(([p, a]) => `${p}:${a.taken}:${a.applied}`).join(' '))}" data-blocked=""`;
  d.reset = () => {
    d.slots = {};
    d.acks = {};
  };
  return d;
}
const msgHTML = (prefix, self) => ([ts, uid, who, t, body]) => `<article class="msg${uid === self ? ' own' : ''}" id="${prefix}${esc(ts)}"><time class="time" title="Today at ${t} AM">${t}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
const outcomesHTML = (list) => '<div>' + list.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>';
const placeholderAttr = (text) => (text ? ` data-placeholder="${esc(text)}"` : '');
// earlier is n messages from before the stream's last ones: with them a
// stream holds more than its view shows (a scene's long).
const earlier = (n) => Array.from({ length: n }, (_, i) => [`0.${String(i + 1).padStart(2, '0')}`, 'U3', 'Owen Pike', `9:${String(10 + i).padStart(2, '0')}`, `<p>An earlier look at the totals, number ${i + 1}.</p>`]);
// sending is the message he just sent as slk draws it until Slack has it,
// '' with no text.
const sending = (prefix, who, text) => (text ? `<article class="msg pending own" id="${prefix}local:9"><span class="time sending">Sending</span><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body"><p>${text.split('\n').map(esc).join('<br>')}</p></div></div></article>` : '');
// answering answers every action 202, a draft write once slk's box took
// it, with the box part after it.
const answering = (side, boxPart, slk) => (b, res) => {
  if (b.type !== 'draft') {
    res.statusCode = 202;
    return res.end();
  }
  setTimeout(() => {
    side.take(b);
    res.statusCode = 202;
    res.end();
    slk().push(boxPart);
  }, 0);
};

// The thread: the reply box, and a message of his own to edit. ts is the
// thread slk shows, open whether it shows one, more how many messages came
// in since.
const th = { placeholder: '', outcomes: [], edit: ['', '', ''], draft: draftSide(), ts: '1.0', open: true, more: 0, above: 0, landed: '' };
const thKey = () => `C1/${th.ts}`;
const thMsgs = () => [
  ['1.0', 'U1', 'Nadia Brook', '9:41', "<p>The receipts screen still shows last week's totals. Can someone look?</p>"],
  ...earlier(th.above),
  ['2.0', 'U3', 'Owen Pike', '9:58', '<p>I can take it after the standup.</p>'],
  ['3.0', 'U2', 'Rafa Linde', '10:12', '<p>I turned the flag on for the test group.</p>'],
  ...Array.from({ length: th.more }, (_, i) => [`${4 + i}.0`, 'U3', 'Owen Pike', `10:${20 + i}`, `<p>One more look at the totals, number ${i + 1}.</p>`]),
];
const NO_THREAD = '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
const NO_HEAD = '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>';
const thParts = {
  head: () => (th.open ? '<div class="head-in" data-title="Thread in #field-ops"><span class="where">#field-ops</span><span class="chan">Thread from Nadia Brook</span><span class="count">2 replies</span></div>' : NO_HEAD),
  thread: () => (th.open ? `<div class="msgs" data-team="T1" data-thread="${thKey()}"><div class="day" id="d-1.0">Today</div>` + thMsgs().map(msgHTML('m-', 'U2')).join('') + sending('m-', 'Rafa Linde', th.landed) + '</div>' : NO_THREAD),
  box: () => (th.open ? `<div data-team="T1" data-thread="${thKey()}" ${th.draft.attrs(thKey())} data-also="Also send to #field-ops"${placeholderAttr(th.placeholder)}></div>` : '<div data-thread=""></div>'),
  edit: () => `<div data-id="${esc(th.edit[0])}" data-message="${esc(th.edit[1])}">${esc(th.edit[2])}</div>`,
  outcomes: () => outcomesHTML(th.outcomes),
};
const threadSlk = await stub({
  answersMovers: true, // each begin-edit and save, with the edit part it changes
  part: (n) => thParts[n]?.(),
  parts: Object.keys(thParts),
  action: answering(th.draft, 'box', () => threadSlk),
});

// The channel, with no thread open: its message box. conv is the
// conversation slk shows, open whether its box shows, more how many
// messages came in since.
const ch = { placeholder: 'Message #field-ops', outcomes: [], draft: draftSide(), conv: 'C1', open: true, more: 0, above: 0, landed: '' };
const chKey = () => `${ch.conv}/`;
const chMsgs = () => [
  ['10.0', 'U1', 'Ines Okafor', '9:41', '<p>Kiosks at Dockside lose queued rentals when they are offline for more than ten minutes.</p>'],
  ...earlier(ch.above),
  ['11.0', 'U2', 'Rowan Ashby', '10:06', '<p>Please try a card payment and a pass scan before Friday.</p>'],
  ...Array.from({ length: ch.more }, (_, i) => [`${12 + i}.0`, 'U2', 'Rowan Ashby', `10:${20 + i}`, `<p>One more field report, number ${i + 1}.</p>`]),
];
const chParts = {
  head: () => NO_HEAD,
  thread: () => NO_THREAD,
  box: () => '<div data-thread=""></div>',
  'channel-head': () => '<div class="head-in" data-title="#field-ops"><span class="chan"><span class="hash">#</span>field-ops</span><span class="topic">Field reports for the rental kiosks</span></div>',
  channel: () => `<div class="msgs" data-team="T1" data-thread="${chKey()}"><div class="day" id="cd-10.0">Today</div>` + chMsgs().map(msgHTML('c-', 'U9')).join('') + sending('c-', 'Rafa Linde', ch.landed) + '</div>',
  'channel-box': () => (ch.open ? `<div data-team="T1" data-thread="${chKey()}" ${ch.draft.attrs(chKey())}${placeholderAttr(ch.placeholder)}></div>` : '<div data-thread=""></div>'),
  outcomes: () => outcomesHTML(ch.outcomes),
};
const channelSlk = await stub({
  part: (n) => chParts[n]?.(),
  parts: Object.keys(chParts),
  action: answering(ch.draft, 'channel-box', () => channelSlk),
});

// The Claude Code panel beside a pinned thread: the parts are
// fixture/session (internal/ui's TestSessionPageFixtures), as
// session-composer.mjs serves them.
const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
// name is the fixture's state; other, that slk shows another pinned
// thread with a session of its own: the same parts under another
// thread's time stamp.
const se = { name: 'following', placeholder: '', other: false, above: 0 };
const OTHER = OPEN.replace(/[^/]*$/, '1796835999.000100');
const seKey = () => (se.other ? OTHER : OPEN);
const there = (html) => (se.other ? html.replaceAll(OPEN.split('/')[1], OTHER.split('/')[1]) : html);
const fx = (n) => there(read('session', se.name, `${n}.html`));
const seParts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => there(quiet('head')),
  thread: () => there(quiet('thread')).replace('</article>', () => '</article>' + earlier(se.above).map(msgHTML('m-', '')).join('')),
  box: () => there(quiet('box')),
  pinned: () => fx('pinned'),
  'thread-state': () => fx('thread-state'),
  session: () => (se.placeholder ? fx('session').replace(/data-placeholder="[^"]*"/, `data-placeholder="${esc(se.placeholder)}"`) : fx('session')),
  outcomes: () => '<div></div>',
};
const sessionSlk = await stub({
  part: (n) => seParts[n]?.(),
  parts: Object.keys(seParts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

// A box of the table with no scene below cannot be held to a row: said
// before Chrome starts.
const sceneNames = ['reply', 'channel', 'edit', 'session'];
const unstaged = messageBoxes.filter((b) => !sceneNames.includes(b.name)).map((b) => b.name);
check('every message box of the table (boxes/table.mjs) has a scene here that brings it up: add one to scenes for a box this names', !unstaged.length, unstaged);
const unknown = known.filter((k) => !messageBoxes.some((b) => b.name === k.box));
check('every known breach names a box of the table', !unknown.length, unknown);

// ---------- headless Chrome ----------
deadlineIn(900_000);
const page = await browser({ width: BASE[0], height: BASE[1] });
const { js } = page;
// Attach a file opens no dialog here.
await page.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; ; await sleep(40)) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
  }
};
const settle = () => sleep(120);
// resize sets the window's size, when it is another.
let sized = BASE.join('x');
async function resize(w, h) {
  if (sized === `${w}x${h}`) return;
  sized = `${w}x${h}`;
  await page.size(w, h);
}
const loaded = (field) => until(() => js(`typeof slk !== 'undefined' && !!slk.chosen?.() && !!document.querySelector(${q(field)})?.getClientRects().length`).catch(() => false), 6000);
const posted = (slk, from, type) => until(() => slk.posts.slice(from).find((p) => p.type === type));

// ---------- the scenes ----------
// A scene brings its box up and plays slk's side of what a row does:
//   open(state)  loads the page and puts the cursor in the box (in the
//                state of slk a control names, for the session's)
//   sent(from)   plays what slk answers the send posted since from with
//   placeholder(text)  has slk word the box's placeholder (the next open
//                shows it)
//   saved(text)  waits until slk holds text as the box's
//   reload()     reloads the page, until the box's part is up again
//   fill(text)   has the box open holding text (the table's fills: open)
//   hide(), show()  the box's part goes and comes back
//   redraw()     slk draws the box's part again, changed
//   go(n)        slk shows another thread or conversation (1), or the
//                first again (0)
//   long()       slk shows more messages than the stream's view holds,
//                the ones the scene began with still its last
//   lands(text)  slk draws the message a send posts in the stream, with
//                its answer to the send (sent); absent where a send adds
//                no message over the box
const boxOf = (name) => messageBoxes.find((b) => b.name === name);
// reloaded reloads the page and waits until the new one is drawn.
const reloaded = () => page.reload();
// drafted is a scene of a box whose text is slk's box's (box.js). st is
// its stub's state, key the thread or conversation slk shows, moves the
// parts each move of slk's pushes.
const drafted = (name, slk, st, key, boxPart, sendType, moves) => ({
  async open() {
    st.draft.reset();
    Object.assign(st, moves.first);
    await page.open(slk.url);
    await loaded(boxOf(name).field);
    await calm();
    await page.key('i');
  },
  async sent(from) {
    const p = await posted(slk, from, sendType);
    if (!p) throw new Error(`no ${sendType} was posted`);
    st.draft.slots[key()] = '';
    st.outcomes.push([p.id, 'pending']);
    // The message drawn in the stream comes in the same change (lands).
    slk.push(...(st.landed ? [moves.of(slk, st).lands(st.landed)] : []), boxPart, 'outcomes');
  },
  placeholder(text) {
    st.placeholder = text;
  },
  async saved(text) {
    if (!(await until(() => st.draft.slots[key()] === text))) throw new Error(`slk's box never held the text typed: ${q((st.draft.slots[key()] ?? '').slice(0, 60))}`);
  },
  async reload() {
    await reloaded();
    await loaded(boxOf(name).field);
  },
  ...moves.of(slk, st),
});
// The moves of slk's a thread's boxes share (the reply box, the edit).
const threadMoves = (slk, st) => ({
  hide() {
    st.open = false;
    slk.push('head', 'thread', 'box');
  },
  show() {
    st.open = true;
    slk.push('head', 'thread', 'box');
  },
  redraw() {
    st.more++;
    slk.push('head', 'thread', 'box', 'outcomes', 'edit');
  },
  go(n) {
    st.ts = n ? '7.0' : '1.0';
    slk.push('head', 'thread', 'box');
  },
  long() {
    st.above = 30;
    slk.push('head', 'thread', 'box', 'outcomes', 'edit');
  },
  lands(text) {
    st.landed = text;
    return 'thread';
  },
});
// beginEdit presses E on his message and has slk serve text for the edit.
async function beginEdit(text) {
  const from = threadSlk.posts.length;
  await page.key('E');
  const p = await posted(threadSlk, from, 'begin-edit');
  if (!p) throw new Error('E posted no begin-edit');
  th.edit = [p.id, '3.0', text];
  th.outcomes.push([p.id, 'done']);
  threadSlk.push('outcomes', 'edit');
  if (!(await until(() => js(`document.activeElement === document.querySelector('.editor textarea')`)))) throw new Error('the edit box did not open with the cursor');
}
const showSession = async (name) => {
  se.name = name;
  sessionSlk.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${q(seKey())} && !!document.querySelector('#session .sp-opts')`));
  await sleep(250);
};
const scenes = {
  reply: drafted('reply', threadSlk, th, thKey, 'box', 'reply', { first: { ts: '1.0', open: true, more: 0, above: 0, landed: '' }, of: threadMoves }),
  channel: drafted('channel', channelSlk, ch, chKey, 'channel-box', 'send', {
    first: { conv: 'C1', open: true, more: 0, above: 0, landed: '' },
    of: (slk, st) => ({
      hide() {
        st.open = false;
        slk.push('channel-box');
      },
      show() {
        st.open = true;
        slk.push('channel-box');
      },
      redraw() {
        st.more++;
        slk.push('channel-head', 'channel', 'channel-box');
      },
      go(n) {
        st.conv = n ? 'C2' : 'C1';
        slk.push('channel-head', 'channel', 'channel-box');
      },
      long() {
        st.above = 30;
        slk.push('channel-head', 'channel', 'channel-box');
      },
      lands(text) {
        st.landed = text;
        return 'channel';
      },
    }),
  }),
  edit: {
    async open() {
      th.draft.reset();
      Object.assign(th, { ts: '1.0', open: true, more: 0, above: 0, landed: '' });
      await page.open(threadSlk.url);
      await loaded('#m-3\\.0');
      await calm();
      await page.click('#m-3\\.0 .body p', { scroll: true });
      await page.mouse(5, 5, false);
      await settle();
      await beginEdit('I turned the flag on for the test group.');
    },
    async sent(from) {
      const p = await posted(threadSlk, from, 'edit');
      if (!p) throw new Error('no edit was posted');
      th.outcomes.push([p.id, 'done']);
      threadSlk.push('outcomes');
    },
    placeholder() {},
    // The edit is cancelled and begun again: slk serves text as the
    // message's.
    async fill(text) {
      await page.key('Escape');
      await until(async () => !(await shown('.editor textarea')));
      await beginEdit(text);
    },
    ...threadMoves(threadSlk, th),
  },
  session: {
    async open(state = 'following') {
      Object.assign(se, { name: state, other: false, above: 0 }); // the page's first draw is of this state
      await page.open(sessionSlk.url);
      await calm();
      await page.asReader("slk.pinned.view('thread')");
      await showSession(state);
      await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
      await page.key('l');
      await page.key('i');
      // Enter sends only once slk last changed the box's button a press's
      // wait ago (session.js).
      const at = await js(`(() => { const r = document.querySelector('#session .sp-send')?.getBoundingClientRect(); return r && r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
      if (at) await page.untilClickActs(at);
    },
    // The box empties as it sends: slk answers nothing the box waits for.
    async sent(from) {
      if (!(await posted(sessionSlk, from, 'send-to-session'))) throw new Error('no send-to-session was posted');
    },
    placeholder(text) {
      se.placeholder = text;
    },
    // Its text is the page's own: slk holds none of it.
    async saved() {},
    async reload() {
      await reloaded();
      await page.asReader("slk.pinned.view('thread')");
      if (!(await until(() => shown('#session-box')))) throw new Error('the panel did not come back after the reload');
    },
    // He hides the panel and shows it again (s, its chip, its button).
    hide: () => page.asReader(`(slk.session.toggle(${q(seKey())}), true)`),
    show: () => page.asReader(`(slk.session.toggle(${q(seKey())}), true)`),
    // slk draws the session in its other state: a turn begins or ends.
    redraw: () => showSession(se.name === 'following' ? 'working' : 'following'),
    async go(n) {
      se.other = n === 1;
      await showSession(se.name);
    },
    long() {
      se.above = 30;
      sessionSlk.push('head', 'thread', 'box');
    },
  },
};

// ---------- what a row reads of a box ----------
// measure is the box as the reader has it: the field's height, a line's
// height, what its edges add (padding and border), the height it stops
// growing at, how much of its text is scrolled out of it, its text, caret
// and cursor, and where its frame and send control are. null: the field
// does not show.
const measure = (box) => js(`(() => {
  const f = document.querySelector(${q(box.field)});
  if (!f || !f.getClientRects().length) return null;
  const px = (v) => parseFloat(v) || 0;
  const cs = getComputedStyle(f);
  const rect = (el) => { if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const s = document.querySelector(${q(box.send.sel)});
  const sr = rect(s);
  const at = sr && document.elementFromPoint((sr.l + sr.r) / 2, (sr.t + sr.b) / 2);
  const round = (n) => Math.round(n * 10) / 10;
  return {
    h: round(f.getBoundingClientRect().height), w: round(f.getBoundingClientRect().width), line: px(cs.lineHeight),
    edge: px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth),
    max: px(cs.maxHeight), scrolled: f.scrollHeight - f.clientHeight,
    value: f.value, start: f.selectionStart, end: f.selectionEnd, focused: document.activeElement === f,
    frame: rect(document.querySelector(${q(box.frame)})), send: sr, sendHit: !!at && (s === at || s.contains(at)),
  };
})()`);
const near = (a, b) => Math.abs(a - b) <= 1;
// high is the height of a box n lines high; rest its resting height, as
// many lines as its row of the table says.
const high = (m, n) => n * m.line + m.edge;
const rest = (box, m) => high(m, box.rests);
// fade is what the box's text fades by at its top: how far its text is
// scrolled (above), how much of it does not fit (scrolled), how deep the
// fade is in px (0: none), a line's height and the whole lines it shows.
const fade = (box) => js(`(() => {
  const f = document.querySelector(${q(box.field)});
  const cs = getComputedStyle(f);
  const mask = cs.webkitMaskImage || cs.maskImage || 'none';
  const line = parseFloat(cs.lineHeight);
  return {
    above: Math.round(f.scrollTop), scrolled: f.scrollHeight - f.clientHeight, line,
    deep: mask === 'none' ? 0 : parseFloat((mask.match(/([\\d.]+)px\\)$/) || [])[1]),
    lines: Math.floor((f.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) / line),
  };
})()`);
// brief is a measure as a failure prints it.
const brief = (m) => m && { h: m.h, line: m.line, edge: m.edge, max: m.max, scrolled: m.scrolled, text: `${m.value.length} chars`, caret: [m.start, m.end], cursor: m.focused };
const layersOpen = () => js('slk.layers.filter((l) => l.open()).map((l) => l.name)');
const shown = (sel) => js(`!!document.querySelector(${q(sel)})?.getClientRects().length`);
const caret = (box, at) => js(`(document.querySelector(${q(box.field)}).setSelectionRange(${at}, ${at}), 0)`);
// clear deletes the box's text as he does: all of it selected, Backspace.
async function clear(box) {
  const had = await js(`(() => { const f = document.querySelector(${q(box.field)}); if (!f.value) return false; f.setSelectionRange(0, f.value.length); return true; })()`);
  if (had) await page.key('Backspace');
}
// typeLines types n lines, Shift+Enter between them.
async function typeLines(n) {
  for (let i = 0; i < n; i++) {
    if (i) await page.key('Enter', { shift: true });
    await page.type(`Line ${i + 1}`);
  }
}

// frame waits until the page drew a frame, as it does between any two
// keys he types: the keys of a check come faster than frames.
const frame = () => js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
// streams is every stream the page shows: how far it is from its end
// (its newest message), whether it scrolls, and by how much its last
// message reaches under the top of box's frame, when the stream is over
// the box.
const streams = (box) => js(`(() => {
  const frame = document.querySelector(${q(box.frame)})?.getBoundingClientRect();
  const round = (n) => Math.round(n * 10) / 10;
  return [...document.querySelectorAll('.stream')].filter((s) => s.clientHeight).map((s) => {
    const last = [...s.querySelectorAll('article.msg')].at(-1)?.getBoundingClientRect();
    const over = !!frame && s.getBoundingClientRect().bottom <= frame.top + 1;
    return { id: s.id, fromEnd: round(s.scrollHeight - s.scrollTop - s.clientHeight), scrolls: s.scrollHeight > s.clientHeight + 100, last: [...s.querySelectorAll('article.msg')].at(-1)?.id, under: over && last ? round(Math.max(0, last.bottom - frame.top)) : 0 };
  });
})()`);
const atEnd = (list) => list.some((s) => s.scrolls) && list.every((s) => s.fromEnd < 1 && s.under < 1);
// atNewest brings box up over a stream that scrolls, every stream at its
// newest message.
async function atNewest(box) {
  await fresh(box);
  staged = '';
  await scenes[box.name].long();
  await until(async () => (await streams(box)).some((s) => s.scrolls));
  await js(`(() => { for (const s of document.querySelectorAll('.stream')) s.scrollTop = s.scrollHeight; return 0; })()`);
  await frame();
  await settle();
  if (!(await measure(box))?.focused) await page.click(box.field);
  return streams(box);
}
// typeLinesSlowly types n lines as typeLines does, a frame after each
// key, and answers the streams after each.
async function typeLinesSlowly(box, n) {
  const seen = [];
  for (let i = 0; i < n; i++) {
    if (i) {
      await page.key('Enter', { shift: true });
      await frame();
      seen.push({ after: `the new line ${i + 1}`, streams: await streams(box) });
    }
    await page.type(`Line ${i + 1}`);
    await frame();
    seen.push({ after: `the text of line ${i + 1}`, streams: await streams(box) });
  }
  return seen;
}
// firstOff is the first step of seen that left a stream off its end, for
// a failure to print.
const firstOff = (seen) => seen.find((x) => !atEnd(x.streams)) || null;

// narrower makes the window narrower until the box's width is another
// than in wide, and answers the box there; null when no window did.
async function narrower(box, wide) {
  for (const w of [1120, 760, 560]) {
    await resize(w, BASE[1]);
    await settle();
    const m = await measure(box);
    if (m && !near(m.w, wide.w)) return m;
  }
  return null;
}

// wrapTo types words on one line, a few at a time, until the box is
// lines high (or the words run out), and answers the box then.
async function wrapTo(box, lines) {
  const words = WRAP.split(' ');
  let m = await measure(box);
  for (let i = 0; i < words.length && m.h < high(m, lines) - 1; i += 4) {
    await page.type(`${words.slice(i, i + 4).join(' ')} `);
    await settle();
    m = await measure(box);
  }
  return m;
}

// fullTo types words until the box is lines high with its last line
// nearly full (a line more, then the last words taken back), so that a
// narrower box needs a line more; it answers the box then.
async function fullTo(box, lines) {
  const words = WRAP.split(' ');
  let m = await measure(box);
  let last = '';
  for (let i = 0; i < words.length && m.h < high(m, lines + 1) - 1; i += 2) {
    last = `${words.slice(i, i + 2).join(' ')} `;
    await page.type(last);
    await settle();
    m = await measure(box);
  }
  for (let i = 0; i < last.length; i++) await page.key('Backspace');
  await settle();
  return measure(box);
}

// calm waits for slk's last change to land and ends a hold it raised.
async function calm() {
  await sleep(250);
  if (await js('typeof slk !== "undefined" && slk.holding()')) await page.endHold();
}

// fresh brings box up empty with the cursor in it, at the base size: as
// the row before left it when that is so, else by its scene again.
let staged = '';
async function fresh(box, state = '') {
  const want = `${box.name} ${state}`;
  if (staged === want) {
    try {
      for (let i = 0; i < 3 && (await layersOpen()).length; i++) await page.key('Escape');
      if (await js('slk.holding()')) await page.endHold();
      if (!(await measure(box))?.focused) await page.click(box.field);
      await clear(box);
      await settle();
      const m = await measure(box);
      if (m?.focused && m.value === '' && !(await layersOpen()).length && !(await js('slk.holding()'))) return m;
    } catch {}
  }
  staged = '';
  // A hold that stands is kept across a reload (page.js, keptHold), and
  // under it no key of the scene's would act.
  if (await js('typeof slk !== "undefined" && slk.holding()').catch(() => false)) await page.endHold();
  await resize(...BASE);
  await scenes[box.name].open(state || undefined);
  await settle();
  const m = await measure(box);
  if (!m?.focused) throw new Error(`the scene did not bring the box up with the cursor in it: ${q(brief(m))}`);
  if (m.value) {
    await clear(box);
    await settle();
  }
  staged = want;
  return measure(box);
}

// ---------- the rows, each a function of a box's row in the table ----------
// A row answers { ok, detail }, or { na: why } for a box the table says
// it is not for; name words it for the box.
const rows = [
  {
    id: 'rests',
    name: (box) => `empty, with the cursor in it, the box is ${box.rests} ${box.rests === 1 ? 'line' : 'lines'} high, as its row of the table says (rests, boxes/table.mjs)`,
    async run(box) {
      const m = await fresh(box);
      return { ok: near(m.h, rest(box, m)), detail: brief(m) };
    },
  },
  {
    id: 'grows',
    name: () => 'the box grows a line for each line typed, and as text wraps, with none of its text scrolled out of it',
    async run(box) {
      await fresh(box);
      const lines = box.rests + 2;
      await typeLines(lines);
      await settle();
      const typed = await measure(box);
      await clear(box);
      const wrapped = await wrapTo(box, lines);
      await page.shot(`box-contract-${box.name}.png`);
      return {
        ok: near(typed.h, high(typed, lines)) && typed.scrolled <= 1 && near(wrapped.h, high(wrapped, lines)) && wrapped.scrolled <= 1 && !wrapped.value.includes('\n'),
        detail: { lines, typed: brief(typed), wrapped: brief(wrapped) },
      };
    },
  },
  {
    id: 'shrinks',
    name: () => 'the box is at its resting height again once its text is deleted',
    async run(box) {
      await fresh(box);
      await page.type(WRAP);
      await settle();
      const full = await measure(box);
      await clear(box);
      await settle();
      const m = await measure(box);
      return { ok: full.h > rest(box, full) + 1 && near(m.h, rest(box, m)) && m.value === '', detail: { full: brief(full), deleted: brief(m) } };
    },
  },
  {
    id: 'after-send',
    name: (box) => (box.send.then === 'closes' ? 'Enter sends, and the box closes' : 'after a send the box is empty and at its resting height again, with the cursor in it'),
    async run(box) {
      await fresh(box);
      await typeLines(box.rests + 2);
      await settle();
      const full = await measure(box);
      const from = slkOf(box).posts.length;
      await page.key('Enter');
      await scenes[box.name].sent(from);
      staged = '';
      const done = await until(async () => { const m = await measure(box); return !m || m.value === ''; });
      await settle();
      const m = await measure(box);
      if (box.send.then === 'closes') return { ok: !!done && !m, detail: brief(m) };
      return { ok: !!done && !!m && m.value === '' && near(m.h, rest(box, m)) && m.focused, detail: { full: brief(full), sent: brief(m) } };
    },
  },
  {
    id: 'placeholder',
    name: () => 'a placeholder too long for one line never makes the box taller than its resting height (empty with the cursor in it, after text typed and deleted, and once the cursor left it), and its words fit the line: all of them, or cut at a word\'s end with an ellipsis',
    async run(box) {
      if (box.placeholder !== true) return { na: box.placeholder.none };
      const sc = scenes[box.name];
      sc.placeholder(LONG_PLACEHOLDER);
      staged = '';
      try {
        const empty = await fresh(box);
        // shown is the placeholder as drawn and whether it fits the field's
        // line, measured in the field's own type.
        const shown = await js(`(() => {
          const f = document.querySelector(${q(box.field)});
          const cs = getComputedStyle(f);
          const c = document.createElement('canvas').getContext('2d');
          c.font = cs.font;
          c.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
          return { says: f.placeholder, wide: Math.round(c.measureText(f.placeholder).width), room: f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
        })()`);
        const says = shown.says;
        const words = says === LONG_PLACEHOLDER || (says.endsWith('…') && says.length > 20 && LONG_PLACEHOLDER.startsWith(says.slice(0, -1)) && /[ ,;:.]/.test(LONG_PLACEHOLDER[says.length - 1]));
        await page.type('x');
        await page.key('Backspace');
        await settle();
        const deleted = await measure(box);
        await page.shot(`box-contract-${box.name}-placeholder.png`);
        await page.key('Escape');
        await settle();
        const left = await measure(box);
        return {
          ok: words && shown.wide <= shown.room && near(empty.h, rest(box, empty)) && near(deleted.h, rest(box, deleted)) && !!left && !left.focused && near(left.h, rest(box, left)),
          detail: { says: `${says.slice(0, 30)} … ${says.slice(-24)}`, wide: shown.wide, room: shown.room, empty: brief(empty), deleted: brief(deleted), left: brief(left) },
        };
      } finally {
        sc.placeholder(box.name === 'channel' ? 'Message #field-ops' : '');
        staged = '';
      }
    },
  },
  {
    id: 'refits',
    name: () => 'when its width changes the box fits its text again: none scrolled out of it, and back at its height when the width is',
    async run(box) {
      await fresh(box);
      const wide = await fullTo(box, box.rests + 2);
      staged = '';
      const narrow = await narrower(box, wide);
      await resize(...BASE);
      await settle();
      const back = await measure(box);
      if (!narrow) return { na: 'no window from 1120 to 560 wide makes this box narrower in this look' };
      return {
        ok: near(wide.h, high(wide, box.rests + 2)) && narrow.h > wide.h + 1 && (narrow.scrolled <= 1 || near(narrow.h, narrow.max)) && near(back.h, wide.h) && back.scrolled <= 1,
        detail: { widths: [wide.w, narrow.w, back.w], wide: brief(wide), narrow: brief(narrow), back: brief(back), ...(near(narrow.h, wide.h) && narrow.scrolled <= 1 ? { why: 'the narrower box needed no line more: the row saw nothing' } : {}) },
      };
    },
  },
  {
    id: 'survives',
    name: () => 'its text, caret and cursor are kept as the box changes height: text typed in the middle of a line, and the window made narrower and wide again',
    async run(box) {
      await fresh(box);
      await page.type('alpha beta');
      await caret(box, 5);
      await page.type(` ${WRAP}`);
      await settle();
      const grown = await measure(box);
      const want = `alpha ${WRAP} beta`;
      const at = 6 + WRAP.length;
      staged = '';
      const narrow = await narrower(box, grown);
      await resize(...BASE);
      await settle();
      const back = await measure(box);
      await page.key('w');
      const typed = await measure(box);
      const kept = (m) => !!m && m.value === want && m.start === at && m.end === at && m.focused;
      return {
        ok: grown.h > rest(box, grown) + 1 && kept(grown) && (!narrow || kept(narrow)) && kept(back) && typed.value === `alpha ${WRAP}w beta` && typed.start === at + 1,
        detail: { grown: brief(grown), narrow: brief(narrow), back: brief(back), typed: brief(typed), want: at },
      };
    },
  },
  {
    id: 'fills',
    name: (box) => (box.fills === 'reload' ? 'its draft comes back after a reload as high as it was typed, once the cursor is in the box'
      : 'opened holding text, the box is as high as with that text typed'),
    async run(box) {
      if (typeof box.fills !== 'string') return { na: box.fills.none };
      await fresh(box);
      await page.type(WRAP);
      await settle();
      const typed = await measure(box);
      staged = '';
      const sc = scenes[box.name];
      if (box.fills === 'open') await sc.fill(WRAP);
      else {
        await sc.saved(WRAP);
        await sc.reload();
        await until(async () => (await measure(box))?.value === WRAP, 3000);
        await page.click(box.field);
      }
      await until(async () => (await measure(box))?.focused);
      await settle();
      const filled = await measure(box);
      return {
        ok: typed.h > rest(box, typed) + 1 && !!filled && filled.value === WRAP && filled.focused && near(filled.h, typed.h) && filled.scrolled <= 1,
        detail: { typed: brief(typed), filled: brief(filled) },
      };
    },
  },
  // The rows of the streams: a box changes its height under a reader at
  // the newest message, and a layout that makes a stream's view taller or
  // its content shorter for a moment (a box measured a line high to read
  // its text's height) has the browser pull the stream back into range,
  // where it stays once the heights are back. The keys of a check come
  // faster than frames, and the pull then shares a frame with a height
  // that changed, which the page's keepers undo: these rows draw a frame
  // after each key, as his typing does.
  {
    id: 'stream typing',
    name: (box) => `typing lines into the box, a frame after each key, leaves every stream at its newest message and the newest message whole above the box${box.send.then === 'empties' && scenes[box.name].lands ? ', and the message then sent shows whole above the box' : ''}`,
    async run(box) {
      const lines = box.rests + 3;
      const before = await atNewest(box);
      const seen = await typeLinesSlowly(box, lines);
      const typed = await measure(box);
      const off = firstOff(seen);
      const sc = scenes[box.name];
      if (box.send.then !== 'empties' || !sc.lands) return { ok: atEnd(before) && near(typed.h, high(typed, lines)) && !off, detail: { before, box: brief(typed), firstOff: off, typed: seen.at(-1).streams } };
      const from = slkOf(box).posts.length;
      await page.key('Enter');
      sc.lands(typed.value);
      await sc.sent(from);
      const drawn = await until(() => js(`!!document.querySelector('.stream [id$="local:9"]')`));
      await until(async () => (await measure(box))?.value === '');
      await frame();
      await settle();
      const sent = await streams(box);
      return {
        ok: atEnd(before) && near(typed.h, high(typed, lines)) && !off && !!drawn && atEnd(sent) && sent.some((s) => s.last?.endsWith('local:9')),
        detail: { before, box: brief(typed), firstOff: off, typed: seen.at(-1).streams, sent },
      };
    },
  },
  {
    id: 'stream deleting',
    name: () => 'deleting lines from the box, a frame after each key, leaves every stream at its newest message and the newest message whole above the box',
    async run(box) {
      const lines = box.rests + 3;
      await atNewest(box);
      await typeLines(lines);
      // Whatever the typing left, the streams start the deleting at their
      // ends.
      await js(`(() => { for (const s of document.querySelectorAll('.stream')) s.scrollTop = s.scrollHeight; return 0; })()`);
      await frame();
      await settle();
      const before = await streams(box);
      const full = await measure(box);
      const seen = [];
      const keys = `\nLine ${lines - 1}\nLine ${lines}`.length;
      for (let i = 0; i < keys; i++) {
        await page.key('Backspace');
        await frame();
        seen.push({ after: `Backspace ${i + 1} of ${keys}`, streams: await streams(box) });
      }
      const m = await measure(box);
      const off = firstOff(seen);
      return { ok: atEnd(before) && near(full.h, high(full, lines)) && near(m.h, high(m, lines - 2)) && !off, detail: { before, full: brief(full), box: brief(m), firstOff: off, deleted: seen.at(-1).streams } };
    },
  },
  {
    id: 'stream filled',
    name: (box) => (box.fills === 'reload' ? 'a draft of several lines put back in the box at load leaves every stream at its newest message, and so does the cursor coming into the box'
      : 'opened holding several lines, the box leaves every stream at its newest message'),
    async run(box) {
      if (typeof box.fills !== 'string') return { na: box.fills.none };
      const lines = box.rests + 3;
      const text = Array.from({ length: lines }, (_, i) => `Line ${i + 1}`).join('\n');
      const before = await atNewest(box);
      const sc = scenes[box.name];
      let loaded = null;
      if (box.fills === 'open') await sc.fill(text);
      else {
        await typeLines(lines);
        await sc.saved(text);
        await sc.reload();
        await until(async () => (await measure(box))?.value === text, 3000);
        await until(async () => (await streams(box)).some((s) => s.scrolls));
        await frame();
        await settle();
        loaded = await streams(box);
        await page.click(box.field);
      }
      await until(async () => (await measure(box))?.focused);
      await frame();
      await settle();
      const m = await measure(box);
      const filled = await streams(box);
      return {
        ok: atEnd(before) && (!loaded || atEnd(loaded)) && !!m && m.value === text && near(m.h, high(m, lines)) && atEnd(filled),
        detail: { before, ...(loaded ? { loaded } : {}), box: brief(m), filled },
      };
    },
  },
  ...[
    ['hidden', 'when its part is hidden and shown again', async (sc) => {
      await sc.hide();
      await calm();
      await sc.show();
    }],
    ['redrawn', 'when slk draws its part again, changed', (sc) => sc.redraw()],
    ['reload', 'across a reload', async (sc) => {
      await sc.saved(KEPT);
      await sc.reload();
    }],
  ].map(([how, words, move]) => ({
    id: `keeps ${how}`,
    name: () => `the box keeps what he typed ${words}`,
    async run(box) {
      if (box.loses?.[how]) return { na: box.loses[how] };
      await fresh(box);
      await page.type(KEPT);
      await settle();
      staged = '';
      await move(scenes[box.name]);
      await until(async () => (await measure(box))?.value === KEPT, 3000);
      await calm();
      const m = await measure(box);
      return { ok: m?.value === KEPT, detail: m ? { text: m.value.slice(0, 60), cursor: m.focused } : 'the box does not show' };
    },
  })),
  {
    id: 'keeps switch',
    name: () => 'the box keeps what he typed when slk shows another thread or conversation and then this one again: each has its own text on return',
    async run(box) {
      if (box.loses?.switch) return { na: box.loses.switch };
      const sc = scenes[box.name];
      await fresh(box);
      await page.type(KEPT);
      await settle();
      staged = '';
      // at goes to thread n and reads the box there, once slk's change
      // is in and any hold it raised is ended.
      const at = async (n) => {
        await sc.go(n);
        await sleep(400);
        await calm();
        return measure(box);
      };
      const other = await at(1);
      if (other && !other.focused) await page.click(box.field);
      await clear(box);
      await page.type(OTHER_TEXT);
      await settle();
      const back = await at(0);
      const again = await at(1);
      await at(0);
      return {
        ok: other?.value === '' && back?.value === KEPT && again?.value === OTHER_TEXT,
        detail: { other: other?.value.slice(0, 40), back: back?.value.slice(0, 40), again: again?.value.slice(0, 40) },
      };
    },
  },
  {
    id: 'send-state',
    name: () => 'once a send emptied the box, its send control and its other controls are at once as they were before he typed: the same words, the same look, the same ones showing',
    async run(box) {
      if (box.send.then === 'closes') return { na: 'a send closes this box' };
      await fresh(box, box.send.changes);
      const controls = [box.send.sel, ...box.controls.map((c) => c.sel)];
      // state is the box's controls as he sees them; null while the box
      // still holds text.
      const state = (emptyOnly) => `(() => {
        const f = document.querySelector(${q(box.field)});
        if (${emptyOnly} && f?.value !== '') return null;
        const s = document.querySelector(${q(box.send.sel)});
        return {
          send: s && s.getClientRects().length ? { words: s.textContent.replace(/\\s+/g, ' ').trim(), look: s.className, mode: s.dataset.mode || '', off: s.disabled } : null,
          showing: ${q(controls)}.filter((c) => document.querySelector(c)?.getClientRects().length),
        };
      })()`;
      const empty = await js(state(false));
      await page.type('A message of one line.');
      await settle();
      const full = await js(state(false));
      const from = slkOf(box).posts.length;
      await page.key('Enter');
      await scenes[box.name].sent(from);
      staged = '';
      // The first look that finds the box empty reads its controls too.
      const sent = await until(() => js(state(true)));
      return { ok: !!sent && q(sent) === q(empty), detail: { empty, full, sent } };
    },
  },
  {
    id: 'corner',
    name: () => 'its send control shows inside the box\'s frame, as far from the frame\'s bottom edge and from one of its sides at one line, at three, and at the height the box stops growing at',
    async run(box) {
      const empty = await fresh(box);
      await typeLines(3);
      await settle();
      const three = await measure(box);
      await clear(box);
      await page.type(TALL);
      await settle();
      const tall = await measure(box);
      const all = [empty, three, tall];
      const gaps = all.map((m) => m.send && m.frame && { left: m.send.l - m.frame.l, right: m.frame.r - m.send.r, bottom: m.frame.b - m.send.b, top: m.send.t - m.frame.t, hit: m.sendHit });
      if (gaps.some((g) => !g)) return { ok: false, detail: { why: 'its send control or its frame does not show', gaps } };
      const same = (k) => gaps.every((g) => near(g[k], gaps[0][k]));
      return {
        ok: gaps.every((g) => g.hit && g.left >= -1 && g.right >= -1 && g.bottom >= -1 && g.top >= -1) && same('bottom') && (same('left') || same('right')) && near(tall.h, tall.max),
        detail: { gaps, heights: all.map((m) => m.h), max: tall.max },
      };
    },
  },
  {
    id: 'text-above',
    name: () => 'with more text than the box shows, its first lines scrolled out of view above, the top of its text fades, a line deep (8 px in a box that shows one line), and nothing fades once the text is scrolled back to its top',
    async run(box) {
      await fresh(box);
      await page.type(TALL);
      await settle();
      const end = await fade(box);
      await page.asReader(`(document.querySelector(${q(box.field)}).scrollTop = 0, true)`);
      await settle();
      const top = await fade(box);
      return {
        ok: end.above > 0 && end.deep === (end.lines >= 2 ? end.line : 8) && top.scrolled > 1 && top.above === 0 && top.deep === 0,
        detail: { atItsEnd: end, atItsTop: top },
      };
    },
  },
  {
    id: 'controls',
    name: () => 'every control in the box is one its row of the table names (add a new one to its controls in boxes/table.mjs, and the rows hold it), every control the table names shows, and every text box on the page is in the table',
    async run(box) {
      await fresh(box);
      await page.type('A word');
      await settle();
      const named = [box.send.sel, ...box.controls.map((c) => c.sel)];
      const boxes = [...messageBoxes, ...otherTextBoxes].map((b) => b.field);
      const found = await js(`(() => {
        const shown = (el) => el.getClientRects().length > 0;
        const say = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].map((c) => '.' + c).join('') + ' "' + (el.getAttribute('aria-label') || el.textContent.trim()).slice(0, 30) + '"';
        const field = document.querySelector(${q(box.field)});
        const controls = ${q(box.regions)}.flatMap((r) => [...(document.querySelector(r)?.querySelectorAll('button, input, select, label, a[href], summary, [role="button"], [tabindex]') || [])]).filter((el) => el !== field && shown(el));
        return {
          unnamed: controls.filter((el) => !${q(named)}.some((s) => el.matches(s) || el.closest(s))).map(say),
          unlisted: [...document.querySelectorAll('textarea, [contenteditable=""], [contenteditable="true"]')].filter((el) => !${q(boxes)}.some((s) => el.matches(s))).map(say),
        };
      })()`);
      const hidden = [];
      for (const c of box.controls.filter((c) => !c.scene)) if (!(await shown(c.sel))) hidden.push(c.what);
      if (!(await shown(box.send.sel))) hidden.push('its send control');
      return { ok: !found.unnamed.length && !found.unlisted.length && !hidden.length, detail: { notInTheTable: found.unnamed, textBoxesNotInTheTable: found.unlisted, namedAndNotShown: hidden } };
    },
  },
];

// pressRow is the row of one control: a press on it leaves the caret in
// the box.
const pressRow = (c) => ({
  id: `press ${c.what}`,
  name: () => ({
    stays: `a press on ${c.what} leaves the cursor in the box and the caret where it was, and the next key types there${c.twice ? ', a second press too' : ''}`,
    menu: `a press on ${c.what} opens its menu, and once Esc closes it the cursor is in the box, the caret where it was, and the next key types there`,
    closes: `a press on ${c.what} closes the box`,
  })[c.press],
  async run(box) {
    await fresh(box, c.scene);
    await page.type('hello world');
    await caret(box, 5);
    await settle();
    if (!(await shown(c.sel))) return { ok: false, detail: `${c.sel} does not show` };
    const read = () => js(`(() => { const f = document.querySelector(${q(box.field)}); return f && f.getClientRects().length ? { cursor: document.activeElement === f, before: f.value.slice(0, f.selectionStart), after: f.value.slice(f.selectionEnd) } : null; })()`);
    // pressed presses the control with the caret before " world", then
    // types a key: the caret kept its place, and the key went there.
    const pressed = async (after) => {
      const was = await read();
      await page.click(c.sel);
      await settle();
      const open = await layersOpen();
      if (after) await after();
      const at = await read();
      await page.key('w');
      const typed = await read();
      return { ok: !!at && at.cursor && at.before.startsWith(was.before) && at.after === was.after && !!typed && typed.cursor && typed.before === `${at.before}w` && typed.after === was.after, open, at, typed };
    };
    if (c.press === 'closes') {
      await page.click(c.sel);
      staged = '';
      const gone = await until(async () => !(await measure(box)));
      return { ok: !!gone, detail: brief(await measure(box)) };
    }
    if (c.press === 'menu') {
      const r = await pressed(() => page.key('Escape'));
      const left = await layersOpen();
      return { ok: r.ok && r.open.length > 0 && !left.length, detail: { ...r, left } };
    }
    const first = await pressed();
    const second = c.twice ? await pressed() : { ok: true };
    return { ok: first.ok && second.ok, detail: { first, second } };
  },
});
// sendRow is the send control's: a press on it sends, and leaves the
// cursor in the box where the box stays.
const sendRow = {
  id: 'press Send',
  name: (box) => (box.send.then === 'closes' ? 'a press on its send control sends, and the box closes' : 'a press on its send control sends, and leaves the box empty with the cursor in it: the next key types there'),
  async run(box) {
    await fresh(box);
    await page.type('A message of one line.');
    await settle();
    const from = slkOf(box).posts.length;
    await page.click(box.send.sel);
    await scenes[box.name].sent(from);
    staged = '';
    const done = await until(async () => { const m = await measure(box); return !m || m.value === ''; });
    await settle();
    const m = await measure(box);
    if (box.send.then === 'closes') return { ok: !!done && !m, detail: brief(m) };
    if (!m) return { ok: false, detail: 'the box is gone' };
    await page.key('w');
    const typed = await measure(box);
    return { ok: !!done && m.focused && m.value === '' && typed?.value === 'w', detail: { sent: brief(m), typed: brief(typed) } };
  },
};
// wholeRow is a window's: there the box, its controls and the key line's
// hints for it are whole or gone, never cut.
const wholeRow = ([w, h]) => ({
  id: `whole ${w}x${h}`,
  name: () => `in a window of ${w} by ${h} the box, its controls and its hints in the key line are whole, each inside the window and every box that clips it, or gone`,
  async run(box) {
    staged = '';
    await resize(w, h);
    let opened = '';
    try {
      await scenes[box.name].open();
      await settle();
      if ((await measure(box))?.focused) {
        await clear(box);
        await page.type('A reply of two lines,');
        await page.key('Enter', { shift: true });
        await page.type('and this is the second.');
        await settle();
      }
    } catch (e) {
      opened = e.message.slice(0, 200);
    }
    const parts = [['the field', box.field], ['the frame', box.frame], ['its send control', box.send.sel], ...box.controls.map((c) => [c.what, c.sel])];
    const r = await js(`(() => {
      const cut = [];
      const whole = (el, name) => {
        const r = el.getBoundingClientRect();
        if (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) return cut.push(name + ': past the window');
        for (let a = el.parentElement; a; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
          const b = a.getBoundingClientRect();
          if (r.left < b.left - 1 || r.top < b.top - 1 || r.right > b.right + 1 || r.bottom > b.bottom + 1) return cut.push(name + ': cut by ' + a.tagName.toLowerCase() + (a.id ? '#' + a.id : '') + '.' + String(a.className).split(' ')[0]);
        }
      };
      const there = [];
      for (const [name, sel] of ${q(parts)}) {
        const el = document.querySelector(sel);
        if (!el || !el.getClientRects().length) continue;
        there.push(name);
        whole(el, name);
      }
      const hints = [];
      for (const hint of document.querySelectorAll('#hints > *')) {
        const text = hint.textContent.trim().replace(/\\s+/g, ' ');
        hints.push(text);
        whole(hint, 'the hint "' + text + '"');
        const label = hint.cloneNode(true);
        for (const k of label.querySelectorAll('kbd')) k.remove();
        if (!label.textContent.trim()) cut.push('the hint "' + text + '": a key with no label');
      }
      const f = document.querySelector(${q(box.field)});
      return { cut, there, hints, cursor: !!f && document.activeElement === f };
    })()`);
    await resize(...BASE);
    // Gone: nothing of the box shows. Whole: it took the cursor, and the
    // key line names its keys.
    const gone = !r.there.length;
    console.log(`INFO ${box.name} at ${w} by ${h}: ${gone ? 'gone' : `there (${r.there.join(', ')}; hints: ${r.hints.join(', ')})`}`);
    return { ok: gone || (!r.cut.length && r.cursor && r.hints.length > 0 && !opened), detail: { ...r, opened } };
  },
});
const slkOf = (box) => ({ reply: threadSlk, edit: threadSlk, channel: channelSlk, session: sessionSlk })[box.name];
const rowsOf = (box) => [...rows, ...box.controls.map(pressRow), sendRow, ...SIZES.map(wholeRow)];

// ---------- the run: every row over every box ----------
await page.open(threadSlk.url);
const { look } = await lookOf(page);
const ran = new Set();
for (const box of messageBoxes) {
  if (box.look && box.look !== look) {
    console.log(`INFO ${box.name}: the ${look} look does not draw ${box.what}: its rows run in the ${box.look} look`);
    for (const k of known.filter((k) => k.box === box.name)) ran.add(`${k.box} ${k.row}`);
    continue;
  }
  for (const r of rowsOf(box)) {
    const name = `${box.name}, ${r.id}: ${r.name(box)}`;
    const k = known.find((x) => x.box === box.name && x.row === r.id);
    ran.add(`${box.name} ${r.id}`);
    let out;
    try {
      out = await r.run(box);
    } catch (e) {
      staged = '';
      check(name, false, `the row did not run: ${String(e?.message || e).slice(0, 400)}`);
      continue;
    }
    if (out.na) {
      console.log(`INFO ${name}: not this box's (${out.na})`);
      if (k) check(`${name}: known names a row that is not this box's`, false, k);
      continue;
    }
    if (!k) check(name, out.ok, out.detail);
    else if (out.ok) check(name, false, `this row holds now, so the breach known lists is fixed (${k.fault}): take { box: '${k.box}', row: '${k.row}' } out of known in tools/pagetest/box-contract.mjs`);
    else {
      console.log(`INFO known breach, ${k.branch ? `fixed on branch ${k.branch}` : 'no branch fixes it yet'}: ${box.name}, ${r.id}: ${k.fault}  ${q(out.detail)}`);
      check(`${name}: a known breach, still there (${k.branch ? `branch ${k.branch} fixes it` : 'no branch fixes it yet'})`, true);
    }
  }
}
const stale = known.filter((k) => !ran.has(`${k.box} ${k.row}`));
check('every known breach names a row that ran', !stale.length, stale);
const errors = page.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();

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
//   enter        Settings' "When writing a message, Enter" holds in it,
//                and its send control and its hints name the key that
//                sends under each value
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
//   drawn ...    what the box draws of its text (richview.js, a layer over
//                the textarea) is the textarea's text, each character
//                where the textarea has it: typed with marks in it and
//                scrolled, empty with its placeholder, at rest with the
//                cursor elsewhere, and given back by a send that failed;
//                when a draw fails the box paints its own text; the
//                pieces of the drawing that are no letter: a strike ends
//                with its words, a code block still open has its well
//                2 px under its last row, a mark is dimmer than the text;
//                and laid out at its least height, as slk.fitToText
//                measures it, the drawing reaches no further than the box;
//                and where a fence and an emoji stand is measured once for
//                the box's type, not again at each new width or height
//   edge         with the cursor in it, its edge is in the colour that
//                marks the part with the keys (haskeys.css)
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
// A landing's gate runs this file, the rows about his text, his sends and
// his presses; the full pass on main runs box-contract-looks.mjs too, all
// the other rows.
//
//   node tools/pagetest/box-contract.mjs   (tools/page-test.sh runs every check)
//   BOX_CONTRACT_ROWS='^session drawn' node tools/pagetest/box-contract.mjs   only the
//       rows whose "box row" the pattern matches, for a builder at work on one
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, esc, fixture, deadlineIn } from './lib.mjs';
import { messageBoxes, otherTextBoxes } from './boxes/table.mjs';

// known is every breach of a row that the page has today: the box, the
// row, the fault as he sees it, and the branch that fixes it ('' while
// none does).
const known = [
  { box: 'edit', row: 'text-above', branch: '', fault: 'text scrolled out of view above the edit box shows no fade: its textarea draws its own border and background, which the fade would take with the text' },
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
// refuse: slk answers the next send with a refusal.
const se = { name: 'following', placeholder: '', other: false, above: 0, refuse: false };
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
    const refused = se.refuse && b.type === 'send-to-session';
    if (refused) se.refuse = false;
    res.statusCode = refused ? 409 : 202;
    res.end(refused ? 'No session runs for this thread, so nothing was sent.' : '');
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
//   refuses()    has slk refuse the next send, where it refuses as it
//                answers; failed(from) plays the send posted since from
//                failing after slk took it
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
  refuses() {},
  // slk took the send and emptied its box, then Slack failed it: the
  // words go back into the box, and into slk's.
  async failed(from) {
    const p = await posted(slk, from, sendType);
    if (!p) throw new Error(`no ${sendType} was posted`);
    st.draft.slots[key()] = '';
    st.outcomes.push([p.id, 'pending']);
    slk.push(boxPart, 'outcomes');
    if (!(await until(async () => (await measure(boxOf(name)))?.value === ''))) throw new Error('the box did not empty when slk took the send');
    st.outcomes[st.outcomes.length - 1] = [p.id, 'failed'];
    slk.push('outcomes');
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
    refuses() {},
    // slk refuses the save: the message changed under it.
    async failed(from) {
      const p = await posted(threadSlk, from, 'edit');
      if (!p) throw new Error('no edit was posted');
      th.outcomes.push([p.id, 'refused']);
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
    refuses() {
      se.refuse = true;
    },
    async failed(from) {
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

// What Enter does in a message box (page.compose_enter, enterkey.js): the
// setting's key, and the action each box's send posts.
const ENTER = 'page.compose_enter';
const SENDS = { reply: 'reply', channel: 'send', edit: 'edit', session: 'send-to-session' };
// sendKeys is the key that sends as the box names it: the cap on its send
// control, or the key its title ends in where the control is a shape
// with no cap (the Claude Code panel's), and its hints in the key line
// for sending and for a new line.
const sendKeys = (box) => js(`(() => {
  const hints = [...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '));
  return {
    control: ((c) => c?.querySelector('kbd')?.textContent ?? (c?.title.match(/\\(([^()]+)\\)$/) || [])[1] ?? null)(document.querySelector(${q(box.send.sel)})),
    sends: hints.find((h) => / (Send|Save)$/.test(h)) ?? null,
    line: hints.find((h) => / New line$/.test(h)) ?? null,
  };
})()`);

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

// calm waits for slk's last change to land.
async function calm() {
  await sleep(250);
}

// fresh brings box up empty with the cursor in it, at the base size: as
// the row before left it when that is so, else by its scene again.
let staged = '';
async function fresh(box, state = '') {
  const want = `${box.name} ${state}`;
  if (staged === want) {
    try {
      for (let i = 0; i < 3 && (await layersOpen()).length; i++) await page.key('Escape');
      if (!(await measure(box))?.focused) await page.click(box.field);
      await clear(box);
      await settle();
      const m = await measure(box);
      if (m?.focused && m.value === '' && !(await layersOpen()).length) return m;
    } catch {}
  }
  staged = '';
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

// ---------- what the box draws of its text ----------
// drawn reads the box's text as the reader sees it (richview.js draws it
// in a layer over the textarea, which paints no letter of its own) beside
// where the textarea has it. Where the textarea has a character is asked
// of the browser: a point in a character's left half puts the caret
// before it and one in its right half after it, so the place the answer
// turns over is the character's middle. For every letter the layer draws
// inside the box that place is within a pixel of the drawn letter's
// middle, on the letter's own row; a space, and an emoji (drawn at the
// middle of its width), are not asked about. It answers:
//   layer     whether the box has a layer
//   paints    whether the textarea paints its own letters too
//   text      the text the layer holds, line by line
//   probed    how many letters were asked about; off, those that are not
//             where the textarea has them (the first few)
//   rows      the lines whose top is not where the textarea's rows put it
//   colour    the layer's ink and the textarea's
//   scroll    the layer's scroll and the textarea's
//   box       the layer's top and height, less the textarea's
//   holder    the placeholder's words, and whether they are painted
// null: the field does not show.
const drawn = (box) => js(`(() => {
  const f = document.querySelector(${q(box.field)});
  if (!f || !f.getClientRects().length) return null;
  const layer = f.parentElement.querySelector(':scope > .rv-layer');
  const cs = getComputedStyle(f);
  const px = (v) => parseFloat(v) || 0;
  const clear = (c) => c === 'transparent' || /^rgba\\(.*,\\s*0\\)$/.test(c);
  const out = { layer: !!layer, paints: !clear(cs.webkitTextFillColor), text: '', probed: 0, off: [], rows: [], colour: [], scroll: [], box: [], holder: [f.placeholder, !clear(getComputedStyle(f, '::placeholder').webkitTextFillColor)] };
  if (!layer) return out;
  if (!document.caretPositionFromPoint) return { ...out, off: ['this browser has no caretPositionFromPoint'] };
  const fr = f.getBoundingClientRect();
  const lr = layer.getBoundingClientRect();
  out.colour = [getComputedStyle(layer).color, cs.color];
  out.scroll = [layer.scrollTop, f.scrollTop];
  out.box = [Math.round((lr.top - fr.top) * 10) / 10, Math.round((lr.height - fr.height) * 10) / 10];
  const hit = (x, y) => { const p = document.caretPositionFromPoint(x, y); return p && p.offsetNode === f ? p.offset : -1; };
  const range = document.createRange();
  const lines = [...layer.children].filter((el) => el.classList.contains('rv-ln'));
  const texts = [];
  const lh = px(cs.lineHeight);
  let top = fr.top + px(cs.borderTopWidth) + px(cs.paddingTop) - f.scrollTop;
  let at = 0;
  for (const [n, el] of lines.entries()) {
    const er = el.getBoundingClientRect();
    if (Math.abs(er.top - top) > 1) out.rows.push({ line: n, top: Math.round((er.top - top) * 10) / 10 });
    top += Math.max(1, Math.round(er.height / lh)) * lh;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node; (node = w.nextNode());) {
      for (let c = 0; c < node.data.length; c++) {
        const i = at + text.length + c;
        const ch = node.data[c];
        if (/\\s/.test(ch) || ch > '\\u2000') continue;
        range.setStart(node, c);
        range.setEnd(node, c + 1);
        const r = [...range.getClientRects()].find((x) => x.width > 0.5);
        if (!r || r.top < fr.top - 0.5 || r.bottom > fr.bottom + 0.5) continue;
        out.probed++;
        const y = (r.top + r.bottom) / 2;
        let a = r.left + 0.05;
        let b = r.right - 0.05;
        const ends = [hit(a, y), hit(b, y)];
        let miss = ends[0] !== i || ends[1] !== i + 1;
        if (!miss) {
          for (let k = 0; k < 7; k++) {
            const m = (a + b) / 2;
            if (hit(m, y) === i) a = m;
            else b = m;
          }
          miss = Math.abs((a + b) / 2 - (r.left + r.right) / 2) > 1;
        }
        if (miss && out.off.length < 6) out.off.push({ at: i, letter: ch, drawn: [Math.round(r.left * 10) / 10, Math.round(r.right * 10) / 10], caretAt: ends, middle: Math.round((a + b) * 5) / 10 });
        else if (miss) out.off.push(i);
      }
      text += node.data;
    }
    texts.push(text);
    at += text.length + 1;
  }
  out.text = texts.join('\\n');
  out.off = out.off.slice(0, 12);
  return out;
})()`);
// drawnNow is drawn once the layer has drawn the text the textarea holds:
// it draws with the next frame, as the textarea paints its own. After
// three seconds it answers what is there.
async function drawnNow(box) {
  return (await until(async () => {
    const d = await drawn(box);
    const m = await measure(box);
    return d && m && d.text === m.value && Math.abs(d.box[1]) <= 1 ? d : null;
  }, 3000)) || drawn(box);
}
// asTextarea says what d draws is the textarea's text m.value, each
// letter where the textarea has it, at least least letters of it asked
// about.
const asTextarea = (d, m, least) => !!d && !!m && d.layer && !d.paints && d.text === m.value && d.probed >= least && !d.off.length && !d.rows.length
  && d.scroll[0] === d.scroll[1] && Math.abs(d.box[0]) <= 1 && Math.abs(d.box[1]) <= 1 && d.colour[0] === d.colour[1];
const briefDrawn = (d) => d && { ...d, text: `${d.text.length} chars`, holder: [d.holder[0].slice(0, 24), d.holder[1]] };
// pieces reads what the box draws that is no letter:
//   struck    for each row of a struck phrase that wraps, how far its line
//             runs past the row's last letter
//   well      the last line of a code block: whether it is marked as open
//             at the text's end, where its well ends (px above the row's
//             bottom; negative is under it), and how much of the layer
//             shows under the row
//   higher    the layer's height less the textarea's
//   step      the contrast of the text's ink to a mark's
const pieces = (box) => js(`(() => {
  const f = document.querySelector(${q(box.field)});
  const layer = f?.parentElement.querySelector(':scope > .rv-layer');
  if (!layer) return null;
  const range = document.createRange();
  const struck = [];
  for (const row of layer.querySelectorAll('.rv-row')) {
    const marks = [...row.querySelectorAll('.rv-s')];
    if (!marks.length) continue;
    let letter = 0;
    const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) {
      for (let c = 0; c < n.data.length; c++) {
        if (/\\s/.test(n.data[c])) continue;
        range.setStart(n, c);
        range.setEnd(n, c + 1);
        letter = Math.max(letter, range.getBoundingClientRect().right);
      }
    }
    const line = Math.max(...marks.flatMap((m) => [...m.getClientRects()].map((r) => r.right)));
    struck.push(Math.round((line - letter) * 10) / 10);
  }
  const last = [...layer.querySelectorAll('.rv-ln.rv-cb')].pop();
  const lum = (c) => {
    const v = (c.match(/[\\d.]+/g) || []).slice(0, 3).map(Number).map((x) => (c.startsWith('color(') ? x : x / 255)).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const mark = layer.querySelector('.rv-mk');
  const inks = mark ? [lum(getComputedStyle(f).color), lum(getComputedStyle(mark).color)].sort((a, b) => b - a) : null;
  return {
    struck,
    well: last ? { open: last.classList.contains('rv-open'), ends: parseFloat(getComputedStyle(last, '::before').bottom), under: Math.round((layer.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom) * 10) / 10 } : null,
    higher: Math.round((layer.getBoundingClientRect().height - f.getBoundingClientRect().height) * 10) / 10,
    step: inks ? Math.round(((inks[0] + 0.05) / (inks[1] + 0.05)) * 100) / 100 : null,
  };
})()`);
// MARKED is a message with every kind of piece the layer draws in it, in
// the box's own marks, and a line long enough to wrap in every box.
const MARKED = (box) => {
  const [b, i, s] = box.marks === 'markdown' ? ['**', '*', '~~'] : ['*', '_', '~'];
  return [
    `Totals for ${b}this week${b} and ${i}last week${i}, ${s}not the draft${s}, with \`sum(x)\` inline and the page at https://tidewater.example/receipts, which is long enough that this line wraps in every box.`,
    '1. the first item',
    '2. the second item',
    '> a quoted line',
    '```',
    'week = total(receipts)',
    '',
    'day = week / 7',
    '```',
    'and a plain end',
  ].join('\n');
};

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
    id: 'enter',
    name: () => 'what Settings says Enter does when writing a message holds in the box: on "Sends the message" Enter sends and Shift+Enter starts a new line; on "Starts a new line" Enter starts a new line and ⌘ Enter or Ctrl+Enter sends; and its send control and its hints in the key line name the key that sends under each',
    async run(box) {
      const slk = slkOf(box);
      const sc = scenes[box.name];
      const word = box.send.then === 'closes' ? 'Save' : 'Send';
      // sent says whether the box's send was posted since from, and plays
      // slk's answer to it.
      const sent = async (from) => {
        await settle();
        if (!slk.posts.slice(from).some((p) => p.type === SENDS[box.name])) return false;
        await sc.sent(from);
        staged = '';
        return true;
      };
      const seen = {};
      let ok = true;
      try {
        for (const value of ['send', 'newline']) {
          const starts = value === 'newline';
          // slk holds the value as the page opens: the box is brought up
          // again under it.
          if (starts) slk.settings[ENTER] = value;
          else delete slk.settings[ENTER];
          staged = '';
          await fresh(box);
          const names = await sendKeys(box);
          const cap = starts ? '⌘+↵' : '↵';
          const named = names.control === cap && names.sends === `${cap} ${word}` && names.line === `${starts ? '↵' : 'Shift+↵'} New line`;
          let from = slk.posts.length;
          await page.type('One');
          await page.key('Enter', { shift: true });
          await page.type('two');
          const shift = !(await sent(from)) && (await measure(box))?.value === 'One\ntwo';
          from = slk.posts.length;
          await page.key('Enter');
          const plainSent = await sent(from);
          const got = { names, named, shift, plainSent };
          if (!starts) ok &&= named && shift && plainSent;
          else {
            got.plainLine = !plainSent && (await measure(box))?.value === 'One\ntwo\n';
            from = slk.posts.length;
            await page.key('Enter', { meta: true });
            got.metaSent = await sent(from);
            await fresh(box);
            await page.type('Three');
            from = slk.posts.length;
            await page.key('Enter', { ctrl: true });
            got.ctrlSent = await sent(from);
            ok &&= named && shift && got.plainLine && got.metaSent && got.ctrlSent;
          }
          seen[value] = got;
        }
      } finally {
        delete slk.settings[ENTER];
        staged = '';
      }
      return { ok, detail: seen };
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
        // line: the browser lays its words out in a block of the field's
        // own type, given part by part (the font shorthand of a computed
        // style reads empty where a font variant is set, and a canvas
        // given that measured in its own 10 px type, as the page did).
        const shown = await js(`(() => {
          const f = document.querySelector(${q(box.field)});
          const cs = getComputedStyle(f);
          const m = document.createElement('div');
          m.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;padding:0;border:0;width:max-content';
          m.style.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' ');
          m.style.letterSpacing = cs.letterSpacing;
          m.style.fontVariantNumeric = getComputedStyle(f, '::placeholder').fontVariantNumeric;
          m.textContent = f.placeholder;
          document.body.append(m);
          const wide = Math.round(m.getBoundingClientRect().width);
          m.remove();
          return { says: f.placeholder, wide, room: f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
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
  {
    id: 'drawn',
    name: () => 'what the box draws of its text is the textarea\'s own text, each letter where the textarea has it (a press on a drawn letter puts the caret at it), in the textarea\'s ink, and the textarea paints no letter of its own: a message with marks, a list, a quote, a code block and a line that wraps, at its end and, scrolled, at its start',
    async run(box) {
      await fresh(box);
      await page.type(`${MARKED(box)}\n${WRAP} ${WRAP}`);
      await settle();
      const end = await measure(box);
      const atEnd = await drawnNow(box);
      // The caret to the start, by a key: the box scrolls to it.
      await caret(box, 1);
      await page.key('ArrowLeft');
      await settle();
      const start = await measure(box);
      const atStart = await drawnNow(box);
      await page.shot(`box-contract-${box.name}-drawn.png`);
      return {
        ok: end.scrolled > end.line && end.focused && asTextarea(atEnd, end, 60) && atEnd.scroll[1] > 0 && asTextarea(atStart, start, 60) && atStart.scroll[1] === 0,
        detail: { end: briefDrawn(atEnd), start: briefDrawn(atStart), box: brief(end) },
      };
    },
  },
  {
    id: 'drawn empty',
    name: () => 'empty, the box shows its placeholder, painted, and draws nothing over it',
    async run(box) {
      if (box.placeholder !== true) return { na: box.placeholder.none };
      const sc = scenes[box.name];
      sc.placeholder('Write to the people on call');
      staged = '';
      try {
        const m = await fresh(box);
        const d = await drawnNow(box);
        return { ok: !!d && d.layer && !d.paints && d.text === '' && m.value === '' && d.holder[0] !== '' && d.holder[1], detail: briefDrawn(d) };
      } finally {
        sc.placeholder(box.name === 'channel' ? 'Message #field-ops' : '');
        staged = '';
      }
    },
  },
  {
    id: 'drawn at rest',
    name: () => 'with text in it and the cursor elsewhere, what the box shows of its text is drawn where the textarea has it, in the textarea\'s ink, and none of it outside the textarea',
    async run(box) {
      if (box.send.then === 'closes') return { na: 'Esc ends the writing and the box goes: it never rests with text' };
      await fresh(box);
      await page.type(`${MARKED(box).split('\n')[0]}\n1. the first item\n2. the second item`);
      await settle();
      staged = '';
      await page.key('Escape');
      await settle();
      const m = await measure(box);
      const d = await drawnNow(box);
      await page.shot(`box-contract-${box.name}-drawn-at-rest.png`);
      return { ok: !!m && !m.focused && asTextarea(d, m, 20), detail: { drawn: briefDrawn(d), box: brief(m) } };
    },
  },
  {
    id: 'drawn given back',
    name: (box) => (box.send.then === 'closes' ? 'a save slk refuses leaves the box with the words typed, drawn as they were typed' : 'a send that fails gives its words back to the box, drawn as they were typed'),
    async run(box) {
      const sc = scenes[box.name];
      await fresh(box);
      const text = `${MARKED(box).split('\n')[0]}\n1. the first item\n2. the second item`;
      await page.type(text);
      await settle();
      const typed = await drawnNow(box);
      const from = slkOf(box).posts.length;
      sc.refuses();
      staged = '';
      await page.key('Enter');
      await sc.failed(from);
      await until(async () => { const m = await measure(box); return m?.value === text && !(await js(`document.querySelector(${q(box.field)}).readOnly`)); });
      await settle();
      const m = await measure(box);
      const back = await drawnNow(box);
      return { ok: m?.value === text && typed?.text === text && asTextarea(back, m, 20), detail: { typed: briefDrawn(typed), back: briefDrawn(back), box: brief(m) } };
    },
  },
  {
    id: 'drawn pieces',
    name: () => 'a struck phrase that wraps has its line end with each row\'s last letter; a code block still open at the text\'s end has its well end 2 px under its last row, in a layer that reaches there, and closed it ends 3 px short of the row in a layer as high as the textarea; and a mark is plainly dimmer than the text',
    async run(box) {
      const s = box.marks === 'markdown' ? '~~' : '~';
      await fresh(box);
      await page.type(`${s}${'struck words '.repeat(14)}end${s}\nTry this:\n\`\`\`\nday = week / 7`);
      // The layer is 2 px higher than the textarea here, where the
      // textarea's own padding has no room for the well: drawnNow, which
      // waits for the two to be as high, is not asked.
      const open = await until(async () => { const p = await pieces(box); return p?.well?.open ? p : null; }, 3000) || await pieces(box);
      await page.type('\n```');
      await settle();
      await drawnNow(box);
      const closed = await pieces(box);
      return {
        ok: !!open && !!closed && open.struck.length >= 2 && open.struck.every((past) => past <= 0.5)
          && open.well?.open && open.well.ends === -2 && open.well.under >= 2 && open.higher <= 2
          && closed.well && !closed.well.open && closed.well.ends === 3 && Math.abs(closed.higher) <= 1 && open.step >= 1.9,
        detail: { open, closed },
      };
    },
  },
  {
    id: 'drawn measured',
    name: () => 'while the box is laid out at its least height, as slk.fitToText lays it out to read what its text needs, what it draws of a taller text reaches no more than 2 px under the box',
    async run(box) {
      await fresh(box);
      await page.type('one\ntwo\nthree\nfour\nfive\nsix');
      await settle();
      await drawnNow(box);
      // The measure of slk.fitToText, with no fit after it: the layer
      // still has the height of the text it drew. Reaching under the box
      // there it counted as its page's overflow, and the Claude Code
      // box under the thread took that for room it did not have.
      const m = await js(`(() => {
        const area = document.querySelector(${q(box.field)});
        const layer = area.parentElement.querySelector(':scope > .rv-layer');
        const drew = layer.offsetHeight;
        const was = area.style.height;
        area.style.height = 'auto';
        const out = { drew, least: area.offsetHeight, under: Math.round((layer.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom) * 10) / 10 };
        area.style.height = was;
        return out;
      })()`);
      return { ok: !!m && m.drew > m.least + 20 && m.under <= 2, detail: m };
    },
  },
  {
    id: 'drawn centred',
    name: () => 'the box measures how its type draws a fence and an emoji off-centre when its type changes, as a box made in that type does, and paints no canvas for it as it grows or its width changes',
    async run(box) {
      await fresh(box);
      const at = (el) => `(() => { const l = ${el}.parentElement.querySelector(':scope > .rv-layer').style; return [l.getPropertyValue('--rv-fence-drop'), l.getPropertyValue('--rv-emoji-nudge')].join(' '); })()`;
      const field = `document.querySelector(${q(box.field)})`;
      // The page reads other canvases of one pixel (haskeys.js).
      await js(`(() => {
        if (window.__reads) return void (__reads.n = 0);
        window.__reads = { n: 0 };
        const read = CanvasRenderingContext2D.prototype.getImageData;
        CanvasRenderingContext2D.prototype.getImageData = function (x, y, w, h, ...o) { if (w > 1) __reads.n++; return read.call(this, x, y, w, h, ...o); };
        window.__type = new CSSStyleSheet();
        document.adoptedStyleSheets.push(__type);
      })()`);
      const first = await js(at(field));
      const wide = await fullTo(box, box.rests + 2);
      staged = '';
      const narrow = await narrower(box, wide);
      await resize(...BASE);
      await settle();
      const read = await js('__reads.n');
      await js(`(__type.replaceSync(${q(`${box.field} { font-size: 21px !important; line-height: 34px !important; }`)}), 0)`);
      await page.key('w'); // a change of type alone draws nothing
      await settle();
      const large = await js(at(field));
      const anew = await js(`(() => {
        const from = ${field};
        const cs = getComputedStyle(from);
        const t = document.createElement('textarea');
        for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariantNumeric', 'lineHeight', 'letterSpacing']) t.style[p] = cs[p];
        t.style.width = '300px';
        from.closest('.rv-wrap').after(t);
        slk.richView.attach(t, ${q(box.marks || 'slack')});
        const v = ${at('t')};
        t.closest('.rv-wrap').remove();
        return v;
      })()`);
      await js(`(__type.replaceSync(''), 0)`);
      await page.key('w');
      await settle();
      const back = await js(at(field));
      return {
        ok: read === 0 && wide.h > high(wide, box.rests + 1) && first.length > 5 && large !== first && large === anew && back === first,
        detail: { read, widths: [wide.w, narrow?.w], first, large, anew, back },
      };
    },
  },
  {
    id: 'edge',
    name: () => 'with the cursor in it, the box\'s edge is in the colour that marks the part with the keys (haskeys.css)',
    async run(box) {
      await fresh(box);
      const e = await js(`(() => {
        const edged = [document.querySelector(${q(box.frame)}), document.querySelector(${q(box.field)})].find((el) => el && parseFloat(getComputedStyle(el).borderTopWidth) > 0);
        const probe = document.createElement('i');
        probe.style.color = 'var(--keys-mark)';
        document.body.append(probe);
        const mark = getComputedStyle(probe).color;
        probe.remove();
        return { edged: edged ? edged.tagName.toLowerCase() + (edged.id ? '#' + edged.id : '') : '', edge: edged ? getComputedStyle(edged).borderTopColor : '', mark, cursor: document.activeElement === document.querySelector(${q(box.field)}) };
      })()`);
      return { ok: e.cursor && !!e.edged && e.edge === e.mark, detail: e };
    },
  },
  {
    id: 'drawn plain',
    name: () => 'when the draw of its text fails, the box paints its own text and shows no layer over it, the fault is said once, and the next draw that goes through puts the layer back',
    async run(box) {
      await fresh(box);
      await page.type('hello *world*');
      await settle();
      const whole = await drawnNow(box);
      // The layer's next draw throws: a line cannot be put into it.
      const why = 'box-contract: this draw fails';
      const layerOf = `document.querySelector(${q(box.field)}).parentElement.querySelector(':scope > .rv-layer')`;
      await js(`(${layerOf}.insertBefore = () => { throw new Error(${q(why)}); }, 0)`);
      // The frame that draw waits for comes 400 ms late, as on a busy
      // machine: the row waits for the draw to fail, not for a time.
      await js(`(() => { const frame = window.requestAnimationFrame; window.requestAnimationFrame = (fn) => setTimeout(() => frame.call(window, fn), 400); window.__frameAgain = () => { window.requestAnimationFrame = frame; delete window.__frameAgain; }; return 0; })()`);
      await page.type(' and');
      await page.type(' more');
      await until(async () => (await drawn(box))?.paints, 3000);
      await js('(window.__frameAgain(), 0)');
      const m = await measure(box);
      const failed = await drawn(box);
      const shows = await js(`getComputedStyle(${layerOf}).visibility`);
      const said = page.consoleLines.filter((l) => l.includes(why));
      // The check's own fault is not the page's: it is taken from what "no script errors" reads.
      for (let i = page.consoleLines.length - 1; i >= 0; i--) if (page.consoleLines[i].includes(why)) page.consoleLines.splice(i, 1);
      await js(`(delete ${layerOf}.insertBefore, 0)`);
      await page.type('!');
      await settle();
      const after = await measure(box);
      const again = await drawnNow(box);
      return {
        ok: !!whole && !whole.paints && m?.value === 'hello *world* and more' && !!failed && failed.paints && shows === 'hidden' && said.length === 1
          && after?.value === 'hello *world* and more!' && asTextarea(again, after, 10),
        detail: { before: briefDrawn(whole), typed: m?.value, failed: failed && { paints: failed.paints, layer: shows }, said, after: briefDrawn(again) },
      };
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
// The rows that keep him from losing what he typed or sending what he did
// not mean to run here. The rest, how a box looks and how high it stands,
// run as box-contract-looks.mjs, which imports this file with looks set.
const { looks = false } = globalThis.boxContract || {};
const holdsHisText = (id) => /^(enter|survives|keeps|after-send|send-state|press)\b/.test(id);
const runsHere = (id) => holdsHisText(id) !== looks;
// BOX_CONTRACT_ROWS runs only the rows whose "box row" its pattern
// matches, of both files.
const only = process.env.BOX_CONTRACT_ROWS ? new RegExp(process.env.BOX_CONTRACT_ROWS) : null;
const rowsOf = (box) => [...rows, ...box.controls.map(pressRow), sendRow, ...SIZES.map(wholeRow)].filter((r) => (only ? only.test(`${box.name} ${r.id}`) : runsHere(r.id)));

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
const stale = only ? [] : known.filter((k) => runsHere(k.row) && !ran.has(`${k.box} ${k.row}`));
check('every known breach names a row that ran', !stale.length, stale);
const errors = page.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
// page-test: gate skips areas=session,composer

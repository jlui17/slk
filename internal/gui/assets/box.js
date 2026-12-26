// The message boxes: the thread's reply box here, and the channel's
// message box (channel.js), made by one function. A box sits outside
// every part, so a swap never touches its text or caret. Enter sends and
// Shift+Enter starts a new line, or Enter starts one too and ⌘ Enter
// sends, as the reader set it (enterkey.js). A send names the team, channel and
// thread the page shows, and slk refuses it when it shows another by the
// time it arrives; the page says why.
//
// A send of text alone shows at once, as the Slack app's does: the box
// empties and takes text again, and the words stand at the foot of the
// column as his own message, drawn as slk draws it and marked Sending,
// until slk shows the message itself in their place. His words stand in
// one place. A send slk did not make gives them back into the box when
// it is empty, with why as one line over the box; when the box holds
// what he typed since, they stay on the message, which says Not sent
// and has a button that puts them back and one that lets them go. A
// send nothing says the end of may have been sent: its message says so
// and keeps the words, and the box stays as it was. The page posts a
// send once, under one id, and never again by itself. A send with files
// or a slash command keeps the box as it is until slk answers.
// docs/fork.md, "A reply shows at once".
//
// A box's text is slk's own box's text for that thread or conversation
// (threadpage_draft_fork.go): what is typed here is written into slk's
// box, a few times a second at most and without waiting for an answer,
// so slk saves it as a draft as it saves the terminal's; what is typed in
// the terminal comes back in the box part. The box follows slk's box
// only while slk has taken everything typed here: a part rendered before
// the box's last write landed never replaces what was typed since. slk
// takes a write made from text the terminal changed meanwhile by keeping
// both changes, so nothing typed on either side is lost.
//
// makeBox(dock, o) runs the box in dock, the box's section (as #compose
// is). o says what differs:
//   part     the part that says where the box sends and what slk holds
//   type     the action a send posts ('reply')
//   also     the box has the "Also send to" checkbox, sent as broadcast
//   what     what a send is called in a sentence ('reply')
//   where    what the reader checks when slk's answer is lost ('thread')
// It returns { send, ready(), area, dock, ext }: ready says the box shows
// and takes text. ext is where another script adds to the box (files.js):
//   files()      the files slk's box holds, [{ name, size }], sent with
//                the text
//   adding()     why a send must wait ('' when it need not)
//   parts        functions run with each box part, (html, to), after the
//                box read it; to is where the box sends ({ key, team,
//                channel, ts }) or null
//   look()       draws the box again
//   changes      functions run after the page changed the box's text
//                (slk's box, a send that empties it, a failed send that
//                puts it back): no input event says so
// Every box made is in slk.boxes.

// draftPage names this page in its draft writes until it reloads, and
// draftChain is the last write's post: each write goes after the one
// before, so slk takes them in the order they were typed.
const draftPage = newID();
let draftChain = Promise.resolve();
// sendingRing is the mark of a message still being sent, beside the word
// Sending: the still dotted ring slk draws on its own (render.go,
// sendingMark).
const sendingRing = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>';
// writeEvery is how often a box writes into slk's box while it is typed
// in, in milliseconds: the first change goes at once.
const writeEvery = 300;

// Draft records. A box's record for a thread or conversation is
//   { to, text, base, after, seq, pending, also, typed }
// to is where it writes ({ key, team, channel, ts }); text what the box
// holds; base the text of slk's box that text was made from; after the
// seq of the write whose text base is (0: base came from the box part);
// seq the last write's number; pending the writes slk has not said it
// took, { seq, base, after, sent } (sent: its post was made; before
// that it waits in draftChain); also the "Also send to" tick; typed that
// the user typed since the last write, which tells Slack the user is
// typing (a write on leaving the box, or of text a send gave back, does
// not).
function draftRecord(to, text) {
  return { to, text, base: text, after: 0, seq: draftSeqs.get(`${to.team} ${to.key}`) || 0, pending: [], also: false, typed: false };
}
// draftSeqs is the number of this page's last write into each box: slk
// takes no write numbered at or under one it took, so a record made anew
// for a box counts on from there.
const draftSeqs = new Map();

// draftWrite writes r's text into slk's box, unless slk has it.
function draftWrite(r) {
  if (r.text === r.base) return;
  const w = { seq: ++r.seq, base: r.base, after: r.after };
  draftSeqs.set(`${r.to.team} ${r.to.key}`, r.seq);
  r.pending.push(w);
  const body = {
    type: 'draft', id: newID(), team: r.to.team, channel: r.to.channel, thread: r.to.ts,
    page: draftPage, seq: w.seq, after: w.after, base: w.base, text: r.text, typed: r.typed,
  };
  r.typed = false;
  r.base = r.text;
  r.after = w.seq;
  // Once the page is leaving (stream.js) the browser ends its requests:
  // a write whose turn comes then waits. When the page goes, the write
  // pagehide makes carries its text (box, below); when it stayed, the
  // write goes then.
  const sent = draftChain.then(async () => {
    await slk.stayed();
    w.sent = true;
    return slk.post(body);
  });
  draftChain = sent;
  // A write that never reached slk's queue is written again, with every
  // write after it, which slk will not take either. One with no answer
  // as the page leaves may be on its way all the same (the browser ended
  // the wait for its answer): it stays, and is written again only when
  // the page stayed.
  sent.then((res) => {
    if (res?.status === 202) return;
    if (res === null && slk.leaving()) slk.stayed().then(() => draftUndo(r, w));
    else draftUndo(r, w);
  });
}

// draftUndo takes w and every write after it back: the record's text is
// written again from w's base.
function draftUndo(r, w) {
  const i = r.pending.indexOf(w);
  if (i < 0) return;
  r.pending = r.pending.slice(0, i);
  r.base = w.base;
  r.after = 0;
  r.retry?.();
}

// draftSettle reads where r's writes stand from slk's ack for this page,
// { taken, applied }: a write slk took and did not apply is undone with
// every write after it.
function draftSettle(r, ack) {
  r.seq = Math.max(r.seq, ack.taken);
  draftSeqs.set(`${r.to.team} ${r.to.key}`, r.seq);
  while (r.pending.length && r.pending[0].seq <= ack.taken) {
    const w = r.pending[0];
    if (w.seq > ack.applied) return draftUndo(r, w);
    r.pending.shift();
  }
}

// draftAck is this page's ack in a box part's data-acks
// ("page:taken:applied ...").
function draftAck(acks) {
  for (const a of (acks || '').split(' ')) {
    const [page, taken, applied] = a.split(':');
    if (page === draftPage) return { taken: +taken, applied: +applied };
  }
  return { taken: 0, applied: 0 };
}

// movedCaret is where offset pos of old lands in text, as slk moves its
// own cursor (compose.movedOffset): at the end it stays at the end,
// before the change it stays, after it it moves with it, in it it goes
// to the change's end.
function movedCaret(old, text, pos) {
  if (pos === old.length) return text.length;
  const n = Math.min(old.length, text.length);
  let start = 0;
  while (start < n && old[start] === text[start]) start++;
  let end = 0;
  while (end < n - start && old[old.length - 1 - end] === text[text.length - 1 - end]) end++;
  if (pos <= start) return pos;
  if (pos >= old.length - end) return pos + text.length - old.length;
  return text.length - end;
}

slk.boxes = [];

// A message that was not sent is one the selection finds, as slk's own
// message being sent is (select.js), and while it is the selected one
// its two buttons are keys: Enter puts its words back in the box and D
// lets them go. Enter opens a thread and D deletes only on a message
// that was sent, so each key has one meaning on any message. The buttons
// name no key, so the key line must: the two hints come first after
// Move and stay in a line too narrow for all of it (stays; page.js,
// keyline), the first in fewer words than its button. unsentActs is
// what the keys do, by the message's element.
const unsentActs = new WeakMap();
const unsentAct = (msg) => (msg && unsentActs.get(msg.el)) || null;
let unsentCount = 0;
slk.action({
  name: 'put-back',
  label: 'Put a message that was not sent back in the box',
  hint: 'Put back',
  key: 'Enter',
  keyLabel: '↵',
  order: 17,
  line: 1,
  stays: true,
  group: 'On the selected message',
  applies: (msg) => !!unsentAct(msg),
  run: (msg) => unsentAct(msg).putBack(),
});
slk.action({
  name: 'dismiss-unsent',
  label: 'Dismiss a message that was not sent',
  hint: 'Dismiss',
  key: 'D',
  order: 51,
  line: 2,
  stays: true,
  group: 'On the selected message',
  applies: (msg) => !!unsentAct(msg),
  run: (msg) => unsentAct(msg).dismiss(),
});

function makeBox(dock, o) {
  const ext = { files: () => [], adding: () => '', parts: [], look: () => look(), changes: [] };
  const shell = dock.querySelector('.box');
  const area = dock.querySelector('textarea');
  const sendButton = dock.querySelector('.send');
  const sendKey = sendButton.querySelector('kbd');
  const broadcast = dock.querySelector('.also input');
  const alsoLabel = dock.querySelector('.also span:not(.chk)');
  // alsoKey is the key line's words for Alt+Enter, as slk wrote them for
  // the conversation the box sends to: the tick's words in short.
  let alsoKey = '';
  const boxNote = dock.querySelector('.note');
  if (!o.also) dock.querySelector('.also').style.display = 'none';
  const draftTag = document.createElement('span');
  draftTag.className = 'tag mine drafttag';
  draftTag.textContent = 'DRAFT';
  shell.querySelector('.rest').before(draftTag);

  // to is where the box sends: { key, team, channel, ts } (ts '' for a
  // channel); cur its draft record, which holds the box's text.
  let to = null;
  slk.writesTo(area, () => (to ? `${to.team} ${to.key}` : ''), { sends: true });
  let cur = null;
  // The records of threads and conversations the box showed and left
  // while slk had not taken all of their text, by key.
  const stashed = new Map();
  // refocus: the box had the cursor when its thread went away, as on a
  // reconnect, which shows nothing until slk feeds the page again.
  let refocus = null;
  // waiting is the id of a send with files or of a slash command on its
  // way: until slk says where it stands, the box keeps its text and Enter
  // does nothing.
  let waiting = null;
  // sends holds each send slk has not shown as sent, by id, oldest first:
  //   { id, key, team, text, also, upload, cleared }   one that waits
  //   { id, key, team, text, also, atOnce: true, again, named, state,
  //     reason, known, owed, cont, body, bound }        one shown at once
  // again: it went under the id of one nothing said the end of; named:
  // slk said where it stands; state 'sending' or 'failed'; known: slk
  // said it failed (else nothing says how it ended); owed: a failed
  // one's words stand on its message in the thread (else they are in
  // the box or in slk's draft, and the reason is the line over the box);
  // cont: it stands under no name, continuing his run; body: its words
  // as slk draws them, null until the page has them; bound: the timer
  // that ends its wait for slk to name it.
  const sends = new Map();
  // A box is one conversation or thread of one workspace: the same
  // channel id in another workspace is another box.
  const same = (a, b) => !!a && !!b && a.key === b.key && a.team === b.team;
  const at = (t) => `${t.team} ${t.key}`;
  // sentAway is the words of sends that went after all while the page
  // showed another box: they leave their box when it is shown again.
  let sentAway = [];
  // unanswered is the send nothing said the end of: slk may have taken
  // it. Sent again unchanged it goes under the same id, which slk takes
  // once.
  let unanswered = null;
  // slkBox is slk's box for the thread the box shows, as the last box
  // part said.
  let slkBox = '';
  let blocked = '';
  let failure = '';
  // hold says why slk takes no writes into its box now; timer is the
  // next write, waiting for writeEvery to pass since the last.
  let hold = '';
  let timer = null;
  let lastWrite = 0;
  // composing: an input method is building text in the box. What it
  // builds is written once it ends, and slk's text waits until then
  // (followLater), since changing the text ends the composition.
  let composing = false;
  let followLater = null;

  // The box's part: where a send goes, what slk's box holds for it, and
  // where this page's writes into it stand.
  slk.part(o.part, (html) => {
    const state = html.firstElementChild?.dataset || {};
    const key = state.thread || '';
    // The same conversation in another workspace is another box.
    slkBox = state.draft || '';
    if (key !== (to?.key || '') || (key && (state.team || '') !== to.team)) show(state, key);
    if (to) follow(state);
    // Words that are in the box are owed no more, however they came there.
    for (const s of sends.values()) if (s.owed && same(s, to) && holds(area.value, s.text)) s.owed = false;
    store();
    blocked = (to && state.blocked) || '';
    area.disabled = blocked !== '';
    for (const f of ext.parts) f(html, to);
    tell();
  });

  // Writing: while the box has the cursor, the key line names its keys.
  slk.mode({
    group: 'Write',
    active: () => document.activeElement === area,
    hints: () => writing(false),
    all: () => writing(true),
  });
  // writing is the box's keys: the key line's, or with all every key
  // All keys lists.
  function writing(all) {
    return [
      ...slk.enterKey.hints('Send', () => send(), all),
      // Esc before the two the box has buttons for: a narrow line drops
      // hints from its end.
      { keys: ['Esc'], label: 'Stop writing', run: () => area.blur() },
      { keys: ['@'], label: 'Mention', run: () => slk.complete(area, 'mention') },
      { keys: [':'], label: 'Emoji', run: () => slk.complete(area, 'emoji') },
      // slk's Alt+Enter: the reply goes to the channel too, the tick
      // left as it is. Not with files, which go to the thread only.
      ...(o.also && alsoKey && !ext.files().length ? [{ keys: ['Alt+↵'], label: alsoKey, run: () => send(true) }] : []),
    ];
  }

  // On one of the box's buttons the line names what Enter does there, as
  // a form's does (forms.js); on the tick, Space. Tab from Send, the
  // last, leaves the box. The box is open over the page while the cursor
  // is on a button, and Esc closes it: a narrow line keeps that Esc
  // (keepsEsc; page.js, keyline).
  slk.mode({
    keepsEsc: true,
    active: () => shell.contains(document.activeElement) && document.activeElement !== area,
    hints: () => {
      const on = document.activeElement;
      const press = on === broadcast ? { keys: ['Space'], label: alsoLabel.textContent } : { keys: ['↵'], label: on.getAttribute('aria-label') || on.firstChild?.textContent.trim() || '' };
      return [press, { keys: ['Tab'], label: on === sendButton ? 'Leave the box' : 'Next button' }, { keys: ['Esc'], label: 'Stop writing', run: () => on.blur() }];
    },
  });

  // show points the box at another thread or conversation, or at none.
  // One the box has no text of its own for shows what slk's box holds.
  function show(state, key) {
    if (cur) leave();
    // Setting the box's text ends a composition in it, with no
    // compositionend: what it built stays with the box it was for
    // (leave), and the box shown now is not composing.
    composing = false;
    followLater = null;
    to = null;
    cur = null;
    failure = '';
    if (!key) {
      if (document.activeElement === area) refocus = slk.keep(area);
      dock.hidden = true;
      return;
    }
    dock.hidden = false;
    const [channel, ts] = key.split('/');
    to = { key, team: state.team || '', channel, ts };
    cur = stashed.get(at(to)) || draftRecord(to, state.draft || '');
    stashed.delete(at(to));
    cur.retry = retry;
    area.value = cur.text;
    broadcast.checked = cur.also;
    fit();
    alsoLabel.textContent = state.also || '';
    alsoLabel.title = state.also || '';
    alsoKey = state.alsoKey || '';
    if (state.placeholder) {
      placeholderWords = state.placeholder;
      area.placeholder = state.placeholder;
      area.setAttribute('aria-label', state.placeholder);
      fitPlaceholder();
    }
    refocus?.back();
    refocus = null;
    // A failed send of this box's kept over a reload (store).
    if (!unnamed(to)) giveBack(to);
    // One that went after all while another box showed (takeOut).
    for (const w of sentAway) {
      if (!same(w, to) || !holds(area.value, w.text)) continue;
      cur.typed = false;
      setText(without(area.value, w.text));
      schedule();
    }
    sentAway = sentAway.filter((w) => !same(w, to));
  }

  // leave writes what slk has not taken of the box it leaves at once, and
  // keeps its record until slk took it all. The words of a failed send
  // he did not put back go with it, over what he typed since (fold).
  function leave() {
    clearTimeout(timer);
    timer = null;
    cur.also = broadcast.checked;
    cur.retry = null;
    cur.typed = false;
    fold(cur);
    store();
    if (!hold && !unnamed(cur.to)) draftWrite(cur);
    if (cur.pending.length || cur.text !== cur.base || cur.also || unnamed(cur.to)) stashed.set(at(cur.to), cur);
  }

  // follow reads slk's box from the part: once slk has taken everything
  // typed here, the box shows what slk's box holds.
  function follow(state) {
    draftSettle(cur, draftAck(state.acks));
    hold = state.hold || '';
    if (composing) {
      followLater = state;
      return;
    }
    // A send slk has not named may still hold its text in slk's box:
    // the box it left stays empty until slk says.
    if (cur.pending.length || unnamed(cur.to)) return;
    if (area.value !== cur.base) {
      schedule();
      return;
    }
    const text = state.draft || '';
    if (text !== area.value) setText(text);
    cur.base = text;
    cur.after = 0;
  }

  // setText puts text in the box, keeping each end of the selection (or
  // the caret) by the text it was at.
  function setText(text) {
    const old = area.value;
    const { selectionStart: a, selectionEnd: b, selectionDirection: dir } = area;
    area.value = text;
    cur.text = text;
    slk.caret(area, movedCaret(old, text, a), movedCaret(old, text, b), dir);
    fit();
    for (const f of ext.changes) f();
  }

  // schedule writes the box into slk's box once writeEvery has passed
  // since the last write; a write held back waits for the part to say
  // slk takes writes again. What is typed behind a send slk has not
  // named waits for slk to name it (named): written before, slk would
  // take it for a change to the text the send left in its box.
  function schedule() {
    if (timer || !cur || hold || cur.text === cur.base || unnamed(cur.to)) return;
    timer = setTimeout(() => {
      timer = null;
      if (!cur || hold || unnamed(cur.to)) return;
      lastWrite = Date.now();
      draftWrite(cur);
    }, Math.max(0, lastWrite + writeEvery - Date.now()));
  }

  // retry writes again a second after a write that never reached slk.
  function retry() {
    setTimeout(schedule, 1000);
  }

  // held and keep read and write what the box of t ({ key, team }) holds,
  // { text, also }, whether the page shows it now or not; what keep
  // changes is written into slk's box.
  function held(t) {
    if (same(t, to)) return { text: area.value, also: broadcast.checked };
    return stashed.get(at(t)) || { text: '', also: false };
  }

  function keep(t, text, also) {
    if (same(t, to)) {
      cur.typed = false;
      setText(text);
      broadcast.checked = also;
      schedule();
      return;
    }
    const r = stashed.get(at(t));
    if (!r) return;
    r.text = text;
    r.also = also;
    r.typed = false;
    draftWrite(r);
  }

  // send posts the box's text and files; alsoNow sends a reply to the
  // channel too, as slk's Alt+Enter does. Files go to the thread only, as
  // slk's upload sends them whatever the tick or Alt says: the tick greys
  // while the box holds files.
  async function send(alsoNow = false) {
    if (waiting || !to || area.disabled) return;
    const text = area.value;
    const files = ext.files();
    if (!text.trim() && !files.length) return;
    if (ext.adding()) {
      failure = ext.adding();
      tell();
      return;
    }
    const target = to;
    const also = !files.length && (broadcast.checked || alsoNow);
    const again = same(unanswered, target) && unanswered.text === text;
    const id = again ? unanswered.id : newID();
    unanswered = null;
    // A send from this box takes away the line over it: the reason of an
    // earlier one whose words went back into the box.
    for (const old of [...sends.values()]) if (same(old, target) && old.state === 'failed' && !old.owed) sends.delete(old.id);
    // Text alone shows at once. Files upload first, and a slash command
    // is run, not posted (slk.movesPlace): those keep the box until slk
    // answers.
    const atOnce = !files.length && !slk.movesPlace({ type: o.type, text });
    if (!atOnce) {
      waiting = id;
      area.readOnly = true;
    }
    failure = '';
    tell();
    // slk sends what its box holds: the box writes its text there first.
    cur.text = text;
    clearTimeout(timer);
    timer = null;
    if (!hold) draftWrite(cur);
    // Send says the wait itself (the message marked Sending, or "Sending"
    // on the button) and takes his next words at once: the page's sign is
    // not on it and does not hold it back (on: null, pending.js).
    const posted = slk.post({
      type: o.type, id, team: target.team, channel: target.channel, thread: target.ts,
      text, ...(o.also ? { broadcast: also } : {}), files,
    }, { after: draftChain, field: area, on: null });
    if (atOnce) {
      // The page itself refuses some sends before they leave it (the
      // first from a box slk gave another place to send to, slk gone):
      // that answer is here already, and the box keeps its text, as it
      // does for one that waits.
      const early = await Promise.race([posted, Promise.resolve()]);
      if (!early) return shownAtOnce({ id, key: target.key, team: target.team, text, also, again }, posted);
    }
    const res = await posted;
    if (res?.status === 202) {
      sends.set(id, { id, text, also, key: target.key, team: target.team, cleared: false, upload: files.length > 0 });
      // His message goes to the foot of its column, as Slack's does: the
      // column goes to its end, however far up he had read, and follows.
      if (same(target, to)) slk.toEnd(stream);
      // Where it stands may have reached the page before this answer did.
      slk.track(id, (state, reason, _, lost) => {
        settle(id, state, reason, lost);
        tell();
      });
      return;
    }
    waiting = null;
    area.readOnly = false;
    // The page's own refusal (0) says in its own sentence that nothing
    // was sent. slk's refusal of a send says Not sent. before its words
    // (a slash command is run, not sent). Any other answer leaves the
    // end unknown, as for a send shown at once (refusals).
    const refused = !!res?.text && refusals.has(res.status);
    if (!refused) unanswered = { id, key: target.key, team: target.team, text };
    const why = !refused ? unknownEnd : res.status === 0 || !(atOnce || files.length) ? res.text : `Not sent. ${res.text}`;
    // The page may show another one by now; the note is about this one.
    if (same(target, to)) failure = why;
    tell();
  }

  // slk draws a message he has just sent before slk shows it. The box
  // asks slk how its text will read (slk.readsAs, draftpreview.js: the
  // preview's ask, which reads and changes nothing of slk's) on each
  // change of a text of up to askEach characters, one ask at a time, and
  // of a longer one once the typing rests: an ask holds slk's loop
  // longer the longer the text (threadpage_draftpreview_fork_test.go
  // measures it). drawing is the newest answer.
  const askEach = 1000;
  const askRest = 150;
  // drawWait is how long a send whose words slk has not drawn yet waits
  // for the drawing before it shows them plain.
  const drawWait = 100;
  let drawing = null; // { to, text, html }
  let asking = false;
  let askAgain = false;
  let askTimer = 0;
  const drawable = (text) => text.trim() !== '' && !ext.files().length && !slk.movesPlace({ type: o.type, text });
  async function askNow() {
    clearTimeout(askTimer);
    if (!to || !slk.readsAs || !drawable(area.value)) return;
    if (asking) {
      askAgain = true;
      return;
    }
    const t = to;
    const text = area.value;
    if (same(drawing?.to, t) && drawing.text === text) return;
    asking = true;
    const html = await slk.readsAs(t, text);
    asking = false;
    if (html !== null) drawing = { to: t, text, html };
    if (askAgain) {
      askAgain = false;
      askNow();
    }
  }
  function askSoon() {
    clearTimeout(askTimer);
    if (area.value.length <= askEach) askNow();
    else askTimer = setTimeout(askNow, askRest);
  }
  // plainBody is text as slk draws a message with no marks in it: what a
  // send shows when slk's drawing of it did not come in time.
  function plainBody(text) {
    const el = document.createElement('p');
    el.textContent = text;
    return el.outerHTML.replace(/\n/g, '<br>');
  }
  // What a send of text says when nothing says how it ended: the post
  // got no answer of slk's, slk took it and never named it, or slk will
  // never name it again (settleLost, page.js). One sentence for all
  // three, and never "Not sent".
  const unknownEnd = `slk can't tell whether this was sent. Look for it in the ${o.where} before you send it again.`;
  // The answers slk's own handler gives a post it does not queue
  // (actions.go), and the page's own refusal (0): with words, the send
  // was refused. Any other answer came from what stands before slk.
  const refusals = new Set([0, 400, 403, 415, 503]);

  // shownAtOnce shows a send of text alone as his message while its post
  // is on its way (posted): the box empties and takes text again. slk
  // empties its own box as it takes the send, so the box's record is the
  // empty box's from here, and its next write goes behind the send in
  // slk's queue (draftChain).
  async function shownAtOnce(s, posted) {
    // A send under the id of one nothing said the end of takes its place.
    sends.delete(s.id);
    const run = within.firstElementChild?.dataset.runUntil || 0;
    Object.assign(s, {
      atOnce: true, named: false, state: 'sending', reason: '', known: true, owed: false,
      // It continues his run where slk's own message will: after a send
      // of his still on its way, or while slk's last message there is
      // his and recent (data-run-until, render.go).
      cont: [...sends.values()].some((x) => same(x, s) && x.state === 'sending') || Date.now() / 1000 < run,
      body: same(drawing?.to, s) && drawing.text === s.text ? drawing.html : null,
    });
    sends.set(s.id, s);
    if (s.body === null) {
      const asked = slk.readsAs ? slk.readsAs(to, s.text) : Promise.resolve(null);
      Promise.race([asked, new Promise((end) => setTimeout(end, drawWait, null))]).then((html) => {
        s.body = html ?? plainBody(s.text);
        draw();
      });
    }
    draftChain = posted;
    cur.base = '';
    cur.after = 0;
    cur.typed = false;
    setText('');
    broadcast.checked = false;
    draw();
    slk.toEnd(stream);
    // slk may name the send before its post answers: it is followed from
    // here, so the page's copy leaves when slk's own message comes.
    slk.track(s.id, (state, reason, _, lost) => {
      settle(s.id, state, reason, lost);
      tell();
    });
    const res = await posted;
    const waits = () => sends.get(s.id) === s && !s.named;
    if (!waits()) return;
    // slk queued it (202): it names it in a commit. One whose slk
    // started again, or let go of what it said of it, ends as unknown
    // through settle (lost; settleLost, page.js). One no slk names, with
    // no other slk in sight (slk stopped and stays gone, or never took
    // it from its queue), says the same once slk.unnamedWait has passed.
    // A refusal in slk's words is slk's. Any other answer (none, or one
    // from what stands before slk) leaves the end unknown: slk may still
    // have it, and says so if it does.
    if (res?.status === 202) s.bound = setTimeout(() => waits() && fail(s, unknownEnd, false), slk.unnamedWait);
    else if (res?.text && refusals.has(res.status)) fail(s, res.text, true);
    else fail(s, unknownEnd, false);
    tell();
  }

  // settle follows a send of this box's to where slk says it stands.
  // One that waited: shown as sending, its text leaves the box, as it
  // left slk's; refused or failed, its text comes back. One shown at
  // once: slk's own message takes the place of the page's in the commit
  // that names it (draw), and refused or failed it says why (fail).
  function settle(id, state, reason, lost = false) {
    const s = sends.get(id);
    if (!s) return;
    if (s.atOnce) {
      // lost: slk will never say how it ended (settleLost, page.js). That
      // is an unknown end, as one whose post got no answer, in the same
      // words.
      if (state === 'refused' || state === 'failed') return fail(s, lost ? unknownEnd : reason || `The ${o.what} was not sent.`, !lost);
      clearTimeout(s.bound);
      const first = !s.named;
      // slk has one nothing said the end of: it went. Its words, where
      // the page put them back, leave again (takeOut).
      if (s.state === 'failed' && !s.known) {
        if (unanswered?.id === id) unanswered = null;
        if (!s.owed) takeOut(s);
      }
      // Sent again under the id of one nothing said the end of, slk may
      // have had it all along: it then left its box as it was, with the
      // words the page gave back in it. They were sent, so the record is
      // written from that box, and they leave it.
      if (first && s.again && same(s, to) && slkBox === s.text && !cur.pending.length) {
        cur.base = slkBox;
        cur.after = 0;
      }
      Object.assign(s, { named: true, state: 'sending', owed: false });
      if (state === 'done') sends.delete(id);
      if (first) named(s);
      store();
      draw();
      return;
    }
    // Files keep the box as it is, text and all, until Slack has every
    // one, as slk's box keeps them: slk empties it only then.
    if (s.upload && state === 'pending') return;
    if (waiting === id) {
      waiting = null;
      area.readOnly = false;
    }
    if (state === 'pending' || state === 'done') {
      if (!s.cleared && held(s).text === s.text) {
        // slk emptied its box as it took the send: the empty box is
        // slk's, with nothing to write.
        const r = same(s, to) ? cur : stashed.get(at(s));
        if (r) {
          r.base = '';
          r.after = 0;
        }
        keep(s, '', false);
      }
      s.cleared = true;
      if (state === 'done') sends.delete(id);
      return;
    }
    sends.delete(id);
    // slk emptied its own box when it took the send, so the text comes
    // back, written into slk's box again, with its "Also send to". A
    // slash command that fails puts its text back in slk's empty box
    // itself, and the box part may have brought it here first.
    const now = held(s);
    if (s.cleared && now.text !== s.text) {
      keep(s, now.text ? `${s.text}\n${now.text}` : s.text, s.also || now.also);
    }
    // A send with files that was not made says so before the reason; a
    // slash command was run, not sent. One slk will never name again
    // (lost) may have gone through: its words say so, and sent again
    // unchanged it goes under its own id.
    if (lost) unanswered = { id, key: s.key, team: s.team, text: s.text };
    if (same(s, to)) failure = !reason ? `The ${o.what} was not sent.` : s.upload && !lost ? `Not sent. ${reason}` : reason;
  }

  // unnamed says a send of t's box shown at once has no word from slk
  // yet: slk's box may still hold its text. Until slk names it the box
  // writes nothing there and takes nothing from there (schedule, leave,
  // follow).
  function unnamed(t) {
    for (const s of sends.values()) if (s.atOnce && !s.named && same(s, t)) return true;
    return false;
  }

  // named: slk said where a send of t's box stands. Once it has said so
  // of every one, the words of those slk did not send go back (giveBack)
  // and what he typed since is written.
  function named(t) {
    if (unnamed(t)) return;
    giveBack(t);
    if (same(t, to)) schedule();
    else if (stashed.has(at(t))) draftWrite(stashed.get(at(t)));
  }

  // fail: s was not sent (known: slk said so), or nothing says whether it
  // was (the post got no answer, or slk never named it). One slk did not
  // send gives its words back (giveBack). One of unknown end keeps them
  // on its message, the box as it was: the words back in the box under
  // "it may have been sent" are one Enter from a second message. Sent
  // again unchanged all the same, it goes under its own id, which slk
  // takes once; once slk says it was not sent, the next send is a new
  // one.
  function fail(s, reason, known) {
    clearTimeout(s.bound);
    Object.assign(s, { named: true, state: 'failed', reason, known, owed: s.state === 'failed' ? s.owed : true });
    if (!known) unanswered = { id: s.id, key: s.key, team: s.team, text: s.text };
    else if (unanswered?.id === s.id) unanswered = null;
    named(s);
    store();
    draw();
  }

  // holds says text has words as whole lines of its own; without is text
  // with those lines taken out.
  const holds = (text, words) => `\n${text}\n`.includes(`\n${words}\n`);
  function without(text, words) {
    const t = `\n${text}\n`;
    const i = t.indexOf(`\n${words}\n`);
    return i < 0 ? text : (t.slice(0, i) + t.slice(i + words.length + 1)).slice(1, -1);
  }

  // giveBack puts the words of the sends of t's box that slk did not
  // send where he finds them, once slk has named every send of that box,
  // so nothing of the page's is on its way to slk's box. A thread the
  // page does not show: into slk's draft for it (fold). The box he sees,
  // empty: into the box, which is slk's box when that still holds them
  // (a send slk refused left its box as it was). The box holding what he
  // typed since: they stay on the message, with the button that puts
  // them back.
  function giveBack(t) {
    const failed = [...sends.values()].filter((s) => same(s, t) && s.state === 'failed' && s.owed && s.known);
    if (!failed.length) return;
    if (!same(t, to)) {
      const [channel, ts] = t.key.split('/');
      const r = stashed.get(at(t)) || draftRecord({ key: t.key, team: t.team, channel, ts }, '');
      fold(r);
      store();
      draftWrite(r);
      if (r.pending.length) stashed.set(at(t), r);
      return;
    }
    // With no write on its way, slk's box holds what the part says: the
    // record is written from that.
    if (!cur.pending.length) {
      cur.base = slkBox;
      cur.after = 0;
    }
    // The box is his to keep typing in. It takes the words when it is
    // empty, and when all it holds is the words of failed sends before
    // these, given back and not changed since: these go under them, in
    // the order he sent them.
    const there = failed.filter((s) => holds(slkBox, s.text));
    const head = givenBack();
    if (area.value === '' || (area.value === head && !there.length)) {
      cur.typed = false;
      setText([there.length ? slkBox : head, ...failed.filter((s) => !there.includes(s)).map((s) => s.text)].filter(Boolean).join('\n'));
      if (failed.some((s) => s.also)) broadcast.checked = true;
    }
    for (const s of failed) if (holds(area.value, s.text)) s.owed = false;
    schedule();
    store();
  }

  // givenBack is the words at the top of the box that failed sends left
  // there, in the order he sent them and as far as they still stand
  // there unchanged: those sent before s, or all of them.
  function givenBack(s) {
    const all = [...sends.values()];
    let head = '';
    for (const x of inBox()) {
      if (s && all.indexOf(x) > all.indexOf(s)) break;
      const next = head ? `${head}\n${x.text}` : x.text;
      if (area.value !== next && !area.value.startsWith(`${next}\n`)) break;
      head = next;
    }
    return head;
  }

  // putBack is the button on a failed send whose words stand on it: they
  // go into the box over what he typed since, under the words of the
  // failed sends before it that the box holds, and its message leaves
  // the thread: the reason is the line over the box from here.
  function putBack(s) {
    if (!same(s, to)) return;
    cur.typed = false;
    const head = givenBack(s);
    setText([head, s.text, area.value.slice(head.length).replace(/^\n/, '')].filter(Boolean).join('\n'));
    if (s.also) broadcast.checked = true;
    s.owed = false;
    schedule();
    store();
    draw();
    slk.cursor(area);
  }

  // dismiss lets a failed send go, with its words when they stand on it.
  // One of unknown end sent again unchanged still goes under its id.
  // His keys, when they are on its message, go on to the message that
  // takes its place (select.js): the press is his, and so is where it
  // leaves his keys.
  function dismiss(s) {
    slk.selectInPlaceOf(drawn.get(s.id)?.el);
    sends.delete(s.id);
    store();
    draw();
  }

  // takeOut: s went after all, though nothing had said so. Its words,
  // where the page put them back and he has not changed them, leave
  // again: in the box they are one Enter from a second message. A box
  // the page does not show loses them when it shows again (show).
  function takeOut(s) {
    if (!same(s, to)) {
      sentAway.push({ key: s.key, team: s.team, text: s.text });
      return;
    }
    if (!holds(area.value, s.text)) return;
    cur.typed = false;
    setText(without(area.value, s.text));
    schedule();
  }

  // fold puts the words that stand on the failed sends of r's box at the
  // top of r, its record, over what he typed since: the box is being left
  // (leave) or is not shown (giveBack), and r's next write saves them as
  // slk's draft; the reason is the line over that box when he is back.
  // One of unknown end keeps its words and its warning on its message
  // through that, except all: the page is going away (pagehide), and what
  // a message of the page's holds goes with it.
  function fold(r, all = false) {
    const failed = [...sends.values()].filter((s) => same(s, r.to) && s.state === 'failed' && s.owed && (all || s.known));
    if (!failed.length) return;
    for (const s of failed) s.owed = false;
    const text = [...failed.map((s) => s.text), r.text].filter(Boolean).join('\n');
    if (r === cur) setText(text);
    else r.text = text;
  }

  // store keeps the failed sends for a page that loads again in this tab
  // (sessionStorage): the write a page makes as it goes away (pagehide)
  // may never reach slk, so that write does not change what is kept.
  // Loaded again, one whose words slk's draft has by then is the line
  // over its box, and any other stands in its thread with its buttons.
  // Where the browser refuses its storage they stand until a reload.
  const storeKey = `slk.unsent.${o.type}`;
  function store() {
    const kept = [...sends.values()].filter((s) => s.state === 'failed').map(({ id, key, team, text, also, reason, known, owed, cont, body }) => ({ id, key, team, text, also, reason, known, owed, cont, body }));
    try {
      if (kept.length) sessionStorage.setItem(storeKey, JSON.stringify(kept));
      else sessionStorage.removeItem(storeKey);
    } catch {
      // No storage, as above.
    }
  }
  function stored() {
    try {
      return JSON.parse(sessionStorage.getItem(storeKey)) || [];
    } catch {
      return [];
    }
  }

  // says is what the line over the box says of a failed send whose
  // words are in the box: "Not sent." before slk's reason, and the words
  // of an unknown end as they are. On its own message the label where
  // Sending was says the state, and the line under the words starts with
  // the cause (unsentEl).
  const says = (s) => (s.known ? `Not sent. ${s.reason}` : s.reason);

  // The line over the box: the reason of a failed send whose words are
  // in the box, until his next send from it or his Dismiss.
  const said = document.createElement('div');
  said.className = 'box-said';
  said.hidden = true;
  said.innerHTML = '<p class="note" data-kind="failed" role="status"></p><button type="button" class="btn dismiss">Dismiss</button>';
  shell.before(said);
  const inBox = () => (to ? [...sends.values()].filter((s) => s.state === 'failed' && !s.owed && same(s, to)) : []);
  // Dismiss leaves the cursor in the box, as the box's own buttons do.
  said.lastChild.addEventListener('mousedown', (e) => e.preventDefault());
  said.lastChild.addEventListener('click', () => {
    for (const s of inBox()) sends.delete(s.id);
    store();
    draw();
    slk.cursor(area);
  });

  // draw shows, under the messages slk drew, each send of this thread's
  // that slk does not show: one on its way that slk has not named, and
  // one that failed whose words stand on it. slk's own message (a
  // placeholder marked Sending, render.go) comes in the commit that
  // names the send, and the page's leaves in that commit: its place is
  // taken by the same words, drawn by the same renderer.
  const within = dock.closest('.col').querySelector('.stream-in');
  const stream = within.closest('.stream');
  const unsent = document.createElement('div');
  unsent.className = 'unsent-msgs';
  const drawn = new Map(); // a send's id -> { el, look }
  function draw() {
    const last = inBox().at(-1);
    said.hidden = !last;
    if (said.firstChild.textContent !== (last ? says(last) : '')) said.firstChild.textContent = last ? says(last) : '';
    const msgs = within.firstElementChild;
    const here = to && msgs?.dataset.thread === to.key && (msgs.dataset.team || '') === to.team;
    const list = here ? [...sends.values()].filter((s) => s.atOnce && same(s, to) && s.body !== null && (s.state === 'failed' ? s.owed : !s.named)) : [];
    for (const id of [...drawn.keys()]) if (!list.some((s) => s.id === id)) drawn.delete(id);
    // One that continued his run stands under no name only while what
    // stands over it is his: slk's newest message here, or the page's
    // message before it. Someone else's message that came since, or the
    // message over it gone into the box, gives it its name.
    const his = here && !![...msgs.children].findLast((el) => el.matches('.msg'))?.classList.contains('own');
    const els = list.map((s, n) => {
      const cont = s.cont && (n > 0 || his);
      const look = [s.state, s.reason, s.body, cont].join('\n');
      if (drawn.get(s.id)?.look !== look) drawn.set(s.id, { look, el: unsentEl(s, msgs.dataset.you || '', cont) });
      return drawn.get(s.id).el;
    });
    if (!els.length) {
      unsent.remove();
      return;
    }
    if (els.length !== unsent.children.length || els.some((el, n) => el !== unsent.children[n])) unsent.replaceChildren(...els);
    if (unsent.previousElementSibling !== msgs) msgs.after(unsent);
  }
  // unsentEl is one such send as a message: slk's own markup for a
  // message of his being sent (render.go), its body slk's drawing of the
  // words. A failed one keeps that shape: where Sending was it says Not
  // sent (No answer when nothing says how it ended) beside the warning's
  // shape, the cause stands under the words, and under that its two
  // buttons. It is an article with an id, as slk's messages are, so the
  // selection finds it (unsentActs), and while it is the selected one
  // the key line names the two buttons' keys: the buttons carry no key,
  // so nothing in the message moves when it is selected. One on its way
  // is no article: it is there for a moment, and slk's own takes its
  // place under another id.
  const warning = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.7v4M8 11.1v.3"/></svg>';
  function unsentEl(s, you, cont) {
    const failed = s.state === 'failed';
    const el = document.createElement(failed ? 'article' : 'div');
    el.className = `msg own pending unsent${cont ? ' cont' : ''}${failed ? ' failed' : ''}`;
    if (failed) {
      s.n ||= ++unsentCount;
      el.id = `${within.id === 'channel' ? 'c' : 'm'}-local:unsent-${s.n}`;
      unsentActs.set(el, { putBack: () => putBack(s), dismiss: () => dismiss(s) });
    }
    const mark = failed ? `<span class="time sending notsent">${warning}${s.known ? 'Not sent' : 'No answer'}</span>` : `<span class="time sending">${sendingRing}Sending</span>`;
    el.innerHTML = `${mark}<div class="main">${cont ? '' : '<div class="who"><span class="name"></span></div>'}<div class="body"></div></div>`;
    if (!cont) el.querySelector('.name').textContent = you;
    el.querySelector('.body').innerHTML = s.body;
    if (!failed) return el;
    const foot = document.createElement('div');
    foot.className = 'unsent-foot';
    foot.innerHTML = '<p class="note" data-kind="failed" role="status"></p><div class="unsent-acts"><button type="button" class="btn putback">Put back in the box</button><button type="button" class="btn dismiss">Dismiss</button></div>';
    foot.firstChild.textContent = s.reason;
    // A press on either leaves the cursor where it is.
    foot.addEventListener('mousedown', (e) => e.preventDefault());
    foot.querySelector('.putback').addEventListener('click', () => putBack(s));
    foot.querySelector('.dismiss').addEventListener('click', () => dismiss(s));
    el.querySelector('.main').append(foot);
    return el;
  }
  // The messages are drawn again after every part: slk's own message
  // for a send is in the thread part of the commit that names it.
  slk.marks.push({ clear() {}, apply: draw });

  // A failed send the tab kept over a reload. One nothing said the end
  // of is followed again: slk may name it yet.
  for (const r of stored()) {
    const s = { ...r, id: r.id || newID(), atOnce: true, named: true, state: 'failed', owed: r.owed !== false, body: r.body ?? plainBody(r.text) };
    sends.set(s.id, s);
    if (s.known) continue;
    unanswered = { id: s.id, key: s.key, team: s.team, text: s.text };
    slk.track(s.id, (state, reason, _, lost) => {
      settle(s.id, state, reason, lost);
      tell();
    });
  }

  // tell says under the box why it takes nothing, why the last send
  // failed, or why what is typed here waits to reach slk's box.
  function tell() {
    boxNote.textContent = blocked || failure || hold;
    boxNote.dataset.kind = blocked || (!failure && hold) ? 'blocked' : failure ? 'failed' : '';
    look();
  }

  // look draws the box resting, resting with a draft (its first line and
  // a DRAFT tag), writing (it has the keyboard) or off, and Send ready
  // once there is text to send, or saying Sending until slk answers a
  // send.
  function look() {
    // Writing is the cursor anywhere in the box: on its buttons too, so
    // Tab from the text reaches them.
    const focused = shell.contains(document.activeElement);
    const n = ext.files().length;
    shell.classList.toggle('off', area.disabled);
    shell.classList.toggle('on', !area.disabled && focused);
    shell.classList.toggle('draft', !area.disabled && !focused && (area.value !== '' || n > 0));
    sendButton.classList.toggle('ready', (area.value.trim() !== '' || n > 0) && !waiting);
    // What the key sends is said on Send: an upload cannot be taken back.
    const files = n === 1 ? '1 file' : `${n} files`;
    sendButton.firstChild.textContent = waiting ? 'Sending ' : !n ? 'Send ' : area.value.trim() ? `Send with ${files} ` : `Send ${files} `;
    sendKey.hidden = !!waiting;
    broadcast.disabled = n > 0;
    alsoLabel.parentElement.classList.toggle('no-files', n > 0);
  }

  // fitPlaceholder shows the placeholder on one line: all of its words
  // where the field has room for them, else as many as fit, cut at a
  // word's end, and an ellipsis. The aria-label keeps them all. The
  // stylesheet keeps it to one line (page.css); the words are measured
  // in the field's own type.
  let placeholderWords = '';
  const ruler = document.createElement('canvas').getContext('2d');
  function fitPlaceholder() {
    if (!placeholderWords || !area.clientWidth) return;
    const cs = getComputedStyle(area);
    const room = area.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1;
    ruler.font = slk.canvasFont(cs);
    ruler.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
    const fits = (text) => ruler.measureText(text).width <= room;
    const words = placeholderWords.split(' ');
    let n = words.length;
    const cut = () => `${words.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
    let text = placeholderWords;
    if (!fits(text)) {
      n--;
      while (n > 1 && !fits(cut())) n--;
      text = cut();
    }
    if (area.placeholder !== text) area.placeholder = text;
  }

  // fit grows the box with its text, up to the height the stylesheet
  // allows. Its height changes only inside slk.fitToText, which notes
  // the streams' places first: a height given back before that note
  // lays the stream out taller, and the note takes the scroll the
  // browser pulled into range as the place of a reader just above the
  // end.
  function fit() {
    look();
    if (!shell.clientWidth) return;
    if (shell.classList.contains('draft')) {
      area.style.height = ''; // one line, as the stylesheet sets it
      return;
    }
    slk.fitToText(area);
  }

  area.addEventListener('keydown', (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    // Alt+Enter sends as it always did, alone or with ⌘ or Ctrl, to the
    // channel too from the reply box; any other Enter is the setting's
    // (enterkey.js).
    const alt = e.key === 'Enter' && e.altKey && !e.shiftKey;
    if (alt || slk.enterKey.sends(e)) {
      e.preventDefault();
      send(alt && o.also);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      area.blur();
    }
  });
  // A box in a column the frame hides has no size to fit to: it fits
  // when the column shows, and when its width changes.
  let width = 0;
  new ResizeObserver(() => {
    if (shell.clientWidth === width) return;
    width = shell.clientWidth;
    if (width) fit();
    fitPlaceholder();
  }).observe(shell);
  area.addEventListener('input', (e) => {
    fit();
    // An input not composing says any composition ended, heard or not.
    if (!e.isComposing) composing = false;
    if (e.isComposing || composing) return;
    if (cur) {
      cur.text = area.value;
      cur.typed = true;
    }
    schedule();
  });
  area.addEventListener('compositionstart', () => {
    composing = true;
  });
  area.addEventListener('compositionend', () => {
    composing = false;
    if (!cur) return;
    cur.text = area.value;
    cur.typed = true;
    const state = followLater;
    followLater = null;
    if (state) follow(state);
    schedule();
  });
  shell.addEventListener('focusin', () => slk.afterPress(fit));
  // The cursor going on to another part of the box is no leaving: the
  // box folded now would hide the button it goes to.
  shell.addEventListener('focusout', (e) => shell.contains(e.relatedTarget) || slk.afterPress(fit));
  // Esc on one of the box's buttons leaves the box, as Esc in its text.
  shell.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.target === area || e.defaultPrevented) return;
    e.preventDefault();
    e.target.blur();
  });
  // A click anywhere on the box writes in it; the checkbox and Send take
  // their click without taking the cursor out of the box.
  shell.addEventListener('mousedown', (e) => {
    if (area.disabled || e.target === area) return;
    e.preventDefault();
    slk.cursor(area);
  });
  // The checkbox's label ticks it here: left to the browser, the label's
  // click puts the cursor on the checkbox, out of the box.
  alsoLabel.parentElement.addEventListener('click', (e) => {
    if (e.target === broadcast) return;
    e.preventDefault();
    broadcast.click();
  });
  sendButton.addEventListener('click', () => send());
  // A page that goes away (a reload, a closed pane) writes what slk has
  // not taken yet, on a request the browser finishes after the page is
  // gone. A box slk holds back takes it when the hold ends. Behind a
  // send slk has not named the record is the empty box's: slk keeps both
  // texts if it refused the send. A write still waiting in draftChain
  // behind one slk has not answered is not posted (draftWrite): what it
  // carried goes here, from the text that write started from, after the
  // write that is on its way.
  addEventListener('pagehide', () => {
    // Every box with words to save: the one shown, each with a record
    // kept, and each whose only words stand on a failed send's message
    // in a thread he left (leave keeps no record for those): its record
    // is made as giveBack makes one.
    const records = new Map([cur, ...stashed.values()].filter(Boolean).map((r) => [at(r.to), r]));
    for (const s of sends.values()) {
      if (s.state !== 'failed' || !s.owed || records.has(at(s))) continue;
      const [channel, ts] = s.key.split('/');
      records.set(at(s), draftRecord({ key: s.key, team: s.team, channel, ts }, ''));
    }
    for (const r of records.values()) {
      // The words a failed send still owes go with it (fold); the store
      // keeps them too, for a write that never reaches slk.
      fold(r, true);
      const from = r.pending.find((w) => !w.sent) || r;
      if (r.text === from.base) continue;
      slk.post({
        type: 'draft', id: newID(), team: r.to.team, channel: r.to.channel, thread: r.to.ts,
        page: draftPage, seq: r.seq + 1, after: from.after, base: from.base, text: r.text, gone: true,
      }, { keepalive: true });
    }
  });

  area.addEventListener('input', askSoon);
  ext.changes.push(askSoon);

  const api = { send, ready: () => !dock.hidden && !area.disabled, area, dock, note: boxNote, ext };
  slk.boxes.push(api);
  return api;
}

// The thread's reply box.
const compose = document.getElementById('compose');
const box = document.getElementById('box');
const replyBox = makeBox(compose, { part: 'box', type: 'reply', also: true, what: 'reply', where: 'thread' });

// Reply: the button on a thread's message and the i key in the thread put
// the cursor in the box, as i starts typing in slk.
slk.action({
  name: 'reply',
  label: 'Reply',
  key: 'i',
  order: 20,
  group: 'Write',
  icon: '<path d="M6.5 4 2.5 8l4 4M3 8h6.5a4 4 0 0 1 4 4v.5"/>',
  applies: (msg) => slk.where(msg) === 'thread' && replyBox.ready() && !slk.threadClosing(), // columns.js
  run: () => slk.cursor(box),
});

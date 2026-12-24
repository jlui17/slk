// The message boxes: the thread's reply box here, and the channel's
// message box (channel.js), made by one function. A box sits outside
// every part, so a swap never touches its text or caret. Enter sends and
// Shift+Enter starts a new line. A send names the team, channel and
// thread the page shows, and slk refuses it when it shows another by the
// time it arrives; the page says why. The box keeps its text until the
// page shows the message as sending, and a failed send puts the text
// back.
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
  return { to, text, base: text, after: 0, seq: 0, pending: [], also: false, typed: false };
}

// draftWrite writes r's text into slk's box, unless slk has it.
function draftWrite(r) {
  if (r.text === r.base) return;
  const w = { seq: ++r.seq, base: r.base, after: r.after };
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
  slk.writesTo(area, () => (to ? `${to.team} ${to.key}` : ''));
  let cur = null;
  // The records of threads and conversations the box showed and left
  // while slk had not taken all of their text, by key.
  const stashed = new Map();
  // refocus: the box had the cursor when its thread went away, as on a
  // reconnect, which shows nothing until slk feeds the page again.
  let refocus = null;
  // waiting is the id of the send on its way: until slk says where it
  // stands, the box keeps its text and Enter does nothing.
  let waiting = null;
  // sends holds each send slk took and has not settled, by id.
  const sends = new Map();
  // unanswered is the send whose answer never came: slk may have taken
  // it. Sent again unchanged it goes under the same id, which slk takes
  // once.
  let unanswered = null;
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
    if (key !== (to?.key || '') || (key && (state.team || '') !== to.team)) show(state, key);
    if (to) follow(state);
    blocked = (to && state.blocked) || '';
    area.disabled = blocked !== '';
    for (const f of ext.parts) f(html, to);
    tell();
  });

  // Writing: while the box has the cursor, the key line names its keys.
  slk.mode({
    group: 'Write',
    active: () => document.activeElement === area,
    hints: () => [
      { keys: ['↵'], label: 'Send', run: () => send() },
      { keys: ['Shift+↵'], label: 'New line' },
      // Esc before the two the box has buttons for: a narrow line drops
      // hints from its end.
      { keys: ['Esc'], label: 'Stop writing', run: () => area.blur() },
      { keys: ['@'], label: 'Mention', run: () => slk.complete(area, 'mention') },
      { keys: [':'], label: 'Emoji', run: () => slk.complete(area, 'emoji') },
      // slk's Alt+Enter: the reply goes to the channel too, the tick
      // left as it is. Not with files, which go to the thread only.
      ...(o.also && alsoKey && !ext.files().length ? [{ keys: ['Alt+↵'], label: alsoKey, run: () => send(true) }] : []),
    ],
  });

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
    // compositionend (nor one the gate lets through while the keys hold):
    // what it built stays with the box it was for (leave), and the box
    // shown now is not composing.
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
    cur = stashed.get(key) || draftRecord(to, state.draft || '');
    stashed.delete(key);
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
  }

  // leave writes what slk has not taken of the box it leaves at once, and
  // keeps its record until slk took it all.
  function leave() {
    clearTimeout(timer);
    timer = null;
    cur.also = broadcast.checked;
    cur.retry = null;
    cur.typed = false;
    if (!hold) draftWrite(cur);
    if (cur.pending.length || cur.text !== cur.base || cur.also) stashed.set(cur.to.key, cur);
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
    if (cur.pending.length) return;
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
  // slk takes writes again.
  function schedule() {
    if (timer || !cur || hold || cur.text === cur.base) return;
    timer = setTimeout(() => {
      timer = null;
      if (!cur || hold) return;
      lastWrite = Date.now();
      draftWrite(cur);
    }, Math.max(0, lastWrite + writeEvery - Date.now()));
  }

  // retry writes again a second after a write that never reached slk.
  function retry() {
    setTimeout(schedule, 1000);
  }

  // held and keep read and write what the box holds for a key,
  // { text, also }, whether the page shows it now or not; what keep
  // changes is written into slk's box.
  function held(key) {
    if (to?.key === key) return { text: area.value, also: broadcast.checked };
    return stashed.get(key) || { text: '', also: false };
  }

  function keep(key, text, also) {
    if (to?.key === key) {
      cur.typed = false;
      setText(text);
      broadcast.checked = also;
      schedule();
      return;
    }
    const r = stashed.get(key);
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
    const again = unanswered?.key === target.key && unanswered.text === text;
    const id = again ? unanswered.id : newID();
    unanswered = null;
    waiting = id;
    area.readOnly = true;
    failure = '';
    tell();
    // slk sends what its box holds: the box writes its text there first.
    cur.text = text;
    clearTimeout(timer);
    timer = null;
    if (!hold) draftWrite(cur);
    const res = await slk.post({
      type: o.type, id, team: target.team, channel: target.channel, thread: target.ts,
      text, ...(o.also ? { broadcast: also } : {}), files,
    }, { after: draftChain, field: area });
    if (res?.status === 202) {
      sends.set(id, { text, also, key: target.key, cleared: false, upload: files.length > 0 });
      // His message goes to the foot of its column, as Slack's does: the
      // column goes to its end, however far up he had read, and follows.
      if (to?.key === target.key) slk.toEnd(dock.closest('.col').querySelector('.stream'));
      // Where it stands may have reached the page before this answer did.
      slk.track(id, (state, reason) => {
        settle(id, state, reason);
        tell();
      });
      return;
    }
    waiting = null;
    area.readOnly = false;
    if (!res) unanswered = { id, key: target.key, text };
    const why = res?.text || `slk did not answer, but it may have the ${o.what}. Check the ${o.where} before you send it again.`;
    // The page may show another one by now; the note is about this one.
    if (to?.key === target.key) failure = why;
    tell();
  }

  // settle follows a send of this box's to where slk says it stands:
  // shown as sending, its text leaves the box, as it left slk's; refused
  // or failed, its text comes back.
  function settle(id, state, reason) {
    const s = sends.get(id);
    if (!s) return;
    // Files keep the box as it is, text and all, until Slack has every
    // one, as slk's box keeps them: slk empties it only then.
    if (s.upload && state === 'pending') return;
    if (waiting === id) {
      waiting = null;
      area.readOnly = false;
    }
    if (state === 'pending' || state === 'done') {
      if (!s.cleared && held(s.key).text === s.text) {
        // slk emptied its box as it took the send: the empty box is
        // slk's, with nothing to write.
        const r = to?.key === s.key ? cur : stashed.get(s.key);
        if (r) {
          r.base = '';
          r.after = 0;
        }
        keep(s.key, '', false);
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
    const now = held(s.key);
    if (s.cleared && now.text !== s.text) {
      keep(s.key, now.text ? `${s.text}\n${now.text}` : s.text, s.also || now.also);
    }
    if (to?.key === s.key) failure = reason || `The ${o.what} was not sent.`;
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
    // What Enter sends is said on Send: an upload cannot be taken back.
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
    if (slk.typingHelp.sends(e)) {
      e.preventDefault();
      send(e.altKey && o.also);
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
  // gone. A box slk holds back takes it when the hold ends. A write
  // still waiting in draftChain behind one slk has not answered is not
  // posted (draftWrite): what it carried goes here, from the text that
  // write started from, after the write that is on its way.
  addEventListener('pagehide', () => {
    for (const r of [cur, ...stashed.values()]) {
      if (!r) continue;
      const from = r.pending.find((w) => !w.sent) || r;
      if (r.text === from.base) continue;
      slk.post({
        type: 'draft', id: newID(), team: r.to.team, channel: r.to.channel, thread: r.to.ts,
        page: draftPage, seq: r.seq + 1, after: from.after, base: from.base, text: r.text, gone: true,
      }, { keepalive: true });
    }
  });

  const api = { send, ready: () => !dock.hidden && !area.disabled, area, dock, ext };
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
  applies: (msg) => slk.where(msg) === 'thread' && replyBox.ready(),
  run: () => slk.cursor(box),
});

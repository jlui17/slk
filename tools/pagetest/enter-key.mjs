// What Enter does where a message is written, by the setting "When
// writing a message, Enter" (page.compose_enter; enterkey.js): in the
// thread's reply box, the channel's message box, the box a message is
// edited in and the Claude Code panel's box. With "Sends the message"
// (the default) Enter sends; with "Starts a new line" it starts one and
// never sends, in any box, in any state. Under either value Shift+Enter
// starts a new line, ⌘ Enter and Ctrl+Enter send, Alt+Enter keeps what it
// did in each box, alone or with ⌘ or Ctrl (from the reply box it sends
// to the channel too, from the channel's it sends, and in the edit box
// and the panel's box the page leaves it to the browser, which starts a
// new line on a Mac and types nothing in this Chrome), and Enter chooses
// the row of an open list. What
// is sent is the same whichever key sends it. A read of the settings
// that slk could not make never turns "Starts a new line" into Enter
// sending. Every hint that names the
// key that sends follows the setting, and a change of it takes hold in
// the open boxes at once, with their text kept.
//
// It runs on layers/setup.mjs's stub and page, which has every box.
// Every person and message is invented.
//
//   node tools/pagetest/enter-key.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { check, done, sleep, deadlineIn, fixture } from './lib.mjs';
import { state, s, page, js, until, sel, press, closeAll, M, THREAD, t3 } from './layers/setup.mjs';

deadlineIn(1_200_000);

const KEY = 'page.compose_enter';
const VALUES = [['send', 'Sends the message'], ['newline', 'Starts a new line']];
const CHORDS = [
  ['Enter', {}],
  ['Shift+Enter', { shift: true }],
  ['⌘ Enter', { meta: true }],
  ['Ctrl+Enter', { ctrl: true }],
  ['Alt+Enter', { alt: true }],
  ['Ctrl+Alt+Enter', { ctrl: true, alt: true }],
  ['⌘ Alt+Enter', { meta: true, alt: true }],
];
const withAlt = (chord) => chord.includes('Alt+');

// ---------- what slk holds, and what the page posts ----------

// slk answers an edit's save at once, so the message can be edited again,
// a session's start at once (it starts none: the panel's next draw ends
// the start, and the box sends again), and a reply with files as sent
// (the box keeps them until Slack has every one). While a check says so
// (held) it holds back its answer to a reply and to a session's start:
// the send is on its way until release says how it ended.
let held = null;
state.answer = (b) => {
  if (held && ['reply', 'start-session'].includes(b.type)) {
    held.push(b.id);
    return true;
  }
  if (b.type === 'edit' || b.type === 'start-session' || (b.type === 'reply' && b.files?.length)) {
    state.outcomes.push([b.id, 'done']);
    s.push('outcomes');
    return true;
  }
  return false;
};
function release(how) {
  for (const id of held) state.outcomes.push([id, how]);
  held = null;
  s.push('outcomes');
}
// The lists a box completes from, and slk's answer to GET settings held
// back while a check says so (settingsHeld).
let settingsHeld = null;
state.other = (name, req, res) => {
  if (name === 'settings' && settingsHeld) {
    settingsHeld.push(res);
    return true;
  }
  if (!name.startsWith('complete?')) return false;
  const list = new URL(name, 'http://x/').searchParams.get('list');
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(list === 'command'
    ? [{ name: '/remind', detail: 'Set a reminder', glyph: '', insert: '/remind ' }]
    : [{ name: 'Owen Pike', detail: 'owen', glyph: '', insert: '@Owen Pike ' }]));
  return true;
};

// posted is what the page posted since mark, less what it posts on its
// own while a box is typed in (its draft, what he looks at) and its ask
// of how a text will read (draft-preview, a read: box.js and edit.js ask
// as he types and as he sends).
const quiet = ['draft', 'look', 'complete-list', 'draft-preview'];
const posted = (mark) => s.posts.slice(mark).filter((p) => !quiet.includes(p.type));
// body is a post as slk gets it, less its id and the page's counters.
const body = (p) => Object.fromEntries(Object.entries(p).filter(([k]) => ['type', 'team', 'channel', 'thread', 'message', 'text', 'broadcast', 'files', 'request', 'allow'].includes(k)));
const q = (x) => JSON.stringify(x);

// setEnter makes v the setting as another page or slk would: slk holds
// it, and the page reads its settings again (settings.js, refresh).
async function setEnter(v) {
  if (v === 'send') delete s.settings[KEY];
  else s.settings[KEY] = v;
  await js('slk.settings.refresh()');
  await until(() => js(`document.documentElement.dataset.composeEnter === ${q(v)}`));
}

// toRow opens Settings and moves the cursor to the setting's row with
// his keys: G, then k until the row has it. The pointer rests in the
// page's corner first: after a scroll, headless Chrome at twice the
// density hovers at half the pointer's place, which is a move to the
// page, and the sheet's cursor follows a pointer that moved.
async function toRow() {
  await page.mouse(5, 5);
  await page.key(',');
  await until(() => js("!!document.querySelector('.st-panel')?.getClientRects().length"));
  await page.key('G');
  for (let i = 0; i < 60 && !(await js(`!!document.querySelector('.st-row.at[data-key="${KEY}"]')`)); i++) await page.key('k');
}

// ---------- the boxes ----------

const sessionHTML = (name) => fs.readFileSync(fixture('session', name, 'session.html'), 'utf8').replace(/data-team="T1" data-thread="[^"]*"/, `data-team="T1" data-thread="${THREAD}"`);
// showSession has slk draw the thread's session as fixture name has it,
// in the thread view, and waits until the page has applied that draw and
// shown it, then out the still time of a button slk changed (session.js
// counts it from when the change was on screen).
async function showSession(name) {
  state.parts = { ...(state.parts || {}), session: () => sessionHTML(name) };
  const c = s.push('session');
  if (await js("frameEl.dataset.view !== 'thread'")) await page.asReader("slk.pinned.view('thread')");
  await until(() => js(`typeof version === 'number' && version >= ${c.version} && slk.session.reachable()`));
  await page.endHold();
  await js('new Promise((done) => whenShown(done))');
  await sleep(450);
}
async function hideSession() {
  state.parts = { ...(state.parts || {}), session: () => '' };
  s.push('session');
  await sleep(50);
  await page.endHold();
}

const SOURCE = 'Release notes are up.'; // the text slk starts an edit with (layers/setup.mjs)
const editOpen = () => js("!!document.querySelector('.editor')?.isConnected");
const AREA = {
  thread: "document.getElementById('box')",
  channel: "document.querySelector('#col-chan textarea')",
  edit: "document.querySelector('.editor textarea')",
  session: "document.getElementById('session-box')",
};
const BOXES = {
  thread: { name: 'the reply box', type: 'reply', alt: 'send-also' },
  channel: { name: "the channel's message box", type: 'send', alt: 'send' },
  edit: { name: 'the edit box', type: 'edit', alt: 'own', starts: SOURCE },
  session: { name: "the Claude Code panel's box", type: 'send-to-session', alt: 'own' },
};
const value = (box) => js(`${AREA[box]}?.value ?? null`);
// closeEdit cancels an open edit with his Esc in its box.
async function closeEdit() {
  if (!(await editOpen())) return;
  await page.asReader(`${AREA.edit}.focus()`);
  await page.key('Escape');
  await until(async () => !(await editOpen()));
}
// into puts the cursor in box, empty (the edit box: with the text slk
// starts the edit with), as the reader would.
async function into(box) {
  if (box === 'edit') {
    await closeEdit();
    await sel(`m-${M}`);
    await press('E');
    if (!(await until(() => js(`document.activeElement === ${AREA.edit}`)))) throw new Error('the edit box did not open with the cursor in it');
    return;
  }
  await page.asReader(`(() => { const a = ${AREA[box]}; a.focus(); if (a.value) { a.value = ''; a.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
  if (!(await js(`document.activeElement === ${AREA[box]}`))) throw new Error(`${BOXES[box].name} did not take the cursor`);
}
// keyIn presses a chord in the box that has the cursor and says what the
// page posted for it and what the box holds after.
async function keyIn(box, opts, wait = 150) {
  const mark = s.posts.length;
  await page.key('Enter', opts);
  await sleep(wait);
  return { posts: posted(mark), value: await value(box), editing: box === 'edit' ? await editOpen() : undefined };
}
// settled waits until a send's box is empty again (slk took it).
const settled = (box) => (box === 'edit' ? until(async () => !(await editOpen())) : until(async () => (await value(box)) === ''));

// did says what a chord did, for the table: 'send', 'send-also' (to the
// channel too), 'line' (a new line in the box, nothing posted), 'nothing'
// or what it posted.
function did(box, typed, got) {
  const B = BOXES[box];
  if (!got.posts.length) return got.value === `${typed}\n` ? 'line' : got.value === typed ? 'nothing' : `box holds ${q(got.value)}`;
  if (got.posts.length === 1 && got.posts[0].type === B.type && got.posts[0].text === typed) return got.posts[0].broadcast ? 'send-also' : 'send';
  return `posted ${q(got.posts.map(body))}`;
}
const WORDS = { send: 'sends', 'send-also': 'sends, to the channel too', line: 'starts a new line and sends nothing', own: 'is left to the browser and sends nothing' };

// The table: each chord in each box under each value. want is what the
// setting says; seen is printed for the table of what the page does.
const want = (box, v, chord) => (chord === 'Shift+Enter' ? 'line'
  : withAlt(chord) ? BOXES[box].alt
    : chord === 'Enter' ? (v === 'send' ? 'send' : 'line') : 'send');
async function table(v, label, boxes) {
  for (const box of boxes) {
    for (const [chord, opts] of CHORDS) {
      let seen = '';
      let got = null;
      const typed = `${BOXES[box].starts || ''}Line one`;
      try {
        await into(box);
        await page.type('Line one');
        got = await keyIn(box, opts);
        seen = did(box, typed, got);
        if (seen.startsWith('send')) await settled(box);
      } catch (e) {
        seen = `ERROR ${e.message}`;
      }
      const w = want(box, v, chord);
      console.log(`INFO seen  ${v.padEnd(7)}  ${box.padEnd(7)}  ${chord.padEnd(11)}  ${seen}`);
      check(`"${label}": ${chord} in ${BOXES[box].name} ${WORDS[w]}`, w === 'own' ? ['line', 'nothing'].includes(seen) : seen === w, { seen, got });
    }
  }
}

// ---------- the hints ----------

const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const text = (expr) => js(`(${expr})?.textContent.replace(/\\s+/g, ' ').trim() ?? null`);
const sendButton = (box) => text(box === 'edit' ? "document.querySelector('.editor .save')" : `${AREA[box]}.closest('.box').querySelector('.send')`);
// panelButton is the Claude Code panel's button as its composer draws
// it (session.js): a shape with no word and no key cap, its aria-label
// the word and its title the word and the key; note is the box's line
// of what that key does with an ask open ('' when it does not show).
const panelButton = () => js(`(() => { const b = document.querySelector('#session .sp-send'); const n = [...document.querySelectorAll('#session .sp-does')].find((x) => !x.hidden && x.querySelector('kbd'));
  return { word: b.getAttribute('aria-label'), title: b.title, says: b.textContent.trim(), caps: b.querySelectorAll('kbd').length, note: n ? n.textContent.replace(/\\s+/g, ' ').trim() : '' }; })()`);
// sendCap is the key cap on a box's button: its text, how wide it is and
// how much of it shows.
const sendCap = (box) => js(`(() => { const k = ${box === 'edit' ? "document.querySelector('.editor .save')" : `${AREA[box]}.closest('.box').querySelector('.send')`}.querySelector('kbd'); return { text: k.textContent, width: k.getBoundingClientRect().width, opacity: +getComputedStyle(k).opacity }; })()`);
// saysEnterSends is every place in view whose words say a plain Enter
// sends, saves, queues or denies: a key cap ↵ with no ⌘ or + before it
// beside one of those words, or the word Enter doing it.
const saysEnterSends = () => js(`(() => {
  const shown = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  const out = [];
  for (const el of document.querySelectorAll('button, .hint, .sp-does, #hints > *, .allkeys .row, p, [title]')) {
    if (!shown(el)) continue;
    for (const t of [el.textContent.replace(/\\s+/g, ' ').trim(), el.title || '']) {
      if (t.length > 160) continue;
      if (/(Send|Save|Queue|Deny)[^↵]{0,24} ↵/.test(t) || /(^| )↵ (Send|Save|Queue|Deny)/.test(t) || /\\(↵\\)/.test(t) || /(?<!⌘ )(?<!\\+)\\bEnter (sends|saves|queues|denies)/.test(t)) out.push(t);
    }
  }
  return [...new Set(out)];
})()`);
const CAP = { send: '↵', newline: '⌘+↵' };
const LINE = { send: 'Shift+↵ New line', newline: '↵ New line' };
async function hints(v, label) {
  const cap = CAP[v];
  await closeAll();
  await withAlsoWords();
  await into('thread');
  check(`"${label}": the reply box's Send names ${cap}, and its key line ${cap} Send, then ${LINE[v]}`, (await sendButton('thread')) === `Send ${cap}`
    && q(await keyline()) === q([`${cap} Send`, LINE[v], 'Esc Stop writing', '@ Mention', ': Emoji', 'Alt+↵ Send to channel too']), [await sendButton('thread'), await keyline()]);
  if (v === 'newline') check(`"${label}": with the cursor in the reply box nothing in view says Enter sends`, !(await saysEnterSends()).length, await saysEnterSends());
  await into('channel');
  check(`"${label}": the channel box's Send names ${cap}, and its key line ${cap} Send, then ${LINE[v]}`, (await sendButton('channel')) === `Send ${cap}`
    && q(await keyline()) === q([`${cap} Send`, LINE[v], 'Esc Stop writing', '@ Mention', ': Emoji']), [await sendButton('channel'), await keyline()]);
  await into('edit');
  check(`"${label}": the edit box's Save names ${cap}, and its key line ${cap} Save, then ${LINE[v]}`, (await sendButton('edit')) === `Save ${cap}`
    && q(await keyline()) === q([`${cap} Save`, LINE[v], 'Esc Cancel']), [await sendButton('edit'), await keyline()]);
  if (v === 'newline') check(`"${label}": with the cursor in the edit box nothing in view says Enter sends`, !(await saysEnterSends()).length, await saysEnterSends());
  await closeEdit();
  await closeAll();
  await page.key('?');
  const all = await js(`(() => { const p = document.querySelector('.allkeys'); if (!p || p.hidden) return null; const g = [...p.querySelectorAll('section')].find((x) => x.querySelector('h3').textContent === 'Write'); return [...g.querySelectorAll('.row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim()); })()`);
  // Shift+↵ has a second meaning in a list or a quote (typinghelp.js),
  // which All keys writes on the row of the key: beside New line where
  // Shift+↵ alone starts a line, on its own row where ↵ starts one too.
  const NEXT = 'In a list or a quote: the next item or quoted line';
  const rows = v === 'send' ? ['↵ ⌘+↵ Ctrl+↵ Send', `Shift+↵ ${NEXT}, New line`, '↵ Choose, in an open list'] : ['⌘+↵ Ctrl+↵ Send', '↵ Shift+↵ New line', `Shift+↵ ${NEXT}`, '↵ Choose, in an open list'];
  check(`"${label}": All keys lists, under Write, ${rows.join(' | ')}`, !!all && rows.every((r) => all.includes(r)) && all.filter((r) => / Send$| New line$/.test(r)).length === 2, all);
  if (v === 'newline') check(`"${label}": in All keys nothing says Enter sends`, !(await saysEnterSends()).length, await saysEnterSends());
  await page.key('Escape');
}
async function sessionHints(v, label) {
  const cap = CAP[v];
  const wordless = (b) => b.says === '' && b.caps === 0;
  await showSession('following');
  await into('session');
  let b = await panelButton();
  check(`"${label}": the panel's button is Send with no word and no key cap on it, its title Send (${cap}), and the box's key line ${cap} Send, then ${LINE[v]}`, b.word === 'Send' && wordless(b) && b.title === `Send (${cap})`
    && q(await keyline()) === q([`${cap} Send`, LINE[v], 'Esc Stop writing']), [b, await keyline()]);
  await showSession('working');
  await into('session');
  await page.type('Check the logs first');
  b = await panelButton();
  check(`"${label}": while it works the button is Queue, its title names ${cap}, and the key line says ${cap} Queue, as the button does`, b.word === 'Queue' && wordless(b) && b.title === `Queue: Claude Code takes it when its turn ends (${cap})`
    && q(await keyline()) === q([`${cap} Queue`, LINE[v], 'Esc Stop writing']), [b, await keyline()]);
  await showSession('asks');
  await into('session');
  await page.type('Use the staging key');
  b = await panelButton();
  const card = await text("document.querySelector('#session .sp-hint')");
  check(`"${label}": with a question open the button is Deny, its title and the line in the box's foot say ${cap} denies with these words, the key line ${cap} Deny with these words, and the card names no key`, b.word === 'Deny' && wordless(b) && b.title === `Deny with these words (${cap})` && b.note === `${cap} Deny with these words`
    && (await keyline())[0] === `${cap} Deny with these words` && card === 'Or write in the box below to deny it with your words.', [b, await keyline(), card]);
  if (v === 'newline') check(`"${label}": with the cursor in the panel's box nothing in view says Enter sends`, !(await saysEnterSends()).length, await saysEnterSends());
}

// ---------- the states Enter has another meaning in ----------

const listOpen = () => js("(() => { const p = document.querySelector('.complete'); return !!p && !p.hidden && !!p.querySelector('.row'); })()");
const typeKeys = async (t) => {
  for (const ch of t) await page.type(ch);
};
// boxPart is the reply box's part as slk writes it (box.go), with files
// waiting in slk's box.
const boxPart = (files) => `<div data-team="T1" data-thread="${THREAD}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app" data-also-key="Send to channel too">${files.map(([n, size]) => `<i data-name="${n}" data-size="${size}"></i>`).join('')}</div>`;
// withAlsoWords has slk write the reply box's part as it does, with its
// words for Alt+Enter, which the stub's part leaves out and the key line
// names Alt+↵ by. The box takes them where it is shown (box.js, show),
// so slk's part names no thread first and then the thread again.
async function withAlsoWords() {
  const shown = () => js(`${AREA.thread}.getClientRects().length > 0`);
  state.parts = { ...(state.parts || {}), box: () => '<div data-thread=""></div>' };
  s.push('box');
  await until(async () => !(await shown()));
  state.parts = { ...state.parts, box: () => boxPart([]) };
  s.push('box');
  await until(shown);
  state.parts = { ...state.parts, box: undefined };
  await page.endHold();
}
async function withFiles(files) {
  state.parts = { ...(state.parts || {}), box: files ? () => boxPart(files) : undefined };
  s.push('box');
  await sleep(80);
  await page.endHold();
}

// states runs, under value v, each state where Enter means something
// else or where a send would be a surprise. sends says a plain Enter
// sends under v.
async function states(v, label) {
  const sends = v === 'send';
  const name = (what) => `"${label}": ${what}`;
  const run = async (what, fn) => {
    try {
      await fn();
    } catch (e) {
      check(name(what), false, `ERROR ${e.message}`);
      if (held) release('done');
    }
  };

  // An open list: every Enter chooses its row and sends nothing, and
  // the cap on the box's button says so by being dimmed.
  for (const [box, trigger, list, into2] of [['thread', '@ow', 'people', '@Owen Pike '], ['channel', '/', 'commands', '/remind '], ['edit', ' @ow', 'people', `${SOURCE} @Owen Pike `]]) {
    await run(`with the list of ${list} open over ${BOXES[box].name} the key cap on its button is dimmed, at its width, and it is as it was once the list closes`, async () => {
      await into(box);
      const before = await sendCap(box);
      await typeKeys(trigger);
      const open = await until(listOpen);
      const over = await sendCap(box);
      await page.key('Escape');
      const after = await sendCap(box);
      check(name(`with the list of ${list} open over ${BOXES[box].name} the key cap on its button is dimmed, at its width, and it is as it was once the list closes`),
        !!open && before.opacity === 1 && over.opacity < 0.6 && over.width === before.width && over.text === before.text && after.opacity === 1 && !(await listOpen()), { before, over, after });
    });
    for (const [chord, opts] of CHORDS.filter(([c]) => c !== 'Shift+Enter' && !withAlt(c))) {
      await run(`${chord} with the list of ${list} open in ${BOXES[box].name} chooses its row and sends nothing`, async () => {
        await into(box);
        await typeKeys(trigger);
        const open = await until(listOpen);
        await sleep(200); // the list's rows are for what is typed
        const got = await keyIn(box, opts);
        check(name(`${chord} with the list of ${list} open in ${BOXES[box].name} chooses its row and sends nothing`), open && !got.posts.length && got.value === into2 && !(await listOpen()) && got.editing !== false, { open, got });
      });
    }
  }
  await closeEdit();
  await closeAll();

  // An empty box sends nothing.
  for (const box of ['thread', 'channel']) {
    await run(`Enter in ${BOXES[box].name}, empty, sends nothing`, async () => {
      await into(box);
      const got = await keyIn(box, {});
      check(name(`Enter in ${BOXES[box].name}, empty, sends nothing`), !got.posts.length && got.value === (sends ? '' : '\n'), got);
    });
  }

  // "Also send to #channel" ticked.
  await run('with "Also send to #kiosk-app" ticked', async () => {
    await into('thread');
    await page.type('Ship it Friday');
    await page.click('#compose .also');
    await page.asReader(`${AREA.thread}.focus()`);
    const ticked = await js("document.getElementById('broadcast').checked");
    let got = await keyIn('thread', {});
    if (sends) {
      check(name('Enter with "Also send to #kiosk-app" ticked sends the reply to the channel too'), ticked && got.posts.length === 1 && got.posts[0].type === 'reply' && got.posts[0].broadcast === true && got.posts[0].text === 'Ship it Friday', { ticked, got });
    } else {
      check(name('Enter with "Also send to #kiosk-app" ticked starts a new line, sends nothing and leaves the tick'), ticked && !got.posts.length && got.value === 'Ship it Friday\n' && (await js("document.getElementById('broadcast').checked")), { ticked, got });
      got = await keyIn('thread', { meta: true });
      check(name('... and ⌘ Enter then sends the reply, both lines, to the channel too'), got.posts.length === 1 && got.posts[0].type === 'reply' && got.posts[0].broadcast === true && got.posts[0].text === 'Ship it Friday\n', got);
    }
    await settled('thread');
    if (await js("document.getElementById('broadcast').checked")) await page.click('#compose .also');
  });

  // A file waiting in the box, with no text.
  await run('with a file waiting', async () => {
    await withFiles([['route-map.pdf', 20480]]);
    await into('thread');
    const button = await sendButton('thread');
    let got = await keyIn('thread', {});
    const files = [{ name: 'route-map.pdf', size: 20480 }];
    if (sends) {
      check(name('with a file waiting, Send says Send 1 file ↵ and Enter sends it'), button === 'Send 1 file ↵' && got.posts.length === 1 && got.posts[0].type === 'reply' && q(got.posts[0].files) === q(files), { button, got });
    } else {
      check(name('with a file waiting, Send says Send 1 file ⌘+↵ and Enter starts a new line: the file is not sent'), button === 'Send 1 file ⌘+↵' && !got.posts.length && got.value === '\n', { button, got });
      got = await keyIn('thread', { ctrl: true });
      check(name('... and Ctrl+Enter then sends the file'), got.posts.length === 1 && got.posts[0].type === 'reply' && q(got.posts[0].files) === q(files), got);
    }
    await withFiles(null);
    await into('thread');
  });

  // A send on its way: the box emptied at once and takes text again
  // (box.js, "A reply shows at once"). With no words in it the keys send
  // nothing more: Enter does nothing there, or starts a line as set.
  await run('while a reply is on its way', async () => {
    await into('thread');
    await page.type('First reply');
    held = [];
    const first = await keyIn('thread', sends ? {} : { meta: true });
    const again = await keyIn('thread', {});
    const more = await keyIn('thread', { meta: true });
    const left = sends ? '' : '\n';
    check(name(`while a reply is on its way the box is empty and takes text again: ${sends ? 'Enter and ⌘ Enter send' : 'Enter starts a line in it and ⌘ Enter sends'} nothing more`), first.posts.length === 1 && first.value === '' && !again.posts.length && again.value === left && !more.posts.length && more.value === left, { first, again, more });
    release('pending');
    await into('thread'); // the line Enter started goes: the next row starts with an empty box
  });

  // A send that keeps the box until slk answers it (box.js, send: files
  // upload first): the box is read-only and its button says Sending,
  // with no key on it. No key sends a second time, and none writes in
  // the box.
  await run('while a reply with a file is on its way', async () => {
    await withFiles([['route-map.pdf', 20480]]);
    await into('thread');
    held = [];
    const first = await keyIn('thread', sends ? {} : { meta: true });
    const waits = await js(`(() => { const a = ${AREA.thread}, b = a.closest('.box').querySelector('.send'); return { readOnly: a.readOnly, cursor: document.activeElement === a, word: b.firstChild.textContent.trim(), key: !b.querySelector('kbd').hidden }; })()`);
    const more = [];
    for (const [chord, opts] of CHORDS) {
      const got = await keyIn('thread', opts);
      more.push({ chord, posts: got.posts.length, value: got.value });
    }
    check(name(`while a reply with a file is on its way the reply box is read-only and its button says Sending, with no key: no key of ${CHORDS.map(([c]) => c).join(', ')} sends a second time or writes in the box`),
      first.posts.length === 1 && first.posts[0].type === 'reply' && first.posts[0].files?.length === 1 && waits.readOnly && waits.cursor && waits.word === 'Sending' && !waits.key && more.every((m) => !m.posts && m.value === ''), { first, waits, more });
    release('done');
    await withFiles(null);
    await until(() => js(`!${AREA.thread}.readOnly`));
    await into('thread');
  });

  // A held key.
  await run('a held key', async () => {
    await into('thread');
    await page.type('Held');
    const mark = s.posts.length;
    await page.key('Enter', { repeat: 3 });
    await sleep(150);
    const got = { posts: posted(mark), value: await value('thread') };
    if (sends) {
      check(name('Enter held down sends the reply once'), got.posts.length === 1 && got.posts[0].text === 'Held', got);
      await settled('thread');
    } else {
      check(name('Enter held down starts a line with each repeat and sends nothing'), !got.posts.length && got.value === 'Held\n\n\n\n', got);
      const mark2 = s.posts.length;
      await page.key('Enter', { meta: true, repeat: 3 });
      await sleep(150);
      check(name('... and ⌘ Enter held down sends the reply once'), posted(mark2).length === 1 && posted(mark2)[0].text === 'Held\n\n\n\n', posted(mark2));
      await settled('thread');
    }
  });

  // An edit left as slk started it: saving it changes nothing, so the
  // key that saves closes the box and posts nothing.
  await run('an edit left as it started', async () => {
    await into('edit');
    const got = await keyIn('edit', sends ? {} : { meta: true });
    check(name(`${sends ? 'Enter' : '⌘ Enter'} in an edit left as it started closes the box and saves nothing`), !got.posts.length && got.editing === false, got);
  });
  await closeAll();
}

// sessionStates: the panel's box with a turn running, a question open,
// and a stopped session.
async function sessionStates(v, label) {
  const sends = v === 'send';
  const name = (what) => `"${label}": ${what}`;
  const sendKey = sends ? {} : { meta: true };
  const keyName = sends ? 'Enter' : '⌘ Enter';
  try {
    await showSession('working');
    await into('session');
    await page.type('Check the logs first');
    if (!sends) {
      const got = await keyIn('session', {});
      check(name('while it works, Enter starts a new line and queues nothing'), !got.posts.length && got.value === 'Check the logs first\n', got);
    }
    let got = await keyIn('session', sendKey);
    check(name(`while it works, ${keyName} queues what the box holds (send-to-session)`), got.posts.length === 1 && got.posts[0].type === 'send-to-session' && got.posts[0].text === 'Check the logs first' && got.value === '', got);

    await showSession('asks');
    await into('session');
    await page.type('Use the staging key');
    if (!sends) {
      got = await keyIn('session', {});
      check(name('with a question open, Enter starts a new line and answers nothing'), !got.posts.length && got.value === 'Use the staging key\n', got);
    }
    got = await keyIn('session', sendKey);
    check(name(`with a question open, ${keyName} denies it with the box's words (answer-session)`), got.posts.length === 1 && got.posts[0].type === 'answer-session' && got.posts[0].allow === false && got.posts[0].text === 'Use the staging key' && got.posts[0].request === 'perm_38deb838', got);

    // A stopped session slk cannot continue: the box takes his words, and
    // the key that sends starts a new session with them (session.js).
    await showSession('stopped');
    await into('session');
    await page.type('Pick it up again');
    if (!sends) {
      got = await keyIn('session', {});
      check(name('beside a stopped session, Enter starts a new line and starts nothing'), !got.posts.length && got.value === 'Pick it up again\n', got);
    }
    held = [];
    got = await keyIn('session', sendKey);
    check(name(`beside a stopped session, ${keyName} starts a new one with the box's words (start-session)`), got.posts.length === 1 && got.posts[0].type === 'start-session' && got.posts[0].text === 'Pick it up again' && got.value === '', got);

    // That start is on its way: slk has his first message and has drawn
    // no session yet. The box says so and names the key that will send,
    // the key line names no key that sends, and that key sends nothing:
    // his next words stay in the box.
    const word = sends ? 'Enter' : '⌘+Enter';
    const says = await js(`${AREA.session}.title`);
    const line = await keyline();
    await page.type('Second words');
    const plain = sends ? null : await keyIn('session', {});
    await js('slk.untoast()');
    const second = await keyIn('session', sendKey);
    const said = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title)");
    check(name(`while a session's start is on its way the box says "It is starting. Wait, then press ${word}." and the key line names no key that sends (${LINE[v]} first)`),
      says === `It is starting. Wait, then press ${word}.` && line[0] === LINE[v] && !line.some((h) => /Send|Queue/.test(h)), { says, line });
    if (!sends) check(name("while a session's start is on its way, Enter starts a new line in the box and sends nothing"), !plain.posts.length && plain.value === 'Second words\n', plain);
    check(name(`while a session's start is on its way, ${keyName} sends nothing, his words stay in the box, and the page says "Claude Code is starting. Wait for it, then press ${word} again."`),
      !second.posts.length && second.value === (sends ? 'Second words' : 'Second words\n') && q(said) === q([`Claude Code is starting. Wait for it, then press ${word} again.`]), { second, said });
    release('done');

    // A stopped session slk can continue: his message continues it, once.
    await showSession('ended');
    await into('session');
    await page.type('Carry on from there');
    if (!sends) {
      got = await keyIn('session', {});
      check(name('beside a stopped session slk can continue, Enter starts a new line and continues nothing'), !got.posts.length && got.value === 'Carry on from there\n', got);
    }
    got = await keyIn('session', sendKey);
    check(name(`beside a stopped session slk can continue, ${keyName} continues it with the box's words, once (one send-to-session, which names what it continues with)`),
      got.posts.length === 1 && got.posts[0].type === 'send-to-session' && got.posts[0].text === 'Carry on from there' && got.posts[0].shown === 'opus/high/auto/folder/on' && got.value === '', got);

    // That continue is on its way: slk has his message and has not drawn
    // the session again. As while a start is on its way, the box says so
    // and names the key that will send, the key line names no key that
    // sends, and that key sends nothing: his next words stay in the box.
    const contSays = await js(`${AREA.session}.title`);
    const contLine = await keyline();
    await page.type('And then this');
    const contPlain = sends ? null : await keyIn('session', {});
    await js('slk.untoast()');
    const contSecond = await keyIn('session', sendKey);
    const contSaid = await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title)");
    check(name(`while a continue is on its way the box says "It is continuing. Wait, then press ${word}." and the key line names no key that sends (${LINE[v]} first)`),
      contSays === `It is continuing. Wait, then press ${word}.` && contLine[0] === LINE[v] && !contLine.some((h) => /Send|Queue/.test(h)), { contSays, contLine });
    if (!sends) check(name('while a continue is on its way, Enter starts a new line in the box and sends nothing'), !contPlain.posts.length && contPlain.value === 'And then this\n', contPlain);
    check(name(`while a continue is on its way, ${keyName} sends nothing, his words stay in the box, and the page says "Claude Code is continuing. Wait for it, then press ${word} again."`),
      !contSecond.posts.length && contSecond.value === (sends ? 'And then this' : 'And then this\n') && q(contSaid) === q([`Claude Code is continuing. Wait for it, then press ${word} again.`]), { contSecond, contSaid });
    await js(`(() => { const f = ${AREA.session}; f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  } catch (e) {
    check(name('the panel\'s box, by the session\'s state'), false, `ERROR ${e.message}`);
    if (held) release('done');
  }
}

// ---------- the setting as it is by default ----------

await closeAll();
check('the setting is "Sends the message" until he changes it', (await js(`slk.settings.value(${q(KEY)})`)) === 'send' && (await js('document.documentElement.dataset.composeEnter')) === 'send', await js(`[slk.settings.value(${q(KEY)}), document.documentElement.dataset.composeEnter]`));

const sent = {}; // a reply as slk got it, by the value and the key that sent it
for (const [v, label] of VALUES) {
  await setEnter(v);
  await closeAll();
  await table(v, label, ['thread', 'channel', 'edit']);
  await states(v, label);
  await hints(v, label);
  // What is sent, for the comparison below.
  await into('thread');
  await page.type('Same words\nsame path');
  const got = await keyIn('thread', v === 'send' ? {} : { meta: true });
  sent[v] = got.posts.map(body);
  await settled('thread');
  await page.shot(`enter-key-${v}.png`);
}
check('a reply sent with ⌘ Enter under "Starts a new line" is the reply Enter sends under "Sends the message": the same action, place and text', sent.send.length === 1 && q(sent.send) === q(sent.newline)
  && q(sent.send[0]) === q({ type: 'reply', team: 'T1', channel: 'C1', thread: THREAD.split('/')[1], text: 'Same words\nsame path', broadcast: false, files: [] }), sent);

// ---------- the Claude Code panel's box ----------

if (t3) {
  for (const [v, label] of VALUES) {
    await setEnter(v);
    await showSession('following');
    await table(v, label, ['session']);
    await sessionStates(v, label);
    await sessionHints(v, label);
    await page.shot(`enter-key-session-${v}.png`);
  }
  // A change while the panel's box holds text.
  await setEnter('send');
  await showSession('following');
  await into('session');
  await page.type('Half a thought');
  await setEnter('newline');
  const b = await panelButton();
  const got = await keyIn('session', {});
  check("a change of the setting while the panel's box holds text: its button's title names ⌘+↵ at once, the text stays, and Enter starts a new line", b.word === 'Send' && b.title === 'Send (⌘+↵)' && !got.posts.length && got.value === 'Half a thought\n', { b, got });
  await hideSession();
  await closeAll();
}

// ---------- changing it in Settings, with boxes open ----------

await setEnter('send');
await closeAll();
await into('channel');
await page.type('Draft in the channel');
await into('thread');
await page.type('Draft in the thread');
await page.key('Escape');
await toRow();
const row = () => js(`(() => { const r = document.querySelector('.st-row[data-key="${KEY}"]'); return r && { at: r.classList.contains('at'), section: r.closest('.st-sec')?.dataset.section, after: r.closest('.st-sec')?.previousElementSibling?.dataset.section, label: r.querySelector('.st-lab')?.firstChild?.textContent.trim(), help: r.querySelector('.st-help')?.textContent,
  choices: [...r.querySelectorAll('.st-seg button')].map((b) => b.textContent), value: r.querySelector('.st-seg button[aria-pressed="true"]')?.textContent, changed: !!r.querySelector('.st-changed:not([hidden])') }; })()`);
let r = await row();
check('Settings has the row "When writing a message, Enter" in its own section, Messages, after General, its help writing each key one way (Shift+Enter, ⌘+Enter, Ctrl+Enter), with the choices Sends the message and Starts a new line, on Sends the message',
  !!r && r.at && r.section === 'Messages' && r.after === 'General' && r.label === 'When writing a message, Enter' && q(r.choices) === q(VALUES.map(([, l]) => l)) && r.value === 'Sends the message' && !r.changed
  && r.help === 'Either way, Shift+Enter starts a new line, and ⌘+Enter or Ctrl+Enter sends, or chooses the row of an open list.', r);
await page.shot('enter-key-settings-send.png');
let mark = s.posts.length;
await page.key('Enter');
await until(async () => (await row())?.value === 'Starts a new line');
await sleep(150);
r = await row();
const caps = await js("[...document.querySelectorAll('#compose .send, #col-chan .dock .send')].map((b) => b.textContent.replace(/\\s+/g, ' ').trim())");
check('Enter on the row chooses Starts a new line: slk is sent the setting, the row says Changed', r?.value === 'Starts a new line' && r.changed
  && q(posted(mark).map((p) => [p.type, p.key, p.value])) === q([['set-setting', KEY, 'newline']]) && s.settings[KEY] === 'newline', { r, posts: posted(mark) });
check('... and behind Settings both boxes name ⌘+↵ on Send at once, with their text as it was', q(caps) === q(['Send ⌘+↵', 'Send ⌘+↵']) && (await value('thread')) === 'Draft in the thread' && (await value('channel')) === 'Draft in the channel', { caps, thread: await value('thread'), channel: await value('channel') });
await page.shot('enter-key-settings-newline.png');
await page.key('Escape');
await page.asReader(`${AREA.thread}.focus()`);
let got = await keyIn('thread', {});
check('with Settings closed and no reload, Enter in the reply box starts a new line under the text typed before the change', !got.posts.length && got.value === 'Draft in the thread\n', got);
got = await keyIn('thread', { meta: true });
check('... and ⌘ Enter sends it', got.posts.length === 1 && got.posts[0].text === 'Draft in the thread\n', got);
await settled('thread');
await page.asReader(`${AREA.channel}.focus()`);
got = await keyIn('channel', {});
check("... and Enter in the channel's box starts a new line under its text", !got.posts.length && got.value === 'Draft in the channel\n', got);

// r on the row resets it.
await page.key('Escape');
await toRow();
mark = s.posts.length;
await page.key('r');
await until(async () => (await row())?.value === 'Sends the message' && !(await row()).changed);
r = await row();
check('r on the row resets it to Sends the message, and Send names ↵ again', r?.value === 'Sends the message' && !r.changed && posted(mark).some((p) => p.type === 'reset-setting' && p.key === KEY) && !(KEY in s.settings)
  && (await sendButton('thread')) === 'Send ↵', { r, posts: posted(mark), cap: await sendButton('thread') });
await page.key('Escape');
await page.asReader(`${AREA.channel}.focus()`);
got = await keyIn('channel', {});
check("... and Enter in the channel's box sends what it holds, the line Enter started included", got.posts.length === 1 && got.posts[0].type === 'send' && got.posts[0].text === 'Draft in the channel\n', got);
await settled('channel');

// ---------- a read of the settings that slk could not make ----------

// slk's cache does not answer: GET settings says so (failed) and lists
// what a reset gives, which is not what he chose. The root keeps what
// it has: "Starts a new line" stays on every cap, Enter sends nothing,
// and Settings says slk's sentence over a row that reads as the page
// does.
await setEnter('newline');
await closeAll();
await into('thread');
await page.type('Not yet');
delete s.settings[KEY];
s.settingsFailed = 'slk could not read the settings you changed. These are the ones it starts with.';
await js('slk.settings.refresh()');
await sleep(100);
const unreadable = { root: await js('document.documentElement.dataset.composeEnter'), cap: await sendButton('thread'), line: (await keyline())[0] };
got = await keyIn('thread', {});
await page.key('Escape');
await toRow();
Object.assign(unreadable, { said: await text("document.querySelector('.st-failed')"), row: (await row())?.value });
await page.key('Escape');
check('slk could not read the settings, and says so with what a reset gives, after "Starts a new line" was shown: the root keeps "Starts a new line", Send and the key line name ⌘+↵ still, Enter starts a new line and sends nothing, and Settings says slk\'s sentence over the row, which reads Starts a new line',
  unreadable.root === 'newline' && unreadable.cap === 'Send ⌘+↵' && unreadable.line === '⌘+↵ Send' && !got.posts.length && got.value === 'Not yet\n'
  && !!unreadable.said?.includes(s.settingsFailed) && unreadable.row === 'Starts a new line', { unreadable, got });
// His change of another setting shows the page's whole list again.
const SORT = 'sidebar.sort_dms_by_recency';
mark = s.posts.length;
await page.asReader(`slk.settings.set(${q(SORT)}, 'false')`);
await until(() => posted(mark).some((p) => p.type === 'set-setting' && p.key === SORT));
await sleep(300);
await page.asReader(`${AREA.thread}.focus()`);
got = await keyIn('thread', {});
check('... and when he then changes another setting (Sort DMs by recency), Enter still starts a new line and sends nothing', (await js('document.documentElement.dataset.composeEnter')) === 'newline' && !got.posts.length && got.value === 'Not yet\n\n', { root: await js('document.documentElement.dataset.composeEnter'), got });
delete s.settings[SORT];
s.settingsFailed = '';

// The page shows "Sends the message" and slk cannot say what he chose:
// he may have set "Starts a new line" in another tab or another slk
// since. When slk cannot say what Enter does, Enter does not send (the
// setting's onFailedRead; slk serves the page so too): the root takes
// "Starts a new line" until a read that slk can make says otherwise.
await setEnter('send');
await closeAll();
await into('thread');
await page.type('Maybe not');
s.settingsFailed = 'slk could not read the settings you changed. These are the ones it starts with.';
await js('slk.settings.refresh()');
await sleep(100);
const unsaid = { root: await js('document.documentElement.dataset.composeEnter'), cap: await sendButton('thread'), line: (await keyline())[0] };
got = await keyIn('thread', {});
s.settingsFailed = '';
await js('slk.settings.refresh()');
await sleep(100);
const saidAgain = { root: await js('document.documentElement.dataset.composeEnter'), cap: await sendButton('thread') };
check('slk could not read the settings while the page showed "Sends the message": the root takes "Starts a new line", Send and the key line name ⌘+↵, and Enter starts a new line and sends nothing; a read slk can make puts "Sends the message" back, and Send names ↵',
  unsaid.root === 'newline' && unsaid.cap === 'Send ⌘+↵' && unsaid.line === '⌘+↵ Send' && !got.posts.length && got.value === 'Maybe not\n' && saidAgain.root === 'send' && saidAgain.cap === 'Send ↵', { unsaid, got, saidAgain });

// ---------- the first paint: before the page has read its settings ----------

// slk holds "Starts a new line" and does not answer GET settings: the
// page has only what slk wrote on its root element.
for (const [v, label] of VALUES) {
  if (v === 'send') delete s.settings[KEY];
  else s.settings[KEY] = v;
  settingsHeld = [];
  await page.open(s.url);
  await until(() => js(`!!${AREA.thread} && !${AREA.thread}.closest('.dock').hidden`));
  await page.endHold();
  await sleep(300);
  const unread = settingsHeld.length > 0 && (await js(`typeof slk.settings.value(${q(KEY)})`)) === 'undefined' && (await js('document.documentElement.dataset.composeEnter')) === v;
  await into('thread');
  await page.type('Before the settings');
  const cap = await sendButton('thread');
  got = await keyIn('thread', {});
  if (v === 'send') check(`"${label}", before the page has read its settings: Send names ↵ and Enter sends`, unread && cap === 'Send ↵' && got.posts.length === 1 && got.posts[0].text === 'Before the settings', { unread, cap, got });
  else check(`"${label}", before the page has read its settings: Send names ⌘+↵, and Enter starts a new line and sends nothing`, unread && cap === 'Send ⌘+↵' && !got.posts.length && got.value === 'Before the settings\n', { unread, cap, got });
  for (const res of settingsHeld) {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(s.settingsNow()));
  }
  settingsHeld = null;
}
delete s.settings[KEY];

check('the page raised no script error', !page.scriptErrors().length, page.scriptErrors().slice(0, 5));
done();

// The reply box as slk's own box: what is typed in the page is written
// into slk's box for the thread, what slk's box holds shows in the page,
// and neither side's typing is lost to the other. The stub plays slk's
// side as threadpage_draft_fork.go does: a slot per thread, where each
// page's writes stand, writes it takes and does not apply. How slk
// merges two writers' text is held by Go tests (compose.MergeText); here
// the stub keeps both texts, one under the other. Run on lib.mjs's stub
// and headless Chrome; every person and message is invented.
//
//   node tools/pagetest/composer.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'design-review', self: 'U2', hold: '',
  // dm: the thread is in a direct message, which slk names without a #.
  dm: false,
  msgs: [
    ['1.0', 'U1', 'Nadia Brook', '9:41', 'AM', '<p>The receipts screen still shows last week\'s totals. Can someone look?</p>'],
    ['2.0', 'U3', 'Owen Pike', '9:58', 'AM', '<p>I can take it after the standup.</p>'],
  ],
  outcomes: [],
};
// slots is slk's box text per thread, acks where each page's writes into
// each stand ({ taken, applied } by page, by thread).
const slots = { 'C1/1.0': '', 'C1/7.0': 'a reply I started earlier' };
const acks = {};
// What slk does with a write: take it now ('apply'), keep it for later
// ('late'), or take it without applying it ('refuse').
let drafts = 'apply';
let late = [];
// The answer to a draft POST; the next one only. draftDelay is how long
// slk takes to queue a write, which it answers once queued.
let draftAnswer = 202;
let draftDelay = 0;
// slotAtSend is what slk's box held as each reply arrived: slk sends
// only what its box holds.
const slotAtSend = [];

function takeDraft(b) {
  const key = `${b.channel}/${b.thread}`;
  const a = ((acks[key] ||= {})[b.page] ||= { taken: 0, applied: 0 });
  if (b.seq <= a.taken) return;
  a.taken = b.seq;
  if ((b.after && b.after !== a.applied) || state.hold || drafts === 'refuse') return;
  const now = slots[key] ?? '';
  slots[key] = now === b.base || now === b.text ? b.text : `${now}\n${b.text}`;
  a.applied = b.seq;
}

function msgHTML([ts, uid, who, t, ap, body], cont) {
  const pending = ts.startsWith('local:');
  const cls = ['msg', cont && 'cont', uid === state.self && 'own', pending && 'pending'].filter(Boolean).join(' ');
  const when = pending ? '<span class="time sending">Sending</span>' : `<time class="time" title="Today at ${t} ${ap}">${t}<span class="ampm">${ap}</span></time>`;
  return `<article class="${cls}" id="m-${esc(ts)}">${when}<div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
}
const key = () => `${state.channel}/${state.ts}`;
const where = () => (state.dm ? state.chan : `#${state.chan}`);
const parts = {
  head: () => `<div class="head-in" data-title="Thread in ${esc(where())}"><span class="where">${esc(where())}</span><span class="chan">Thread from ${esc(state.msgs[0][2])}</span><span class="count">1 reply</span></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(key())}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map((m) => msgHTML(m, false)).join('') + '</div>',
  box() {
    const ack = Object.entries(acks[key()] || {}).map(([p, a]) => `${p}:${a.taken}:${a.applied}`).join(' ');
    return `<div data-team="${state.team}" data-thread="${esc(key())}" data-draft="${esc(slots[key()] ?? '')}" data-hold="${esc(state.hold)}" data-acks="${esc(ack)}" data-blocked="" data-also="${esc(state.dm ? 'Also send as direct message' : `Also send to #${state.chan}`)}" data-also-key="${state.dm ? 'Send as direct message too' : 'Send to channel too'}"></div>`;
  },
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};

const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'outcomes'],
  action: (b, res) => {
    if (b.type === 'draft') {
      const status = draftAnswer;
      draftAnswer = 202;
      setTimeout(() => {
        if (status === 202) {
          if (drafts === 'late') late.push(b);
          else takeDraft(b);
        }
        res.statusCode = status;
        res.end();
        if (status === 202 && drafts !== 'late') slk.push('box');
      }, draftDelay);
      return;
    }
    if (b.type === 'reply') slotAtSend.push(slots[`${b.channel}/${b.thread}`]);
    res.statusCode = 202;
    res.end();
  },
});
const push = slk.push;
const posts = slk.posts;
const writes = (from = 0) => posts.slice(from).filter((p) => p.type === 'draft');
// sends is what the page posted but its writes and its asks of how a
// text will read (draft-preview, a read: box.js asks as he types).
const sends = (from = 0) => posts.slice(from).filter((p) => p.type !== 'draft' && p.type !== 'draft-preview');

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, type, shot, size, consoleLines } = tab;
const boxState = () => js('({ value: box.value, focused: document.activeElement === box, start: box.selectionStart, note: document.getElementById("box-note").textContent, kind: document.getElementById("box-note").dataset.kind })');
// typeSlowly types text a key at a time, gap ms apart, as a person does.
async function typeSlowly(text, gap) {
  for (const ch of text) {
    await type(ch);
    await sleep(gap);
  }
}

await size(760, 900);
await tab.open(slk.url);
await tab.seen();

// ---------- typing in the page reaches slk's box ----------
await tab.key('i');
let mark = posts.length;
await type('on it');
await sleep(400);
let w = writes(mark);
check('what is typed is written into slk\'s box for the thread, at once', w.length === 1 && w[0].team === 'T1' && w[0].channel === 'C1' && w[0].thread === '1.0' && w[0].text === 'on it' && w[0].base === '' && w[0].seq === 1 && w[0].after === 0 && slots['C1/1.0'] === 'on it', w);
check('... and a write takes no outcome and sends nothing', sends(mark).length === 0, sends(mark));

mark = posts.length;
const t0 = Date.now();
await typeSlowly(', checking the totals', 25);
const took = Date.now() - t0;
await sleep(400);
w = writes(mark);
const most = Math.ceil(took / 300) + 1;
check(`typing ${', checking the totals'.length} keys over ${took} ms writes at most every 300 ms (${w.length} writes, at most ${most})`, w.length >= 2 && w.length <= most, w.map((x) => x.text));
check('... each write built on the last, and slk\'s box ends holding all of it', w.every((x, i) => i === 0 || (x.base === w[i - 1].text && (x.after === 0 || x.after === w[i - 1].seq))) && slots['C1/1.0'] === 'on it, checking the totals', { w, slot: slots['C1/1.0'] });

// ---------- typing in the terminal shows in the page ----------
await js('box.setSelectionRange(5, 5)'); // after "on it"
slots['C1/1.0'] = 'Yes, on it, checking the totals';
push('box');
await sleep(250);
let b = await boxState();
check('text typed in slk\'s box shows in the page\'s box', b.value === 'Yes, on it, checking the totals', b);
check('... and the caret stays by the text it was at', b.start === 'Yes, on it'.length, b);

// ---------- a part from before the page's write never takes its text ----------
drafts = 'late';
mark = posts.length;
await js('box.setSelectionRange(box.value.length, box.value.length)');
await type(' now');
await sleep(400);
push('box'); // slk's box as it stood before the write landed
await sleep(250);
b = await boxState();
check('a part rendered before slk took the page\'s write leaves what was typed', b.value === 'Yes, on it, checking the totals now' && writes(mark).length === 1, { b, w: writes(mark) });
// The terminal types meanwhile; then slk takes the page's write.
slots['C1/1.0'] = 'Yes, on it, checking the totals!';
drafts = 'apply';
for (const x of late.splice(0)) takeDraft(x);
push('box');
await sleep(250);
b = await boxState();
check('typed in both at once: the page shows what slk made of both, losing neither', b.value === 'Yes, on it, checking the totals!\nYes, on it, checking the totals now' && b.value === slots['C1/1.0'], { b, slot: slots['C1/1.0'] });

// ---------- slk holds writes while its box is busy ----------
await js('box.value = ""; box.dispatchEvent(new Event("input"))');
await sleep(400);
state.hold = 'slk is sending a file from this box. What you type here goes in when it is done.';
push('box');
await sleep(250);
mark = posts.length;
await type('the file is up');
await sleep(500);
b = await boxState();
check('while slk holds its box, the page says why under the box and writes nothing', writes(mark).length === 0 && b.note === state.hold && b.kind === 'blocked', { b, w: writes(mark) });
state.hold = '';
slots['C1/1.0'] = '';
push('box');
await sleep(500);
w = writes(mark);
check('once slk takes writes again, the page writes what was typed meanwhile', w.length === 1 && w[0].text === 'the file is up' && slots['C1/1.0'] === 'the file is up' && (await boxState()).note === '', { w, slot: slots['C1/1.0'] });

// ---------- a write slk did not apply is written again ----------
drafts = 'refuse';
mark = posts.length;
await type('!');
await sleep(400);
drafts = 'apply';
await sleep(1500);
w = writes(mark);
check('a write slk took and did not apply is written again from slk\'s box as the part showed it', w.length >= 2 && w.at(-1).after === 0 && w.at(-1).base === 'the file is up' && slots['C1/1.0'] === 'the file is up!', { w, slot: slots['C1/1.0'] });
draftAnswer = 500;
mark = posts.length;
await type('!');
await sleep(1800);
w = writes(mark);
check('a write that never reached slk\'s queue is written again', w.length >= 2 && w.at(-1).after === 0 && slots['C1/1.0'] === 'the file is up!!', { w, slot: slots['C1/1.0'] });

// ---------- a send writes slk's box first ----------
await js('box.value = ""; box.dispatchEvent(new Event("input"))');
await sleep(400);
mark = posts.length;
draftDelay = 150;
await type('Fixed, the totals are right now.');
await tab.key('Enter');
await sleep(400);
draftDelay = 0;
const sent = posts.slice(mark);
const r = sent.find((x) => x.type === 'reply');
check('Enter right after typing writes the text into slk\'s box, and the reply goes once slk queued it', r && r.text === 'Fixed, the totals are right now.' && !('draft' in r) && slotAtSend.at(-1) === r.text, { sent, slotAtSend });
// slk sent it: its box is empty, and the reply shows as sending.
slots['C1/1.0'] = '';
state.outcomes.push([r.id, 'pending']);
push('box', 'outcomes');
await sleep(300);
check('slk took the send: the box empties, and writes nothing back', (await boxState()).value === '' && writes(posts.indexOf(r)).length === 0, { b: await boxState(), w: writes(posts.indexOf(r)) });

// ---------- a switch in the middle of typing ----------
mark = posts.length;
await type('half a thought');
await sleep(50);
state.ts = '7.0';
push('head', 'thread', 'box');
await sleep(300);
w = writes(mark);
b = await boxState();
check('slk switched threads mid-typing: what was typed is written into the thread it was typed for', slots['C1/1.0'] === 'half a thought' && w.every((x) => x.thread === '1.0'), { slot: slots['C1/1.0'], w });
check('... and the box shows the new thread\'s box', b.value === 'a reply I started earlier', b);
state.ts = '1.0';
push('head', 'thread', 'box');
await sleep(300);
check('back in the first thread, its text is there', (await boxState()).value === 'half a thought', await boxState());
// slk pointed the box at another thread and back under his typing: the
// page says nothing of slk moving and holds no key. The box's first send
// is refused once and says so (the send guard, page.js), and his words
// stay in it.
{
  const from = posts.length;
  await tab.key('Enter');
  await sleep(300);
  const got = { said: await js("document.body.innerText.match(/Keys held|on its own/g) || []"), sent: sends(from).map((p) => p.type), box: await boxState() };
  check('... and slk having pointed the box he typed in elsewhere, the page says nothing of slk moving; his Enter sends nothing once, the line over the box says the box now replies to this thread, and his words stay in it',
    !got.said.length && !got.sent.length && got.box.value === 'half a thought' && /^Not sent: this box now replies to .*Press Enter again to send\.$/.test(got.box.note), got);
}

// ---------- a reload ----------
mark = posts.length;
await type(', and more');
await tab.reload();
await tab.seen();
w = writes(mark);
check('a reload right after typing writes what slk had not taken, as the page goes', slots['C1/1.0'] === 'half a thought, and more' && w.length >= 1, { slot: slots['C1/1.0'], w });
check('... and the reloaded page shows it', (await boxState()).value === 'half a thought, and more', await boxState());

// ---------- a click on the box's own row ----------
// A click on a button or the tick under the text takes no cursor out of
// the box: the caret stays by the text it was at, and the next key types
// there. The key is a real one: Input.insertText finds the box again
// when the cursor has left it.
const rowAt = () => js(`({ inBox: document.activeElement === box, open: document.getElementById('box-shell').classList.contains('on'), tick: document.getElementById('broadcast').checked, before: box.value.slice(0, box.selectionStart), after: box.value.slice(box.selectionEnd) })`);
// clickInRow clicks sel with the caret between "hello" and " world",
// then types w: at is the box after the click, typed after the key.
async function clickInRow(sel) {
  await tab.click('#box');
  await js('box.value = "hello world"; box.dispatchEvent(new Event("input")); box.setSelectionRange(5, 5)');
  await tab.click(sel);
  const at = await rowAt();
  await tab.key('w');
  const typed = await rowAt();
  return { at, typed, kept: at.inBox && at.open && at.before.startsWith('hello') && at.after === ' world', types: typed.inBox && typed.before === `${at.before}w` && typed.after === ' world' };
}
let k = await clickInRow('#compose .also');
check('a click on "Also send to" ticks it', k.at.tick, k);
check('... and leaves the cursor in the box, open, its caret where it was', k.kept, k);
check('... so the next key types there', k.types, k);
k = await clickInRow('#compose .also .chk');
check('a click on its square unticks it, the caret still in the box, and the next key types there', !k.at.tick && k.kept && k.types, k);
// The click the tick itself gets (Space's, with the cursor on it) ticks it once.
const ticked = await js('(document.getElementById("broadcast").click(), document.getElementById("broadcast").checked)');
check('a click on the tick itself, as Space makes, ticks it', ticked && (await js('document.getElementById("broadcast").labels[0].textContent')) === 'Also send to #design-review', ticked);
await js('(document.getElementById("broadcast").click(), 0)');
await cdp('Page.setInterceptFileChooserDialog', { enabled: true }); // Attach opens no dialog here
for (const [name, sel] of [['Emoji', '.tool[data-list="emoji"]'], ['Mention someone', '.tool[data-list="mention"]'], ['Attach a file', '.tool[data-attach]'], ['Preview the draft', '.dp-tool']]) {
  k = await clickInRow(`#compose ${sel}`);
  check(`a click on ${name} leaves the caret in the box, and the next key types there`, k.kept && k.types, k);
}
await cdp('Page.setInterceptFileChooserDialog', { enabled: false });
await tab.click('#compose .dp-tool'); // the preview hidden again
await tab.key('Escape');
await sleep(400);

// ---------- another page writes ----------
// Another page's write reaches this page as the terminal's does: as what
// slk's box holds. This page's own acks are told apart by its name.
const other = { page: 'page-b', seq: 1, after: 0, base: slots['C1/1.0'], text: 'half a thought, and more. From the other page.', channel: 'C1', thread: '1.0' };
takeDraft(other);
push('box');
await sleep(250);
check('another page\'s write shows in this page\'s box', (await boxState()).value === other.text, await boxState());

// ---------- Tab walks the box's buttons ----------
// The box stays open while the cursor is on one of its buttons, so the
// keyboard reaches each of them: Tab from the text, Enter or Space
// presses, Esc leaves the box.
const boxAt = () => js(`(() => {
  const a = document.activeElement, shell = document.getElementById('box-shell');
  return { on: a === box ? 'text' : a.id === 'broadcast' ? 'also' : a.dataset?.list || (a.dataset && 'attach' in a.dataset ? 'attach' : '') || (a.classList.contains('dp-tool') ? 'preview' : '') || (a.id === 'send' ? 'send' : a.localName),
    open: shell.classList.contains('on'), tools: !!shell.querySelector('.tools').getClientRects().length,
    line: [...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')) };
})()`);
// A message is selected under the box throughout: Enter on a button is
// the button's, never the message's.
await tab.click('#m-2\\.0 .body p');
const selected = () => js("document.querySelector('.msg.sel')?.id || ''");
await tab.click('#box');
const walk = [];
for (let i = 0; i < 6; i++) {
  await tab.key('Tab');
  walk.push(await boxAt());
}
check('Tab from the box\'s text walks its buttons, the box open all the way: Emoji, Mention, Attach, Preview, Also send to, Send', walk.map((x) => x.on).join(' ') === 'emoji mention attach preview also send' && walk.every((x) => x.open && x.tools), walk);
// On a button the key line names it, as a form's does on its buttons:
// what Enter presses (Space, on the tick), then Tab and Esc. Tab from
// Send, the last, leaves the box, and the line says so.
const named = ['↵ Emoji', '↵ Mention someone', '↵ Attach a file', '↵ Preview the draft', `Space ${await js('document.getElementById("also-label").textContent')}`, '↵ Send'];
check('on each of the box\'s buttons the key line names it, then Tab and Esc: "↵ Emoji, Tab Next button, Esc Stop writing", Space on the tick, and "Tab Leave the box" on Send', JSON.stringify(walk.map((x) => x.line)) === JSON.stringify(named.map((first, i) => [first, i === 5 ? 'Tab Leave the box' : 'Tab Next button', 'Esc Stop writing'])) && named[4].startsWith('Space Also send to #'), walk.map((x) => x.line));
// A line a few pixels short of the three keeps the button and Esc: Tab
// gives way.
await js("(() => { const h = document.getElementById('hints'); h.style.maxWidth = `${h.lastElementChild.getBoundingClientRect().right - h.getBoundingClientRect().left - 8}px`; slk.keyline(); })()");
const tight = (await boxAt()).line;
await js("(() => { document.getElementById('hints').style.maxWidth = ''; slk.keyline(); })()");
check('a key line too narrow for the three keeps the button\'s hint and Esc, whole, and drops Tab', JSON.stringify(tight) === JSON.stringify(['↵ Send', 'Esc Stop writing']), tight);
await tab.key('Tab', { shift: true });
await tab.key(' ');
b = await js('({ also: document.getElementById("broadcast").checked, at: document.activeElement.id, open: document.getElementById("box-shell").classList.contains("on") })');
check('Space on "Also send to" ticks it, the box still open', b.also && b.at === 'broadcast' && b.open, b);
await tab.key(' ');
await js('(() => { window.picks = 0; document.querySelector("#compose input[type=file]").click = () => { picks++; }; })()');
for (let i = 0; i < 2; i++) await tab.key('Tab', { shift: true });
await tab.key('Enter');
check('Enter on Attach a file opens the file dialog, sends nothing, and leaves the selected message as it is', (await boxAt()).on === 'attach' && (await js('picks')) === 1 && sends(mark).every((p) => p.type !== 'reply') && (await selected()) === 'm-2.0', { at: await boxAt(), picks: await js('picks'), sends: sends(mark), sel: await selected() });
// j and k on a button move no selection: the box has the keys.
await tab.key('j');
await tab.key('k');
check('j and k on a button of the box move no selection and keep the cursor on the button', (await boxAt()).on === 'attach' && (await selected()) === 'm-2.0', { at: await boxAt(), sel: await selected() });
await tab.key('Escape');
b = await boxAt();
check('Esc on a button of the box leaves the box, as Esc in its text does', b.on === 'body' && !b.open, b);

await shot('760-composer.png');

// ---------- text scrolled out of view above the box ----------
// A box that hides text above it fades the top of its text, a line deep
// (text-above, page.js), so it never looks like a box that shows all it
// holds; with the text at its top, and once a send empties the box, the
// fade is gone.
const fade = async () => {
  await sleep(200);
  return js('(() => { const cs = getComputedStyle(box); const mask = cs.webkitMaskImage || cs.maskImage || "none"; return { top: Math.round(box.scrollTop), most: box.scrollHeight - box.clientHeight, fades: mask !== "none", deep: parseFloat((mask.match(/([\\d.]+)px\\)$/) || [])[1]), line: parseFloat(cs.lineHeight), len: box.value.length }; })()');
};
await tab.key('i');
await js('box.value = ""; box.dispatchEvent(new Event("input"))');
await sleep(400);
let faded = await fade();
check('the box empty: nothing fades', faded.len === 0 && faded.top === 0 && !faded.fades, faded);
await type(Array.from({ length: 16 }, (_, i) => `line ${i + 1} of a long reply`).join('\n'));
faded = await fade();
check('more lines than the box shows, the first ones scrolled out above: the top of its text fades', faded.most > 0 && faded.top > 0 && faded.fades, faded);
check('the box shows more than one line of it: the fade is one line deep', faded.deep === faded.line, faded);
await tab.asReader('(box.scrollTop = 0, true)');
faded = await fade();
check('the same text scrolled back to its top: nothing fades', faded.most > 0 && faded.top === 0 && !faded.fades, faded);
await tab.asReader('(box.scrollTop = box.scrollHeight, true)');
faded = await fade();
check('scrolled down again, it fades again', faded.top > 0 && faded.fades, faded);
mark = posts.length;
await sleep(450);
await tab.key('Enter');
await sleep(400);
const long = posts.slice(mark).find((x) => x.type === 'reply');
slots['C1/1.0'] = '';
if (long) state.outcomes.push([long.id, 'pending']);
push('box', 'outcomes');
faded = await fade();
check('a send empties the box, and nothing fades', !!long && faded.len === 0 && faded.top === 0 && !faded.fades, { sent: !!long, faded });

// ---------- "Also send to #channel" in a narrow box ----------
// In a 400 px window the box's row of buttons is narrower than the
// tick's words: they end in an ellipsis inside the box, as a long name
// does elsewhere on the page, and their title says them whole. At 760
// they read whole.
const alsoAt = () => js(`(() => {
  const l = document.getElementById('also-label');
  const text = document.createRange();
  text.selectNodeContents(l);
  const right = (r) => Math.round(r.getBoundingClientRect().right);
  return { words: l.textContent, title: l.title, label: right(l), text: right(text), row: right(l.closest('.tools')), cut: l.scrollWidth > l.clientWidth, ends: getComputedStyle(l).textOverflow };
})()`);
await size(400, 900);
await tab.click('#box');
let also = await alsoAt();
check('400 wide: "Also send to #design-review" ends in an ellipsis inside the box, and its title says it whole', also.words === 'Also send to #design-review' && also.cut && also.ends === 'ellipsis' && also.label <= also.row && also.title === also.words, also);
await shot('400-composer-also-send.png');
await size(760, 900);
also = await alsoAt();
check('760 wide: it reads whole, its title the same words', !also.cut && also.text <= also.label && also.label <= also.row && also.title === also.words, also);

// ---------- a thread in a direct message ----------
// slk names a direct message without a #, and says so in the header, in
// the tick's words and in the key line's words for Alt+Enter; the page
// shows each as slk wrote it. (The tab's title is the pinned list's
// here, which slk words the same way: internal/ui holds that.)
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
await tab.key('Escape');
await size(1440, 900);
await tab.key('i');
await sleep(300);
check('a channel\'s thread: the key line\'s Alt+↵ reads "Send to channel too"', (await keyline()).at(-1) === 'Alt+↵ Send to channel too', await keyline());
await tab.key('Escape');
await size(760, 900);
Object.assign(state, { channel: 'D1', ts: '3.0', chan: 'Dana Whitlock', dm: true });
push('head', 'thread', 'box');
await sleep(400);
const inDM = await js('({ where: document.querySelector("#head .where").textContent, tick: document.getElementById("broadcast").labels[0].textContent })');
check('a direct message\'s thread: the header and the tick name it without a #', inDM.where === 'Dana Whitlock' && inDM.tick === 'Also send as direct message', inDM);
await size(1440, 900);
await tab.key('i');
await sleep(300);
check('... and the key line\'s Alt+↵ reads "Send as direct message too", as the tick beside the box says', (await keyline()).at(-1) === 'Alt+↵ Send as direct message too', await keyline());
await shot('1440-composer-direct-message.png');
await tab.key('Escape');
// The tick's words for a direct message are cut the same way.
await size(400, 900);
await tab.click('#box');
also = await alsoAt();
check('400 wide, a direct message: "Also send as direct message" ends in an ellipsis inside the box, and its title says it whole', also.words === 'Also send as direct message' && also.cut && also.ends === 'ellipsis' && also.label <= also.row && also.title === also.words, also);
await shot('400-composer-also-send-direct-message.png');
await tab.key('Escape');
await size(760, 900);

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
// page-test: fast gate skips areas=composer

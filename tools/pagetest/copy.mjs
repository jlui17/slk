// A copy on the page reaches the browser's clipboard: each copy of a
// message (Copy link on the bar, Copy text and Copy link in More, y, C,
// and c's code block or URL) puts on the clipboard what slk copied, and
// the page says "Copied" only then. The clipboard is the checks' stand-in
// (lib.mjs, clipboardOf), never the Mac's: it takes a write as Chrome
// does, only inside the reader's press, for about 5 s, so a link slk
// gives later still lands only because the write started in the press
// (copy.js). With the browser's write refused, the page says so, never
// "Copied", and offers the text to take by hand. The write permission is
// Chrome's default but in the rows of the refusal. slk's answers are the
// stub's; every person and message is invented.
//
//   node tools/pagetest/copy.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc, clipboardOf, confirmed, confirms } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  team: 'T1', channel: 'C1', ts: '1.0', chan: 'release-desk',
  msgs: [
    { ts: '1.0', who: 'Nadia Brook', body: '<p>The build is green again. The fix was:</p><pre><code>retry_limit = 3</code></pre>' },
    { ts: '2.0', who: 'Rafa Linde', body: '<p>Notes from the run: example.com/run</p>' },
  ],
  outcomes: [], // [id, state, reason, copied]
  more: null,
};
// What slk copies for each message, as the Go side gives it: the text
// as y copies it, Slack's link, and the pieces c offers.
const COPIES = {
  '1.0': {
    text: 'The build is green again. The fix was:\n```\nretry_limit = 3\n```',
    link: 'https://acme.slack.com/archives/C1/p1000',
    pieces: [{ code: true, label: 'Code block 1', text: 'retry_limit = 3', detail: '1 line' }, { code: false, label: 'URL', text: 'https://example.com/fix' }],
    digest: 'aa11',
  },
  '2.0': {
    text: 'Notes from the run: https://example.com/run',
    link: 'https://acme.slack.com/archives/C1/p2000?thread_ts=1.0',
    pieces: [{ code: false, label: 'URL', text: 'https://example.com/run' }],
    digest: 'bb22',
  },
};

const msgHTML = (m) => `<article class="msg" id="m-${esc(m.ts)}"><time class="time" title="Today at 9:41 AM">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(m.who)}</span></div><div class="body">${m.body}</div></div></article>`;
const moreHTML = () => {
  const a = state.more;
  if (!a) return '';
  const c = COPIES[a.ts];
  return `<div data-id="${esc(a.id)}" data-message="${esc(a.ts)}" data-pieces="${c.digest}" data-tab="false" data-pane="false" data-own="false">`
    + '<ul class="pieces">' + c.pieces.map((p) => `<li data-kind="${p.code ? 'code' : 'link'}" data-text="${esc(p.text)}" data-detail="${esc(p.detail || '')}">${esc(p.label)}</li>`).join('')
    + '</ul><ul class="links"></ul><ul class="reacted"></ul><ul class="previews"></ul></div>';
};
const parts = {
  head: () => `<div class="head-in" data-title="Thread in #${esc(state.chan)}"><span class="where">#${esc(state.chan)}</span><span class="chan">Thread from Nadia Brook</span><span class="count">1 reply</span></div>`,
  thread: () => `<div class="msgs" data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}"><div class="day" id="d-1.0">Today</div>` + state.msgs.map(msgHTML).join('') + '</div>',
  box: () => `<div data-team="${state.team}" data-thread="${esc(state.channel + '/' + state.ts)}" data-draft="" data-blocked="" data-also="Also send to #${esc(state.chan)}"></div>`,
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why, copied]) => `<i data-id="${esc(id)}" data-state="${st}"${copied ? ` data-copied="${esc(copied)}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>',
  more: moreHTML,
};

const posts = [];
// hold keeps the next copy pending until release(): Slack's link comes
// late.
let hold = false;
let release = () => {};
function copied(b) {
  const c = COPIES[b.message];
  return b.what === 'text' ? c.text : b.what === 'link' ? c.link : c.pieces[b.piece].text;
}
function slkTakes(b) {
  if (b.type === 'message-more') {
    state.more = { id: b.id, ts: b.message };
    state.outcomes.push([b.id, 'done']);
    slk.push('more', 'outcomes');
    return;
  }
  if (b.type !== 'copy') return;
  state.outcomes.push([b.id, 'pending']);
  slk.push('outcomes');
  const settle = () => {
    const o = state.outcomes.find((x) => x[0] === b.id);
    o[1] = 'done';
    o[3] = copied(b);
    slk.push('outcomes');
  };
  if (hold) release = settle;
  else setTimeout(settle, 100);
}
const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'outcomes'],
  action: (b, res) => {
    posts.push(b);
    res.statusCode = 202;
    res.end();
    setTimeout(() => slkTakes(b), 20);
  },
});

// ---------- the page ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, key } = tab;
const until = async (fn, ms = 3000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const q = (ts) => `#m-${ts.replace('.', '\\\\.')}`;
const noteOf = (ts) => js(`document.querySelector('${q(ts)} .note')?.textContent || ''`);
const pick = async (ts) => {
  await tab.click(`#m-${ts.replace('.', '\\.')} .body p`);
  await until(async () => (await js(`document.querySelector('${q(ts)}')?.classList.contains('sel')`)));
};
// The clipboard: no row but the refusals denies its write.
const { read: clip, mark, denyWrites, copyKey } = clipboardOf(tab);
const sent = (what) => posts.filter((p) => p.type === 'copy' && p.what === what);
const offer = () => js(`(() => { const o = document.querySelector('.copy-offer'); return o && !o.hidden ? { text: o.querySelector('.copy-offer-text')?.textContent || '', why: o.querySelector('.copy-offer-why')?.textContent || '' } : null; })()`);

// The reader's Chrome: the page has his focus, and Chrome's default
// permissions.
await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
await cdp('Page.navigate', { url: slk.url });
await until(async () => (await js(`!!document.querySelector('${q('1.0')}')`)));

// quiet waits until the page confirms nothing: the same words said again
// while their toast shows make no second toast (toasts.js).
const quiet = () => until(async () => !(await confirmed(tab)).length, 6000);
// copies runs press and checks that the clipboard then holds want and a
// toast says said, with nothing left under the message ts.
async function copies(name, ts, press, want, said) {
  check(`(the clipboard is marked before ${name})`, (await mark(`before ${name}`)) === 'ok', 'the page could not write the mark');
  await quiet();
  await press();
  // The toast goes after a while: it is the one the wait saw.
  const saw = await until(() => confirms(tab, said));
  const got = { clip: await clip(), saw, said: await confirmed(tab), note: await noteOf(ts) };
  check(`${name}: the clipboard holds ${JSON.stringify(want)}, and a toast says "${said}"`, got.clip === want && saw && !got.note, got);
}

await pick('1.0');
await copies('Copy link on the bar', '1.0', () => tab.click(`#m-1\\.0 > .acts button[data-action="copy"]`), COPIES['1.0'].link, 'Copied the link to this message');
await copies('y', '1.0', () => key('y'), COPIES['1.0'].text, 'Copied the text');
await copies('C', '1.0', () => key('C'), COPIES['1.0'].link, 'Copied the link to this message');
await copies('Copy text in More', '1.0', async () => {
  await key('M');
  await until(async () => (await js(`!!document.querySelector('#more-menu .more-row')`)));
  await key('y');
}, COPIES['1.0'].text, 'Copied the text');
await copies('Copy link in More', '1.0', async () => {
  await key('M');
  await until(async () => (await js(`!!document.querySelector('#more-menu .more-row')`)));
  await tab.click('#more-menu .more-row:nth-of-type(2)');
}, COPIES['1.0'].link, 'Copied the link to this message');
await copies('c, then 1: the code block', '1.0', async () => {
  await key('c');
  await until(async () => (await js(`document.querySelectorAll('#more-menu .more-row').length`)) === 2);
  await key('1');
}, 'retry_limit = 3', 'Copied the code block');
await pick('2.0');
await copies('c on a message with one URL', '2.0', () => key('c'), 'https://example.com/run', 'Copied the URL');

// Slack's link 6 s after the press, past the 5 s Chrome gives a write
// after it: the write started in the press still lands.
hold = true;
check('(the clipboard is marked before a late link)', (await mark('before a late link')) === 'ok', '');
await quiet();
await key('C');
await until(async () => (await noteOf('2.0')) === 'Getting the link from Slack…');
const early = { clip: await clip(), note: await noteOf('2.0'), said: await confirmed(tab) };
check('while Slack has not given the link, the clipboard keeps what it had and nothing says Copied', early.clip === 'before a late link' && !early.note.includes('Copied') && !early.said.length, early);
await sleep(6000);
// The stand-in's own rule, which is Chrome's: a write the page starts now,
// with no press of his in the last 5 s, is refused.
const outside = await js(`navigator.clipboard.writeText('outside a press').then(() => 'taken', (e) => e.name + ': ' + e.message)`);
check('(the stand-in refuses a write with no press behind it, as Chrome does, and keeps what it had)', outside === "NotAllowedError: Failed to execute 'writeText' on 'Clipboard': Write permission denied." && (await clip()) === 'before a late link', { outside, clip: await clip() });
hold = false;
release();
const lateSaid = await until(() => confirms(tab, 'Copied the link to this message'));
const late = { clip: await clip(), lateSaid, note: await noteOf('2.0') };
check('the link that came 6 s after the press is on the clipboard, and then the page says Copied, the note under the message gone', late.clip === COPIES['2.0'].link && lateSaid && !late.note, late);

// ---------- the browser refuses the write ----------
check('(the clipboard is marked before the refusal)', (await mark('before the refusal')) === 'ok', '');
denyWrites(true);
// The toast of the late link shows over the first message's corner.
await quiet();
await pick('1.0');
await tab.click(`#m-1\\.0 > .acts button[data-action="copy"]`);
await until(async () => !!(await offer()));
await until(async () => (await noteOf('1.0')).startsWith('Not copied'));
const refused = { clip: await clip(), note: await noteOf('1.0'), offer: await offer(), toast: await js(`document.querySelector('.toast:not([hidden])')?.title || ''`) };
check('with the write refused, the clipboard keeps what it had', refused.clip === 'before the refusal', refused);
check('... the note under the message says it was not copied, never Copied', refused.note.startsWith('Not copied') && !refused.note.includes('Copied the'), refused.note);
check('... and the page offers the link to take by hand', refused.offer?.text === COPIES['1.0'].link, refused.offer);
await tab.shot('760-copy-refused.png');
// He takes it: a click writes it again (refused again) and selects the
// whole link, and ⌘C copies it.
const toast = () => js(`document.querySelector('.toast:not([hidden])')?.title || ''`);
await tab.click('.copy-offer .copy-offer-text');
await until(async () => (await toast()).startsWith('The browser refused again'));
const chosen = { selected: await js('getSelection().toString()'), toast: await toast(), clip: await clip() };
check('a click on the offered link tries again, and with the write still refused selects all of it and says so', chosen.selected === COPIES['1.0'].link && chosen.toast.startsWith('The browser refused again') && chosen.clip === 'before the refusal', chosen);
await copyKey();
await until(async () => !(await offer()));
// The toast first: it goes while the clipboard is read from the other tab.
const takenSaid = await until(() => confirms(tab, 'Copied'));
const taken = { clip: await clip(), offer: await offer(), said: takenSaid };
check('... his own ⌘C puts it on the clipboard, the offer goes, and the page says Copied', taken.clip === COPIES['1.0'].link && !taken.offer && taken.said, taken);
await quiet();

// The text, refused, then the browser lets the page write again, as by
// default: a click on the offer copies it, every line, inside the click.
await key('y');
await until(async () => (await offer())?.text === COPIES['1.0'].text);
check('y refused: the note says not copied, and the offer holds the text, every line', (await noteOf('1.0')).startsWith('Not copied') && (await offer())?.text === COPIES['1.0'].text, { note: await noteOf('1.0'), offer: await offer() });
denyWrites(false);
await tab.click('.copy-offer .copy-offer-text');
await until(async () => !(await offer()));
const againSaid = await until(() => confirms(tab, 'Copied'));
const again = { clip: await clip(), offer: await offer(), said: againSaid };
check('... with the write allowed again, a click on the offer copies the text and says Copied', again.clip === COPIES['1.0'].text && !again.offer && again.said, again);

check('no script errors', tab.scriptErrors().length === 0, tab.scriptErrors());

// A page that is no secure context has no clipboard, in Chrome and here.
await cdp('Page.navigate', { url: 'data:text/html,<p>plain</p>' });
await until(() => js(`document.body?.textContent === 'plain'`).catch(() => false));
const plain = await js('[isSecureContext, typeof navigator.clipboard]');
check('(a page that is not a secure context has no navigator.clipboard, as in Chrome)', plain.join() === 'false,undefined', plain);
await js('(getSelection().selectAllChildren(document.body), 0)');
const ran = await tab.asReader(`document.execCommand('copy')`);
check(`(document.execCommand('copy') in his key puts the selection on the stand-in, there too)`, ran === true && (await clip()) === 'plain', { ran, clip: await clip() });
done();

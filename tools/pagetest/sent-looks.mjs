// A message of his stands at the same pixels while the page shows it,
// while slk shows it as being sent, and once it is sent. The page draws
// a send before slk has a message for it (box.js) with the body slk's
// preview ask draws for the text, which is the body slk's own message
// then has (TestPageDraftPreviewIsThePlaceholderInEveryStyle in
// internal/ui holds the two to the same bytes). For each text of the
// fixture (fixture/sentlooks/looks.json, written by TestSentLooksFixture
// in internal/gui from slk's own conversion and render: bold, slanted,
// struck, code, a code block, a quote, lists, links, a text that wraps)
// every line of every run of words, and every element of the body, is
// measured in the three, and the three are the same: only the ink and
// the mark differ. Run on lib.mjs's stub and headless Chrome.
//
//   node tools/pagetest/sent-looks.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const looks = JSON.parse(fs.readFileSync(fixture('sentlooks', 'looks.json'), 'utf8'));
const RING = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>';
const YOU = 'Owen Pike';

// The stub slk: it draws a text when asked (the fixture's render), takes
// a reply, and shows what the check tells it to.
let preview = '<div></div>';
let own = null; // his message as slk shows it: { ts, body }
let outcomes = [];
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #design-review"><span class="where">#design-review</span><span class="chan">Thread from Nadia Brook</span><span class="count">0 replies</span></div>',
  thread() {
    const mine = !own ? '' : `<article class="msg own${own.ts.startsWith('local:') ? ' pending' : ''}" id="m-${own.ts}">${own.ts.startsWith('local:') ? `<span class="time sending">${RING}Sending</span>` : '<time class="time" title="Today at 10:02 AM">10:02<span class="ampm">AM</span></time>'}<div class="main"><div class="who"><span class="name">${YOU}</span></div><div class="body">${own.body}</div></div></article>`;
    return `<div class="msgs" data-team="T1" data-thread="C1/1.0" data-you="${YOU}"><div class="day" id="d-1.0">Today</div><article class="msg" id="m-1.0"><time class="time" title="Today at 9:41 AM">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Nadia Brook</span></div><div class="body"><p>Can someone look?</p></div></div></article>${mine}</div>`;
  },
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #design-review" data-placeholder="Reply…"></div>',
  outcomes: () => `<div>${outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('')}</div>`,
  'draft-preview': () => preview,
};
const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    if (b.type !== 'draft-preview') return;
    const html = looks.find((l) => l.text === b.text)?.html;
    if (html === undefined) return;
    preview = `<div data-team="${b.team}" data-channel="${b.channel}" data-thread="${b.thread}" data-seq="${b.seq}"><div class="body">${html}</div></div>`;
    slk.push('draft-preview');
  },
});
const tab = await browser({ width: 760, height: 900 });
const { js } = tab;
await tab.size(760, 900);
await tab.open(slk.url);
await tab.seen();
const landed = async () => {
  await sleep(150);
  await tab.seen();
};

// measured is where a message's body stands: each line of each run of
// words with its words, and each element with its tag, all to half a
// pixel; and its inks.
const MEASURED = `(sel) => {
  const m = document.querySelector(sel);
  if (!m) return null;
  const body = m.querySelector('.body');
  const box = (b) => [b.left, b.top, b.width, b.height].map((n) => Math.round(n * 2) / 2);
  const words = [];
  const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    if (!n.data.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    words.push([n.data, ...[...r.getClientRects()].map(box)]);
  }
  const els = [...body.querySelectorAll('*')].map((el) => [el.tagName, ...box(el.getBoundingClientRect())]);
  const inks = [...new Set([...body.querySelectorAll('*')].map((el) => getComputedStyle(el).color))];
  return { at: { msg: box(m.getBoundingClientRect()).slice(0, 3), body: box(body.getBoundingClientRect()), words, els }, inks, mark: m.querySelector('.time').textContent, html: body.innerHTML };
}`;
const measured = (sel) => js(`(${MEASURED})(${JSON.stringify(sel)})`);
const q = JSON.stringify;

await tab.click('#box');
let n = 0;
for (const look of looks) {
  const from = slk.posts.length;
  await js(`(box.value = ${q(look.text)}, box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' })), 0)`);
  await landed();
  await tab.key('Enter');
  await sleep(50);
  const page = await measured('#thread .unsent-msgs > .msg');
  const sent = slk.posts.slice(from).filter((p) => p.type === 'reply');
  check(`${look.name}: the page shows the send with the body slk draws for it, marked Sending`, sent.length === 1 && sent[0].text === look.text && page?.mark === 'Sending' && page.at.words.length > 0, { sent, page });
  n++;
  own = { ts: `local:${n}`, body: look.html };
  outcomes = [[sent[0]?.id, 'pending']];
  slk.push('outcomes', 'thread');
  await landed();
  const pending = await measured(`#m-local\\:${n}`);
  const gone = await js(`document.querySelectorAll('#thread .unsent-msgs > .msg').length`);
  check(`${look.name}: slk's message being sent stands where the page drew it: every line of words and every element, to half a pixel`, gone === 0 && q(pending?.at) === q(page?.at), { page: page?.at, pending: pending?.at });
  check(`${look.name}: ... in the same quiet ink, all of it`, q(pending?.inks) === q(page?.inks) && page?.inks.length === 1, { page: page?.inks, pending: pending?.inks });
  own = { ts: `3.${n}`, body: look.html };
  outcomes = [[sent[0]?.id, 'done']];
  slk.push('outcomes', 'thread');
  await landed();
  const done1 = await measured(`#m-3\\.${n}`);
  check(`${look.name}: ... and the sent message stands there too`, q(done1?.at) === q(page?.at), { page: page?.at, sent: done1?.at });
  own = null;
  slk.push('thread');
  await landed();
}

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
// page-test: areas=composer

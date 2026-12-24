// A page that was open while slk started again shows what the slk that
// answers now has, whatever the two commit numbers are: the page names
// the slk its number is of (commits?since=N&process=P), and a slk that
// is another answers with a snapshot. The number of the page's slk says
// nothing in another: one that had made few commits left the page a
// number the new slk was already past, and the page got only the new
// slk's later commits, without the conversation its first commit held.
// After the snapshot the page asks from its number in the new slk. A
// toast's id names its slk too (internal/gui/toasts.go): the new slk's
// first toast is one the page has not shown. A list slk feeds only when
// asked (the finder's, the emoji picker's) is one the new slk has not
// fed: its snapshot lacks the part, the page empties its copy, and what
// is open asks the new slk and shows its list.
// Run on lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/restarted-slk.mjs   (tools/page-test.sh runs every check)
import crypto from 'node:crypto';
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

// ---------- the stub slk ----------
const state = {
  msgs: [
    ['1.0', 'Nadia Brook', '9:41', '<p>The van is booked for Friday.</p>'],
    ['2.0', 'Owen Pike', '9:58', '<p>I can load it in the morning.</p>'],
  ],
  toasts: [], // what slk said, each [its number, its words]
  channels: ['moving-day', 'van-hire'], // what slk's finder finds
  emoji: { tada: '🎉', taco: '🌮' }, // what its emoji picker finds
  // Each list as slk took it when the page asked, null until this slk is
  // asked; fed counts the asks, and done is the asks this slk answered.
  finder: null,
  picker: null,
  fed: 0,
  done: [],
};
const msgHTML = ([ts, who, t, body]) => `<article class="msg" id="m-${esc(ts)}"><time class="time" title="Today at ${t} AM">${t}<span class="ampm">AM</span></time><div class="main"><div class="by"><span class="who">${esc(who)}</span></div><div class="text">${body}</div></div></article>`;
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #moving-day"><span class="where">#moving-day</span><span class="chan">Thread from Nadia Brook</span></div>',
  thread: () => `<div class="msgs" data-team="T1" data-thread="C1/1.0"><div class="day" id="d-1.0">Today</div>${state.msgs.map(msgHTML).join('')}</div>`,
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-blocked="" data-also="Also send to #moving-day"></div>',
  outcomes: () => `<div>${state.done.map((id) => `<i data-id="${esc(id)}" data-state="done"></i>`).join('')}</div>`,
  // As slk writes it: a toast's id is slk's process and its number.
  toasts: () => `<div>${state.toasts.map(([n, text]) => `<i data-id="${s.process}-${n}">${esc(text)}</i>`).join('')}</div>`,
  // The two lists' parts, which slk sets only once the page asked.
  jump: () => (state.finder ? `<i data-team="T1" data-gen="${state.fed}" data-wait="300"></i>` : ''),
  emoji: () => (state.picker ? `<i data-gen="${state.fed}"></i>` : ''),
};
const asks = []; // each ask for a list: its type and what slk answered it with
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'outcomes', 'toasts'],
  action(b, res) {
    res.statusCode = 202;
    res.end();
    const part = { 'jump-list': 'jump', 'emoji-list': 'emoji' }[b.type];
    if (!part) return;
    asks.push(b.type);
    if (part === 'jump') state.finder = [...state.channels];
    else state.picker = Object.keys(state.emoji);
    state.fed++;
    state.done.push(b.id);
    setTimeout(() => s.push('outcomes', part), 20);
  },
  // jump?q= and emoji?q=, as slk answers them: 404 until this slk fed
  // the list.
  other(name, req, res) {
    const u = new URL(name, 'http://x/');
    const list = { '/jump': state.finder, '/emoji': state.picker }[u.pathname];
    if (list === undefined) return false;
    if (!list) {
      res.statusCode = 404;
      res.end();
      return true;
    }
    const found = list.filter((n) => n.includes(u.searchParams.get('q') || ''));
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(u.pathname === '/jump'
      ? { team: 'T1', rows: found.map((n) => ({ id: n, group: 'rest', unread: false, html: `<span class="g" aria-hidden="true">#</span><span class="nm">${esc(n)}</span>` })) }
      : { used: 0, emoji: found.map((n) => ({ name: n, react: n, html: state.emoji[n] })) }));
    return true;
  },
});
// What slk's feeder sets for a page that joins: the parts of the stub's
// first commit.
const served = Object.keys(s.commits[0].parts);

const page = await browser({ width: 760, height: 900 });
await page.open(s.url);
const { js } = page;
// until waits for test, an expression of the page's, and says whether it
// came true.
async function until(test) {
  for (let i = 0; i < 150; i++) {
    if (await js(test)) return true;
    await sleep(20);
  }
  return false;
}
const shows = (text) => until(`document.getElementById('thread').textContent.includes(${JSON.stringify(text)})`);

// holds has the page hold commit n of the slk it speaks to: slk makes
// commits of the header alone up to it.
async function holds(n) {
  while (s.version < n) s.push('head', { by: '' });
  await until(`version === ${n}`);
}
// restart plays slk starting again with a message that came while it was
// gone: another process, its commits from one, nothing said yet and no
// list fed. Its first commit holds the parts slk's feeder sets for the
// page that joins, and it has no other part (a list's part is not one,
// whatever the slk before had fed); the others change the header alone.
// The page hears of the new slk at its last commit, the made-th: slk's
// stream names only the newest.
function restart(made, text) {
  state.msgs.push([`${state.msgs.length + 1}.0`, 'Cleo Marsh', '10:30', `<p>${esc(text)}</p>`]);
  state.toasts = [];
  state.finder = null;
  state.picker = null;
  state.done = [];
  for (const n of Object.keys(s.versions)) delete s.versions[n];
  s.process = crypto.randomBytes(8).toString('hex');
  s.place = 0;
  s.commits = [];
  s.version = 0;
  const streams = [...s.streams];
  s.streams.clear();
  for (let n = 1; n <= made; n++) {
    if (n === made) for (const r of streams) s.streams.add(r);
    s.push(...(n === 1 ? served : ['head']), { by: '' });
  }
}

check('the page shows the thread', await shows('I can load it in the morning.'));

// ---------- slk starts again ----------
for (const [what, held, made, text] of [
  ['more commits than the page holds', 3, 6, 'The van came while you were away.'],
  ['as many commits as the page holds', 8, 8, 'The keys are under the mat.'],
  ['fewer commits than the page holds', 10, 2, 'Friday is still on.'],
]) {
  await holds(held);
  restart(made, text);
  const came = await shows(text);
  const now = await js(`({ version, process: choice.counter()?.process || '', last: document.querySelector('#thread article.msg:last-of-type .text')?.textContent || '' })`);
  check(`slk started again and has made ${what} (${made} to its ${held}): the page shows the message that came while slk was gone, and holds the new slk's last commit`, came && now.version === made && now.process === s.process, { ...now, slk: { version: s.version, process: s.process } });
}

// ---------- the new slk's next commit ----------
{
  const asked = s.requests.length;
  const at = s.version;
  state.msgs.push([`${state.msgs.length + 1}.0`, 'Owen Pike', '10:45', '<p>Loaded and on the road.</p>']);
  s.push('thread', { by: '' });
  const came = await shows('Loaded and on the road.');
  const asks = s.requests.slice(asked).filter((r) => r.includes('/commits'));
  check('the new slk\'s next commit: the page asks from its number in the new slk, naming it, and shows the commit', came && asks.length === 1 && asks[0].endsWith(`/commits?since=${at}&process=${s.process}`), asks);
}

// ---------- the new slk's first toast ----------
{
  // (A toast's card leaves out the full stop its words end in.)
  const says = (text) => until(`document.body.innerText.includes(${JSON.stringify(text.replace(/\.$/, ''))})`);
  await page.endHold();
  state.toasts.push([1, 'Saved to the shared folder.']);
  s.push('toasts', { by: '' });
  const first = await says('Saved to the shared folder.');
  restart(2, 'The lift is booked too.');
  await shows('The lift is booked too.');
  await page.endHold();
  state.toasts.push([1, 'Slack did not answer.']);
  s.push('toasts', { by: '' });
  const again = await says('Slack did not answer.');
  check('slk said its first toast, started again and said its first toast as the new slk: the page says both', first && again, { first, again });
}

// ---------- a list open while slk starts again ----------
// The finder (Ctrl+T) and the emoji picker (r on the newest message, the
// one sure to show whole under the header), each open on the old slk's
// list as slk starts again with one more to find.
for (const [what, open, shade, rows, more, typed] of [
  ['the finder', async () => page.key('t', { ctrl: true }), '.jump-shade', `[...document.querySelectorAll('.jump-shade .jump-row')].map((b) => b.dataset.id)`, () => state.channels.push('van-returns'), 'returns'],
  ['the emoji picker', async () => (await page.click('#thread article.msg:last-of-type .text p'), await sleep(250), page.key('r')), '#emoji-picker', `[...document.querySelectorAll('#emoji-picker .grid button')].map((b) => b.title)`, () => (state.emoji.taxi = '🚕'), 'tax'],
]) {
  await page.endHold();
  // His keys in the thread, the cursor nowhere, as he reads.
  await page.asReader("(document.activeElement?.blur?.(), slk.focusColumn(document.getElementById('thread')), true)");
  await open();
  const listed = async (n) => (await until(`!document.querySelector(${JSON.stringify(shade)}).hidden && (${rows}).length === ${n}`));
  const first = await listed(2);
  const asked = asks.length;
  more();
  restart(2, `Sent while ${what} was open.`);
  await shows(`Sent while ${what} was open.`);
  // The new slk's list comes, his keys held or not: the page asks by itself.
  const again = await listed(3);
  await page.endHold();
  await page.type(typed);
  const found = await listed(1);
  check(`${what} open while slk started again: it asks the new slk for its list, shows it, and what he types searches it`, first && again && found && asks.length === asked + 1, { first, again, found, asks: asks.slice(asked), rows: await js(rows), open: await js(`!document.querySelector(${JSON.stringify(shade)}).hidden`), cursor: await js(`document.activeElement?.id || document.activeElement?.tagName`), selected: await js(`[...document.querySelectorAll('.msg.sel')].map((m) => m.id)`), says: await js(`document.querySelector(${JSON.stringify(shade)}).querySelector('.jump-note, .none')?.textContent || ''`) });
  await page.key('Escape');
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

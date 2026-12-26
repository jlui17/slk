// The Claude Code panel draws after every batch of slk's, whatever the
// batch is of. A draw copied the whole transcript and compared the copy
// with what shows, for a letter typed in the thread's box as for a piece
// of the reply. It leaves the transcript alone now while slk sent no
// other part (session.js, draw).
//
// The rows count what a draw copies of slk's transcript (cloneNode), with
// 3,000 elements in it: nothing for a letter in the thread's box, a
// change in the channel and a draw on its own; the line that changed, and
// no other, when slk sends the part again. A fold he opened, words he
// selected and a line's own element stay through that, also when a line
// comes and the first one leaves, as in a session of more lines than the
// panel shows.
// Real page on the stub; invented content.
//
//   node tools/pagetest/panel-draw-unchanged.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, state } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const h = await setup('panel-draw-unchanged');
const { js, page, s } = h;
await h.reset({ width: 1440, thread: true });
const part = fs.readFileSync(fixture('session', 'long', 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, 'data-thread="C1/1796290860.000100"').replace(/data-team="[^"]*"/, 'data-team="T1"');
const at = part.indexOf('>', part.indexOf('data-slot="talk"')) + 1;
// A run of calls that is a line of its own, not a turn's work.
const run = part.indexOf('<details class="sp-group"');
let runEnd = run, depth = 0;
for (const m of part.slice(run).matchAll(/<details\b|<\/details>/g)) {
  depth += m[0] === '</details>' ? -1 : 1;
  runEnd = run + m.index + m[0].length;
  if (!depth) break;
}
const calls = part.slice(run, runEnd).replace(/data-fold="g\d+"/, 'data-fold="g9000"');
const drawn = (words) => part.slice(0, at) + Array.from({ length: 1000 }, (_, i) => `${i === 700 ? calls : ''}<div class="sp-text"><p>Line ${i} of an <b>invented</b> reply${i === 999 ? words : ''}.</p></div>`).join('') + part.slice(at);
state.session = drawn('');
s.push('session');
await page.asReader("(slk.pinned.view('thread'), 0)");
const open = await h.until(() => js(`document.getElementById('frame').classList.contains('session-open') && document.querySelectorAll('#session .sp-scroll > *').length > 1000`), 5000);
check('the panel shows a transcript of over 3,000 elements', open && (await js("document.querySelectorAll('#session .sp-scroll *').length")) > 3000, { open });
await js(`(() => {
  window.__copied = 0;
  window.__draws = 0;
  const own = Node.prototype.cloneNode;
  Node.prototype.cloneNode = function (deep) {
    if (deep && this.matches?.('[data-slot="talk"], [data-slot="talk"] > *')) window.__copied += this.querySelectorAll('*').length + 1;
    return own.call(this, deep);
  };
  slk.marks.push({ clear() {}, apply: () => window.__draws++ });
  return 0;
})()`);
// over runs act and says how many batches the page drew in it and how
// many of the transcript's elements it copied.
const over = async (act, until) => {
  await js('(window.__copied = 0, window.__draws = 0, 0)');
  await act();
  const came = await h.until(() => js(until), 5000);
  await h.frame();
  return { came, ...(await js('({ draws: __draws, copied: __copied })')) };
};
const none = (name, r) => check(`${name}: the page draws, and copies nothing of the transcript`, r.came && r.draws > 0 && r.copied === 0, r);

const fold = await js(`(() => {
  const d = document.querySelector('#session .sp-scroll > details.sp-group[data-fold="g9000"]:not([open])');
  if (!d) return null;
  window.__fold = d;
  d.querySelector('summary').scrollIntoView({ block: 'center' });
  return d.dataset.fold;
})()`);
await h.frame();
const p = await js("(() => { const b = __fold.querySelector('summary').getBoundingClientRect(); return [b.left + 20, (b.top + b.bottom) / 2]; })()");
await page.mouse(p[0], p[1], true);
check('he opens a fold of the transcript', !!fold && (await h.until(() => js('__fold.open'), 2000)), { fold });

none('a draw on its own', await over(() => js('(slk.redrawMarks(), 0)'), '__draws > 0'));
await page.click('#box');
none("a letter in the thread's box", await over(async () => {
  await page.key('a');
  await js('(slk.redrawMarks(), 0)');
}, "document.getElementById('box').value.endsWith('a')"));
none('a reaction in the channel', await over(() => {
  state.eyes = 'false';
  s.push('channel');
}, '__draws > 0'));
check('the fold he opened is the same one, still open', await js("__fold.isConnected && __fold.open && __fold.closest('.sp-scroll') !== null"));

const more = await over(() => {
  state.session = drawn(', and a piece more');
  s.push('session');
}, "document.querySelector('#session .sp-scroll').textContent.includes('and a piece more')");
check('slk sends the part with more in its last line: the transcript shows it, and that line alone is copied', more.came && more.copied > 0 && more.copied < 10, more);
check('and the fold he opened is the same one, still open', await js("__fold.isConnected && __fold.open"));
none('a draw after it', await over(() => js('(slk.redrawMarks(), 0)'), '__draws > 0'));
// The panel shows a session's last lines: a line comes and the first goes.
await js(`(() => {
  const p = [...document.querySelectorAll('#session .sp-text p')].find((x) => x.textContent.startsWith('Line 500 '));
  window.__line = p.closest('.sp-text');
  getSelection().selectAllChildren(p);
  return 0;
})()`);
const first = state.session.indexOf('<div class="sp-text"', at), second = state.session.indexOf('<div class="sp-text"', first + 1);
const end = state.session.indexOf('Line 999 ');
const comes = state.session.indexOf('</p></div>', end) + '</p></div>'.length;
const slid = await over(() => {
  state.session = state.session.slice(0, first) + state.session.slice(second, comes) + '<div class="sp-text"><p>And a new line.</p></div>' + state.session.slice(comes);
  s.push('session');
}, "document.querySelector('#session .sp-scroll').textContent.includes('And a new line.')");
const after = await js(`(() => { const all = [...document.querySelectorAll('#session .sp-scroll > .sp-text')].filter((x) => /^(Line|And a new)/.test(x.textContent)).map((x) => x.textContent); return { selected: getSelection().toString(), same: __line.isConnected && __line.textContent.startsWith('Line 500 '), first: all[0], last: all.at(-1), n: all.length }; })()`);
check('a line comes and the first goes: that line alone is copied, and every other is the element it was, with the words he selected', slid.came && slid.copied === 2 && after.same && after.selected.startsWith('Line 500 ') && after.first.startsWith('Line 1 ') && after.last === 'And a new line.' && after.n === 1000, { ...slid, ...after });
// The page lacked a commit and asks for the whole part.
await js('(missed = true, 0)');
const wholes = () => s.requests.filter((r) => r.endsWith('commits?lines=2')).length;
const before = wholes();
const snap = await over(() => {
  state.session = state.session.replace('And a new line.', 'And a new line, as the whole part has it.');
  s.push('session');
}, "document.querySelector('#session .sp-scroll').textContent.includes('as the whole part has it')");
const still = await js("({ fold: __fold.isConnected && __fold.open, same: __line.isConnected, selected: getSelection().toString().slice(0, 9) })");
check('the page asks for the whole part: the line that changed alone is copied, the fold he opened is the same one, still open, and his words stay selected', snap.came && wholes() === before + 1 && snap.copied === 2 && still.fold && still.same && still.selected === 'Line 500 ', { ...snap, asked: wholes() - before, ...still });
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=session

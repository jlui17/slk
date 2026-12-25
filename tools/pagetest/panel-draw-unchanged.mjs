// The Claude Code panel draws after every batch of slk's, whatever the
// batch is of. A draw copied the whole transcript and compared the copy
// with what shows, for a letter typed in the thread's box as for a piece
// of the reply. It leaves the transcript alone now while slk sent no
// other part (session.js, draw).
//
// The rows count what a draw copies of slk's transcript (cloneNode), with
// 3,000 elements in it: nothing for a letter in the thread's box, a
// change in the channel and a draw on its own; all of it when slk sends
// the part again. And a fold he opened stays, and what slk adds shows.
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
const drawn = (words) => part.slice(0, at) + Array.from({ length: 1000 }, (_, i) => `<div class="sp-text"><p>Line ${i} of an <b>invented</b> reply${i === 999 ? words : ''}.</p></div>`).join('') + part.slice(at);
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
    if (deep && this.matches?.('[data-slot="talk"]')) window.__copied += this.querySelectorAll('*').length;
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
  const d = [...document.querySelectorAll('#session .sp-scroll details[data-fold]')].find((e) => !e.open && e.querySelector('summary').getClientRects().length && slk.acting(e.querySelector('summary')));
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
check('slk sends the part with more in it: the transcript shows it, copied once', more.came && more.copied > 3000 && more.copied < 6200, more);
check('and the fold he opened is still open', await js(`document.querySelector('#session .sp-scroll details[data-fold="${fold}"]')?.open === true`));
none('a draw after it', await over(() => js('(slk.redrawMarks(), 0)'), '__draws > 0'));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

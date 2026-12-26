// A piece of a reply changes one line of the Claude Code session's
// transcript, and slk sent the whole part for it, 800 KB in a long
// session, which the page parsed whole. slk sends the lines that changed
// now, and the page puts them among those it has (partlines.go,
// internal/gui; page.js, partContent).
//
// The rows: each step of a session as slk sends it
// (fixture/wire/lines.json, from internal/gui's TestChangedLines) gives
// the part a parse of the whole gives; the page asks for lines; over
// commits of slk's the panel's code gets, each time, what a parse of the
// whole part gives, whatever changed; a piece of the reply leaves every
// other line the elements it was; an apply that failed, a commit that
// comes again and a slk that started again leave the page right; a page
// that lacks one commit asks for the whole at the next; and no other
// part is read for lines. Real page on the stub; invented content.
//
//   node tools/pagetest/session-lines.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, state } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const h = await setup('session-lines');
const { js, page, s } = h;
await h.reset({ width: 1440, thread: true });
await js(`(() => {
  window.__html = (content) => { const t = document.createElement('template'); t.content.append(content.cloneNode(true)); return t.innerHTML; };
  window.__whole = (html) => { const t = document.createElement('template'); t.innerHTML = html; return t.innerHTML; };
  return 0;
})()`);
const steps = JSON.parse(fs.readFileSync(fixture('wire', 'lines.json'), 'utf8'));
const wrong = [];
for (const { step, sent, html } of steps) {
  const same = await js(`(() => { const c = partContent('of-the-fixture', ${JSON.stringify(sent)}); return __html(c) === __whole(${JSON.stringify(html)}); })()`).catch((e) => String(e));
  if (same !== true) wrong.push({ step, same });
}
check(`each of slk's ${steps.length} steps, taken one after another, is the part a parse of the whole gives`, steps.length > 7 && steps.every((x) => Array.isArray(x.sent.lines)) && !wrong.length, wrong);

// The panel's code gets the content (__got, as it came, and its lines);
// with __fail it throws, once.
await js(`(() => {
  const part = slk.parts.get('session'), own = part.apply;
  part.apply = (content) => {
    window.__got = __html(content);
    window.__lines = [...(content.querySelector('[data-slot="talk"]')?.children || [])];
    if (window.__fail) { window.__fail = false; throw new Error('the check failed this apply'); }
    own(content);
  };
  return 0;
})()`);
const THREAD = 'C1/1796290860.000100';
const session = (name) => fs.readFileSync(fixture('session', name, 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, `data-thread="${THREAD}"`).replace(/data-team="[^"]*"/, 'data-team="T1"');
const push = async (html) => {
  state.session = html;
  const { version } = s.push('session');
  const came = await h.until(() => js(`version === ${version}`), 5000);
  return came && (await js(`__got === __whole(${JSON.stringify(html)})`));
};
const long = session('long');
const off = [];
const names = ['long', 'working', 'long', ...fs.readdirSync(fixture('session')).filter((n) => n.startsWith('stream-')).sort(), 'long'].filter((n) => fs.existsSync(fixture('session', n, 'session.html')));
for (const n of names) if (!(await push(session(n)))) off.push(n);
check(`${names.length} parts of a session, one after another, each reach the panel as a parse of the whole gives them`, names.length > 8 && !off.length, off);
const asks = s.requests.filter((r) => r.includes('commits?'));
check('the page asks for the lines that changed', asks.length > 0 && asks.every((r) => /[?&]lines=1/.test(r)), asks.slice(-2));
await page.asReader("(slk.pinned.view('thread'), 0)");
await h.until(() => js("document.getElementById('frame').classList.contains('session-open')"), 5000);

// A piece more of the last text.
const end = long.lastIndexOf('</p></div>', long.indexOf('data-slot="card"'));
const grown = (words) => long.slice(0, end) + words + long.slice(end);
await push(grown(''));
await js('(window.__had = __lines, 0)');
const right = await push(grown(' and a piece more'));
const kept = await js(`(() => { const had = new Set(__had); return { lines: __lines.length, came: __lines.filter((l) => !had.has(l)).length, shown: document.querySelector('#session .sp-scroll').textContent.includes('and a piece more') }; })()`);
check('a piece of the reply: the page parses its line and no other, and shows it', right && kept.lines > 20 && kept.came === 1 && kept.shown, { right, ...kept });

await js('(window.__fail = true, 0)');
state.session = grown(' and a piece more, and one that fails');
s.push('session');
await h.until(() => js('__fail === false'), 5000);
const after = await push(grown(' and a piece more, one that fails, and one after'));
check('a commit whose apply failed comes again with the next, and both are taken right', after && (await js("document.querySelector('#session .sp-scroll').textContent.includes('and one after')")), { after });

// The page loses what one commit says of the session: a line near the top
// changes in it, and the last line in the next, so neither the places nor
// the count of the next one's lines say that the page lacks one.
const edited = (html) => html.replace(/(<div class="sp-text">.*?<p>)/s, '$1Edited. ');
await js(`(() => {
  const own = window.fetch;
  window.fetch = async (url, opts) => {
    const res = await own(url, opts);
    if (!String(url).startsWith('commits?')) return res;
    window.fetch = own;
    const answer = await res.json();
    window.__lost = answer.commits.filter((c) => delete c.parts.session).length;
    return new Response(JSON.stringify(answer));
  };
  return 0;
})()`);
state.session = edited(grown(' and a piece more'));
const lost = s.push('session').version;
await h.until(() => js(`version === ${lost}`), 5000);
const before = s.requests.length;
const healed = await push(edited(grown(' and a piece more, after the lost one')));
const asked = s.requests.slice(before).filter((r) => r.includes('commits?')).map((r) => r.replace(/.*commits/, 'commits'));
check('the page lacks a commit of the part: at the next it asks for the whole, and holds the part as slk has it', (await js('__lost')) === 1 && healed && asked.length === 2 && asked[1] === 'commits?lines=1', { healed, asked });
const next = s.requests.length;
check('and the commit after that comes as lines again', (await push(edited(grown(' and a piece more, and on')))) && s.requests.slice(next).filter((r) => r.includes('commits?')).every((r) => r.includes('since=')), s.requests.slice(next));

// Another part that holds the comment slk puts between two lines.
await js(`(() => {
  const part = slk.parts.get('channel'), own = part.apply;
  part.apply = (content) => { window.__channel = __html(content); own(content); };
  return 0;
})()`);
state.mentionAbove = '<!--line--><p>One aside.</p><!--line--><p>Another.</p><!--line-->';
const { version: marked } = s.push('channel');
await h.until(() => js(`version === ${marked}`), 5000);
const channel = await js('__channel');
check("a part that is not the session's and holds the comment between lines reaches its code as slk sent it", channel?.includes(state.mentionAbove), channel?.slice(0, 200));

s.push('session', { process: 'fedcba9876543210' });
await h.until(() => js("versionProcess === 'fedcba9876543210'"), 5000);
check('slk started again: its whole part, then a piece, are taken right', (await js(`__got === __whole(${JSON.stringify(state.session)})`)) && (await push(grown(' and a new piece'))));
check('the part goes, and comes back', (await push('')) && (await push(long)));
const errors = page.scriptErrors().filter((e) => !JSON.stringify(e).includes('the check failed this apply'));
check('no script errors', !errors.length, errors);
done();

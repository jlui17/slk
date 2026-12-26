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
// that lacks one commit, or a line one names, asks for the whole; a slk
// of before, which sends the lines in another form, is read right; and no
// other part is read for lines. Real page on the stub; invented content.
//
//   node tools/pagetest/session-lines.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, check, state } from './questions/stub.mjs';
import { done, fixture, sessionLines } from './lib.mjs';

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
  const same = await js(`(() => { const c = partContent('of-the-fixture', ${JSON.stringify(sent)}, heldLines); return __html(c) === __whole(${JSON.stringify(html)}); })()`).catch((e) => String(e));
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
check('the page asks for the lines that changed', asks.length > 0 && asks.every((r) => /[?&]lines=2/.test(r)), asks.slice(-2));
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
// The first line leaves in the commit that fails: each other line then has
// another place in it than in the one before, which the page still holds.
const slid = (html) => js(`(() => { const t = document.createElement('template'); t.innerHTML = ${JSON.stringify(html)}; t.content.querySelector('[data-slot="talk"]').firstElementChild.remove(); return t.innerHTML; })()`);
state.session = await slid(grown(' and a piece more, and one that fails'));
const failed = s.push('session').version;
await h.until(() => js('__fail === false'), 5000);
const failedSeen = await js("slk.parts.get('session').seen");
const after = await push(await slid(grown(' and a piece more, one that fails, and one after')));
check('the page has seen the part as of the commit whose lines it holds, and no later one', failedSeen < failed && (await js("slk.parts.get('session').seen === version")), { failed, failedSeen });
check('a commit whose apply failed, in which the first line left, comes again with the next, and both are taken right', after && (await js("document.querySelector('#session .sp-scroll').textContent.includes('and one after')")), { after });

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
check('the page lacks a commit of the part: at the next it asks for the whole, and holds the part as slk has it', (await js('__lost')) === 1 && healed && asked.length === 2 && asked[1] === 'commits?lines=2', { healed, asked });
const next = s.requests.length;
check('and the commit after that comes as lines again', (await push(edited(grown(' and a piece more, and on')))) && s.requests.slice(next).filter((r) => r.includes('commits?')).every((r) => r.includes('since=')), s.requests.slice(next));

// A commit that names a line the page does not have.
await js(`(() => {
  const own = window.fetch;
  window.fetch = async (url, opts) => {
    const res = await own(url, opts);
    if (!String(url).startsWith('commits?')) return res;
    window.fetch = own;
    const answer = await res.json();
    for (const c of answer.commits) c.parts.session.lines[1] = 9999;
    return new Response(JSON.stringify(answer));
  };
  return 0;
})()`);
const unknown = s.requests.length;
const resolved = await push(edited(grown(' and a piece more, and on, by a place it lacks')));
const askedWhole = s.requests.slice(unknown).filter((r) => r.includes('commits?')).map((r) => r.replace(/.*commits/, 'commits'));
check('a commit names a line by a place the page does not have: it asks for the whole and draws that', resolved && askedWhole.at(-1) === 'commits?lines=2' && !page.scriptErrors().some((e) => !JSON.stringify(e).includes('the check failed this apply')), { resolved, askedWhole });

// slk goes back to one of before: it sends lines to a page that says
// lines=1, as how many stay at the start and the end and those between.
const now = s.lines;
s.lines = {
  asked: '1',
  sent: (parts, was = { html: '', set: 0 }) => {
    const to = sessionLines(parts.session || '');
    if (!to) return parts;
    const from = sessionLines(was.html)?.lines || [];
    const n = Math.min(from.length, to.lines.length);
    let a = 0, b = 0;
    while (a < n && from[a] === to.lines[a]) a++;
    while (b < n - a && from.at(-1 - b) === to.lines.at(-1 - b)) b++;
    return { ...parts, session: { from: was.set, same: [a, b], lines: to.lines.slice(a, to.lines.length - b), html: to.rest } };
  },
};
check('a slk of before, which sends lines in another form: a piece of the reply is taken right', (await push(edited(grown(' and a piece from the slk of before')))) && (await push(edited(grown(' and a piece from the slk of before, and on')))));
s.lines = now;
check('and once slk is the new one again', await push(edited(grown(' and a piece more, and on'))));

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
// page-test: areas=session

// The click guard searched the whole page for its controls at each
// measure, though a scroll changes nothing but the bar that follows his
// pointer. It keeps what it found now, until a change that can have made
// it wrong (page.js, foundNow).
//
// The rows: his wheel, his pointer going to the next message, a letter in
// the reply box and commits from slk that bring nothing new search the page
// not once, nor does a message or a line of the transcript that comes or
// goes; and after each kind of change, made and asked about in one task,
// what the guard has is what a search of the whole page finds then, the
// blocks in any order. The last holds what that rests on: no selector of a control
// names a sibling, looks inside (:has), asks for a state, or for a class but
// by its plain name.
//
//   node tools/pagetest/guard-keeps-found.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { setup, sleep, check, state } from './questions/stub.mjs';
import { done, fixture } from './lib.mjs';

const h = await setup('guard-keeps-found');
const { js, page, s } = h;
const N = 200;
await h.reset({ width: 1440, thread: true });
state.fillers = N;
s.push('channel');
await h.until(() => js(`!!document.getElementById('c-3.${N - 1}')`), 10000);
await js(`(() => {
  window.__searches = 0;
  const own = window.controlsOutside;
  window.controlsOutside = (blocks) => (window.__searches++, own(blocks));
  return 0;
})()`);
const settled = () => h.until(() => js("!document.querySelector('.shown-mark')"), 3000);
async function over(act) {
  await settled();
  await sleep(600);
  await js('measure(performance.now())');
  const was = await js('({ measures: slk.clickGuardCost().measures, searches: __searches })');
  await act();
  await sleep(500);
  await settled();
  const now = await js('({ measures: slk.clickGuardCost().measures, searches: __searches })');
  return { measures: now.measures - was.measures, searches: now.searches - was.searches };
}
const none = (what, r) => check(`${what}: the guard measures and does not search the page again`, r.measures > 0 && r.searches === 0, r);
await h.sel(`c-3.${N / 2}`);
const at = await js("(() => { const b = document.querySelector('#chan-stream').getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round((b.top + b.bottom) / 2)]; })()");
await page.mouse(...at, false);
none('three turns of his wheel', await over(async () => {
  for (let i = 0; i < 3; i++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: -100, pointerType: 'mouse' });
    await h.frame();
  }
}));
none('his pointer going to the next message', await over(async () => {
  const y = await js(`(() => { const m = [...document.querySelectorAll('#channel article.msg')].map((x) => x.getBoundingClientRect()).find((r) => r.top > ${at[1] + 10}); return Math.round((m.top + m.bottom) / 2); })()`);
  await page.mouse(at[0], y, false);
}));

await page.click('#box');
await page.key('a');
none('a letter in the reply box, and the commit it brings', await over(() => page.key('b')));
none('three commits from slk that bring nothing new', await over(async () => {
  for (const part of ['head', 'box', 'outcomes']) {
    s.push(part);
    await sleep(100);
  }
}));

state.session = fs.readFileSync(fixture('session', 'long', 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, 'data-thread="C1/1796290860.000100"').replace(/data-team="[^"]*"/, 'data-team="T1"');
s.push('session');
await sleep(300);
await page.asReader("(slk.pinned.view('thread'), 0)");
const open = await h.until(() => js("document.getElementById('frame').classList.contains('session-open') && document.querySelectorAll('#session .sp-turnfold').length > 1"), 5000);
check('the Claude Code panel shows, with turns to open', open, open);
// Every turn open but the first, so that the panel shows a block of each
// kind: a line, a turn that is shut, a piece of an open turn's work.
const nested = await js(`(() => {
  document.querySelectorAll('#session .sp-scroll > .sp-turnfold').forEach((d, i) => { d.open = i > 0; });
  const all = [...document.querySelectorAll(blockSel)];
  return { kinds: blockSel.split(/, (?![^(]*\\))/).map((k) => all.filter((b) => b.matches(k)).length), nested: all.filter((b) => b.parentElement.closest(blockSel)).length };
})()`);
check('no block holds another, with every kind of block on the page', nested.kinds.length === 4 && nested.kinds.every((n) => n > 0) && nested.nested === 0, nested);
// __cmp makes a change, given what the one before left, and compares at
// once: in the same task, before any observer runs.
await js(`(() => {
  window.__cmp = (change) => {
    if (typeof foundNow !== 'function') return { none: true };
    foundNow();
    change();
    const has = foundNow();
    const blocks = [...document.querySelectorAll(blockSel)], outside = controlsOutside(blocks);
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    return { blocks: has.blocks.size === blocks.length && blocks.every((b) => has.blocks.has(b)), all: has.all.size === blocks.length + outside.length && [...blocks, ...outside].every((x) => has.all.has(x)), outside: same(has.outside, outside), n: [blocks.length, outside.length] };
  };
  return 0;
})()`);
const changes = {
  'a message arrives': "const m = document.querySelector('#channel article.msg').cloneNode(true); m.id = 'c-new'; document.querySelector('#channel article.msg').parentElement.append(m);",
  'a message goes': "document.getElementById('c-new').remove();",
  'a message is drawn again': "const m = document.getElementById('c-3.100'); m.replaceWith(m.cloneNode(true));",
  'a message comes and goes in one write': "const m = document.getElementById('c-3.100').cloneNode(true); m.id = 'c-brief'; const w = document.getElementById('c-3.100').parentElement; w.append(m); m.remove();",
  'a message goes and is back elsewhere in one write': "const m = document.getElementById('c-3.100'); const w = m.parentElement; m.remove(); w.append(m);",
  'a message comes and stops being one in one write': "const m = document.getElementById('c-3.100').cloneNode(true); m.id = 'c-was'; document.getElementById('c-3.100').parentElement.append(m); m.classList.remove('msg');",
  'it goes (what was a message)': "document.getElementById('c-was').remove();",
  'a box comes with a message in it': "const d = document.createElement('div'); d.id = 'gk-day'; d.append(document.getElementById('c-3.100').cloneNode(true)); d.firstChild.id = 'c-day'; document.getElementById('c-3.100').parentElement.append(d);",
  'the box goes with the message in it': "document.getElementById('gk-day').remove();",
  'a message goes into a box that is outside the page': "const m = document.getElementById('c-3.99').cloneNode(true); m.id = 'c-out'; document.getElementById('c-3.99').parentElement.append(m); foundNow(); document.createElement('div').append(m);",
  'a box goes, and a message goes into it after, in one write': "const d = document.createElement('div'), m = document.getElementById('c-3.99'); m.parentElement.append(d); foundNow(); d.remove(); d.append(Object.assign(m.cloneNode(true), { id: 'c-gone' }));",
  'a button comes outside every message': "const b = document.createElement('button'); b.id = 'gk-new'; b.textContent = 'Invented'; document.querySelector('#col-chan .head').append(b);",
  'it goes': "document.getElementById('gk-new').remove();",
  'a link outside every message gets its address': "const a = document.createElement('a'); a.id = 'gk-link'; document.querySelector('#col-chan .head').append(a); foundNow(); a.href = '#';",
  'it loses it': "document.getElementById('gk-link').removeAttribute('href');",
  'a message stops being one': "document.getElementById('c-3.101').classList.remove('msg');",
  'it is one again': "document.getElementById('c-3.101').classList.add('msg');",
  'a turn of the Claude Code panel opens': "const d = document.querySelector('#session .sp-scroll > .sp-turnfold'); d.open = false; foundNow(); d.open = true;",
  'it shuts': "document.querySelector('#session .sp-scroll > .sp-turnfold').open = false;",
  'a line comes in the panel': "const l = document.createElement('div'); l.id = 'gk-line'; l.innerHTML = '<button>Invented</button>'; document.querySelector('#session .sp-scroll').append(l);",
  'the panel is no transcript': "document.querySelector('#session .sp-scroll').classList.replace('sp-scroll', 'gk-scroll');",
  'it is one again (the panel)': "document.querySelector('#session .gk-scroll').classList.replace('gk-scroll', 'sp-scroll');",
  'the look goes': "document.documentElement.dataset.gkLook = document.documentElement.dataset.look; delete document.documentElement.dataset.look;",
  'it is back': "document.documentElement.dataset.look = document.documentElement.dataset.gkLook;",
  'a control hidden from the selectors shows': "const b = document.createElement('i'); b.className = 'ts-esc'; b.hidden = true; document.getElementById('frame').append(b); document.getElementById('frame').dataset.view = 'thread'; foundNow(); b.hidden = false;",
  'it is hidden again, after two changes that undo each other': "const b = document.querySelector('i.ts-esc'); b.hidden = true; b.hidden = false; b.hidden = true;",
  'a control goes from the head into a message': "const b = document.createElement('button'); b.id = 'gk-moves'; document.querySelector('#col-chan .head').append(b); foundNow(); document.getElementById('c-3.104').append(b);",
  'it goes back out': "document.querySelector('#col-chan .head').append(document.getElementById('gk-moves'));",
  'a plain box comes, and a control in it after': "const d = document.createElement('div'); document.querySelector('#col-chan .head').append(d); foundNow(); d.append(document.createElement('button'));",
  'a box goes with a control in it': "const b = document.getElementById('gk-moves'), d = document.createElement('div'); d.id = 'gk-box'; b.replaceWith(d); d.append(b); foundNow(); d.remove();",
  'a box comes with a control in it': "const d = document.createElement('div'); d.innerHTML = '<span><button>Invented</button></span>'; document.querySelector('#col-chan .head').append(d);",
  'the key line has another name': "document.getElementById('hints').id = 'gk-hints';",
  'it has its own again': "document.getElementById('gk-hints').id = 'hints';",
  'the frame shows another view, and so a control': "const f = document.getElementById('frame'); document.querySelector('i.ts-esc').hidden = false; f.dataset.view = 'gk'; foundNow(); f.dataset.view = 'thread';",
  'a line with no control in it comes in the panel': "const l = document.createElement('div'); l.id = 'gk-bare'; l.textContent = 'Invented'; document.querySelector('#session .sp-scroll').append(l);",
  'it goes (the line)': "document.getElementById('gk-bare').remove();",
  'a plain element and a button come in one write': "document.querySelector('#col-chan .head').append(document.createElement('i'), document.createElement('button'));",
  'a plain element and a button go in one write': "const d = document.createElement('div'); d.append(document.createElement('i'), document.createElement('button')); document.querySelector('#col-chan .head').append(d); foundNow(); d.replaceChildren();",
  'a control that is one by where it stands goes': "const x = document.createElement('i'); x.className = 'sp-ctl'; document.getElementById('session').append(x); foundNow(); x.remove();",
  'a control has another class for its own, in one write': "const x = document.createElement('i'); x.className = 'sp-ctl'; document.getElementById('session').append(x); foundNow(); x.className = 'msg';",
  'an element gets the class alone that makes it a control': "const x = document.createElement('i'); x.id = 'gk-named'; document.getElementById('session').append(x); foundNow(); x.className = 'sp-ctl';",
  'it loses it (the class)': "document.getElementById('gk-named').className = '';",
  'a class that only starts with that name, up to a no-break space, becomes it': "const x = document.getElementById('gk-named'); x.className = 'sp-ctl\u00a0gk'; foundNow(); x.className = 'sp-ctl';",
  'a box goes with such a control in it': "const d = document.createElement('div'); d.innerHTML = '<i class=\"sp-ctl\"></i>'; document.getElementById('session').append(d); foundNow(); d.remove();",
  'a box goes with one two levels down in it': "const d = document.createElement('div'); d.innerHTML = '<span><i class=\"sp-ctl\"></i></span>'; document.getElementById('session').append(d); foundNow(); d.remove();",
  'a box loses its button and goes into a message, in one write': "const d = document.createElement('span'); d.append(document.createElement('button')); document.querySelector('#col-chan .head').append(d); foundNow(); d.replaceChildren(); document.getElementById('c-3.105').append(d);",
  'a button comes inside a message': "const b = document.createElement('button'); b.textContent = 'Invented'; document.getElementById('c-3.102').append(b);",
};
const wrong = [];
for (const [what, change] of Object.entries(changes)) {
  const r = await js(`__cmp(() => { ${change} })`);
  if (!r.blocks || !r.outside || !r.all) wrong.push({ what, ...r });
}
check(`after each of ${Object.keys(changes).length} kinds of change the guard has what a search of the whole page finds, at once`, !wrong.length, wrong);
// A whole block that comes or goes is put in the lists or taken out.
const whole = await js(`(() => {
  foundNow();
  const out = {}, over = (what, change) => { const n = __searches; change(); foundNow(); out[what] = __searches - n; };
  const m = document.getElementById('c-3.100'), talk = document.querySelector('#session .sp-scroll'), l = talk.lastElementChild;
  over('a message comes', () => m.parentElement.append(Object.assign(m.cloneNode(true), { id: 'c-comes' })));
  over('it goes', () => document.getElementById('c-comes').remove());
  over('a message is drawn again', () => m.replaceWith(m.cloneNode(true)));
  over('a line comes in the panel', () => l.after(Object.assign(document.createElement('div'), { id: 'gk-comes', innerHTML: '<button>Invented</button>' })));
  over('that line goes', () => document.getElementById('gk-comes').remove());
  return out;
})()`).catch((e) => String(e));
check('a message or a line of the transcript that comes, goes or is drawn again has the guard search the page not once', Object.values(whole).length === 5 && Object.values(whole).every((n) => n === 0), whole);
// The same lists after what no selector sees, and after what is back as it
// was: what a commit from slk does each time.
const same = await js(`(() => {
  const a = foundNow();
  const head = document.querySelector('#col-chan .head'), body = document.querySelector('.colbody');
  const out = {};
  const keeps = (what, change) => { change(); out[what] = foundNow() === a; };
  keeps('a title', () => { head.title = 'Invented'; });
  keeps('a text', () => { head.append('Invented'); });
  keeps('an element with no control', () => { head.append(document.createElement('i')); });
  keeps('a class off and on', () => { const was = body.className; body.className = ''; body.className = was; });
  keeps('a class no control is named by', () => { document.querySelector('#session .sp-scroll').classList.toggle('gk-any'); });
  keeps('hidden on and off', () => { head.hidden = true; head.hidden = false; });
  return out;
})()`).catch((e) => String(e));
check('a title, a text, an element with no control, a class no control is named by, and a class or a hidden put back as it was leave what it has as it is', Object.values(same).length === 6 && Object.values(same).every((x) => x === true), same);
const kept = await js(`(() => { foundNow(); const a = foundNow().outside; document.getElementById('c-3.103').classList.toggle('gk-any'); document.documentElement.append(Object.assign(document.createElement('span'), { className: 'shown-mark' })); document.documentElement.lastChild.remove(); return foundNow().outside === a; })()`).catch((e) => String(e));
check('a change inside a message, and the guard\'s own marker, leave what it has as it is', kept === true, kept);

const sels = await js('slk.controlRules.flatMap((r) => r.selectors.map((x) => r.file + ": " + x))');
const looks = (sel) => /:has\(|[+~](?![^[]*\])|:(?!not\(|is\(|where\()[a-z-]+|\[\s*class\b|\\|[^\x00-\x7f]/.test(sel);
const reads = sels.filter((x) => looks(x.slice(x.indexOf(': ') + 2)));
const finds = ['.a:has(.b)', '.a + .b', '.a ~ .b', '.a:checked .b', '.a:not(:first-child)', '[class*="a"] .b', '.a\\:b', '.caf\u00e9'].filter((x) => !looks(x)).concat(['.a:not(.b) > [c~="d"]', ':is(.a, .b) .c'].filter(looks));
check(`no selector of a control (${sels.length}, from the stylesheets) names a sibling, looks inside, asks for a state or for a class but by its plain name: what is a control follows from an element's own attributes and its ancestors'`, sels.length > 20 && !reads.length && !finds.length, { reads, finds });
// Each attribute a selector names is heard, wherever it changes: some, as
// an input's type, change no list by themselves. Of a class, one a selector
// names.
const deaf = await js(`(() => {
  const names = new Set(['class', 'id', ...[...(controlSel + ',' + blockSel).matchAll(/\\[\\s*([a-z-]+)/g)].map((m) => m[1])]);
  const el = document.createElement('i');
  document.querySelector('#col-chan .head').append(el);
  const out = [];
  for (const n of names) { const a = foundNow(); el.setAttribute(n, n === 'class' ? 'msg' : 'gk'); if (foundNow() === a) out.push(n); el.removeAttribute(n); }
  return { names: names.size, out };
})()`);
check('the guard hears a change of every attribute a selector of a control or a block names', deaf.names >= 8 && !deaf.out.length, deaf);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: gate areas=hold-press

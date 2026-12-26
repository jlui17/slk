// The channel list's filter (listfilter.js): / with the keyboard in the
// list narrows it in place, as / in slk's sidebar does. The stub answers
// list-filter?q= by the sidebar's rule (case and accents do not count;
// TestPageFilterMatchesTheSidebarFilter holds slk's server to it). Run on
// lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/listfilter.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const listHTML = fs.readFileSync(fixture('list', 'list-c1.html'), 'utf8');
const names = [...listHTML.matchAll(/data-id="([^"]*)"[^>]*>.*?<span class="nm">([^<]*)/g)].map((m) => [m[1], m[2]]);
const fold = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
const parts = {
  list: () => listHTML,
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/1.0"><article class="msg" id="m-1.0"><time class="time">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Ines Okafor</span></div><div class="body"><p>The kiosk build is up.</p></div></div></article></div>',
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div></div>',
};
const asked = [];
// What slk does with the next asks of the filter: answer; 'fails', not
// answer; 'early', answer for another workspace's list, which the page
// does not show yet.
let filterAnswer = '';
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  // slk answers an open by drawing its list again, which settles it.
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'open-conversation') setTimeout(() => s.push('list'), 10);
  },
  other(name, req, res) {
    if (!name.startsWith('list-filter?')) return false;
    const q = new URL(name, 'http://x/').searchParams.get('q') || '';
    asked.push(q);
    if (filterAnswer === 'fails') {
      res.statusCode = 500;
      res.end();
      return true;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ team: filterAnswer === 'early' ? 'T2' : 'T1', ids: names.filter(([, n]) => fold(n).includes(fold(q))).map(([id]) => id) }));
    return true;
  },
});
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
await page.open(s.url);
await sleep(600);

const L = () => js(`(() => ({
  shown: [...document.querySelectorAll('#list .lrow:not([data-view])')].filter((r) => r.getClientRects().length).map((r) => r.dataset.id),
  sections: [...document.querySelectorAll('#list .lsec')].filter((r) => r.getClientRects().length).map((r) => r.dataset.key),
  kb: document.querySelector('#list .kb')?.dataset.id || '',
  keys: document.getElementById('frame').classList.contains('list-keys'),
  field: !!document.querySelector('#list .lfilter'),
  focused: document.activeElement?.matches('#list .lfilter input') || false,
  value: document.querySelector('#list .lfilter input')?.value ?? null,
}))()`);
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))");
const opens = () => s.posts.filter((p) => p.type === 'open-conversation').map((p) => p.channel);
const typeIn = async (t) => {
  await page.type(t);
  await sleep(250);
};

// In a column, / is not the list's.
await page.key('/');
await sleep(100);
check('/ with the keyboard in a column opens no filter', !(await L()).field);

await page.key('h');
await sleep(100);
check('in the list the key line names / Filter beside Ctrl+P Jump', (await hints()).includes('/ Filter') && (await hints()).includes('Ctrl+P Jump'), await hints());
await page.key('/');
await sleep(100);
let l = await L();
check('/ in the list opens the filter field at the list\'s foot with the cursor in it', l.field && l.focused && l.shown.length === 13, l);
check('its key line says Move, Open and Esc Clear', JSON.stringify(await hints()) === JSON.stringify(['↑↓ Move', '↵ Open', 'Esc Clear']), await hints());

await typeIn('tomas');
l = await L();
check('typing narrows the list to slk\'s matches, accents not counted, and empty sections go', JSON.stringify(l.shown) === '["D2"]' && JSON.stringify(l.sections) === '["S3"]' && l.kb === 'D2', l);
check('slk was asked for each change of the field', asked.at(-1) === 'tomas', asked);

await js("document.querySelector('#list .lfilter input').select()");
await typeIn('CAL');
l = await L();
check('a match in a folded section shows, and the keyboard goes to it', JSON.stringify(l.shown) === '["A2"]' && l.kb === 'A2', l);

await js("document.querySelector('#list .lfilter input').select()");
await typeIn('o');
l = await L();
const firstO = l.shown[0];
check('a query with many matches puts the keyboard on the first', l.shown.length > 5 && l.kb === firstO, l);
// As in slk's sidebar, the moves stop on the headers of the sections
// that show too.
await page.key('ArrowDown');
await sleep(50);
check('↓ moves the keyboard down, onto the next section\'s header', (await js("document.querySelector('#list .kb')?.parentElement.dataset.key")) === 'S2');
await page.key('n', { ctrl: true });
await sleep(50);
l = await L();
check('Ctrl+N moves it on to the next match', l.kb === l.shown[1], l);
await page.key('ArrowUp');
await page.key('p', { ctrl: true });
await sleep(50);
check('↑ and Ctrl+P move it back up (Ctrl+P is not Jump in the field)', (await L()).kb === firstO && !(await js("slk.layers.find((x) => x.name === 'jump').open()")), await L());
await typeIn('j');
check('a letter types into the field, j and k too', (await L()).value === 'oj' && !(await L()).shown.length, await L());
await page.key('Backspace');
await sleep(250);

s.push('list');
await sleep(400);
l = await L();
check('a new list from slk keeps the filter, the field and its text', l.focused && l.value === 'o' && l.shown.length > 5 && l.shown.every((id) => names.find(([i]) => i === id)[1].toLowerCase().includes('o')), l);

await page.key('Escape');
await sleep(100);
l = await L();
check('Esc clears: the whole list is back, the field gone, the keyboard still in the list', !l.field && l.shown.length === 13 && l.keys, l);
check('nothing was opened so far', !opens().length, s.posts);

await page.key('/');
await typeIn('field');
await page.shot('listfilter-1440.png');
await page.key('Enter');
await sleep(200);
l = await L();
check('Enter opens the row the keyboard is on, through slk\'s open-conversation', JSON.stringify(opens()) === '["C4"]', s.posts);
check('... and puts the whole list back, the keyboard in it on that row', !l.field && l.shown.length === 13 && l.keys && l.kb === 'C4', l);

await page.key('/');
await typeIn('nothing like it');
check('with no match the list shows no row', !(await L()).shown.length, await L());
await page.key('Enter');
await sleep(150);
check('Enter with no match only closes', !(await L()).field && opens().length === 1, s.posts);

await page.key('/');
await typeIn('pric');
await sleep(100);
await page.click('#list .lrow[data-id="C3"]');
await sleep(300);
l = await L();
check('a click on a match opens it and the filter goes', JSON.stringify(opens()) === '["C4","C3"]' && !l.field && l.shown.length === 13, { posts: s.posts, l });

await page.key('/');
await typeIn('a');
await page.click('#thread .msg');
await sleep(150);
l = await L();
check('the filter goes when the keyboard leaves the list', !l.field && l.shown.length === 13 && !l.keys, l);

await page.size(760, 900);
await page.key('h');
await page.key('/');
await typeIn('Tom');
await page.shot('listfilter-760.png');
check('at 760 px the field fits in the list', await js("(() => { const f = document.querySelector('#list .lfilter'), l = document.getElementById('list'); return f.getBoundingClientRect().right <= l.getBoundingClientRect().right; })()"));

// slk does not answer the filter: the field stops saying it searches, and
// the key line says why Enter opens nothing.
const busy = () => js("document.querySelector('#list .lfilter input')?.getAttribute('aria-busy') || ''");
const said = () => js("(() => { const t = document.querySelector('#keyline .toast'); return t && !t.hidden ? t.title : ''; })()");
await js("document.querySelector('#list .lfilter input').select()");
filterAnswer = 'fails';
await typeIn('cal');
check('with no answer from slk the field no longer says it searches', (await busy()) === '', await busy());
check('... and the key line says the list does not follow what he typed', (await said()) === 'slk did not answer, so the list does not follow what you typed. Type again, or press Esc.', await said());
const opened = opens().length;
await page.key('Enter');
await sleep(150);
check('Enter opens nothing then, and the field stays', opens().length === opened && (await L()).field, { opens: opens(), l: await L() });
filterAnswer = '';
await typeIn('e');
l = await L();
check('typing again asks again, and the list narrows', (await busy()) === '' && JSON.stringify(l.shown) === JSON.stringify(names.filter(([, n]) => fold(n).includes('cale')).map(([id]) => id)), l);

// slk answers for another workspace's list than the page shows yet: the
// page asks again once its list is drawn again.
await page.key('Escape');
await page.key('/');
filterAnswer = 'early';
await typeIn('tomas');
filterAnswer = '';
const asks = asked.length;
s.push('list');
await sleep(400);
l = await L();
check('an answer for a list the page does not show yet is asked again when its list is drawn, and the field stops saying it searches', asked.length === asks + 1 && asked.at(-1) === 'tomas' && (await busy()) === '' && JSON.stringify(l.shown) === '["D2"]', { asked: asked.slice(asks), busy: await busy(), l });

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=sidebar

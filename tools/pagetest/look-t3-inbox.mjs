// The Inbox, the agent's pill and its strip in the t3 look
// (look-t3-inbox.css), light and dark, at 1440 and 760: the four groups
// read as four ranks, every reason and every agent state is a word
// beside a shape, waits amber and working blue, and every text is 4.5:1
// or more against what is under it. The slk look keeps inbox.css's and
// agents.css's own. It sets its own look and theme, whatever
// PAGE_TEST_LOOK and PAGE_TEST_THEME say. The Inbox, agents and list
// parts are fixture/inbox's; every person and message is invented.
//
//   node tools/pagetest/look-t3-inbox.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, MEASURE } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('inbox', name), 'utf8');

// ---------- the stub slk: a channel with three agents, as inbox.mjs's ----------
const TURN = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3v4.5a2 2 0 0 0 2 2h7M9.5 6.5l3 3-3 3"/></svg>';
const state = { inbox: fx('inbox.html'), thread: null };
const chanMsgs = [
  ['10.0', 'Ines Okafor', '8:12', 'Kiosks at <strong>Dockside</strong> lose queued rentals when they are offline for more than ten minutes.', '7 replies'],
  ['12.0', 'Dockhand', '8:30', 'Build <strong>4.8.2-rc1</strong> passed: 212 tests ran and none failed.', '2 replies'],
  ['20.0', 'Mei-Lin Castell', '9:02', 'The new map tiles are in. Can someone fix how the Harbor Loop labels wrap at small sizes?', '4 replies'],
  ['21.0', 'Dario Whitlock', '9:20', 'Field report from Pier 9: the screen dims after 30 seconds, even while a rider is paying.', '3 replies'],
];
const msg = ([ts, who, t, body, rep], prefix) => `<article class="msg" id="${prefix}${esc(ts)}"><time class="time">${t}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div>`
  + `<div class="body"><p>${body}</p>${rep && prefix === 'c-' ? `<button type="button" class="replies">${TURN}<span>${rep}</span></button>` : ''}</div></div></article>`;
const parts = {
  list: () => fx('list.html'),
  inbox: () => state.inbox,
  agents: () => fx('agents.html'),
  'channel-head': () => '<div class="head-in" data-title="#kiosk-app"><span class="chan"><span class="hash">#</span>kiosk-app</span></div>',
  channel: () => '<div class="msgs" data-team="T1" data-thread="C1/"><div class="day" id="cd-10.0">Today</div>' + chanMsgs.map((m) => msg(m, 'c-')).join('') + '</div>',
  'channel-box': () => '<div data-team="T1" data-thread="C1/" data-draft="" data-blocked="" data-placeholder="Message #kiosk-app"></div>',
  head: () => (state.thread ? `<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from ${esc(chanMsgs.find((m) => m[0] === state.thread[1])[1])}</span><span class="count">4 replies</span></div>`
    : '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>'),
  thread: () => {
    if (!state.thread) return '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk. Open one and it shows here.</p></div>';
    const [ch, ts] = state.thread;
    const first = chanMsgs.find((m) => m[0] === ts);
    return `<div class="msgs" data-team="T1" data-thread="${esc(ch + '/' + ts)}"><div class="day" id="d-${esc(ts)}">Today</div>` + msg([ts, first[1], first[2], first[3]], 'm-')
      + msg([ts + '1', 'Rowan Ashby', '9:30', 'They wrap at the smallest size.'], 'm-') + '</div>';
  },
  box: () => (state.thread ? `<div data-team="T1" data-thread="${esc(state.thread.join('/'))}" data-draft="" data-blocked="" data-also="Also send to #kiosk-app"></div>` : '<div data-thread=""></div>'),
  outcomes: () => '<div></div>',
};
const all = Object.keys(parts);
const s = await stub({ part: (name) => parts[name]?.(), parts: all });

// ---------- headless Chrome ----------
const tab = await browser({ width: 1440, height: 900 });
const { cdp, js, size, shot } = tab;
const settle = () => sleep(250);
const system = (theme) => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
async function load() {
  await tab.open(s.url);
  await tab.seen();
  // A reload after slk moved opens held (page.js keeps the counter of his
  // last choice for the tab): he goes on.
  await tab.endHold();
}
async function show(over) {
  Object.assign(state, over);
  s.push(...all);
  await sleep(400);
  // slk changing the page under the reader holds his keys when it moved
  // slk's place: he goes on.
  await tab.endHold();
}
const visible = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.getClientRects().length > 0; })()`);
// colour resolves a custom property to the colour the page draws it in.
const colour = (prop) => js(`(() => { const e = document.createElement('i'); e.style.color = 'var(${prop})'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; })()`);
// painted is a colour as the page computes it, whatever CSS writes it.
const painted = (value) => js(`(() => { const e = document.createElement('i'); e.style.color = ${JSON.stringify(value)}; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; })()`);
const styleOf = (sel, ...props) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const c = getComputedStyle(e); return Object.fromEntries(${JSON.stringify(props)}.map((p) => [p, c[p]])); })()`);
// ink is how far a colour stands from the page's ground, as a contrast ratio.
const rgb = (c) => c.match(/[\d.]+/g).slice(0, 3).map(Number);
const lum = (c) => rgb(c).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const ink = (c, ground) => { const [x, y] = [lum(c), lum(ground)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const low = { light: [], dark: [] };
let theme = 'light';
async function measure(label) {
  const m = await js(MEASURE);
  const bad = m.filter((x) => !(x.ratio >= 4.5));
  check(`${label}: every text is 4.5:1 or more (${m.length} measured, lowest ${Math.min(...m.map((x) => x.ratio))})`, m.length > 0 && bad.length === 0, bad.slice(0, 8));
  low[theme].push(...m);
}

// The look and the theme are this file's: the t3 look, whatever the
// run's, and the theme set by the system's setting.
s.settingDefaults['page.look'] = 't3';
await load();

for (theme of ['light', 'dark']) {
  await system(theme);
  for (const w of [1440, 760]) {
    await size(w, 900);
    state.inbox = fx('inbox.html');
    state.thread = null;
    await load();
    await tab.mouse(5, 5, false);
    const tag = `${theme} ${w}`;
    const pic = (name) => shot(`t3-inbox-${theme}-${w}-${name}.png`);
    // The root holds a setting's attribute for each the page's files read
    // (internal/settings, PageAttr), in slk's order: these three are asked by name.
    const onRoot = await js(`({ ...document.documentElement.dataset })`);
    check(`${tag}: the page is in the t3 look, ${theme}`, onRoot.look === 't3' && onRoot.themeId === 'default' && onRoot.theme === theme, onRoot);

    // ---------- the pill on a replies line ----------
    const pills = await js(`[...document.querySelectorAll('.agent-pill')].map((p) => { const s = p.querySelector('.agent-state'); return { state: s.dataset.state, word: s.textContent, shape: !!s.querySelector('svg path, svg circle'), color: getComputedStyle(s).color, shapeColor: getComputedStyle(s.querySelector('svg')).color, title: p.querySelector('.agent-title')?.textContent }; })`);
    const want = { working: ['Working', await colour('--blue')], waits: ['Waits for you', await colour('--amber')], finished: ['Done', await colour('--ink-muted')] };
    check(`${tag}: each pill says its state in words beside a shape in the same colour, working blue, waits amber, finished muted`,
      pills.length === 3 && pills.every((p) => p.shape && p.title && want[p.state]?.[0] === p.word && want[p.state]?.[1] === p.color && p.shapeColor === p.color), pills);
    const pill = await styleOf('.agent-pill', 'height', 'borderTopLeftRadius', 'backgroundColor');
    check(`${tag}: the pill is T3's chip: 22px high, round ends, on the card`, pill.height === '22px' && pill.borderTopLeftRadius === '11px' && pill.backgroundColor === await colour('--card'), pill);
    await measure(`${tag}, a channel with agent pills`);
    await pic('pills');

    // ---------- the Inbox ----------
    // P1.5: under 900 px the Slack view shows one column, the keyboard's
    // (spec 8): h brings Slack's list in to click, and l takes the
    // keyboard on into the Inbox, which then has the column.
    if (w < 900) await tab.key('h');
    await tab.click('#list [data-view="inbox"]');
    await settle();
    if (w < 900) await tab.key('l');
    await tab.mouse(5, 5, false);
    check(`${tag}: the Inbox shows`, await visible('.ibox'));
    const g = await js(`['waiting', 'working', 'new', 'earlier'].map((k) => { const sec = document.querySelector('.ilist [data-group="' + k + '"]'); const n = getComputedStyle(sec.querySelector('.iname')); const c = getComputedStyle(sec); return { k, color: n.color, weight: +n.fontWeight, size: parseFloat(n.fontSize), edge: c.borderTopWidth + ' ' + c.borderTopColor, fill: c.backgroundColor }; })`);
    const ground = await js(`getComputedStyle(document.body).backgroundColor`);
    const [wait, work, fresh, earlier] = g;
    check(`${tag}: Waiting for you is a card with the amber edge, on the card's fill`, wait.edge === `1px ${await colour('--amber-edge')}` && wait.fill === await colour('--card') && [work, fresh, earlier].every((x) => x.edge.startsWith('0px')), g.map((x) => [x.k, x.edge, x.fill]));
    check(`${tag}: its name is amber and the largest`, wait.color === await colour('--amber') && wait.size > work.size && wait.weight >= work.weight, [wait, work]);
    check(`${tag}: then Agents working, New in Slack and Earlier today, each name a step quieter than the one above`,
      work.weight > fresh.weight && ink(work.color, ground) > ink(fresh.color, ground) && ink(fresh.color, ground) > ink(earlier.color, ground), g.map((x) => [x.k, x.weight, Math.round(ink(x.color, ground) * 100) / 100]));
    const text = await js(`['waiting', 'working', 'new', 'earlier'].map((k) => getComputedStyle(document.querySelector('.ilist [data-group="' + k + '"] .irow .body')).color)`);
    check(`${tag}: what waits reads in the full ink, New and Earlier in the muted ink`, text[0] === await colour('--ink') && text[2] === await colour('--ink-muted') && text[3] === await colour('--ink-muted'), text);
    check(`${tag}: Earlier today's rows show one line of text`, (await styleOf('.ilist [data-group="earlier"] .irow .body', 'webkitLineClamp')).webkitLineClamp === '1');
    const why = await js(`[...document.querySelectorAll('.ilist .why')].map((w) => ({ r: w.dataset.reason, word: w.lastChild.textContent, shape: !!w.querySelector('.ig svg, .ig b'), color: getComputedStyle(w).color }))`);
    const amber = await colour('--amber');
    const blue = await colour('--blue');
    check(`${tag}: every reason is a word beside a shape; what asks something of the reader amber, working blue, nothing else either`,
      why.length === 10 && why.every((x) => x.word && x.shape && (['agent-waits', 'mention', 'dm'].includes(x.r) ? x.color === amber : x.r === 'working' ? x.color === blue : x.color !== amber && x.color !== blue)), why);
    // One state, one drawing: an agent's Done and Working here are its
    // pinned row's (the sidebar beside the Inbox), Done in the ink New has.
    const same = await js(`(() => { const side = (word) => [...document.querySelectorAll('#pinned .pn-row .st')].find((e) => e.lastChild.textContent === word)?.querySelector('svg');
      const pair = (word, r) => { const a = side(word), b = document.querySelector('.ilist .why[data-reason="' + r + '"] svg'); return { side: a?.innerHTML || '', inbox: b?.innerHTML || '', turns: b ? getComputedStyle(b).animationName : '' }; };
      return { done: pair('Done', 'agent-finished'), working: pair('Working', 'working') }; })()`);
    const inkOf = (r) => why.find((x) => x.r === r)?.color;
    check(`${tag}: an agent's Done is the bare check in the ink and Working the arc that turns, as its pinned row draws them`,
      same.done.side !== '' && same.done.inbox === same.done.side && same.working.side !== '' && same.working.inbox === same.working.side && same.working.turns === 'pn-spin' && inkOf('agent-finished') === inkOf('new'),
      { same, done: inkOf('agent-finished'), fresh: inkOf('new') });
    const line = await js(`(() => { const r = document.querySelector('.ilist [data-group="waiting"] .irow .where'); const k = (s) => r.querySelector(s).getBoundingClientRect(); return { conv: k('.conv').left, note: k('.inote').left, why: k('.why').left, when: k('.when').right, row: r.getBoundingClientRect().right, h: r.getBoundingClientRect().height }; })()`);
    check(`${tag}: a row's first line is where, its note, then why and when at the right, on one line`, line.conv < line.note && line.note < line.why && Math.abs(line.when - line.row) < 1 && line.h <= 21, line);
    const listRow = await styleOf('#list .lrow[data-view="inbox"]', 'backgroundColor');
    // The click leaves the keys on the list's row where the list has
    // room beside the Inbox; under 900 px the Inbox has them (haskeys.css).
    const onRow = await js(`!!document.querySelector('#list.has-keys .lrow[data-view="inbox"].kb')`);
    check(`${tag}: the list's Inbox row has ${onRow ? "the selection's fill, with the keys on it" : 'half of the selection\'s fill, as an open row the keys are not on'}`,
      listRow.backgroundColor === await painted(onRow ? 'var(--keys-fill)' : 'var(--keys-quiet)'), listRow);
    await measure(`${tag}, the Inbox`);
    await pic('inbox');
    if (w >= 900) await tab.key('l');
    await tab.key('j');
    await settle();
    check(`${tag}: a row selected by the keyboard has its fill and its bar`, (await styleOf('.irow.at', 'backgroundColor')) !== null && (await js(`getComputedStyle(document.querySelector('.irow.at'), '::after').width`)) === '3px');
    await measure(`${tag}, the Inbox with a row selected`);
    await pic('inbox-selected');
    await js(`document.querySelector('.vstream').scrollTop = 1e6`);
    await settle();
    await measure(`${tag}, the Inbox's end`);
    await pic('inbox-end');

    // Nothing waits: the card stays, calm.
    await show({ inbox: fx('inbox-nothing-waits.html') });
    const calm = await styleOf('.ilist [data-group="waiting"]', 'borderTopColor');
    check(`${tag}: with nothing waiting, the card says so without the amber`, /Nothing waits for you/.test(await js(`document.querySelector('.ilist .ilone')?.textContent || ''`)) && calm.borderTopColor === await colour('--line')
      && (await styleOf('.ilist [data-group="waiting"] .iname', 'color')).color !== amber, calm);
    await js(`document.querySelector('.vstream').scrollTop = 0`);
    await measure(`${tag}, the Inbox with nothing waiting`);
    await pic('inbox-nothing-waits');
    await show({ inbox: fx('inbox-empty.html') });
    await measure(`${tag}, the empty Inbox`);
    await pic('inbox-empty');
    await tab.key('Escape');
    await settle();

    // ---------- the strip over the open thread ----------
    await show({ thread: ['C1', '20.0'] });
    await tab.mouse(5, 5, false);
    const strip = await styleOf('.agent-box', 'borderTopColor', 'borderTopLeftRadius', 'backgroundColor');
    check(`${tag}: the strip of an agent that waits: the card, the amber edge, and its state in words beside a shape`,
      strip.borderTopColor === await colour('--amber-edge') && strip.borderTopLeftRadius === '12px' && strip.backgroundColor === await colour('--card')
      && (await js(`document.querySelector('.agent-box .agent-state').textContent`)) === 'Waits for you' && (await js(`!!document.querySelector('.agent-box .agent-state svg path')`)), strip);
    await measure(`${tag}, a thread whose agent waits`);
    await pic('strip-waits');
    await show({ thread: ['C1', '10.0'] });
    const working = await js(`(() => { const b = document.querySelector('.agent-box'); return { edge: getComputedStyle(b).borderTopColor, word: b.querySelector('.agent-state').textContent, color: getComputedStyle(b.querySelector('.agent-state')).color }; })()`);
    check(`${tag}: the strip of an agent at work: a blue edge and Working, blue, beside its dot`, working.word === 'Working' && working.color === blue && working.edge !== (await colour('--line')) && rgb(working.edge)[2] > rgb(working.edge)[0], working);
    await measure(`${tag}, a thread whose agent works`);
    await pic('strip-working');
  }
}

// ---------- the slk look keeps its own ----------
await system('dark');
s.settings['page.look'] = 'slk';
await size(1440, 900);
state.inbox = fx('inbox.html');
state.thread = null;
await load();
const pillSlk = await styleOf('.agent-pill', 'height', 'borderTopLeftRadius');
await tab.click('#list [data-view="inbox"]');
await settle();
const rowSlk = await styleOf('.ilist .irow', 'paddingTop', 'paddingBottom', 'borderBottomWidth');
const waitSlk = await styleOf('.ilist [data-group="waiting"]', 'borderTopWidth');
const listSlk = await styleOf('#list .lrow[data-view="inbox"]', 'backgroundColor');
// The list's Inbox row has the selection's fill with the keys on it, half
// of it without, in both looks (haskeys.css).
const fillSlk = await painted((await js(`!!document.querySelector('#list.has-keys .lrow[data-view="inbox"].kb')`)) ? 'var(--keys-fill)' : 'var(--keys-quiet)');
check('the slk look keeps its own: rows ruled as views.css rules them, no card, the pill 12px round; the list\'s Inbox row has the selection\'s fill, or half of it where the keys are not on it',
  JSON.stringify([rowSlk, waitSlk, listSlk, pillSlk.borderTopLeftRadius]) === JSON.stringify([{ paddingTop: '16px', paddingBottom: '18px', borderBottomWidth: '1px' }, { borderTopWidth: '0px' }, { backgroundColor: fillSlk }, '12px']),
  [rowSlk, waitSlk, listSlk, pillSlk, fillSlk]);
await cdp('Network.clearBrowserCookies');

for (const t of ['light', 'dark']) {
  const xs = low[t].map((x) => x.ratio);
  const lowest = low[t].reduce((a, x) => (x.ratio < a.ratio ? x : a), { ratio: Infinity });
  console.log(`CONTRAST ${t} Inbox, pill and strip: lowest ${Math.min(...xs)} of ${xs.length} (${lowest.el} "${lowest.text}")`);
}
check('no script errors', tab.scriptErrors().length === 0, tab.scriptErrors());
done();

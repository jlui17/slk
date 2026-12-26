// A request goes to slk only for the reader (page.js, slk.post): every
// action type slk takes (internal/gui actionArgs) is walked, so a new one
// is walked here with no edit. Posted from a script with no act of the
// reader's behind it, a type slk lists as posted alone (postedAlone, which
// the page's template carries) goes; every other is refused, never
// reaches slk, and the page logs the fault. The same post inside the
// reader's act (a key of his) goes. An action on a message goes only for
// a message the page shows in the place it names (shownMessage). Run on
// lib.mjs's stub and headless Chrome.
//
//   node tools/pagetest/postguard.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, fixture, actionTypes, postedAlone, assetText } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const parts = { channel: () => fx('channel.html'), 'channel-head': () => fx('channel-head.html'), 'channel-box': () => fx('channel-box.html'), head: () => fx('head.html'), thread: () => fx('thread.html'), box: () => fx('box.html') };
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });
const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const reached = (id) => s.posts.some((p) => p.id === id) || s.looks.some((p) => p.id === id);
const settle = () => new Promise((r) => setTimeout(r, 120));

const served = await js(`document.querySelector('meta[name="posted-alone"]')?.content.trim().split(/\\s+/) || []`);
check('the page carries the types slk lets it post alone, as Go lists them', JSON.stringify(served) === JSON.stringify([...postedAlone].sort()) && served.length > 0, { served, postedAlone });
check('the walk reads every action type slk takes', actionTypes.length > 50, actionTypes.length);

// Each names a message the page shows, where it shows it: an action on a
// message naming none it shows never reaches slk (slk.post, shownMessage).
const target = await js("JSON.stringify(slk.target(slk.message(document.querySelector('#channel article.msg'))))");
const wrong = [];
for (const type of actionTypes) {
  const id = `alone-${type}`;
  const errs = page.scriptErrors().length;
  await js(`slk.post({ type: ${JSON.stringify(type)}, id: ${JSON.stringify(id)}, ...${target} })`);
  await settle();
  const went = reached(id);
  const logged = page.scriptErrors().length > errs;
  const alone = postedAlone.includes(type);
  if (alone ? !went || logged : went || !logged) wrong.push({ type, alone, went, logged });
  page.consoleLines.splice(errs); // the faults are this walk's own
  const id2 = `act-${type}`;
  await page.asReader(`slk.post({ type: ${JSON.stringify(type)}, id: ${JSON.stringify(id2)}, ...${target} })`);
  await settle();
  if (!reached(id2)) wrong.push({ type, inAct: true, went: false });
}
check(`every one of the ${actionTypes.length} action types: posted with no act behind it, it reaches slk only if slk lists it as posted alone (${postedAlone.join(', ')}), and the page logs any other as a fault; posted in the reader's act, it reaches slk`, !wrong.length, wrong);

// An action on a message (page.js, onAMessage) that names none the page
// shows in that place is refused by the page, and slk hears none.
const onAMessage = [...assetText('page.js').match(/^const onAMessage = new Set\(\[(.*)\]\);$/m)[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
const named = JSON.parse(target);
const places = [
  ['no message', { ...named, message: '' }],
  ['spaces', { ...named, message: '   ' }],
  ['a zero-width space', { ...named, message: '\u200b' }],
  ['a message it does not show', { ...named, message: '1796299999.000100' }],
  ['its message in another conversation', { ...named, channel: 'C-other' }],
  ['its message in another workspace', { ...named, team: 'T-other' }],
];
await page.asReader(`Promise.all(${JSON.stringify(onAMessage)}.flatMap((type) => ${JSON.stringify(places)}.map(([what, t], i) => slk.post({ type, id: 'nowhere-' + type + '-' + i, ...t }).then((r) => [type, what, r?.text])))).then((r) => { window.refusals = r; })`);
await settle();
const refusals = (await js('window.refusals')) || [];
const heard = s.posts.filter((p) => String(p.id).startsWith('nowhere-')).map((p) => p.id);
check(`each of the ${onAMessage.length} actions on a message, naming ${places.map(([what]) => what).join(', ')}: the page refuses it, and slk hears none`, onAMessage.length > 10 && refusals.length === onAMessage.length * places.length && refusals.every(([, , text]) => text === 'That names no message the page shows, so nothing was sent.') && !heard.length, { heard, refusals: refusals.length, other: refusals.filter(([, , text]) => !text?.startsWith('That names')).slice(0, 5) });

// The token each request gets (slk.post, slk.late): what answers a
// request moves the cursor, the selection or the keyboard only on that
// request's own token, while the reader has done nothing since it. A
// request posted in an act gets a live token of its own, so an answer
// to the reader's first of two requests is spent by his second; one
// posted with no act behind it gets one that has always acted, so what
// answers it moves nothing. A late arrival of the check's own hears them.
await js("window.probe = slk.late('check probe', { asks: ['look', 'pins-list'] })");
await page.asReader("slk.post({ type: 'pins-list', id: 'first', team: 'T1', channel: 'C1', thread: '', message: '' })");
await page.asReader("slk.post({ type: 'pins-list', id: 'second', team: 'T1', channel: 'C1', thread: '', message: '' })");
await settle();
const tokens = await js("({ first: probe.of('first').acted(), second: probe.of('second').acted(), newest: probe.since().acted() })");
check("each request has a token of its own: the reader's second request spends the first's, and its own stays live", tokens.first && !tokens.second && !tokens.newest, tokens);
await js("slk.post({ type: 'look', id: 'alone', team: 'T1', channel: 'C1', thread: '', message: '' })");
await settle();
const alone = await js("({ of: probe.of('alone').acted(), newest: probe.since().acted() })");
check('a request posted with no act behind it gets a token that has always acted', alone.of && alone.newest, alone);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: fast gate areas=composer,server

// An app's buttons (fixture/button): what draws as a button, a press, a
// button that asks first, a button that is a link, links to Slack, and
// plans folding. Run on lib.mjs's stub and headless Chrome; every person
// and message is invented.
//
//   node tools/pagetest/button.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture } from './lib.mjs';

const parts = {};
for (const n of ['head', 'thread', 'box', 'links']) parts[n] = fs.readFileSync(fixture('button', `${n}.html`), 'utf8');
const state = { outcomes: [] };
const part = (n) => (n === 'outcomes' ? '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>' : parts[n]);
const versions = {};
const posts = [];
function push(...names) {
  slk.push(...names);
}
const served = ['head', 'thread', 'box', 'outcomes', 'links'];
function outcome(id, st, why = '') {
  const i = state.outcomes.findIndex((o) => o[0] === id);
  if (i >= 0) state.outcomes[i] = [id, st, why];
  else state.outcomes.push([id, st, why]);
  push('outcomes');
}

const slk = await stub({
  part: (n) => (served.includes(n) ? part(n) : undefined),
  versions, parts: served,
  answersMovers: true, // a press settles as the check says, as Slack answers it
  action: (b, res) => {
    posts.push(b);
    res.statusCode = 202;
    res.end();
  },
});
const pageURL = slk.url;

const tab = await browser({ width: 760, height: 900 });
const { cdp, js, key, click, shot, size, tabs, consoleLines } = tab;
const away = () => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 3, y: 3 });
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const focused = () => js(`(() => { const f = document.activeElement; return f === document.body ? 'body' : (f.dataset.answer ? 'answer:' + f.dataset.answer : f.matches('button.press') ? f.closest('article').id + '#' + f.dataset.index : f.tagName); })()`);
const notice = () => js(`(() => { const n = document.querySelector('.notice.confirm'); return n && { text: n.textContent.replace(/\\s+/g, ' ').trim(), under: n.closest('article').id }; })()`);
const noteOf = (ts) => js(`(() => { const n = document.querySelector('#m-${ts.replace('.', '\\\\.')} .note'); return n && n.dataset.kind + ': ' + n.textContent; })()`);
const btn = (ts, i) => `#m-${ts.replace('.', '\\.')} button.press[data-index="${i}"]`;
const btnState = (ts, i) => js(`(() => { const b = document.querySelector(${JSON.stringify(btn(ts, i))}); return { text: b.textContent, waiting: b.classList.contains('waiting'), aria: b.getAttribute('aria-disabled') }; })()`);
async function settle() { await sleep(250); }
const last = () => posts[posts.length - 1] || {};

const P = '1764927660.000100'; // the app's card: Hold, Ship it (asks first), Release notes (a link), a menu
const L = '1764928680.000100'; // links
const PLAN = '1764929520.000100';
const E = '1764930600.000100'; // an ephemeral's legacy buttons
await size(760, 900);
await tab.open(pageURL);
await tab.seen();

// ---------- what draws as a button ----------
const drawn = await js(`({ press: [...document.querySelectorAll('button.press')].map((b) => b.textContent), labels: [...document.querySelectorAll('span.btn')].map((b) => b.textContent) })`);
check('the buttons slk can press draw as buttons; the menu stays a label', JSON.stringify(drawn) === JSON.stringify({ press: ['Hold', 'Ship it', 'Release notes', 'Add them', 'Do nothing'], labels: ['Assign a reviewer'] }), drawn);
check('a plan starts folded: its title only', await js(`(() => { const p = document.querySelector('.plan'); return p.matches('.folds.shut') && [...p.querySelectorAll('.task')].every((t) => t.offsetHeight === 0) && p.querySelector('h3').offsetHeight > 0; })()`), null);
await shot('760-rest.png');

// ---------- a click presses ----------
await click(btn(P, 0));
await settle();
check('a click on Hold sends slk a press naming the message, the button and its ids as drawn', JSON.stringify({ ...last(), id: 'x' }) === JSON.stringify({ type: 'press', id: 'x', team: 'T1', channel: 'C1', thread: P, message: P, index: 0, block: 'b1', action: 'hold', drawn: await js(`document.querySelector(${JSON.stringify(btn(P, 0))}).dataset.drawn`), confirmed: false, place: await js('slk.placeChosen()') }), last());
check('until slk says where it stands, Hold says Sending', JSON.stringify(await btnState(P, 0)) === JSON.stringify({ text: 'HoldSending', waiting: true, aria: 'true' }), await btnState(P, 0));
const n0 = posts.length;
await click(btn(P, 0));
await settle();
check('a second click while it waits sends nothing', posts.length === n0, posts.length);
outcome(last().id, 'pending');
await settle();
check('pending: still Sending', (await btnState(P, 0)).waiting, await btnState(P, 0));
await away();
await shot('760-sending.png');
outcome(last().id, 'done');
await settle();
check('done: Hold still says Sending, until the app answers, and takes a press again (button-answer.mjs)', JSON.stringify(await btnState(P, 0)) === JSON.stringify({ text: 'HoldSending', waiting: true, aria: null }), await btnState(P, 0));

// A failure shows its reason under the message, and the button comes back.
await click(btn(P, 0));
await settle();
outcome(last().id, 'pending');
await settle();
outcome(last().id, 'failed', 'Slack did not take the press of Hold (invalid_action).');
await settle();
check('failed: the reason shows under the message', (await noteOf(P)) === 'failed: Slack did not take the press of Hold (invalid_action).', await noteOf(P));
check('failed: Hold is itself again', !(await btnState(P, 0)).waiting, await btnState(P, 0));
await away();
await shot('760-failed.png');
// A refusal (the message changed) shows its reason too.
await click(btn(P, 0));
await settle();
check('a new press takes the last note away', (await noteOf(P)) === null, await noteOf(P));
outcome(last().id, 'refused', 'The buttons on this message changed since the page drew them, so nothing was pressed. Look at them again.');
await settle();
check('refused: the reason shows', (await noteOf(P))?.startsWith('refused: The buttons on this message changed'), await noteOf(P));
// slk does not answer: the page says so.


// ---------- a button that asks first ----------
const before = posts.length;
await click(btn(P, 1));
await settle();
check('Ship it asks first, in Slack\'s words, under its buttons, and sends nothing', JSON.stringify(await notice()) === JSON.stringify({ text: 'Ship release 4.2? It goes out to every customer now.Ship↵Not yetEsc', under: `m-${P}` }) && posts.length === before, await notice());
check('the confirmation has the keyboard on its OK', (await focused()) === 'answer:ok', await focused());
check('the key line names its two answers', JSON.stringify(await keyline()) === JSON.stringify(['↵ Ship', 'Esc Not yet']), await keyline());
await away();
await shot('760-confirm.png');
// A swap of the messages keeps it, and the keyboard on it.
parts.thread = parts.thread.replace('Would you like to add them?', 'Would you like to add them to the channel?');
push('thread');
await settle();
check('a swap of the messages keeps the confirmation and its keyboard', (await notice()) !== null && (await focused()) === 'answer:ok', [await notice(), await focused()]);
await key('Escape');
await settle();
check('Esc dismisses it, sends nothing, and gives the keyboard back to the button', (await notice()) === null && posts.length === before && (await focused()) === `m-${P}#1`, [await notice(), await focused(), posts.length]);
await click(btn(P, 1));
await settle();
await key('Tab');
check('Tab moves to its dismiss', (await focused()) === 'answer:dismiss', await focused());
check('... where Enter and Esc both dismiss, and the key line says it once', JSON.stringify(await keyline()) === JSON.stringify(['Tab Ship', '↵Esc Not yet']), await keyline());
await key('Enter');
await settle();
check('Enter on dismiss sends nothing', (await notice()) === null && posts.length === before, posts.length);
// Enter is folded into Esc only on the dismissal: an app whose two
// answers read the same still has Enter confirm on its OK, named apart.
// slk draws the button again with the keyboard off it: a button that
// changed under his keys would hold the next press.
await tab.asReader('document.activeElement.blur()');
parts.thread = parts.thread.replace('data-confirm-dismiss="Not yet"', 'data-confirm-dismiss="Ship"');
push('thread');
await sleep(800);
await click(btn(P, 1));
await settle();
check('a confirmation whose two answers read the same names Enter on its OK apart from Esc', (await focused()) === 'answer:ok' && JSON.stringify(await keyline()) === JSON.stringify(['↵ Ship', 'Esc Ship']), [await focused(), await keyline()]);
await key('Escape');
await settle();
await tab.asReader('document.activeElement.blur()');
parts.thread = parts.thread.replace('data-confirm-dismiss="Ship"', 'data-confirm-dismiss="Not yet"');
push('thread');
await sleep(800);
await click(btn(P, 1));
await settle();
await click('.notice.confirm [data-answer="ok"]');
await settle();
check('a click on Ship presses, confirmed', posts.length === before + 1 && last().action === 'ship' && last().confirmed === true && (await notice()) === null, last());
outcome(last().id, 'done');
await settle();
await click(btn(P, 1));
await settle();
await key('Enter');
await settle();
check('Enter on the confirmation\'s OK presses, confirmed', posts.length === before + 2 && last().confirmed === true, last());
outcome(last().id, 'done');
await settle();
check('a press slk answers done leaves no note', (await noteOf(P)) === null, await noteOf(P));
await away();

// ---------- a button that is a link ----------
const n1 = posts.length;
const tabsBefore = (await tabs()).length;
await click(btn(P, 2));
await sleep(600);
const opened = (await tabs()).map((t) => t.url);
check('Release notes opens its link in a new tab, as a link on the page, and sends slk nothing', posts.length === n1 && opened.length === tabsBefore + 1 && opened.some((u) => u.startsWith('https://example.com/notes')), opened);

// ---------- b: the keyboard on the buttons ----------
await click(`#m-${P.replace('.', '\\.')} .body p`);
await settle();
// At 760 beside the sidebar the line has room for four hints before
// "Ctrl+K Actions" and "? All keys", which end it at every width, and b
// Respond gives way (the list of actions has it): the line names it
// where it has the room.
await size(1440, 900);
await settle();
check('b Respond is in the key line for a message with buttons, where the line has room for it (1440)', (await keyline()).includes('b Respond'), await keyline());
await size(760, 900);
await settle();
await key('b');
check('b puts the keyboard on the first button', (await focused()) === `m-${P}#0`, await focused());
check('the key line names the buttons\' keys', JSON.stringify(await keyline()) === JSON.stringify(['Tab Next button', '↵ Press', 'Esc Leave the buttons']), await keyline());
await key('ArrowRight');
check('→ moves to the next', (await focused()) === `m-${P}#1`, await focused());
await key('Tab');
check('Tab moves to the next', (await focused()) === `m-${P}#2`, await focused());
await key('Tab');
check('Tab past the last comes back to the first', (await focused()) === `m-${P}#0`, await focused());
await key('Tab', { shift: true });
check('Shift+Tab goes back', (await focused()) === `m-${P}#2`, await focused());
await key('ArrowLeft');
check('← goes back', (await focused()) === `m-${P}#1`, await focused());
await key('Escape');
check('Esc leaves the buttons, and the selection stays', (await focused()) === 'body' && (await js(`document.querySelector('.msg.sel').id`)) === `m-${P}`, await focused());
const n2 = posts.length;
await key('b');
await key('Enter');
await settle();
check('b then Enter presses the first button', posts.length === n2 + 1 && last().action === 'hold', last());
outcome(last().id, 'done');
await settle();
await key('j');
check('j on the buttons leaves them and moves the selection, as on the messages', (await focused()) === 'body' && (await js(`document.querySelector('.msg.sel').id`)) === `m-${L}`, [await focused(), await js(`document.querySelector('.msg.sel').id`)]);
check('a message with no buttons offers no b', !(await keyline()).includes('b Respond'), await keyline());
await key('b');
check('b there does nothing', (await focused()) === 'body', await focused());

// The ephemeral's legacy buttons press with no block, by id.
await click(btn(E, 1));
await settle();
check('a legacy button sends its id and no block', last().block === '' && last().action === '2' && last().index === 1 && last().message === E, last());
outcome(last().id, 'done');

// ---------- links ----------
const n3 = posts.length;
const t0 = (await tabs()).length;
await click(`#m-${L.replace('.', '\\.')} a[href*="/p1764900000000100"]`);
await sleep(400);
check('a click on a link to one of the workspace\'s messages goes to slk, and opens no tab', posts.length === n3 + 1 && last().type === 'open-link' && last().url === 'https://acme.slack.com/archives/C2/p1764900000000100' && last().message === L && (await tabs()).length === t0, [last(), (await tabs()).length]);
outcome(last().id, 'done');
await click(`#m-${L.replace('.', '\\.')} a[href$="/archives/C2"]`);
await sleep(400);
check('a link to one of its conversations goes to slk', posts.length === n3 + 2 && last().url === 'https://acme.slack.com/archives/C2' && (await tabs()).length === t0, last());
outcome(last().id, 'done');
await click(`#m-${L.replace('.', '\\.')} a[href="https://example.com/notes"]`);
await sleep(600);
check('any other link opens in a new tab, as before, and slk hears nothing', posts.length === n3 + 2 && (await tabs()).length === t0 + 1, (await tabs()).map((t) => t.url));
await click(`#m-${L.replace('.', '\\.')} a[href*="/p1764900000000100"]`, { modifiers: 4 /* meta */ });
await sleep(600);
check('a click with a modifier opens a workspace link as a link, not in slk', posts.length === n3 + 2, posts.slice(n3));
parts.links = '<div data-domains="bolt"></div>';
push('links');
await settle();
await click(`#m-${L.replace('.', '\\.')} a[href*="/p1764900000000100"]`);
await sleep(600);
check('a link to another workspace opens as a link', posts.length === n3 + 2, posts.slice(n3));
parts.links = '<div data-domains="acme"></div>';
push('links');
await settle();

// ---------- plans ----------
// A press Slack took that its app never answered gets a line under its
// message when its 10 s are over (press.js), and the line moves the plan
// under it: the presses above end first.
for (let i = 0; i < 240 && (await js("!!document.querySelector('button.press.waiting')")); i++) await sleep(50);
await settle();
const n4 = posts.length;
await click(`#m-${PLAN.replace('.', '\\.')} .plan > h3`);
await settle();
check('a click on the plan\'s title opens its tasks, and slk hears nothing', await js(`(() => { const p = document.querySelector('.plan'); return !p.matches('.shut') && [...p.querySelectorAll('.task')].every((t) => t.offsetHeight > 0); })()`) && posts.length === n4, null);
await away();
await shot('760-plan-open.png');
push('thread');
await settle();
check('it stays open across a swap', await js(`!document.querySelector('.plan').matches('.shut')`), null);
await click(`#m-${PLAN.replace('.', '\\.')} .plan > h3`);
await settle();
check('another click folds it', await js(`document.querySelector('.plan').matches('.folds.shut')`), null);

// ---------- screenshots at 1440 ----------
await size(1440, 900);
await click(btn(P, 1));
await settle();
await away();
await shot('1440-confirm.png');
await key('Escape');
await click(btn(P, 0));
await settle();
outcome(last().id, 'pending');
await settle();
await click(`#m-${PLAN.replace('.', '\\.')} .plan > h3`);
await settle();
await away();
await shot('1440-sending-plan-open.png');

const errors = consoleLines.filter((l) => !/404 \(Not Found\)/.test(l) && !/ERR_NAME_NOT_RESOLVED/.test(l));
check('no script errors', errors.length === 0, consoleLines);
done();

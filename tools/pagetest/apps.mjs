// Apps on the page: an app's form (fixture/apps, rendered by
// internal/gui), the message shortcuts (.), and an app's Home tab. Run on
// lib.mjs's stub and headless Chrome; every app, person and message is
// invented.
//
//   node tools/pagetest/apps.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, esc, fixture, confirmed, confirms } from './lib.mjs';

const fx = (dir, n) => fs.readFileSync(fixture(dir, n), 'utf8');
const state = { outcomes: [], form: '', shortcuts: '', home: false };
const CHAN = '<div class="msgs" data-team="T1" data-thread="D1/"><article class="msg" id="c-1.0"><time class="time">9:10<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Fixit</span></div><div class="body"><p>Kiosk 4 is fixed.</p></div></div></article></div>';
const parts = {
  head: () => fx('button', 'head.html'),
  thread: () => fx('button', 'thread.html'),
  box: () => fx('button', 'box.html'),
  links: () => fx('button', 'links.html'),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
  form: () => state.form,
  shortcuts: () => state.shortcuts,
  'channel-head': () => (state.home ? '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>' : '<div class="head-in" data-title="Fixit"><span class="chan">Fixit</span></div>'),
  channel: () => (state.home ? '<div class="msgs" data-team="" data-thread=""><p class="empty">slk is showing Home.</p></div>' : CHAN),
  'view-apphome': () => (state.home ? state.homeHTML || fx('apps', 'apphome.html') : ''),
  apptabs: () => (state.home ? '' : fx('apps', 'apptabs.html')),
};
const posts = [];
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type === 'look' || b.type === 'draft') return;
    posts.push(b);
    if (b.type === 'shortcut-list') {
      state.shortcuts = fx('apps', 'shortcuts.html');
      state.outcomes.push([b.id, 'done']);
      return s.push('shortcuts', 'outcomes');
    }
    if (b.type === 'apphome-tab') {
      state.home = b.tab === 'home';
      state.outcomes.push([b.id, 'done']);
      return s.push('channel-head', 'channel', 'view-apphome', 'apptabs', 'outcomes');
    }
    if (b.type === 'form-close' || b.type === 'form-open-in-slack') {
      state.form = '';
      state.outcomes.push([b.id, 'done']);
      return s.push('form', 'outcomes');
    }
    // A press on a Home is done when Slack takes the click (pageAppHomePress, internal/ui);
    // what the app does after comes later, by the press.
    state.outcomes.push([b.id, b.type === 'apphome-press' ? 'done' : 'pending']);
    s.push('outcomes');
  },
});
// outcome has slk settle id, in one update with the parts named.
function outcome(id, st, why = '', ...with_) {
  const i = state.outcomes.findIndex((o) => o[0] === id);
  if (i >= 0) state.outcomes[i] = [id, st, why];
  else state.outcomes.push([id, st, why]);
  s.push('outcomes', ...with_);
}
const showForm = (html) => {
  state.form = html;
  s.push('form');
};

const page = await browser({ width: 760, height: 900 });
const { js, key, click, shot, size } = page;
await page.open(s.url);
await sleep(600);
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const last = () => posts[posts.length - 1] || {};
const focused = () => js(`(() => { const f = document.activeElement; if (!f || f === document.body) return 'body'; const ff = f.closest('.ff'); return ff ? ff.dataset.block + (f.type === 'radio' ? ':' + f.value : '') : f.className; })()`);
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
const formOpen = () => js(`!document.querySelector('.form-shade').hidden`);
const value = (block) => js(`(() => { const ff = document.querySelector('.ff[data-block="${block}"]'); return ff.dataset.kind === 'radio_buttons' ? ff.querySelector('input:checked')?.value || '' : ff.querySelector('.ff-in').value; })()`);

// ---------- an app's form ----------
const FORM = fx('apps', 'form.html');
const toastNow = () => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title).join('|')");
showForm(FORM);
// It moved slk's place, by no one's request: the keys hold until he goes
// on (page.js, the gate), and then the cursor is in it, as in any layer
// open when a hold ends.
const openedAlone = await until(formOpen);
const heldAtOpen = await js('slk.holding()');
await page.endHold();
check('a form slk opens of its own accord opens over the page as a panel, holds the keys until he goes on, then has the cursor in its first field (page.js, cursorToTop), and says so', openedAlone && heldAtOpen && (await focused()) === 'title' && (await toastNow()) === 'A form from Fixit is open. Your next key goes to it; Esc closes it.', { heldAtOpen, focused: await focused(), toast: await toastNow() });
check('its key line: Tab and Esc Cancel, no Submit', JSON.stringify(await keyline()) === JSON.stringify(['Tab Next field', 'Esc Cancel']), await keyline());
check('the layer is on top of every other', await js(`slk.top()?.name === 'form'`), await js('slk.top()?.name'));

// Typing: slk's page keys type into the field and do nothing else.
for (const c of 'Card jq rD1') await key(c);
await key('Enter');
await sleep(100);
check('page keys type into the field, and Enter in a one-line field sends nothing', (await value('title')) === 'Card jq rD1' && posts.length === 0, { v: await value('title'), posts });

await key('Tab');
check('Tab goes to the next field', (await focused()) === 'what', await focused());
await js(`(() => { const t = document.activeElement; t.setSelectionRange(t.value.length, t.value.length); })()`);
await key('Enter');
await page.type('it beeps');
check('Enter in a box of several lines is a new line', (await value('what')) === 'The screen froze\nafter a refund\nit beeps', await value('what'));
await key('Tab');
check('Tab reaches the checked radio', (await focused()) === 'how:mid', await focused());
await key('ArrowDown');
check('an arrow picks the next choice', (await value('how')) === 'high', await value('how'));
await key('Tab');
check('then the select', (await focused()) === 'where', await focused());
await js(`(() => { const s = document.querySelector('.ff[data-block="where"] select'); s.value = 'hl'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await key('Tab');
await key('Tab');
check('Tab past Cancel lands on Submit', (await focused()).includes('form-submit'), await focused());
check('on Submit the key line names what Enter does there, first', JSON.stringify(await keyline()) === JSON.stringify(['↵ Send report', 'Tab Next field', 'Esc Cancel']), await keyline());
// Enter is folded into Esc only on the button that cancels: a form whose
// two buttons read the same still names Enter first on Submit.
const sameWords = await js(`(() => {
  const c = document.querySelector('.form-cancel').firstChild, was = c.textContent;
  c.textContent = document.querySelector('.form-submit').firstChild.textContent;
  slk.keyline();
  const line = [...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '));
  c.textContent = was;
  slk.keyline();
  return line;
})()`);
check('... also in a form whose Cancel reads as its Submit does: on Submit Enter sends, named first, and Esc closes, named last', JSON.stringify(sameWords) === JSON.stringify(['↵ Send report', 'Tab Next field', 'Esc Send report']), sameWords);
await key('Tab', { shift: true });
check('... and on Cancel, where Enter and Esc both cancel, the key line says it once, Esc last', (await focused()).includes('form-cancel') && JSON.stringify(await keyline()) === JSON.stringify(['Tab Next field', '↵Esc Cancel']), { on: await focused(), line: await keyline() });
await key('Tab');
await key('Tab');
check('and past Submit goes round to the first field', (await focused()) === 'title', await focused());

// An update of the part keeps what is typed. The app showing errors in
// the step changes its words: of its own accord that is another step
// (Submit acts on the whole step, page.js slk.reading), so the keys hold,
// and Esc gives the cursor back to the field, caret too.
await click('.ff[data-block="what"] textarea');
await js(`(() => { const t = document.querySelector('.ff[data-block="what"] textarea'); t.setSelectionRange(4, 4); })()`);
showForm(fx('apps', 'form-errors.html').replace('data-gen="8"', 'data-gen="7"'));
await until(() => js(`!!document.querySelector('.ff-err')`));
check('an update shows the errors under their fields', JSON.stringify(await js(`[...document.querySelectorAll('.ff-err')].map((e) => e.closest('.ff').dataset.block + ': ' + e.textContent)`)) === JSON.stringify(['title: Required', 'where: Pick the station the kiosk is at']), null);
check('... and keeps every value typed or chosen', JSON.stringify([await value('title'), await value('what'), await value('how'), await value('where')]) === JSON.stringify(['Card jq rD1', 'The screen froze\nafter a refund\nit beeps', 'high', 'hl']), [await value('title'), await value('what'), await value('how'), await value('where')]);
await until(() => js('slk.holding()'));
check('... and, its words changed by the app of its own accord, holds the keys', await js('slk.holding()'), await keyline());
await page.endHold();
check('... and Esc gives the cursor back to the field, caret too', (await focused()) === 'what' && (await js(`document.activeElement.selectionStart`)) === 4, [await focused(), await js('document.activeElement.selectionStart')]);
// The same step drawn again with only its Gen new is the same place on
// the page, but slk counts every update of the app's view as a move of
// its place (pagePlace, internal/ui): the keys hold, saying the app changed the form,
// and Esc gives the cursor back where it was.
showForm(fx('apps', 'form-errors.html'));
await until(() => js('slk.holding()'));
const genLine = { line: await keyline(), banner: await page.banner() };
await page.endHold();
check('the same step drawn again with only its Gen new holds the keys, its banner saying the app changed the form; Esc gives the keyboard back where it was, caret too', genLine.line.join(' ') === 'Esc Go on' && genLine.banner?.cause === 'form' && !(await js('slk.holding()')) && (await focused()) === 'what' && (await js(`document.activeElement.selectionStart`)) === 4, [genLine, await focused(), await js('document.activeElement.selectionStart')]);
await shot('760-form-errors.png');
// The app putting its next step in the form's place, with no act of the
// reader's behind it, moves where his keys write: they hold.
showForm(fx('apps', 'form-errors.html').replace('We answer within a day.', 'We answer within the hour.'));
await until(() => js('slk.holding()'));
check('the app\'s next step in the form\'s place, of its own accord, holds the keys', await js('slk.holding()'), await keyline());
await page.endHold();
check('... and Esc gives the cursor back to the field, caret too', (await focused()) === 'what' && (await js(`document.activeElement.selectionStart`)) === 4, [await focused(), await js('document.activeElement.selectionStart')]);

// Keys while the keyboard is outside the panel come back into it.
await page.mouse(5, 5, true);
const before = posts.length;
await key('j');
await key('r');
check('a click on the shade closes nothing, and a key after it goes back into the form where it was, posting nothing', (await formOpen()) && (await focused()) === 'what' && posts.length === before, { focused: await focused(), posts: posts.slice(before) });
const what = await value('what');

// Submit: only its button sends, with every field as shown, naming the
// form as drawn.
await click('.form-submit');
await sleep(150);
check('Submit sends every field as the page shows it, the view and its Gen', JSON.stringify({ ...last(), id: 'x' }) === JSON.stringify({
  type: 'form-submit', id: 'x', team: 'T1', channel: '', thread: '', message: '', view: 'V1', gen: 8,
  values: [{ block: 'title', action: 't', value: 'Card jq rD1' }, { block: 'what', action: 'w', value: what }, { block: 'how', action: 'h', value: 'high' }, { block: 'where', action: 's', value: 'hl' }],
  place: await js('slk.placeChosen()'),
}), last());
const sub = last().id;
const n1 = posts.length;
await click('.form-submit');
await sleep(100);
check('a second click while it is on its way sends nothing', posts.length === n1, posts.length);
outcome(sub, 'refused', 'Some fields need a look. Nothing was sent.');
await until(() => js(`document.querySelector('.form-note').textContent !== ''`));
check('slk refusing says why at the foot of the form, beside a mark', (await js(`[document.querySelector('.form-note').dataset.kind, document.querySelector('.form-note').textContent]`)).join(': ') === 'refused: Some fields need a look. Nothing was sent.', null);
// Refused in its own commit with slk's place as it was, the Submit moved
// nothing: the keys stay in the form, and the reason stays at its foot.
await sleep(300);
check('... and, slk\'s place as it was, holds nothing: the keyboard stays in the form', !(await js('slk.holding()')) && (await formOpen()) && (await js(`!!document.activeElement.closest('.form-shade')`)), { keys: await keyline(), focused: await focused() });
await size(1440, 900);
await shot('1440-form-errors.png');
await size(760, 900);

// A Submit with the keyboard: Enter on the focused button; a held
// Enter does not send again.
await page.asReader(`document.querySelector('.form-submit').focus()`);
await key('Enter');
await sleep(150);
check('Enter on Submit sends', posts.length === n1 + 1 && last().type === 'form-submit', posts.slice(n1));
// slk does it: the form goes in the update that settles it.
state.form = '';
outcome(last().id, 'done', '', 'form');
await until(async () => !(await formOpen()));
check('slk closing the form closes the panel, and a toast says where it went', !(await formOpen()) && (await confirms(page, 'Sent to Fixit.')), await confirmed(page));
check('with it closed, the page has its keys back', !(await js(`slk.top()`)), await js('slk.top()?.name'));

// Esc closes it, in Slack too.
showForm(FORM);
await until(formOpen);
check('a new form opens with nothing carried from the last one', (await value('title')) === '' && (await value('how')) === 'mid', [await value('title'), await value('how')]);
await shot('760-form.png');
await size(1440, 900);
await shot('1440-form.png');
await size(760, 900);
// slk opened this form of its own accord over where the reader left his
// keys: the next key is held (an Enter must not submit a form that came
// under his keys), Esc goes on, and the next Esc closes the form.
const formHeld = { line: await keyline(), banner: await page.banner() };
check('a form slk opens over the reader\'s place holds his next key, and its banner says his keys are in a new form', formHeld.line.join(' ') === 'Esc Go on' && formHeld.banner?.cause === 'moved' && formHeld.banner?.head === 'new' && formHeld.banner?.part === 'layer form', formHeld);
const nHeld = posts.length;
await key('Enter');
await sleep(150);
check('... and Enter then sends nothing', posts.length === nHeld, posts.slice(nHeld));
await key('Escape');
check('... and Esc goes on, closing nothing', (await formOpen()) && !(await js('slk.holding()')), await keyline());
await key('Escape');
await sleep(150);
check('Esc sends form-close naming the form', last().type === 'form-close' && last().view === 'V1', last());
await until(async () => !(await formOpen()));
check('... and the panel goes when slk closes it', !(await formOpen()), null);

// The errors that answer his own Submit come in the commit of that
// request (by its id): with no act of his since, they are the answer he
// asked for and nothing holds. After an act of his, or in a commit that
// is not his request's, they change the step under his keys: they hold.
const freshForm = async () => {
  showForm('');
  await until(async () => !(await formOpen()));
  if (await js('slk.holding()')) await page.endHold();
  showForm(FORM);
  await until(formOpen);
  await page.endHold();
};
const submitThen = async (between, by) => {
  await freshForm();
  await click('.ff[data-block="title"] input');
  await page.type('Card');
  await click('.form-submit');
  await sleep(150);
  const id = last().id;
  await between();
  state.form = fx('apps', 'form-errors.html');
  outcome(by ?? id, 'done', '', 'form');
  if (by !== undefined) outcome(id, 'done');
  await until(() => js(`!!document.querySelector('.ff-err')`));
  await sleep(300);
};
await submitThen(async () => {});
check('errors in his Submit\'s own commit, with no act of his since, hold nothing and keep the keyboard in the form and his values', !(await js('slk.holding()')) && (await formOpen()) && (await js(`!!document.activeElement.closest('.form-shade')`)) && (await value('title')) === 'Card', { holding: await js('slk.holding()'), focused: await focused(), title: await value('title'), keys: await keyline() });
await key('Tab');
await page.type('x');
check('... and his next keys go to the field', (await focused()) === 'title' && (await value('title')) === 'Cardx', [await focused(), await value('title')]);
let sendingLine = null;
await submitThen(async () => {
  await click('.ff[data-block="what"] textarea'); // does nothing while his Submit waits
  await sleep(300); // the line shows once the wait has run 150 ms (page.css)
  sendingLine = await keyline();
  await key('Escape'); // stops waiting: his keys act again
  await click('.ff[data-block="what"] textarea');
  await page.type('z');
});
check('a click while his Submit waits does nothing, and the line says "Sending…" with Esc', JSON.stringify(sendingLine) === JSON.stringify(['Sending…', 'Esc Stop waiting']), sendingLine);
check('errors in his Submit\'s own commit after he typed since hold the keys', await js('slk.holding()'), await keyline());
check('... and keep his values', (await value('title')) === 'Card' && (await value('what')).endsWith('z'), [await value('title'), await value('what')]);
await page.endHold();
check('... and Esc gives the cursor back to the field, caret too', (await focused()) === 'what' && (await js(`document.activeElement.selectionStart`)) === (await value('what')).length, [await focused(), await js('document.activeElement.selectionStart')]);
await submitThen(async () => {}, '');
check('errors in a commit by no request, after his Submit, with the keyboard on Submit, hold the keys', await js('slk.holding()'), await keyline());
await page.endHold();
check('... and keep his values, the cursor back where it was', (await value('title')) === 'Card' && (await js(`!!document.activeElement.closest('.form-shade')`)), [await value('title'), await focused()]);
state.outcomes.push(['r-other', 'pending']);
s.push('outcomes');
await submitThen(async () => {}, 'r-other');
check('errors in another request\'s commit, after his Submit, with the keyboard on Submit, hold the keys', await js('slk.holding()'), await keyline());
await page.endHold();
check('... and keep his values, the cursor back where it was', (await value('title')) === 'Card' && (await js(`!!document.activeElement.closest('.form-shade')`)), [await value('title'), await focused()]);
showForm('');
await until(async () => !(await formOpen()));
if (await js('slk.holding()')) await page.endHold();

// A form slk cannot draw.
showForm(fx('apps', 'form-needs-slack.html'));
await until(formOpen);
await page.endHold(); // it came over the reader's place: he goes on first
await key('Tab');
check('a form slk cannot draw says so, with Open in Slack focused and no Submit', (await js(`document.querySelector('.form-needs').textContent`)).startsWith('This form needs Slack.') && (await focused()).includes('form-slack') && !(await js(`!!document.querySelector('.form-submit')`)), await focused());
check('... and the key line names Enter for Open in Slack', JSON.stringify(await keyline()) === JSON.stringify(['↵ Open in Slack', 'Tab Next field', 'Esc Cancel']), await keyline());
await shot('760-form-needs-slack.png');
await key('Enter');
await sleep(150);
check('Enter on Open in Slack sends form-open-in-slack', last().type === 'form-open-in-slack' && last().view === 'V2', last());

// What is typed in a form stays in the page's memory: nothing goes to the
// tab's storage, and a reload starts the form empty.
showForm(FORM);
await until(formOpen);
await page.endHold(); // it came over the reader's place: he goes on first, and the cursor is in its first field
await page.type('Kiosk 4 card reader');
// The tab keeps only his last choice: slk's place counter, the place by
// its ids and names, and what he approved (page.js, keptGenKey), so a
// reload after slk moved opens held; and the record of names (page.js,
// nameRecord). Never what he typed.
const storedKeys = () => js(`[...Object.keys(sessionStorage), ...Object.keys(localStorage)]`);
const storedText = () => js(`[...Object.values(sessionStorage), ...Object.values(localStorage)].join(' ')`);
check('nothing typed in a form goes to the tab\'s storage (it keeps only his last choice)', JSON.stringify((await storedKeys()).sort()) === '["slk.names","slk.place"]' && !(await storedText()).includes('card reader') && (await value('title')) === 'Kiosk 4 card reader', { stored: await storedKeys(), text: await storedText(), title: await value('title') });
await page.open(s.url);
await until(formOpen);
check('a reload starts the form empty', (await value('title')) === '', await value('title'));

// What the key line says of a form slk opened of its own accord ("A
// form from Fixit is open") goes when the form closes: it is no longer so.
showForm('');
await until(async () => !(await formOpen()));
await page.endHold();
showForm(FORM);
await until(formOpen);
const formSaid = await toastNow();
showForm('');
await until(async () => !(await formOpen()));
check('the key line\'s word that a form slk opened is open goes when slk closes the form', formSaid.startsWith('A form from') && (await toastNow()) === '', { formSaid, after: await toastNow() });
await page.endHold();

// ---------- the message shortcuts ----------
const P = '1764927660.000100';
showForm('');
await until(async () => !(await formOpen()));
if (await js('slk.holding()')) await page.endHold(); // slk closed it on its own: he goes on
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
const scOpen = () => js(`!document.querySelector('.sc-shade').hidden`);
const scRows = () => js(`[...document.querySelectorAll('.sc-row')].map((r) => r.querySelector('.sc-name').textContent + ' · ' + r.querySelector('.sc-app').textContent + (r.classList.contains('at') ? ' *' : ''))`);
await sel(`m-${P}`);
posts.length = 0;
await key('.');
await until(scOpen);
check('. on a message opens its shortcuts over the page and asks slk for them, naming the message', last().type === 'shortcut-list' && last().message === P && last().channel === 'C1', last());
await until(async () => (await scRows()).length === 3);
check('each shortcut shows with its app, the first on the keyboard', JSON.stringify(await scRows()) === JSON.stringify(['Report a broken kiosk · Fixit *', 'Close a report · Fixit', 'Log as an expense · Ledger']), await scRows());
check('its key line: Move, Run, Esc Close', JSON.stringify(await keyline()) === JSON.stringify(['↑↓ Move', '↵ Run', 'Esc Close']), await keyline());
await shot('760-shortcuts.png');
await size(1440, 900);
await shot('1440-shortcuts.png');
await size(760, 900);
await key('j');
await key('ArrowDown');
await key('k');
const n2 = posts.length;
for (const c of ['r', 'D', 'M', 'y']) await key(c);
check('j, the arrows and k move; page keys act on nothing under it', (await scRows())[1].endsWith('*') && posts.length === n2 && (await js(`slk.top()?.name`)) === 'shortcuts', { rows: await scRows(), posts: posts.slice(n2), top: await js('slk.top()?.name') });
await key('Enter');
await sleep(150);
check('Enter runs the shortcut on the message, naming it by its app and action', last().type === 'shortcut-run' && last().app === 'A1' && last().action === 'close' && last().message === P, last());
check('... and says it waits for the app, as slk does', (await js(`document.querySelector('.sc-panel .form-note').textContent`)) === 'Waiting for Fixit…', await js(`document.querySelector('.sc-panel .form-note').textContent`));
const run1 = last().id;
const n3 = posts.length;
await key('Enter');
await sleep(100);
check('a second Enter while it waits runs nothing', posts.length === n3, posts.slice(n3));
outcome(run1, 'failed', 'Close a report failed: not_in_channel.');
await until(() => js(`document.querySelector('.sc-panel .form-note').dataset.kind === 'failed'`));
check('a run that failed says why, and the panel stays', (await scOpen()) && (await js(`document.querySelector('.sc-panel .form-note').textContent`)) === 'Close a report failed: not_in_channel.', null);
await key('Enter');
await sleep(150);
const run2 = last().id;
// slk runs it, and the app's form comes in the same update.
state.form = FORM;
outcome(run2, 'done', '', 'form');
await until(async () => !(await scOpen()));
check('the form the app opens takes the panel\'s place', !(await scOpen()) && (await formOpen()) && (await js('slk.top()?.name')) === 'form', null);
await key('Escape');
await until(async () => !(await formOpen()));
await page.mouse(5, 5, true);

// A click outside the panel closes it.
await sel(`m-${P}`);
await key('.');
await until(scOpen);
await page.mouse(5, 5, true);
await sleep(100);
check('a click outside the panel closes it', !(await scOpen()), null);

// ---------- an app's Home ----------
// Wide, so the channel column shows beside the open thread.
await size(1440, 900);
state.home = true;
s.push('channel-head', 'channel', 'view-apphome', 'apptabs');
await until(() => js(`!!document.querySelector('.vin .vw.home')`));
// slk showed the Home of its own accord over the reader's place: he goes on.
await page.endHold();
const hrows = () => js(`[...document.querySelectorAll('.vin .hrow')].map((r) => r.dataset.key + (r.classList.contains('at') ? ' *' : ''))`);
check('the Home shows in the channel column with its tabs, each control a row', (await js(`[document.querySelector('.vhead .chan').textContent, document.querySelector('.vhead .apptab[aria-current]').textContent]`)).join(' ') === 'Fixit Home'
  && JSON.stringify(await hrows()) === JSON.stringify(['sort/order', 'acts/take', 'acts/close-all', 'acts/map', 'acts/when']), await hrows());
await page.asReader(`slk.focusColumn(document.getElementById('channel'))`);
await page.endHold(); // his keys arrive in the Home, which he has not approved: he goes on again
await key('j');
await key('j');
posts.length = 0;
await key('Enter');
await sleep(150);
check('Enter on a button presses it through slk, naming the Home and the control', JSON.stringify({ ...last(), id: 'x' }) === JSON.stringify({ type: 'apphome-press', id: 'x', team: 'T1', channel: 'D1', thread: '', message: '', view: 'VH1', block: 'acts', action: 'take', drawn: 'd-take', place: await js('slk.placeChosen()') }), last());
// Held, Enter presses it once: the page sends no repeat (page.js).
posts.length = 0;
await key('Enter', { repeat: 4 });
await sleep(150);
check('Enter held on a button presses it once', posts.filter((p) => p.type === 'apphome-press').length === 1, posts.map((p) => p.type));
await key('j');
await key('Enter');
await sleep(100);
check('a button that asks first asks under its row in the app\'s words, sending nothing', posts.length === 1 && (await js(`document.querySelector('.vask')?.textContent || ''`)).startsWith('Close 4 reports? The riders who sent them are told.'), await js(`document.querySelector('.vask')?.textContent`));
await shot('1440-apphome-ask.png');
await key('Enter');
await sleep(150);
check('... and presses it, confirmed, on Enter, carrying the button as drawn', last().action === 'close-all' && last().confirmed === true && last().drawn === 'd-close-all', last());
// slk answers the press, so the button asks again (ask.js: not while
// its last answer is on its way).
outcome(last().id, 'done');
await sleep(150);

// The app redraws its Home under the question. A redraw that leaves the
// button as it was keeps the question; one that changes the button's
// words or value (slk's data-drawn) ends it, and Enter then presses
// nothing: it asks again, in the new words.
const home = fx('apps', 'apphome.html');
const redraw = async (html) => {
  state.homeHTML = html;
  s.push('view-apphome');
  await sleep(250);
};
const asking = () => js(`document.querySelector('.vask')?.textContent || ''`);
await key('Enter');
await sleep(100);
await redraw(home.replace('<strong>4 kiosks</strong>', '<strong>5 kiosks</strong>'));
check('a redraw that leaves the button as drawn keeps its question', (await asking()).startsWith('Close 4 reports?'), await asking());
await redraw(home.replace('data-drawn="d-close-all" data-ask-title="Close 4 reports?" data-ask-text="The riders who sent them are told."', 'data-drawn="d-close-all-40" data-ask-title="Close 40 reports?" data-ask-text="Every rider in the city is told."').replace('>Close all<', '>Close all 40<'));
const nRedraw = posts.length;
check('a redraw that changes the button ends its question', (await asking()) === '', await asking());
await key('Enter');
await sleep(150);
check('... and Enter then sends nothing: the question went from under the reader\'s keys, so the key is held', posts.length === nRedraw && (await asking()) === '' && (await keyline()).join(' ') === 'Esc Go on' && !!(await page.banner()), { posts: posts.slice(nRedraw), asking: await asking(), line: await keyline() });
console.log('INFO the hold after the redraw', JSON.stringify(await keyline()));
await page.endHold();
await key('Enter');
await sleep(150);
check('... and once he goes on, Enter asks again, in the new words', posts.length === nRedraw && (await asking()).startsWith('Close 40 reports? Every rider in the city is told.'), { posts: posts.slice(nRedraw), asking: await asking() });
await key('Escape');
// The app draws the button under his keys back as it was: another
// control there, so the keys hold until he goes on.
await redraw(home);
await page.endHold();
await key('j');
await key('j');
const n4 = posts.length;
await key('Enter');
await sleep(100);
check('a control slk cannot press says so and sends nothing', posts.length === n4 && (await js(`document.querySelector('.vnote').textContent`)) === 'This control needs Slack.', await js(`document.querySelector('.vnote').textContent`));
for (let i = 0; i < 4; i++) await key('k');
await key('Enter');
check('Enter on a select puts the keyboard in it', await js(`document.activeElement?.matches('.hrow select')`), null);
await key('ArrowDown');
await sleep(100);
check('an arrow moves its choice and sends nothing', (await js(`document.activeElement.value`)) === 'old' && posts.length === n4, posts.slice(n4));
await key('Escape');
check('Esc puts back what it showed', (await js(`document.querySelector('.hrow select').value`)) === 'new' && !(await js(`document.activeElement?.matches('select')`)), null);
await key('Enter');
await key('ArrowDown');
await key('Enter');
await sleep(150);
check('Enter sends the choice, and the keys are the rows\' again', last().type === 'apphome-press' && last().action === 'order' && last().value === 'old' && last().drawn === 'd-order' && !(await js(`document.activeElement?.matches('select')`)), last());

// A choice made in the browser's own list of the select comes as a
// change event that is no act of the reader's (headless Chrome cannot
// drive that list, so the check sends the change the list would). It is
// sent on the ticket of the act that put the cursor in the select, only
// while the select is the control it was then; else nothing is sent and
// the note says the page changed.
const listChoice = (v) => js(`(() => { const s = document.querySelector('.hrow select'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await key('Enter');
await until(() => js(`document.activeElement?.matches('.hrow select')`));
const nList = posts.length;
await listChoice('new');
await sleep(150);
check('a choice from the select\'s own list, the select as it was when he opened it, is sent on that act\'s ticket', posts.length === nList + 1 && last().type === 'apphome-press' && last().action === 'order' && last().value === 'new', posts.slice(nList));
await page.asReader(`document.activeElement?.blur?.()`);
await key('Enter');
await until(() => js(`document.activeElement?.matches('.hrow select')`));
// The app draws the select again in its place as another control.
await js(`document.querySelector('.hrow select').setAttribute('aria-label', 'Group by')`);
const nChanged = posts.length;
await listChoice('old');
await sleep(150);
check('... and when the select changed in place since he opened it, nothing is sent and the note says the page changed',
  posts.length === nChanged && (await js(`document.querySelector('.vnote').textContent`)).startsWith('The page changed') && (await js(`document.querySelector('.hrow select').value`)) === 'new',
  { posts: posts.slice(nChanged), note: await js(`document.querySelector('.vnote').textContent`) });
await js(`document.querySelector('.hrow select').setAttribute('aria-label', 'Sort by')`);
await page.endHold();
await page.asReader(`document.activeElement?.blur?.()`);
await shot('1440-apphome.png');

// The tabs: Messages shows the conversation with the tabs over it.
await click('.vhead .apptab[data-tab="messages"]');
await until(() => js(`!!document.querySelector('.apptabs-slot .apptab[aria-current]')`));
check('a click on Messages asks slk for the tab, and the page follows', last().type === 'apphome-tab' && last().tab === 'messages' && last().channel === 'D1'
  && (await js(`document.querySelector('.apptabs-slot .apptab[aria-current]').textContent`)) === 'Messages' && (await js(`document.querySelector('.apptabs-slot').getClientRects().length > 0`)), last());
await shot('1440-apptabs.png');
await click('.apptabs-slot .apptab[data-tab="home"]');
await until(() => js(`!!document.querySelector('.vin .vw.home')`));
check('... and Home brings the Home back', last().tab === 'home', last());

// m with the keyboard in the app's conversation switches the tab, as m
// does in slk there; it marks nothing.
await page.asReader(`slk.focusColumn(document.getElementById('channel'))`);
let n5 = posts.length;
await key('m');
await until(() => js(`!!document.querySelector('.apptabs-slot .apptab[aria-current]')`));
check('m on the Home asks slk for the Messages tab, and waits for no mark letter', posts.length === n5 + 1 && last().type === 'apphome-tab' && last().tab === 'messages' && last().channel === 'D1' && (await js(`slk.top()?.name || ''`)) === '', { last: last(), top: await js(`slk.top()?.name`) });
await page.asReader(`slk.focusColumn(document.getElementById('channel'))`);
n5 = posts.length;
await key('m');
await until(() => js(`!!document.querySelector('.vin .vw.home')`));
check('... and m over its messages asks for the Home, waiting for no mark letter', posts.length === n5 + 1 && last().type === 'apphome-tab' && last().tab === 'home' && (await js(`slk.top()?.name || ''`)) === '', { last: last(), top: await js(`slk.top()?.name`) });
await size(760, 900);
await page.asReader(`slk.focusColumn(document.getElementById('channel'))`);
await shot('760-apphome.png');

// A form an app opens on a press on its Home comes in a later commit of
// that press (pageAppHomePress, internal/ui): the press settles done when Slack takes the
// click, and the form follows by the press's id. With no act of his
// since, it is his press's answer: nothing holds and the keyboard is in
// the form. After an act of his, it does not take his keys.
await size(1440, 900);
const homePress = async (between) => {
  if (await js('slk.holding()')) await page.endHold();
  const n = posts.length;
  await click('.hrow[data-key="acts/take"] .hbtn');
  await sleep(150);
  check('a click on a Home button presses it', posts.length === n + 1 && last().type === 'apphome-press', posts.slice(n));
  const id = last().id;
  outcome(id, 'done');
  await sleep(200);
  await between();
  state.form = FORM;
  const c = s.push('form', { by: id });
  await until(async () => (await formOpen()) || (await js('slk.holding()')), 1500);
  await sleep(300);
  return { id, by: c.by };
};
const homeForm = await homePress(async () => {});
check('a form in a later commit of his Home press, with no act of his since, holds nothing and takes the keyboard', homeForm.by === homeForm.id && (await formOpen()) && !(await js('slk.holding()')) && (await js(`!!document.activeElement.closest('.form-shade')`)), { by: homeForm.by, open: await formOpen(), holding: await js('slk.holding()'), focused: await focused(), keys: await keyline() });
showForm('');
await until(async () => !(await formOpen()));
if (await js('slk.holding()')) await page.endHold();
await homePress(async () => {
  await page.asReader(`slk.focusColumn(document.getElementById('channel'))`);
  await key('j');
});
const formTook = (await formOpen()) && !(await js('slk.holding()'));
check('a form in a later commit of his Home press, after he moved since, does not take his keys', !formTook, { open: await formOpen(), holding: await js('slk.holding()'), focused: await focused(), keys: await keyline() });
showForm('');
await until(async () => !(await formOpen()));
if (await js('slk.holding()')) await page.endHold();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

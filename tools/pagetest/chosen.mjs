// Where the reader's keys go (page.js, "Keys go where the reader chose,
// and follow slk without a word"): after slk moves by itself the page
// says nothing and his next key acts where the keyboard is; the wait for
// slk's answer to his own request; and the act each of his inputs belongs
// to, driven as he drives them (real keys, presses and the wheel over the
// DevTools protocol). A script's event is no act of his. Invented content.
import { check, page, reset, caughtUp, line, said, nextKey } from './holdwalk/table.mjs';
import fs from 'node:fs';
import { state, s, js, recordSent, until, sel, P, isOpen, openForm, openFormAsked } from './layers/setup.mjs';
import { done, sleep, fixture, BLANK } from './lib.mjs';

const held = () => js('slk.holding()');
const OTHER = '1796299000.000100'; // the thread slk shows instead (layers/setup.mjs)
const sent = () => js('sent.slice()');
const chosenKey = () => js('slk.chosen()?.key || ""');
const placeKey = () => js('slk.keyboardAt()');
const focusName = () => js("document.activeElement === document.body ? 'body' : (document.activeElement.id || document.activeElement.className)");
// slkMoves has slk show another thread in the thread column, on its own.
async function slkMoves() {
  state.th = 'other';
  s.push('head', 'thread', 'box');
  await caughtUp();
}
// wheel turns the wheel over the thread's messages.
async function wheel(dy = 120) {
  const at = await js("(() => { const r = document.getElementById('stream').getBoundingClientRect(); return [r.left + r.width / 2, r.top + 100]; })()");
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: at[0], y: at[1], deltaX: 0, deltaY: dy });
}

// ---------- What is no act of the reader's ----------

// A script's click is no act: it sends nothing and chooses nothing.
await reset();
const c0 = await chosenKey();
const n0 = s.posts.length;
await js("document.querySelector('#list .lrow[data-id=\"C2\"]').click()");
await sleep(200);
check('a script\'s click on a conversation sends nothing and does not move where the reader chose', s.posts.length === n0 && (await chosenKey()) === c0, { posts: s.posts.slice(n0), chosen: await chosenKey() });

// The race: slk's change lands right after a key, before its keyup; the
// keyup, the wheel and the page's own timers after it say nothing, and
// his next key acts in the thread slk shows.
for (const after of ['keyup', 'wheel', 'nothing']) {
  await reset();
  await sel(`m-${P}`);
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...BLANK });
  await slkMoves();
  if (after === 'keyup') await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
  if (after === 'wheel') await wheel();
  await sleep(150);
  if (after !== 'keyup') await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
  const got = { said: await said(), root: await js("document.querySelector('#thread article.msg')?.id || ''") };
  got.key = await nextKey();
  got.saidAfter = await said();
  check(`slk's change right after a key, then ${after === 'nothing' ? 'nothing' : `a ${after}`}: the page says nothing, and his next key acts in the thread slk shows`,
    !got.said.length && !got.saidAfter.length && got.root === `m-${OTHER}` && got.key.acted, got);
}
// A modifier alone is no act (page.js, the gate): after slk moved on its
// own, each modifier alone leaves where he chose as it was and says
// nothing; his next key acts.
for (const [name, key, code, vk] of [['Cmd', 'Meta', 'MetaLeft', 91], ['Shift', 'Shift', 'ShiftLeft', 16], ['Ctrl', 'Control', 'ControlLeft', 17], ['Alt', 'Alt', 'AltLeft', 18], ['Caps Lock', 'CapsLock', 'CapsLock', 20]]) {
  await reset();
  await sel(`m-${P}`);
  await page.ended();
  await sleep(50);
  const c = await chosenKey();
  await slkMoves();
  await sleep(100);
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
  await sleep(150);
  const afterMod = { said: await said(), chosen: await chosenKey() };
  const next = await nextKey();
  check(`slk moves by no one's request, then ${name} alone: it is no act (where he chose stays as it was), the page says nothing, and his next key acts`, !afterMod.said.length && afterMod.chosen === c && next.acted && !(await said()).length, { afterMod, chosenWas: c, next });
}
// A keyup comes after things its key did not do: a script that takes the
// selected message away while the key is down (no apply, no mover, so
// the key's act is still open) is no act of his; the page says nothing,
// and his next key acts.
await reset();
await sel(`m-${P}`);
await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...BLANK });
await page.ended(); // the key's end is judged before the script runs, as slk's data would flush it
await js(`(() => { const el = document.getElementById('m-${P}'); window.taken = [el, el.parentNode, el.nextSibling]; el.remove(); })()`);
await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
{
  const key = await nextKey();
  check('a script takes the selected message away while a key is down, then its keyup: the page says nothing, and his next key acts', key.acted && !(await said()).length, { key, said: await said() });
}
await js('(([el, parent, next]) => parent.insertBefore(el, next))(window.taken)');

// A key after slk's move is the reader's doing: what slk answers late to
// a request he made before it does not act. He presses a card's button,
// slk shows another thread, he presses a key, and then the app's form for
// his press comes: it waits for Ctrl+O.
await reset();
const presses0 = s.posts.filter((p) => p.type === 'press').length;
await page.click('#c-7\\.0 button.press:not([data-confirm-title])', { scroll: true });
await until(() => s.posts.filter((p) => p.type === 'press').length > presses0, 1500);
await caughtUp();
await slkMoves();
await page.key('j');
openForm();
await caughtUp();
await sleep(300);
check('a key after slk\'s move is his: the form slk opens for his press before it waits for Ctrl+O', !(await isOpen('form')), { form: await isOpen('form') });
state.form = '';
s.push('form');
await caughtUp();

// ---------- A form's step ----------
// A field of an app's form is its place in the step as the reader reads
// it (slk.reading): the same step drawn again is the same place, and a
// step whose words changed anywhere is another (Submit acts on all of
// it). The page says nothing of either: the field keeps the cursor and
// what he typed, what he types next goes into it, and his click on
// Submit, once the still time lets it act, sends the step as it reads
// now. The step slk shows in answer to his own Submit is his.
{
  const appForm = fs.readFileSync(fixture('apps', 'form.html'), 'utf8');
  const box = () => js("document.getElementById('ff-0')?.value ?? null");
  const submits = () => s.posts.filter((p) => p.type === 'form-submit').length;
  await reset();
  await openFormAsked();
  await page.click('#ff-0');
  await page.type('Kio');
  state.form = appForm.replace('data-gen="7"', 'data-gen="8"');
  s.push('form');
  await caughtUp();
  await page.type('sk');
  // slk's place counter moves each time the app updates the form (pagePlace,
  // internal/ui), and this redraw is no one's.
  check('a form drawn again by no one with only its gen new: the page says nothing, nothing typed is lost, and what he types next goes on in the field', !(await said()).length && (await box()) === 'Kiosk' && (await js("document.activeElement?.id")) === 'ff-0', { said: await said(), value: await box(), cursor: await js("document.activeElement?.id || ''") });

  const sub0 = submits();
  state.form = appForm.replace('data-gen="7"', 'data-gen="9"').replace('We answer within a day.', 'We answer within a month.');
  s.push('form');
  await caughtUp();
  await page.type(' 4');
  await page.key('Enter');
  await sleep(200);
  check('a form drawn again with the same field and title and another sentence: the page says nothing, what he types goes into the field, and Enter in the field sends nothing',
    !(await said()).length && submits() === sub0 && (await box()) === 'Kiosk 4', { said: await said(), submits: submits() - sub0, value: await box() });

  const nextStep = appForm.replace('data-gen="7"', 'data-gen="10"').replace('<label class="ff-label" for="ff-0">Short title</label>', '<label class="ff-label" for="ff-0">Kiosk number</label>');
  state.answer = (b) => b.type === 'form-submit' && (state.form = nextStep, state.outcomes.push([b.id, 'done']), s.push('form', 'outcomes'), true);
  await page.click('.form-shade .form-submit');
  await until(() => submits() > sub0, 1500);
  await caughtUp();
  await sleep(150);
  state.answer = null;
  check('his click on Submit after the app changed the step sends the step as it reads now, once; the step slk shows in answer is his, and the page says nothing', submits() === sub0 + 1 && !(await said()).length && (await js("document.querySelector('label[for=\"ff-0\"]')?.textContent")) === 'Kiosk number', { submits: submits() - sub0, said: await said(), line: await line() });
  state.form = '';
  s.push('form');
  await caughtUp();
}

// ---------- His own request ----------

// A request that moves the keys: keys pressed before slk answers do
// nothing and the line says "Opening…"; Esc stops waiting.
await reset();
state.answer = (b) => b.type === 'open-conversation' && (state.outcomes.push([b.id, 'pending']), s.push('outcomes'), true);
await page.click('#list .lrow[data-id="C2"]');
await sleep(150);
const w0 = (await sent()).length;
await page.key('j');
await sleep(250);
const waiting = { line: await line(), waits: await js('slk.chosen()?.waiting || ""'), sent: (await sent()).slice(w0) };
check('his own switch: a key before slk answers does nothing, and the line says "Opening…" with Esc', JSON.stringify(waiting.line) === JSON.stringify(['Opening…', 'Esc Stop waiting']) && !!waiting.waits && !waiting.sent.length, waiting);
await page.key('Escape');
check('... Esc stops waiting: the keys act where they are, nothing held', !(await js('slk.chosen()?.waiting || ""')) && !(await held()) && (await chosenKey()) === (await placeKey()), { chosen: await js('slk.chosen()'), held: await held() });
state.answer = null;

// His own switch, then typing: what he presses before slk answers does
// nothing, and once slk shows the conversation the keys act there,
// nothing held.
await reset();
let switchId = '';
state.answer = (b) => b.type === 'open-conversation' && (switchId = b.id, state.outcomes.push([b.id, 'pending']), s.push('outcomes'), true);
await page.click('#list .lrow[data-id="C2"]');
await until(() => js('!!slk.chosen()?.waiting'), 1500);
await caughtUp();
const stopAtClick = await js('slk.list.stop()');
await page.key('j');
const stopWhileWaiting = await js('slk.list.stop()');
state.answer = null;
state.conv = 'C2';
state.outcomes = state.outcomes.map(([id, st, ...r]) => (id === switchId ? [id, 'done'] : [id, st, ...r]));
s.push('channel', 'channel-box', 'outcomes');
await caughtUp();
await until(() => js('!slk.chosen()?.waiting'), 1500);
await page.key('j');
const landed = { held: await held(), waits: await js('slk.chosen()?.waiting || ""'), before: stopWhileWaiting, after: await js('slk.list.stop()'), chosen: await chosenKey(), now: await placeKey() };
check('his own switch, then keys: the one before slk answers does nothing, and once slk shows the conversation the next acts there, nothing held',
  stopWhileWaiting === stopAtClick && !landed.held && !landed.waits && landed.after !== landed.before && landed.chosen === landed.now, { stopAtClick, ...landed });
state.conv = 'C1';

// slk refusing such a request in its own commit, slk's place as it was,
// moved nothing: nothing holds, the keys act where he was, and slk's
// reason shows under the list. In a commit that moved slk's place, the
// same: nothing holds, and slk's reason shows under the list.
await reset();
state.refuse = (t) => t === 'open-conversation';
await page.click('#list .lrow[data-id="C2"]');
await until(() => js('!slk.chosen()?.waiting'), 1500);
await caughtUp();
await sleep(200);
check('his own switch that slk refuses, slk\'s place as it was: nothing holds, the keys act where he was, and slk\'s reason shows under the list',
  !(await held()) && (await chosenKey()) === (await placeKey()) && (await js(`[...document.querySelectorAll('.ls-note')].map((n) => n.textContent).join('')`)) === 'The check refused it.', { held: await held(), line: await line(), note: await js(`[...document.querySelectorAll('.ls-note')].map((n) => n.textContent)`) });
await reset();
// The refusal's commit moves slk's place: the request named the counter
// slk had, so its stale check (refusesStale) passes it, and the target
// check refuses it.
s.refusesStale = false;
s.place += 1;
await page.click('#list .lrow[data-id="C2"]');
await until(() => js('!slk.chosen()?.waiting'), 1500);
await caughtUp();
await sleep(200);
s.refusesStale = true;
{
  const note = await js(`[...document.querySelectorAll('.ls-note')].map((n) => n.textContent).join('')`);
  const key = await nextKey();
  check('his own switch that slk refuses in a commit that moved slk\'s place: the page says nothing of slk moving, slk\'s reason shows under the list, and his next key acts', !(await said()).length && note === 'The check refused it.' && key.acted, { said: await said(), note, key });
}
state.refuse = null;

// slk letting go of its outcome (it keeps only its last ones) before it
// said how the request ended, slk's place as it was: it moved nothing (a
// move moves slk's counter), so nothing holds, and its sender says so
// under the list, once (page.js, settleLost; the key line's toast is for
// a request no sender follows).
await reset();
let lost = '';
state.answer = (b) => b.type === 'open-conversation' && (lost = b.id, state.outcomes.push([b.id, 'pending']), s.push('outcomes'), true);
await page.click('#list .lrow[data-id="C2"]');
await until(() => js('!!slk.chosen()?.waiting'), 1500);
await caughtUp(); // the page has heard the request is pending
state.answer = null;
state.outcomes = state.outcomes.filter(([id]) => id !== lost);
s.push('outcomes');
await until(() => js('!slk.chosen()?.waiting'), 1500);
await sleep(200);
{
  const said = { held: await held(), note: await js(`[...document.querySelectorAll('.ls-note')].map((n) => n.textContent).join('')`), toast: await js("document.querySelector('#keyline .toast:not([hidden])')?.title || ''") };
  check('his own switch whose outcome slk lets go of before it ended, slk\'s place as it was: nothing holds, the keys act where he was, and the list says once that slk did not say how it ended', !said.held && (await chosenKey()) === (await placeKey()) && said.note === 'slk did not say how this ended. It may have gone through: check before you do it again.' && !said.toast, said);
}

// ---------- Plain flows hold nothing ----------

// Typing in the box while messages arrive in its thread.
await reset();
const h0 = await js('slk.holds()');
await page.click('#box');
for (const ch of 'on it') {
  await page.type(ch);
  state.live = `typing ${ch}`;
  s.push('live');
  await sleep(30);
}
await caughtUp();
await page.type('!');
check('typing in the box while slk changes other parts holds nothing, and every letter lands', (await js('slk.holds()')) === h0 && (await js("document.getElementById('box').value")) === 'on it!', { holds: await js('slk.holds()'), value: await js("document.getElementById('box').value") });

// His own switch by Enter in the channel list, then keys at once: the
// one before slk answers does nothing, and once slk shows the
// conversation the next acts there, nothing held.
await reset();
let enterId = '';
state.answer = (b) => b.type === 'open-conversation' && ((enterId = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes'), true);
await page.asReader('slk.list.enter()');
for (let i = 0; i < 8 && (await js('slk.list.stop()')) !== 'r:C2'; i++) await page.key('j');
const enterFrom = await js('slk.list.stop()');
await page.key('Enter');
await until(() => js('!!slk.chosen()?.waiting'), 1500);
await page.key('j');
const enterWaiting = await js('slk.list.stop()');
state.answer = null;
state.conv = 'C2';
state.outcomes = state.outcomes.map(([id, st, ...r]) => (id === enterId ? [id, 'done'] : [id, st, ...r]));
s.push('channel', 'channel-box', 'outcomes');
await caughtUp();
await until(() => js('!slk.chosen()?.waiting'), 1500);
await page.key('j');
const enterLanded = { from: enterFrom, waiting: enterWaiting, after: await js('slk.list.stop()'), held: await held(), chosen: await chosenKey(), now: await placeKey() };
check('his own switch by Enter in the list, then keys: the one before slk answers does nothing, and once slk shows the conversation the next acts, nothing held',
  enterFrom === 'r:C2' && enterWaiting === 'r:C2' && enterLanded.after !== 'r:C2' && !enterLanded.held && enterLanded.chosen === enterLanded.now, enterLanded);
state.conv = 'C1';

// Tab through an app's form, typing in each field it reaches.
{
  await reset();
  await openFormAsked();
  await page.click('#ff-0');
  const h1 = await js('slk.holds()');
  const went = [];
  for (let i = 0; i < 4; i++) {
    await page.type('x');
    await page.key('Tab');
    went.push(await focusName());
  }
  check('Tab through an app\'s form, typing in each field: nothing holds, and the cursor stays in the form', (await js('slk.holds()')) === h1 && !(await held()) && (await js("document.querySelector('.form-shade').contains(document.activeElement)")), { went, held: await held() });
  state.form = '';
  s.push('form');
  await caughtUp();
}

// A wheel turn and then a click on a message.
await reset();
await wheel(-200);
await sleep(200);
await page.click(`[id="m-${P}"] .body`, { scroll: true });
await sleep(100);
await page.key('j');
check('a wheel turn, then a click on a message, then a key: nothing is held', (await js('slk.holds()')) === h0 || !(await held()), { held: await held() });

// A double click selects a word.
await reset();
const at = await js(`(() => { const p = document.getElementById('m-${P}').querySelector('.body p'); p.scrollIntoView({ block: 'center' }); const r = document.createRange(); r.setStart(p.firstChild, 0); r.setEnd(p.firstChild, 3); const b = r.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at[0], y: at[1] });
// As a reader looks before he clicks: the message was drawn just now.
await page.untilClickActs(at);
for (const n of [1, 2]) {
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: at[0], y: at[1], button: 'left', clickCount: n });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: at[0], y: at[1], button: 'left', clickCount: n });
}
await sleep(100);
await page.key('j');
check('a double click selects a word, and the next key is not held', !(await held()) && (await js('getSelection().toString().trim().length')) > 0, { held: await held(), sel: await js('getSelection().toString()') });

// Opening and closing a layer fast.
await reset();
await sel(`m-${P}`);
for (let i = 0; i < 3; i++) {
  await page.key('?');
  await page.key('Escape');
}
await page.key('j');
check('opening and closing All keys three times fast, then a key: nothing is held', !(await held()), { held: await held(), line: await line() });

// The completion list the box opens on ':' is the reader's own.
await reset();
await page.click('#box');
await page.type(':');
await page.key('s');
await page.key('m');
await sleep(300);
await page.key('i');
check('typing ":sm" opens the emoji list over the box, and typing on holds nothing', !(await held()) && (await js("document.getElementById('box').value")).startsWith(':smi'), { held: await held(), value: await js("document.getElementById('box').value") });

// ---------- A refusal slk answers with a question ----------
// A click or Enter on a channel mention asks slk to open the channel;
// slk refusing it because he is not in it is answered by the join
// question (channelmention.js). That question, asked on the request's own
// token in the apply of slk's answer, is where his act led: nothing
// holds. Any other refusal of a request that moves the keys holds with
// slk's reason, and so does one a question asked on no token of his
// comes with.
const joinAsk = 'You are not in that channel. slk joins it only after you confirm.';
// refuseOpen has slk answer the next open of a mention 150 ms later,
// refused with reason; it resolves once slk has answered.
// before runs as slk is about to refuse it, once the page has the pending.
function refuseOpen(reason, before, commit = {}) {
  return new Promise((answered) => {
    state.answer = (b) => {
      if (b.type !== 'open-mentioned-channel' || b.join) return false;
      const o = [b.id, 'pending'];
      state.outcomes.push(o);
      s.push('outcomes');
      setTimeout(async () => {
        await caughtUp();
        await before?.();
        o[1] = 'refused';
        o[2] = reason;
        s.push('outcomes', commit);
        state.answer = null;
        answered();
      }, 150);
      return true;
    };
  });
}
const onMention = () => page.asReader(`(() => { const b = document.querySelector('#channel button.mention[data-channel="C7"]'); b.scrollIntoView({ block: 'center' }); b.focus(); })()`);
const joinOpen = () => js("!!slk.layers.find((l) => l.name === 'join')?.open()");
const joins = () => s.posts.filter((p) => p.type === 'open-mentioned-channel' && p.join).length;

await reset();
await onMention();
// slk answers once his second Enter is in and the line read: on a busy
// machine the 50 ms can stretch past slk's 150, and his Enter then
// presses the question's Cancel, as it should.
let secondIn;
const second = new Promise((r) => { secondIn = r; });
let answered = refuseOpen(joinAsk, () => second);
const joins0 = joins();
await page.key('Enter');
await sleep(50);
await page.key('Enter');
const meanwhile = await line();
secondIn();
await answered;
await caughtUp();
await sleep(100);
check('Enter on a channel mention, a second Enter 50 ms later, then slk refuses it as he is not in the channel: the join question is open and unanswered, and nothing holds',
  (await joinOpen()) && joins() === joins0 && !(await held()) && meanwhile[0] === 'Opening…' && (await chosenKey()) === (await placeKey()),
  { open: await joinOpen(), joins: joins() - joins0, held: await held(), meanwhile, line: await line() });
await page.key('Escape');

// A refusal answered with no question, in its own commit with slk's
// place as it was: nothing moved, so nothing holds, and slk's reason
// shows under the message. One whose commit moved slk's place does the
// same.
const noteSays = (t) => js(`[...document.querySelectorAll('.note')].some((n) => n.textContent.includes(${JSON.stringify(t)}))`);
await reset();
await onMention();
answered = refuseOpen('Slack could not open it (channel_not_found).');
await page.key('Enter');
await answered;
await caughtUp();
await sleep(300);
check('a refusal of a request that moves the keys, answered with no question, slk\'s place as it was: nothing holds, and slk\'s reason shows under the message',
  !(await held()) && (await noteSays('Slack could not open it (channel_not_found).')) && (await chosenKey()) === (await placeKey()), { held: await held(), line: await line() });
await reset();
await onMention();
answered = refuseOpen('Slack could not open it (channel_not_found).', null, { place: s.place + 1 });
await page.key('Enter');
await answered;
await caughtUp();
await sleep(300);
check('a refusal of a request that moves the keys, answered with no question, in a commit that moved slk\'s place: the page says nothing of slk moving, and slk\'s reason shows under the message',
  !(await said()).length && (await noteSays('Slack could not open it (channel_not_found).')) && !(await js('slk.chosen()?.waiting || ""')), { said: await said(), line: await line() });

// A question asked in the same apply on no token of his (the check opens
// one as slk applies the refusal, while the keys wait for the request) is
// not his act's answer: it opens, the page says nothing, and his Esc
// closes it.
await reset();
await js(`(() => {
  const stray = slk.ask.kind('stray');
  const settleAll = slk.settleAll;
  slk.settleAll = function () {
    settleAll.call(this);
    if (!window.strayOnce || !slk.chosen()?.waiting) return;
    window.strayOnce = false;
    const el = document.createElement('div');
    el.innerHTML = '<button type="button">Stray</button>';
    stray({ el, focus: el.firstChild, put: (q) => { document.getElementById('channel').append(q); return document.getElementById('channel'); }, answers: [], dismiss: { label: 'Cancel', button: el.firstChild } });
  };
})()`);
await onMention();
answered = refuseOpen('Slack could not open it (channel_not_found).', () => js('window.strayOnce = true'));
await page.key('Enter');
await answered;
await caughtUp();
await sleep(300);
{
  const stray = () => js("!!slk.layers.find((l) => l.name === 'stray')?.open()");
  const got = { open: await stray(), said: await said() };
  await page.key('Escape');
  await sleep(200);
  got.afterEsc = await stray();
  check('a question opened in the refusal\'s apply on no token of the request is open, the page says nothing of slk moving, and his Esc closes it',
    got.open && !got.said.length && !got.afterEsc, { ...got, line: await line() });
}

// ---------- How the lines look ----------
// "Opening…" and the lost outcome's words, at each width, as each look
// draws them.
for (const w of [1440, 1100, 760]) {
  await reset({ w });
  state.answer = (b) => b.type === 'open-conversation' && (state.outcomes.push([b.id, 'pending']), s.push('outcomes'), true);
  // His own open of another conversation (the list may be folded away at
  // 760: his key's click on its row).
  await page.asReader(`document.querySelector('#list .lrow[data-id="C2"]').click()`);
  await sleep(150);
  await page.key('j');
  await sleep(300); // "Opening…" shows once the wait has run 150 ms (page.css)
  await page.shot(`opening-line-${w}.png`);
  await page.key('Escape');
  state.answer = null;
  // slk letting go of the outcome of his own switch.
  await reset({ w });
  let gone = '';
  state.answer = (b) => b.type === 'open-conversation' && ((gone = b.id), state.outcomes.push([b.id, 'pending']), s.push('outcomes'), true);
  await page.asReader(`document.querySelector('#list .lrow[data-id="C2"]').click()`);
  await until(() => js('!!slk.chosen()?.waiting'), 1500);
  await caughtUp();
  state.answer = null;
  state.outcomes = state.outcomes.filter(([id]) => id !== gone);
  s.push('outcomes');
  await until(() => js('!slk.chosen()?.waiting'), 1500);
  await sleep(300);
  await page.shot(`lost-outcome-line-${w}.png`);
}
await reset();

// What choice hands out is frozen through, and a write through it
// changes nothing.
await reset();
await sel(`m-${P}`);
{
  const out = await js(`(() => {
    const c = choice.chosen();
    const frozen = [c, c.place, c.gen, c.sent, c.place.letters, slk.chosen(), slk.placeChosen()].every((o) => Object.isFrozen(o));
    const n = c.gen.n;
    try { slk.placeChosen().n = -1; } catch {}
    try { Object.assign(choice.chosen(), { gen: null }); } catch {}
    return { frozen, same: choice.chosen().gen?.n === n };
  })()`);
  check('choice.chosen(), its place, counter and requests, slk.chosen() and slk.placeChosen() are frozen, and a write through them changes nothing', out.frozen && out.same, out);
}

// (slk.post refusing the script's click says so on the console.)
const errors = page.scriptErrors().filter((l) => !l.includes('slk.post refused "open-conversation"'));
check('no script errors but the refused script click', !errors.length && page.scriptErrors().length === 1, page.scriptErrors());
done();

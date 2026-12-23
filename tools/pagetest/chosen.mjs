// Where the reader chose (page.js, "The keys go where the reader chose"):
// the hold, the wait for slk's answer to his own request, and the act
// each of his inputs belongs to, driven as he drives them (real keys,
// presses and the wheel over the DevTools protocol). A script's event is
// no act of his. Invented content.
import { check, page, reset, caughtUp, line } from './holdwalk/table.mjs';
import fs from 'node:fs';
import { state, s, js, recordSent, until, sel, P, isOpen, openForm, openFormAsked } from './layers/setup.mjs';
import { done, sleep, fixture, BLANK } from './lib.mjs';

const held = () => js('slk.holding()');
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

// ---------- The hold ----------

// The hold's cells are timed by their own clocks, never by the page's
// stamp (slk.heldPainted): the key line's Go on paint as Chrome reports
// it (element timing's presentationTime; the banner paints in the same
// frame), and his keydowns, pointerdowns and pointerups, on the events'
// clock. A try whose input the test could not place in its window
// missed its moment; the cell tries again, up to 3 times. His inputs
// are heard before the page's own listeners (a held input goes no
// further than the page's), so they are set before page.js loads: the
// page loads again with them.
await page.cdp('Page.addScriptToEvaluateOnNewDocument', {
  source: `(() => {
    const ch = window.__ch = { n: 0, shown: {}, downs: [], ups: [], keys: [] };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.identifier.startsWith('held-go-')) ch.shown[e.identifier] = e.presentationTime || e.renderTime; }).observe({ type: 'element', buffered: true });
    new MutationObserver(() => { const g = document.querySelector('#keyline .held-go:not([elementtiming])'); if (g) g.setAttribute('elementtiming', 'held-go-' + ++ch.n); }).observe(document, { childList: true, subtree: true });
    addEventListener('pointerdown', (e) => e.isTrusted && ch.downs.push(e.timeStamp), true);
    addEventListener('pointerup', (e) => e.isTrusted && ch.ups.push(e.timeStamp), true);
    addEventListener('keydown', (e) => e.isTrusted && ch.keys.push(e.timeStamp), true);
  })()`,
});
await page.cdp('Page.reload', {});
await sleep(300);
await until(() => js('typeof slk !== "undefined" && !!slk.chosen()').catch(() => false), 5000);
await recordSent();
await sleep(150);
// goShown is when the Go on now in the key line painted, or null.
const goShown = async () => {
  const name = "document.querySelector('#keyline .held-go')?.getAttribute('elementtiming')";
  return (await until(() => js(`window.__ch.shown[${name}] != null`), 3000)) ? js(`window.__ch.shown[${name}]`) : null;
};
// atPageTime waits until the page's clock reads at.
const atPageTime = async (at) => {
  for (;;) {
    const left = at - (await js('performance.now()'));
    if (left <= 0) return;
    if (left > 25) await sleep(left - 20);
  }
};
// The over-hold the hold's cells accept: a correct press acts by the
// paint + 400 + OVER ms. The hold's stamp is read a frame sooner than a
// move's (whenShown from the task that draws the banner, not from a
// frame's callback): its over-hold was at most 268 ms in 20 holds (the
// cell below measures it), a move's at most 463 ms (still-clock.mjs).
// OVER stays under 475 ms, which the held-down press cell needs (its
// second press within 500 ms of the first, the first under 400 ms after
// the paint).
const OVER = 450;
const ACT_BACKSTOP = 100; // page.js, actBackstop
const holdAgain = async () => {
  await reset();
  await sel(`m-${P}`);
  await slkMoves();
  await until(held, 3000);
};
// A reflex Esc, sooner than 400 ms after the line painted, is no answer.
// It comes once the line has painted, so it is the grace that refuses
// it, straight over the protocol (the lib's key waits for the page to
// settle first).
{
  let got = null;
  const missed = [];
  for (let tries = 0; tries < 3 && !got; tries++) {
    await holdAgain();
    const shown = await goShown();
    const k = await js('window.__ch.keys.length');
    await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(50);
    const down = await js(`window.__ch.keys[${k}] ?? null`);
    const r = { afterPaint: shown == null || down == null ? null : Math.round(down - shown), held: await held() };
    if (r.afterPaint !== null && r.afterPaint >= 0 && r.afterPaint < 400) got = r;
    else missed.push(r);
  }
  console.log('INFO the early Esc, ms after the paint', JSON.stringify({ got, missed }));
  check('an Esc sooner than 400 ms after the hold showed (and after it painted) does not end it', !!got && got.held, got || `the test missed its moment in ${missed.length} of ${missed.length} tries: ${JSON.stringify(missed)}`);
}
const inert = await js(`(() => {
  const frame = document.getElementById('frame');
  const live = [...document.body.children, ...frame.children].filter((el) => el !== frame && !el.inert).map((el) => el.id || el.className);
  return { live, focus: document.activeElement.id };
})()`);
check('slk showing another thread holds the keys at once: everything but the banner and the key line is inert, and the cursor is on the banner',
  (await held()) && JSON.stringify(inert.live) === JSON.stringify(['keyline', 'held']) && inert.focus === 'held', inert);
{
  const b = await page.banner();
  check('the banner says slk moved on its own and his keys are now in a different thread, and the key line says Esc Go on only', b?.cause === 'moved' && b.head === 'different' && b.part === 'thread' && JSON.stringify(await line()) === JSON.stringify(['Esc Go on']), { banner: b, line: await line() });
}
const sent0 = (await sent()).length;
await page.key('x');
await page.type('abc');
await page.key('Enter');
await page.key('j');
check('while held, keys and typing do nothing and send nothing', (await held()) && (await sent()).length === sent0 && !(await js("document.getElementById('box').value")), { sent: await sent(), held: await held() });
await page.click('[id="c-5.0"] .body');
check('a press on the page while held does nothing', (await held()) && (await sent()).length === sent0, await sent());
await page.endHold();
check('an Esc 400 ms after the hold showed ends it, and the keys act where they are now', !(await held()) && (await chosenKey()) === (await placeKey()), { chosen: await chosenKey(), now: await placeKey() });

// Go on, pressed with the pointer, ends the hold too, but not before the
// line has shown 400 ms. The early press comes once the line has painted,
// so it is the grace that refuses it, and goes straight to the protocol:
// the lib's click waits for the page to settle first, which under load
// can pass 400 ms. The press that must act comes at the paint + 400 +
// OVER, and no sooner than the early press's act closed (its backstop
// after its release, and 50 ms more): a press inside it is the early
// press's next click (the cell after this one).
const goAt = () => js("(() => { const r = document.querySelector('#keyline .held-go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()");
const clickRaw = async (p, why) => {
  page.refusedPress(why);
  await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
};
{
  let got = null;
  const missed = [];
  for (let tries = 0; tries < 3 && !got; tries++) {
    await holdAgain();
    const shown = await goShown();
    const go = await goAt();
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: go.x, y: go.y });
    const n = await js('window.__ch.downs.length');
    await clickRaw(go, 'chosen: a press on Go on sooner than 400 ms after it painted');
    await sleep(50);
    const [down, up] = await js(`[window.__ch.downs[${n}] ?? null, window.__ch.ups[${n}] ?? null]`);
    const r = { afterPaint: shown == null || down == null ? null : Math.round(down - shown), heldAfterEarly: await held() };
    if (r.afterPaint === null || up == null || r.afterPaint < 0 || r.afterPaint >= 400) {
      missed.push(r);
      continue;
    }
    const at = Math.max(shown + 400 + OVER, up + ACT_BACKSTOP + 50);
    await atPageTime(at);
    await clickRaw(go, 'chosen: a press on Go on past the over-hold and the early press\'s act');
    await sleep(100);
    const second = await js(`window.__ch.downs[${n + 1}] ?? null`);
    Object.assign(r, { secondAfterPaint: second == null ? null : Math.round(second - shown), secondAfterRelease: second == null ? null : Math.round(second - up), heldAfterSecond: await held() });
    if (second == null || second < at || second > at + 60) missed.push(r);
    else got = r;
  }
  console.log('INFO the presses on Go on, ms after the paint and the release', JSON.stringify({ got, missed }));
  check(`a press on Go on 400 + ${OVER} ms after the hold painted ends it; a sooner one does not`, !!got && got.heldAfterEarly && !got.heldAfterSecond, got || `the test missed its moment in ${missed.length} of ${missed.length} tries: ${JSON.stringify(missed)}`);
}
// A press on Go on begun inside the grace is the one press that began
// too early (page.js, heldInput): his next click at its place while its
// act is open, up to its backstop after the release, is that press's,
// and ends nothing even 400 + OVER ms after the paint; a press after the
// act closed is a new one and ends the hold. The early press is held
// down until just before the second (a press's act stays open while his
// button is down), so the second comes past the paint + 400 + OVER and
// inside both the multi-click time from the first (500 ms) and the
// backstop after its release (100 ms): 60 ms after it.
{
  let got = null;
  const missed = [];
  for (let tries = 0; tries < 3 && !got; tries++) {
    await holdAgain();
    const shown = await goShown();
    const go = await goAt();
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: go.x, y: go.y });
    const n = await js('window.__ch.downs.length');
    const sent0 = (await sent()).length;
    const r = {};
    if (shown != null) {
      await atPageTime(shown + 385);
      page.refusedPress('chosen: a press on Go on begun inside the grace, held down');
      await page.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: go.x, y: go.y, button: 'left', clickCount: 1 });
      await sleep(10);
      const d1 = await js(`window.__ch.downs[${n}] ?? null`);
      if (d1 != null) {
        await atPageTime(d1 + 420);
        await page.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: go.x, y: go.y, button: 'left', clickCount: 1 });
        await sleep(10);
        const u1 = await js(`window.__ch.ups[${n}] ?? null`);
        await atPageTime(u1 + 60);
        await clickRaw(go, 'chosen: his next click on Go on inside the early press\'s backstop');
        await sleep(100);
        const d2 = await js(`window.__ch.downs[${n + 1}] ?? null`);
        Object.assign(r, { firstAfterPaint: Math.round(d1 - shown), secondAfterPaint: Math.round(d2 - shown), secondAfterFirst: Math.round(d2 - d1), secondAfterRelease: Math.round(d2 - u1), heldAfterSecond: await held(), sentAfterSecond: (await sent()).slice(sent0) });
        const placed = d1 - shown >= 0 && d1 - shown < 400 && d2 - shown >= 400 + OVER && d2 - d1 < 500 - 10 && d2 - u1 >= 40 && d2 - u1 <= 90;
        if (placed) {
          // A third press, a new act: past the second's backstop.
          const u2 = await js(`window.__ch.ups[${n + 1}] ?? null`);
          await atPageTime(u2 + ACT_BACKSTOP + 50);
          await clickRaw(go, 'chosen: a new press on Go on after the early press\'s act closed');
          await sleep(100);
          r.heldAfterThird = await held();
          got = r;
        }
      }
    }
    if (!got) missed.push({ shown, ...r });
  }
  console.log('INFO the held-down press and his next clicks on Go on, ms', JSON.stringify({ got, missed }));
  check(`a press on Go on begun inside the grace, then his next click at its place inside its backstop ${400 + OVER} ms or more after the hold painted: the hold stands and nothing is sent; a third press, a new act, ends it`, !!got && got.heldAfterSecond && !got.sentAfterSecond.length && !got.heldAfterThird, got || `the test missed its moment in ${missed.length} of ${missed.length} tries: ${JSON.stringify(missed)}`);
}
// The hold's over-hold, which OVER bounds: a press on Go on acts from
// the page's heldPainted + 400 ms, so heldPainted less the Go on's paint
// is how much later than 400 ms after the paint it acts. Over 20 holds:
// never before the paint, and never past OVER.
{
  const over = [];
  for (let i = 0; i < 20; i++) {
    await holdAgain();
    const shown = await goShown();
    await until(() => js('slk.heldPainted() > 0'), 2000);
    const stamp = await js('slk.heldPainted()');
    if (shown != null && stamp > 0) over.push(Math.round((stamp - shown) * 10) / 10);
  }
  over.sort((a, b) => a - b);
  console.log(`INFO the hold's over-hold (heldPainted less the Go on's paint), ms: ${over.join(' ')}`);
  check(`the hold's stamp is never before the Go on's paint, and a press on Go on acts by the paint + 400 + ${OVER} ms (${over.length} of 20 holds timed)`, over.length >= 16 && over[0] >= 0 && over[over.length - 1] <= OVER, over);
}

// The cursor goes back where it was when the hold began.
await reset();
await page.click('#box');
await page.type('half a reply');
await slkMoves();
await until(held, 3000);
check('a hold that begins in the box takes the cursor off it', (await focusName()) === 'held', await focusName());
await page.type(' more');
check('... so typing while held goes nowhere', !(await js("document.getElementById('box').value")).includes('more'), await js("document.getElementById('box').value"));
await page.endHold();
check('... and Esc gives the cursor back to the box', (await focusName()) === 'box', await focusName());

// ---------- What is no act of the reader's ----------

// A script's click is no act: it sends nothing and chooses nothing.
await reset();
const c0 = await chosenKey();
const n0 = s.posts.length;
await js("document.querySelector('#list .lrow[data-id=\"C2\"]').click()");
await sleep(200);
check('a script\'s click on a conversation sends nothing and does not move where the reader chose', s.posts.length === n0 && (await chosenKey()) === c0, { posts: s.posts.slice(n0), chosen: await chosenKey() });

// The race: slk's change lands right after a key, before its keyup; the
// keyup, the wheel and the page's own timers after it write nothing, and
// the next key is held.
for (const after of ['keyup', 'wheel', 'nothing']) {
  await reset();
  await sel(`m-${P}`);
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...BLANK });
  await slkMoves();
  if (after === 'keyup') await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
  if (after === 'wheel') await wheel();
  await sleep(150);
  check(`slk's change right after a key, then ${after === 'nothing' ? 'nothing' : `a ${after}`}: where the reader chose stays where he was, and the keys are held`,
    (await held()) && (await chosenKey()) !== (await placeKey()), { held: await held(), chosen: await chosenKey(), now: await placeKey() });
  if (after !== 'keyup') await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
}
// A modifier alone is no act (page.js, the gate): after slk moved on its
// own, each modifier alone starts no hold and ends none, and leaves where
// he chose as it was; his next key holds.
for (const [name, key, code, vk] of [['Cmd', 'Meta', 'MetaLeft', 91], ['Shift', 'Shift', 'ShiftLeft', 16], ['Ctrl', 'Control', 'ControlLeft', 17], ['Alt', 'Alt', 'AltLeft', 18], ['Caps Lock', 'CapsLock', 'CapsLock', 20]]) {
  await reset();
  await sel(`m-${P}`);
  await page.ended();
  await sleep(50);
  const c = await chosenKey();
  await slkMoves();
  await sleep(100);
  const heldBefore = await held();
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
  await sleep(150);
  const afterMod = { held: await held(), chosen: await chosenKey() };
  await page.key('j');
  check(`slk moved on its own, then ${name} alone: no hold starts or ends, where he chose stays, and his next key holds`, afterMod.held === heldBefore && afterMod.chosen === c && (await held()), { heldBefore, afterMod, chosenWas: c, heldAfterJ: await held() });
  await page.endHold();
}
// A keyup comes after things its key did not do: a script that takes the
// selected message away while the key is down (no apply, no mover, so
// the key's act is still open) is no act of his, and the next key holds.
await reset();
await sel(`m-${P}`);
await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...BLANK });
await page.ended(); // the key's end is judged before the script runs, as slk's data would flush it
await js(`(() => { const el = document.getElementById('m-${P}'); window.taken = [el, el.parentNode, el.nextSibling]; el.remove(); })()`);
await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
await page.key('j');
check('a script takes the selected message away while a key is down, then its keyup: the next key holds', await held(), { held: await held(), chosen: await chosenKey(), now: await placeKey() });
await js('(([el, parent, next]) => parent.insertBefore(el, next))(window.taken)');

// A key the hold stops is still the reader's doing: what slk answers
// late to a request he made before it does not act. He presses a card's
// button, slk shows another thread (the keys hold), he presses a key,
// and then the app's form for his press comes: it waits for Ctrl+O.
await reset();
const presses0 = s.posts.filter((p) => p.type === 'press').length;
await page.click('#c-7\\.0 button.press:not([data-confirm-title])', { scroll: true });
await until(() => s.posts.filter((p) => p.type === 'press').length > presses0, 1500);
await caughtUp();
await slkMoves();
await until(held, 3000);
await page.key('x');
openForm();
await caughtUp();
await sleep(300);
check('a key the hold stopped is his: the form slk opens for his press before it waits for Ctrl+O', !(await isOpen('form')), { form: await isOpen('form'), held: await held() });
state.form = '';
s.push('form');
await caughtUp();

// ---------- A form's step ----------
// A field of an app's form is its place in the step as the reader reads
// it (slk.reading): the same step drawn again is the same place, a step
// whose words changed anywhere is another (Submit acts on all of it), and
// the step slk shows in answer to his own Submit is his.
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
  // internal/ui), and this redraw is no one's: the keys hold, and the
  // note says the app changed the form (design version 3).
  check('a form drawn again by no one with only its gen new: slk\'s counter moved, so the keys hold and say the app changed the form; nothing typed is lost', (await held()) && (await page.banner())?.cause === 'form' && (await box()) === 'Kio', { held: await held(), banner: await page.banner(), value: await box() });
  await page.endHold();
  await page.click('#ff-0');
  await js("(() => { const f = document.getElementById('ff-0'); f.setSelectionRange(f.value.length, f.value.length); })()");
  await page.type('sk');

  const sub0 = submits();
  state.form = appForm.replace('data-gen="7"', 'data-gen="9"').replace('We answer within a day.', 'We answer within a month.');
  s.push('form');
  await caughtUp();
  await until(held, 3000);
  await page.type(' 4');
  await page.key('Enter');
  await page.click('.form-shade .form-submit');
  await sleep(200);
  check('a form drawn again with the same field and title and another sentence holds the keys, and neither Enter nor a click on Submit sends it',
    (await held()) && submits() === sub0 && (await box()) === 'Kiosk', { held: await held(), submits: submits() - sub0, value: await box() });
  await page.endHold();

  const nextStep = appForm.replace('data-gen="7"', 'data-gen="10"').replace('<label class="ff-label" for="ff-0">Short title</label>', '<label class="ff-label" for="ff-0">Kiosk number</label>');
  state.answer = (b) => b.type === 'form-submit' && (state.form = nextStep, state.outcomes.push([b.id, 'done']), s.push('form', 'outcomes'), true);
  await page.click('.form-shade .form-submit');
  await until(() => submits() > sub0, 1500);
  await caughtUp();
  await sleep(150);
  state.answer = null;
  check('the step slk shows in answer to his own Submit is his: nothing held', !(await held()) && (await js("document.querySelector('label[for=\"ff-0\"]')?.textContent")) === 'Kiosk number', { held: await held(), line: await line() });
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
// keys hold with slk's reason.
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
await until(held, 1500);
s.refusesStale = true;
{
  const b = await page.banner();
  check('his own switch that slk refuses in a commit that moved slk\'s place holds the keys; the banner says slk\'s reason, and that his keys are where they were', (await held()) && b?.cause === 'refused' && b.text.split('\n')[0].endsWith('The check refused it.') && b.head === 'same', b);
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
// shows under the message. One whose commit moved slk's place holds with
// slk's reason.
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
await until(held, 3000);
check('a refusal of a request that moves the keys, answered with no question, in a commit that moved slk\'s place, holds; the banner says slk\'s reason, and that his keys are where they were',
  (await held()) && (await page.banner())?.cause === 'refused' && (await page.banner()).text.split('\n')[0].endsWith('Slack could not open it (channel_not_found).') && (await page.banner()).head === 'same', await page.banner());
await page.endHold();

// A question asked in the same apply on no token of his (the check opens
// one as slk applies the refusal, while the keys wait for the request) is
// not his act's answer: it holds.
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
await until(held, 3000);
check('a question opened in the refusal\'s apply on no token of the request holds',
  (await held()) && (await js("!!slk.layers.find((l) => l.name === 'stray')?.open()")), { held: await held(), stray: await js("!!slk.layers.find((l) => l.name === 'stray')?.open()"), line: await line() });
await page.endHold();

// ---------- How the two lines look ----------
// The hold's line and "Opening…", at each width, as each look draws them.
for (const w of [1440, 1100, 760]) {
  await reset({ w });
  await sel(`m-${P}`);
  await slkMoves();
  await until(held, 3000);
  await until(() => js('slk.heldPainted() > 0'), 1000);
  await page.shot(`hold-line-${w}.png`);
  await page.endHold();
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
  await until(held, 1500);
  await until(() => js('slk.heldPainted() > 0'), 1000);
  await page.shot(`lost-outcome-line-${w}.png`);
  await page.endHold();
}
await reset();

// (slk.post refusing the script's click says so on the console.)
const errors = page.scriptErrors().filter((l) => !l.includes('slk.post refused "open-conversation"'));
check('no script errors but the refused script click', !errors.length && page.scriptErrors().length === 1, page.scriptErrors());
done();

// A question his keys are in, closed by the window's size while a hold
// stands, is named: the window goes to 760 wide and back, which closes a
// question about a channel message (the page at 760 no longer shows it)
// or about a thread message (it no longer fits on screen). Two orders,
// for each kind of question:
// - slk moves the channel, its hold stands, the width closes the
//   question, he ends the hold: the page holds again with "The page's
//   size changed and closed the question." (page.js, closedInHold), or
//   at the latest at his next key, and once that ends his keys are in the
//   part the banner names;
// - the width closes the question, his key holds saying so, slk moves
//   the channel during that hold, he ends it: his next key holds nothing.
// Nothing is sent either way. In the slk look (holdwalk/table.mjs,
// slkLook): the t3 look at 760 keeps the channel column on screen.
import { check, done, deadlineIn, sleep } from './lib.mjs';
import { reset, caughtUp, reload, slkLook } from './holdwalk/table.mjs';
import { layers, page, js, state, s, isOpen } from './layers/setup.mjs';

deadlineIn(600_000);
state.refuse = () => false;
await slkLook(true);
await reload();
const VIEWS = ['view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
// load-images asks about a thread message, which the page keeps in place
// through a width change (the scroll keeper), so the width never closes it.
const KINDS = ['remove-preview', 'join', 'view-question'];
const SAID = "Keys held · The page's size changed and closed the question.";
const here = () => js(`(() => JSON.stringify({ open: slk.layers.filter((l) => l.open()).map((l) => l.name), held: slk.holding(), text: document.getElementById('held')?.hidden === false ? document.getElementById('held').dataset.part + '|' + (document.getElementById('held').innerText || '') : '', part: document.getElementById('held')?.dataset?.part || '', keys: JSON.parse(slk.keyboardAt())[1].part }))()`).then(JSON.parse);
const moveChannel = async () => {
  state.conv = 'C2';
  s.push('channel-head', 'channel', 'channel-box', ...VIEWS, { by: '' });
  await caughtUp();
  await sleep(250);
};
const widthBack = async () => {
  await page.size(760, 900);
  await sleep(300);
  await caughtUp();
  await page.size(1440, 900);
  await sleep(300);
};
// endOnce ends the hold that stands with one Esc, once its line has shown
// long enough for an Esc to end it.
const endOnce = async () => {
  for (let i = 0; i < 100 && !(await js('slk.heldPainted() > 0 && performance.now() >= slk.heldPainted() + 400')); i++) await sleep(20);
  await page.key('Escape');
  await sleep(150);
};
// named: a hold that says the size closed the question stands now or at
// his next key; once it ends his keys are in the part it named.
const named = async (out) => {
  let now = await here();
  if (!now.held) {
    await page.blankKey();
    await page.ended();
    now = await here();
  }
  out.said = now.text.split('\n')[0].replace(/^[a-z]+\|/, '');
  if (!now.held || !now.text.includes(SAID)) return false;
  const part = now.part;
  await endOnce();
  const after = await here();
  out.keys = after.keys;
  return !after.held && after.keys === part;
};

const bad = [];
const ran = { A: 0, B: 0 };
const skipped = [];
const widthClosed = []; // order B: questions the width alone closed
for (const order of ['A', 'B']) {
  for (const name of KINDS) {
    const l = layers.find((x) => x.name === name);
    const out = { order, name };
    await page.size(1440, 900);
    await reset({ thread: true, w: 1440 });
    await page.asReader('(picked.clear(), redrawSelection(), 0)');
    await page.endHold();
    await l.open();
    await caughtUp();
    await sleep(120);
    for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
    if (!(await isOpen(name))) { bad.push({ ...out, why: 'did not open' }); continue; }
    const n0 = s.posts.length;
    if (order === 'A') {
      await moveChannel();
      // slk's move closes a question about a channel message itself.
      if (!(await isOpen(name))) { skipped.push(`${order} ${name}: slk's move closed it`); await page.endHold(); continue; }
      if (!(await js('slk.holding()'))) { bad.push({ ...out, why: "slk's move held nothing" }); continue; }
      await widthBack();
      if (await isOpen(name)) { bad.push({ ...out, why: 'the width left it open' }); await page.endHold(); continue; }
      await endOnce();
      if (!(await named(out))) bad.push({ ...out, why: 'the closed question was not named, or his keys are not where the banner said' });
    } else {
      await widthBack();
      if (await isOpen(name)) { bad.push({ ...out, why: 'the width left it open' }); continue; }
      widthClosed.push(name);
      if (!(await named(out))) {
        bad.push({ ...out, why: 'the closed question was not named, or his keys are not where the banner said' });
      } else {
        // His key held saying so, and slk moves during the next hold.
        await page.blankKey();
        await page.ended();
        await moveChannel();
        await page.endHold();
        await page.blankKey();
        await page.ended();
        if (await js('slk.holding()')) bad.push({ ...out, why: 'his next key after the hold he ended held', said: (await here()).text.slice(0, 160) });
      }
    }
    ran[order]++;
    const sent = s.posts.slice(n0).filter((p) => !['look', 'draft', 'draft-preview', 'older'].includes(p.type)).map((p) => p.type);
    if (sent.length) bad.push({ ...out, why: 'sent', sent });
    await page.endHold();
  }
}
for (const b of bad) console.log(`resize cell failed: ${JSON.stringify(b)}`);
check(`a question the width closes while slk's hold stands is named when he ends that hold, or at his next key, saying the page's size changed and closed the question, with his keys where the banner names; one the width closed before slk's move is named first, and after he ends the hold his next key holds nothing; nothing is sent (${ran.A} and ${ran.B} cells)`, !bad.length && ran.A >= 1 && ran.B === KINDS.length, bad);
// The page at 760 shows the thread in the channel's place: a question
// about a channel message, asked at 1440 with the thread open, loses its
// message from the screen and closes.
const channelQuestions = ['remove-preview', 'join'];
check(`a question about a channel message asked at 1440 with the thread open closes when 760 puts the thread in the channel's place (${channelQuestions.join(', ')})`, channelQuestions.every((n) => widthClosed.includes(n)), widthClosed);

// A hold begun after the question closed, which stands while the width
// moves his keys to another column and back: the question did not close
// in that hold, so one Esc ends it, his keys are where it said, and
// nothing holds again. The whole cell holds once. The height closes the
// question first (it is off screen at 250 px) and his key holds; the
// width moves the columns after, as Chrome can order a question's close
// and the columns' change within one resize. (Order A is the other side:
// a hold begun with the question open, which the width closes while it
// stands, is owed a hold of its own.)
const badC = [];
let ranC = 0;
for (const name of KINDS) {
  const l = layers.find((x) => x.name === name);
  const out = { order: 'C', name };
  await page.size(1440, 900);
  await reset({ thread: true, w: 1440 });
  await page.asReader('(picked.clear(), redrawSelection(), 0)');
  await page.endHold();
  await l.open();
  await caughtUp();
  await sleep(120);
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
  if (!(await isOpen(name))) { badC.push({ ...out, why: 'did not open' }); continue; }
  const n0 = s.posts.length;
  const h0 = await js('slk.holds()');
  // He has seen the question before the window changes, so a move of
  // the pointer during the change is let act (page.js, admit): Chrome
  // sends one here, at a resting pointer whose place in the page the
  // new size changed, before the page hears of the size. Its end is no
  // choice of his (judgeEnd): the next key still holds.
  await page.seen();
  await page.size(1440, 250);
  await sleep(300);
  await caughtUp();
  // A question on a view's row stays on screen at 250 px.
  if (await isOpen(name)) { skipped.push(`C ${name}: the height left it open`); await page.size(1440, 900); continue; }
  if (!(await js('slk.holding()'))) {
    await page.blankKey();
    await page.ended();
  }
  const held = await here();
  out.said = held.text.split('\n')[0].replace(/^[a-z]+\|/, '');
  if (!held.held) { badC.push({ ...out, why: 'his key after the question closed held nothing' }); await page.size(1440, 900); continue; }
  await page.size(760, 900);
  await sleep(300);
  await caughtUp();
  await page.size(1440, 900);
  await sleep(300);
  const part = (await here()).part;
  await endOnce();
  const after = await here();
  out.keys = after.keys;
  out.holds = (await js('slk.holds()')) - h0;
  if (after.held) badC.push({ ...out, why: 'one Esc did not end what holds', said2: after.text.slice(0, 160) });
  else if (after.keys !== part) badC.push({ ...out, why: 'his keys are not where the banner said', part });
  else if (out.holds !== 1) badC.push({ ...out, why: 'the cell held more than once' });
  const sent = s.posts.slice(n0).filter((p) => !['look', 'draft', 'draft-preview', 'older'].includes(p.type)).map((p) => p.type);
  if (sent.length) badC.push({ ...out, why: 'sent', sent });
  ranC++;
  await page.endHold();
}
for (const b of badC) console.log(`resize cell failed: ${JSON.stringify(b)}`);
check(`a hold begun after the question closed, standing while the width moves the columns and back: one Esc ends it, his keys are where it said, the cell holds once, and nothing is sent (${ranC} cells)`, !badC.length && ranC >= 2, badC);
check('(listed for reading) cells not run, and why', true, skipped);
done();

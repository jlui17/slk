// press-kept-switch: a control the page keeps while slk shows another
// channel under it (the same element; what it acts on changes). The
// channel box's Send and the header's star stay where they are when slk
// moves the channel column to #launches by no request of his, and the
// box's text becomes #launches' draft (box.js, show). The page says
// nothing of slk's move. What stands between his click on Send and a
// message in the conversation he did not choose is the one send guard
// (page.js, retargeted): the first Send is not sent, the box says so
// naming #launches, and keeps its text. The star is no send: his click
// once the still time lets it act stars the channel the header shows,
// #launches. The twin with no move sends his draft to #kiosk, or stars
// #kiosk.
//
// Each place has a draft of its own (#kiosk: "Draft for kiosk", #launches:
// "Draft for launches"); his own text goes into #kiosk's box by his press
// and typing. KP_DEADLINE. Invented content, the stub of
// layers/setup.mjs, headless Chrome.
import { check, reset, caughtUp, reload, said } from './holdwalk/table.mjs';
import { done, deadlineIn, sleep } from './lib.mjs';
import { page, js, s, state, until, parts } from './layers/setup.mjs';

deadlineIn(+(process.env.KP_DEADLINE || 600_000));
state.refuse = () => false;
const W = 1440, H = 900;
const QUIET = ['look', 'seen', 'read', 'typing', 'draft', 'draft-preview', 'older', 'message-more', 'emoji-list', 'jump-list', 'complete-list', 'people-list'];
const TYPED = 'My note for kiosk';

const controls = {
  "the channel box's Send": { sel: '#col-chan .send', sends: 'send', draft: true },
  "the channel header's star": { sel: '#chan-head .cmd-star', sends: 'star' },
};

const M = (type, [x, y]) => page.cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1 });
const centre = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; })()`);
async function click(sel) {
  const p = await centre(sel);
  if (!p) throw new Error(`nothing at ${sel}`);
  await M('mouseMoved', [p[0] + 2, p[1]]);
  await M('mouseMoved', p);
  await M('mousePressed', p);
  await sleep(40);
  await M('mouseReleased', p);
}

async function fresh() {
  if ((await js('innerWidth + "x" + innerHeight')) !== `${W}x${H}`) await page.size(W, H);
  state.parts = {
    'channel-box': () => parts['channel-box']().replace('data-draft=""', `data-draft="${state.conv === 'C2' ? 'Draft for launches' : 'Draft for kiosk'}"`),
  };
  await reload();
  await reset({ thread: true, w: W });
  await caughtUp();
  for (let i = 0; i < 3 && (await js('slk.holding()')); i++) await page.endHold();
}

async function cell(cn, moved) {
  const c = controls[cn];
  const r = { control: cn, moved };
  try {
    await fresh();
    if (c.draft) {
      await click('#col-chan textarea');
      await sleep(300);
      await page.cdp('Input.insertText', { text: TYPED });
      await sleep(300);
      r.box = await js("document.querySelector('#col-chan textarea').value");
    }
    await js(`(window.__kpEl = document.querySelector(${JSON.stringify(c.sel)}), 0)`);
    const n0 = s.posts.length;
    if (moved) {
      state.conv = 'C2';
      s.push('channel-head', 'channel', 'channel-box', 'commands', { by: '' });
      if (!(await until(() => js("(document.querySelector('#chan-head .head-in')?.dataset.title || '').includes('#launches')"), 3000))) throw new Error('the move did not show');
      r.kept = await js(`document.querySelector(${JSON.stringify(c.sel)}) === window.__kpEl`);
      r.boxAfter = c.draft ? await js("document.querySelector('#col-chan textarea').value") : null;
      await sleep(250);
    }
    r.saidBefore = await said();
    await click(c.sel);
    await sleep(400);
    r.sent = s.posts.slice(n0).filter((p) => !QUIET.includes(p.type)).map((p) => ({ type: p.type, channel: p.channel, text: p.text }));
    r.said = await said();
    r.note = await js("(() => { const n = slk.boxes.find((x) => x.area.id !== 'box')?.note; return n && n.getClientRects().length ? n.textContent : ''; })()");
    r.boxEnd = c.draft ? await js("document.querySelector('#col-chan textarea').value") : null;
  } catch (e) {
    r.error = String(e).slice(0, 200);
  }
  for (let i = 0; i < 3 && (await js('slk.holding()').catch(() => false)); i++) await page.endHold().catch(() => {});
  state.conv = 'C1';
  console.log('INFO', JSON.stringify(r));
  return r;
}

const rows = [];
for (const cn of Object.keys(controls)) for (const moved of [false, true]) rows.push(await cell(cn, moved));

const ran = rows.filter((r) => !r.error);
const line = (r) => [r.control, r.moved ? 'after slk moved the channel' : 'no move', `sent ${JSON.stringify(r.sent)}`, `said before his click ${JSON.stringify(r.saidBefore)}`, `said after ${JSON.stringify(r.said)}`, `the box's note ${JSON.stringify(r.note)}`, `kept ${r.kept ?? '-'}`, `box ${JSON.stringify(r.box ?? null)} -> ${JSON.stringify(r.boxAfter ?? null)} -> ${JSON.stringify(r.boxEnd ?? null)}`];
check(`(listed for reading) every click (${rows.length})`, true, rows.map((r) => (r.error ? [r.control, r.moved, 'ERROR ' + r.error] : line(r))));
const twins = ran.filter((r) => !r.moved);
const twinBad = twins.filter((r) => r.saidBefore.length || r.said.length || r.sent.length !== 1 || r.sent[0].type !== controls[r.control].sends || r.sent[0].channel !== 'C1' || (controls[r.control].draft && !String(r.sent[0].text).includes(TYPED)));
check(`no move: Send sends his draft to #kiosk, the star stars #kiosk, once, nothing said (${twins.length})`, twins.length === 2 && !twinBad.length, twinBad.map(line));
const moved = ran.filter((r) => r.moved);
const movedBad = moved.filter((r) => !r.kept || r.saidBefore.length || (controls[r.control].draft
  ? r.sent.length || r.note !== 'Not sent: this box now sends to #launches. Click Send again.' || !String(r.boxAfter).includes('launches') || r.boxEnd !== r.boxAfter
  : r.said.length || r.sent.length !== 1 || r.sent[0].type !== 'star' || r.sent[0].channel !== 'C2'));
check(`slk moved the channel under a kept control: nothing is said before his click; Send is not sent, the box says so naming #launches and keeps its text; the star stars #launches, the channel its header shows, once (${moved.length})`, moved.length === 2 && !movedBad.length, movedBad.map(line));
check(`no cell errors (${rows.filter((r) => r.error).length} of ${rows.length})`, !rows.some((r) => r.error), rows.filter((r) => r.error).map((r) => [r.control, r.moved, r.error]));
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();

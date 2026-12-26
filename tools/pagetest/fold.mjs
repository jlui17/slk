// Long cards and plans fold (plans.js), as the terminal's z folds them:
// a card whose text runs long shows its first three lines and a fold row
// saying how many more; z on the selected message or a click on its fold
// row or a plan's title opens or folds every card and plan of that
// message. Run on lib.mjs's stub and headless Chrome; every person and
// message is invented.
//
//   node tools/pagetest/fold.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc } from './lib.mjs';

const para = (s) => `<p>${esc(s)}</p>`;
const long = ['Build 418 finished on the kiosk runner.', 'Unit tests: 1,204 passed.', 'Lint: clean.', 'Bundle size: 2.1 MB, down 40 KB.',
  'Screens checked: onboarding, checkout, receipts.', 'Deploy window: Thursday after the morning rush.', 'Owner on call: the kiosk team.'];
const card = (lines) => `<div class="att"><div class="caption">Build bot</div><b>Kiosk app build</b>${lines.map(para).join('')}</div>`;
const plan = '<div class="plan"><h3>Rollout plan</h3><div class="task"><p>Turn the flag on for one store</p></div><div class="task"><p>Watch the receipts for a day</p></div></div>';
const msg = (ts, who, body) => `<article class="msg" id="m-${ts}"><time class="time" title="Today">9:${ts.slice(0, 2)}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
const msgs = [
  msg('10.0', 'Ines Okafor', para('Here is the build for the kiosk app.')),
  msg('11.0', 'Build bot', card(long)), // long: folds
  msg('12.0', 'Build bot', card(long.slice(0, 2))), // short: never folds
  msg('13.0', 'Owen Pike', para('The plan for Thursday:') + plan),
  msg('14.0', 'Build bot', card(long) + plan), // a card and a plan: one fold
];
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #kiosk-app"><span class="where">#kiosk-app</span><span class="chan">Thread from Ines Okafor</span></div>',
  thread: () => `<div class="msgs" data-team="T1" data-thread="C1/10.0"><div class="day" id="d-10.0">Today</div>${msgs.join('')}</div>`,
  box: () => '<div data-team="T1" data-thread="C1/10.0" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #kiosk-app"></div>',
  outcomes: () => '<div></div>',
};
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts) });
const page = await browser({ width: 1440, height: 1000 });
const { js } = page;
await page.open(s.url);
await sleep(600);

const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); el.scrollIntoView({ block: 'center' }); document.activeElement?.blur?.(); slk.keyline(); })()`);
const state = (id) => js(`(() => {
  const mark = (el, pseudo) => { const c = el && getComputedStyle(el, pseudo); return c && c.content !== 'none' ? c.width + ' ' + (c.transform === 'none' ? 'right' : 'down') : ''; };
  const m = document.getElementById(${JSON.stringify(id)});
  const card = m.querySelector('.att');
  const plan = m.querySelector('.plan');
  const lh = card ? parseFloat(getComputedStyle(card).lineHeight) : 0;
  return {
    folds: !!card?.classList.contains('folds'), shut: !!card?.classList.contains('shut'),
    row: m.querySelector('.fold-row')?.textContent || '',
    whole: !!card && [...card.querySelectorAll('p')].every((p) => p.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom + 1),
    // The paragraphs whose line shows whole: each card line is one here.
    lines: card ? [...card.querySelectorAll('p')].filter((p) => p.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom + 1).length : 0,
    plan: plan ? (plan.classList.contains('shut') ? 'shut' : 'open') : '',
    // The fold's mark (plans.css): its width, and where it points.
    rowMark: mark(m.querySelector('.fold-row'), '::before'), planMark: mark(plan?.querySelector('h3'), '::after'),
  };
})()`);
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim())");

let st = await state('m-11.0');
check('a long card shows folded, three lines of its body and a row saying how many more, the fold\'s mark before it pointing right', st.folds && st.shut && st.lines === 3 && st.row === '4 more lines · z to expand' && st.rowMark === '14px right', st);
st = await state('m-12.0');
check('a short card does not fold and has no fold row', !st.folds && !st.row, st);
st = await state('m-13.0');
check('a plan shows folded, the same mark after its title', st.plan === 'shut' && st.planMark === '14px right', st);

await sel('m-11.0');
check('the key line offers z Expand on a message with a long card', (await hints()).includes('z Expand'), await hints());
await page.key('z');
st = await state('m-11.0');
check('z opens the selected message\'s card whole, and its row says z folds it, its mark pointing down', st.folds && !st.shut && st.whole && st.row === 'z to collapse' && st.rowMark === '14px down', st);
check('the key line then offers z Collapse', (await hints()).includes('z Collapse'), await hints());
s.push('thread');
await sleep(400);
check('an open card stays open across a swap of the thread', !(await state('m-11.0')).shut);
await page.key('z');
check('z again folds it', (await state('m-11.0')).shut);

await sel('m-12.0');
check('z is not in the key line on a message with nothing to fold', !(await hints()).some((h) => h.startsWith('z')), await hints());
await page.key('z');
check('z on such a message changes nothing', !(await state('m-12.0')).folds && (await state('m-11.0')).shut);

await sel('m-13.0');
await page.key('z');
check('z on a message with a plan opens its plan', (await state('m-13.0')).plan === 'open');

await sel('m-14.0');
await page.key('z');
st = await state('m-14.0');
check('z opens a message\'s card and plan together, as the terminal\'s does', !st.shut && st.plan === 'open', st);
await page.click('#m-14\\.0 .plan > h3', { scroll: true });
st = await state('m-14.0');
check('a click on the plan\'s title folds both again', st.shut && st.plan === 'shut', st);
await page.click('#m-11\\.0 .fold-row', { scroll: true });
check('a click on a card\'s fold row opens it', !(await state('m-11.0')).shut);
check('a click on the fold row selects its message', (await js('slk.selected()?.id')) === 'm-11.0');

await page.size(760, 1000);
await sleep(300);
st = await state('m-11.0');
check('at 760 px the open card still shows whole', st.folds && !st.shut, st);
await page.click('#m-11\\.0 .fold-row', { scroll: true });
await js("document.getElementById('m-11.0').scrollIntoView({ block: 'center' })");
await page.shot('fold-760.png');
await page.size(1440, 1000);
await sleep(300);
await js("document.getElementById('m-11.0').scrollIntoView({ block: 'center' })");
await page.shot('fold-1440.png');

check('nothing was sent to slk', !s.posts.length, s.posts);
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread

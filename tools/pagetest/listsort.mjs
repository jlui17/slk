// The Direct Messages' order (listsort.js): the control on the section's
// header says slk's order, a click asks slk for the other one, and the
// word changes only when slk's list does. Run on lib.mjs's stub and
// headless Chrome; every person and conversation is invented.
//
//   node tools/pagetest/listsort.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture } from './lib.mjs';

const fx = (name) => fs.readFileSync(fixture('merged', 'nothread', name), 'utf8');
const state = { outcomes: [], recent: false, answer: ['done', ''], hold: false };

// The list part as list.go writes it with the control (listsort.go): by
// name, or by recent activity with the unread conversation first.
const rowsByName = fx('list.html').match(/<button type="button" class="lrow[^"]*" tabindex="-1" data-id="D\d">.*?<\/button>/g);
function listHTML() {
  const base = fx('list.html');
  const head = base.match(/(<section class="lsec" data-key="dms"><button type="button" class="lhead".*?<\/button>)/)[1];
  const [label, title] = state.recent
    ? ['Recent', 'Ordered by recent activity. Click to order by name.']
    : ['A–Z', 'Ordered by name. Click to order by recent activity.'];
  const sort = `<button type="button" class="lsort" data-sort="${state.recent ? 'recent' : 'az'}" title="${title}" aria-label="${title}" tabindex="-1">${label}</button>`;
  // By name: Dario, Ines, Mei-Lin. By recency: the fixture's order.
  const rows = state.recent ? rowsByName : [rowsByName[2], rowsByName[0], rowsByName[1]];
  return base.replace(/<section class="lsec" data-key="dms">.*?<\/section>/, `${head}${sort}${rows.join('')}</section>`);
}

const parts = {
  list: listHTML,
  'channel-head': () => fx('channel-head.html'),
  channel: () => fx('channel.html'),
  'channel-box': () => fx('channel-box.html'),
  head: () => '<div class="head-in" data-title="slk"><span class="chan">slk</span></div>',
  thread: () => '<div class="msgs" data-team="" data-thread=""><p class="empty">No thread is open in slk.</p></div>',
  box: () => '<div data-thread=""></div>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${id}" data-state="${st}">${why || ''}</i>`).join('') + '</div>',
  commands: () => '<div data-workspace="Tidewater Bikes"><i data-col="channel" data-place="T1 C1/" data-where="in #kiosk-app"></i></div>',
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
    if (b.type !== 'dm-order') {
      state.outcomes.push([b.id, 'done']);
      return s.push('outcomes');
    }
    if (state.hold) return; // slk has not answered yet
    state.outcomes.push([b.id, ...state.answer]);
    if (state.answer[0] === 'done') state.recent = b.recent;
    s.push('outcomes', 'list');
  },
});
const page = await browser({ width: 760, height: 900 });
const { js, shot, size } = page;
await page.open(s.url);
await sleep(600);

const posts = () => s.posts.filter((p) => p.type === 'dm-order');
const until = async (fn, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    if (await fn()) return true;
    await sleep(25);
  }
  return false;
};
const word = () => js("document.querySelector('#list .lsort')?.textContent || ''");
const order = () => js("[...document.querySelectorAll('#list .lsec[data-key=dms] .lrow .nm')].map((n) => n.textContent.split(',')[0])");
const folded = () => js("document.querySelector('#list .lsec[data-key=dms]').classList.contains('folded')");
const listNote = () => js("document.querySelector('#list .ls-note')?.textContent || ''");

check('only the Direct Messages header carries the control', (await js("document.querySelectorAll('#list .lsort').length")) === 1 && (await js("!!document.querySelector('#list .lsec[data-key=dms] > .lsort')")));
check('the control says slk\'s order', (await word()) === 'A–Z', await word());
check('the rows are in that order', JSON.stringify(await order()) === '["Dario Whitlock","Ines Okafor","Mei-Lin Castell"]', await order());
// P1.5: under 900 px the t3 look's Slack view shows one column, the
// keyboard's (spec 8): h brings Slack's list in.
if (await js("document.documentElement.dataset.look === 't3' && frameEl.dataset.view === 'slack'")) {
  await page.key('h');
  await sleep(150);
}
await shot('listsort-760.png');

// ---------- a click asks for the other order ----------
state.hold = true;
await page.click('#list .lsort');
check('a click asks slk for recent, in the workspace the list shows', await until(() => posts().length === 1) && posts()[0].recent === true && posts()[0].team === 'T1', posts());
check('the word stays until slk\'s list changes', (await word()) === 'A–Z', await word());
check('the click neither folds the section nor opens a conversation', !(await folded()) && s.posts.every((p) => p.type === 'dm-order'), s.posts);
await page.click('#list .lsort');
check('a second click while slk has not answered sends nothing', posts().length === 1, posts());
state.hold = false;
state.outcomes.push([posts()[0].id, 'done', '']);
state.recent = true;
s.push('outcomes', 'list');
check('slk\'s answer turns the word', await until(async () => (await word()) === 'Recent'), await word());
check('and the order', JSON.stringify(await order()) === '["Ines Okafor","Mei-Lin Castell","Dario Whitlock"]', await order());
// The reader clicked again after his request, so slk's answer is no
// longer his own: when it took the control his keys were on, the keys
// hold (page.js, chosen) until his Esc.
await page.endHold();

await page.click('#list .lsort');
check('the next click asks for the order by name', await until(() => posts().length === 2) && posts()[1].recent === false, posts());
check('slk\'s answer turns it back', await until(async () => (await word()) === 'A–Z'), await word());

// ---------- slk changes the order itself ----------
state.recent = true;
s.push('list');
check('an order changed in slk shows on the page', await until(async () => (await word()) === 'Recent'), await word());
// slk drew the list again, the control the reader's keys were on with
// it: the keys hold until his Esc (page.js, chosen).
await page.endHold();

// ---------- a refusal says why ----------
state.answer = ['refused', 'slk shows another workspace now. Look at slk, then try again.'];
// A click of its own, past the multi-click time of the last one on this
// control (slk drew it again since: a second click would be refused).
await sleep(550);
await page.click('#list .lsort');
check('a refusal says why under the list', await until(async () => (await listNote()).includes('another workspace')), await listNote());
check('and the word stays slk\'s', (await word()) === 'Recent', await word());
state.answer = ['done', ''];

// ---------- folded, the count sits beside the control ----------
await page.click('#list .lsec[data-key=dms] > .lhead');
check('a click on the header still folds the section', await folded());
const overlap = await js(`(() => {
  const a = document.querySelector('#list .lsec[data-key=dms] .agg').getBoundingClientRect();
  const b = document.querySelector('#list .lsort').getBoundingClientRect();
  return a.width > 0 && a.right <= b.left;
})()`);
check('the folded section\'s count shows to the left of the control', overlap, await js(`JSON.stringify([...document.querySelectorAll('#list .lsec[data-key=dms] .agg, #list .lsort, #list .lsec[data-key=dms] > .lhead')].map(e => [e.className, e.getBoundingClientRect().left, e.getBoundingClientRect().right, getComputedStyle(e).display]))`));
await shot('listsort-folded-760.png');
// Past the multi-click time of the fold's click: a click of its own.
await sleep(550);
await page.click('#list .lsec[data-key=dms] > .lhead');

// ---------- a double click on the header folds and opens it again ----------
// As in the Slack app, both clicks act. The first click turns the
// header's aria-expanded, part of its identity (page.js, slk.identity):
// the header his own click changed in place is still the one he aimed
// at (clickChangedAim). Before, the multi-click rule refused the second
// ("The page moved. Click again.") on the very header it folded.
{
  const reps = [];
  for (let i = 0; i < 5; i++) {
    await sleep(550);
    await js("for (const t of document.querySelectorAll('#keyline .toast')) t.hidden = true");
    const f0 = await folded();
    await page.click('#list .lsec[data-key=dms] > .lhead');
    const f1 = await folded();
    await sleep(120);
    page.refusedPress('the second click of a double click, judged by the cell');
    await page.click('#list .lsec[data-key=dms] > .lhead');
    await sleep(100);
    reps.push({ f0, f1, f2: await folded(), toast: await js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title || t.textContent).join('|')") });
  }
  const both = reps.filter((r) => r.f1 !== r.f0 && r.f2 === r.f0 && !r.toast).length;
  check(`a double click on a section header folds it and opens it again, as in the Slack app (both clicks act in ${both} of ${reps.length})`, both === reps.length, reps);
  await sleep(550);
  if (await folded()) await page.click('#list .lsec[data-key=dms] > .lhead');
}

await size(1440, 900);
await sleep(200);
await shot('listsort-1440.png');

check('no script errors', page.scriptErrors().length === 0, page.scriptErrors());
done();

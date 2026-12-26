// Folded messages (foldrules.js): a message a rule of the reader's
// matches shows as one line, a run of them as one line that opens to
// theirs, and each opens in place. The rows are the ones slk draws for
// an invented thread with one rule (internal/gui, TestFoldRulesFixtures).
// The rules are listed, turned off and on, edited and removed in all
// rules (foldall.js; foldall.mjs holds the rest of it).
// Run on lib.mjs's stub and headless Chrome; every person and message is
// invented.
//
//   node tools/pagetest/foldrules.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { stub, browser, check, done, sleep, fixture, esc, confirmed } from './lib.mjs';

const read = (n) => fs.readFileSync(fixture('foldrules', `${n}.html`), 'utf8');
const OPEN = read('thread-state').match(/data-thread="([^"]*)"/)[1];

// The rules as the stub's slk keeps them: REVIEW is the story's rule,
// which folds the thread while it is on, DEPLOY another that matches
// nothing here. Each row of the rules part is the one slk draws
// (rules.html), with its on as the stub has it.
const REVIEW = '3f9a1c2e';
const DEPLOY = '7b20d4a1';
const drawn = Object.fromEntries([...read('rules').matchAll(/<div class="fr" data-id="([^"]*)" data-name="([^"]*)".*?<\/div>/g)].map((m) => [m[1], { html: m[0], name: m[2] }]));
const withOn = (html, on) => html.replace(' data-on="1"', '').replace(' data-conversation', `${on ? ' data-on="1"' : ''} data-conversation`).replace(/&#34;on&#34;:(true|false)/, `&#34;on&#34;:${on}`);
const HARBOR = 'T0HARBOR'; // the workspace of the story
const PIER = 'T0PIER'; // another the reader is signed in to, with no rules
const model = {
  team: HARBOR, // the workspace the stub's slk shows
  rules: [[REVIEW, true], [DEPLOY, false]], // HARBOR's: id, on, the oldest first
  more: null, // slk's last answer to message-more
  preview: '', // slk's last answer to fold-rule-preview
  channel: '#dock-scheduler', // the name of the story's channel as the answer says it
  outcomes: [], // id, state, reason, made
  changes: 0, // how many changes slk has made
  undo: [], // the changes Undo takes back, the newest last: { n, was, team, said }
};
const folds = () => model.rules.some(([id, on]) => id === REVIEW && on);
// reach is how far the rule id reaches, as slk's row of it says.
const reach = (id) => drawn[id].html.match(/data-reach="([^"]*)"/)[1];
const parts = {
  head: () => read('head'),
  // With the rule on its messages fold; turned off, each names the rule
  // that would fold it; with no such rule the thread is as Slack sent it.
  thread: () => read(folds() ? 'thread' : model.rules.some(([id]) => id === REVIEW) ? 'thread-off' : 'thread-none'),
  'thread-state': () => read('thread-state'),
  box: () => `<div data-team="T0HARBOR" data-thread="${OPEN}" data-draft="" data-hold="" data-acks="" data-blocked="" data-also="Also send to #dock-scheduler"></div>`,
  'fold-rules': () => `<div class="frs" data-team="${model.team}">${model.team === HARBOR ? model.rules.map(([id, on]) => withOn(drawn[id].html, on)).join('') : ''}</div>`,
  'fold-rule-preview': () => model.preview.replaceAll('#dock-scheduler', model.channel),
  more: () => (model.more ? `<div data-id="${esc(model.more.id)}" data-message="${esc(model.more.ts)}" data-pieces="" data-tab="true" data-pane="true" data-own="false"><ul class="pieces"></ul><ul class="links"></ul><ul class="reacted"></ul><ul class="previews"></ul></div>` : ''),
  outcomes: () => '<div>' + model.outcomes.map(([id, st, why, made]) => `<i data-id="${esc(id)}" data-state="${st}"${made ? ` data-made="${esc(JSON.stringify(made))}"` : ''}>${esc(why || '')}</i>`).join('') + '</div>',
};
// slkTakes answers a request as slk does (threadpage_foldpage_fork.go):
// a change to the rules is kept, said in the outcome's made with the
// number its Undo names (a save names the rule it kept too), and shows in
// the thread and the rules part of the same commit; an Undo takes the
// newest change back and says the one before it again, with its number; the dialog's ask is answered in its part alone, with
// the ask's number, by the answer slk draws for such a rule. A change
// that names another workspace than the one slk shows is refused before
// it reaches the rules (workspaceTargets), and an Undo is of the
// workspace its change was made in.
function slkTakes(b) {
  const settle = (st, why = '', made = null) => model.outcomes.push([b.id, st, why, made]);
  const was = model.rules.map((r) => [...r]);
  const changed = (said, rule) => {
    model.undo.push({ n: ++model.changes, was, team: b.team, said });
    settle('done', '', { said, undo: model.changes, ...(rule ? { rule } : {}) });
    s.push('thread', 'fold-rules', 'outcomes', { by: b.id });
  };
  const at = model.rules.findIndex(([id]) => id === b.rule_id);
  if (/^(save|set|remove|undo)-fold-rule/.test(b.type) && b.team !== model.team) {
    settle('refused', 'slk has switched to another workspace, so nothing was done.');
    return s.push('outcomes', { by: b.id });
  }
  switch (b.type) {
    case 'message-more':
      model.more = { id: b.id, ts: b.message };
      settle('done');
      return s.push('more', 'outcomes', { by: b.id });
    case 'fold-rule-preview': {
      const r = b.rule || {};
      const answer = b.like ? 'preview-like'
        : !(r.sender_starts || r.sender_is || r.from_app || r.from_another_channel || r.text_starts || r.text_contains || r.text_matches) ? 'preview-empty'
          : r.text_matches.includes('{0,400}') ? 'preview-refused' : r.sender_is === 'Nobody at all' ? 'preview-none' : r.sender_starts ? 'preview-rule' : 'preview-app';
      model.preview = read(answer).replace('data-seq="0"', `data-seq="${b.seq}"`);
      return s.push('fold-rule-preview', { by: '' });
    }
    case 'save-fold-rule':
      if (!b.rule.name) {
        settle('refused', 'The rule needs a name.', { field: 'name' });
        return s.push('outcomes', { by: b.id });
      }
      if (!b.rule.id) model.rules.push([REVIEW, true]);
      return changed(`${b.rule.name} saved${folds() ? ' · 10 folded' : ''}`, b.rule.id || REVIEW);
    case 'set-fold-rule-on':
      model.rules[at][1] = b.on;
      return changed(`${drawn[b.rule_id].name} is ${b.on ? 'on' : 'off'} in ${reach(b.rule_id)}`);
    case 'remove-fold-rule':
      model.rules.splice(at, 1);
      return changed(`${drawn[b.rule_id].name} removed`);
    case 'undo-fold-rule': {
      const last = model.undo.at(-1);
      if (b.change !== last?.n || b.team !== last.team) {
        settle('refused', 'There is nothing to undo: the rules have changed since.');
        return s.push('outcomes', { by: b.id });
      }
      model.rules = last.was;
      model.undo.pop();
      const before = model.undo.at(-1);
      settle('done', '', before ? { said: before.said, undo: before.n } : {});
      return s.push('thread', 'fold-rules', 'outcomes', { by: b.id });
    }
  }
}
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'thread-state', 'box', 'fold-rules', 'outcomes'],
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    setTimeout(() => slkTakes(b), 20);
  },
});
const page = await browser({ width: 1440, height: 1000 });
const { js } = page;
await page.open(s.url);

// The ids of the story's rows, by the minute each was sent.
const ids = await js("[...document.querySelectorAll('#thread article.msg')].map((m) => m.id)");
const [, noor, claude, r1, r2, r3, r4, r5, tobias, alone, sam, claude2, s1, s2, lena, mention, noor2, n1, n2] = ids;
const sel = (id) => page.asReader(`(() => { const el = document.getElementById(${JSON.stringify(id)}); slk.focusColumn?.(el.closest('.stream-in')); select(el); document.activeElement?.blur?.(); slk.keyline(); })()`);
const hints = () => js("[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim())");
// rows is what the thread shows, top to bottom: each row that takes
// room, as 'run <words>', 'line <words>' or 'msg <sender>'.
const rows = () => js(`[...document.querySelectorAll('#thread .msgs > .msg')].filter((m) => m.getBoundingClientRect().height > 0).map((m) => {
  const text = (q) => [...m.querySelectorAll(q)].filter((e) => e.getClientRects().length).map((e) => e.textContent.trim()).join(' | ');
  if (m.matches('.fm-run')) return 'run ' + text('.fm-name, .fm-what, .fm-new, .fm-span');
  if (m.matches('.fm-folded')) return 'line ' + text('.fm-who, .fm-words, time').slice(0, 60);
  return 'msg ' + text('.who .name');
})`);
const picked = () => js('slk.pickedIn(slk.col)');

let got = await rows();
check('the rule\'s messages in a row are one line: the rule\'s name, how many, what differs in their names, from when to when',
  got[3] === 'run Review updates | 5 messages · PR 4127, PR 4131 | 3:02 to 3:19 PM', got);
check('one alone between two people is its own line: its sender, the words after its first sentence, its time',
  got[5]?.startsWith('line Claude [reviewing PR 4127] | Round 2 is done and no bloc'), got);
check('a matched message that mentions the reader shows whole, with a note that names the rule',
  got.includes('msg Claude [reviewing PR 4127]') && (await js(`document.getElementById(${JSON.stringify(mention)}).querySelector('.fm-kept')?.textContent`)) === 'Not folded: it mentions you. Matches your rule Review updates.', got);
check('the run under the New line says how many of it are new', got.at(-1) === 'run Review updates | 2 messages · PR 4131, PR 4127 | 2 new | 4:14 to 4:20 PM', got);
got = await js(`(() => {
  const run = [...document.querySelectorAll('#thread .fm-run')].at(-1);
  const box = (q) => { const r = run.querySelector(q).getBoundingClientRect(); return [r.top, r.bottom]; };
  return [box('.fm-new > span'), box('.fm-what')];
})()`);
check('"2 new" stands on the line\'s baseline, level with the words before it', Math.abs(got[0][0] - got[1][0]) < 1 && Math.abs(got[0][1] - got[1][1]) < 1, got);
got = await js(`(() => {
  const d = (el) => el?.querySelector('path')?.getAttribute('d') || '';
  return [d(document.getElementById(${JSON.stringify(mention)}).querySelector('.fm-kept > svg.i:first-child')), d(document.querySelector('#head .fm-chip svg.i'))];
})()`);
check('the note on the message kept whole starts with the mark of Folded messages, the one in the header\'s count', !!got[0] && got[0] === got[1], got);
check('the thread\'s header counts the folded messages and offers Show', (await js("document.querySelector('#head .fm-chip')?.textContent")) === '10 foldedShow');
await page.shot('foldrules-on-1440.png');

// A letter in a box draws the marks of every column again, so a write to
// each message is one for each message at each letter.
got = await js(`(() => {
  const o = new MutationObserver(() => {});
  o.observe(document.getElementById('thread'), { subtree: true, attributes: true, attributeFilter: ['class'] });
  slk.redrawMarks();
  const wrote = o.takeRecords().filter((m) => m.target.matches('article.msg')).length;
  o.disconnect();
  return wrote;
})()`);
check('the marks drawn again with nothing changed write to no message', got === 0, got);

// ---------- The cursor ----------
await sel(tobias);
await page.key('k');
check('k from the message under a run stops on the run\'s line, not on a message folded away in it', (await picked()) === `fm-run-${r1}`, await picked());
check('on a run\'s line no message is selected, so no key of a message acts on several', (await js('slk.selected()')) === null);
let line = await hints();
check('the key line on a run\'s line offers z Expand, M More and V Show folded, and no key of a message', line.includes('z Expand') && line.includes('V Show folded') && !line.some((h) => /React|Copy link/.test(h)), line);
await page.key('k');
check('k again goes on to the message above the run', (await picked()) === claude, await picked());
await page.key('j');
await page.key('j');
await page.key('j');
check('j steps over the run as one row, then onto the folded message that stands alone', (await picked()) === alone, await picked());
line = await hints();
check('the key line on a folded message offers z Expand, and its own keys still', line.includes('z Expand') && line.some((h) => h.includes('React')), line);

// ---------- z ----------
await page.key('z');
got = await rows();
check('z on a folded message opens it in place: the whole message, and the key line says z Collapse', got[5] === 'msg Claude [reviewing PR 4127]' && (await hints()).includes('z Collapse'), got);
s.push('thread');
await sleep(400);
check('an opened message stays open across a redraw of the thread', (await rows())[5] === 'msg Claude [reviewing PR 4127]');
await page.key('z');
check('z again folds it back to its line', (await rows())[5]?.startsWith('line Claude [reviewing PR 4127]'));

await sel(tobias);
await page.key('k');
await page.key('z');
got = await rows();
check('z on a run\'s line opens it to its messages\' lines, the run\'s line still over them',
  got[3].startsWith('run Review updates | 5 messages') && got.slice(4, 9).every((r) => r.startsWith('line Claude [reviewing PR')) && got[9] === 'msg Tobias Wren', got);
check('the cursor stays on the run\'s line, which now says z Collapse', (await picked()) === `fm-run-${r1}` && (await hints()).includes('z Collapse'));
// The gap under each row of the open run to the next: the rule that
// sets the first one names the run's line alone (foldrules.css), and
// this holds what it draws.
const under = await js(`(() => {
  const all = [document.getElementById('fm-run-${r1}')];
  for (let e = all[0].nextElementSibling; e?.matches('.fm-inrun'); e = e.nextElementSibling) all.push(e);
  return all.slice(1).map((e, i) => Math.round((e.getBoundingClientRect().top - all[i].getBoundingClientRect().bottom) * 10) / 10);
})()`);
check('the first line of an open run stands 2 px under the run\'s line, and the lines after it stand with no gap', JSON.stringify(under) === JSON.stringify([2, 0, 0, 0, 0]), under);
await page.key('j');
await page.key('j');
check('j goes into the open run, a line at a time', (await picked()) === r2, await picked());
await page.key('z');
got = await rows();
check('z on a line of the run opens that message alone', got[5] === 'msg Claude [reviewing PR 4127]' && got[4].startsWith('line') && got[6].startsWith('line'), got);
await page.shot('foldrules-open-1440.png');
await page.key('z');
await page.key('k');
await page.key('k');
await page.key('z');
got = await rows();
check('z on the run\'s line closes the run again', got[3].startsWith('run Review updates | 5 messages') && got[4] === 'msg Tobias Wren', got);

// A run closed from one of its lines takes the cursor to its line.
await page.key('z');
await page.key('j');
await page.key('j');
await page.click(`#fm-run-${r1.replace('.', '\\.')} > .fm-turn`, { scroll: true });
check('a click on the run\'s chevron closes it and selects its line', (await picked()) === `fm-run-${r1}` && (await rows())[4] === 'msg Tobias Wren', await picked());
await page.click(`#${alone.replace('.', '\\.')} > .fm-turn`, { scroll: true });
check('a click on a folded message\'s chevron opens it and selects it', (await picked()) === alone && (await rows())[5] === 'msg Claude [reviewing PR 4127]');
await page.click(`#${alone.replace('.', '\\.')} > .fm-turn`, { scroll: true });

// More has one shape on folded rows, and an opened message's bar stands
// on its top right corner, in its sender's row.
const shape = (q) => js(`(() => {
  const el = document.querySelector(${JSON.stringify(q)});
  if (!el?.getClientRects().length) return null;
  const r = el.getBoundingClientRect(), c = getComputedStyle(el);
  return [Math.round(r.width), Math.round(r.height), c.borderTopLeftRadius, c.borderTopWidth, c.borderTopColor, c.backgroundColor, c.boxShadow].join(' ');
})()`);
// barAt is where the bar of the message id stands: the corner it took
// (select.js, placeBar), and its top and bottom beside its sender's row
// and the row above the message.
const barAt = (id) => js(`(() => {
  const el = document.getElementById(${JSON.stringify(id)});
  const b = el.querySelector(':scope > .acts')?.getBoundingClientRect();
  const who = el.querySelector(':scope > .main > .who').getBoundingClientRect();
  let prev = el.previousElementSibling;
  while (prev && !prev.getClientRects().length) prev = prev.previousElementSibling;
  return b ? { bar: el.dataset.bar, n: el.querySelectorAll(':scope > .acts button').length, top: Math.round(b.top - who.top), bottom: Math.round(b.bottom - who.bottom), above: Math.round(b.top - prev.getBoundingClientRect().bottom), right: Math.round(el.getBoundingClientRect().right - b.right) } : null;
})()`);
const inRow = (b) => b?.bar === 'top' && b.n > 1 && Math.abs(b.top) <= 3 && Math.abs(b.bottom) <= 3 && b.above >= 0;
await sel(alone);
const moreOne = await shape(`#${alone.replace('.', '\\.')} > .acts`);
await page.key('z');
got = await barAt(alone);
check('a message opened from its line has its bar on its top right corner, inside its sender\'s row: over no line of its own and none of the row above', inRow(got), got);
await page.key('z');
await sel(tobias);
await page.key('k');
const moreRun = await shape(`#fm-run-${r1.replace('.', '\\.')} > .fm-more`);
check('More is one shape on a folded message and on a run\'s line', !!moreOne && moreOne === moreRun, [moreOne, moreRun]);
await page.key('z');
await page.key('j');
await page.key('j');
await page.key('z');
got = await barAt(r2);
check('and so has a message opened inside an open run', inRow(got), got);
await page.key('z');
await page.key('k');
await page.key('k');
await page.key('z');

// ---------- V and the header ----------
await sel(tobias);
await page.key('k');
await page.key('V');
got = await rows();
check('V shows every folded message whole: no line and no run is left', !got.some((r) => /^(run|line)/.test(r)) && got.length === 19, got);
check('the header then counts them as shown and offers Fold', (await js("document.querySelector('#head .fm-chip')?.textContent")) === '10 folded messages shownFold');
check('the key line says V Fold shown', (await hints()).includes('V Fold shown'), await hints());
check('the cursor that was on the run\'s line is on the run\'s first message', (await picked()) === r1, await picked());
await page.shot('foldrules-shown-1440.png');
await page.click('#head .fm-all');
got = await rows();
check('Fold in the header folds them again, and the cursor is back on the run\'s line', got[3].startsWith('run Review updates | 5 messages') && (await picked()) === `fm-run-${r1}`, [got, await picked()]);

// The row under the cursor stays where it is in the window when V shows
// what is folded above it and folds it again, and when z opens it:
// read two frames on, after the page's keeper has seen the new heights.
const topOfCursor = async () => {
  await js('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))');
  await sleep(80);
  return js('Math.round(document.getElementById(slk.pickedIn(slk.col)).getBoundingClientRect().top)');
};
await sel(alone);
const tops = [await topOfCursor()];
await page.key('V');
tops.push(await topOfCursor());
await page.key('V');
tops.push(await topOfCursor());
await page.key('z');
tops.push(await topOfCursor());
await page.key('z');
tops.push(await topOfCursor());
check('the folded message under the cursor, with a run of five above it, stays at one height in the window through V, V again, z and z again', (await picked()) === alone && tops.every((t) => Math.abs(t - tops[0]) <= 1), tops);

// The count keeps its place in the header through every redraw: before
// the thread's own controls (Pin) and the full-screen button. A message
// selected inside a closed run opens the run outside the page's own
// redraw, with those two standing in the header.
const headOrder = () => js("[...document.querySelector('#head').firstElementChild.children].map((e) => e.className.split(' ')[0]).filter((c) => ['fm-chip', 'ts-controls', 'zoom'].includes(c))");
const closed = await rows();
await sel(r2);
got = await rows();
check('a message selected inside a closed run opens the run and shows that message whole', got[4]?.startsWith('line Claude [reviewing PR 4127]') && got[5] === 'msg Claude [reviewing PR 4127]' && (await picked()) === r2, [got.slice(3, 7), await picked()]);
got = await headOrder();
check('the count still stands before the thread\'s Pin and the full-screen button in the header', JSON.stringify(got) === JSON.stringify(['fm-chip', 'ts-controls', 'zoom']), got);
await page.key('z');
await page.key('k');
await page.key('k');
await page.key('z');
got = await rows();
check('z on it, k k and z on the run\'s line put the thread back as it was', JSON.stringify(got) === JSON.stringify(closed) && (await picked()) === `fm-run-${r1}`, [got, await picked()]);
check('opening, closing and showing all sent slk nothing', !s.posts.length, s.posts);

// ---------- More on a folded message ----------
const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const sent = (type) => s.posts.filter((p) => p.type === type);
// menu is the More menu as it reads, top to bottom: what it says of the
// rule, each row with its key, and '--' for a rule between two groups.
const menu = () => js(`(() => {
  const p = document.getElementById('more-menu');
  if (!p || p.hidden || !p.querySelector('.more-row')) return null;
  return [...p.children].map((e) => (e.matches('.more-says') ? 'says ' + e.textContent : e.matches('.more-sep') ? '--' : e.matches('.more-apart') ? '-- ' + e.textContent
    : e.matches('.more-row') ? e.querySelector('.lab').textContent + (e.querySelector('kbd') ? ' [' + e.querySelector('kbd').textContent + ']' : '') : e.textContent));
})()`);
const menuOpens = () => until(menu);
// toast is the toast of a change to the rules: its words, and ' | Undo'
// when it offers that.
const toast = () => js("(() => { const t = document.getElementById('fm-toast'); return t && !t.hidden && t.getClientRects().length ? t.querySelector('.t b').textContent + (t.querySelector('.fm-undo').hidden ? '' : ' | Undo') : ''; })()");
// He reads what a change did before he presses its key: u acts once the
// Undo it names has been still for the still time (page.js,
// slk.keyStill).
const keyActs = (sel) => until(() => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && slk.keyStill(b, performance.now()); })()`));
const SAYS = 'the sender\'s name starts with “Claude [reviewing” and it is from an app, in #dock-scheduler.';

// The thread at its newest message, where it follows what comes in: the
// window is short enough that the folded thread scrolls.
await page.size(1440, 800);
await page.key('G');
await sel(alone);
const atEnd = () => js("slk.atEnd(document.querySelector('#thread').closest('.stream'))");
const followed = await atEnd();
await page.key('M');
await menuOpens();
let m = await menu();
check('More on a folded message says which rule folded it, in the rule\'s own sentence, and lists Expand, Show all, Edit rule and Turn this rule off over the message\'s own rows',
  m?.[0] === `says Folded by your rule Review updates: ${SAYS}` && m.slice(1, 7).join(' / ') === 'Expand [z] / Show all folded messages in this thread [V] / Edit rule… / Turn this rule off / -- / Copy text [y]', m);
check('a message a rule folds already does not offer a rule like it', !m?.includes('Fold messages like this…'), m);
await page.shot('foldrules-more-1440.png');
// cursor is where the cursor is: the row it is on, whether that row is
// drawn as selected, and its top in the window.
const cursor = () => js(`(() => {
  const el = document.getElementById(slk.pickedIn(slk.col));
  return el ? { id: el.id, sel: el.matches('.sel'), top: Math.round(el.getBoundingClientRect().top), msg: slk.selected()?.id || '' } : null;
})()`);
let before = await cursor();
await page.key('j');
await page.key('j');
await page.key('j');
await page.key('Enter');
await until(async () => !(await rows()).some((r) => /^(run|line)/.test(r)));
await sleep(300);
let after = await cursor();
check('after "Turn this rule off" the cursor is still on the message the menu was opened on, now whole, at the same height in the window, though the thread was at its end',
  followed && before?.id === alone && after?.id === alone && after.sel && after.msg === alone && Math.abs(after.top - before.top) <= 1, [followed, before, after]);
got = await rows();
check('Turn this rule off, chosen there, tells slk to turn that rule off, and its messages show whole again',
  JSON.stringify(sent('set-fold-rule-on').map((p) => [p.team, p.rule_id, p.on])) === JSON.stringify([['T0HARBOR', REVIEW, false]]) && got.length === 19 && !got.some((r) => /^(run|line)/.test(r)), [sent('set-fold-rule-on'), got]);
await until(toast);
check('a toast says the rule is off, how far that reaches, and offers Undo', (await toast()) === 'Review updates is off in #dock-scheduler | Undo', await toast());
got = await js("(() => { const c = document.querySelector('#head .fm-chip'); return c?.getClientRects().length ? [c.querySelector('.fm-count').textContent, c.querySelector('.fm-all').hidden] : null; })()");
check('the header\'s count stays, as "0 folded" with no word beside it: the rule that is off would fold messages here, and the count opens the list where it is turned on again', JSON.stringify(got) === '["0 folded",true]', got);
await keyActs('#fm-toast .fm-undo');
await page.shot('foldrules-off-toast-1440.png');
await page.key('u');
await until(async () => (await rows()).some((r) => r.startsWith('run')));
check('u takes that change back: slk is told to undo the change the toast named, the messages fold again, and the toast is gone',
  JSON.stringify(sent('undo-fold-rule').map((p) => p.change)) === '[1]' && (await rows())[3].startsWith('run Review updates | 5 messages') && (await toast()) === '', [sent('undo-fold-rule'), await toast()]);

// ---------- More on a run's line, and on the message that mentions him ----------
await sel(tobias);
await page.key('k');
await page.key('M');
await menuOpens();
m = await menu();
check('M on a run\'s line opens a menu of the rule alone: what it says, Expand, Show all, Edit rule, Turn this rule off and the list of the rules that fold here, and no row of a message',
  JSON.stringify(m) === JSON.stringify([`says Folded by your rule Review updates: ${SAYS}`, 'Expand [z]', 'Show all folded messages in this thread [V]', 'Edit rule…', 'Turn this rule off', 'Folded in this thread…']), m);
check('it asked slk nothing about a message: a run is several', sent('message-more').length === 1, sent('message-more'));
await page.shot('foldrules-more-run-1440.png');
before = await cursor();
const followedRun = await atEnd();
await page.key('j');
await page.key('j');
await page.key('j');
await page.key('Enter');
await until(async () => !(await rows()).some((r) => /^(run|line)/.test(r)));
await sleep(300);
after = await cursor();
check('"Turn this rule off" from a run\'s More leaves the cursor on the run\'s first message, whole, where the run\'s line stood',
  before?.id === `fm-run-${r1}` && after?.id === r1 && after.sel && after.msg === r1 && Math.abs(after.top - before.top) <= 1, [followedRun, before, after]);
await until(toast);
await keyActs('#fm-toast .fm-undo');
await page.key('u');
await until(async () => (await rows()).some((r) => r.startsWith('run')));
await sleep(300);
after = await cursor();
check('u there folds them again, and the cursor is back on the run\'s line where it stood', after?.id === `fm-run-${r1}` && after.sel && Math.abs(after.top - before.top) <= 1 && sent('undo-fold-rule').at(-1)?.change === 2, [before, after]);
await page.size(1440, 1000);
await page.key('M');
await menuOpens();
await page.key('Escape');
check('Esc closes it and the cursor is still on the run\'s line', (await menu()) === null && (await picked()) === `fm-run-${r1}`, await picked());
await page.click(`#fm-run-${r1.replace('.', '\\.')} > .fm-more`, { scroll: true });
await menuOpens();
check('the More button on the run\'s line opens the same menu', (await menu())?.length === 6, await menu());
await page.key('Escape');

await sel(mention);
await page.key('M');
await menuOpens();
m = await menu();
check('More on the matched message that mentions him says why it is not folded, and lists the rule\'s two rows over the message\'s own',
  m?.[0] === 'says Matches your rule Review updates. Not folded: it mentions you.' && m.slice(1, 5).join(' / ') === 'Edit rule… / Turn this rule off / -- / Copy text [y]', m);
await page.key('Escape');

// ---------- The dialog ----------
// dialog is the dialog as it reads, null while it is closed.
const dialog = () => js(`(() => {
  const p = document.querySelector('.fd-shade');
  if (!p || p.hidden) return null;
  const f = (n) => p.querySelector('[name="' + n + '"]');
  const pressed = (q) => p.querySelector(q + ' [aria-pressed="true"]')?.textContent || '';
  return {
    title: p.querySelector('#fd-title').textContent, from: p.querySelector('.fd-from').textContent,
    sender: [f('sender').checked, pressed('.fd-sender'), f('sender-words').value].join(' | '), app: f('app').checked, another: f('from').checked,
    starts: [f('starts').checked, f('starts-words').value].join(' | '), where: pressed('.fd-where'), show: pressed('.fd-show'), name: f('name').value,
    count: p.querySelector('.fd-count')?.textContent || '', sample: [...p.querySelectorAll('.fd-sample > span')].map((e) => e.textContent.slice(0, 36)).join(' | '),
    said: p.querySelector('.fd-said').hidden ? '' : p.querySelector('.fd-said').lastElementChild.textContent,
    needs: (() => { const n = p.querySelector('.fd-needs'); return n && n.getClientRects().length ? n.lastElementChild.textContent : ''; })(),
    waits: p.querySelector('.fd-fields').disabled, saves: !p.querySelector('.fd-save').hasAttribute('aria-disabled'),
    dim: Number(getComputedStyle(p.querySelector('.fd-save')).opacity),
    invalid: [...p.querySelectorAll('[aria-invalid]')].map((e) => e.name).join(),
  };
})()`);
const counts = (n) => until(async () => (await dialog())?.count.startsWith(n));
// saveLooks is how Save is drawn now, with the pointer on it when over.
async function saveLooks(over) {
  const [x, y] = await js("(() => { const r = document.querySelector('.fd-save').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()");
  await page.mouse(over ? x : 5, over ? y : 5);
  return js("(() => { const c = getComputedStyle(document.querySelector('.fd-save')); return [c.backgroundColor, c.borderColor, c.color, c.cursor].join(' '); })()");
}

await page.click(`#${mention.replace('.', '\\.')} .fm-kept .fm-rule`, { scroll: true });
await counts('Matches 11 of 19');
let d = await dialog();
check('the rule\'s name in the note of a message kept whole opens the dialog on that rule: its fields as the rule has them, and the count of what it matches here',
  d?.title === 'Edit rule' && d.sender === 'true | starts with | Claude [reviewing' && d.app && d.where === '#dock-scheduler' && d.show === 'After the first sentence' && d.name === 'Review updates'
  && d.count === 'Matches 11 of 19 messages in this thread. 1 of them mentions you and stays whole. Each shows like this:', d);
line = await hints();
check('the key line there reads Tab Next field, ↵ Save rule, Esc Cancel', line.join(' / ') === 'Tab Next field / ↵ Save rule / Esc Cancel', line);
await page.key('Escape');
check('Esc closes the dialog and saves nothing', (await dialog()) === null && !sent('save-fold-rule').length);

// A channel with the longest name Slack takes, 80 characters: the choice
// of Where that names it is cut with an ellipsis inside the dialog, and
// says the whole name to the pointer.
const LONG = `#${'dock-scheduler-berth-planning-and-cutover-coordination-for-piers-six-and-seven-q4'.slice(0, 80)}`;
model.channel = LONG;
await sel(noor);
await page.asReader("slk.folddialog.blank()");
await until(async () => (await dialog())?.where === LONG);
got = await js(`(() => {
  const p = document.querySelector('.fd-panel'), body = p.querySelector('.fd-body').getBoundingClientRect();
  const seg = p.querySelector('.fd-where').getBoundingClientRect(), b = p.querySelector('.fd-where [data-where="channel"]');
  return { inside: seg.right <= body.right && p.querySelector('.fd-body').scrollWidth <= p.querySelector('.fd-body').clientWidth, cut: b.scrollWidth > b.clientWidth, title: b.title, every: p.querySelector('.fd-where [data-where="everywhere"]').getBoundingClientRect().right <= body.right };
})()`);
check('a channel name of 80 characters keeps the choices of Where inside the dialog: the name is cut with an ellipsis, the pointer on it reads it whole, and "Every channel" still shows', got.inside && got.cut && got.title === LONG && got.every, got);
await page.key('Escape');
model.channel = '#dock-scheduler';

// ---------- The rules in all rules ----------
// list is the rules as all rules lists them: each one's name, slk's
// sentence of it (the title of what it matches) and Off or On; allSaid
// the line of its head that says what the last change did; allAt the
// row the cursor is on.
const list = () => js(`[...document.querySelectorAll('.fa-list .fa-row')].map((el) => [el.querySelector('.fa-name').textContent, el.querySelector('.fa-says').title, el.querySelector('.fa-sw [aria-pressed="true"]')?.textContent].join(' | '))`);
const allSaid = () => js("(() => { const p = document.querySelector('.fa-head .fm-said'); return p && !p.hidden && p.getClientRects().length ? p.textContent : ''; })()");
const allAt = () => js("document.querySelector('.fa-list .fa-row.at')?.dataset.stop || ''");
const allShows = () => js("slk.top()?.name === 'fold-all'");
const openAll = async () => {
  await page.asReader("slk.runnable().at(-1).rows.find((r) => r.label === 'Open all Folded messages rules').run()");
  await until(allShows);
};

await openAll();
check('"Open all Folded messages rules" in the list of actions opens all rules, the cursor on its first rule', (await allShows()) && (await allAt()) === `rule:${REVIEW}`, await allAt());
got = await list();
check('all rules lists each rule: its name, what it says as slk\'s sentence, and whether it is on; in the order they were made, which is his until he moves one',
  JSON.stringify(got) === JSON.stringify([`Review updates | The ${SAYS.slice(4)} | On`, 'Deploy notices | The sender\'s name is exactly “Deploy notices” and it is from an app, in every channel. | Off']), got);
await page.shot('foldrules-all-1440.png');
line = await hints();
check('on a rule the key line offers ↵ Turn off with how far that reaches, e Edit and D Remove', ['↵ Turn off in #dock-scheduler', 'e Edit', 'D Remove'].every((h) => line.includes(h)), line);
// seg is where the rule's switch stands: the middle of Off and of On,
// and the head over the list.
const seg = () => js(`(() => {
  const mid = (b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]; };
  const [off, on] = document.querySelectorAll('.fa-row[data-stop="rule:${REVIEW}"] .fa-sw button');
  const head = document.querySelector('.fa-head').getBoundingClientRect();
  return { off: mid(off), on: mid(on), head: [Math.round(head.top), Math.round(head.height)] };
})()`);
const stood = [await seg()];
await page.key('Enter');
await until(allSaid);
stood.push(await seg());
check('Enter on a rule turns it off: slk is told, the row says Off, the head says so and how far it reaches with Undo, and the cursor stays on the rule',
  JSON.stringify(sent('set-fold-rule-on').at(-1)?.on) === 'false' && (await list())[0].endsWith('| Off') && (await allSaid()) === 'Review updates is off in #dock-schedulerUndou' && (await allAt()) === `rule:${REVIEW}`, [await list(), await allSaid(), await allAt()]);
check('the key line now offers u Undo', (await hints()).includes('u Undo'), await hints());
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await list())[0].endsWith('| On'));
stood.push(await seg());
check('u takes it back: the rule is on again', (await list())[0].endsWith('| On') && sent('undo-fold-rule').at(-1)?.change === 3, [await list(), sent('undo-fold-rule')]);
check('the rule\'s switch stands where it stood after the press that turned it off, and after Undo: what says the change moves no rule and leaves the head its height',
  stood.every((at) => JSON.stringify(at) === JSON.stringify(stood[0])), stood);
// The pointer: Off pressed, then On pressed where On stood before the
// first press.
await page.untilClickActs(stood[0].off);
await page.mouse(...stood[0].off, true);
await until(async () => (await list())[0].endsWith('| Off'));
await until(allSaid);
await page.untilClickActs(stood[0].on);
await page.mouse(...stood[0].on, true);
await until(async () => (await list())[0].endsWith('| On'), 1500);
check('a press on Off and then one where On stood before it: the second lands on On, and the rule is on again', (await list())[0].endsWith('| On') && JSON.stringify(await seg()) === JSON.stringify(stood[0]), [await list(), await seg(), stood[0]]);
await page.key('D');
await until(async () => (await list()).length === 1);
check('D removes the rule with no question: slk is told, the rule is gone from the list, the head says so with Undo, and the cursor is on the rule left',
  sent('remove-fold-rule').at(-1)?.rule_id === REVIEW && (await list()).length === 1 && (await allSaid()) === 'Review updates removedUndou' && (await allAt()) === `rule:${DEPLOY}`, [await list(), await allSaid(), await allAt()]);
await page.shot('foldrules-all-removed-1440.png');
await page.key('e');
await counts('Matches 0 of');
d = await dialog();
check('e on a rule opens the dialog on it, in the place of all rules: "is exactly", its name, Every channel',
  d?.title === 'Edit rule' && d.sender === 'true | is exactly | Deploy notices' && d.where === 'Every channel' && d.name === 'Deploy notices' && !(await allShows()), d);
await page.key('Escape');
await until(allShows);
check('Esc there goes back to all rules, the cursor on that rule', (await dialog()) === null && (await allAt()) === `rule:${DEPLOY}`, await allAt());
await page.key('e');
await counts('Matches 0 of');
await page.key('Enter');
await until(allShows);
check('Enter there saves the rule and goes back to all rules: slk gets the rule with its id, the head says it was saved with Undo, and the cursor is on that rule',
  sent('save-fold-rule').at(-1)?.rule.id === DEPLOY && (await dialog()) === null && (await allSaid()) === 'Deploy notices savedUndou' && (await allAt()) === `rule:${DEPLOY}` && !(await toast()), [sent('save-fold-rule').at(-1)?.rule, await allSaid(), await allAt(), await toast()]);
// firstFrame is the choices of Where as the dialog first shows them,
// before slk has answered: each with whether it is drawn off.
await js(`(() => {
  window.__firstFrame = null;
  const o = new MutationObserver(() => {
    const p = document.querySelector('.fd-shade');
    if (!p || p.hidden) return;
    window.__firstFrame = { asking: p.querySelector('.fd-count')?.textContent, where: [...p.querySelectorAll('.fd-where button')].map((b) => b.textContent + (b.getAttribute('aria-disabled') === 'true' ? ' (off)' : '') + (b.getAttribute('aria-pressed') === 'true' ? ' (chosen)' : '')) };
    o.disconnect();
  });
  o.observe(document, { subtree: true, childList: true, attributes: true });
  return true;
})()`);
await page.key('n');
await counts('Tick a condition');
got = await js('window.__firstFrame');
check('the dialog\'s first frame, before slk answers, offers the channel by its name and the open thread: the channel is the chosen one, and no choice of Where is drawn off',
  got?.asking === 'Asking slk…' && got.where.join(' | ') === 'This thread | #dock-scheduler (chosen) | Every channel', got);
d = await dialog();
check('n opens the dialog empty: nothing ticked, this channel, nothing to save yet, and it says to tick a condition',
  d?.title === 'New rule' && d.sender === 'false | starts with | ' && !d.app && d.where === '#dock-scheduler' && d.name === '' && !d.saves && d.count === 'Tick a condition to see what it matches here.', d);
check('an untouched new rule says nothing of its name: no note, and the Name field is not marked', d.needs === '' && d.invalid === '', d);
// nameAt is where the Name field and Save stand.
const nameAt = () => js("['.fd-panel [name=\"name\"]', '.fd-save'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(' '); })");
const nameStood = await nameAt();
check('the keyboard is in the sender\'s words', (await js('document.activeElement?.name')) === 'sender-words', await js('document.activeElement?.name'));
got = [await saveLooks(false), await saveLooks(true)];
check('Save is dimmed while there is nothing to save, and the pointer on it changes nothing', d.dim < 1 && got[0] === got[1] && got[0].endsWith(' default'), [d.dim, got]);
await page.click('.fd-sender [data-sender="is"]');
await page.type('Nobody at all');
await counts('Matches 0 of 19');
d = await dialog();
check('words typed for the sender tick that condition, and a moment later slk\'s count says the rule matches nothing here and where it still applies; with no name yet Save stays off and the key line does not offer it',
  d.sender === 'true | is exactly | Nobody at all' && !d.saves && d.dim < 1 && !(await hints()).includes('↵ Save rule') && d.count === 'Matches 0 of 19 messages in this thread. Nothing changes here. The rule still applies to other threads in #dock-scheduler.', d);
check('with a condition chosen and no name, the Name field is marked and "The rule needs a name." shows beside it at once, no Enter asked, and neither the field nor Save moved for it',
  d.needs === 'The rule needs a name.' && d.invalid === 'name' && d.said === '' && JSON.stringify(await nameAt()) === JSON.stringify(nameStood), [d.needs, d.invalid, d.said, await nameAt(), nameStood]);
got = sent('save-fold-rule').length;
await page.click('.fd-save');
check('a press on the dimmed Save there saves nothing and puts the keyboard in the Name field', sent('save-fold-rule').length === got && (await js('document.activeElement?.name')) === 'name' && (await dialog()) !== null, await js('document.activeElement?.name'));
await page.type('N');
d = await dialog();
check('with a name typed the note goes, the mark with it, and Save is on', d.needs === '' && d.invalid === '' && d.saves && d.dim === 1 && JSON.stringify(await nameAt()) === JSON.stringify(nameStood), d);
await page.key('Backspace');
d = await dialog();
check('and with the name taken out again the note and the mark are back and Save is off', d.needs === 'The rule needs a name.' && d.invalid === 'name' && !d.saves, d);
await page.shot('foldrules-dialog-none-1440.png');
await page.key('Escape');
await until(allShows);
await page.key('Escape');
await until(toast);
check('closing all rules hands the last change\'s Undo to the page\'s toast', (await toast()) === 'Deploy notices saved | Undo' && !(await allShows()), await toast());
got = await rows();
check('with the rule removed the thread shows every message whole', got.length === 19 && !got.some((r) => /^(run|line)/.test(r)), got);

// ---------- Fold messages like this… ----------
await sel(r1);
check('the list of actions offers "Fold messages like this…" for a selected message no rule matches', await js("slk.runnable().some((p) => p.rows.some((r) => r.label === 'Fold messages like this…'))"));
await page.key('M');
await menuOpens();
m = await menu();
check('More on a message no rule matches offers "Fold messages like this…" after Message shortcuts, and says nothing of a rule',
  m?.[0] === 'Copy text [y]' && m[m.indexOf('Message shortcuts… [.]') + 1] === 'Fold messages like this…', m);
await page.shot('foldrules-more-like-1440.png');
// notes is the notes the page showed since it was last read. A timed
// press carries the time the check names for it (lib.mjs,
// timedPresses), so it is that long after the change it names.
await js(`(() => {
  window.__notes = [];
  const own = slk.toast;
  slk.toast = (...a) => { window.__notes.push(a[0]); return own(...a); };
  return true;
})()`);
const notes = () => js("window.__notes.splice(0).join(' | ')");
await page.timedPresses();
const savesAtFill = sent('save-fold-rule').length;
const filled = page.whenTrue("(() => { const p = document.querySelector('.fd-shade'); return !!p && !p.hidden && !p.querySelector('.fd-fields').disabled; })()");
// frames is where every field, every choice and Save stand in the
// dialog's first frame, its fields waiting for slk, and in the frame
// slk's rule comes into them.
await js(`(() => {
  window.__frames = [];
  const places = (p) => [...p.querySelectorAll('.fd-fields input, .fd-fields button, .fd-save')].map((e) => { const r = e.getBoundingClientRect(); return (e.name || e.textContent.trim().slice(0, 12)) + ' ' + Math.round(r.left) + ',' + Math.round(r.top); });
  const o = new MutationObserver(() => {
    const p = document.querySelector('.fd-shade');
    if (!p || p.hidden) return;
    const waits = p.querySelector('.fd-fields').disabled;
    if (window.__frames.length === 0 && waits) window.__frames.push(places(p));
    else if (window.__frames.length === 1 && !waits) {
      window.__frames.push(places(p));
      o.disconnect();
    }
  });
  o.observe(document, { subtree: true, childList: true, attributes: true });
  return true;
})()`);
await page.click('#more-menu .more-row[data-k^="Fold messages like this"]');
const filledAt = await filled;
const frames = await js('window.__frames');
// The channel's choice is named in both frames; the other names are the same words.
const moved = frames.length === 2 ? frames[0].map((at, i) => (at === frames[1][i] ? '' : `${at} -> ${frames[1][i]}`)).filter(Boolean) : ['no two frames'];
check('slk\'s rule coming into the dialog moves nothing: every field, every choice of Where and of the line, and Save stand in the first frame, "Asking slk…", where they stand filled in',
  frames.length === 2 && frames[0].length > 12 && !moved.length && frames[0].some((at) => at.startsWith('#dock-schedu')), moved.length ? moved : frames[0]);
await page.key('Enter', { unseen: true, at: filledAt + 250 });
await sleep(60);
got = await notes();
check('Enter 250 ms after slk\'s rule came into the fields saves nothing, and a note says slk just filled in the rule', filledAt != null && sent('save-fold-rule').length === savesAtFill && (await dialog()) !== null && got === 'slk just filled in the rule. Read it, then press Enter again.', [filledAt, got, sent('save-fold-rule').length - savesAtFill]);
await counts('Matches 11 of 19');
d = await dialog();
check('it opens the dialog filled in from that message by slk: the sender\'s name up to its first number, that an app sent it, the channel, the words after the first sentence, a name',
  d?.title === 'Fold messages like this' && d.from === 'Filled in from Claude [reviewing PR 4127], 3:02 PM' && d.sender === 'true | starts with | Claude [reviewing' && d.app && !d.another
  && d.starts === 'false | From the reviewer of PR' && d.where === '#dock-scheduler' && d.show === 'After the first sentence' && d.name === 'Claude reviewing' && !d.waits && d.saves, d);
check('under the fields slk\'s count says how many it matches here and that the one that mentions him stays whole, with a message\'s line as it will look',
  d.count === 'Matches 11 of 19 messages in this thread. 1 of them mentions you and stays whole. Each shows like this:' && d.sample.startsWith('Claude [reviewing PR 4127] | Round 1 found two blocking problems.'), d);
check('the page asked slk for the rule and counted nothing itself', sent('fold-rule-preview').at(-1)?.like === true && sent('fold-rule-preview').at(-1)?.message === r1.replace(/^m-/, ''), sent('fold-rule-preview').at(-1));
await page.shot('foldrules-dialog-1440.png');
await page.click('.fd-panel [name="sender"]');
await counts('Matches 13 of 19');
check('unticking "The sender\'s name" asks slk again at once: every app\'s message matches, and the count grows to 13', (await dialog()).count.startsWith('Matches 13 of 19 messages in this thread.') && sent('fold-rule-preview').at(-1)?.rule.sender_starts === '', await dialog());
await page.click('.fd-panel [name="sender"]');
await counts('Matches 11 of 19');
await page.click('.fd-panel .fd-more');
await page.click('.fd-panel [name="matches-words"]');
await page.type('round.{0,400}done');
await until(async () => (await dialog()).count.startsWith('That pattern'));
d = await dialog();
check('a pattern slk would refuse is said where the count stands, in slk\'s words, its field is marked, and Save waits',
  d.count.startsWith('That pattern is too costly: with its repeats written out it is') && d.invalid === 'matches-words' && !d.saves && !(await hints()).includes('↵ Save rule'), [d, await hints()]);
check('Save is dimmed while slk would refuse the rule', d.dim < 1, d.dim);
await page.shot('foldrules-dialog-refused-1440.png');
await page.click('.fd-panel [name="matches"]');
await counts('Matches 11 of 19');
d = await dialog();
check('with the pattern unticked the count is back and Save acts again, at full strength', d.saves && d.invalid === '' && d.dim === 1, d);
// A key held in a field types a letter with each repeat. The dialog asks
// slk for the count a moment after the last letter, so a held key asks
// once, after it comes up, however long it is held.
await page.click('.fd-panel [name="name"]');
got = { before: sent('fold-rule-preview').length, name: (await dialog()).name };
await page.key('x', { repeat: 15 });
await sleep(450);
got.typed = (await dialog()).name.length - got.name.length;
got.asked = sent('fold-rule-preview').length - got.before;
check('a key held in a field for 15 repeats types 16 letters and asks slk for the count once: a held key sends slk no stream of requests', got.typed === 16 && got.asked === 1, got);
// A rule with no name: Save is off until it has one.
await page.click('.fd-panel [name="name"]');
await js("document.querySelector('.fd-panel [name=\"name\"]').select()");
await page.key('Backspace');
d = await dialog();
check('with the name taken out Save is off and dimmed, the key line does not offer ↵ Save rule, and the note beside the Name field says the rule needs a name', d.name === '' && !d.saves && d.dim < 1 && !(await hints()).includes('↵ Save rule') && d.needs === 'The rule needs a name.', [d, await hints()]);
await page.click('.fd-panel [name="matches"]');
await until(async () => (await dialog()).count.startsWith('That pattern'));
// Only slk's rule coming into the fields holds Enter back. What he does
// himself does not, nor what it brings: he writes a pattern slk takes
// and presses Enter as the count answers, and the page takes that Enter.
await js(`(() => {
  window.__counted = 0;
  new MutationObserver(() => { window.__counted++; }).observe(document.querySelector('.fd-match'), { childList: true });
  return true;
})()`);
await page.click('.fd-panel [name="matches-words"]');
await js("document.querySelector('.fd-panel [name=\"matches-words\"]').select()");
const savesBefore = sent('save-fold-rule').length;
const answered = page.whenTrue("window.__counted > 0 && !document.querySelector('.fd-match .fd-refused')");
await page.type('done');
const answeredAt = await answered;
await page.key('Enter', { unseen: true, at: answeredAt + 100 });
await until(() => js("document.activeElement?.name === 'name'"));
got = await notes();
d = await dialog();
check('a pattern typed in its place, the count answers, and Enter 100 ms after the answer is taken: no note holds it back', answeredAt != null && got === '' && (await js('document.activeElement?.name')) === 'name', [answeredAt, got, d]);
check('the rule lacks only its name, so that Enter sends slk nothing and goes to the name: the note beside it says "The rule needs a name.", nothing says it a second time under the fields, the name is marked and the keyboard is in it',
  sent('save-fold-rule').length === savesBefore && d?.needs === 'The rule needs a name.' && d.said === '' && d.invalid === 'name' && (await js('document.activeElement?.name')) === 'name' && folds() === false, [sent('save-fold-rule').length - savesBefore, d]);
// The note goes with his first letter: his own typing, so Enter 200 ms
// after that letter saves.
const cleared = page.whenTrue("!document.querySelector('.fd-needs')?.getClientRects().length");
await page.type('Review updates');
const clearedAt = await cleared;
d = await dialog();
check('typing in the marked field clears the mark and the note, and Save is on again', clearedAt != null && d.needs === '' && d.said === '' && d.invalid === '' && d.saves && d.dim === 1, d);
await page.key('Enter', { unseen: true, at: clearedAt + 200 });
await until(async () => !(await dialog()));
await until(async () => (await rows()).some((r) => r.startsWith('run')));
const saved = sent('save-fold-rule').at(-1);
got = await notes();
check('Enter 200 ms after the first letter of the name saves: slk gets the rule as the dialog stood, for this channel, and no note held it back',
  got === '' && JSON.stringify(saved?.rule) === JSON.stringify({ on: true, name: 'Review updates', where: 'channel', show: 'after-first-sentence', channel: 'C0DOCK', thread: '', sender_starts: 'Claude [reviewing', sender_is: '', from_app: true, from_another_channel: false, text_starts: '', text_contains: '', text_matches: 'done' })
  && saved.team === 'T0HARBOR', saved);
got = await rows();
check('the dialog closes, the thread folds, and the cursor is on the run the message it was made from went into', (await dialog()) === null && got[3] === 'run Review updates | 5 messages · PR 4127, PR 4131 | 3:02 to 3:19 PM' && (await picked()) === `fm-run-${r1}`, [got, await picked()]);
await until(toast);
check('a toast says the rule was saved and how many messages it folded here, with Undo', (await toast()) === 'Review updates saved · 10 folded | Undo', await toast());
await keyActs('#fm-toast .fm-undo');
await page.shot('foldrules-saved-1440.png');
await page.key('u');
await until(async () => !(await rows()).some((r) => r.startsWith('run')));
check('u takes the new rule back: the thread shows whole again and the cursor is back on the message', !(await rows()).some((r) => /^(run|line)/.test(r)) && (await picked()) === r1 && model.rules.length === 1, [await picked(), model.rules]);

// ---------- slk switches to another workspace ----------
// showsWorkspace has the stub's slk show team, as when he switches in
// the terminal with the page open. With part the rules part of that
// workspace has reached the page; without, the page still holds the
// list of the workspace slk left.
async function showsWorkspace(team, part = true) {
  model.team = team;
  if (!part) return;
  s.push('fold-rules', { by: '' });
  await until(() => js(`slk.foldrules.rules().team === ${JSON.stringify(team)}`));
}
await sel(r1);
await page.key('M');
await menuOpens();
await page.click('#more-menu .more-row[data-k^="Fold messages like this"]');
await counts('Matches 11 of 19');
await page.click('.fd-panel [name="name"]');
await js("document.querySelector('.fd-panel [name=\"name\"]').select()");
await page.type('Harbor reviews');
await showsWorkspace(PIER);
let keptBefore = JSON.stringify(model.rules);
await sleep(450);
await page.key('Enter');
await until(async () => (await dialog())?.said || !(await dialog()));
d = await dialog();
check('slk switches to another workspace while the dialog is open, and Enter: the save names the workspace the dialog was opened in, so slk keeps nothing and says it has switched, and the dialog keeps his fields',
  sent('save-fold-rule').at(-1)?.team === HARBOR && JSON.stringify(model.rules) === keptBefore && d?.said === 'slk has switched to another workspace, so nothing was done.' && d.name === 'Harbor reviews' && d.sender === 'true | starts with | Claude [reviewing',
  [sent('save-fold-rule').at(-1)?.team, model.rules, d]);
await page.key('Escape');
await showsWorkspace(HARBOR);

// A change to a listed rule names the workspace the list was drawn
// for. slk has switched and its rules part has not come yet: the list
// is still HARBOR's, so each change is refused and nothing of PIER's
// is touched.
await openAll();
await page.key('Enter');
await until(async () => (await list())[0]?.endsWith('| On'));
await keyActs('.fa-head .fm-said-undo');
const undoBefore = sent('undo-fold-rule').length;
await showsWorkspace(PIER, false);
keptBefore = JSON.stringify(model.rules);
await page.key('u');
await until(() => sent('undo-fold-rule').length > undoBefore);
await until(async () => (await allSaid()).includes('switched'));
check('in all rules, slk switched and the list still the old workspace\'s: u names that workspace, slk takes nothing back, and the head says it has switched',
  sent('undo-fold-rule').at(-1)?.team === HARBOR && JSON.stringify(model.rules) === keptBefore && (await list())[0].endsWith('| On') && (await allSaid()) === '!slk has switched to another workspace, so nothing was done.', [sent('undo-fold-rule').at(-1), model.rules, await list(), await allSaid()]);
const setBefore = sent('set-fold-rule-on').length;
await page.key('Enter');
await until(() => sent('set-fold-rule-on').length > setBefore);
await sleep(200);
check('Enter on the rule there names that workspace too: slk turns nothing off and the head still says it has switched',
  sent('set-fold-rule-on').at(-1)?.team === HARBOR && JSON.stringify(model.rules) === keptBefore && (await allSaid()) === '!slk has switched to another workspace, so nothing was done.' && (await list())[0].endsWith('| On'),
  [sent('set-fold-rule-on').at(-1), await allSaid(), await list()]);
await page.key('D');
await until(() => sent('remove-fold-rule').at(-1)?.rule_id === DEPLOY);
await sleep(200);
check('and D: slk removes nothing', sent('remove-fold-rule').at(-1)?.team === HARBOR && JSON.stringify(model.rules) === keptBefore && (await list()).length === 1, [sent('remove-fold-rule').at(-1), model.rules, await list()]);
await showsWorkspace(PIER);
check('once the new workspace\'s rules have come, all rules lists those: none', (await list()).length === 0 && (await js("document.querySelector('.fa-none')?.textContent || ''")).startsWith('No rules yet.'), await list());
await page.key('Escape');
await showsWorkspace(HARBOR);

// ---------- The key line and the header's count at each width ----------
model.rules.push([REVIEW, true]);
s.push('thread', 'fold-rules', { by: '' });
await until(async () => (await rows()).some((r) => r.startsWith('run')));
// chipAt is the header's count as it stands: where its button is, the
// gap to the control after it, its words and fill, and what the header
// shows of the title beside it.
const chipAt = () => js(`(() => {
  const head = document.querySelector('#head');
  const c = head.querySelector('.fm-chip');
  const b = c.querySelector('.fm-all').getBoundingClientRect();
  const shows = (q) => { const e = head.querySelector(q); return e && e.getClientRects().length ? e.textContent : ''; };
  const cut = (q) => { const e = head.querySelector(q); return !!e && e.scrollWidth > e.clientWidth; };
  return {
    button: [Math.round(b.left), Math.round(b.width)].join(' '), gap: Math.round(c.nextElementSibling.getBoundingClientRect().left - c.getBoundingClientRect().right),
    says: c.querySelector('.fm-count').textContent + ' | ' + c.querySelector('.fm-all').textContent, fill: getComputedStyle(c.querySelector('.fm-part') || c).backgroundColor,
    replies: shows('.head-in > .count'), cut: cut('.head-in > .where') || cut('.head-in > .chan'),
  };
})()`);
const NONE = 'rgba(0, 0, 0, 0)';
const gaps = [];
// A note in the key line takes its share of the line's width: these
// rows are of the line with none up.
await until(() => js("document.querySelector('#keyline-right > .toast')?.hidden !== false"), 12000);
for (const w of [1440, 1100, 760]) {
  await page.size(w, 1000);
  await sel(alone);
  const folded = await hints();
  await page.key('z');
  const opened = await hints();
  await page.key('z');
  await sel(tobias);
  await page.key('k');
  const onRun = await hints();
  const was = await chipAt();
  await page.key('V');
  const whole = await hints();
  const now = await chipAt();
  await page.click('#head .fm-all');
  const again = await chipAt();
  const before = (l, a, b) => l.indexOf(a) >= 0 && (l.indexOf(b) < 0 || l.indexOf(a) === l.indexOf(b) - 1);
  check(`at ${w} wide the key line on a folded message, on one opened and on a run's line has z right after Move, and V Show folded before n New thread or in its place`,
    [folded, opened, onRun].every((l) => /Move$/.test(l[0]) && /^z (Expand|Collapse)$/.test(l[1]) && before(l, 'V Show folded', 'n New thread')) && opened[1] === 'z Collapse', [folded, opened, onRun]);
  check(`at ${w} wide, with all shown, the key line on a message a rule folds keeps V Fold shown before n New thread or in its place`, before(whole, 'V Fold shown', 'n New thread'), whole);
  check(`at ${w} wide "Show" becomes "Fold" and "Show" again in one place, at one width`, was.button === now.button && now.button === again.button && now.says.endsWith('| Fold') && again.says.endsWith('| Show'), [was, now, again]);
  check(`at ${w} wide the count part is filled while all show, and not while they are folded`, was.fill === NONE && now.fill !== NONE && again.fill === NONE, [was.fill, now.fill, again.fill]);
  gaps.push(was.gap, now.gap);
  if (w === 760) {
    check('at 760 wide the reply count gives its room up whole, and the shown count reads "10 shown" with Fold',
      was.replies === '' && now.replies === '' && was.says === '10 folded | Show' && now.says === '10 shown | Fold', [was, now]);
  } else {
    check(`at ${w} wide the title, the reply count and the count's full words all show`, was.replies === '18 replies' && now.replies === '18 replies' && !was.cut && !now.cut && now.says === '10 folded messages shown | Fold', [was, now]);
  }
}
// The header is fitted with all its controls in it. The thread's Pin
// and the full-screen button go back in after the count at every
// redraw, so a count that comes back (the rule removed in all rules, and
// Undo) is put in a header that still lacks them: at 920 wide the title
// and the reply count fit beside the count without them, and not with.
await page.size(920, 1000);
await sleep(300);
await openAll();
await page.key('j');
await page.key('D');
await until(async () => (await list()).length === 1);
await keyActs('.fa-head .fm-said-undo');
await page.key('u');
await until(async () => (await list()).length === 2);
await until(async () => (await rows()).some((r) => r.startsWith('run')));
await page.key('Escape');
await sleep(200);
const at920 = await chipAt();
check('at 920 wide, the count back in the header after the rule was removed and put back: the reply count has given its room up, and the title shows whole', at920.replies === '' && !at920.cut && at920.says === '10 folded | Show', at920);
check('the count\'s right edge stands the same gap before Pin at every width, folded and shown', gaps[0] > 0 && gaps[0] <= 12 && gaps.every((g) => g === gaps[0]), gaps);
await page.size(1440, 1000);

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=thread

// search-and-jump: Jump, the search view, the marks layers and a channel
// mention in a view's row, in a browser. slk gui serves the page
// to one Chrome, which the test drives by keys, presses and a resting
// pointer and reads by its text, buttons and fields; slk and the fake
// Slack are read by hand beside it.
import assert from 'node:assert/strict';
import { behavior, stays, until } from '../../harness/behavior.mjs';
import { chromeForThisFile } from '../../harness/page.mjs';
import { held, served, shows, threadShown, withDock } from './byhand.mjs';

const chrome = chromeForThisFile();

const NEWEST = 'Reminder: the floor plan is pinned in the lobby.';
const hasButton = async (page, label) => (await page.buttons()).some((b) => b.label === label);
// What the page says of slk moving by itself, and what it offers to go
// on from: nothing, since no key is held when slk moves.
const saidOfSlkMoving = async (page) => [...((await page.text()).match(/Keys held|on its own/g) || []), ...(await page.buttons()).map((b) => b.label).filter((label) => /Go on$/.test(label))];

// ---------- Jump ----------

// Jump's rows for a typed text, top to bottom: [{ name, label, x, y }].
const jumpRows = async (page) =>
  (await page.buttons())
    .filter((b) => /^#\n[^\n]+\nChannels$/.test(b.label))
    .sort((a, b) => a.y - b.y)
    .map((b) => ({ name: b.label.split('\n')[1], label: b.label, x: b.x, y: b.y }));
const namesOf = (rows) => rows.map((row) => row.name).join(', ');
const ID = { general: 'C0GENERAL', launch: 'C0LAUNCH', 'loading-dock': 'C0DOCK', 'roof-deck': 'C0ROOF' };

async function jumpWith(page, typed) {
  await page.key('p', { ctrl: true });
  await page.until(async () => (await page.fields()).some((f) => /^Jump to /.test(f.label) && f.cursor), 'Jump open, with the cursor in its field');
  await page.type(typed);
}

behavior('search-and-jump/jump-row-follows-the-mouse-only-when-it-moves', 'when Jump draws its rows again under a pointer that rests where its second row is, the keyboard\'s row is the first match and Enter opens it; a pointer that moved onto a row takes the keyboard\'s row there, and Enter opens that row', async (t) => {
  const { w, app, r } = await served(t, { workspace: withDock() });
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(NEWEST), '#general');

  // Unproven, the first half: slk keeps the keyboard's row from a pointer
  // at rest in three places (the page's gate takes a mouse event at the
  // pointer's last place for no act of the reader's, the keyboard's row
  // moves only inside an act, and Jump asks whether the pointer moved), so
  // no one change to slk makes this half fail, and nothing here shows that
  // this Chrome sends the page a mouseover at a pointer at rest at all.
  // The second half is the one a mutant shows failing.
  t.diagnostic('unproven: the half on a pointer at rest was never seen to fail (slk guards it in three places, and this Chrome may send no mouseover at a pointer at rest)');
  // The pointer comes to rest on the second row of the rows for "l".
  await jumpWith(page, 'l');
  await page.until(async () => (await jumpRows(page)).length >= 2, 'Jump\'s rows for "l"');
  const rested = (await jumpRows(page))[1];
  await page.hoverButton(rested.label);
  // Other rows are drawn under it: the two channels with a k in their name.
  await page.key('Backspace');
  await page.type('k');
  await page.until(async () => namesOf(await jumpRows(page)).split(', ').sort().join(', ') === 'loading-dock, roof-deck', 'Jump\'s rows for "k": #loading-dock and #roof-deck');
  await w.slack.until(() => w.slack.asked('edge:channels/search').some((q) => JSON.stringify(q.fields).includes('"k"')), 'Slack asked for the channels that match "k", after which Jump draws its rows once more');
  await stays(() => true, 'a moment for Jump to draw Slack\'s answer under the resting pointer', 600);
  const [first, second] = await jumpRows(page);
  assert.ok(second.y === rested.y && second.x === rested.x, `the pointer rests on the second row drawn for "k" (the test needs it so): it rests at ${rested.x},${rested.y} and the row is at ${second.x},${second.y}`);
  // Chrome tells a pointer at rest of what is drawn under it: the same
  // point again, on the row now there.
  await page.hoverButton(second.label);
  await page.key('Enter');
  await until(async () => (await shows(r)) !== 'C0GENERAL', 'slk leaving #general after Enter in Jump');
  assert.equal(await shows(r), ID[first.name], `Enter opened the first match, #${first.name}, not #${second.name}, the row the resting pointer was over`);
  await page.until(async () => !(await page.fields()).some((f) => /^Jump to /.test(f.label)), 'Jump closed once slk opened the row');

  // A pointer that moves onto a row takes the keyboard's row there.
  await jumpWith(page, 'l');
  await page.until(async () => (await jumpRows(page)).length >= 3, 'Jump\'s rows for "l" again');
  const here = await shows(r);
  const target = (await jumpRows(page)).slice(1).find((row) => ID[row.name] !== here && Math.abs(row.y - rested.y) >= 2);
  assert.ok(target, `a row for "l" that is not the first, not the conversation slk shows and not under the pointer: ${namesOf(await jumpRows(page))}`);
  await page.hoverButton(target.label);
  await page.key('Enter');
  await until(async () => (await shows(r)) === ID[target.name], `slk showing #${target.name}: Enter opened the row the pointer moved onto`);
});

// ---------- The search view ----------

// The kiosk with #loading-dock and #roof-deck, and one message that holds
// "kiosk" in each of the four channels.
const kioskEverywhere = () => {
  const k = withDock();
  k.channels[1].messages.push({ from: 'ben', text: 'The kiosk rentals come in a second batch.' });
  k.channels[2].messages.push({ from: 'ben', text: 'The kiosk crates wait at bay two.' });
  k.channels[3].messages.push({ from: 'cleo', text: 'No kiosk goes on the roof deck.' });
  return k;
};
const HITS = [['C0GENERAL', 'The kiosk screens arrive on Thursday.'], ['C0LAUNCH', 'The kiosk rentals come in a second batch.'], ['C0DOCK', 'The kiosk crates wait at bay two.'], ['C0ROOF', 'No kiosk goes on the roof deck.']];
// The conversations of the results the page shows, top to bottom.
const hitsIn = (text) => HITS.filter(([, words]) => text.includes(words)).sort((a, b) => text.indexOf(a[1]) - text.indexOf(b[1])).map(([id]) => id);
const NEWEST_FIRST = ['C0ROOF', 'C0DOCK', 'C0LAUNCH', 'C0GENERAL'];
const SEARCH = '↵\nSearch';
const OPEN_HIT = '↵\nOpen the message';
const counted = (count) => (text) => new RegExp(`(^|\\n)${count}(\\n|$)`).test(text);
const searchField = async (page) => (await page.fields()).find((f) => f.label === 'Search all of Slack');
const viewOpen = (text) => text.includes('Narrow a search with');
// What Slack was asked to search for, in order, answered or not.
const queries = (w) => w.slack.asked('search.messages').map((q) => q.fields.query);

// searchOpen opens the search view from the conversation and empties its
// field.
async function searchOpen(page) {
  await page.key('f', { ctrl: true });
  await page.until(async () => (await searchField(page))?.cursor, 'the search view open, with the cursor in its field');
  for (let n = (await searchField(page)).text.length; n > 0; n--) await page.key('Backspace');
}
// searched opens the view, searches for query and answers the page's
// text once it shows count.
async function searched(page, query, count) {
  await searchOpen(page);
  await page.type(query);
  await page.key('Enter');
  return page.until(counted(count), `"${count}" for "${query}"`);
}
// kioskSearched is a served slk on #general whose page shows the four
// results for "kiosk", the newest first.
async function kioskSearched(t) {
  const s = await served(t, { workspace: kioskEverywhere() });
  const page = await chrome.open(s.w, s.app);
  await page.until((text) => text.includes(NEWEST), '#general');
  assert.deepEqual(hitsIn(await searched(page, 'kiosk', '4 results')), NEWEST_FIRST, 'the four results for "kiosk", the newest first');
  return { ...s, page };
}

behavior('search-and-jump/search-keys', 'in the search view\'s results ↓, Ctrl+N and Ctrl+J move the keyboard\'s result one down and ↑, Ctrl+P and Ctrl+K one up, and they stop at the last and the first result: Enter then opens the result they stopped on, slk answers that one act and no other, and the view closes', async (t) => {
  const { r, page } = await kioskSearched(t);
  await page.key('Escape');
  await page.until((text) => !viewOpen(text), 'the search view closed by Esc');
  const down = { key: 'ArrowDown' };
  const up = { key: 'ArrowUp' };
  const ctrl = (key) => ({ key, ctrl: true });
  const cases = [
    { keys: [down, ctrl('n')], at: 2, what: 'ArrowDown and Ctrl+N, each one result down' },
    { keys: [down, down, down, down, down], at: 3, what: 'five ArrowDown, which stop at the last result' },
    { keys: [ctrl('j'), ctrl('j'), ctrl('k')], at: 1, what: 'Ctrl+J twice and Ctrl+K once' },
    { keys: [down, down, up, up, up, up], at: 0, what: 'two ArrowDown and four ArrowUp, which stop at the first result' },
    { keys: [ctrl('n'), ctrl('n'), ctrl('n'), ctrl('p'), ctrl('p')], at: 1, what: 'Ctrl+N three times and Ctrl+P twice' },
  ];
  for (const { keys, at, what } of cases) {
    await searched(page, 'kiosk', '4 results');
    assert.ok(await hasButton(page, OPEN_HIT), 'with results shown the key line offers to open the message');
    const answered = (await r.outcomes()).length;
    for (const { key, ctrl: withCtrl } of keys) await page.key(key, { ctrl: !!withCtrl });
    assert.ok(viewOpen(await page.text()) && (await searchField(page))?.cursor, `the search view still open with the cursor in its field after ${what}`);
    await page.key('Enter');
    await until(async () => (await shows(r)) === NEWEST_FIRST[at], `slk showing ${NEWEST_FIRST[at]}, result ${at + 1} of 4, after ${what}`).catch(async (err) => {
      throw new Error(`${err.message}\nslk shows ${await shows(r)}; the page shows:\n${(await page.text()).replace(/\n{2,}/g, '\n').slice(-900)}`);
    });
    await page.until((text) => !viewOpen(text), 'the search view closed once slk opened the result');
    await stays(async () => (await r.outcomes()).length === answered + 1, `slk answered one act, the open of the result, and no other after ${what}`, 500);
  }
});

behavior('search-and-jump/search-results-name-the-query-they-are-for', 'once the field is changed with no Enter, the search view\'s count names the query its results are for ("4 results for “kiosk”"), the key line goes back to Search, and Enter searches Slack for the new text and opens no result; results that arrive after the field was changed show under their own query\'s name the same way; Enter opens a result only when the results are for the text in the field', async (t) => {
  const { w, r, page } = await kioskSearched(t);
  const answered = (await r.outcomes()).length;
  const nothingOpened = (what) => stays(async () => (await r.outcomes()).length === answered && (await shows(r)) === 'C0GENERAL', what, 600);

  // The field changed, no Enter.
  await page.type(' second');
  await page.until(counted('4 results for “kiosk”'), 'the count naming its query once the field holds another text: 4 results for “kiosk”');
  assert.ok((await hasButton(page, SEARCH)) && !(await hasButton(page, OPEN_HIT)), 'the key line back to Search, with no result to open, once the field changed');
  await page.key('Enter');
  await page.until(counted('1 result'), '1 result, for the new text');
  assert.deepEqual(queries(w), ['kiosk', 'kiosk second'], 'Enter searched Slack for the new text');
  await nothingOpened('no result opened by Enter on a field changed since its results');

  // Results that arrive after the field was changed.
  const slack = held(t);
  await w.slack.adjust('search.messages', async (standard) => {
    await slack.back;
    return standard;
  });
  for (let n = ' second'.length; n > 0; n--) await page.key('Backspace');
  await page.until(counted('1 result for “kiosk second”'), 'the count naming the query of the one result: 1 result for “kiosk second”');
  await page.key('Enter');
  await w.slack.until(() => queries(w).length === 3, 'Slack asked to search for "kiosk" again');
  await page.until(counted('Searching…'), 'the count saying Searching… while Slack has not answered');
  await page.type(' crates');
  slack.letGo();
  await page.until(counted('4 results for “kiosk”'), 'the results for "kiosk", arrived under a field that holds "kiosk crates", named for their query: 4 results for “kiosk”');
  assert.ok((await hasButton(page, SEARCH)) && !(await hasButton(page, OPEN_HIT)), 'the key line offers Search, and no result to open, for results that arrived after the field changed');
  await page.key('Enter');
  await page.until(counted('1 result'), '1 result, for "kiosk crates"');
  assert.deepEqual(queries(w), ['kiosk', 'kiosk second', 'kiosk', 'kiosk crates'], 'Enter searched Slack for the text in the field, where the results were for another');
  await nothingOpened('no result opened by Enter under results that arrived after the field changed');

  // The results are the field's: Enter opens one.
  await page.key('Enter');
  await until(async () => (await shows(r)) === 'C0DOCK', 'slk showing #loading-dock, the result found for "kiosk crates"');
});

behavior('search-and-jump/results-are-not-acted-on-before-they-answer-the-text', 'in the search view, with results for "kiosk" shown and a search for "kiosk second" on its way, Enter asks Slack for nothing more and opens none of the results left from the earlier text, and the count says Searching…; once Slack has answered, Enter opens the result found for "kiosk second"', async (t) => {
  const { w, r, page } = await kioskSearched(t);
  const answered = (await r.outcomes()).length;
  const slack = held(t);
  await w.slack.adjust('search.messages', async (standard) => {
    await slack.back;
    return standard;
  });
  await page.type(' second');
  await page.key('Enter');
  await w.slack.until(() => queries(w).length === 2, 'Slack asked to search for "kiosk second"');
  await page.until(counted('Searching…'), 'the count saying Searching… while Slack has not answered');
  await page.key('Enter');
  await page.key('Enter');
  await stays(async () => queries(w).length === 2 && (await r.outcomes()).length === answered && (await shows(r)) === 'C0GENERAL' && counted('Searching…')(await page.text()), 'nothing more asked of Slack, no result opened and the count still Searching… after Enter twice while the search is on its way', 1000);
  slack.letGo();
  await page.until(counted('1 result'), '1 result once Slack answered');
  assert.deepEqual(hitsIn(await page.text()), ['C0LAUNCH'], 'the one result is the message found for "kiosk second"');
  await page.key('Enter');
  await until(async () => (await shows(r)) === 'C0LAUNCH', 'slk showing #launch: Enter opened the result found for the text in the field');
  assert.deepEqual(queries(w), ['kiosk', 'kiosk second'], 'Slack was asked for each text once');
});

// ---------- A channel mention outside the two columns ----------

behavior('search-and-jump/a-mention-outside-the-two-columns-does-nothing', 'a click on a channel mention in a row of the Threads view opens the row\'s thread, as a click on the row does, and does not take slk to the channel the mention names', async (t) => {
  const data = withDock();
  data.channels[0].messages.push({ from: 'cleo', text: 'The stand goes to <#C0LAUNCH|launch> first.', replies: [{ from: 'ana', text: 'Noted, I will tell the crew.' }] });
  const { w, app, r, general } = await served(t, { workspace: data });
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(NEWEST), '#general');
  const parent = w.workspace.history('general').find((m) => m.text.includes('The stand goes to'));
  const mentions = async () => (await page.buttons()).filter((b) => b.label === '#launch').length;

  await page.press('Threads');
  await page.until(async (text) => text.includes('Noted, I will tell the crew.') || (text.includes('The stand goes to') && !text.includes(NEWEST)), 'the Threads view over the conversation, with the thread\'s row');
  await page.until(async () => (await mentions()) === 1, 'the mention in the row, the one #launch on screen').catch(async (err) => {
    throw new Error(`${err.message}\n${await mentions()} buttons labelled #launch are on screen.`);
  });
  const answered = (await r.outcomes()).length;
  await page.press('#launch');
  await until(() => threadShown(r, general, parent), 'the thread of the row open in slk after a click on the mention in the row');
  // slk keeps the Threads view, with the thread beside it.
  await stays(async () => (await shows(r)) !== 'C0LAUNCH' && (await r.outcomes()).length === answered + 1 && !(await page.text()).includes('Launch checklist is ready for review.'), 'slk and the page not on #launch, the channel the mention names, with one act answered (the row\'s open) and none for the mention', 1000).catch(async (err) => {
    throw new Error(`${err.message}\nslk shows ${(await shows(r)) || 'no conversation\'s box'}; it answered ${(await r.outcomes()).length - answered} acts since the click: ${(await r.outcomes()).slice(answered).map((o) => `${o.state} ${o.reason}`).join('; ')}`);
  });
});

// ---------- The marks layers ----------

behavior('search-and-jump/marks-layers-when-slk-moves-under-them', 'when slk shows another conversation while the page waits for a letter to mark a message, the wait ends with its message: the page says "Not marked." and nothing of slk moving, a letter pressed then sets no mark, and \' opens the marks list at once, where a mark\'s letter jumps to the mark; when slk shows another conversation under the open marks list, the page says nothing, the list stays open, and a mark\'s letter there jumps to the mark', async (t) => {
  const { w, app, r, general, launch } = await served(t);
  const marked = w.workspace.history('general').find((m) => m.text === 'The kiosk screens arrive on Thursday.');
  await r.settled(await r.act({ type: 'set-mark', channel: general.id, message: marked.ts, letter: 'b' }), 'mark b set on a message of #general');
  const page = await chrome.open(w, app);
  await page.until((text) => text.includes(NEWEST), '#general');
  const listOpen = () => hasButton(page, 'Delete mark b');
  const waits = async (text) => text.includes('Mark until slk quits') && (await hasButton(page, 'Esc\nCancel'));
  const kept = async () => (await w.cache('SELECT letter FROM marks ORDER BY letter')).map((row) => row.letter).join('');
  const slkMoves = async (channel, words) => {
    await r.settled(await r.act({ type: 'open-conversation', channel: channel.id }), `slk showing #${channel.name} on its own`);
    await page.until((text) => text.includes(words), `#${channel.name} on the page`);
  };
  const jumped = async (what) => {
    await until(async () => (await shows(r)) === general.id, `slk showing #general, where mark b is, ${what}`);
    await page.until(async () => !(await listOpen()), 'the marks list closed by the jump');
  };

  // The wait for a letter to mark a message with.
  await page.key('k');
  await page.until(() => hasButton(page, 'React…'), 'the newest message selected');
  await page.key('m');
  await page.until(waits, 'the page waiting for a mark\'s letter');
  await slkMoves(launch, 'Launch checklist is ready for review.');
  // The wait ended when slk moved: the message it would mark is gone.
  await page.until(async (text) => text.includes('Not marked.') && !(await waits(text)), '"Not marked." and no wait for a letter, once slk showed another conversation under the wait');
  assert.deepEqual(await saidOfSlkMoving(page), [], 'the page says nothing of slk moving under the wait for a letter');
  const answered = (await r.outcomes()).length;
  await page.key('W');
  await stays(async () => (await kept()) === '' && (await r.outcomes()).length === answered && (await shows(r)) === launch.id, 'no mark set and nothing sent to slk by a letter after slk moved under the wait for it', 1000);
  // His next key is his: ' opens the marks list, with nothing to go on from first.
  await page.key('\'');
  await page.until(() => listOpen(), 'the marks list open, with mark b, by the \' that follows slk\'s move');
  await page.key('b');
  await jumped('from the marks list he opened after slk moved');

  // The marks list.
  await page.key('\'');
  await page.until(() => listOpen(), 'the marks list open again');
  await slkMoves(launch, 'Launch checklist is ready for review.');
  await stays(async () => (await listOpen()) && (await saidOfSlkMoving(page)).length === 0, 'the marks list still open, and nothing said of slk moving under it', 1000);
  await page.key('b');
  await jumped('from the marks list slk had moved under');
});

// The letters of the marks slk holds, the page's list read anew.
async function lettersOf(r) {
  await r.settled(await r.act({ type: 'marks-list' }), 'the marks list read');
  return [...(await r.part('marks')).matchAll(/<i data-letter="([^"]*)"/g)].map(([, letter]) => letter).join('');
}

// deadWait brings the page to a wait for a mark's letter that the window
// ended: the oldest of nine messages of #general selected, m pressed, and
// the window then made so low that the message is off screen and the page
// has said "Not marked.". It comes back at once, because the page takes
// the letter that follows within three seconds as meant for the wait;
// wasDead holds the rest of what the test needs, after that letter.
async function deadWait(t) {
  const data = withDock();
  for (const n of ['one', 'two', 'three', 'four', 'five', 'six']) data.channels[0].messages.push({ from: 'ben', text: `Crate ${n} is on the lift.` });
  const { w, app, r } = await served(t, { workspace: data });
  const page = await chrome.open(w, app);
  // The file's Chrome keeps the size its last test left it at.
  await page.size(1400, 900);
  await page.until((text) => text.includes('Crate six is on the lift.'), '#general, to its newest message');
  const selected = async () => (await page.buttons()).some((b) => b.label === 'React…' && (b.near || '').includes('The kiosk screens arrive on Thursday.'));
  const writing = async () => (await page.fields()).some((f) => f.label === 'Message #general' && f.cursor);
  // k selects the newest message, then steps up: nine messages, so the oldest.
  for (let n = 0; n < 9; n++) await page.key('k');
  await page.until(() => selected(), 'the oldest message selected and on screen, with its buttons');
  await page.key('m');
  await page.until(async (text) => text.includes('Mark until slk quits') && (await hasButton(page, 'Esc\nCancel')), 'the page waiting for a mark\'s letter');

  await page.size(1400, 300);
  await page.until((text) => text.includes('Not marked.'), '"Not marked." once the message left the screen in the lower window').catch(async (err) => {
    throw new Error(`${err.message}\nThe selected message is ${(await selected()) ? 'still on screen' : 'off screen'} in the lower window.`);
  });
  const wasDead = async () => {
    assert.ok(!(await selected()), 'the message is off screen in the lower window (the test needs it so)');
    assert.ok(!(await hasButton(page, 'Esc\nCancel')), 'the wait is over: the key line offers no Cancel');
    assert.ok((await page.text()).split('Not marked.').length - 1 <= 1, 'the page did not say "Not marked." twice');
    assert.deepEqual(await saidOfSlkMoving(page), [], 'the page says nothing of slk moving: slk showed nothing else');
  };
  return { w, app, r, page, writing, wasDead };
}

behavior('search-and-jump/mark-wait-ends-when-what-it-marks-is-gone', 'a wait for a mark\'s letter on a message ends once the window is made so low that the message is off screen: the page says "Not marked." and nothing of slk moving, the letter pressed next sets no mark and is not taken as the conversation\'s key of that letter (i opens no box), and the same letter pressed again is the conversation\'s key, with nothing to go on from first', async (t) => {
  const { r, page, writing, wasDead } = await deadWait(t);
  const answered = (await r.outcomes()).length;
  await page.key('i');
  await stays(async () => !(await writing()) && (await r.outcomes()).length === answered, 'no box opened and nothing sent to slk by the letter that follows a dead wait', 800);
  await wasDead();
  await page.key('i');
  await page.until(() => writing(), 'the cursor in #general\'s box: the same letter is the conversation\'s key again');
  assert.equal(await lettersOf(r), '', 'no mark is set');
});

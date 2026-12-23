// Section 8 of the catalogue: opening a link in a new herdr tab or pane.
import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { connected, herdrFor, inFront, inPane, linkTo, openChannel, openThread, threadLink } from './herdr.mjs';
import { withAgent } from './workspace.mjs';

const LINKS = () => ({ id: 'C0LINKS', name: 'links', messages: [{ from: 'ben', text: 'Links to keep at hand.' }] });

// started is a slk in a herdr pane with #links open and its newest message
// selected. write(say, at, w) posts the channel's messages before slk
// starts: say(text) is ben posting, at the links to three places.
async function started(t, write) {
  const w = await world(t, { workspace: withAgent({ channels: [LINKS()] }) });
  const at = {
    delivery: threadLink(w, 'general', w.workspace.history('general')[1].ts),
    checklist: linkTo(w, 'launch', w.workspace.history('launch')[0].ts),
    printer: threadLink(w, 'agents', w.workspace.history('agents')[0].ts),
  };
  await write((text, more = {}) => w.workspace.post('links', { from: 'ben', text, ...more }), at, w);
  const herdr = await herdrFor(w);
  const tui = await w.terminal();
  await connected(tui);
  await herdr.subscribed();
  await openChannel(tui, 'links');
  const typed = () => herdr.sent('pane.send_input').map((r) => r.params);
  // toast waits for words on the screen, and then for them to go.
  const toast = async (words) => {
    await tui.until((s) => s.includes(words), `"${words}"`);
    await tui.until((s) => !s.includes(words), `"${words}" gone again`);
  };
  return { w, herdr, tui, at, typed, toast };
}

// The line slk types into a new shell for a plain link.
const line = (link) => `slk '${link}'`;
// The picker's rows on the screen: their marks, top to bottom.
const marks = (screen) => [...screen.matchAll(/\[( |x)\] /g)].map((m) => m[1]);
// The rows of a picker: the lines between its title and its foot, without the box.
const rowsOf = (screen) => {
  const lines = screen.split('\n').map((l) => l.replace(/[│╭╮╰╯]/g, '').trim());
  const title = lines.findIndex((l) => l.startsWith('Open link'));
  const foot = lines.findIndex((l, i) => i > title && l.startsWith('/ filter'));
  return title < 0 || foot < 0 ? [] : lines.slice(title + 1, foot).filter(Boolean);
};

behavior('herdr/O-opens-link-in-new-tab', 'O on a message with one Slack link asks herdr for a new tab in slk\'s workspace, named after the link\'s conversation and taking focus, marks the new tab\'s pane as named by slk, waits up to three seconds for the new shell to print something and goes on when it prints nothing, then types the open command, the link and Enter into the new tab; a slk that was given no workspace id asks herdr for no tab and opens the link in itself', async (t) => {
  const { w, herdr, tui, at, typed } = await started(t, async (say, at) => {
    await say(`The checklist: <${at.checklist}>`);
  });
  // What slk asks herdr for one tab, in order, each without its seq.
  const steps = (pane) => herdr.requests.filter((r) => r.method === 'tab.create' || (['pane.report_metadata', 'pane.wait_for_output', 'pane.send_input'].includes(r.method) && r.params.pane_id === pane)).map(({ method, params: { seq, ...params } }) => [method, params]);

  await tui.keys('O');
  await herdr.until(() => typed().length === 1, 'the open command typed into the new tab');
  assert.deepEqual(steps('p_new1'), [
    ['tab.create', { workspace_id: 'w_1', label: 'launch', focus: true }],
    ['pane.report_metadata', { pane_id: 'p_new1', source: 'slk', tokens: { slk_tab_label: 'launch' } }],
    ['pane.wait_for_output', { pane_id: 'p_new1', source: 'visible', match: { type: 'regex', value: '\\S' }, timeout_ms: 3000 }],
    ['pane.send_input', { pane_id: 'p_new1', text: line(at.checklist), keys: ['Enter'] }],
  ], 'a focused tab in slk\'s workspace named after the link\'s conversation, its pane marked as named by slk, a wait of up to three seconds for the new shell to print something, then the open command, the link and Enter');
  assert.equal(herdr.sent('pane.split').length, 0, 'no pane is split');

  // A shell that prints nothing in the three seconds: slk types all the same.
  herdr.answer('pane.wait_for_output', () => ({ error: { code: 'timeout', message: 'timed out waiting for output' } }));
  await tui.keys('O');
  await herdr.until(() => typed().length === 2, 'the open command typed into a tab whose shell printed nothing in time');
  assert.deepEqual(typed()[1], { pane_id: 'p_new2', text: line(at.checklist), keys: ['Enter'] }, 'the line is typed also when the new shell printed nothing');

  // A slk that was given no workspace id: O opens the link in this slk.
  const bare = await inPane(w, herdr, 'p_bare', { env: { HERDR_WORKSPACE_ID: '' } });
  await openChannel(bare, 'links');
  const tabs = herdr.sent('tab.create').length;
  await bare.keys('O');
  await bare.until((s) => inFront(s, 'launch'), 'the link opened in the slk that knows no workspace id: #launch in front');
  await stays(() => herdr.sent('tab.create').length === tabs, 'herdr asked for no tab by a slk that knows no workspace id', 1000);
});

behavior('herdr/outside-herdr-O-opens-in-place', 'outside herdr O and alt+o behave as o does: every link of the message is offered, the web link and the slack:// link among them, in a picker with no marks, and the chosen link opens in this slk; the one difference is a link to a message with no replies, whose thread O and alt+o open where o selects the message in its conversation', async (t) => {
  const w = await world(t, { workspace: withAgent({ channels: [LINKS()] }) });
  const alone = w.workspace.history('launch')[0];
  const checklist = linkTo(w, 'launch', alone.ts);
  const delivery = threadLink(w, 'general', w.workspace.history('general')[1].ts);
  await w.workspace.post('links', { from: 'ben', text: `Four to read: <${checklist}>, <https://example.com/kiosk/map>, <slack://channel?team=T0KIOSK&id=C0GENERAL> and <${delivery}>.` });
  const tui = await w.terminal();
  await connected(tui);
  await openChannel(tui, 'links');

  for (const [key, opensThread] of [['O', true], ['M-o', true], ['o', false]]) {
    await tui.keys(key);
    const picker = await tui.until((s) => rowsOf(s).length > 0, `the picker of ${key}`);
    assert.ok(!picker.includes('Open link in herdr') && marks(picker).length === 0, `the picker of ${key} outside herdr names no herdr and has no marks:\n${picker}`);
    const rows = rowsOf(picker);
    assert.ok(rows.length === 4 && rows.some((row) => row.includes('example.com/kiosk/map')) && rows.some((row) => row.includes('slack://channel')), `every link of the message is offered by ${key}, the web link and the slack:// link among them:\n${rows.join('\n')}`);
    // The first row: the link to a message of #launch that has no replies.
    await tui.keys('Enter');
    await tui.until((s) => inFront(s, 'launch') && s.includes(alone.text.slice(0, 20)), `the link chosen from the picker of ${key} opened in this slk: #launch in front`);
    if (opensThread) await tui.until((s) => s.includes('› Thread') && s.includes('No replies yet'), `the thread of the linked message, which has no replies, opened by ${key}`);
    else await stays(async () => !(await tui.screen()).includes('› Thread'), 'no thread opened by o for a linked message with no replies', 1000);
    if (opensThread) {
      await tui.keys('Escape');
      await tui.until((s) => !s.includes('› Thread'), 'the thread closed by Escape');
    }
    await openChannel(tui, 'links');
  }
});

behavior('herdr/alt-o-opens-link-in-pane-to-the-right', 'alt+o on a message with one Slack link, in the conversation or on a reply in the thread panel, asks herdr to split slk\'s own pane to the right, naming the pane\'s current id, with focus, and types the open command and the link into the new pane', async (t) => {
  const { herdr, tui, at, typed } = await started(t, async (say, at) => {
    const root = await say('Where is the checklist?');
    await say(`It is here: <${at.checklist}>`, { thread: root.ts });
    await say(`The delivery thread: <${at.delivery}>`);
  });
  const splits = () => herdr.sent('pane.split').map((r) => r.params);

  await tui.keys('M-o');
  await herdr.until(() => typed().length === 1, 'the open command typed into the new pane');
  assert.deepEqual(splits(), [{ target_pane_id: 'p_1', direction: 'right', focus: true }], 'slk\'s own pane split to the right, the new pane taking focus');
  assert.deepEqual(typed()[0], { pane_id: 'p_new1', text: line(at.delivery), keys: ['Enter'] }, 'the open command, the link and Enter typed into the new pane');
  assert.equal(herdr.sent('tab.create').length, 0, 'no tab is made');

  // On a reply in the thread panel.
  await tui.keys('k');
  await openThread(tui);
  await tui.until((s) => s.includes('It is here:'), 'the reply with the link in the thread\'s side');
  await tui.keys('j');
  await tui.keys('M-o');
  await herdr.until(() => typed().length === 2, 'the open command typed for the reply\'s link');
  assert.deepEqual([splits()[1].target_pane_id, typed()[1].text], ['p_1', line(at.checklist)], 'the reply\'s link, in a pane split from slk\'s own');

  // The pane was moved: the split names the id it has now.
  herdr.moved({ pane: 'p_5', tab: 't_5', workspace: 'w_5' });
  await herdr.until(() => herdr.sent('workspace.get').some((r) => r.params.workspace_id === 'w_5'), 'slk asking for the workspace its pane moved to');
  await tui.keys('M-o');
  await herdr.until(() => typed().length === 3, 'the open command typed after the pane moved');
  assert.equal(splits()[2].target_pane_id, 'p_5', 'the split names the pane\'s current id');
});

behavior('herdr/link-typed-as-one-quoted-word', 'the line slk types into a new tab\'s or pane\'s shell is the open command, a space and the link inside single quotes, every single quote of the link written so that a shell reads the line as the open command and exactly one more word, the link: nothing in the link ends the word and starts a second command', async (t) => {
  // Two links a shell would take apart, if it could: the first ends the
  // quote and runs a command of its own, the second tries the other ways.
  const marker = '/tmp/typed-by-the-link';
  const hostile = (at) => [
    `${at.checklist}?note=it's';touch ${marker};echo 'done`,
    `${at.delivery}&from=$(touch ${marker})\`touch ${marker}\`"a;b"\\'#';touch ${marker};'`,
  ];
  const { w, herdr, tui, at, typed } = await started(t, async (say, at) => {
    for (const link of hostile(at)) await say(`please look: <${link}>`);
  });
  const links = hostile(at);

  // The newest message's link in a pane, the one above it in a tab.
  await tui.keys('M-o');
  await herdr.until(() => typed().length === 1, 'the line typed into the new pane');
  await tui.keys('k');
  await tui.keys('O');
  await herdr.until(() => typed().length === 2, 'the line typed into the new tab');

  for (const [i, link] of [[0, links[1]], [1, links[0]]]) {
    const text = typed()[i].text;
    // A POSIX shell splits the line into words, and prints each on its own between marks.
    const script = `${w.paths.work}/typed-${i}.sh`;
    await w.write(script, `set -- ${text}\nprintf '%s\\036' "$@"\n`);
    const split = await w.exec(['sh', script], { allowFail: true });
    assert.equal(split.code, 0, `a shell reads the typed line (${text}): ${split.stderr}`);
    assert.deepEqual(split.stdout.split('\x1e').slice(0, -1), ['slk', link], 'a shell splits the typed line into the open command and exactly one more word, equal to the link');
  }
  const ran = await w.exec(['ls', marker], { allowFail: true });
  assert.notEqual(ran.code, 0, 'no command of the link\'s ran when the shell read the line');
});

behavior('herdr/only-slk-links-open-in-herdr', 'O and alt+o offer only a message\'s https links to a message of the Slack workspace: web links and slack:// links are left out; with links but none of that kind slk says "No slk-openable links in message", with no link at all "No links in message", and herdr is asked for nothing', async (t) => {
  const { herdr, tui, at, typed, toast } = await started(t, async (say, at) => {
    await say('No link in this one at all.');
    await say('The manual is at <https://example.com/kiosk/manual> and the plan at <https://kiosk-behavior.slack.com/files/U0BEN/F0PLAN/plan.pdf>.');
    await say(`One of each: <https://example.com/kiosk/map>, <slack://channel?team=T0KIOSK&id=C0LAUNCH> and <${at.checklist}>.`);
    await say(`Two of ours: <https://example.com/kiosk/faq>, <${at.delivery}>, <slack://channel?team=T0KIOSK&id=C0GENERAL> and <${at.printer}>.`);
  });
  const asked = () => herdr.of('tab.create', 'pane.split').length;

  // Four links, two of them Slack's: the picker offers those two.
  for (const [key, title] of [['O', 'Open link in herdr tab'], ['M-o', 'Open link in herdr pane']]) {
    await tui.keys(key);
    const picker = await tui.until((s) => s.includes(title), `the picker "${title}"`);
    const rows = picker.split('\n').filter((l) => /\[( |x)\] /.test(l));
    assert.equal(rows.length, 2, `the picker offers two of the message's four links:\n${picker}`);
    assert.ok(!rows.some((row) => row.includes('example.com') || row.includes('slack:')), `the web link and the slack:// link are left out:\n${rows.join('\n')}`);
    // Every row opened: the two are the Slack links.
    const before = typed().length;
    await tui.keys('a');
    await tui.keys('Enter');
    await herdr.until(() => typed().length === before + 2, 'both rows of the picker opened');
    assert.deepEqual(typed().slice(before).map((p) => p.text), [line(at.delivery), line(at.printer)], 'the links offered are the two https links to messages of the workspace');
    await tui.until((s) => !s.includes(title) && !s.includes('Opened 2 herdr'), 'the picker closed and its toast gone');
  }

  // Three links, one of them Slack's: it opens at once.
  await tui.keys('k');
  await tui.keys('O');
  await herdr.until(() => typed().length === 5, 'the one Slack link of the message opened in a tab, with no picker');
  assert.equal(typed()[4].text, line(at.checklist), 'the link typed is the Slack link');

  // Web links alone, then no link.
  await tui.keys('k');
  for (const key of ['O', 'M-o']) {
    await tui.keys(key);
    await toast('No slk-openable links in message');
  }
  await tui.keys('k');
  for (const key of ['O', 'M-o']) {
    await tui.keys(key);
    await toast('No links in message');
  }
  assert.equal(asked(), 5, 'herdr was asked for nothing by the messages without a Slack link');
});

behavior('herdr/picker-for-several-links', 'O or alt+o on a message with several Slack links opens a picker titled "Open link in herdr tab" or "... pane": Enter with nothing marked opens the row under the cursor, focused; space marks a row and a marks or clears all; Enter with rows marked opens every marked link in the list\'s order, none taking focus, each pane split to the right of the one opened before it, and says how many were opened; Escape forgets the marks, and a later plain o opens its link in this slk', async (t) => {
  const { herdr, tui, at, typed, toast } = await started(t, async (say, at) => {
    await say(`Three to read: <${at.delivery}>, <${at.checklist}> and <${at.printer}>.`);
  });
  const tabs = () => herdr.sent('tab.create').map((r) => r.params.focus);
  const splits = () => herdr.sent('pane.split').map((r) => [r.params.target_pane_id, r.params.focus]);
  const picker = (title) => tui.until((s) => s.includes(title) && marks(s).length === 3, `the picker "${title}" with its three rows`);

  // Enter with nothing marked: the row under the cursor, focused.
  await tui.keys('O');
  assert.deepEqual(marks(await picker('Open link in herdr tab')), [' ', ' ', ' '], 'no row is marked at first');
  await tui.keys('j');
  await tui.keys('Enter');
  await herdr.until(() => typed().length === 1, 'the row under the cursor opened');
  assert.deepEqual([tabs(), typed()[0].text], [[true], line(at.checklist)], 'Enter with nothing marked opens the row under the cursor in a tab that takes focus');

  // Space marks: the first and the third, opened in the list's order, none focused.
  await tui.keys('O');
  await picker('Open link in herdr tab');
  await tui.keys('j');
  await tui.keys('j');
  await tui.keys('Space');
  await tui.keys('k');
  await tui.keys('k');
  await tui.keys('Space');
  await tui.until((s) => marks(s).join('') === 'x x', 'the first and the third row marked');
  await tui.keys('Enter');
  await toast('Opened 2 herdr tabs');
  assert.deepEqual([tabs().slice(1), typed().slice(1).map((p) => p.text)], [[false, false], [line(at.delivery), line(at.printer)]], 'the marked links opened in the order of the list, no tab taking focus');

  // a marks all, a again clears all, a third time marks all: three panes in a row.
  await tui.keys('M-o');
  await picker('Open link in herdr pane');
  await tui.keys('a');
  await tui.until((s) => marks(s).join('') === 'xxx', 'every row marked by a');
  await tui.keys('a');
  await tui.until((s) => marks(s).join('') === '   ', 'every mark cleared by a second a');
  await tui.keys('a');
  await tui.until((s) => marks(s).join('') === 'xxx', 'every row marked again');
  await tui.keys('Enter');
  await toast('Opened 3 herdr panes');
  const made = herdr.sent('pane.send_input').slice(3).map((r) => r.params.pane_id);
  assert.deepEqual(splits(), [['p_1', false], [made[0], false], [made[1], false]], 'each pane is split to the right of the one opened before it, none taking focus');
  assert.deepEqual(typed().slice(3).map((p) => p.text), [at.delivery, at.checklist, at.printer].map(line), 'every marked link, each once, in the list\'s order');

  // Escape forgets the marks.
  await tui.keys('O');
  await picker('Open link in herdr tab');
  await tui.keys('Space');
  await tui.until((s) => marks(s).join('') === 'x  ', 'a row marked');
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('Open link in herdr tab'), 'the picker closed by Escape');
  await tui.keys('O');
  assert.deepEqual(marks(await picker('Open link in herdr tab')), [' ', ' ', ' '], 'the marks are forgotten when the picker opens again');
  await tui.keys('Escape');
  await tui.until((s) => !s.includes('Open link in herdr tab'), 'the picker closed again');

  // A later plain o: a picker with no marks, and the link opens in this slk.
  const before = herdr.of('tab.create', 'pane.split').length;
  await tui.keys('o');
  const plain = await tui.until((s) => s.includes('Open link') && s.includes('LINKS'), 'the picker of a plain o');
  assert.ok(!plain.includes('Open link in herdr') && marks(plain).length === 0, `the picker of a plain o has no marks and names no herdr:\n${plain}`);
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => inFront(s, 'launch'), 'the link opened in this slk: #launch in front');
  await stays(() => herdr.of('tab.create', 'pane.split').length === before, 'herdr asked for no tab and no pane by the plain o', 1000);
});

behavior('herdr/partial-batch-says-how-many-opened', 'when herdr fails on some of several links slk says "Opened k of N herdr tabs" (or panes), and the next pane is split from the last one that did open; a single link that fails says "Failed to open herdr tab" (or pane)', async (t) => {
  const { herdr, tui, toast } = await started(t, async (say, at) => {
    await say(`The checklist alone: <${at.checklist}>`);
    await say(`Three to read: <${at.delivery}>, <${at.checklist}> and <${at.printer}>.`);
  });
  const refuse = { error: { code: 'internal', message: 'no room for another' } };
  const allMarked = async (key, title) => {
    await tui.keys(key);
    await tui.until((s) => s.includes(title) && marks(s).length === 3, `the picker "${title}"`);
    await tui.keys('a');
    await tui.until((s) => marks(s).join('') === 'xxx', 'every row marked');
    await tui.keys('Enter');
  };

  // herdr refuses the second of three tabs.
  let tabs = 0;
  herdr.answer('tab.create', ({ workspace_id }) => (++tabs === 2 ? refuse : { tab: { tab_id: `t_made${tabs}`, workspace_id }, root_pane: { pane_id: `p_made${tabs}` } }));
  await allMarked('O', 'Open link in herdr tab');
  await toast('Opened 2 of 3 herdr tabs');

  // herdr refuses the second of three panes: the third is split from the first.
  let panes = 0;
  herdr.answer('pane.split', () => (++panes === 2 ? refuse : { pane: { pane_id: `p_split${panes}` } }));
  await allMarked('M-o', 'Open link in herdr pane');
  await toast('Opened 2 of 3 herdr panes');
  assert.deepEqual(herdr.sent('pane.split').map((r) => r.params.target_pane_id), ['p_1', 'p_split1', 'p_split1'], 'the pane after the one that failed is split from the last pane that did open');

  // One link, and herdr refuses.
  herdr.answer('tab.create', () => refuse);
  herdr.answer('pane.split', () => refuse);
  await tui.keys('k');
  await tui.keys('O');
  await toast('Failed to open herdr tab');
  await tui.keys('M-o');
  await toast('Failed to open herdr pane');
});

behavior('herdr/failed-open-leaves-nothing-behind', 'when herdr refuses to make the tab or pane nothing is typed anywhere; when it makes it and then refuses the typing slk closes the tab or pane it just made; in both cases the reader is told the open failed', async (t) => {
  const { herdr, tui, typed, toast } = await started(t, async (say, at) => {
    await say(`The checklist alone: <${at.checklist}>`);
  });
  const refuse = { error: { code: 'internal', message: 'not today' } };

  // herdr makes the tab, then refuses the typing: the tab is closed again.
  herdr.answer('pane.send_input', () => refuse);
  await tui.keys('O');
  await toast('Failed to open herdr tab');
  const tab = herdr.sent('tab.create').length;
  assert.equal(tab, 1);
  await herdr.until(() => herdr.sent('tab.close').length === 1, 'tab.close for the tab slk made and could not type into');
  assert.equal([...herdr.tabs.keys()].filter((id) => id.startsWith('t_new')).length, 0, 'the tab slk made is closed: no empty shell is left');
  assert.equal(typed().length, 1, 'the typing was tried once');

  // The same for a pane.
  await tui.keys('M-o');
  await toast('Failed to open herdr pane');
  await herdr.until(() => herdr.sent('pane.close').length === 1, 'pane.close for the pane slk made and could not type into');
  assert.deepEqual([...herdr.panes.keys()].filter((id) => id.startsWith('p_new')), ['p_new1'], 'the pane slk split off is closed, and only the closed tab\'s pane is left in the model');

  // herdr refuses to make the tab, then the pane: nothing is typed anywhere.
  const before = typed().length;
  herdr.answer('tab.create', () => refuse);
  herdr.answer('pane.split', () => refuse);
  await tui.keys('O');
  await toast('Failed to open herdr tab');
  await tui.keys('M-o');
  await toast('Failed to open herdr pane');
  assert.equal(typed().length, before, 'nothing is typed anywhere when herdr refuses to make the tab or the pane');
  assert.deepEqual([herdr.sent('tab.close').length, herdr.sent('pane.close').length], [1, 1], 'and nothing more is closed');
});

behavior('herdr/new-slk-opens-the-linked-thread', 'a slk started with a Slack link to a message opens the message\'s conversation and the message\'s thread, also when the message has no replies yet; a link to a reply that was also sent to the conversation opens the thread of the message it replies to', async (t) => {
  const w = await world(t);
  const herdr = await herdrFor(w);
  const parent = w.workspace.history('general')[1];
  const shared = await w.workspace.post('general', { from: 'ben', text: 'For everyone: the delivery moved to Friday.', thread: parent.ts, slack: { subtype: 'thread_broadcast' } });
  // Slack lists a reply that was also sent to the conversation among the
  // conversation's messages; the fake lists none of a thread's replies.
  await w.slack.adjust('conversations.history', (standard, fields) => {
    if (fields.channel !== 'C0GENERAL') return standard;
    const inRange = (!fields.oldest || shared.ts > fields.oldest || (fields.inclusive === 'true' && shared.ts === fields.oldest)) && (!fields.latest || shared.ts < fields.latest || (fields.inclusive === 'true' && shared.ts === fields.latest));
    return inRange ? { ...standard, messages: [shared, ...standard.messages].sort((a, b) => (a.ts < b.ts ? 1 : -1)) } : standard;
  });

  // A message with no replies yet.
  const alone = w.workspace.history('launch')[0];
  const first = await inPane(w, herdr, 'p_1', { args: [linkTo(w, 'launch', alone.ts)] });
  await first.until((s) => inFront(s, 'launch') && s.includes('› Thread') && s.includes('No replies yet'), '#launch and the thread of the linked message, which has no replies');
  await first.stop();

  // A message with replies.
  const second = await inPane(w, herdr, 'p_2', { args: [linkTo(w, 'general', parent.ts)] });
  await second.until((s) => inFront(s, 'general') && s.includes('› Thread') && s.includes('I will bring the mounting kit.'), '#general and the thread of the linked message, with its replies');
  await second.stop();

  // A reply that was also sent to the conversation.
  const third = await inPane(w, herdr, 'p_3', { args: [linkTo(w, 'general', shared.ts)] });
  await third.until((s) => inFront(s, 'general') && s.includes('› Thread') && s.includes('I will bring the mounting kit.') && s.includes('I can be there from nine.'), 'the thread of the message the linked reply answers');
});

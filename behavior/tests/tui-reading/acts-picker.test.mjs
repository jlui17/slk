import assert from 'node:assert/strict';
import { behavior, stays } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { dialog, highlighted, messageAt, mode, of, opened, permalink, ready, statusBar, workspace } from './acts-terminal.mjs';

// The parts of a rich_text block, as the Slack app writes them.
const section = (...elements) => ({ type: 'rich_text_section', elements });
const text = (t) => ({ type: 'text', text: t });
const link = (url, t) => ({ type: 'link', url, ...(t ? { text: t } : {}) });
const list = (style, ...items) => ({ type: 'rich_text_list', style, indent: 0, elements: items });
const richText = (...elements) => ({ type: 'rich_text', elements });
const cell = (...elements) => ({ type: 'rich_text', elements: [section(...elements)] });
const raw = (t) => ({ type: 'raw_text', text: t });

// The rows of the picker that hold a link or a linked message: the rows
// between its title (and filter line) and its footer.
const pickerRows = (screen, title) => (dialog(screen, title) || []).slice(2, -2).filter((row) => row.trim());
const url = (row) => row.match(/https:\S+/)?.[0];

const launch = () => ({
  id: 'C0LAUNCH',
  name: 'launch',
  messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.', replies: [{ from: 'ben', text: 'I can review it tonight.' }] }],
});

behavior('tui-reading/links-offered-are-the-links-drawn', 'the links o lists are the links of the message\'s text and then of the blocks under it, in reading order, one row per URL: a link in a list item, in a table cell and a link button are rows, a URL that stands twice is one row, and a mention is none', async (t) => {
  const blocks = [
    richText(
      section(text('Runbook '), link('https://example.com/runbook?a=1&b=2', 'runbook'), text(' for '), { type: 'user', user_id: 'U0CLEO' }, text(':')),
      list('bullet', section(text('deploy with '), link('https://example.com/deploy', 'the deploy doc')), section(link('https://example.com/rollback', 'rollback'))),
    ),
    { type: 'table', rows: [[raw('Step'), raw('Doc')], [raw('Deploy'), cell(link('https://example.com/deploy', 'deploy doc'))], [raw('Verify'), cell(link('https://example.com/verify', 'verify doc'))]] },
    { type: 'actions', elements: [{ type: 'button', action_id: 'dash', text: { type: 'plain_text', text: 'Open dashboard' }, url: 'https://example.com/dashboard' }] },
  ];
  const fallback = 'Runbook <https://example.com/runbook?a=1&amp;b=2|runbook> for <@U0CLEO>:\n• deploy with <https://example.com/deploy|the deploy doc>\n• <https://example.com/rollback|rollback>';
  const w = await world(t, { workspace: workspace({ id: 'C0LINKS', name: 'links', messages: [{ from: 'ben', text: fallback, slack: { blocks } }] }) });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'Open dashboard');

  await tui.keys('o');
  const rows = pickerRows(await tui.until((s) => dialog(s, 'Open link'), 'the dialog titled "Open link"'), 'Open link');
  assert.deepEqual(
    rows.map((row) => url(row).replace('&amp;', '&')),
    ['https://example.com/runbook?a=1&b=2', 'https://example.com/deploy', 'https://example.com/rollback', 'https://example.com/verify', 'https://example.com/dashboard'],
    `one row per URL, in the order the message draws them. The rows:\n${rows.join('\n')}`,
  );
  assert.match(rows[4], /Open dashboard/, 'the link button\'s row is named by the button\'s text');

  // The last row is the link button: it opens as any link does.
  for (let i = 0; i < 4; i++) await tui.keys('j');
  await tui.until((s) => /dashboard/.test(highlighted(dialog(s, 'Open link')) || ''), 'the highlight on the last row');
  await tui.keys('Enter');
  assert.equal(await opened(browser, 0), 'https://example.com/dashboard');
});

behavior('tui-reading/picker-rows-are-named-by-their-row', 'a link in a table row is named "<first cell> · <link text>", one in a list item by the item\'s text, a numbered item that is only its link as "2. release notes", every name cut to 28 cells and padded to one column, and a link whose text is its own URL prints the URL once', async (t) => {
  const blocks = [
    richText(
      section(text('Reading for the week:')),
      list('ordered', section(text('Read the onboarding guide for new kiosk installers at '), link('https://example.com/guide', 'guide')), section(link('https://example.com/notes', 'release notes'))),
    ),
    { type: 'table', rows: [[raw('Thing'), raw('Where')], [raw('Kiosk'), cell(link('https://example.com/kiosk', 'spec'))], [raw('Bare'), cell(link('https://example.com/bare'))]] },
  ];
  const fallback = 'Reading for the week:\n1. Read the onboarding guide for new kiosk installers at <https://example.com/guide|guide>\n2. <https://example.com/notes|release notes>';
  const w = await world(t, { workspace: workspace({ id: 'C0LINKS', name: 'links', messages: [{ from: 'ben', text: fallback, slack: { blocks } }] }) });
  const tui = await w.terminal();
  await ready(tui, 'Reading for the week:');

  await tui.keys('o');
  const rows = pickerRows(await tui.until((s) => dialog(s, 'Open link'), 'the dialog titled "Open link"'), 'Open link');
  const shown = `The rows:\n${rows.join('\n')}`;
  assert.deepEqual(rows.map(url), ['https://example.com/guide', 'https://example.com/notes', 'https://example.com/kiosk', 'https://example.com/bare'], shown);
  // The name is what stands left of the URL, without the highlight's bar.
  const names = rows.map((row) => row.slice(0, row.indexOf('https:')).replace('▌', ' '));
  assert.match(names[0], /^\s*1\. Read the onboard.* · guide\s*$/, `a list item's link is named by the item's text and its own. ${shown}`);
  assert.match(names[1], /^\s*2\. release notes\s*$/, `a numbered item that is only its link reads as the list draws it. ${shown}`);
  assert.match(names[2], /^\s*Kiosk · spec\s*$/, `a table row's link is named by the row's first cell and its own text. ${shown}`);
  assert.match(names[3], /^\s*Bare\s*$/, `a link whose text is its URL is named by its row alone. ${shown}`);
  assert.equal(rows[3].split('https://example.com/bare').length, 2, `and prints the URL once. ${shown}`);
  assert.deepEqual([...new Set(names.map((name) => name.length))].length, 1, `every URL starts in the same column. ${shown}`);
  for (const name of names) assert.ok(name.trim().length <= 28, `a name takes at most 28 cells, got "${name.trim()}" (${name.trim().length})`);
  assert.equal(names[0].trim().length, 28, `the long name is cut to 28 cells. ${shown}`);
});

behavior('tui-reading/picker-shows-where-a-slack-link-goes', 'a row that links to a Slack message first reads the message\'s day, "thread reply" for a reply, and where it goes in a column at the right ("#channel", or "<sub>.slack.com" for another workspace); once slk has read the message the row reads its text and the column "#channel · <sender>", in the same place', async (t) => {
  const w = await world(t, { workspace: workspace({ id: 'C0ATRIUM', name: 'atrium', messages: [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }] }, launch()) });
  const tui = await w.terminal();
  await ready(tui, 'The kiosk screens arrive on Thursday.');
  const channel = w.workspace.channel('launch');
  const [parent] = w.workspace.history('launch');
  const reply = w.workspace.thread('launch', parent.ts)[1];
  await w.workspace.post('atrium', { from: 'cleo', text: `See <${permalink(channel, parent)}> and <${permalink(channel, reply)}> and <https://other-team.slack.com/archives/C0ELSE/p1700000000000100>` });
  // cleo's name is known before the dialog opens: a row names a message's sender as slk knows it then.
  await tui.until((s) => s.includes('other-team.slack.com') && !/\bU0[A-Z]+\b/.test(s), 'the message with the three links, its author by name');

  // Slack holds back the two messages until the test lets them go.
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  await w.slack.answer('conversations.history', async (fields) => (fields.channel === channel.id && (await held), messageAt(w)(fields)));
  await w.slack.answer('conversations.replies', async (fields) => void (fields.channel === channel.id && (await held)));
  await tui.keys('G');
  await tui.keys('o');
  const before = pickerRows(await tui.until((s) => pickerRows(s, 'Open link').length === 3, 'the dialog titled "Open link", with three rows'), 'Open link');
  assert.match(before[0], /^\s*▌?\s*(Today|Yesterday)\s{2,}#launch\s+\[slk\]$/, `the day, and "#launch" at the right. The rows:\n${before.join('\n')}`);
  assert.match(before[1], /^\s*(Today|Yesterday) · thread reply\s{2,}#launch\s+\[slk\]$/, `"thread reply" for the link to a reply. The rows:\n${before.join('\n')}`);
  assert.match(before[2], /\s{2,}other-team\.slack\.com\s*$/, `another workspace's subdomain for a link slk cannot follow. The rows:\n${before.join('\n')}`);
  assert.doesNotMatch(before[2], /\[slk\]/);

  letGo();
  const after = pickerRows(await tui.until((s) => /I can review it tonight\./.test(s) && /Launch checklist is ready for review\./.test(dialog(s, 'Open link')?.join('\n') || ''), 'the two messages\' texts in their rows'), 'Open link');
  assert.match(after[0], /^\s*▌?\s*Launch checklist is ready for review\.\s{2,}#launch · cleo\s+\[slk\]$/, `the message's text and "#launch · cleo". The rows:\n${after.join('\n')}`);
  assert.match(after[1], /^\s*I can review it tonight\.\s{2,}#launch · ben\s+\[slk\]$/, `the reply's text and "#launch · ben". The rows:\n${after.join('\n')}`);
  assert.deepEqual(after.map((row) => row.indexOf('#launch')).slice(0, 2), before.map((row) => row.indexOf('#launch')).slice(0, 2), 'the column is where it was before the text landed');
  assert.equal(after[2], before[2], 'the other workspace\'s row is as it was');
});

behavior('tui-reading/picker-fetches-only-the-rows-in-view', 'for a message with dozens of Slack links, slk reads from Slack only the messages of the rows on screen, each once, and a further row\'s as it scrolls into view', async (t) => {
  const notes = Array.from({ length: 30 }, (_, i) => ({ from: 'ben', text: `Archive note ${String(i + 1).padStart(2, '0')}` }));
  const w = await world(t, { workspace: workspace({ id: 'C0ATRIUM', name: 'atrium', messages: [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }] }, { id: 'C0ARCHIVE', name: 'archive', messages: notes }) });
  const tui = await w.terminal({ rows: 24 });
  await ready(tui, 'The kiosk screens arrive on Thursday.');
  const archive = w.workspace.channel('archive');
  const linked = w.workspace.history('archive').reverse();
  await w.slack.answer('conversations.history', messageAt(w));
  await w.workspace.post('atrium', { from: 'cleo', text: linked.map((m) => `<${permalink(archive, m)}>`).join(' ') });
  await tui.until((s) => (s.match(/archives\/C0ARCHIVE/g) || []).length > 3, 'the message with the thirty links');
  // What slk reads of #archive: one message a request, by its time.
  const reads = () => of(w.slack.requests, 'conversations.history').filter((r) => r.fields.channel === archive.id).map((r) => r.fields.latest);
  assert.deepEqual(reads(), [], 'nothing of #archive is read before the dialog opens');

  await tui.keys('G');
  await tui.keys('o');
  const noted = (s) => pickerRows(s, 'Open link').map((row) => row.match(/Archive note \d\d/)?.[0]);
  const first = noted(await tui.until((s) => noted(s).length > 0 && noted(s).every(Boolean), 'every row on screen showing its message ("Archive note NN")'));
  assert.ok(first.length < 30 && first.length <= 20, `the dialog shows a window of the thirty rows, at most 20, got ${first.length}`);
  await stays(() => reads().length === first.length, `as many reads of #archive as rows on screen (${first.length})`, 1500);
  assert.deepEqual(reads().sort(), linked.slice(0, first.length).map((m) => m.ts).sort(), 'the messages read are those of the rows on screen, each once');

  // The highlight moves past the window's last row: one more row comes into view.
  for (let i = 0; i < first.length; i++) await tui.keys('j');
  await tui.until((s) => noted(s).includes(`Archive note ${String(first.length + 1).padStart(2, '0')}`), 'the next row, scrolled into view, showing its message');
  await stays(() => reads().length === first.length + 1, 'one more read of #archive, for the row that came into view', 1500);
  assert.equal(reads().at(-1), linked[first.length].ts, 'and it is that row\'s message');
});

behavior('tui-reading/picker-window-and-filter', 'a dialog with more rows than fit shows a window that follows the highlight and says where ("2–21 of 24"); / filters by a row\'s name, channel and URL, ignoring case and accents and never by a fetched message, counts the matches, and Enter opens the highlighted match; Tab keeps the filter, Esc drops it and only a second Esc closes', async (t) => {
  const labels = ['Alpha report', 'Beta report', 'Gamma area map', 'Delta plan', 'Café menu', 'Epsilon notes', 'Gamma area notes', 'Zeta list'];
  while (labels.length < 23) labels.push(`Sheet ${labels.length + 1}`);
  const linksText = labels.map((label, i) => `<https://example.com/doc/${i + 1}|${label}>`).join(' ');
  const launch = { id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'The quarterly review is on Friday.' }] };
  const w = await world(t, { workspace: workspace({ id: 'C0ATRIUM', name: 'atrium', messages: [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }] }, launch) });
  const browser = await w.recorder('browser');
  const tui = await w.terminal({ env: { BROWSER: browser.path } });
  await ready(tui, 'The kiosk screens arrive on Thursday.');
  const channel = w.workspace.channel('launch');
  await w.workspace.post('atrium', { from: 'cleo', text: `<${permalink(channel, w.workspace.history('launch')[0])}> ${linksText}` });
  await tui.until((s) => s.includes('Zeta list'), 'the message with the 24 links');
  // Slack holds back the linked message of #launch until the test lets it go.
  let letGo;
  const held = new Promise((resolve) => (letGo = resolve));
  await w.slack.answer('conversations.history', async (fields) => (fields.channel === channel.id && (await held), messageAt(w)(fields)));
  const title = (s) => dialog(s, 'Open link')?.[0] || '';
  const rows = (s) => pickerRows(s, 'Open link');

  // The filter reads where a linked message is, never its day or its
  // text: the message landing under a filter changes neither the rows
  // nor the highlight, and its text is no match afterwards either.
  await tui.keys('G');
  await tui.keys('o');
  await tui.until((s) => /1–20 of 24$/.test(title(s)), 'the title\'s "1–20 of 24"');
  await tui.keys('/');
  await tui.type('today');
  await tui.until((s) => dialog(s, 'Open link').join('\n').includes('no matching rows'), '"no matching rows" for the filter "today", the day a linked message\'s row shows');
  for (let i = 0; i < 5; i++) await tui.keys('BSpace');
  await tui.type('#launch');
  let screen = await tui.until((s) => /1 match$/.test(title(s)), 'the title\'s "1 match" for the filter "#launch", the linked message\'s channel');
  assert.match(rows(screen)[0], /^\s*▌\s*(Today|Yesterday)\s{2,}#launch\s/, `the one row is the linked message, by its day while Slack holds it back. The rows:\n${rows(screen).join('\n')}`);
  letGo();
  screen = await tui.until((s) => /The quarterly review is on Friday\./.test(rows(s)[0] || ''), 'the linked message\'s text in its row, once Slack let it go');
  assert.match(title(screen), /1 match$/, 'the message landing changes no row shown');
  assert.match(highlighted(dialog(screen, 'Open link')), /The quarterly review is on Friday\./, 'nor the highlight');
  for (let i = 0; i < 7; i++) await tui.keys('BSpace');
  await tui.type('quarterly');
  await tui.until((s) => dialog(s, 'Open link').join('\n').includes('/quarterly') && dialog(s, 'Open link').join('\n').includes('no matching rows'), '"no matching rows" for the filter "quarterly", a word of the linked message its row shows');
  await tui.keys('Escape');

  // The window follows the highlight, and the title says where it is.
  await tui.until((s) => /1–20 of 24$/.test(title(s)), 'every row again after Esc');
  for (let i = 0; i < 20; i++) await tui.keys('j');
  screen = await tui.until((s) => /2–21 of 24$/.test(title(s)), 'the title\'s "2–21 of 24" once the highlight is on row 21');
  assert.match(highlighted(dialog(screen, 'Open link')), /Sheet 20/, 'the highlight is on row 21, which the window shows');
  assert.equal(rows(screen).length, 20);

  // A filter: typed keys are its text, a and Space too.
  await tui.keys('/');
  await tui.type('gamma a');
  screen = await tui.until((s) => /2 matches$/.test(title(s)), 'the title\'s "2 matches" for the filter "gamma a"');
  assert.deepEqual(rows(screen).map((row) => row.match(/Gamma area \w+/)?.[0]), ['Gamma area map', 'Gamma area notes'], 'the rows shown are the two whose names hold the filter');
  await tui.keys('C-n');
  await tui.until((s) => /Gamma area notes/.test(highlighted(dialog(s, 'Open link')) || ''), 'the highlight on the second match after Ctrl+N');
  await tui.keys('C-p');
  await tui.until((s) => /Gamma area map/.test(highlighted(dialog(s, 'Open link')) || ''), 'the highlight back on the first match after Ctrl+P');
  await tui.keys('Down');
  await tui.until((s) => /Gamma area notes/.test(highlighted(dialog(s, 'Open link')) || ''), 'the highlight on the second match after the down arrow');
  await tui.keys('Enter');
  assert.equal(await opened(browser, 0), 'https://example.com/doc/7', 'Enter opens the highlighted match');
  await tui.until((s) => mode(s) === 'NORMAL', 'the dialog closed');

  // Case and accents are ignored; Tab keeps the filter, Esc drops it
  // with the highlight on its row, and a second Esc closes.
  await tui.keys('o');
  await tui.until((s) => /1–20 of 24$/.test(title(s)), 'the dialog again');
  await tui.keys('/');
  await tui.type('doc/7');
  screen = await tui.until((s) => /1 match$/.test(title(s)), 'the title\'s "1 match" for the filter "doc/7", a piece of a URL a row draws');
  assert.match(rows(screen)[0], /Gamma area notes\s+https:\/\/example\.com\/doc\/7$/, 'the one row is the link with that URL');
  for (let i = 0; i < 5; i++) await tui.keys('BSpace');
  await tui.type('CAFE');
  screen = await tui.until((s) => /1 match$/.test(title(s)), 'the title\'s "1 match" for the filter "CAFE"');
  assert.match(rows(screen)[0], /Café menu/);
  await tui.keys('Tab');
  await tui.keys('j');
  screen = await tui.until((s) => /1 match$/.test(title(s)) && !dialog(s, 'Open link').join('\n').includes('CAFEj') && !dialog(s, 'Open link').join('\n').includes('█'), 'the filter kept after Tab, and j not typed into it');
  await tui.keys('Escape');
  screen = await tui.until((s) => /1–20 of 24$/.test(title(s)), 'every row again after Esc, the dialog still open');
  assert.match(highlighted(dialog(screen, 'Open link')), /Café menu/, 'the highlight stays on the row it was on');
  await tui.keys('Escape');
  await tui.until((s) => !dialog(s, 'Open link') && mode(s) === 'NORMAL', 'the dialog closed by the second Esc');
});

behavior('tui-reading/picker-marks-rows', 'in the dialog O opens inside herdr, Space marks the highlighted row with an x, a marks every row or clears them, the title counts "N marked", and Enter opens the marked links in list order; the o dialog has no marks', async (t) => {
  const w = await world(t, {
    workspace: workspace({
      id: 'C0ATRIUM',
      name: 'atrium',
      messages: [{ from: 'ben', text: 'First: the screens.' }, { from: 'cleo', text: 'Second: the delivery.' }, { from: 'ben', text: 'Third: the floor plan.' }],
    }),
  });
  const herdr = await w.herdr({ pane: 'p_1', tab: 't_1', workspace: 'w_1' });
  let tabs = 0;
  herdr.answer('tab.create', () => ({ tab: { tab_id: `t_new${++tabs}` }, root_pane: { pane_id: `p_new${tabs}` } }));
  const tui = await w.terminal();
  await ready(tui, 'Third: the floor plan.');
  const channel = w.workspace.channel('atrium');
  const links = w.workspace.history('atrium').reverse().map((m) => permalink(channel, m));
  await w.workspace.post('atrium', { from: 'cleo', text: links.map((l) => `<${l}>`).join(' and ') });
  await tui.until((s) => (s.match(/archives\/C0ATRIUM/g) || []).length >= 3, 'the message with the three links');
  await tui.keys('G');
  const rows = (s, title) => pickerRows(s, title);

  // The o dialog has no marks: Space and a do nothing there.
  await tui.keys('o');
  let screen = await tui.until((s) => rows(s, 'Open link').length === 3, 'the dialog titled "Open link"');
  assert.doesNotMatch(dialog(screen, 'Open link').join('\n'), /\[ \]|\[x\]/, 'no mark column in the o dialog');
  await tui.keys('Space');
  await tui.keys('a');
  await stays(async () => !/\[x\]|marked/.test((await tui.screen())), 'the o dialog, with no mark and no count', 1000);
  await tui.keys('Escape');
  await tui.until((s) => mode(s) === 'NORMAL', 'the o dialog closed');

  // O inside herdr: a dialog with a mark on every row.
  const TITLE = 'Open link in herdr tab';
  await tui.keys('O');
  screen = await tui.until((s) => rows(s, TITLE).length === 3, `the dialog titled "${TITLE}"`);
  assert.ok(rows(screen, TITLE).every((row) => row.includes('[ ]')), `every row starts unmarked. The rows:\n${rows(screen, TITLE).join('\n')}`);
  await tui.keys('Space');
  screen = await tui.until((s) => /1 marked$/.test(dialog(s, TITLE)[0]), 'the title\'s "1 marked" after Space');
  assert.deepEqual(rows(screen, TITLE).map((row) => row.includes('[x]')), [true, false, false], 'Space marks the highlighted row');
  await tui.keys('a');
  screen = await tui.until((s) => /3 marked$/.test(dialog(s, TITLE)[0]), 'the title\'s "3 marked" after a');
  await tui.keys('a');
  screen = await tui.until((s) => !/marked/.test(dialog(s, TITLE)[0]), 'no count once a cleared every mark');
  assert.ok(rows(screen, TITLE).every((row) => row.includes('[ ]')));

  // The third row, then the first, are marked, and the highlight is put
  // on the second, which is not: Enter opens the first then the third.
  await tui.keys('j');
  await tui.keys('j');
  await tui.keys('Space');
  await tui.keys('k');
  await tui.keys('k');
  await tui.keys('Space');
  await tui.keys('j');
  screen = await tui.until((s) => /2 marked$/.test(dialog(s, TITLE)[0]) && rows(s, TITLE)[1].trimStart().startsWith('▌'), 'the title\'s "2 marked", and the highlight on the second row');
  assert.deepEqual(rows(screen, TITLE).map((row) => row.includes('[x]')), [true, false, true], 'the first and third rows are marked, the highlighted second is not');
  await tui.keys('Enter');
  const sent = () => herdr.sent('pane.send_input').map((r) => r.params.text);
  await herdr.until(() => sent().length >= 2, 'two commands sent to herdr\'s new tabs');
  const said = statusBar(await tui.until((s) => /Opened \d+ herdr tabs?/.test(statusBar(s)), 'the status bar saying how many herdr tabs it opened'));
  assert.match(said, /Opened 2 herdr tabs/, 'the status bar says "Opened 2 herdr tabs": the marked rows, and not the highlighted one');
  assert.equal(herdr.sent('tab.create').length, 2, 'two tabs, and none for the row that was not marked');
  assert.ok(sent().length === 2 && sent()[0].includes(links[0]) && sent()[1].includes(links[2]), `the marked links open in list order, the first and then the third. herdr was sent:\n${sent().join('\n')}`);

  // Closing a marked dialog leaves no mark for the next one, and Enter
  // with nothing marked opens the highlighted row alone.
  await tui.keys('O');
  await tui.until((s) => rows(s, TITLE).length === 3, 'the dialog again');
  await tui.keys('Space');
  await tui.until((s) => /1 marked$/.test(dialog(s, TITLE)[0]), 'a mark in the second dialog');
  await tui.keys('Escape');
  await tui.until((s) => mode(s) === 'NORMAL', 'the marked dialog closed');
  await tui.keys('O');
  screen = await tui.until((s) => rows(s, TITLE).length === 3, 'the dialog a third time');
  assert.ok(rows(screen, TITLE).every((row) => row.includes('[ ]')) && !/marked/.test(dialog(screen, TITLE)[0]), 'no mark is left from the dialog that was closed');
  await tui.keys('j');
  await tui.keys('Enter');
  await herdr.until(() => sent().length === 3, 'a third command sent to herdr');
  assert.ok(sent()[2].includes(links[1]), 'Enter with nothing marked opens the highlighted row');
  assert.equal(herdr.sent('tab.create').length, 3);
});

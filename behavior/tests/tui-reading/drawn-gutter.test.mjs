// Group A of tui-reading, the reading layout: the gutter, grouping by
// author, the rows between messages, the new-messages line, the edited
// mark, the cursor's long time and the focused pane's border.
import assert from 'node:assert/strict';
import { behavior } from '../../harness/behavior.mjs';
import { world } from '../../harness/world.mjs';
import { bar, blanksAbove, channelPane, col, kioskWith, openChannel, panes, reading, rowOf, rowWith, settled, threadPane } from './drawn-screen.mjs';
import { servePictures, withPictures } from './drawn-pictures.mjs';

// Monday 21 September 2026, 14:13:20 UTC, and seconds after it. Times
// come from the messages; slk's own clock is not read.
const T0 = 1790000000;
const at = (seconds) => ({ ts: `${T0 + seconds}.000100` });
const UTC = { TZ: 'UTC' };

// gutter is the six cells between a row's bar and its text.
const gutter = (pane, what) => {
  const row = rowWith(pane, what);
  return row.slice(row.indexOf('▌') + 1, row.indexOf('▌') + 7);
};
// nameRow is the row right above the one that holds text.
const nameRow = (pane, what) => pane.rows[rowOf(pane, what) - 1];
const startsGroup = (pane, what, name) => new RegExp(`▌.{6}${name}  \\S`).test(nameRow(pane, what));

behavior('tui-reading/gutter-holds-avatar-or-time', 'the six cells left of a group\'s first message hold the avatar in the channel pane, blank with show_avatars = false, and in the thread pane the message\'s time, right-aligned, with no avatar whatever thread_avatars says; the text starts 7 cells right of the bar', async (t) => {
  const messages = [{ from: 'cleo', text: 'Who is on site to sign for the delivery?', slack: at(200), replies: [{ from: 'ben', text: 'I can be there from nine.', slack: at(300) }] }];
  const w = await world(t, { workspace: withPictures(kioskWith(messages)), config: { 'config.toml': '[appearance]\nshow_avatars = true\nthread_avatars = true\n' } });
  await servePictures(w);
  const tui = await w.terminal({ cols: 200, rows: 40, env: UTC });
  await settled(tui, 'sign for the delivery?');
  const channel = channelPane(await tui.until((s) => gutter(channelPane(s), 'cleo  ') === '▀▀▀▀  ', 'the avatar in the gutter of the group\'s first row, in the channel pane: four cells of picture and two blank'));
  assert.equal(gutter(channel, 'Who is on site'), '▀▀▀▀  ', 'and the avatar is two rows tall');
  assert.equal(col(channel, 'Who is on site') - bar(channel, 'Who is on site'), 7, 'the text starts 7 cells right of the bar');

  await tui.keys('Enter');
  const thread = threadPane(await settled(tui, 'I can be there from nine.'));
  assert.equal(gutter(thread, 'cleo'), ' 2:16 ', 'in the thread pane the gutter of the parent\'s first row holds its time, right-aligned');
  assert.equal(gutter(thread, 'ben'), ' 2:18 ', 'and the gutter of a reply\'s first row its time');
  assert.equal(gutter(thread, 'I can be there from nine.'), '      ', 'the gutter is blank beside the reply\'s text');
  assert.ok(!thread.rows.some((r) => r.includes('▀')), 'the thread pane draws no avatar, though thread_avatars is on');
  assert.equal(col(thread, 'I can be there') - bar(thread, 'I can be there'), 7, 'the thread\'s text starts 7 cells right of the bar too');

  const off = await world(t, { workspace: withPictures(kioskWith(messages)), config: { 'config.toml': '[appearance]\nshow_avatars = false\n' } });
  await servePictures(off);
  const plain = channelPane(await settled(await off.terminal({ cols: 200, rows: 40, env: UTC }), 'sign for the delivery?'));
  assert.equal(gutter(plain, 'cleo  '), '      ', 'with show_avatars = false the gutter is blank');
  assert.equal(col(plain, 'Who is on site') - bar(plain, 'Who is on site'), 7, 'and the text still starts 7 cells right of the bar');
});

behavior('tui-reading/gutter-time-is-hour-and-minute', 'a time in the gutter reads hour and minute with no AM or PM ("2:15"), and a timestamp_format too long for the gutter falls back to hour and minute on the same clock: "14:15" for a 24-hour format, else "2:15"', async (t) => {
  const messages = [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday.', slack: at(0) },
    { from: 'ben', text: 'The crates come a day later.', slack: at(120), replies: [{ from: 'cleo', text: 'Noted.', slack: at(300) }] },
  ];
  const continuation = async (config) => {
    const { tui, screen } = await reading(t, { messages, cols: 200, rows: 30, env: UTC, config, shows: 'The crates come a day later.' });
    return { tui, gutter: gutter(channelPane(screen), 'The crates come a day later.') };
  };

  const usual = await continuation({});
  assert.equal(usual.gutter, ' 2:15 ', 'a continuation posted at 2:15 PM shows "2:15" in its gutter, with no AM or PM');
  await usual.tui.keys('Enter');
  const thread = threadPane(await settled(usual.tui, 'Noted.'));
  assert.equal(gutter(thread, 'cleo'), ' 2:18 ', 'and so does a reply in the thread pane: "2:18"');

  const day = await continuation({ 'config.toml': '[appearance]\ntimestamp_format = "Jan 2 15:04"\n' });
  assert.equal(day.gutter, '14:15 ', 'a 24-hour timestamp_format too long for the gutter falls back to "14:15"');
  const weekday = await continuation({ 'config.toml': '[appearance]\ntimestamp_format = "Mon 3:04 PM"\n' });
  assert.equal(weekday.gutter, ' 2:15 ', 'a 12-hour timestamp_format too long for the gutter falls back to "2:15"');
});

behavior('tui-reading/messages-group-by-author', 'a message by the same author, on the same day, less than 5 minutes after the one above is a continuation: no name row, its time in the gutter on its first row; five minutes later, another author or another day starts a group with a name row, and so do a /me line and the message after a system notice, however soon after the same author\'s last', async (t) => {
  const midnight = 35080; // 23:58:00 that Monday
  const messages = [
    { from: 'ben', text: 'First of Ben.', slack: at(0) },
    { from: 'ben', text: 'Two minutes on.', slack: at(120) },
    { from: 'ben', text: 'A second short of five minutes on.', slack: at(120 + 299) },
    { from: 'ben', text: 'Five minutes after that.', slack: at(120 + 299 + 300) },
    { from: 'cleo', text: 'Cleo, a minute later.', slack: at(120 + 299 + 360) },
    { from: 'cleo', text: 'Cleo before midnight.', slack: at(midnight) },
    { from: 'cleo', text: 'Cleo after midnight.', slack: at(midnight + 180) },
    // Twenty seconds apart from here on: a /me line, a plain message, a
    // notice that Cleo joined, a plain message.
    { from: 'cleo', text: 'waves at the lobby', slack: { ...at(midnight + 200), subtype: 'me_message' } },
    { from: 'cleo', text: 'After the wave.', slack: at(midnight + 220) },
    { from: 'cleo', text: '<@U0CLEO> has joined the channel', slack: { ...at(midnight + 240), subtype: 'channel_join' } },
    { from: 'cleo', text: 'After the notice.', slack: at(midnight + 260) },
  ];
  const { screen } = await reading(t, { messages, cols: 200, rows: 60, env: UTC, shows: 'After the notice.' });
  const pane = channelPane(screen);

  assert.ok(startsGroup(pane, 'First of Ben.', 'ben'), 'the first message has a name row');
  for (const [what, time] of [['Two minutes on.', ' 2:15 '], ['A second short of five minutes on.', ' 2:20 ']]) {
    assert.equal(gutter(pane, what), time, `"${what}" is a continuation: its time is in the gutter on its first row`);
    assert.ok(!nameRow(pane, what).trim(), `"${what}" is a continuation: no name row above it`);
  }
  assert.ok(startsGroup(pane, 'Five minutes after that.', 'ben'), 'the same author five minutes later starts a group, with a name row');
  assert.ok(startsGroup(pane, 'Cleo, a minute later.', 'cleo'), 'another author starts a group');
  assert.ok(startsGroup(pane, 'Cleo before midnight.', 'cleo'), 'hours later the same author starts a group');
  assert.ok(startsGroup(pane, 'Cleo after midnight.', 'cleo'), 'the same author three minutes later but on the next day starts a group');
  assert.ok(startsGroup(pane, 'waves at the lobby', 'cleo'), 'a /me line starts a group, twenty seconds after the same author\'s last message');
  assert.ok(!nameRow(pane, 'After the wave.').trim(), 'the plain message after the /me line continues it');
  assert.ok(rowOf(pane, 'has joined the channel') > rowOf(pane, 'After the wave.'), 'the notice that Cleo joined is drawn');
  assert.ok(startsGroup(pane, 'After the notice.', 'cleo'), 'nothing continues a system notice: the same author twenty seconds after it starts a group');
});

behavior('tui-reading/blank-rows-instead-of-rules', 'one blank row separates one person\'s messages, two a change of speaker, and one sits above and below a day divider; compact mode draws no blank rows between messages', async (t) => {
  const messages = [
    { from: 'ben', text: 'First of Ben.', slack: at(0) },
    { from: 'ben', text: 'Two minutes on.', slack: at(120) },
    { from: 'ben', text: 'Ten minutes on.', slack: at(720) },
    { from: 'cleo', text: 'Cleo answers.', slack: at(780) },
    { from: 'cleo', text: 'Cleo, the next day.', slack: at(86400) },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 60, env: UTC, shows: 'Cleo, the next day.' });
  const pane = channelPane(screen);
  assert.equal(blanksAbove(pane, 'Two minutes on.'), 1, 'one blank row above a continuation');
  assert.equal(blanksAbove(pane, 'ben  2:25 PM'), 1, 'one blank row between two groups of one person');
  assert.equal(blanksAbove(pane, 'cleo  2:26 PM'), 2, 'two blank rows separate a change of speaker');
  const divider = '── Tuesday, September 22, 2026 ──';
  assert.equal(blanksAbove(pane, divider), 1, 'one blank row above a day divider');
  assert.equal(blanksAbove(pane, 'cleo  Tue Sep 22'), 1, 'and one below it');
  assert.ok(!pane.rows.some((r) => /^[ ▌]*[─━]{20,}/.test(r)), 'no rule is drawn between messages');

  await tui.keys(':');
  await tui.type('compact');
  await tui.keys('Enter');
  const compact = channelPane(await tui.until((s) => s.includes('ben: First of Ben.'), 'the name joined to its text, in compact mode'));
  for (const what of ['Two minutes on.', 'Ten minutes on.', 'Cleo answers.']) assert.equal(blanksAbove(compact, what), 0, `compact mode draws no blank row above "${what}"`);
});

behavior('tui-reading/new-messages-line', 'a conversation with unread messages shows a rule across the text width ending in " new" before the first unread message, starting on the text column, and the message under it starts a group', async (t) => {
  const messages = [{ from: 'ben', text: 'The kiosk screens arrive on Thursday.' }];
  const { w, tui } = await reading(t, { messages, cols: 200, rows: 40, shows: 'arrive on Thursday.', channels: [{ id: 'C0LAUNCH', name: 'launch', messages: [{ from: 'cleo', text: 'Launch checklist is ready for review.' }] }] });
  // The reader has seen #launch, and is elsewhere when Cleo posts
  // twice more, each a minute after her last.
  await openChannel(w, tui, 'launch');
  await tui.until((s) => s.includes('Launch checklist is ready for review.'), '#launch, with its one message');
  assert.ok(!/─ new/.test(await tui.screen()), 'a conversation with nothing unread has no new-messages line');
  await openChannel(w, tui, 'general');
  await tui.until((s) => s.includes('arrive on Thursday.'), '#general again');
  await w.workspace.post('launch', { from: 'cleo', text: 'The banner is printed.' });
  await w.workspace.post('launch', { from: 'cleo', text: 'The stickers too.' });
  await openChannel(w, tui, 'launch');
  const pane = channelPane(await tui.until((s) => s.includes('The stickers too.') && s.includes('Launch checklist is ready for review.'), '#launch with the two unread messages under the one read'));

  const line = pane.rows.find((r) => /─ new *$/.test(r));
  assert.ok(line, 'a rule ending in " new" is drawn');
  const at = pane.rows.indexOf(line);
  assert.ok(at > rowOf(pane, 'Launch checklist is ready for review.') && at < rowOf(pane, 'The banner is printed.'), 'the new-messages line stands before the first unread message, after the last one read');
  assert.equal(line.search(/─/), col(pane, 'The banner is printed.'), 'the line starts on the text column');
  assert.equal(line.trim().length, 120, 'the line is as wide as the text, 120 cells in a pane the cap bites in');
  assert.ok(startsGroup(pane, 'The banner is printed.', 'cleo'), 'the message under the line starts a group, though its author posted the one above it a minute before');
  assert.equal(gutter(pane, 'The stickers too.').trim().length > 0 && !nameRow(pane, 'The stickers too.').trim(), true, 'and the next unread message continues it');
});

behavior('tui-reading/edited-mark-follows-the-text', 'an edited message shows "(edited)", whether it was edited before slk loaded it or by an edit that arrives: after its text on the last row of a continuation, on a row of its own when it does not fit there, on the name row of a message that starts a group, and in the thread pane as in the channel pane', async (t) => {
  // What Slack's history says of a message someone edited: who, and when.
  const edited = (user) => ({ edited: { user, ts: '1790000130.000000' } });
  // 24 numbered words are 119 cells: with " (edited)" one row of 120
  // cells does not hold them.
  const full = Array.from({ length: 24 }, (_, i) => `w${String(i + 1).padStart(3, '0')}`).join(' ');
  const messages = [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday.' },
    { from: 'ben', text: 'The crates come two days later.', slack: edited('U0BEN') },
    { from: 'ben', text: full, slack: edited('U0BEN') },
    { from: 'ana', text: 'The mounting kit is packed.' },
    { from: 'ana', text: 'The ladder too.' },
    {
      from: 'cleo',
      text: 'Who is on site on Thursday?',
      slack: edited('U0CLEO'),
      replies: [{ from: 'ben', text: 'I can be there from nine.' }, { from: 'ben', text: 'Or from half past eight.', slack: edited('U0BEN') }, { from: 'ben', text: 'Bring the keys.' }],
    },
  ];
  const { w, tui, screen } = await reading(t, { messages, cols: 200, rows: 50, shows: 'Who is on site on Thursday?' });

  // Edited before slk loaded them: the marks are there at the first draw.
  const loaded = channelPane(screen);
  assert.match(rowWith(loaded, 'The crates come two days later.'), /The crates come two days later\. \(edited\) *$/, 'a continuation that was edited before slk loaded it shows "(edited)" after its text on the last row');
  assert.ok(rowWith(loaded, 'w024').trimEnd().endsWith('w024') && /^ *▌ +\(edited\) *$/.test(loaded.rows[rowOf(loaded, 'w024') + 1]), `where the mark does not fit after the text it is on a row of its own. The rows: ${JSON.stringify(loaded.rows.slice(rowOf(loaded, 'w024'), rowOf(loaded, 'w024') + 2).map((r) => r.trim()))}`);
  assert.match(nameRow(loaded, 'Who is on site on Thursday?'), /cleo  .*\(edited\) *$/, 'a message that starts a group and was edited before slk loaded it shows the mark on its name row');
  for (const what of ['The kiosk screens arrive on Thursday.', 'The mounting kit is packed.', 'The ladder too.']) {
    assert.ok(!rowWith(loaded, what).includes('(edited)') && !nameRow(loaded, what).includes('(edited)'), `a message nobody edited has no mark: ${what}`);
  }

  // Slack's event for an edit: the message as it is now, with who
  // edited it and when.
  const edit = (m, textNow) => w.slack.send({ type: 'message', subtype: 'message_changed', hidden: true, channel: 'C0GENERAL', ts: `${Number(m.ts) + 30}`, event_ts: `${Number(m.ts) + 30}`, message: { ...m, text: textNow, edited: { user: m.user, ts: `${Number(m.ts) + 30}` } }, previous_message: m });
  const [parent, ladder, kit] = w.workspace.history('general');
  await edit(ladder, 'The ladder and the drill too.');
  await edit(kit, 'The mounting kit is packed and labelled.');
  const pane = channelPane(await tui.until((s) => s.includes('The ladder and the drill too.') && s.includes('packed and labelled.'), 'the texts of the two edits that arrived'));
  assert.match(rowWith(pane, 'The ladder and the drill too.'), /The ladder and the drill too\. \(edited\) *$/, 'a continuation that an arriving edit changed shows "(edited)" after its text on the last row');
  assert.match(nameRow(pane, 'The mounting kit is packed and labelled.'), /ana  .*\(edited\) *$/, 'a message that starts a group shows the mark on its name row once an edit of it arrives');
  assert.ok(!rowWith(pane, 'The kiosk screens arrive on Thursday.').includes('(edited)') && !nameRow(pane, 'The kiosk screens arrive on Thursday.').includes('(edited)'), 'a message nobody edited still has no mark');

  // The cursor is on the newest message, the thread's parent.
  await tui.keys('Enter');
  const opened = threadPane(await settled(tui, 'Bring the keys.'));
  assert.match(rowWith(opened, 'Or from half past eight.'), /Or from half past eight\. \(edited\) *$/, 'in the thread pane a reply that was edited before slk loaded it shows "(edited)" after its text');
  assert.match(rowWith(opened, 'cleo'), /cleo .*\(edited\) *$/, 'and the thread\'s parent shows it on its name row');
  assert.ok(!rowWith(opened, 'I can be there from nine.').includes('(edited)') && !rowWith(opened, 'Bring the keys.').includes('(edited)'), 'a reply nobody edited has no mark');
  const [, , , keys] = w.workspace.thread('general', parent.ts);
  await edit(keys, 'Bring both keys.');
  const thread = threadPane(await tui.until((s) => s.includes('Bring both keys.'), 'the reply\'s text as the edit that arrived left it'));
  assert.match(rowWith(thread, 'Bring both keys.'), /Bring both keys\. \(edited\) *$/, 'in the thread pane a reply that an arriving edit changed shows "(edited)" after its text');
});

behavior('tui-reading/selected-message-shows-its-full-time', 'the cursor\'s message shows its long date and time: in place of the short time on the name row in the channel pane, after a continuation\'s first row of text, and after the name in the thread pane; moving the cursor moves no row', async (t) => {
  const messages = [
    { from: 'ben', text: 'The kiosk screens arrive on Thursday.', slack: at(0) },
    { from: 'ben', text: 'The crates come a day later.', slack: at(120) },
    { from: 'cleo', text: 'Who is on site?', slack: at(200), replies: [{ from: 'ben', text: 'I can be there from nine.', slack: at(300) }, { from: 'cleo', text: 'Thank you.', slack: at(400) }] },
  ];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 40, env: UTC, shows: 'Who is on site?' });
  const texts = ['The kiosk screens arrive on Thursday.', 'The crates come a day later.', 'Who is on site?'];
  const places = (pane) => texts.map((what) => rowOf(pane, what));

  // The cursor starts on the newest message.
  const newest = channelPane(screen);
  assert.match(nameRow(newest, 'Who is on site?'), /cleo {2}Mon Sep 21, 2:16 PM *$/, 'the cursor\'s message shows its long date and time in place of the short time on its name row');
  assert.match(nameRow(newest, 'The kiosk screens'), /ben {2}2:13 PM *$/, 'a message the cursor is not on shows its short time');
  assert.match(rowWith(newest, 'The crates come'), /The crates come a day later\. *$/, 'and a continuation the cursor is not on shows no date');

  await tui.keys('k');
  const onContinuation = channelPane(await tui.until((s) => /a day later\. {2}Mon Sep 21, 2:15 PM/.test(s), 'the long date and time after the continuation\'s first row of text, once the cursor is on it'));
  assert.match(nameRow(onContinuation, 'Who is on site?'), /cleo {2}2:16 PM *$/, 'the message the cursor left shows its short time again');
  assert.deepEqual(places(onContinuation), places(newest), 'moving the cursor moves no row');

  await tui.keys('j');
  await tui.keys('Enter');
  await settled(tui, 'Thank you.');
  await tui.keys('G');
  const thread = threadPane(await tui.until((s) => /cleo {2}Mon Sep 21, 2:20 PM/.test(threadPane(s)?.rows.join('\n') ?? ''), 'the long date and time after the name of the reply the cursor is on, in the thread pane'));
  assert.match(rowWith(thread, 'ben'), /2:18 ben *$/, 'a reply the cursor is not on shows only its time in the gutter and its name');
});

behavior('tui-reading/focused-pane-has-a-thick-border', 'the pane with focus has the thick border (┏━┓) and every other pane the rounded one, the sidebar too when it has focus: the shape alone tells which pane has focus', async (t) => {
  const messages = [{ from: 'cleo', text: 'Who is on site?', replies: [{ from: 'ben', text: 'I can be there from nine.' }] }];
  const { tui, screen } = await reading(t, { messages, cols: 200, rows: 30, shows: 'Who is on site?' });
  // thick names the panes with the thick border, by their first rows.
  const thick = (s) => panes(s).filter((p) => p.thick).map((p) => (p.rows[0].includes('› Thread') ? 'thread' : /# general/.test(p.rows[0]) ? 'channel' : 'sidebar'));
  assert.equal(panes(screen).length, 2, 'the sidebar and the channel pane are on screen');
  assert.deepEqual(thick(screen), ['channel'], 'at the start the channel pane has focus: it alone has the thick border');

  await tui.keys('Enter');
  const withThread = await settled(tui, 'I can be there from nine.');
  assert.equal(panes(withThread).length, 3, 'the thread pane is beside the other two');
  assert.deepEqual(thick(withThread), ['thread'], 'an opened thread has focus: it alone has the thick border, and the channel pane the rounded one');

  await tui.keys('Tab');
  const onSidebar = await tui.until((s) => panes(s)[0]?.thick, 'the sidebar with the thick border, once focus moved to it');
  assert.deepEqual(thick(onSidebar), ['sidebar'], 'the sidebar draws the thick border when it has focus, and no other pane does');
});

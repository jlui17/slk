// What the acts tests of tui-reading read off slk's terminal, and the
// invented workspace they start from.
import { until } from '../../harness/behavior.mjs';
import { kiosk } from '../../harness/world.mjs';

// The status bar is the terminal's last line; its first word is the mode.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';
export const mode = (screen) => statusBar(screen).trim().split(/\s+/)[0];

// The requests of a record that are one of the methods named.
export const of = (requests, ...methods) => requests.filter((r) => methods.includes(r.method));

// workspace is kiosk's three people with the channels given; slk opens
// the first one.
export const workspace = (...channels) => ({ ...kiosk(), channels });

// The address of the invented workspace, and Slack's link to a channel
// and to a message of it (a reply's names its thread).
export const HOME = `https://${kiosk().team.domain}.slack.com`;
export const channelLink = (channel) => `${HOME}/archives/${channel.id}`;
export const permalink = (channel, message) =>
  `${channelLink(channel)}/p${message.ts.replace('.', '')}${message.thread_ts && message.thread_ts !== message.ts ? `?thread_ts=${message.thread_ts}&cid=${channel.id}` : ''}`;

// ready waits until slk is connected and shows text with every author
// by name, and answers the screen.
export const ready = (tui, text) => tui.until((s) => statusBar(s).includes('● Connected') && s.includes(text) && !/\bU0[A-Z]+\b/.test(s), `slk connected, showing "${text}" with its authors' names`);

// dialog is the rows of the box titled title, as text between its side
// borders, the title's row first; undefined when no such box is drawn.
export function dialog(screen, title) {
  const lines = screen.split('\n');
  const at = lines.findIndex((line) => line.includes(`│ ${title}`));
  if (at === -1) return undefined;
  const left = lines[at].indexOf(`│ ${title}`);
  const rows = [];
  for (let i = at; i < lines.length && lines[i][left] === '│'; i++) rows.push(lines[i].slice(left + 1, lines[i].indexOf('│', left + 1)).trimEnd());
  return rows;
}

// highlighted is the row of a dialog the highlight is on (the bar at its
// left), without the bar.
export const highlighted = (rows) => rows?.find((row) => row.trimStart().startsWith('▌'))?.trimStart().slice(1);

// opened waits for the browser's next call after the first `before`, and
// answers the address it was given.
export const opened = async (browser, before) => (await until(async () => (await browser.calls())[before], `call number ${before + 1} of the browser`)).at(-1);

// cursorLink says which message the cursor is on in the focused pane:
// each message of these tests holds one link of its own, and o on a
// message with one link hands that link to the browser.
export async function cursorLink(tui, browser) {
  const before = (await browser.calls()).length;
  await tui.keys('o');
  return opened(browser, before);
}

// messageAt answers a read of one message as real Slack does. slk asks
// conversations.history for the message at a time with latest=<time>,
// inclusive=1 and limit=1; the fake counts only inclusive=true, and
// would answer the message before it. Any other read is left to the fake.
export const messageAt = (w) => (fields) => {
  if (fields.inclusive !== '1' || !fields.latest) return undefined;
  const messages = w.workspace.history(fields.channel).filter((m) => m.ts <= fields.latest && (!fields.oldest || m.ts >= fields.oldest));
  return { ok: true, messages: messages.slice(0, Number(fields.limit) || 100), has_more: false, pin_count: 0, response_metadata: { next_cursor: '' } };
};

// panes is the boxes slk draws side by side, left to right: each with
// whether it has the focus (a heavy border), the cells its border starts
// and ends at, and its rows of text, without the scroll bar a long list
// draws in its last cell. A row is cut out by its cells, so a pane read
// here holds no double-width character.
export function panes(screen) {
  const lines = screen.split('\n');
  const top = lines.findIndex((line) => /[╭┏][─━]+[╮┓]/.test(line));
  if (top === -1) return [];
  const boxes = [...lines[top].matchAll(/([╭┏])[─━]+[╮┓]/g)].map((m) => ({ focused: m[1] === '┏', from: m.index, to: m.index + m[0].length, rows: [] }));
  for (const box of boxes) {
    for (let i = top + 1; i < lines.length && /[│┃]/.test(lines[i][box.from] || ''); i++) box.rows.push(lines[i].slice(box.from + 1, box.to - 1).replace(/[│█]$/, '').trimEnd());
  }
  return boxes;
}
// The thread's pane (its first row ends its path with "Thread"), the
// conversation's (its first row is its name) and the sidebar.
export const threadPane = (screen) => panes(screen).find((p) => /^(#.*› )?Thread\b/.test(p.rows[0] || ''));
export const conversationPane = (screen) => panes(screen).find((p) => /^ # \S/.test(p.rows[0] || ''));
export const sidebarPane = (screen) => panes(screen).find((p) => p.rows.some((row) => /▾ Channels/.test(row)));
// focus names the pane with the focus: 'sidebar', 'conversation',
// 'thread', 'other' for any other box, 'none' when no box drawn has it.
export function focus(screen) {
  const focused = panes(screen).find((p) => p.focused);
  if (!focused) return 'none';
  for (const [name, find] of [['sidebar', sidebarPane], ['conversation', conversationPane], ['thread', threadPane]]) if (find(screen) === undefined ? false : find(screen).from === focused.from) return name;
  return 'other';
}

// drafts makes Slack keep the text left in a message box as real Slack
// does: the fake has no drafts.create, drafts.update or drafts.delete,
// and slk asks them a few seconds after a key is typed into a box.
export async function drafts(w) {
  const kept = (fields) => ({
    ok: true,
    draft: { id: fields.draft_id || 'Dr0BEHAVIOR', date_created: 1700000000, last_updated_ts: '1700000000.000000', blocks: JSON.parse(fields.blocks || '[]'), file_ids: [], is_from_composer: false, is_deleted: false, is_sent: false, date_scheduled: 0, destinations: JSON.parse(fields.destinations || '[]') },
  });
  for (const method of ['drafts.create', 'drafts.update', 'drafts.delete']) await w.slack.answer(method, kept);
}

// messageBox is the rows of the message box at the foot of the last pane
// drawn, as they are on the screen, invisible characters included: the
// rows between the two empty rows that pad the box.
export function messageBox(screen) {
  const lines = screen.split('\n');
  const foot = lines.findLastIndex((line) => /[┗╰]/.test(line));
  const row = (i) => lines[i].slice(lines[i].lastIndexOf('▌') + 1).replace(/[┃│█\s]+$/, '').replace(/^ {1,6}/, '');
  const rows = [];
  for (let i = foot - 2; i > 0 && lines[i].includes('▌') && row(i) !== ''; i--) rows.unshift(row(i));
  return rows;
}

// editor puts a program into the volume for slk to run as $EDITOR: it
// keeps a copy of each file it is handed, and when the test has left a
// text to write, writes it into the file in place of what was there.
export async function editor(w) {
  const work = w.paths.work;
  const path = `${work}/bin/editor`;
  await w.write(path, `#!/bin/sh\nn=$(ls ${work}/handed-* 2>/dev/null | wc -l)\ncp "$1" ${work}/handed-$n\nif [ -f ${work}/rewrite ]; then cat ${work}/rewrite > "$1"; rm ${work}/rewrite; fi\n`);
  await w.exec(['chmod', '+x', path]);
  return {
    path,
    // handed is the file of call number n (from 0) as slk wrote it, undefined before that call.
    handed: (n) => w.read(`${work}/handed-${n}`),
    writes: (text) => w.write(`${work}/rewrite`, text),
  };
}

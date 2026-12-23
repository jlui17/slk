// What the "drawn" tests of tui-reading (groups A to D of the catalogue)
// share: a workspace whose #general holds the messages a test states, slk
// started on it at a width the test gives, and the screen read as panes
// and cells. Nothing here knows how slk draws beyond what a reader sees:
// a pane is what a border encloses, and a message's bar is the ▌ at its
// left.
import { kiosk, world } from '../../harness/world.mjs';

// The kiosk's people, with #general holding messages (and channels
// beside it when a test names some).
export const kioskWith = (messages, channels = []) => ({ ...kiosk(), channels: [{ id: 'C0GENERAL', name: 'general', messages }, ...channels] });

// Slack's rich text, as its editor sends it.
export const text = (t, style) => (style ? { type: 'text', text: t, style } : { type: 'text', text: t });
export const section = (...elements) => ({ type: 'rich_text_section', elements });
export const richText = (...elements) => ({ type: 'rich_text', elements });
export const list = (style, indent, items, more = {}) => ({ type: 'rich_text_list', style, indent, elements: items.map((i) => section(text(i))), ...more });

// reading starts slk on a workspace whose #general holds messages, in a
// terminal of cols by rows, and answers once slk is connected and shows
// `shows`, with every author named. It answers the world, the terminal
// and that screen.
export async function reading(t, { messages, channels = [], cols = 200, rows = 50, config = {}, env = {}, shows }) {
  const w = await world(t, { workspace: kioskWith(messages, channels), config });
  const tui = await w.terminal({ cols, rows, env });
  const screen = await settled(tui, shows);
  return { w, tui, screen };
}

// settled waits until a terminal's slk is connected, shows `shows` and
// has put a name to every author (a name row reads "U0BEN" until Slack
// has answered who that is), with the author's picture left of it or
// not.
export const settled = (tui, shows) => tui.until((s) => s.includes('● Connected') && s.includes(shows) && !/▌▀* +(\d+:\d\d )?U0[A-Z]+( |$)/m.test(s), `slk connected and showing "${shows}"`);

// panes is the bordered boxes that reach the screen's top row, left to
// right: { left, right, width, thick, rows }. left and right are the
// columns of its two borders, width the cells between them, thick says
// its border is the heavy one (┏━┓), and rows are the lines between its
// top and bottom borders, each cut to the cells between its side
// borders.
export function panes(screen) {
  const lines = screen.split('\n');
  const out = [];
  for (let left = 0; left < lines[0].length; left++) {
    const corner = lines[0][left];
    if (corner !== '╭' && corner !== '┏') continue;
    const right = lines[0].indexOf(corner === '╭' ? '╮' : '┓', left);
    const bottom = lines.findIndex((l, i) => i > 0 && (l[left] === '╰' || l[left] === '┗'));
    out.push({ left, right, width: right - left - 1, thick: corner === '┏', rows: lines.slice(1, bottom).map((l) => l.slice(left + 1, right)) });
    left = right;
  }
  return out;
}

// The pane that shows a conversation's messages, and the one that shows
// a thread: told apart by their header rows.
export const channelPane = (screen) => panes(screen).find((p) => /(^| )# \S/.test(p.rows[0]) && !p.rows[0].includes('› Thread'));
export const threadPane = (screen) => panes(screen).find((p) => p.rows[0].includes('› Thread'));

// rowOf is the index of the first row of a pane that holds text (-1
// when none does), and rowWith that row.
export const rowOf = (pane, what) => pane.rows.findIndex((r) => r.includes(what));
export const rowWith = (pane, what) => pane.rows[rowOf(pane, what)];

// bar is how many cells lie between a pane's left border and the bar
// (▌) of the message row that holds text: the pane's left margin.
export const bar = (pane, what) => {
  const row = rowWith(pane, what);
  return row === undefined ? -1 : row.search(/▌/);
};

// col is the cell, counted from the pane's left border, where text
// starts on the first row that holds it.
export const col = (pane, what) => (rowWith(pane, what) ?? '').indexOf(what);

// blanksAbove counts the blank rows right above the row that holds
// text.
export function blanksAbove(pane, what) {
  let n = 0;
  for (let i = rowOf(pane, what) - 1; i >= 0 && !pane.rows[i].trim(); i--) n++;
  return n;
}

// body is a pane's row from the text column on (seven cells right of
// its bar), without the spaces after it; bodies the rows from the one
// that holds `first` to the one that holds `last`; under and above the
// body of the row right under, and right above, the one that holds
// text.
export const body = (row) => row.slice(row.indexOf('▌') + 7).trimEnd();
export const bodies = (pane, first, last) => pane.rows.slice(rowOf(pane, first), rowOf(pane, last) + 1).map(body);
export const under = (pane, what) => body(pane.rows[rowOf(pane, what) + 1]);
export const above = (pane, what) => body(pane.rows[rowOf(pane, what) - 1]);

// times counts how often text is on a screen.
export const times = (screen, what) => screen.split(what).length - 1;

// A sentence long enough to wrap in any pane: 40 different words, none
// longer than ten letters, so a row that wraps at N cells is more than
// N - 11 cells long.
export const LONG = 'The delivery van is booked for Thursday morning and the driver will call the front desk ten minutes before arrival so that somebody can open the loading dock and sign for all six crates of kiosk screens before the lobby opens.';

// proseRows is the rows a message's text takes in a pane: from the row
// that holds its first words to the row that holds its last, each with
// the bar and what is left of the text taken off, and the trailing
// spaces.
export function proseRows(pane, first, last) {
  const from = rowOf(pane, first);
  const to = rowOf(pane, last);
  const at = pane.rows[from].indexOf(first);
  return pane.rows.slice(from, to + 1).map((r) => r.slice(at).trimEnd());
}

// keepsDrafts has the fake Slack answer what slk asks a moment after
// text is typed in a message box: it saves the text as a draft. The fake
// has no drafts.create, drafts.update or drafts.delete, so a test that
// types awaits this first. Each answers as Slack does, with the draft as
// it was sent.
export async function keepsDrafts(w) {
  const parsed = (text, otherwise) => { try { return JSON.parse(text); } catch { return otherwise; } };
  const saved = (fields) => {
    const seconds = Math.floor(Date.now() / 1000);
    return { ok: true, draft: { id: fields.draft_id || 'Dr0KIOSK001', date_created: seconds, last_updated_ts: `${seconds}.000000`, blocks: parsed(fields.blocks, []), file_ids: [], is_from_composer: false, is_deleted: false, is_sent: false, date_scheduled: 0, destinations: parsed(fields.destinations, []) } };
  };
  await w.slack.answer('drafts.create', saved);
  await w.slack.answer('drafts.update', saved);
  await w.slack.answer('drafts.delete', () => ({ ok: true }));
}

// openChannel switches slk to another channel by the channel finder
// (Ctrl+T, its name, Enter). The finder asks Slack which channels match
// what was typed; the fake has no such method, so this answers it as
// Slack does: the channels whose name holds the query, and which of
// them the reader is in.
export async function openChannel(w, tui, name) {
  await w.slack.answer('edge:channels/search', (fields) => {
    const found = w.workspace.channels.filter((c) => c.name.includes(String(fields.query || '')));
    return {
      ok: true,
      results: found.map((c) => ({ id: c.id, name: c.name, name_normalized: c.name, is_channel: true, is_member: true, is_private: false, is_archived: false, is_im: false, is_mpim: false, created: c.created, context_team_id: w.workspace.team.id })),
      member_channels: found.map((c) => c.id),
    };
  });
  await tui.keys('C-t');
  await tui.type(name);
  await tui.until((s) => s.includes('Switch Channel') && s.includes(`# ${name}`), `the channel finder offering #${name}`);
  await tui.keys('Enter');
}

// The mouse, as a terminal reports it to a program that asked for it
// (the SGR form): a button's number, then the cell, counted from 1, then
// M for a press or a move and m for a release. Here a cell is [column,
// row] counted from 0, as the screen's text is indexed.
const report = (button, [column, row], press = true) => `\x1b[<${button};${column + 1};${row + 1}${press ? 'M' : 'm'}`;
// click presses and releases a button on a cell: the left one, or the
// middle one (1).
export const click = (tui, cell, button = 0) => tui.type(report(button, cell) + report(button, cell, false));
// wheel turns the wheel one notch over a cell, down or up.
export const wheel = (tui, cell, up = false) => tui.type(report(up ? 64 : 65, cell));
// drag presses the left button on one cell, moves to another with it
// held, and releases there.
export const drag = (tui, from, to) => tui.type(report(0, from) + report(32, to) + report(0, to, false));

// cellOf is the cell of a screen where text starts on the first row
// that holds it, dx cells right and dy rows down of it.
export function cellOf(screen, what, { dx = 0, dy = 0 } = {}) {
  const rows = screen.split('\n');
  const row = rows.findIndex((l) => l.includes(what));
  if (row < 0) throw new Error(`the screen does not show "${what}" to point at`);
  return [rows[row].indexOf(what) + dx, row + dy];
}

// What the terminal holds beyond its text. A program copies by asking
// its terminal to (OSC 52), and a cell has colours: the harness's
// terminal keeps both. copied is the last thing slk copied ('' for
// nothing), and coloured is the screen with each cell's colours and
// attributes, as the escape sequences that set them.
export const copied = (tui) => tui.copied();
export const coloured = (tui) => tui.coloured();

// cells reads one line of a coloured screen as its cells, one for each
// character of the line's text: { ch, fg, bg, link }, where fg and bg
// are the parameters that set the cell's two colours ('' for the
// terminal's own) and link is the address of the terminal hyperlink the
// cell is part of ('' for none).
export function cells(line) {
  const out = [];
  let fg = '';
  let bg = '';
  let link = '';
  for (let i = 0; i < line.length;) {
    // A hyperlink opens with its address and closes with an empty one.
    const osc = /^\x1b\]8;[^;]*;([^\x07\x1b]*)(?:\x07|\x1b\\)/.exec(line.slice(i, i + 2000));
    if (osc) {
      link = osc[1];
      i += osc[0].length;
      continue;
    }
    const m = /^\x1b\[([0-9;]*)m/.exec(line.slice(i, i + 40));
    if (!m) {
      out.push({ ch: line[i++], fg, bg, link });
      continue;
    }
    i += m[0].length;
    const p = m[1].split(';');
    for (let k = 0; k < p.length; k++) {
      const n = Number(p[k] || 0);
      const long = p[k + 1] === '2' ? 5 : 3; // 38;2;r;g;b or 38;5;n
      if (n === 0) fg = bg = '';
      else if (n === 38) { fg = p.slice(k, k + long).join(';'); k += long - 1; }
      else if (n === 48) { bg = p.slice(k, k + long).join(';'); k += long - 1; }
      else if (n === 39) fg = '';
      else if (n === 49) bg = '';
      else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) fg = p[k];
      else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) bg = p[k];
    }
  }
  return out;
}

// lit is a terminal's screen as rows of cells, row for row and cell for
// cell with the screen's text.
export const lit = async (tui) => (await coloured(tui)).split('\n').map(cells);

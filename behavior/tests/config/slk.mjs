// What the config tests read off slk's terminal and its config folder.
import { until } from '../../harness/behavior.mjs';

// The status bar is the terminal's last line.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';

// connected waits until the status bar says Connected, and answers the
// screen.
export const connected = (tui) => tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" in the status bar');

// The file, and the lock file beside it.
export const configFile = (w) => `${w.paths.config}/config.toml`;
export const lockFile = (w) => `${configFile(w)}.lock`;

// saved waits until the file is no longer text, and answers what it is
// then: a save of slk's.
export const saved = (w, text, what) => until(async () => {
  const now = await w.read(configFile(w));
  return now !== undefined && now !== text && now;
}, what);

// changed is what differs between two texts of the file: the lines that
// went and the lines that came, with every line before and after them
// the same and in the same order.
export function changed(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { went: a.slice(head, a.length - tail), came: b.slice(head, b.length - tail), under: section(b, head) };
}

// section is the header of the table a line of the file sits in.
function section(lines, at) {
  for (let i = Math.min(at, lines.length - 1); i >= 0; i--) if (/^\[.*\]$/.test(lines[i].trim())) return lines[i].trim();
  return '';
}

// chooseTheme opens the theme picker (Ctrl+Y), moves down that many
// themes and takes the one there; it answers the theme's name, as the
// picker shows it. With take false it stops on the row, for the test to
// press Enter itself.
export async function chooseTheme(tui, { down = 1, take = true } = {}) {
  await tui.keys('C-y');
  await tui.until((s) => s.includes('Theme for Kiosk'), 'the theme picker, "Theme for Kiosk"');
  // The picker's cursor stands before a theme's name.
  const under = (s) => s.match(/│ ▌([A-Za-z][^█│\n]*?)\s+[█│]/)?.[1];
  let name = under(await tui.until((s) => under(s), 'the picker\'s cursor on a theme'));
  for (let i = 0; i < down; i++) {
    const from = name;
    await tui.keys('Down');
    name = under(await tui.until((s) => under(s) && under(s) !== from, 'the picker\'s cursor on the next theme'));
  }
  if (take) {
    await tui.keys('Enter');
    await tui.until((s) => !s.includes('Theme for Kiosk'), 'the theme picker closed');
  }
  return name;
}

// mode is the file's mode, as chmod writes it ("600").
export const mode = async (w, file) => (await w.exec(['stat', '-c', '%a', file])).stdout.trim();

// inPane starts a stand-in herdr that slk runs in a pane of (pane p_7 of
// tab t_3) and that answers what slk needs to open a tab and to split a
// pane: the new tab's pane is p_tab, a split's is p_split.
export async function inPane(w) {
  const herdr = await w.herdr({ pane: 'p_7', tab: 't_3', workspace: 'w_1' });
  herdr.answer('pane.get', () => ({ pane: { pane_id: 'p_7', tab_id: 't_3', workspace_id: 'w_1', terminal_id: 'term_1' } }));
  herdr.answer('tab.create', () => ({ tab: { tab_id: 't_new' }, root_pane: { pane_id: 'p_tab' } }));
  herdr.answer('pane.split', () => ({ pane: { pane_id: 'p_split' } }));
  // typed is what slk had herdr type into a pane, in order.
  herdr.typed = () => herdr.sent('pane.send_input').map((r) => r.params);
  return herdr;
}

// knowsHelper waits until Slack has told slk who the helper is, a bot.
// Until then slk takes the helper for a person: it asks no verdict about
// a person's message, and does not ask once it knows better.
export const knowsHelper = (w) => w.slack.until(() => w.slack.sent('edge:users/info').some((r) => JSON.stringify(r.fields).includes('U0HELPER')), 'Slack\'s answer to slk on who U0HELPER is');

// openThreadAbove opens the thread of the message that many above the
// newest (k, Enter) and waits for the thread's side.
export async function openThreadAbove(tui, reply, up = 1) {
  for (let i = 0; i < up; i++) await tui.keys('k');
  await tui.keys('Enter');
  return tui.until((s) => s.includes('› Thread') && s.includes(reply), `the thread's side, with "${reply}"`);
}

// anthropic answers for Anthropic in a world made with hosts:
// ['api.anthropic.com'], and answers the list of what slk asked there, in
// order: { kind, model, effort, key, said }. A title's request has a user
// message of two parts (the thread's text and a reminder) and is answered
// with a task id and a name; a verdict's has one, and is answered
// "working". said is the user message's text.
export async function anthropic(w) {
  const asked = [];
  await w.slack.answer('api.anthropic.com', (fields, request) => {
    const parts = fields.messages?.[0]?.content || [];
    const kind = parts.length === 2 ? 'title' : 'verdict';
    asked.push({ kind, model: fields.model, effort: fields.output_config?.effort, key: request.headers['x-api-key'], said: parts.map((p) => p.text).join('\n'), system: (fields.system || []).map((p) => p.text).join('\n') });
    return { id: 'msg_behavior', type: 'message', role: 'assistant', model: fields.model, content: [{ type: 'text', text: kind === 'title' ? 'kiosk-12\nDelivery note' : 'w' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } };
  });
  return asked;
}

// rows is the long message's rows on a screen (workspace.mjs, LONG):
// each row's width, from its first word's first cell to its last word's
// last, and the cells left between that and the pane's right border.
export function rows(screen) {
  return screen.split('\n').filter((line) => /cell\d\d/.test(line)).map((line) => {
    const from = line.indexOf('cell');
    const to = line.lastIndexOf('cell') + 6;
    return { width: to - from, left: line.lastIndexOf('┃') - to };
  });
}
export const widest = (screen) => Math.max(...rows(screen).map((row) => row.width));

// guiCannotStart runs `slk gui` with its port taken by another program,
// so that it ends at once, and answers what it printed: the address it
// would have served at is in stderr, "could not start at <name>:<port>".
const taken = new WeakMap();
export async function guiCannotStart(w, port) {
  const ports = taken.get(w) || taken.set(w, new Set()).get(w);
  if (!ports.has(port)) {
    ports.add(port);
    await w.exec(['socat', `TCP-LISTEN:${port},fork,reuseaddr`, '/dev/null'], { detach: true });
    await until(async () => (await w.exec(['socat', '/dev/null', `TCP:127.0.0.1:${port}`], { allowFail: true })).code === 0, `a program listening on port ${port}`);
  }
  return w.slk(['gui', '--no-open']);
}

// signIn runs slk --add-workspace --browser in a terminal and gives it
// the run's invented token and cookie, as pasted from a browser; slk
// then asks Slack whose they are (auth.test). It answers the terminal.
export async function signIn(w) {
  const tui = await w.terminal({ cols: 200, args: ['--add-workspace', '--browser'] });
  await tui.until((s) => s.includes('cURL command or xoxc token:'), 'the prompt "cURL command or xoxc token:"');
  await tui.type(w.token);
  await tui.keys('Enter');
  await tui.until((s) => s.includes('d cookie:'), 'the prompt "d cookie:"');
  await tui.type(w.cookie);
  await tui.keys('Enter');
  return tui;
}

// ended waits until the program in a terminal has ended, and answers the
// screen it left.
export async function ended(tui, what) {
  await until(() => tui.exited(), what);
  return tui.screen();
}

// held waits until another program holds the lock on config.toml.lock.
export const held = (w) => until(async () => (await w.exec(['flock', '-n', lockFile(w), 'true'], { allowFail: true })).code !== 0, 'the lock on config.toml.lock held by another program');

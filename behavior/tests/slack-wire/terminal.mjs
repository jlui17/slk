// What the slack-wire tests read off slk's terminal.
import { until } from '../../harness/behavior.mjs';

// The status bar is the terminal's last line.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';

// connected waits until the status bar says Connected, and answers the
// screen.
export const connected = (tui) => tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" in the status bar');

// The requests of a record that are one of the methods named.
export const of = (requests, ...methods) => requests.filter((r) => methods.includes(r.method));

// What Slack's own client puts on every request, whatever it asks: the
// token, its ids and traces, its build and its mode.
const EVERY_REQUEST = /^(token|fp|slack_route|_x_\w+)$/;

// asked is what one request asks for: its fields without the ones every
// request carries.
export const asked = (request) => Object.fromEntries(Object.entries(request.fields).filter(([name]) => !EVERY_REQUEST.test(name)));

// openChannel opens a conversation by its name from the channel switcher:
// down its rows to the one named, then Enter.
export async function openChannel(tui, name) {
  await tui.keys('C-t');
  await tui.until((s) => s.includes('Switch Channel'), 'the channel switcher');
  const chosen = new RegExp(`│ ▌\\S ${name}\\s`);
  for (let i = 0; i < 8 && !chosen.test(await tui.screen()); i++) await tui.keys('Down');
  await tui.keys('Enter');
}

// held is an answer Slack keeps back: `await it.back` in an answer waits
// until the test calls it.letGo(). A test lets each one go before it
// ends, also when it fails: the fake's end waits for every request it
// was still answering.
export function held() {
  let letGo;
  const back = new Promise((resolve) => (letGo = resolve));
  return { back, letGo };
}

// slk writes its log into its working folder when it is started with DEBUG.
export const DEBUG = { SLK_DEBUG: '1' };

const readLog = async (w) => (await w.read(`${w.paths.work}/slk-debug.log`)) || '';

// withLog awaits a wait of a world whose slk was started with DEBUG and,
// when the wait fails, adds the lines of slk's log that match about to
// the failure. A screen that came out wrong does not say which way slk
// went; its log does.
export async function withLog(w, about, wait) {
  try {
    return await wait;
  } catch (e) {
    const log = await readLog(w).catch((err) => `(the log could not be read: ${err.message})`);
    e.message += `\nslk's log on ${about}:\n${log.split('\n').filter((line) => about.test(line)).join('\n') || '(nothing)'}`;
    throw e;
  }
}

// logSays waits for a line of slk's log and answers the log.
export async function logSays(w, pattern, what) {
  let log = '';
  try {
    return await until(async () => pattern.test((log = await readLog(w))) && log, `slk's log to say ${what}`, 5000);
  } catch (e) {
    throw new Error(`${e.message}. Its last lines:\n${log.split('\n').slice(-12).join('\n')}`);
  }
}

// What the shared-cache tests do in slk's container and read off its
// terminal, beside the harness's own doors.

// The status bar is the terminal's last line.
export const statusBar = (screen) => screen.split('\n').filter((line) => line.trim()).at(-1) || '';

// connected waits until the status bar says Connected, and answers the
// screen.
export const connected = (tui) => tui.until((s) => statusBar(s).includes('● Connected'), '"Connected" in the status bar');

// The requests of a record that are one of the methods named.
export const of = (requests, ...methods) => requests.filter((r) => methods.includes(r.method));

// sh runs a shell script in slk's container and answers { code, stdout,
// stderr }.
export const sh = (w, script, opts = {}) => w.exec(['sh', '-c', script], { allowFail: true, ...opts });

// Where slk keeps its cache, and the pictures it has drawn.
export const cacheFile = (w) => `${w.paths.data}/cache.db`;
export const imagesFolder = (w) => `${w.env.XDG_CACHE_HOME}/slk/images`;

// sql writes to the cache file with plain SQL, as a given: rows a build
// of slk left there before the test's slk starts, or the write of
// something that is not this slk. It answers { code, stdout, stderr }.
export const sql = (w, text, file = cacheFile(w)) => w.exec(['sqlite3', file], { input: text, allowFail: true });

// dump is every table of a cache file, its schema and its rows, as SQL.
export const dump = async (w, file = cacheFile(w)) => (await w.exec(['sqlite3', '-readonly', file, '.dump'])).stdout;

// exists says whether a file or a folder is there.
export const exists = async (w, file) => (await w.exec(['test', '-e', file], { allowFail: true })).code === 0;

// The sidebar lists #general above #launch: these open one or the other
// from the conversation that is open, by the sidebar's own keys.
export async function openLaunch(tui) {
  await tui.keys('h');
  await tui.keys('j');
  await tui.keys('Enter');
  await tui.until((s) => statusBar(s).includes('#launch'), '#launch open');
}
export async function openGeneral(tui) {
  await tui.keys('h');
  await tui.keys('k');
  await tui.keys('Enter');
  await tui.until((s) => statusBar(s).includes('#general'), '#general open');
}

// The badge beside #launch in the sidebar: the number after its name,
// 0 when there is none.
export const launchBadge = (screen) => Number(screen.match(/# launch +(\d+) *│/)?.[1] || 0);

// A message that mentions the reader, as Slack sends it on the socket,
// at a time of the test's choosing.
export const mention = (w, channel, ts, text) => ({ type: 'message', user: w.workspace.user('ben').id, text: `<@${w.workspace.self}> ${text}`, ts, team: w.workspace.team.id, channel: w.workspace.channel(channel).id, event_ts: ts, channel_type: 'channel', suppress_notification: false });

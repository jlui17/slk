// What every check of the thread page shares: the page's real assets
// served as internal/gui serves them, from a stub that plays slk and
// records every action POST instead of acting on it, and headless Chrome
// driven over the DevTools protocol with real key and mouse events.
// Nothing here can reach Slack. Every person and message is invented.
//
// A check file calls stub() and browser(), drives the page, calls
// check() for each expectation, and ends with done(), which exits
// non-zero on any failure. Chrome and its profile go however the check
// ends: done, a thrown step, a signal, or the deadline. Chrome starts
// once the check holds one of the machine's slots for page checks
// (slots.mjs), which goes back when the check ends.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { take, isQuietNow, QUIET_HOLD_MS } from './slots.mjs';
import { wholeKnown } from './whole/known.mjs';
import * as clock from './clock/clock.mjs';

export const here = path.dirname(new URL(import.meta.url).pathname);
export const assets = process.env.PAGE_TEST_ASSETS || path.resolve(here, '../../internal/gui/assets');
export const shots = process.env.PAGE_TEST_SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'page-test-shots-'));
fs.mkdirSync(shots, { recursive: true });
export const fixture = (...p) => path.join(here, 'fixture', ...p);
// LATE (PAGE_TEST_LATE, ms): how late a press a cell times itself goes
// out (browser, refusedPress).
const LATE = Number(process.env.PAGE_TEST_LATE) || 0;
// BLANK is a key of his that acts on nothing: F24 with Cmd, which every
// layer lets by (a key with Cmd is the browser's) and no listener of the
// page acts on. A modifier alone is no act at all (page.js, the gate).
export const BLANK = { key: 'F24', code: 'F24', windowsVirtualKeyCode: 135, modifiers: 4 };
// slk's answer to GET emoji-names (internal/gui's TestEmojiNamesFixture).
const emojiNames = fs.readFileSync(fixture('emoji', 'names.json'), 'utf8');
const pinnedDay = fs.readFileSync(fixture('pinned', 'day.html'), 'utf8');
// slk's answers at their defaults (written by TestThemesFixture and
// TestSettingsFixture): the themes with no theme files, and the settings.
const themesAnswer = { ...JSON.parse(fs.readFileSync(fixture('themes', 'answer.json'), 'utf8')), themes: [], skipped: [] };
const settingsAnswer = JSON.parse(fs.readFileSync(fixture('settings', 'answer.json'), 'utf8')).settings;
// slk's first-paint.css for each choice the checks make, "look theme
// mode" -> its text (internal/gui, TestFirstPaintFixture).
const firstPaint = JSON.parse(fs.readFileSync(fixture('first-paint', 'answer.json'), 'utf8'));

const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const APP_COOKIE = '__Host-t3slack';
const APP_COOKIE_VALUE = 'stub-cookie-not-the-token';
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
// A check that runs past this has hung. The longest take about 90 s on
// their own (layers-held.mjs, layers-mods.mjs).
const DEADLINE_MS = 480_000;
// The port slk gui serves a person's own signed-in app at unless his
// config names another (internal/config, DefaultGUIPort): no check's
// Chrome reaches it, by any name (browser()).
export const APP_PORT = 7740;

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;').replace(/'/g, '&#39;');

// unreadable is an expression for the page: the text shown inside the
// elements root (a selector) matches that is under 4.5:1 against the
// ground behind it, or drawn under something else, as [{ text, ratio }]
// or [{ text, under }]. Colours come from the computed styles, with each
// translucent ground and opacity laid over what is behind it. Text inside
// an element pictures (a selector) matches is left out: a picture of
// text, which nobody reads there. A colour in any other form than rgb()
// and color(srgb) (oklch, as a built-in theme gives its own) is read as
// the browser paints it, as MEASURE reads one; a colour the browser
// cannot paint ends the check with "cannot read this colour", where it
// was read as clear and its text called 1:1.
export const unreadable = (root, pictures = '') => `(() => {
  const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const painted = (c) => { if (!CSS.supports('color', c)) throw new Error('cannot read this colour: ' + c); paint.clearRect(0, 0, 1, 1); paint.fillStyle = c; paint.fillRect(0, 0, 1, 1); const d = paint.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const parse = (c) => { const m = c.match(/^rgba?\\(([^)]+)\\)$/); if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; } const n = c.match(/^color\\(srgb ([^)]+)\\)$/); if (!n) return painted(c); const p = n[1].replace('/', ' ').split(/\\s+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ground = (el) => { const cs = []; for (let a = el; a; a = a.parentElement) { const c = parse(getComputedStyle(a).backgroundColor); if (c[3] > 0) { cs.push(c); if (c[3] >= 1) break; } } let out = [0, 0, 0]; for (const c of cs.reverse()) out = out.map((v, i) => v * (1 - c[3]) + c[i] * c[3]); return out; };
  const out = [];
  for (const top of document.querySelectorAll(${JSON.stringify(root)})) {
    if (!top.getClientRects().length) continue;
    const walk = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = n.data.trim().slice(0, 40);
      const el = n.parentElement;
      if (!text || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
      if (${JSON.stringify(pictures)} && el.closest(${JSON.stringify(pictures)})) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getClientRects()[0];
      if (!r) continue;
      const [x, y] = [r.left + Math.min(4, r.width / 2), r.top + r.height / 2];
      // Text a scrolled box or the window clips is not shown.
      let shown = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight;
      for (let a = el.parentElement; a && shown; a = a.parentElement) {
        if (getComputedStyle(a).overflow === 'visible') continue;
        const b = a.getBoundingClientRect();
        shown = x >= b.left && x < b.right && y >= b.top && y < b.bottom;
      }
      if (!shown) continue;
      const at = document.elementFromPoint(x, y);
      if (at && !el.contains(at) && !at.contains(el)) { out.push({ text, under: (at.className || at.tagName) + '' }); continue; }
      const bg = ground(el);
      let fg = parse(getComputedStyle(el).color);
      let op = fg[3];
      for (let a = el; a; a = a.parentElement) op *= Number(getComputedStyle(a).opacity);
      fg = fg.slice(0, 3).map((v, i) => v * op + bg[i] * (1 - op));
      const [a, b] = [lum(fg), lum(bg)];
      const ratio = Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
      if (ratio < 4.5) out.push({ text, ratio });
    }
  }
  return out;
})()`;

// ---------- the page's assets, listed as the Go server lists them ----------
// A script too long for one file is a folder of parts there (assets/page is
// page.js), which slk joins in name order: assetNames has the script's
// name, and assetText its text as the page gets it. A copy of the assets
// from before the parts (PAGE_TEST_ASSETS) has the one file.
const partsOf = (name) => {
  const folder = path.join(assets, path.basename(name, '.js'));
  return name.endsWith('.js') && fs.existsSync(folder) ? fs.readdirSync(folder).filter((f) => f.endsWith('.js')).sort().map((f) => path.join(folder, f)) : [path.join(assets, name)];
};
export const assetText = (name) => partsOf(name).map((p) => fs.readFileSync(p, 'utf8')).join('');
export const assetNames = () => fs.readdirSync(assets).map((f) => (path.extname(f) ? f : `${f}.js`)).sort();
const listed = (ext, first) => assetNames().filter((f) => f.endsWith(ext)).sort((a, b) => (a === first ? -1 : b === first ? 1 : a < b ? -1 : 1));
const styles = listed('.css', 'page.css');
const scripts = listed('.js', 'page.js');
const icons = listed('.svg', '');
// The action table as Go has it (internal/gui): every type the page may
// post (actionArgs), and those it may post with no act of the reader's
// (postedAlone), which the template hands the page.
const goDir = path.join(assets, '..');
const goSrc = fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go')).map((f) => fs.readFileSync(path.join(goDir, f), 'utf8')).join('\n');
export const actionConst = Object.fromEntries([...goSrc.matchAll(/\b(Action\w+)\s*=\s*"([^"]+)"/g)].map((m) => [m[1], m[2]]));
const goTable = (name) => [...(goSrc.match(new RegExp(`var ${name} = map\\[string\\][^{]*\\{([\\s\\S]*?)\\n\\}`))?.[1] || '').matchAll(/^\s*(Action\w+):/gm)].map((m) => actionConst[m[1]]);
export const actionTypes = goTable('actionArgs');
export const postedAlone = goTable('postedAlone');
// The types slk marks as moving the keys (pageActions' moves, in
// internal/ui), which the template hands the page (meta "moves").
const uiDir = path.join(goDir, '..', 'ui');
export const actionsFile = path.join(uiDir, 'threadpage_actions_fork.go');
const pageActions = fs.readFileSync(actionsFile, 'utf8').match(/var pageActions = map\[string\]pageAction\{([\s\S]*?)\n\}/)?.[1] || '';
export const movers = [...pageActions.matchAll(/^\s*gui\.(Action\w+):\s*\{[^\n]*\bmoves: true\b/gm)].map((m) => actionConst[m[1]]);
// The types slk does not mark as moving (every other row of pageActions).
export const nonMovers = [...pageActions.matchAll(/^\s*gui\.(Action\w+):\s*\{/gm)].map((m) => actionConst[m[1]]).filter((t) => !movers.includes(t));
const rowsWith = (re) => [...pageActions.matchAll(/^\s*gui\.(Action\w+):\s*\{([^\n]*)$/gm)].filter((m) => re.test(m[2])).map((m) => actionConst[m[1]]);
// actionRows is every row of pageActions: its type and the rest of its
// line (its targets, and whether it moves, reads or is quiet).
export const actionRows = [...pageActions.matchAll(/^\s*gui\.(Action\w+):\s*\{([^\n]*)$/gm)].map((m) => ({ type: actionConst[m[1]], row: m[2] }));
// rowsWithSome is rowsWith for a field slk's table always has rows of:
// a table that gives none is not one this stub can stand in for.
const rowsWithSome = (re) => {
  const types = rowsWith(re);
  if (!types.length) throw new Error(`${actionsFile}: no row of pageActions matches ${re}`);
  return types;
};
// The quiet types (a draft write, a box's lists, the page's own reads):
// slk keeps no outcome and no id of one.
export const quietTypes = rowsWithSome(/\bquiet: true\b/);
// The types slk takes whatever place counter they name (its anyCounter
// rows), and look, a report that is no action.
export const anyCounterTypes = rowsWithSome(/\banyCounter:/);
export const staleExempt = [...anyCounterTypes, 'look'];
// slashText is the page's test for a slash command (page.js), read from
// the page so the stub and the page cannot differ: a send or a reply
// whose text it takes moves slk as a mover does.
export const slashText = eval(assetText('page.js').match(/^const slashText = (\/.*\/);$/m)[1]);
export const moves = (b) => movers.includes(b.type) || ((b.type === 'send' || b.type === 'reply') && slashText.test(b.text || ''));
const index = assetText('index.html')
  .replace(/\{\{range \.PostedAlone\}\}.*?\{\{end\}\}/s, [...postedAlone].sort().map((t) => `${t} `).join(''))
  .replace(/\{\{range \.Moves\}\}.*?\{\{end\}\}/s, [...movers].sort().map((t) => `${t} `).join(''))
  .replace(/\{\{range \.Styles\}\}.*?\{\{end\}\}/s, styles.map((s) => `<link rel="stylesheet" href="${s}">\n`).join(''))
  .replace(/\{\{range \.Scripts\}\}.*?\{\{end\}\}/s, scripts.map((s) => `<script src="${s}" defer></script>\n`).join(''));

// ---------- the stub slk ----------

// stub serves the page as slk's server does (wire.mjs holds it to that).
// part(name) is a part's HTML, undefined for a part the stub does not
// serve. action(body, res, req) answers an action POST, whose body it
// gets parsed; by default 202. A page's report of who is looking
// (look.js) goes to looks instead. other(name, req, res) may serve any
// other path and returns true when it did.
//
// push(...names) is one commit of slk's: the named parts as part(name)
// renders them now, with an author (by): the request whose outcome the
// commit changes, as slk settles a request in the commit of the update
// that handled it, else '' (Slack, a timer, slk on its own). A last
// argument { by, age, keyAt, place, process } names it instead: a
// request's id, 'terminal' (with age, the ms since the terminal's key,
// or keyAt, the key's performance.now() here, from which age is reckoned
// as each answer is written, as slk does), or ''. slk's
// place counter is a pair, { process, n } (PlaceCounter, internal/gui): it moves by itself
// (n goes up by one) in a commit that changes the stub's place (placeOf:
// what the conversation, thread and box parts show, the views shown and
// the form), and place (a number) or process set it instead; jump()
// moves it with no commit, as an update of slk's that moved its place and
// made no commit (the next commit's before shows it). Each commit
// carries the counter before it and after it. With s.blank, every part
// but outcomes renders empty, as slk's store is before a page joins.
// s.slowCommits (ms) answers each GET commits that much later, with age
// reckoned as the answer is written. PAGE_TEST_SLOW_START (ms) answers
// that much later the first GET commits of each page (since=0): a page
// that is loaded and that slk has not fed yet, as a busy machine shows
// it for a while; a check passes under it when it waits for the page's
// first draw and not for a time (b.drawn). s.slowFile ([name, ms])
// serves that one script or stylesheet that much later, as a busy
// machine does: the scripts before it have run by then and their
// requests may be answered. The page hears of each
// commit on the event stream (event: commit, which names the stub's
// process beside the version) and fetches every commit after the last it
// applied, naming the process that made it (GET
// commits?since=N&process=P); the log keeps the last 16, and a page
// further behind gets a snapshot of every part, by no one, as does one
// that comes back after the last page stopped reading, and one that
// names another process than the stub's (its slk started again),
// whatever the two numbers are.
// versions is each part's version: the commit that last changed it, which
// a part the page applied carries as its seen. gets counts each part the
// page fetched in a commit.
//
// The stub refuses at least what slk refuses, by default; a check that
// wants a kinder slk turns it off by name. As slk does, a request of a
// type slk has no row for, or with an id slk took already (all but the
// quiet types'), goes no further (ignored lists it). Then one that names
// a counter (place) that is not the stub's present one is refused as
// slk refuses it ("slk moved; nothing was sent."), in a commit of its
// own that changes only outcomes (none for a quiet type), and goes
// nowhere else (posts still has it; refusedStale lists it), unless its
// type is exempt (staleExempt) or the check turns s.refusesStale off.
//
// A request of a type slk marks as moving the keys (movers) settles as
// slk settles it: done in the commit of its move, by it (a push by its
// id that moves the stub's place, within handledMs of its 202 answer),
// or, when it moved nothing by then, in a commit of the outcomes alone,
// the request's, unless the check's own outcomes part names it by then.
// A move by it after that is slk's split order (Slack's answer and the
// move came apart), which a check names (splitSettle, s.splitSettle);
// without it the push throws. No other commit is credited to it: a
// commit is a request's only when the check says so (by, or its
// outcomes part changing that request's outcome). A check that answers
// movers itself, later, with what they change, says so (answersMovers,
// or a function that says it as each comes) and settles each in its
// outcomes part, as slk would.
//
// A prompt to the Claude Code session (send-to-session, and the first
// message that starts one: a start-session with a text) settles done the
// same way, in a commit of the outcomes alone handledMs after its 202
// answer, unless the check's outcomes part names it by then: slk says how
// each ended once the host answered, and the page waits for that word by
// the clock (session.js, sendWaitMs). A check that says how they end
// itself, later, says so (answersSends, or a function that says it as
// each comes). A prompt is no mover: a commit by one that moves slk's
// place, after the stub settled it, is no split order and does not
// throw (chosen-commits.mjs pushes one for every type that moves
// nothing).
//
// As slk does for a reader with pinned threads, the stub serves the
// pinned sidebar of a day of them (fixture/pinned/day.html), in its
// first commit, unless the check serves its own pinned part ('' for
// none).
const handledMs = 50;
// turnTimed is a session part with how long a running turn had worked when
// slk drew it in the turn's line, as a page writes it whose clock is not
// slk's (session.js, countTurn): the fixtures' day is past.
export const turnTimed = (html) => {
  const at = Number(html.match(/ data-now="(\d+)"/)?.[1]);
  return html.replace(/data-since="(\d+)">/g, (since, began) => {
    const s = at - began;
    return since + (s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
  });
};
// A page that takes lines (commits?...&lines=2) gets the Claude Code
// session's part as slk sends it (sentLines, internal/gui/partlines.go):
// the lines of its transcript, each its HTML or, where the part before
// had it (was.html, which commit was.set set), its place there.
// The fixtures and the checks' own parts do not say where a line ends, so
// the stub cuts the transcript itself, at each element that stands in it.
const lineMark = '<!--line-->';
const noEnd = new Set(['br', 'hr', 'img', 'input', 'wbr']);
export function sessionLines(html) {
  const talk = html.match(/<div class="sp-talk"[^>]* data-slot="talk">/);
  if (!talk) return null;
  const from = talk.index + talk[0].length;
  const lines = [];
  let at = from, depth = 0;
  for (const m of html.slice(from).matchAll(/<(\/?)([a-z][a-z0-9-]*)[^>]*?(\/?)>/g)) {
    if (m[1] && !depth) return { rest: html.slice(0, from) + lineMark + html.slice(at), lines };
    if (m[1]) depth--;
    else if (!m[3] && !noEnd.has(m[2])) depth++;
    if (depth) continue;
    const end = from + m.index + m[0].length;
    lines.push(html.slice(at, end));
    at = end;
  }
  return null;
}
function inLines(parts, was = { html: '', set: 0 }) {
  const now = sessionLines(parts.session || '');
  if (!now) return parts;
  const before = sessionLines(was.html)?.lines || [];
  let last = -1;
  const lines = now.lines.map((line) => {
    const at = before.indexOf(line, last + 1);
    return at < 0 ? line : (last = at);
  });
  return { ...parts, session: { from: was.set, lines, html: now.rest } };
}
const logSize = 16;
export const placeParts = ['channel', 'thread', 'box', 'channel-box', 'form', 'view-apphome', 'view-drafts', 'view-activity', 'view-threads'];
export const movedReason = 'slk moved; nothing was sent.';
const slowStart = Number(process.env.PAGE_TEST_SLOW_START) || 0;
// The run's look, read here: inside stub, process is the stub's own.
const runLook = process.env.PAGE_TEST_LOOK || '';
// rows is types a check adds as a feature would, each with the row slk
// would have for it (one that moves nothing). build is slk's build, which
// the frame and every commit event name (s.build): a stub with another
// plays a slk that was updated. process is the run of slk the stub is
// (one drawn per stub): a second stub with the first's plays the same slk
// answering again.
export async function stub({ part: served, action, other, parts = [], versions = {}, gets = {}, answersMovers = false, answersSends = false, refusesStale = true, splitSettle = false, rows = [], appHost = '', firstView = false, build = '0123456789abcdef', process = crypto.randomBytes(8).toString('hex') }) {
  const s = { build, versions, streams: new Set(), gets, posts: [], ignored: [], looks: [], commits: [], refusedStale: [], version: 0, place: 0, process, url: '', appSeen: [] };
  s.requests = []; // every request the stub got, as 'METHOD /path', in order
  // The settings, as slk keeps them (internal/settings): settings is the
  // reader's overrides, key -> value, which set-setting and reset-setting
  // change as slk does, and a check may set as another slk would;
  // settingDefaults is what Reset gives, the fixture's with the run's
  // look (PAGE_TEST_LOOK). settingsNow is slk's answer to GET settings; a
  // check gives a row more (a restart due, a value from config.toml)
  // with settingRows, key -> fields. settingList is the registry as the
  // fixture has it, which a check may give a setting of its own (with
  // its default in settingDefaults).
  s.settings = {};
  s.settingList = [...settingsAnswer];
  s.settingDefaults = { ...Object.fromEntries(settingsAnswer.map((x) => [x.key, x.value])), ...(runLook ? { 'page.look': runLook } : {}) };
  s.settingRows = {};
  s.setting = (key) => s.settings[key] ?? s.settingDefaults[key];
  s.settingsNow = () => ({
    settings: s.settingList.map((x) => ({
      ...x, value: s.setting(x.key), source: x.key in s.settings && s.settings[x.key] !== s.settingDefaults[x.key] ? 'override' : 'default', ...(s.settingRows[x.key] || {}),
    })),
    // settingsFailed is slk's sentence when its cache did not answer.
    ...(s.settingsFailed ? { failed: s.settingsFailed } : {}),
  });
  // themes is slk's answer to GET themes: no theme files, until a check
  // gives some.
  s.themes = themesAnswer;
  s.counter = () => ({ process: s.process, n: s.place });
  const part = (n) => served(n) ?? (n === 'pinned' ? pinnedDay : undefined);
  // present says whether p, a counter a request names, is slk's present
  // one.
  s.present = (p) => !!p && p.process === s.process && p.n === s.place;
  s.refusesStale = refusesStale;
  s.splitSettle = splitSettle;
  s.jump = () => {
    s.place++;
  };
  const keyAts = new WeakMap(); // a terminal commit -> its key's performance.now()
  const handling = new Map(); // ids of movers being handled -> whether the check answers it
  const took = new Set(); // the ids slk took (all but quiet types')
  const settled = new Set(); // ids the stub settled done
  const made = new Map(); // of those, id -> what its action made (Outcome.Made): a setting's row
  const prompts = new Set(); // those of them that are prompts to the session, which move nothing
  const named = (id) => (part('outcomes') || '').includes(`data-id="${esc(id)}"`);
  const withSettled = (html) => {
    const more = [...settled].filter((id) => !(html || '').includes(`data-id="${esc(id)}"`)).map((id) => `<i data-id="${esc(id)}" data-state="done"${made.has(id) ? ` data-made="${esc(made.get(id))}"` : ''}></i>`).join('');
    if (!more) return html;
    if (html === undefined) return `<div>${more}</div>`;
    const end = html.lastIndexOf('</');
    return end < 0 ? html : html.slice(0, end) + more + html.slice(end);
  };
  const staleOutcomes = []; // ids refused for a stale counter
  const withStale = (html) => {
    const more = staleOutcomes.filter((id) => !(html || '').includes(`data-id="${esc(id)}"`)).map((id) => `<i data-id="${esc(id)}" data-state="refused">${esc(movedReason)}</i>`).join('');
    if (!more) return html;
    if (html === undefined) return `<div>${more}</div>`;
    const end = html.lastIndexOf('</');
    return end < 0 ? html : html.slice(0, end) + more + html.slice(end);
  };
  const render = (n) => {
    if (s.blank && n !== 'outcomes') return '';
    const out = n === 'outcomes' ? withStale(withSettled(part('outcomes'))) : part(n);
    return typeof out === 'object' && out !== null ? out.html : out;
  };
  // states is each request's outcome as the last commit of the outcomes
  // part had it: the request a commit settles or moves on is its author.
  let states = new Map();
  const statesOf = (html) => new Map([...(html || '').matchAll(/data-id="([^"]*)" data-state="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const tell = () => {
    for (const res of s.streams) res.write(`event: commit\ndata: ${JSON.stringify({ version: s.version, process: s.process, build: s.build })}\n\n`);
  };
  // placeOf is the stub's place: what its place parts show (of pagePlace,
  // internal/ui), read from them as rendered now.
  const placeOf = () => JSON.stringify(placeParts.map((n) => {
    const h = render(n);
    if (h === undefined || h === null) return null;
    if (n === 'form') return h;
    if (n.startsWith('view-')) return h ? 'shown' : '';
    return /data-team="[^"]*"[^>]*?data-thread="[^"]*"|data-thread="[^"]*"/.exec(h)?.[0] || '';
  }));
  let placeNow = null;
  let sessionNow = { html: '', set: 0 }; // the session part as the last commit had it, and the commit that set it
  const sessionWas = new WeakMap(); // a commit of it -> what it was before
  s.push = (...args) => {
    const opts = typeof args.at(-1) === 'object' ? args.pop() : {};
    const names = new Set(args);
    const before = s.counter();
    const was = placeNow;
    placeNow = placeOf();
    const moved = was !== null && was !== placeNow;
    // slk's rule: a mover settles done in the commit of its move, by it.
    // A move by one the stub settled already (it moved nothing in its
    // first handledMs) is slk's split order, which a check names
    // (splitSettle): Slack's answer and the move came apart.
    if (moved && opts.by && handling.has(opts.by) && !handling.get(opts.by) && !s.splitSettle && !named(opts.by)) {
      handling.delete(opts.by);
      settled.add(opts.by);
      names.add('outcomes');
    } else if (moved && opts.by && settled.has(opts.by) && !prompts.has(opts.by) && !s.splitSettle) {
      throw new Error(`a commit by ${opts.by} moves slk's place after the stub settled it (slk settles a mover in the commit of its move): name splitSettle for slk's split order, or answersMovers`);
    }
    const c = { version: ++s.version, by: '', before, place: before, parts: {} };
    for (const n of names) {
      const html = render(n);
      if (html === undefined) continue;
      c.parts[n] = html;
      s.versions[n] = c.version;
    }
    if ('outcomes' in c.parts) {
      const now = statesOf(c.parts.outcomes);
      c.by = [...now].find(([id, st]) => states.get(id) !== st)?.[0] || '';
      states = now;
    }
    if ('by' in opts) c.by = opts.by;
    if ('age' in opts) c.age = opts.age;
    if ('keyAt' in opts) c.age = 0;
    if ('process' in opts) s.process = opts.process;
    if ('place' in opts) s.place = opts.place;
    else if (moved) s.place++;
    if ('process' in opts && 'before' in opts) c.before = opts.before;
    c.place = s.counter();
    // In slk's order (Commit, internal/gui): version, by, age, before, place, parts.
    const { version, by, age, parts } = c;
    const out = { version, by, ...(age !== undefined ? { age } : {}), before: c.before, place: c.place, parts };
    if ('keyAt' in opts) keyAts.set(out, opts.keyAt);
    if ('session' in parts) {
      sessionWas.set(out, sessionNow);
      sessionNow = { html: parts.session, set: version };
    }
    s.commits.push(out);
    if (s.commits.length > logSize) s.commits.shift();
    tell();
    return out;
  };
  // moved is a commit of slk's whose place moved where the stub's place
  // parts do not show it (the rest of pagePlace, internal/ui): the app slk is in,
  // the message an edit is of, a move slk set up to land later. names
  // and opts as push's; the counter moves by one.
  s.moved = (...args) => {
    const opts = typeof args.at(-1) === 'object' ? args.pop() : {};
    return s.push(...args, { ...opts, place: s.place + 1 });
  };
  s.push(...parts, ...(parts.includes('pinned') || versions.pinned ? [] : ['pinned']), { by: '' });
  // commitsSince answers GET commits?since=N&process=P (of: P), with the
  // session part in its lines when the page takes them: when its lines= is
  // s.lines.asked, as s.lines.sent has them. A check that plays a slk of
  // before sets both.
  s.lines = { asked: '2', sent: inLines };
  const commitsSince = (q, of, lines) => {
    const since = /^\d+$/.test(q ?? '') ? Number(q) : NaN;
    const first = s.commits[0]?.version ?? s.version + 1;
    if (Number.isNaN(since) || since > s.version || since < first - 1 || (of && of !== s.process)) {
      const all = {};
      for (const n of Object.keys(s.versions)) {
        const html = render(n);
        if (html !== undefined) all[n] = html;
      }
      return { snapshot: true, commits: [{ version: s.version, by: '', before: s.counter(), place: s.counter(), parts: lines ? s.lines.sent(all) : all }] };
    }
    const aged = (c) => (keyAts.has(c) ? { ...c, age: Math.trunc(performance.now() - keyAts.get(c)) } : c);
    return { snapshot: false, commits: s.commits.filter((c) => c.version > since).map((c) => (lines ? { ...aged(c), parts: s.lines.sent(c.parts, sessionWas.get(c)) } : aged(c))) };
  };
  const server = http.createServer((req, res) => {
    const base = `/${TOKEN}/`;
    s.requests.push(`${req.method} ${req.url}`);
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Cache-Control', 'no-store');
    // With appHost, the app's own host name (internal/gui/apphost.go) by
    // its rules: the token URL sets the cookie and goes to /; with the
    // cookie, only the page's own requests (Sec-Fetch-Site same-origin, or
    // none for / opened as a document; a write with the exact Origin) are
    // served, under the token's path. appSeen keeps each request to it.
    if (appHost && (req.headers.host || '').toLowerCase().startsWith(appHost + ':')) {
      const h = req.headers;
      const seen = { method: req.method, url: req.url, site: h['sec-fetch-site'] || '', dest: h['sec-fetch-dest'] || '', origin: h.origin || '', cookie: (h.cookie || '').includes(APP_COOKIE + '='), status: 0 };
      s.appSeen.push(seen);
      const answer = (status) => {
        seen.status = status;
        res.statusCode = status;
        res.end(status === 404 ? '404 page not found\n' : '');
      };
      if (req.method === 'GET' && req.url === base) {
        res.setHeader('Set-Cookie', `${APP_COOKIE}=${APP_COOKIE_VALUE}; Path=/; Max-Age=34560000; HttpOnly; Secure; SameSite=Strict`);
        res.setHeader('Location', '/');
        return answer(303);
      }
      if (!(h.cookie || '').split(/;\s*/).includes(`${APP_COOKIE}=${APP_COOKIE_VALUE}`)) return answer(404);
      const navigate = h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document';
      const own = h['sec-fetch-site'] === 'same-origin' || (h['sec-fetch-site'] === 'none' && navigate && req.method === 'GET' && req.url === '/');
      if (!own || (req.method !== 'GET' && req.method !== 'HEAD' && h.origin !== `http://${h.host}`)) return answer(403);
      seen.status = 200;
      req.url = base + req.url.slice(1);
    }
    const name = req.url.slice(base.length);
    let out; // a part's HTML, read once
    if (req.method === 'GET' && req.url === base) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      // firstView: the frame starts in the thread view when the pinned
      // part names an open thread, as slk serves it (internal/gui/firstview.go).
      const inThread = firstView && /class="pn"[^>]* data-open="[^"]+"/.test(part('pinned') || '');
      // The page as slk serves it: its build in the template's place for
      // it, and every setting the page's files read on the root under
      // its attribute (settings.go, withSettings).
      const page = index.replace(/\{\{range \.Build\}\}.*?\{\{end\}\}/s, s.build)
        .replace('data-look="t3"', s.settingList.filter((x) => x.attr).map((x) => `${x.attr}="${esc(s.setting(x.key))}"`).join(' '));
      res.end(inThread ? page.replace('id="frame" data-view="slack"', 'id="frame" data-view="thread"') : page);
    } else if (req.method === 'GET' && (styles.includes(name) || scripts.includes(name) || icons.includes(name))) {
      res.setHeader('Content-Type', name.endsWith('.css') ? 'text/css; charset=utf-8' : name.endsWith('.svg') ? 'image/svg+xml' : 'text/javascript; charset=utf-8');
      const file = assetText(name);
      if (s.slowFile?.[0] === name) setTimeout(() => res.end(file), s.slowFile[1]);
      else res.end(file);
    } else if (req.method === 'GET' && name === 'first-paint.css') {
      // The chosen theme's colours for the first paint, as slk writes
      // them (firstpaint.go): Default's for a theme the stub does not
      // have, and an empty sheet for a choice the fixture leaves out.
      const id = s.setting('page.theme');
      const has = [...s.themes.builtin, ...s.themes.themes].some((t) => t.id === id);
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.end(firstPaint[`${s.setting('page.look')} ${has ? id : 'default'} ${s.setting('page.mode')}`] || '');
    } else if (req.method === 'GET' && name.startsWith('commits')) {
      const answer = () => {
        const asked = new URL(name, 'http://x/').searchParams;
        const a = commitsSince(asked.get('since'), asked.get('process'), asked.get('lines') === s.lines.asked);
        for (const c of a.commits) for (const n of Object.keys(c.parts)) s.gets[n] = (s.gets[n] || 0) + 1;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(a));
      };
      const late = s.slowCommits || (name === 'commits?since=0&process=&lines=2' ? slowStart : 0);
      if (late) setTimeout(answer, late);
      else answer();
    } else if (req.method === 'GET' && name.startsWith('part/') && (out = render(name.slice(5))) !== undefined) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(out);
    } else if (req.method === 'GET' && name === 'events') {
      res.setHeader('Content-Type', 'text/event-stream');
      // retry: how long after the stream drops the page dials again.
      res.write(`retry: 250\nevent: commit\ndata: ${JSON.stringify({ version: s.version, process: s.process, build: s.build })}\n\n`);
      s.streams.add(res);
      // As slk does when the last page stops reading: the log goes and the
      // version moves on, so a page that comes back gets a snapshot.
      req.on('close', () => {
        s.streams.delete(res);
        if (s.streams.size) return;
        s.commits = [];
        s.version++;
      });
    } else if (req.method === 'POST' && name === 'action') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const b = JSON.parse(body);
        // A page's report of who is looking (look.js) is not an action
        // a check makes: it goes to looks, answered, and nowhere else.
        if (b.type === 'look') {
          s.looks.push(b);
          res.statusCode = 202;
          return res.end();
        }
        s.posts.push(b);
        // In slk's order: a type slk has no row for, or an id it took
        // already, goes no further (ignored); then an old counter is
        // refused.
        const quiet = quietTypes.includes(b.type);
        if (!movers.includes(b.type) && !nonMovers.includes(b.type) && !rows.includes(b.type) || (!quiet && took.has(b.id))) {
          s.ignored.push(b);
          res.statusCode = 202;
          return res.end();
        }
        if (!quiet) took.add(b.id);
        if (s.refusesStale && !staleExempt.includes(b.type) && !s.present(b.place)) {
          s.refusedStale.push(b);
          res.statusCode = 202;
          res.end();
          if (!quiet) {
            staleOutcomes.push(b.id);
            s.push('outcomes', { by: b.id });
          }
          return;
        }
        if (moves(b)) {
          const answers = typeof answersMovers === 'function' ? answersMovers() : answersMovers;
          handling.set(b.id, answers);
          const end = res.end.bind(res);
          res.end = (...a) => {
            if (res.statusCode !== 202) {
              handling.delete(b.id);
              settled.delete(b.id);
            } else {
              setTimeout(() => {
                if (!handling.delete(b.id) || answers || named(b.id)) return;
                settled.add(b.id);
                s.push('outcomes', { by: b.id });
              }, handledMs);
            }
            return end(...a);
          };
        }
        if ((b.type === 'send-to-session' || (b.type === 'start-session' && typeof b.text === 'string')) && !(typeof answersSends === 'function' ? answersSends() : answersSends)) {
          const end = res.end.bind(res);
          res.end = (...a) => {
            if (res.statusCode === 202) {
              setTimeout(() => {
                if (named(b.id)) return;
                settled.add(b.id);
                prompts.add(b.id);
                s.push('outcomes', { by: b.id });
              }, handledMs);
            }
            return end(...a);
          };
        }
        // A setting's write is kept and settled as slk does, unless the
        // check answers it itself (ownSettings).
        if ((b.type === 'set-setting' || b.type === 'reset-setting') && !s.ownSettings) {
          if (b.type === 'reset-setting' || b.value === s.settingDefaults[b.key]) delete s.settings[b.key];
          else s.settings[b.key] = b.value;
          res.statusCode = 202;
          res.end();
          settled.add(b.id);
          // The outcome carries the setting's row as it is now
          // (threadpage_settings_fork.go, settingsOutcome).
          made.set(b.id, JSON.stringify(s.settingsNow().settings.find((x) => x.key === b.key) || null));
          return s.push('outcomes', { by: b.id });
        }
        if (action) return action(b, res, req);
        res.statusCode = 202;
        res.end();
      });
    } else if (other?.(name, req, res)) {
      // The check's own answer.
    } else if (req.method === 'GET' && name === 'emoji-names') {
      // Every standard emoji's character by its name (emojinames.go).
      res.setHeader('Content-Type', 'application/json');
      res.end(emojiNames);
    } else if (req.method === 'GET' && name === 'themes') {
      // slk's answer (pagethemes.go): the variables a file may set, the
      // built-in themes, and the reader's files.
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(s.themes));
    } else if (req.method === 'GET' && name === 'settings') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(s.settingsNow()));
    } else {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  s.url = `http://127.0.0.1:${server.address().port}/${TOKEN}/`;
  if (appHost) {
    s.wayIn = `http://${appHost}:${server.address().port}/${TOKEN}/`;
    s.appUrl = `http://${appHost}:${server.address().port}/`;
  }
  return s;
}

// ---------- headless Chrome over the DevTools protocol ----------

function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const p of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

let stopChrome = () => {};
process.on('exit', () => stopChrome());
// A check whose runner went (tools/page-test-run.mjs, killed outright)
// ends too: nobody reads its result, and it holds a slot. The runner can
// be gone before this line (the parent is then 1). A check that another
// check starts has the name of the runner too and is not its child: it
// runs on for as long as its own parent does.
const runner = Number(process.env.PAGE_TEST_RUNNER);
if (runner && [runner, 1].includes(process.ppid)) {
  setInterval(() => {
    if (process.ppid === runner) return;
    console.log(`ERROR its runner (pid ${runner}) is gone: the check ends`);
    process.exit(1);
  }, 1000).unref();
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(1));
process.on('uncaughtException', (e) => {
  console.log('ERROR', e?.stack || e);
  process.exit(2);
});
process.on('unhandledRejection', (e) => {
  console.log('ERROR', e?.stack || e);
  process.exit(2);
});
let deadline = null;
let deadlineMs = 0;
// deadlineIn sets the time a check may run before it counts as hung; a
// generated check that walks many cells (hold-gate-random.mjs) takes longer.
export function deadlineIn(ms) {
  clearTimeout(deadline);
  deadlineMs = ms;
  deadline = setTimeout(() => {
    console.log(`ERROR the check ran past ${ms / 1000} s`);
    process.exit(2);
  }, ms).unref();
}
deadlineIn(DEADLINE_MS);

// browser starts headless Chrome at width x height on a profile of its
// own and returns the helpers that drive it. Chrome runs in a process
// group of its own, which goes whole when this process exits, with the
// profile. flags are more of Chrome's command-line switches, but for what
// Chrome resolves, which is set here alone: 127.0.0.1 and no other host,
// so a link the page opens goes nowhere and no check reaches by its name
// an app that runs on this machine; and the names in loopbackNames, which
// two callers alone may ask for, each for its own (static.mjs):
// shortaddress.mjs, and the behavior tests' page (behavior/harness/page.mjs).
// Nothing
// resolves at APP_PORT, whatever the host. It waits
// first for one of the machine's slots (slots.mjs), a quiet one when
// asked (PAGE_TEST_QUIET=1: the runner's alone runs, and a landing's
// second run of a failed check; PAGE_TEST_QUIET=wait: one it waits for
// however long, where the first is taken as things are after
// QUIET_WAIT_MS first in line), and says how long it waited. A quiet slot
// keeps other checks out for QUIET_HOLD_MS; that second run's does while
// it runs, and so does that of a check that passes quietThroughout, whose
// quiet rows come later than that. The time
// waited is not the check's, so the deadline starts again from there.
export async function browser({ width = 760, height = 900, flags = [], loopbackNames = [], quietThroughout = false } = {}) {
  const bin = chromePath();
  if (!bin) throw new Error('no Chrome found: install Google Chrome, or set CHROME to a Chrome or Chromium binary');
  const resolves = flags.find((f) => /^--(host-rules|host-resolver-rules|proxy-)/.test(f));
  if (resolves) throw new Error(`a check does not set what its Chrome resolves or goes through (${resolves}): browser() does`);
  // Each name becomes part of the resolver's rule below, so it is one
  // name under .localhost and nothing a rule could read more into.
  const notLoopback = loopbackNames.find((name) => typeof name !== 'string' || !/^[a-z0-9-]+\.localhost$/.test(name));
  if (notLoopback !== undefined) throw new Error(`${JSON.stringify(notLoopback)} is not a loopback name (one label and .localhost): browser() resolves no other`);
  clearTimeout(deadline);
  const quiet = ['1', 'wait'].includes(process.env.PAGE_TEST_QUIET);
  const waits = process.env.PAGE_TEST_QUIET === 'wait';
  const slot = await take({ quiet, ...(waits && { quietWaitMs: Infinity }), ...((waits || quietThroughout) && { quietHoldMs: Infinity }), what: `${path.basename(process.argv[1] || '')} of ${path.resolve(here, '../..')}` });
  console.log(`INFO slot: waited ${(slot.waitedMs / 1000).toFixed(1)} s for a ${quiet ? 'quiet ' : ''}slot, ${slot.others} others held`);
  if (quiet) console.log(`INFO slot: keeps the others out ${slot.quietUntil === Infinity ? 'while it runs' : `for ${QUIET_HOLD_MS / 1000} s`}`);
  deadlineIn(deadlineMs);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'page-test-chrome-'));
  // The pipe is there to end Chrome when this process goes without its
  // exit (killed outright): Chrome quits once the pipe's other end is shut.
  const chrome = spawn(bin, [
    '--remote-debugging-pipe', '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--remote-debugging-port=0',
    // The first rule that matches a host is the one Chrome follows, so
    // APP_PORT is shut before any host is let through. An EXCLUDE would
    // let its host through at every port, that one too.
    `--host-resolver-rules=${[`MAP *:${APP_PORT} ~NOTFOUND`, 'MAP 127.0.0.1 127.0.0.1', ...loopbackNames.map((name) => `MAP ${name} 127.0.0.1`), 'MAP * ~NOTFOUND'].join(' , ')}`,
    `--user-data-dir=${profile}`, `--window-size=${width},${height}`, ...clock.chromeFlags, ...flags, 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], detached: true });
  for (const end of chrome.stdio.slice(3)) end.on('error', () => {}).unref();
  const stopOthers = stopChrome; // a check can open more than one
  stopChrome = () => {
    stopOthers();
    // Chrome keeps its socket in a folder it makes in the Mac's own temp
    // folder (whatever TMPDIR says) and names in the profile; it removes
    // it as it quits, and SIGKILL leaves it, so it goes here: this
    // Chrome's own, never another's of the same name pattern.
    let socket = '';
    try {
      socket = fs.readlinkSync(path.join(profile, 'SingletonSocket'));
    } catch {}
    // One that has ended by itself is let be: its pid can be another's.
    if (chrome.exitCode === null && chrome.signalCode === null) {
      try {
        process.kill(-chrome.pid, 'SIGKILL');
      } catch {}
    }
    fs.rmSync(profile, { recursive: true, force: true });
    if (path.basename(path.dirname(socket)).startsWith('com.google.Chrome.')) fs.rmSync(path.dirname(socket), { recursive: true, force: true });
  };
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try {
      port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
    } catch {}
  }
  if (!port) throw new Error(`Chrome (${bin}) did not start`);
  // quietSlot: whether it runs on a quiet slot now (slots.mjs).
  const b = { consoleLines: [], get quietSlot() { return isQuietNow(slot); } };
  // The clipboard of this Chrome's page is the stand-in's (clipboardStandIn):
  // its text and whether a write is denied are kept here, so they outlast
  // each document, and the page asks for them.
  const clip = { text: '', denied: false };
  const clipboardAsked = ({ payload, executionContextId }) => {
    const { id, op, text } = JSON.parse(payload);
    if (op === 'write') clip.text = text;
    // The document that asked may be gone by now: nothing waits there.
    b.cdp('Runtime.evaluate', { contextId: executionContextId, expression: `${CLIPBOARD_PAGE}.answer(${id}, ${op === 'denied' && clip.denied})` }).catch(() => {});
  };
  // tabs is every tab Chrome has open.
  b.tabs = async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((t) => t.type === 'page');
  const ws = new WebSocket((await b.tabs())[0].webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0;
  const waiting = new Map();
  // b.listen(f) hands f every event the page's target sends (a trace's
  // events, say), and gives back what stops it.
  const listeners = new Set();
  b.listen = (f) => (listeners.add(f), () => listeners.delete(f));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    clock.arrives(m.id, () => takeMessage(m));
  };
  const takeMessage = (m) => {
    if (m.id && waiting.has(m.id)) {
      clock.answered(m.id);
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    }
    if (m.method === 'Runtime.exceptionThrown') b.consoleLines.push('EXCEPTION ' + JSON.stringify(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled') b.consoleLines.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') b.consoleLines.push('log ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
    if (m.method === 'Runtime.bindingCalled' && m.params.name === CLIPBOARD_NODE) clipboardAsked(m.params);
    if (m.method) for (const f of listeners) f(m);
  };
  const sendCall = (method, params, ofCheck) => {
    const id = ++seq;
    if (ofCheck) clock.called(id, method, params);
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((r, j) => waiting.set(id, (m) => (m.error ? j(new Error(method + ': ' + m.error.message)) : r(m.result))));
  };
  // On the real clock each call goes out in the order it was made, an
  // input among them.
  b.cdp = (method, params = {}) => (clock.on && method.startsWith('Input.') ? clock.named(params).then((p) => sendCall(method, p, true)) : sendCall(method, params, true));
  // Every press a check sends, a mouse's mousePressed or a finger's
  // touchStart, starts as the reader's does: he looks before he presses,
  // so it waits until the page would take it by the still rule
  // (slk.clickWaits at each point, asked again after the wait), and the
  // page must then admit its pointerdown: a toast it raises
  // (page.js, refuse, admit) fails the cell with "press refused at the
  // start", the press released again. A cell that wants a press refused
  // at its start says why before it (b.refusedPress(why)): that press
  // is sent at once and judged by the cell. presses counts them for the
  // file's tally (done).
  //
  // A timed press: one a cell means for a moment, so long after a change.
  // The cell names the moment, at, a time on the page's clock
  // (performance.now(); b.whenTrue gives the change's), for refusedPress
  // (the press sent next, b.mouse's or one the cell sends through b.cdp)
  // and for a key. Chrome gives the event
  // that time as its timeStamp, which is what the page judges a press by,
  // however late the press gets there; a sleep on this side's clock sent
  // it late on a loaded machine, past the moment it was for. The press
  // goes out once the page's clock is at its moment (stamp), so the cell
  // sleeps nothing before it. PAGE_TEST_LATE=500 sends every press a cell
  // times itself (one refusedPress names, an unseen key) 500 ms late, to
  // find a cell that still counts on it arriving in time.
  let refusedNext = '';
  let pressAt = null;
  b.refusedPress = (why, { at = null } = {}) => {
    refusedNext = why;
    pressAt = at;
  };
  // stamp waits until the page's clock is at at, and gives at as the
  // protocol's timestamp (nothing for a press with no time of its own).
  let timeKept = false;
  const stamp = async (at) => {
    if (at == null) return {};
    if (!Number.isFinite(at)) throw new Error(`a timed press with no time (at: ${at}): the change it counts from never came`);
    if (!timeKept) throw new Error('a timed press before b.timedPresses(): the check runs that row first, which proves Chrome keeps the time a press names');
    const origin = await b.js(`new Promise((r) => setTimeout(() => r(performance.timeOrigin), Math.max(0, ${at} - performance.now())))`);
    return { timestamp: (origin + at) / 1000 };
  };
  const late = () => (LATE ? sleep(LATE) : null);
  // timedPresses is the row a check that times presses runs first: a key
  // sent with a time 300 ms back reaches the page with that timeStamp. A
  // Chrome that no longer keeps the named time fails this one row.
  b.timedPresses = async () => {
    await b.seen();
    // 300 ms back is a time of this page: its clock is past it first.
    await b.js('new Promise((r) => setTimeout(r, Math.max(0, 320 - performance.now())))');
    const [origin, now] = await b.js(`(window.__namedKey = null, addEventListener('keydown', function f(e) { if (e.key !== ${JSON.stringify(BLANK.key)}) return; removeEventListener('keydown', f, true); window.__namedKey = e.timeStamp; }, true), [performance.timeOrigin, performance.now()])`);
    const named = now - 300;
    await b.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...BLANK, timestamp: (origin + named) / 1000 });
    await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK, timestamp: (origin + named) / 1000 });
    await b.ended();
    const got = await b.js('window.__namedKey');
    timeKept = true;
    check('Chrome gives a key the time the check names for it (300 ms back): a timed press is judged by its own time, however late it arrives', got != null && Math.abs(got - named) <= 1, { named: Math.round(named * 10) / 10, got });
  };
  // whenTrue starts watching the page for test, an expression of the
  // page's, and answers the time on the page's clock at which it first
  // held: now when it holds already, else in the change of the document
  // that made it hold (a MutationObserver's call: before the page paints
  // the change, and before a frame's tick would see it), or null when it
  // did not hold within ms. Call it before what brings the change, and
  // await it after; a timed press is so long after its answer.
  b.whenTrue = (test, ms = 3000) => b.js(`new Promise((done) => {
    const holds = () => (${test}
);
    if (holds()) return done(performance.now());
    const o = new MutationObserver(() => { if (!holds()) return; o.disconnect(); clearTimeout(t); done(performance.now()); });
    const t = setTimeout(() => { o.disconnect(); done(null); }, ${ms});
    o.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  })`);
  // untilClickActs waits until the page says a press at each point would
  // act by the still rule (slk.clickWaits answers 0 at all of them), as a
  // reader who looks before he clicks. It asks again after each wait: the
  // wait's clock (Node's timer) is not the clock the press is judged by
  // (its event's timeStamp), and a press after a single wait came 1 ms
  // inside the still time. Every wait for the still rule is this one
  // (tools/pagetest/static.mjs). It says how long it waited, and what the
  // page still answered if it never said 0.
  b.untilClickActs = async (...points) => {
    let waited = 0;
    let left = 0;
    for (let i = 0; i < 10; i++) {
      left = Math.max(...(await Promise.all(points.map(([x, y]) => b.js(`(typeof slk !== 'undefined' && slk.clickWaits?.(${x}, ${y})) || 0`)))));
      if (!left) break;
      waited += left;
      await sleep(left);
    }
    return { waited, left };
  };
  const rawCdp = b.cdp;
  // view is the size of the view a check last set (b.size, or the
  // protocol's own call), null before the first.
  let view = null;
  b.cdp = async (method, params = {}) => {
    // Chrome's own copy, cut and paste commands work on the Mac's clipboard.
    const toMac = method === 'Input.dispatchKeyEvent' && (params.commands || []).find((c) => /copy|cut|paste/i.test(c));
    if (toMac) throw new Error(`key not sent: ${CLIPBOARD_RULE} (Chrome's ${toMac} command works on the Mac's)`);
    // A picture of the whole view is asked for as a clip of the whole
    // view. The view is drawn at two pixels a point in a window that has
    // one, and Chrome takes a picture with no clip by drawing the page
    // at twice its size for that moment: a pointer at rest at x, y is then
    // over what the page has at x/2, y/2, so the page gets a mouseover
    // there and one back at x, y after, each a move of the pointer to it
    // (page.js, slk.pointerMoved), and what the pointer rested on is no
    // longer under it. A clip is drawn at the picture's scale with the
    // page's size as it was: the same picture, and the pointer stays
    // (picture-pointer.mjs holds both).
    if (method === 'Emulation.setDeviceMetricsOverride') view = { width: params.width, height: params.height };
    if (method === 'Page.captureScreenshot' && !params.clip && view) params = { ...params, clip: { x: 0, y: 0, ...view, scale: 1 } };
    const mouse = method === 'Input.dispatchMouseEvent' && params.type === 'mousePressed';
    const finger = method === 'Input.dispatchTouchEvent' && params.type === 'touchStart';
    if (!mouse && !finger) return rawCdp(method, params);
    const why = refusedNext;
    refusedNext = '';
    presses.sent++;
    if (why) {
      // A press the cell sends itself takes the named time here;
      // b.mouse's has it already (pressAt is null by now).
      if (pressAt != null) params = { ...params, ...(await stamp(pressAt)) };
      pressAt = null;
      await late();
      presses.named.set(why, (presses.named.get(why) || 0) + 1);
      return rawCdp(method, params);
    }
    const points = mouse ? [[params.x, params.y]] : params.touchPoints.map((p) => [p.x, p.y]);
    await b.seen();
    const still = await b.untilClickActs(...points);
    if (still.left) throw new Error(`press not sent: the still time at (${points.map((p) => p.map(Math.round).join(',')).join(' ')}) still pending after ${Math.round(still.waited)} ms (page ${await b.js('document.visibilityState')})`);
    if (still.waited) presses.waited++;
    const before = await b.js(`(() => {
      if (typeof slk === 'undefined' || !slk.toast) return null;
      if (!window.__pressToasts) {
        window.__pressToasts = [];
        const own = slk.toast;
        slk.toast = function (text, kind) { window.__pressToasts.push(String(text)); return own.call(this, text, kind); };
      }
      return [window.__pressToasts.length];
    })()`);
    const r = await rawCdp(method, params);
    if (!before) return r;
    const toasts = await b.js(`window.__pressToasts.slice(${before[0]})`);
    if (!toasts.length) return r;
    if (mouse) await rawCdp(method, { ...params, type: 'mouseReleased', buttons: 0 });
    else await rawCdp(method, { type: 'touchEnd', touchPoints: [] });
    const refused = `press refused at the start (${points.map((p) => p.map(Math.round).join(',')).join(' ')}): toast ${JSON.stringify(toasts)}`;
    throw new Error(refused);
  };
  b.js = async (expr) => {
    const r = await b.cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(expr + ': ' + JSON.stringify(r.exceptionDetails.exception?.description));
    return r.result.value;
  };
  // seen is what every input below waits for: a page behind another tab
  // (a click that opened a link) draws nothing, and the reader looks at
  // it first, so it is brought to the front.
  b.seen = async () => {
    if ((await b.js('document.visibilityState')) === 'hidden') await b.cdp('Page.bringToFront', {});
  };
  // key presses k, a key name or one character; a capital is shifted.
  // repeat holds it down for that many of the keyboard's auto-repeats
  // before it comes up. Enter or Space on a question's answer waits
  // first, as a reader who looks at the question before he answers it,
  // until the page would take it (ask.js: the answer's button still for
  // the still time); unseen sends it at once, and a press with a time
  // of its own (at) at that time.
  b.key = async (k, { shift = false, ctrl = false, meta = false, alt = false, repeat = 0, unseen = false, at = null } = {}) => {
    if (!unseen) await b.seen();
    else await late();
    if (!unseen && at == null && (k === 'Enter' || k === ' ') && !ctrl && !meta && !alt) {
      const answer = await b.js(`(() => {
        const a = document.activeElement;
        if (typeof slk === 'undefined' || !slk.ask?.current()?.answers.some((x) => x.button === a)) return null;
        const r = a.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      })()`);
      if (answer) await b.untilClickActs(answer);
    }
    // An Enter after the one that ran a row of the list of actions waits
    // as well, as a reader who looks at what the row opened, until the
    // page would take it (page.js, slk.enterWaits).
    if (!unseen && at == null && k === 'Enter') for (let left; (left = await b.js("(typeof slk !== 'undefined' && slk.enterWaits?.()) || 0")); ) await sleep(left + 1);
    const when = await stamp(at);
    let [code, vk, text] = KEYS[k] || [/^\d$/.test(k) ? `Digit${k}` : `Key${k.toUpperCase()}`, k.toUpperCase().charCodeAt(0), k];
    if (ctrl || meta || (alt && k.length === 1 && k !== ' ')) text = '';
    const modifiers = (shift || (k.length === 1 && k !== k.toLowerCase()) ? 8 : 0) | (ctrl ? 2 : 0) | (meta ? 4 : 0) | (alt ? 1 : 0);
    const down = { type: text ? 'keyDown' : 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk, text, unmodifiedText: text, modifiers, ...when };
    await b.cdp('Input.dispatchKeyEvent', down);
    for (let i = 0; i < repeat; i++) {
      await new Promise((r) => setTimeout(r, 40));
      await b.cdp('Input.dispatchKeyEvent', { ...down, autoRepeat: true });
    }
    await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers, ...when });
    await b.ended();
    await b.keepsLayerRule(`key ${k}`);
  };
  // blankKey presses BLANK, down then up (down only with up false).
  b.blankKey = async ({ up = true } = {}) => {
    await b.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...BLANK });
    if (up) await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...BLANK });
  };
  b.type = async (text, { unseen = false } = {}) => {
    if (!unseen) await b.seen();
    await b.cdp('Input.insertText', { text });
    await b.ended();
  };
  // ended waits until the page judged the end of the reader's last act
  // (page.js, judgeEnd): its task was queued on a message channel before
  // this one's.
  b.ended = () => b.js('new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(0); c.port2.postMessage(0); })');
  // asReader runs expr in the page inside a key of the reader's own (a
  // real BLANK, which every layer lets by), as a key that selects a
  // message or moves the keyboard would: the page moves the selection and
  // the keyboard's column only inside the reader's act (select.js), and
  // the act counts as one (page.js, slk.inAct and a token's acted). expr is an
  // expression (the page's policy allows no eval). Returns its value.
  // A BLANK the page stops before it reaches the listener runs
  // nothing, and its listener goes with it: left armed, it would run the
  // next asReader's expr at a later BLANK of the test's own.
  b.asReader = async (expr) => {
    await b.seen();
    await b.js(`(() => { window.__readerOut = undefined; window.__readerExpr = () => (${expr}
); window.__readerF = function f(e) { if (e.key !== ${JSON.stringify(BLANK.key)}) return; removeEventListener('keydown', f, true); e.stopImmediatePropagation(); e.preventDefault(); window.__readerOut = window.__readerExpr(); }; addEventListener('keydown', window.__readerF, true); })()`);
    await b.blankKey();
    await b.ended();
    await b.js("(removeEventListener('keydown', window.__readerF, true), 0)");
    return b.js('window.__readerOut');
  };
  // layerRule, once a check turns it on (the walks do), checks the page's
  // rule for the cursor and the layers after every key and press the
  // check sends: with a layer open, the cursor is inside the top layer
  // (page.js, cursorToTop);
  // for a layer that says it draws nothing (drawsNothing), its key line
  // shows its prompt, and the cursor is in no other layer. A layer with
  // no el that does not say so breaks the rule. done fails the check on
  // a break, naming the act and the layers.
  b.layerRule = false;
  b.keepsLayerRule = async (what) => {
    if (!b.layerRule) return;
    const r = await b.js(`(() => {
      if (typeof slk === 'undefined') return '';
      // A layer open for a message names it on every control it has: it
      // lies in that message, or under its data-of (page.js, slk.layerOf).
      for (const l of slk.layers) {
        const m = l.open() && l.target?.();
        const el = m && l.el?.();
        if (!el) continue;
        const bad = [el, ...el.querySelectorAll('*')].filter((c) => slk.acting(c) === c && (c.closest('article.msg')?.id || c.closest('[data-of]')?.dataset.of || '') !== m.el.id);
        if (bad.length) return 'the ' + l.name + ', open for ' + m.el.id + ', has controls that do not name it: ' + bad.slice(0, 3).map((c) => c.tagName + '.' + String(c.className).split(' ')[0] + ' "' + (c.textContent || '').trim().slice(0, 30) + '"').join(', ');
      }
      const t = slk.top();
      // While his press is down no act has ended: a key then is dropped
      // (a press over a layer) and the press lands at its release, where
      // the rule is checked.
      if (!t || slk.pressOn?.()) return '';
      const a = document.activeElement;
      const on = !a || a === document.body ? 'the body' : a.tagName + (a.id ? '#' + a.id : '') + '.' + String(a.className).split(' ')[0];
      const open = slk.layers.filter((l) => l.open()).map((l) => l.name).join(', ') + ' open, ';
      if (t.drawsNothing) {
        const prompt = t.mode?.active() ? t.mode.hints()[0]?.label : '';
        const shown = document.getElementById('hints')?.textContent || '';
        if (!prompt || !shown.includes(prompt)) return open + 'the key line shows "' + shown.slice(0, 80) + '", not the ' + t.name + "'s prompt";
        const inOther = slk.layers.find((l) => l !== t && l.open() && l.el?.()?.contains(a));
        return inOther ? open + 'the cursor on ' + on + ', inside the ' + inOther.name + ', under the ' + t.name : '';
      }
      const el = t.el?.();
      if (!el) return open + 'the ' + t.name + ' draws nothing and does not say so (drawsNothing)';
      return el.contains(a) ? '' : open + 'the cursor on ' + on + ', outside the ' + t.name;
    })()`);
    if (r) layerBreaks.push(`after ${what}: ${r}`);
  };
  // mouse moves the mouse to x, y, and with press clicks there; modifiers
  // as the protocol counts them (4: meta). A click comes as the reader
  // aims one: the mouse arrives at x, y first, from a pixel away when the
  // last click left it there, so a page that moved under it since
  // (page.js, "A click after the page moved") takes the click as aimed.
  // A mouse moved there without a press rests there: the next click is
  // a resting pointer's. A press refusedPress named a moment for (at) has
  // that time, its move and its release with it.
  let clickedAt = null;
  b.mouse = async (x, y, press, modifiers = 0) => {
    const when = await stamp(press ? pressAt : null);
    if (press) pressAt = null;
    if (press && clickedAt && clickedAt[0] === x && clickedAt[1] === y) await b.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + 1, y, ...when });
    clickedAt = press ? [x, y] : null;
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, ...when });
    if (!press) return;
    // Its press waits as the reader does (b.cdp, b.seen).
    await b.cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers, ...when });
    await b.cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers, ...when });
    await b.ended();
    await b.keepsLayerRule(`press at ${Math.round(x)},${Math.round(y)}`);
  };
  // click clicks the middle of the first element selector finds; with
  // scroll, after scrolling it into view.
  b.click = async (selector, { scroll = false, modifiers = 0 } = {}) => {
    const r = await b.js(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; ${scroll ? "e.scrollIntoView({ block: 'nearest' });" : ''} const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    if (!r) throw new Error('nothing matches ' + selector);
    await b.mouse(r[0], r[1], true, modifiers);
  };
  // eased waits until every fade the page runs has ended (motion.css: a
  // transition, which has an end; a spinner is an animation and has
  // none). A check that reads what a fade brings out waits here and
  // never for a time, and so does every picture but one of a fade.
  b.eased = () => b.js('Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => 0))).then(() => 0)');
  // fading: the frame is of a motion stopped part way, in which text
  // fades out or in: its contrast is not measured.
  b.shot = async (name, { fading = false } = {}) => {
    if (!fading) await b.eased();
    const r = await b.cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shots, name), Buffer.from(r.data, 'base64'));
    await wholeOrGone(b, name);
    if (process.env.PAGE_TEST_CONTRAST && !fading) await contrast(b, name);
  };
  // size sets the viewport, then has the browser draw a frame, which is
  // when it tells the page of the new size. The 250 ms after it is a
  // sleep. With a wait for the new size and two frames in its place,
  // layers-resize-held's order C (the height closes a question, then his
  // key) once failed alone, his key holding nothing: that was the page's
  // fault (page.js, judgeEnd: the end of a move of the pointer took his
  // choice), and with it fixed the wait passed 6 runs of 6. The sleep
  // stays until the other checks are measured without it.
  b.size = async (w, h) => {
    await b.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false });
    await b.cdp('Page.captureScreenshot', { format: 'png' });
    await sleep(250);
  };
  // drawn waits until the page that is loading has drawn for the first
  // time: a new document (not the one a navigation or a reload is
  // leaving), loaded, and, where it is slk's page, fed and painted: slk's
  // first commits applied and what they show on screen, which is when the
  // page sets where his keys are (page.js: paintFirst, slk.chosen). A page
  // whose first commits show no conversation, thread or view has nothing
  // to paint first, and is drawn two frames after they are applied. How
  // long that takes is the machine's: a check that loads or reloads the
  // page waits here and never for a time (static.mjs holds it; b.open and
  // b.reload end in it, and a page that loads itself again is followed by
  // it, after b.leaving). What the page still waits for after DRAWN_IN is
  // thrown, and the check ends there.
  const DRAWN_IN = 30_000;
  const undrawn = `(() => {
    if (window.__leaving) return 'the page before it is still there';
    if (document.readyState !== 'complete') return 'its document is still ' + document.readyState;
    if (typeof slk === 'undefined' || slk.chosen?.()) return '';
    if (typeof version !== 'number' || typeof firstPaintDue !== 'boolean') return 'page.js no longer has version and firstPaintDue, which b.drawn (tools/pagetest/lib.mjs) reads';
    if (!version) return "slk's first commits are not applied";
    return firstPaintDue ? 'the first paint of what slk shows is still owed' + (document.visibilityState === 'hidden' ? ' (the page is hidden, and paints nothing)' : '') : 'frames';
  })()`;
  b.leaving = () => b.js('(window.__leaving = 1, 0)').catch(() => {});
  b.drawn = async () => {
    const t0 = Date.now();
    for (;;) {
      const waits = await b.js(undrawn).catch(() => 'it has no document to ask yet');
      if (!waits) return;
      if (waits === 'frames') {
        await b.js('new Promise((r) => { const t = setTimeout(r, 1000); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); })').catch(() => {});
        return;
      }
      if (Date.now() - t0 > DRAWN_IN) throw new Error(`the page was not drawn in ${DRAWN_IN / 1000} s: ${waits}`);
      await sleep(20);
    }
  };
  // open loads url, and reload loads the page again; each waits until
  // the new page is drawn.
  b.open = async (url) => {
    await b.leaving();
    await b.cdp('Page.navigate', { url });
    await b.drawn();
  };
  b.reload = async () => {
    await b.leaving();
    await b.cdp('Page.reload', {});
    await b.drawn();
  };
  // scriptErrors is what the page's scripts threw or logged as errors,
  // less a resource that was not there (a part the stub does not serve).
  b.scriptErrors = () => b.consoleLines.filter((l) => !l.includes('Failed to load resource'));
  await b.cdp('Runtime.enable');
  await b.cdp('Log.enable');
  await b.cdp('Page.enable');
  await clock.attach(sendCall);
  await b.cdp('Runtime.addBinding', { name: CLIPBOARD_NODE });
  await b.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${clipboardStandIn})(${JSON.stringify(CLIPBOARD_NODE)}, ${JSON.stringify(CLIPBOARD_PAGE)})` });
  b.clipboard = {
    read: async () => clip.text,
    mark: async (s) => {
      clip.text = s;
      return 'ok';
    },
    denyWrites: (on) => {
      clip.denied = on;
    },
    copyKey: async () => {
      await b.js(`(() => { window.__copyKeyF = function f(e) { if (e.key !== 'c' || !e.metaKey) return; removeEventListener('keydown', f); if (!e.defaultPrevented) ${CLIPBOARD_PAGE}.command('copy'); }; addEventListener('keydown', window.__copyKeyF); })()`);
      await b.key('c', { meta: true });
      await b.js("(removeEventListener('keydown', window.__copyKeyF), 0)");
    },
  };
  await b.size(width, height);
  await presetLook(b);
  return b;
}

// presetLook runs every check in the system theme the run names:
// PAGE_TEST_THEME=dark or light is the system's setting. The run's look
// (PAGE_TEST_LOOK=slk or t3) is the stub's default for the look setting
// (stub, settingDefaults).
async function presetLook(b) {
  const theme = process.env.PAGE_TEST_THEME;
  if (theme) await b.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }] });
}

// No check works on the Mac's clipboard: a run would put its text where
// the person at this Mac copies and pastes, and print what he had copied
// in a failing row. The page's clipboard in every check is this stand-in,
// which browser() runs in each document before the page's scripts: its
// navigator.clipboard keeps its text in the check's own process, and
// refuses a write as Chrome does: with the document not focused, with
// the permission denied (denyWrites), and with no press of the reader's
// behind the call (in headless Chrome a write with no click, or 6 s after
// one, got "Write permission denied": docs/fork.md, "Copy goes through
// slk's copy"). The text may come later than the press (a ClipboardItem's
// promise): the call is what Chrome judges. No part of the page reads the
// clipboard, and a read is refused. A page that is not a secure context
// has no navigator.clipboard, as in Chrome. document.execCommand's copy
// and cut go to the stand-in too, on every page, and its paste does
// nothing, as Chrome answers a page.
const CLIPBOARD_RULE = "a check uses the stand-in clipboard (clipboardOf), never the Mac's";
const CLIPBOARD_NODE = '__clipboardNode'; // the page's call to this process (a binding)
const CLIPBOARD_PAGE = '__clipboardStandIn'; // this process's calls to the page
function clipboardStandIn(toNode, name) {
  const waiting = new Map();
  let asked = 0;
  const ask = (op, text) => new Promise((r) => {
    waiting.set(++asked, r);
    window[toNode](JSON.stringify({ id: asked, op, text }));
  });
  const refused = (method, why) => new DOMException(`Failed to execute '${method}' on 'Clipboard': ${why}`, 'NotAllowedError');
  async function write(method, text) {
    if (!document.hasFocus()) throw refused(method, 'Document is not focused.');
    const pressed = navigator.userActivation.isActive;
    if ((await ask('denied')) || !pressed) throw refused(method, 'Write permission denied.');
    await ask('write', await text());
  }
  const read = (method) => async () => {
    throw refused(method, 'Read permission denied.');
  };
  const clipboard = {
    writeText: (s) => write('writeText', () => String(s)),
    write: ([item]) => write('write', async () => (item.types.includes('text/plain') ? new Response(await item.getType('text/plain')).text() : '')),
    readText: read('readText'),
    read: read('read'),
  };
  if (isSecureContext) Object.defineProperty(Navigator.prototype, 'clipboard', { get: () => clipboard, configurable: true });
  // command is Chrome's copy or cut: the event, on what is selected, then
  // what the page left to the browser, the selection's text.
  function command(type) {
    const a = document.activeElement;
    const sel = getSelection();
    // A field's selection is the one, unless the page selected text outside it.
    const field = a && typeof a.selectionStart === 'number' && a.selectionStart !== a.selectionEnd && sel.isCollapsed ? a : null;
    const at = field || (sel.rangeCount ? sel.getRangeAt(0).startContainer : null);
    const data = new DataTransfer();
    const left = ((at && (at.nodeType === 1 ? at : at.parentElement)) || document.body).dispatchEvent(new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true, composed: true }));
    const text = left ? (field ? field.value.slice(field.selectionStart, field.selectionEnd) : sel.toString()) : data.getData('text/plain');
    if (text) ask('write', text);
    if (left && text && type === 'cut') exec.call(document, 'delete');
    return true;
  }
  const exec = Document.prototype.execCommand;
  Document.prototype.execCommand = function (c, ...rest) {
    const type = String(c).toLowerCase();
    if (type === 'paste') return false;
    if (type === 'copy' || type === 'cut') return navigator.userActivation.isActive && command(type);
    return exec.call(this, c, ...rest);
  };
  window[name] = {
    answer(id, value) {
      waiting.get(id)?.(value);
      waiting.delete(id);
    },
    command,
  };
}

// clipboardOf is the clipboard of b's Chrome, the stand-in's:
//   read()          its text
//   mark(s)         puts s on it; says 'ok'
//   denyWrites(on)  the page's write permission denied, or as Chrome
//                   starts with again
//   copyKey()       the reader's own ⌘C: the key, and when the page lets
//                   it by, the copy Chrome runs from it (the copy event,
//                   then the selection's text on the clipboard), which
//                   asks no permission
export const clipboardOf = (b) => b.clipboard;

// lookOf is the look and theme the page in b shows (look-t3.js), for a
// check whose expected sizes or colours are the look's own.
export const lookOf = (b) => b.js(`({ look: document.documentElement.dataset.look, theme: document.documentElement.dataset.theme })`);

// confirmed is what the page in b says was done, oldest first: the words
// of each toast in its corner (toasts.js: a toast's title is its first
// sentence without the full stop, put back here before what is under
// it), then the key line's word of no kind, where a confirmation is said
// when a menu stands in the toasts' corner; in the slk look, which draws
// no toasts, the key line's word.
// confirms says whether one of them is want, with or without want's last
// full stop.
export const confirmed = (b) => b.js(`(() => {
  const line = [...document.querySelectorAll('#keyline .toast:not([hidden])')];
  if (document.documentElement.dataset.look !== 't3') return line.map((t) => t.title);
  return [...[...document.querySelectorAll('#toasts .toast-card')].filter((c) => c.getClientRects().length).map((c) => {
    const [title, under] = [c.querySelector('.t b').textContent, c.querySelector('.tt')?.textContent || ''];
    return under ? title + (/[!?]$/.test(title) ? ' ' : '. ') + under : title;
  }), ...line.filter((t) => !t.dataset.kind).map((t) => t.title)];
})()`);
export const confirms = async (b, want) => (await confirmed(b)).some((t) => t === want || `${t}.` === want);

const KEYS = {
  Enter: ['Enter', 13, '\r'], Escape: ['Escape', 27, ''], Tab: ['Tab', 9, ''], Backspace: ['Backspace', 8, ''],
  ArrowDown: ['ArrowDown', 40, ''], ArrowUp: ['ArrowUp', 38, ''], ArrowLeft: ['ArrowLeft', 37, ''], ArrowRight: ['ArrowRight', 39, ''],
  ' ': ['Space', 32, ' '],
  PageDown: ['PageDown', 34, ''], PageUp: ['PageUp', 33, ''], Home: ['Home', 36, ''], End: ['End', 35, ''],
};

// ---------- contrast ----------

// MEASURE, run in the page (b.js), measures every text the reader can
// see: each element with text of its own, on screen and not covered (a
// shade over the page covers what it dims). What is under it is the page's ground and the
// fill of each box it sits in, the selection's fill (a ::before) too;
// its colour is taken with its own and its boxes' opacity.
export const MEASURE = `(() => {
  const paint = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const parse = (c) => {
    let m = c.match(/^rgba?\\(([\\d.]+),\\s*([\\d.]+),\\s*([\\d.]+)(?:,\\s*([\\d.]+))?\\)$/);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    m = c.match(/^color\\(srgb ([\\d.]+) ([\\d.]+) ([\\d.]+)(?: \\/ ([\\d.]+))?\\)$/);
    if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]];
    // Any other colour (oklch, as a built-in theme gives its own): as the
    // browser paints it.
    if (!CSS.supports('color', c)) return null;
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = c;
    paint.fillRect(0, 0, 1, 1);
    const d = paint.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // under is what an element's text sits on: the page's ground, then the
  // fill of each box it is in, a selection's ::before fill too (a box
  // drawn under its row; a rule or a bar beside the text is no fill).
  const under = (el) => {
    const chain = [];
    for (let a = el; a; a = a.parentElement) chain.unshift(a);
    let bg = [255, 255, 255, 1];
    for (const a of chain) {
      const c = parse(getComputedStyle(a).backgroundColor);
      if (c && c[3] > 0) bg = over(c, bg);
      const p = getComputedStyle(a, '::before');
      const f = parse(p.backgroundColor);
      if (p.content !== 'none' && p.position === 'absolute' && f && f[3] > 0 && parseFloat(p.width) > 20 && parseFloat(p.height) > 10) bg = over(f, bg);
    }
    return bg;
  };
  // kind is what the report names an element's text for.
  const kind = (el) => el.closest('.msg.sel, .lrow[aria-current], .frame.list-keys .kb, .jump-row.at, .complete .row.at, .irow.pick') ? 'selected'
    : el.matches('.newline') ? 'newline' : el.closest('.body a') ? 'link' : el.matches('.time') ? 'time'
    : el.matches('.msg:not(.pending) .body p, .msg:not(.pending) .body li') ? 'body' : 'other';
  const name = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].map((c) => '.' + c).join('');
  const out = [];
  const els = [...document.querySelectorAll('body *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && /[A-Za-z0-9]/.test(n.data)));
  for (const el of els) {
    const s = getComputedStyle(el);
    if (s.visibility !== 'visible') continue;
    const range = document.createRange();
    const text = [...el.childNodes].find((n) => n.nodeType === 3 && /[A-Za-z0-9]/.test(n.data));
    range.selectNodeContents(text);
    const r = [...range.getClientRects()].find((x) => x.width > 0 && x.height > 0);
    if (!r || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
    const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 6), r.top + r.height / 2);
    if (!hit || !(el.contains(hit) || hit.contains(el))) continue;
    let opacity = 1;
    for (let a = el; a; a = a.parentElement) opacity *= +getComputedStyle(a).opacity;
    const bg = under(el);
    const fg = parse(s.color);
    if (!fg) { out.push({ el: name(el), ratio: 0, color: s.color, kind: kind(el) }); continue; }
    fg[3] *= opacity;
    out.push({ el: name(el), text: text.data.trim().slice(0, 24), ratio: Math.round(ratio(over(fg, bg), bg) * 100) / 100, kind: kind(el) });
  }
  // A box's placeholder, where it shows.
  for (const t of document.querySelectorAll('textarea, input[type=text]')) {
    if (t.value || !t.placeholder || !t.getClientRects().length || getComputedStyle(t).visibility !== 'visible') continue;
    const fg = parse(getComputedStyle(t, '::placeholder').color);
    if (fg) out.push({ el: name(t) + '::placeholder', text: t.placeholder.slice(0, 24), ratio: Math.round(ratio(over(fg, under(t)), under(t)) * 100) / 100, kind: 'placeholder' });
  }
  return out;
})()`;

// contrast, with PAGE_TEST_CONTRAST set, measures every text a
// screenshot in the t3 look shows (MEASURE): any under 4.5:1 fails, and
// the lowest of each goes in contrast.jsonl beside the screenshots.
async function contrast(b, name) {
  const { look, theme } = await lookOf(b);
  if (look !== 't3') return;
  const m = await b.js(MEASURE);
  const low = m.reduce((a, x) => (!a || x.ratio < a.ratio ? x : a), null);
  const file = path.basename(process.argv[1], '.mjs');
  fs.appendFileSync(path.join(shots, 'contrast.jsonl'), JSON.stringify({ file, shot: name, theme, measured: m.length, lowest: low }) + '\n');
  check(`${name}, t3 ${theme}: every text is 4.5:1 or more (lowest ${low?.ratio})`, m.every((x) => x.ratio >= 4.5), m.filter((x) => !(x.ratio >= 4.5)).slice(0, 6));
}

// ---------- whole or gone ----------

// WHOLE reads what the page shows and returns each breach of one rule
// (found), and how many toasts show (toasts): what is on screen is whole
// or gone.
//
//   hint     a hint of the key line has a label beside its key, and it
//            and every key cap on the page lie whole in what clips them
//   control  a button or a field lies whole in the window and in every
//            box that clips it
//   toast    a toast likewise (the pinned move's, the key line's word,
//            a card in the corner), and none lies over the selected
//            message's bar of actions; one may lie over the message's
//            lines under the bar, where toasts.js puts it
//   layer    an open layer (slk.layers) likewise
//
// A box that clips is an ancestor with overflow hidden or clip; one that
// scrolls (auto, scroll, or hidden and scrolled by a script) cuts
// nothing, since what it hides is a scroll away, and neither does the
// window of a page that scrolls. What lies wholly outside its clip is
// gone. A breach is worded by what is cut and what cuts it, by id or
// first class, never by text or a message's id, so the same fault reads
// the same in every check.
const WHOLE = `(() => {
  if (typeof slk === 'undefined' || !document.body) return { found: [], toasts: 0 };
  const W = innerWidth, H = innerHeight, out = [], styles = new Map();
  let toasts = 0;
  const cs = (e) => styles.get(e) || (styles.set(e, getComputedStyle(e)), styles.get(e));
  const own = (e) => (e.id && !/[0-9]/.test(e.id) ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(' ')[0] : '');
  const name = (e) => e.tagName.toLowerCase() + own(e);
  // where names e and the nearest part above it that has an id.
  const where = (e) => {
    if (e.parentElement?.id === 'hints') return 'a hint of the key line';
    let a = e.parentElement;
    const near = !own(e) && a && a !== document.body ? name(a) + ' > ' : '';
    while (a && !(a.id && !/[0-9]/.test(a.id))) a = a.parentElement;
    return near + name(e) + (a && !near.includes('#' + a.id) ? ' in #' + a.id : '');
  };
  // said is what e says, for a failure to tell one hint or button from
  // the next; the breach's own words leave it out.
  const said = (e) => (e.textContent || e.getAttribute('aria-label') || e.getAttribute('placeholder') || '').replace(/ +/g, ' ').trim().slice(0, 40);
  const seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, opacityProperty: true, visibilityProperty: true });
  const sides = (v, c) => [v[0] < c[0] - 1 && 'left', v[1] < c[1] - 1 && 'top', v[2] > c[2] + 1 && 'right', v[3] > c[3] + 1 && 'bottom'].filter(Boolean);
  const scrolls = document.scrollingElement.scrollHeight > H + 1 || document.scrollingElement.scrollWidth > W + 1;
  // cut is what cuts e and on which sides, or null: whole, gone, or
  // only scrolled out.
  const cut = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H || !seen(e)) return null;
    const v = [r.left, r.top, r.right, r.bottom];
    // An ancestor clips e only if it holds e's place: every ancestor of
    // a box in the flow, the nearest placed one of an absolute box, none
    // of a fixed one.
    let place = cs(e).position;
    for (let a = e.parentElement; a && a !== document.documentElement && place !== 'fixed'; a = a.parentElement) {
      const s = cs(a);
      if (place === 'absolute' && s.position === 'static' && s.transform === 'none') continue;
      place = s.position;
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const b = a.getBoundingClientRect();
      const c = [b.left + a.clientLeft, b.top + a.clientTop, b.left + a.clientLeft + a.clientWidth, b.top + a.clientTop + a.clientHeight];
      const lets = [s.overflowX === 'visible', s.overflowY === 'visible'];
      const scroller = [/auto|scroll/.test(s.overflowX) || a.scrollLeft !== 0, /auto|scroll/.test(s.overflowY) || a.scrollTop !== 0];
      for (const x of [0, 1]) {
        if (lets[x]) continue;
        if (v[x + 2] <= c[x] || v[x] >= c[x + 2]) return null;
        const over = sides(v, c).filter((side) => (x ? /top|bottom/ : /left|right/).test(side));
        if (over.length && !scroller[x]) return { by: name(a), sides: over, box: v.map(Math.round), clip: c.map(Math.round) };
        v[x] = Math.max(v[x], c[x]);
        v[x + 2] = Math.min(v[x + 2], c[x + 2]);
      }
    }
    const over = scrolls ? [] : sides(v, [0, 0, W, H]);
    return over.length ? { by: 'the window', sides: over, box: v.map(Math.round), clip: [0, 0, W, H] } : null;
  };
  const whole = (rule, e) => {
    const c = cut(e);
    if (c) out.push({ breach: rule + ': ' + where(e) + ' is cut by ' + c.by, of: said(e), sides: c.sides, box: c.box, clip: c.clip });
  };
  for (const h of document.querySelectorAll('#hints > *')) {
    if (!seen(h)) continue;
    const keys = [...h.querySelectorAll('kbd')];
    const label = [...h.childNodes].filter((n) => n.nodeName !== 'KBD').map((n) => n.textContent).join('').trim();
    if (keys.length && !label) out.push({ breach: 'hint: the key ' + keys.map((k) => k.textContent).join(' ') + ' of the key line has no label', of: said(h), sides: [], box: [], clip: [] });
    whole('hint', h);
  }
  for (const k of document.querySelectorAll('kbd')) if (!k.closest('#hints')) whole('hint', k);
  for (const c of document.querySelectorAll('button, [role="button"], input:not([type="hidden"]), textarea, select')) if (!c.closest('#hints')) whole('control', c);
  const bars = [...document.querySelectorAll('.msg.sel > .acts')].filter(seen).map((m) => m.getBoundingClientRect()).filter((b) => b.width);
  for (const t of document.querySelectorAll('#pn-toast, .toast, .toast-card')) {
    whole('toast', t);
    const r = t.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !seen(t)) continue;
    toasts++;
    for (const b of bars) {
      if (r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1) out.push({ breach: 'toast: ' + where(t) + " lies over the selected message's bar", of: said(t), sides: [], box: [r.left, r.top, r.right, r.bottom].map(Math.round), clip: [b.left, b.top, b.right, b.bottom].map(Math.round) });
    }
  }
  for (const l of slk.layers || []) {
    const e = l.open() && l.el?.();
    if (e) whole('layer', e);
  }
  return { found: out, toasts };
})()`;

// wholeBreaches is what WHOLE finds on the page as it is now, for the
// check of the rule itself (toasts.mjs).
export const wholeBreaches = async (b) => (await b.js(WHOLE)).found;

// wholeOrGone runs WHOLE at a screenshot (b.shot). done judges what it
// found against whole/known.mjs; with PAGE_TEST_WHOLE=record nothing is
// judged and every screenshot's breaches go in whole.jsonl beside the
// screenshots, which is how the known list is made.
const whole = { shots: new Set(), read: 0, ms: 0, slowest: 0, found: [], toasts: 0 };
const wholeRecord = process.env.PAGE_TEST_WHOLE === 'record';
async function wholeOrGone(b, shot) {
  const from = performance.now();
  const { found, toasts } = await b.js(WHOLE);
  const ms = performance.now() - from;
  if (toasts) whole.toasts++;
  whole.shots.add(shot);
  whole.read++;
  whole.ms += ms;
  whole.slowest = Math.max(whole.slowest, ms);
  for (const f of found) if (!whole.found.some((x) => x.shot === shot && x.breach === f.breach)) whole.found.push({ shot, ...f });
  if (!wholeRecord) return;
  const size = await b.js('[innerWidth, innerHeight, document.documentElement.dataset.look || ""]');
  fs.appendFileSync(path.join(shots, 'whole.jsonl'), JSON.stringify({ file: path.basename(process.argv[1], '.mjs'), run: process.pid, shot, size, ms: Math.round(ms), found }) + '\n');
}

// wholeDone judges the file's screenshots. A breach fails unless a row
// of whole/known.mjs names it at that screenshot of this check; a row's
// breach that its screenshot no longer has fails too, and says to take
// the row out, unless the row says why the breach does not show every
// run (sometimes). Only the default look is judged: the list is made in
// it.
function wholeDone() {
  if (!whole.read) return;
  const file = path.basename(process.argv[1], '.mjs');
  const rows = wholeKnown.filter((k) => k.check === file);
  const listed = (f) => rows.some((k) => k.shot === f.shot && k.breach === f.breach);
  const fresh = whole.found.filter((f) => !listed(f));
  const gone = rows.filter((k) => !k.sometimes && whole.shots.has(k.shot) && !whole.found.some((f) => f.shot === k.shot && f.breach === k.breach));
  const judged = !wholeRecord && !process.env.PAGE_TEST_LOOK;
  if (judged && fresh.length) check('at every screenshot each hint, control, toast and open layer is whole or gone, and no toast lies over the selected message\'s bar of actions (lib.mjs, WHOLE): fix the page, or, for a fault main already has, add a row to tools/pagetest/whole/known.mjs', false, fresh.slice(0, 12).map((f) => `${f.breach}${f.sides.length ? `, on its ${f.sides.join(' and ')}` : ''}, at ${f.shot}: "${f.of}", its box ${JSON.stringify(f.box)} in ${JSON.stringify(f.clip)}`));
  if (judged) for (const k of gone) check(`the known breach "${k.breach}" is still at ${k.shot}`, false, 'this screenshot no longer has it: if it is fixed, take its row out of tools/pagetest/whole/known.mjs');
  console.log(`INFO whole or gone: ${whole.read} screenshots read, ${Math.round(whole.ms / whole.read)} ms each (${Math.round(whole.slowest)} ms the slowest), a toast up at ${whole.toasts}; ${whole.found.length - fresh.length} known breaches seen${judged ? '' : `, ${fresh.length} not listed and not judged (${wholeRecord ? 'recording' : 'not the default look'})`}`);
}

// ---------- checks ----------

// windowAway has his window lose the focus as when he goes to another
// tab and back: a second tab is activated, then the page's again. Chrome
// blurs the window, the cursor still where it was, hides the page, shows
// it, and gives the focus back, with no script. Headless Chrome blurs
// the window no other way that leaves the cursor in place: a frame that
// takes the focus takes the document's too; a new tab brought to the
// front sometimes hides the page with no blur; a new window or a popup
// blurs nothing. It throws unless the page heard a trusted blur before
// the hide, so no cell meant for the blur passes on the hide alone.
// during runs while the other tab is in front. It returns, for each of
// the window's blurs, whether his press was on once the page's listeners
// had run (slk.pressOn, from a listener added after the page's), and what
// during returned. Chrome draws no frame for a few seconds after, so it
// waits for one.
let awayTab = null;
export async function windowAway(page, js, during) {
  await js("(window.__awayEv = [], window.__awayOn || (window.__awayOn = 1, addEventListener('blur', (e) => e.target === window && window.__awayEv.push(['blur', e.isTrusted, !!slk.pressOn?.()])), document.addEventListener('visibilitychange', (e) => window.__awayEv.push([document.hidden ? 'hidden' : 'shown', e.isTrusted]))), 0)");
  const href = await js('location.href');
  const tabs = await page.tabs();
  const me = tabs.find((t) => t.url === href)?.id;
  if (!me) throw new Error('windowAway: the page\'s own tab is not listed');
  if (!awayTab || !tabs.some((t) => t.id === awayTab)) awayTab = (await page.cdp('Target.createTarget', { url: 'about:blank', background: true })).targetId;
  // The page must have the focus to lose it.
  await page.cdp('Target.activateTarget', { targetId: me });
  for (let i = 0; i < 20 && !(await js('document.hasFocus()')); i++) await sleep(50);
  const had = await js('[document.hasFocus(), document.activeElement?.tagName || ""]');
  if (!had[0]) throw new Error('windowAway: the page has not the focus to lose');
  await page.cdp('Target.activateTarget', { targetId: awayTab });
  await sleep(300);
  const seen = during ? await during() : undefined;
  await page.cdp('Target.activateTarget', { targetId: me });
  await page.cdp('Page.bringToFront', {}).catch(() => {});
  await js('new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(0))))');
  const ev = await js('window.__awayEv.splice(0)');
  const blurAt = ev.findIndex((e) => e[0] === 'blur' && e[1]);
  const hideAt = ev.findIndex((e) => e[0] === 'hidden');
  if (blurAt < 0 || (hideAt >= 0 && hideAt < blurAt)) throw new Error(`windowAway: the page heard no trusted blur before the hide: ${JSON.stringify(ev)}, the focus on ${had[1]} before`);
  return { atBlur: ev.filter((e) => e[0] === 'blur' && e[1]).map((e) => e[2]), seen, events: ev };
}

let failures = 0;
let passes = 0;
// check prints one expectation: PASS, or FAIL with detail.
export function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + JSON.stringify(detail)}`);
  if (ok) passes++;
  else failures++;
}

// done ends the check file: its tally, and exit 1 on any failure.
const layerBreaks = []; // the page's breaks of its rule for the cursor and the layers (b.layerRule)
// presses is the file's tally of the presses it sent (b.cdp): how many
// waited for the still time, and how many each cell's reason named as
// refused at their start.
const presses = { sent: 0, waited: 0, named: new Map() };
export function done() {
  if (layerBreaks.length) check('with a layer open, the cursor is inside the top layer after every act (page.js, cursorToTop)', false, layerBreaks.slice(0, 12));
  wholeDone();
  if (presses.sent) console.log(`INFO presses: ${presses.sent} sent, ${presses.waited} waited for the still time, named as refused at the start: ${JSON.stringify(Object.fromEntries(presses.named))}`);
  if (clock.on) console.log(clock.says());
  console.log(`${passes} passed, ${failures} failed`);
  // On macOS a pipe takes writes asynchronously: exit once they are out, or
  // the last lines of a long run are lost.
  process.exitCode = failures ? 1 : 0;
  process.stdout.write('', () => process.exit());
}

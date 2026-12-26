// A tab stays open when slk is updated: it is the page of the slk before,
// on a slk that draws and sends the Claude Code session's part in a newer
// form (docs/fork/pinned-threads/a-commit-sends-the-lines-that-changed.md).
//
// The page here is the one of commit older, from git, the last whose slk
// wrote how long a running turn has worked in its line and which reads the
// first form of the lines (lines=1). The stub is this tree's slk. The
// owner's next tab to be left open is a newer page than that one: it asks
// for lines=2.
//
// Delete this check once no tab from before the page wrote the time can
// still be open.
//
// The rows: the older page takes each commit of the session and of the
// channel, before and after a piece of a reply; a running turn's line says
// "Working for" with no time after it, until he reloads the tab; an ended
// one says its time. Invented content.
//
//   node tools/pagetest/older-page.mjs   (tools/page-test.sh runs every check)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const older = 'f62ed3be911';
const root = path.resolve(import.meta.dirname, '../..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'older-page-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
execFileSync('tar', ['-x', '-C', dir], { input: execFileSync('git', ['-C', root, 'archive', older, 'internal'], { maxBuffer: 1 << 28 }) });
process.env.PAGE_TEST_ASSETS = path.join(dir, 'internal/gui/assets');
const { setup, check, state } = await import('./questions/stub.mjs');
const { done, fixture } = await import('./lib.mjs');

const h = await setup('older-page');
const { js, page, s } = h;
await h.reset({ width: 1440, thread: true });
const session = (name) => fs.readFileSync(fixture('session', name, 'session.html'), 'utf8').replace(/data-thread="[^"]*"/, 'data-thread="C1/1796290860.000100"').replace(/data-team="[^"]*"/, 'data-team="T1"');
const took = async (html) => {
  state.session = html;
  const { version } = s.push('session');
  return h.until(() => js(`version === ${version}`), 5000);
};
const line = () => js("[...document.querySelectorAll('#session .sp-scroll .sp-turn')].at(-1)?.textContent.replace(/\\s+/g, ' ').trim() ?? null");
const says = (words) => js(`document.querySelector('#session .sp-scroll')?.textContent.includes(${JSON.stringify(words)}) ?? false`);

const running = session('stream-reply-coming');
const came = await took(running);
await page.asReader("(slk.pinned.view('thread'), 0)");
await h.until(() => js("document.getElementById('frame').classList.contains('session-open')"), 5000);
const asks = s.requests.filter((r) => r.includes('commits?'));
check('the page is the older one: it asks for the first form of the lines', asks.length > 0 && asks.every((r) => r.endsWith('lines=1')), asks.slice(-1));
const first = await line();
const grown = await took(running.replace('Nothing a customer sees.', 'Nothing a customer sees, and a piece more.'));
const piece = await says('and a piece more.');
state.eyes = 'false';
const { version } = s.push('channel');
const other = await h.until(() => js(`version === ${version}`), 5000);
check('each commit reaches it: the session, a piece of the reply, which it shows, and the channel after', came && grown && piece && other, { came, grown, piece, other });
const then = await line();
const oddWords = () => js("(document.getElementById('session').textContent.match(/undefined|NaN|null/g) ?? [])");
const oddRunning = await oddWords();
check('a running turn\'s line says "Working for" and no time, and stays so', first === 'Working for' && then === 'Working for', { first, then });
const ended = await took(session('stream-32'));
const at = await line();
check('the turn ends: its line says how long it took', ended && at?.startsWith('Worked for 12 s'), { ended, at });
const oddEnded = await oddWords();
check('nothing in the panel reads undefined, NaN or null, while the turn runs and after it, and no script failed', !oddRunning.length && !oddEnded.length && !page.scriptErrors().length, { oddRunning, oddEnded, errors: page.scriptErrors() });
done();
// page-test: gate areas=session

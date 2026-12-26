// Files: a box's attachments (the Attach button's picker, a paste, a
// drop), Send with files and slk's upload of them, a message's downloads,
// the image viewer, images slk holds back with Load, and the composer's
// extras (Alt+Enter, the / command list). The stub plays slk's side as
// threadpage_files_fork.go does: an upload goes into slk's box for its
// thread or conversation, and the box part names the files slk's box
// holds. The thread is internal/gui's own rendering (fixture/files, see
// TestFilesFixtures). Run on lib.mjs's stub and headless Chrome; every
// person, message and file is invented.
//
//   node tools/pagetest/files.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stub, browser, check, done, sleep, esc, fixture, movedReason } from './lib.mjs';

// ---------- the stub slk ----------
const P = '1796290860.000100'; // the parent: a file
const R = '1796291880.000100'; // two images
const M = '1796292720.000100'; // two files
const T = '1796293800.000100'; // a link preview whose image slk holds back
const THREAD = `C1/${P}`;
const CHAN = 'C1/';
const held = fs.readFileSync(fixture('files', 'thread.html'), 'utf8');
const loaded = fs.readFileSync(fixture('files', 'thread-loaded.html'), 'utf8');

const state = {
  team: 'T1', chan: 'kiosk-app', loaded: false, outcomes: [],
  // files is what slk's box holds for each thread or conversation, each
  // { name, size }; uploading { sent, of } while slk sends them.
  files: { [THREAD]: [], [CHAN]: [] },
  uploading: { [THREAD]: null, [CHAN]: null },
};
const slots = { [THREAD]: '', [CHAN]: '' };
const acks = {};
function takeDraft(b) {
  const key = `${b.channel}/${b.thread}`;
  const a = ((acks[key] ||= {})[b.page] ||= { taken: 0, applied: 0 });
  if (b.seq <= a.taken) return;
  a.taken = b.seq;
  const now = slots[key] ?? '';
  slots[key] = now === b.base || now === b.text ? b.text : `${now}\n${b.text}`;
  a.applied = b.seq;
}
function filesData(key) {
  const u = state.uploading[key];
  return (u ? `<b data-sent="${u.sent}" data-of="${u.of}"></b>` : '') + state.files[key].map((f) => `<i data-name="${esc(f.name)}" data-size="${f.size}"></i>`).join('');
}
const ackData = (key) => Object.entries(acks[key] || {}).map(([p, a]) => `${p}:${a.taken}:${a.applied}`).join(' ');
const parts = {
  head: () => `<div class="head-in" data-title="Thread in #${state.chan}"><span class="where">#${state.chan}</span><span class="chan">Thread from Ines Okafor</span><span class="count">3 replies</span></div>`,
  thread: () => (state.loaded ? loaded : held),
  box: () => `<div data-team="T1" data-thread="${THREAD}" data-draft="${esc(slots[THREAD])}" data-hold="" data-acks="${esc(ackData(THREAD))}" data-blocked="" data-also="Also send to #${state.chan}" data-also-key="Send to channel too">${filesData(THREAD)}</div>`,
  'channel-head': () => `<div class="head-in" data-title="#${state.chan}"><span class="chan"><span class="hash">#</span>${state.chan}</span><span class="topic">Releases, bugs and field reports for the rental kiosk app</span></div>`,
  channel: () => `<div class="msgs" data-team="T1" data-thread="${CHAN}"><div class="day" id="cd-20.0">Today</div><article class="msg" id="c-20.0"><time class="time" title="Today at 9:02 AM">9:02<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">Mei-Lin Castell</span></div><div class="body"><p>Can someone send the Harbor Loop photos from yesterday?</p></div></div></article></div>`,
  'channel-box': () => `<div data-team="T1" data-thread="${CHAN}" data-draft="${esc(slots[CHAN])}" data-hold="" data-acks="${esc(ackData(CHAN))}" data-blocked="" data-placeholder="Message #${state.chan}">${filesData(CHAN)}</div>`,
  complete: () => (state.lists ? `<i data-box="${state.lists}" data-gen="1"></i>` : ''),
  outcomes: () => '<div>' + state.outcomes.map(([id, st, why]) => `<i data-id="${esc(id)}" data-state="${st}">${esc(why || '')}</i>`).join('') + '</div>',
};
const boxPart = (key) => (key === CHAN ? 'channel-box' : 'box');
// As slk does, an outcome comes in the same change as the parts the
// request changed.
const settle = (id, st, why = '', ...parts) => {
  state.outcomes.push([id, st, why]);
  slk.push('outcomes', ...parts);
};

// uploads is each file the page sent: its query, type, origin and bytes.
const uploads = [];
// uploadAnswer is slk's answer to the next upload; uploadDelay how long
// it takes.
let uploadAnswer = null;
let uploadDelay = 0;
// gets is every GET of a file or an image, by path.
const fileGets = [];
const commands = [['/away', 'Set yourself away'], ['/giphy', '[text] — Post a gif'], ['/remind', '[who] [what] [when] — Set a reminder'], ['/status', 'Set your status']];

function picture(title, w, h) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#dfe6ec"/><rect x="${w * 0.08}" y="${h * 0.1}" width="${w * 0.84}" height="${h * 0.16}" rx="6" fill="#2d4a63"/><text x="${w / 2}" y="${h * 0.21}" font-family="Helvetica, Arial" font-size="${Math.round(h * 0.07)}" fill="#ffffff" text-anchor="middle">${title}</text><rect x="${w * 0.08}" y="${h * 0.34}" width="${w * 0.84}" height="${h * 0.08}" rx="4" fill="#ffffff"/><rect x="${w * 0.08}" y="${h * 0.47}" width="${w * 0.6}" height="${h * 0.08}" rx="4" fill="#ffffff"/><rect x="${w * 0.08}" y="${h * 0.7}" width="${w * 0.84}" height="${h * 0.14}" rx="6" fill="#d9a441"/></svg>`;
}

const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: ['head', 'thread', 'box', 'channel-head', 'channel', 'channel-box', 'outcomes'],
  action: (b, res) => {
    res.statusCode = 202;
    res.end();
    const key = `${b.channel}/${b.thread}`;
    if (b.type === 'draft') {
      takeDraft(b);
      slk.push(boxPart(key));
    } else if (b.type === 'complete-list') {
      state.lists = b.thread ? 'thread' : 'channel';
      slk.push('complete');
    } else if (b.type === 'detach') {
      const f = state.files[key][b.index];
      if (f && f.name === b.name && f.size === b.size) {
        state.files[key].splice(b.index, 1);
        settle(b.id, 'done', '', boxPart(key));
      } else settle(b.id, 'refused', "That file is no longer in slk's message box.");
    } else if ((b.type === 'reply' || b.type === 'send') && b.files?.length) {
      state.uploading[key] = { sent: 0, of: b.files.length };
      state.sending = { key, id: b.id };
      slk.push(boxPart(key));
      settle(b.id, 'pending');
    } else if (b.type === 'reply' || b.type === 'send') {
      slots[key] = '';
      settle(b.id, 'done', '', boxPart(key));
    } else if (b.type === 'load-images') {
      state.loaded = true;
      settle(b.id, 'done', '', 'thread');
    }
  },
  other: (name, req, res) => {
    const u = new URL(name, 'http://x/');
    if (req.method === 'POST' && u.pathname === '/upload') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const q = Object.fromEntries(u.searchParams);
        const body = Buffer.concat(chunks);
        uploads.push({ q, type: req.headers['content-type'], origin: req.headers.origin, body: body.toString('latin1'), size: body.length });
        const a = uploadAnswer;
        uploadAnswer = null;
        // The counter, as slk reads it (internal/gui/files.go): a place.n
        // that is no number is a 400; one that is not slk's present
        // counter is refused as an action naming it is.
        const n = q['place.n'] ?? '';
        if (n !== '' && !/^\d+$/.test(n)) {
          res.statusCode = 400;
          return res.end('The page sent something slk could not read.');
        }
        setTimeout(() => {
          const stale = slk.refusesStale && !slk.present({ process: q['place.process'] ?? '', n: n === '' ? 0 : Number(n) });
          if (a) {
            res.statusCode = a.status;
            return res.end(a.text);
          }
          res.statusCode = 202;
          res.end();
          if (stale) {
            slk.refusedStale.push(q);
            return settle(q.id, 'refused', movedReason);
          }
          const key = `${q.channel}/${q.thread}`;
          state.files[key].push({ name: q.name, size: body.length });
          slk.push(boxPart(key));
          settle(q.id, 'done');
        }, uploadDelay);
      });
      return true;
    }
    if (req.method === 'GET' && u.pathname.startsWith('/file/')) {
      fileGets.push(u.pathname);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${u.pathname.slice(6)}.csv"`);
      res.end('kiosk,rentals\nDockside,14\n');
      return true;
    }
    if (req.method === 'GET' && u.pathname.startsWith('/img/')) {
      fileGets.push(u.pathname);
      const id = u.pathname.slice(5);
      if (id === 'F2-preview-orig') {
        res.statusCode = 404;
        return res.end();
      }
      res.setHeader('Content-Type', 'image/svg+xml');
      if (id.startsWith('F1')) res.end(picture('Pier 9 · Payment', 720, 480));
      else if (id.startsWith('F2')) res.end(picture('Receipt', 480, 640));
      else res.end(picture('Harbor Loop', 640, 360));
      return true;
    }
    if (req.method === 'GET' && u.pathname === '/complete') {
      if (u.searchParams.get('list') !== 'command') return false;
      const q = u.searchParams.get('q') || '';
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(commands.filter(([n]) => n.slice(1).startsWith(q)).map(([n, d]) => ({ name: n, detail: d, glyph: '', insert: `${n} ` }))));
      return true;
    }
    return false;
  },
});
const posts = slk.posts;
// sent is what the page posted but the box's writes, its asks for a list
// and its asks of how a text will read (draft-preview, a read).
const sent = (from) => posts.slice(from).filter((p) => p.type !== 'draft' && p.type !== 'complete-list' && p.type !== 'draft-preview');
// progress and finish play slk's upload of the files a send named.
function progress(n) {
  state.uploading[state.sending.key].sent = n;
  slk.push(boxPart(state.sending.key));
}
function finish(failed) {
  const { key, id } = state.sending;
  state.uploading[key] = null;
  if (!failed) {
    state.files[key] = [];
    slots[key] = '';
  }
  slk.push(boxPart(key));
  settle(id, failed ? 'failed' : 'done', failed);
}

// Files to attach, made for this run and removed with it.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'page-test-files-'));
const downloads = path.join(tmp, 'downloads');
fs.mkdirSync(downloads);
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
const file = (name, body) => {
  const p = path.join(tmp, name);
  fs.writeFileSync(p, body);
  return p;
};
const csv = file('rentals-week-49.csv', 'kiosk,rentals\nDockside,14\nPier 9,22\n');
const notes = file('field-notes.txt', 'Pier 9: the screen dims after 30 seconds.\n');
const hostile = file('<img src=x onerror=alert(1)>.txt', 'markup in a name\n');
const empty = file('empty.txt', '');
const huge = file('kiosk-video.mov', Buffer.alloc((10 << 20) + 1, 1));

// ---------- headless Chrome over the DevTools protocol ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, type, mouse, shot, size } = tab;
// The slk look, whatever the run's: its steps at 760 rely on the open
// thread standing in the channel's place there (holdwalk/table.mjs,
// slkLook).
slk.settings['page.look'] = 'slk';
const key = tab.key;
const click = (sel) => tab.click(sel, { scroll: true });
const wait = () => sleep(300);
const q = (s) => JSON.stringify(s);
const id = (ts) => ts.replace('.', '\\.');
// jid is id inside page code, where the backslash is itself escaped.
const jid = (ts) => ts.replace('.', '\\\\.');
const keyline = () => js(`[...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' '))`);
// The key line ends with "Ctrl+K Actions" and "? All keys", and at 760
// drops the hints it keeps last (more of them beside the pinned
// sidebar): a check that a hint is
// offered reads the line where it has its room again (1270, the widest
// window with one column), and comes back.
const roomyLine = async () => {
  if ((await js('innerWidth')) !== 760) return keyline();
  await size(1270, 900);
  const k = await keyline();
  await size(760, 900);
  return k;
};
// dock is the thread's box ('#compose') or the channel's.
const THREAD_DOCK = '#compose';
const CHAN_DOCK = '#col-chan .dock';
const boxOf = (dock) => js(`(() => { const d = document.querySelector(${q(dock)}); const a = d.querySelector('textarea'); const s = d.querySelector('.send'); return {
  value: a.value, readOnly: a.readOnly, send: s.firstChild.textContent.trim(), ready: s.classList.contains('ready'),
  chips: [...d.querySelectorAll('.fchip')].map((c) => [c.className.replace('fchip', '').trim(), c.querySelector('.fname').textContent, c.querySelector('.fmeta').textContent, !!c.querySelector('.fx')]),
  status: d.querySelector('.fstatus')?.textContent || '', note: d.querySelector('.box ~ .note:not(.fnote)')?.textContent || '', fnote: d.querySelector('.fnote').textContent,
  fnoteUnder: d.querySelector('.fnote').getClientRects().length > 0 && d.querySelector('.fnote').getBoundingClientRect().top >= d.querySelector('.box').getBoundingClientRect().bottom,
  tick: d.querySelector('.also input').disabled, tickLabel: getComputedStyle(d.querySelector('.also > span:last-child'), '::after').content,
  attach: !!d.querySelector('.tool[data-attach]'), imgs: d.querySelectorAll('.fchips img').length,
}; })()`);
// pick is the reader picking paths in the file dialog his click on the
// box's Attach button opens: the page takes a dialog's files only for
// that click (files.js). The button shows while the box has the cursor.
async function pick(dock, ...paths) {
  await cdp('Page.setInterceptFileChooserDialog', { enabled: true });
  if (!(await js(`!!document.querySelector(${q(dock)} + ' .tool[data-attach]')?.getClientRects().length`))) await tab.click(`${dock} textarea`);
  await tab.click(`${dock} .tool[data-attach]`);
  const { root } = await cdp('DOM.getDocument', { depth: 0 });
  const { nodeId } = await cdp('DOM.querySelector', { nodeId: root.nodeId, selector: `${dock} input[type=file]` });
  await cdp('DOM.setFileInputFiles', { nodeId, files: paths });
  await cdp('Page.setInterceptFileChooserDialog', { enabled: false });
}
// paste and drop hand the page files as a browser does, built in the
// page: [name, type, text] each, inside a key of the reader's (the page
// takes files only from his act: tab.asReader).
const paste = (dock, files) => tab.asReader(`(() => { const dt = new DataTransfer(); for (const [n, t, s] of ${q(files)}) dt.items.add(new File([s], n, { type: t })); const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector(${q(dock)} + ' textarea').dispatchEvent(e); return e.defaultPrevented; })()`);
const drag = (target, kind, files) => tab.asReader(`(() => { const dt = new DataTransfer(); for (const [n, t, s] of ${q(files)}) dt.items.add(new File([s], n, { type: t })); const e = new DragEvent(${q(kind)}, { dataTransfer: dt, bubbles: true, cancelable: true }); document.querySelector(${q(target)}).dispatchEvent(e); return e.defaultPrevented; })()`);
async function altEnter() {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r', modifiers: 1 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 1 });
}

await size(760, 900);
await tab.open(slk.url);
await tab.seen();
try {
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
} catch {
  await cdp('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
}

// ---------- Attach: the button, offered where the browser picks files ----------
let b = await boxOf(THREAD_DOCK);
check('both boxes have an Attach button beside the others', b.attach && (await boxOf(CHAN_DOCK)).attach && await js(`document.querySelector('${THREAD_DOCK} .tool[data-attach]').previousElementSibling.dataset.list === 'mention'`), b);
let mark = posts.length;
await pick(THREAD_DOCK, csv, notes);
await sleep(600);
check('a picked file goes to slk on its own request: POST upload, octet-stream, the page\'s Origin, its bytes, for the thread', uploads.length === 2 && uploads.every((u) => u.type === 'application/octet-stream' && u.origin === new URL(slk.url).origin && u.q.team === 'T1' && u.q.channel === 'C1' && u.q.thread === P && u.q.id) && uploads[0].q.name === 'rentals-week-49.csv' && uploads[0].body === fs.readFileSync(csv, 'latin1') && uploads[1].q.name === 'field-notes.txt', uploads.map((u) => ({ ...u, body: u.body.slice(0, 20) })));
check('... one at a time, in the order picked, and never as an action', sent(mark).length === 0, sent(mark));
b = await boxOf(THREAD_DOCK);
check('slk\'s box now holds them: chips with name, size and a remove button', q(b.chips) === q([['', 'rentals-week-49.csv', '36 B', true], ['', 'field-notes.txt', '42 B', true]]), b.chips);
check('Send says what Enter sends, and is ready with no text', b.send === 'Send 2 files' && b.ready, b);
check('the "Also send to" tick greys while files are in the box, and says why', b.tick && b.tickLabel === '" (not with files)"', b);

// ---------- a name holding markup is text ----------
await pick(THREAD_DOCK, hostile);
await sleep(500);
b = await boxOf(THREAD_DOCK);
check('a file named with markup shows its name as text, and makes no element', b.chips[2]?.[1] === '<img src=x onerror=alert(1)>.txt' && b.imgs === 0 && uploads.at(-1).q.name === '<img src=x onerror=alert(1)>.txt', b.chips);

// ---------- remove ----------
mark = posts.length;
await click(`${THREAD_DOCK} .fchip:nth-child(3) .fx`);
await wait();
let p = sent(mark)[0];
check('× takes slk\'s file out, naming its place, name and size', p?.type === 'detach' && p.index === 2 && p.name === '<img src=x onerror=alert(1)>.txt' && p.size === 17 && p.thread === P, p);
check('... and the chip goes once slk\'s box lets it go', (await boxOf(THREAD_DOCK)).chips.length === 2, (await boxOf(THREAD_DOCK)).chips);
// The terminal took a file out meanwhile: slk refuses, and says so.
state.files[THREAD].push({ name: 'gone.txt', size: 5 });
slk.push('box');
await wait();
state.files[THREAD].pop(); // the terminal's removal, not yet on the page
await click(`${THREAD_DOCK} .fchip:nth-child(3) .fx`);
await wait();
slk.push('box');
await wait();
b = await boxOf(THREAD_DOCK);
check('a file slk no longer holds: the box says so under it, and shows slk\'s files', b.fnote === "That file is no longer in slk's message box." && b.chips.length === 2, b);
check('... in a note that shows, under the box', b.fnoteUnder, b);
// A chip's × reads slk's files at the press, where a menu row keeps what
// it showed: slk draws the chips again in the commit that changes its
// box, so the chip under × and what it names agree. slk takes the first
// file out by itself: the chips show it at once, and × on the first chip
// names the file now first.
const keptFiles = [...state.files[THREAD]];
state.files[THREAD].shift();
slk.push('box');
await wait();
const chipsNow = (await boxOf(THREAD_DOCK)).chips.map((c) => c[1]);
await sleep(450);
mark = posts.length;
await click(`${THREAD_DOCK} .fchip:nth-child(1) .fx`);
await wait();
p = sent(mark)[0];
check('slk takes a file out by itself: the chips show it at once, and × on the first chip names the file now first', q(chipsNow) === q([keptFiles[1].name]) && sent(mark).length === 1 && p?.type === 'detach' && p.index === 0 && p.name === keptFiles[1].name, { chipsNow, sent: sent(mark) });
state.files[THREAD] = keptFiles;
slk.push('box');
await wait();

// ---------- refused before sending: too big, empty ----------
mark = uploads.length;
await pick(THREAD_DOCK, huge, empty);
await sleep(400);
b = await boxOf(THREAD_DOCK);
check('a file over 10 MB and an empty one are refused on the page, each saying why, and sent nowhere', uploads.length === mark && q(b.chips.slice(2)) === q([['bad', 'kiosk-video.mov', 'kiosk-video.mov is over 10 MB, the most slk sends.', true], ['bad', 'empty.txt', 'empty.txt is empty, so slk did not add it.', true]]), b.chips);
await shot('760-files-refused.png');
await click(`${THREAD_DOCK} .fchip.bad .fx`);
await click(`${THREAD_DOCK} .fchip.bad .fx`);
await wait();
check('... and × dismisses each', (await boxOf(THREAD_DOCK)).chips.length === 2, (await boxOf(THREAD_DOCK)).chips);
// slk refuses one itself: its words show on the chip.
uploadAnswer = { status: 413, text: 'notes.txt is over 10 MB, the most slk sends.' };
await pick(THREAD_DOCK, notes);
await sleep(500);
b = await boxOf(THREAD_DOCK);
check('a file slk refuses shows slk\'s reason on its chip', q(b.chips[2]) === q(['bad', 'field-notes.txt', 'notes.txt is over 10 MB, the most slk sends.', true]) && !(await js(`!!document.querySelector('${THREAD_DOCK} .fchip.bad .fretry')`)), b.chips);
await click(`${THREAD_DOCK} .fchip.bad .fx`);
// slk too busy to take it (two uploads already): the chip keeps the file
// and offers Retry, which sends it again.
uploadAnswer = { status: 503, text: 'slk is busy. Try again in a moment.' };
await pick(THREAD_DOCK, notes);
await sleep(500);
b = await boxOf(THREAD_DOCK);
const busyChip = b.chips[2];
const canRetry = await js(`!!document.querySelector('${THREAD_DOCK} .fchip.bad .fretry')`);
mark = uploads.length;
if (canRetry) await click(`${THREAD_DOCK} .fchip.bad .fretry`);
await sleep(500);
b = await boxOf(THREAD_DOCK);
check('a file slk was too busy for keeps its chip with Retry, and Retry sends it again', q(busyChip) === q(['bad', 'field-notes.txt', 'slk is busy. Try again in a moment.', true]) && canRetry
  && uploads.length === mark + 1 && uploads.at(-1).q.name === 'field-notes.txt' && uploads.at(-1).body === fs.readFileSync(notes, 'latin1') && b.chips.length === 3 && b.chips[2][0] !== 'bad', { busyChip, canRetry, sent: uploads.length - mark, chips: b.chips });
// slk took it: out of the box again, as the checks after this expect.
await tab.asReader(`document.querySelector('${THREAD_DOCK} .fchip:nth-child(3) .fx')?.click()`);
await sleep(300);

// Each upload names slk's place counter the reader's choice names, as an
// action does (place.process, place.n).
{
  const g = await tab.js('slk.placeChosen()');
  const u = uploads.at(-1);
  check('an upload names the counter of the reader\'s choice: place.process and place.n', !!g && u.q['place.process'] === g.process && u.q['place.n'] === String(g.n) && g.process === slk.process, { q: u.q, chosen: g });
}
// slk moved after he added it, and refuses it ("slk moved; nothing was
// sent."): the chip says so, keeps the file and offers Retry; Retry is a
// new act, with the counter his choice names then, and sends it to the
// box it was added for.
{
  const g = await tab.js('slk.placeChosen()');
  uploadDelay = 300;
  await pick(THREAD_DOCK, notes);
  await sleep(50);
  slk.jump();
  await sleep(700);
  uploadDelay = 0;
  b = await boxOf(THREAD_DOCK);
  const refused = b.chips[2];
  const canRetry = await tab.js(`!!document.querySelector('${THREAD_DOCK} .fchip.bad .fretry')`);
  // His next act is the press on Retry: his choice follows slk's move
  // there, and names its counter.
  slk.push('box', { by: '', place: slk.place });
  await sleep(300);
  const at = uploads.length;
  if (canRetry) await click(`${THREAD_DOCK} .fchip.bad .fretry`);
  await sleep(600);
  const now = await tab.js('slk.placeChosen()');
  const again = uploads.slice(at);
  b = await boxOf(THREAD_DOCK);
  check('slk refuses an upload for an old counter: the chip says slk moved, keeps the file and offers Retry', q(refused) === q(['bad', 'field-notes.txt', movedReason, true]) && canRetry && slk.refusedStale.some((x) => x['place.n'] === String(g.n)), { refused, canRetry });
  check('... and Retry sends it again with the counter his choice names now, to the box it was added for', again.length === 1 && again[0].q['place.n'] === String(now?.n) && now?.n !== g.n && again[0].q.thread === P && again[0].body === fs.readFileSync(notes, 'latin1') && b.chips[2]?.[0] !== 'bad', { g, now, again: again.map((u) => u.q), chips: b.chips });
  await tab.asReader(`document.querySelector('${THREAD_DOCK} .fchip:nth-child(3) .fx')?.click()`);
  await sleep(300);
}
// A place.n that is no number: slk answers 400, which the chip says.
{
  const was = await tab.js('slk.placeChosen()');
  uploadAnswer = null;
  const at = uploads.length;
  await tab.js(`window.__realPlace = slk.placeChosen; slk.placeChosen = () => ({ process: ${JSON.stringify(was.process)}, n: 'x' })`);
  await pick(THREAD_DOCK, notes);
  await sleep(500);
  await tab.js('slk.placeChosen = window.__realPlace');
  b = await boxOf(THREAD_DOCK);
  check('an upload whose place.n is no number: slk answers 400, and the chip says slk could not read it', uploads.length === at + 1 && b.chips[2]?.[2] === 'The page sent something slk could not read.', { chips: b.chips });
  await tab.asReader(`document.querySelector('${THREAD_DOCK} .fchip:nth-child(3) .fx')?.click()`);
  await sleep(300);
}

// ---------- paste ----------
mark = uploads.length;
await click(`${THREAD_DOCK} textarea`);
const pasted = await paste(THREAD_DOCK, [['image.png', 'image/png', 'PNGDATA']]);
await sleep(500);
const pu = uploads[mark];
check('a pasted image is attached, not pasted as text, named as slk names one', pasted && /^slk-paste-\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d\.png$/.test(pu?.q.name || '') && pu.body === 'PNGDATA' && (await boxOf(THREAD_DOCK)).value === '', pu?.q);
const textPaste = await js(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'x'); const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector('#box').dispatchEvent(e); return e.defaultPrevented; })()`);
check('... and a paste of text is left to the box', !textPaste && uploads.length === mark + 1, textPaste);
await click(`${THREAD_DOCK} .fchip:nth-child(3) .fx`); // the pasted image out again
await wait();
await key('Escape');

// ---------- drop: on the channel's column, into the channel's box ----------
// Wide, where the page shows the channel beside the thread.
await size(1440, 900);
mark = uploads.length;
const overOK = await drag('#col-chan .stream', 'dragover', [['harbor-loop-1.jpg', 'image/jpeg', 'JPEGDATA']]);
check('a file held over the channel\'s column marks its box', overOK && (await js(`document.querySelector('${CHAN_DOCK} .box').classList.contains('dropping')`)), overOK);
await shot('1440-files-dropping.png');
await drag('#col-chan .stream', 'drop', [['harbor-loop-1.jpg', 'image/jpeg', 'JPEGDATA']]);
await sleep(500);
const du = uploads[mark];
check('a file dropped there goes into the channel\'s box, not the thread\'s', du?.q.thread === '' && du.q.channel === 'C1' && du.q.name === 'harbor-loop-1.jpg' && !(await js(`document.querySelector('${CHAN_DOCK} .box').classList.contains('dropping')`)), du?.q);
const cb = await boxOf(CHAN_DOCK);
check('two boxes, each with its own files', q(cb.chips.map((c) => c[1])) === q(['harbor-loop-1.jpg']) && q((await boxOf(THREAD_DOCK)).chips.map((c) => c[1])) === q(['rentals-week-49.csv', 'field-notes.txt']) && cb.send === 'Send 1 file', { cb, t: await boxOf(THREAD_DOCK) });
const elsewhere = await drag('#hints', 'drop', [['stray.txt', 'text/plain', 'x']]);
check('a file dropped anywhere else is refused, not opened in place of the page', elsewhere && uploads.length === mark + 1 && (await js('location.href')) === slk.url, elsewhere);
await size(760, 900);

// ---------- send with files ----------
await click(`${THREAD_DOCK} textarea`);
await type('Logs and notes from both kiosks');
await sleep(400);
b = await boxOf(THREAD_DOCK);
check('with text, Send says the files go with it', b.send === 'Send with 2 files', b);
await shot('760-files-ready.png');
await size(1440, 900);
await shot('1440-files-ready.png');
await size(760, 900);
// A file still on its way holds the send.
uploadDelay = 800;
await pick(THREAD_DOCK, notes);
await sleep(100);
mark = posts.length;
await key('Enter');
await wait();
check('Enter while a file is on its way sends nothing, and says to wait', sent(mark).length === 0 && (await boxOf(THREAD_DOCK)).note === 'Wait until every file is in the box, then send.', await boxOf(THREAD_DOCK));
await sleep(900);
uploadDelay = 0;
await click(`${THREAD_DOCK} .fchip:nth-child(3) .fx`);
await wait();

mark = posts.length;
await key('Enter');
await wait();
p = sent(mark)[0];
check('Enter sends the text with the files slk\'s box holds, named, and not to the channel', p?.type === 'reply' && p.text === 'Logs and notes from both kiosks' && q(p.files) === q([{ name: 'rentals-week-49.csv', size: 36 }, { name: 'field-notes.txt', size: 42 }]) && p.broadcast === false && p.thread === P, p);
b = await boxOf(THREAD_DOCK);
check('while slk uploads, the box keeps the text, the chips are muted with no remove, and it says how far', b.value === 'Logs and notes from both kiosks' && b.chips.every((c) => c[0] === 'sending' && !c[3]) && b.status === 'Sending to Slack: 0 of 2 files done', b);
progress(1);
await wait();
check('... and follows slk\'s count', (await boxOf(THREAD_DOCK)).status === 'Sending to Slack: 1 of 2 files done', await boxOf(THREAD_DOCK));
await shot('760-files-sending.png');
finish();
await wait();
b = await boxOf(THREAD_DOCK);
check('once Slack has them all the box empties, as slk\'s does', b.value === '' && b.chips.length === 0 && b.status === '' && b.send === 'Send' && !b.tick, b);

// A failed upload: the files and text stay, and the box says why.
await pick(THREAD_DOCK, csv);
await sleep(400);
await click(`${THREAD_DOCK} textarea`);
await type('Week 49');
await sleep(300);
await key('Enter');
await wait();
finish('Slack did not take the files (upload failed: HTTP 500). They are still in the box.');
await wait();
b = await boxOf(THREAD_DOCK);
check('a failed upload keeps the text and the files, with remove, and says why under the box', b.value === 'Week 49' && q(b.chips) === q([['', 'rentals-week-49.csv', '36 B', true]]) && b.note === 'Not sent. Slack did not take the files (upload failed: HTTP 500). They are still in the box.' && !b.readOnly, b);
await shot('760-files-failed.png');

// Two files of one message keep the chips' gap between them, side by
// side or one under the other.
await size(1440, 900);
for (const W of [1440, 760]) {
  await size(W, 900);
  const g = await js(`(() => { const [a, b] = [...document.getElementById('m-${M}').querySelectorAll('.file')].map((f) => f.getBoundingClientRect()); return { same: Math.abs(a.top - b.top) < 1, x: Math.round(b.left - a.right), y: Math.round(b.top - a.bottom), over: Math.round(Math.max(a.right, b.right) - document.getElementById('m-${M}').querySelector('.body').getBoundingClientRect().right) }; })()`);
  check(`at ${W} two file chips of one message are 8px apart or more, inside the message`, (g.same ? g.x >= 8 : g.y >= 8) && g.over <= 0, g);
}
await size(1440, 900);
// The channel's box sends its own file alone.
await click(`${CHAN_DOCK} textarea`);
mark = posts.length;
await click(`${CHAN_DOCK} .send`);
await wait();
p = sent(mark)[0];
check('the channel\'s Send sends its own file, with no text', p?.type === 'send' && p.text === '' && q(p.files) === q([{ name: 'harbor-loop-1.jpg', size: 8 }]) && p.thread === '', p);
finish();
await wait();
await size(760, 900);
// The thread now covers the channel's box he was in: his next key types
// nothing there and is the thread's, the page saying nothing of it.
const chanText = () => js(`document.querySelector('${CHAN_DOCK} textarea').value`);
const textBefore = await chanText();
await key('j');
check('narrowed to 760, the thread over the box he was in: his next key types nothing there and selects a message of the thread, the page saying nothing of it',
  !(await js("/Keys held|on its own|The page's size changed/.test(document.body.innerText)")) && (await chanText()) === textBefore && (await js("!!document.querySelector('#thread .msg.sel')")), { text: await chanText(), line: await keyline() });

// ---------- Alt+Enter ----------
await click(`${THREAD_DOCK} .fchip .fx`);
await wait();
await click(`${THREAD_DOCK} textarea`);
await js(`(() => { const a = document.querySelector('#box'); a.value = ''; a.dispatchEvent(new Event('input')); })()`);
await type('Turning it on for every kiosk on Monday');
await sleep(400);
// Alt+↵ stands last in the key line, so it drops first where the line is
// short; 1440px holds it.
await size(1440, 900);
await sleep(200);
check('the reply box\'s key line has Alt+↵ to send to the channel too, last', q((await keyline()).slice(2)) === q(['Esc Stop writing', '@ Mention', ': Emoji', 'Alt+↵ Send to channel too']), await keyline());
await size(760, 900);
await sleep(200);
mark = posts.length;
await altEnter();
await wait();
p = sent(mark)[0];
check('Alt+Enter sends the reply to the channel too, the tick left unticked', p?.type === 'reply' && p.broadcast === true && p.text === 'Turning it on for every kiosk on Monday' && !(await js(`document.querySelector('#broadcast').checked`)), p);
await pick(THREAD_DOCK, notes);
await sleep(400);
await click(`${THREAD_DOCK} textarea`);
await type('One more');
await sleep(300);
await size(1440, 900);
await sleep(200);
check('with files in the box the key line offers no Alt+↵ to the channel, which is off', !(await keyline()).some((h) => h.includes('Alt+↵')), await keyline());
await size(760, 900);
await sleep(200);
mark = posts.length;
await altEnter();
await wait();
p = sent(mark)[0];
check('with files Alt+Enter sends them to the thread only, as slk\'s does', p?.type === 'reply' && p.broadcast === false && p.files.length === 1, p);
finish();
await wait();
await size(1440, 900);
await click(`#col-chan textarea`);
check('the channel\'s box offers no Alt+↵', !(await keyline()).some((h) => h.includes('Alt+↵')), await keyline());
await key('Escape');
// His Esc left his keys in the channel (his click put slk's keyboard
// there), which 760 hides: the width moves them to the thread, and his
// next key acts there, the page saying nothing of it.
await size(760, 900);
await key('j');
check("narrowed to 760, his keys in the channel's column: the page says nothing of it, and his next key selects a message of the thread", !(await js("/Keys held|on its own|The page's size changed/.test(document.body.innerText)")) && (await js("!!document.querySelector('#thread .msg.sel')")), await keyline());

// ---------- the / command list ----------
await click(`${THREAD_DOCK} textarea`);
await type('/');
await sleep(500);
const list = () => js(`(() => { const p = document.querySelector('.complete'); return { open: !p.hidden, lab: p.querySelector('.lab').textContent, rows: [...p.querySelectorAll('.row')].map((r) => [...r.children].map((c) => c.textContent.trim()).filter(Boolean).join(' ')) }; })()`);
let l = await list();
check('/ in an empty box lists the slash commands, as slk\'s box does', l.open && l.lab === 'Commands' && l.rows[0] === '/away Set yourself away' && l.rows.length === 4, l);
await type('re');
await sleep(400);
l = await list();
check('... and filters as the name is typed', l.open && q(l.rows) === q(['/remind [who] [what] [when] — Set a reminder']), l);
await key('Tab');
await sleep(200);
check('Tab puts in "/remind ", as slk\'s list does', (await boxOf(THREAD_DOCK)).value === '/remind ' && !(await list()).open, await boxOf(THREAD_DOCK));
await type('me');
await sleep(300);
check('the list stays shut after the name', !(await list()).open, await list());
await js(`(() => { const a = document.querySelector('#box'); a.value = 'see '; a.dispatchEvent(new Event('input')); })()`);
await type('/');
await sleep(300);
check('/ after other text lists nothing', !(await list()).open, await list());
await js(`(() => { const a = document.querySelector('#box'); a.value = ''; a.dispatchEvent(new Event('input')); })()`);
await sleep(400);
await key('Escape');

// ---------- download ----------
// Headless Chrome draws a frame only when asked, and the page keeps a
// stream's place as its height changes in one (page.js): the thread's
// stream grew 39px in the t3 look since the last frame, and the click's
// own scroll drew it, moving the message from under the click. Drawn
// first, the click lands on the message.
const selectMsg = async (ts) => {
  await cdp('Page.captureScreenshot', { format: 'png' });
  await click(`#m-${id(ts)} .body p`);
  await mouse(5, 5, false);
  await wait();
};
await selectMsg(P);
check('d is in the key line on a message with a file', (await keyline()).includes('d Download'), await keyline());
mark = fileGets.length;
await key('d');
await sleep(800);
check('d downloads the message\'s file through slk, by its id under the token', q(fileGets.slice(mark)) === q(['/file/file-F9']), fileGets.slice(mark));
check('... and the browser saves it', fs.readdirSync(downloads).length === 1, fs.readdirSync(downloads));
mark = fileGets.length;
await click(`#m-${id(M)} a.dl`);
await sleep(600);
check('a click on a file downloads it too', q(fileGets.slice(mark)) === q(['/file/file-F5']), fileGets.slice(mark));
await selectMsg(M);
await key('d');
await wait();
check('d on a message with two files puts the keyboard on the first, to pick one', await js(`document.activeElement.matches('a.dl') && document.activeElement.download === 'totals-week-48.csv'`), await js('document.activeElement.outerHTML'));
check('... and the key line says how', q(await keyline()) === q(['Tab Next', '↵ Download', 'Esc Back']), await keyline());
await key('Tab');
check('Tab goes to the next file', await js(`document.activeElement.download === 'totals-week-49.csv'`), await js('document.activeElement.outerHTML'));
await key('Escape');
check('Esc leaves the files', !(await js(`document.activeElement.matches('a.dl')`)), null);
await selectMsg(M);
await key('d');
await wait();
await key('j');
check('d, then j: the selection moves and the old message\'s file lets go of the keyboard', !(await js(`document.activeElement.matches('a.dl')`)) && !(await keyline()).includes('↵ Download')
  && (await js(`document.querySelector('.msg.sel')?.id`)) !== `m-${M}`, { focus: await js('document.activeElement.outerHTML'), line: await keyline() });
await selectMsg(R);
check('d is in the key line on a message with images only', (await roomyLine()).includes('d Download'), await roomyLine());
await key('d');
await wait();
check('... and d puts the keyboard on the first image\'s file, as on two files', await js(`document.activeElement.matches('figcaption a.dl') && document.activeElement.download === 'pier9-payment.png'`), await js('document.activeElement.outerHTML'));
await key('Escape');

// ---------- the viewer ----------
await selectMsg(R);
await key('v');
await sleep(400);
const viewer = () => js(`(() => { const v = document.querySelector('.viewer'); const i = v.querySelector('img'); return { open: !v.hidden, src: i.getAttribute('src'), name: v.querySelector('.vname').textContent, count: v.querySelector('.vcount').textContent, w: i.naturalWidth, dl: !v.querySelector('.vdl').hidden }; })()`);
let v = await viewer();
check('v opens the message\'s first image at full size, over the page', v.open && v.src === 'img/F1-preview-orig' && v.name === 'pier9-payment.png' && v.count === '1 of 2' && v.w === 720 && v.dl, v);
check('... and the key line has its keys', q(await keyline()) === q(['←→hl Previous, next', 'd Download', 'Esc Close']), await keyline());
await shot('760-viewer.png');
await size(1440, 900);
await shot('1440-viewer.png');
await size(760, 900);
await key('l');
await sleep(400);
v = await viewer();
check('l steps to the next; an image that does not load shows the message\'s own', v.name === 'pier9-receipt.png' && v.count === '2 of 2' && v.src === 'img/F2-320', v);
await key('l');
await wait();
check('... and round from the last to the first', (await viewer()).name === 'pier9-payment.png', await viewer());
await key('ArrowLeft');
await wait();
check('← steps back', (await viewer()).name === 'pier9-receipt.png', await viewer());
mark = fileGets.length;
await key('d');
await sleep(600);
check('d downloads the image shown through slk', q(fileGets.slice(mark)) === q(['/file/file-F2']), fileGets.slice(mark));
const selBefore = await js(`document.querySelector('.msg.sel')?.id`);
await key('j');
check('other keys wait while it is open', (await js(`document.querySelector('.msg.sel')?.id`)) === selBefore && (await viewer()).open, selBefore);
await key('Escape');
await wait();
check('Esc closes it', !(await viewer()).open, await viewer());
await click(`#m-${id(R)} img[data-full="F2-preview-orig"]`);
await wait();
v = await viewer();
check('a click on an image opens that one', v.open && v.count === '2 of 2', v);
await key('q');
await wait();
check('q closes it too', !(await viewer()).open, null);
// Opened by a click from the box, it gives the focus back to the box.
await click('#box');
await tab.type('half a thought');
await click(`#m-${id(R)} img[data-full="F2-preview-orig"]`);
await wait();
const opened = (await viewer()).open;
await key('Escape');
await wait();
check('a viewer opened by a click from the box hands the focus back to the box on Esc', opened && (await js("document.activeElement?.id")) === 'box', await js("document.activeElement?.id || document.activeElement?.tagName"));
await tab.asReader("(box.value = '', box.dispatchEvent(new Event('input')), document.activeElement.blur())");

// ---------- images slk holds back ----------
const heldCard = () => js(`(() => { const h = document.querySelector('#m-${jid(T)} .held'); return h && { text: h.textContent, host: h.dataset.host, external: h.dataset.external, load: !!h.querySelector('.held-load') }; })()`);
check('a held image is a line naming it and its host, with Load', q(await heldCard()) === q({ text: 'Harbor Loop map tilesNot loaded · from tiles.exampleLoad', host: 'tiles.example', external: '1', load: true }), await heldCard());
check('... and the page fetched nothing of it', !fileGets.some((g) => g.includes('gui-')), fileGets);
await selectMsg(T);
check('I is in the key line on a message with held images', (await roomyLine()).includes('I Load images'), await roomyLine());
await key('I');
await wait();
const askState = () => js(`(() => { const a = document.querySelector('.ask-load'); return a && { on: a.closest('article.msg')?.id, text: a.querySelector('.txt').textContent, buttons: [...a.querySelectorAll('button')].map((x) => x.textContent), focus: document.activeElement.className }; })()`);
let ask = await askState();
check('I asks under the message, in slk\'s words, before anything loads', ask?.on === `m-${T}` && ask.text === 'Load images? 1 image from tiles.example. Not hosted by Slack: loading tells that server your IP address and when you read this.' && q(ask.buttons) === q(['Load ↵', 'Trust this host this session a', 'Cancel Esc']) && ask.focus === 'btn main yes', ask);
await shot('760-held-ask.png');
mark = posts.length;
await key('Escape');
await wait();
check('Esc cancels: nothing is sent', !(await askState()) && sent(mark).length === 0, await askState());
await click(`#m-${id(T)} .held-load`);
await wait();
check('the Load button asks the same', (await askState())?.on === `m-${T}`, await askState());
await key('y');
await wait();
p = sent(mark)[0];
const shownHeld = { images: ['gui-919c0216f578a596b8ef'], hosts: ['tiles.example'] }; // the key of https://tiles.example/harbor-loop/preview.png
check('y loads them: the page asks slk to, for this message, naming the image and host it showed, without trusting the host', p?.type === 'load-images' && p.trust === false && p.message === T && p.thread === P && q(p.images) === q(shownHeld.images) && q(p.hosts) === q(shownHeld.hosts), p);
await sleep(400);
check('slk draws them, and the page shows the image', await js(`!!document.querySelector('#m-${jid(T)} img') && !document.querySelector('#m-${jid(T)} .held')`), await heldCard());
state.loaded = false;
slk.push('thread');
await wait();
await selectMsg(T);
await key('I');
await wait();
mark = posts.length;
await key('a');
await wait();
p = sent(mark)[0];
check('a trusts the host it named for the session', p?.type === 'load-images' && p.trust === true && q(p.images) === q(shownHeld.images) && q(p.hosts) === q(shownHeld.hosts), p);

await size(1440, 900);
state.loaded = false;
slk.push('thread');
await sleep(400);
await shot('1440-thread.png');

// The question through a change of the window's width. On the way to 760
// the thread is first a narrow column beside the channel, where the
// question wraps its words and most of it goes under the fold, and then
// takes the channel's place: the page puts the question back in view at
// each step, as it did when it opened.
await selectMsg(T);
await key('I');
await wait();
const askBox = () => js(`(() => { const a = document.querySelector('.ask-load'); if (!a) return null; const r = a.getBoundingClientRect(); const s = a.closest('.stream').getBoundingClientRect(); return { top: Math.round(r.top), tall: Math.round(r.height), shown: Math.round(Math.max(0, Math.min(r.bottom, s.bottom, innerHeight) - Math.max(r.top, s.top, 0))), stream: [Math.round(s.top), Math.round(s.bottom)] }; })()`);
const askWide = await askBox();
await size(760, 900);
await sleep(300);
const askNarrow = await askBox();
await size(1440, 900);
await sleep(300);
const askBack = await askBox();
check('the question stays while the window goes to 760 wide and back, and more than half of it shows at each width',
  !!askWide && !!askNarrow && !!askBack && askNarrow.shown * 2 >= askNarrow.tall && askBack.shown * 2 >= askBack.tall, { wide: askWide, narrow: askNarrow, back: askBack });
mark = posts.length;
await key('Escape');
await wait();
check('and Esc still cancels it: nothing is sent', !(await askBox()) && sent(mark).length === 0, sent(mark));

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();
// page-test: areas=composer

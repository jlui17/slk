// slk's change and his input close together (page.js, "Keys go where the
// reader chose, and follow slk without a word"): each way found for a key
// or a file of his to land where he did not choose. The page says nothing
// of slk's move and holds no key. Each sequence says where his next key,
// his text or his file acts: a send from a box slk pointed elsewhere is
// refused once at the box (the one send guard); a box he opens himself
// with i after slk's change sends where it says; a form he did not ask
// for after he went on waits for Ctrl+O. Real keys, presses and IME over
// the DevTools protocol. Invented content.
import { check, page, reset, caughtUp, line, said, reload, slkLook } from './holdwalk/table.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { state, s, js, recordSent, until, sel, isOpen, openForm, showView } from './layers/setup.mjs';
import { done, sleep, fixture, windowAway } from './lib.mjs';

const held = () => js('slk.holding()');
const sent = () => js('sent.slice()');
// What reached slk as a send or a reply since n: its type, where, and
// its text. (The page-side record above also counts one the page itself
// kept back.)
const sends = (n) => s.posts.slice(n).filter((p) => p.type === 'send' || p.type === 'reply').map((p) => `${p.type} ${p.channel}/${p.thread || ''} ${JSON.stringify(p.text ?? '')}`);
const replyNote = () => js("(() => { const n = slk.boxes.find((x) => x.area.id === 'box')?.note; return n && n.getClientRects().length ? n.textContent : ''; })()");
const boxText = () => js("document.getElementById('box').value");
const chanBox = '#col-chan textarea';
// slkMoves has slk show another thread in the thread column, on its own.
async function slkMoves() {
  state.th = 'other';
  s.push('head', 'thread', 'box');
  await caughtUp();
}

// ---------- He leaves the window and comes back ----------
// He types in the thread's box and goes to another window; slk shows
// another thread; he comes back (a real window focus) and types on, then
// Enter. Coming back is no act, and the page says nothing: what he typed
// before stays with the thread it was for, what he types on is in the box
// slk pointed at the other thread, and his Enter is not sent the first
// time: the box says where it would go, and keeps it.
{
  await reset();
  await js("window.focusSeen = []; addEventListener('focus', (e) => focusSeen.push(e.isTrusted)); addEventListener('blur', (e) => focusSeen.push(e.isTrusted)); addEventListener('focusin', (e) => focusSeen.push('in ' + e.isTrusted))");
  await page.click('#box');
  await page.type("Thanks, I'll");
  // Another tab in front while slk moves (lib's windowAway).
  await windowAway(page, js, slkMoves);
  // The browser gives the cursor back to the box he left: no act of his.
  const { result } = await page.cdp('Runtime.evaluate', { expression: "document.getElementById('box')" });
  const refocus = await page.cdp('DOM.focus', { objectId: result.objectId }).then(() => 'focused', (e) => e.message);
  await sleep(150);
  const n0 = s.posts.length;
  const before = await said();
  await page.type(' look today');
  await page.key('Enter');
  await sleep(150);
  const got = { before, sent: sends(n0), box: await boxText(), note: await replyNote(), refocus, focus: await js('window.focusSeen') };
  console.log('INFO window focus events (isTrusted)', JSON.stringify(got.focus));
  check('he types, goes to another window, slk shows another thread, he comes back and types on and presses Enter: the page says nothing until he sends; his Enter is not sent, the box says where it would go, and keeps what he typed on, without what he typed for the first thread',
    !got.before.length && !got.sent.length && /^Not sent: this box now replies to .+\. Press Enter again to send\.$/.test(got.note) && got.box.includes('look today') && !got.box.includes('Thanks'), got);
  await page.endHold();
}

// ---------- The window narrows inside his key ----------
// With the thread beside the conversation, i on a conversation's message
// takes the conversation's box; the window narrows below the width where
// the thread sits beside it while the key is down, and the page moves the
// keyboard to the thread. What he types next is not sent to the thread.
// In the slk look (holdwalk/table.mjs, slkLook): the t3 look keeps the
// conversation and its box on screen at that width, so no move of his
// keys is due there, and what he types goes to the conversation's box,
// where his cursor stays, whenever the width comes after the page has
// judged his i.
{
  await slkLook(true);
  await reload();
  await recordSent();
  await reset({ w: 1440 });
  await sel('c-5.0');
  const n0 = (await sent()).length;
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'i', code: 'KeyI', windowsVirtualKeyCode: 73, text: 'i', unmodifiedText: 'i' });
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 1100, height: 900, deviceScaleFactor: 2, mobile: false });
  await page.cdp('Page.captureScreenshot', { format: 'png' });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'i', code: 'KeyI', windowsVirtualKeyCode: 73 });
  await sleep(250);
  const at = await js("document.activeElement.id || document.activeElement.className");
  const inChan = await js(`(() => { const b = document.querySelector('${chanBox}'); const r = b.getBoundingClientRect(); return { cursor: document.activeElement === b, onScreen: r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; })()`);
  await page.type('on my way');
  await page.key('Enter');
  await sleep(150);
  const got = { at, said: await said(), sent: (await sent()).slice(n0), thread: await boxText(), chan: await js(`document.querySelector('${chanBox}').value`) };
  check('i on a message of the conversation, and the window narrows while the key is down so the thread takes its place: the page says nothing of it, and his text and Enter send nothing to the thread',
    !got.said.length && !got.sent.includes('send') && !got.sent.includes('reply') && !got.thread.includes('on my way'), got);
  await page.endHold();
  await reset({ w: 1100 });
  await reset({ w: 1440 });
  await slkLook(false);
  await reload();
  await recordSent();
}

// ---------- His own thread, then slk closes it ----------
// Enter on a message opens its thread and slk shows it; then slk closes
// it with nothing of his between. The page says nothing, and his keys
// are on the conversation's message he opened the thread from: his i
// opens the conversation's box, the one box left, and his text and Enter
// are sent to the conversation.
{
  await reset({ thread: false });
  state.answer = (b) => b.type === 'open-thread' && ((state.thread = true), state.outcomes.push([b.id, 'done']), s.push('head', 'thread', 'box', 'outcomes'), true);
  await sel('c-5.0');
  await page.key('Enter');
  await until(() => js('!slk.chosen()?.waiting'), 2000);
  await caughtUp();
  state.answer = null;
  const landed = { held: await held(), thread: await js("!!document.querySelector('#thread article.msg')") };
  state.thread = false;
  s.push('head', 'thread', 'box');
  await caughtUp();
  const n0 = s.posts.length;
  const before = await said();
  await page.key('i');
  const inBox = await js(`document.activeElement === document.querySelector('${chanBox}')`);
  await page.type('ok');
  await page.key('Enter');
  await sleep(150);
  const got = { landed, before, inBox, after: await said(), sent: sends(n0) };
  check('he opens a thread and slk shows it, then slk closes it: the page says nothing; his next i opens the conversation\'s box, and his text and Enter are sent to the conversation, once',
    landed.thread && !got.before.length && !got.after.length && got.inBox && got.sent.length === 1 && got.sent[0] === 'send C1/ "ok"', got);
  await page.endHold();
}

// ---------- A form after a refusal ----------
// His press is refused and he goes on (an Esc); then a form comes that
// nothing of his asked for. It waits for Ctrl+O (forms.js): his letters,
// Tab and Enter do not fill or submit it.
{
  await reset();
  state.refuse = (t) => t === 'press';
  await page.click('#c-7\\.0 button.press:not([data-confirm-title])', { scroll: true });
  await until(() => js("[...document.querySelectorAll('#keyline .toast:not([hidden])')].length > 0"), 3000);
  state.refuse = null;
  await page.key('Escape');
  openForm();
  await caughtUp();
  await sleep(200);
  const n0 = s.posts.length;
  await page.type('abc');
  await page.key('Tab');
  await page.key('Enter');
  await sleep(150);
  const got = { open: await isOpen('form'), value: await js("document.getElementById('ff-0')?.value ?? null"), posts: s.posts.slice(n0).map((p) => p.type).filter((t) => !['look', 'draft'].includes(t)) };
  check('his press refused and he went on (Esc), then a form nothing of his asked for: it waits for Ctrl+O, and his letters, Tab and Enter neither fill nor submit it',
    !got.open && !got.posts.includes('form-submit') && !(got.value || '').includes('abc'), got);
  state.form = '';
  s.push('form');
  await caughtUp();
}

// ---------- An app's Home drawn again ----------
const home = fs.readFileSync(fixture('apps', 'apphome.html'), 'utf8');
const rowAt = () => js("document.querySelector('.vin .at')?.dataset.key || ''");
const onTake = async () => {
  await showView('apphome');
  await page.asReader("slk.focusColumn(document.getElementById('channel'))");
  for (let i = 0; i < 8 && (await rowAt()) !== 'acts/take'; i++) await page.key('j');
};
const presses = () => s.posts.filter((p) => p.type === 'apphome-press');
// The app draws its Home again with the selected button's words changed
// in place (the same block and action). The page once held his keys for
// it; now it says nothing, and Enter presses the button as it is drawn
// now.
{
  await reset();
  await onTake();
  const n0 = presses().length;
  state.apphome = home.replace('Take the next report', 'Close every report');
  s.push('view-apphome');
  await caughtUp();
  await page.key('Enter');
  await sleep(150);
  const got = { at: await rowAt(), held: await held(), presses: presses().slice(n0) };
  check('the app draws its Home again with the selected button saying another thing in its place: the page says nothing, and Enter presses the button as it is drawn now, once', !(await said()).length && got.at === 'acts/take' && got.presses.length === 1 && got.presses[0].action === 'take' && got.presses[0].view === 'VH1', got);
  await page.endHold();
  state.apphome = '';
}
// A row the app adds above the selected button moves no selection: Enter
// presses the button he selected.
{
  await reset();
  await onTake();
  const n0 = presses().length;
  state.apphome = home.replace('<div class="vrow hrow" data-key="acts/take"', '<div class="vrow hrow" data-key="acts/new" data-block="acts" data-action="new" data-kind="button" data-drawn="d-new"><span class="btn hbtn" role="button">New report</span></div><div class="vrow hrow" data-key="acts/take"');
  s.push('view-apphome');
  await caughtUp();
  await page.key('Enter');
  await sleep(150);
  const got = { at: await rowAt(), held: await held(), presses: presses().slice(n0).map((p) => p.action) };
  check('the app adds a row above the selected button: the selection stays on it, and Enter presses it, nothing held', JSON.stringify(got.presses) === '["take"]' && !got.held, got);
  state.apphome = '';
}
// Another app's Home with the same title, shown in its place: the page
// says nothing, and Enter presses the button his keys are on in the Home
// that is shown, naming that Home.
{
  await reset();
  await onTake();
  const n0 = presses().length;
  state.apphome = home.replaceAll('data-channel="D1"', 'data-channel="D2"').replace('data-home-view="VH1"', 'data-home-view="VH2"');
  s.push('view-apphome');
  await caughtUp();
  await page.key('Enter');
  await sleep(150);
  const got = { held: await held(), presses: presses().slice(n0), title: await js("document.querySelector('.vhead .head-in')?.dataset.title") };
  check('slk shows another app\'s Home with the same title in its place: the page says nothing, and Enter presses the button his keys are on in the Home that is shown, naming that Home, never the one shown before', !(await said()).length && got.title === 'Fixit' && got.presses.length === 1 && got.presses[0].channel === 'D2' && got.presses[0].view === 'VH2', got);
  state.apphome = '';
}

// ---------- A file picked while slk switched ----------
// He clicks Attach in the conversation's box and picks a file in the
// browser's dialog: it goes into that box. If slk switched the
// conversation while the dialog was open, it goes into no box, and the
// box says to attach it again.
{
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'chosen-races-')), 'kiosk-notes.txt');
  fs.writeFileSync(file, 'Pier 9 kiosk notes.\n');
  const pick = async (switchMeanwhile) => {
    await reset();
    await js("window.uploads = []; if (!window.uploadsWatched) { window.uploadsWatched = true; const open = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u, ...r) { uploads.push(String(u)); return open.call(this, m, u, ...r); }; }");
    await page.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
    await page.click(chanBox);
    await page.click('#col-chan [data-attach]');
    await sleep(200);
    if (switchMeanwhile) {
      state.conv = 'C2';
      s.push('channel-head', 'channel', 'channel-box');
      await caughtUp();
    }
    const { result } = await page.cdp('Runtime.evaluate', { expression: "document.querySelector('#col-chan input[type=file]')" });
    const { node } = await page.cdp('DOM.describeNode', { objectId: result.objectId });
    await page.cdp('DOM.setFileInputFiles', { files: [file], backendNodeId: node.backendNodeId });
    await sleep(300);
    await page.cdp('Page.setInterceptFileChooserDialog', { enabled: false });
    const got = { uploads: (await js('uploads')).map((u) => new URLSearchParams(u.split('?')[1]).get('channel')), note: await js("document.querySelector('#col-chan .fnote')?.textContent || ''") };
    state.conv = 'C1';
    s.push('channel-head', 'channel', 'channel-box');
    await caughtUp();
    return got;
  };
  let got = await pick(false);
  check('he clicks Attach and picks a file: it goes into the box he clicked, the conversation\'s', JSON.stringify(got.uploads) === '["C1"]' && !got.note, got);
  got = await pick(true);
  check('he clicks Attach, slk switches the conversation while the file dialog is open, and he picks a file: it goes into no box, and the box says to attach it again',
    !got.uploads.length && got.note === 'The conversation changed while you picked. Nothing was attached: attach the file again.', got);
}

// A script's paste or drop of a file is no act of his: nothing goes into
// any box (slk.mayWrite refuses it, and says so on the console).
{
  await reset();
  await page.click(chanBox);
  await js("window.uploads = []");
  await js(`(() => {
    const files = () => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'stray.png', { type: 'image/png' })); return dt; };
    document.querySelector('${chanBox}').dispatchEvent(new ClipboardEvent('paste', { clipboardData: files(), bubbles: true, cancelable: true }));
    document.querySelector('#col-chan .stream').dispatchEvent(new DragEvent('drop', { dataTransfer: files(), bubbles: true, cancelable: true }));
  })()`);
  await sleep(300);
  const got = { uploads: await js('uploads'), chips: await js("[...document.querySelectorAll('#col-chan .fchip')].filter((c) => c.textContent.includes('stray.png')).length") };
  check('a script\'s paste and drop of a file into the conversation\'s box attach nothing', !got.uploads.length && !got.chips, got);
}

await reset();
const errors = page.scriptErrors().filter((l) => !l.includes('slk.post refused "upload"'));
check('no script errors but the refused script paste and drop', !errors.length && page.scriptErrors().length - errors.length === 2, page.scriptErrors());
done();

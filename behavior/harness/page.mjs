// The page a test drives: slk gui's page in headless Chrome on the Mac.
// Chrome is started by the page checks' own driver (tools/pagetest/lib.mjs,
// browser()) and in no other way: it waits for one of the machine's slots
// for headless Chromes, runs on a profile of its own, resolves nothing but
// loopback and the agent role's app name (the one name asked for below),
// and reaches port 7740 (the owner's own app) under no name.
//
// A test file has one Chrome, which its tests share, so a file takes one
// slot however many tests it holds. The machine's queue can be minutes
// long: the file takes its Chrome before its first test makes a world, so
// nothing sits in docker while it waits in line.
//
// A test finds things as a reader does: by the text shown, and by a
// control's role and label. It does not select by class name and does not
// call the page's own script.
import fs from 'node:fs';
import path from 'node:path';
import { after, before } from 'node:test';
import { repo } from './world.mjs';

// shotsFolder makes the folder the driver keeps Chrome's pictures in
// (lib.mjs wants one when it loads, which is before the wait for a
// Chrome). It is in the run's folder, which goes with the run however
// the run ends, and nowhere else: a file started without the runner
// would leave it in the temporary folder for as long as it waits, and
// for good when it is killed there.
export function shotsFolder() {
  if (!process.env.SLK_BEHAVIOR_RUN_DIR) throw new Error('a page test runs through tools/behavior-test.sh: Chrome\'s pictures are kept in the run\'s folder, and this process was given none (SLK_BEHAVIOR_RUN_DIR)');
  return fs.mkdtempSync(path.join(process.env.SLK_BEHAVIOR_RUN_DIR, 'slk-behavior-shots-'));
}

// What page.key takes beside one character. NAMED_KEYS are the keys the
// driver's key() knows by name (lib.mjs, KEYS), all of them: it types any
// other name as text, letter by letter where Chrome lets it, so page.key
// hands it no other. MODIFIERS_ALONE are pressed and let go alone, each
// as the left one of its two keys: [code, Windows key code, location on
// the keyboard, the modifier's own flag while it is down].
export const NAMED_KEYS = ['Enter', 'Escape', 'Tab', 'Backspace', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', ' ', 'PageDown', 'PageUp', 'Home', 'End'];
const MODIFIERS = { Shift: ['ShiftLeft', 16, 1, 8], Control: ['ControlLeft', 17, 1, 2], Meta: ['MetaLeft', 91, 1, 4], Alt: ['AltLeft', 18, 1, 1], CapsLock: ['CapsLock', 20, 0, 0] };
export const MODIFIERS_ALONE = Object.keys(MODIFIERS);

// chromeForThisFile is called at a test file's top, once for each Chrome
// the file needs: once, but for a file whose tests need two pages of one
// app at the same time, which calls it again for a second browser of the
// reader's (a profile of its own, in by the way in, and a second slot).
// Two pages in one Chrome, a tab behind another or two that share a
// cookie, have no door. Before the file's first test each call waits for
// a slot and starts its Chrome; after its last it closes that Chrome,
// which lets the file's process end and give the slot back. It answers
//   open(w, app, { look })   follows the way in (the token address of
//                  w.gui()) and answers the page. look is 'slk' or 't3',
//                  the look slk is told to show before the page opens;
//                  left out, slk is told nothing: the page opens in the
//                  look slk has, its own first look in a world where no
//                  page chose another
export function chromeForThisFile({ width = 1400, height = 900 } = {}) {
  let b;
  let shots;
  before(async () => {
    shots = shotsFolder();
    process.env.PAGE_TEST_SHOTS = shots;
    const { browser } = await import(path.join(repo, 'tools/pagetest/lib.mjs'));
    b = await browser({ width, height, loopbackNames: ['t3slack-agent.localhost'] });
  });
  after(async () => {
    await b?.cdp('Browser.close').catch(() => {});
    if (shots) fs.rmSync(shots, { recursive: true, force: true });
  });
  return { open: (w, app, opts) => openPage(b, w, app, opts) };
}

// The page:
//   text()               the text the page shows
//   until(fn, what)      waits until fn(text) holds, answers the text;
//                        fn may ask the page more (buttons())
//   buttons()            the controls on screen a reader could press:
//                        buttons, radio buttons and check boxes
//   press(label, opts)   clicks the one so labelled; opts.near is text
//                        of the message it belongs to, opts.group the
//                        label of its group (a form's question)
//   hover(text)          rests the pointer on the one thing that shows
//                        that text, with no press
//   hoverButton(label)   rests it on the one button so labelled
//   key(k, opts)         a key, as lib.mjs's browser() presses one: one
//                        character or a key it names (NAMED_KEYS); ⌘C
//                        copies what is selected. 'Shift', 'Control',
//                        'Meta', 'Alt' and 'CapsLock' are that modifier
//                        pressed and let go alone. Any other name is
//                        refused
//   copied()             the text the page last copied, '' for none
//   paste(text)          the reader's paste of text, where the cursor is
//   pick(label, files, opts)   the reader picks files in the dialog the
//                        one button so labelled opens; a file is
//                        { name, text }
//   pasteFiles(files)    the reader's paste of files, where the cursor is
//   drop(files, onto)    files dropped on the one thing that shows onto
//   size(width, height)  makes the window that wide and high
//   reload()             loads the page again, as the browser's reload does
//   fields()             the fields on screen a reader could type in
//   pressField(label)    clicks the one field so labelled, which puts the
//                        cursor in it
//   type(text)           types text where the cursor is; refused when no
//                        field holds it
//   url()                the address shown
//
// Chrome runs on the Mac, and the way in may come from slk (a terminal's
// own page): it is opened only when it is the world's page, slk gui's at
// the agent role's name or a terminal's at 127.0.0.1, at the world's one
// page port. What a page anywhere else shows is not printed. This
// Chrome resolves the agent role's name and no other (chromeForThisFile),
// localhost neither, so a terminal's page at localhost is refused with
// how to ask for one it can open.
export async function openPage(b, w, app, { look } = {}) {
  const pages = [`http://t3slack-agent.localhost:${w.page?.port}/`, `http://127.0.0.1:${w.page?.port}/`];
  const ours = (address) => pages.some((start) => String(address).startsWith(start));
  if (String(app.wayIn).startsWith(`http://localhost:${w.page?.port}/`)) throw new Error(`${app.wayIn} is a terminal's page at localhost, a name a test's Chrome does not resolve: start that terminal with w.terminal({ page: '127.0.0.1' }) and Chrome opens its page`);
  if (!ours(app.wayIn)) throw new Error(`${app.wayIn} is not this world's page (${pages.join(', ')}): Chrome is not sent there`);
  if (![undefined, 'slk', 't3'].includes(look)) throw new Error(`look is 'slk' or 't3', the page's two looks, or left out for the look slk has, not ${JSON.stringify(look)}`);
  const page = {};
  page.text = () => b.js('document.body ? document.body.innerText : ""');
  page.url = () => b.js('location.href');
  page.until = async (fn, what, timeout = 20_000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const text = await page.text();
      if (await fn(text)) return text;
      if (Date.now() > end) {
        const at = await page.url();
        const shows = ours(at) ? `. It shows:\n${text.replace(/\n{2,}/g, '\n').slice(0, 3000)}` : ', which is not this world\'s page: what it shows is not printed';
        throw new Error(`the page never showed ${what} (waited ${timeout / 1000} s) at ${at}${shows}\nThe fake Slack was asked: ${w.slack.summary()}\nslk gui said:\n${await app.log()}`);
      }
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  // buttons is every control a reader could press that is on screen: a
  // button, a radio button, a check box. Each has its label (aria-label,
  // then title, then its text; a radio button's or a check box's text is
  // its <label>'s), its text, whether it shows as pressed, whether it is
  // checked (a radio button, a check box, and a button that says so with
  // aria-checked; the rest have none), where its middle is (for a radio
  // button or a check box its <label>'s, which is where a reader
  // clicks), the text of the message it sits in, and the label of the
  // group it sits in, '' for none (a form's question over its radio
  // buttons).
  page.buttons = () =>
    b.js(`[...document.querySelectorAll('button, [role="button"], input[type="radio"], input[type="checkbox"]')].map((el) => {
      const shows = (el.tagName === 'INPUT' && el.labels[0]) || el;
      const r = shows.getBoundingClientRect();
      const shown = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(shows).visibility !== 'hidden';
      if (!shown) return null;
      const group = el.closest('[role="radiogroup"], [role="group"], fieldset');
      const named = !group ? '' : group.getAttribute('aria-label') || (group.getAttribute('aria-labelledby') || '').split(' ').map((id) => document.getElementById(id)?.innerText || '').join(' ') || group.querySelector('legend')?.innerText || '';
      const checked = el.tagName === 'INPUT' ? el.checked : el.hasAttribute('aria-checked') ? el.getAttribute('aria-checked') === 'true' : undefined;
      return { label: (el.getAttribute('aria-label') || el.title || shows.innerText || '').trim(), text: (shows.innerText || '').trim(), pressed: el.getAttribute('aria-pressed') === 'true', checked, x: r.left + r.width / 2, y: r.top + r.height / 2, near: (el.closest('article')?.innerText || '').trim(), group: named.trim() };
    }).filter(Boolean)`);
  // one is the one control on screen with that label, in the message
  // with near and in the group so labelled when either is given: a
  // press or a rest on one of several would be a guess, so it throws.
  const one = async (label, { near = '', group } = {}) => {
    const all = await page.buttons();
    const found = all.filter((c) => c.label === label && c.near.includes(near) && (group === undefined || c.group === group));
    if (found.length !== 1) throw new Error(`${found.length} buttons labelled "${label}"${near ? ` in the message with "${near}"` : ''}${group === undefined ? '' : ` in the group "${group}"`} are on screen, not one. Buttons there: ${all.map((c) => JSON.stringify(c.group ? `${c.group}: ${c.label}` : c.label)).join(', ')}`);
    return found[0];
  };
  page.press = async (label, opts) => {
    const { x, y } = await one(label, opts);
    await b.mouse(x, y, true);
  };
  // rest moves the pointer to x, y with no press, and sees that the page
  // was told. Chrome gave the page no mouseover for the second place its
  // pointer ever came to, when that followed the first within a moment
  // (three times of three at 100 to 150 ms; never from the third place
  // on, nor at 1.5 s): the page then took the pointer to be where it had
  // been. So a pointer that comes onto another element with no mouseover
  // there goes to the window's corner and comes again.
  const rest = async (x, y) => {
    for (let tries = 1; ; tries++) {
      await b.js(`(() => {
        const to = document.elementFromPoint(${x}, ${y});
        window.__behaviorCameOver = to === [...document.querySelectorAll(':hover')].pop() || new Promise((done) => {
          const end = (came) => { removeEventListener('mouseover', over, true); done(came); };
          const over = (e) => e.target === to && end(true);
          addEventListener('mouseover', over, true);
          setTimeout(() => end(false), 500);
        });
      })()`);
      await b.mouse(x, y, false);
      if (await b.js('window.__behaviorCameOver')) return;
      if (tries === 3) throw new Error(`the pointer came to ${Math.round(x)},${Math.round(y)} three times and Chrome gave the page no mouseover there`);
      await b.mouse(1, 1, false);
    }
  };
  // hover rests the pointer, with no press, on the middle of the one
  // thing on screen that shows text: the innermost one, so a message's
  // text and not the column around it. The pointer stays there until the
  // next hover or press.
  const place = async (text, undone) => {
    const places = await b.js(`(() => {
      const shows = [...document.querySelectorAll('body *')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden' && (el.innerText || '').includes(${JSON.stringify(text)});
      });
      return shows.filter((el) => !shows.some((inner) => inner !== el && el.contains(inner))).map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    })()`);
    if (places.length !== 1) throw new Error(`${places.length} places show "${text}", not one: ${undone}`);
    return places[0];
  };
  page.hover = async (text) => {
    const { x, y } = await place(text, 'the pointer was not moved');
    await rest(x, y);
  };
  page.hoverButton = async (label, opts) => {
    const { x, y } = await one(label, opts);
    await rest(x, y);
  };
  // No test reads or writes the Mac's clipboard. The page's clipboard is
  // lib.mjs's stand-in, which is in each document before the page's
  // scripts: what the page copies is kept in this process and passed on
  // to nothing. A key reaches Chrome with none of Chrome's own commands,
  // so ⌘C, ⌘V and ⌘X alone would do nothing: ⌘C is the stand-in's copy of
  // what is selected, and the other two are refused.
  //
  // A modifier alone goes down with its own flag and comes up with none,
  // with no text on either, between the same waits as the driver's key():
  // the keydown and the keyup a keyboard sends for it. (A Mac's own Caps
  // Lock sends the down when the lock goes on and the up when it goes
  // off; here it sends both.)
  page.key = async (k, opts = {}) => {
    if (MODIFIERS_ALONE.includes(k)) {
      if (Object.keys(opts).length) throw new Error(`page.key('${k}') is ${k} pressed and let go alone, and takes no options: ${JSON.stringify(opts)} was given, and no key was pressed`);
      const [code, windowsVirtualKeyCode, location, modifiers] = MODIFIERS[k];
      const press = { key: k, code, windowsVirtualKeyCode, location };
      await b.seen();
      await b.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...press, modifiers });
      await b.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...press, modifiers: 0 });
      await b.ended();
      await b.keepsLayerRule(`key ${k}`);
      return;
    }
    if (typeof k !== 'string' || !([...k].length === 1 || NAMED_KEYS.includes(k))) throw new Error(`page.key takes one character, a key the driver names (${NAMED_KEYS.map((n) => (n === ' ' ? "' '" : n)).join(', ')}) or a modifier alone (${MODIFIERS_ALONE.join(', ')}), not ${JSON.stringify(k)}: the driver types a name it does not know as text, and no key was pressed`);
    if (opts.meta && k === 'c') return b.clipboard.copyKey();
    if (opts.meta && (k === 'v' || k === 'x')) throw new Error(`⌘${k.toUpperCase()} does nothing in a test's Chrome: ${k === 'v' ? 'a paste is page.paste(text)' : 'no door cuts yet'}`);
    return b.key(k, opts);
  };
  // copied is the text the page last copied, '' when it has copied
  // nothing.
  page.copied = () => b.clipboard.read();
  // paste is the reader's paste of text: a paste event made in the page
  // with the text on it, at what holds the cursor (the page's body when
  // nothing does), inside a key of the reader's own, so a page that
  // stops his keys stops the paste. What the page leaves to the browser
  // goes into the field that holds the cursor as typed text, where
  // Chrome's own paste would say insertFromPaste.
  page.paste = async (text) => {
    const left = await b.asReader(`(() => { const data = new DataTransfer(); data.setData('text/plain', ${JSON.stringify(text)}); return (document.activeElement || document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true, composed: true })); })()`);
    if (left && (await page.fields()).some((f) => f.cursor)) await b.type(text);
  };
  // A file is { name, text }, and the door takes no path: a name with a
  // path in it is refused, so no test can have Chrome read a file of the
  // Mac's that the door did not write itself (pick, below). checked
  // answers its own copies, each name and text read once: the door uses
  // those alone, so what it checked is what it writes.
  const checked = (files) =>
    [...files].map((f) => {
      const { name, text } = f && typeof f === 'object' && Object.keys(f).sort().join() === 'name,text' ? f : {};
      if (typeof name !== 'string' || typeof text !== 'string' || !name || name === '.' || name.includes('..') || name.includes('/') || name.includes('\\')) throw new Error(`a file is { name, text }, its name a file's name with no path in it: ${JSON.stringify(f)} is not one, and nothing was done`);
      return { name, text };
    });
  // pick is the reader picking files in the dialog that the one button so
  // labelled opens. The dialog is Chrome's, on the Mac: for this one
  // press Chrome is told to open none, and the file input the press
  // clicked is handed the files in the dialog's place. Chrome reads a
  // picked file from disk, so each is first written under the world's
  // own folder, which goes with the world. A press that opens no file
  // dialog picks nothing, and throws.
  page.pick = async (label, files, opts) => {
    const own = checked(files);
    const { x, y } = await one(label, opts);
    // A folder of this pick's own, so that two picks of the world, from
    // one page or two, never write the same file.
    fs.mkdirSync(path.join(w.dir, 'picked'), { recursive: true });
    const dir = fs.mkdtempSync(path.join(w.dir, 'picked') + path.sep);
    const paths = own.map((f) => {
      fs.writeFileSync(path.join(dir, f.name), f.text);
      return path.join(dir, f.name);
    });
    await b.js(`(() => {
      const pick = (window.__behaviorPick = { input: null, clicked: (e) => { if (e.target.matches?.('input[type="file"]')) pick.input = e.target; } });
      addEventListener('click', pick.clicked, true);
    })()`);
    try {
      await b.cdp('Page.setInterceptFileChooserDialog', { enabled: true });
      await b.mouse(x, y, true);
      // The page may take the press a moment after the mouse call answers.
      let input;
      for (const end = Date.now() + 2000; !input && Date.now() < end; ) input = (await b.cdp('Runtime.evaluate', { expression: 'window.__behaviorPick.input' })).result.objectId;
      if (!input) throw new Error(`the press on "${label}" opened no file dialog: nothing was picked`);
      await b.cdp('DOM.setFileInputFiles', { objectId: input, files: paths });
    } finally {
      await b.cdp('Page.setInterceptFileChooserDialog', { enabled: false });
      // A page the press loaded anew holds the listener no longer.
      await b.js(`(() => { removeEventListener('click', window.__behaviorPick?.clicked, true); delete window.__behaviorPick; })()`);
    }
  };
  // The files of a paste or a drop are made in the page, from each name
  // and text, inside a key of the reader's: the page takes files only
  // from his act.
  const carried = (files) => `(() => { const data = new DataTransfer(); for (const f of ${JSON.stringify(checked(files))}) data.items.add(new File([f.text], f.name, { type: 'text/plain' })); return data; })()`;
  // pasteFiles is the reader's paste of files, where the cursor is.
  page.pasteFiles = async (files) => {
    await b.asReader(`(document.activeElement || document.body).dispatchEvent(new ClipboardEvent('paste', { clipboardData: ${carried(files)}, bubbles: true, cancelable: true, composed: true }))`);
  };
  // drop is files dragged over and dropped on the middle of the one
  // thing on screen that shows text, as hover finds it. A browser drops
  // only where the page took the drag: it cancelled the dragover and did
  // not say that a drop there does nothing (dropEffect 'none'; it is
  // 'copy' when the browser asks). Anywhere else the drag leaves,
  // nothing is dropped, and drop throws.
  page.drop = async (files, onto) => {
    const data = carried(files);
    const { x, y } = await place(onto, 'nothing was dropped');
    const took = await b.asReader(`(() => {
      const data = ${data};
      const on = document.elementFromPoint(${x}, ${y});
      const left = (type) => on.dispatchEvent(new DragEvent(type, { dataTransfer: data, clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true, composed: true }));
      left('dragenter');
      // Chrome keeps the dropEffect of a DataTransfer made here at 'none'
      // whatever is set, so this one holds its own.
      Object.defineProperty(data, 'dropEffect', { value: 'copy', writable: true });
      const took = !left('dragover') && data.dropEffect !== 'none';
      left(took ? 'drop' : 'dragleave');
      return took;
    })()`);
    if (!took) throw new Error(`the page took no drop at "${onto}": nothing was dropped`);
  };
  // size makes the window width by height, in the page's px, while the
  // page is open, as a reader who drags the window's edge does. A file's
  // first size is chromeForThisFile's.
  page.size = (width, height) => b.size(width, height);
  // reload loads the page again, as the browser's reload does, and
  // answers once the new page is drawn.
  page.reload = () => b.reload();
  // fields is every field on screen a reader could type text in: its
  // label (aria-label, then placeholder, then its <label>'s text, then
  // title), the text it holds, its cursor (null without it; with it,
  // where the selection starts and ends, the same number twice for a bare
  // caret), where its middle is, and the text of the message it sits in.
  page.fields = () =>
    b.js(`[...document.querySelectorAll('textarea, input')].map((el) => {
      if (el.tagName === 'INPUT' && !['text', 'search', 'email', 'url', 'tel', 'password', 'number'].includes(el.type)) return null;
      const r = el.getBoundingClientRect();
      const shown = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden';
      return shown ? { label: (el.getAttribute('aria-label') || el.placeholder || el.labels?.[0]?.innerText || el.title || '').trim(), text: el.value, cursor: document.activeElement === el ? [el.selectionStart, el.selectionEnd] : null, x: r.left + r.width / 2, y: r.top + r.height / 2, near: (el.closest('article')?.innerText || '').trim() } : null;
    }).filter(Boolean)`);
  page.pressField = async (label, { near = '' } = {}) => {
    const found = (await page.fields()).filter((f) => f.label === label && f.near.includes(near));
    if (found.length !== 1) throw new Error(`${found.length} fields labelled "${label}"${near ? ` in the message with "${near}"` : ''} are on screen, not one. Fields there: ${(await page.fields()).map((f) => JSON.stringify(f.label)).join(', ')}`);
    await b.mouse(found[0].x, found[0].y, true);
  };
  // type is text as a reader types it, where the cursor is. With the
  // cursor in no field the same characters would be keys to the page
  // (page.key is those), so it is refused.
  page.type = async (text) => {
    const fields = await page.fields();
    if (!fields.some((f) => f.cursor)) throw new Error(`no field holds the cursor, so "${text}" was not typed. Fields there: ${fields.map((f) => JSON.stringify(f.label)).join(', ') || 'none'}`);
    await b.type(text);
  };
  if (look) await chooseLook(app, look);
  await b.open(app.wayIn);
  return page;
}

// The page's look is a setting slk keeps (page.look), which slk writes on
// every page it serves: one look for the world, until a page chooses
// another. chooseLook chooses it as the page's Settings view does, with
// the page's own request (set-setting), before the way in is followed,
// and waits until slk says the setting is so. It asks nothing when the
// look is slk's already. A terminal's page gives a test no requests of
// its own (app.http), so it has no look to ask for here.
async function chooseLook(app, look) {
  if (!app.http || !app.pageHeaders) throw new Error(`a look is chosen with slk gui's own requests, which ${app.wayIn} gives a test none of: open it with no look`);
  const headers = await app.pageHeaders();
  const read = async (path) => JSON.parse((await app.http({ path, headers })).body);
  const chosen = async () => (await read('/settings')).settings.find((s) => s.key === 'page.look')?.value;
  if ((await chosen()) === look) return;
  const { place } = (await read('/commits')).commits[0];
  const body = { id: `the-test-chooses-the-${look}-look-${Date.now()}`, place, team: '', channel: '', thread: '', message: '', type: 'set-setting', key: 'page.look', value: look };
  const taken = await app.http({ method: 'POST', path: '/action', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (taken.status !== 202) throw new Error(`slk did not take the choice of the ${look} look: ${taken.status} ${taken.body}`);
  const end = Date.now() + 15_000;
  while ((await chosen()) !== look) {
    if (Date.now() > end) throw new Error(`slk took the choice of the ${look} look and its look is still ${await chosen()} after 15 s\nslk gui said:\n${await app.log()}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

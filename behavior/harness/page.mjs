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

// chromeForThisFile is called at a test file's top, once for each Chrome
// the file needs: once, but for a file whose tests need two pages of one
// app at the same time, which calls it again for a second browser of the
// reader's (a profile of its own, in by the way in, and a second slot).
// Two pages in one Chrome, a tab behind another or two that share a
// cookie, have no door. Before the file's first test each call waits for
// a slot and starts its Chrome; after its last it closes that Chrome,
// which lets the file's process end and give the slot back. It answers
//   open(w, app)   follows the way in (the token address of w.gui()) and
//                  answers the page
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
  return { open: (w, app) => openPage(b, w, app) };
}

// The page:
//   text()               the text the page shows
//   until(fn, what)      waits until fn(text) holds, answers the text;
//                        fn may ask the page more (buttons())
//   buttons()            the controls on screen a reader could press
//   press(label, opts)   clicks the one button so labelled; opts.near is
//                        text of the message it belongs to
//   hover(text)          rests the pointer on the one thing that shows
//                        that text, with no press
//   hoverButton(label)   rests it on the one button so labelled
//   key(k, opts)         a key, as lib.mjs's browser() presses one; ⌘C
//                        copies what is selected
//   copied()             the text the page last copied, '' for none
//   paste(text)          the reader's paste of text, where the cursor is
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
// the agent role's name or a terminal's at localhost, at the world's one
// page port. What a page anywhere else shows is not printed.
export async function openPage(b, w, app) {
  const pages = [`http://t3slack-agent.localhost:${w.page?.port}/`, `http://localhost:${w.page?.port}/`];
  const ours = (address) => pages.some((start) => String(address).startsWith(start));
  if (!ours(app.wayIn)) throw new Error(`${app.wayIn} is not this world's page (${pages.join(', ')}): Chrome is not sent there`);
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
  // buttons is every control a reader could press that is on screen: its
  // label (aria-label, then title, then its text), its text, whether it
  // shows as pressed, where its middle is, and the text of the message it
  // sits in.
  page.buttons = () =>
    b.js(`[...document.querySelectorAll('button, [role="button"]')].map((el) => {
      const r = el.getBoundingClientRect();
      const shown = r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden';
      return shown ? { label: (el.getAttribute('aria-label') || el.title || el.innerText || '').trim(), text: (el.innerText || '').trim(), pressed: el.getAttribute('aria-pressed') === 'true', x: r.left + r.width / 2, y: r.top + r.height / 2, near: (el.closest('article')?.innerText || '').trim() } : null;
    }).filter(Boolean)`);
  page.press = async (label, { near = '' } = {}) => {
    const found = (await page.buttons()).filter((c) => c.label === label && c.near.includes(near));
    if (found.length !== 1) throw new Error(`${found.length} buttons labelled "${label}"${near ? ` in the message with "${near}"` : ''} are on screen, not one. Buttons there: ${(await page.buttons()).map((c) => JSON.stringify(c.label)).join(', ')}`);
    await b.mouse(found[0].x, found[0].y, true);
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
  page.hover = async (text) => {
    const places = await b.js(`(() => {
      const shows = [...document.querySelectorAll('body *')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== 'hidden' && (el.innerText || '').includes(${JSON.stringify(text)});
      });
      return shows.filter((el) => !shows.some((inner) => inner !== el && el.contains(inner))).map((el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    })()`);
    if (places.length !== 1) throw new Error(`${places.length} places show "${text}", not one: the pointer was not moved`);
    await rest(places[0].x, places[0].y);
  };
  page.hoverButton = async (label, { near = '' } = {}) => {
    const found = (await page.buttons()).filter((c) => c.label === label && c.near.includes(near));
    if (found.length !== 1) throw new Error(`${found.length} buttons labelled "${label}"${near ? ` in the message with "${near}"` : ''} are on screen, not one. Buttons there: ${(await page.buttons()).map((c) => JSON.stringify(c.label)).join(', ')}`);
    await rest(found[0].x, found[0].y);
  };
  // No test reads or writes the Mac's clipboard. The page's clipboard is
  // lib.mjs's stand-in, which is in each document before the page's
  // scripts: what the page copies is kept in this process and passed on
  // to nothing. A key reaches Chrome with none of Chrome's own commands,
  // so ⌘C, ⌘V and ⌘X alone would do nothing: ⌘C is the stand-in's copy of
  // what is selected, and the other two are refused.
  page.key = async (k, opts = {}) => {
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
  await b.open(app.wayIn);
  return page;
}

// That an action was done is said in a toast (toasts.js), never in a
// line under the message or in the key line: Copy link on a message's
// bar, y (copy the text), m and a letter (a mark), and what slk says in
// its status bar about the page's action ("Marked unread."). Each toast
// has a close button, covers neither the control the reader pressed nor
// the reply box's Send, starts 4 px under the selected message's bar
// where that stands in its corner, and moves nothing in the thread as it
// comes; one said after another takes its place, and slk's word goes
// under it; a click on a toast's close button takes that one away. In
// the slk look, which draws no
// toasts in the corner, each shows in the key line. The window is 760 px
// wide, where the thread's column reaches the corner the toasts show in.
// slk's answers are the stub's; every person and message is invented.
//
//   node tools/pagetest/confirmations.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep, esc, lookOf, confirmed, confirms } from './lib.mjs';

// ---------- the stub slk ----------
const state = { outcomes: [], toasts: [] }; // outcomes: [id, state, copied]; toasts: [id, text]
const MSGS = [
  { ts: '1.0', who: 'Nadia Brook', body: '<p>The kiosk build is green again after the retry fix.</p>' },
  { ts: '2.0', who: 'Rafa Linde', body: '<p>Notes from the run are in the launch doc.</p>' },
  { ts: '3.0', who: 'Nadia Brook', body: '<p>Shipping it to the Dockside kiosks at noon.</p>' },
];
const COPIED = { text: 'The kiosk build is green again after the retry fix.', link: 'https://acme.slack.com/archives/C1/p1000' };
const parts = {
  head: () => '<div class="head-in" data-title="Thread in #release-desk"><span class="where">#release-desk</span><span class="chan">Thread from Nadia Brook</span><span class="count">2 replies</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/1.0"><div class="day" id="d-1.0">Today</div>'
    + MSGS.map((m) => `<article class="msg" id="m-${m.ts}"><time class="time" title="Today at 9:41 AM">9:41<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(m.who)}</span></div><div class="body">${m.body}</div></div></article>`).join('') + '</div>',
  box: () => '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-blocked="" data-also="Also send to #release-desk"></div>',
  outcomes: () => '<div>' + state.outcomes.map(([id, st, copied]) => `<i data-id="${esc(id)}" data-state="${st}"${copied ? ` data-copied="${esc(copied)}"` : ''}></i>`).join('') + '</div>',
  toasts: () => `<div>${state.toasts.map(([id, t]) => `<i data-id="${id}">${esc(t)}</i>`).join('')}</div>`,
};
const posts = [];
const slk = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action: (b, res) => {
    posts.push(b);
    res.statusCode = 202;
    res.end();
    // slk settles it a moment later, a copy with what it copied.
    setTimeout(() => {
      state.outcomes.push([b.id, 'done', b.type === 'copy' ? COPIED[b.what] : '']);
      slk.push('outcomes');
    }, 100);
  },
});

// ---------- the page ----------
const tab = await browser({ width: 760, height: 900 });
const { cdp, js, key } = tab;
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(30)) if (await fn()) return true;
  return false;
};
// The reader's Chrome: the page has his focus, so it may write the
// clipboard (the checks' stand-in, lib.mjs).
await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
await tab.open(slk.url);
const t3 = (await lookOf(tab)).look === 't3';

// said is what the page shows about what was done: the toasts in the
// corner (their words, box and close button), the line under each
// message, and the key line's word.
const said = () => js(`(() => {
  const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
  return {
    toasts: [...document.querySelectorAll('#toasts > *')].filter((c) => c.getClientRects().length).map((c) => {
      const x = c.querySelector('button.toast-x');
      return { title: c.querySelector('.t b')?.textContent || '', under: c.querySelector('.tt')?.textContent || '', caps: [...c.querySelectorAll('.t kbd')].map((k) => k.textContent), box: box(c), x: x && { name: x.getAttribute('aria-label'), box: box(x) } };
    }),
    notes: [...document.querySelectorAll('article.msg .note')].map((n) => n.textContent).filter(Boolean),
    keyline: [...document.querySelectorAll('#keyline .toast:not([hidden])')].map((t) => t.title),
  };
})()`);
const boxOf = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); })()`);
const apart = (a, b) => !a || !b || a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3];
// places is where the thread's messages and the reply box stand.
const places = () => js("[...document.querySelectorAll('#thread article.msg'), document.getElementById('box-shell')].map((e) => Math.round(e.getBoundingClientRect().top))");
const quiet = () => until(async () => !(await confirmed(tab)).length, 6000);
const pick = async (ts) => {
  await tab.click(`#m-${ts.replace('.', '\\.')} .body p`);
  await until(() => js(`document.getElementById('m-${ts}').classList.contains('sel')`));
};
// toastOf judges one confirmation: in the t3 look a toast with those
// words and a close button named Dismiss, nothing under a message and
// nothing in the key line; in the slk look the key line's word.
const toastOf = (now, title, under = '') => {
  if (!t3) return now.keyline.length === 1 && now.keyline[0].startsWith(title) && !now.notes.length;
  const c = now.toasts.find((x) => x.title === title);
  return !!c && c.under === under && c.x?.name === 'Dismiss' && !now.notes.length && !now.keyline.length;
};

// ---------- Copy link, pressed on the message's bar ----------
await pick('1.0');
const copyLink = '#m-1\\.0 > .acts button[data-action="copy"]';
const pressed = await boxOf(copyLink);
await tab.click(copyLink);
await until(() => confirms(tab, 'Copied the link to this message'));
let now = await said();
check('Copy link on a message\'s bar says "Copied the link to this message" in a toast with a close button, not under the message', toastOf(now, 'Copied the link to this message'), now);
if (t3) {
  const c = now.toasts[0];
  check('... the toast covers neither the Copy link he pressed nor the reply box\'s Send', !!c && !!pressed && apart(c.box, await boxOf(copyLink)) && apart(c.box, pressed) && apart(c.box, await boxOf('#send')) && apart(c.box, await boxOf('#box-shell')), { toast: c?.box, pressed, send: await boxOf('#send'), box: await boxOf('#box-shell') });
}
await tab.shot('confirmations-copy-link-760.png');
await quiet();

// ---------- y: the text, by key; nothing in the thread moves ----------
const before = await places();
await key('y');
await until(() => confirms(tab, 'Copied the text'));
now = await said();
const during = await places();
check('y says "Copied the text" in a toast with a close button, not under the message', toastOf(now, 'Copied the text') && posts.at(-1)?.what === 'text', now);
check('... and no message and no box moves as the toast comes', JSON.stringify(during) === JSON.stringify(before), { before, during });
if (t3) {
  const bar = await boxOf('#m-1\\.0 > .acts');
  check('... and it starts 4 px under the selected message\'s bar, which stands in its corner, covering no part of it', !!bar && !!now.toasts[0] && apart(now.toasts[0].box, bar) && Math.abs(now.toasts[0].box[1] - (bar[3] + 4)) <= 1, { toast: now.toasts[0]?.box, bar });
}
const copied = now.toasts[0];
// His pointer on the toast holds it, and the ones that take its place.
if (t3 && now.toasts[0]) await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: now.toasts[0].box[0] + 40, y: now.toasts[0].box[1] + 12 });

// ---------- m a: a mark; said in the place of the toast that shows ----------
await key('m');
await key('a');
await until(() => confirms(tab, "Marked as a. Press ' then a to come back here."));
now = await said();
check('m then a says "Marked as a" in a toast, how to come back under it, not under the message', toastOf(now, 'Marked as a', "Press ' then a to come back here.") && posts.at(-1)?.type === 'set-mark', now);
if (t3) {
  const [a] = now.toasts;
  check('it took the place of the toast that showed: one toast, where that one was', now.toasts.length === 1 && !!copied && a.box[0] === copied.box[0] && a.box[1] === copied.box[1], { now: now.toasts, copied });
  check('its keys are key caps: "Marked as [a]", "Press [\'] then [a] to come back here."', JSON.stringify(a?.caps) === JSON.stringify(['a', "'", 'a']), a?.caps);
}

// ---------- what slk says about the page's action ----------
state.toasts.push([1, 'Marked unread.']);
slk.push('toasts');
await until(() => confirms(tab, 'Marked unread.'));
now = await said();
check('what slk says in its status bar about the page\'s action ("Marked unread.") shows in a toast with a close button, not in the key line', t3 ? !!now.toasts.find((c) => c.title === 'Marked unread' && c.x?.name === 'Dismiss') && !now.keyline.length : now.keyline[0] === 'Marked unread.', now);

// ---------- the close button takes its own toast away ----------
if (t3) {
  await tab.shot('confirmations-stack-760.png');
  if (now.toasts.length) await tab.click('#toasts > :last-child .toast-x');
  await sleep(100);
  const left = (await said()).toasts.map((c) => c.title);
  check('slk\'s words went under the confirmation that showed, and a click on their close button takes them away at once and leaves the other', JSON.stringify(now.toasts.map((c) => c.title)) === JSON.stringify(['Marked as a', 'Marked unread']) && JSON.stringify(left) === JSON.stringify(['Marked as a']), { before: now.toasts.map((c) => c.title), left });
}
await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 600 });
await key('y');
await until(() => confirms(tab, 'Copied the text'));
await quiet();
check('with the pointer off it, a toast is gone by itself a few seconds later, and nothing is left under a message', !(await confirmed(tab)).length && !(await said()).notes.length, await said());
check('no script errors', !tab.scriptErrors().length, tab.scriptErrors());
done();
// page-test: areas=composer

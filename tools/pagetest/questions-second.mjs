// A press outside an open question that itself asks a question: the one
// click closes the question that was open and asks the new one, which
// stays open with the keyboard in it, whether it is of the same kind (an
// app's other button that asks first, on the same message or on another)
// or of another. Every question of a kind is one layer (ask.js), so the
// page tells the one his press met from the one his press asked (page.js,
// closesAtClick). A press outside that asks nothing closes the question
// and acts, as before. No click asks a second delete question: while a
// question about a message is open the bar of buttons is that message's
// alone (select.js) and is not shown (ask.css). Run on lib.mjs's stub and
// headless Chrome; every person and message is invented.
//
//   node tools/pagetest/questions-second.mjs   (tools/page-test.sh runs every check)
import { stub, browser, check, done, sleep } from './lib.mjs';

const button = (i, action, title, ok, words) => `<button type="button" class="btn press" data-index="${i}" data-block="b1" data-action="${action}" data-drawn="30b838b8bff8dc35" data-confirm-title="${title}" data-confirm-text="The customer is told at once." data-confirm-ok="${ok}" data-confirm-dismiss="Not yet">${words}</button>`;
const msg = (ts, own, who, t, body) => `<article class="msg${own ? ' own' : ''}" id="m-${ts}"><time class="time" title="Today at ${t} AM">${t}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${who}</span></div><div class="body">${body}</div></div></article>`;
const parts = {
  head: '<div class="head-in" data-title="Thread in #orders"><span class="where">#orders</span><span class="chan">Thread from Order Bot</span><span class="count">3 replies</span></div>',
  thread: '<div class="msgs" data-team="T1" data-thread="C1/1.0"><div class="day" id="d-1.0">Today</div>'
    + msg('1.0', false, 'Order Bot', '9:41', `<div class="bk"><p><strong>Order 1182 waits for a decision.</strong> Two bikes, paid by card.</p></div><div class="buttons">${button(0, 'deny', 'Deny the order?', 'Deny', 'Deny')}${button(1, 'hold', 'Hold the order?', 'Hold', 'Hold')}</div>`)
    + msg('2.0', false, 'Nadia Brook', '9:58', '<p>The card went through on the second try, so the stock is set aside.</p>')
    + msg('3.0', true, 'Rafa Linde', '10:12', '<p>I can call the customer about the delivery day.</p>')
    + msg('4.0', false, 'Stock Bot', '10:20', `<div class="bk"><p>Four bikes of that model are left.</p></div><div class="buttons">${button(0, 'reorder', 'Reorder the bikes?', 'Reorder', 'Reorder')}</div>`)
    + '</div>',
  box: '<div data-team="T1" data-thread="C1/1.0" data-draft="" data-blocked="" data-also="Also send to #orders"></div>',
  outcomes: '<div></div>',
};
const posts = [];
const slk = await stub({
  part: (n) => parts[n],
  parts: Object.keys(parts),
  action: (b, res) => {
    posts.push(b);
    res.statusCode = 202;
    res.end();
  },
});

const tab = await browser({ width: 760, height: 900 });
const { js, key, click } = tab;
const settle = () => sleep(250);
const q = (ts) => `#m-${ts.replace('.', '\\.')}`;
const btn = (i) => `${q('1.0')} button.press[data-index="${i}"]`;
// asking is the open question: its kind, its first words, the message it
// is under, and whether the keyboard is in it.
const asking = () => js(`(() => { const c = slk.ask.current(); return c && { kind: c.kind, says: c.el.textContent.replace(/\\s+/g, ' ').trim().slice(0, 22), under: c.el.closest('article')?.id || '', keys: c.el.contains(document.activeElement) }; })()`);
const selected = () => js(`[...document.querySelectorAll('.msg.sel')].map((m) => m.id)`);
// sent is what the page asked slk to do: no question here is answered.
const sent = () => posts.filter((p) => ['press', 'delete'].includes(p.type));
const is = (a, kind, says, under) => !!a && a.kind === kind && a.says.startsWith(says) && a.under === under && a.keys;
await tab.open(slk.url);
await tab.seen();

// ---------- an app's two buttons that ask ----------
await click(btn(0));
await settle();
let a = await asking();
check('a click on Deny asks "Deny the order?" under the message, the keyboard in it', is(a, 'confirm', 'Deny the order?', 'm-1.0'), a);
await click(btn(1));
await settle();
a = await asking();
check('with it open, one click on Hold closes it and asks "Hold the order?", which stays open with the keyboard in it', is(a, 'confirm', 'Hold the order?', 'm-1.0') && (await js(`document.querySelectorAll('.notice.confirm').length`)) === 1, a);
await click(btn(1));
await settle();
a = await asking();
check('... and a click on Hold again asks it again: the question is open', is(a, 'confirm', 'Hold the order?', 'm-1.0'), a);
await click(`${q('4.0')} button.press`);
await settle();
a = await asking();
check('with it open, one click on another message\'s button that asks closes it and asks "Reorder the bikes?" under that message, the keyboard in it', is(a, 'confirm', 'Reorder the bikes?', 'm-4.0') && (await js(`document.querySelectorAll('.notice.confirm').length`)) === 1 && JSON.stringify(await selected()) === '["m-4.0"]', { a, selected: await selected() });

// ---------- a press outside that asks nothing ----------
await click(`${q('2.0')} .body p`);
await settle();
a = await asking();
check('a click on another message closes the question and selects that message', a === null && JSON.stringify(await selected()) === '["m-2.0"]', { a, selected: await selected() });

// ---------- a question of another kind ----------
await key('j');
await key('D');
await settle();
a = await asking();
check('D on his message asks "Delete this message?" under it', is(a, 'delete', 'Delete this message?', 'm-3.0'), a);
await click(btn(0));
await settle();
a = await asking();
check('with the delete question open, one click on Deny closes it and asks "Deny the order?"', is(a, 'confirm', 'Deny the order?', 'm-1.0') && (await js(`!document.querySelector('.ask-delete')?.isConnected`)), a);
await key('Escape');
await settle();
check('Esc closes it, and no question was answered: slk was asked for nothing', (await asking()) === null && sent().length === 0, { a: await asking(), sent: sent() });

const errors = tab.scriptErrors();
check('no script errors', errors.length === 0, errors);
await done();
// page-test: gate areas=hold-press

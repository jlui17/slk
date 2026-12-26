// In every field, no page key acts or takes the cursor out: after each
// key nothing may have been posted (but the page's housekeeping: a draft,
// a completion or Jump list) and no other layer may be open. The fields
// are layers/setup.mjs's (layers/keys.mjs says why this is apart from
// layers-keys).
//
//   node tools/pagetest/layers-keys-fields.mjs   (tools/page-test.sh runs every check)
import { check, done } from './lib.mjs';
import { M, page, js, openLayers, until, press, LOOK, pageKeys, closeAll, fields, sel } from './layers/setup.mjs';

for (const f of fields) {
  await closeAll();
  await f.focus();
  const before = await openLayers();
  const target = await js('document.activeElement?.matches("input, textarea, select") ? document.activeElement.className || document.activeElement.id || document.activeElement.tagName : ""');
  const leaks = [];
  for (const k of pageKeys.filter((x) => x.length === 1)) {
    await js('sent.length = 0');
    await press(k);
    const [sent, open, still] = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name), document.activeElement?.matches("input, textarea, select")]');
    const others = open.filter((n) => !before.includes(n));
    if (sent.length || others.length || !still) leaks.push({ key: k, sent, open: others, still });
  }
  check(`in ${f.name} (${target}), no page key posts, opens a layer or takes the cursor out`, !!target && !leaks.length, target ? leaks : 'no field had the cursor');
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value && el.getClientRects().length) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
}
await closeAll();
await js('slk.cover(null)'); // the pins and the search views are no layers

// A button of a message box is in the box, which has the keys (page.js):
// with a message selected under it, no page key acts on that message or
// anywhere, and the cursor stays on the button. Tab, Enter, Space and Esc
// are the box's own there (composer.mjs, channel.mjs).
for (const b of [
  { name: 'the thread box', msg: `m-${M}`, area: "document.getElementById('box')" },
  { name: 'the channel box', msg: 'c-7.0', area: "document.querySelector('#col-chan textarea')" },
]) {
  await closeAll();
  await sel(b.msg);
  await page.asReader(`${b.area}.focus()`);
  await press('Tab');
  const at = () => js(`(() => { const a = document.activeElement; return { button: a?.matches('.box .tool') && a.closest('.box').contains(${b.area}) ? a.dataset.list || 'tool' : '', sel: document.querySelector('.msg.sel.act')?.id || '' }; })()`);
  const before = await at();
  const leaks = [];
  for (const k of pageKeys.filter((x) => x.length === 1 && x !== ' ')) {
    await js('sent.length = 0');
    await press(k);
    const [sent, open, now] = [...(await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]')), await at()];
    if (!sent.length && !open.length && now.button === before.button && now.sel === before.sel) continue;
    leaks.push({ key: k, sent, open, ...now });
    await closeAll();
    await sel(b.msg);
    await page.asReader(`${b.area}.focus()`);
    await press('Tab');
  }
  check(`on a button of ${b.name}, over a selected message, no page key posts, opens a layer, moves the selection or takes the cursor out`, before.button === 'emoji' && before.sel === b.msg && !leaks.length, before.button ? leaks : before);
  await js("for (const el of document.querySelectorAll('textarea, input')) { if (el.value && el.getClientRects().length) { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); } }");
}

// An edit's Save and Cancel are in the edit, which has the keys as a
// box has its buttons' (page.js): over the message being edited, no page
// key acts from either or takes the cursor off it, with Ctrl or Alt
// either (Ctrl+], Ctrl+H and Ctrl+A leave the thread or the conversation,
// which ends the edit and drops what was typed in it; Alt+O is the
// message's), as none does from the edit's text. The walk is every page
// key of one character, every one with Ctrl, and Alt+O. The arrows,
// Home, End, PgUp and PgDn are not walked: they scroll the pane from a
// button, which is the browser's doing. posted is every request the
// page makes, the housekeeping too (Alt+O asks what the message holds),
// but the two it makes on its own some time after a change of look or a
// scroll: the look's (at has the look itself) and the load of older
// messages. Esc cancels the edit as it does in its text.
// Space and Enter press the button: their keydown goes no further, and
// the rows hold that the press, which is the browser's, still happens,
// once, and nothing beside it. In the channel's column Enter is also the
// key that opens the selected message's thread, which it did there in
// place of saving.
const typed = ' Now with the dates.';
const walked = [...pageKeys.filter((x) => x !== ' '), 'Alt+O'];
// draft-preview: the edit box's ask of how its text will read, a read
// (edit.js asks as he types and once more as he saves, unless the ask
// for that text is still on its way).
await js('(() => { window.posted = []; const post = slk.post.bind(slk); slk.post = (a, o) => { if (!["look", "older", "draft-preview"].includes(a.type)) posted.push(a.type); return post(a, o); }; })()');
const pressAny = (k) => (k === 'Alt+O' ? page.key('o', { alt: true }) : press(k));
for (const c of [
  { name: 'the thread', msg: `m-${M}` },
  { name: "the channel's column", msg: 'c-6.0', enters: ', and the thread of its message is not opened' },
]) {
  const at = () => js(`(() => { const a = document.activeElement; const ed = document.querySelector('.editor'); return { button: ed?.contains(a) && a.matches('button') ? a.textContent.trim().split(' ')[0] : '', edit: ed?.closest('article.msg')?.id || '', text: ed?.querySelector('textarea').value ?? '', sel: document.querySelector('.msg.sel.act')?.id || '', shown: [...document.querySelectorAll('#col-chan .msgs, #col-main .msgs')].map((m) => m.dataset.thread).join(' '), look: ${LOOK}, frame: frameEl.className }; })()`);
  // on puts the cursor on Save (1 Tab from the edit's text) or Cancel
  // (2), in an edit with text typed in it.
  const on = async (tabs) => {
    await closeAll();
    await sel(c.msg);
    await press('E');
    await until(() => js("document.activeElement?.matches('.editor textarea')"));
    if (!(await js(`document.activeElement.value.endsWith(${JSON.stringify(typed)})`))) await page.type(typed);
    for (let i = 0; i < tabs; i++) await press('Tab');
    return at();
  };
  const did = async () => ({ ...(await at()), sent: await js('posted.slice()'), open: await openLayers() });
  for (const [button, tabs] of [['Save', 1], ['Cancel', 2]]) {
    const first = await on(tabs);
    let before = first;
    const leaks = [];
    for (const k of walked) {
      await js('posted.length = 0');
      await pressAny(k);
      const { sent, open, ...now } = await did();
      if (!sent.length && !open.length && JSON.stringify(now) === JSON.stringify(before)) continue;
      leaks.push({ key: k, sent, open, ...now });
      before = await on(tabs); // a key that switched the look leaves it switched
    }
    check(`on ${button} of an edit in ${c.name}, no page key, alone, with Ctrl or with Alt, posts, opens a layer, moves the selection, ends the edit, changes its text or the look, or takes the cursor off the button`, first.button === button && first.edit === c.msg && first.text.endsWith(typed) && first.sel === c.msg && !leaks.length, first.button ? leaks : first);
  }
  let before = await on(1);
  await js('posted.length = 0');
  await press('Escape');
  let got = await did();
  check(`Esc on Save of an edit in ${c.name} cancels the edit, as in its text, and does nothing else`, before.button === 'Save' && !got.edit && got.sel === c.msg && got.shown === before.shown && !got.sent.length && !got.open.length, { before, got });
  before = await on(2);
  await js('posted.length = 0');
  await press(' ');
  got = await did();
  check(`Space on Cancel of an edit in ${c.name} still presses it, its keydown stopped: the edit is cancelled, and nothing is posted and no layer opens`, before.button === 'Cancel' && !got.edit && got.sel === c.msg && got.shown === before.shown && !got.sent.length && !got.open.length, { before, got });
  // Last, as the save stays with Slack: the message says Saving from here.
  before = await on(1);
  await js('posted.length = 0');
  await press('Enter');
  got = await did();
  check(`Enter on Save of an edit in ${c.name} still presses it, once, its keydown stopped: one edit is posted and nothing else${c.enters || ''}`, before.button === 'Save' && before.text.endsWith(typed) && got.sent.join() === 'edit' && got.shown === before.shown && !got.open.length, { before, got });
}
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press

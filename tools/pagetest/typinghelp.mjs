// The typing helpers of the message boxes (typinghelp.js): the box writes
// the routine characters of a list, a quote or a pair of marks, and says
// in the key line what the key that starts a new line does where the
// caret is.
//
// First the helpers as functions of a string and a selection, with no
// browser: the page's own richview.js and typinghelp.js loaded into this
// process, and a table of rows, each a string with the caret (|) or the
// selection ([ ]) in it, a key, and the string the key leaves; null is a
// key the helpers leave to the browser and the box.
//
// Then with real keys in headless Chrome, the same rows over every
// message box of boxes/table.mjs (the thread's reply box, the channel's
// box, the edit box, the Claude Code panel's box, which writes Markdown's
// marks): what a key writes, what one undo takes back, what Enter sends,
// what the key line and the send control's key say. The stub plays slk's
// side; every person and message is invented.
//
//   node tools/pagetest/typinghelp.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { assets, lookOf, stub, browser, check, done, sleep, esc, fixture, deadlineIn } from './lib.mjs';
import { messageBoxes } from './boxes/table.mjs';

const q = JSON.stringify;

// ---------- the helpers as functions ----------

// marked reads a string with | for the caret or [ ] round the selection:
// [text, start, end].
function marked(src) {
  const a = src.indexOf('|');
  if (a >= 0) return [src.replace('|', ''), a, a];
  const from = src.indexOf('[');
  return [src.replace('[', '').replace(']', ''), from, src.indexOf(']') - 1];
}
// mark writes one back: the text with its selection in it.
const mark = (text, [x, y = x]) => (x === y ? `${text.slice(0, x)}|${text.slice(x)}` : `${text.slice(0, x)}[${text.slice(x, y)}]${text.slice(y)}`);

const S = { shift: true };
const CMD = { meta: true };
const NL = { newline: true }; // Enter is set to start a new line
const MD = { marks: 'markdown' }; // the Claude Code box
// A row: what it shows, the string before, the key, the box, the string after.
const keyRows = [
  ['Shift+Enter at the end of a numbered item writes the next number', '1. one|', ['Enter', S], {}, '1. one\n2. |'],
  ['Enter there is left to the box, which sends', '1. one|', ['Enter', {}], {}, null],
  ['Enter there writes the next number when Enter is set to start a new line', '1. one|', ['Enter', {}], NL, '1. one\n2. |'],
  ['... and Cmd+Enter is left to the box, which sends', '1. one|', ['Enter', CMD], NL, null],
  ['in the middle of an item the rest goes to the new item, and the numbers below count on', '1. one| two\n2. three', ['Enter', S], {}, '1. one\n2. | two\n3. three'],
  ['after 9 comes 10, and the 10 below becomes 11', '9. nine|\n10. ten', ['Enter', S], {}, '9. nine\n10. |\n11. ten'],
  ['a list that starts at 5 counts on from 5', '5. five|', ['Enter', S], {}, '5. five\n6. |'],
  ['a bullet writes a bullet', '- one|', ['Enter', S], {}, '- one\n- |'],
  ['a number with a bracket keeps its bracket', '1) one|', ['Enter', S], {}, '1) one\n2) |'],
  ['on an empty item the list ends', '1. one\n2. |', ['Enter', S], {}, '1. one\n|'],
  ['on an empty item in the middle the list ends there, and what is below counts from 1', '1. one\n2. |\n3. three\n4. four', ['Enter', S], {}, '1. one\n|\n1. three\n2. four'],
  ['on an empty nested item it goes out a level first', '1. one\n   1. |', ['Enter', S], {}, '1. one\n2. |'],
  ['before the mark the key is the browser\'s', '|1. one', ['Enter', S], {}, null],
  ['in a code block Shift+Enter is the browser\'s: no list is written there', '```\n1. x|', ['Enter', S], {}, null],
  ['in a code block a plain Enter is a new line of the block, where the box would send', '```\n1. x|', ['Enter', {}], {}, '```\n1. x\n|'],
  ['... and Cmd+Enter is left to the box, which sends', '```\n1. x|', ['Enter', CMD], {}, null],
  ['in a code block with Enter set to start a new line, Enter is the browser\'s', '```\n1. x|', ['Enter', {}], NL, null],
  ['in inline code no helper acts', 'a `1. x|` b', ['Enter', S], {}, null],
  ['Enter in a quote is left to the box, which sends', '> said|', ['Enter', {}], {}, null],
  ['Shift+Enter in a quote writes the next quoted line', '> said|', ['Enter', S], {}, '> said\n> |'],
  ['... with a space after its mark where the line above had none', '>said|', ['Enter', S], {}, '>said\n> |'],
  ['Shift+Enter on an empty quoted line ends the quote', '> said\n> |', ['Enter', S], {}, '> said\n|'],
  ['Enter in a quote writes the next quoted line when Enter is set to start a new line', '> said|', ['Enter', {}], NL, '> said\n> |'],
  ['in plain text the key is the browser\'s', 'plain|', ['Enter', S], {}, null],
  ['Tab moves a numbered item in under the one above: three spaces, numbered from 1, and the list below counts on', '1. one\n2. two|\n3. three', ['Tab', {}], {}, '1. one\n   1. two|\n2. three'],
  ['Tab on a list\'s first item writes nothing and is not the browser\'s: the cursor stays in the box', '1. one|', ['Tab', {}], {}, '1. one|'],
  ['Tab under a bullet is two spaces', '- one\n- two|', ['Tab', {}], {}, '- one\n  - two|'],
  ['Tab joins a sibling that is a level in already', '1. one\n   1. two\n2. three|', ['Tab', {}], {}, '1. one\n   1. two\n   2. three|'],
  ['Tab to a third level under numbers', '1. one\n   1. two\n   2. three|', ['Tab', {}], {}, '1. one\n   1. two\n     1. three|'],
  ['Tab past the item above writes nothing', '1. one\n   1. two|', ['Tab', {}], {}, '1. one\n   1. two|'],
  ['Tab on a bullet under a number', '1. one\n- two|', ['Tab', {}], {}, '1. one\n   - two|'],
  ['Shift+Tab moves an item out, and it takes the next number there', '1. one\n   1. two|\n2. three', ['Tab', S], {}, '1. one\n2. two|\n3. three'],
  ['Shift+Tab from a third level', '1. one\n   1. two\n     1. three|', ['Tab', S], {}, '1. one\n   1. two\n   2. three|'],
  ['Shift+Tab at the first level is the browser\'s', '1. one|', ['Tab', S], {}, null],
  ['Tab off a list is the browser\'s', 'plain|', ['Tab', {}], {}, null],
  ['Tab in the Claude Code box puts an item under its parent\'s words', '- one\n- two|', ['Tab', {}], MD, '- one\n  - two|'],
  ['... a numbered one too', '1. one\n2. two|', ['Tab', {}], MD, '1. one\n   1. two|'],
  ['Backspace at the start of an item\'s words takes its mark, and what is below counts from 1', '1. one\n2. |two\n3. three', ['Backspace', {}], {}, '1. one\n|two\n1. three'],
  ['Backspace there on a nested item takes a level first', '1. one\n   1. |two', ['Backspace', {}], {}, '1. one\n2. |two'],
  ['Backspace elsewhere in an item is the browser\'s', '1. one\n2. t|wo', ['Backspace', {}], {}, null],
  ['Cmd+B puts a star at each end of the selection', 'say [hello] now', ['b', CMD], {}, 'say *[hello]* now'],
  ['Cmd+B again takes them off', 'say *[hello]* now', ['b', CMD], {}, 'say [hello] now'],
  ['Cmd+B with nothing selected writes the pair round the caret', 'say |', ['b', CMD], {}, 'say *|*'],
  ['Cmd+B in the Claude Code box writes two stars', 'say [hello] now', ['b', CMD], MD, 'say **[hello]** now'],
  ['Cmd+I writes underscores', 'say [hello] now', ['i', CMD], {}, 'say _[hello]_ now'],
  ['Cmd+I in the Claude Code box writes one star', 'say [hello] now', ['i', CMD], MD, 'say *[hello]* now'],
  ['Cmd+Shift+X writes tildes', 'say [hello] now', ['x', { ...CMD, ...S }], {}, 'say ~[hello]~ now'],
  ['Cmd+Shift+X in the Claude Code box writes two', 'say [hello] now', ['x', { ...CMD, ...S }], MD, 'say ~~[hello]~~ now'],
  ['Cmd+Shift+C writes backticks', 'say [hello] now', ['c', { ...CMD, ...S }], {}, 'say `[hello]` now'],
  ['Cmd+B over two lines is the browser\'s', '[one\ntwo]', ['b', CMD], {}, null],
  ['Cmd+Shift+7 numbers the selected lines', '[one\ntwo]', ['7', { ...CMD, ...S }], {}, '[1. one\n2. two]'],
  ['Cmd+Shift+7 again takes the numbers off', '[1. one\n2. two]', ['7', { ...CMD, ...S }], {}, '[one\ntwo]'],
  ['Cmd+Shift+8 makes the caret\'s line a bullet', 'on|e', ['8', { ...CMD, ...S }], {}, '- on|e'],
  ['Cmd+Shift+9 makes it a quote', 'on|e', ['9', { ...CMD, ...S }], {}, '> on|e'],
  ['Cmd+Shift+8 on numbered lines makes them bullets', '[1. one\n2. two]', ['8', { ...CMD, ...S }], {}, '[- one\n- two]'],
  ['a backtick typed over a selection goes round it', 'run [make test] now', ['`', {}], {}, 'run `[make test]` now'],
  ['a star typed over a selection goes round it', 'run [make test] now', ['*', {}], {}, 'run *[make test]* now'],
  ['a star typed with nothing selected is the browser\'s', 'run |', ['*', {}], {}, null],
  ['a letter typed over a selection is the browser\'s', 'run [make test] now', ['x', {}], {}, null],
  ['Cmd+B in a code block is the browser\'s', '```\n[x]', ['b', CMD], {}, null],
  ['a star typed over a selection in a code block is the browser\'s', '```\n[x] y', ['*', {}], {}, null],
  // A number he typed stays as he typed it.
  ['the next item is the line above plus one, and no line above the caret changes', '2. yes\n5. no|', ['Enter', S], {}, '2. yes\n5. no\n6. |'],
  ['... in the Claude Code box too', '2. yes\n5. no|', ['Enter', S], MD, '2. yes\n5. no\n6. |'],
  ['... and with a bracket after the number', '1) yes\n5) no|', ['Enter', S], {}, '1) yes\n5) no\n6) |'],
  ['two items numbered 1 on purpose stay', '1. In 2024 we shipped\n1. In 2025 we shipped|', ['Enter', S], {}, '1. In 2024 we shipped\n1. In 2025 we shipped\n2. |'],
  ['a number under the caret that did not count on from its line stays', '5. five|\n9. nine', ['Enter', S], {}, '5. five\n6. |\n9. nine'],
  ['the numbers that counted on make room, and the one after them that did not stays', '1. a|\n2. b\n3. c\n7. d', ['Enter', S], {}, '1. a\n2. |\n3. b\n4. c\n7. d'],
  ['a number of more than three digits starts no list', '2026. was a good year|', ['Enter', S], {}, null],
  ['... so Backspace after it is the browser\'s', '2026. |was a good year\n2027. will be', ['Backspace', {}], {}, null],
  ['... and Cmd+Shift+8 leaves it in the line', '2026. was a good ye|ar', ['8', { ...CMD, ...S }], {}, '- 2026. was a good ye|ar'],
  ['a plus is a bullet', '+ one|', ['Enter', S], {}, '+ one\n+ |'],
  ['a dot is a bullet', '• one|', ['Enter', S], {}, '• one\n• |'],
  ['where a list ends in the middle, a number below that did not count on stays', '1. a\n2. |\n7. keep seven', ['Enter', S], {}, '1. a\n|\n7. keep seven'],
  ['Backspace on an item leaves the number above it', '3. a\n4. |b\n5. c', ['Backspace', {}], {}, '3. a\n|b\n1. c'],
  ['Tab leaves the numbers above it', '1. keep\n7. seven\n9. nine|', ['Tab', {}], {}, '1. keep\n7. seven\n   1. nine|'],
  ['... in the Claude Code box too', '1. keep\n7. seven\n9. nine|', ['Tab', {}], MD, '1. keep\n7. seven\n   1. nine|'],
  ['Shift+Tab: the items that counted on from the one above make room, and those that counted on from the item start from 1', '1. a\n   1. b\n   2. c|\n   3. d\n2. e', ['Tab', S], {}, '1. a\n   1. b\n2. c|\n   1. d\n3. e'],
  ['numbers inside a code block above a list stay', '```\n9. in code\n3. in code\n```\n1. a|', ['Enter', S], {}, '```\n9. in code\n3. in code\n```\n1. a\n2. |'],
  ['numbers inside a code block under a list stay', '1. a|\n```\n7. in code\n8. in code\n```', ['Enter', S], {}, '1. a\n2. |\n```\n7. in code\n8. in code\n```'],
  ['numbers inside a block opened at the end of an item stay', '1. a|\n2. b ```\n5. code line\n6. code line\n```', ['Enter', S], {}, '1. a\n2. |\n3. b ```\n5. code line\n6. code line\n```'],
  ['Tab under a block closed at the end of a numbered line of code reads the list alone', '```\n3. x\n8. y```\n1. a\n2. b|', ['Tab', {}], {}, '```\n3. x\n8. y```\n1. a\n   1. b|'],
  ['Backspace on an item over such a block leaves the block\'s numbers', '1. |a\n2. b ```\n5. code\n6. code\n```', ['Backspace', {}], {}, '|a\n1. b ```\n5. code\n6. code\n```'],
  ['on the line of code that closes a block no item is written', '```\n3. x\n8. y``` tail|', ['Enter', S], {}, null],
  ['... and Tab there is the browser\'s', '```\n3. x\n8. y``` tail|', ['Tab', {}], {}, null],
  // A typed mark only ever adds.
  ['an underscore typed over a selection between two underscores adds two: it takes none off', 'my_[var]_name', ['_', {}], {}, 'my__[var]__name'],
  ['a star typed over a selection between two stars adds two', '2 *[b]* 3', ['*', {}], {}, '2 **[b]** 3'],
  ['Cmd+I there takes the two off: taking a mark off is a style key\'s', 'my_[var]_name', ['i', CMD], {}, 'my[var]name'],
  // The caret after a key that takes a line's mark.
  ['Cmd+Shift+7 off with the caret before the number leaves it at the line\'s start', '|1. one', ['7', { ...CMD, ...S }], {}, '|one'],
  ['... on a second line it stays on that line', 'abc\n|1. x', ['7', { ...CMD, ...S }], {}, 'abc\n|x'],
  ['Cmd+Shift+9 off with the caret inside the mark', 'abc\n>| x', ['9', { ...CMD, ...S }], {}, 'abc\n|x'],
  ['Cmd+Shift+8 on a numbered line with the caret inside its number', 'abc\n1|0. x', ['8', { ...CMD, ...S }], {}, 'abc\n- |x'],
];

// codeOf is the key's place on the keyboard, as the keydown says it.
const codeOf = (k) => (/^\d$/.test(k) ? `Digit${k}` : /^[a-z]$/.test(k) ? `Key${k.toUpperCase()}` : '');
{
  const files = ['richview.js', 'typinghelp.js'];
  const missing = files.filter((f) => !fs.existsSync(path.join(assets, f)));
  let help = null;
  let view = null;
  if (!missing.length) {
    // What the two scripts touch as they load, and no more: the helpers
    // asked for here read nothing of the page.
    const ctx = vm.createContext({
      slk: { boxes: [], modes: [], posted() {} },
      document: { addEventListener() {}, documentElement: { dataset: {} } },
      navigator: { platform: 'MacIntel' },
      // The standard emoji, as slk answers GET emoji-names.
      fetch: (url) => Promise.resolve(url === 'emoji-names' ? { ok: true, json: () => Promise.resolve(JSON.parse(fs.readFileSync(fixture('emoji', 'names.json'), 'utf8'))) } : { ok: false }),
    });
    for (const f of files) vm.runInContext(fs.readFileSync(path.join(assets, f), 'utf8'), ctx, { filename: f });
    help = ctx.slk.typingHelp;
    view = ctx.slk.richView;
    await sleep(20); // the emoji table has arrived
  }
  check('the page has the typing helpers (richview.js, typinghelp.js: slk.typingHelp)', !!help, { missing });
  if (help) {
    const wrong = [];
    for (const [name, src, [k, mods], o, want] of keyRows) {
      const [v, a, b] = marked(src);
      const e = { key: k, code: codeOf(k), shiftKey: !!mods.shift, metaKey: !!mods.meta, ctrlKey: false, altKey: false };
      const r = help.keyEdit(v, a, b, e, { marks: o.marks || 'slack', newline: !!o.newline, style: !!mods.meta });
      const got = r ? mark(r.text, r.sel) : null;
      if (got !== want) wrong.push({ name, from: src, got, want });
    }
    check(`each key leaves the string its row says (${keyRows.length} rows: lists, quotes, code blocks, the style keys, in the Slack boxes and the Claude Code box)`, !wrong.length, wrong);
    const link = 'https://tidewater.example/log';
    const pastes = [
      ['a link pasted over a selection takes it as its words', ['see the log here', 8, 11, link], 'see the [log](https://tidewater.example/log)| here'],
      ['inside code a paste is as it is', ['see `the log` here', 9, 12, link], null],
      ['with nothing selected a paste is as it is', ['see the log here', 8, 8, link], null],
      ['words that are no link are pasted as they are', ['see the log here', 8, 11, 'not a link'], null],
      ['a link with a bracket in it is pasted as it is: the bracket would end the link early', ['see log', 4, 7, 'https://x.example/a)b'], null],
      ['a link over words with a square bracket in them is pasted as it is', ['see [the] (log) here', 4, 15, link], null],
    ].map(([name, args, want]) => {
      const r = help.pasteEdit(...args);
      return { name, got: r ? mark(r.text, r.sel) : null, want };
    }).filter((r) => r.got !== r.want);
    check('a link pasted over a selection becomes a link with the selection as its words, and any other paste is left as it is', !pastes.length, pastes);
    // The colon that closes an emoji's name: each row is the text typed,
    // the caret after the colon, and the text the box then holds (the
    // same text where the name stays).
    const colons = [
      ['a standard emoji\'s name becomes the emoji', 'hi :tada:|', 'hi 🎉|'],
      ['after closed inline code too', 'a `b` :tada:|', 'a `b` 🎉|'],
      ['after a backtick that is not closed the name stays: he may be writing code', 'react with `:+1:|', 'react with `:+1:|'],
      ['inside inline code it stays', 'react with `:+1:|`', 'react with `:+1:|`'],
      ['in a code block it stays', '```\n:tada:|', '```\n:tada:|'],
      ['in an address it stays', 'see http://h/:key:|', 'see http://h/:key:|'],
      ['... wherever in the address', 'see http://h/:key:|/z', 'see http://h/:key:|/z'],
      ['after a letter it stays', 'foo:tada:|', 'foo:tada:|'],
      ['a name that is no standard emoji stays', 'ship :shipit:|', 'ship :shipit:|'],
      // A name whose colons touch another colon is left to the send.
      ['a name between double colons stays: std::thread::spawn', 'use std::thread:|', 'use std::thread:|'],
      ['... and with the second pair typed', 'use std::thread::|spawn', 'use std::thread::|spawn'],
      ['... a::b::c', 'a::b:|', 'a::b:|'],
      ['a name after a colon stays: ::warning::disk', '::warning:|', '::warning:|'],
      ['a name closed against a colon stays', 'at :tada:|:30', 'at :tada:|:30'],
      ['an emoji typed right after an emoji is still written', '🎉:tada:|', '🎉🎉|'],
    ].map(([name, src, want]) => {
      const [v, p] = marked(src);
      const e = typeof view.emojiBefore === 'function' ? view.emojiBefore(v, p) : 'richview.js has no emojiBefore';
      const got = e && typeof e === 'object' ? mark(v.slice(0, e.from) + e.glyph + v.slice(p), [e.from + e.glyph.length]) : e || src;
      return { name, got, want };
    }).filter((r) => r.got !== r.want);
    check('the colon that closes a standard emoji\'s name writes the emoji, but not in code, after a backtick that is not closed, in an address, after a letter or where a colon of the name touches another colon', !colons.length, colons);
  }
}

// ---------- the stubs ----------

// What slk's lists hold for the workspace: the names a send turns into a
// mention, its channels, its own emoji.
const people = [['Owen Pike', 'owen', ''], ['Olga Varga', 'olga.v', ''], ['ops-team', 'Group', '@'], ['here', 'Everyone in the channel who is active', '@']];
const channels = [['field-ops', '#'], ['kiosk-app', '#']];
const ownEmoji = ['shipit'];
const endsName = (c) => c === undefined || ' \n\t,.!?:;)>'.includes(c);
// names answers which of all a word may start, as slk does (compose,
// SendNames).
const names = (all, word) => all.filter((n) => n === word || n.startsWith(`${word} `) || (word.startsWith(n) && endsName(word[n.length])));
function rank(list, word) {
  const starts = (n) => n.toLowerCase().startsWith(word.toLowerCase());
  if (list === 'mention') return people.filter(([n]) => starts(n)).map(([n, d, g]) => ({ name: n, detail: d, glyph: g, insert: `@${n} ` }));
  if (list === 'channel') return channels.filter(([n]) => starts(n)).map(([n, g]) => ({ name: n, detail: '', glyph: g, insert: `#${n} ` }));
  if (list === 'mention-names') return names(people.map(([n]) => n), word).map((n) => ({ name: n }));
  if (list === 'channel-names') return names(channels.map(([n]) => n), word).map((n) => ({ name: n }));
  if (list === 'emoji-names') return ownEmoji.filter((n) => n === word).map((n) => ({ name: n }));
  return [];
}

// draftSide is slk's side of a box's text (threadpage_draft_fork.go, as
// composer.mjs plays it): a slot per thread or conversation, and where
// each page's writes into it stand.
function draftSide() {
  const d = { slots: {}, acks: {} };
  d.take = (b) => {
    const key = `${b.channel}/${b.thread}`;
    const a = ((d.acks[key] ||= {})[b.page] ||= { taken: 0, applied: 0 });
    if (b.seq <= a.taken) return;
    a.taken = b.seq;
    if (b.after && b.after !== a.applied) return;
    const now = d.slots[key] ?? '';
    d.slots[key] = now === b.base || now === b.text ? b.text : `${now}\n${b.text}`;
    a.applied = b.seq;
  };
  d.attrs = (key) => `data-draft="${esc(d.slots[key] ?? '')}" data-hold="" data-acks="${esc(Object.entries(d.acks[key] || {}).map(([p, a]) => `${p}:${a.taken}:${a.applied}`).join(' '))}" data-blocked=""`;
  return d;
}

// The thread and the channel side by side: the reply box, the channel's
// box, and a message of his own to edit.
const th = { outcomes: [], edit: ['', '', ''], draft: draftSide(), handed: '', gen: 0 };
const msgHTML = (prefix, self) => ([ts, uid, who, t, body]) => `<article class="msg${uid === self ? ' own' : ''}" id="${prefix}${esc(ts)}"><time class="time" title="Today at ${t} AM">${t}<span class="ampm">AM</span></time><div class="main"><div class="who"><span class="name">${esc(who)}</span></div><div class="body">${body}</div></div></article>`;
const thMsgs = [
  ['1.0', 'U1', 'Nadia Brook', '9:41', "<p>The receipts screen still shows last week's totals. Can someone look?</p>"],
  ['3.0', 'U2', 'Rafa Linde', '10:12', '<p>I turned the flag on for the test group.</p>'],
];
const chMsgs = [['10.0', 'U1', 'Ines Okafor', '9:41', '<p>Kiosks at Dockside lose queued rentals when they are offline for more than ten minutes.</p>']];
const thParts = {
  head: () => '<div class="head-in" data-title="Thread in #field-ops"><span class="where">#field-ops</span><span class="chan">Thread from Nadia Brook</span><span class="count">1 reply</span></div>',
  thread: () => '<div class="msgs" data-team="T1" data-thread="C1/1.0"><div class="day" id="d-1.0">Today</div>' + thMsgs.map(msgHTML('m-', 'U2')).join('') + '</div>',
  box: () => `<div data-team="T1" data-thread="C1/1.0" ${th.draft.attrs('C1/1.0')} data-also="Also send to #field-ops"></div>`,
  'channel-head': () => '<div class="head-in" data-title="#field-ops"><span class="chan"><span class="hash">#</span>field-ops</span></div>',
  channel: () => '<div class="msgs" data-team="T1" data-thread="C1/"><div class="day" id="cd-10.0">Today</div>' + chMsgs.map(msgHTML('c-', 'U2')).join('') + '</div>',
  'channel-box': () => `<div data-team="T1" data-thread="C1/" ${th.draft.attrs('C1/')} data-placeholder="Message #field-ops"></div>`,
  edit: () => `<div data-id="${esc(th.edit[0])}" data-message="${esc(th.edit[1])}">${esc(th.edit[2])}</div>`,
  complete: () => (th.handed ? `<i data-box="${th.handed}" data-gen="${th.gen}"></i>` : ''),
  outcomes: () => '<div>' + th.outcomes.map(([id, st]) => `<i data-id="${esc(id)}" data-state="${st}"></i>`).join('') + '</div>',
};
const asked = []; // every search of a list: [list, word]
const threadSlk = await stub({
  answersMovers: true, // each begin-edit and save, with the edit part it changes
  part: (n) => thParts[n]?.(),
  parts: Object.keys(thParts),
  action(b, res) {
    if (b.type === 'draft') {
      setTimeout(() => {
        th.draft.take(b);
        res.statusCode = 202;
        res.end();
        threadSlk.push(b.thread ? 'box' : 'channel-box');
      }, 0);
      return;
    }
    res.statusCode = 202;
    res.end();
    if (b.type === 'complete-list') {
      th.handed = b.thread ? 'thread' : 'channel';
      th.gen++;
      threadSlk.push('complete');
    }
  },
  other(name, req, res) {
    if (!name.startsWith('complete?')) return false;
    const u = new URL(name, 'http://x/');
    if (!th.handed) {
      res.statusCode = 404;
      res.end();
      return true;
    }
    asked.push([u.searchParams.get('list'), u.searchParams.get('q')]);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(rank(u.searchParams.get('list'), u.searchParams.get('q'))));
    return true;
  },
});

// The Claude Code panel beside a pinned thread: the parts are
// fixture/session (internal/ui's TestSessionPageFixtures), as
// session-composer.mjs serves them.
const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
const seParts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  ...Object.fromEntries(['pinned', 'thread-state', 'session'].map((n) => [n, () => read('session', 'following', `${n}.html`)])),
  outcomes: () => '<div></div>',
};
const sessionSlk = await stub({
  part: (n) => seParts[n]?.(),
  parts: Object.keys(seParts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

// ---------- headless Chrome ----------
deadlineIn(900_000);
const page = await browser({ width: 1440, height: 900 });
const { js } = page;
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; ; await sleep(40)) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) return null;
  }
};
const settle = () => sleep(120);
// calm waits for slk's last change to land and ends a hold it raised.
async function calm() {
  await sleep(250);
  if (await js('typeof slk !== "undefined" && slk.holding()')) await page.endHold();
}
const shown = (sel) => js(`!!document.querySelector(${q(sel)})?.getClientRects().length`);
const posted = (slk, from, type) => until(() => slk.posts.slice(from).find((p) => p.type === type));

// ---------- the boxes: how each comes up, and what slk does with a send ----------
// A scene:
//   slk       its stub
//   sends     the action its Enter posts
//   open()    loads the page and puts the cursor in the box
//   back()    puts the cursor in the box again, on the page as it is,
//             where a send closed the box; absent, the box stays
//   sent(p)   plays what slk answers the send p with
let opened = '';
async function beginEdit() {
  const from = threadSlk.posts.length;
  await page.click('#m-3\\.0 .body p', { scroll: true });
  await page.mouse(5, 5, false);
  await settle();
  await page.key('E');
  const p = await posted(threadSlk, from, 'begin-edit');
  if (!p) throw new Error('E posted no begin-edit');
  th.edit = [p.id, '3.0', 'I turned the flag on for the test group.'];
  th.outcomes.push([p.id, 'done']);
  threadSlk.push('outcomes', 'edit');
  if (!(await until(() => js(`document.activeElement === document.querySelector('.editor textarea')`)))) throw new Error('the edit box did not open with the cursor');
}
// taken plays slk taking a send of a box whose text is slk's box's: its
// own box is empty, and the message is on its way.
const taken = (key, part) => (p) => {
  th.draft.slots[key] = '';
  th.outcomes.push([p.id, 'pending']);
  threadSlk.push(part, 'outcomes');
};
const openWide = async (field) => {
  if (opened !== 'wide') {
    await page.open(threadSlk.url);
    await until(() => js(`typeof slk !== 'undefined' && !!slk.chosen?.() && !!document.querySelector('#box')?.getClientRects().length`).catch(() => false), 6000);
    await calm();
    opened = 'wide';
  }
  if (field) await page.click(field);
};
const scenes = {
  reply: { slk: threadSlk, sends: 'reply', open: () => openWide('#box'), sent: taken('C1/1.0', 'box') },
  channel: { slk: threadSlk, sends: 'send', open: () => openWide('#col-chan .box textarea'), sent: taken('C1/', 'channel-box') },
  edit: {
    slk: threadSlk,
    sends: 'edit',
    async open() {
      await openWide('');
      await beginEdit();
    },
    back: beginEdit,
    sent(p) {
      th.outcomes.push([p.id, 'done']);
      threadSlk.push('outcomes');
    },
  },
  session: {
    slk: sessionSlk,
    sends: 'send-to-session',
    async open() {
      opened = 'session';
      await page.open(sessionSlk.url);
      await calm();
      await page.asReader("slk.pinned.view('thread')");
      sessionSlk.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
      await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${q(OPEN)} && !!document.querySelector('#session .sp-opts')`));
      await sleep(250);
      await page.asReader('(slk.session.leave(), slk.pinnedList.leave(), slk.list.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
      await page.key('l');
      await page.key('i');
      // Enter sends only once slk last changed the box's button a press's
      // wait ago (session.js).
      const at = await js(`(() => { const r = document.querySelector('#session .sp-send')?.getBoundingClientRect(); return r && r.width ? [r.left + r.width / 2, r.top + r.height / 2] : null; })()`);
      if (at) await page.untilClickActs(at);
    },
    sent() {},
  },
};
const unstaged = messageBoxes.filter((b) => !scenes[b.name]).map((b) => b.name);
check('every message box of the table (boxes/table.mjs) has a scene here that brings it up', !unstaged.length, unstaged);

// ---------- what a row reads and does ----------
const state = (box) => js(`(() => {
  const f = document.querySelector(${q(box.field)});
  if (!f || !f.getClientRects().length) return null;
  // The key that sends is a cap on the button, or, on a button that is a
  // shape alone (the Claude Code panel's), the key its title names.
  const send = document.querySelector(${q(box.send.sel)}), cap = send?.querySelector('kbd');
  return {
    text: f.value, sel: [f.selectionStart, f.selectionEnd], cursor: document.activeElement === f,
    hints: [...document.querySelectorAll('#hints > *')].map((e) => e.textContent.trim().replace(/\\s+/g, ' ')),
    cap: cap && !cap.hidden ? cap.textContent : send?.title.match(/\\(([^()]+)\\)$/)?.[1] ?? '',
    chips: [...(f.parentElement.querySelector('.rv-layer')?.querySelectorAll('.rv-chip') || [])].map((c) => c.textContent),
    list: !document.querySelector('.complete')?.hidden,
  };
})()`);
// at is the box's text with its selection in it, as the rows write one.
const at = (s) => (s ? mark(s.text, s.sel) : 'the box does not show');
const select = (box, a, b = a) => js(`(document.querySelector(${q(box.field)}).setSelectionRange(${a}, ${b}), 0)`);
// The key that goes with a letter for a style: ⌘ on a Mac, Ctrl elsewhere.
const mac = await js('/Mac|iPhone|iPad/.test(navigator.platform)').catch(() => true);
const styled = (k, o = {}) => page.key(k, { ...o, ...(mac ? { meta: true } : { ctrl: true }) });
// undo is ⌘+Z, with the command the Mac's keyboard gives the key.
async function undo() {
  const e = { key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: mac ? 4 : 2 };
  await page.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...e, commands: ['undo'] });
  await page.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...e });
  await page.ended();
}
// paste hands the box a paste of text as a browser does, built in the
// page: nothing of the Mac's clipboard is read or written. It answers
// whether the page took the paste for its own.
const paste = (box, text) => page.asReader(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', ${q(text)}); const e = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector(${q(box.field)}).dispatchEvent(e); return e.defaultPrevented; })()`);
// typed types s a character at a time, as a person does.
async function typed(s) {
  for (const ch of s) await page.type(ch);
}
// lines types lines with the key that starts a new line between them.
async function lines(...all) {
  for (const [i, l] of all.entries()) {
    if (i) await page.key('Enter', { shift: true });
    if (l) await page.type(l);
  }
}

// fresh brings box up empty with the cursor in it: on the page as the
// row before left it, or, where the box there does not empty (a send of
// the row before still waits for slk), on the page loaded again with
// slk's boxes empty.
let staged = '';
async function fresh(box) {
  const sc = scenes[box.name];
  for (const again of [false, true]) {
    if (again) {
      staged = '';
      opened = '';
      Object.assign(th.draft, { slots: {}, acks: {} });
      th.outcomes.length = 0;
    }
    if (staged === box.name) {
      try {
        for (let i = 0; i < 3 && (await js('slk.layers.filter((l) => l.open()).length')); i++) await page.key('Escape');
        if (await js('slk.holding()')) await page.endHold();
        if (!(await shown(box.field)) && sc.back) await sc.back();
        if (!(await state(box))?.cursor) await page.click(box.field);
      } catch {
        staged = '';
      }
    }
    if (staged !== box.name) {
      if (await js('typeof slk !== "undefined" && slk.holding()').catch(() => false)) await page.endHold();
      await sc.open();
      await settle();
      staged = box.name;
    }
    let s = await state(box);
    if (!s?.cursor) {
      if (again) throw new Error(`the scene did not bring the box up with the cursor in it: ${q(s)}`);
      continue;
    }
    if (s.text) {
      await select(box, 0, s.text.length);
      await page.key('Backspace');
      await settle();
      s = await state(box);
    }
    if (!s.text) return;
    if (again) throw new Error(`the box did not empty: ${q(s.text)}`);
  }
}
// send presses the keys that send and answers the action slk got, or
// null; slk then takes it, and the row waits until the box is empty or
// gone.
async function send(box, press) {
  const sc = scenes[box.name];
  const from = sc.slk.posts.length;
  await press();
  const p = await posted(sc.slk, from, sc.sends);
  if (p) {
    await sc.sent(p);
    await until(async () => { const s = await state(box); return !s || s.text === ''; });
    await settle();
  }
  return p;
}
// notSent says no send of the box's was posted since from.
const notSent = (box, from) => !scenes[box.name].slk.posts.slice(from).some((p) => p.type === scenes[box.name].sends);
const mk = (box) => (box.marks === 'markdown' ? { b: '**', i: '*', s: '~~' } : { b: '*', i: '_', s: '~' });
// The key line's words for the key that sends, and for the key that
// starts a new line: every box writes that one the same way.
const sendWord = (box) => (box.name === 'edit' ? 'Save' : 'Send');
const lineKey = () => 'Shift+↵';

// ---------- the rows, each a function of a box ----------
// A row answers { ok, detail }, or { na: why }.
const rows = [
  {
    name: () => 'Shift+Enter after "1. one" writes "2. " and sends nothing; one undo takes it back; on the empty item the key line says End list, and the key ends the list',
    async run(box) {
      await fresh(box);
      const from = scenes[box.name].slk.posts.length;
      await lines('1. one', '');
      const next = await state(box);
      await undo();
      const undone = await state(box);
      await page.key('Enter', { shift: true });
      await page.type('two');
      const item = await state(box);
      await page.key('Enter', { shift: true });
      const empty = await state(box);
      await page.key('Enter', { shift: true });
      const ended = await state(box);
      return {
        ok: at(next) === '1. one\n2. |' && undone.text === '1. one' && at(item) === '1. one\n2. two|' && item.hints.includes(`${lineKey(box)} Next item`) && item.hints.includes(`↵ ${sendWord(box)}`)
          && at(empty) === '1. one\n2. two\n3. |' && empty.hints.includes(`${lineKey(box)} End list`) && at(ended) === '1. one\n2. two\n|' && ended.hints.includes(`${lineKey(box)} New line`) && ended.cursor && notSent(box, from),
        detail: { next: at(next), undone: at(undone), item: at(item), itemHints: item.hints, empty: at(empty), emptyHints: empty.hints, ended: at(ended), endedHints: ended.hints },
      };
    },
  },
  {
    name: () => 'Enter in a list sends the list as typed: it writes no item',
    async run(box) {
      await fresh(box);
      await lines('1. one', 'two');
      const before = await state(box);
      const p = await send(box, () => page.key('Enter'));
      return { ok: before.text === '1. one\n2. two' && p?.text === '1. one\n2. two', detail: { before: at(before), sent: p?.text ?? 'nothing was sent' } };
    },
  },
  {
    name: () => 'Shift+Enter in a quote writes the next quoted line, and Enter there sends',
    async run(box) {
      await fresh(box);
      await lines('> said', 'more');
      const quoted = await state(box);
      const p = await send(box, () => page.key('Enter'));
      return { ok: at(quoted) === '> said\n> more|' && quoted.hints.includes(`${lineKey(box)} Quoted line`) && p?.text === '> said\n> more', detail: { quoted: at(quoted), hints: quoted.hints, sent: p?.text ?? 'nothing was sent' } };
    },
  },
  {
    name: (box) => `in an open code block Enter is a new line of the block and sends nothing, no list is written there, the key line and the ${sendWord(box)} control say ⌘+↵, and ⌘+↵ sends`,
    async run(box) {
      await fresh(box);
      const plain = await state(box);
      const from = scenes[box.name].slk.posts.length;
      await page.type('```');
      await page.key('Enter');
      await page.type('1. x');
      await page.key('Enter');
      await settle();
      const block = await state(box);
      const held = notSent(box, from);
      const p = await send(box, () => page.key('Enter', { meta: true }));
      const after = await state(box);
      return {
        ok: plain.cap === '↵' && at(block) === '```\n1. x\n|' && held && block.cap === '⌘+↵' && block.hints.includes(`⌘+↵ ${sendWord(box)}`) && block.hints.includes('↵ New line') && p?.text.trimEnd() === '```\n1. x' && (!after || after.cap === '↵'),
        detail: { plainCap: plain.cap, block: at(block), cap: block.cap, hints: block.hints, sentBeforeCmd: !held, sent: p?.text ?? 'nothing was sent', capAfter: after?.cap },
      };
    },
  },
  {
    name: (box) => `⌘+B puts ${q(mk(box).b)} at each end of the selected word and takes it off again, a star typed over a selection goes round it, and ⌘+Shift+8 makes the line a bullet`,
    async run(box) {
      await fresh(box);
      const m = mk(box);
      await page.type('fix now');
      await select(box, 0, 3);
      await styled('b');
      const bold = await state(box);
      await styled('b');
      const off = await state(box);
      await page.key('*');
      const star = await state(box);
      await styled('8', { shift: true });
      const bullet = await state(box);
      return {
        ok: at(bold) === `${m.b}[fix]${m.b} now` && at(off) === '[fix] now' && at(star) === '*[fix]* now' && bullet.text === '- *fix* now' && bullet.cursor,
        detail: { bold: at(bold), off: at(off), star: at(star), bullet: at(bullet) },
      };
    },
  },
  {
    name: () => 'Tab moves a list item in under the one above and Shift+Tab out again, the cursor staying in the box, and Backspace at the start of an empty item takes its mark',
    async run(box) {
      await fresh(box);
      await lines('1. one', 'two');
      await page.key('Tab');
      const inward = await state(box);
      await page.key('Tab', { shift: true });
      const outward = await state(box);
      await page.key('Enter', { shift: true });
      await page.key('Backspace');
      const bare = await state(box);
      return {
        ok: at(inward) === '1. one\n   1. two|' && inward.cursor && at(outward) === '1. one\n2. two|' && outward.cursor && at(bare) === '1. one\n2. two\n|',
        detail: { inward: at(inward), outward: at(outward), bare: at(bare), cursor: [inward.cursor, outward.cursor] },
      };
    },
  },
  {
    name: () => 'with Enter set to start a new line, Enter in a list writes the next item and sends nothing, and ⌘+↵ sends',
    async run(box) {
      await fresh(box);
      const from = scenes[box.name].slk.posts.length;
      await js("(document.documentElement.dataset.composeEnter = 'newline', 0)");
      try {
        await page.type('1. one');
        await page.key('Enter');
        await page.type('two');
        const item = await state(box);
        const held = notSent(box, from);
        const p = await send(box, () => page.key('Enter', { meta: true }));
        return { ok: at(item) === '1. one\n2. two|' && held && p?.text === '1. one\n2. two', detail: { item: at(item), sentByEnter: !held, sent: p?.text ?? 'nothing was sent' } };
      } finally {
        await js('(delete document.documentElement.dataset.composeEnter, 0)');
      }
    },
  },
  {
    name: (box) => (box.marks === 'slack'
      ? 'the colon that closes an emoji\'s name writes the emoji, and one undo gives the name back; in a code block the name stays; a paste\'s names arrive as emoji'
      : 'an emoji\'s name stays as typed and as pasted: Claude Code reads the words'),
    async run(box) {
      await fresh(box);
      await typed(':tada:');
      await settle();
      const colon = await state(box);
      await undo();
      const undone = await state(box);
      await fresh(box);
      await page.type('```');
      await page.key('Enter');
      await typed(':tada:');
      const code = await state(box);
      await fresh(box);
      const took = await paste(box, 'ship it :tada: now');
      await settle();
      const pasted = await state(box);
      if (box.marks !== 'slack') return { ok: colon.text === ':tada:' && code.text === '```\n:tada:' && !took && pasted.text === '', detail: { colon: at(colon), code: at(code), took, pasted: at(pasted) } };
      return {
        ok: at(colon) === '🎉|' && !colon.list && undone.text === ':tada:' && code.text === '```\n:tada:' && took && at(pasted) === 'ship it 🎉 now|',
        detail: { colon: at(colon), listOpen: colon.list, undone: at(undone), code: at(code), took, pasted: at(pasted) },
      };
    },
  },
  {
    name: (box) => (box.marks === 'slack'
      ? 'an emoji\'s name stays a name after a backtick that is not closed and in an address, typed and pasted, and a paste with Windows line ends leaves the caret at its end'
      : 'a paste with Windows line ends is the browser\'s own, the caret at its end'),
    async run(box) {
      await fresh(box);
      await typed('react with `:+1:`');
      await settle();
      const code = await state(box);
      await fresh(box);
      await page.type('a `');
      await paste(box, ':tada: b');
      await settle();
      const open = await state(box);
      await fresh(box);
      await typed('see http://h/:key:');
      await settle();
      const address = await state(box);
      await fresh(box);
      const took = await paste(box, 'a :tada:\r\nb');
      await settle();
      const windows = await state(box);
      if (box.marks !== 'slack') return { ok: !took, detail: { took } };
      return {
        ok: code.text === 'react with `:+1:`' && ['a `', 'a `:tada: b'].includes(open.text) && address.text === 'see http://h/:key:' && took && at(windows) === 'a 🎉\nb|',
        detail: { code: at(code), afterAnOpenBacktick: at(open), address: at(address), took, windows: at(windows) },
      };
    },
  },
  {
    name: () => 'a name whose colons touch another colon stays a name: std::thread::spawn typed, ::warning::disk pasted, a name pasted against a colon, and a message that opens on such text',
    async run(box) {
      if (box.marks !== 'slack') return { na: 'the Claude Code box writes no emoji for a name' };
      await fresh(box);
      await typed('use std::thread::spawn');
      await settle();
      const scoped = await state(box);
      await fresh(box);
      const took = await paste(box, '::warning::disk and a::b::c');
      await settle();
      const pasted = await state(box);
      await fresh(box);
      await page.type(':30');
      await select(box, 0);
      await paste(box, 'at :tada:');
      await settle();
      const against = await state(box);
      // What edit.js asks of a message's text as its box opens.
      const opened = await js(`slk.richView.arrives(document.querySelector(${q(box.field)}), 'use std::thread::spawn :tada:')`);
      return {
        ok: scoped.text === 'use std::thread::spawn' && !took && pasted.text === '' && against.text === ':30' && opened === 'use std::thread::spawn 🎉',
        detail: { typed: at(scoped), tookThePaste: took, pasted: at(pasted), againstAColon: at(against), opened },
      };
    },
  },
  {
    name: () => 'Shift+Enter leaves the numbers he typed: under "2. yes" and "5. no" it writes "6. ", and in the middle of 1, 2, 3 the numbers under it make room; one undo takes each back',
    async run(box) {
      await fresh(box);
      await page.type('2. yes\n5. no');
      await page.key('Enter', { shift: true });
      const typed = await state(box);
      await undo();
      const undone = await state(box);
      await fresh(box);
      await page.type('1. a\n2. b\n3. c');
      await select(box, 4);
      await page.key('Enter', { shift: true });
      const middle = await state(box);
      await undo();
      const back = await state(box);
      return {
        ok: at(typed) === '2. yes\n5. no\n6. |' && undone.text === '2. yes\n5. no' && at(middle) === '1. a\n2. |\n3. b\n4. c' && back.text === '1. a\n2. b\n3. c',
        detail: { typed: at(typed), undone: at(undone), middle: at(middle), back: at(back) },
      };
    },
  },
  {
    name: () => 'a mark typed over a selection only adds: "_" over "var" of "my_var_name" leaves four underscores',
    async run(box) {
      await fresh(box);
      await page.type('my_var_name');
      await select(box, 3, 6);
      await page.key('_');
      const added = await state(box);
      return { ok: at(added) === 'my__[var]__name', detail: { added: at(added) } };
    },
  },
  {
    name: () => 'a link pasted over selected words becomes a link with those words',
    async run(box) {
      await fresh(box);
      await page.type('see the log here');
      await select(box, 8, 11);
      const took = await paste(box, 'https://tidewater.example/log');
      const linked = await state(box);
      return { ok: took && at(linked) === 'see the [log](https://tidewater.example/log)| here', detail: { took, linked: at(linked) } };
    },
  },
  {
    name: () => 'a name picked from the @ list is drawn as a chip once slk says a send makes it a mention; an arrow steps over the chip, and Backspace after it takes it whole; one undo takes a pick back to what was typed; Ctrl+Enter with the list open picks the row and sends nothing',
    async run(box) {
      if (box.marks !== 'slack') return { na: 'a box that writes Markdown completes no names: a name there is words' };
      await fresh(box);
      await typed('@ow');
      const open = await until(async () => (await state(box)).list);
      await page.key('Enter');
      const chip = await until(async () => { const s = await state(box); return s.chips.length ? s : null; });
      const picked = await state(box);
      await page.key('ArrowLeft');
      await page.key('ArrowLeft');
      await settle();
      const left = await state(box);
      await page.key('ArrowRight');
      await settle();
      const right = await state(box);
      await page.key('Backspace');
      const gone = await state(box);
      await fresh(box);
      await typed('@ol');
      await until(async () => (await state(box)).list);
      await page.key('Enter');
      const again = await state(box);
      await undo();
      const undone = await state(box);
      // Ctrl+Enter with the list open is the list's, as ⌘+Enter is: it
      // picks the row and sends nothing.
      await fresh(box);
      const from = scenes[box.name].slk.posts.length;
      await typed('@ol');
      await until(async () => (await state(box)).list);
      await page.key('Enter', { ctrl: true });
      await settle();
      const ctrl = await state(box);
      return {
        ok: ctrl?.text === '@Olga Varga ' && notSent(box, from) && !!open && again.text === '@Olga Varga ' && undone.text === '@ol' && at(picked) === '@Owen Pike |' && q(chip?.chips) === q(['@Owen Pike']) && asked.some(([l, w]) => l === 'mention-names' && w === 'Owen') && at(left) === '|@Owen Pike ' && at(right) === '@Owen Pike| ' && at(gone) === '| ',
        detail: { ctrlEnter: at(ctrl), ctrlEnterSent: !notSent(box, from), open: !!open, picked: at(picked), chips: chip?.chips, asked: asked.filter(([l]) => l.endsWith('-names')), left: at(left), right: at(right), gone: at(gone), again: at(again), undone: at(undone) },
      };
    },
  },
  {
    name: () => 'a chip that a row\'s end cuts in two is drawn as one chip in two pieces, on two rows: round at its outer ends, square at the cut, its wash ending there with the name',
    async run(box) {
      if (box.marks !== 'slack') return { na: 'a box that writes Markdown draws no chips' };
      await fresh(box);
      await page.type(' @Owen Pike and more');
      await until(async () => (await state(box)).chips.length === 1);
      // As many letters before the name as leave "@Owen" room on the
      // first row and "Pike" none: the row's end falls inside the chip.
      const pad = await js(`(() => {
        const f = document.querySelector(${q(box.field)});
        const cs = getComputedStyle(f);
        const ink = document.createElement('canvas').getContext('2d');
        ink.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' ');
        const room = f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        let n = 1;
        while (n < 400 && ink.measureText('x'.repeat(n) + ' @Owen Pike').width <= room) n++;
        return n;
      })()`);
      await select(box, 0);
      await page.type('x'.repeat(pad));
      const read = () => js(`[...document.querySelector(${q(box.field)}).parentElement.querySelectorAll('.rv-layer .rv-chip')].map((c) => { const cs = getComputedStyle(c); return { text: c.textContent, top: Math.round(c.getBoundingClientRect().top), left: cs.borderTopLeftRadius, right: cs.borderTopRightRadius, clip: cs.clipPath }; })`);
      let cut = await until(async () => { const c = await read(); return c.length === 2 ? c : null; }, 1500);
      // The measure may be a letter off: one more at a time.
      for (let more = 0; more < 4 && !cut; more++) {
        await page.type('x');
        cut = await until(async () => { const c = await read(); return c.length === 2 ? c : null; }, 600);
      }
      return {
        ok: !!cut && cut[0].text + cut[1].text === '@Owen Pike' && cut[1].top > cut[0].top
          && cut[0].left === '4px' && cut[0].right === '0px' && cut[1].left === '0px' && cut[1].right === '4px' && cut.every((c) => c.clip.startsWith('inset(')),
        detail: { lettersBefore: pad, pieces: cut || (await read()) },
      };
    },
  },
];

// ---------- the run: every row over every box ----------
await page.open(threadSlk.url);
const { look } = await lookOf(page);
for (const box of messageBoxes) {
  if (box.look && box.look !== look) {
    console.log(`INFO ${box.name}: the ${look} look does not draw ${box.what}: its rows run in the ${box.look} look`);
    continue;
  }
  for (const r of rows) {
    const name = `${box.name}: ${r.name(box)}`;
    let out;
    try {
      out = await r.run(box);
    } catch (e) {
      staged = '';
      check(name, false, `the row did not run: ${String(e?.message || e).slice(0, 400)}`);
      continue;
    }
    if (out.na) console.log(`INFO ${name}: not this box's (${out.na})`);
    else check(name, out.ok, out.detail);
  }
}
const errors = page.scriptErrors();
check('no script errors', errors.length === 0, errors);
done();

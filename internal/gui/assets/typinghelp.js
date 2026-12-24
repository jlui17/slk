// The typing helpers of the boxes a message is written in (the boxes
// richview.js draws): the box writes the routine characters of a list, a
// quote or a pair of marks.
//
//   Shift+Enter at the end of "1. one"   writes "2. "; of "- one", "- "
//   Shift+Enter on an empty item         ends the list (an indented item
//                                        goes out one level first)
//   Tab, Shift+Tab on a list item        moves it in under the item above,
//                                        or out
//   Backspace at the start of an item's words  takes its mark
//   Shift+Enter in a quote               writes "> "; on an empty quoted
//                                        line, ends the quote
//   Enter in an open code block          a new line: it never sends there,
//                                        and ⌘+Enter does
//   ` * _ ~ typed over a selection       the mark at both ends: a typed
//                                        mark only ever adds
//   ⌘+B ⌘+I ⌘+Shift+X ⌘+Shift+C          bold, italic, strike, code round
//                                        the selection; off again on the
//                                        same key (the Slack app's keys)
//   ⌘+Shift+7 ⌘+Shift+8 ⌘+Shift+9        the selected lines as a numbered
//                                        list, bullets, a quote
//   a link pasted over a selection       [the selected words](the link)
//   the colon that closes an emoji's name, a paste, a pick from the list
//                                        the emoji itself (Slack boxes)
//   a chip (richview.js)                 one unit: an arrow steps over it,
//                                        Backspace takes it whole
//
// "Shift+Enter" above is the key that starts a new line: plain Enter too
// when Enter is set to start one (enterStartsLine). With Enter set to
// send, plain Enter sends in a list and in a quote, as in plain text.
//
// Each helper is a function of the string and the selection that answers
// the new string and selection, or nothing to leave the key to the
// browser (keyEdit, pasteEdit). Four rules hold for all of them: one undo
// takes a helper back (it writes through slk.writeText, the browser's own
// insert); none acts inside a code block or inline code; none acts while
// an input method composes; a number he typed stays as he typed it. A
// helper writes one number, the item's own: the one above it at its level
// plus one. Under the caret's line it moves on only the numbers that
// counted on one by one from the line the key changed, which are the ones
// a helper wrote or would have; it changes no line above the caret and
// none inside a code block. The Slack boxes write Slack's marks and a level of two
// spaces (three under a numbered item, so the number sits under its
// parent's words: slk's converter reads a level as the spaces halved);
// the Claude Code box writes Markdown's marks and indents under the
// parent's words.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const where = (text, pos) => slk.richView.where(text, pos);

  // enterStartsLine says a plain Enter starts a new line in a message box
  // (the setting page.compose_enter, which slk writes on the root element).
  const enterStartsLine = () => document.documentElement.dataset.composeEnter === 'newline';

  // sends says the keydown e, in a message box, sends what the box holds:
  // Enter, unless Shift makes it a new line or Enter is set to start one;
  // ⌘+Enter and Ctrl+Enter always.
  const sends = (e) => e.key === 'Enter' && !e.shiftKey && (e.metaKey || e.ctrlKey || !enterStartsLine());

  // writeText makes area's text into text as typing would: the one
  // stretch that differs is replaced through the browser's own insert, so
  // it is one step of the browser's undo and raises an input event. sel is
  // where the selection ends up. area has the cursor: a helper acts on a
  // key typed in it.
  slk.writeText = (area, text, sel) => {
    if (document.activeElement !== area) return;
    const v = area.value;
    let from = 0;
    const max = Math.min(v.length, text.length);
    while (from < max && v[from] === text[from]) from++;
    let tail = 0;
    while (tail < max - from && v[v.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
    const put = text.slice(from, text.length - tail);
    slk.caret(area, from, v.length - tail);
    if (put) document.execCommand('insertText', false, put);
    else if (v.length - tail > from) document.execCommand('delete');
    if (sel) slk.caret(area, sel[0], sel[1] ?? sel[0]);
  };

  // ---------- Lists ----------

  // depth is how deep an item's indent puts it. slk's converter reads a
  // level as two spaces and drops an odd one, so two and three spaces are
  // the same level; Markdown reads the columns.
  const depth = { slack: (ws) => Math.floor(ws.replace(/\t/g, '    ').length / 2), markdown: (ws) => ws.replace(/\t/g, '    ').length };
  // NUM is a numbered item's mark: its number and what follows it.
  const NUM = /^(\d+)([.)])$/;
  // listLines is v's lines, each { s, m }: its text and the list item it
  // starts (richview's item). A line that starts inside a code block
  // starts none, so no helper counts through code or changes a line of it.
  function listLines(v) {
    let fenced = false;
    return v.split('\n').map((s) => {
      const m = fenced ? null : slk.richView.item(s);
      if ((s.split('```').length - 1) % 2) fenced = !fenced;
      return { s, m };
    });
  }
  // above is the nearest item over line n, in the same list, that passes
  // test; null when the list ends first.
  function above(L, n, test) {
    for (let i = n - 1; i >= 0; i--) {
      const m = L[i].m;
      if (!m) return null;
      if (test(m)) return m;
    }
    return null;
  }
  // inward is the indent of line n's item one level in: that of a sibling
  // already there, or else under its parent's words. In a Slack box that
  // is two spaces a level, and one more under a numbered parent.
  function inward(L, n, marks) {
    const d = depth[marks];
    const deep = d(L[n].m[1]);
    const prev = above(L, n, () => true);
    if (!prev || d(prev[1]) < deep) return null; // nothing to sit under
    if (marks === 'markdown') {
      const parent = above(L, n, (m) => d(m[1]) <= deep);
      return parent && parent[1] + ' '.repeat(parent[2].length + 1);
    }
    const over = above(L, n, (m) => d(m[1]) <= deep + 1);
    if (!over || d(over[1]) === deep + 1) return over && over[1];
    return ' '.repeat(2 * (deep + 1) + (/^\d/.test(over[2]) ? 1 : 0));
  }
  // outward is the indent one level out: the parent's own.
  function outward(L, n, marks) {
    const d = depth[marks];
    const ws = L[n].m[1];
    const parent = above(L, n, (m) => d(m[1]) < d(ws));
    return parent ? parent[1] : ws.slice(0, -Math.min(ws.length, 2));
  }
  // counted is the lines under line n that counted on from the number k,
  // one by one, deep levels in and with the same mark after the number
  // (sep): the numbers a helper may move on. Lines further in are passed
  // over; any other line ends them.
  function counted(L, n, deep, k, sep, d) {
    const out = [];
    for (let i = n + 1; i < L.length; i++) {
      const m = L[i].m;
      if (!m) break;
      if (d(m[1]) > deep) continue;
      const x = d(m[1]) === deep && NUM.exec(m[2]);
      if (!x || x[2] !== sep || +x[1] !== k + out.length + 1) break;
      out.push(i);
    }
    return out;
  }
  // number writes the numbers from first on into the lines at, in order.
  function number(L, at, first) {
    at.forEach((i, j) => {
      const m = L[i].m;
      L[i].s = m[1] + (first + j) + m[2].slice(-1) + L[i].s.slice(m[1].length + m[2].length);
    });
  }
  // relevel puts line n's item at the indent ws, or takes its mark with
  // ws null (the line leaves the list), and answers what the line then
  // starts with before its words. A numbered item takes the number after
  // the item above it at its new level, or 1 as the first one further in.
  // Of the lines under it, those that counted on from the item above it
  // there make room for it; those that counted on from it close up where
  // it went further in, and start from 1 where it went out or left: they
  // are then a list of their own.
  function relevel(L, n, ws, marks) {
    const d = depth[marks];
    const m = L[n].m;
    const rest = L[n].s.slice(m[0].length);
    const deep = d(m[1]);
    const x = NUM.exec(m[2]);
    let mark = m[2];
    if (x && (ws === null || d(ws) !== deep)) {
      const own = counted(L, n, deep, +x[1], x[2], d);
      if (ws !== null) {
        const over = above(L, n, (i) => d(i[1]) <= d(ws));
        const j = over && d(over[1]) === d(ws) && NUM.exec(over[2]);
        if (j && j[2] === x[2]) {
          mark = `${+j[1] + 1}${x[2]}`;
          number(L, counted(L, n, d(ws), +j[1], x[2], d), +j[1] + 2);
        } else if (d(ws) > deep) mark = `1${x[2]}`;
      }
      number(L, own, ws !== null && d(ws) > deep ? +x[1] : 1);
    }
    const start = ws === null ? '' : ws + mark + m[3];
    L[n].s = start + rest;
    return start;
  }
  const joined = (L) => L.map((l) => l.s).join('\n');

  // ---------- The keys ----------

  // The marks each style is written with.
  const MARK = { slack: { b: '*', i: '_', s: '~', c: '`' }, markdown: { b: '**', i: '*', s: '~~', c: '`' } };
  const TYPED = { '`': 1, '*': 1, _: 1, '~': 1 };
  // The key that goes with a letter for a style: ⌘ on a Mac, where Ctrl
  // and a letter moves the caret, and Ctrl elsewhere.
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const styleKey = (e) => (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

  // startsLine says the keydown e starts a new line where the caret is
  // (at, of richview's where): Shift+Enter; plain Enter when Enter is set
  // to start one, and in an open code block, where it never sends.
  function startsLine(e, at, newline) {
    if (e.key !== 'Enter' || e.altKey) return false;
    if (e.shiftKey) return true;
    if (e.metaKey || e.ctrlKey) return false;
    return newline || at.fence;
  }

  // keyEdit is what the keydown e does to the string v with the selection
  // [a, b): { text, sel }, or null to leave the key to the browser and
  // the box. o is { marks, newline (Enter is set to start a new line),
  // style (e carries the key that goes with a letter for a style) }.
  function keyEdit(v, a, b, e, o) {
    const at = where(v, a);
    const ret = (text, sel) => ({ text, sel });
    // In an open code block a plain Enter is a new line of the block: the
    // box, left to itself, would send.
    if (at.fence && !o.newline && e.key === 'Enter' && startsLine(e, at, o.newline) && !e.shiftKey) return ret(`${v.slice(0, a)}\n${v.slice(b)}`, [a + 1]);
    if (at.code) return null;
    // wrap puts the mark m at each end of the selection; with off, a
    // selection that already stands between two of them loses them.
    const wrap = (m, off) => {
      const inner = v.slice(a, b);
      if (off && v.slice(a - m.length, a) === m && v.slice(b, b + m.length) === m) return ret(v.slice(0, a - m.length) + inner + v.slice(b + m.length), [a - m.length, b - m.length]);
      return ret(v.slice(0, a) + m + inner + m + v.slice(b), [a + m.length, b + m.length]);
    };

    // ⌘+B ⌘+I ⌘+Shift+X ⌘+Shift+C: a pair of marks round the selection,
    // or off again.
    if (o.style && !e.altKey) {
      const style = { KeyB: e.shiftKey ? '' : 'b', KeyI: e.shiftKey ? '' : 'i', KeyX: e.shiftKey ? 's' : '', KeyC: e.shiftKey ? 'c' : '' }[e.code];
      if (style && !v.slice(a, b).includes('\n')) return wrap(MARK[o.marks][style], true);
      // ⌘+Shift+7 ⌘+Shift+8 ⌘+Shift+9: the selection's lines as a
      // numbered list, bullets, a quote; off again on the same key.
      const block = e.shiftKey ? { Digit7: 'num', Digit8: 'bul', Digit9: 'quo' }[e.code] : '';
      if (block) {
        const start = v.lastIndexOf('\n', a - 1) + 1;
        let end = v.indexOf('\n', b);
        if (end < 0) end = v.length;
        const lines = v.slice(start, end).split('\n');
        const is = (s) => (block === 'quo' ? /^> ?/.test(s) : block === 'num' ? /^\d{1,3}[.)] /.test(s) : /^[-*+•] /.test(s));
        const bare = (s) => s.replace(/^(> ?|\d{1,3}[.)] +|[-*+•] +)/, '');
        const all = lines.every(is);
        const out = lines.map((s, n) => (all ? bare(s) : (block === 'quo' ? '> ' : block === 'num' ? `${n + 1}. ` : '- ') + bare(s))).join('\n');
        const text = v.slice(0, start) + out + v.slice(end);
        if (a !== b) return ret(text, [start, start + out.length]);
        // The caret keeps its place in the line's words; from inside the
        // mark the key took, it goes to the start of the words.
        const words = bare(lines[0]).length;
        const was = lines[0].length - words;
        return ret(text, [start + (a - start < was ? out.length - words : a - start - was + out.length - words)]);
      }
      return null;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return null;

    // A mark typed over a selection goes round it. It never takes one
    // off: "my_var_name" with "var" selected and "_" typed keeps its two.
    if (a !== b && TYPED[e.key] && !v.slice(a, b).includes('\n')) return wrap(e.key, false);

    const { item, quote, start, end, line: ln } = at;
    const L = item && listLines(v);
    const n = v.slice(0, start).split('\n').length - 1; // the caret's line
    if (e.key === 'Enter' && a === b && startsLine(e, at, o.newline)) {
      if (item) {
        if (a < start + item[0].length) return null;
        if (ln.length === item[0].length) {
          // An empty item: one level out, or the list ends.
          const pre = relevel(L, n, item[1] ? outward(L, n, o.marks) : null, o.marks);
          return ret(joined(L), [start + pre.length]);
        }
        // The next item: the number above plus one, and the numbers that
        // counted on from it make room.
        const x = NUM.exec(item[2]);
        if (x) number(L, counted(L, n, depth[o.marks](item[1]), +x[1], x[2], depth[o.marks]), +x[1] + 2);
        const put = `${item[1]}${x ? `${+x[1] + 1}${x[2]}` : item[2]} `;
        L.splice(n, 1, { s: ln.slice(0, a - start) }, { s: put + ln.slice(a - start) });
        return ret(joined(L), [a + 1 + put.length]);
      }
      if (quote) {
        if (ln.length === quote[0].length) return ret(v.slice(0, start) + v.slice(end), [start]);
        const put = `\n${quote[0].endsWith(' ') ? quote[0] : `${quote[0]} `}`;
        return ret(v.slice(0, a) + put + v.slice(a), [a + put.length]);
      }
      return null;
    }
    if (!item) return null;
    // Tab and Shift+Tab move an item in and out a level.
    if (e.key === 'Tab') {
      if (e.shiftKey && !item[1]) return null;
      const ws = e.shiftKey ? outward(L, n, o.marks) : inward(L, n, o.marks);
      if (ws === null) return ret(v, [a, b]); // nothing to sit under: the key does nothing
      const pre = relevel(L, n, ws, o.marks);
      const at2 = Math.max(start, a + pre.length - item[0].length);
      return ret(joined(L), [at2, at2 + (b - a)]);
    }
    // Backspace at the start of an item's words takes its mark, a level
    // first.
    if (e.key === 'Backspace' && a === b && a === start + item[0].length) {
      const pre = relevel(L, n, item[1] ? outward(L, n, o.marks) : null, o.marks);
      return ret(joined(L), [start + pre.length]);
    }
    return null;
  }

  // pasteEdit: a link pasted over a selection becomes a link with the
  // selection as its words; { text, sel }, or null for a paste as it is.
  // A bracket in the link or a square one in the words would end the link
  // early where it is read: such a paste is left as it is.
  function pasteEdit(v, a, b, pasted) {
    const url = pasted.trim();
    if (a === b || !/^https?:\/\/[^\s()]+$/.test(url) || where(v, a).code) return null;
    const sel = v.slice(a, b);
    if (/[\n[\]]/.test(sel) || /^https?:\/\//.test(sel)) return null;
    const put = `[${sel}](${url})`;
    return { text: v.slice(0, a) + put + v.slice(b), sel: [a + put.length] };
  }

  // chipEdit: Backspace after a chip and Delete before one take it whole.
  function chipEdit(v, a, b, e, chips) {
    if (a !== b || e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'Backspace' && e.key !== 'Delete')) return null;
    const c = chips.find(([start, end]) => (e.key === 'Backspace' ? end : start) === a);
    return c ? { text: v.slice(0, c[0]) + v.slice(c[1]), sel: [c[0]] } : null;
  }

  // The keys, after an open list's (complete.js stops its own) and before
  // the box's own: a key a helper takes never reaches the box's send.
  document.addEventListener('keydown', (e) => {
    const view = slk.richView.of(e.target);
    if (!view || e.isComposing || e.keyCode === 229 || e.defaultPrevented || view.area.readOnly) return;
    const area = view.area;
    const { value: v, selectionStart: a, selectionEnd: b } = area;
    const r = chipEdit(v, a, b, e, view.chips()) || keyEdit(v, a, b, e, { marks: view.marks, newline: enterStartsLine(), style: styleKey(e) });
    if (!r) return;
    e.preventDefault();
    e.stopPropagation();
    if (r.text !== v) slk.writeText(area, r.text, r.sel);
    else slk.caret(area, r.sel[0], r.sel[1] ?? r.sel[0]);
  }, true);

  // A paste: a link over a selection takes it as its words, and in a
  // Slack box the emoji names of what is pasted arrive as the emoji. One
  // write, so one undo takes the paste away whole. A paste of files is
  // the box's own (files.js).
  document.addEventListener('paste', (e) => {
    const view = slk.richView.of(e.target);
    if (!view || e.defaultPrevented || view.area.readOnly || e.clipboardData?.files.length) return;
    const area = view.area;
    const { value: v, selectionStart: a, selectionEnd: b } = area;
    // Line ends as the textarea keeps them, so a place counted in what is
    // pasted is a place in the box.
    const raw = (e.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n');
    let r = pasteEdit(v, a, b, raw);
    if (!r) {
      const put = slk.richView.arrives(area, raw, a, b);
      if (put !== raw) r = { text: v.slice(0, a) + put + v.slice(b), sel: [a + put.length] };
    }
    if (!r) return;
    e.preventDefault();
    slk.writeText(area, r.text, r.sel);
  }, true);

  // The colon that closes a standard emoji's name writes the emoji, in a
  // Slack box: one undo gives the name back. Where a name stays a name is
  // richview's to say (emojiBefore): after a letter, inside code, after a
  // backtick that is not closed, in an address.
  document.addEventListener('input', (e) => {
    const view = slk.richView.of(e.target);
    if (view?.marks !== 'slack' || e.inputType !== 'insertText' || e.data !== ':') return;
    const area = view.area;
    const p = area.selectionStart;
    const v = area.value;
    const emoji = slk.richView.emojiBefore(v, p);
    if (emoji) slk.writeText(area, v.slice(0, emoji.from) + emoji.glyph + v.slice(p), [emoji.from + emoji.glyph.length]);
  });

  // A chip is one unit to the caret: after any move of the caret (an
  // arrow, a click, a drag), an end that landed inside a chip goes on to
  // the edge it was moving toward.
  let last = [0, 0];
  document.addEventListener('selectionchange', () => {
    const view = slk.richView.of(document.activeElement);
    if (!view) return;
    const area = view.area;
    let { selectionStart: a, selectionEnd: b } = area;
    const chips = view.chips();
    const inside = (pos) => chips.find(([start, end]) => pos > start && pos < end);
    const ca = inside(a);
    const cb = inside(b);
    if (ca || cb) {
      if (a === b) a = b = a > last[0] ? ca[1] : a < last[0] ? ca[0] : a - ca[0] < ca[1] - a ? ca[0] : ca[1];
      else {
        if (ca) a = a > last[0] ? ca[1] : ca[0];
        if (cb) b = b < last[1] ? cb[0] : cb[1];
      }
      slk.caret(area, a, b, area.selectionDirection);
    }
    last = [a, b];
    place();
  });

  // ---------- The key line and the key cap on the box's button ----------

  // lineWord names what the key that starts a new line does where the
  // caret is.
  function lineWord(at) {
    if (at.code) return 'New line';
    if (at.item) return at.line.length === at.item[0].length ? 'End list' : 'Next item';
    if (at.quote) return at.line.length === at.quote[0].length ? 'End quote' : 'Quoted line';
    return 'New line';
  }
  // here is the box that has the cursor, with what its caret is inside
  // and whether plain Enter is the block's there and so does not send
  // (held); null with the cursor elsewhere.
  function here() {
    const view = slk.richView.of(document.activeElement);
    if (!view) return null;
    const at = where(view.area.value, view.area.selectionStart);
    return { view, at, held: at.fence && !enterStartsLine() };
  }
  // The box's own hints (box.js, edit.js, session.js), with the key that
  // starts a new line named for what it does where the caret is, and,
  // where plain Enter is the block's, the keys as they are there: ⌘+↵
  // sends and ↵ is the new line. Active only where that changes a hint.
  const mode = {
    group: 'Write',
    active: () => !!hints(),
    hints: () => hints() || [],
    all: () => [
      { keys: ['Shift+↵'], label: 'In a list or a quote: the next item or quoted line' },
      { keys: ['Tab', 'Shift+Tab'], label: 'Move a list item in or out a level' },
      { keys: ['⌘+B'], label: 'Bold' },
      { keys: ['⌘+I'], label: 'Italic' },
      { keys: ['⌘+Shift+X'], label: 'Strikethrough' },
      { keys: ['⌘+Shift+C'], label: 'Code' },
      { keys: ['⌘+Shift+7'], label: 'Numbered list' },
      { keys: ['⌘+Shift+8'], label: 'Bulleted list' },
      { keys: ['⌘+Shift+9'], label: 'Quote' },
    ],
  };
  function hints() {
    const h = here();
    const own = h && slk.modes.find((m) => m !== mode && m.active())?.hints();
    const line = own?.findIndex((x) => x.label === 'New line');
    if (!own || line < 0) return null;
    const word = lineWord(h.at);
    if (word === 'New line' && !h.held) return null;
    return own.map((x, i) => {
      if (i === line) return { ...x, keys: h.held ? ['↵'] : x.keys, label: word };
      return h.held && x.keys[0] === '↵' ? { ...x, keys: ['⌘+↵'] } : x;
    });
  }
  slk.modes.unshift(mode);

  // caps writes the key that sends on the button of the box that has the
  // cursor, and on the Claude Code panel's note of what that key does
  // (.sp-does): ⌘+↵ where plain Enter is the block's.
  function caps() {
    const h = here();
    for (const cap of document.querySelectorAll('.box .send kbd, .editor .save kbd, .sp-boxrow .sp-does kbd')) {
      const held = !!h?.held && cap.closest('.box, .editor, .sp-boxrow').contains(h.view.area);
      if (held && cap.textContent === '↵') cap.textContent = '⌘+↵';
      else if (!held && cap.textContent === '⌘+↵') cap.textContent = '↵';
    }
    // The Claude Code panel's send control has no cap: its title ends in
    // the key.
    const send = document.querySelector('.sp-boxrow .sp-send');
    if (send?.title) send.title = send.title.replace(/\((?:⌘\+)?↵\)$/, h?.held && send.closest('.sp-boxrow').contains(h.view.area) ? '(⌘+↵)' : '(↵)');
  }
  // place draws the key line and the cap again when the caret came into
  // another kind of place.
  let placed = '';
  function place() {
    const h = here();
    const now = h ? `${lineWord(h.at)} ${h.held}` : '';
    caps();
    if (now === placed) return;
    placed = now;
    slk.keyline();
  }
  document.addEventListener('input', place);
  // A box's text that changed with no key: a send emptied it.
  slk.richView.drawn(place);
  document.addEventListener('focusin', place);
  document.addEventListener('focusout', () => queueMicrotask(place));

  slk.typingHelp = { sends, keyEdit, pasteEdit, startsLine, caps };
})();

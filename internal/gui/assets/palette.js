// Actions: Ctrl+K (or "Actions" at the key line's right) opens one list
// of everything the reader can run with what the page shows now, to type
// into: the actions of the part the keyboard is in, then those of each
// other part that shows (the sidebar, a conversation, the thread, the
// Claude Code panel), then the ones that are the same everywhere. It has
// no list of its own: its rows are slk.runnable()'s (page.js), which
// asks the sources the key line and All keys are drawn from, so an
// action registered there is here too, in the same words. Typing narrows
// the list and ranks it as T3 Code's list of commands does (match,
// below); the arrows or Ctrl+N / Ctrl+P move, Enter or a click runs the
// row, Esc or Ctrl+K closes. A row of another part first moves the
// keyboard to that part, as h and l do, then runs there. While it is
// open the key line names its own keys and nothing else.
//
// Its names stay inside this function: every feature's script shares
// the page's global scope.
(() => {
  const shade = document.createElement('div');
  shade.className = 'palette-shade';
  shade.hidden = true;
  shade.innerHTML = '<div class="jump-panel" role="dialog" aria-modal="true" aria-label="Actions">'
    + '<label class="field"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<input type="text" placeholder="Run an action" aria-label="Run an action" autocomplete="off" spellcheck="false"></label>'
    + '<div class="jump-rows" role="listbox"></div></div>';
  document.body.append(shade);
  const panel = shade.querySelector('.jump-panel');
  const input = shade.querySelector('input');
  const rowsEl = shade.querySelector('.jump-rows');

  // at is the open list: every row that could run as it opened, and the
  // rows drawn for what is typed. null when closed.
  let at = null;

  // The rows are asked for before the field takes the cursor: the key
  // line's sources answer for the keyboard where it is, in no field. A
  // control that has the cursor (a message's button) loses it to the
  // field, so it gives it up first: what only it offered (Press) could
  // not run from here. Its own key is no row of it.
  function open() {
    if (at) return;
    if (document.activeElement !== document.body) document.activeElement?.blur();
    const all = slk.runnable().flatMap((p) => p.rows.filter((r) => r.run !== open).map((r) => ({ ...r, place: p.place, part: p.name, words: wordsOf(r.label), partWords: wordsOf(p.name) })));
    at = { all, rows: [] };
    input.value = '';
    shade.hidden = false;
    line.classList.add('palette-open');
    draw();
    slk.cursor(input);
    slk.keyline();
  }

  function close() {
    if (!at) return;
    at = null;
    shade.hidden = true;
    line.classList.remove('palette-open');
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  // ---------- What the typed text finds ----------

  // match is how well a row answers the text typed, as T3 Code's list
  // ranks a command (its packages/shared/src/paletteSearch.ts), or null
  // for not at all. Every word typed must begin a word of the label, or
  // of the part's name: a whole word counts 1, the start of a word 0.7
  // to 0.9 by its share of the word. Nothing matches inside a word
  // ("se" does not find "Close"). In the label only, words typed
  // together count 0.6 ("copylink"), and one slip of the hand 0.45
  // ("setle"), which is tried only when no row matched at a word start.
  // The part's name counts 0.6 (0.8, and only whole, under four letters
  // typed). A word like "the" or "to" may be missing. The row's quality
  // is the mean over the words typed, plus 0.5 for a label that is the
  // text and 0.25 for one that holds it as typed.
  const filler = new Set(['a', 'an', 'and', 'for', 'in', 'of', 'on', 'the', 'to', 'with']);
  const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/’/g, "'");
  const wordsOf = (t) => fold(t).match(/[\p{L}\p{N}]+(?:'[\p{L}\p{N}]+)*/gu) || [];
  // oneSlip: one letter wrong, missing, added or swapped with its
  // neighbour; with swapOnly, only a swap.
  function oneSlip(a, b, swapOnly) {
    if (Math.abs(a.length - b.length) > (swapOnly ? 0 : 1)) return false;
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    const x = a.slice(i);
    const y = b.slice(i);
    const swapped = x.length > 1 && x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2);
    return swapOnly ? swapped : swapped || x === y || x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
  }
  // A slip keeps the word's first letter (or swaps the first two of a
  // longer word), and a short word forgives less.
  function slip(word, token) {
    if (!(word[0] === token[0] || (token.length > 3 && word[0] === token[1] && word[1] === token[0]))) return false;
    const short = token.length <= 4;
    const n = token.length;
    return (short ? [n, n + 1] : [n, n - 1, n + 1]).some((len) => len <= word.length && oneSlip(token, word.slice(0, len), short && len === n));
  }
  // joined: token is two or more of the words, in a row, typed together,
  // the last one maybe cut short.
  function joined(words, token) {
    for (let from = 0; from < words.length; from++) {
      let rest = token;
      const runs = [];
      for (let i = from; rest && i < words.length; i++) {
        if (words[i].startsWith(rest)) {
          runs.push([rest.length, words[i].length]);
          rest = '';
        } else if (rest.startsWith(words[i])) {
          runs.push([words[i].length, words[i].length]);
          rest = rest.slice(words[i].length);
        } else break;
      }
      if (rest || runs.length < 2) continue;
      const [got, whole] = runs.at(-1);
      if (got === whole || got >= 3 || from === 0 || runs.slice(0, -1).every(([n]) => n >= 3)) return true;
    }
    return false;
  }
  function wordScore(words, token, loose, slips) {
    let best = 0;
    for (const w of words) if (w.startsWith(token)) best = Math.max(best, w.length === token.length ? 1 : 0.7 + (0.2 * token.length) / w.length);
    if (best || !loose) return best;
    if (joined(words, token)) return 0.6;
    return slips && token.length >= 3 && /\p{L}/u.test(token) && words.some((w) => slip(w, token)) ? 0.45 : 0;
  }
  function match(r, typed, slips) {
    const tokens = typed.split(' ');
    const fillerMayMiss = tokens.some((t) => !filler.has(t));
    const short = (tokens.filter((t) => !filler.has(t)).join(' ') || typed).length < 4;
    let total = 0;
    let counted = 0;
    let strong = true;
    let whole = true;
    for (const token of tokens) {
      const inLabel = wordScore(r.words, token, true, slips);
      let inPart = wordScore(r.partWords, token, false, false);
      if (inPart < (short ? 1 : 0.7)) inPart = 0;
      const best = Math.max(inLabel, inPart * (short ? 0.8 : 0.6));
      if (!best) {
        if (fillerMayMiss && filler.has(token)) continue;
        return null;
      }
      strong &&= inLabel >= 0.7 || inPart >= 0.7;
      total += best;
      counted++;
      whole &&= filler.has(token) ? fillerMayMiss : token.length >= 3 && best >= 1;
    }
    if (!counted) return null;
    const label = r.words.join(' ');
    return { quality: total / counted + (label === typed ? 0.5 : tokens.length > 1 && label.includes(typed) ? 0.25 : 0), whole, strong };
  }
  // found is the rows that answer typed, the best first: by class (the
  // whole label, a word start, a looser match), whole words before
  // starts of words, then by quality; rows that answer equally keep
  // their order.
  function found(typed) {
    const rank = (slips) => at.all.map((r) => ({ r, m: match(r, typed, slips) })).filter((x) => x.m);
    let got = rank(false);
    if (!got.some((x) => x.m.strong)) got = rank(true);
    const cls = (q) => (q >= 1.5 ? 3 : q >= 0.7 ? 2 : q >= 0.4 ? 1 : 0);
    return got.sort((x, y) => cls(y.m.quality) - cls(x.m.quality) || y.m.whole - x.m.whole || y.m.quality - x.m.quality).map((x) => x.r);
  }

  // ---------- The list ----------

  // Nothing typed: every row under its part's name, in slk.runnable()'s
  // order. Typed: one flat list, the best answer first, each naming its
  // part. The text is read as its words: "more…" is "more".
  function draw() {
    const typed = input.value.trim();
    const words = wordsOf(typed).join(' ');
    at.rows = !typed ? at.all : words ? found(words) : [];
    rowsEl.replaceChildren();
    rowsEl.style.maxHeight = '';
    if (!at.rows.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = 'No matching actions.';
      rowsEl.append(p);
      slk.keyline();
      return;
    }
    let part = '';
    at.rows.forEach((r, i) => {
      if (!typed && r.part !== part) {
        part = r.part;
        rowsEl.append(Object.assign(document.createElement('div'), { className: 'lab', textContent: part, title: part }));
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'jump-row';
      b.setAttribute('role', 'option');
      b.dataset.i = i;
      b.append(Object.assign(document.createElement('span'), { className: 'nm', textContent: r.label }));
      if (typed) b.append(Object.assign(document.createElement('span'), { className: 'sec', textContent: r.part, title: r.part }));
      const keys = Object.assign(document.createElement('span'), { className: 'end' });
      keys.append(...r.keys.map((k) => slk.keyCap(k)));
      b.append(keys);
      rowsEl.append(b);
    });
    kb.set(rowsEl.querySelector('.jump-row'));
    fit();
    mark();
    slk.keyline();
  }

  // cut ends a part's name too long for its place ("Sidebar · " and a
  // thread's title) at a word's end, with "…"; its title keeps it whole.
  // The text's width is its range's: scrollWidth is in whole pixels, and
  // a name half a pixel too long already loses its last letters to the
  // stylesheet's ellipsis.
  const range = document.createRange();
  function cut(el) {
    const style = getComputedStyle(el);
    const room = el.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const over = () => {
      range.selectNodeContents(el);
      return range.getBoundingClientRect().width > room + 0.01;
    };
    const words = el.title.split(' ');
    el.textContent = el.title;
    while (words.length > 1 && over()) {
      words.pop();
      el.textContent = `${words.join(' ')}…`;
    }
  }

  // fit cuts each part's name to its place, and the list's height so
  // that, when it holds more rows than it shows, the last row in view
  // shows half: its end says that it goes on.
  function fit() {
    for (const el of rowsEl.querySelectorAll('.lab, .sec')) cut(el);
    rowsEl.style.maxHeight = '';
    const room = rowsEl.clientHeight;
    if (rowsEl.scrollHeight <= room) return;
    const top = rowsEl.getBoundingClientRect().top;
    const half = [...rowsEl.querySelectorAll('.jump-row')].map((r) => r.getBoundingClientRect()).map((r) => r.top - top + r.height / 2).filter((y) => y <= room).at(-1);
    if (half) rowsEl.style.maxHeight = `${half}px`;
  }
  addEventListener('resize', () => at && fit());

  // kb is the keyboard's row, kept by its place in the list drawn
  // (page.js): two parts may have one name (a conversation called
  // "Thread") and rows of one label, and the list is drawn anew only by
  // what is typed, which starts the keyboard on its first row.
  const kb = slk.rows('palette', () => [...rowsEl.querySelectorAll('.jump-row')], (b) => b.dataset.i);

  function mark() {
    const b = kb.mark();
    for (const r of rowsEl.querySelectorAll('.jump-row')) r.setAttribute('aria-selected', String(r === b));
    slk.ownScroll(b, (e) => e.scrollIntoView({ block: 'nearest' }));
  }

  function move(d) {
    kb.move(d);
    mark();
  }

  // run runs row i (the keyboard's by default): the list closes, the
  // keyboard goes to the row's part when it is in another, and the action
  // runs as slk.runnable() gives it then, there. The row is the one that
  // was drawn only while its part has the same name (the sidebar's and
  // the channel list's name what their rows act on) and it says the same
  // of what it does to what (same): one that is no longer offered, or is
  // offered for something else now, runs nothing, the keyboard stays
  // where it is, and a note says so. when is the time of the Enter or the
  // click that runs it: an Enter that follows within the still time is
  // refused (page.js, slk.rowRan), so Enter pressed twice does nothing in
  // what the row opened.
  function run(i = kb.el()?.dataset.i, when = performance.now()) {
    const r = at?.rows[i];
    if (!r) return;
    close();
    const offered = () => {
      const p = slk.runnable().find((x) => x.place === r.place);
      return (p?.name === r.part && p.rows.find((x) => x.label === r.label && x.same === r.same)) || null;
    };
    let now = offered();
    if (now && r.place !== 'everywhere' && r.place !== slk.columns.at()) {
      slk.columns.go(r.place);
      now = offered();
    }
    if (now) {
      slk.rowRan(r.label, when);
      now.run();
    } else slk.toast(`“${r.label}” is no longer offered there. Open Actions again.`, 'refused');
    slk.keyline();
  }

  input.addEventListener('input', draw);
  // The keys follow Jump's: the arrows and Ctrl+N / Ctrl+P move, Enter
  // runs, Esc closes; Ctrl+K, which opened it, closes it too. A letter
  // with Ctrl is the same key with Caps Lock on.
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = e.ctrlKey ? `Ctrl+${e.key.toLowerCase()}` : e.key;
    const act = {
      ArrowDown: () => move(1), 'Ctrl+n': () => move(1),
      ArrowUp: () => move(-1), 'Ctrl+p': () => move(-1),
      Enter: () => run(undefined, e.timeStamp),
      Escape: close, 'Ctrl+k': close,
    }[k];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
  // The field keeps the cursor while the mouse picks.
  shade.addEventListener('mousedown', (e) => {
    if (e.target !== input) e.preventDefault();
  });
  rowsEl.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.jump-row');
    if (b && b !== kb.el() && slk.pointerMoved()) {
      kb.set(b);
      mark();
    }
  });
  rowsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.jump-row');
    if (b) run(b.dataset.i, e.timeStamp);
  });

  slk.key('Ctrl+K', open, { label: 'Open Actions', group: 'Move' });
  const line = document.getElementById('keyline');
  // The panel's keys are its field's; with the cursor out of the field,
  // no key reaches what is under it.
  // The layer has the mode, so the key line names the list's keys while
  // it is open whichever part the keyboard was in: a part's own mode
  // (the channel list's, the picker's) would else keep the line, with
  // hints to click over the open list.
  const mode = slk.mode({
    active: () => !!at,
    // The arrows move over the rows and Enter runs one: with none, the
    // line offers neither.
    hints: () => [
      ...(at.rows.length ? [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Run', run: () => run() }] : []),
      { keys: ['Esc'], label: 'Close', run: close },
    ],
  });
  slk.keepField(slk.layer({ name: 'palette', row: () => kb.el(), label: 'Actions', rank: slk.rank.panel, open: () => !shade.hidden, el: () => panel, close, mode }), panel, input, close);

  // "Ctrl+K Actions" at the key line's right, before "? All keys": the
  // two end the line in every part, and the part's own hints give way
  // to them (slk.keyline). A click does what the key does, where the key
  // does it (in no field and over no layer). While the list is open the
  // line has neither (palette.css): ? is a letter in its field. While a
  // field has the cursor the key does nothing (and Ctrl+K in a text box
  // is the Mac's own "delete to the end of the line"), on an edit's Save
  // and Cancel no page key acts (page.js), and over a layer every key is
  // the layer's, so the line does not offer it there (hidden for a field
  // and an edit, palette.css for a layer), and the layer's own hints
  // have its room. A line too narrow for its first hint beside the
  // offer has the hint (page.js, keyline).
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'actions-offer';
  button.innerHTML = '<kbd>Ctrl+K</kbd> Actions';
  button.addEventListener('click', () => {
    if (at) close();
    else if (!inField() && !slk.top()) open();
  });
  document.getElementById('keyline-right').lastElementChild.before(button);
  const offer = () => {
    const field = !!inField() || !!document.activeElement?.closest?.('.editor');
    if (button.hidden === field) return;
    button.hidden = field;
    slk.keyline();
  };
  addEventListener('focusin', offer);
  addEventListener('focusout', offer);
})();

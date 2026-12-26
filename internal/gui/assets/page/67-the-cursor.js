// ---------- The cursor ----------

// cursor is the one place the page moves the cursor: it puts it in el
// (with range, the caret or the text selected there) when slk.may(since)
// lets it, and says whether it did. scroll false keeps the page where it
// is. caret moves the caret inside the field that has the cursor, which
// is where the reader already is. Nothing else in the page calls focus,
// select, setSelectionRange or showModal (tools/pagetest/static.mjs).
let cursorMoves = 0; // how many times slk.cursor moved the cursor (slk.keep)
let cursorKept = null; // while a layer closes at his press's click, where his press put the cursor
slk.cursor = (el, since = null, { scroll = true, range = null, all = false } = {}) => {
  if (!el || !slk.may(since) || (cursorKept && el !== cursorKept)) return false;
  slk.lands(slk.layers.some((l) => l.open() && l.el?.()?.contains(el)) ? 'opens a layer' : columnOf(el) || '');
  slk.ownScroll(el, (f) => f.focus(scroll ? undefined : { preventScroll: true }));
  if (all) el.select();
  else if (range) el.setSelectionRange(...range);
  cursorMoves++;
  return document.activeElement === el;
};
slk.caret = (el, start, end, dir) => {
  if (document.activeElement === el) el.setSelectionRange(start, end, dir);
};

// fitToText gives a box he writes in (a textarea) the height of its text:
// a line more for each line of it, a line less for each one taken out, up
// to the max-height its stylesheet sets, past which the text scrolls
// inside the box. Every such box calls it after each change of its text
// or its width (the reply and message boxes, an edit, the Claude Code
// panel's box): none keeps a height of its own. An empty box is its least
// height: its placeholder is not text, however many lines it wraps to
// (the browser counts it in scrollHeight). room(), if given, is the most
// the box has room for, asked while the box is at its least height.
// The measure lays the page out with the box at its least height: for
// that layout a stream over the box is taller (one the box is in,
// shorter), and the browser pulls a stream at its newest message back
// into range. With the box's height back no size is another by the next
// frame, so no keeper ran, and each key typed into a box of several lines
// left the stream a line more short of its end: the newest message under
// the box, and the message then sent. The streams' places are kept
// through the measure as through a batch of marks (notePlaces), which
// gives them back itself when the measure is part of one.
slk.fitToText = (area, room = null) => {
  const inBatch = !!batchPlaces;
  notePlaces();
  area.style.height = 'auto';
  const text = area.value ? area.scrollHeight + area.offsetHeight - area.clientHeight : area.offsetHeight;
  area.style.height = `${room ? Math.min(text, room()) : text}px`;
  slk.textAbove(area);
  if (!inBatch) givePlacesBack();
};
// textAbove marks a box whose text is scrolled out of view above it
// (text-above: page.css fades the top of its text), so a box that hides
// text never looks like one that shows all it holds, and marks the one
// among them that shows a single line (one-line: a fade a line deep would
// dim the line he is typing). It is asked after each fit and each scroll
// of the box.
slk.textAbove = (area) => {
  const above = area.scrollTop > 0;
  area.classList.toggle('text-above', above);
  area.classList.toggle('one-line', above && area.clientHeight < 2 * parseFloat(getComputedStyle(area).lineHeight));
};
addEventListener('scroll', (e) => {
  if (e.target instanceof HTMLTextAreaElement) slk.textAbove(e.target);
}, { capture: true, passive: true });
// canvasFont is a field's type as a canvas takes it, from the field's
// computed style, for a script that measures words in that type. It is
// put together part by part: the font shorthand of a computed style
// reads empty where a font variant is set, as on a box drawn rich
// (richview.css), and a canvas given that keeps its own 10 px type.
slk.canvasFont = (cs) => `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;

// keep notes that the cursor is in el now, for back() to put it back
// there, caret and all, after the page took el off and put it (or the
// same thing drawn again: to, of el's tag and text, once el is gone) back:
// if the reader did nothing since, the page put the cursor nowhere since
// (slk.cursor), and the cursor is nowhere then. It puts the cursor back
// where the reader had it; it moves it nowhere else.
slk.keep = (el = document.activeElement) => {
  const had = el && el !== document.body && document.activeElement === el ? el : null;
  const at = performance.now();
  const moves = cursorMoves;
  const range = had?.selectionStart != null ? [had.selectionStart, had.selectionEnd, had.selectionDirection] : null;
  const named = had && !had.matches('input, textarea, select') ? slk.identity(had) : '';
  return {
    el: had,
    // again is the control slk drew again in had's place, the same by
    // what it does (slk.identity), once had is gone; else null.
    again() {
      return had && drawnAgain(had, named);
    },
    back(to = had) {
      if (cursorMoves !== moves || !had || !to || (to !== had && (had.isConnected || to.tagName !== had.tagName || (to.textContent !== had.textContent && !(named && slk.identity(to) === named))))) return false;
      const a = document.activeElement;
      if (a === to || (a && a !== document.body && a.isConnected && a.getClientRects().length)) return false;
      if (!to.isConnected || !to.getClientRects().length) return false;
      return slk.cursor(to, { at, acted: () => actedAt > at }, { scroll: false, range });
    },
  };
};

// drawnAgain is the control slk drew again in el's place, the same by
// what it does (named: its slk.identity, taken while it was on the page),
// once el is gone; else null.
function drawnAgain(el, named) {
  if (!named || el.isConnected) return null;
  return [...document.querySelectorAll(el.tagName)].find((x) => slk.identity(x) === named) || null;
}

// What the page draws on the messages (slk.marks: the selection, the
// edit box, the questions, the notes) comes off before a swap and goes
// back after: slk.redrawMarks does both, or slk.marksOff and slk.marksOn
// around a swap. The cursor in something they take off and put back (the
// edit box, a question's button), or in what a mark draws again in its
// place (replaces(el), a Block Kit button), goes back with it (keep).
let keptCursor = null;
slk.marksOff = () => {
  // Where the cursor is now, if it is anywhere; else where it was when
  // the batch of parts began, before a part took it away.
  const a = document.activeElement;
  if (!keptCursor || (a && a !== document.body && a !== keptCursor.el)) keptCursor = slk.keep();
  notePlaces();
  for (const m of slk.marks) m.clear();
};
slk.marksOn = () => {
  for (const m of slk.marks) m.apply();
  givePlacesBack();
  const k = keptCursor;
  keptCursor = null;
  if (!k?.el) return;
  let to = k.el;
  if (!to.isConnected) for (const m of slk.marks) to = m.replaces?.(k.el) || to;
  if (!to.isConnected) to = k.again() || to;
  k.back(to);
};
slk.redrawMarks = () => {
  slk.marksOff();
  slk.marksOn();
};

// A layer gives the cursor back when it closes, to where it was when the
// layer opened (a field keeps its text and caret), if the cursor is then
// nowhere or in what the layer drew, and the reader's newest act was in
// the layer: closed by the reader, or by slk after the reader's last
// act there. Where it was is the element the cursor left to go into the
// layer, or the cursor's place when the layer opened without taking it;
// the cursor coming back into the layer from nowhere keeps that. With nowhere
// to give it back to, a cursor left in what the layer drew (his press on
// its row put it there) leaves it: it is nowhere, as after his key on the
// same row, and his keys land as they do after that key.
// Looked at after every change to the page.
// focusFrom is each open layer's element to give back to. One slk drew
// again since it was noted (a message drawn anew under the layer) is
// found again by its name (drawnAgain); one gone for good stays the
// element it was, and nothing takes the cursor back to it.
const focusFrom = (() => {
  const els = new Map();
  const names = new Map();
  return {
    has: (l) => els.has(l),
    get: (l) => {
      const el = els.get(l);
      return (el && drawnAgain(el, names.get(l))) || el;
    },
    set: (l, el) => {
      els.set(l, el);
      names.set(l, el && el !== document.body ? slk.identity(el) : '');
    },
    delete: (l) => {
      els.delete(l);
      names.delete(l);
    },
  };
})();
const lastIn = new Map(); // open layer -> the token of the reader's last act while it was on top
for (const type of ['keydown', 'pointerdown']) {
  addEventListener(type, () => {
    const t = slk.top();
    if (t) queueMicrotask(() => lastIn.set(t, mintToken()));
  }, true);
}
document.addEventListener('focusin', (e) => {
  for (const l of slk.layers) {
    const el = l.el?.();
    if (el?.contains(e.target) && !el.contains(e.relatedTarget) && l.open() && e.relatedTarget) focusFrom.set(l, e.relatedTarget);
  }
}, true);
let focusQueued = false;
function giveFocusBack() {
  focusQueued = false;
  for (const l of slk.layers) {
    const open = l.open();
    if (open && !focusFrom.has(l)) {
      const a = document.activeElement;
      focusFrom.set(l, a && a !== document.body && !l.el?.()?.contains(a) ? a : null);
    } else if (!open && focusFrom.has(l)) {
      // A layer his press outside closed is no give-back: the cursor is
      // where that press put it (nowhere, on a message's text).
      const back = act?.kind === 'press' && act.outsideOf === l ? null : focusFrom.get(l);
      const since = lastIn.get(l);
      focusFrom.delete(l);
      lastIn.delete(l);
      const a = document.activeElement;
      const lost = !a || a === document.body || !a.isConnected || !a.getClientRects().length;
      if (lost && back?.isConnected && back.getClientRects().length && slk.cursor(back, since, { scroll: false })) slk.keyline();
      else if (lost && a && a !== document.body && l.el?.()?.contains(a)) a.blur();
    }
  }
}
new MutationObserver(() => {
  if (focusQueued) return;
  focusQueued = true;
  queueMicrotask(() => {
    giveFocusBack();
    noteFieldLost();
  });
}).observe(document.documentElement, { subtree: true, childList: true, attributes: true });


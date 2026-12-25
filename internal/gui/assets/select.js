// The selected message, one in each column: the thread's, and the
// channel's when the page shows one. The selection belongs to the page:
// j and k (or the arrows), g g and G move it in the column the keyboard
// is in (slk.col), a click moves it and the keyboard to the clicked
// message's column, and slk's own cursor stays where it is. The selected
// message has the selection's fill and, in the keyboard's column while
// no field has the cursor, the bar at its left and its buttons; the
// message under the mouse has the buttons too. A selection outlives a
// swap of any part, and is let go when its message leaves its column.
//
// Only the reader's own act moves the selection or the keyboard's column
// (slk.may): select and slk.focusColumn are the only places that do, and
// what an answer of slk's moves, it moves with that request's token
// (slk.late), while the reader has done nothing since. A column the frame
// stops showing gives the keyboard up all the same: it cannot stay where
// nothing shows (tools/pagetest/static.mjs).
const picked = new Map(); // column (a .stream-in) -> its selected message's element id
// showing says whether col's column shows: the keyboard cannot stay in
// one that does not. The column, not its messages: a view in the
// channel's column (views.js, the Inbox) hides the messages, and the
// keyboard is in the view.
const showing = (col) => !!col?.isConnected && col.closest('.col').getClientRects().length > 0;

// stops is the rows of col the selection moves over: its messages, and
// the lines of its runs of folded messages (foldrules.js), which are no
// messages; a message folded away inside a run's line is no stop.
const stops = (col) => [...col.querySelectorAll('article.msg:not(.fm-in), .fm-run')];
function messageEls() {
  return stops(slk.col);
}

// at is the id of the row col's selection is on: the selected row, or
// the row that stands for it while Folded messages draws it elsewhere
// (foldrules.js, stands): its run's line while the message is folded
// away into one, the run's first message while a run's line is not
// drawn. What is selected stays what his act selected.
const at = (col) => {
  const id = picked.get(col) || '';
  return (id && slk.foldrules?.stands(id)) || id;
};
// selected is the selected message. With the selection on a run's line
// there is none: no key of a message acts on several.
slk.selected = () => {
  const el = document.getElementById(at(slk.col));
  return slk.message(el && el.matches('article.msg') && el);
};
// pickedIn is the id of the row col's selection is on, kept through a
// swap, which takes the .sel class off for a moment (slk.marksOff).
slk.pickedIn = (col) => at(col);

function redrawSelection() {
  selection.clear();
  selection.apply();
}

// select selects el, and moves the keyboard to its column, inside the
// reader's act or with since (slk.may); it says whether it did.
function select(el, since = null) {
  if (!el || !slk.may(since)) return false;
  slk.foldrules?.reveal(el); // one folded away inside a run's line shows first
  // d's file link on another message lets go, or Enter would download
  // the old message's file.
  const on = document.activeElement;
  if (on?.matches('a.dl') && !el.contains(on)) on.blur();
  slk.col = el.closest('.stream-in');
  picked.set(slk.col, el.id);
  slk.lands(slk.col.closest('#col-main') ? 'thread' : 'channel');
  redrawSelection();
  slk.ownScroll(el, (e) => e.scrollIntoView({ block: 'nearest' }));
  return true;
}

// selectInPlaceOf is for a message the reader's own act is about to take
// out of its column (box.js, dismiss): when el is the selected message
// his keys are on (its column the keyboard's, no field with the cursor),
// the selection goes on, inside that act, to the message that takes el's
// place, the one under it, else to the one over it. With his keys in a
// field they stay there, and el's selection is let go as for a message
// that leaves any other way (selection.apply).
slk.selectInPlaceOf = (el) => {
  const col = el?.closest('.stream-in');
  if (!col || col !== slk.col || at(col) !== el.id || inField()) return;
  const all = messageEls();
  const i = all.indexOf(el);
  if (select(all[i + 1] || all[i - 1])) return;
  // The only message of its column: his keys stay in the column.
  picked.delete(col);
  slk.lands(col.closest('#col-main') ? 'thread' : 'channel');
};

// focusColumn moves the keyboard to col (a .stream-in), where its
// selection, if any, gets the bar back: inside the reader's act or with
// since (slk.may), or when the keyboard's column no longer shows.
slk.focusColumn = (col, since = null) => {
  if (col === slk.col || !(slk.may(since) || !showing(slk.col))) return false;
  slk.col = col;
  slk.lands(col.closest('#col-main') ? 'thread' : 'channel');
  slk.letGoOutside(col.closest('#col-main') ? 'thread' : 'channel');
  redrawSelection();
  return true;
};

// toEnd puts stream s at its end, all that is under its newest message
// in view, where it follows what comes in (page.js, keepPlace). A box
// calls it as slk takes his message (box.js, send).
slk.toEnd = (s) => slk.ownScroll(s, (x) => { x.scrollTop = x.scrollHeight; });
// newest selects col's newest message and puts the column at its end: G,
// and a press on the column's new-messages button (toend.js).
slk.newest = (col) => {
  if (select(stops(col).at(-1))) slk.toEnd(col.closest('.stream'));
};

// move steps the selection by d messages, to the ends with ±Infinity.
// With none selected a step starts at the newest, where the page opens;
// g g goes to the first all the same, as the terminal's does. A
// step onto the newest message puts the column at its end too, unless
// the message is taller than the column shows: then its top stays in
// view, to read it from there.
function move(d) {
  const all = messageEls();
  if (!all.length) return;
  let i = all.findIndex((el) => el.id === at(slk.col));
  if (d === -Infinity) i = 0;
  else if (d === Infinity || i < 0) i = all.length - 1;
  else i = Math.max(0, Math.min(all.length - 1, i + d));
  if (d === Infinity) return slk.newest(slk.col);
  if (!select(all[i]) || i < all.length - 1) return;
  const s = slk.col.closest('.stream');
  if (all[i].getBoundingClientRect().top - s.getBoundingClientRect().top >= s.scrollHeight - s.scrollTop - s.clientHeight) slk.toEnd(s);
}

slk.key(['j', 'ArrowDown'], () => move(1), { label: 'Down', group: 'Move' });
slk.key(['k', 'ArrowUp'], () => move(-1), { label: 'Up', group: 'Move' });
slk.key('g g', () => move(-Infinity), { label: 'First', group: 'Move' });
slk.key('G', () => move(Infinity), { label: 'Newest', group: 'Move' });

// bar is the buttons of the actions that apply to a message: none on a
// message slk is still sending.
function bar(el) {
  if (!el.matches('article.msg')) return null; // a run's line has its own More
  const msg = slk.message(el);
  // A folded message's line has room for More alone, which lists the rest.
  const acts = msg.pending ? [] : slk.actions.filter((a) => a.icon && a.applies(msg) && (a.name === 'more' || !el.matches('.fm-folded')));
  if (!acts.length) return null;
  const b = document.createElement('div');
  b.className = 'acts';
  for (const a of acts) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.action = a.name;
    btn.title = `${a.label}   ${a.keyLabel || a.key}`;
    btn.setAttribute('aria-label', a.label);
    btn.innerHTML = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${a.icon}</svg>`;
    // A click on a message's button selects the message first, as a
    // click on the message does: what the button asks about is selected.
    btn.addEventListener('click', () => {
      if (select(el)) slk.runAction(a);
      slk.keyline();
    });
    b.append(btn);
  }
  return b;
}

// selection draws the selections and the bars. One message has a bar at
// a time: while a layer of a message is on top, that message; else the
// message under the mouse; else the selected message (the stylesheet
// shows only the keyboard's column's). A bar that has not changed stays
// where it is through a redraw, so a click on it finds the button it was
// pressed on. A bar drawn again on a message that had one (slk drew the
// message again under the pointer or the keys, or its buttons changed)
// is no new thing: it takes its first style marked (data-again), which
// placeBar's measure gives it, so it shows whole and does not fade in a
// second time (motion.css).
let hovered = null;
let barred = new Set(); // the ids of the messages that had a bar when the bars were last drawn
const selection = {
  clear() {
    for (const el of document.querySelectorAll('.msg.sel')) el.classList.remove('sel', 'act');
  },
  apply() {
    const bars = new Map(); // message -> its bar
    for (const col of [...picked.keys()]) {
      const id = at(col);
      const el = document.getElementById(id);
      if (!el || !col.contains(el)) {
        picked.delete(col);
        continue;
      }
      el.classList.add('sel');
      el.classList.toggle('act', col === slk.col && !inField());
    }
    const t = slk.top()?.target?.();
    // The pointer's message, drawn again by slk, is the one of its id: the
    // pointer rests where it was.
    if (hovered && !hovered.isConnected) hovered = document.getElementById(hovered.id);
    const one = (t ? slk.find(t)?.el : null) || hovered;
    if (one) bars.set(one, bar(one));
    else for (const col of picked.keys()) bars.set(document.getElementById(at(col)), bar(document.getElementById(at(col))));
    const had = barred;
    barred = new Set([...bars].filter(([, b]) => b).map(([el]) => el.id));
    for (const old of document.querySelectorAll('.msg > .acts')) {
      const b = bars.get(old.parentElement);
      if (b && old.isEqualNode(b) && old === old.parentElement.lastElementChild) bars.delete(old.parentElement);
      else old.remove();
    }
    for (const [el, b] of bars) {
      if (!b) continue;
      b.toggleAttribute('data-again', had.has(el.id));
      el.append(b);
    }
    for (const el of bars.keys()) placeBar(el);
    for (const b of bars.values()) b?.removeAttribute('data-again');
  },
};

// placeBar puts a message's bar where it covers no text of the message,
// of the line above it or of the message under it, and moves nothing: on
// the message's top right corner, half above it, as Slack draws it; else
// on its bottom right corner, over its last line and the gap under it;
// else just under it, over the gap and the top of the next message.
// Where each of those lies over text (a run of full lines by one
// person, a narrow column), it stands inside the message, over the end
// of the message's own last lines: never over another message's text.
// The place is the message's data-bar, so the bar itself stays as drawn
// (selection keeps an unchanged bar).
function placeBar(el) {
  const b = el.querySelector(':scope > .acts');
  if (!b) return;
  const text = [el, el.previousElementSibling, el.nextElementSibling].flatMap(textRects);
  for (const at of ['top', 'bottom', 'under', 'inside']) {
    el.dataset.bar = at;
    const r = b.getBoundingClientRect();
    if (!r.width || !text.some((t) => t.right > r.left && t.left < r.right && t.bottom > r.top && t.top < r.bottom)) return;
  }
}

// textRects is the boxes of node's text that shows, line by line, and
// of its images (an emoji, a picture): what a bar must not cover. The
// time of a run's later message shows only on the message the bar is on
// (look-t3.css), so a neighbour's keeps no place clear.
function textRects(node) {
  if (!node) return [];
  const out = [];
  const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (!n.data.trim() || n.parentElement.closest('.acts') || getComputedStyle(n.parentElement).visibility === 'hidden') continue;
    range.selectNodeContents(n);
    out.push(...range.getClientRects());
  }
  for (const img of node.querySelectorAll('img')) out.push(img.getBoundingClientRect());
  return out;
}
addEventListener('resize', () => {
  for (const el of document.querySelectorAll('.msg > .acts')) placeBar(el.parentElement);
});
slk.marks.push(selection);

// pressSelects is the row a press on target selects when it lands: a
// click on a message, or on the line of a run of folded messages
// (foldrules.js), selects it; a click on a link, a button or an
// image's link does what it does, and dragging over text to copy it
// selects nothing. A click lands it here, and a key while the button is
// still down lands it first (page.js, keyEndsPress), so the two select
// the same message.
slk.pressSelects = (target) => {
  if (!target?.closest || target.closest('a, button, input, textarea, label, .acts')) return null;
  if (getSelection().toString()) return null;
  return target.closest('.stream-in article.msg, .stream-in .fm-run');
};
for (const col of document.querySelectorAll('.stream-in')) {
  col.addEventListener('click', (e) => {
    const el = slk.pressSelects(e.target);
    if (el) {
      select(el);
      slk.keyline();
    }
  });
  // The mouse's message gets the buttons as it comes in.
  col.addEventListener('mouseover', (e) => {
    const el = e.target.closest('article.msg');
    if (el === hovered) return;
    hovered = el;
    slk.hisHover(redrawSelection);
  });
  col.addEventListener('mouseleave', () => {
    hovered = null;
    slk.hisHover(redrawSelection);
  });
}

// The bar at the selection's left shows where the keyboard is: on the
// messages of its column, not in a box. Only the class moves: a click on
// a message's button must find the button still there.
for (const type of ['focusin', 'focusout']) {
  document.addEventListener(type, () => queueMicrotask(() => {
    for (const el of document.querySelectorAll('.msg.sel')) el.classList.toggle('act', !inField() && el.closest('.stream-in') === slk.col);
  }));
}

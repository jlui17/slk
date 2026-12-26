// ---------- A click on what the reader aimed at ----------

// A click acts only when its control was under that point clickStill ms
// before, or the reader's own act put it there: a control the page moved
// under the pointer (a note that pushes a question's buttons down, a
// picker that follows its message, rows that arrive, an image that loads
// above) was not what he aimed at. Such a click does nothing, and a note
// says "The page moved. Click again." The click itself (and Enter or Space
// on a button) must land on the control its press (or key) began on, the
// same element as it was then: one slk drew again in its place is not
// it, nor one whose meaning changed in place.
//
//   slk.acting(el)  the control a click on el acts on, or null: a link, a
//       button, a field, or what the stylesheet gives the pointer cursor.
const clickStill = 400; // ms: a control must have been where it is this long for a click on it to act
// whenShown calls fn with the time the reader could first see what the
// page changed before the call: when the frame that shows it was
// presented, as element timing reports it, plus shownSlack. It puts a
// marker (.shown-mark in page.css: one dot of 1px type at 1% ink, fixed
// in the corner, under no pointer) into the page now, so the marker
// paints in the frame that paints the change, or a later one; the
// marker's 'element' entry gives that frame's presentationTime, and then
// the marker goes. A marker serves the calls of the script run that put
// it in, until its microtasks, so no frame can come between them; while
// the page is hidden it runs no frame, so one marker serves every call
// until the first frame after it shows again. So the page holds one
// marker for each script run that asked while entries were still to
// come, and one in all while hidden; that bounds them only while frames
// come (docs/fork.md, Known). A marker whose entry does not come
// takes the time of a newer one's that does (the entries' handler says
// why). A time an entry gives that is not after its marker went in
// (none, or 0) is no frame of its: the time the entry came, which is
// after that frame, stands in. The page cannot see the step from that
// frame to the terminal's screen, and Chrome gives the time in whole
// 4 ms (it looks rounded up: in a run of 200 never below the same
// entry's paintTime; not proven): shownSlack pays for both. Three nested
// requestAnimationFrame callbacks (the frame that paints the change and
// two more) plus shownSlack, the rule before this, came before the
// presentation when painting was slow: in every one of 40 changes that
// repainted 160 blurred boxes in the same task (docs/fork.md). That
// rule stays only where the browser has no 'element' entries, decided
// once at load: there a stamp would never come, and every rule that
// waits for one would refuse the reader for good. Until
// its entry comes a stamp is pending, as for a page behind another tab.
// Every time a still rule or a "has he seen it" rule reads comes from
// here (shownStamp below); until it comes, each rule takes the change as
// just made.
const shownSlack = 17; // ms
const shownByElement = PerformanceObserver.supportedEntryTypes?.includes('element');
const shownMarks = new Map(); // a marker's elementtiming name -> { el, fns, in, n }, until its entry comes
let shownMark = null; // the marker calls now share
let shownMarkN = 0;
function markShown(m, at) {
  shownMarks.delete(m.el.getAttribute('elementtiming'));
  m.el.remove();
  for (const fn of m.fns) fn(at + shownSlack);
}
if (shownByElement) {
  new PerformanceObserver((l) => {
    let newest = null;
    for (const e of l.getEntries()) {
      const m = shownMarks.get(e.identifier);
      if (!m) continue;
      const given = e.presentationTime || e.renderTime;
      const at = given > m.in ? given : performance.now();
      markShown(m, at);
      if (!newest || m.n > newest.n) newest = { n: m.n, at };
    }
    // A marker older than one whose entry came, with none of its own (it
    // went before it painted): the newer marker's frame began after both
    // went in, so it showed this one's change too; if this one's change
    // had already shown, the later time is the safe side.
    if (newest) for (const m of shownMarks.values()) if (m.n < newest.n) markShown(m, newest.at);
  }).observe({ type: 'element' });
}
function whenShown(fn) {
  if (!shownByElement) {
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => fn(performance.now() + shownSlack))));
    return;
  }
  if (!shownMark) {
    const el = document.createElement('span');
    el.className = 'shown-mark';
    el.setAttribute('elementtiming', `shown-${++shownMarkN}`);
    el.setAttribute('aria-hidden', 'true');
    el.inert = true;
    el.textContent = '.';
    // Outside the body: nothing that walks the body's children meets it.
    document.documentElement.append(el);
    const m = (shownMark = { el, fns: [], in: performance.now(), n: shownMarkN });
    shownMarks.set(el.getAttribute('elementtiming'), m);
    const end = () => {
      if (shownMark === m) shownMark = null;
    };
    // The first frame's callbacks run before that frame paints.
    if (document.visibilityState === 'hidden') requestAnimationFrame(() => end());
    else queueMicrotask(end);
  }
  shownMark.fns.push(fn);
}
// shownStamp is the time of a change made now, as a still rule reads it:
// { at: Infinity } until whenShown gives it its time. Records that share
// a change share its stamp.
function shownStamp() {
  const s = { at: Infinity };
  whenShown((t) => {
    s.at = t;
  });
  return s;
}
// For a still rule a part keeps of its own (session.js: the box's button).
slk.shownStamp = shownStamp;
let controlSel = 'a[href], button, input, select, textarea, label, summary';
// The stylesheet's own controls: every rule that gives the pointer cursor.
// slk.controlRules lists, for tools/pagetest, each rule taken: its file
// and its selectors.
slk.controlRules = [];
function readControlRules() {
  const sels = [];
  // A selector list split at its top-level commas.
  const split = (s) => {
    const out = [];
    let depth = 0;
    let from = 0;
    for (let i = 0; i < s.length; i++) {
      if ('(['.includes(s[i])) depth++;
      else if (')]'.includes(s[i])) depth--;
      else if (s[i] === ',' && !depth) {
        out.push(s.slice(from, i));
        from = i + 1;
      }
    }
    return [...out, s.slice(from)].map((x) => x.trim()).filter(Boolean);
  };
  // A nested rule's selector written flat: & is its parent, and one with
  // no & is a descendant of it.
  const flat = (text, parent) => (parent ? split(text).map((p) => (p.includes('&') ? p.replaceAll('&', `:is(${parent})`) : `:is(${parent}) ${p}`)).join(', ') : text);
  const take = (text, file) => {
    const took = [];
    for (const one of split(text)) {
      const sel = one.replace(/:(hover|focus-visible|focus-within|focus|active)\b/g, '').trim();
      if (!sel || sel.includes('::')) continue;
      try {
        document.querySelector(sel);
        took.push(sel);
      } catch {}
    }
    sels.push(...took);
    if (took.length) slk.controlRules.push({ file, selectors: took });
  };
  // Every rule at every depth: in a group rule (@media), and in a style
  // rule that nests rules, with its parent's selector; declarations after
  // nested rules are the parent's own.
  const walk = (rules, file, parent = '') => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const sel = flat(r.selectorText, parent);
        if (r.style.cursor === 'pointer') take(sel, file);
        if (r.cssRules?.length) walk(r.cssRules, file, sel);
      } else if (r.cssRules) walk(r.cssRules, file, parent);
      else if (parent && r.style?.cursor === 'pointer') take(parent, file);
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      walk(sheet.cssRules, (sheet.href || '').split('/').pop());
    } catch {}
  }
  controlSel = [controlSel, ...sels].join(', ');
}
readControlRules();
// afterPress runs fn once his press ends, or now when no button is down:
// a layout change his blur causes (a box that shrinks as it lets go of
// the cursor) waits there.
slk.afterPress = (fn) => {
  if (!pressDown) return fn();
  if (!afterPressRuns.includes(fn)) afterPressRuns.push(fn);
};
// For tools/pagetest: whether his press is on.
slk.pressOn = () => pressDown;
// A press whose element was taken out of the page between its
// pointerdown and its click, even if it was put back, is refused (its
// aim's detached): at its release (actEnded), for a mouse's gets no
// click from Chrome, and at a finger's click, which comes after its
// pointerup on what lies there now (aimed, offAim).
// The element at a tap's point (its aim's under) is watched the same way,
// for a click that comes on it (aimed).
new MutationObserver((records) => {
  const gone = (el) => records.some((r) => [...r.removedNodes].some((n) => n === el || n.contains?.(el)));
  const on = pressAim?.on;
  if (on && !pressAim.detached && gone(on)) pressAim.detached = true;
  if (pressAim?.under && !pressAim.underGone && gone(pressAim.under)) pressAim.underGone = true;
  // A Space's control taken out and put back under the key (what the
  // marks draw on a message, at a redraw of them) gets no click at its
  // keyup.
  if (keyAim?.el && !keyAim.detached && gone(keyAim.el)) keyAim.detached = true;
}).observe(document.documentElement, { subtree: true, childList: true });
// A pointercancel (a touch that turns into a scroll) ends his press as
// the window's blur does: it and its act are gone, and nothing waits on
// them (a key dropped in it, its click).
ownAdd.call(window, 'pointercancel', (e) => {
  if (!trusted(e)) return;
  if (otherPointers.has(e.pointerId)) otherPointers.delete(e.pointerId);
  else if (pressDown && e.pointerId === pressPointer) pressGone();
}, true);
// His window losing the focus, the page hidden, a pointercancel, his
// pointer moving with no button down, another pointer pressed or his own
// pressed again with no pointerup between (gate) ends his
// press and its act: it lands where its down left the cursor, judged
// now, as when a key ends it (keyEndsPress), and its release and its
// click, if they come here, land nothing (cutPress). No keyup of a key
// dropped in it comes here.
const pressGone = () => {
  pressEnds();
  pressUpAt = -Infinity;
  droppedKey = '';
  spaceDue = null;
  // A press a key let go on (a button's): its release and click land
  // nothing.
  if (pressGoesOn) {
    pressGoesOn = null;
    cutPress = true;
  }
  const p = act?.kind === 'press' && !act.released && !act.closed ? act : null;
  if (!p) return;
  cutPress = true;
  if (p.admitted) {
    // Its end, inside it (slk.inAct).
    if (window.event) actOfEvent.set(window.event, p);
    endPress(p, 'gone');
  }
  closeAct(p, { judged: true });
};
// escapeCutsPress ends the press Escape came in, as pressGone does, also
// after its release while its click is still to come: nothing of it lands.
function escapeCutsPress() {
  const p = act?.kind === 'press' && !act.closed ? act : null;
  pressGone();
  if (!p || p.closed) return;
  cutPress = true;
  if (p.admitted) endPress(p, 'gone');
  closeAct(p, { judged: true });
}
ownAdd.call(window, 'blur', (e) => trusted(e) && e.target === window && pressGone());
ownAdd.call(document, 'visibilitychange', (e) => trusted(e) && document.hidden && pressGone());
slk.acting = (el) => {
  const c = el?.closest?.(controlSel);
  return c && c !== document.body && c !== document.documentElement ? c : null;
};
// identity names an acting control by what it would do and the words the
// reader reads on it: what it belongs to (a message with its place, or
// what the part it is in was opened or drawn for: a layer's message, the
// Claude Code panel's thread; a row by its key, a layer or a column by
// its id), everything it carries
// that its handler reads (its data-* attributes, its link, its name and
// type), whether it is pressed or current, and its label. Two controls
// that would do the same thing are the same control; one slk drew again
// in its place with another meaning is not. A key cap on it (<kbd>) is
// no part of its label: the page turns a question's caps as the cursor
// moves through its buttons, and the button does the same. Nor is its
// "Sending" (.busy): a press on its way is the same button. Nor is how
// long a running turn has worked (.sp-took), which the page writes in the
// turn's line each second (session.js, countTurn). The keys'
// place (keyboardAt) and the click guard both name controls with it, and
// '' is no control.
const textOf = (el) => {
  if (!el.querySelector('kbd, .busy, .sp-took')) return el.textContent || '';
  const c = el.cloneNode(true);
  for (const k of c.querySelectorAll('kbd, .busy, .sp-took')) k.remove();
  return c.textContent || '';
};
slk.identity = (el) => {
  if (!el || el === document.body || el === document.documentElement) return '';
  const own = [];
  const msg = el.closest('article.msg');
  if (msg) own.push(`msg ${msg.id} ${slk.place(msg)}`);
  else if (el.closest('[data-of]')) own.push(`of ${el.closest('[data-of]').dataset.of}`);
  const row = el.parentElement?.closest('[data-key]');
  if (row && row !== msg) own.push(`row ${row.dataset.key}`);
  const at = el.parentElement?.closest('[id]');
  if (at && at !== msg) own.push(`in ${at.id}`);
  const data = Object.entries(el.dataset).filter(([k]) => !['was', 'keys'].includes(k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}=${v}`);
  const href = el.getAttribute('href') || '';
  const state = ['aria-pressed', 'aria-current', 'aria-checked', 'aria-expanded'].map((a) => el.getAttribute(a)).filter(Boolean);
  if (el.classList.contains('mine')) state.push('mine');
  const label = (el.getAttribute('aria-label') || el.title || textOf(el)).trim().replace(/\s+/g, ' ').slice(0, 80);
  return JSON.stringify([own, el.tagName.toLowerCase(), el.id || '', el.getAttribute('name') || '', el.getAttribute('type') || '', data, href, state, label]);
};
// reading names what a part of the page says and offers, as the reader
// reads it: its words (without key caps, as identity) and its controls,
// each by its identity. What he
// typed or picked in its fields is no part of it (a field's value is not
// its text). A form's fields name their step with it (forms.js): Submit
// acts on the whole step, so a step whose words or controls changed
// anywhere is another place.
slk.reading = (el) => JSON.stringify([textOf(el).replace(/\s+/g, ' ').trim(), [...el.querySelectorAll(controlSel)].map(slk.identity)]);

// The stack every toast shows in (toasts.js, and pinned.js for a pinned
// move's): made here, before the scripts that fill it load. One polite
// live region, so a toast put in it is read aloud once.
const toastStack = document.createElement('div');
toastStack.id = 'toasts';
toastStack.setAttribute('role', 'region');
toastStack.setAttribute('aria-label', 'Notifications');
toastStack.setAttribute('aria-live', 'polite');
document.body.append(toastStack);


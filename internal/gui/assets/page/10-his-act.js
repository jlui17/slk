// The page's core, loaded before every other script. Each feature is its
// own script file (box.js, select.js, ...) that registers on `slk`:
//
//   slk.part(name, apply)  shows a part of the page slk renders
//   slk.action({...})      an action: its button on a message, its key,
//                          when it applies, and what it does
//   slk.key(keys, fn, h)   a key of the page's own (j, k, g g, ...)
//   slk.mode({...})        a state that has keys of its own (writing)
//   slk.layer({...})       something over the page that takes the keys
//                          while open; row(), if it has rows, its
//                          keyboard's row by its own state
//   slk.ask({...})         a question, as every question asks (ask.js)
//
// An action, a key or a mode that names a group ({ group: 'Move' }) is
// listed in All keys (allkeys.js) under it.
//   slk.marks.push({...})  something the page draws on the messages,
//                          taken off before a swap and put back after
//
// The page sends slk actions, never keys, and keeps no state of its own
// but its scroll, its selection and what is typed in its box.
// ---------- The reader's input, ahead of everything ----------

// A key or a press acts only where the reader's own last input left the
// keys (chosen, below, "The keys go where the reader chose"). What makes
// that hold whatever a script does sits here, before any other listener
// is added: the one test of the reader's own input (trusted), the act
// each of his inputs belongs to, the gate that lets an act's events
// through or stops them, and the end of each of its events.

// trusted says whether e is the reader's own input: the browser made it,
// no script. Nothing else in the page asks (tools/pagetest/static.mjs).
function trusted(e) {
  return e.isTrusted;
}

// An act is one input of the reader's and everything the browser does for
// it: a key, with its typing, its paste and the click Enter or Space makes
// on a button; a press, with its mouse events and clicks, and the presses
// of one multi-click; a drop; a move of the pointer (it moves a list's row
// under it). An event starts an act when it is one of its kind's starts
// and no open act takes it; keyup and the wheel alone start none, and a
// modifier alone (modifierKeys: its keydown and keyup) is no event of any
// act, nor a repeat while his button is down (the gate). Text
// that comes with no keydown or beforeinput the page saw (dictation, an
// IME's commit) starts an act at its input: the browser sends it only
// for the reader. A file picked fires a plain input event (no
// InputEvent), which starts none.
// An act ends at the first of: the next act, slk's data applied
// (slk.watchTyping), the cursor, the selection, the keyboard's column or
// a list's row moved outside it (slk.may), and actBackstop ms (a press's
// counted from its release).
// An act has two places that count: its start, where the gate admits or
// refuses it (admit), and its end, where it lands, once (judgeEnd): after
// its last event and what that event's handlers and the browser's own
// focus steps did (a press's, after its click, or its mouseup when none
// comes). A place in the middle (after a blur, at mousedown's focus step,
// before a layer opens) is never judged.
const actKinds = {
  // Each event of a composition (an IME's text, which comes with no
  // keydown of its own) starts an act too: one that lasts past the act's
  // backstop is asked again at each step.
  key: { starts: ['keydown', 'beforeinput', 'input', 'paste', 'compositionstart', 'compositionupdate', 'compositionend'], with: ['keypress', 'beforeinput', 'input', 'paste', 'cut', 'copy', 'compositionstart', 'compositionupdate', 'compositionend', 'change', 'submit', 'click', 'keyup'] },
  press: { starts: ['pointerdown', 'mousedown', 'click', 'auxclick', 'contextmenu'], with: ['mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'mouseover', 'mousemove', 'beforeinput', 'input', 'change', 'submit', 'keyup'] },
  drop: { starts: ['drop'], with: ['beforeinput', 'input', 'change'] },
  hover: { starts: ['mouseover', 'mousemove'], with: ['mouseover', 'mousemove'] },
  // A select's choice, made in the browser's own list.
  choose: { starts: ['change'], with: ['input'] },
};
const actBackstop = 100; // ms
const multiClick = { ms: 500, px: 4 }; // a press this near the last one is its next click
const actTypes = new Set(Object.values(actKinds).flatMap((k) => [...k.starts, ...k.with]));
// The browser's own focus move for an input (Tab, a press on a field) is
// part of its act, and so is what a listener on it does (a list that
// closes when its field loses the cursor).
const focusTypes = new Set(['focusin', 'focusout', 'focus', 'blur']);
let act = null; // the reader's open act: { kind, at, x, y, admitted, closed, moving, backstop, aim, refused }
let lastAct = null; // the last act of his that is no hover: a press's late click takes it again (pressClickAgain)
const actOfEvent = new WeakMap(); // an event of the reader's -> its act
let mouseAt = ''; // where the last mouse event was, 'x,y'

// takes says whether a, the open act, takes e as one of its events.
function takes(a, e) {
  if (!a || a.closed) return false;
  // A select's change is an act of its own (its list is the browser's).
  if (e.type === 'change' && e.target?.tagName === 'SELECT') return false;
  if (a.kind === 'press' && e.type === 'pointerdown') return e.timeStamp - a.at < multiClick.ms && Math.abs(e.clientX - a.x) <= multiClick.px && Math.abs(e.clientY - a.y) <= multiClick.px;
  // Once its end is judged, what comes after is no event of it (a move of
  // the pointer after a click is a hover of its own); a press's next
  // click, above, still is.
  return !a.judged && actKinds[a.kind].with.includes(e.type);
}
const kindStarted = (e) => (e.type === 'change' ? (e.target?.tagName === 'SELECT' ? 'choose' : null) : e.type === 'input' && !(e instanceof InputEvent) ? null : Object.keys(actKinds).find((k) => actKinds[k].starts.includes(e.type)) || null);

// closeAct ends the open act (or a, if it is the open one). With
// judged, for the next act and slk's data, its end is judged first if it
// is still due: they come after its end, whenever the task for it would
// have run. Anything else that ends it (its backstop, a mover outside it,
// a refused click) writes no landing: the next act is judged against
// what came after.
function closeAct(a = act, { judged = false } = {}) {
  if (!a || a !== act || a.closed) return;
  if (endDue === a) {
    endDue = null;
    if (judged) judgeEnd(a);
  }
  a.closed = true;
  clearTimeout(a.backstop);
}
// selectWas is each select's value as the reader last let it be: its
// value when it took the cursor or a press, or after an admitted change.
const selectWas = new WeakMap();
for (const type of ['focusin', 'pointerdown']) {
  addEventListener(type, (e) => {
    if (e.target?.tagName === 'SELECT' && !selectWas.has(e.target)) selectWas.set(e.target, e.target.value);
  }, true);
}
// endDue is the act whose end is judged in the next task of endTask (a
// message channel's, which a hidden page does not throttle as it does a
// timer), judgeDue; a multi-click's next press runs it early, as an input
// can come before that task.
let endDue = null;
const endTask = new MessageChannel();
const judgeDue = () => {
  const a = endDue;
  endDue = null;
  if (a) judgeEnd(a);
};
endTask.port1.onmessage = judgeDue;
// windowNow is the window's size and zoom: a page drawn again for a
// change of it between an act's end event and its task is no act of his.
const windowNow = () => `${innerWidth}x${innerHeight}@${devicePixelRatio}/${visualViewport?.scale ?? 1}`;
function endLater(a) {
  if (endDue === a) return;
  endDue = a;
  a.endWindow = windowNow();
  endTask.port2.postMessage(0);
}

// gate is the first listener of every act's event: it opens the act an
// event starts, asks the keys' place whether it may act (admit, "The keys
// go where the reader chose"), and stops every event of an act it may not.
let cutPress = false; // a key ended the press whose button is still down: its release and click land nothing
let cutWaited = null; // the press his keys' wait stopped whose click cutPress takes (waitedEnd judges it there)
let downJudged = { no: 0, ok: false }; // the last pointerdown at the gate's decision: its number among the presses, and whether it was admitted
let pressGoesOn = null; // the press a key came during whose down moved nothing (a button): it goes on at its release
let droppedKey = ''; // the code of the key dropped during a press over a layer: its keyup goes with it
let spaceDue = null; // the key act of a Space on a control, until its keyup (Space clicks there)
let keyDown = null; // the last keydown that was no repeat: the key a repeat is held from
const releaseTypes = new Set(['pointerup', 'mouseup', 'click', 'dblclick', 'auxclick']);
// A modifier alone is no act: its keydown and keyup start none and end
// none, in a press or not, and no listener of the page sees them (the
// gate stops them), so no layer's own keys close it or move its cursor.
// The key it modifies is the act. modifierAlone is the page's one test of
// it, and modifierKeys its one list of modifier names: the UI Events
// list of modifier keys, with OS, the old name of Meta (static.mjs).
const modifierKeys = new Set(['Alt', 'AltGraph', 'CapsLock', 'Control', 'Fn', 'FnLock', 'Hyper', 'Meta', 'NumLock', 'OS', 'ScrollLock', 'Shift', 'Super', 'Symbol', 'SymbolLock']);
// A key the browser gives no name ('' or 'Unidentified': Chrome's for a
// key it does not know, such as one sent as OS) is no act the same way:
// the page cannot know what key it was, and no key of slk's is bound to
// one. unnamedKeys is its one list; 'Dead' and 'Process' are composition
// (gate, composing).
const unnamedKeys = new Set(['', 'Unidentified']);
const modifierAlone = (e) => (e.type === 'keydown' || e.type === 'keyup') && (modifierKeys.has(e.key) || unnamedKeys.has(e.key));
// pressDown: his press is on, from his pointerdown to its end: the
// click, auxclick or contextmenu that follows its pointerup, or, when none
// comes (what he pressed went away under the button, a drag onto
// something else, two fingers), the press's own end a moment after its
// pointerup (pressEndsUnclicked); a move of his pointer with no button
// down (its release came over a frame or outside the window); or a
// pointercancel, the window's blur or the page hidden (pressGone). A new
// pointerdown of the same pointer is a new press, and
// what waited for the old one's end waits for its. One press at a time:
// another pointer's pointerdown during it (a second finger, a touch while
// the mouse is down) ends it as the window's blur does (pressGone), and
// that pointer is swallowed (otherPointers), every event of it to its
// click, saying so.
// What his press's focus or blur would redraw (a box taking or letting go
// of the cursor) waits for that end (slk.afterPress), in the task after
// it, so nothing he pressed moves under the pointer before its click.
let pressDown = false;
let pressPointer = null; // the pointerId of his press
let pressUpSeen = false; // its pointerup came: its click, auxclick or contextmenu ends it
let pressType = ''; // its pointerType
let pressDownAt = 0; // its pointerdown's time
let pressPath = []; // what he pressed last and all that held it then, inmost first
let pressUpAt = -Infinity; // its pointerup's time, from that pointerup to the first frame after it (heldScroll)
let pressCount = 0; // the presses so far: a press's own end is for it alone
const otherPointers = new Set(); // the pointerIds swallowed, from their pointerdown to their click, their pointercancel or their next press
const afterPressRuns = [];
function pressEnds() {
  pressUpSeen = false;
  if (!pressDown) return;
  pressDown = false;
  setTimeout(() => {
    if (pressDown) return;
    for (const fn of afterPressRuns.splice(0)) fn();
  });
}
// pressEndsUnclicked: the press e is the pointerup of ends by itself
// when no click, auxclick or contextmenu followed it: a mouse's and a
// pen's come in the pointerup's own task, so it ends in the next one; a
// touch's come in an input event of their own, after the touchend, 1 to
// 4 tasks later in Chrome (under 1 ms), so it ends at the act's backstop,
// as the tap's act does. That end only lets go of what waits for it
// (slk.afterPress, a dropped key): a click that comes later still is the
// press's own, known by its pointer (swallowClick, otherPointers), and
// does what it does when it comes at once.
function pressEndsUnclicked(e) {
  const n = pressCount;
  setTimeout(() => {
    if (pressDown && pressUpSeen && pressCount === n) pressEnds();
  }, e.pointerType === 'touch' ? actBackstop : 0);
}
const finishClick = () => slk.toast('Finish the click first.');

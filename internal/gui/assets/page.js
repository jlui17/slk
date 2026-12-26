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
// ---------- Keys typed on after his box closed ----------
//
// He types in a text field, and something that is not his own act takes
// the cursor out of every text field (slk's commit disabled, hid or
// removed the field, or moved the cursor; the page did): the letters he
// goes on typing would be page keys where the keyboard then is (e settles
// a thread, f unpins it and stops its session, y allows what a session
// asks). So from there a typing key (typingKey: one character, Space,
// Enter, Backspace, with no Ctrl, Meta or Alt) does nothing for up to
// typedOnMs after the field lost the cursor, while he has not paused:
// while less than typedPauseMs passed since the field lost it, or since
// his key before this one. The key dropped says so in a toast that goes
// by itself, and says it again when the words are no longer on the key
// line. Nothing is held and there is nothing to end: the first key after
// such a pause acts, every key acts once typedOnMs passed, whatever his
// rhythm, and so does, at once, any key that is no typing (Esc, an arrow,
// a chord) and any press.
// wasTyping: his last key typed into a text field, and he has not left
// the field himself. He leaves it by an act of his that began with the
// cursor in a field and ended with it in none (actEnded: Esc, a send
// that closes it), by Enter, Esc or Tab in the field (what closes it
// after them is his own doing), by a press anywhere, and by a move of his
// own that slk commits (slk.watchTyping, hisMove). A field the page draws
// again with the cursor put back in it (a form's next gen) he never
// left: only a cursor in no text field counts. It is set only by typing
// in a field: a key pressed anywhere else acts at once, whatever slk
// moved (tools/pagetest/box-closed-while-typing.mjs).
let wasTyping = false;
// When the cursor left that field for no field (noteFieldLost); null
// while a text field has it.
let lostAt = null;
let lastKeyAt = -Infinity; // his last keydown (no modifier alone)
const typedPauseMs = 1000;
const typedOnMs = 3000;
const typedOnWords = 'The box closed while you were typing. Those keys did nothing.';
const droppedTyped = new Set(); // the codes of the keys dropped, until their keyup
const typingKey = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && ([...e.key].length === 1 || e.key === 'Enter' || e.key === 'Backspace');
// cursorInField: the cursor is in a text field that takes text.
const cursorInField = () => {
  const a = document.activeElement;
  return !!inField(a) && !a.disabled;
};
// leftField: he left the field himself, or the dropping is over.
function leftField() {
  wasTyping = false;
  lostAt = null;
}
// noteFieldLost stamps the moment the field he was typing in lost the
// cursor: after every change of the page (the observer under
// giveFocusBack) and after a commit's apply (slk.watchTyping).
function noteFieldLost() {
  if (!wasTyping) return;
  if (cursorInField()) lostAt = null;
  else if (lostAt === null) lostAt = performance.now();
}
// typedOn says whether keydown e is dropped as one typed on after his
// field lost the cursor, and keeps wasTyping for the key it lets by.
function typedOn(e) {
  const before = lastKeyAt;
  lastKeyAt = e.timeStamp;
  const field = cursorInField();
  if (wasTyping && !field) {
    // No change of the page was seen taking the cursor (a script moved
    // it): it left since his key before this one.
    if (lostAt === null) lostAt = before;
    const since = e.timeStamp - lostAt;
    if (typingKey(e) && since < typedOnMs && (since < typedPauseMs || e.timeStamp - before < typedPauseMs)) {
      if (!slk.saying(typedOnWords)) slk.toast(typedOnWords);
      droppedTyped.add(e.code);
      return true;
    }
    leftField();
    return false;
  }
  lostAt = null;
  if (!field) return false;
  // An Enter that starts a new line is typing: Shift+Enter, and a plain
  // Enter in a message box where he set it to start one (enterkey.js).
  if ((typingKey(e) && (e.key !== 'Enter' || e.shiftKey || slk.enterKey.startsLine(e))) || e.isComposing || e.key === 'Process') wasTyping = true;
  else if (['Enter', 'Escape', 'Tab'].includes(e.key)) wasTyping = false;
  return false;
}
function gate(e) {
  if (!trusted(e)) return;
  if (modifierAlone(e)) {
    e.stopImmediatePropagation();
    return;
  }
  // Before the press changes the act, as the events still to come would
  // have seen it.
  if (e.type === 'pointerdown') scrollsSeen(e.timeStamp);
  // A key typed on after his box closed does nothing, and its keyup goes
  // with it; a press ends that at once.
  if (e.type === 'pointerdown') leftField();
  if ((e.type === 'keydown' && typedOn(e)) || (e.type === 'keyup' && droppedTyped.delete(e.code))) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  if (otherPointers.has(e.pointerId)) {
    if (e.type === 'pointerdown' && !pressDown) otherPointers.delete(e.pointerId);
    else {
      if (['click', 'auxclick', 'contextmenu'].includes(e.type)) otherPointers.delete(e.pointerId);
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
  }
  if (e.type === 'pointerdown' && pressDown && e.pointerId !== pressPointer) {
    pressGone();
    otherPointers.add(e.pointerId);
    e.preventDefault();
    e.stopImmediatePropagation();
    finishClick();
    return;
  }
  // The same pointer down again with no pointerup between (one the page
  // never got): its press ends here, as at the window's blur, and this
  // is a new one.
  if (e.type === 'pointerdown' && pressDown) pressGone();
  if (e.type === 'pointerdown') {
    pressUpSeen = false;
    pressDown = true;
    pressPointer = e.pointerId;
    pressType = e.pointerType;
    pressDownAt = e.timeStamp;
    pressPath = e.composedPath();
    pressUpAt = -Infinity;
    pressCount++;
  } else if (e.type === 'pointerup') {
    pressUpSeen = pressDown;
    if (pressDown) {
      pressEndsUnclicked(e);
      pressReleased(e);
    }
  } else if (pressUpSeen && ['click', 'auxclick', 'contextmenu'].includes(e.type)) pressEnds();
  // His mouse or pen moving with no button down while his press is on:
  // its release never reached the page (he let go over a frame, or
  // outside the window). The press is gone, as at the window's blur.
  else if (e.type === 'mousemove' && pressDown && !pressUpSeen && pressType !== 'touch' && !e.buttons) pressGone();
  // Escape during a press (his button down, or a tap's click still to
  // come) cuts it: its release and its click land nothing, and Escape is
  // his next act, as with no press: it closes the top layer at its
  // keydown, as Slack's dialog does, so the release lands on nothing.
  if (e.type === 'keydown' && e.key === 'Escape' && !e.repeat && pressDown) escapeCutsPress();
  // A key dropped during a press: its next keydown is a new key, and its
  // keyup is its own.
  if (e.type === 'keydown' && !e.repeat && droppedKey && e.code === droppedKey) droppedKey = '';
  if (e.type === 'keydown' && !e.repeat) {
    spaceDue = null;
    keyDown = e;
  }
  // A key held since before his press repeats while the button is down:
  // a repeat ends nothing and cuts nothing, and the press lands at its
  // release.
  if (e.type === 'keydown' && e.repeat && act?.kind === 'press' && !act.released && !act.closed) {
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  // A key during a press that began with a layer open (overLayer), while
  // his button is down or after its release until its click or its own
  // end (pressDown: a tap's click comes after a busy touchend), is
  // dropped: the press lands as its release and click do (by the layer's
  // outsidePress row outside it, by the layer inside it), and the key
  // answers no layer and acts nowhere. Its keyup goes with
  // it. The toast that says so waits for the press's end: one while the
  // button is down would move the key line under his pointer.
  if (e.type === 'keydown' && act?.kind === 'press' && act.overLayer && (!act.released || pressDown) && !act.closed) {
    e.preventDefault();
    e.stopImmediatePropagation();
    droppedKey = e.code;
    slk.afterPress(finishClick);
    return;
  }
  if (e.type === 'keyup' && droppedKey && e.code === droppedKey) {
    droppedKey = '';
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  // A Space whose act slk's commit ended (watchTyping) is still his press
  // until its keyup, and judged there as in its act (aimed): its control
  // drawn again or changed since the keydown, it is refused, its click
  // with it. One whose keydown acted already (a question's answer or its
  // dismissal, which take their own button out) has no click left
  // (spaceActed), whatever it sent.
  if (e.type === 'keyup' && spaceDue && e.code === 'Space') {
    const k = spaceDue;
    spaceDue = null;
    if (k.closed && !k.refused && !spaceActed(k) && spaceOff(k.aim)) {
      refuse(k);
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
  }
  if (e.type === 'mouseover' || e.type === 'mousemove') {
    // A mouse event at the pointer's last place is no move of the
    // reader's: Chrome sends them at a pointer at rest when the page
    // redraws under it.
    const at = `${e.clientX},${e.clientY}`;
    const moved = mouseAt !== '' && at !== mouseAt;
    mouseAt = at;
    if (!moved) return;
  }
  // A key while his button is down (a modifier alone and a repeat are no
  // act, above) ended
  // the press's landing (keyEndsPress): its release and its click land
  // nothing more. A press that goes on is the open act again at its
  // release.
  const release = releaseTypes.has(e.type) && (e.detail > 0 || e.type.endsWith('up'));
  if (e.type === 'pointerdown') {
    cutPress = false;
    cutWaited = null;
    pressGoesOn = null;
  } else if (pressGoesOn && release) {
    const p = pressGoesOn;
    pressGoesOn = null;
    if (act !== p) {
      closeAct(act, { judged: true });
      act = p;
      p.closed = false;
    }
  }
  // A touch's mousedown comes after its pointerup and is its release's
  // too: a mouse's comes after a pointerdown, which ends the cut.
  if (cutPress && (release || e.type === 'mousedown')) {
    if (e.type === 'click' || e.type === 'auxclick') {
      cutPress = false;
      const w = cutWaited;
      cutWaited = null;
      if (w) waitedEnd(e, w);
    } else if (cutWaited && (e.type === 'pointerup' || e.type === 'mouseup')) waitedEnd(e, cutWaited);
    e.preventDefault();
    e.stopImmediatePropagation();
    return;
  }
  const again = pressClickAgain(e);
  if (again) {
    if (act !== again) {
      closeAct(act, { judged: true });
      act = again;
    }
    again.closed = false;
    again.judged = false;
    // One that lands off what the press aimed at (another message, or
    // another control) is refused, as at once; one of a press that only
    // closed a layer lands nothing, as at once. Else what slk changed
    // after the backstop judged the press's end is slk's own: the click
    // is admitted again where his keys are now, as an act it starts would
    // be.
    if (again.aim && !again.landsNothing && !again.drags && offAim(e, again.aim)) refuse(again);
    else if (again.admitted && !admit(e, 'press')) again.admitted = false;
  }
  let a = takes(act, e) ? act : null;
  // A multi-click's next press: the end its last release had due, if its
  // task has not run yet, is judged first, before this press is admitted:
  // what that click did is his.
  if (a?.kind === 'press' && e.type === 'pointerdown' && a.released && endDue === a) judgeDue();
  if (!a) {
    const kind = kindStarted(e);
    if (!kind) return;
    if (e.type === 'keydown' && act?.kind === 'press' && !act.released && !act.closed) keyEndsPress(e, act);
    closeAct(act, { judged: true });
    a = act = { kind, at: e.timeStamp, x: e.clientX, y: e.clientY, admitted: false, closed: false, moving: '', movingType: '', movingSince: null, sent: [], backstop: 0, picker: null, row: '', aim: null, refused: false, gen: choice.counter(), keysMovedAt: keysMovedBySlk };
    // A press lasts while the button is down: its backstop counts from
    // its release. One that starts with no button down (a double click's
    // second click after a refused first, the context menu key) is
    // released at its start.
    a.unpressed = kind === 'press' && e.type !== 'pointerdown' && e.type !== 'mousedown';
    a.released = a.unpressed;
    a.overLayer = e.type === 'pointerdown' && !!slk.top();
    // A pointerdown inside the multi-click time and place of the last
    // press is that press's next click, though its act has ended: its aim
    // judges this one (aimed).
    const last = lastAct;
    a.nextClickOf = e.type === 'pointerdown' && last?.kind === 'press' && last.aim && e.timeStamp - last.at < multiClick.ms && Math.abs(e.clientX - last.x) <= multiClick.px && Math.abs(e.clientY - last.y) <= multiClick.px ? last.aim : null;
    if (kind !== 'hover') lastAct = a;
    // The press's pointer and its number among the presses: its click,
    // however late, is known by them (pressClickAgain).
    a.pointerId = e.type === 'pointerdown' ? e.pointerId : null;
    a.pointerType = e.type === 'pointerdown' ? e.pointerType : '';
    a.pressNo = pressCount;
    if (kind !== 'press' || a.unpressed) a.backstop = setTimeout(() => closeAct(a), actBackstop);
    if (e.type === 'pointerdown') pressAim = null;
    a.admitted = admit(e, kind);
    // A press his keys' wait stops (his own request not answered yet) is
    // a press all the same: aimed judges its pointerdown, so on what came
    // under a resting pointer inside the still time it is refused once.
    if (!a.admitted && e.type === 'pointerdown' && choice.chosen()?.waiting) {
      a.waited = true;
      aimed(e, a);
    }
    if (a.admitted) {
      a.from = keyboardAt();
      a.cursorFrom = document.activeElement;
      // His key in a ground field, or his press on a key line hint (a
      // hint is its key) from one: when it lets go of the field (Esc, Enter
      // on a select) and opens nothing, his keys go to the keyboard's
      // column.
      a.keyFromField = (e.type === 'keydown' || (e.type === 'pointerdown' && !!e.target.closest?.('#keyline'))) && inField(a.cursorFrom) && !!columnOf(a.cursorFrom);
      a.tab = e.type === 'keydown' && e.key === 'Tab';
      // His press in the thread or the channel, on anything there but a
      // field (a message, a control, the title, empty ground): the column
      // he pressed in. Empty ground outside them both.
      a.pressedIn = e.type === 'pointerdown' && !inField(e.target) && !e.target.isContentEditable && ['thread', 'channel'].includes(columnOf(e.target)) ? columnOf(e.target) : '';
      a.pressedOn = e.type === 'pointerdown' ? e.target : null;
      // His press outside the layer on top (not on the key line or its
      // keys): when it closes that layer it does nothing else.
      const top = e.type === 'pointerdown' ? slk.top() : null;
      a.outsideOf = top && !top.el?.()?.contains(e.target) && !e.target.closest?.('#keyline') ? top : null;
      a.emptyGround = e.type === 'pointerdown' && !a.pressedIn && !slk.acting(e.target) && !e.target.closest?.('article.msg, input, textarea, select, label, summary') && !e.target.isContentEditable;
      a.picker = pickerAt(document.activeElement);
      a.row = a.picker ? rowName(a.picker) : '';
    }
    // Every act of the reader's is his doing, from its first event (a
    // key and each of its repeats, a press, a paste, a drop, a
    // composition, a click made from the keyboard), even one the gate
    // stops (a moved page): what slk answers late to a request
    // before it does not act (slk.late), and a terminal key from before
    // it is not proven later (choice, W3). One the gate stops while the
    // keys wait for his own request is not: it waits with them
    // ("Opening…").
    if (kind !== 'hover' && (a.admitted || !choice.chosen()?.waiting)) markActed(e);
  }
  actOfEvent.set(e, a);
  // A multi-click's next press holds the button down again: the act ends
  // at its release (the end its last release had due was judged above).
  if (a.kind === 'press' && e.type === 'pointerdown' && a.released) {
    a.gen = choice.counter();
    a.judged = false;
    a.released = false;
    a.unpressed = false;
    a.overLayer = !!slk.top();
    a.clicked = false;
    clearTimeout(a.backstop);
  }
  if (a.kind === 'press' && ['click', 'auxclick', 'contextmenu'].includes(e.type)) a.clicked = true;
  // Where his press's release came, for its end with no click (endPress).
  // A touch's pointerup goes to its pointerdown's element (the touch
  // holds it), wherever that is now: where it lifted is what lies there
  // (liftedOn).
  if (a.kind === 'press' && e.type === 'pointerup') a.up = { on: e.pointerType === 'touch' ? liftedOn(e, a) : e.target, x: e.clientX, y: e.clientY };
  // A finger lifted off its aim (releasedOffAim), or with what it
  // pressed taken out of the page, even if put back (its aim's
  // detached), is refused at its pointerup, as a mouse is at its mouseup:
  // its mousedown, mouseup and click come after it, on what lies there
  // now, and are stopped, so none moves the cursor.
  if (a.kind === 'press' && e.type === 'pointerup' && e.pointerType === 'touch' && a.admitted && !a.refused && !a.landsNothing && a.aim?.on && (a.aim.detached || releasedOffAim(a))) refuse(a);
  if (a.kind === 'press' && !a.released && ['pointerup', 'pointercancel', 'mouseup', 'click'].includes(e.type)) {
    a.released = true;
    a.backstop = setTimeout(() => backstopPress(a), actBackstop);
  }
  if (a.waited) waitedEnd(e, a);
  const ok = a.admitted && !a.refused && ownDown(e) && aimed(e, a);
  if (e.type === 'pointerdown') downJudged = { no: pressCount, ok };
  if (ok) {
    if (e.type === 'change' && e.target?.tagName === 'SELECT') selectWas.set(e.target, e.target.value);
    // A click that acts on a control takes the last refusal's words off
    // the key line (refuse): he clicked again, and it worked. Left to the
    // key line's own time (toasts.js, 4 s) they stood beside a button
    // whose click had run. A click on no control leaves them, and one
    // that is swallowed (landsNothing, a drag's release).
    if (e.type === 'click' && refusalSaid && !a.landsNothing && !a.drags && slk.acting(e.target)) {
      slk.untoast(refusalSaid);
      refusalSaid = '';
    }
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  // A select's refused change puts its value back (a change cannot be
  // cancelled).
  if (e.type === 'change' && selectWas.has(e.target)) e.target.value = selectWas.get(e.target);
  // A refused click, or a key's keyup refused, ends its act: the next
  // press is a new one.
  if (a.refused && (e.type === 'click' || e.type === 'keyup')) closeAct(a);
}

// backstopPress ends press a at its backstop. A finger's tap ends at its
// mouseup and click (actEnded), which Chrome sends after the touchend; a
// busy page sends them later than the backstop, or never (two fingers).
// Its end is judged here then, where his keys are, as the click's would
// be: what it did at its pointerdown (a layer it closed, the cursor given
// back) is his, and what slk does after it is slk's own. Its click, when
// it comes, opens the act again (pressClickAgain).
function backstopPress(a) {
  if (a === act && !a.closed && !a.judged && a.admitted) endPress(a, 'backstop');
  closeAct(a, { judged: true });
}
// pressClickAgain is the press whose backstop ended it when e is its
// click, coming late (a busy page), else null: the act takes it again,
// whole, and it does what it does at once (refused, swallowed, closing a
// layer, acting). Its click of the same pointer, or a touch's mousedown
// and mouseup before it (they have no pointer; no pointerdown came since,
// so they are the tap's), with no act since but a hover (the touch's own
// mouse moves come before its click; his real mouse moving since the
// press began is an act of his, and the click is then one of its own).
// The act's end is judged again at the click, and its
// backstop runs again from there.
let mouseMovedAt = -Infinity; // when his real mouse last moved (not a touch's own mouse events), after the gate's own listeners
function pressClickAgain(e) {
  const a = lastAct;
  if (a?.kind !== 'press' || !a.closed || !a.released || a.unpressed || a.clicked || a.pointerId == null || a.pressNo !== pressCount) return null;
  if (act !== a && (act?.kind !== 'hover' || mouseMovedAt > a.at)) return null;
  const ok = ['click', 'auxclick', 'contextmenu'].includes(e.type) ? e.pointerId === a.pointerId : (e.type === 'mousedown' || e.type === 'mouseup') && pressType === 'touch';
  if (!ok) return null;
  a.backstop = setTimeout(() => backstopPress(a), actBackstop);
  return a;
}
// actEnded runs after the last listener of every act's event and of
// every focus event: while the act is open and was let act, its end is
// judged in the next task (endLater), after whatever else this event
// brings (a press's, once it is released). A keyup comes late, after
// things the act did not do, and writes nothing. In a results field
// (slk.results), typing gives the row back to the text, and any other
// act that moved the row makes it the reader's.
function actEnded(e) {
  if (scrollKeyScrolls(e)) keyHeard(e);
  const a = actOfEvent.get(e) || (focusTypes.has(e.type) && e.target !== window ? act : null);
  if (!a || a !== act || a.closed || !a.admitted || e.type === 'keyup') return;
  // His act began with the cursor in a field and took it out of every
  // field: he left it (wasTyping). A mouse that moves after the field
  // lost the cursor is no leaving.
  if (wasTyping && inField(a.cursorFrom) && !cursorInField()) leftField();
  const p = a.picker;
  if (p && p === pickerAt(document.activeElement)) {
    if (e.type === 'input') p.byText = true;
    else if (rowName(p) !== a.row) p.byText = false;
  }
  // The act's end event: a press's release (its click comes in the same
  // task, before endLater's), or its first event when it began with no
  // button down; a key's keydown, its text coming in the
  // same task (Space on a control: the click it makes on its keyup, when
  // no listener took the Space itself); a
  // drop's, a composition step's or text's input; a select's change.
  // Focus events are never its end.
  if (focusTypes.has(e.type)) return;
  if (e.type === 'mousedown') a.downPrevented = e.defaultPrevented;
  // A press outside the top layer that does nothing else (outsidePress),
  // or that ended a layer whose message was no longer the target
  // (slk.endBy), lands nothing: the cursor stays (its pointerdown's
  // default is prevented, so no mousedown comes to move it), its click is
  // swallowed, and his keys and slk's
  // keyboard column stay where they were. One that closes a question or a
  // field that is a layer acts.
  if (e.type === 'pointerdown' && a.outsideOf && (a.landsNothing || (!a.outsideOf.open() && outsidePress[a.outsideOf.name] !== 'closes it and acts'))) {
    a.closedLayer = true;
    swallowClick = e.pointerId;
    e.preventDefault();
  }
  if (e.type === 'click' && followAfter && !a.closedLayer) {
    followCursor(followAfter);
    followAfter = null;
  }
  // A press in a column that leaves the cursor on the body puts his keys
  // in that column, as a click that selects a message does: the browser
  // let go of his box at its mousedown and the click selected nothing (a
  // press on the title or the empty ground, a drag over the text to copy
  // it, a release off the message or off its author's name), or the
  // control his click took the cursor to gave it up as it acted (the
  // thread's Full screen and Back to the columns, zoom.js).
  if (a.pressedIn && !a.closedLayer && (e.type === 'mouseup' || e.type === 'click') && document.activeElement === document.body) keysToColumn(a.pressedIn);
  // His keys never go to a column the page hides: an act that leaves the
  // cursor on the body while slk's keyboard is on one (the channel, at a
  // width that shows only the thread) puts them in the column that shows.
  // A cover over the channel hides its messages, not its column. A move
  // of the pointer is no act that puts his keys anywhere.
  if (a.kind !== 'hover' && document.activeElement === document.body && !slk.top() && !slk.list?.active() && slk.col && !columnShows(slk.col)) keysToColumn(slk.col.id === 'channel' ? 'thread' : 'channel');
  // A touch's mousedown, mouseup and click come in a task after its
  // pointerup: its end is at them, not at the pointerup. A tap that brings
  // none ends at its backstop.
  if (a.kind === 'press' && !a.unpressed && (!['pointerup', 'pointercancel', 'mouseup', 'click', 'auxclick'].includes(e.type) || (e.type === 'pointerup' && e.pointerType === 'touch'))) return;
  // A Space on a control the browser clicks at its keyup, when no listener
  // took the Space itself, is one act that ends at that click: no event of
  // it before the click ends it (its keypress, its repeats, a blur), so its
  // keyup and its click are judged as the act's own. When no click comes
  // (the control went away or was disabled), its backstop closes it.
  if (a.kind === 'key' && e.type === 'keydown' && e.key === ' ' && !e.defaultPrevented && spaceClicks(a.cursorFrom)) a.endsAtClick = true;
  if (a.endsAtClick && e.type !== 'click') return;
  // A layer his press outside closes as the click acts goes at the click,
  // after what he pressed has acted on what he saw: the list filter's
  // matches, or the rows under a question in a message, move once it goes.
  // The cursor stays where his press put it in the ground (the box he
  // clicked into): the layer's own Esc would give it back to its opener.
  // A question his press itself asked since is another one of the same
  // layer (which): it stays, and the cursor goes in it.
  if (a.closesAtClick?.which && a.closesAtClick.which() !== a.closesWhich) a.closesAtClick = null;
  if (a.closesAtClick?.open() && ['click', 'auxclick', 'contextmenu'].includes(e.type)) {
    const at = document.activeElement;
    cursorKept = at && at !== document.body && !a.closesAtClick.el?.()?.contains(at) ? at : null;
    try {
      closeOf(a.closesAtClick)();
    } finally {
      cursorKept = null;
    }
  }
  // His act that ends with the cursor in a field or on a control of a
  // column (a click into a box, i, a drop, a layer giving the cursor back
  // to a box) puts slk's keyboard in that column. A move of the pointer
  // puts the cursor nowhere; a press follows at its click, after what it
  // pressed has acted (the key line's Esc from a box).
  if (a.kind === 'press' ? !a.closedLayer && ['click', 'auxclick', 'contextmenu'].includes(e.type) : a.kind !== 'hover') followCursor(document.activeElement);
  // Then, with a layer open, the cursor goes inside the top one: his keys
  // landed where his act put them (the menu's control he pressed), and
  // the layer gives the cursor back there when it closes. A field's
  // change is no end: it comes as the cursor leaves the field, while the
  // browser has it on the body on its way to the next (his Tab).
  // His mouse let go where it pressed, on another message or control than
  // the aim's (releasedOffAim), or with what it pressed taken out of the
  // page, even if put back (its aim's detached): Chrome sends no click
  // there, so the press is refused at its mouseup, as that click would be.
  if (a.kind === 'press' && e.type === 'mouseup' && a.pointerType === 'mouse' && !a.refused && !a.landsNothing && !a.drags && a.aim?.on && (a.aim.detached || releasedOffAim(a))) refuse(a);
  if (a.kind === 'press') return endPress(a, ['mouseup', 'click', 'auxclick', 'contextmenu'].includes(e.type) ? 'click' : 'release');
  if (a.kind !== 'hover' && (e.type !== 'change' || e.target?.tagName === 'SELECT')) cursorToTop();
  endLater(a);
}
// endPress is the one end of his press p, however it ends (how): its
// click (or its mouseup), its release with no click to come here (a
// pointerup), its backstop, gone (pressGone), or his key while the button
// is down (keyEndsPress). Ended with no click (gone, a key), it lands
// where its down put the cursor: a layer it would have closed at its
// click stays, and with none open a control or a field of the ground the
// cursor is on takes his keys to its column (followCursor), whatever a
// layer that closed at the pointerdown declared as it gave his keys back
// (the list filter names slk's keyboard column). Then, but at a bare
// release, with a layer open the cursor goes inside the top one, and its
// end is judged: at its click or release in the next task, else now (the
// next act or the close that comes is judged after it).
// tools/pagetest/static.mjs fails on a press's end written elsewhere.
function endPress(p, how) {
  if (how === 'gone' || how === 'key') {
    p.closesAtClick = null;
    if (!slk.top()) followCursor(document.activeElement);
  }
  if (how !== 'release') cursorToTop();
  if (how === 'click' || how === 'release') return endLater(p);
  endDue = p;
  p.endWindow = windowNow();
}
// keyEndsPress: his key e while the button of his press p is down, with
// no layer open at its start (the gate drops a key during a press that
// began over one), ends p's landing, as its release would. Where its down
// left the cursor (a box), or the column it pressed in, is where it
// lands, judged before the key is let act (the gate closes p, judged, as
// for any next act), and the message his click would select is selected
// (slk.pressSelects, the click's own rule); the key is then his next act,
// judged against that, and acts on it, and the release lands nothing
// more. A press whose down moved nothing (the page prevents a button's
// mousedown) goes on: the key is its own act where his keys are, and the
// press's click runs at its release.
function keyEndsPress(e, p) {
  if (p.admitted && p.downPrevented) {
    pressGoesOn = p;
    return;
  }
  cutPress = true;
  if (!p.admitted) return;
  actOfEvent.set(e, p); // what the press's end does is inside it (slk.inAct)
  // The message his click would select, selected as the click would
  // (select.js, slk.pressSelects): the key then acts on it.
  const m = p.pressedOn && slk.pressSelects(p.pressedOn);
  if (m && document.activeElement === document.body) select(m);
  else if (p.pressedIn && document.activeElement === document.body) keysToColumn(p.pressedIn);
  // Its end is due now: the gate's closeAct for the key, next, judges it.
  endPress(p, 'key');
}
// judgeEnd judges act a at its end: where the keys are now is where the
// reader chose (chosen). Where his act left them in a part slk changed
// without him, or in the ground where they were not (a layer of his
// closed over something that changed while it was open), they are there
// all the same: the choice follows them (choice.follows), and the act's
// end is written from there. The one caller of choice.actEnds
// (tools/pagetest/static.mjs). When the window changed size or zoom after
// the act's end event, it judges nothing: the next act is judged against
// what that changed. A move of the pointer puts his keys in no part: one
// that ends with them in another part than it began in (the window's
// height closed the question they were in, as the move's own redraw
// found before the page heard of the size) judges nothing either.
function judgeEnd(a) {
  a.judged = true;
  if (a !== act || a.closed || !a.admitted || a.endWindow !== windowNow()) return;
  const place = keyboardAt();
  if (a.kind === 'hover' && place.focus.part !== a.from.focus.part) return;
  if (!choice.actEnds(a, place) && !a.refused && choice.follows(place)) choice.actEnds(a, place);
}

// Every listener the page adds for an act's event or a focus event is
// run through ends: after it returns, if it was the last one of the
// event's dispatch (it stopped the event, or it listened on window as the
// event bubbled there, or the event does not bubble), actEnded runs.
// The page's own listener on window, added first of the bubbling ones,
// is last when no other is.
const ownAdd = EventTarget.prototype.addEventListener;
const ownRemove = EventTarget.prototype.removeEventListener;
const endsOf = new WeakMap(); // a listener -> it, run through ends
const ends = (e) => {
  if (e.cancelBubble || !e.bubbles || (e.currentTarget === window && e.eventPhase === Event.BUBBLING_PHASE)) actEnded(e);
};
const watched = (type) => actTypes.has(type) || focusTypes.has(type);
EventTarget.prototype.addEventListener = function (type, fn, opts) {
  if (!fn || !watched(type)) return ownAdd.call(this, type, fn, opts);
  let w = endsOf.get(fn);
  if (!w) {
    w = function (e) {
      try {
        return typeof fn === 'function' ? fn.call(this, e) : fn.handleEvent(e);
      } finally {
        ends(e);
      }
    };
    endsOf.set(fn, w);
  }
  return ownAdd.call(this, type, w, opts);
};
EventTarget.prototype.removeEventListener = function (type, fn, opts) {
  return ownRemove.call(this, type, (fn && endsOf.get(fn)) || fn, opts);
};
for (const type of actTypes) ownAdd.call(window, type, gate, true);
ownAdd.call(window, 'pointermove', (e) => {
  if (trusted(e) && e.pointerType === 'mouse') mouseMovedAt = e.timeStamp;
}, { capture: true, passive: true });
for (const type of [...actTypes, ...focusTypes]) ownAdd.call(window, type, actEnded);

const actionRuns = new WeakMap(); // an action of slk.actions -> its run (slk.runAction)
let keyboardCol = document.getElementById('thread'); // slk.col
let supposed = null; // the place slk.supposeKeys asks about, while it asks
const slk = {
  parts: new Map(), // name -> { apply, seen }
  actions: [],
  keys: [],
  modes: [],
  mores: [],
  layers: [],
  marks: [],
  // letsThrough holds, for each part that takes the plain keys ahead
  // of the page (the sidebar, the Claude Code panel, the New thread
  // picker's preview, the Inbox), a function that gives the keys the
  // part leaves to the page while the keyboard is in it, and null while
  // it is not: the list of actions shows a row of Everywhere its key
  // only where pressing the key there runs it (slk.runnable).
  letsThrough: [],

  // Two of the three layout choices: a second column shows from
  // besideFrom (the frame is .wide), and under it a thread takes the
  // channel's place; under listNarrowUnder the channel list is narrower
  // (the frame is .narrow) and Ctrl+B hides it at every width. The third,
  // the box fixed at the bottom of its column, is #compose's place in
  // index.html.
  layout: { besideFrom: 1280, listNarrowUnder: 1000 },

  // part registers the code that shows a part: apply gets the part's
  // HTML parsed, as a DocumentFragment. Parts apply in the order they
  // were registered.
  part(name, apply) {
    this.parts.set(name, { apply, seen: undefined });
  },

  // action registers what an action is: { name, label, hint (its
  // shorter label in the key line, if any), key, icon (the
  // inside of a 16x16 SVG), order (place on the bar and in the key
  // line, and its priority there: the line drops hints from its end
  // until the rest fit), line (its place in the key line when that is
  // not its order), stays (its hint is not one the line drops: keyline),
  // group (in All keys), applies(msg), run(msg) }. msg is the message it acts on, as
  // slk.message gives it, or null with no message selected; an action
  // that needs a message applies to no null. Actions that apply show as
  // buttons on the selected and the hovered message, if they have an
  // icon, and in the key line. Its run is kept apart (actionRuns): only
  // slk.runAction runs it, on the message it acts on then. at:
  // 'everywhere' says it does the same wherever the keyboard is: the list
  // of actions names it once (slk.runnable).
  action(a) {
    // Taken off the action itself, which keeps its getters (a hint that
    // changes with the message).
    actionRuns.set(a, a.run);
    delete a.run;
    this.actions.push(a);
    this.actions.sort((x, y) => x.order - y.order);
  },

  // key registers a key of the page's own: keys like ['j', 'ArrowDown'],
  // or a chord 'g g'; fn runs when no field has the cursor. help, if
  // given, is { label, group } for All keys, and for the list of actions
  // (slk.runnable) applies(), when the key does nothing in some states,
  // at: 'everywhere', when it does the same wherever the keyboard is,
  // and inActions, its words there when they are not the label's. A
  // getter in help stays one, as an action's does (Ctrl+B's label).
  key(keys, fn, help = {}) {
    this.keys.push(Object.defineProperties({ keys: [].concat(keys), fn }, Object.getOwnPropertyDescriptors(help)));
  },

  // more registers what else can run in a place, beyond its keys on the
  // key line: fn(place) is its rows there, [{ label, run, keys, same }], for a
  // place of slk.columns.places() or 'everywhere'. A menu's items, a
  // button with no key of its own. The list of actions shows them
  // (slk.runnable).
  more(fn) {
    this.mores.push(fn);
  },

  // mode registers a state with keys of its own, { active(), hints(),
  // group, all() }: while it is active the key line shows its hints only.
  // A mode with a group has its keys listed in All keys: all() when it
  // has one (every key, whatever the state), else hints(), which must
  // then answer while it is not active. With ahead it is asked before
  // the modes registered earlier (the picker's, over the view in its
  // middle column). With keepsEsc the Esc that ends its line is never
  // dropped for room (keyline).
  mode(m) {
    if (m.ahead) this.modes.unshift(m);
    else this.modes.push(m);
    return m;
  },

  // layer registers something that takes the keys while it is open, { name,
  // label, rank, open(), el() or drawsNothing, mode, target(), close(),
  // inPlace, repeats }: a menu, a picker, a panel over the page, the image
  // viewer, and each kind of question (slk.ask registers those). label names
  // it in a sentence ("the emoji picker"). Keys go to
  // the open layer of the highest rank (top) and to nothing under it: its
  // own keydown listener begins with `if (slk.top() !== layer) return`, and
  // no key of the page's own, nor any other layer's, runs while it is open.
  // el is what it draws: Tab and Shift+Tab stay inside it. A layer that
  // draws nothing but its key line (the wait for a mark letter) has no el
  // and says drawsNothing: the cursor stays where it was when it opened, Tab
  // does nothing, and its key line is its prompt. A layer of rank menu is a
  // menu: a click outside its el closes it (close) and does nothing else,
  // but for one drawn in its place (inPlace), where a click elsewhere is
  // the reader's next act. repeats names its keys that move, which act on while held (every
  // other held key acts once; see Keys below). mode, if
  // given, is its key line, ahead of any other mode's. target, for a
  // layer opened for a message, is that message: the layer ends (close)
  // once it is no longer the target (target.js), and while it is on top
  // only that message has its bar (select.js). lettersArriveLater says its
  // lettered controls arrive after it opened, and every key it does not
  // claim does nothing (samePlace).
  layer(l) {
    this.layers.push(l);
    return l;
  },
  // The ranks, lowest first: what is drawn over a thing ranks above it.
  rank: { question: 1, menu: 2, panel: 3, sheet: 4, viewer: 5 },
  // keepField makes layer, whose keys are field's in panel, take the keys
  // while the cursor is out of panel too: Esc runs close, and any other
  // key puts the cursor back in field, as a click there would.
  keepField(layer, panel, field, close) {
    addEventListener('keydown', (e) => {
      if (slk.top() !== layer || e.isComposing || e.metaKey || panel.contains(document.activeElement)) return;
      if (e.key === 'Tab') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') close();
      else slk.cursor(field);
      slk.keyline();
    }, true);
  },
  // top is the open layer the keys go to, null when none is open.
  top() {
    let t = null;
    for (const l of this.layers) if ((!t || l.rank >= t.rank) && l.open()) t = l;
    return t;
  },

  // col is the messages the keyboard is in: the thread's (#thread) or,
  // when slk shows a conversation, the channel's (#channel, channel.js).
  // j, k, Enter and i act there. Only select.js moves it. While
  // slk.supposeKeys asks about a column of messages, it is that column.
  get col() {
    if (!supposed) return keyboardCol;
    // The panel's keys are over the thread, the preview's over the
    // conversation (session.js and picker.js, enter).
    return supposed.nodeType ? supposed : supposed === 'session' ? thread : supposed === 'preview' ? channel : keyboardCol;
  },
  set col(el) {
    keyboardCol = el;
  },

  // where is the column msg is in, or the keyboard's with no msg:
  // 'channel' or 'thread'.
  where(msg) {
    return (msg?.col || this.col)?.id === 'channel' ? 'channel' : 'thread';
  },

  // message is a message element as actions see it: { el, id, ts, own,
  // pending, place, col }. id is the element's ("m-<ts>" in the thread,
  // "c-<ts>" in the channel), place what its column shows (slk.place),
  // col its column (#thread or #channel). An action that outlives a swap
  // keeps it, and finds its message again with slk.find.
  message(el) {
    if (!el) return null;
    return {
      el, id: el.id, ts: el.id.slice(2), own: el.classList.contains('own'), pending: el.classList.contains('pending'),
      place: this.place(el), col: el.closest('.stream-in'),
    };
  },

  // place names what el's column shows, its workspace and its thread or
  // conversation ("T1 C1/1.0", "T1 C1/"): a message is the same message
  // while its id and its place are.
  place(el) {
    const d = el?.closest('.msgs')?.dataset || {};
    return `${d.team || ''} ${d.thread || ''}`;
  },

  // find is msg's message as the page shows it now, or null once it has
  // left its thread or conversation.
  find(msg) {
    const el = msg && document.getElementById(msg.id);
    return el && this.place(el) === msg.place ? this.message(el) : null;
  },

  // target is what an action on msg (or on the keyboard's column, with
  // no msg) names, so slk can refuse it when it no longer shows it: a
  // thread, or a conversation with no thread.
  target(msg) {
    const [team, where] = (msg ? msg.place : this.place(this.col.firstElementChild)).split(' ');
    const [channel, thread] = (where || '/').split('/');
    return { team, channel, thread, message: msg?.ts || '' };
  },

  // post sends slk an action, { type, id, ...target, ...its own fields },
  // and answers { status, text }, or null when slk did not answer. Every
  // late arrival that answers its type (slk.late) gets the request's
  // token, taken as it is sent, for slk's answer, and every watcher
  // (slk.posted) sees the action and its answer.
  //
  // A request goes only for the reader: while his own key or click is
  // handled, or with since, the live token of his request it follows (it
  // is then the request's token). Only the types slk lists as posted with
  // no act behind them (postedAlone, internal/gui/actions.go, which the
  // page's template carries) go without; any other is refused here, as a
  // fault of the page's, and slk never hears of it. after is a promise the
  // request waits for, taken now and sent once that settles; keepalive
  // sends it as the page goes away. on is what the reader pressed to
  // send it, when that is not what his key or click landed on, and null
  // for a sender that says the wait itself (pending.js).
  post(action, { since = null, after = null, keepalive = false, field = null, on } = {}) {
    if (onAMessage.has(action.type) && !shownMessage(action)) {
      return Promise.resolve({ status: 0, text: 'That names no message the page shows, so nothing was sent.' });
    }
    if (!postedAlone.has(action.type) && !slk.mayWrite(action.type, since)) {
      return Promise.resolve({ status: 0, text: 'The page sends this only for your own key or click.' });
    }
    // stream.js. A write the page makes as it goes away still goes: a
    // reload closes the stream before pagehide, and the draft it carries
    // would be lost; with slk really gone the browser drops it.
    if (!keepalive && slk.streamDown()) return Promise.resolve({ status: 0, text: slk.streamDownText });
    const token = slk.inAct() ? mintToken(true) : since || actedToken;
    const moving = movesPlace(action);
    // Whether it may move slk's place: a commit of the request that moves
    // it is his only then (choice, W2 and W6).
    // by is the act of his that sent it (one sent on the live ticket of
    // his last act is that act's).
    const by = slk.inAct() || (since && !since.acted()) ? act : null;
    // The one send guard (retargeted): the first send or reply from a box
    // (field: the box it reads, wherever the cursor is, its Send too)
    // whose thread or conversation slk changed with no press of his is not
    // sent, once. The box says so in its own note and keeps its text; the
    // Claude Code panel's box, whose words go to the session of the
    // thread shown, says so where it says every refusal (session.js).
    if (sendTypes.has(action.type) && field && retargeted.has(field)) {
      retargeted.delete(field);
      const to = writesToNamed.get(field)?.() || boxNow(field);
      return Promise.resolve({ status: 0, text: `Not sent: this box now ${{ reply: 'replies', send: 'sends' }[action.type] || 'writes'} to ${to}. ${act?.kind === 'key' ? `Press ${slk.enterKey.word()} again to send.` : 'Click Send again.'}` });
    }
    const { team, channel, thread, message, mentioned } = action;
    const view = action.view || (action.type === 'jump' && channel === threadsViewID ? 'threads' : '');
    const slash = slashText.test(action.text || '');
    const named = { type: action.type, team, channel, thread, message, mentioned, view, slash };
    sentRequests.set(action.id, { moves: moving, type: action.type, from: slk.inAct() && act?.from ? columnOfPart(act.from.focus.part) : '', by, named });
    if (sentRequests.size > 256) sentRequests.delete(sentRequests.keys().next().value);
    // A request slk marks as moving the keys, sent by the reader's act:
    // the keys wait for slk's answer to it (chosen).
    if (slk.inAct() && moving) {
      act.moving = action.id;
      act.movingType = action.type;
      act.movingSince = token;
      // The key line names the wait from this press, once it is long
      // enough to notice (openingLine).
      setTimeout(() => {
        if (choice.chosen()?.waiting !== action.id || opening) return;
        opening = true;
        slk.keyline();
      }, waitNamedAfter);
    }
    if (slk.inAct()) act.sent.push(action.id);
    // One sent on the ticket of his act, while he did nothing since, is
    // his act's request too (chosen.sent).
    else if (since && !since.acted()) choice.actSent(action.id);
    for (const a of slk.late.all) if (a.answers(action)) a.heard(action, token);
    // slk's place counter the reader's choice names, taken now, at his
    // act (or on its ticket), and carried with the action however long
    // it waits for after: slk refuses a request that names another
    // (slkMoved, internal/ui). One posted with no act behind it (a read, a save, a look)
    // is about what the page shows, not where he chose: it names the
    // counter of the last commit the page applied (the one being applied,
    // from inside its apply).
    const place = (slk.inAct() || since ? choice.chosen()?.gen : lastSeen?.after || choice.chosen()?.gen) || null;
    const res = (async () => {
      try {
        await after?.catch(() => {});
        const r = await fetch('action', {
          method: 'POST',
          keepalive,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...action, place }),
        });
        return { status: r.status, text: (await r.text()).trim() };
      } catch {
        return null;
      }
    })();
    for (const w of this.postWatchers) w(action, res, on);
    // slk refusing such a request, or not answering, settles it too.
    if (moving) {
      res.then((r) => {
        const c = choice.chosen();
        if (r?.status === 202 || c?.waiting !== action.id) return;
        refusedHere();
      });
    }
    return res;
  },
  postWatchers: [],
  // posted has watch(action, res, on) see every action the page posts, as
  // it posts it, the promise of slk's answer, and post's on.
  posted(watch) {
    this.postWatchers.push(watch);
  },

  // unnamedWait is how long a send or a save shown at once waits for slk
  // to name it after slk queued it (box.js, edit.js) before it says that
  // nothing says how it ended. slk names one in its next commit, and
  // settleLost ends one whose slk started again; this is for what is left:
  // slk stopped and no slk came back, or the same slk never took it from
  // its queue. It is followed on all the same.
  unnamedWait: 30000,
  // track has settle(state, reason, copied, lost, blocks, made) hear
  // where the action id stands each time the outcomes part says so, until
  // it is done, refused or failed; copied is what a copy gave the page to
  // copy (copy.js); lost says slk will never name it again (settleLost): it
  // is failed for want of an answer, and may have gone through; blocks
  // says slk's outcome marks the failure as one that comes again
  // (Outcome.Blocks, actions.go: Slack takes no edit of the message any
  // more), so its sender turns the action off; made is what the action
  // made (settings.js: the theme added).
  tracked: new Map(),
  track(id, settle) {
    // Each that tracks id hears it: its sender, and the sign on what the
    // reader pressed (pending.js).
    // One that throws does not keep the outcome from the next.
    const first = this.tracked.get(id);
    this.tracked.set(id, first ? (...a) => {
      try {
        first(...a);
      } finally {
        settle(...a);
      }
    } : settle);
    // A type slk never names an outcome for is settled by its sender
    // alone: nothing here can tell it lost.
    if (!trackedUnder.has(id) && !neverNamed.has(sentRequests.get(id)?.type)) trackedUnder.set(id, { process: choice.counter()?.process || '', named: false });
    this.settleAll();
  },

  // act runs an action on msg that needs nothing but its target: slk
  // refusing it, or Slack failing it, shows as a note under msg. The same
  // action on msg again, while slk has not answered the first, sends
  // nothing more (pending.js).
  async act(a, msg, fields = {}) {
    const action = { type: a.name, ...this.target(msg), ...fields };
    if (slk.taking(action)) return;
    const id = newID();
    notes.delete(msg.id);
    redraw();
    const res = await this.post({ ...action, id });
    if (res?.status === 202) {
      this.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') note(msg.id, state, reason);
      });
      return;
    }
    // An act that changes nothing (it opens or moves: movers) he can
    // press again; one that changes something he checks first.
    const again = movers.has(a.name) ? `Press ${a.what || a.keyLabel || a.key || a.label} again.` : `Check the message before you ${a.label.toLowerCase()} it again.`;
    note(msg.id, 'failed', res?.text || `slk did not answer. ${again}`);
  },

  // keyline draws the keys that work now, as many as fit whole: the
  // hints at the line's end, the least used, go first, after any hint
  // that says it goes before them (dropFirst: Settings' Move, which
  // stands first in the line as every part's does, and which its panel
  // shows anyway). The line's first hint never goes otherwise. Nor does
  // an Esc that ends the line and closes something open over the page: an
  // open layer's, and a mode's that says keepsEsc (a message box's, on
  // its buttons); the hints before it give way, from the end. Any other
  // mode's line drops from the end, its Esc too (the Claude Code panel's,
  // the typing line's). While a hint says it stays (the keys of a message
  // that was not sent, whose buttons name no key: box.js), those are the
  // hints that never go, in place of the first: every other gives way to
  // them, and in a line too narrow even for them alone (.tight) All keys
  // gives them its room (page.css).
  keyline() {
    // The line's own width, which a toast takes its share of (toasts.css):
    // the side lists beside it make it narrower than the window.
    const line = hints.parentElement;
    line.style.setProperty('--line-w', `${line.clientWidth}px`);
    // over-layer says a layer is open over the page: what the line's end
    // offers only where no layer is open is gone then (palette.css).
    line.classList.toggle('over-layer', !!slk.top());
    line.classList.remove('tight');
    if (opening && choice.chosen()?.waiting) return openingLine();
    const mode = currentMode();
    const now = saidOnce(currentHints());
    const kept = (slk.top() || mode?.keepsEsc) && now.at(-1)?.keys.includes('Esc') ? 1 : 0;
    const some = now.some((h) => h.stays);
    const over = () => hints.scrollWidth > hints.clientWidth;
    // The hints that may go, in the order they do: those that go first,
    // from the line's start, then the others from its end. One stays when
    // none says it does: the line's first of those left.
    const may = now.map((h, i) => i).filter((i) => i < now.length - kept && !now[i].stays);
    const first = may.filter((i) => now[i].dropFirst).slice(0, now.length - kept - 1);
    const goes = [...first, ...may.filter((i) => !first.includes(i)).reverse()];
    if (!some) goes.pop();
    // no-offer says the line has no room for the hints that never go
    // whole beside its end: the end then gives up what it can spare
    // first (palette.css, the offer of the list of actions), and the
    // hints are fitted again. All keys goes after it, and only for
    // hints that stay (.tight).
    for (const noOffer of [false, true]) {
      line.classList.toggle('no-offer', noOffer);
      const els = now.map(hintElement);
      hints.replaceChildren(...els);
      let i = 0;
      if (over()) {
        // Those that cannot fit go together: a layout after each is one a
        // hint. No hint's width depends on the others (page.css). The last
        // ones to go, within the pixel scrollWidth rounds, go one by one.
        const boxes = els.map((el) => el.getBoundingClientRect());
        const gap = boxes.length > 1 ? boxes[1].left - boxes[0].right : 0;
        let wide = boxes.at(-1).right - boxes[0].left;
        for (; i < goes.length && wide > hints.clientWidth + 1; i++) wide -= boxes[goes[i]].width + gap;
        // Too wide with all of them gone: the try with the offer is over.
        if (!noOffer && wide > hints.clientWidth + 1) continue;
        for (const n of goes.slice(0, i)) els[n].remove();
      }
      for (; i < goes.length && over(); i++) els[goes[i]].remove();
      if (!over()) break;
    }
    line.classList.toggle('tight', some && over());
  },
};

// newID is a random action id. randomUUID exists only on a secure
// origin, which the docker page's plain-http .orb.local name is not;
// getRandomValues exists on every origin.
function newID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

// results is a field that shows what slk found for its text: the emoji
// pickers, New message, the list filter, Jump, the forward picker, the
// box's completion and search. Every query goes through it, so a row
// acted on is always one found for the text the reader sees:
//
//   const r = slk.results(el, text)  el is the field (it carries
//       aria-busy while a query is on its way, and the page's style says
//       "Searching…" beside it); text() is the text the field asks about
//       now (el.value by default).
//   const q = r.ask()   a query for text() now: q.text, q.fresh() (no
//       newer query asked since, nor reset), q.show() (its answer is
//       what the field shows now; call it once the answer is drawn),
//       q.since (its token, slk.late: the keyboard's row moves onto its
//       answer with it, kb.set; a query asked outside an act, after a
//       pause in typing, carries the token of the reader's last change
//       to the field's text).
//   r.ready()           the field shows results for the text it holds
//       now: only then do Enter and a click on a row act. While a query
//       for other text is on its way, they do nothing.
//   r.reset()           the field closed: every query on its way is
//       stale and nothing is shown.
// field() is the field the reader types in, when that is not el (the
// box a completion list is open on); row() the row Enter takes now (an
// element, or a name), or null. Enter takes the first result for the
// text: the row follows each answer, and is no part of the keys' place.
// Once the reader moves the row himself (a key, the pointer over a row),
// the row is part of the place (keyboardAt); typing again gives the
// choice back to the text (actEnded).
// slk.results.fields lists every such field, for tools/pagetest/results.mjs.
const pickers = []; // every results field: { el, field, row, byText }
slk.results = (el, text = () => el.value, { field = () => el, row = () => null } = {}) => {
  slk.results.fields.push(el);
  const picker = { el, field, row, byText: true };
  pickers.push(picker);
  let asked = 0;
  let shown = null; // the text the shown results are for
  let typed = null; // the token of the reader's last change to el's text
  el.addEventListener('input', () => { typed = slk.inAct() ? foundLate.ask() : typed; });
  const busy = (on) => (on ? el.setAttribute('aria-busy', 'true') : el.removeAttribute('aria-busy'));
  return {
    ask() {
      const since = slk.inAct() || !typed ? foundLate.ask() : typed;
      const n = ++asked;
      const q = text();
      busy(true);
      return {
        text: q,
        since,
        fresh: () => n === asked,
        show() {
          if (n !== asked) return;
          shown = q;
          busy(false);
        },
      };
    },
    ready: () => shown !== null && shown === text(),
    reset() {
      asked++;
      shown = null;
      typed = null;
      picker.byText = true;
      busy(false);
    },
  };
};
slk.results.fields = [];
// pickerAt is the results field a, the field with the cursor, types in,
// or null; rowName names the row it would take.
const pickerAt = (a) => (a && pickers.find((p) => p.field() === a)) || null;
const rowName = (p) => {
  const r = p.row();
  return !r ? '' : typeof r === 'string' ? r : slk.identity(r);
};

// rows is the keyboard's row of a menu or a list, kept by what the row
// is, as the terminal's lists keep theirs (sameRow): a redraw that adds,
// removes or reorders rows leaves the keyboard on the same row, and once
// that row is gone the keyboard is on none until the next move, so Enter
// acts on nothing.
//
//   const kb = slk.rows(name, rows, key, { wrap, mark })  rows() is the
//       rows drawn now, in order; key(el) what a row is. wrap makes a
//       move past an end come round. mark is the class it puts on the
//       keyboard's row ('at').
//   kb.el()      the keyboard's row now, or null; kb.key() what it is.
//   kb.set(el, since)  the keyboard is on el (null: on none), and marks
//       it. Onto a row only inside the reader's act, with since, the
//       token of the request whose answer drew el (slk.may), or from none
//       (a list's first rows coming in start it on one); off, always.
//   kb.move(d)   d rows on; from none, the first row (d > 0) or the last.
//   kb.mark()    marks the keyboard's row after a redraw and returns it;
//       a row that is gone is forgotten, so it is not the keyboard's
//       again if it comes back.
// slk.rows.lists lists every one, for tools/pagetest/rows.mjs.
slk.rows = (name, rows, key, { wrap = false, mark = 'at' } = {}) => {
  let kept = null;
  const kb = {
    name,
    el: () => (kept === null ? null : rows().find((r) => key(r) === kept) || null),
    key: () => kept,
    set(el, since = null) {
      if (!el || slk.may(since) || !kb.el()) kept = el ? key(el) : null;
      return kb.mark();
    },
    move(d) {
      const all = rows();
      if (!all.length) return null;
      const i = all.indexOf(kb.el());
      let j = i < 0 ? (d > 0 ? 0 : all.length - 1) : i + d;
      j = wrap ? (j + all.length) % all.length : Math.max(0, Math.min(all.length - 1, j));
      return kb.set(all[j]);
    },
    mark() {
      const el = kb.el();
      if (!el) kept = null;
      for (const r of rows()) r.classList.toggle(mark, r === el);
      return el;
    },
  };
  slk.rows.lists.push(kb);
  return kb;
};
slk.rows.lists = [];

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
// "Sending" (.busy): a press on its way is the same button. The keys'
// place (keyboardAt) and the click guard both name controls with it, and
// '' is no control.
const textOf = (el) => {
  if (!el.querySelector('kbd, .busy')) return el.textContent || '';
  const c = el.cloneNode(true);
  for (const k of c.querySelectorAll('kbd, .busy')) k.remove();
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

// Each control in view, and each message in view (a press on its text
// selects it), has a record: its box, when it last moved (a shownStamp:
// once the move is on screen, on the events' clock), and still, the box it had
// when it was last still for clickStill ms (none when it appeared, or its
// identity changed in place). A control drawn again in its place with the
// same identity keeps its record. The page measures at most once a frame,
// only after something changed: the DOM, an image or a font that loaded,
// a transition that ended, a resize, a scroll the reader did not make.
// What changed inside an act of his (the menu his click opened, the
// buttons his pointer shows) is his: it moved nothing. His own scroll
// moves the boxes with the content.
const records = new WeakMap(); // a control -> { box, moved, still, id, pin }
let measured = []; // the controls in view at the last measure
const left = new WeakSet(); // controls a measure saw out of view or hidden since they were last in view
const unseen = new WeakSet(); // controls in the window that a measure saw outside what their stream (or the panel's transcript) shows, since it last showed them
const showedIn = new WeakMap(); // a stream, or the panel's transcript -> its box at the last measure that drew a control of it
let unsettled = []; // controls in view at a measure and out at the next while their stream's keep was due: judged again at the next
let byIdentity = new Map(); // identity -> records at the last measure, to know a control drawn again
let measureDue = false;
let measureByAct = false;
let measureHasSlk = false; // the measure due takes in what slk applied
let fresh = new Set(); // elements the page added since the last measure
const scriptScrolled = new WeakMap(); // a scroller -> when a script last scrolled it (a shownStamp)
const gliding = new Set(); // the scrollers the page is scrolling frame by frame (slk.ownGlide)
const scrolledTo = new WeakMap(); // a scroller -> its last scroll position, [left, top]
const scrollers = new Set(); // every scroller scrolledTo holds, to set it at each measure
const measuredAt = new WeakMap(); // a scroller -> its scroll position at the last measure, [left, top]
const ownMoved = new WeakMap(); // a scroller -> [dx, dy] the page scrolled it itself since scrolledTo (slk.ownScroll)
let readerScrolls = -Infinity; // until when a scroll is the reader's drag (his wheel's and his keys': hisWays)
let hisScroll = false; // he scrolled since the last measure
let changedSince = false; // something asked for a measure since the last (measureSoon)
// The folds his press or key opened since the last measure. Chrome lays out
// what a shut fold hides, so it has a box and counts as still there all
// along: what a fold of his shows acts at once, and what any other fold
// shows (the page's, slk's redraw) came now.
let hisFolds = new Set();
const inHisFold = (el) => [...hisFolds].some((d) => d.contains(el));
let layerBoxes = new Map(); // each open layer, and the completion list shown, at the last measure -> { box, of }
let measures = 0;
let measureMs = 0;
// For tools/pagetest: how many measures, and the time they took.
slk.clickGuardCost = () => ({ measures, ms: measureMs });
// For tools/pagetest: when el last moved by its record (its shownStamp's
// time: Infinity until the move is on screen), or null with no record.
slk.movedAt = (el) => records.get(el)?.moved.at ?? null;
const boxOf = (el) => {
  const r = el.getBoundingClientRect();
  return [r.left, r.top, r.right, r.bottom];
};
const sameBox = (a, b) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) < 0.5);
const isMsg = (el) => el.matches('article.msg');
// pressOn is what a press on target acts on, for the still rule: the
// control under it, else the stream message it lies in (a click there
// selects it, or opens its image or its replies; every part of a message
// that is no control acts as the message).
const pressOn = (target) => slk.acting(target) || target?.closest?.('.stream-in article.msg') || null;
// recordId names a record: a control by its identity, a message by its
// name alone, so a reaction or an edit in it keeps its record.
const recordId = (el) => (isMsg(el) ? `msg ${el.id}` : slk.identity(el));
// sameButLabel says whether identities a and b (slk.identity) differ in
// what the control says alone, its label: it acts on what it did. A
// message's (recordId) has no label: one with another name is another.
const sameButLabel = (a, b) => a[0] === '[' && b[0] === '[' && JSON.stringify(JSON.parse(a).slice(0, -1)) === JSON.stringify(JSON.parse(b).slice(0, -1));
const inBox = (b, x, y) => !!b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const isFresh = (el) => {
  for (let n = el; n; n = n.parentNode) if (fresh.has(n)) return true;
  return false;
};
// A block is what a long scroller is made of: a message of a stream, or a
// line or a text of the Claude Code transcript, or one piece of the work
// of a turn that is open there (the turn as one block would be searched
// whole for as long as it runs; one that is shut shows its line alone, and
// is one block). Blocks hold thousands of controls, most far off, so measure
// looks into those in view alone. The key line's hints are a block as well:
// they are drawn anew after each commit from slk, and what changes in a
// block leaves the lists as they are (foundNow). No block holds another.
const blockSel = 'article.msg, .sp-scroll > :not(.sp-turnfold[open]), .sp-turnfold[open] > .sp-turnwork > *, #hints';
// controlsOutside is every control that lies in none of blocks. It asks
// for the controls of the page around them piece by piece: one query of
// the whole page with the blocks left out still walks every element in
// them.
function controlsOutside(blocks) {
  const skip = new Set(blocks);
  const around = new Set(); // every element that holds a block
  for (const b of blocks) for (let n = b.parentElement; n && !around.has(n); n = n.parentElement) around.add(n);
  const out = [];
  const take = (el) => {
    for (const c of el.children) {
      if (skip.has(c)) continue;
      if (c.matches(controlSel)) out.push(c);
      if (around.has(c)) take(c);
      else out.push(...c.querySelectorAll(controlSel));
    }
  };
  take(document.documentElement);
  return out;
}
// foundNow is every block of the page and every control outside them, kept
// from one measure to the next. What is a block or a control follows from
// an element's own attributes and its ancestors' (controlSel names no
// sibling and no state, which guard-keeps-found.mjs holds), so a change
// inside a block, as the bar following his pointer is, leaves both lists
// as they are. So does one that no selector can see (a title, a text, an
// element with no control in it), and one that is back as it was (a commit
// from slk takes each mark off and puts it on again): only an attribute a
// selector names, or a control or a block that came or went, makes them
// anew. What went is known by the lists and not by the selectors: it can
// have been a control by where it stood.
let found = null; // { blocks, outside, all }, all being both, or null once a change can have made them wrong
const foundSel = `${controlSel}, ${blockSel}`;
const holdsFound = (n) => n instanceof Element && (n.matches(foundSel) || !!n.querySelector(foundSel));
const wasFound = (n) => n instanceof Element && (found.all.has(n) || [...n.querySelectorAll('*')].some((x) => found.all.has(x)));
const foundLost = (list) => {
  if (!found) return;
  const taken = new Map(); // an element -> its attributes in list so far: the first change of each says what it was before them all
  const changes = (m) => {
    if (m.type === 'childList') return [...m.addedNodes].some(holdsFound);
    if (!taken.has(m.target)) taken.set(m.target, new Set());
    const names = taken.get(m.target);
    if (names.has(m.attributeName)) return false;
    names.add(m.attributeName);
    return m.oldValue !== m.target.getAttribute(m.attributeName);
  };
  const inBlock = (m) => found.blocks.has(m.target.closest(blockSel));
  if (list.some((m) => [...m.removedNodes].some(wasFound) || (!inBlock(m) && changes(m)))) found = null;
};
const foundWatch = new MutationObserver(foundLost);
// The attributes the selectors name, and no other.
const foundAttrs = ['class', 'id', ...[...foundSel.matchAll(/\[([\w-]+)/g)].map((m) => m[1])];
foundWatch.observe(document.documentElement, { subtree: true, childList: true, attributeFilter: foundAttrs, attributeOldValue: true });
function foundNow() {
  foundLost(foundWatch.takeRecords());
  if (!found) {
    const blocks = document.querySelectorAll(blockSel);
    const outside = controlsOutside(blocks);
    found = { blocks: new Set(blocks), outside, all: new Set([...blocks, ...outside]) };
  }
  return found;
}
// scrolledByScript says whether a script scrolled what holds el in the
// last clickStill ms, at t. One the page is scrolling frame by frame
// (slk.ownGlide) is scrolled now.
const scrolledAt = (el) => {
  let at = scriptScrolled.get(document)?.at ?? -Infinity;
  for (let n = el.parentElement; n; n = n.parentElement) at = Math.max(at, gliding.has(n) ? Infinity : (scriptScrolled.get(n)?.at ?? -Infinity));
  return at;
};
const scrolledByScript = (el, t) => t - scrolledAt(el) < clickStill;
// One measure never takes in a change of slk's data and a change of the
// reader's act together: what slk applied and is still waiting for the
// frame is measured before his act's change marks the measure his, so his
// act never blesses it (and what his act changed is measured before slk
// applies, slk.watchTyping).
let inSlkApply = false; // slkApplies is taking in slk's own changes
let applyScrolls = null; // while slk's apply runs, the scrolls it made: [stream, scrollTop]
const slkScrolls = new WeakMap(); // a stream -> the scrollTop slk's apply set, until its scroll event
let takingScrolls = false; // measure is taking in the scrolls whose events have not come (scrollsSeen)
// measureSoon is how every change the page hears of asks for a measure,
// and it marks that something but his scroll happened (changedSince):
// whatever the change, a control it brought into view is not his. Two
// causes do not mark, his own input that lays nothing out anew: the bar
// following his pointer (slk.hisHover) and his scroll itself, measured at
// the next frame (scrolledBy), which ends his scroll's mark there.
function measureSoon(cause) {
  const his = !!act && act.admitted && !act.closed && !inSlkApply;
  if (his && measureDue && measureHasSlk && !takingScrolls) measure(performance.now());
  if (cause !== 'his-hover' && cause !== 'his-scroll') changedSince = true;
  if (his) measureByAct = true;
  if (measureDue) return;
  measureDue = true;
  requestAnimationFrame(() => measureDue && measure(performance.now()));
}
// measure takes every control in view at t, when it measures (before the
// paint of what it measures). A control it finds moved gets this
// measure's shownStamp, the time the move is on screen. A scroll whose
// event has not come yet is taken in first, as a press takes it
// (scrollsSeen): what it brought into view is judged by who made it, and
// its event then sees no move.
const longAgo = { at: -Infinity }; // the stamp of a control still since it came
function measure(t) {
  let stamp = null;
  const movedNow = () => (stamp ||= shownStamp());
  takingScrolls = true;
  try {
    scrollsSeen(t);
  } finally {
    takingScrolls = false;
  }
  paneSizesSeen();
  const t0 = performance.now();
  // A control with no record came into view by his scroll only when his
  // scroll is all the page knows of since the last measure: any change
  // that asked for a measure in that span can have brought it there.
  const hisAlone = hisScroll && !changedSince;
  changedSince = false;
  measureDue = false;
  measureByAct = false;
  measureHasSlk = false;
  const was = byIdentity;
  const before = [...measured, ...unsettled];
  byIdentity = new Map();
  const now = [];
  const vw = innerWidth;
  const vh = innerHeight;
  const inView = (b) => b[2] - b[0] > 0 && b[3] - b[1] > 0 && b[3] >= 0 && b[1] <= vh && b[2] >= 0 && b[0] <= vw;
  // shows says whether box b of el lies in what el's stream, or the
  // Claude Code panel's transcript, shows (its box), and due whether that
  // stream's keep is due (slk.keepDue; the transcript has none). edge is
  // the stream's box at the last measure.
  const streams = new Map();
  const streamOf = (el) => {
    const s = el.closest('.stream, .sp-scroll');
    if (s && !streams.has(s)) streams.set(s, { box: boxOf(s), due: s.matches('.stream') && slk.keepDue(s), edge: showedIn.get(s) });
    return streams.get(s);
  };
  const shows = (el, b) => {
    const c = streamOf(el)?.box;
    return !c || (b[2] > c[0] && b[0] < c[2] && b[3] > c[1] && b[1] < c[3]);
  };
  // within is the part of box b in box c, and reaches whether box a lies
  // past box b on any side.
  const within = (b, c) => [Math.max(b[0], c[0]), Math.max(b[1], c[1]), Math.min(b[2], c[2]), Math.min(b[3], c[3])];
  const reaches = (a, b) => a[0] < b[0] - 0.5 || a[1] < b[1] - 0.5 || a[2] > b[2] + 0.5 || a[3] > b[3] + 0.5;
  const seen = (el, b) => inView(b) && shows(el, b);
  // The controls in view: those outside every block (blockSel), and the
  // blocks in view with theirs.
  const pins = new Map();
  const { blocks, outside } = foundNow();
  const els = [...outside];
  for (const b of blocks) {
    if (!inView(boxOf(b))) continue;
    if (isMsg(b) || b.matches(controlSel)) els.push(b);
    els.push(...b.querySelectorAll(controlSel));
  }
  for (const el of els) {
    const box = boxOf(el);
    if (!inView(box)) continue;
    const visible = el.checkVisibility();
    const foldShowed = (r) => visible && r.shown === false && !inHisFold(el);
    const id = recordId(el);
    let r = records.get(el);
    // What only says something else since it left the view (one more
    // reply) is no change in place: it comes as one with no record.
    if (r && r.id !== id && left.has(el) && sameButLabel(r.id, id)) r = undefined;
    const out = !shows(el, box);
    if (r && r.id === id) {
      if (foldShowed(r) || left.has(el) || (unseen.has(el) && !out)) {
        // A fold he did not open shows it now (hisFolds). Or it was
        // out of view or hidden at a measure since it was last in view,
        // or outside what its stream shows, and back: it came now,
        // wherever it stands, as one drawn anew does (another stood in its
        // old box meanwhile, or something covered it). His own scroll that
        // brought it back leaves it still, as one with no record, below:
        // where it stood when it left says nothing of a move.
        const his = !foldShowed(r) && hisAlone && !scrolledByScript(el, t) && !seen(el, cameFrom(el, box, r));
        Object.assign(r, his ? { box, moved: longAgo, still: box } : { box, moved: movedNow(), still: null });
      } else if (!sameBox(r.box, box)) {
        if (t - r.moved.at >= clickStill) r.still = r.box;
        r.moved = movedNow();
        r.box = box;
      }
    } else if (r || isFresh(el)) {
      // Drawn again, or changed in place: the same control only when it
      // has the same identity in the same place. A message drawn again (an
      // edit, a reaction in it) is the same message by its name: one whose
      // box changed moved as in place, and its still box holds.
      const olds = was.get(id) || [];
      const old = olds.find((o) => sameBox(o.box, box) && !foldShowed(o));
      const msg = !old && isMsg(el) && olds.length === 1 ? olds[0] : null;
      r = old ? { ...old } : msg ? { box, moved: movedNow(), still: t - msg.moved.at >= clickStill ? msg.box : msg.still, id } : { box, moved: movedNow(), still: null, id };
    } else {
      // In view now, and not drawn since: it came into view by his scroll
      // (still), or by a script's scroll or a change above it (moved). By
      // his scroll only when, moved back by the scrolls since the last
      // measure that move it (cameFrom), it was out of view there: a
      // control the style sheet shows on hover, in place all along, was
      // not, nor one a sticky or fixed box holds still in the scroller that
      // scrolled (pinned).
      r = { pin: pinOf(el, pins) };
      r = hisAlone && !scrolledByScript(el, t) && !inView(cameFrom(el, box, r)) ? { ...r, box, moved: longAgo, still: box, id } : { ...r, box, moved: movedNow(), still: null, id };
    }
    // Its stream shows a part of it that it did not at the last measure (a
    // card or a line that covered that part went): it came into sight there
    // now, and is still where it was only in the part seen all along.
    const edge = streamOf(el)?.edge;
    if (!out && edge && reaches(within(box, streamOf(el).box), within(box, edge))) {
      const still = t - r.moved.at >= clickStill ? box : r.still;
      Object.assign(r, { moved: movedNow(), still: still && within(still, edge) });
    }
    // The sticky box a record names holds the control, or is read anew:
    // slk drawing the list's header again leaves the old one gone.
    if (r.pin === undefined || (r.pin && !r.pin.contains(el))) r.pin = pinOf(el, pins);
    r.shown = visible;
    records.set(el, r);
    left.delete(el);
    // In the window but outside what its stream shows (clipped where the
    // thread's state line grew taller over it): the box it stood still in
    // goes, as for one that left; not while the keep is due, as below.
    if (!out) unseen.delete(el);
    else if (!unseen.has(el) && !streamOf(el)?.due) {
      unseen.add(el);
      r.still = null;
    }
    now.push(el);
    if (!byIdentity.has(id)) byIdentity.set(id, []);
    byIdentity.get(id).push(r);
  }
  // A layer that closed uncovered what lay under its box: that came into
  // sight now, for any pointer. The message it was opened for stays, as a
  // press on its text. The completion list, the notice
  // that slk stopped and the one that it was updated (stream.js) and the
  // toasts (toasts.js, pinned.js), drawn over the page and taking no room,
  // are no layers: they uncover what they covered the same way when they
  // go. A toast is known by its box: one that moved up as another went
  // uncovered where it was.
  const shown = new Map();
  for (const l of slk.layers) {
    const e = l.open() && l.el?.();
    if (e) shown.set(l, { box: boxOf(e), of: messageOf(e) });
  }
  // (Neither is looked for in the whole page, which on a long stream is a
  // walk of every node at each measure.)
  for (const c of document.body.children) {
    if (!c.hidden && (c.id === 'stream-down' || c.id === 'page-updated' || c.classList.contains('complete'))) shown.set(c, { box: boxOf(c), of: null });
  }
  for (const c of toastStack.children) {
    const box = boxOf(c);
    // (One out of sight under an open layer, toasts.js, is not shown.)
    if (c.getClientRects().length && !c.classList.contains('under-layer')) shown.set(`toast ${box}`, { box, of: null });
  }
  for (const [l, was] of layerBoxes) {
    if (shown.has(l)) continue;
    for (const el of now) {
      const r = records.get(el);
      const b = r.box;
      if (b[0] < was.box[2] && b[2] > was.box[0] && b[1] < was.box[3] && b[3] > was.box[1] && !(isMsg(el) && el.id === was.of)) {
        r.moved = movedNow();
        r.still = null;
      }
    }
  }
  layerBoxes = shown;
  // What was in view at the last measure and is not now (out of view,
  // hidden, or no control in this look) left, and the box it stood still
  // in is no longer his to press: another may stand there meanwhile. Not
  // while its stream's keep is due (slk.keepDue): its content grew and
  // keepPlace, which runs after this frame's measure and before its paint,
  // has not put it back yet, so the reader never sees it out; the next
  // measure judges it again.
  const inNow = new Set(now);
  unsettled = [];
  for (const el of before) {
    if (inNow.has(el) || !el.isConnected) continue;
    const s = el.closest('.stream');
    if (s && slk.keepDue(s)) {
      unsettled.push(el);
      continue;
    }
    left.add(el);
    const r = records.get(el);
    if (r) r.still = null;
  }
  measured = now;
  for (const [s, { box }] of streams) showedIn.set(s, box);
  scrollersHeld(now);
  // The boxes are where each scroller stands now: his next scroll moves
  // them by its delta from here. A scroll event never comes for a scroll
  // put back within a frame (keepPlace undoing a shift), which would
  // leave scrolledTo off by keepPlace's amount.
  for (const s of scrollers) {
    ownMoved.delete(s);
    if (s.isConnected) {
      scrolledTo.set(s, [s.scrollLeft, s.scrollTop]);
      measuredAt.set(s, [s.scrollLeft, s.scrollTop]);
    } else scrollers.delete(s);
  }
  fresh = new Set();
  hisFolds = new Set();
  hisScroll = false;
  measures++;
  measureMs += performance.now() - t0;
}
// cameFrom is where box, el's box now, stood at the last measure if only
// the scrolls since then moved it: moved back by how far each scroller
// holding el scrolled since the last measure, whoever scrolled it, but
// for a scroller whose scroll leaves r's control where it stands (pinned:
// a sticky or fixed box between them). A pin outside the scroller (the
// fixed box a picker's list sits in, or the scroller itself) moves with
// nothing and says nothing of its scroll; of nested scrollers, a sticky
// box between the two holds the control still for the outer scroll, not
// for the inner.
function cameFrom(el, box, r) {
  let dx = 0;
  let dy = 0;
  for (let n = el.parentElement; n; n = n.parentElement) {
    const at = measuredAt.get(n);
    if (!at || pinned(r, n)) continue;
    dx += n.scrollLeft - at[0];
    dy += n.scrollTop - at[1];
  }
  return [box[0] + dx, box[1] + dy, box[2] + dx, box[3] + dy];
}
// scrollersHeld takes in each scroller that holds a control in view the
// first time a measure draws it (scrollers; the measure then sets where
// it stands, scrolledTo): his first scroll of it has a place to count
// from. A scroller taken in only at its first scroll event, as before,
// had none: that scroll moved nothing by its delta, and what his first
// wheel in a view just opened brought into view was not his however long
// he waited.
function scrollersHeld(els) {
  const seen = new Set();
  for (const el of els) {
    for (let n = el.parentElement; n && !seen.has(n); n = n.parentElement) {
      seen.add(n);
      if (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth) scrollers.add(n);
    }
  }
}
// paneSizesSeen marks (changedSince) a stream whose box or content changed
// size since the last measure: a picture's size, a font, slk's change,
// whatever moved what the stream holds, heard of or not. His scroll
// changes neither.
const paneSizes = new WeakMap(); // a stream -> its box's and its content's size at the last measure
function paneSizesSeen() {
  for (const s of document.querySelectorAll('.stream')) {
    const c = s.firstElementChild;
    const size = `${s.clientWidth} ${s.clientHeight} ${c?.offsetWidth} ${c?.offsetHeight}`;
    if (paneSizes.get(s) === size) continue;
    paneSizes.set(s, size);
    changedSince = true;
  }
}
// pinOf is the sticky or fixed box el sits in (el itself, or the nearest
// box that holds it), else null: a scroll of a scroller round that box
// leaves it where it stands. Read once, when the measure makes el's
// record, so a scroll reads no style; seen holds this measure's answers.
function pinOf(el, seen) {
  if (!el || el === document.documentElement) return null;
  if (seen.has(el)) return seen.get(el);
  const pos = getComputedStyle(el).position;
  const pin = pos === 'sticky' || pos === 'fixed' ? el : pinOf(el.parentElement, seen);
  seen.set(el, pin);
  return pin;
}
// pinned says whether a scroll of holder leaves r's control where it
// stands: it sits in a sticky or fixed box inside holder (the list's
// header and foot). A sticky box that is not stuck does move with the
// scroll: its record, left where it was, then differs from the control at
// a press, which measures and refuses it (stillLeft).
const pinned = (r, holder) => !!r.pin && r.pin !== holder && holder.contains(r.pin);
const measureFor = (list, cause) => {
  for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) fresh.add(n);
  if (list.length) measureSoon(cause);
  // A switch of the look (Ctrl+E) shows and hides by its rules alone:
  // measured at each switch, so a control one look hides and the next
  // shows again in place came at that switch, however soon they follow.
  if (list.some((m) => m.target === document.documentElement && m.attributeName === 'data-look')) measure(performance.now());
};
// changed takes in what changed in the page that slk's apply did not
// put there (slkApplies asks measureFor itself): his click's own change
// keeps its aim (clickChangedAim).
const changed = (list, cause) => {
  clickChangedAim(list);
  // A press opens a fold only once its button is up: while he holds it
  // down, a fold that opens is the page's.
  if (act && act.admitted && !act.closed && !act.judged && act.kind !== 'hover' && (act.kind !== 'press' || act.released)) {
    for (const m of list) if (m.attributeName === 'open' && m.target.open) hisFolds.add(m.target);
  }
  measureFor(list, cause);
};
// A marker the page puts in to learn when a change showed, and takes out
// again (whenShown), lies over nothing and is no change: measured, each
// move cost two more measures, and what his scroll brought up in that
// frame was not his.
const isMarker = (m) => m.target === document.documentElement && m.type === 'childList' && [...m.addedNodes, ...m.removedNodes].every((n) => n.className === 'shown-mark');
const changes = (list) => list.filter((m) => !isMarker(m));
const domWatch = new MutationObserver((list) => changed(changes(list)));
domWatch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
// slk.hisHover runs change, the bar following his pointer onto the
// message under it (select.js), which lays nothing out anew: the bar sits
// over the message (page.css, .acts). What it changes is measured as any
// change is, but it leaves a control his scroll brought into view his.
slk.hisHover = (change) => {
  changed(changes(domWatch.takeRecords()));
  change();
  changed(changes(domWatch.takeRecords()), 'his-hover');
};
// slkApplies takes what slk's apply changed in the page as slk's, for the
// click guard (slk.watchTyping calls it around the apply), unless the
// apply is slk's answer to the reader's own request (his(), asked after
// it): that one his act put there, as it does the keys (chosen).
const slkApplies = (apply, his) => {
  changed(changes(domWatch.takeRecords()));
  if (measureDue && measureByAct) measure(performance.now());
  applyScrolls = [];
  let scrolls;
  try {
    apply();
  } finally {
    scrolls = applyScrolls;
    applyScrolls = null;
  }
  const list = changes(domWatch.takeRecords());
  const mine = (list.length > 0 || scrolls.length > 0) && his();
  const slks = list.length > 0 && !mine;
  if (!mine) for (const [el, top] of scrolls) slkScrolls.set(el, top);
  inSlkApply = slks;
  try {
    measureFor(list);
  } finally {
    inSlkApply = false;
  }
  if (slks) measureHasSlk = true;
};
// An element's load never reaches window, even in capture: the document
// is the top of its path.
document.addEventListener('load', measureSoon, { capture: true, passive: true });
// A transition of opacity alone ends with every control where it was
// (motion.css): it asks no measure, and marks nothing as changed.
for (const type of ['transitionend', 'animationend']) addEventListener(type, (e) => e.propertyName !== 'opacity' && measureSoon(e), { capture: true, passive: true });
addEventListener('resize', measureSoon);
document.fonts?.addEventListener('loadingdone', measureSoon);
// The reader's own scrolls, for the still rule: those his wheel, a key of
// his that scrolls and a drag make. Of a scroll, only what the page did
// not make itself can be his (scrolledBy).
addEventListener('wheel', (e) => {
  if (trusted(e)) wheelHeard(e);
}, { capture: true, passive: true });
// hisWays holds, for each scroller and way ('1 -1': up), until when a
// scroll of it that way is his wheel's or his key's: hisScrollMs after
// the page heard the input. A wheel's own scroll and a key's are over
// within 251 ms of it as measured (a mouse's notch and a key are animated,
// a trackpad's step is made at once, and its momentum is wheels of its
// own), and the rest is for a page too busy to hear of it.
const hisScrollMs = 500;
const hisWays = new WeakMap(); // a scroller -> { way: until }
// willScroll takes in that his input scrolls from el by d on axis i (0
// across, 1 down): the browser scrolls the nearest scroller that holds el
// and has room that way. Where none has, it lends no scroll to anything.
function willScroll(el, i, d) {
  for (let n = el; n instanceof Element; n = n.parentElement) {
    const [at, size, view] = i ? [n.scrollTop, n.scrollHeight, n.clientHeight] : [n.scrollLeft, n.scrollWidth, n.clientWidth];
    if (size <= view) continue;
    const css = getComputedStyle(n);
    if (!/auto|scroll/.test(i ? css.overflowY : css.overflowX)) continue;
    // Where it stood before this input, which may have moved it already.
    const from = scrolledTo.get(n)?.[i] ?? at;
    const room = d < 0 ? Math.max(at, from) > 0 : Math.min(at, from) < size - view - 1;
    if (room) hisWays.set(n, { ...hisWays.get(n), [`${i} ${Math.sign(d)}`]: performance.now() + hisScrollMs });
    if (room || (i ? css.overscrollBehaviorY : css.overscrollBehaviorX) !== 'auto') return;
  }
}
function wheelHeard(e) {
  if (e.ctrlKey) return; // a zoom
  if (e.deltaX) willScroll(e.target, 0, e.deltaX);
  if (e.deltaY) willScroll(e.target, 1, e.deltaY);
}
// keyHeard takes in his scroll key (scrollKeyScrolls). It scrolls from
// what has the keyboard, or with nothing there from what he pressed last,
// and once that is gone from what held it.
function keyHeard(e) {
  const from = [document.body, document.documentElement].includes(e.target) ? pressPath.find((n) => n.isConnected) : e.target;
  willScroll(from, 1, e.shiftKey || e.key === 'PageUp' || e.key === 'Home' ? -1 : 1);
}
// byHisWay says whether a scroll of el by by ([x, y]) at t is his wheel's
// or his key's. One of nothing is a scroll taken in before its event came
// (scrollsSeen).
function byHisWay(el, by, t) {
  const on = hisWays.get(el) || {};
  const ways = by.map((d, i) => Math.abs(d) >= 0.5 && `${i} ${Math.sign(d)}`).filter(Boolean);
  return ways.length ? ways.every((way) => t < on[way]) : Object.values(on).some((until) => t < until);
}
// hisScrollOn says whether a scroll of his may be on its way to el, a
// scroller, now: his wheel or a scroll key of his was heard for it
// within hisScrollMs (hisWays), a drag of his is on, or his press is
// held (a drag of a scroll bar). The Claude Code panel asks before it
// glides the transcript to a new line (session.js, follow): a glide
// would pull against his hand.
slk.hisScrollOn = (el) => performance.now() < readerScrolls || byHisWay(el, [0, 0], performance.now()) || (pressDown && !pressUpSeen);
// His key whose default scrolls a pane is taken in (keyHeard) once its
// event is done (actEnded asks scrollKeyScrolls): the browser scrolls
// after the last listener, and goes on scrolling after the act ends (it
// animates it). The gate stopped the keys it refused. The arrows are not
// among the keys: wherever the page lets them by, they are its own (j and
// k, a list's rows) or a field's, a select's, a slider's.
const scrollKeys = new Set(['PageUp', 'PageDown', 'Home', 'End', ' ']);
// scrollKeyScrolls says whether e, his keydown, scrolls a pane by the
// browser's default: a scroll key, its default not prevented (a key the
// page takes itself scrolls through slk.ownScroll), held with no modifier
// but Shift on Space (with Ctrl, Alt or Cmd the keys are the browser's or
// the system's), and pressed where nothing takes it on its way to the
// pane. A field takes every key (Space types, Home and End move the
// caret, PageUp and PageDown its caret or its own text); a control takes
// Space (a button presses), but a link takes only Enter; the page itself,
// a pane and any other element take none.
function scrollKeyScrolls(e) {
  if (!trusted(e) || e.type !== 'keydown' || e.defaultPrevented || !scrollKeys.has(e.key)) return false;
  if (e.ctrlKey || e.altKey || e.metaKey || (e.shiftKey && e.key !== ' ')) return false;
  const t = e.target;
  if (t === document.body || t === document.documentElement) return true;
  if (!(t instanceof HTMLElement) || t.isContentEditable || t.matches('input, textarea, select')) return false;
  return e.key !== ' ' || t.matches('a[href]') || document.createElement(t.localName).tabIndex < 0;
}
// A scroll while his press is down is his (a drag of a scroll bar): he
// follows the content with it. One made before the press whose event
// comes during it is not. The press is the
// gate's, from its pointerdown to its pointerup, and gone at whatever else
// ends it (pressGone: the window's blur, the page hidden, a move with no
// button down, a pointercancel, another pointer), so a release the page
// never got leaves no scroll his.
addEventListener('scroll', (e) => {
  if (heldScroll(e)) readerScrolls = Math.max(readerScrolls, e.timeStamp + 1);
  scrolledBy(e.target === document ? document.scrollingElement : e.target, e.timeStamp);
}, { capture: true, passive: true });
// heldScroll says whether the scroll of event e was made while his
// press was down, by its time: the browser sends a pointerup at once and
// a scroll's event with the next frame, so the last step of his drag
// before his release can come after it. Only a release the page saw ends
// the press at a time of its own (pressUpAt); a press gone (pressGone,
// a pointercancel among its ways) ends when the page learns of it, and
// leaves no scroll his after. A scroll made before the release has its
// event in the first frame after it, whose scroll events come before its
// animation frame callbacks: the one pressReleased asks for closes the
// window there. That close, and his next pointerdown's, only limit how
// long pressUpAt lives: Chrome sends a scroll's event in the first frame
// after the scroll, a scroll made after the release is not his by its
// time, and one made after his next pointerdown is that press's. No case
// is known where either changes a result, and they can only take a
// scroll from him. His window's blur and the page hidden end the press
// (pressGone) and close the window: he has left the window, and a scroll
// whose event comes after that is not his.
const heldScroll = (e) => e.timeStamp >= pressDownAt && ((pressDown && !pressUpSeen) || e.timeStamp < pressUpAt);
function pressReleased(e) {
  const n = pressCount;
  pressUpAt = e.timeStamp;
  requestAnimationFrame(() => {
    if (pressCount === n) pressUpAt = -Infinity;
  });
}
// scrolledBy takes in the scroll of el, a scroller, to where it stands
// now, at t: its scroll event's, or a press's for a scroll whose event
// has not come yet (scrollsSeen).
function scrolledBy(el, t) {
  const doc = el === document.scrollingElement;
  const at = [el.scrollLeft, el.scrollTop];
  const known = scrolledTo.has(el);
  const before = scrolledTo.get(el) || at;
  scrolledTo.set(el, at);
  scrollers.add(el);
  // What is left for him: the scroll less what the page scrolled itself
  // (slk.ownScroll), and less the browser's pull back into range when what
  // el holds ended above where it stood (content that got shorter).
  const own = (known && ownMoved.get(el)) || [0, 0];
  ownMoved.delete(el);
  const room = [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight];
  const left = [0, 1].map((i) => {
    const d = at[i] - before[i] - own[i];
    const pulled = Math.min(0, room[i] - before[i]);
    return d < 0 && pulled < 0 ? d - Math.max(d, pulled) : d;
  });
  const others = left[0] !== at[0] - before[0] || left[1] !== at[1] - before[1];
  // A scroll of a scroller the page is gliding (slk.ownGlide), a step's
  // or his own on top of it: the glide's end is what asks for the
  // measure (slk.ownGlideEnd), and a scroll of his ends the glide in the
  // same frame. Until then nothing in it is his scroll's (scrolledAt).
  if (gliding.has(el)) return;
  // The scroll slk's own apply made (slkApplies) is slk's, whatever act
  // of his is open.
  if (slkScrolls.get(el) === at[1] && !left[0] && !left[1]) {
    slkScrolls.delete(el);
    scriptScrolled.set(doc ? document : el, shownStamp());
    inSlkApply = true;
    try {
      measureSoon();
    } finally {
      inSlkApply = false;
    }
    return;
  }
  // Only what is left can be his, when his wheel, his key or his held
  // pointer is there for it; a scroll that was all the page's or the
  // browser's is not.
  const byHand = t < readerScrolls || byHisWay(el, left, t);
  const his = (!others || left[0] || left[1]) && (byHand || (act && act.admitted && !act.closed));
  if (!his) {
    scriptScrolled.set(doc ? document : el, shownStamp());
    return measureSoon();
  }
  // A scroll inside his act that is no wheel or scroll key of his (the
  // page showing what his act opened, or keeping his place as the content
  // grew: keepPlace) comes with a change of layout the scroll's delta
  // does not hold: measured, as his act's (measureSoon). Shifted by the
  // delta, a box left wrong there was taken as moved at the next measure,
  // whenever that came.
  if (!byHand) return measureSoon();
  // The page's or the browser's part of it moved what el holds; his part
  // moves the boxes with the content, but those it leaves where they stand
  // (pinned).
  if (others) {
    scriptScrolled.set(doc ? document : el, shownStamp());
    measureSoon();
  }
  const [dx, dy] = left;
  if (!dx && !dy) return;
  const holder = doc ? document.documentElement : el;
  // A change of what el holds since the last measure can scroll el too:
  // the browser's scroll anchoring (on in every scroller but a stream)
  // keeps what is in view in place when what is above it changes. A scroll
  // of his moves every box el holds by the scroll, but the pinned ones;
  // one that did not move them so is no scroll of his, and is measured.
  if (measureDue && !movedWithScroll(holder, at[0] - before[0], at[1] - before[1])) {
    scriptScrolled.set(doc ? document : el, shownStamp());
    return measureSoon();
  }
  hisScroll = true;
  for (const c of measured) {
    if (!holder.contains(c)) continue;
    const r = records.get(c);
    if (!r || pinned(r, holder)) continue;
    r.box = [r.box[0] - dx, r.box[1] - dy, r.box[2] - dx, r.box[3] - dy];
    if (r.still) r.still = [r.still[0] - dx, r.still[1] - dy, r.still[2] - dx, r.still[3] - dy];
  }
  // His scroll is measured at the next frame, once it is drawn: what it
  // brought into view is his there, and the mark ends (hisScroll).
  measureSoon('his-scroll');
}
// movedWithScroll says whether every box holder holds, as measured, now
// stands where a scroll by dx, dy moved it, but those the scroll leaves
// where they stand (pinned).
function movedWithScroll(holder, dx, dy) {
  for (const c of measured) {
    const r = holder.contains(c) && records.get(c);
    if (r && !pinned(r, holder) && !sameBox([r.box[0] - dx, r.box[1] - dy, r.box[2] - dx, r.box[3] - dy], boxOf(c))) return false;
  }
  return true;
}
// scrollsSeen takes in, at t, each scroll whose event has not reached
// the page yet, as that event would have before this press: a scroll
// shows in the frame that makes it, and its event comes with the next.
function scrollsSeen(t) {
  for (const s of scrollers) {
    const was = scrolledTo.get(s);
    if (s.isConnected && (s.scrollLeft !== was[0] || s.scrollTop !== was[1])) scrolledBy(s, t);
  }
}
// The shown streams' places through a batch that takes what the page
// draws in and round the messages off and puts it back: a commit's parts
// and the marks (slk.marksOff, slk.marksOn), which take out the thread's
// state line, its title in the header and the New line. A layout read in
// between (columns.js's keepPlaces, a bar's place, any measure) lays a
// stream out without them, taller or with its content shorter, and the
// browser pulls its scroll back into that range. By the next frame the
// sizes are back, so no observer of the keepers sees a change, and the
// pull stays: a reader at the end of the thread was left 22 to 57 px
// short of it, the last message under the box (stay-at-end.mjs).
// batchPlaces holds where each stream was before the batch, 'end' at its
// newest message, else its scroll top, and where the page's own scrolls
// in the batch put it (ownScroll); givePlacesBack ends the batch by
// putting back each one the browser moved.
let batchPlaces = null; // a shown stream -> 'end' or a scroll top, while a batch runs
const streamPlace = (s) => (s.scrollTop + s.clientHeight >= s.scrollHeight - 4 ? 'end' : s.scrollTop);
// Whether a stream of messages follows its end is a thing the page
// keeps, not a thing it reads off the layout when it needs it: a layout
// read after the content grew, the stream's box shrank or the browser
// held the scroll in range says "not at the end" of a reader who never
// left it, and the newest message is then cut off or kept out of view.
// follows holds it for each stream of messages (page.js's keepers):
// true once the stream is put at its end (another conversation opens, a
// scroll of the page's or the reader's ends there), false once a scroll
// ends anywhere else. The browser holding the scroll in range (what the
// stream holds got shorter, or its box taller) is no scroll of anyone's
// and changes nothing. followTops is the scroll top each was last judged
// at, so a scroll is judged once: a scroll of the page's as it is made
// (slk.ownScroll), any other at its scroll event, or before that by
// whoever asks first (a keep in the frame of his wheel's tick).
const follows = new Map(); // a stream of messages -> whether it follows its end
const followTops = new Map(); // such a stream -> the scroll top it was last judged at
const unshown = new Set(); // those not shown when last asked: shown again, their scroll top is no scroll
const atEndNow = (s) => s.scrollTop + s.clientHeight >= s.scrollHeight - 4;
// judgeScroll takes s's scroll top as judged, and with end (whether the
// scroll that left it there ended at the stream's end) sets what s
// follows.
function judgeScroll(s, end) {
  if (!follows.has(s) || !s.clientHeight) return;
  followTops.set(s, s.scrollTop);
  if (end !== undefined) follows.set(s, end);
}
// seeScroll judges a scroll of s that nothing judged yet: his, or the
// browser's. His wheel may have reached the end the stream had before
// what it holds grew in the same frame (its scroll height as last
// noted, keptPlaces): that is the end he scrolled to. While s's height
// is another than its observer last saw (slk.heightDue) nothing is
// judged: the browser pulled the scroll into the range of a layout the
// page has not kept yet, which may leave it short of the end of the
// range (the view taller and a little shorter again in one task), and
// the observer judges where it then leaves the stream.
function seeScroll(s) {
  if (!follows.has(s)) return;
  if (!s.clientHeight) return void unshown.add(s);
  if (!unshown.has(s) && slk.heightDue(s)) return;
  const top = s.scrollTop;
  const was = followTops.get(s);
  if (unshown.delete(s) || top === was) return void followTops.set(s, top);
  followTops.set(s, top);
  if (top < was && top >= s.scrollHeight - s.clientHeight - 1) return; // held in range
  follows.set(s, top + s.clientHeight >= Math.min(s.scrollHeight, keptPlaces.get(s)?.scrollHeight ?? Infinity) - 4);
}
// followsEnd says whether s follows its end; a stream the page keeps no
// place of (a view's) is where the layout says.
const followsEnd = (s) => (follows.has(s) ? (seeScroll(s), follows.get(s)) : atEndNow(s));
function notePlaces() {
  batchPlaces ??= new Map([...document.querySelectorAll('.stream')].filter((s) => s.clientHeight).map((s) => [s, followsEnd(s) ? 'end' : s.scrollTop]));
}
function givePlacesBack() {
  const kept = batchPlaces;
  batchPlaces = null;
  for (const [s, want] of kept || []) {
    if (!s.clientHeight) continue;
    if (want === 'end' ? streamPlace(s) !== 'end' : Math.abs(s.scrollTop - want) >= 1) {
      slk.keepScroll(s, want === 'end' ? s.scrollHeight : want);
    }
    // The batch's layouts in between judged nothing: the stream is
    // where the batch leaves it.
    judgeScroll(s, want === 'end');
  }
}
// atEnd says whether stream s is at its newest message, where it follows
// what comes in; through a batch, whether the batch leaves it there
// (the layout in the middle of one is not the one he sees).
slk.atEnd = (s) => (batchPlaces?.has(s) ? batchPlaces.get(s) === 'end' : followsEnd(s));

// ownScroll runs scroll(el), a scroll the page makes itself (of el, or of
// what holds el: scrollIntoView, a focus that scrolls), and notes by how
// much it moved each scroller (ownMoved): that part of the scroller's next
// scroll is the page's, whatever of his goes on around it (scrolledBy).
// Every scroll in the assets goes through it (tools/pagetest/static.mjs).
slk.ownScroll = (el, scroll) => {
  if (!el) return;
  const was = [];
  for (let n = el; n; n = n.parentElement) {
    seeScroll(n); // a scroll of his not judged yet is judged before the page's goes on top of it
    was.push([n, n.scrollLeft, n.scrollTop]);
  }
  scroll(el);
  for (const [n, x, y] of was) {
    const by = [n.scrollLeft - x, n.scrollTop - y];
    if (!by[0] && !by[1]) continue;
    const m = ownMoved.get(n) || [0, 0];
    ownMoved.set(n, [m[0] + by[0], m[1] + by[1]]);
    if (batchPlaces?.has(n)) batchPlaces.set(n, streamPlace(n));
    judgeScroll(n, atEndNow(n));
  }
};

// ownGlide runs step, one frame of a scroll the page makes of el frame by
// frame (session.js: the transcript following a new line), and
// ownGlideEnd ends that scroll. A step asks for no measure and marks
// nothing as changed, neither its scroll nor what it sets on el itself
// for it (the transcript's clip): the measure a step asked for, each
// frame, cost more script than the reply being followed (docs/fork.md,
// "The transcript follows a new line by a short glide"). What that leaves
// to the still rule: from its first step to its end el is scrolled by a
// script now (scrolledAt), so nothing that comes into view in it is his
// scroll's; a press in between finds what it lands on elsewhere than its
// record and measures it there (stillLeft); and the end asks for the one
// measure, which stamps what the glide moved as moved then.
slk.ownGlide = (el, step) => {
  changed(changes(domWatch.takeRecords()));
  gliding.add(el);
  step();
  changed(changes(domWatch.takeRecords()).filter((m) => m.target !== el));
};
slk.ownGlideEnd = (el) => {
  if (!gliding.delete(el)) return;
  scriptScrolled.set(el, shownStamp());
  measureSoon();
};

// stillUnder says whether the press e lands on c, a control or the
// message his press would select, where the reader could see it: c has
// been still for clickStill ms, or its still box holds the point. A
// change the page has not painted yet moved it now.
function stillUnder(e, c) {
  return stillLeft(c, e.timeStamp, e.clientX, e.clientY) === 0;
}
// stillLeft is how long, in ms from t, until a press at x, y on c acts by
// the still rule (0: now).
function stillLeft(c, t, x, y) {
  // A press is judged by what is on screen at the press: c in another
  // place than its record (a change of layout the page has not measured
  // yet, c new since the last measure) is measured now.
  if (measureDue || !sameBox(records.get(c)?.box, boxOf(c))) measure(t);
  let r = records.get(c);
  if (!r || !sameBox(r.box, boxOf(c))) {
    // One the measure does not take (outside what it counts as in view)
    // has no record to judge it by: it came there now.
    r = { box: boxOf(c), moved: { at: t }, still: null, id: recordId(c) };
    records.set(c, r);
  }
  // A move not on screen yet (its stamp still to come, or later than t)
  // moved at t.
  return inBox(r.still, x, y) ? 0 : Math.max(0, clickStill - (t - Math.min(r.moved.at, t)));
}
// keyStill says whether a key at t may act on c, a control it names (the
// Claude Code panel's Allow, Deny and Stop, session.js): c has been
// still where it is for clickStill ms, as a press on it must be. A key
// has no point, so c's still box does not count.
slk.keyStill = (c, t) => stillLeft(c, t, NaN, NaN) === 0;
// For tools/pagetest: how long until a press at x, y would act, in ms (0:
// now), as a reader who looks before he clicks waits.
slk.clickWaits = (x, y) => {
  scrollsSeen(performance.now());
  const c = pressOn(document.elementFromPoint(x, y));
  return c ? stillLeft(c, performance.now(), x, y) : 0;
};
// messageOf is the message el acts in: the one it is part of, or the one
// the layer it is in was opened for (data-of, slk.layerOf); '' for none.
// The Claude Code panel names its thread the same way (session.js), so a
// press that began on one thread's panel and ends on another's is in
// another place.
const messageOf = (el) => el?.closest?.('article.msg')?.id || el?.closest?.('[data-of]')?.dataset.of || '';
// slk.layerOf names on a layer's element el the message msg (as
// slk.message gives it) it was opened for, null when it closes: a
// control of the layer acts in that message (identity, aimed).
slk.layerOf = (el, msg) => {
  if (msg) el.dataset.of = msg.el.id;
  else delete el.dataset.of;
};
// keyAim is the control the last keydown was on, for a click Enter or
// Space makes after its act ended (Space clicks on its keyup).
let keyAim = null;
// pressAim is the control the last pointerdown was on, for a click that
// comes after its press's act ended (an apply, the backstop).
let pressAim = null;
// aimed says whether e, an event of a, the reader's act the gate let act,
// may go on: a press lands on a control that held still under it, the
// second press of a multi-click on the control and in the message the
// first one hit, and a click on the control and in the message its press
// or key began on, as they were then. The aim holds both: the control
// (none, on a message's text) and the message (none, outside every
// message).
function aimed(e, a) {
  if (e.type === 'keydown') {
    // A held key is one key: a repeat keeps the aim its first keydown
    // took (and a Space its click due at the keyup, spaceDue), whatever
    // slk changed under it since. One whose first keydown the gate
    // refused has none.
    if (e.repeat) {
      if (keyAim?.down === keyDown) a.aim = keyAim;
      return true;
    }
    const el = slk.acting(document.activeElement);
    a.aim = keyAim = { el, id: slk.identity(el), msg: messageOf(document.activeElement), at: e.timeStamp, down: e };
    if (e.code === 'Space' && el && (!inField(el) || spaceClicks(el))) spaceDue = a;
    return true;
  }
  if (e.type === 'pointerdown') {
    const c = slk.acting(e.target);
    if (a.aim) return (isAim(c, a.aim) && messageOf(e.target) === a.aim.msg) || refuse(a);
    const first = a.nextClickOf;
    if (first && (first.detached || !(isAim(c, first) && messageOf(e.target) === first.msg))) return refuse(a);
    const on = pressOn(e.target);
    if (on && !stillUnder(e, on)) return refuse(a);
    a.aim = pressAim = { el: c, id: slk.identity(c), msg: messageOf(e.target), on: e.target, x: e.clientX, y: e.clientY, at: e.timeStamp, under: e.pointerType === 'touch' ? document.elementFromPoint(e.clientX, e.clientY) : null };
    // A tap Chrome put on a control beside its point (its touch
    // adjustment): the message at the point is judged by the still rule
    // too, for a click that comes on the point (aimed).
    const u = c && pressAim.under && !c.contains(pressAim.under) && pressOn(pressAim.under);
    if (u) pressAim.underStill = stillUnder(e, u);
    return true;
  }
  // Space clicks its control at the keyup: one that left the page since
  // the keydown (slk drew its message again) or changed (spaceOff) gets
  // no click, and the press is refused there; one whose keydown acted
  // already (spaceActed) has no click left to refuse.
  if (e.type === 'keyup') return !(e.code === 'Space' && !spaceActed(a) && spaceOff(a.aim)) || refuse(a);
  // A double click is two presses, each judged as one; its dblclick
  // judges nothing and starts no act.
  if (!['click', 'auxclick', 'contextmenu'].includes(e.type)) return true;
  // A press that only closed a layer (landsNothing) has its click
  // swallowed: there is nothing for it to aim at. Nor has the release of
  // a press that became a drag (slk.pressDrags).
  if (a.landsNothing || a.drags) return true;
  // A click is always checked against what its press or key began on,
  // also when that act ended before the click came, however long the
  // press was held.
  const aim = a.aim || (e.detail === 0 ? keyAim : pressAim);
  if (!aim) return true;
  if (aim.detached) return refuse(a);
  // At a zero contact radius Chrome puts a tap's pointerdown on a control
  // beside its point but its click on the element at the point (aim.under):
  // that click is a press on that text, never the control's, and acts as
  // one when its message was still there at the pointerdown and the
  // element was never taken out since.
  if (e.target === aim.under && !slk.acting(e.target) && aim.underStill && !aim.underGone) return true;
  // A click in another message than its aim's is refused, whatever it
  // lands on: slk removed or replaced what he pressed, or moved another
  // message under it (a touch's click goes where the finger lifted).
  const m = messageOf(e.target);
  if (m && m !== aim.msg) return refuse(a);
  const c = slk.acting(e.target);
  if (!c) {
    // On no control: a press on a message's text selects it, and one
    // outside every message acts on nothing. A press on a control whose
    // click lands on none is refused, but for the browser's own click on
    // what holds the control: a field that grew as the press gave it the
    // cursor, or his mouse dragged off the control before its release.
    if (!aim.el) return true;
    const held = aim.el.isConnected && e.target.contains(aim.el) && (inField(aim.el) || (e.detail > 0 && Math.hypot(e.clientX - aim.x, e.clientY - aim.y) > 4));
    return held || refuse(a);
  }
  if (isAim(c, aim)) return true;
  // A label's click is its control's; Enter in a form's field clicks its
  // submit button; an arrow on a radio clicks the next of its group.
  if (aim.el?.tagName === 'LABEL' && aim.el.control === c) return true;
  if (aim.el?.form && c?.form === aim.el.form && c.type === 'submit' && a.kind === 'key') return true;
  if (a.kind === 'key' && aim.el?.type === 'radio' && c.type === 'radio' && c.name === aim.el.name && c.form === aim.el.form) return true;
  return refuse(a);
}
// slk.pressDrags says the press whose button is down became a drag of
// the row it pressed (dragrows.js): its release drops the row, and is
// no click on it. So neither its mouseup nor the click the browser makes
// of it is judged against what the press aimed at, whatever slk drew on
// that row while it was held (its age, a new reply), and none says "The
// page moved. Click again." The drag's own listener swallows the click.
slk.pressDrags = () => {
  if (act?.kind === 'press' && !act.released) act.drags = true;
};
// ownDown says whether e may act by its pointerdown: a click a pointer
// made (detail > 0) only when its own pointerdown, the last one, was
// admitted at the gate's decision (downJudged); any other event, yes.
const ownDown = (e) => !((e.type === 'click' || e.type === 'auxclick') && e.detail > 0) || (downJudged.no === pressCount && downJudged.ok);
// waitedEnd judges the release of press w his keys' wait stopped
// (w.waited), as aimed judges an admitted press's click: a click off its
// aim refuses it once; one whose element was taken out of the page, even
// if put back (its aim's detached, the rule of an admitted press's
// release), gets no click from Chrome, and is refused at its pointerup.
// No mouseup comes for it: the gate prevented its pointerdown's default.
function waitedEnd(e, w) {
  if (w.refused || !w.aim) return;
  if (e.type === 'click' || e.type === 'auxclick') aimed(e, w);
  else if ((e.type === 'pointerup' || e.type === 'mouseup') && w.aim.detached) refuse(w);
}
// liftedOn is what a finger lifted on (e, its pointerup, in press a):
// what lies at the point. Chrome moves a tap near a control onto it (its
// touch adjustment), so the pointerdown's target can be the name or the
// link beside the text at the point: with the same element at the point
// as at the pointerdown (aim.under), nothing moved, and it lifted on the
// press's own target.
const liftedOn = (e, a) => {
  const at = document.elementFromPoint(e.clientX, e.clientY);
  return !at || at === a.aim?.under ? e.target : at;
};
// releasedOffAim says whether press p's release came where it was pressed
// (within 4 px: he did not drag) off what it aimed at: off its control (on
// another, or on none), or, pressed on a message's text, off that
// message: what lies there moved under his held button.
const releasedOffAim = (p) => {
  if (!p.up || Math.hypot(p.up.x - p.aim.x, p.up.y - p.aim.y) > 4) return false;
  const c = slk.acting(p.up.on);
  return p.aim.el ? !c || !isAim(c, p.aim) : messageOf(p.up.on) !== p.aim.msg;
};
// offAim says whether e, a late click or a touch's mouse event before it,
// lands off aim: with what the press was on taken out of the page since,
// in another message, or on another control (aimed's rule for a click).
function offAim(e, aim) {
  if (aim.detached) return true;
  const m = messageOf(e.target);
  if (m && m !== aim.msg) return true;
  const c = slk.acting(e.target);
  return !!c && !isAim(c, aim) && !(aim.el?.tagName === 'LABEL' && aim.el.control === c);
}
// isAim says whether c is the control aim was taken on, as it was then:
// the same element with the same identity. One the page drew again in
// its place is not: the press's element left the page, and a press is
// refused once for that, mouse or finger.
const isAim = (c, aim) => c === aim.el && slk.identity(c) === aim.id;
// clickChangedAim keeps a control his own click changed in place the
// control he aimed at: a section header's fold turns its aria-expanded
// and a toggle its aria-pressed, both part of its identity, and the next
// click of a double click is his on that control, as both clicks act in
// the Slack app. list is the page's own changes, never slk's apply, and
// counts only once the click was let through; the control keeps its
// record too, so it has not moved for the still rule. One drawn again is
// another element and stays refused.
function clickChangedAim(list) {
  const aim = act?.kind === 'press' && act.clicked && act.admitted && !act.closed && !act.refused ? act.aim : null;
  if (!aim?.el?.isConnected || !list.some((m) => aim.el.contains(m.target))) return;
  const id = slk.identity(aim.el);
  const r = records.get(aim.el);
  if (r?.id === aim.id) r.id = id;
  aim.id = id;
}
// spaceOff says whether the control a Space's keydown was on (aim) left
// the page, even if put back (Chrome then clicks nothing at the keyup),
// or changed since: no field where Space types (a check box or a radio
// button is clicked by it, spaceClicks).
const spaceOff = (aim) => !!aim?.el && (!inField(aim.el) || spaceClicks(aim.el)) && (aim.detached || !aim.el.isConnected || slk.identity(aim.el) !== aim.id);
// spaceClicks says whether Space on el, where the cursor is, is a click
// the browser makes at the key's keyup: a button, a summary, a check box,
// a radio button or an input of a button's type. A link scrolls on Space,
// a text field types it, and a control of the stylesheet's alone (the
// pointer cursor) gets no click from it.
const spaceClicks = (el) => !!el?.matches?.('button, summary, input:is([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"])');
// spaceActed says whether a Space's keydown ran its control's act itself:
// a handler prevented its default (a question's answer or its dismissal,
// which take their own button out), so the browser clicks nothing at its
// keyup, whatever the act sent; or the act sent already.
const spaceActed = (a) => a.sent.length > 0 || !!a.aim?.down?.defaultPrevented;
// refuse stops the rest of a's events: the click does nothing. The next
// press is a new act, even one this near. It is the one place a refused
// press says so, and it says one thing, the toast. refusalSaid keeps
// its words until a click that acts takes them off the key line (gate).
let refusalSaid = '';
function refuse(a) {
  if (!a.refused) slk.toast((refusalSaid = a.kind === 'key' ? 'The page moved. Press again.' : 'The page moved. Click again.'));
  a.refused = true;
  // It closes no layer, and with one open the cursor is in the top one:
  // its mousedown may have put it in a box under it.
  a.closesAtClick = null;
  cursorToTop();
  if (a.kind !== 'key' || keptAim(a.aim)) choice.givenBack();
  return false;
}
// keptAim says whether a refused key's control was drawn again by slk
// (it left the page; W8 givenBack takes where the page gave the cursor
// back). A control the page changed in place under his key, the same
// element with another identity, is no give-back.
const keptAim = (aim) => !aim?.el || !aim.el.isConnected || slk.identity(aim.el) === aim.id;

// ---------- The keys go where the reader chose ----------

// A key goes where the reader's own last input left the keys (keyboardAt):
// one value of one shape for every kind of focus, ids only. Its parts are
// the list, the channel column (slk's conversation or view), a cover of
// the page's own over it (search, pins, the Inbox), the thread column,
// and each open layer, each with its target; its focus is the part the
// keys are in and, in it, what the next key acts on (a box and what it
// writes to, a message, a row, a layer's field or row). That place, with
// slk's place counter his choice refers to (slk moves the counter exactly
// when it moves its place: pagePlace, internal/ui), is chosen: { place, gen }. Beside it,
// approved[part] is the target he last approved for each part. chosen,
// approved and the counter of the last commit applied live in one closure
// (choice), whose writers are the only code that writes them
// (tools/pagetest/static.mjs; docs/fork.md, "The reader's choice names
// slk's place counter"). What he approved (approved, keysIn, and the
// tables landings, groundMoves and namesPlace that feed them) stops no
// key of his: W4 approves every part the page shows. It still decides
// three things. Where a reload puts his keys back (firstPaint). Which
// writer writes: W1 only where the part his keys end in is approved,
// and where it is not the choice follows at that same end (judgeEnd:
// W4, then W1 again) unless the act was refused; W2, W3, W6 and W9 only
// when the gate admitted just before their commit (seen.admitted, which
// asks approval; W9 asks it of the place after as well); W7 and W8 only
// in a part he approved (mayTake). One that writes nothing leaves
// chosen as it was, and W4 takes the place at his next act. And which
// names the page keeps for the send guard's words (keptNameKeys).
//
//   W1 actEnds        his act the gate let act ends: where it left the keys;
//                     a part his act itself made or changed (a layer, a
//                     cover) is approved, no other
//   W2 moverCommit    a commit by a moving request of his last act, or
//                     one whose answer the page lands his keys on
//   W3 terminalCommit a commit of a key in slk's terminal, proven later
//                     than his last act in the page
//   W4 follows        slk moved, or the browser took the cursor from
//                     where his act left it: his keys are where they are
//                     now, at slk's counter now, and every part the page
//                     shows is approved
//   W5 stayPut        his request refused or failed, or he gave up waiting:
//                     where his act left the keys, the counter unchanged
//   W6 ownCommit      a commit by a request of his last act that is no
//                     mover, which moved nothing of slk's
//   W7 windowMoves    his window's width moved his keys to the column
//                     that shows: still in the layer they were in, slk
//                     unmoved since he chose (mayTake), they are where
//                     they are now; approves no part
//   W8 givenBack      his press refused where slk drew what he pressed
//                     again (a key: unless changed in place, keptAim), slk
//                     unmoved since he chose (mayTake): where the page
//                     gave the cursor back, in a place he approved
//
// and the first paint, which sets it once. W2, W3 and W6 approve the parts
// whose target that commit changed, no other. Each writer that takes a
// commit asks of the time just before it: the counter before it is
// chosen's, and the gate would have let an input act. A commit by no
// one, and a snapshot, write nothing.
//
// The gate (admit) lets every act of his act where his keys are, once
// the page has painted, with two exceptions: before the first paint the
// page shows nothing he could have chosen, and while chosen waits for R
// (his own request that moves the keys) an act does nothing and the key
// line says "Opening…" (Esc stops waiting). When slk moved since he chose
// (it opened a thread, switched, closed a layer, or the page loaded
// again), nothing is said and nothing is held: his choice follows his
// keys to where they are (W4), and the key acts there. The part with the
// keyboard shows where that is. One thing is kept back, a send from a box
// slk gave another thread or conversation (retargeted).
//
//   slk.writesTo(field, target, { sends })  target() names what field
//       writes to now (a box: its thread or conversation), so a field the
//       page draws again is the same place, and one that writes elsewhere
//       is not. sends: its send is one the send guard keeps back (the
//       boxes, the Claude Code panel's box). named: what the guard's
//       refusal calls the place the field writes to now, where that is
//       not another thread or conversation (the panel's box over a
//       stopped session); when it gives nothing the place has the name
//       the page gives it (boxNow).
const writesTo = new WeakMap(); // field -> () => what it writes to now
const sendFields = new Set(); // the fields whose send the one send guard keeps back
const writesToNamed = new WeakMap(); // field -> () => the refusal's name for it, or ''
slk.writesTo = (field, target, { sends = false, named = null } = {}) => {
  writesTo.set(field, target);
  if (sends) sendFields.add(field);
  if (named) writesToNamed.set(field, named);
};
let opening = false; // the key line says "Opening…": chosen has waited waitNamedAfter ms, or an act came while it waits
const waitNamedAfter = 150; // ms: a wait for slk's answer shorter than this is not named

// slk's answer to a request that names a counter it has moved from, as
// slk says it (slkMoved, internal/ui): an upload so refused sent nothing
// and offers Retry (files.js).
const movedReason = 'slk moved; nothing was sent.';

// slk's place counter as the wire carries it, in a commit's before and
// place and in every request's place: { process, n } (PlaceCounter,
// internal/gui). Two are the same only when both fields are.
const counterOf = (c) => (c && typeof c.process === 'string' && Number.isFinite(c.n) ? { process: c.process, n: c.n } : null);
const sameCounter = (a, b) => !!a && !!b && a.process === b.process && a.n === b.n;
// The tab keeps the reader's choice whole (the counter, the place with its
// parts, focus and names, and what he approved).
const keptGenKey = 'slk.place';

// changedParts lists the parts whose target differs between the places a
// and b, a part either has (a layer opened or closed included).
const changedParts = (a, b) => [...new Set([...Object.keys(a.parts), ...Object.keys(b.parts)])].filter((p) => (a.parts[p] || '') !== (b.parts[p] || ''));

// The ground parts, where his keys are when no layer takes them, by
// column: the list, the conversation's column (its cover too) and the
// thread's.
const groundParts = ['list', 'channel', 'thread'];
const columnOfPart = (p) => (p === 'cover' ? 'channel' : groundParts.includes(p) ? p : '');
const groundPart = (p) => !!columnOfPart(p);
// columnOf is the ground part el is in, by its column.
const columnOf = (el) => (el?.closest?.('#list') ? 'list' : el?.closest?.('#col-main') ? 'thread' : el?.closest?.('#col-chan') ? 'channel' : '');
// groundOf is the whole ground focus of place: its part, that part's
// target, and what his next key acts on there: a field and what it
// writes to, or the selected message or the list's stop (place.sel),
// whatever control of the column has the cursor (a button his own
// request draws again, Star turning Unstar, or a button whose menu
// gives the cursor back to none, is still where he put his keys); the
// column with none; null in a layer.
const groundThing = ({ focus: f, sel = '' }) => (f.field !== undefined ? { field: f.field, target: f.target } : /^(msg|list) /.test(f.at || '') ? { at: f.at } : /^(msg|list) /.test(sel) ? { at: sel } : { col: f.col });
const groundOf = (place) => (groundPart(place.focus.part) ? { part: place.focus.part, target: place.parts[place.focus.part] || '', focus: JSON.stringify(groundThing(place)) } : null);
// lands declares, inside his act, where it leaves his keys: the ground
// part it names ('list', 'channel', 'thread'), 'returns' or 'opens a
// layer'. The choke points that move the keys declare (select,
// slk.focusColumn, slk.cursor, the list): one that moves the cursor
// before its focus events, one that moves no cursor once it moved the
// keys. The last declaration of the act holds at its end, and one that
// names a ground part lands at once: an act that selects a message and
// opens a question on it leaves his keys on that message under it.
slk.lands = (decl) => {
  if (!act || act.closed || !act.admitted) return;
  act.lands = decl;
  choice.landNow(decl);
};
// declaredBy is the declaration of act a, whose keys are at place now,
// its end: its own (a press in a column that left the cursor on the body
// declares that column); else his key that let go of a
// ground field's cursor (Esc, Enter on a select, or his press on its key
// line hint), his press on empty ground outside the columns (from the
// body: one from a field leaves the cursor there) and his Tab off the page's last
// control (the browser's own bar has the cursor) name the keyboard's
// column, where his keys go; else the cursor in a field or on a control of the ground names
// its column. His Tab
// onto a control outside every column (the pinned sidebar's, before the
// search field) names the keyboard's column too: his next key is still
// that column's. A cursor
// left on the body names nothing, and one in a layer names nothing (the
// layer keeps keysIn).
function declaredBy(a, place) {
  // His press on a control of the ground that opened the layer on top (the
  // list's Jump to…): the ground under it is the column he pressed in,
  // which the layer gives the cursor back to (focusFrom).
  const opener = slk.top() && focusFrom.get(slk.top());
  if (a.lands === 'opens a layer' && a.pressedOn && opener?.contains(a.pressedOn) && columnOf(opener)) return columnOf(opener);
  if (a.lands) return a.lands;
  const on = document.activeElement;
  const body = !on || on === document.body;
  if (body && ((a.keyFromField && !slk.top()) || a.emptyGround || a.tab)) return keyboardPart();
  if (body || slk.layers.some((l) => l.open() && l.el?.()?.contains(on))) return '';
  return columnOf(on) || (a.tab ? keyboardPart() : '');
}
// keyboardPart is the ground part slk's keyboard is in.
const keyboardPart = () => (slk.list?.active() ? 'list' : slk.col?.closest?.('#col-main') ? 'thread' : 'channel');
// landings declares, for each action slk takes from the page (pageActions
// in internal/ui, the wire's types in internal/gui), where its commit
// leaves his keys (W2): the ground part it names, 'here' (the ground
// part his act was in when it sent it: an edit box, a button's answer),
// 'returns' (it closes what has his keys), 'opens a layer', or 'stays'
// (it moves no keys, and W2 never takes it). 'channel|thread' names the
// conversation or its thread, as slk picks, as Slack does (a next
// unread, a jump, a mark, an Inbox row, a link, another workspace, a
// send or a reply that is a slash command such as /open, a command
// from the command line (:open) or the commands menu, a message
// shortcut, a link or an app Home's button that opens a conversation or
// a thread): his own act names where it goes, from a box or a layer.
// tools/pagetest/static.mjs fails on a type with no entry.
const landings = {
  reply: 'channel|thread', send: 'channel|thread', 'open-thread': 'thread', 'close-thread': 'channel|thread', older: 'stays', newest: 'stays',
  draft: 'stays', 'complete-list': 'stays', attach: 'stays', detach: 'stays',
  'open-conversation': 'list', 'jump-list': 'stays', jump: 'channel|thread', 'open-search-result': 'channel|thread',
  react: 'stays', 'emoji-list': 'stays', 'begin-edit': 'here', edit: 'here', delete: 'channel|thread', press: 'here', 'open-link': 'channel|thread',
  'load-images': 'stays', 'message-more': 'stays', copy: 'stays', 'open-link-in': 'stays', 'forward-list': 'stays', forward: 'stays', 'remove-preview': 'stays',
  'open-view': 'channel', 'threads-open': 'thread', 'threads-more': 'stays', 'activity-open': 'channel|thread', 'activity-read': 'stays', 'activity-unread-only': 'stays',
  'drafts-open': 'channel|thread', 'drafts-delete': 'stays', 'inbox-open': 'channel|thread', 'inbox-done': 'stays', 'inbox-fetch': 'stays',
  'mark-unread': 'stays', command: 'channel|thread', star: 'stays', 'hide-author': 'stays', 'hidden-list': 'stays', 'unhide-author': 'stays',
  'walk-unread': 'channel|thread', 'walk-mentions': 'channel|thread', 'walk-history': 'channel|thread', 'open-slack-link': 'channel|thread', 'toggle-activity': 'channel',
  'switch-workspace': 'channel|thread', 'open-mentioned-channel': 'channel|thread', 'show-pane': 'stays',
  'set-mark': 'stays', 'set-channel-mark': 'stays', 'jump-to-mark': 'channel|thread', 'back-jump': 'channel|thread', 'delete-mark': 'stays', 'marks-list': 'stays',
  profile: 'stays', 'copy-profile': 'stays', 'people-list': 'stays', 'open-direct-message': 'channel',
  presence: 'stays', 'set-status': 'stays', 'presence-open': 'stays', 'status-emoji-list': 'stays',
  'pins-list': 'stays', 'pins-open': 'channel|thread', 'dm-order': 'stays', 'search-here': 'channel|thread', 'search-step': 'channel|thread',
  'form-submit': 'returns', 'form-close': 'returns', 'form-open-in-slack': 'returns', 'shortcut-list': 'stays', 'shortcut-run': 'channel|thread',
  'apphome-tab': 'channel', 'apphome-press': 'channel|thread', 'command-line': 'channel|thread', 'draft-preview': 'stays', look: 'stays',
  // Folded messages (foldrules.js, folddialog.js): a rule changes how
  // messages are drawn where he is; a rule saved closes the dialog it
  // was saved from.
  'save-fold-rule': 'returns', 'set-fold-rule-on': 'stays', 'remove-fold-rule': 'stays', 'move-fold-rule': 'stays', 'undo-fold-rule': 'stays', 'fold-rule-preview': 'stays',
  // Pinned threads (pinned.js, picker.js, threadstate.js): an open of a
  // pinned thread, and a pin with open, open it in slk's thread panel; a
  // move in the sidebar, its Undo, a change of a thread group, the preview
  // and a Claude Code session move none of the reader's keys (the sidebar puts its
  // own row back by its late arrival).
  'open-pinned-thread': 'thread', 'pin-thread': 'thread', 'unpin-thread': 'stays', 'settle-thread': 'stays', 'unsettle-thread': 'stays',
  'snooze-thread': 'stays', 'wake-thread': 'stays', 'undo-thread-move': 'channel|thread', 'preview-thread': 'stays', 'start-session': 'stays',
  'send-to-session': 'stays', 'answer-session': 'stays', 'interrupt-session': 'stays', 'stop-session': 'stays', 'set-session-option': 'stays',
  'read-session-options': 'stays', 'continue-session': 'stays',
  'rename-thread': 'stays', 'auto-rename-thread': 'stays', // a pinned thread's title (pinnedtitle.js)
  'set-thread-group': 'stays', 'new-thread-group': 'stays', 'edit-thread-group': 'stays', 'ungroup-threads': 'stays',
  // Settings (settings.js): a setting and a theme file name no place.
  'set-setting': 'stays', 'reset-setting': 'stays', 'add-theme': 'stays', 'remove-theme': 'stays',
  'place-thread': 'stays', 'place-thread-group': 'stays', // a row or a group dragged to a place (pinneddrag.js)
  // A thread listed in the sidebar without a pin, and taken out of it
  // (unpinned.js, pinned.js): slk's place stays; the page's own t moves
  // the view, and the close-thread that follows the second closes the
  // thread (columns.js).
  'show-thread-full': 'stays', 'close-unpinned-thread': 'stays', 'pin-thread-in-place': 'stays',
};

// groundMoves gives, for each type whose landing is a ground part (landings),
// what its commit may change of the ground, each part with one rule for
// its target (rowOf):
//   named      the target his request named: the conversation it names
//              (the mentioned one for open-mentioned-channel, the view
//              for open-view), the thread it names, closed when it names
//              none (open-thread names its message, whose thread it is)
//   closed     the part is closed after it
//   same       the part keeps its target: only what it shows changes
//   slk picks  the request cannot name the target before slk's answer,
//              as slk's terminal moves (each says why)
// A part a row does not list is not his request's to change.
// tools/pagetest/static.mjs fails on a type with a ground landing and no
// row.
const movesSame = { channel: 'same', thread: 'same' };
const movesPicks = { channel: 'slk picks', thread: 'slk picks' };
const groundMoves = {
  // A reply or a send of text moves nothing: his next words go to the
  // same box. One whose text is a slash command is slashMoves'.
  reply: movesSame, send: movesSame,
  'open-thread': { channel: 'same', thread: 'named' }, 'close-thread': { channel: 'same', thread: 'closed' },
  'open-conversation': { channel: 'named', thread: 'closed' }, jump: { channel: 'named', thread: 'closed' },
  'open-search-result': { channel: 'named', thread: 'named', cover: 'closed' },
  'begin-edit': movesSame, edit: movesSame, press: movesSame, delete: movesSame, 'search-here': movesSame, 'search-step': movesSame, 'shortcut-run': movesSame, 'apphome-press': movesSame,
  // slk reads the link: a conversation, a message or a thread.
  'open-link': movesPicks, 'open-slack-link': movesPicks,
  'open-view': { channel: 'named', thread: 'closed' }, 'threads-open': { channel: 'same', thread: 'named' },
  // The Activity and Drafts rows are named by their keys: slk reads
  // where each goes (a thread, or a message in its conversation).
  'activity-open': movesPicks, 'drafts-open': movesPicks,
  'inbox-open': { channel: 'named', thread: 'named', cover: 'closed' },
  // A command of the header's menus does what slk's command does.
  command: movesPicks,
  // The next unread, the next mention, back and forward in slk's history,
  // Activity or back, another workspace's last place, a mark, the last
  // jump, a direct message Slack opens or finds, a line of slk's command
  // line: slk works each out from what it holds.
  'walk-unread': movesPicks, 'walk-mentions': movesPicks, 'walk-history': movesPicks, 'switch-workspace': movesPicks,
  'jump-to-mark': movesPicks, 'back-jump': movesPicks, 'command-line': movesPicks,
  // Activity or back leaves the thread as it is (pageToggleActivity).
  'toggle-activity': { channel: 'slk picks', thread: 'same' },
  // A direct message Slack opens or finds; every switch closes the thread.
  'open-direct-message': { channel: 'slk picks', thread: 'closed' },
  'open-mentioned-channel': { channel: 'named', thread: 'closed' },
  // A bookmark goes to its link, and a pin's thread is slk's.
  'pins-open': { ...movesPicks, cover: 'closed' },
  // An app's Home is named by slk's view of it.
  'apphome-tab': { channel: 'slk picks', thread: 'same' },
  // A pinned thread opens in the thread panel, the conversation as it is.
  'open-pinned-thread': { channel: 'same', thread: 'named' }, 'pin-thread': { channel: 'same', thread: 'named' },
  // An Undo moves nothing of slk's: the page lands his keys (pageLands).
  'undo-thread-move': movesSame,
};

// slashMoves is a reply's or a send's row when its text is a slash
// command (slashText, as movesPlace tests it): /open or /msg goes where
// its text says, as slk reads it.
const slashMoves = { reply: movesPicks, send: movesPicks };

// threadsViewMoves is the row of a request for the Threads view (the
// view's open, or the Jump list's Threads row): slk opens the view's
// selected thread (ThreadsViewActivatedMsg), which the request cannot
// name.
const threadsViewMoves = { 'open-view': { channel: 'named', thread: 'slk picks' }, jump: { channel: 'named', thread: 'slk picks' } };
// threadsViewID is the Jump list's Threads row (channelfinder.ThreadsViewID).
const threadsViewID = '__slk_view_threads';
// rowOf is the row a request's commit is held to, from what it named.
const rowOf = (named) => (named.slash && slashMoves[named.type]) || (named.view === 'threads' && threadsViewMoves[named.type]) || groundMoves[named.type] || {};

// namesPlace says, for each type with a groundMoves row, whether his
// request names where it goes: a row, a link, a mark, a workspace or a
// tab he picked. Its commit approves the parts it lands him in
// (namedLanding) even where slk had put them there before it, so his own
// jump to where slk moved under a layer is never left as slk's move. A send or
// a reply (a slash command's too) lands where he already is; the next
// unread or mention, slk's history and its commands go where slk works
// out. tools/pagetest/static.mjs fails on a groundMoves type with no
// entry, and on an entry for another type.
const namesPlace = {
  reply: false, send: false, 'open-thread': true, 'close-thread': false, 'open-conversation': true, jump: true, 'open-search-result': true,
  'begin-edit': false, edit: false, press: false, delete: false, 'search-here': false, 'search-step': false, 'shortcut-run': false, 'apphome-press': false,
  'open-link': true, 'open-slack-link': true, 'open-view': true, 'threads-open': true, 'activity-open': true, 'drafts-open': true, 'inbox-open': true,
  command: false, 'walk-unread': false, 'walk-mentions': false, 'walk-history': false, 'switch-workspace': true, 'jump-to-mark': true, 'back-jump': false,
  'command-line': false, 'toggle-activity': false, 'open-direct-message': true, 'open-mentioned-channel': true, 'pins-open': true, 'apphome-tab': true,
  'open-pinned-thread': true, 'pin-thread': true, 'undo-thread-move': false,
};
// namedLanding is the parts of place a commit of sent lands him in by
// his naming (namesPlace): each part its row names that holds the named
// target, and each part whose target slk picks that is open.
const namedLanding = (sent, place) => (sent.named.slash || !namesPlace[sent.type] ? [] : Object.entries(rowOf(sent.named))
  .filter(([p, rule]) => place.parts[p] && (rule === 'slk picks' || (rule === 'named' && meets(rule, place.parts[p], '', p, sent.named))))
  .map(([p]) => p));

// onAMessage is the types that act on one message: slk refuses each when
// the message it names is not in its pane (pageMessage in internal/ui).
// post refuses one that names no message the page shows there
// (shownMessage) before slk hears of it, so a key or a click that found no
// message sends nothing.
const onAMessage = new Set(['react', 'begin-edit', 'edit', 'delete', 'press', 'load-images', 'message-more', 'copy', 'open-link-in', 'forward', 'remove-preview', 'mark-unread', 'open-thread', 'shortcut-run', 'profile', 'open-mentioned-channel', 'hide-author', 'set-mark']);
// shownMessage says whether the page shows the message action names, in
// the conversation or thread it names (slk.message's id and slk.place):
// a name of the page's own, never one only trimmed or shaped like one.
const shownMessage = (a) => ['m-', 'c-'].some((p) => {
  const el = a.message ? document.getElementById(p + a.message) : null;
  return !!el?.matches('article.msg') && slk.place(el) === `${a.team || ''} ${a.channel || ''}/${a.thread || ''}`;
});

// pageLands is the types whose answer the page itself lands his keys on
// (landing.js: a pin opened, a search match; edit.js: a saved edit
// closes its box; delete.js: the message his keys were on goes), though
// slk's place may not move: W2 takes their commits as a mover's.
slk.pageLands = new Set();

const choice = (() => {
  // chosen: { place, gen, waiting, waitingType, since, sent, at }: where
  // the reader chose (a keyboardAt) and the counter it refers to; the
  // request of his act the keys wait for, its type and token; every
  // request his act sent; actedAt when it was written (a later act
  // makes the requests no longer his last act's); and keysMovedAt (write).
  let chosen = null;
  let counter = null; // the counter of the last commit applied
  // approved: part -> the target he last approved for it. A part with
  // no entry, or another target, is not approved: with his keys there
  // the choice follows (W4), at the end of the act that put them there
  // (judgeEnd) or at his next act (the gate). approved.keysIn is the
  // ground focus he last put his keys in (groundOf): written only by
  // land.
  let approved = Object.freeze({});
  // closedOver is the choice W2 wrote when his request closed a layer and
  // left his keys in a ground focus that is not the one he put them in:
  // what was under the layer changed while it was open.
  let closedOver = null;
  const keep = () => {
    try {
      const { place } = chosen;
      sessionStorage.setItem(keptGenKey, JSON.stringify({
        ...chosen.gen, approved,
        place: { key: place.key, parts: place.parts, focus: place.focus, letters: place.letters, lettersArriveLater: place.lettersArriveLater, names: place.names },
      }));
    } catch {
      // A page with no storage opens as a new one after a reload.
    }
  };
  const kept = () => {
    try {
      const k = JSON.parse(sessionStorage.getItem(keptGenKey));
      const gen = counterOf(k);
      return gen && k.place?.parts && k.approved ? { gen, place: k.place, approved: k.approved } : null;
    } catch {
      return null;
    }
  };
  // chosen is frozen through and through (but the layers and messages its
  // place names, which are the page's): what choice hands out cannot be
  // written through. keysMovedAt is slk's count of moves of his keys
  // (keysMovedBySlk) when the place was taken: a write that keeps the
  // place he chose (W5, actSent) keeps it.
  const write = (c) => {
    const place = c.place.names ? c.place : { ...c.place, names: namesOf(c.place) };
    chosen = Object.freeze({
      ...c,
      keysMovedAt: c.place === chosen?.place ? chosen.keysMovedAt : keysMovedBySlk,
      place: Object.freeze({ ...place, letters: Object.freeze(place.letters.map((l) => Object.freeze([...l]))) }),
      gen: c.gen && Object.freeze({ ...c.gen }),
      sent: Object.freeze([...c.sent]),
    });
    keep();
  };
  // approve approves, for each part listed, the target it has in place.
  const approve = (parts, place) => {
    const next = { ...approved };
    if (parts.includes('keysIn')) throw new Error('approve: keysIn is land\'s');
    const names = place.names || namesOf(place);
    for (const p of parts) {
      if (place.parts[p]) next[p] = place.parts[p];
      else delete next[p];
      remember(place.parts[p], names[p]);
    }
    approved = Object.freeze(next);
  };
  // ofLastAct says whether by is a request of his last act: the one the
  // keys wait for or one his act sent, with no act of his since.
  const ofLastAct = (by) => !!chosen && !!by && chosen.at === actedAt && (by === chosen.waiting || chosen.sent.includes(by));
  const isApproved = (place) => (approved[place.focus.part] || '') === (place.parts[place.focus.part] || '');
  // land writes approved.keysIn for decl, the declaration of the act or
  // the writer: 'list', 'channel' or 'thread' names the ground part his
  // keys go to, and the ground focus there is approved when his keys are
  // in that part (in another, nothing is written, and the fourth clause
  // holds); 'returns', 'opens a layer' and 'stays' write nothing. The one
  // place keysIn is written (tools/pagetest/static.mjs).
  const land = (place, decl) => {
    const g = groundOf(place);
    if (!g || !(decl || '').split('|').filter((d) => groundParts.includes(d)).includes(columnOfPart(g.part))) return;
    approved = Object.freeze({ ...approved, keysIn: g });
    if (chosen) keep();
  };
  // groundOk is the fourth clause: when his keys are in the ground (no
  // layer takes his next key), the whole ground focus is the one he put
  // them in.
  const groundOk = (place) => !groundPart(place.focus.part) || JSON.stringify(approved.keysIn || null) === JSON.stringify(groundOf(place));
  // closedOverNow: his request closed a layer over a ground that
  // changed, and he has not chosen since.
  const closedOverNow = () => !!chosen && closedOver === chosen;
  // landNow: a declaration of his act's, where his keys are now, in a
  // part whose target he approved.
  const landNow = (decl) => {
    const place = keyboardAt();
    if (chosen && isApproved(place)) land(place, decl);
  };
  // landUnder: the ground under any layer is where he put his keys,
  // unless they were in a field (where they go back to, not the column),
  // when his window's width moved them to the column that shows
  // (columns.js) or slk's terminal showed it to him (W3).
  const landUnder = (back = false) => {
    const g = back ? groundBack() : groundUnder();
    if (chosen && isApproved(g) && (back || !JSON.parse(approved.keysIn?.focus || '{}').field)) land(g, columnOfPart(g.focus.part));
  };
  // mayTake asks, for W7 and W8, which take where his keys are now with
  // no act or commit of his: slk moved nothing since he chose, its place
  // counter or his keys (the count chosen noted), and he approved the
  // part they are in. Writes nothing.
  const mayTake = (place) => !!chosen && sameCounter(counter, chosen.gen) && chosen.keysMovedAt === keysMovedBySlk && isApproved(place);
  const admits = (place = keyboardAt()) => !!chosen && sameCounter(counter, chosen.gen) && samePlace(chosen.place, place) && isApproved(place) && groundOk(place);
  // admitsText: slk moved nothing since he chose, and what moved is only
  // where in its part his cursor is, in a part he approved: in the
  // ground, the part and target he last put his keys in (keysIn), and
  // no layer of his closed over a ground that changed.
  const admitsText = (place = keyboardAt()) => !!chosen && sameCounter(counter, chosen.gen) && JSON.stringify(chosen.place.parts) === JSON.stringify(place.parts) && isApproved(place) && !closedOverNow() && (!groundPart(place.focus.part) || (approved.keysIn?.part === place.focus.part && approved.keysIn?.target === (place.parts[place.focus.part] || '')));
  return {
    chosen: () => chosen,
    counter: () => counter,
    landNow,
    landUnder,
    // approved is what he approved, part by part.
    approved: () => approved,
    // closed forgets what he approved of a layer place no longer has: a
    // layer that opens again is a new one. A ground part keeps it: the
    // thread slk closes and opens again is the one he approved.
    closed(place) {
      approve(Object.keys(approved).filter((p) => p.startsWith('layer ') && !place.parts[p]), place);
    },
    // admits is the gate's test: the counter of the last commit applied
    // is chosen's, the keys are where he chose, and the part they are in
    // shows what he approved there.
    admits,
    admitsText,
    // look notes, just before commit's parts are applied, what the
    // writers ask of that time; t0 is when the page asked for it; was is
    // the place then, so a writer approves what the commit changed.
    look: (commit, t0) => ({ commit, t0, before: counterOf(commit.before), after: counterOf(commit.place), admitted: admits(), was: keyboardAt() }),
    // applied takes the counter of the commit just applied (a snapshot's
    // too).
    applied(seen) {
      counter = seen.after;
    },
    // firstPaint sets chosen once, at the first paint after slk's store is
    // fed: the place painted. A new tab approves every part it shows (the
    // page opening is his act) at the counter of the commit painted. A
    // reload keeps the tab's last counter and what he approved, so a part
    // that changed since, or a counter that moved, is W4's to take at his
    // next act; another slk process approved nothing of his. It answers
    // what the tab kept, or null for a new tab.
    firstPaint(seen) {
      if (chosen) return false;
      const was = kept();
      let place = keyboardAt();
      if (!was) {
        approve(Object.keys(place.parts), place);
        land(place, columnOfPart(place.focus.part));
      } else if (was.gen.process === seen.after?.process) {
        approved = Object.freeze({ ...was.approved });
        // The reload puts his keys back in the ground part he had put
        // them in, when it still shows the same target (what was selected
        // is not kept, so his next key acts on what the page shows now);
        // with a target that changed they stay where the page loaded them.
        const k = approved.keysIn;
        const back = k && k.part !== place.focus.part && place.parts[k.part] === k.target;
        if (back && k.part === 'list') slk.list?.enter();
        else if (back) {
          const at = performance.now();
          slk.focusColumn(document.getElementById(k.part), { at, acted: () => actedAt > at });
        }
        if (back) place = keyboardAt();
        const g = groundOf(place);
        if (k && g && k.part === g.part && k.target === g.target) land(place, columnOfPart(g.part));
      }
      write({ place, gen: was?.gen || seen.after, sent: [], at: actedAt });
      return { kept: was };
    },
    // W1: his act the gate let act ends, and the keys are where it left
    // them; the counter stays. A part whose target his act made or changed
    // (a layer he opened, a cover) is his, and approved. If the part the
    // keys end in shows a target he has not approved, nothing is written
    // here: judgeEnd, its one caller, has the choice follow (W4) and
    // writes the end again, unless the act was refused.
    actEnds(a, place) {
      if (!a.admitted || !chosen) return false;
      if (a.from) approve(changedParts(a.from, place).filter((p) => place.parts[p]), place);
      if (!isApproved(place)) return false;
      // Under a layer open at the end, what the act declared lands in the
      // ground under it: the field or control of the ground his cursor is
      // on (a menu his press on that control opened, where the cursor
      // comes back to), or the column's selection his act made.
      const decl = declaredBy(a, place);
      const at = decl && !groundPart(place.focus.part) ? keyboardAt(cursorBack(), { under: true }) : place;
      if (isApproved(at)) land(at, decl);
      // A request of his act that names where it goes (namesPlace) lands
      // his keys as its type declares (landings): its own landing (W2)
      // then puts them where he named.
      for (const id of a.sent) {
        const type = sentRequests.get(id)?.type;
        if (namesPlace[type] && isApproved(place)) land(place, landings[type]);
      }
      if (!groundOk(place)) return false;
      // A move of the pointer, or an act that moved nothing and sent
      // nothing (a second press on a button still sending), leaves his
      // requests where they were: what he sent before it still settles
      // where slk's answer leaves the keys.
      const idle = a.kind === 'hover' || (!a.sent.length && samePlace(chosen.place, place));
      const sent = idle ? [...new Set([...chosen.sent, ...a.sent])] : a.sent;
      write(a.moving
        ? { place, gen: chosen.gen, waiting: a.moving, waitingType: a.movingType, since: a.movingSince, sent, at: actedAt }
        : { place, gen: chosen.gen, sent, at: actedAt });
      return true;
    },
    // W1, after the act: a request sent on the live ticket of his last
    // act (slk.post's since) is that act's request too.
    actSent(id) {
      if (!chosen || chosen.at !== actedAt) return false;
      write({ ...chosen, sent: [...chosen.sent, id] });
      return true;
    },
    // W2: a commit by a moving request of his last act (or one whose
    // answer the page itself lands his keys on, slk.pageLands), with the counter
    // before it his choice's and the gate admitting just before it: the
    // keys are where it leaves them, at its counter, and what it changed
    // is approved. endsWait: it settles the request the keys wait for.
    moverCommit(seen, endsWait) {
      const by = seen.commit.by;
      const as = sentRequests.get(by);
      // One the page lands moves no place of slk's: a commit of it that
      // does is not his.
      const landed = slk.pageLands.has(as?.type) && sameCounter(seen.after, chosen.gen);
      if (!ofLastAct(by) || !(as?.moves || landed) || !sameCounter(seen.before, chosen.gen) || !seen.admitted) return false;
      const waits = endsWait ? {} : { waiting: chosen.waiting, waitingType: chosen.waitingType, since: chosen.since };
      const place = keyboardAt();
      const sent = sentRequests.get(by);
      approve([...new Set([...changedParts(seen.was, place), ...namedLanding(sent, place)])], place);
      land(place, landings[sent.type] === 'here' ? sent.from : landings[sent.type] || '');
      write({ place, gen: seen.after, ...waits, sent: chosen.sent, at: chosen.at });
      if (Object.keys(seen.was.parts).some((p) => p.startsWith('layer ') && !place.parts[p]) && !groundOk(place)) closedOver = chosen;
      return true;
    },
    // W3: a commit of a key in slk's terminal, with the counter before it
    // his choice's, the gate admitting just before it, and the key proven
    // later than his last act in the page (keyLaterThanAct). What it
    // changed is approved.
    terminalCommit(seen) {
      const { commit } = seen;
      if (!chosen || !keyLaterThanAct(commit, seen.t0)) return false;
      if (!sameCounter(seen.before, chosen.gen) || !seen.admitted) return false;
      const place = keyboardAt();
      approve(changedParts(seen.was, place), place);
      // He looked at the terminal, which showed him the ground, under
      // any layer his keys are in: closing it lands where the cursor goes
      // back to, as that ground is now (groundBack), a box too.
      if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));
      else landUnder(true);
      write({ place, gen: seen.after, sent: [], at: actedAt });
      return true;
    },
    // W4: slk moved since he chose, or the browser took the cursor from
    // where his act left it (a field his own press hid): his keys are
    // where they are now (place), at the counter of the last commit
    // applied, and every part the page shows is approved. Nothing is said
    // and nothing is held: the gate asks for it at his next act, and the
    // end of an act for where that act left his keys.
    follows(at) {
      if (!chosen) return false;
      const place = at || keyboardAt();
      approve(Object.keys({ ...approved, ...place.parts }).filter((p) => p !== 'keysIn'), place);
      if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));
      else landUnder(true);
      write({ place, gen: counter, sent: [], at: actedAt });
      return true;
    },
    // W5: his request was refused or failed, or slk settled it where W2
    // could not take it, or he gave up waiting for it: the keys stay where
    // his act left them, at his choice's counter, and the request is no
    // longer his. A counter that moved meanwhile is followed at his next
    // input (W4).
    stayPut() {
      if (!chosen) return false;
      write({ place: chosen.place, gen: chosen.gen, sent: [], at: actedAt });
      return true;
    },
    // W6: a commit by a request of his last act that is no mover (a star,
    // a reaction), which moved nothing of slk's (the counter before and
    // after it his choice's), with the gate admitting just before it: the
    // keys are where it leaves them (Star turns Unstar), and what it
    // changed is approved.
    ownCommit(seen) {
      const by = seen.commit.by;
      const as = sentRequests.get(by);
      if (!ofLastAct(by) || !as || as.moves || !sameCounter(seen.before, chosen.gen) || !sameCounter(seen.after, chosen.gen) || !seen.admitted) return false;
      const place = keyboardAt();
      approve(changedParts(seen.was, place), place);
      write({ ...chosen, place });
      return true;
    },
    // W9: the app's answer to his own press took the button his keys were
    // on (slk.pressAnswered), in a commit by no request that moved nothing
    // of slk's (the counter before and after it his choice's), the press
    // (id) a request of his last act, the gate admitting just before it,
    // and his keys still in the ground part they were in, on the target
    // it showed: the keys are on the message he pressed in (watchTyping
    // selects it), or on the page's selection once that message is gone.
    // No part is approved: the part shows the target he approved.
    pressAnswered(seen, id, place) {
      const part = seen.was.focus.part;
      if (!ofLastAct(id) || !seen.admitted || !sameCounter(seen.before, chosen.gen) || !sameCounter(seen.after, chosen.gen)) return false;
      if (!groundPart(part) || place.focus.part !== part || (place.parts[part] || '') !== (seen.was.parts[part] || '') || !isApproved(place)) return false;
      land(place, columnOfPart(part));
      write({ ...chosen, place });
      return true;
    },
    // W7: his window's width moved his keys to the column that shows
    // (columns.js). The ground under any layer is where he put them when
    // he approved its target (landUnder); no part is approved here. With
    // slk unmoved since he chose (mayTake) and his keys still in the
    // layer they were in, they are where they are now. A layer the width
    // closed (a menu or picker whose message it hid), or no layer, leaves
    // chosen as it was: his next key follows where they are (W4).
    // W8: his press refused where slk drew what he pressed again, slk
    // unmoved since he chose (mayTake; inside his own request's wait slk
    // may have moved his keys): the keys are where the
    // page gave the cursor back, in a place he approved. What his last
    // act sent and waits for stays his: the refused press sent nothing.
    givenBack() {
      const place = keyboardAt();
      if (!mayTake(place)) return false;
      write({ ...chosen, place });
      if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));
      return true;
    },
    windowMoves() {
      landUnder();
      if (!chosen) return false;
      const place = keyboardAt();
      const took = mayTake(place) && place.focus.part.startsWith('layer ') && place.focus.part === chosen.place.focus.part;
      if (took) write({ ...chosen, place });
      return took;
    },
  };
})();

// keyboardAt is the place the keys act on, with the cursor on a (the
// element that has it, by default): one value of one shape, whatever has
// the cursor. parts: each part and its target, ids only (partsNow).
// focus: the part the keys are in and what the next key acts on there:
// a field, what it writes to, whether it shows and its picker's row; or
// the column and its row or message (selectedAt). Its key is built here
// and nowhere else (tools/pagetest/static.mjs), and samePlace compares
// all of it. under: the place in the ground, as if no layer were open.
function keyboardAt(a = document.activeElement, { under = false } = {}) {
  const top = under ? null : slk.top();
  const parts = partsNow();
  let focus;
  let lettersFrom = top;
  // An open layer takes his next key even while a field of the ground has
  // the cursor (a form slk opened takes any key, forms.js): the layer is
  // the focus.
  if (inField(a) && (!top || top.el?.()?.contains(a) || top.inPlace)) {
    const owner = slk.layers.find((l) => l.open() && l.el?.()?.contains(a)) || null;
    const anchor = a.id || `${a.parentElement?.closest('[id]')?.id || ''}>${a.tagName.toLowerCase()}`;
    const picker = pickerAt(a);
    focus = {
      part: owner ? layerPart(owner) : partOfField(a),
      field: `${anchor}|${a.getAttribute('aria-label') || ''}`,
      target: writesTo.get(a)?.() ?? '',
      shows: !!a.getClientRects().length,
      row: picker && !picker.byText ? rowName(picker) || 'no row' : '',
    };
    if (top === owner) lettersFrom = null;
  } else {
    // A control of a column with the cursor (Tab took it there, or a
    // press) is in that column, whichever the keyboard's is.
    const own = !top && a && a !== document.body ? columnOf(a) : '';
    const col = own || (slk.list?.active() ? 'list' : slk.col?.id || '');
    const part = top ? layerPart(top) : col === 'list' ? 'list' : col === 'channel' ? (parts.cover ? 'cover' : 'channel') : 'thread';
    focus = { part, col, at: selectedAt(top, col, a) };
  }
  return {
    key: JSON.stringify([parts, focus]),
    parts, focus,
    // What his next key moves from in the ground, whatever control has
    // the cursor (groundOf). No part of identity.
    sel: top || focus.field !== undefined ? '' : selectedAt(null, focus.col, document.body),
    letters: lettersOf(lettersFrom),
    lettersArriveLater: !!lettersFrom?.lettersArriveLater,
  };
}
// For tools/pagetest: the place now.
slk.keyboardAt = () => keyboardAt().key;
// For tools/pagetest: the ground focus he last put his keys in (keysIn),
// read only.
slk.keysIn = () => choice.approved().keysIn || null;
// groundUnder is the ground his keys go back to when every layer closes:
// the keyboard's column and what it has selected.
function groundUnder() {
  const parts = partsNow();
  const col = slk.list?.active() ? 'list' : slk.col?.id || '';
  const part = col === 'list' ? 'list' : col === 'channel' ? (parts.cover ? 'cover' : 'channel') : 'thread';
  return { parts, focus: { part, col, at: selectedAt(null, col, document.body) } };
}
// groundBack is the ground his keys go back to when the top layer
// closes: where the cursor came from into it (focusFrom), a box too,
// while that is in the ground; else groundUnder.
function groundBack() {
  const l = slk.top();
  const el = l && focusFrom.get(l);
  // An element inside a layer, open or closed, is no ground: a closed
  // layer's element stays on the page (the emoji picker's search field).
  return el?.isConnected && columnOf(el) && !slk.layers.some((x) => x.el?.()?.contains(el)) ? keyboardAt(el, { under: true }) : groundUnder();
}
slk.windowMoved = () => choice.windowMoves();
// partsNow is each part the page shows and its target: the list (no
// target of its own), the channel column's conversation or slk's view, a
// cover of the page's own, the thread column's thread, and each open
// layer, bottom to top: what it is about and its own identity. Never what
// shows: a thread over the channel in a narrow pane, or the thread
// zoomed, changes no target.
function partsNow() {
  const view = slk.viewKey?.() || '';
  const conv = shownIn('channel');
  const parts = { list: 'list', channel: view ? `view ${view}` : conv ? `conv ${conv}` : '', thread: shownIn('thread') };
  const cover = slk.coverKey?.() || '';
  if (cover) parts.cover = `cover ${cover}`;
  for (const l of openLayers()) parts[layerPart(l)] = `${aboutKey(l.target?.())}|${l.ident?.() || ''}`;
  return parts;
}
const layerPart = (l) => `layer ${l.name}`;
// openLayers lists the open layers, bottom to top.
const openLayers = () => slk.layers.filter((l) => l.open()).sort((x, y) => x.rank - y.rank);
// partOfField is the part a field outside every layer writes in.
function partOfField(a) {
  if (slk.coverHas?.(a)) return 'cover';
  if (a.closest('#col-chan')) return 'channel';
  if (a.closest('#col-main')) return 'thread';
  if (a.closest('#list')) return 'list';
  return '';
}
// aboutKey names the message a layer is about, or ''.
const aboutKey = (msg) => (msg ? `${msg.id} ${msg.place}` : '');
// lettersOf names what each letter of a layer acts on: its cap -> the
// identity of the control that carries it, for the layer's controls that
// carry a key cap and do something (shown; a link with its address). A
// question drawn again with the same words but other answers, or its
// letters on other answers, is another place (samePlace). A cap that
// shows another key while its control has the cursor (a question's ↵)
// is named by its data-letter, the key that acts on it wherever the
// cursor is.
const lettersOf = (layer) => {
  const el = layer?.el?.();
  if (!el) return [];
  return [...el.querySelectorAll(controlSel)]
    .map((c) => [[...c.querySelectorAll('kbd')].map((k) => k.dataset.letter ?? k.textContent).filter(Boolean).join(' '), c])
    .filter(([cap, c]) => cap && c.getClientRects().length && !c.matches('a:not([href])'))
    .map(([cap, c]) => [cap, slk.identity(c)]);
};
// samePlace says whether the keys are at chosen, the place p: the same
// place, and the same letters acting on the same controls. A layer that
// says lettersArriveLater (a profile card, which shows its Copy email and Open
// in Slack once slk has the profile) takes a letter that arrives later as
// moving nothing he chose: every key it does not claim does nothing, so
// the new letter takes a key that did nothing before
// (tools/pagetest/layers-keys.mjs walks it). Every other layer does
// something with a key it does not name (a question or a menu closes),
// so there a new letter would turn a key he knew into another act
// (docs/fork.md, "What a letter acts on is part of the place").
function samePlace(p, now) {
  if (p.key !== now.key) return false;
  const has = new Map(now.letters);
  if (!p.letters.every(([cap, id]) => has.get(cap) === id)) return false;
  return p.lettersArriveLater || now.letters.length === p.letters.length;
}
// selectedAt names what Enter and the keys of a row act on where the
// keys are, with the cursor on a; selectedEl is that row or message, by
// the state of what has the keys, never by what the DOM holds or shows
// (tools/pagetest/static.mjs): in a layer, its keyboard's row (the open
// layer's own, row()), else the control in it that has the cursor;
// otherwise the control that has the cursor, else the column's row: the
// list's stop; over the conversation's column a cover's or a view's row
// (slk.overRow), and never a message under it; else the selected
// message. A closed layer gives nothing: only the open top one is asked.
function selectedEl(top, col, a = document.activeElement) {
  const focused = a && a !== document.body && slk.acting(a) ? a : null;
  if (top) {
    const r = top.row?.() || (focused && top.el?.()?.contains(focused) ? focused : null);
    return r && { el: r };
  }
  // In the list the keyboard's stop is the row or header the keys act on,
  // whether or not it has the cursor: a list slk draws again takes it.
  if (col === 'list' && (!focused || document.getElementById('list').contains(focused))) return { list: slk.list.stop() };
  if (focused) return { el: focused };
  if (col === 'channel' && slk.overColumn?.()) {
    const r = slk.overRow?.();
    return r ? { el: r } : null;
  }
  const msg = slk.selected?.();
  return msg ? { el: msg.el, msg } : null;
}
function selectedAt(top, col, a = document.activeElement) {
  const s = selectedEl(top, col, a);
  if (!s) return '';
  if (s.list !== undefined) return `list ${s.list}`;
  return s.msg ? `msg ${s.msg.id} ${s.msg.place}` : slk.identity(s.el);
}
// shownIn is what the column's part shows: its workspace and its
// conversation or thread, or '' for none.
function shownIn(id) {
  const root = document.getElementById(id)?.firstElementChild;
  return root?.dataset.thread ? `${root.dataset.team || ''} ${root.dataset.thread}` : '';
}

// ---------- What the page calls things ----------

// The page names each part and what the keys act on by what the reader
// reads on the page: a conversation by its name, a thread by its
// conversation, its first message's author and time, and its first
// words; a layer by its kind and what it is about. namesOf takes them
// for a place when it is taken (a place he chose keeps the names it had);
// none is part of the place's identity.
//
// layerKinds names each kind of layer with a noun: the table is total
// (tools/pagetest/static.mjs), and a layer with no entry is named as
// such.
const layerKinds = {
  'all-keys': 'list of all keys', 'command-line': 'command line', commands: 'commands menu', form: 'form', forward: 'forward picker',
  jump: 'jump box', 'list-filter': 'list filter', 'marks-list': 'list of marks', 'marks-wait': 'prompt for a mark letter', more: 'More menu',
  'pinned-snooze': 'snooze menu', 'pinned-row': 'thread menu', 'pinned-sessions': 'sessions list', 'pinned-groups': 'thread group menu', 'pinned-group': 'group menu',
  'new-message': 'New message picker', presence: 'presence menu', profile: 'profile card', react: 'emoji picker', shortcuts: 'shortcuts menu',
  viewer: 'image viewer', workspaces: 'workspaces menu', 'pinned-field': 'group name field', 'session-option': 'Claude Code option menu',
  'pinned-rename': 'title field', palette: 'list of actions', settings: 'Settings panel', 'fold-rule': 'rule dialog',
  'fold-list': 'list of the rules here', 'fold-all': 'dialog of all rules',
};
slk.layerKinds = layerKinds;
const kindOfLayer = (name) => (slk.ask?.kinds?.has(name) ? 'question' : layerKinds[name] || `layer with no name (${name})`);
// plain is untrusted text as a line: no newlines, no direction controls.
const plain = (s) => (s || '').replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
// wordsIn is el's text with a space where its lines break: at a <br> and
// around a block (a paragraph, a list item, a quote, a line of a code
// block), which textContent runs together ("the noteline two"). Inline
// markup parts no word.
const lineEnds = 'br, p, div, li, blockquote, pre, h3, span.l';
function wordsIn(el) {
  let out = '';
  for (const n of el?.childNodes || []) {
    if (n.nodeType === Node.TEXT_NODE) out += n.data;
    else if (n.nodeType === Node.ELEMENT_NODE) out += n.matches(lineEnds) ? ` ${wordsIn(n)} ` : wordsIn(n);
  }
  return out;
}
// cutWords cuts s to n characters at most, at a word's end (inside a
// word only when its first word is longer than that), with an ellipsis.
const cutWords = (s, n = 40) => {
  if (s.length <= n) return s;
  const end = s.slice(0, n).search(/\s\S*$/);
  return `${s.slice(0, end > 0 ? end : n - 1).trimEnd()}…`;
};
// hmOf is the time as the message el shows it, without its AM or PM
// (a run's later messages leave that out).
function hmOf(el) {
  const t = el.querySelector('time.time');
  return t ? [...t.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim() : '';
}
// messageNames names the message el: its author, its time and day, and
// its first words (or what stands in for none), with what the ladder
// needs: its Slack time stamp, all its words and its date.
function messageNames(el) {
  let first = el;
  while (first && !(first.matches('article.msg') && !first.classList.contains('cont'))) first = first.previousElementSibling;
  const who = plain(first?.querySelector('.who .name')?.textContent) || 'someone';
  // The day from the time's title ("Tuesday, November 14th at 10:12 AM",
  // "Today").
  const t = el.querySelector('time.time');
  const hm = hmOf(el);
  const ampm = t?.querySelector('.ampm')?.textContent || first?.querySelector('time.time .ampm')?.textContent || '';
  const when = t?.title || '';
  const at = when.lastIndexOf(' at ');
  const day = at >= 0 ? when.slice(0, at) : when;
  const body = el.querySelector(':scope > .main > .body');
  const words = plain([...(body?.children || [])].filter((c) => !c.matches('.reacts, .file, .files, .att, .edited, .unfurl')).map(wordsIn).join(' '));
  const stand = plain(body?.querySelector('.fname')?.textContent) || plain(body?.querySelector('.att')?.textContent);
  const ts = el.id.replace(/^[a-z]+-/, '');
  const date = /^\d+(\.\d+)?$/.test(ts) ? new Date(Number(ts) * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
  return { key: msgKey(el), pre: '', who, hm, ampm, day, date, ts, words: words || stand, quote: words ? cutWords(words) : stand ? cutWords(stand) : '', none: !words && !stand };
}
// msgKey tells the message el from every other: its column's
// conversation or thread and its id.
const msgKey = (el) => `${shownIn(el.closest('.stream-in')?.id)} ${el.id}`;

// ---------- One name for each target ----------
//
// A message, and a thread by its first message, is named by its author,
// its time and its first words. When another the page knows reads the
// same, the ladder tells them apart. It adds a step only when that step
// tells this one from one that still reads alike: the day as the page
// names it, the date, the time with its seconds, more of its words (to
// the first that differs, about 120 characters), then the seconds with
// the fraction of Slack's time stamp, which no two messages of one
// conversation share. No position ("the 2nd of 3"): a position changes
// as messages load. A name walks it against the rivals namesOf found:
// the other messages loaded in that conversation, and what he approved.
const ladderSteps = ['day', 'date', 'secs', 'words', 'frac'];
const secsOf = (ts) => String(Math.floor(Number(ts) || 0) % 60).padStart(2, '0');
function whenOf(n, on = {}) {
  const t = !n.hm ? '' : on.frac ? `${n.hm}:${secsOf(n.ts)}.${n.ts.split('.')[1] || '0'}` : on.secs ? `${n.hm}:${secsOf(n.ts)}` : n.hm;
  const clock = t ? `${t}${n.ampm ? ` ${n.ampm}` : ''}` : 'sending';
  return [on.day && n.day, on.date && n.date, clock].filter(Boolean).join(', ');
}
function quoteOf(n, on = {}) {
  if (!on.words) return n.quote;
  const w = n.words.split(' ');
  const s = cutWords(w.slice(0, on.words).join(' '), 120);
  return on.words < w.length && !s.endsWith('…') ? `${s}…` : s;
}
const labelOf = (n, on) => `${n.pre || ''}${n.who}, ${whenOf(n, on)}\n${quoteOf(n, on)}`;
// wordsApart is how many of n's words tell it from each of rivals: up
// to the first that differs from the one that differs last.
function wordsApart(n, rivals) {
  const mine = n.words.split(' ');
  let most = 0;
  for (const o of rivals) {
    const theirs = o.words.split(' ');
    let i = 0;
    while (i < mine.length && mine[i] === theirs[i]) i++;
    most = Math.max(most, i + 1);
  }
  return Math.min(most, mine.length);
}
// ladder is the steps n's name takes so that it reads unlike every
// message in others that is not n.
function ladder(n, others) {
  const on = {};
  let rivals = others.filter((o) => o?.who !== undefined && o.key !== n.key && labelOf(o, on) === labelOf(n, on));
  for (const step of ladderSteps) {
    if (!rivals.length) break;
    on[step] = step === 'words' ? wordsApart(n, rivals) : true;
    const left = rivals.filter((o) => labelOf(o, on) === labelOf(n, on));
    if (left.length === rivals.length) delete on[step];
    rivals = left;
  }
  return on;
}
const messageName = (n, on) => `${n.who}'s message, ${whenOf(n, on)}`;
// alikeIn is the messages loaded in the column root (a .stream-in) that
// read like n by author and minute, for the ladder; pre is what their
// names start with.
function alikeIn(root, n, pre = '', keyOf = msgKey) {
  const out = [];
  for (const el of root?.querySelectorAll('article.msg') || []) {
    if (hmOf(el) !== n.hm) continue;
    const m = messageNames(el);
    if (m.who === n.who && m.ts !== n.ts) out.push({ ...m, pre, key: keyOf(el, m) });
  }
  return out;
}
// ---------- The record of names ----------
//
// nameRecord is every conversation, thread, view and form the page has
// named in a refusal to send (boxNow), approved (approve), or met as a rival that reads the
// same (rivalsOf), each with the parts its name is built from, so that a
// look-alike named after the first one's messages left the page is still
// told from it. It also keeps every part's name line the page showed, with
// the one target it named (lines), and every pair of that line and the
// focus line under it, with the one target and focus they named (pairs).
// A name is a function of its target's parts and the record (nameOfPart):
// the record only grows, so a name gains a rung only when a rival enters.
// It lives in sessionStorage, so a reload keeps it, and in memory, so the
// rule holds where sessionStorage throws. One record per page at one
// address (docs/fork.md).
const namesKey = 'slk.names';
const nameRecord = (() => {
  let entries = new Map(); // key -> { kind, key, parts }, oldest use first
  let lines = new Map(); // a part's name line -> its target's key
  let pairs = new Map(); // name line + focus line -> target key + focus
  let cap = 500;
  try {
    const k = JSON.parse(sessionStorage.getItem(namesKey));
    if (k) {
      entries = new Map(k.entries);
      lines = new Map(k.lines);
      pairs = new Map(k.pairs);
    }
  } catch {
    // No storage: the record starts empty and lives in memory.
  }
  const save = () => {
    try {
      sessionStorage.setItem(namesKey, JSON.stringify({ entries: [...entries], lines: [...lines], pairs: [...pairs] }));
    } catch {
      // In memory only.
    }
  };
  // Threads and forms past the cap leave, the least recently used first,
  // but never the baseline or a target he approved; a conversation and a
  // view stay until the page closes (the channel list bounds them). A
  // line leaves only with its target.
  const capped = (e) => e.kind === 'thread' || e.kind === 'form';
  const evict = () => {
    let n = [...entries.values()].filter(capped).length;
    if (n <= cap) return;
    const keep = keptNameKeys();
    for (const e of [...entries.values()]) {
      if (n <= cap) break;
      if (!capped(e) || keep.has(e.key)) continue;
      entries.delete(e.key);
      for (const [t, k] of lines) if (k === e.key) lines.delete(t);
      for (const [t, k] of pairs) if (k.split('\n')[0] === e.key) pairs.delete(t);
      n--;
    }
  };
  return {
    // put enters or refreshes (delete, then set) a target with its parts.
    put(kind, key, parts) {
      const was = entries.get(key);
      entries.delete(key);
      entries.set(key, { kind, key, parts });
      evict();
      if (!was || JSON.stringify(was.parts) !== JSON.stringify(parts)) save();
    },
    of: (kind) => [...entries.values()].filter((e) => e.kind === kind),
    has: (key) => entries.has(key),
    lineOwner: (line) => lines.get(line),
    pairOwner: (pair) => pairs.get(pair),
    // shown records a line and its pair as the page shows them.
    shown(line, key, pair, focusKey) {
      if (lines.get(line) === key && pairs.get(pair) === focusKey) return;
      lines.set(line, key);
      pairs.set(pair, focusKey);
      save();
    },
    // For the tests: a new sitting, and a low cap.
    forget() {
      entries = new Map();
      lines = new Map();
      pairs = new Map();
      save();
    },
    setCap(n) {
      cap = n;
      evict();
      save();
    },
    size: () => ({ entries: entries.size, lines: lines.size, pairs: pairs.size }),
  };
})();
// For the tests: forget starts a new sitting, with what he approved that
// the page shows now.
slk.names = {
  forget() {
    nameRecord.forget();
    const shows = partsNow();
    for (const [p, t] of Object.entries(choice.approved())) if (p !== 'keysIn' && shows[p] === t) remember(t, named.get(t));
  },
  setCap: nameRecord.setCap,
  size: nameRecord.size,
  has: nameRecord.has,
};
// keptNameKeys is what the record never lets go of: the targets he
// approved and his choice's.
function keptNameKeys() {
  const keys = new Set();
  const add = (p, t) => t && keys.add(p === 'layer form' ? formKeyOf(t) : stemOf(t));
  const ok = choice.approved();
  for (const [p, t] of Object.entries(ok)) add(p === 'keysIn' ? t?.part : p, p === 'keysIn' ? t?.target : t);
  for (const [p, t] of Object.entries(choice.chosen()?.place.parts || {})) add(p, t);
  return keys;
}
// nameKeyOf is the record's key for a part's target, e its names: a form
// by its view, whatever step the app draws; a search by its scope and
// query in its workspace; anything else by its target.
const nameKeyOf = (target, e) => (e?.kind === 'form' ? formKeyOf(target) : `${stemOf(target || '')}${target?.startsWith('cover ') && e?.team ? ` ${e.team}` : ''}`);
// formKeyOf is a form layer's target by its view alone ('|T1 V1'), not
// the message it is about.
const formKeyOf = (target) => stemOf(target || '').replace(/^[^|]*/, '');
// recordable is the kind of record entry a part's names make: a
// conversation, a thread, a view or a form; nothing for any other layer.
const recordable = (e) => (e?.kind === 'conversation' || e?.kind === 'view' || e?.kind === 'form' ? e.kind : e?.kind === 'thread' && e.msg ? 'thread' : '');
// partsOf is what the record keeps of e, a part's names (namesOf): what
// its name is built from, never a DOM node.
function partsOf(e) {
  switch (recordable(e)) {
    case 'conversation': return { bold: e.bold, id: e.id, team: e.team, ws: e.ws };
    case 'view': return { bold: e.bold, quote: e.quote || '', team: e.team, ws: e.ws };
    case 'form': return { bold: e.bold, from: e.from || '', opened: e.opened || '', view: e.view || '', team: e.team || '' };
    case 'thread': return { ...e.msg, team: e.team, ws: e.ws, conv: e.conv };
    default: return null;
  }
}
// remember enters the target of a part's names in the record.
function remember(target, e) {
  const kind = recordable(e);
  if (kind && target) nameRecord.put(kind, nameKeyOf(target, e), partsOf(e));
}

// The rungs of each kind, readable ones first and an id last: the last
// rung of every kind is unique (a conversation's id, a thread's
// conversation and time stamp, a view's workspace id, a form's view id).
const rungsOf = {
  thread: ['ws', 'day', 'date', 'secs', 'words', 'frac', 'id'],
  conversation: ['ws', 'id'],
  view: ['ws', 'id'],
  form: ['since', 'id'],
};
const wsIn = (p, on) => (on.ws && p.ws ? `${p.ws} › ` : '');
// lineOf is the name line of a record entry's parts p at rungs on: the
// bold name with what stands beside it, as drawn.
function lineOf(kind, p, on) {
  switch (kind) {
    case 'thread': {
      const bold = `${wsIn(p, on)}${p.pre || ''}${p.who}, ${whenOf(p, on)}${on.id ? ` (${p.conv || ''} ${p.ts})` : ''}`;
      return { bold, quote: p.none ? '' : quoteOf(p, on), none: !!p.none };
    }
    case 'conversation': return { bold: `${wsIn(p, on)}${p.bold}${on.id ? ` (${p.id})` : ''}`, quote: '' };
    case 'view': return { bold: `${wsIn(p, on)}${p.bold}${on.id ? ` (${p.team})` : ''}`, quote: p.quote || '' };
    case 'form': return { bold: p.bold, quote: '', from: p.from, since: on.since || on.id ? `opened ${p.opened}${on.id ? `, form ${p.view}` : ''}` : '' };
    default: return { bold: p.bold, quote: p.quote || '' };
  }
}
const textOfLine = (l) => [l.bold, l.of ? `for ${l.of}` : '', l.from ? `from ${l.from}` : '', l.since ? `(${l.since})` : '', l.none ? '(a message with no text)' : '', l.quote ? `“${l.quote}”` : ''].filter(Boolean).join(' ');
// ties says whether a and b, the parts of two entries of kind, read the
// same at rungs on. A thread's root from a row (Threads, Inbox) has no
// clock as the page shows it, only its time stamp: it ties at a time rung
// unless the time stamp tells them apart in every time zone.
function ties(kind, a, b, on) {
  if (kind !== 'thread' || (a.hm && b.hm)) return textOfLine(lineOf(kind, a, on)) === textOfLine(lineOf(kind, b, on));
  if ((on.ws && a.ws !== b.ws) || (a.pre || '') !== (b.pre || '') || a.who !== b.who || quoteOf(a, on) !== quoteOf(b, on)) return false;
  const ta = Number(a.ts);
  const tb = Number(b.ts);
  if (Math.floor(ta / 60) % 60 !== Math.floor(tb / 60) % 60) return false;
  if (on.date && Math.abs(ta - tb) >= 86400) return false;
  if ((on.secs || on.frac) && Math.floor(ta) % 60 !== Math.floor(tb) % 60) return false;
  if ((on.frac || on.id) && a.ts !== b.ts) return false;
  return true;
}
// climb is the rungs that tell me, the parts of an entry of kind, from
// every rival: a rung is taken only when it tells me from one that still
// reads the same.
function climb(kind, me, rivals) {
  const on = {};
  let left = rivals.filter((o) => ties(kind, me, o, on));
  for (const rung of rungsOf[kind]) {
    if (!left.length) break;
    on[rung] = rung === 'words' ? wordsApart(me, left) : true;
    const still = left.filter((o) => ties(kind, me, o, on));
    if (still.length === left.length) delete on[rung];
    left = still;
  }
  return on;
}
// nextRung is on with the next rung of kind it does not take yet (words:
// every word), or null after the last.
function nextRung(kind, me, on) {
  const rung = rungsOf[kind].find((r) => !on[r] || (r === 'words' && on.words < me.words.split(' ').length));
  return rung ? { ...on, [rung]: rung === 'words' ? me.words.split(' ').length : true } : null;
}
// rivalsOf is every entry that may read like me (kind, key): the record's
// of that kind, and what the page shows that reads the same when its rungs
// are plain: for a conversation, a row of the channel list; for a thread,
// a root loaded anywhere (the channel column, Threads, Inbox). One that
// ties goes into the record, so it stays a rival after it unloads.
function rivalsOf(kind, key, me) {
  if (kind === 'conversation') {
    for (const row of document.querySelectorAll('#list .ls[data-team] .lrow[data-id]')) {
      const team = row.closest('.ls').dataset.team;
      const k = `conv ${team} ${row.dataset.id}/`;
      // A channel's row shows its # as a shape; its header, in its title.
      const nm = plain(row.querySelector('.nm')?.textContent);
      const bold = row.querySelector('.g')?.textContent === '#' ? `#${nm}` : nm;
      if (k !== key && bold === me.bold) nameRecord.put('conversation', k, { bold, id: row.dataset.id, team, ws: workspaceName(team) });
    }
  }
  if (kind === 'thread') {
    for (const o of loadedRoots(me)) if (o.key !== key && ties(kind, me, o, {})) nameRecord.put('thread', o.key, o);
  }
  return nameRecord.of(kind).filter((e) => e.key !== key).map((e) => e.parts);
}
// loadedRoots is every thread's root the page shows (the channel column's
// messages, the Threads view's and the Inbox's rows) by author, as a
// record entry's parts with the thread's key.
function loadedRoots(me) {
  const out = [];
  const chan = shownIn('channel');
  const conv = chan.split(' ')[1] || '';
  const team = chan.split(' ')[0];
  const convName = plain(document.querySelector('#chan-head .head-in')?.dataset.title);
  for (const el of document.querySelectorAll('#channel article.msg')) {
    const m = messageNames(el);
    if (m.who === me.who && /^\d+\.\d+$/.test(m.ts)) out.push({ ...m, key: `${chan}${m.ts}`, pre: convName ? `${convName} › ` : '', team, ws: workspaceName(team), conv: conv.replace(/\/$/, '') });
  }
  for (const row of document.querySelectorAll('.vrow.trow[data-thread], .vrow.irow[data-thread]')) {
    const ts = row.dataset.thread;
    const who = plain(row.querySelector('.who .name, .by')?.textContent);
    if (!ts || who !== me.who) continue;
    const t = row.closest('.vw')?.dataset.team || '';
    const words = plain(wordsIn(row.querySelector('.body')).replace(row.querySelector('.by')?.textContent || '', ''));
    // The row's conversation as a thread's header names it (render.go,
    // threadWhere): a channel with its "#", whether the row's shape is
    // the "#" or a private channel's lock (threadsview.go,
    // conversationLabel; list.go, rowShape), any other by its name
    // alone, without the count a group's shape shows.
    const cn = plain(row.querySelector('.where .cn')?.textContent);
    const g = row.querySelector('.where .g');
    const name = cn && g && (g.textContent === '#' || g.getAttribute('aria-label') === 'private channel') ? `#${cn}` : cn;
    out.push({ key: `${t} ${row.dataset.channel}/${ts}`, pre: name ? `${name} › ` : '', who, ts, hm: '', words, quote: cutWords(words), none: !words, team: t, ws: workspaceName(t), conv: row.dataset.channel });
  }
  return out;
}
// nameOfPart is the one function that finishes a part's name line (and
// the only way one reaches his eyes, tools/pagetest/static.mjs): the
// name a conversation, a thread, a view or a form takes against its
// rivals; when that line, or the pair of it and the focus line (focus,
// with focusKey, what the focus names), is the record's for another
// target, it climbs again, to the id. Any other part's line is as namesOf
// has it. It returns the line and the focus as drawn.
function nameOfPart(target, e, focus, focusKey, okTeam = '') {
  const kind = recordable(e);
  if (!kind) return { line: { ...e }, focus };
  const key = nameKeyOf(target, e);
  const me = { ...partsOf(e), key };
  remember(target, e);
  let on = climb(kind, me, rivalsOf(kind, key, me));
  if (okTeam && me.ws && me.team && me.team !== okTeam) on = { ...on, ws: true };
  let f = focus;
  for (;;) {
    const line = { ...e, ...lineOf(kind, me, on) };
    const text = textOfLine(line);
    const owner = nameRecord.lineOwner(text);
    const pairOwner = nameRecord.pairOwner(`${text}\n${focusText(f)}`);
    // Another focus of this target that reads the same (two fields of one
    // form, each "in its field") is no other target's: no rung of the
    // target's tells them apart, so it takes none. A message climbs below.
    const ownPair = pairOwner?.split('\n')[0] === key && !f?.msg;
    if ((!owner || owner === key) && (!pairOwner || pairOwner === `${key}\n${focusKey}` || ownPair)) {
      nameRecord.shown(text, key, `${text}\n${focusText(f)}`, `${key}\n${focusKey}`);
      return { line, focus: f };
    }
    // The pair is another focus's in this target: a message the focus
    // names takes every rung of its time.
    if (owner === key && f?.msg && !f.climbed) {
      const all = { day: true, date: true, secs: true, frac: true };
      f = { ...f, bold: messageName(f.msg, all), quote: f.noQuote ? '' : quoteOf(f.msg, all), climbed: true };
      continue;
    }
    const up = nextRung(kind, me, on);
    if (!up) {
      nameRecord.shown(text, key, `${text}\n${focusText(f)}`, `${key}\n${focusKey}`);
      return { line, focus: f };
    }
    on = up;
  }
}
// focusKeyOf is what a focus names, for the record's pairs: a field by
// its id in its layer, not the words the layer shows (a form drawn again
// is the same form, the same field). A focus in a layer names nothing of
// the column under it (col, where his keys go when it closes, which no
// line draws): the same form over the thread and over the channel is one
// focus.
const focusKeyOf = (f) => {
  const { col, ...rest } = f;
  const g = f.part?.startsWith('layer ') ? rest : f;
  return JSON.stringify(g.target ? { ...g, target: stemOf(g.target) } : g);
};
const focusText = (f) => (f ? [f.pre, f.bold || '', f.quote ? `“${f.quote}”` : '', f.post || ''].filter(Boolean).join(' ') : '');

// named keeps the names namesOf last gave each target, for the record
// of what he approved (slk.names.forget).
const named = new Map();
// convName names the conversation the channel column shows: #name, or
// every person of a direct message.
function convName(id) {
  const title = plain(document.querySelector('#chan-head .head-in')?.dataset.title);
  if (!title || title === 'slk' || title.replace(/^#/, '') === id) return `a conversation slk has not named yet (id ${id})`;
  return title;
}
const workspaceName = (team) => plain(slk.workspaceName?.(team)) || `a workspace slk has not named yet (id ${team})`;
// teamOf is the workspace of a channel part's target ('conv T C/' or
// 'view name T …').
const teamOf = (t) => (t || '').split(' ')[t?.startsWith('view ') ? 2 : 1] || '';
// namesOf names each part of place p and what its focus acts on, as the
// page shows them now: { [part]: { kind, bold, quote }, focus: { pre,
// bold, quote } }. a is what had the cursor when p was taken.
function namesOf(p, a = document.activeElement) {
  const names = {};
  const chanTeam = teamOf(p.parts.channel);
  for (const [part, target] of Object.entries(p.parts)) {
    if (!target) continue;
    if (part === 'list') names.list = { kind: 'channel list', bold: 'the channel list' };
    else if (part === 'channel') {
      if (target.startsWith('view ')) names.channel = { kind: 'view', bold: plain(slk.viewName?.()) || 'a view', team: teamOf(target), ws: workspaceName(teamOf(target)) };
      else {
        const id = target.split(' ')[2].replace(/\/$/, '');
        names.channel = { kind: 'conversation', bold: convName(id), id, team: teamOf(target), ws: workspaceName(teamOf(target)) };
      }
    } else if (part === 'cover') {
      const q = plain(slk.coverQuery?.() ?? document.querySelector('#col-chan .vhead input')?.value);
      names.cover = { kind: 'view', bold: plain(slk.overColumn?.()) || 'a view', quote: q ? cutWords(q) : '', team: chanTeam, ws: chanTeam ? workspaceName(chanTeam) : '' };
    } else if (part === 'thread') {
      const [team, where] = target.split(' ');
      const root = document.querySelector('#thread article.msg');
      // The header's where reads "Drafts" as a way back to a view; it keeps
      // the conversation's name (header.js).
      const w = document.querySelector('#head .where');
      const conv = plain(w?.dataset.channel || w?.textContent) || `#${where.split('/')[0]}`;
      const pre = `${conv} › `;
      const n = root ? { ...messageNames(root), key: target, pre } : null;
      names.thread = { kind: 'thread', bold: `${pre}a message`, quote: '', team, ws: workspaceName(team), conv: where.split('/')[0], msg: n };
    } else {
      const l = slk.layers.find((x) => layerPart(x) === part);
      if (!l) continue;
      const kind = kindOfLayer(l.name);
      const about = l.target?.();
      const msg = about && slk.find(about);
      const title = l.title?.() || '';
      const of = msg ? messageNames(msg.el) : null;
      names[part] = { kind, bold: title || kind.charAt(0).toUpperCase() + kind.slice(1), quote: '', of, ofAlike: of ? alikeIn(msg.el.closest('.stream-in'), of) : [], from: l.from?.() || '', opened: l.opened?.() || '', view: l.view?.() || '' };
    }
  }
  names.focus = focusName(p, a);
  for (const [part, target] of Object.entries(p.parts)) {
    if (!names[part] || !target) continue;
    named.delete(target);
    named.set(target, names[part]);
  }
  while (named.size > 200) named.delete(named.keys().next().value);
  return names;
}
// focusName names what the keys act on in their part: a box and what it
// writes to, a field, a message, a row.
function focusName(p, a = document.activeElement) {
  const f = p.focus;
  if (f.field !== undefined) {
    const id = f.field.split('|')[0];
    if (f.target.startsWith('edit ')) {
      const el = document.getElementById(f.target.split(' ')[1]);
      const n = el ? messageNames(el) : null;
      return { pre: 'in the message box, editing', bold: 'a message', msg: n, alike: n ? alikeIn(el.closest('.stream-in'), n) : [], noQuote: true };
    }
    if (id === 'box') return { pre: 'in the reply box' };
    if (f.part === 'channel') return { pre: 'in the message box' };
    if (f.row && f.row !== 'no row') return { pre: 'on the row', quote: cutWords(plain(rowText(f))) };
    const label = plain(f.field.split('|').slice(1).join('|'));
    return { pre: label ? 'in the field' : 'in its field', quote: label ? cutWords(label) : '' };
  }
  if (!f.at) return { pre: '' };
  if (f.at.startsWith('msg ')) {
    const el = document.getElementById(f.at.split(' ')[1]);
    if (!el) return { pre: 'on a message that is gone' };
    const n = messageNames(el);
    return { pre: 'on', msg: n, alike: alikeIn(el.closest('.stream-in'), n) };
  }
  if (f.at.startsWith('list ')) return { pre: 'on the row', quote: cutWords(plain(spaced(document.querySelector('#list .kb')))) };
  const top = slk.top();
  let s = selectedEl(top, f.col, a);
  // A control of a layer that a is not in is the one in the layer its
  // key names.
  if (!s?.el && top && f.at) {
    const el = [...(top.el?.()?.querySelectorAll(controlSel) || [])].find((x) => slk.identity(x) === f.at);
    if (el) s = { el };
  }
  // A layer's button, by its label: the image viewer's "Close", not
  // "Close Esc".
  if (s?.el?.matches?.('button') && !s.el.closest('article.msg') && !top?.row?.()) {
    const label = plain(s.el.getAttribute('aria-label') || [...s.el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(' ') || spaced(s.el));
    if (label) return { pre: 'on the button', quote: cutWords(label) };
  }
  const text = s?.el ? plain(spaced(s.el)) : '';
  // A row in a message (a file's link: "image.png") is told from one
  // that reads the same in another message by its message.
  const host = text && s.el.closest?.('article.msg');
  if (host) {
    const twins = [...document.querySelectorAll('article.msg')].filter((m) => m !== host && [...m.querySelectorAll(s.el.tagName)].some((x) => plain(spaced(x)) === text));
    return { pre: 'on the row', quote: cutWords(text), host: messageNames(host), hostAlike: twins.map(messageNames) };
  }
  // A control found nowhere gets no line: never its key.
  return text ? { pre: 'on the row', quote: cutWords(text) } : { pre: '' };
}
// spaced is el's text with a space between its pieces, as a row reads
// ("#kiosk-app 5m I checked…", not "#kiosk-app5mI checked…").
function spaced(el) {
  if (!el) return '';
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const out = [];
  while (w.nextNode()) out.push(w.currentNode.textContent);
  return out.join(' ');
}
// rowText is the text of the picker row f names.
function rowText(f) {
  const p = pickerAt(document.activeElement);
  const r = p?.row?.();
  return r && typeof r !== 'string' ? spaced(r) : f.row;
}

// stemOf is a layer's target without its content (slk.reading's words).
const stemOf = (t) => t.replace(/ \[.*$/s, '');

// ---------- The gate ----------

// admit says whether the act e starts (of kind) may act: any act once
// the page has painted, but one that comes while his keys wait for his
// own request. Where slk moved since he chose, the choice follows his
// keys first (W4), and the act acts where they are.
function admit(e, kind) {
  const c = choice.chosen();
  // Before the first paint the page shows nothing he could have chosen.
  if (!c) return false;
  if (c.waiting) {
    if ((e.type === 'keydown' && e.key === 'Escape') || (kind === 'press' && e.target.closest?.('#keyline .stop-wait'))) giveUpWait(e);
    else if (kind !== 'hover' && !opening) {
      opening = true;
      slk.keyline();
    }
    return false;
  }
  if (!choice.admits() && !(e.type === 'input' && choice.admitsText())) choice.follows();
  return true;
}

// giveUpWait stops waiting for slk's answer, on the reader's Esc: an act
// of his, so the request is no longer his last act's, and the keys stay
// where his act left them (W5). What he pressed stops showing the wait
// and takes a press again (pending.js).
function giveUpWait(e) {
  markActed(e);
  givenUp.add(choice.chosen().waiting);
  slk.sign.end(choice.chosen().waiting);
  for (const fn of stoppedWaiting) fn(choice.chosen().waiting);
  if (givenUp.size > 64) givenUp.delete(givenUp.values().next().value);
  choice.stayPut();
  opening = false;
  slk.keyline();
}

// refusedHere takes slk's answer to the request the keys wait for that
// was no 202 (reason: its text, or that slk did not answer): the keys
// stay where his act left them (W5), and its sender says the reason, as
// every sender does for an answer that is no 202. (A refusal in the
// outcomes part goes the same way in watchTyping.)
function refusedHere() {
  choice.stayPut();
}

// openingLine draws the key line while the page waits for slk to answer
// the reader's request, from waitNamedAfter ms after his press or from
// his next act, the sooner: a quiet word for what it waits for
// (waitWords, "Opening…" by default; page.css shows it only if the wait
// goes on), and Esc.
// waitWords is the word for a request that opens nothing. The page's own
// for now: slk could name it beside moves.
const waitWords = {
  'form-submit': 'Sending…', send: 'Sending…', reply: 'Sending…', press: 'Sending…', 'apphome-press': 'Sending…',
  'close-thread': 'Closing…', 'form-close': 'Closing…',
  'switch-workspace': 'Switching…',
  'walk-unread': 'Moving…', 'walk-mentions': 'Moving…', 'walk-history': 'Moving…', 'back-jump': 'Moving…', 'jump-to-mark': 'Moving…', 'toggle-activity': 'Moving…',
  command: 'Running…', 'command-line': 'Running…', 'shortcut-run': 'Running…',
};
function openingLine() {
  const text = document.createElement('span');
  text.className = 'opening';
  text.setAttribute('role', 'status');
  text.textContent = waitWords[choice.chosen().waitingType] || 'Opening…';
  // The word shows waitNamedAfter ms after the press it waits for, not
  // after the act that drew this line.
  text.style.animationDelay = `${Math.max(0, waitNamedAfter - (performance.now() - choice.chosen().at))}ms`;
  // A press on it stops the wait as Esc does (admit): what a key
  // dismisses a click dismisses.
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.className = 'stop-wait';
  stop.tabIndex = -1;
  stop.append(slk.keyCap('Esc'), ' Stop waiting');
  hints.replaceChildren(text, stop);
}

// restOf opens the rest of his press mid, which slk's data came into
// while its button was down, as an act of its own: the same press, with
// all its pointerdown noted (what it is on and aims at, the layer its click
// closes, its pointer), taking its events to its release and ending as it
// would have. What his pointerdown did is his, and what the data changed
// is no act of his: the press acts on what it pressed while that still
// stands where it stood (aimed), whatever else slk changed.
function restOf(mid) {
  const c = choice.chosen();
  act = lastAct = {
    ...mid, closed: false, judged: false, sent: [], backstop: 0, moving: '', movingType: '', movingSince: null,
    admitted: !!c && !c.waiting,
    waited: !!c?.waiting,
    restOf: mid, from: keyboardAt(),
  };
}

// watchTyping applies what slk sent (apply, with commit, the commit it
// is; t0, when the page asked for it): the reader's act ends first, so
// nothing slk changes is taken for his. Then one writer at most takes it
// (choice): W3 for a terminal commit, W5 for his request refused or
// failed, W2 for a commit of his moving request, W6 for one of his
// request that moved nothing, W5 when his request settled where W2 could
// not take it, W9 for the app's answer to his own press. Any other commit
// by no one writes nothing, nor does a snapshot.
let settling = '';
// sentRequests is, for each request the page sent (the last 256), whether
// it was sent as a mover.
const sentRequests = new Map();
// refusing is the outcome of the request the keys wait for, refused or
// failed in this apply.
let refusing = null;
// answeredByQuestion says a question opened in this apply on the answer
// to the request chosen waits for (slk.askedOn): a refusal so answered
// is settled by it.
let answeredByQuestion = false;
// lastSeen is the last commit applied, as choice.look noted it; while a
// commit's parts are applied it is that commit already, so what a part
// asks slk for as it is applied (an emptied list's part asking again)
// names the counter of the commit that emptied it.
let lastSeen = null;
// keysMovedBySlk counts slk's commits whose apply moved his keys: after
// the apply, before a writer takes the commit (no writer moves his
// keys), his keys' place with its letters, or the ground his next key
// acts from (groundOf: the selection under a control), is not what it
// was before it (choice.look's was). These are what choice.admits asks
// of the place he chose, by the same functions; admits itself asks the
// ground of the place he approved (groundOk), which a before and an
// after have none of. slk's place counter is not asked. Counted in
// watchTyping alone; choice's mayTake reads it, and chosen notes it when
// written.
let keysMovedBySlk = 0;
// givenUp is the requests he stopped waiting for (the last 64).
const givenUp = new Set();
// stoppedWaiting is who hears, with the request's id, that he stopped
// waiting for it (giveUpWait): a sender that keeps keys off for the wait
// in its own way (columns.js, a thread that is closing) gives them back.
const stoppedWaiting = [];
slk.stoppedWaiting = (fn) => stoppedWaiting.push(fn);
// ---------- The one send guard ----------
//
// retargeted is the boxes (sendFields: box.js's reply box and message
// box, session.js's box in the Claude Code panel) that slk gave another
// thread, conversation or session to write to with no press of his: a
// commit that changed what the box writes to, made by no request of this
// page that moves his keys and that he still waits for or saw answered (a
// switch, an open: sentRequests' moves; one he stopped waiting for,
// givenUp, is no longer his) and by no key in slk's terminal that he
// pressed after his last act here (hisMove, noteRetargeted, from
// watchTyping). The page is signed in as him and a send is a real Slack
// message, and a prompt goes to a session that acts on it, so the first
// send from such a box is not sent, once, whenever it comes and whatever
// he typed there since (he may have typed straight through the change):
// slk.post refuses it, and the box says where it would go, with its text
// kept. Nothing shows before he sends. The mark goes when he puts the
// cursor in the box himself after the change (he looked at it: tookBox),
// when a commit of his own request changes what the box writes to, when
// the box closes, and with its one refusal.
const retargeted = new WeakSet();
// A draft-preview draws his words as slk would and sends nothing: it is
// never kept back. An answer to a session's question from the box is his
// words to that session, as a prompt is.
const sendTypes = new Set(['send', 'reply', 'send-to-session', 'answer-session']);
// keyLaterThanAct says whether commit is of a key in slk's terminal proven
// later than his last act in the page: t0 - age is when slk had handled
// it at the latest (age is truncated to whole ms: 1), less a second for a
// busy slk to read it. He had left the page for the terminal by then.
const keyLaterThanAct = (commit, t0) => commit.by === 'terminal' && typeof commit.age === 'number' && t0 - commit.age - 1 - 1000 > actedAt;
// boxTargets is what each box writes to now.
const boxTargets = () => new Map([...sendFields].map((f) => [f, writesTo.get(f)?.() || '']));
// hisMove says whether commit is a move of his own: a commit of a request
// of this page's that moves his keys (slk may carry out in the answer to
// another request of his, a reply say, a change someone else set up: that
// move is not his) and that he did not stop waiting for (givenUp: he went
// on, and it lands under what he does now), or of a key in slk's terminal
// he pressed after his last act here.
const hisMove = (commit, t0) => !commit.snapshot && ((!!sentRequests.get(commit.by || '')?.moves && !givenUp.has(commit.by)) || keyLaterThanAct(commit, t0));
// noteRetargeted marks the boxes a commit gave another target than they
// had (was, boxTargets before it), and clears the mark of one his own
// commit (his: hisMove) changed or that closed. A box that wrote to
// nothing before (the page has just loaded, its thread was closed) is
// opened, not pointed elsewhere: nothing in it was typed for another
// place.
function noteRetargeted(was, his) {
  for (const [f, before] of was) {
    const now = writesTo.get(f)?.() || '';
    if (now === before) continue;
    if (his || !now) retargeted.delete(f);
    else if (before) retargeted.add(f);
  }
}
// tookBox says whether his open act put the cursor in the box f itself:
// his press on the box, or his key (a keydown: aim.down) pressed with the
// cursor in no field and no layer open (i from a message). A cursor the
// page gives back to the box is neither, and he has not looked at it: a
// layer of his closing over it, text that came with no key and went into
// the box.
const tookBox = (f) => slk.inAct() && (act.kind === 'press'
  ? !!act.aim?.on && (f.closest('.box') || f).contains(act.aim.on)
  : act.kind === 'key' && !!act.aim?.down && !!act.from && act.from.focus.field === undefined && !act.from.focus.part.startsWith('layer '));
document.addEventListener('focusin', (e) => {
  if (tookBox(e.target)) retargeted.delete(e.target);
}, true);
// boxNow is where the box field writes now, as the refusal names it: the
// thread or the conversation by the name the page gives it (nameOfPart).
function boxNow(field) {
  const place = keyboardAt(field);
  const part = place.focus.part;
  const n = namesOf(place, field)[part];
  const line = n && nameOfPart(place.parts[part], n, { pre: '' }, '', teamOf(place.parts.channel || '')).line;
  return plain(line?.bold) || (part === 'thread' ? 'another thread' : 'another conversation');
}

slk.watchTyping = (apply, commit, t0 = performance.now()) => {
  // His press whose button is still down (its end event has not come).
  const mid = act?.kind === 'press' && act.admitted && !act.closed && !act.judged && !act.released ? act : null;
  // A press the gate stopped, its click still to come: its release and
  // click land nothing once its act is closed here, as when it was open.
  if (act?.kind === 'press' && !act.admitted && !act.closed && !act.clicked) {
    cutPress = true;
    cutWaited = act.waited ? act : null;
  }
  closeAct(act, { judged: true });
  settling = '';
  refusing = null;
  answeredByQuestion = false;
  answeredPress = null;
  const seen = choice.look(commit, t0);
  const { was } = seen;
  const c = choice.chosen();
  const by = commit.snapshot ? '' : commit.by || '';
  const boxesWas = boxTargets();
  lastSeen = seen;
  slkApplies(() => {
    apply();
    letGo();
  }, () => !!by && (by === 'terminal' || by === c?.waiting || !!c?.sent.includes(by)));
  const his = hisMove(commit, t0);
  noteRetargeted(boxesWas, his);
  // A layer the apply closed gives the cursor back now, inside the apply,
  // not in the observer's later microtask: it is part of slk's answer.
  giveFocusBack();
  // His own move took the cursor out of the field he typed in: he left
  // it (wasTyping). Any other commit that did took it from him.
  if (his && wasTyping && !cursorInField()) leftField();
  else noteFieldLost();
  answeredByQuestion = false;
  choice.applied(seen);
  // The app's answer to a press of his last act took the button his keys
  // were on: they go to the message he pressed in, where it still shows.
  const pressed = !by && answeredPress && c?.at === actedAt && (answeredPress.id === c.waiting || c.sent.includes(answeredPress.id)) ? answeredPress : null;
  answeredPress = null;
  if (pressed) select(slk.find(pressed.msg)?.el, { at: actedAt, acted: () => false });
  // Counted before the writers: one that takes this commit as his notes
  // the count with this commit's move in it.
  const after = keyboardAt();
  if (!samePlace(was, after) || JSON.stringify(groundOf(was)) !== JSON.stringify(groundOf(after))) keysMovedBySlk++;
  const waited = c?.waiting || '';
  if (by && choice.terminalCommit(seen)) {
    // his: he moved slk in its terminal
  } else if (refusing) choice.stayPut();
  else if (by && choice.moverCommit(seen, !!waited && settling === waited)) {
    // his: the keys are where it left them
  } else if (by && choice.ownCommit(seen)) {
    // his: the keys are where it left them
  } else if (waited && settling === waited) choice.stayPut(); // settled where W2 could not take it, or in a snapshot
  else if (pressed && choice.pressAnswered(seen, pressed.id, after)) {
    // his: the keys are on the message he pressed in
  }
  const r = refusing;
  refusing = null;
  settling = '';
  if (!choice.chosen()?.waiting) opening = false;
  choice.closed(after);
  // His request refused or failed: its sender says slk's reason (one slk
  // let go of unsaid is said here).
  if (r?.unsaid) slk.toast(r.reason, 'failed');
  if (mid) restOf(mid);
};
// meets says whether part p, whose target was before and is now, meets
// rule for the request that named named.
function meets(rule, now, before, p, named) {
  if (rule === 'slk picks') return true;
  if (rule === 'closed') return !now;
  if (rule === 'same') return now === before;
  // A layer his act opened: closed, or still about its message.
  if (rule === 'about') return !now || now.split('|')[0] === before.split('|')[0];
  if (rule === 'about the message') return !now || aboutNamed(now, named);
  return now === namedTarget(p, named) || (p === 'channel' && named.view && now.startsWith(`view ${named.view} ${named.team || ''} `));
}
// aboutNamed says whether a layer's target (partsNow's form) is about the
// message request named names: its id, its workspace and its conversation.
function aboutNamed(target, named) {
  const [id = '', team = '', conv = ''] = target.split('|')[0].split(' ');
  return id.slice(2) === named.message && team === named.team && conv.startsWith(`${named.channel}/`);
}
// namedTarget is the target of part p that request named names
// (partsNow's form): a conversation, or its thread, or none.
function namedTarget(p, named) {
  const { team = '', channel = '' } = named;
  if (p === 'channel') return named.view ? '' : `conv ${team} ${named.type === 'open-mentioned-channel' ? named.mentioned : channel}/`;
  if (p === 'thread') {
    const ts = named.type === 'open-thread' ? named.thread || named.message : named.thread;
    return ts ? `${team} ${channel}/${ts}` : '';
  }
  return '';
}
// letGo: what slk's apply took from under his keys lets go of them inside
// the apply, as part of slk's answer, where the observer's later
// microtask or the browser's next frame would: a layer whose message is
// no longer the target closes (target.js), and a field the apply hid (the
// thread's reply box when the thread closes, the message box under a
// view) gives up the cursor. A writer then takes the place his keys are
// in, not one they are about to leave.
function letGo() {
  slk.target.settle();
  const f = document.activeElement;
  if (inField(f) && !f.getClientRects().length) f.blur();
}
// settles is the outcomes part's word on R, the request chosen waits for:
// done, or refused with the question slk asks on it, settles it; refused
// or failed, W5 takes it.
function settles(o) {
  if (o.state === 'done' || (o.state === 'refused' && answeredByQuestion)) settling = o.id;
  else if (o.state === 'refused' || o.state === 'failed') refusing = o;
}
// askedOn is slk.ask's word that it opened a question on the answer whose
// token is since. Only the token of the request chosen waits for counts,
// and only inside an apply (tools/pagetest/static.mjs: only ask.js says it).
slk.askedOn = (since) => {
  const c = choice.chosen();
  if (since && c?.waiting && since === c.since) answeredByQuestion = true;
};
// pressAnswered is press.js's word, inside an apply, that the button his
// keys were on went with the message msg drawn again or gone, answerWithin
// or less after his press of it (the request id). W9 takes the commit
// when that press is of his last act.
let answeredPress = null;
slk.pressAnswered = (msg, id) => {
  answeredPress = { msg, id };
};
// placeChosen is slk's place counter the reader's choice names, for a
// request that is not a post (an upload's query).
slk.placeChosen = () => choice.chosen()?.gen || null;
slk.actedAt = () => actedAt;
// For tools/pagetest: where the reader chose, the request it waits for,
// and the counter it names.
slk.chosen = () => {
  const c = choice.chosen();
  return c ? Object.freeze({ key: c.place.key, waiting: c.waiting || '', gen: c.gen }) : null;
};

// ---------- Every layer alike ----------

// Tab and Shift+Tab stay in the open layer: the cursor steps through what
// can take it in the layer's el, round at the ends, and stays put when
// nothing there can. A layer that takes Tab itself (a question, a form,
// New message) does first, and this does nothing then.
const tabbable = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
addEventListener('keydown', (e) => {
  const t = e.key === 'Tab' && !e.defaultPrevented && !e.ctrlKey && !e.altKey && !e.metaKey && slk.top();
  if (!t) return;
  e.preventDefault();
  // A row with tabindex -1 is no stop, as in the browser's own order: the
  // keyboard's row moves through those (slk.rows), and a list redrawn
  // under the cursor would take it away.
  const all = [...(t.el?.()?.querySelectorAll(tabbable) || [])].filter((x) => x.tabIndex >= 0 && x.getClientRects().length);
  if (!all.length) return;
  const on = all.indexOf(document.activeElement);
  const d = e.shiftKey ? -1 : 1;
  slk.cursor(all[on < 0 ? (d > 0 ? 0 : all.length - 1) : (on + d + all.length) % all.length]);
  slk.keyline();
});

// Esc with a layer on top and the cursor outside it closes that layer
// when no listener of the layer took it: one rule by the layer stack, so
// a layer whose keys are its own element's (the command line's field) is
// never left open with no key that closes it. It closes as his Esc in the
// layer would (closeOf). escTop is the top layer at the Esc's start, with
// the cursor outside it.
let escTop = null;
addEventListener('keydown', (e) => {
  const t = e.key === 'Escape' && !e.isComposing ? slk.top() : null;
  escTop = t && !t.el?.()?.contains(document.activeElement) ? t : null;
}, true);
addEventListener('keydown', (e) => {
  const t = escTop;
  escTop = null;
  if (!t || e.defaultPrevented || slk.top() !== t) return;
  const close = closeOf(t);
  if (!close) return;
  e.preventDefault();
  close();
  slk.keyline();
});

// endBy ends layer on e, a key or a press, which then does nothing else:
// a press's click is swallowed with it, so it lands on nothing the layer
// covered.
// swallowClick is the pointerId of the press whose click is swallowed:
// the click that follows its pointerup, however late it comes (a busy
// page delays a tap's click past the press's end), until that pointer's
// next press. A click by keys has no pointer of a press.
let swallowClick = null;
slk.endBy = (e, layer) => {
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.type === 'pointerdown') swallowClick = e.pointerId;
  layer.close();
  slk.keyline();
};
addEventListener('pointerdown', () => { swallowClick = null; }, true);
// Whichever button it was: a left press's click, a middle press's
// auxclick (a link's new tab), a right press's contextmenu and auxclick.
for (const type of ['click', 'auxclick', 'contextmenu']) {
  addEventListener(type, (e) => {
    if (swallowClick === null || e.pointerId !== swallowClick) return;
    if (type !== 'contextmenu') swallowClick = null;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
// A press on a control that is no field (a button, a summary) takes the
// cursor at its click, where the browser would take it at mousedown:
// nothing that the cursor leaving a field redraws (the key line, the
// selection bar) moves under the pointer while the button is down, so his
// own press is never refused as "The page moved", and a press he
// releases off the control leaves the cursor where it was.
// One whose own listener kept the cursor where it is (it prevented
// mousedown's default) takes none. A press on empty ground outside the
// columns and every open layer (the page's margin, the list's empty
// space) takes the cursor nowhere: his keys stay where they were. Nor
// does a press of any button on the key line (its hints, All keys, the
// bare line): each is its key, and a key leaves the cursor where it is.
// Left to the browser, a middle or right press there took the cursor
// out of the command line's or the list filter's field, which closed it.
// A row of a list in a column (a search result, a pin, a view's row) is a
// button to a screen reader, itself or by the line it starts with
// (rowButton; tools/pagetest/static.mjs holds every such list to it), and
// no control of this rule: it cannot take the cursor, so its press is
// left to the browser, which takes the cursor out of a field at its
// mousedown and selects the row's text on a drag.
const rowButton = '.prow, .hit > *, .vrow > *';
let pressedControl = null;
addEventListener('mousedown', () => { pressedControl = null; }, true);
addEventListener('mousedown', (e) => {
  if (e.defaultPrevented || inField(e.target)) return;
  if (e.target.closest?.('#keyline')) return e.preventDefault();
  if (e.button !== 0) return;
  pressedControl = e.target.closest?.(`button, summary, [role="button"]:not(${rowButton})`) || null;
  const outside = act?.emptyGround && actOfEvent.get(e) === act && !slk.layers.some((l) => l.open() && l.el?.()?.contains(e.target));
  if (pressedControl || outside) e.preventDefault();
});
let followAfter = null;
addEventListener('click', (e) => {
  const c = pressedControl;
  pressedControl = null;
  if (c?.isConnected && c.contains(e.target) && document.activeElement !== c) slk.cursor(c, null, { scroll: false });
  followAfter = c;
}, true);
// The keyboard follows the cursor his act put in a field or on a control
// of a column (at his act's end event, in actEnded; his Tab, at its focus
// move): his keys act where the cursor is, the part keyboardAt places them
// in, and slk's keyboard column is never another
// column than his box's. A cursor a layer has, or one put in a box by
// what is no act of his (slk's apply, a redraw), moves nothing.
// letGoOutside, as his act moves slk's keyboard to the ground part c (the
// list, a column: slk.list.enter, slk.focusColumn), lets go of the cursor
// he left on a control or in a field of another column: his keys go where
// the keyboard went, and the cursor left behind would take them back at
// his act's end (followCursor). A cursor a layer has stays.
slk.letGoOutside = (c) => {
  const a = document.activeElement;
  if (!slk.inAct() || !a || a === document.body || !columnOf(a) || columnOf(a) === c || slk.layers.some((l) => l.open() && l.el?.()?.contains(a))) return;
  a.blur();
};
function followCursor(el) {
  if (!el || el !== document.activeElement || slk.layers.some((l) => l.open() && l.el?.()?.contains(el))) return;
  const c = columnOf(el);
  if (c === 'list') {
    if (!slk.list?.active()) slk.list?.enter();
  } else if (c && (document.getElementById(c) !== slk.col || slk.list?.active())) {
    if (slk.list?.active()) slk.list.leave();
    slk.focusColumn(document.getElementById(c));
  }
}
// keysToColumn moves slk's keyboard to column c, the thread or the
// channel, and declares it; a column that no longer shows (his press
// closed it) takes nothing.
// columnShows says whether the page shows the column col (a .stream-in)
// is in.
const columnShows = (col) => !!col.closest('#col-chan, #col-main')?.getClientRects().length;
// outsidePress is, for each kind of layer and question, what his press
// outside the top layer does (the key line and its keys are not
// outside: a hint is its key). One of three, and never that the
// layer stays while the cursor leaves it:
//   'closes it': the layer closes, and the press does nothing else.
//   'closes it and acts': the layer closes, and the press acts where it
//     lands (a question, as any key but its own answers it; a field that
//     is a layer, as a click out of a field leaves it).
//   'keeps the cursor': the press does nothing, and the layer keeps the
//     cursor (an app's form, which only slk closes).
// The page's one listener for it is below, at mousedown.
const outsidePress = {
  more: 'closes it', react: 'closes it', commands: 'closes it', workspaces: 'closes it', presence: 'closes it',
  'pinned-snooze': 'closes it', 'pinned-row': 'closes it', 'pinned-sessions': 'closes it', 'pinned-groups': 'closes it', 'pinned-group': 'closes it',
  forward: 'closes it', jump: 'closes it', palette: 'closes it', 'new-message': 'closes it', profile: 'closes it', shortcuts: 'closes it',
  'all-keys': 'closes it', 'marks-wait': 'closes it', 'marks-list': 'closes it', viewer: 'closes it', 'pinned-field': 'closes it', 'session-option': 'closes it',
  settings: 'closes it', 'fold-rule': 'closes it', 'fold-list': 'closes it', 'fold-all': 'closes it',
  delete: 'closes it and acts', 'load-images': 'closes it and acts', 'remove-preview': 'closes it and acts',
  hide: 'closes it and acts', join: 'closes it and acts', confirm: 'closes it and acts', 'forward-ask': 'closes it and acts',
  'view-question': 'closes it and acts', 'apphome-confirm': 'closes it and acts',
  'command-line': 'closes it and acts', 'list-filter': 'closes it and acts',
  'pinned-rename': 'closes it and acts', 'settings-remove': 'closes it and acts',
  form: 'keeps the cursor',
};
// closeOf is how layer t closes as his Esc closes it: its key line's Esc,
// else its close.
const closeOf = (t) => t.mode?.hints?.().find((h) => h.keys?.includes('Esc'))?.run || t.close;
// placeIn is where the cursor goes in layer t when it is outside it: where
// it last was in t (or what is drawn again in its place: a field of the
// same id, as an app's form drawn again has), else t's field, else t
// itself, else t's first control. Null for a layer that draws nothing
// (drawsNothing): the cursor stays where it was when it opened.
const lastFocusIn = new WeakMap(); // a layer -> where the cursor last was in it
addEventListener('focusin', (e) => {
  const t = slk.top();
  if (t?.el?.()?.contains(e.target)) lastFocusIn.set(t, e.target);
}, true);
// cursorBack is where the cursor is in the ground: where it is, or in a
// layer, where that layer gives it back when it closes (focusFrom).
function cursorBack() {
  const a = document.activeElement;
  const l = slk.layers.find((x) => x.open() && x.el?.()?.contains(a));
  return (l && focusFrom.get(l)) || a;
}
function placeIn(t) {
  if (!t || t.drawsNothing) return null;
  const el = t.el();
  const was = lastFocusIn.get(t);
  const last = was?.isConnected ? was : was?.id ? document.getElementById(was.id) : null;
  if (last && el.contains(last) && last.getClientRects().length) return last;
  return el.querySelector('input, textarea, select') || (el.hasAttribute('tabindex') ? el : el.querySelector('button, [tabindex]'));
}
// cursorToTop keeps the page's one rule for the cursor and the layers:
// with a layer open, the cursor is inside the top one, at the end of
// every act of his.
function cursorToTop() {
  const t = slk.top();
  // A layer his press closes at its click (closesAtClick) is going.
  if (!t || t.el?.()?.contains(document.activeElement) || act?.closesAtClick === t) return;
  // The move is no landing of his act's: his keys landed where the act
  // put them, and the layer gives the cursor back there (actEnds).
  const lands = act?.lands;
  // The cursor comes back into the layer from what the press focused: the
  // layer still gives it back on close to where it was before.
  const had = focusFrom.has(t);
  const from = focusFrom.get(t);
  if (slk.cursor(placeIn(t), null, { scroll: false }) && act) act.lands = lands;
  if (had) focusFrom.set(t, from);
}
function keysToColumn(c) {
  const col = document.getElementById(c);
  // A view over the channel's column (slk.overColumn) is that column's
  // part: his keys go to it there, as his key's focusColumn takes them,
  // while the column itself shows (his press on "‹ Slack" hid it).
  if (!col?.getClientRects().length && !(c === 'channel' && slk.overColumn?.() && columnShows(col))) return;
  if (slk.list?.active()) slk.list.leave();
  if (col !== slk.col) slk.focusColumn(col);
  slk.lands(c);
}
addEventListener('focusin', (e) => {
  if (act?.kind === 'key' && slk.inAct()) followCursor(e.target);
});
// A press outside the top layer does what outsidePress says for its kind,
// decided here and nowhere else, at its pointerdown, whichever the button
// and the pointer (a mouse, a pen, a touch). One that does nothing else is
// stopped here: its mousedown and mouseup never come (the pointerdown's
// default is prevented), so no listener under the layer (a shade's, a
// column's) hears it and the cursor stays, and its click, auxclick or
// contextmenu is swallowed. One that acts closes the layer at the click
// or auxclick that ends it (actEnded, closesAtClick).
addEventListener('pointerdown', (e) => {
  const a = actOfEvent.get(e);
  const t = a?.outsideOf;
  if (!t || slk.top() !== t) return;
  const does = outsidePress[t.name];
  if (does !== 'closes it and acts') {
    e.preventDefault();
    e.stopImmediatePropagation();
    swallowClick = e.pointerId;
    a.landsNothing = true;
  }
  if (does === 'closes it') closeOf(t)();
  else if (does === 'closes it and acts') [a.closesAtClick, a.closesWhich] = [t, t.which?.()];
  slk.keyline();
}, true);

// ---------- The reader's act ----------

// Only the reader's own act moves the cursor (slk.cursor), the selection
// or the keyboard's column (select.js), or the keyboard's row in a list
// (slk.rows). The page is inside an act while it handles an event of an
// act of the reader's the gate let act (the top of this file), or a focus
// event while that act is open, and the microtasks that handling queues;
// an event the page itself dispatches (a click(), a dispatchEvent) is an
// act only when it dispatches it inside one. What slk sends back comes
// outside every act: it moves them only with the token of the request
// that asked for it (since), and only while the reader has done nothing
// after that request.
const dispatchedInAct = []; // for each event the page is dispatching: was it dispatched inside an act
for (const [proto, name] of [[EventTarget.prototype, 'dispatchEvent'], [HTMLElement.prototype, 'click']]) {
  const own = proto[name];
  proto[name] = function (...args) {
    dispatchedInAct.push(slk.inAct());
    try {
      return own.apply(this, args);
    } finally {
      dispatchedInAct.pop();
    }
  };
}
// slk.process names the slk process whose commit the page last applied
// (its place counter's process), '' before the first; while a commit is
// being applied, that commit's (applyingProcess, set in pull). A request
// one slk took gets no outcome from another: slk keeps them in memory.
// settings.js settles its writes when this changes, as it draws its
// marks in the commit that tells of the other slk, which is before
// settleLost would settle them as failed.
let applyingProcess = '';
slk.process = () => applyingProcess || choice.counter()?.process || '';
slk.inAct = () => {
  const e = window.event;
  if (!e) return false;
  if (!trusted(e)) return actTypes.has(e.type) && !!dispatchedInAct.at(-1);
  const a = actOfEvent.get(e) || (focusTypes.has(e.type) && e.target !== window ? act : null);
  return !!a && a === act && !a.closed && a.admitted;
};

// A token, { at, acted() }: acted() says the reader pressed a key or the
// pointer after it was taken. Only an act takes a live one: slk.post
// takes one for every request it sends, and hands it to the late
// arrivals that answer that request (slk.late); outside an act it gets
// one that has always acted, which moves nothing.
let actedAt = 0;
// The gate marks the first event of every act, those it stops too, and
// a held key's every repeat.
function markActed(e) {
  actedAt = Math.max(actedAt, e.timeStamp);
}
// top is the layer on top when it was taken; asked, that it is a
// request's (slk.post, a late arrival's ask), whose answer the reader
// waits for.
const actedToken = { at: -Infinity, top: null, acted: () => true, asked: false };
const mintToken = (asked = false) => {
  if (!slk.inAct()) return actedToken;
  const at = performance.now();
  return { at, top: slk.top(), acted: () => actedAt > at, asked };
};
// ticket is an act's leave for one write that comes after the act, from
// an event that is no act (a native select's change, made in the
// browser's own list; a file the browser's file dialog gives back): a
// token taken inside the act for the control el, which has acted once the
// reader acts again or el is no longer what it was (of(el): by default
// the control, slk.identity; a box's file picker passes where the box
// writes). slk.post and slk.mayWrite take it as since.
slk.ticket = (el, of = slk.identity) => {
  const t = mintToken(true);
  if (t === actedToken) return t;
  const was = of(el);
  return { ...t, acted: () => t.acted() || !el.isConnected || of(el) !== was };
};
// mayWrite is the one test of every write the page sends slk (slk.post,
// a file's upload): only while the reader's own key or click is handled,
// or with since, the live token (or ticket) of his act. Anything else is
// a fault of the page's: it is refused here, and slk never hears of it.
// What the page sends with no act behind it is a read or the page's own
// save, which slk lists (postedAlone) and slk.post lets by before this.
slk.mayWrite = (what, since) => {
  if (slk.inAct() || (since && !since.acted())) return true;
  console.error(`slk.post refused "${what}": no act of the reader's is behind it`);
  return false;
};
// may says whether the page may move the cursor, the selection or the
// keyboard now. With since, the token of the request it answers, only
// while the reader has done nothing after that request, even inside a
// later act (what a late answer left to do waits for no act to come);
// with none, only inside the reader's act. Every mover asks it first, so
// a move outside the act ends the act: what it moves is not the reader's.
slk.may = (since) => {
  if (!slk.inAct()) closeAct();
  if (!since) return slk.inAct();
  return !since.acted();
};

// late registers something slk sends back after the page asked for it
// (a question, a form, the edit text, a landing, a jump, an answer):
//
//   const a = slk.late(name, { asks: ['begin-edit'] })
//
// asks is the action types whose requests it answers, or a function of
// the action that says whether it does: slk.post hands it the token of
// each. The code that shows it moves the cursor, the
// selection or the keys only with one of its tokens:
//   a.since()  the token of its newest ask; one that has always acted
//              when the page never asked (slk sent it of its own accord:
//              it moves nothing).
//   a.of(id)   the token of the request with action id id, or one that
//              has always acted.
//   a.ask()    takes a token for an ask that is no post (a question the
//              page opens on an answer already here), and returns it.
// slk.late.all lists every one, for tools/pagetest/late.mjs. The page has
// no other way to take a token (tools/pagetest/static.mjs).
slk.late = (name, { asks = [] } = {}) => {
  let newest = null;
  const byID = new Map();
  const a = {
    name,
    asks,
    answers: (action) => (typeof asks === 'function' ? asks(action) : asks.includes(action.type)),
    heard(action, since) {
      newest = since;
      if (action?.id) byID.set(action.id, since);
      while (byID.size > 50) byID.delete(byID.keys().next().value);
    },
    ask() {
      newest = mintToken(true);
      return newest;
    },
    since: () => newest || actedToken,
    of: (id) => byID.get(id) || actedToken,
  };
  slk.late.all.push(a);
  return a;
};
slk.late.all = [];
const foundLate = slk.late('results'); // every results field's queries (slk.results)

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

// ---------- Parts ----------

// slk sends what changed as commits (internal/gui, the wire): each is one
// update of slk's, with every part it changed and who made it (by: the
// id of a request of the page's, 'terminal', or ''). The event stream
// says the last commit's version; the page fetches every commit after
// the last it applied, in one request, and applies each in its own
// slk.watchTyping, in order, with the time it asked (t0, taken right
// before each fetch, for that fetch's answer only: a terminal commit's age
// is reckoned from it). A page too far behind gets a snapshot: every
// part, by no one. So does a page whose slk started again: a commit's
// number counts only in the slk that made it, so the stream names its
// slk beside the number, the page asks when either differs from what it
// applied, and its ask names the slk its number is of. The first paint
// after slk's store is fed sets where the reader chose
// (choice.firstPaint).
let version = 0; // the last commit applied
let versionProcess = ''; // the slk that made it (its process), '' before the first
let told = 0; // the last commit the event stream named
let toldProcess = ''; // the slk whose stream named it
let pulling = false;
let missed = false; // it lacks a commit a later one builds on: it asks for a snapshot
// slk sends a part that has lines (the Claude Code session's, with its
// transcript's) as its lines, each its HTML or, where the part had it as
// the commit that last set it left it (from), its place there, and the
// rest of the part with one comment where its lines go (html). heldLines
// is each such part's lines as of the last commit applied, each its HTML
// and its nodes: a line slk did not send again is the nodes it was, moved
// from the part's last content to its next, and so is one that a snapshot,
// which has every line as HTML, sends as it was.
const heldLines = new Map();
// lacksFor says whether the page lacks what part name as slk sent it
// builds on: the commit it is from, or a line it names.
const lacksFor = (name, sent) => (slk.parts.get(name).seen || 0) < sent.from || (sent.lines || []).some((line) => typeof line === 'number' && !heldLines.get(name)?.[line]);
// partContent is part name as slk sent it, parsed: its HTML, or what
// changed in it. Its lines go in taken, for heldLines once the commit is
// applied: one whose apply failed is asked for again, and names its lines
// by the same places then.
function partContent(name, sent, taken) {
  const parse = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html;
    return t.content;
  };
  if (typeof sent === 'string') {
    taken.set(name, []);
    return parse(sent);
  }
  const had = heldLines.get(name) || [];
  const again = new Map(); // a line's HTML -> those the page has of it, when slk names none
  if (!sent.lines.some((line) => typeof line === 'number')) for (const l of had) again.set(l.html, [...(again.get(l.html) || []), l]);
  const now = sent.lines.map((line) => (typeof line === 'number' ? had[line] : again.get(line)?.shift() || { html: line, nodes: [...parse(line).childNodes] }));
  taken.set(name, now);
  const content = parse(sent.html);
  document.createTreeWalker(content, NodeFilter.SHOW_COMMENT).nextNode().replaceWith(...now.flatMap((l) => l.nodes));
  return content;
}
async function pull() {
  if (pulling) return;
  pulling = true;
  try {
    while (told !== version || toldProcess !== versionProcess) {
      const want = told;
      const t0 = performance.now();
      const res = await fetch(`commits?${missed ? '' : `since=${version}&process=${versionProcess}&`}lines=2`, { cache: 'no-store' }).catch(() => null);
      if (!res?.ok) break;
      const { snapshot, commits } = await res.json();
      for (const c of commits) {
        missed = Object.entries(c.parts || {}).some(([name, sent]) => slk.parts.has(name) && lacksFor(name, sent));
        if (missed) break;
        // Another slk's snapshot holds only the parts that slk has set. A
        // part the page has seen that it lacks (a finder's list, which slk
        // feeds when asked) is the old slk's: it is applied empty after
        // the snapshot's own, as slk empties a part it let go, so what
        // shows it asks the new slk again.
        const lacks = snapshot && versionProcess && versionProcess !== (c.place?.process || '')
          ? [...slk.parts].filter(([name, part]) => part.seen !== undefined && !(name in (c.parts || {}))).map(([name]) => [name, ''])
          : [];
        const taken = new Map();
        slk.watchTyping(() => {
          applyingProcess = c.place?.process || '';
          // Where the cursor is before any part changes, for the marks to
          // put it back (slk.keep, slk.marksOn).
          keptCursor ??= slk.keep();
          notePlaces();
          for (const [name, sent] of [...Object.entries(c.parts || {}), ...lacks]) {
            const part = slk.parts.get(name);
            if (!part) continue;
            part.apply(partContent(name, sent, taken));
          }
          // What the page draws on the messages follows every part: the
          // buttons on a message follow the box's state too.
          slk.redrawMarks();
          // This must come after the marks draw. A sender that ends a
          // lost request its own way does so as it draws, and stops
          // tracking it (an edit's save just stops saying "Saving",
          // edit.js: the message's text shows whether the edit took);
          // before the marks, settleLost would settle that save as failed
          // and its box would come back with words.
          settleLost(c.place?.process || '');
        }, snapshot ? { ...c, by: '', snapshot: true } : c, t0);
        applyingProcess = '';
        for (const [name, lines] of taken) {
          heldLines.set(name, lines);
          slk.parts.get(name).seen = c.version;
        }
        version = c.version;
        versionProcess = c.place?.process || '';
        if (!choice.chosen()) paintFirst();
      }
      slk.keyline();
      if (!commits.length && want === told) break;
    }
  } finally {
    pulling = false;
  }
}

// paintFirst sets where the reader chose at the first paint after slk's
// store is fed (it shows a conversation, a thread or a view): before
// that, an empty store shows nothing he could choose.
let firstPaintDue = false;
function paintFirst() {
  if (firstPaintDue || !(shownIn('channel') || shownIn('thread') || document.querySelector('.vin .vw'))) return;
  firstPaintDue = true;
  whenShown(() => choice.firstPaint(lastSeen));
}

// slk.drawHead draws slk's header html in el, a column's header. The
// header on the page always differs from slk's: the marks leave their
// buttons in it (header.js, columns.js, zoom.js, threadstate.js). Where
// a header stands, slk's words are drawn anew inside it and those
// buttons stay where they are, each still an element of the page: a
// press on one keeps its click when slk words the header anew under it
// (a reply lands and the thread's count goes up). A button is for the
// place it names (data-for), so in another thread's header it is
// another control.
slk.drawHead = (el, html) => {
  const was = el.firstElementChild;
  const next = html.firstElementChild;
  if (!was || !next) return void el.replaceChildren(html);
  for (const n of [...was.childNodes]) if (!n.matches?.('.cmd-ctl, .x, .zoom, .ts-controls')) n.remove();
  for (const a of [...was.attributes]) was.removeAttribute(a.name);
  for (const a of next.attributes) was.setAttribute(a.name, a.value);
  was.prepend(...next.childNodes);
};

// The column's header: what the thread is. Its data-title is the
// page's title. It is drawn again when slk's HTML for it is another
// than slk last gave (headSent), so a snapshot that words it as before
// changes nothing in it.
const head = document.getElementById('head');
let headSent = '';
slk.part('head', (html) => {
  const next = html.firstElementChild;
  const sent = next?.outerHTML || '';
  if (sent !== headSent) slk.drawHead(head, html);
  headSent = sent;
  document.title = next?.dataset.title || 'slk';
});

// swap shows html, a part's messages, in container, inside the stream
// that scrolls it; ids is the prefix of its messages' ids ('m-'). Only
// the messages that differ are swapped in, so images already loaded stay
// put. The page keeps the reader's place as the messages change
// (keepPlace, below), and stays at the newest message only when the
// reader was already there. Another
// thread or conversation opens at its newest message, as Slack's panes
// do: slk often shows a thread's parent before its replies arrive, so
// opening at the top would hold only until the replies came.
// drawn is each message as slk drew it, kept as it comes in: a message
// on the page carries what the page draws on it (its bar, the edit box),
// which stays through a swap that keeps the message.
const drawn = new WeakMap(); // element on the page -> its copy as slk drew it
const asDrawn = (el) => {
  drawn.set(el, el.cloneNode(true));
  return el;
};
// slk.keyed applies next, the elements slk drew for box's children, in
// place: a commit takes out of the page only what it changes, so a press
// on what it did not change keeps its element (aimed, detached). An
// element whose key (key(el)) and drawing are as before stays untouched;
// a changed one is replaced whole, a gone one removed, a new one put in;
// one moves only when the order changed. Elements with no key are matched
// in order among those of their tag. One that holds others (deep(el): a
// view's list, a section of the channel list), drawn with the same tag
// and class, is kept, its attributes set to slk's and its children
// applied the same way; what the page put in it (the Jump to button in
// the list's top) stays where it is. One the caller applies itself
// (deep(el) is a function: a text that grows, session.js) is kept the
// same way, and the function makes it what slk drew. What the page draws
// on an element (a mark, a row's buttons) is no part of its drawing
// (drawn). An element of next that is box's child already is one the
// caller knows slk did not change: it stands as it is, and those with no
// key are matched among those of their tag since the last that stands, so
// one that comes at the end is not taken for one that left at the top.
slk.keyed = function keyed(box, next, key = (el) => el.id, deep = () => false, merged = false) {
  const stand = new Set(next.filter((el) => el.parentNode === box));
  const keys = () => {
    const n = new Map(); // tag -> how many since the last that stands
    let stood = 0;
    return (el) => {
      if (stand.has(el)) {
        stood++;
        n.clear();
        return el;
      }
      return key(el) || `${el.tagName} ${stood} ${n.set(el.tagName, (n.get(el.tagName) || 0) + 1).get(el.tagName)}`;
    };
  };
  const keyOld = keys();
  const keyNew = keys();
  const kept = new Map([...box.children].map((el) => [keyOld(el), el]));
  const want = next.map((el) => {
    const old = kept.get(keyNew(el));
    if (stand.has(el)) return el;
    if (old && drawn.get(old)?.isEqualNode(el)) return old;
    const was = old && drawn.get(old);
    const how = deep(el);
    if (!was || was.tagName !== el.tagName || was.className !== el.className || !how) return asDrawnAll(el, deep);
    const copy = el.cloneNode(true);
    if (typeof how === 'function') how(old, el);
    else {
      for (const a of [...old.attributes]) if (!el.hasAttribute(a.name)) old.removeAttribute(a.name);
      for (const a of el.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
      keyed(old, [...el.children], key, deep, true);
    }
    drawn.set(old, copy);
    return old;
  });
  const pages = (el) => merged && el.nodeType === 1 && !drawn.has(el);
  const stays = new Set([...want, ...[...box.children].filter(pages)]);
  for (const el of [...box.childNodes]) if (!stays.has(el)) el.remove();
  let at = box.firstChild;
  for (const el of want) {
    while (at && at !== el && pages(at)) at = at.nextSibling;
    if (el === at) at = at.nextSibling;
    else box.insertBefore(el, at);
  }
};
// asDrawnAll notes el as slk drew it, and each element in it that the
// keyed update may keep (deep).
function asDrawnAll(el, deep) {
  asDrawn(el);
  const how = deep(el);
  if (how && typeof how !== 'function') for (const c of el.children) asDrawnAll(c, deep);
  return el;
}
slk.swap = function swap(container, stream, html, ids) {
  // What the swap measured may change before the next frame (an image it
  // put in loading) and leave the content the size the observer last saw,
  // so that no observer runs: the place is kept again in that frame.
  requestAnimationFrame(() => slk.keepPlace(stream));
  const shown = container.firstElementChild;
  const next = html.firstElementChild;
  // The marks note what had the keyboard; refresh draws them again after
  // every part is applied.
  slk.marksOff();
  if (!next || !shown || shown.dataset.thread !== next.dataset.thread || shown.dataset.team !== next.dataset.team) {
    for (const id of [...notes.keys()]) if (id.startsWith(ids)) notes.delete(id);
    if (next) for (const el of next.children) asDrawn(el);
    container.replaceChildren(html);
    slk.ownScroll(stream, (s) => { s.scrollTop = s.scrollHeight; });
    // It follows its end from here, moved by that or not, shown now or
    // not (a stream that is not shown has no scroll to judge), and the
    // batch this is in leaves it there.
    if (follows.has(stream)) follows.set(stream, true);
    if (batchPlaces?.has(stream)) batchPlaces.set(stream, 'end');
    notePlace(stream);
    return;
  }
  slk.keyed(shown, [...next.children]);
  for (const k of Object.keys(shown.dataset)) if (!(k in next.dataset)) delete shown.dataset[k];
  Object.assign(shown.dataset, next.dataset);
  slk.keepPlace(stream);
};

// keepScroll scrolls stream to top to keep the reader's place, and notes
// that the page moved it, not the reader: a scroll up the page makes
// asks for no older messages (channel.js, pageScrolled).
const pageScrolls = new Map(); // stream -> the scrollTop the page last set
slk.keepScroll = (stream, top) => {
  slk.ownScroll(stream, (s) => { s.scrollTop = top; });
  // Where the page keeps a stream is its place, moved or not: a top the
  // browser held in range, which the page takes as it is (more.js).
  judgeScroll(stream, atEndNow(stream));
  pageScrolls.set(stream, stream.scrollTop);
  applyScrolls?.push([stream, stream.scrollTop]);
};
// pageScrolled says whether stream's scroll event is the page's own, once.
slk.pageScrolled = (stream) => pageScrolls.get(stream) === stream.scrollTop && pageScrolls.delete(stream);

// keepPlace keeps what he reads where it is on screen while a stream's
// content grows or shrinks by anything but a scroll: a photo, a font or an
// emoji image loading, a preview or a reaction row coming in, an edit or a
// delete, older messages put in above (swap), a question put in under a
// message. It is the only keeper: the browser's scroll anchoring is off in
// every stream (page.css). With both, a wheel tick of his and a growth in
// one frame leave the layout the browser's correction would also leave,
// so neither could tell his scroll from the other's correction, and
// nothing on the page says whether the browser's anchoring is on (after a
// reload Chrome anchored nothing until a wheel scroll). The place is noted
// in the content's own coordinates (y from the top of what scrolls),
// which his scrolls and the page's leave as they are, so the stream
// scrolls by just what the content above the anchor grew or shrank. The
// anchor is, of the messages in view when the place was noted, the
// message of a layer of his open on one, else the selected one (by its
// name, select.js's pickedIn: a swap takes the .sel class off while it
// keeps the place), else the first fully in view. Once slk took it away,
// the nearest message above it stays where it was, so the gap closes from
// below, as a list closes one; with none above, the one below. A stream
// at its newest message stays there, and his first scroll away from its
// bottom ends that, whatever the content's size then. A layer hung in the stream
// (its place) is placed again after a scroll here, so it stays with its
// message. The place is noted again after each keep, and at each scroll
// while the content's size is still the one the last keep saw; at a
// scroll in the frame a growth came in, before its keep, only whether the
// stream is at its newest is noted: the places in the content are still
// those from before the growth, which the keep measures against.
const keptPlaces = new Map(); // stream -> { at: id -> y in the content, anchor, height, scrollHeight }
const anchorOf = (s, at) => {
  const layered = slk.layers.map((l) => l.open() && l.target?.() && slk.find(l.target())?.el).find((el) => el && at.has(el.id));
  // select.js loads after this script: a keep at the page's first
  // layouts, before it, has no selection to keep.
  const sel = slk.pickedIn?.(s.querySelector('.stream-in'));
  return layered?.id || (at.has(sel) ? sel : '');
};
function notePlace(s) {
  const r = s.getBoundingClientRect();
  const msgs = s.querySelectorAll('article.msg');
  let lo = 0; // the first message whose bottom is below the stream's top
  for (let hi = msgs.length; lo < hi;) {
    const mid = (lo + hi) >> 1;
    if (msgs[mid].getBoundingClientRect().bottom > r.top) hi = mid;
    else lo = mid + 1;
  }
  const at = new Map();
  let first = '';
  for (let i = lo; i < msgs.length; i++) {
    const b = msgs[i].getBoundingClientRect();
    if (b.top >= r.bottom) break;
    at.set(msgs[i].id, b.top - r.top + s.scrollTop);
    if (!first && b.top >= r.top && b.bottom <= r.bottom) first = msgs[i].id;
  }
  keptPlaces.set(s, { at, anchor: anchorOf(s, at) || first, height: s.firstElementChild.getBoundingClientRect().height, scrollHeight: s.scrollHeight });
}
slk.keepPlace = (s) => {
  const p = keptPlaces.get(s);
  // A scroll of his lands before its scroll event: in a frame with a
  // growth the keep runs before the listener sees it, and judges it
  // here. A stream not shown (a thread taking its column) has no place:
  // the one noted before it hid is kept, to measure against once it
  // shows again, and it follows its end then if it did before.
  const end = followsEnd(s);
  if (!s.clientHeight) return;
  if (!p) return notePlace(s);
  const top = s.scrollTop;
  if (end) {
    // A layer hung below the newest message (the reactions picker) reaches
    // past it: placed first, the bottom is that of all the stream shows.
    for (const l of slk.layers) if (l.place && l.open()) l.place();
    slk.keepScroll(s, s.scrollHeight);
  } else {
    const order = [...p.at.keys()];
    const from = Math.max(0, order.indexOf(anchorOf(s, p.at) || p.anchor));
    const id = [order[from], ...order.slice(0, from).reverse(), ...order.slice(from + 1)].find((i) => s.contains(document.getElementById(i)));
    const el = id && document.getElementById(id);
    const by = el ? el.getBoundingClientRect().top - s.getBoundingClientRect().top + s.scrollTop - p.at.get(id) : 0;
    if (Math.abs(by) >= 1) slk.keepScroll(s, s.scrollTop + by);
    // Kept where he reads, or held in range there by the browser: at
    // the stream's end, it follows it.
    judgeScroll(s, atEndNow(s));
  }
  notePlace(s);
  // The scroll this makes went through slk.ownScroll (keepScroll): no
  // scroll of his.
  if (s.scrollTop === top) return;
  for (const l of slk.layers) if (l.place && l.open()) l.place();
};
// keepDue says whether s's content changed size since keepPlace last
// noted its place: a keep is still to run (a hidden stream keeps none).
slk.keepDue = (s) => s.clientHeight > 0 && s.firstElementChild.getBoundingClientRect().height !== keptPlaces.get(s)?.height;
// keepPending keeps the place at once when the content changed size since
// the place was noted, before its observer runs: for a check that reads
// the screen in the task of that change (ask.js, onScreen).
slk.keepPending = (s) => {
  if (s.firstElementChild.getBoundingClientRect().height !== keptPlaces.get(s)?.height) slk.keepPlace(s);
};

// pointerMoved says whether the mouse event being handled comes from the
// pointer moving. Chrome also sends mouseover at a pointer at rest when
// what is under it redraws or opens there, so a list that follows the
// mouse asks this first, or a resting hand would move its keyboard row.
{
  let last = null;
  let moved = false;
  for (const type of ['mouseover', 'mousemove']) {
    addEventListener(type, (e) => {
      const at = `${e.clientX},${e.clientY}`;
      moved = last !== null && at !== last;
      last = at;
    }, { capture: true, passive: true });
  }
  slk.pointerMoved = () => moved;
}

// The thread's messages.
const stream = document.getElementById('stream');
const thread = document.getElementById('thread');
slk.part('thread', (html) => slk.swap(thread, stream, html, 'm-'));

// When a stream's height changes (its box growing with its text, or
// shrinking after a send, or showing and hiding), the messages at its
// bottom edge stay where they are and the ones at the top give way, as
// in Slack; a stream at its newest message stays there. A stream that
// grew may be at its bottom only because the browser held its scroll in
// range before this observer ran: that clamp is no place of his, and the
// place is the scroll top his last scroll at the old height left, so a
// stream that grows and shrinks back (the Claude Code panel hidden and
// shown again under the thread) comes back where it was. A stream that was at
// its newest when the page last scrolled it stays there when the page
// gets narrower or wider and its messages wrap anew: the observer runs
// after the new layout, when the old scroll top no longer reaches the
// bottom. A stream that is not shown has no height to keep.
// heightSeen is each stream's own height as its observer below last saw
// it. heightDue says whether s's height changed since: the layout has
// pulled its scroll into range, and the next frame sends that scroll's
// event before it runs the observers. So a scroll event that comes while
// this holds may be the browser's, with the stream not yet back where the
// page keeps it, and says nothing of where he scrolled.
const heightSeen = new Map();
slk.heightDue = (s) => s.clientHeight !== heightSeen.get(s);
for (const s of document.querySelectorAll('.stream')) {
  new ResizeObserver(() => slk.keepPlace(s)).observe(s.firstElementChild);
  follows.set(s, true); // nothing in it yet: at its end
  followTops.set(s, s.scrollTop);
  s.addEventListener('scroll', () => {
    seeScroll(s);
    if (s.firstElementChild.getBoundingClientRect().height === keptPlaces.get(s)?.height) notePlace(s);
  }, { passive: true });
  heightSeen.set(s, s.clientHeight);
  // top is where the last scroll at this height left the stream.
  let top = s.scrollTop;
  s.addEventListener('scroll', () => {
    if (slk.heightDue(s)) return;
    top = s.scrollTop;
  }, { passive: true });
  new ResizeObserver(() => {
    const end = followsEnd(s); // asked of one that went out of view too: shown again, the scroll top it has then is no scroll
    const height = heightSeen.get(s);
    if (height && s.clientHeight) {
      // A scroll top at the end of the range and short of top is the
      // browser's clamp; any other is a scroll of the page's in this
      // layout (keepPlace), which stands.
      const from = s.scrollTop < top && s.scrollTop >= s.scrollHeight - s.clientHeight - 1 ? top : s.scrollTop;
      const atBottom = end || from + height >= s.scrollHeight - 4;
      slk.keepScroll(s, atBottom ? s.scrollHeight : from + height - s.clientHeight);
    }
    heightSeen.set(s, s.clientHeight);
    top = s.scrollTop;
  }).observe(s);
}

// The outcomes part: where each action the page sent stands. Each goes
// to the code that sent it.
let outcomes = [];
// Whether slk served the part: an emptied one (slk empties every part
// when the last page stops reading, until it feeds a page again) names
// nothing and says nothing about what slk keeps (settleLost).
let outcomesServed = false;
slk.part('outcomes', (html) => {
  outcomesServed = !!html.firstElementChild;
  const was = new Map(outcomes.map((o) => [o.id, o.state]));
  outcomes = [...(html.firstElementChild?.children || [])].map((el) => ({ id: el.dataset.id, state: el.dataset.state, reason: el.textContent, copied: el.dataset.copied || '', blocks: el.dataset.blocks === '1', made: el.dataset.made || '' }));
  slk.settleAll();
  const c = choice.chosen();
  const r = c?.waiting && outcomes.find((o) => o.id === c.waiting);
  if (r) settles(r);
  // slk let go of the request the keys wait for (it keeps only its last
  // outcomes) before the page heard how it ended: W5 takes it as failed,
  // and no sender says so (watchTyping).
  // An emptied part says nothing about what slk keeps (outcomesServed).
  else if (c?.waiting && was.has(c.waiting) && outcomesServed) refusing = { id: c.waiting, state: 'failed', reason: 'slk did not say how your request ended.', unsaid: true };
});
// postedAlone is the types slk lets the page post with no act of the
// reader's behind it (slk.post).
const postedAlone = new Set((document.querySelector('meta[name="posted-alone"]')?.content || '').split(/\s+/).filter(Boolean));
// movers is the types slk marks as moving the keys (another conversation,
// a thread, a view, a layer it opens on its answer): sent by the reader,
// the keys wait for slk's answer (chosen).
const movers = new Set((document.querySelector('meta[name="moves"]')?.content || '').split(/\s+/).filter(Boolean));
// slashText is slk's test for a slash command, which a send or a reply
// runs instead of posting (parseSlashCommand, internal/ui/slash_command.go):
// "/", one or more of A-Z a-z 0-9 _ -, then the end or a space as Go's
// unicode.IsSpace has it. wire.mjs checks it against slk's cases.
const slashText = /^\/[A-Za-z0-9_-]+(?:$|[\t-\r \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000])/;
// movesPlace says whether slk marks the request a as one that may move its
// place: by its type (movers), or a send or a reply whose text is a slash
// command (/open, /join, /msg, /dm and an app's command switch or open a
// form in the send's own commit).
const movesPlace = (a) => movers.has(a.type) || ((a.type === 'send' || a.type === 'reply') && slashText.test(a.text || ''));
slk.movesPlace = movesPlace;

slk.settleAll = function settleAll() {
  for (const o of outcomes) {
    const settle = this.tracked.get(o.id);
    if (!settle) continue;
    if (o.state !== 'pending') this.tracked.delete(o.id);
    settle(o.state, o.reason, o.copied, false, o.blocks, o.made);
  }
};

// trackedUnder is, for each tracked request, the slk it was tracked under
// (its process, '' before the first commit) and whether the outcomes part
// has named it.
const trackedUnder = new Map();
// settleLost settles as failed each tracked request slk will never name
// again, once a commit's parts are applied (process is that commit's
// slk): one the outcomes part named and no longer does (slk keeps only
// its last outcomes), and one tracked under another slk than this
// commit's (slk started again, and its outcomes went with it). Its sender
// hears it as a failure marked lost, so nothing waits for it for good (a
// box that stays read-only, an edit that never opens). The words say it
// may have gone through, as a send slk did not answer does (box.js): the
// page does not know, and a sender that says "Not sent" of a failure
// does not say it of this one. One slk has not named yet waits on: slk may not have
// taken it from its queue. So does every request while the outcomes part
// is emptied (outcomesServed): slk still has them, and names them again
// when it feeds the page; giving a reply back to the box then would
// invite sending it twice. The request the keys wait for ends with it
// (watchTyping, W5).
// neverNamed is the types slk names no outcome for (quiet in pageActions,
// internal/ui/threadpage_actions_fork.go; tools/pagetest/static.mjs holds
// the list to Go's): a tracked one is never judged lost.
// onceTypes is the types slk refuses a second identical one of while the
// first waits for Slack (internal/ui/threadpage_samechange_fork.go): its
// rows that can wait for Slack (settle) and are not marked again. Those
// alone the page holds back (pending.js). Every other type slk takes
// again: a second reply or send of the same words, a reaction taken back
// off and a file attached twice are what the reader meant, and what slk
// does in its own step (a conversation opened, a thread closed) it does
// again, as a double click on a list's row asks.
const onceTypes = new Set(['jump', 'edit', 'delete', 'press', 'copy', 'open-link-in', 'forward', 'remove-preview', 'activity-read', 'drafts-delete', 'mark-unread', 'star', 'show-pane', 'presence', 'form-submit', 'shortcut-list', 'apphome-press']);
const neverNamed = new Set(['draft', 'complete-list', 'inbox-fetch', 'preview-thread', 'hidden-list', 'presence-open', 'draft-preview', 'fold-rule-preview']);
const lostWords = 'slk did not say how this ended. It may have gone through: check before you do it again.';
const restartWords = 'slk started again before it said how this ended. It may have gone through: check before you do it again.';
function settleLost(process) {
  for (const [id, u] of trackedUnder) {
    const settle = slk.tracked.get(id);
    if (!settle) {
      trackedUnder.delete(id);
      continue;
    }
    const restarted = !!u.process && !!process && u.process !== process;
    const named = !restarted && outcomes.some((o) => o.id === id);
    if (named || (!restarted && (!u.named || !outcomesServed))) {
      u.named ||= named;
      continue;
    }
    trackedUnder.delete(id);
    slk.tracked.delete(id);
    const reason = restarted ? restartWords : lostWords;
    if (choice.chosen()?.waiting === id) refusing = { id, state: 'failed', reason };
    settle('failed', reason, '', true);
  }
}

// ---------- Notes under messages ----------

// notes says, under a message, why an action on it did nothing, until
// the next action on it: the message's element id -> { kind, text }.
const notes = new Map();
// note says text under message id, the one way a note comes, and returns
// it (notes.get(id) is it while nothing else was said there since). A
// note under a message on screen is scrolled into view once what drew it
// is done (the edit's box goes in above its note after this): one drawn
// under the box or below the fold is never seen.
function note(id, kind, text) {
  const n = { kind, text };
  notes.set(id, n);
  redraw();
  queueMicrotask(() => {
    const p = document.getElementById(id)?.querySelector(':scope > .main > .note');
    const stream = p?.closest('.stream');
    if (!stream || notes.get(id) !== n) return;
    const s = stream.getBoundingClientRect();
    const m = p.closest('article.msg').getBoundingClientRect();
    if (m.bottom > s.top && m.top < s.bottom) slk.ownScroll(p, (e) => e.scrollIntoView({ block: 'nearest' }));
  });
  return n;
}
function redraw() {
  noteMark.apply();
}
// slk.retag brings the words a script of the page puts beside messages'
// names (cls marks them as its own) up to date: want is, for each message
// element, its words and their class. A word that stays stays in the
// page; the line a run's later message gets for them goes with its last.
slk.retag = (cls, want) => {
  const kept = new Map(); // message -> the words it kept
  for (const t of document.querySelectorAll(`span.tag.${cls}`)) {
    const m = t.closest('article.msg');
    const k = kept.get(m) || new Set();
    if ((want.get(m) || []).some(([w]) => w === t.textContent) && !k.has(t.textContent)) {
      kept.set(m, k.add(t.textContent));
      continue;
    }
    const who = t.parentElement;
    t.remove();
    if (who.matches(`.who.${cls}`) && !who.children.length) who.remove();
  }
  for (const [m, words] of want) {
    for (const [word, wcls] of words) {
      if (kept.get(m)?.has(word)) continue;
      const main = m.querySelector(':scope > .main');
      let who = main.querySelector(':scope > .who');
      if (!who) {
        who = document.createElement('div');
        who.className = `who ${cls}`;
        main.prepend(who);
      }
      const t = document.createElement('span');
      t.className = `tag ${wcls} ${cls}`;
      t.textContent = word;
      who.append(t);
    }
  }
};
// A note stays in the page while it is still the one said there: taken
// off around slk's redraw, the stream's content was shorter for a moment
// (a stream near its bottom pulled up) and what his button was on left.
const noteMark = {
  clear() {},
  apply() {
    for (const el of document.querySelectorAll('.msg > .main > .note')) {
      const n = notes.get(el.closest('article.msg').id);
      if (!n || el.dataset.kind !== n.kind || el.textContent !== n.text) el.remove();
    }
    for (const [id, n] of notes) {
      const main = document.getElementById(id)?.querySelector(':scope > .main');
      if (!main || main.querySelector(':scope > .note')) continue;
      const p = document.createElement('p');
      p.className = 'note';
      p.dataset.kind = n.kind;
      p.setAttribute('role', 'status');
      p.textContent = n.text;
      main.append(p);
    }
  },
};
slk.marks.push(noteMark);

// ---------- Keys ----------

// A held key acts once: every repeat of its keydown is dropped here,
// ahead of every other listener, but for the keys that move, which go
// on moving while held: the arrows, PgUp, PgDn, Home and End, Ctrl+N and
// Ctrl+P (a field's list), j and k with no layer open (the messages, the
// list, a view's rows), the keys the open layer names in its repeats,
// and typing in a field the hold began in (a held i opens the box once
// and types nothing).
const moveKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);
function typing() {
  const el = document.activeElement;
  return el?.matches('textarea, input:not([type="radio"], [type="checkbox"], [type="button"], [type="submit"])') || el?.isContentEditable;
}
let heldTyping = false; // the held key's first press was typing
const moves = (e) => moveKeys.has(e.key)
  || (e.ctrlKey && !e.altKey && ['n', 'p'].includes(e.key))
  || (!e.ctrlKey && !e.altKey && ['j', 'k'].includes(e.key) && !slk.top() && !inField())
  || (!e.ctrlKey && !e.altKey && !!slk.top()?.repeats?.includes(e.key))
  || (heldTyping && typing() && (
    // Enter in a text field acts (but a new line), Esc and Tab leave it.
    (!e.ctrlKey && !e.altKey && !['Enter', 'Escape', 'Tab'].includes(e.key))
    || ['Backspace', 'Delete'].includes(e.key)
    || (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && document.activeElement.matches('textarea'))
    || startsLines(e)));
// startsLines says the held key is a plain Enter that goes on starting
// lines in a message box, where the reader set Enter to start one
// (enterkey.js), and its first press started one: after a press that
// chose a list's row it does nothing more.
function startsLines(e) {
  const el = document.activeElement;
  return slk.enterKey.startsLine(e) && el.value[el.selectionStart - 1] === '\n';
}
addEventListener('keydown', (e) => {
  if (!e.repeat) {
    heldTyping = typing();
    return;
  }
  if (moves(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
// Enter runs a row of the list of actions (palette.js), and what the row
// opened takes Enter too: a menu chooses its first row, a picker opens
// its first thread, a message box sends the draft that waited in it. An
// Enter within clickStill of the one that ran the row was typed with it
// (Enter pressed twice), before the reader saw what opened: it does
// nothing, here, ahead of every layer and field, and a note says to
// press again: Enter, or in a message box the key that sends there as
// he set it (enterkey.js), when that is the key he pressed.
// slk.rowRan(label, at) is the list saying it ran the row
// label on the event of time at; slk.enterWaits() is how many ms an
// Enter is still refused for (the checks' reader waits them out). A row
// run with no event has no time to tell: that is told nothing, where a
// time that is no number would refuse every Enter until the next row.
let rowRan = { label: '', at: -Infinity };
slk.rowRan = (label, at) => {
  if (Number.isFinite(at)) rowRan = { label, at };
};
slk.enterWaits = () => Math.max(0, clickStill - (performance.now() - rowRan.at));
addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.timeStamp - rowRan.at >= clickStill) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const key = slk.enterKey.inBox(document.activeElement) && slk.enterKey.sends(e) ? slk.enterKey.word() : 'Enter';
  slk.toast(`“${rowRan.label}” just ran. Look, then press ${key} again.`, 'refused');
}, true);
// Enter or Space with Ctrl, Alt or Shift is no press of a row, a button,
// a select's choice or a question's answer, and Enter with any of them
// nor Cmd does what Enter does in a one-line field. In a box, Shift+Enter
// and Alt+Enter keep their own meanings, and Space with Shift types a
// space.
addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.altKey || e.shiftKey;
  const el = document.activeElement;
  if (el?.matches('input')) {
    if (e.key !== 'Enter' || !(mod || e.metaKey)) return;
    e.stopImmediatePropagation();
    if (!e.metaKey) e.preventDefault();
    return;
  }
  if (!mod || e.metaKey || !['Enter', ' '].includes(e.key) || (inField() && !el.matches('select'))) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

// Alt+W, the switch to slk's terminal (switch.js), is the one key that
// acts over every layer and in every field. It is handed over here,
// ahead of every layer's listener, so none takes it.
addEventListener('keydown', (e) => slk.switchKey?.(e), true);
// Next, a layer whose message is lost ends on the key or press that
// finds it so, which does nothing else (target.js).
for (const type of ['keydown', 'pointerdown']) addEventListener(type, (e) => slk.guard?.(e), true);
// A button of a message box, and Save and Cancel of an edit, are in that
// box, which has the keys: a key from one goes no further than the box,
// so no page key acts on the message under a box that looks open (D and
// then y deleted it, Enter in the channel's column opened its thread).
// Enter and Space still press the button, which is the browser's doing
// and no listener's; Tab moves on, and Esc ends the writing or the edit
// (box.js, edit.js). With Ctrl or Alt a key from an edit's buttons goes
// no further either, as from its text: Ctrl+], Ctrl+H and Ctrl+A leave
// the thread or the conversation, which ends the edit and drops what was
// typed in it, and Alt+O is the message's. From a message box's buttons
// those go on as from any other button (its text is a draft slk keeps):
// Ctrl+R there reloads the connections, where in the box's text it shows
// the preview. A key with Cmd is the browser's, and Alt+W and the guards
// above come first. On window, in the capture phase, and ahead of every
// part's script, which load after this file (server.go): the listeners
// that would act are the page's own keys, below, and capture listeners
// of parts (the picker's pin key). Under an open layer the keys are the
// layer's.
addEventListener('keydown', (e) => {
  const edit = e.target.closest?.('.editor');
  if (!(edit || e.target.closest?.('.box')) || e.target.matches('textarea') || e.metaKey || (!edit && (e.ctrlKey || e.altKey)) || e.key === 'Tab' || e.key === 'Escape' || slk.top()) return;
  e.stopImmediatePropagation();
}, true);

// inField: the cursor is in a field, which takes every key itself.
function inField(el = document.activeElement) {
  return el?.matches('input, textarea, select') || el?.isContentEditable;
}

function keyName(e) {
  return (e.ctrlKey ? 'Ctrl+' : '') + (e.ctrlKey && e.key.length === 1 ? e.key.toUpperCase() : e.key);
}

// chord is the first key of a two-key chord (g of g g) while it waits
// for the second. As in slk, any other key drops it and does what it
// does alone.
let chord = '';
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.metaKey || e.altKey || e.defaultPrevented || inField() || slk.top()) return;
  const k = keyName(e);
  const first = chord;
  chord = '';
  const run = (fn) => {
    e.preventDefault();
    fn();
    slk.keyline();
  };
  if (first) {
    const c = slk.keys.find((x) => x.keys.includes(`${first} ${k}`));
    if (c) return run(c.fn);
  }
  if (slk.keys.some((x) => x.keys.some((s) => s.startsWith(`${k} `)))) {
    chord = k;
    e.preventDefault();
    return;
  }
  // While the keyboard is in the list only the actions marked inList run
  // (h and l): a message's keys (r, E, D, b, i, q) do nothing there.
  const msg = slk.target.message?.() || null;
  const inList = slk.list?.active();
  const a = slk.actions.find((x) => x.key === k && (!inList || x.inList) && x.applies(msg));
  if (a) return run(() => slk.runAction(a));
  const own = slk.keys.find((x) => x.keys.includes(k));
  if (own) run(own.fn);
});

// ---------- Key line ----------

const hints = document.getElementById('hints');

// currentMode is the mode whose line shows: the open layer's, else the
// first active one.
function currentMode() {
  const top = slk.top()?.mode;
  return top?.active() ? top : slk.modes.find((m) => m.active());
}

// A hint is { keys: ['j', 'k'], label, run }: with run it is a button.
// Move comes first and the actions follow in their order, whether or not
// a message is selected, so a key keeps its place on the line. Actions
// of one hint share it, as in All keys (h and l): a hint of two keys is
// no button.
function currentHints() {
  const mode = currentMode();
  if (mode) return mode.hints();
  const msg = slk.target.message?.() || null;
  const move = slk.col.querySelector('article.msg') ? [{ keys: ['j', 'k'], label: 'Move' }] : [];
  const place = (a) => a.line ?? a.order;
  return [...move, ...actionHints(slk.actions.filter((x) => x.applies(msg)).sort((x, y) => place(x) - place(y)))];
}

// saidOnce is hints with what Enter and the closing Esc both do named
// once, in Esc's place: "Tab Join, ↵ Esc Cancel" with the cursor on a
// question's Cancel, where the line read "↵ Cancel, Tab Join, Esc Cancel".
// The hint's maker says its ↵ is the dismissal (dismisses): two buttons
// that read the same are still two acts.
function saidOnce(hints) {
  const esc = hints.at(-1);
  const enter = hints.find((h) => h !== esc && h.dismisses);
  if (!enter || esc.keys.join() !== 'Esc') return hints;
  return [...hints.filter((h) => h !== enter && h !== esc), { ...esc, keys: ['↵', 'Esc'] }];
}

// actionHints is the hints of actions, in their order: actions of one
// hint share it. A hint's click acts as its key would then
// (slk.runAction), on the target then.
function actionHints(actions) {
  const acts = [];
  for (const a of actions) {
    const label = a.hint || a.label;
    const same = acts.find((h) => h.label === label);
    if (same) {
      same.keys.push(a.keyLabel || a.key);
      same.run = null;
    } else acts.push({ keys: [a.keyLabel || a.key], label, run: () => slk.runAction(a), stays: !!a.stays });
  }
  return acts;
}

// runAction is the one place an action (slk.action) runs: on the message
// every key acts on at that moment (slk.target.message, resolved as the
// key or click lands, never when its button was drawn), if the action
// applies to it.
slk.runAction = (a) => {
  const now = slk.target.message?.() || null;
  if (!a.applies(now)) return false;
  actionRuns.get(a)(now);
  return true;
};

function hintElement(h) {
  const el = document.createElement(h.run ? 'button' : 'span');
  if (h.run) {
    el.type = 'button';
    // The focus stays where it is: the line is drawn again on every focus
    // change, which would take this hint away before the click lands.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => {
      h.run();
      slk.keyline();
    });
  }
  if (h.dropFirst) el.dataset.dropFirst = '';
  for (const k of h.keys) el.append(slk.keyCap(k));
  el.append(` ${h.label}`);
  return el;
}

// keyCap is the key cap of k. A cap with the letter O is set in the
// label face: Menlo's narrow O reads as a zero.
slk.keyCap = (k) => {
  const kbd = document.createElement('kbd');
  kbd.textContent = k;
  if (k.includes('O')) kbd.className = 'letter';
  return kbd;
};

for (const type of ['focusin', 'focusout']) {
  document.addEventListener(type, () => queueMicrotask(() => slk.keyline()));
}

// ---------- What can run now ----------

// supposeKeys answers fn as if the keyboard were in place, one of
// slk.columns.places(), with the page as it is: while fn runs, slk.col
// and every part's own "the keyboard is here" (slk.keyboardIn) answer for
// that place. Nothing moves. It is how slk.runnable asks the key line's
// sources what they offer in a part the keyboard is not in.
slk.supposeKeys = (place, fn) => {
  supposed = place;
  try {
    return fn();
  } finally {
    supposed = null;
  }
};
// keyboardIn says whether the keyboard is in the side part named place,
// which a part knows by a flag of its own (really), or is supposed
// there.
slk.keyboardIn = (place, really) => (supposed ? supposed === place : really);

// keysThatMove only move the keyboard: its row, or it between the parts.
const keysThatMove = new Set(['j', 'k', 'h', 'l', 'g g', 'G', '↑', '↓', '←', '→', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Esc', 'Escape']);

// runnable is everything the reader can run with what the page shows
// now, for the list of actions (palette.js): [{ place, name, rows: [{
// label, keys, run, id }] }]; id is the action's name, for a row that
// comes from slk.action (the other sources name nothing yet); name is
// the part's, as the key line starts with it there (haskeys.js). The part
// the keyboard is in comes first, then every other part that shows,
// left to right (slk.columns.places), then 'everywhere': the keys with
// Ctrl or Alt, which no part keeps from the page, and what says at:
// 'everywhere'. A part's rows are what the key line's own sources
// offer with the keyboard there: its mode's hints that have a run, or,
// in messages no mode has, the actions that apply to the message
// selected there and the page's plain keys; then what slk.more adds.
// Left out: a row whose keys only move (keysThatMove), since choosing
// any row of a part moves the keyboard there; in a part, a row under
// 'everywhere' met again (by its label or its key line hint, or by
// keys with Ctrl or Alt); a label met again in its part; a part with
// no row. One thing done to one thing is one row: an action or a hint
// may say what it does to what (same: 'settle C12/17…'), and of the
// rows that say the same, the keyboard's part keeps its own, else the
// column that shows the thing does (the thread's Settle, not the
// sidebar's on the open thread's row). The sidebar's name ends with the
// title of the thread its rows act on, when that is not the open one
// ("Sidebar · Van rota"). A row's label is the source's, or its inActions
// (a text, or a function that gives one) where the list's words differ
// from the key line's or All keys': the key line's short hint spelled
// out ("Hide" is "Hide Claude Code session"), a key that goes between
// two states named for what it does now (All keys' "Show or hide the
// sidebar" is "Hide the sidebar" while it shows), "…" at the end of a
// hint that needs one more answer before it acts. A row's run acts where the
// keyboard is when it is called: palette.js moves it to the row's place
// first (slk.columns.go), and asks again there.
slk.runnable = () => {
  const row = (out, label, keys, run, id = '', same = '') => {
    if (run && !out.some((r) => r.label === label) && !(keys.length && keys.every((k) => keysThatMove.has(k)))) out.push({ label, keys, run, id, same });
  };
  const said = (x) => (typeof x.inActions === 'function' ? x.inActions() : x.inActions) || x.label;
  const chord = (keys) => keys.length > 0 && keys.every((k) => /^(Ctrl|Alt)\+/.test(k));
  const everywhere = [];
  const shared = new Set();
  for (const a of slk.actions) {
    if (a.at !== 'everywhere' || !a.applies(null)) continue;
    row(everywhere, said(a), [a.keyLabel || a.key], () => slk.runAction(a), a.name);
    shared.add(a.hint);
  }
  for (const k of slk.keys) if (k.label && (k.at === 'everywhere' || chord(k.keys)) && (k.applies?.() ?? true)) row(everywhere, said(k), k.keys, k.fn);
  for (const more of slk.mores) for (const r of more('everywhere')) row(everywhere, said(r), r.keys || [], r.run);
  for (const r of everywhere) shared.add(r.label);
  const here = slk.columns.at();
  // A key shows on a row of Everywhere only where pressing it runs the
  // row: with Ctrl or Alt, or in a part that leaves it to the page.
  const through = slk.letsThrough.map((given) => given()).find(Boolean);
  if (through) for (const r of everywhere) r.keys = r.keys.filter((k) => /^(Ctrl|Alt)\+/.test(k) || through.includes(k));
  const rowsAt = (place) => {
    const out = [];
    const add = (label, keys, run, id, same) => shared.has(label) || chord(keys) || row(out, label, keys, run, id, same);
    const mode = slk.modes.find((m) => m.active());
    if (mode) {
      for (const h of mode.hints()) add(said(h), h.keys, h.run, '', h.same);
    } else {
      const msg = slk.target.message?.() || null;
      const line = (a) => a.line ?? a.order;
      for (const a of slk.actions.filter((x) => x.at !== 'everywhere' && x.applies(msg)).sort((x, y) => line(x) - line(y))) add(said(a), [a.keyLabel || a.key], () => slk.runAction(a), a.name, a.same?.());
      for (const k of slk.keys) if (k.label && k.at !== 'everywhere' && (k.applies?.() ?? true)) add(said(k), k.keys, k.fn);
    }
    for (const more of slk.mores) for (const r of more(place)) add(said(r), r.keys || [], r.run, '', r.same);
    return out;
  };
  // A part whose rows act on a row of its own that is not the open one
  // is named with it: the sidebar's thread, the channel list's
  // conversation.
  const about = { pinned: slk.pinnedList?.about(), list: slk.list?.about() };
  const parts = slk.columns.places().map((place) => ({
    place,
    name: slk.partName(place) + (about[place] ? ` · ${about[place]}` : ''),
    rows: place === here ? rowsAt(place) : slk.supposeKeys(place, () => rowsAt(place)),
  }));
  parts.sort((x, y) => (y.place === here) - (x.place === here));
  const twins = new Map(); // what a row does to what -> the rows that say so
  for (const p of parts) for (const r of p.rows) if (r.same) twins.set(r.same, [...(twins.get(r.same) || []), { p, r }]);
  for (const said of twins.values()) {
    const keep = said.find(({ p }) => p.place === here) || said.find(({ p }) => p.place.nodeType) || said[0];
    for (const { p, r } of said) if (r !== keep.r) p.rows.splice(p.rows.indexOf(r), 1);
  }
  parts.push({ place: 'everywhere', name: 'Everywhere', rows: everywhere });
  return parts.filter((p) => p.rows.length);
};

// ---------- Layout ----------

// The channel list's slot and the second column's take no space until a
// part fills them (page.css). Ctrl+B hides the list, as in slk.
const frameEl = document.getElementById('frame');
const list = document.getElementById('list');
// Ctrl+B is named for the part it acts on now, in All keys and in the
// list of actions: the sidebar of threads or the channel list.
const ctrlBActsOn = () => (slk.sidebarOnCtrlB?.() ? 'sidebar' : 'channel list');
slk.key('Ctrl+B', () => {
  if (slk.toggleSidebar?.()) return; // the pinned sidebar, in the t3 look's thread view (resize.js)
  if (list.childElementCount) frameEl.classList.toggle('list-hidden');
  // The keyboard leaves a list that hides, by the key and by its row in
  // the list of actions alike.
  if (frameEl.classList.contains('list-hidden')) slk.list?.leave();
}, {
  get label() {
    return `Show or hide the ${ctrlBActsOn()}`;
  },
  inActions: () => `${(slk.sidebarOnCtrlB?.() ? slk.sidebarClosed() : frameEl.classList.contains('list-hidden')) ? 'Show' : 'Hide'} the ${ctrlBActsOn()}`,
  group: 'Move',
});
addEventListener('resize', () => slk.keyline());
// The sidebar's edge is the line's start: a drag of it, its keys and its
// closing change the line's room as a resize of the window does
// (resize.js, slk.onWidths).
(slk.onWidths ||= []).push(() => slk.keyline());
for (const [cls, query] of [['wide', `(min-width: ${slk.layout.besideFrom}px)`], ['narrow', `(max-width: ${slk.layout.listNarrowUnder - 1}px)`]]) {
  const mq = matchMedia(query);
  const fit = () => frameEl.classList.toggle(cls, mq.matches);
  mq.addEventListener('change', fit);
  fit();
}

// The event stream starts once every script has registered its parts.
document.addEventListener('DOMContentLoaded', () => {
  slk.keyline();
  const events = new EventSource('events');
  slk.watchStream(events); // stream.js: the notice that slk stopped
  // A reconnect to a slk that started again names another slk, at
  // whatever number: the page asks from its own, and slk answers with a
  // snapshot.
  events.addEventListener('commit', (e) => {
    const last = JSON.parse(e.data);
    told = last.version;
    toldProcess = last.process;
    pull();
  });
});

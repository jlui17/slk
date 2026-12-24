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
// a refused click, the end of a hold) writes no landing and starts no
// hold: the next act is judged against what came after.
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
function gate(e) {
  if (!trusted(e)) return;
  if (modifierAlone(e)) {
    e.stopImmediatePropagation();
    return;
  }
  // Before the press changes the act, as the events still to come would
  // have seen it.
  if (e.type === 'pointerdown') scrollsSeen(e.timeStamp);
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
  // answers no layer, acts nowhere and holds nothing. Its keyup goes with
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
  // drawn again or changed since the keydown, or his keys moved by slk's
  // data under it (owesHold: the control put back with the cursor off it
  // gets no click at all), it is refused, its click with it. One whose
  // keydown acted already (a question's answer or its dismissal, which
  // take their own button out) has no click left (spaceActed), whatever it
  // sent, and the hold its act owes comes at its keyup all the same.
  if (e.type === 'keyup' && spaceDue && e.code === 'Space') {
    const k = spaceDue;
    spaceDue = null;
    if (k.closed && !k.refused && !spaceActed(k) && !holding && (spaceOff(k.aim) || owesHold(k))) {
      refuse(k);
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    raiseOwedHold(k);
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
  // release, unless a hold came since.
  const release = releaseTypes.has(e.type) && (e.detail > 0 || e.type.endsWith('up'));
  if (e.type === 'pointerdown') {
    cutPress = false;
    cutWaited = null;
    pressGoesOn = null;
  } else if (pressGoesOn && release) {
    const p = pressGoesOn;
    pressGoesOn = null;
    if (holding) cutPress = true;
    else if (act !== p) {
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
    } else if (cutWaited && e.type === 'mouseup') waitedEnd(e, cutWaited);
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
    // be (a move of slk's holds).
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
    if (!a.admitted && e.type === 'pointerdown' && !holding && choice.chosen()?.waiting) {
      a.waited = true;
      aimed(e, a);
    }
    a.picked = a.admitted ? pickedSpare : '';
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
      // His press outside the layer on top (not on the key line, its keys,
      // nor the banner): when it closes that layer it does nothing else.
      const top = e.type === 'pointerdown' ? slk.top() : null;
      a.outsideOf = top && !top.el?.()?.contains(e.target) && !e.target.closest?.('#keyline, #held') ? top : null;
      a.emptyGround = e.type === 'pointerdown' && !a.pressedIn && !slk.acting(e.target) && !e.target.closest?.('article.msg, input, textarea, select, label, summary') && !e.target.isContentEditable;
      a.picker = pickerAt(document.activeElement);
      a.row = a.picker ? rowName(a.picker) : '';
    }
    // Every act of the reader's is his doing, from its first event (a
    // key and each of its repeats, a press, a paste, a drop, a
    // composition, a click made from the keyboard), even one the gate
    // stops (a hold, a moved page): what slk answers late to a request
    // before it does not act (slk.late), and a terminal key from before
    // it is not proven later (choice, W3). One the gate stops while the
    // keys wait for his own request is not: it waits with them
    // ("Opening…").
    if (kind !== 'hover' && (a.admitted || !choice.chosen()?.waiting)) markActed(e);
  }
  actOfEvent.set(e, a);
  if ((e.type === 'pointerdown' || e.type === 'drop') && a.admitted) holdUnapprovedPress(e, a);
  else if (e.type === 'keydown' && a.admitted && a.at === e.timeStamp && !movesInLayer(e)) holdUnapprovedLayerKey(a);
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
    return;
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  // A select's refused change puts its value back (a change cannot be
  // cancelled), under the hold the gate started.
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
// press began is an act of his, and the click is then one of its own)
// and no hold. The act's end is judged again at the click, and its
// backstop runs again from there.
let mouseMovedAt = -Infinity; // when his real mouse last moved (not a touch's own mouse events), after the gate's own listeners
function pressClickAgain(e) {
  const a = lastAct;
  if (a?.kind !== 'press' || !a.closed || !a.released || a.unpressed || a.clicked || a.pointerId == null || a.pressNo !== pressCount || holding) return null;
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
  if (scrollKeyScrolls(e)) readerScrolls = e.timeStamp + 1000;
  const a = actOfEvent.get(e) || (focusTypes.has(e.type) && e.target !== window ? act : null);
  if (!a || a !== act || a.closed || !a.admitted || e.type === 'keyup') return;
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
  // control his click took the cursor to went as it acted (the thread's
  // Back to the columns).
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
// reader chose (chosen), and his act left them in a part slk changed
// without him, or in the ground where they were not (a layer of his
// closed over something that changed while it was open): the page holds
// now. The one caller of choice.actEnds (tools/pagetest/static.mjs). When
// the window changed size or zoom after the act's end event, it judges
// nothing: the next act is judged against what that changed. A move of
// the pointer puts his keys in no part: one that ends with them in
// another part than it began in (the window's height closed the question
// they were in, as the move's own redraw found before the page heard of
// the size) judges nothing either.
function judgeEnd(a) {
  a.judged = true;
  if (a !== act || a.closed || !a.admitted || a.endWindow !== windowNow()) return;
  const place = keyboardAt();
  if (a.kind === 'hover' && place.focus.part !== a.from.focus.part) return;
  if (!choice.actEnds(a, place) && !holding && !a.refused && choice.chosen() && !choice.admits(place)) {
    // A press that only closed a layer holds nothing: his next act, from
    // where his keys are now, is judged as any other.
    if (a.landsNothing) return;
    a.admitted = false;
    const under = !choice.groundOk(place) && !groundPart(a.from.focus.part);
    startHold(under ? { kind: widthMovedTo(place) ? 'resize' : 'under', under: true, layer: layerNoun(a.from.focus.part) } : { kind: partWhy.get(place.focus.part) || 'moved', arrival: place.focus.part });
  }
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
  // it in a sentence ("the emoji picker"), for the hold's note. Keys go to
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
  // claim does nothing (samePlace). origin, for a layer that knows the
  // ground part it acts in better than its opener does (the commands
  // menu, opened from a column's header), names that part.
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
  // sends it as the page goes away.
  post(action, { since = null, after = null, keepalive = false, field = null } = {}) {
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
    // his last act is that act's), whose declaration its commit is held to
    // (paintGuardOf).
    const by = slk.inAct() || (since && !since.acted()) ? act : null;
    // Any request but a move or an open (onlyMoves) by a key the paint
    // guard spared in a part whose target slk picked (admit), before the
    // page painted where it took him, holds.
    // A send, a reply or an edit of the text of a field (field: the box it
    // reads, wherever the cursor is, its Send or Save too) whose saved
    // draft he had not seen yet (unseenDrafts) holds, showing the draft's
    // start.
    const draft = by && by === act && ['send', 'reply', 'edit'].includes(action.type) ? unseenDraft(field, act) : '';
    if (draft) {
      const edit = editsAMessage(field);
      startHold({ kind: 'beyond', draft, edit });
      return Promise.resolve({ status: 0, text: `You had not seen ${edit ? "the message's text" : 'the saved draft'} in the box, so nothing was sent.` });
    }
    if (by && by === act && act.picked && !onlyMoves.has(action.type)) {
      startHold({ kind: 'beyond', picked: act.picked });
      return Promise.resolve({ status: 0, text: 'You had not seen where your request took you, so nothing was sent.' });
    }
    const { team, channel, thread, message, mentioned } = action;
    const view = action.view || (action.type === 'jump' && channel === threadsViewID ? 'threads' : '');
    const slash = slashText.test(action.text || '');
    const named = { type: action.type, team, channel, thread, message, mentioned, view, slash };
    sentRequests.set(action.id, { moves: moving, type: action.type, from: slk.inAct() && act?.from ? columnOfPart(act.from.focus.part) : '', by, named });
    if (by) for (const p of Object.keys(rowOf(named))) newestFor.set(p, action.id);
    if (sentRequests.size > 256) sentRequests.delete(sentRequests.keys().next().value);
    // A request slk marks as moving the keys, sent by the reader's act:
    // the keys wait for slk's answer to it (chosen).
    if (slk.inAct() && moving) {
      act.moving = action.id;
      act.movingType = action.type;
      act.movingSince = token;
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
    // from inside its apply), so a hold does not stop the page reading or
    // saving.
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
    for (const w of this.postWatchers) w(action, res);
    // slk refusing such a request, or not answering, settles it too.
    if (moving) {
      res.then((r) => {
        const c = choice.chosen();
        if (r?.status === 202 || c?.waiting !== action.id || holding) return;
        refusedHere(r?.text || 'slk did not answer.');
      });
    }
    return res;
  },
  postWatchers: [],
  // posted has watch(action, res) see every action the page posts, as it
  // posts it, and the promise of slk's answer.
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
  // track has settle(state, reason, copied, lost, blocks) hear where the
  // action id stands each time the outcomes part says so, until it is
  // done, refused or failed; copied is what a copy gave the page to copy
  // (copy.js); lost says slk will never name it again (settleLost): it
  // is failed for want of an answer, and may have gone through; blocks
  // says slk's outcome marks the failure as one that comes again
  // (Outcome.Blocks, actions.go: Slack takes no edit of the message any
  // more), so its sender turns the action off.
  tracked: new Map(),
  track(id, settle) {
    this.tracked.set(id, settle);
    // A type slk never names an outcome for is settled by its sender
    // alone: nothing here can tell it lost.
    if (!neverNamed.has(sentRequests.get(id)?.type)) trackedUnder.set(id, { process: choice.counter()?.process || '', named: false });
    this.settleAll();
  },

  // act runs an action on msg that needs nothing but its target: slk
  // refusing it, or Slack failing it, shows as a note under msg.
  async act(a, msg, fields = {}) {
    const id = newID();
    notes.delete(msg.id);
    redraw();
    const res = await this.post({ type: a.name, id, ...this.target(msg), ...fields });
    if (res?.status === 202) {
      this.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') note(msg.id, state, reason);
      });
      return;
    }
    note(msg.id, 'failed', res?.text || `slk did not answer. Check the message before you ${a.label.toLowerCase()} it again.`);
  },

  // keyline draws the keys that work now, as many as fit whole: the
  // hints at the line's end, the least used, go first. The line's first
  // hint never goes. Nor does an Esc that ends the line and closes
  // something open over the page: an open layer's, and a mode's that says
  // keepsEsc (a message box's, on its buttons); the hints before it give
  // way, from the end. Any other mode's line drops from the end, its Esc
  // too (the Claude Code panel's, the typing line's). While a hint says
  // it stays (the keys of a message that was not sent, whose buttons
  // name no key: box.js), those are the hints that never go, in place of
  // the first: every other gives way to them, and in a line too narrow
  // even for them alone (.tight) All keys gives them its room
  // (page.css).
  keyline() {
    // The line's own width, which a toast takes its share of (toasts.css):
    // the side lists beside it make it narrower than the window.
    const line = hints.parentElement;
    line.style.setProperty('--line-w', `${line.clientWidth}px`);
    // over-layer says a layer is open over the page: what the line's end
    // offers only where no layer is open is gone then (palette.css).
    line.classList.toggle('over-layer', !!slk.top());
    line.classList.remove('tight');
    if (holding) return heldLine();
    if (opening && choice.chosen()?.waiting) return openingLine();
    const mode = currentMode();
    const now = saidOnce(currentHints());
    const kept = (slk.top() || mode?.keepsEsc) && now.at(-1)?.keys.includes('Esc') ? 1 : 0;
    const some = now.some((h) => h.stays);
    const over = () => hints.scrollWidth > hints.clientWidth;
    // no-offer says the line has no room for the hints that never go
    // whole beside its end: the end then gives up what it can spare
    // first (palette.css, the offer of the list of actions), and the
    // hints are fitted again. All keys goes after it, and only for
    // hints that stay (.tight).
    for (const noOffer of [false, true]) {
      line.classList.toggle('no-offer', noOffer);
      const els = now.map(hintElement);
      hints.replaceChildren(...els);
      for (let i = now.length - 1 - kept; i >= 0 && over(); i--) if (some ? !now[i].stays : i > 0) els[i].remove();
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
// the row is part of the place (keyboardAt), so an answer that moves it
// or takes it away holds the keys; typing again gives the choice back to
// the text (actEnded).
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
// Every time a still rule, a hold or a "has he seen it" rule reads comes
// from here (shownStamp below, quietUntil, paintAt, heldPainted,
// firstPaintAt, a draft's painted); until it comes, each rule takes the
// change as just made.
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
let outsideMsgSel = '';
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
  outsideMsgSel = `:is(${controlSel}):not(article.msg *)`;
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
  // A Space's control taken out and put back under the key (the headers'
  // star and ⋯ at every redraw of the marks) gets no click at its keyup.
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
  raiseOwedHold(spaceDue);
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
const unseen = new WeakSet(); // controls in the window that a measure saw outside what their stream shows, since it last showed them
let unsettled = []; // controls in view at a measure and out at the next while their stream's keep was due: judged again at the next
let byIdentity = new Map(); // identity -> records at the last measure, to know a control drawn again
let measureDue = false;
let measureByAct = false;
let measureHasSlk = false; // the measure due takes in what slk applied
let fresh = new Set(); // elements the page added since the last measure
const scriptScrolled = new WeakMap(); // a scroller -> when a script last scrolled it (a shownStamp)
const scrolledTo = new WeakMap(); // a scroller -> its last scroll position, [left, top]
const scrollers = new Set(); // every scroller scrolledTo holds, to set it at each measure
const measuredAt = new WeakMap(); // a scroller -> its scroll position at the last measure, [left, top]
const ownMoved = new WeakMap(); // a scroller -> [dx, dy] the page scrolled it itself since scrolledTo (slk.ownScroll)
let readerScrolls = -Infinity; // until when a scroll is the reader's (his wheel, a key, a drag)
let hisScroll = false; // he scrolled since the last measure
let changedSince = false; // something asked for a measure since the last (measureSoon)
let layerBoxes = new Map(); // each open layer, and the hold banner or completion list shown, at the last measure -> { box, of }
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
const inBox = (b, x, y) => !!b && x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
const isFresh = (el) => {
  for (let n = el; n; n = n.parentNode) if (fresh.has(n)) return true;
  return false;
};
// scrolledByScript says whether a script scrolled what holds el in the
// last clickStill ms, at t.
const scrolledAt = (el) => {
  let at = scriptScrolled.get(document)?.at ?? -Infinity;
  for (let n = el.parentElement; n; n = n.parentElement) at = Math.max(at, scriptScrolled.get(n)?.at ?? -Infinity);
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
  // shows says whether box b of el lies in what el's stream shows (its
  // box), and due whether that stream's keep is due (slk.keepDue).
  const streams = new Map();
  const streamOf = (el) => {
    const s = el.closest('.stream');
    if (s && !streams.has(s)) streams.set(s, { box: boxOf(s), due: slk.keepDue(s) });
    return streams.get(s);
  };
  const shows = (el, b) => {
    const c = streamOf(el)?.box;
    return !c || (b[2] > c[0] && b[0] < c[2] && b[3] > c[1] && b[1] < c[3]);
  };
  const seen = (el, b) => inView(b) && shows(el, b);
  // The controls in view: those outside messages, and the messages in
  // view with theirs (a stream holds thousands of controls, most far off).
  const pins = new Map();
  const els = [...document.querySelectorAll(outsideMsgSel)];
  for (const m of document.querySelectorAll('article.msg')) if (inView(boxOf(m))) els.push(m, ...m.querySelectorAll(controlSel));
  for (const el of els) {
    const box = boxOf(el);
    if (!inView(box)) continue;
    const id = recordId(el);
    let r = records.get(el);
    const out = !shows(el, box);
    if (r && r.id === id) {
      if ((left.has(el) || (unseen.has(el) && !out)) && !(hisAlone && !scrolledByScript(el, t) && !seen(el, cameFrom(el, box, r)))) {
        // Out of view or hidden at a measure since it was last in view,
        // or outside what its stream shows, and back: it came now,
        // wherever it stands, as one drawn anew does (another stood in its
        // old box meanwhile, or something covered it), unless his own
        // scroll brought it back.
        r.moved = movedNow();
        r.still = null;
        r.box = box;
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
      const old = olds.find((o) => sameBox(o.box, box));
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
    // The sticky box a record names holds the control, or is read anew:
    // slk drawing the list's header again leaves the old one gone.
    if (r.pin === undefined || (r.pin && !r.pin.contains(el))) r.pin = pinOf(el, pins);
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
  // press on its text. The hold banner, the completion list, the notice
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
  for (const c of [document.getElementById('held'), ...document.body.children]) {
    if (c && !c.hidden && (c.id === 'held' || c.id === 'stream-down' || c.id === 'page-updated' || c.classList.contains('complete'))) shown.set(c, { box: boxOf(c), of: null });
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
  measureFor(list, cause);
};
const domWatch = new MutationObserver((list) => changed(list));
domWatch.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
// slk.hisHover runs change, the bar following his pointer onto the
// message under it (select.js), which lays nothing out anew: the bar sits
// over the message (page.css, .acts). What it changes is measured as any
// change is, but it leaves a control his scroll brought into view his.
slk.hisHover = (change) => {
  changed(domWatch.takeRecords());
  change();
  changed(domWatch.takeRecords(), 'his-hover');
};
// slkApplies takes what slk's apply changed in the page as slk's, for the
// click guard (slk.watchTyping calls it around the apply), unless the
// apply is slk's answer to the reader's own request (his(), asked after
// it): that one his act put there, as it does the keys (chosen).
const slkApplies = (apply, his) => {
  changed(domWatch.takeRecords());
  if (measureDue && measureByAct) measure(performance.now());
  applyScrolls = [];
  let scrolls;
  try {
    apply();
  } finally {
    scrolls = applyScrolls;
    applyScrolls = null;
  }
  const list = domWatch.takeRecords();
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
for (const type of ['transitionend', 'animationend']) addEventListener(type, measureSoon, { capture: true, passive: true });
addEventListener('resize', measureSoon);
document.fonts?.addEventListener('loadingdone', measureSoon);
// The reader's own scrolls, for the still rule: those his wheel, a key of
// his that scrolls and a drag make. Of a scroll, only what the page did
// not make itself can be his (scrolledBy).
addEventListener('wheel', (e) => {
  if (trusted(e)) readerScrolls = e.timeStamp + 1000;
}, { capture: true, passive: true });
// His key whose default scrolls a pane opens his second too, once its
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
  const his = (!others || left[0] || left[1]) && (t < readerScrolls || (act && act.admitted && !act.closed));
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
  if (t >= readerScrolls) return measureSoon();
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
// state line, the header's controls and the New line. A layout read in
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
// the row it pressed (pinneddrag.js): its release drops the row, and is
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
// aim refuses it once; one whose control left the page gets no click from
// Chrome, and is refused at its mouseup.
function waitedEnd(e, w) {
  if (w.refused || !w.aim) return;
  if (e.type === 'click' || e.type === 'auxclick') aimed(e, w);
  else if (e.type === 'mouseup' && w.aim.el && !w.aim.el.isConnected) refuse(w);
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
// press says so, and it says one thing: when slk's data came since the
// press began and his keys are no longer where he chose (owesHold), the
// hold with its cause; else the toast. Its end then holds nothing
// (judgeEnd).
function refuse(a) {
  if (!a.refused) {
    if (owesHold(a)) startHold(causeNow(choice.chosen()));
    else slk.toast(a.kind === 'key' ? 'The page moved. Press again.' : 'The page moved. Click again.');
  }
  a.refused = true;
  // It closes no layer, and with one open the cursor is in the top one:
  // its mousedown may have put it in a box under it.
  a.closesAtClick = null;
  cursorToTop();
  if (a.kind !== 'key' || keptAim(a.aim)) choice.givenBack();
  return false;
}
// owesHold says whether act a owes the hold at its end: slk's own change,
// applied while a was in flight, moved his keys (keysMovedBySlk counts
// the applies after which his keys' place or their ground is not what
// it was, watchTyping; a notes the count when it began), and his keys
// are not where he chose
// (choice.admits). The hold that change owed, which holdIfMoved leaves
// to the act's end, whether or not it moved slk's place counter (his
// selected message taken out moves none). What his own act does to his
// keys, before or after slk's change, owes nothing.
const owesHold = (a) => a.keysMovedAt !== keysMovedBySlk && !!choice.chosen() && !choice.admits();
// raiseOwedHold starts the hold a Space's closed act owes (holdIfMoved
// left it to the keyup) where its keyup refuses nothing: its keydown
// acted already (spaceActed), or the window's blur ended it (pressGone).
const raiseOwedHold = (k) => {
  if (k?.closed && !k.refused && !holding && owesHold(k)) startHold(causeNow(choice.chosen()));
};
// keptAim says whether a refused key's control was drawn again by slk
// (it left the page; W8 givenBack takes where the page gave the cursor
// back). A control the page changed in place under his key, the same
// element with another identity, is no give-back: his next key holds.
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
// slk's place counter", "A hold approves one part"):
//
//   W1 actEnds        his act the gate let act ends: where it left the keys;
//                     a part his act itself made or changed (a layer, a
//                     cover) is approved, no other
//   W2 moverCommit    a commit by a moving request of his last act, or
//                     one whose answer the page lands his keys on
//   W3 terminalCommit a commit of a key in slk's terminal, proven later
//                     than his last act in the page
//   W4 holdEnds       he ends the hold: the place and counter its banner
//                     named, and the one part his keys are in is approved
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
// The gate (admit) lets an act act only when the counter of the last
// commit applied is chosen's, the keys are where he chose (samePlace),
// and the part they are in shows the target he approved for it. An act
// of his that leaves his keys in a part whose target he has not approved
// holds at once. While held, an act does nothing but end the hold, with
// a fresh Esc at least heldGrace ms after the banner painted, or a press
// on its Go on, and only while the place, the counter and the banner's
// text are still so; while chosen waits for R, it does nothing, and the
// key line says "Opening…" (Esc stops waiting); an input older than the
// first paint after a commit that changed the counter or the place, or
// within quietMs of the first paint, a reload's, or a terminal move's
// paint, starts the hold. While held, everything but the banner and the
// key line is inert and the cursor is on the banner, so typing, a paste
// or a drop has nowhere to go. What was typed stays in its field for its
// old target (the box keeps it as that target's draft).
//
//   slk.writesTo(field, target)  target() names what field writes to now
//       (a box: its thread or conversation), so a field the page draws
//       again is the same place, and one that writes elsewhere is not.
const writesTo = new WeakMap(); // field -> () => what it writes to now
slk.writesTo = (field, target) => writesTo.set(field, target);
let holding = false;
let heldPair = null; // { place, gen }: where ending the hold leaves him, and slk's counter, as the painted banner names them
let heldCauses = []; // why the keys are held: [{ kind, reason }] (holdCause), in the order they came
let heldBase = null; // the place the banner compares with (holdBase)
let heldText = ''; // the banner's text as painted
let heldPainted = 0; // when the banner was last on screen (whenShown, an event's timeStamp clock); 0 before
let heldFrom = null; // where the cursor was when the hold began
let heldLayer = ''; // the layer his keys were in when the hold began, or '' (startHold): what a width change can close in the hold
let heldAlso = []; // the parts ending the hold approves beside the one the keys are in (a layer's origin)
let inerted = []; // what the hold made inert
let opening = false; // the key line says "Opening…": an act came while chosen waits
const heldGrace = 400; // ms: an Esc or a press sooner than this after the banner painted was not aimed at it
const quietMs = 400; // ms: no input acts this long after the first paint, a reload's, or a terminal move's
// The page's answer to a stale counter, as slk says it (slkMoved, internal/ui).
const movedReason = 'slk moved; nothing was sent.';

// slk's place counter as the wire carries it, in a commit's before and
// place and in every request's place: { process, n } (PlaceCounter,
// internal/gui). Two are the same only when both fields are.
const counterOf = (c) => (c && typeof c.process === 'string' && Number.isFinite(c.n) ? { process: c.process, n: c.n } : null);
const sameCounter = (a, b) => !!a && !!b && a.process === b.process && a.n === b.n;
// The tab keeps the reader's choice whole (the counter, the place with its
// parts, focus and names, and what he approved), and a hold that stands:
// a reload compares with them.
const keptGenKey = 'slk.place';
const keptHoldKey = 'slk.hold';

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
// its column (what it writes to is approved, or the gate holds). His Tab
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
  'place-thread': 'stays', 'place-thread-group': 'stays', // a row or a group dragged to a place (pinneddrag.js)
};

// groundMoves gives, for each type whose landing is a ground part (landings),
// what its commit may change of the ground, each part with one rule for
// its target (paintGuardOf):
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
// jump to where slk moved under a layer never holds as slk's. A send or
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

// After his own request's answer where slk picked a part's target, a key
// the paint guard spared may post only a type that moves or opens
// (onlyMoves) before the page painted where it took him: every other
// type holds (slk.post), with no default. writes is every other type slk
// takes from the page: what writes to Slack or to what slk keeps for him
// (a message, a reaction, a mark, read state, his status, a draft, a
// join), and what may (a command, a line of the command line, a form's
// close, which tells its app). tools/pagetest/static.mjs fails on a type
// on neither list or on both, on a type on onlyMoves whose handler in slk
// settles a write, joins or answers Pending, and on a type whose handler
// settles that is not on writes.
const onlyMoves = new Set([
  'open-thread', 'close-thread', 'older', 'newest', 'complete-list', 'open-conversation', 'jump-list', 'emoji-list', 'begin-edit', 'open-link',
  'message-more', 'forward-list', 'open-view', 'threads-open', 'threads-more', 'activity-open', 'activity-unread-only', 'drafts-open', 'inbox-open',
  'inbox-fetch', 'hidden-list', 'walk-unread', 'walk-mentions', 'walk-history', 'open-slack-link', 'toggle-activity', 'jump-to-mark', 'back-jump',
  'marks-list', 'profile', 'people-list', 'presence-open', 'status-emoji-list', 'pins-list', 'pins-open', 'search-step', 'form-open-in-slack',
  'apphome-tab', 'draft-preview', 'open-pinned-thread', 'preview-thread',
]);
const writes = new Set([
  'send', 'reply', 'edit', 'react', 'delete', 'press', 'forward', 'remove-preview', 'mark-unread', 'shortcut-run', 'hide-author', 'unhide-author',
  'set-mark', 'set-channel-mark', 'delete-mark', 'activity-read', 'drafts-delete', 'inbox-done', 'star', 'set-status', 'presence', 'form-submit',
  'form-close', 'apphome-press', 'open-mentioned-channel', 'jump', 'open-search-result', 'attach', 'detach', 'draft', 'look', 'load-images', 'copy',
  'open-link-in', 'copy-profile', 'show-pane', 'shortcut-list', 'search-here', 'dm-order', 'switch-workspace', 'open-direct-message', 'command',
  'command-line', 'pin-thread', 'unpin-thread', 'settle-thread', 'unsettle-thread', 'snooze-thread', 'wake-thread', 'undo-thread-move',
  'start-session', 'send-to-session', 'answer-session', 'interrupt-session', 'stop-session', 'set-session-option',
  'read-session-options', 'continue-session',
  'rename-thread', 'auto-rename-thread',
  'set-thread-group', 'new-thread-group', 'edit-thread-group', 'ungroup-threads',
  'place-thread', 'place-thread-group',
]);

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
  // no entry, or another target, is not approved: the gate holds when his
  // keys arrive there. approved.keysIn is the ground focus he last put his
  // keys in (groundOf): written only by land.
  let approved = Object.freeze({});
  // closedOver is the choice W2 wrote when his request closed a layer and
  // left his keys in a ground focus that is not the one he put them in:
  // what was under the layer changed while it was open (causeNow).
  let closedOver = null;
  // closedLayer is the layer that request closed, which the cause names.
  let closedLayer = '';
  // widthMoved: his window's width last moved his keys to the ground
  // part to (W7), with keysIn as it was then (ground); it stands until
  // keysIn is written again (causeNow).
  let widthMoved = null;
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
  const closedLayerNow = () => (closedOverNow() ? closedLayer : '');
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
  // widthMovedNow: his window's width moved his keys to part, and they
  // have not been put in the ground since.
  const widthMovedNow = (part) => !!widthMoved && widthMoved.ground === approved.keysIn && widthMoved.to === part;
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
    groundOk,
    closedOverNow,
    closedLayerNow,
    widthMovedNow,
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
    // that changed since holds when his keys go there, and a counter that
    // moved holds now; another slk process approved nothing of his. It
    // answers what the tab kept, or null for a new tab.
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
        // a target that changed holds once.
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
    // keys end in shows a target he has not approved, nothing is written:
    // the page holds (arrive).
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
      if (closedOver === chosen) closedLayer = Object.keys(seen.was.parts).find((p) => p.startsWith('layer ') && !place.parts[p]) || '';
      return true;
    },
    // W3: a commit of a key in slk's terminal, with the counter before it
    // his choice's, the gate admitting just before it, and the key proven
    // later than his last act in the page: t0 - age is when slk had
    // handled it at the latest (age is truncated to whole ms: 1), less
    // a second for a busy slk to read it. What it changed is approved.
    terminalCommit(seen) {
      const { commit } = seen;
      if (commit.by !== 'terminal' || typeof commit.age !== 'number' || !chosen) return false;
      if (!sameCounter(seen.before, chosen.gen) || !seen.admitted) return false;
      if (!(seen.t0 - commit.age - 1 - 1000 > actedAt)) return false;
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
    // W4: he ends the hold, with the banner painted heldGrace ms or more
    // before his Esc or Go on (e), and the counter and the place the
    // banner named still so: the keys are there, at that counter, and the
    // part they are in is approved. No other part is.
    holdEnds(pair, e) {
      if (!heldPainted || e.timeStamp < heldPainted + heldGrace) return false;
      if (!sameCounter(counter, pair.gen) || !samePlace(pair.place, keyboardAt(holdTarget()))) return false;
      approve([pair.place.focus.part, ...(pair.also || [])], pair.place);
      // A banner that names a ground part named the whole ground focus.
      land(pair.place, columnOfPart(pair.place.focus.part));
      // One that names the ground a held act in a layer works on (also)
      // told him what is under the layer now: closing it lands where the
      // cursor goes back to, as that ground is now (groundBack).
      if (pair.also?.some(groundPart) && columnOfPart(groundBack().focus.part) === columnOfPart(approved.keysIn?.part || '')) landUnder(true);
      write({ place: pair.place, gen: pair.gen, sent: [], at: actedAt });
      return true;
    },
    // W5: his request was refused or failed, or slk settled it where W2
    // could not take it, or he gave up waiting for it: the keys stay where
    // his act left them, at his choice's counter, and the request is no
    // longer his. A counter that moved meanwhile holds at his next input.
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
    // chosen as it was: his next key holds, for the page's size.
    // W8: his press refused where slk drew what he pressed again, slk
    // unmoved since he chose (mayTake; inside his own request's wait slk
    // may have moved his keys with no hold yet): the keys are where the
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
      widthMoved = { to: groundUnder().focus.part, ground: approved.keysIn };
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
    // The reader's wheel turns when this was taken: a layer that closed
    // since then closed at his scroll (holdCause). No part of identity.
    wheels,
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
// A hold in force keeps chosen; the ground still lands under it.
slk.windowMoved = () => {
  if (!holding) return choice.windowMoves();
  // The layer his keys were in when the hold began, closed by the width
  // while it stands, is named when that hold ends (endHold). One closed
  // before the hold began is the hold's own business: its banner says so.
  if (heldLayer && !keyboardAt().parts[heldLayer]) closedInHold = layerNoun(heldLayer);
  return choice.landUnder();
};
// closedInHold names the layer of his the width closed while the hold
// stood, or ''.
let closedInHold = '';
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
// wheels counts the reader's wheel turns: a place noted before one
// (keyboardAt's wheels) tells what his own scroll closed.
let wheels = 0;
addEventListener('wheel', (e) => {
  if (trusted(e)) wheels++;
}, { capture: true, passive: true });
// aboutKey names the message a layer is about, or ''.
const aboutKey = (msg) => (msg ? `${msg.id} ${msg.place}` : '');
// lettersOf names what each letter of a layer acts on: its cap -> the
// identity of the control that carries it, for the layer's controls that
// carry a key cap and do something (shown; a link with its address). A
// question drawn again with the same words but other answers, or its
// letters on other answers, is another place (samePlace). A cap that
// shows another key while its control has the cursor (a question's ↵)
// is named by its data-letter, the key that acts on it wherever the
// cursor is: the place a hold records is where ending it leaves the
// cursor, before it is there.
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

// ---------- What the banner calls things ----------

// The banner names each part and what the keys act on by what the reader
// reads on the page: a conversation by its name, a thread by its
// conversation, its first message's author and time, and its first
// words; a layer by its kind and what it is about. namesOf takes them
// for a place when it is taken (a place he chose keeps the names it had);
// none is part of the place's identity.
//
// layerKinds names each kind of layer with a noun that reads after "Your
// keys are now in the", "a new" and "a different": the table is total
// (tools/pagetest/static.mjs), and a layer with no entry is named as
// such.
const layerKinds = {
  'all-keys': 'list of all keys', 'command-line': 'command line', commands: 'commands menu', form: 'form', forward: 'forward picker',
  jump: 'jump box', 'list-filter': 'list filter', 'marks-list': 'list of marks', 'marks-wait': 'prompt for a mark letter', more: 'More menu',
  'pinned-snooze': 'snooze menu', 'pinned-row': 'thread menu', 'pinned-sessions': 'sessions list', 'pinned-groups': 'thread group menu', 'pinned-group': 'group menu',
  'new-message': 'New message picker', presence: 'presence menu', profile: 'profile card', react: 'emoji picker', shortcuts: 'shortcuts menu',
  viewer: 'image viewer', workspaces: 'workspaces menu', 'pinned-field': 'group name field', 'session-option': 'Claude Code option menu',
  'pinned-rename': 'title field', palette: 'list of actions',
};
slk.layerKinds = layerKinds;
// layerNoun is the noun of the layer of a place's part ('layer form'),
// for the cause that names what was under it.
const layerNoun = (part) => (part?.startsWith('layer ') ? kindOfLayer(part.slice(6)) : '');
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
// as messages load. The banner (render) walks it against the place it
// compares with and the rivals namesOf found: the other messages loaded
// in that conversation, and what he approved.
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
// named in a banner, approved (approve), or met as a rival that reads the
// same (rivalsOf), each with the parts its name is built from, so that a
// look-alike named after the first one's messages left the page is still
// told from it. It also keeps every part's name line a banner showed, with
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
    // shown records a line and its pair as the banner draws them.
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
// approved, his choice's and the banner's base's.
function keptNameKeys() {
  const keys = new Set();
  const add = (p, t) => t && keys.add(p === 'layer form' ? formKeyOf(t) : stemOf(t));
  const ok = choice.approved();
  for (const [p, t] of Object.entries(ok)) add(p === 'keysIn' ? t?.part : p, p === 'keysIn' ? t?.target : t);
  for (const [p, t] of Object.entries(choice.chosen()?.place.parts || {})) add(p, t);
  for (const [p, t] of Object.entries(heldBase?.parts || {})) add(p, t);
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
// banner's bold name with what stands beside it, as drawn.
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
// the only way one reaches the banner, tools/pagetest/static.mjs): the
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

// named keeps the names namesOf last gave each target, for the base a
// banner compares with (holdBase).
const named = new Map();
// convName names the conversation the channel column shows: #name, or
// every person of a direct message (the banner wraps).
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
// bold, quote } }. a is what had the cursor when p was taken (the hold
// takes it from where the hold began, not the banner).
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
  // A control of a layer that a is not in (the banner has the cursor
  // while the hold stands) is the one in the layer its key names.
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

// ---------- The banner ----------

// render is what the banner says, from the place it compares with (base:
// the reader's choice, the kept place after a reload, where his keys were
// before his key in slk's terminal), the place now, why the keys are held
// (causes) and what he approved (approvedParts): a pure function of
// those. Each line is
// data the page draws and the tests read (data attributes), never text
// to match.
//
//   cause     one sentence from causeWords; "More than one thing moved
//             slk." for more than one
//   head      "Your keys are now in a different thread:", "a new form:",
//             "the thread:", "Your keys are where they were:" (the part's
//             target and the focus are the base's), or "Your keys are
//             in:" with no base
//   name      the part, by its real name, bold; quoted words beside it
//   focus     what the next key acts on in it, when that is more than
//             the part
//   others    the other parts he has not approved, and that the page
//             stops again there
const causeWords = {
  terminal: 'You moved slk in the terminal.',
  late: 'Your earlier request finished after you stopped waiting.',
  refused: 'slk did not take your request: ',
  stale: `slk did not take your request: ${movedReason}`,
  form: 'The app changed this form.',
  reload: 'The page loaded again.',
  restart: 'The page loaded again, and slk had restarted.',
  slkRestarted: 'slk restarted.',
  resize: "The page's size changed.",
  layer: 'slk changed what your keys are in.',
  scrolled: 'Your scroll closed what was open for a message.',
  gone: 'The message your keys were on is gone.',
  under: 'What was under it changed while it was open.',
  opening: 'slk moved while the page was opening.',
  justOpened: 'The page has just opened.',
  moved: 'slk moved on its own.',
  unshown: "The page had not shown slk's answer to your request yet.",
};
// A commit of his own request that changed more than his act declared
// says what it changed besides, and what a part that missed the target
// his request named shows now (causeWords' 'beyond').
// shownAs(p) is what part p shows now, as the banner names it (render's).
// A key spared where slk picked the target that would have written there
// says where his request took him (picked); a saved draft his request's
// answer put in his field, its first words, or the message's own text
// in a box that edits it (edit).
const beyondWords = ({ parts = [], missed = [], arrival, draft = '', edit = false, picked = '' }, now, shownAs) => [
  picked ? `Your request took you to ${shownAs(picked)}.` : '',
  parts.length || (!missed.length && !draft && !picked) ? `Your request also changed ${(parts.length ? parts : [arrival]).map((p) => partWord(p, now)).join(' and ')}.` : '',
  ...missed.map((p) => (now.parts[p] ? `${partWord(p, now).replace(/^t/, 'T')} shows ${shownAs(p)} now, not what your request named.` : `${partWord(p, now).replace(/^t/, 'T')} closed, not what your request named.`)),
  draft ? `The box holds ${edit ? "the message's text" : 'a saved draft'}: “${draftStart(draft)}”.` : '',
].filter(Boolean).join(' ');
// draftStart is a draft's first words, as the banner shows them.
const draftStart = (t) => {
  const one = t.replace(/\s+/g, ' ').trim();
  return one.length > 40 ? `${one.slice(0, 40).replace(/\s\S*$/, '')}…` : one;
};
const partWord = (part, now) => (part === 'cover' || now.parts[part]?.startsWith('view ') ? 'the view' : part.startsWith('layer ') ? `the ${now.names[part]?.kind || 'layer'}` : `the ${part}`);
// stemOf is a layer's target without its content (slk.reading's words).
const stemOf = (t) => t.replace(/ \[.*$/s, '');
// finishLayer is a layer's name as the banner says it, but a form's
// (nameOfPart): the message it is for, through the ladder, against the
// base's (b) and the messages that read like it.
function finishLayer(e, b) {
  const out = { ...e };
  if (e.of) out.of = messageName(e.of, ladder(e.of, [...(e.ofAlike || []), b?.of]));
  return out;
}
// finishFocus is what the keys act on, as the banner says it: a message
// through the ladder, and a row in a message that reads like another
// with its message.
function finishFocus(f, b) {
  const out = { ...f };
  if (f.msg) {
    const on = ladder(f.msg, [...(f.alike || []), b?.msg]);
    out.bold = messageName(f.msg, on);
    out.quote = f.noQuote ? '' : quoteOf(f.msg, on);
  }
  const twin = b?.host && b.quote === f.quote && b.host.key !== f.host?.key;
  if (f.host && (f.hostAlike?.length || twin)) out.post = `in ${messageName(f.host, ladder(f.host, [...f.hostAlike, twin ? b.host : null]))}`;
  return out;
}
function render(base, now, causes, ok, also = []) {
  // The workspace he approved: a place in another is named with its own.
  const okTeam = teamOf(ok?.channel || base?.parts?.channel || '');
  // shownAs is what part p shows now, by its name line.
  const shownAs = (p) => {
    const n = now.names[p];
    const line = n ? nameOfPart(now.parts[p], finishLayer(n, base?.names?.[p]), { pre: '' }, '', okTeam).line : null;
    return line ? textOfLine(line) : 'another';
  };
  const approvedParts = also.length ? { ...ok, ...Object.fromEntries(also.map((p) => [p, now.parts[p] || ''])) } : ok;
  const kinds = [...new Set(causes.map((c) => c.kind))];
  const cause = kinds.length > 1
    ? { kind: 'several', text: 'More than one thing moved slk.' }
    : { kind: kinds[0], text: kinds[0] === 'refused' ? `${causeWords.refused}${plain(causes[0].reason) || 'slk did not do it.'}` : kinds[0] === 'under' && causes[0].layer ? `What was under the ${causes[0].layer} changed while it was open.` : kinds[0] === 'resize' && causes[0].closed ? `The page's size changed and closed the ${causes[0].closed}.` : kinds[0] === 'layer' && causes[0].layer ? `slk changed the ${causes[0].layer} your keys are in.` : kinds[0] === 'beyond' ? beyondWords(causes[0], now, shownAs) : causeWords[kinds[0]] || causeWords.moved };
  const part = now.focus.part;
  const target = now.parts[part] || '';
  const name = now.names[part] || { kind: 'page', bold: 'the page' };
  let head;
  if (!target) head = { kind: 'gone', text: `The ${part.startsWith('layer ') ? 'layer' : part} your keys were in is closed, so they act on nothing there.` };
  else if (!base) head = { kind: 'none', text: 'Your keys are in:' };
  else if (!(base.parts[part] || '')) head = { kind: 'new', text: `Your keys are now in a new ${name.kind}:` };
  // A layer of the same id drawn with other content (an app's form at
  // another step, or with other words) is the same one, changed.
  else if (base.parts[part] !== target && part.startsWith('layer ') && stemOf(base.parts[part]) === stemOf(target)) head = { kind: 'changed', text: `Your keys are still in the ${name.kind}, which the app changed:` };
  else if (base.parts[part] !== target) head = { kind: 'different', text: `Your keys are now in a different ${name.kind}:` };
  // A layer that took his next key with the cursor outside it (an app's
  // form slk opened over his box) has his keys still when ending the hold
  // puts the cursor in its field (holdTarget).
  // In a layer, the column under it (col) is no place of his keys: the
  // banner's under lines say what happened to it.
  else if (JSON.stringify(base.focus) === JSON.stringify(now.focus) || (part.startsWith('layer ') && base.focus.part === part && JSON.stringify({ ...base.focus, col: '' }) === JSON.stringify({ ...now.focus, col: '' })) || (part.startsWith('layer ') && base.focus.part === part && base.focus.field === undefined && now.focus.field !== undefined)) head = { kind: 'same', text: 'Your keys are where they were:' };
  else head = { kind: 'now', text: `Your keys are now in ${partWord(part, now)}:` };
  // The name line and the focus line, finished together (nameOfPart).
  const f0 = finishFocus(now.names.focus || { pre: '' }, base?.names?.focus);
  const finished = head.kind === 'gone' ? { line: null, focus: f0 } : nameOfPart(target, finishLayer(name, base?.names?.[part]), f0, focusKeyOf(now.focus), okTeam);
  const nameNow = finished.line;
  const nameLine = nameNow && { bold: nameNow.bold, quote: nameNow.none ? '' : nameNow.quote || '', of: nameNow.of || '', from: nameNow.from || '', since: nameNow.since || '', none: !!nameNow.none };
  const f = finished.focus;
  const focus = f.pre || f.bold ? f : null;
  const others = Object.keys(now.parts).filter((p) => p !== part && p !== 'list' && now.parts[p] && (approvedParts[p] || '') !== now.parts[p]);
  const changed = others.filter((p) => !base || (base.parts[p] || '') !== now.parts[p]);
  const unchecked = others.filter((p) => !changed.includes(p));
  // A ground part the base had that is closed now: nothing to approve,
  // and he is told.
  const closedParts = Object.keys(base?.parts || {}).filter((p) => p !== part && p !== 'list' && !p.startsWith('layer ') && base.parts[p] && !now.parts[p]);
  const list = (ps) => ps.map((p) => partWord(p, now)).join(' and ');
  // Under a layer that closed, the ground part he had put his keys in
  // closing is said as his, not as one more thing.
  const mine = cause.kind === 'under' ? closedParts.filter((p) => p === base?.focus?.part) : [];
  // The ground a held act of his in a layer works on (heldAlso), each part
  // that changed since he approved it, as it is now: its own line says it,
  // a closed one too.
  const under = also.filter((p) => (ok[p] || '') !== (now.parts[p] || ''));
  const alsoClosed = closedParts.filter((p) => !mine.includes(p) && !under.includes(p));
  const said = [alsoClosed.length ? `${list(alsoClosed)} closed` : '', changed.length ? `${list(changed)} changed` : ''].filter(Boolean).join(' and ');
  const cap = (t) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`;
  const othersText = [
    mine.length ? `${cap(list(mine))} you were in closed.` : '',
    said ? `${cap(said)} too.` : '',
    unchecked.length ? `You have not looked at ${list(unchecked)} since slk restarted.` : '',
    others.length ? `The page stops again when your keys go ${others.length > 1 ? 'to one of them' : 'there'}.` : '',
  ].filter(Boolean).join(' ');
  const alsoText = under.map((p) => {
    if (!now.parts[p]) return `${cap(partWord(p, base || now))} under it closed.`;
    return `${cap(partWord(p, now))} under it is now ${shownAs(p)}.`;
  }).join(' ');
  const text = [`Keys held · ${cause.text}`, head.text, nameLine ? textOfLine(nameLine) : '', focusText(focus), alsoText, othersText].filter(Boolean).join('\n');
  return { cause, head, part, target, name: nameLine, focus, others, closed: closedParts, under, othersText, alsoText, text };
}

// The banner: its own element over the bottom of the reading area, drawn
// whole (it wraps, and nothing of it is cut or kept in a title), above
// every layer, and taking no room from the reading area, so nothing moves
// under the pointer.
const banner = document.createElement('section');
banner.id = 'held';
banner.className = 'hold-banner';
banner.hidden = true;
banner.tabIndex = -1;
banner.setAttribute('role', 'alert');
document.getElementById('frame').append(banner);
// drawBanner draws r, the banner's render, in its element.
function drawBanner(r) {
  const el = (tag, cls, ...kids) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids.filter((k) => k !== '' && k != null));
    return e;
  };
  const quote = (s) => (s ? el('q', 'held-quote', s) : '');
  const mark = el('span', 'held-mark');
  mark.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 3v10M10.5 3v10"/></svg>';
  mark.append('Keys held');
  const lines = [
    el('p', 'held-cause', mark, el('span', 'held-why', ` · ${r.cause.text}`)),
    el('p', 'held-head', r.head.text),
  ];
  if (r.name) {
    lines.push(el('p', 'held-name', el('span', 'held-here', el('b', '', r.name.bold)),
      r.name.of ? ` for ${r.name.of}` : '', r.name.from ? ` from ${r.name.from}` : '', r.name.since ? ` (${r.name.since})` : '', r.name.none ? ' (a message with no text)' : '', r.name.quote ? ' ' : '', quote(r.name.quote)));
  }
  if (r.focus) lines.push(el('p', 'held-focus', r.focus.pre, r.focus.bold ? ' ' : '', r.focus.bold ? el('b', '', r.focus.bold) : '', r.focus.quote ? ' ' : '', quote(r.focus.quote), r.focus.post ? ` ${r.focus.post}` : ''));
  if (r.alsoText) lines.push(el('p', 'held-also', r.alsoText));
  if (r.othersText) lines.push(el('p', 'held-others', r.othersText));
  banner.replaceChildren(...lines);
  Object.assign(banner.dataset, { cause: r.cause.kind, head: r.head.kind, part: r.part, target: r.target, others: r.others.join(','), under: r.under.join(','), text: r.text });
  banner.hidden = false;
  placeBanner();
}

// The page paints what it applied a frame or two after; an input stamped
// before that paint was aimed at what the page showed before.
let paintGen = 0; // the stamps asked for
let paintDue = false; // a paint after a change of the counter or the place has not come yet
let paintAt = 0; // when the last such paint was on screen (whenShown, an event's timeStamp clock)
// paintSpares is the parts his keys may act in before that paint (a
// commit of his own request that moved only what his act declared), or
// null; paintPicked, those of them whose target slk picked; paintBeyond,
// what such a commit changed that his act did not declare (parts), that
// missed its target (missed), and a saved draft it put under his keys
// (draft).
let paintSpares = null;
let paintPicked = new Set();
let paintBeyond = { parts: [], missed: [], draft: '', edit: false };
// paintOwn: every change the page owes a paint for is his own request's
// answer as his act declared it (paintGuardOf's spares).
let paintOwn = false;
let quietUntil = 0; // no input acts before this
let quietWhy = ''; // why: 'justOpened' (a first paint or a reload) or 'terminal' (a move in slk's terminal)
let terminalFrom = null; // where the keys were before slk's terminal last moved them (W3)
let quietDue = ''; // the quiet the coming paint starts
let firstPaintAt = Infinity; // when chosen was first set
let reloadedFrom = null; // what the tab kept, after a reload: { gen, place, approved }
// partWhy is, for each part slk changed without the reader, why
// (holdCause's kinds): a hold at his keys' arrival there says it.
const partWhy = new Map();
// paintCause is why the paint guard holds an input before the page
// painted slk's answer: what his own request's answer changed beyond his
// act, missed or put under his keys (a saved draft), or that it was his
// answer not shown yet, or slk on its own.
const paintCause = () => (paintBeyond.parts.length || paintBeyond.missed.length || paintBeyond.draft ? { kind: 'beyond', ...paintBeyond } : { kind: paintOwn ? 'unshown' : 'moved' });
// stampPaint records the first paint after an apply that changed the
// counter or the place; with quiet, no input acts for quietMs after it.
// guard (paintGuardOf) spares his keys in the parts his own request
// declared, or names what it moved beyond them. A paint still owed keeps
// what its guard held: the parts both spare stay spared.
function stampPaint(quiet = '', guard = {}) {
  const g = ++paintGen;
  const spares = guard.spares || null;
  paintSpares = spares && (!paintDue ? spares : paintSpares && new Set([...spares].filter((p) => paintSpares.has(p))));
  const join = (k, more = []) => [...new Set([...(paintDue ? paintBeyond[k] : []), ...more])];
  paintBeyond = { parts: join('parts', guard.beyond), missed: join('missed', guard.missed), draft: guard.draft || (paintDue ? paintBeyond.draft : ''), edit: guard.draft ? !!guard.edit : paintDue && paintBeyond.edit };
  paintPicked = new Set([...(paintDue ? paintPicked : []), ...(guard.picked || [])]);
  paintOwn = !!guard.spares && (!paintDue || paintOwn);
  paintDue = true;
  if (quiet) quietDue = quiet;
  whenShown((t) => {
    if (g !== paintGen) return;
    paintDue = false;
    paintAt = t;
    if (quietDue) {
      quietUntil = t + quietMs;
      quietWhy = quietDue;
      quietDue = '';
    }
  });
}

// unseenDrafts is, for each field whose text slk's answer set (a saved
// draft, text he did not type there), that text and when it was on screen
// (painted, from whenShown, an event's timeStamp clock; 0 until then). A send, a reply
// or an edit from such a field by an act that began before that paint
// holds (slk.post), whatever he typed after it: he had not seen the text
// he would send. markUnseenDrafts marks the fields an apply changed,
// fieldsWas their text before it.
const unseenDrafts = new WeakMap();
let draftsDue = 0; // marks not painted yet: a paint the page owes (slk.seenPaint)
function markUnseenDrafts(fieldsWas) {
  const marked = [];
  for (const f of document.querySelectorAll('textarea')) {
    if (!f.value || fieldsWas.get(f) === f.value) continue;
    const m = { text: f.value, painted: 0 };
    unseenDrafts.set(f, m);
    marked.push(m);
  }
  if (!marked.length) return;
  draftsDue++;
  whenShown((t) => {
    for (const m of marked) m.painted = t;
    draftsDue--;
  });
}
const unseenDraft = (f, a) => { const m = f && unseenDrafts.get(f); return m && (!m.painted || a.at < m.painted) ? m.text : ''; };

// admit says whether the act e starts (of kind) may act, and does what
// it does instead when it may not.
// pickedSpare is the part whose target slk picked, when admit spared his
// key there before the paint (the act's picked, slk.post).
let pickedSpare = '';
function admit(e, kind) {
  if (holding) {
    heldInput(e, kind);
    return false;
  }
  const c = choice.chosen();
  // Before the first paint the page shows nothing he could have chosen.
  if (!c) return false;
  if (c.waiting) {
    if (e.type === 'keydown' && e.key === 'Escape') giveUpWait(e);
    else if (kind !== 'hover' && !opening) {
      opening = true;
      slk.keyline();
    }
    return false;
  }
  pickedSpare = '';
  if (paintDue || e.timeStamp < paintAt) {
    const part = keyboardAt().focus.part;
    if (!(kind === 'key' && paintSpares?.has(part))) return notSeen(kind, paintCause());
    if (paintPicked.has(part)) pickedSpare = part;
  }
  if (e.timeStamp < quietUntil) return notSeen(kind, { kind: quietWhy });
  if (choice.admits()) return true;
  // Text that came with no key (dictation, an IME's commit) took the
  // cursor into its field itself: with nothing else moved since he chose,
  // the field is his choice (actEnds lands it).
  if (e.type === 'input' && choice.admitsText()) return true;
  startHold(causeNow(c));
  return false;
}
// notSeen holds for an input aimed at what the page showed before it
// painted what changed, or too soon after: a move of the pointer only
// does nothing.
function notSeen(kind, cause) {
  if (kind !== 'hover') startHold(cause);
  return false;
}
// formMoved is the counter of the last commit that moved it and drew the
// form: while the counter is still that, the app's form is what changed.
let formMoved = null;
// widthMovedTo: his window's width moved his keys to the part they are
// in at place, and slk changed nothing of it since he approved it: a hold
// there is for the page's size, not for what was under a layer.
function widthMovedTo(place) {
  return choice.widthMovedNow(place.focus.part) && (choice.approved()[place.focus.part] || '') === (place.parts[place.focus.part] || '');
}
// causeNow says why the keys are not where the reader chose (c): a
// reload, slk moving while the page opened, his keys arriving in a part
// slk changed without him (what changed it), the pane's size, his own
// scroll closing a layer, the message his keys were on gone, the app's
// form drawn again, or slk on its own.
function causeNow(c, from = document.activeElement) {
  const slkNow = choice.counter();
  const now = keyboardAt(from);
  if (reloadedFrom && actedAt < firstPaintAt && sameCounter(slkNow, reloadedFrom.painted)) return { kind: reloadedFrom.gen.process === slkNow?.process ? 'reload' : 'restart' };
  if (slkNow && c.gen && !sameCounter(slkNow, c.gen) && actedAt < firstPaintAt && performance.now() < firstPaintAt + quietMs) return { kind: 'opening' };
  if (slkNow && c.gen && slkNow.process !== c.gen.process) return { kind: 'slkRestarted' };
  const width = widthMovedTo(now);
  if (choice.closedOverNow() && !choice.groundOk(now)) return { kind: width ? 'resize' : 'under', under: true, layer: layerNoun(choice.closedLayerNow()) };
  if (samePlace(c.place, now) && sameCounter(slkNow, c.gen)) {
    const why = partWhy.get(now.focus.part);
    return why === 'missed' ? { kind: 'beyond', missed: [now.focus.part] } : { kind: why || 'moved', arrival: now.focus.part };
  }
  if (sameCounter(slkNow, c.gen)) {
    const was = c.place;
    const same = JSON.stringify(was.parts) === JSON.stringify(now.parts);
    if (same && JSON.stringify({ ...was.focus, shows: 0 }) === JSON.stringify({ ...now.focus, shows: 0 })) return width || !layerNoun(now.focus.part) ? { kind: 'resize' } : { kind: 'layer', layer: layerNoun(now.focus.part) };
    const gone = changedParts(was, now);
    if (gone.length && gone.every((p) => p.startsWith('layer ') && !now.parts[p]) && was.wheels !== wheels) return { kind: 'scrolled' };
    if (same && was.focus.at?.startsWith('msg ') && !document.getElementById(was.focus.at.split(' ')[1])) return { kind: 'gone' };
  }
  // A layer his keys were in that the width closed (a question about a
  // message the narrower page no longer shows) is named.
  if (width && sameCounter(slkNow, c.gen)) return { kind: 'resize', closed: now.parts[c.place.focus.part] ? '' : layerNoun(c.place.focus.part) };
  const changed = changedParts(c.place, now);
  if (changed.every((p) => p === 'layer form') && c.place.parts['layer form'] && now.parts['layer form'] && sameCounter(formMoved, slkNow)) return { kind: 'form' };
  // His own request moved more than his act declared (paintGuardOf).
  const beyond = changed.filter((p) => partWhy.get(p) === 'beyond');
  const missed = changed.filter((p) => partWhy.get(p) === 'missed');
  if (beyond.length || missed.length) return { kind: 'beyond', parts: beyond, missed };
  return { kind: 'moved' };
}

// heldInput ends the hold on a fresh Esc (no key repeat), or a press on
// the line's Go on, heldGrace ms or more after the banner was on screen
// (heldPainted), and only while the place, the counter and the banner's
// text are still so (W4); any other input does nothing. A press is one
// act with a next click at its place while that act is open, up to its
// backstop after the release (takes): a double click begun inside
// heldGrace is the one press that began too early, and its second click
// ends nothing; a press after the act closed is a new one. A banner
// whose text changed since it painted is drawn again, and his Esc, aimed
// at the old one, ends nothing.
function heldInput(e, kind) {
  const esc = e.type === 'keydown' && e.key === 'Escape' && !e.repeat;
  const goOn = kind === 'press' && !!e.target.closest?.('#keyline .held-go');
  if (!(esc || goOn)) return;
  markActed(e);
  if (drawHold()) return;
  if (choice.holdEnds(heldPair, e)) endHold();
}

// giveUpWait stops waiting for slk's answer, on the reader's Esc: an act
// of his, so the request is no longer his last act's, and the keys stay
// where his act left them (W5).
function giveUpWait(e) {
  markActed(e);
  givenUp.add(choice.chosen().waiting);
  if (givenUp.size > 64) givenUp.delete(givenUp.values().next().value);
  choice.stayPut();
  opening = false;
  // A move nobody asked for while he waited shows its hold now, not at
  // his next key.
  if (!choice.admits()) startHold(causeNow(choice.chosen()));
  slk.keyline();
}

// refusedHere takes slk's answer to the request the keys wait for that
// was no 202 (reason: its text, or that slk did not answer): the keys
// stay where his act left them (W5). In place nothing holds: its sender
// says the reason, as every sender does for an answer that is no 202,
// and his next key acts. Where slk's place moved meanwhile, the banner
// says the reason as its cause. (A refusal in the outcomes part goes the
// same way in watchTyping.)
function refusedHere(reason) {
  choice.stayPut();
  if (holding) return addCause({ kind: 'refused', reason });
  if (!choice.admits()) startHold({ kind: 'refused', reason });
}

// startHold holds the keys, saying why (cause): everything but the banner
// and the key line goes inert, and the cursor goes to the banner. from is
// where the cursor goes back to when the hold ends, the cursor's element
// by default. holds counts the holds.
let holds = 0;
function startHold(cause, from = null, also = []) {
  if (holding) return addCause(cause);
  holding = true;
  holds++;
  for (const drop of slk.chordDrops) drop();
  heldCauses = [cause];
  // With his keys in a layer, ending the hold approves the parts the
  // layer is over too (actsOnParts), as the banner shows them now: no
  // later act of his holds again for a change he already saw.
  const keysIn = keyboardAt(from || document.activeElement).focus.part;
  const inLayer = keysIn.startsWith('layer ') && slk.layers.find((l) => l.open() && layerPart(l) === keysIn);
  heldAlso = [...new Set([...also, ...(inLayer ? actsOnParts(inLayer) : [])])];
  heldLayer = inLayer ? layerPart(inLayer) : '';
  heldBase = holdBase(cause);
  heldPair = null;
  heldText = '';
  opening = false;
  const a = from || document.activeElement;
  heldFrom = a && a !== document.body && !a.closest('#hints') ? a : null; // the command line's field is in the key line, beside its hints
  const frame = document.getElementById('frame');
  for (const el of [...document.body.children, ...frame.children]) {
    if (el === frame || el.id === 'keyline' || el === banner || el.inert) continue;
    el.inert = true;
    inerted.push(el);
  }
  keepHold();
  drawHold();
  requestAnimationFrame(holdFrame);
}
// addCause adds a cause to the hold that stands.
function addCause(cause) {
  if (!heldCauses.some((c) => c.kind === cause.kind && c.reason === cause.reason)) heldCauses = [...heldCauses, cause];
  keepHold();
  drawHold();
}
// keepHold keeps the hold that stands for the tab: a reload opens held.
function keepHold() {
  try {
    if (holding) sessionStorage.setItem(keptHoldKey, JSON.stringify(heldCauses));
    else sessionStorage.removeItem(keptHoldKey);
  } catch {
    // A page with no storage opens as a new one after a reload.
  }
}
// holdBase is the place the banner compares with, for cause: after a
// reload, the place the tab kept; after his key in slk's terminal, where
// his keys were before it; after his keys arrived in a part he had not
// approved, his choice with that part as he approved it; else his
// choice. None before his first choice.
function holdBase(cause) {
  const c = choice.chosen();
  if ((cause.kind === 'reload' || cause.kind === 'restart') && !cause.arrival && reloadedFrom) return reloadedFrom.place;
  if (cause.kind === 'terminal' && !cause.arrival && terminalFrom) return terminalFrom;
  if (!c) return null;
  // A layer of his closed over a ground his keys are no longer in (what
  // was under it changed, or his window's width moved them): the ground
  // he put his keys in is what the banner compares with.
  const k = choice.approved().keysIn;
  const place = cause.under && k ? { ...c.place, parts: { ...c.place.parts, [k.part]: k.target }, focus: { part: k.part, ...JSON.parse(k.focus) }, sel: '', names: { ...c.place.names, [k.part]: named.get(k.target) } } : c.place;
  // His choice's place can hold a part he has not approved (W2 and W4
  // write the whole place): that part reads as what he approved for it.
  // A part that closed since he chose stays as he had it, so the banner
  // says it closed.
  const ok = choice.approved();
  const shows = partsNow();
  const parts = { ...place.parts };
  const names = { ...place.names };
  for (const p of Object.keys(parts)) {
    if ((cause.under && p === k?.part) || (ok[p] || '') === parts[p] || !shows[p]) continue;
    parts[p] = ok[p] || '';
    names[p] = named.get(parts[p]);
  }
  return { ...place, parts, names };
}
// holdTarget is where ending the hold puts the cursor: where it was when
// the hold began if that is still there and shown (or drawn again in its
// place: a field of the same id, as an app's form drawn again has), else
// nowhere.
// With a layer open, that is inside the top one (cursorToTop).
function holdTarget() {
  const el = heldFrom?.isConnected ? heldFrom : heldFrom?.id ? document.getElementById(heldFrom.id) : null;
  const back = el?.getClientRects().length ? el : document.body;
  const t = slk.top();
  return (t && !t.el?.()?.contains(back) && placeIn(t)) || back;
}
// drawHold draws the banner again when its text would change (or none is
// drawn yet): the place ending the hold would leave him in, at slk's
// counter now, with its names now. heldGrace counts from the new paint.
// It says whether it drew.
function drawHold() {
  if (!holding) return false;
  const from = holdTarget();
  const place = keyboardAt(from);
  const now = { ...place, names: namesOf(place, from) };
  const gen = choice.counter();
  const ok = choice.approved();
  const r = render(heldBase, now, heldCauses, ok, heldAlso);
  if (heldPair && r.text === heldText && sameCounter(heldPair.gen, gen) && samePlace(heldPair.place, place)) return false;
  heldPair = { place: now, gen, also: heldAlso };
  heldText = r.text;
  heldPainted = 0;
  drawBanner(r);
  if (document.activeElement !== banner) holdFocus(banner);
  slk.keyline();
  const text = r.text;
  whenShown((t) => {
    if (holding && heldText === text) heldPainted = t;
  });
  return true;
}
// placeBanner puts the banner over the bottom of the column his keys are
// in (the thread's or the conversation's), the whole width of it; for a
// layer or the list, over the first reading column that shows. Placement
// only: the banner's text says where the keys are.
function placeBanner() {
  const shows = (el) => !!el && el.getBoundingClientRect().width > 0;
  const chan = document.getElementById('col-chan');
  const thread = document.getElementById('col-main');
  const part = heldPair?.place.focus.part || '';
  const col = part === 'thread' && shows(thread) ? thread : shows(chan) ? chan : thread;
  const r = col.getBoundingClientRect();
  const keyline = document.getElementById('keyline').getBoundingClientRect();
  banner.style.setProperty('--held-left', `${Math.round(r.left + 8)}px`);
  banner.style.setProperty('--held-width', `${Math.round(r.width - 16)}px`);
  banner.style.setProperty('--held-bottom', `${Math.round(innerHeight - Math.min(r.bottom, keyline.top) + 8)}px`);
}
// holdFrame draws the banner again at each frame while the hold stands:
// a layer that closes by itself, words or rows that arrive later, a
// selection that moves, a resize.
function holdFrame() {
  if (!holding) return;
  drawHold();
  placeBanner();
  requestAnimationFrame(holdFrame);
}

// endHold ends the hold, once he ended it (W4): the page is live again,
// and the cursor goes back where it was when the hold began if that is
// still there.
function endHold() {
  holding = false;
  heldPair = null;
  heldCauses = [];
  heldAlso = [];
  heldLayer = '';
  heldBase = null;
  heldText = '';
  banner.hidden = true;
  banner.replaceChildren();
  for (const el of inerted) el.inert = false;
  inerted = [];
  keepHold();
  const back = holdTarget();
  heldFrom = null;
  if (back !== document.body) holdFocus(back);
  else banner.blur();
  // The Esc or Go on that leaves the cursor in the top layer is his last
  // act there (the gate stops it before lastIn's listener hears it, and
  // outside an act mintToken has no token to give): if slk then closes
  // the layer, it gives the cursor back (giveFocusBack). heldInput marked
  // it, so the token has acted once he acts again.
  const top = slk.top();
  if (top?.el?.()?.contains(back)) {
    const at = actedAt;
    lastIn.set(top, { at, top, acted: () => actedAt > at, asked: false });
  }
  // Ending the hold is all the Esc or Go on does: what he types next is
  // an act of its own, not more of the Esc's.
  closeAct();
  slk.keyline();
  // The banner he ended did not say the width closed his layer: it holds
  // again saying so, with his keys where it names.
  if (closedInHold) {
    const closed = closedInHold;
    closedInHold = '';
    startHold({ kind: 'resize', closed });
  }
}

// holdFocus moves the cursor for the hold, which is no act of the
// reader's: onto the banner, and back when it ends.
function holdFocus(el) {
  el.focus({ preventScroll: true });
}

// heldLine draws the key line while the hold stands: Esc Go on, only.
// The banner says the rest.
function heldLine() {
  if (hints.firstElementChild?.classList.contains('held-go') && hints.childElementCount === 1) return;
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'held-go';
  go.tabIndex = -1;
  go.append(slk.keyCap('Esc'), ' Go on');
  hints.replaceChildren(go);
}

// openingLine draws the key line while the page waits for slk to answer
// the reader's request and an act came meanwhile: a quiet word for what
// it waits for (waitWords, "Opening…" by default; page.css shows it only
// if the wait goes on), and Esc.
// waitWords is the word for a request that opens nothing. The page's own
// for now: slk could name it beside moves.
const waitWords = { 'form-submit': 'Sending…', send: 'Sending…', reply: 'Sending…' };
function openingLine() {
  const text = document.createElement('span');
  text.className = 'opening';
  text.setAttribute('role', 'status');
  text.textContent = waitWords[choice.chosen().waitingType] || 'Opening…';
  hints.replaceChildren(text, hintElement({ keys: ['Esc'], label: 'Stop waiting' }));
}

// holdIfMoved starts the hold once slk's data is applied and the gate
// would not let an input act, so the banner says so before his next key.
// It only starts a hold. An act of his the gate let act before it ran is
// judged at its own end (judgeEnd): its middle is no place to hold on.
// The rest of a press slk's data cut in two (restOf) is held on against
// where that press started.
function holdIfMoved() {
  // A Space in flight is judged at its keyup (gate): what slk changed
  // under it, with slk's place where it was, is said there, once.
  if (spaceDue && !spaceDue.refused && sameCounter(choice.counter(), spaceDue.gen)) return;
  const c = choice.chosen();
  const rest = act?.restOf && !act.closed && !act.judged ? act : null;
  if (holding || !c || c.waiting || (!rest && act && act.admitted && !act.closed && !act.judged)) return;
  // The rest of a press the data left alone acts; one it changed holds.
  if (rest?.admitted) return;
  const from = rest && pressedFrom(rest);
  if (rest?.heldFor && rest.heldFor !== '*' && choice.admits(from ? keyboardAt(from) : undefined)) return startHold({ kind: partWhy.get(rest.heldFor) || 'moved', arrival: rest.heldFor });
  if (choice.admits(from ? keyboardAt(from) : undefined)) return;
  if (rest) rest.admitted = false;
  // Before the page painted his own request's answer that moved more
  // than his act declared, the banner says what his next key's hold
  // would: what it moved, or the saved draft it put under his keys.
  const guard = paintDue && !rest ? paintCause() : null;
  startHold(guard?.kind === 'beyond' ? guard : causeNow(c, from || undefined), from);
}
// pressedFrom is the element his press a started from, while it still
// shows: his box, or the body when his keys were on a selected message
// (where they were, not the box his own mousedown then put the cursor
// in); null when it is gone.
const pressedFrom = (a) => (a.cursorFrom === document.body || (a.cursorFrom?.isConnected && a.cursorFrom.getClientRects().length) ? a.cursorFrom : null);
// restOf opens the rest of his press mid, which slk's data came into
// while its button was down, as an act of its own: the same press, with
// all its pointerdown noted (what it is on and aims at, the layer its click
// closes, its pointer), taking its events to its release and ending as it
// would have. What his pointerdown did is his; the data is judged as
// after an act of his: it holds the press only when it moved slk's place
// (counterMoved) or changed a part the press is in (the part his keys are
// in, the part he pressed): heldFor, said with its cause (holdIfMoved).
// Data that changed neither (another person's message in another part)
// leaves the press as with no data. Its end is judged from where the keys
// were when the data came (from), so what the data changed is no act of
// his.
function restOf(mid, { was, changed, counterMoved }) {
  const c = choice.chosen();
  const parts = [was.focus.part, keyboardAt().focus.part, mid.pressedOn ? pressedPart(mid.pressedOn) : ''];
  const heldFor = counterMoved ? '*' : changed.find((p) => parts.includes(p)) || '';
  act = lastAct = {
    ...mid, closed: false, judged: false, sent: [], backstop: 0, moving: '', movingType: '', movingSince: null,
    admitted: !holding && !!c && !c.waiting && !heldFor,
    waited: !holding && !!c?.waiting,
    heldFor, restOf: mid, from: keyboardAt(),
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
// What it changed of the counter or the place is stamped with its paint.
let settling = '';
// sentRequests is, for each request the page sent (the last 256), whether
// it was sent as a mover.
const sentRequests = new Map();
// newestFor is, for each part, his newest request whose row declares it:
// only its answer may spare his keys (paintGuardOf).
const newestFor = new Map();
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
// after have none of. slk's place counter is not asked: a commit that
// moves it holds at once (holdIfMoved), or at the answer his keys wait
// for. Counted in watchTyping alone; owesHold and choice's mayTake read
// it, and chosen notes it when written.
let keysMovedBySlk = 0;
// givenUp is the requests he stopped waiting for (the last 64): one that
// moves slk later holds with its own line.
const givenUp = new Set();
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
  const wasCounter = choice.counter();
  const wasHolding = holding;
  const c = choice.chosen();
  const by = commit.snapshot ? '' : commit.by || '';
  const textWas = fieldText();
  const fieldsWas = new Map([...document.querySelectorAll('textarea')].map((f) => [f, f.value]));
  lastSeen = seen;
  slkApplies(() => {
    apply();
    letGo();
  }, () => !!by && (by === 'terminal' || by === c?.waiting || !!c?.sent.includes(by)));
  markUnseenDrafts(fieldsWas);
  // A layer the apply closed gives the cursor back now, inside the apply,
  // not in the observer's later microtask: it is part of slk's answer.
  giveFocusBack();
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
  if (!commit.snapshot && 'form' in (commit.parts || {}) && !sameCounter(wasCounter, seen.after)) formMoved = seen.after;
  let terminalMoved = false;
  const waited = c?.waiting || '';
  if (by && choice.terminalCommit(seen)) {
    terminalMoved = true;
    terminalFrom = was;
  }
  else if (refusing) choice.stayPut();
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
  const changed = changedParts(was, after);
  const counterMoved = !sameCounter(wasCounter, seen.after);
  const guard = terminalMoved ? {} : paintGuardOf(by, c, was, changed, textWas);
  if (counterMoved || !samePlace(was, after) || terminalMoved) stampPaint(terminalMoved ? 'terminal' : '', guard);
  // What changed a part without the reader is said when his keys arrive
  // there: what his own request moved beyond his act's declaration, as
  // that.
  const why = terminalMoved ? 'terminal' : givenUp.has(by) ? 'late' : changed.length && changed.every((p) => p === 'layer form') && was.parts['layer form'] && after.parts['layer form'] ? 'form' : 'moved';
  // The paint guard's verdict on a part is said even where the gate took
  // the commit as his (his place, slk's counter where it was).
  for (const p of changed) {
    const own = guard.beyond?.includes(p) ? 'beyond' : guard.missed?.includes(p) ? 'missed' : '';
    if (own || (choice.approved()[p] || '') !== (after.parts[p] || '')) partWhy.set(p, own || why);
  }
  // His request refused or failed: in place nothing holds, and its sender
  // says slk's reason (one slk let go of unsaid is said here); where the
  // keys can no longer act, the banner says the reason as its cause.
  const now = choice.chosen();
  if (r && now && !holding && !choice.admits()) {
    startHold(r.reason === movedReason ? { kind: 'stale' } : { kind: 'refused', reason: r.reason || 'slk did not do it.' });
  } else if (r?.unsaid && !holding) slk.toast(r.reason, 'failed');
  if (!holding && givenUp.has(by) && now && !choice.admits()) startHold({ kind: 'late' });
  if (wasHolding && holding && (counterMoved || changed.length)) addCause({ kind: why });
  if (mid) restOf(mid, { was, changed, counterMoved });
  if (holding) drawHold();
  else setTimeout(holdIfMoved);
};
// paintGuardOf is the one place that decides what the paint guard holds
// after a commit by by, which changed the parts changed of was (c is his
// choice before it, textWas the text of the field his keys were in). A
// commit of a request of his last act spares his keys in its landing
// (spares) when every part it changed is declared, meets its rule
// (declared) and was declared by no newer request of his (newestFor), and
// the field his keys are in holds only text he typed there (empty after
// his own send is his); picked names the parts whose target slk picked,
// where a spared key may not write (slk.post). Else the guard stays:
// beyond names the parts it changed undeclared, missed those that missed
// their target, and draft the text the field holds that he did not type
// there (a saved draft), which no row declares away. A commit by no
// request, or by one not of his last act, guards every key ({}).
function paintGuardOf(by, c, was, changed, textWas = null) {
  const sent = by && (by === c?.waiting || !!c?.sent.includes(by)) ? sentRequests.get(by) : null;
  // A commit by no request keeps the guard. Assumed, not tested: the gate
  // holds the same key first with the same cause, since such a commit
  // stamps only when it moved slk's counter or place, which fails
  // admits' counter and place checks (a mutant that spares it passes
  // tools/pagetest/hold-paint-own.mjs).
  if (!sent?.by) return {};
  const { landing, rules } = declared(sent, was);
  const now = partsNow();
  const beyond = changed.filter((p) => !rules[p]);
  const missed = changed.filter((p) => rules[p] && (!meets(rules[p], now[p] || '', was.parts[p] || '', p, sent.named) || (newestFor.has(p) && newestFor.get(p) !== by)));
  const text = fieldText();
  const draft = text && text !== textWas ? text : '';
  return beyond.length || missed.length || draft ? { beyond, missed, draft, edit: !!draft && editsAMessage() } : { spares: landing, picked: changed.filter((p) => rules[p] === 'slk picks') };
}
// editsAMessage says whether the field his keys are in is a box editing a
// message (its text is the message's, not a draft).
const editsAMessage = (el = document.activeElement) => !!keyboardAt(el).focus.target?.startsWith('edit ');
// fieldText is the text of the field his keys are in, or null.
const fieldText = (el = document.activeElement) => (el?.matches?.('input, textarea') ? el.value : null);
// declared is what the act a request was sent by declared, with was the
// place just before the request's commit: landing, the parts his keys
// land in (the ground parts the act's declaration, slk.lands, and the
// type's landing name, 'here' naming the column the act was in; the
// layers the act opened; for 'returns', the ground part he put his keys
// in under the layer); rules, each part the commit may change and its
// rule: the type's groundMoves row; each layer the act opened, while it is
// about the message it was opened for; the layer the act was in, closed;
// for 'returns', the ground part his keys go back to, its target the
// same.
function declared(sent, was) {
  const a = sent.by;
  const type = landings[sent.type] || '';
  const names = [...(a.lands || '').split('|'), ...type.split('|')].map((d) => (d === 'here' ? sent.from : d));
  const landing = new Set(names.filter((d) => groundParts.includes(d)));
  const rules = { ...rowOf(sent.named) };
  if (a.lands === 'opens a layer') {
    for (const p of Object.keys(was.parts)) {
      if (!p.startsWith('layer ') || a.from?.parts[p]) continue;
      landing.add(p);
      rules[p] = 'about';
    }
  }
  // A layer slk's answer opened about the message his request named (x's
  // question; c, L, O or Alt+O listing several) is what he asked for. It
  // is not where his keys land: a key typed before its paint never
  // answers what he has not seen.
  if (sent.named.message) {
    for (const [p, t] of Object.entries(partsNow())) if (p.startsWith('layer ') && !was.parts[p] && !rules[p] && aboutNamed(t, sent.named)) rules[p] = 'about the message';
  }
  const inLayer = a.from?.focus.part.startsWith('layer ') ? a.from.focus.part : '';
  if (inLayer && !rules[inLayer]) rules[inLayer] = 'closed';
  if ([a.lands, type].includes('returns') && inLayer && choice.approved().keysIn) {
    const k = choice.approved().keysIn.part;
    landing.add(k);
    rules[k] = 'same';
  }
  return { landing, rules };
}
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
slk.holding = () => holding;
// slk.holdMoved holds the keys as for a change slk made on its own: for a
// script whose keys' place went away under them (session.js's panel).
slk.holdMoved = () => startHold({ kind: 'moved' });
// For tools/pagetest: a promise of the paint the page owes for what slk
// last changed, or null when none is owed (a reader sees it before he
// presses). It settles once the clock has reached its own whenShown
// time, which is no earlier than the stamps it waits for. A stamp can
// come before the clock reaches it (its entry came within shownSlack of
// the presentation): until the clock reaches paintAt the paint is still
// owed.
const reachedBy = (t, r) => {
  const reached = () => (performance.now() >= t ? r(null) : setTimeout(reached, t - performance.now()));
  reached();
};
slk.seenPaint = () =>
  paintDue || draftsDue
    ? new Promise((r) => whenShown((t) => reachedBy(t, r)))
    : performance.now() < paintAt
      ? new Promise((r) => reachedBy(paintAt, r))
      : null;
// placeChosen is slk's place counter the reader's choice names, for a
// request that is not a post (an upload's query).
slk.placeChosen = () => choice.chosen()?.gen || null;
slk.holds = () => holds;
slk.heldPainted = () => heldPainted;
// For tools/pagetest: until when admit holds an input for what the page
// showed, on the events' clock: the later of paintAt (slk's last change
// on screen) and quietUntil (the quiet after the first paint, a reload's
// included, or after slk's terminal moved it). A paint still owed
// (paintDue) is slk.seenPaint's.
slk.shownUntil = () => Math.max(paintAt, quietUntil);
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
let pressedControl = null;
addEventListener('mousedown', () => { pressedControl = null; }, true);
addEventListener('mousedown', (e) => {
  if (e.defaultPrevented || inField(e.target)) return;
  if (e.target.closest?.('#keyline')) return e.preventDefault();
  if (e.button !== 0) return;
  pressedControl = e.target.closest?.('button, summary, [role="button"]') || null;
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
// in and a banner names, and slk's keyboard column is never another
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
// holdUnapprovedPress holds his press or his drop, before any listener of
// the page runs, when the part it acts in (pressedPart) shows what he has not
// approved, whatever it is on: a message, its author, a button of its
// bar, a link, the title, a box, or an item of a layer opened on that
// part. Nothing is posted or opened. In the ground his keys go to that
// part's column and the banner names it and why it changed; in a layer
// they stay there, and the banner says what was under it changed while
// it was open. Ending the hold approves the part, so his next press
// there acts.
function holdUnapprovedPress(e, a) {
  const inLayer = [...openLayers()].reverse().find((x) => x.el?.()?.contains(e.target));
  if (inLayer) return holdUnapprovedLayerAct(a, inLayer);
  // A press outside the top layer that only closes it (outsidePress)
  // acts on no part: it needs no approval and never holds, whatever
  // changed under the layer. One that closes it and acts is judged by the
  // part its click lands in, below, as with no layer open.
  const top = slk.top();
  const outside = !!top && a.outsideOf === top;
  if (outside && outsidePress[top.name] !== 'closes it and acts') return;
  const parts = partsNow();
  const partApproved = (q) => (choice.approved()[q] || '') === (parts[q] || '');
  let p = pressedPart(e.target);
  if (p === '*') p = Object.keys(parts).filter(groundPart).find((q) => !partApproved(q)) || '';
  // A layer whose acts work on no ground part (layerActs) is judged only
  // against itself while it is open: a hold he ended in it approved
  // nothing under it. His press that closes it and takes his keys nowhere
  // leaves them in the ground they go back to (groundBack): a press on
  // the channel list's empty ground, or outside every column (the pinned
  // sidebar, where the title field lives, the page's margin). That
  // ground is the part judged here, before the layer goes. Judged at the
  // press's end (judgeEnd), the hold came with the layer closed and named
  // what was under it. A press on a row or a header of the list acts in
  // the list and is judged by the list alone: a row's click replaces the
  // conversation.
  if (outside && !actsOnParts(top).length && (!p || (p === 'list' && a.emptyGround && partApproved(p)))) p = groundBack().focus.part;
  if (!p || partApproved(p)) return;
  // With a layer open his keys stay in it: the press the hold stops
  // leaves nothing behind (the gate prevents its mousedown's focus step),
  // so the banner's "Your keys are now in" the layer is where the cursor
  // is when the hold ends; the banner names the part he pressed as it is
  // now, and ending the hold approves it, as for an act in the layer.
  // Else slk's keyboard goes to the column he pressed in, while his act
  // may still move it (slk.may).
  if (!top && p !== 'list') keysToColumn(columnOfPart(p));
  a.admitted = false;
  // Outside the layer the hold names the part he pressed and what changed
  // in it, and the layer stays; ending the hold approves that part, so the
  // next press closes the layer and acts.
  if (outside) return startHold({ kind: partWhy.get(p) || 'moved' }, null, [p]);
  if (top) return startHold({ kind: 'under', layer: layerNoun(layerPart(top)) }, null, [p]);
  startHold({ kind: partWhy.get(p) || 'moved', arrival: p }, document.body);
}
// layerActs is, for each kind of layer, the ground parts its acts work
// on: the parts slk's handler for what it posts reads (slk's channel,
// thread or selection) or that its request names. 'its origin' is the
// part it was opened on (originOf); 'the channel' is the channel column's
// part; 'no ground part' is a layer whose request names only its own
// thing, so it is judged only against the layer's own identity, as every
// key and press in a layer is (choice.admits); 'every ground part' is the
// default, for a kind with no row too (static.mjs lists those). Each row
// names what the layer posts and the handler (internal/ui) that reads it.
const layerActs = {
  // A message's: what it posts names that message (onAMessage), which
  // the handler finds where the page drew it (threadOrChannelTargets).
  more: 'its origin', // message-more, copy, open-link-in, remove-preview: pageMessageMore and the rest
  react: 'its origin', // react: pageReact
  forward: 'its origin', 'forward-ask': 'its origin', // forward: pageForward
  delete: 'its origin', // delete: pageDelete
  'load-images': 'its origin', // load-images: pageLoadImages
  'remove-preview': 'its origin', // remove-preview: pageRemovePreview
  hide: 'its origin', // hide-author: pageHideAuthor
  join: 'its origin', // open-mentioned-channel: pageOpenMentionedChannel
  confirm: 'its origin', // press: pagePress
  shortcuts: 'its origin', // shortcut-run: pageShortcutRun
  'marks-wait': 'its origin', // set-mark (the message, pageSetMark), set-channel-mark, and jump-to-mark naming the selection it leaves (from: pageMarkJump)
  'marks-list': 'its origin', // jump-to-mark naming the selection it leaves (from: pageMarkJump); delete-mark by letter
  // A column's: the commands menu's command acts on the thread or the
  // conversation its column shows (pageRunCommand's targets), star on the
  // conversation (pageStar); the list filter's Enter opens the list's row.
  commands: 'its origin',
  'list-filter': 'its origin',
  // The Claude Code panel's option menu: set-session-option names the
  // thread the panel shows, which the handler checks is pinned
  // (pageSetSessionOption); its origin is the thread's column.
  'session-option': 'its origin',
  // The command line's routes run the header item of the column under it
  // (:agent, :retitle, :huddle), open views over the channel (:drafts,
  // :activity) or post command-line (pageCommandLine).
  'command-line': 'every ground part',
  // A view's question: drafts-delete is refused unless slk shows the
  // Drafts view with that row (pageDraftsDelete, refuseView); apphome-press
  // unless slk shows that app's Home (pageAppHomePress, a.view). The
  // Drafts question's yes also clears the reply box when the draft is the
  // open thread's (drafts_list.go): the text cleared is the draft the
  // question named, whatever the thread column shows.
  'view-question': 'the channel',
  'apphome-confirm': 'the channel',
  // Its own: the request names only what was picked in the layer, and the
  // handler reads no channel, thread or selection of slk's.
  form: 'no ground part', // form-submit, form-close, form-open-in-slack: the view id and fields (pageOpenForm checks the team and view only)
  jump: 'no ground part', // jump: the conversation picked (pageJump); slk being busy is refused (pageTerminalBusy)
  'new-message': 'no ground part', // open-direct-message: the people picked (pageOpenDirectMessage)
  profile: 'no ground part', // open-direct-message, copy-profile: the card's person
  workspaces: 'no ground part', // switch-workspace: the workspace picked (pageSwitchWorkspace)
  presence: 'no ground part', // presence, set-status: his own (pagePresence, pageSetStatus)
  'all-keys': 'no ground part', // posts nothing: it scrolls and closes
  viewer: 'no ground part', // posts nothing: d downloads the file it shows from the page's own server
  'pinned-rename': 'no ground part', // rename-thread: the row's thread and what is typed (pageRenameThread)
};
// actsOnParts is the ground parts an act in layer l works on (layerActs):
// none, the channel, its origin, or every ground part when it works on
// them all, has no row, or its origin is one the page could not place.
function actsOnParts(l) {
  const over = layerActs[l.name] || 'every ground part';
  if (over === 'no ground part') return [];
  if (over === 'the channel') return ['channel'];
  const o = over === 'its origin' ? originOf(l) : '*';
  return groundPart(o) ? [o] : Object.keys(partsNow()).filter(groundPart);
}
// outsidePress is, for each kind of layer and question, what his press
// outside the top layer does (the key line, its keys and the banner are
// not outside: a hint is its key). One of three, and never that the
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
  delete: 'closes it and acts', 'load-images': 'closes it and acts', 'remove-preview': 'closes it and acts',
  hide: 'closes it and acts', join: 'closes it and acts', confirm: 'closes it and acts', 'forward-ask': 'closes it and acts',
  'view-question': 'closes it and acts', 'apphome-confirm': 'closes it and acts',
  'command-line': 'closes it and acts', 'list-filter': 'closes it and acts',
  'pinned-rename': 'closes it and acts',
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
// every act of his and when a hold ends (holdTarget).
function cursorToTop() {
  const t = slk.top();
  // A layer his press closes at its click (closesAtClick) is going.
  if (holding || !t || t.el?.()?.contains(document.activeElement) || act?.closesAtClick === t) return;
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
// holdUnapprovedLayerAct holds an act of his in layer l, at its start,
// when a ground part l acts on changed since he approved it: nothing is
// posted, his keys stay in the layer with what he typed, the banner names
// each such part as it is now, and ending the hold approves them, so his
// next act there acts.
function holdUnapprovedLayerAct(a, l) {
  const parts = partsNow();
  const unapproved = actsOnParts(l).filter((p) => (choice.approved()[p] || '') !== (parts[p] || ''));
  if (!unapproved.length) return;
  a.admitted = false;
  startHold({ kind: 'under', layer: layerNoun(layerPart(l)) }, null, unapproved);
}
// holdUnapprovedLayerKey is that check for his key in the layer his keys
// are in.
function holdUnapprovedLayerKey(a) {
  const part = a.from?.focus.part || '';
  const l = part.startsWith('layer ') && slk.layers.find((x) => x.open() && layerPart(x) === part);
  if (l) holdUnapprovedLayerAct(a, l);
}
// movesInLayer: a key that only moves in the layer or edits its field,
// and Esc, which closes it, act on no ground: they are not held there.
const layerMoveKeys = new Set(['Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const movesInLayer = (e) => layerMoveKeys.has(e.key) || (inField(document.activeElement) && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete'));
// pressedPart is the ground part a press on el acts in: for one in an
// open layer, the part that layer was opened on (originOf); else the
// list, the thread, or the channel (the cover, when one is drawn over
// it); '' for what is in no part (the key line, the banner, the margin).
function pressedPart(el, depth = 0) {
  const l = depth < 4 && [...openLayers()].reverse().find((x) => x.el?.()?.contains(el));
  if (l) return originOf(l, depth);
  const c = columnOf(el);
  return c === 'channel' && partsNow().cover ? 'cover' : c;
}
// originOf is the ground part layer l was opened on, recorded once as a
// part's name when it opened (originAt), so no redraw of what opened it
// can change or empty it. Never empty: one the page cannot tell is '*',
// every ground part, and a press in that layer acts only when he
// approved them all.
function originOf(l, depth = 0) {
  return originAt.get(l) || originAtOpen(l, null, depth);
}
// originAtOpen is layer l's origin as it opens: the part it declares
// (origin), else its message's, else that of what had the cursor when it
// opened, else that of what opened it (opener, openerNow); else '*'.
function originAtOpen(l, opener, depth = 0) {
  const declared = l.origin?.();
  if (groundPart(declared)) return declared;
  const t = l.target?.();
  for (const el of [t && slk.find(t)?.el, focusFrom.get(l), opener]) {
    const p = el?.isConnected ? pressedPart(el, depth + 1) : '';
    if (p && p !== '*') return p;
  }
  return '*';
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
// dispatchedOn is what the last event a script dispatched is on, until
// the task it came in is over (a message channel's next task: what its
// listeners opened, the page's observers see first).
let dispatchedOn = null;
const dispatchOver = new MessageChannel();
dispatchOver.port1.onmessage = () => { dispatchedOn = null; };
for (const [proto, name] of [[EventTarget.prototype, 'dispatchEvent'], [HTMLElement.prototype, 'click']]) {
  const own = proto[name];
  proto[name] = function (...args) {
    dispatchedInAct.push(slk.inAct());
    dispatchedOn = this;
    dispatchOver.port2.postMessage(0);
    try {
      return own.apply(this, args);
    } finally {
      dispatchedInAct.pop();
    }
  };
}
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
// the cursor coming back into the layer from nowhere or from the hold's
// banner (a hold that stood while it was open) keeps that. With nowhere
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
// originAt is each open layer's origin part, taken once as it opens
// (originAtOpen). Its opener (openerNow) is the first of the element a
// script's click or event was on, his press's target, and where his keys
// are (the cursor, else the list or slk's keyboard column) that is in a
// ground part (the key line's All keys is in none, and the layer is then
// his keys').
const originAt = new Map();
const openerNow = (l) => [dispatchedOn, act && !act.closed && act.admitted && act.pressedOn, document.activeElement !== document.body && document.activeElement, slk.list?.active() ? document.getElementById('list') : slk.col].find((x) => x?.nodeType === 1 && !l.el?.()?.contains(x) && columnOf(x)) || null;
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
    if (el?.contains(e.target) && !el.contains(e.relatedTarget) && l.open() && e.relatedTarget && e.relatedTarget !== banner) focusFrom.set(l, e.relatedTarget);
  }
}, true);
let focusQueued = false;
function giveFocusBack() {
  focusQueued = false;
  for (const l of slk.layers) {
    const open = l.open();
    if (open && !focusFrom.has(l)) {
      // Under a hold the cursor is on its banner; where it was is heldFrom.
      const a = document.activeElement === banner ? heldFrom : document.activeElement;
      focusFrom.set(l, a && a !== document.body && !l.el?.()?.contains(a) ? a : null);
      originAt.set(l, originAtOpen(l, openerNow(l)));
    } else if (!open && focusFrom.has(l)) {
      // A layer his press outside closed is no give-back: the cursor is
      // where that press put it (nowhere, on a message's text).
      const back = act?.kind === 'press' && act.outsideOf === l ? null : focusFrom.get(l);
      const since = lastIn.get(l);
      focusFrom.delete(l);
      originAt.delete(l);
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
  queueMicrotask(giveFocusBack);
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
// (choice.firstPaint), and no input acts for quietMs after it.
let version = 0; // the last commit applied
let versionProcess = ''; // the slk that made it (its process), '' before the first
let told = 0; // the last commit the event stream named
let toldProcess = ''; // the slk whose stream named it
let pulling = false;
async function pull() {
  if (pulling) return;
  pulling = true;
  try {
    while (told !== version || toldProcess !== versionProcess) {
      const want = told;
      const t0 = performance.now();
      const res = await fetch(`commits?since=${version}&process=${versionProcess}`, { cache: 'no-store' }).catch(() => null);
      if (!res?.ok) break;
      const { snapshot, commits } = await res.json();
      for (const c of commits) {
        // Another slk's snapshot holds only the parts that slk has set. A
        // part the page has seen that it lacks (a finder's list, which slk
        // feeds when asked) is the old slk's: it is applied empty after
        // the snapshot's own, as slk empties a part it let go, so what
        // shows it asks the new slk again.
        const lacks = snapshot && versionProcess && versionProcess !== (c.place?.process || '')
          ? [...slk.parts].filter(([name, part]) => part.seen !== undefined && !(name in (c.parts || {}))).map(([name]) => [name, ''])
          : [];
        slk.watchTyping(() => {
          // Where the cursor is before any part changes, for the marks to
          // put it back (slk.keep, slk.marksOn).
          keptCursor ??= slk.keep();
          notePlaces();
          for (const [name, html] of [...Object.entries(c.parts || {}), ...lacks]) {
            const part = slk.parts.get(name);
            if (!part) continue;
            part.seen = c.version;
            const t = document.createElement('template');
            t.innerHTML = html;
            part.apply(t.content);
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
  whenShown((t) => {
    const first = choice.firstPaint(lastSeen);
    if (!first) return;
    firstPaintAt = t;
    quietUntil = t + quietMs;
    quietWhy = 'justOpened';
    // A reload is why the keys hold only while slk's counter is still the
    // one painted first.
    reloadedFrom = first.kept && { ...first.kept, painted: lastSeen.after };
    if (reloadedFrom) {
      // After a reload, a part that is not what he approved changed while
      // the page was away.
      const kind = reloadedFrom.gen.process === lastSeen.after?.process ? 'reload' : 'restart';
      const place = keyboardAt();
      for (const p of Object.keys(place.parts)) if ((choice.approved()[p] || '') !== place.parts[p]) partWhy.set(p, kind);
      let keptHold = null;
      try {
        keptHold = JSON.parse(sessionStorage.getItem(keptHoldKey));
      } catch {
        keptHold = null;
      }
      if (keptHold || kind === 'restart') return startHold({ kind });
    }
    holdIfMoved();
  });
}

// The column's header: what the thread is. Its data-title is the
// page's title.
const head = document.getElementById('head');
slk.part('head', (html) => {
  const next = html.firstElementChild;
  if (!head.firstElementChild?.isEqualNode(next)) head.replaceChildren(html);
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
// (drawn).
slk.keyed = function keyed(box, next, key = (el) => el.id, deep = () => false, merged = false) {
  const keyOf = (el, n) => key(el) || `${el.tagName} ${n.set(el.tagName, (n.get(el.tagName) || 0) + 1).get(el.tagName)}`;
  const n0 = new Map();
  const n1 = new Map();
  const kept = new Map([...box.children].map((el) => [keyOf(el, n0), el]));
  const want = next.map((el) => {
    const old = kept.get(keyOf(el, n1));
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
  outcomes = [...(html.firstElementChild?.children || [])].map((el) => ({ id: el.dataset.id, state: el.dataset.state, reason: el.textContent, copied: el.dataset.copied || '', blocks: el.dataset.blocks === '1' }));
  slk.settleAll();
  const c = choice.chosen();
  const r = c?.waiting && outcomes.find((o) => o.id === c.waiting);
  if (r) settles(r);
  // slk let go of the request the keys wait for (it keeps only its last
  // outcomes) before the page heard how it ended: W5 takes it as failed,
  // and no sender says so (watchTyping).
  else if (c?.waiting && was.has(c.waiting)) refusing = { id: c.waiting, state: 'failed', reason: 'slk did not say how your request ended.', unsaid: true };
  // slk refused a request of his for naming a counter it moved from: it
  // did nothing, and the keys hold.
  if (!holding && outcomes.some((o) => o.state === 'refused' && o.reason === movedReason && was.get(o.id) !== 'refused' && sentRequests.has(o.id))) startHold({ kind: 'stale' });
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
    settle(o.state, o.reason, o.copied, false, o.blocks);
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
const neverNamed = new Set(['draft', 'complete-list', 'inbox-fetch', 'preview-thread', 'hidden-list', 'presence-open', 'draft-preview']);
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
    || (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && document.activeElement.matches('textarea'))));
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
// press again. slk.rowRan(label, at) is the list saying it ran the row
// label on the event of time at; slk.enterWaits() is how many ms an
// Enter is still refused for (the checks' reader waits them out).
let rowRan = { label: '', at: -Infinity };
slk.rowRan = (label, at) => {
  rowRan = { label, at };
};
slk.enterWaits = () => Math.max(0, clickStill - (performance.now() - rowRan.at));
addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.timeStamp - rowRan.at >= clickStill) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  slk.toast(`“${rowRan.label}” just ran. Look, then press Enter again.`, 'refused');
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
// slk.chordDrops drops every chord that waits, page.js's and each view's
// own: a hold drops them as it begins (startHold), so the key that ends
// it, and the next, start afresh in the place the hold showed.
slk.chordDrops = [() => (chord = '')];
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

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

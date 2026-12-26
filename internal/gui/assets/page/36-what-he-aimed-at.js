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


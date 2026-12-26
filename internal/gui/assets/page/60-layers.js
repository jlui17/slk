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


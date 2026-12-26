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
// element with no control in it, a class none names, as the glide's own),
// and one that is back as it was (a commit from slk takes each mark off
// and puts it on again): only a class or an attribute a selector names, or
// a control or a block that came or went, changes them.
// A whole block that came or went (a message, a line of the transcript) is
// put in or taken out; anything else makes them anew. What went is known by
// the lists and not by the selectors: it can have been a control by where
// it stood.
let found = null; // { blocks, outside, all }, all being both, or null once a change can have made them wrong
const foundSel = `${controlSel}, ${blockSel}`;
const holdsFound = (n) => n instanceof Element && (n.matches(foundSel) || !!n.querySelector(foundSel));
const wasFound = (n) => n instanceof Element && (found.all.has(n) || [...n.querySelectorAll('*')].some((x) => found.all.has(x)));
// namedIn is what of a class attribute the selectors can see: the classes
// they name (none asks for a class in another way, guard-keeps-found.mjs).
const foundClasses = new Set([...foundSel.matchAll(/\.([\w-]+)/g)].map((m) => m[1]));
const namedIn = (value) => [...new Set((value ?? '').split(/[ \t\n\f\r]+/))].filter((c) => foundClasses.has(c)).sort().join(' ');
const foundLost = (list) => {
  if (!found) return;
  const taken = new Map(); // an element -> its attributes in list so far: the first change of each says what it was before them all
  // isConnected: what went is still heard of until its task ends, and so is a block put into it.
  const cameWhole = (n) => n instanceof Element && n.isConnected && n.matches(blockSel) && found.blocks.add(n) && found.all.add(n);
  const wentWhole = (n) => found.blocks.delete(n) && found.all.delete(n);
  const changes = (m) => {
    if (m.type === 'childList') return [...m.addedNodes].some((n) => !cameWhole(n) && holdsFound(n));
    if (!taken.has(m.target)) taken.set(m.target, new Set());
    const names = taken.get(m.target);
    if (names.has(m.attributeName)) return false;
    names.add(m.attributeName);
    const [was, is] = [m.oldValue, m.target.getAttribute(m.attributeName)];
    return m.attributeName === 'class' ? namedIn(was) !== namedIn(is) : was !== is;
  };
  const inBlock = (m) => found.blocks.has(m.target.closest(blockSel));
  if (list.some((m) => [...m.removedNodes].some((n) => !wentWhole(n) && wasFound(n)) || (!inBlock(m) && changes(m)))) found = null;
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

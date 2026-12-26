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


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


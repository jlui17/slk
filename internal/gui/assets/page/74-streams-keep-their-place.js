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


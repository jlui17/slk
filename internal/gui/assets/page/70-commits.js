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


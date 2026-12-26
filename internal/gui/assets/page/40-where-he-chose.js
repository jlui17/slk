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

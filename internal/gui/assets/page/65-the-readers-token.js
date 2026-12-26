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
for (const [proto, name] of [[EventTarget.prototype, 'dispatchEvent'], [HTMLElement.prototype, 'click']]) {
  const own = proto[name];
  proto[name] = function (...args) {
    dispatchedInAct.push(slk.inAct());
    try {
      return own.apply(this, args);
    } finally {
      dispatchedInAct.pop();
    }
  };
}
// slk.process names the slk process whose commit the page last applied
// (its place counter's process), '' before the first; while a commit is
// being applied, that commit's (applyingProcess, set in pull). A request
// one slk took gets no outcome from another: slk keeps them in memory.
// settings.js settles its writes when this changes, as it draws its
// marks in the commit that tells of the other slk, which is before
// settleLost would settle them as failed.
let applyingProcess = '';
slk.process = () => applyingProcess || choice.counter()?.process || '';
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


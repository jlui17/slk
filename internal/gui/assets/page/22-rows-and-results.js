// newID is a random action id. randomUUID exists only on a secure
// origin, which the docker page's plain-http .orb.local name is not;
// getRandomValues exists on every origin.
function newID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

// results is a field that shows what slk found for its text: the emoji
// pickers, New message, the list filter, Jump, the forward picker, the
// box's completion and search. Every query goes through it, so a row
// acted on is always one found for the text the reader sees:
//
//   const r = slk.results(el, text)  el is the field (it carries
//       aria-busy while a query is on its way, and the page's style says
//       "Searching…" beside it); text() is the text the field asks about
//       now (el.value by default).
//   const q = r.ask()   a query for text() now: q.text, q.fresh() (no
//       newer query asked since, nor reset), q.show() (its answer is
//       what the field shows now; call it once the answer is drawn),
//       q.since (its token, slk.late: the keyboard's row moves onto its
//       answer with it, kb.set; a query asked outside an act, after a
//       pause in typing, carries the token of the reader's last change
//       to the field's text).
//   r.ready()           the field shows results for the text it holds
//       now: only then do Enter and a click on a row act. While a query
//       for other text is on its way, they do nothing.
//   r.reset()           the field closed: every query on its way is
//       stale and nothing is shown.
// field() is the field the reader types in, when that is not el (the
// box a completion list is open on); row() the row Enter takes now (an
// element, or a name), or null. Enter takes the first result for the
// text: the row follows each answer, and is no part of the keys' place.
// Once the reader moves the row himself (a key, the pointer over a row),
// the row is part of the place (keyboardAt); typing again gives the
// choice back to the text (actEnded).
// slk.results.fields lists every such field, for tools/pagetest/results.mjs.
const pickers = []; // every results field: { el, field, row, byText }
slk.results = (el, text = () => el.value, { field = () => el, row = () => null } = {}) => {
  slk.results.fields.push(el);
  const picker = { el, field, row, byText: true };
  pickers.push(picker);
  let asked = 0;
  let shown = null; // the text the shown results are for
  let typed = null; // the token of the reader's last change to el's text
  el.addEventListener('input', () => { typed = slk.inAct() ? foundLate.ask() : typed; });
  const busy = (on) => (on ? el.setAttribute('aria-busy', 'true') : el.removeAttribute('aria-busy'));
  return {
    ask() {
      const since = slk.inAct() || !typed ? foundLate.ask() : typed;
      const n = ++asked;
      const q = text();
      busy(true);
      return {
        text: q,
        since,
        fresh: () => n === asked,
        show() {
          if (n !== asked) return;
          shown = q;
          busy(false);
        },
      };
    },
    ready: () => shown !== null && shown === text(),
    reset() {
      asked++;
      shown = null;
      typed = null;
      picker.byText = true;
      busy(false);
    },
  };
};
slk.results.fields = [];
// pickerAt is the results field a, the field with the cursor, types in,
// or null; rowName names the row it would take.
const pickerAt = (a) => (a && pickers.find((p) => p.field() === a)) || null;
const rowName = (p) => {
  const r = p.row();
  return !r ? '' : typeof r === 'string' ? r : slk.identity(r);
};

// rows is the keyboard's row of a menu or a list, kept by what the row
// is, as the terminal's lists keep theirs (sameRow): a redraw that adds,
// removes or reorders rows leaves the keyboard on the same row, and once
// that row is gone the keyboard is on none until the next move, so Enter
// acts on nothing.
//
//   const kb = slk.rows(name, rows, key, { wrap, mark })  rows() is the
//       rows drawn now, in order; key(el) what a row is. wrap makes a
//       move past an end come round. mark is the class it puts on the
//       keyboard's row ('at').
//   kb.el()      the keyboard's row now, or null; kb.key() what it is.
//   kb.set(el, since)  the keyboard is on el (null: on none), and marks
//       it. Onto a row only inside the reader's act, with since, the
//       token of the request whose answer drew el (slk.may), or from none
//       (a list's first rows coming in start it on one); off, always.
//   kb.move(d)   d rows on; from none, the first row (d > 0) or the last.
//   kb.mark()    marks the keyboard's row after a redraw and returns it;
//       a row that is gone is forgotten, so it is not the keyboard's
//       again if it comes back.
// slk.rows.lists lists every one, for tools/pagetest/rows.mjs.
slk.rows = (name, rows, key, { wrap = false, mark = 'at' } = {}) => {
  let kept = null;
  const kb = {
    name,
    el: () => (kept === null ? null : rows().find((r) => key(r) === kept) || null),
    key: () => kept,
    set(el, since = null) {
      if (!el || slk.may(since) || !kb.el()) kept = el ? key(el) : null;
      return kb.mark();
    },
    move(d) {
      const all = rows();
      if (!all.length) return null;
      const i = all.indexOf(kb.el());
      let j = i < 0 ? (d > 0 ? 0 : all.length - 1) : i + d;
      j = wrap ? (j + all.length) % all.length : Math.max(0, Math.min(all.length - 1, j));
      return kb.set(all[j]);
    },
    mark() {
      const el = kb.el();
      if (!el) kept = null;
      for (const r of rows()) r.classList.toggle(mark, r === el);
      return el;
    },
  };
  slk.rows.lists.push(kb);
  return kb;
};
slk.rows.lists = [];


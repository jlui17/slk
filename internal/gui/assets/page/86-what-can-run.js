// ---------- What can run now ----------

// supposeKeys answers fn as if the keyboard were in place, one of
// slk.columns.places(), with the page as it is: while fn runs, slk.col
// and every part's own "the keyboard is here" (slk.keyboardIn) answer for
// that place. Nothing moves. It is how slk.runnable asks the key line's
// sources what they offer in a part the keyboard is not in.
slk.supposeKeys = (place, fn) => {
  supposed = place;
  try {
    return fn();
  } finally {
    supposed = null;
  }
};
// keyboardIn says whether the keyboard is in the side part named place,
// which a part knows by a flag of its own (really), or is supposed
// there.
slk.keyboardIn = (place, really) => (supposed ? supposed === place : really);

// keysThatMove only move the keyboard: its row, or it between the parts.
const keysThatMove = new Set(['j', 'k', 'h', 'l', 'g g', 'G', '↑', '↓', '←', '→', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Esc', 'Escape']);

// runnable is everything the reader can run with what the page shows
// now, for the list of actions (palette.js): [{ place, name, rows: [{
// label, keys, run, id }] }]; id is the action's name, for a row that
// comes from slk.action (the other sources name nothing yet); name is
// the part's, as the key line starts with it there (haskeys.js). The part
// the keyboard is in comes first, then every other part that shows,
// left to right (slk.columns.places), then 'everywhere': the keys with
// Ctrl or Alt, which no part keeps from the page, and what says at:
// 'everywhere'. A part's rows are what the key line's own sources
// offer with the keyboard there: its mode's hints that have a run, or,
// in messages no mode has, the actions that apply to the message
// selected there and the page's plain keys; then what slk.more adds.
// Left out: a row whose keys only move (keysThatMove), since choosing
// any row of a part moves the keyboard there; in a part, a row under
// 'everywhere' met again (by its label or its key line hint, or by
// keys with Ctrl or Alt); a label met again in its part; a part with
// no row. One thing done to one thing is one row: an action or a hint
// may say what it does to what (same: 'settle C12/17…'), and of the
// rows that say the same, the keyboard's part keeps its own, else the
// column that shows the thing does (the thread's Settle, not the
// sidebar's on the open thread's row). The sidebar's name ends with the
// title of the thread its rows act on, when that is not the open one
// ("Sidebar · Van rota"). A row's label is the source's, or its inActions
// (a text, or a function that gives one) where the list's words differ
// from the key line's or All keys': the key line's short hint spelled
// out ("Hide" is "Hide Claude Code session"), a key that goes between
// two states named for what it does now (All keys' "Show or hide the
// sidebar" is "Hide the sidebar" while it shows), "…" at the end of a
// hint that needs one more answer before it acts. A row's run acts where the
// keyboard is when it is called: palette.js moves it to the row's place
// first (slk.columns.go), and asks again there.
slk.runnable = () => {
  const row = (out, label, keys, run, id = '', same = '') => {
    if (run && !out.some((r) => r.label === label) && !(keys.length && keys.every((k) => keysThatMove.has(k)))) out.push({ label, keys, run, id, same });
  };
  const said = (x) => (typeof x.inActions === 'function' ? x.inActions() : x.inActions) || x.label;
  const chord = (keys) => keys.length > 0 && keys.every((k) => /^(Ctrl|Alt)\+/.test(k));
  const everywhere = [];
  const shared = new Set();
  for (const a of slk.actions) {
    if (a.at !== 'everywhere' || !a.applies(null)) continue;
    row(everywhere, said(a), [a.keyLabel || a.key], () => slk.runAction(a), a.name);
    shared.add(a.hint);
  }
  for (const k of slk.keys) if (k.label && (k.at === 'everywhere' || chord(k.keys)) && (k.applies?.() ?? true)) row(everywhere, said(k), k.keys, k.fn);
  for (const more of slk.mores) for (const r of more('everywhere')) row(everywhere, said(r), r.keys || [], r.run);
  for (const r of everywhere) shared.add(r.label);
  const here = slk.columns.at();
  // A key shows on a row of Everywhere only where pressing it runs the
  // row: with Ctrl or Alt, or in a part that leaves it to the page.
  const through = slk.letsThrough.map((given) => given()).find(Boolean);
  if (through) for (const r of everywhere) r.keys = r.keys.filter((k) => /^(Ctrl|Alt)\+/.test(k) || through.includes(k));
  const rowsAt = (place) => {
    const out = [];
    const add = (label, keys, run, id, same) => shared.has(label) || chord(keys) || row(out, label, keys, run, id, same);
    const mode = slk.modes.find((m) => m.active());
    if (mode) {
      for (const h of mode.hints()) add(said(h), h.keys, h.run, '', h.same);
    } else {
      const msg = slk.target.message?.() || null;
      const line = (a) => a.line ?? a.order;
      for (const a of slk.actions.filter((x) => x.at !== 'everywhere' && x.applies(msg)).sort((x, y) => line(x) - line(y))) add(said(a), [a.keyLabel || a.key], () => slk.runAction(a), a.name, a.same?.());
      for (const k of slk.keys) if (k.label && k.at !== 'everywhere' && (k.applies?.() ?? true)) add(said(k), k.keys, k.fn);
    }
    for (const more of slk.mores) for (const r of more(place)) add(said(r), r.keys || [], r.run, '', r.same);
    return out;
  };
  // A part whose rows act on a row of its own that is not the open one
  // is named with it: the sidebar's thread, the channel list's
  // conversation.
  const about = { pinned: slk.pinnedList?.about(), list: slk.list?.about() };
  const parts = slk.columns.places().map((place) => ({
    place,
    name: slk.partName(place) + (about[place] ? ` · ${about[place]}` : ''),
    rows: place === here ? rowsAt(place) : slk.supposeKeys(place, () => rowsAt(place)),
  }));
  parts.sort((x, y) => (y.place === here) - (x.place === here));
  const twins = new Map(); // what a row does to what -> the rows that say so
  for (const p of parts) for (const r of p.rows) if (r.same) twins.set(r.same, [...(twins.get(r.same) || []), { p, r }]);
  for (const said of twins.values()) {
    const keep = said.find(({ p }) => p.place === here) || said.find(({ p }) => p.place.nodeType) || said[0];
    for (const { p, r } of said) if (r !== keep.r) p.rows.splice(p.rows.indexOf(r), 1);
  }
  parts.push({ place: 'everywhere', name: 'Everywhere', rows: everywhere });
  return parts.filter((p) => p.rows.length);
};


// keyboardAt is the place the keys act on, with the cursor on a (the
// element that has it, by default): one value of one shape, whatever has
// the cursor. parts: each part and its target, ids only (partsNow).
// focus: the part the keys are in and what the next key acts on there:
// a field, what it writes to, whether it shows and its picker's row; or
// the column and its row or message (selectedAt). Its key is built here
// and nowhere else (tools/pagetest/static.mjs), and samePlace compares
// all of it. under: the place in the ground, as if no layer were open.
function keyboardAt(a = document.activeElement, { under = false } = {}) {
  const top = under ? null : slk.top();
  const parts = partsNow();
  let focus;
  let lettersFrom = top;
  // An open layer takes his next key even while a field of the ground has
  // the cursor (a form slk opened takes any key, forms.js): the layer is
  // the focus.
  if (inField(a) && (!top || top.el?.()?.contains(a) || top.inPlace)) {
    const owner = slk.layers.find((l) => l.open() && l.el?.()?.contains(a)) || null;
    const anchor = a.id || `${a.parentElement?.closest('[id]')?.id || ''}>${a.tagName.toLowerCase()}`;
    const picker = pickerAt(a);
    focus = {
      part: owner ? layerPart(owner) : partOfField(a),
      field: `${anchor}|${a.getAttribute('aria-label') || ''}`,
      target: writesTo.get(a)?.() ?? '',
      shows: !!a.getClientRects().length,
      row: picker && !picker.byText ? rowName(picker) || 'no row' : '',
    };
    if (top === owner) lettersFrom = null;
  } else {
    // A control of a column with the cursor (Tab took it there, or a
    // press) is in that column, whichever the keyboard's is.
    const own = !top && a && a !== document.body ? columnOf(a) : '';
    const col = own || (slk.list?.active() ? 'list' : slk.col?.id || '');
    const part = top ? layerPart(top) : col === 'list' ? 'list' : col === 'channel' ? (parts.cover ? 'cover' : 'channel') : 'thread';
    focus = { part, col, at: selectedAt(top, col, a) };
  }
  return {
    key: JSON.stringify([parts, focus]),
    parts, focus,
    // What his next key moves from in the ground, whatever control has
    // the cursor (groundOf). No part of identity.
    sel: top || focus.field !== undefined ? '' : selectedAt(null, focus.col, document.body),
    letters: lettersOf(lettersFrom),
    lettersArriveLater: !!lettersFrom?.lettersArriveLater,
  };
}
// For tools/pagetest: the place now.
slk.keyboardAt = () => keyboardAt().key;
// For tools/pagetest: the ground focus he last put his keys in (keysIn),
// read only.
slk.keysIn = () => choice.approved().keysIn || null;
// groundUnder is the ground his keys go back to when every layer closes:
// the keyboard's column and what it has selected.
function groundUnder() {
  const parts = partsNow();
  const col = slk.list?.active() ? 'list' : slk.col?.id || '';
  const part = col === 'list' ? 'list' : col === 'channel' ? (parts.cover ? 'cover' : 'channel') : 'thread';
  return { parts, focus: { part, col, at: selectedAt(null, col, document.body) } };
}
// groundBack is the ground his keys go back to when the top layer
// closes: where the cursor came from into it (focusFrom), a box too,
// while that is in the ground; else groundUnder.
function groundBack() {
  const l = slk.top();
  const el = l && focusFrom.get(l);
  // An element inside a layer, open or closed, is no ground: a closed
  // layer's element stays on the page (the emoji picker's search field).
  return el?.isConnected && columnOf(el) && !slk.layers.some((x) => x.el?.()?.contains(el)) ? keyboardAt(el, { under: true }) : groundUnder();
}
slk.windowMoved = () => choice.windowMoves();
// partsNow is each part the page shows and its target: the list (no
// target of its own), the channel column's conversation or slk's view, a
// cover of the page's own, the thread column's thread, and each open
// layer, bottom to top: what it is about and its own identity. Never what
// shows: a thread over the channel in a narrow pane, or the thread
// zoomed, changes no target.
function partsNow() {
  const view = slk.viewKey?.() || '';
  const conv = shownIn('channel');
  const parts = { list: 'list', channel: view ? `view ${view}` : conv ? `conv ${conv}` : '', thread: shownIn('thread') };
  const cover = slk.coverKey?.() || '';
  if (cover) parts.cover = `cover ${cover}`;
  for (const l of openLayers()) parts[layerPart(l)] = `${aboutKey(l.target?.())}|${l.ident?.() || ''}`;
  return parts;
}
const layerPart = (l) => `layer ${l.name}`;
// openLayers lists the open layers, bottom to top.
const openLayers = () => slk.layers.filter((l) => l.open()).sort((x, y) => x.rank - y.rank);
// partOfField is the part a field outside every layer writes in.
function partOfField(a) {
  if (slk.coverHas?.(a)) return 'cover';
  if (a.closest('#col-chan')) return 'channel';
  if (a.closest('#col-main')) return 'thread';
  if (a.closest('#list')) return 'list';
  return '';
}
// aboutKey names the message a layer is about, or ''.
const aboutKey = (msg) => (msg ? `${msg.id} ${msg.place}` : '');
// lettersOf names what each letter of a layer acts on: its cap -> the
// identity of the control that carries it, for the layer's controls that
// carry a key cap and do something (shown; a link with its address). A
// question drawn again with the same words but other answers, or its
// letters on other answers, is another place (samePlace). A cap that
// shows another key while its control has the cursor (a question's ↵)
// is named by its data-letter, the key that acts on it wherever the
// cursor is.
const lettersOf = (layer) => {
  const el = layer?.el?.();
  if (!el) return [];
  return [...el.querySelectorAll(controlSel)]
    .map((c) => [[...c.querySelectorAll('kbd')].map((k) => k.dataset.letter ?? k.textContent).filter(Boolean).join(' '), c])
    .filter(([cap, c]) => cap && c.getClientRects().length && !c.matches('a:not([href])'))
    .map(([cap, c]) => [cap, slk.identity(c)]);
};
// samePlace says whether the keys are at chosen, the place p: the same
// place, and the same letters acting on the same controls. A layer that
// says lettersArriveLater (a profile card, which shows its Copy email and Open
// in Slack once slk has the profile) takes a letter that arrives later as
// moving nothing he chose: every key it does not claim does nothing, so
// the new letter takes a key that did nothing before
// (tools/pagetest/layers-keys.mjs walks it). Every other layer does
// something with a key it does not name (a question or a menu closes),
// so there a new letter would turn a key he knew into another act
// (docs/fork.md, "What a letter acts on is part of the place").
function samePlace(p, now) {
  if (p.key !== now.key) return false;
  const has = new Map(now.letters);
  if (!p.letters.every(([cap, id]) => has.get(cap) === id)) return false;
  return p.lettersArriveLater || now.letters.length === p.letters.length;
}
// selectedAt names what Enter and the keys of a row act on where the
// keys are, with the cursor on a; selectedEl is that row or message, by
// the state of what has the keys, never by what the DOM holds or shows
// (tools/pagetest/static.mjs): in a layer, its keyboard's row (the open
// layer's own, row()), else the control in it that has the cursor;
// otherwise the control that has the cursor, else the column's row: the
// list's stop; over the conversation's column a cover's or a view's row
// (slk.overRow), and never a message under it; else the selected
// message. A closed layer gives nothing: only the open top one is asked.
function selectedEl(top, col, a = document.activeElement) {
  const focused = a && a !== document.body && slk.acting(a) ? a : null;
  if (top) {
    const r = top.row?.() || (focused && top.el?.()?.contains(focused) ? focused : null);
    return r && { el: r };
  }
  // In the list the keyboard's stop is the row or header the keys act on,
  // whether or not it has the cursor: a list slk draws again takes it.
  if (col === 'list' && (!focused || document.getElementById('list').contains(focused))) return { list: slk.list.stop() };
  if (focused) return { el: focused };
  if (col === 'channel' && slk.overColumn?.()) {
    const r = slk.overRow?.();
    return r ? { el: r } : null;
  }
  const msg = slk.selected?.();
  return msg ? { el: msg.el, msg } : null;
}
function selectedAt(top, col, a = document.activeElement) {
  const s = selectedEl(top, col, a);
  if (!s) return '';
  if (s.list !== undefined) return `list ${s.list}`;
  return s.msg ? `msg ${s.msg.id} ${s.msg.place}` : slk.identity(s.el);
}
// shownIn is what the column's part shows: its workspace and its
// conversation or thread, or '' for none.
function shownIn(id) {
  const root = document.getElementById(id)?.firstElementChild;
  return root?.dataset.thread ? `${root.dataset.team || ''} ${root.dataset.thread}` : '';
}


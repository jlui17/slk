// The t3 look's two dividers (docs/fork.md, "Dividers the reader drags"):
// the pinned sidebar's right edge and the edge between the open thread
// and the Claude Code panel. A drag moves an edge; the sidebar's, dragged
// almost to the window's left edge, closes it, and a slim rail at the
// left with one button (and Ctrl+. or, in the thread view, Ctrl+B) opens
// it again at its default width. A double click on a divider gives it
// its default back. The widths are T3 Code's where slk's layout allows
// (its threadSidebarWidth.ts and sidebar.tsx): the sidebar 256 px by
// default, from 208 px to the window less 640 px, closing when the drag
// goes under a quarter of the minimum; the panel, as T3 Code's right
// panel, keeps a width in px once dragged.
//
// What the reader set is kept in cookies, as look-t3.js keeps the look:
// the sidebar's width, whether it is closed, the panel's width, each on
// its own. The sidebar and the panel each carry their width as a custom
// property (--pinned-w, --session-w), and resize.css clamps it to the
// window, so a kept width that no longer fits is narrowed where it is
// applied, never forgotten.
// This script runs before slk's first parts come, which is before the
// sidebar or the panel can show: neither moves after it first paints.
//
// A drag changes one custom property once a frame, and stores on
// release. The divider holds the pointer for the drag
// (setPointerCapture): nothing under the moving pointer is pressed or
// hovered, and the release's click lands on the divider, which does
// nothing with it. Esc puts the width back; a release outside the window,
// or one the page never got (the next move comes with no button down),
// ends it. The still rule is untouched: what the drag moved is new to
// a press for the still time after its last frame (page.js, clickStill).
//
//   slk.onWidths  functions run after either width, or the sidebar's
//                 being closed, changed (every frame of a drag): a part
//                 placed over the columns follows them there.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;
  const keys = {
    sidebar: 'slk.page.pinned-width',
    closed: 'slk.page.pinned-closed',
    session: 'slk.page.session-width',
  };
  const sidebar = { min: 208, fallback: 256, keep: 640, snap: 0.25 }; // px; snap: a share of min
  const panel = { min: 360, threadMin: 420 }; // px: the panel's composer row, the thread's header
  const step = 32; // px a key moves an edge: a held key acts once (page.js)
  const moved = 2; // px a press must move to be a drag, as T3 Code's rail

  slk.onWidths ||= [];
  const changed = () => {
    for (const fn of slk.onWidths) fn();
  };

  // kept holds each choice for a browser that refuses the cookie: it
  // holds for the visit.
  const kept = new Map();
  const stored = (k) => {
    try {
      return document.cookie.split('; ').find((c) => c.startsWith(k + '='))?.slice(k.length + 1) || null;
    } catch {
      return kept.get(k) ?? null;
    }
  };
  // store keeps v under k for 400 days (Chrome's longest), or forgets k.
  const store = (k, v) => {
    kept.set(k, v);
    try {
      document.cookie = `${k}=${v ?? ''}; path=/; max-age=${v === null ? 0 : 400 * 86400}; samesite=strict`;
    } catch {}
  };
  const px = (v) => (/^\d{1,4}$/.test(v || '') ? Number(v) : null);

  const pinned = document.getElementById('pinned');
  const t3 = () => root.dataset.look === 't3';
  const closed = () => frameEl.classList.contains('pinned-closed');
  const sidebarMax = () => Math.max(sidebar.min, innerWidth - sidebar.keep);
  const widthOf = (el) => el.getBoundingClientRect().width;

  // ---------- The elements ----------

  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  function divider(cls, label) {
    const d = make('div', `rz ${cls}`);
    d.setAttribute('role', 'separator');
    d.setAttribute('aria-orientation', 'vertical');
    d.setAttribute('aria-label', label);
    return d;
  }
  const side = divider('rz-pinned', 'Sidebar width');
  side.title = 'Drag to resize the sidebar, or to the left edge to close it. Double-click: default width. Ctrl+, Ctrl+.';
  const split = divider('rz-session', 'Claude Code panel width');
  split.title = 'Drag to resize the Claude Code panel. Double-click: default width. Ctrl+< Ctrl+>';
  const rail = make('div', 'rz-rail');
  const opener = make('button', 'rz-open');
  opener.type = 'button';
  opener.setAttribute('aria-label', 'Open the sidebar');
  opener.title = 'Open the sidebar   Ctrl+.';
  opener.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="2"/><path d="M6 2.5v11M8.5 6.5 10 8l-1.5 1.5"/></svg>';
  rail.append(opener);
  frameEl.append(side, split, rail);

  // ---------- Applying what is kept ----------

  // Each width sits on its own element, so a frame of a drag restyles
  // that element's subtree, not the page's. The panel is session.js's,
  // made after this script: its width goes on once every script ran.
  const sessionEl = () => document.getElementById('session');
  let sessionW = null;
  function applySidebar(w) {
    if (w === null) pinned.style.removeProperty('--pinned-w');
    else pinned.style.setProperty('--pinned-w', `${w}px`);
  }
  function applySession(w) {
    sessionW = w;
    const el = sessionEl();
    if (el && w === null) el.style.removeProperty('--session-w');
    else if (el) el.style.setProperty('--session-w', `${w}px`);
    frameEl.classList.toggle('session-sized', w !== null);
  }
  function apply() {
    applySidebar(px(stored(keys.sidebar)));
    frameEl.classList.toggle('pinned-closed', stored(keys.closed) === '1');
    applySession(px(stored(keys.session)));
  }
  apply();
  document.addEventListener('DOMContentLoaded', () => applySession(sessionW));

  // aria tells assistive tech where each divider stands, as drawn.
  function tell() {
    if (pinned.getClientRects().length) {
      side.setAttribute('aria-valuemin', String(sidebar.min));
      side.setAttribute('aria-valuemax', String(sidebarMax()));
      side.setAttribute('aria-valuenow', String(Math.round(widthOf(pinned))));
    }
    const s = document.getElementById('session');
    if (s?.getClientRects().length) {
      const col = widthOf(s.parentElement);
      split.setAttribute('aria-valuemin', String(panel.min));
      split.setAttribute('aria-valuemax', String(Math.round(Math.max(panel.min, col - panel.threadMin))));
      split.setAttribute('aria-valuenow', String(Math.round(widthOf(s))));
    }
  }

  // ---------- Opening and closing the sidebar ----------

  // close closes the sidebar and forgets its width: it opens again at the
  // default. The keyboard in it goes back to the messages it came from,
  // else the open thread, as Esc in the sidebar takes it.
  function close() {
    if (closed()) return;
    if (slk.pinnedList?.active()) {
      slk.pinnedList.leave();
      slk.columns.go(slk.col?.getClientRects().length ? slk.col : thread);
    }
    frameEl.classList.add('pinned-closed');
    store(keys.closed, '1');
    store(keys.sidebar, null);
    applySidebar(null);
    changed();
  }
  function open() {
    if (!closed()) return;
    frameEl.classList.remove('pinned-closed');
    store(keys.closed, null);
    store(keys.sidebar, null);
    applySidebar(null);
    tell();
    changed();
  }
  const sidebarShows = () => t3() && !!frameEl.dataset.view && !!pinned.firstElementChild;
  // toggle is Ctrl+B in the thread view (page.js), T3 Code's key for its
  // sidebar: there the channel list it hides elsewhere does not show. It
  // says whether it took the key; sidebarOnCtrlB, whether it would (the
  // list of actions names the key for what it does now).
  slk.sidebarOnCtrlB = () => sidebarShows() && frameEl.dataset.view === 'thread';
  slk.toggleSidebar = () => {
    if (!slk.sidebarOnCtrlB()) return false;
    if (closed()) open();
    else close();
    return true;
  };
  // For tools/pagetest and the list of actions' words for Ctrl+B (page.js).
  slk.sidebarClosed = () => sidebarShows() && closed();

  opener.addEventListener('click', open);
  // The open sidebar's own button closes it (slk draws it at the top of
  // its part, internal/gui/pinned.go). Its tooltip names Ctrl+B in the
  // thread view, where that key is the sidebar's.
  pinned.addEventListener('click', (e) => e.target.closest('.pn-shut') && close());
  pinned.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.pn-shut');
    if (b) b.title = frameEl.dataset.view === 'thread' ? 'Close the sidebar   Ctrl+B' : 'Close the sidebar';
  });
  // A press on it takes no cursor: the keyboard stays where it was.
  opener.addEventListener('mousedown', (e) => e.preventDefault());

  // ---------- Dragging ----------

  // drag is the drag on, or null: { el, at, from, w, pending, closing,
  // moved, was }. was is the root's property before it, which Esc puts
  // back.
  let drag = null;
  let dragged = false; // the last press moved an edge: its click is no click
  function sidebarWidth(x) {
    const raw = drag.from + x - drag.at;
    drag.closing = raw < sidebar.min * sidebar.snap;
    return Math.round(Math.min(Math.max(raw, sidebar.min), sidebarMax()));
  }
  function sessionWidth(x) {
    const col = widthOf(document.getElementById('col-main'));
    return Math.round(Math.min(Math.max(drag.from - (x - drag.at), panel.min), Math.max(panel.min, col - panel.threadMin)));
  }
  // frame applies the latest pointer place, once a frame.
  function frame() {
    if (!drag) return;
    drag.pending = false;
    if (drag.el === side) {
      applySidebar(sidebarWidth(drag.x));
      frameEl.classList.toggle('pinned-closing', drag.closing);
    } else applySession(sessionWidth(drag.x));
    changed();
  }
  function start(e, el) {
    if (e.button !== 0 || drag || !trusted(e)) return;
    const of = el === side ? pinned : document.getElementById('session');
    drag = { el, pointer: e.pointerId, at: e.clientX, x: e.clientX, from: widthOf(of), pending: false, closing: false, moved: false, was: el === side ? px(pinned.style.getPropertyValue('--pinned-w').replace('px', '')) : sessionW };
    el.setPointerCapture(e.pointerId);
    root.dataset.resizing = '';
  }
  function move(e) {
    if (!drag) return;
    // A move with no button down: the release never reached the page.
    if (!e.buttons) return end(true);
    drag.x = e.clientX;
    if (Math.abs(drag.x - drag.at) > moved) drag.moved = true;
    if (!drag.moved || drag.pending) return;
    drag.pending = true;
    requestAnimationFrame(frame);
  }
  // end ends the drag. Kept, the width at the pointer's last place is
  // stored, or the sidebar closes; else the width it had comes back.
  function end(keep) {
    if (!drag) return;
    const d = drag;
    if (keep && d.moved) frame();
    drag = null;
    delete root.dataset.resizing;
    frameEl.classList.remove('pinned-closing');
    if (d.el.hasPointerCapture(d.pointer)) d.el.releasePointerCapture(d.pointer);
    dragged = d.moved;
    if (!d.moved) return;
    const session = document.getElementById('session');
    if (d.el === side) {
      if (!keep) applySidebar(d.was);
      else if (d.closing) close();
      else store(keys.sidebar, String(Math.round(widthOf(pinned))));
    } else if (!keep) applySession(d.was);
    else store(keys.session, String(Math.round(widthOf(session))));
    tell();
    changed();
  }
  for (const el of [side, split]) {
    el.addEventListener('pointerdown', (e) => start(e, el));
    // No focus moves and no text is selected from a divider.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('pointerup', (e) => e.currentTarget === drag?.el && end(true));
    // A double click (the second click of two in place): the default
    // width back. A drag's own click is no click here.
    el.addEventListener('click', (e) => {
      if (e.detail === 2 && !dragged) reset(el === side ? 'sidebar' : 'session');
      dragged = false;
    });
  }
  // On the window: a move after a release the page never got (Chrome
  // then takes the divider's hold away) comes to whatever is under it.
  addEventListener('pointermove', move);
  // The window losing the focus ends a drag where it stands; Esc puts
  // the width back and does nothing else.
  addEventListener('blur', (e) => e.target === window && end(true));
  addEventListener('keydown', (e) => {
    if (!drag || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    end(false);
  }, true);

  function reset(which) {
    if (which === 'sidebar') {
      store(keys.sidebar, null);
      applySidebar(null);
    } else {
      store(keys.session, null);
      applySession(null);
    }
    tell();
    changed();
  }

  // ---------- Keys ----------

  // sidebarSteps says the sidebar's edge moves by d: a closed sidebar
  // opens at its default width and has nothing to narrow, and under
  // 900 px the sidebar keeps its one width: it only closes.
  const sidebarSteps = (d) => sidebarShows() && (closed() ? d > 0 : !(d > 0 && innerWidth < 900));
  // stepSidebar moves it: past the minimum it closes.
  function stepSidebar(d) {
    if (!sidebarSteps(d)) return;
    if (closed()) return open();
    const w = widthOf(pinned);
    if (d < 0 && w <= sidebar.min) return close();
    const next = Math.round(Math.min(Math.max(w + d, sidebar.min), sidebarMax()));
    applySidebar(next);
    store(keys.sidebar, String(next));
    tell();
    changed();
  }
  // sessionSteps says the panel's edge moves: the panel shows, beside
  // the thread.
  const sessionSteps = () => t3() && !!sessionEl()?.getClientRects().length && innerWidth >= 1100;
  // stepSession moves it by d: left makes it wider.
  function stepSession(d) {
    if (!sessionSteps()) return;
    const s = sessionEl();
    const col = widthOf(s.parentElement);
    const next = Math.round(Math.min(Math.max(widthOf(s) - d, panel.min), Math.max(panel.min, col - panel.threadMin)));
    applySession(next);
    store(keys.session, String(next));
    tell();
    changed();
  }
  // The list of actions has no row for a key that would do nothing now
  // (applies), and names Ctrl+. for what it does to a closed sidebar.
  slk.key('Ctrl+,', () => stepSidebar(-step), { label: 'Narrow the sidebar', group: 'Widths', applies: () => sidebarSteps(-step) });
  slk.key('Ctrl+.', () => stepSidebar(step), { label: 'Widen the sidebar', group: 'Widths', applies: () => sidebarSteps(step), inActions: () => (closed() ? 'Show the sidebar' : '') });
  slk.key('Ctrl+<', () => stepSession(-step), { label: 'Widen the Claude Code panel', group: 'Widths', applies: sessionSteps });
  slk.key('Ctrl+>', () => stepSession(step), { label: 'Narrow the Claude Code panel', group: 'Widths', applies: sessionSteps });
  slk.key('Ctrl+=', () => {
    if (closed()) open();
    reset('sidebar');
    reset('session');
  }, { label: 'Reset the widths', group: 'Widths' });

  // Another tab of the page may have changed them: the page takes the
  // kept choice again when it comes back, as it does the look.
  addEventListener('focus', (e) => {
    if (e.target !== window || drag) return;
    apply();
    tell();
    changed();
  });
  addEventListener('resize', tell);
})();

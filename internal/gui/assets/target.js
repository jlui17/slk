// The target of a message action: what every key, menu row, button and
// panel that acts on "the selected message" acts on, so that none acts on
// a message the reader cannot see (a view or a cover over its column, a
// narrower window, a scroll).
//
// The contract:
//
//   slk.target.message()  the message an action acts on now: the selected
//       message of the keyboard's column (slk.selected) while some of it
//       is on screen by slk.ask's rule (slk.ask.onScreen: drawn, inside
//       every box that clips it and the window), else null. A view over
//       the channel column (Home, Drafts, Activity, Threads) or a cover
//       (search, pins) hides the column's messages, so under one it is
//       null, and a key that needs a message does nothing there, as the
//       terminal's homeSwallows and view guards have it.
//   slk.target.is(msg)    msg is still the target: same message, same
//       place.
//   slk.target.label(msg) the message's author and a short excerpt, for a
//       panel that covers the message to name it.
//   slk.layer({ ..., target(), close() })  a layer opened for a message
//       declares it: target() is its message (as slk.message gives it)
//       while open. The layer ends (close) as soon as its message is no
//       longer the target, after any change to the page, a scroll or a
//       resize; and a key or a click that reaches the page while its
//       message is lost ends it first and does nothing else (slk.guard,
//       ahead of every other listener, page.js). Its message's element is
//       the one that keeps its bar while it is on top (select.js).
//   slk.placeLayer(layer, { hang, right, scroll })  puts a layer opened
//       for a message on screen; every such layer goes through it (below).
//   slk.placeLayer(layer, { beside, side, align, gap })  puts a layer
//       opened from a control beside that control, inside the window.
(() => {
  slk.target.message = () => {
    const msg = slk.selected?.();
    return msg && slk.ask.onScreen(msg.el) ? msg : null;
  };
  slk.target.is = (msg) => {
    const now = slk.target.message();
    return !!msg && !!now && now.id === msg.id && now.place === msg.place;
  };

  // label: Owen Pike: “Notes are in #launch-retro.” The author is the one
  // over the message's run: a later message of a run has no name of its
  // own. The excerpt is cut at one line by the stylesheet (.target-of).
  slk.target.label = (msg) => {
    let who = '';
    for (let m = msg.el; m?.matches('article.msg'); m = m.previousElementSibling) {
      const name = m.querySelector(':scope > .main > .who .name');
      if (name) {
        who = name.textContent;
        break;
      }
      if (!m.classList.contains('cont')) break;
    }
    const text = (msg.el.querySelector(':scope > .main > .body')?.innerText || '').replace(/\s+/g, ' ').trim();
    const excerpt = text ? `“${text.slice(0, 200)}”` : '';
    return who && excerpt ? `${who}: ${excerpt}` : who || excerpt;
  };

  // lost is the open layers whose message is no longer the target.
  const lost = () => slk.layers.filter((l) => l.target && l.open() && l.target() && !slk.target.is(l.target()));

  // A change to the page, a scroll or a resize ends them, at most once
  // each microtask.
  let queued = false;
  function recheck() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      settle();
    });
  }
  new MutationObserver(recheck).observe(document.documentElement, { subtree: true, childList: true, attributes: true });
  addEventListener('scroll', recheck, { capture: true, passive: true });
  addEventListener('resize', recheck);
  // A pinch zoom fires neither: only the visual viewport moves.
  for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, recheck);

  // A control inside a message (a Block Kit button, a file's link, a
  // plan's toggle) that has the cursor gives it up once its message is
  // lost: off screen (scrolled, pinch zoomed or covered away) or gone. A
  // key never acts on a message the reader cannot see. A field (the edit
  // box) keeps it: what is typed there is the reader's own.
  function lostFocus() {
    const f = document.activeElement;
    const m = f?.closest?.('article.msg');
    if (m && !f.matches('input, textarea, select') && (!m.isConnected || !slk.ask.onScreen(m))) f.blur();
  }
  slk.target.lostFocus = lostFocus;
  // settle ends the lost layers and lets go of a lost control: after a
  // change, and inside slk's apply (page.js letGo).
  function settle() {
    for (const l of lost()) l.close();
    lostFocus();
  }
  slk.target.settle = settle;

  // The guard: a key or a press that comes while the top layer's message
  // is lost, before any observer ran (the loss in the same task), ends the
  // layer and does nothing else (slk.endBy, page.js).
  slk.guard = (e) => {
    if (e.type === 'keydown' && e.metaKey) return;
    if (e.type === 'keydown') lostFocus();
    const top = slk.top();
    if (top && lost().includes(top)) slk.endBy(e, top);
  };

  // placeLayer is the one place a layer opened for a message (its
  // target()) is put on screen, so that none scrolls its own message out
  // of view, which would end it (lost, above). The stream keeps the
  // message's last line (peek), or all of a shorter message, in view, and
  // the layer takes at most the room left under that, with its own scroll
  // inside when it is taller (its list scrolls the keyboard's row into
  // view there). By where the layer's el is drawn:
  //   - nothing (the mark wait): the message is scrolled into view, its
  //     top first when it is taller than the stream;
  //   - inside the message (a question under its text): the question is
  //     scrolled into view with that last line of the message above it;
  //   - in the message's stream (More, the emoji picker): it hangs from
  //     hang, a y on screen, with its right edge at right, an x on screen;
  //   - outside every stream (a panel over the page's shade: forward, a
  //     profile, the shortcuts, a question in one): its stylesheet sizes it
  //     to the window and the messages stay as they are.
  // With scroll false it moves no message: after a swap of the messages
  // or a resize, where the reader scrolled to stays theirs. It reckons in
  // the stream's content (y from the top of what scrolls), which stays
  // put when the layer's new height makes the browser pull the scroll
  // back into range.
  //
  // It is also the one place a layer opened from a control (a menu from
  // its button, a picker from a field's tool) is put on screen: beside is
  // that control, and the layer, fixed over the page, goes on side of it
  // ('under' or 'over'), gap px away, or on the other side where the
  // window ends first, with its left edge at the control's (align 'left')
  // or its right edge at the control's right, and margin inside the
  // window on every side it fits in. No script sets a layer's left or
  // top itself (tools/pagetest/static.mjs, placers/table.mjs).
  const peek = 28; // a line of a message's text
  const margin = 8;
  const placedFor = new WeakMap(); // layer -> the id of the message it was last placed for
  function placeBeside(el, a, side, align, gap) {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const under = a.bottom + gap;
    const over = a.top - gap - h;
    const fits = side === 'under' ? under + h <= innerHeight - margin : over >= margin;
    const on = fits ? side : side === 'under' ? 'over' : 'under';
    el.style.top = `${Math.max(margin, on === 'under' ? Math.min(under, innerHeight - margin - h) : over)}px`;
    el.style.left = `${Math.max(margin, Math.min(align === 'left' ? a.left : a.right - w, innerWidth - margin - w))}px`;
  }
  slk.placeLayer = (layer, { hang = 0, right = 0, scroll = true, beside = null, side = 'under', align = 'left', gap = 6 } = {}) => {
    if (beside) return placeBeside(layer.el(), beside.getBoundingClientRect(), side, align, gap);
    const msg = layer.target();
    const m = msg && slk.find(msg)?.el;
    if (!m) return;
    placedFor.set(layer, msg.id);
    const el = layer.el?.();
    const stream = m.closest('.stream');
    if (el && !stream.contains(el)) {
      if (scroll) slk.ownScroll(el, (e) => e.scrollIntoView({ block: 'nearest' }));
      return;
    }
    const s = stream.getBoundingClientRect();
    const y = (onScreen) => onScreen - s.top + stream.scrollTop; // in the content
    const shows = [Math.max(s.top, 0) - s.top, Math.min(s.top + stream.clientHeight, innerHeight) - s.top]; // of the stream's box
    const r = m.getBoundingClientRect();
    let need;
    if (!el) {
      need = [y(r.top), y(r.bottom)];
    } else if (m.contains(el)) {
      const e = el.getBoundingClientRect();
      need = [Math.max(y(r.top), y(e.top) - peek), y(e.bottom) + margin];
    } else {
      const top = y(hang);
      el.style.top = `${top}px`;
      el.style.left = `${Math.max(8, right - s.left - el.offsetWidth)}px`;
      const keep = Math.max(y(r.top), Math.min(y(r.bottom), top) - peek);
      const room = shows[1] - shows[0] - (top - keep) - margin;
      el.style.maxHeight = '';
      if (el.offsetHeight > room) el.style.maxHeight = `${Math.max(0, room)}px`;
      need = [keep, top + el.offsetHeight + margin];
    }
    if (!scroll) return;
    const view = [stream.scrollTop + shows[0], stream.scrollTop + shows[1]];
    let by = Math.max(0, need[1] - view[1]);
    if (need[0] - by < view[0]) by = need[0] - view[0];
    if (by) slk.keepScroll(stream, stream.scrollTop + by);
  };
  // placedFor is the id of the message layer was last placed for, for a
  // check to read (placement/walk.mjs).
  slk.placeLayer.placedFor = (layer) => placedFor.get(layer) || '';
})();

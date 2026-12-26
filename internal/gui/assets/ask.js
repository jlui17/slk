// Every question the page asks ("Delete this message?") goes through
// slk.ask, so that no question can act on something the user no longer
// sees.
//
// The contract:
//
//   const ask = slk.ask.kind(name, { over })   once, as the script loads:
//       declares a kind of question and registers its layer (slk.layer)
//       at question rank, or just above `over`, the layer it shows in
//       (the forward picker's question). slk.ask.kinds lists them all.
//   ask({ el, msg, selected, put, answers, dismiss, focus, since, missed, target })
//       asks. el is the question, an element the caller made; msg the
//       message it asks about (slk.message), for a question on a message;
//       selected(), for a question on something else the page selects
//       (a view's row), says it still is. put(el) puts el where it shows
//       and returns the element it belongs to, or null once that is gone;
//       it runs again each time the page draws its marks (a message's
//       question goes under its .main when put is left out). When that
//       element carries data-drawn (slk's fingerprint of what it drew
//       there, as a Home's button does), the question is about it as drawn
//       when it opened.
//       answers: [{ key, label, button, sends, run }]: key is the answer's
//       letter or digit (or none), label its words in the key line,
//       button its button in el, sends the action type it posts, run what
//       it does. dismiss: { label, button, run }: Esc, its button and any
//       other key. focus: the button that has the keyboard at first.
//       since, for a question asked on slk's answer: the token of the
//       request it answers (slk.late), which also lets it take the
//       cursor (slk.cursor); missed, what to say under msg when
//       it cannot open then. target names what the answer acts on when
//       that is more than the kind and its message (a view's row, a
//       forward's destination). Returns whether the question opened.
//
// What slk.ask does, so no question has to:
//   - One at a time: asking ends the question that was open.
//   - One asked on slk's answer opens only if the reader did nothing
//     since (no key, no press, no layer or question opened, the cursor
//     in no field): it never takes a key meant for
//     something else, ends another question or closes a menu.
//   - One answer at a time per target: while slk has not settled the
//     action an answer to it posted, the question on the same target
//     does not open again (slk.ask.waiting(target) says so), and says
//     why quietly under its message.
//   - It opens only when its message is selected and some of it is on
//     screen, and the question then passes the check below (so an
//     answer from slk that comes late opens nothing once the reader
//     moved away or its message hid), and every answer (a click, Enter
//     or Space on its button, its letter) runs the check again first:
//     el is in the page, inside what it belongs to, at least half of it
//     on screen inside every box that clips it and the window; msg is
//     still the page's selected message and shown; selected() still
//     holds; what it belongs to has the data-drawn it had when the
//     question opened (slk redrew it with other words, or another value:
//     the question no longer says what an answer would do); and the
//     question is the top layer. When the check fails
//     the question ends and nothing is sent.
//   - It ends the question as soon as the check fails: after any change
//     to the page (a MutationObserver: a part's refresh, the frame's
//     classes, the selection, a layer or cover opening) and any change of
//     what is on screen (an IntersectionObserver: a scroll, a resize).
//     While the window's width changes, a check that fails only by where
//     the question then is (a narrower column wraps its words and most
//     of the question goes under the fold) first scrolls it back into
//     view, as at its open: the question ends only if it still fails. A
//     window made shorter ends a question it cuts off, as a scroll does.
//   - Keys and the key line come from the answers: a letter answers from
//     anywhere on the page while the question is the top layer (not while
//     a field has the cursor), in its own case only, as the terminal
//     binds it; Enter and Space answer only for the button
//     that has the focus, and only once that button has been still on
//     screen for the still time (slk.keyStill): the Enter that opened a
//     question, pressed twice, answers nothing, the question stays and a
//     note says to press again; Tab and the arrows move between its buttons and
//     stay in it; Esc and any other key dismiss it; a key with Ctrl, Alt
//     or Cmd is not the question's, and Enter or Space with Ctrl, Alt or
//     Shift on its button does nothing. The key line shows ↵ exactly for the
//     focused button's answer, else each answer's letter, Tab named
//     for the button it goes to when an answer has no letter, and Esc
//     for the dismissal, last, whichever button has the focus; each
//     button's own key cap says the same.
(() => {
  let current = null; // the open question
  const kinds = new Map(); // name -> its layer

  // shows says whether e is drawn: not hidden by display, visibility or
  // content-visibility, on any element above it either.
  const shows = (e) => (e.checkVisibility ? e.checkVisibility({ visibilityProperty: true }) : e.getClientRects().length > 0);

  // onScreen says whether at least share of el (some of it, with no
  // share) shows inside every box that clips it and inside the window,
  // the part of the page a pinch zoom shows included.
  function onScreen(el, share = 0) {
    // A change of a stream's content its observer has yet to see (a photo
    // above that loaded in this task) is kept first, so the check reads
    // the place this frame paints, not the one before the keep.
    const stream = el.closest?.('.stream');
    if (stream) slk.keepPending(stream);
    if (!shows(el)) return false;
    const r = el.getBoundingClientRect();
    let [top, bottom, left, right] = [r.top, r.bottom, r.left, r.right];
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = a.getBoundingClientRect();
      [top, bottom, left, right] = [Math.max(top, c.top), Math.min(bottom, c.bottom), Math.max(left, c.left), Math.min(right, c.right)];
    }
    [top, bottom, left, right] = [Math.max(top, 0), Math.min(bottom, innerHeight), Math.max(left, 0), Math.min(right, innerWidth)];
    const v = window.visualViewport;
    if (v) [top, bottom, left, right] = [Math.max(top, v.offsetTop), Math.min(bottom, v.offsetTop + v.height), Math.max(left, v.offsetLeft), Math.min(right, v.offsetLeft + v.width)];
    return bottom > top && right > left && (bottom - top) * (right - left) >= share * r.width * r.height;
  }

  // stands is the check but for where the question is on screen: q still
  // asks what it asked, about what it asked it.
  function stands(q) {
    if (current !== q || !q.el.isConnected || !q.host?.isConnected || !q.host.contains(q.el)) return false;
    if (q.host.dataset?.drawn !== q.drawn) return false;
    if (slk.top() !== q.layer || (q.over && !q.over.open())) return false;
    if (q.msg) {
      const now = slk.find(q.msg);
      const sel = slk.selected();
      if (!now || !sel || sel.id !== q.msg.id || sel.place !== q.msg.place || !shows(now.el)) return false;
    }
    return !q.selected || q.selected();
  }

  // holds is the check: q may still be answered.
  const holds = (q) => stands(q) && onScreen(q.el, 0.5);

  // show scrolls q into view: one about a message as every layer for a
  // message is (slk.placeLayer, target.js), one about a view's row alone.
  const show = (q) => (q.msg ? slk.placeLayer(q.layer) : slk.ownScroll(q.el, (e) => e.scrollIntoView({ block: 'nearest' })));

  // A question on a message goes under the message's text by default.
  const underMessage = (msg) => (el) => {
    const m = slk.find(msg)?.el;
    m?.querySelector(':scope > .main').append(el);
    return m || null;
  };

  function end(q) {
    if (current !== q) return;
    current = null;
    q.watch.disconnect();
    q.view.disconnect();
    q.el.remove();
    q.el.classList.remove('ask-open');
    q.host?.classList.remove('asking');
    slk.keyline();
  }

  // widthMoves says whether the window's width is changing. A change of
  // width reaches the page in steps: the resize event, then each media
  // query's change event (which moves the columns), then that frame's
  // observers, and every step lays the question out again. So the width
  // counts as changing from the first step that sees another width until
  // the page has drawn two frames at it; the check then runs once more.
  let width = innerWidth;
  let frames = 0; // frames left until the width is settled
  const frame = () =>
    requestAnimationFrame(() => {
      if (--frames > 0) return frame();
      recheck();
    });
  function widthMoves() {
    if (innerWidth !== width) {
      width = innerWidth;
      if (!frames) frame();
      frames = 2;
    }
    return frames > 0;
  }
  addEventListener('resize', widthMoves);

  // recheck ends the open question once the check fails; changes to the
  // page call it at most once each microtask.
  let queued = false;
  function recheck() {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      const q = current;
      if (!q) return;
      const size = `${innerWidth}x${innerHeight}`;
      const moving = widthMoves();
      if (holds(q)) {
        if (!moving) q.size = size;
        return;
      }
      // The window's width is changing and only where the question is
      // fails the check (a narrower column wraps its words, and the stream
      // keeps its place by a message above): the question is scrolled
      // back into view, as at its open.
      if (moving && stands(q)) {
        show(q);
        if (holds(q)) return;
      }
      end(q);
      // The page's size changed since the question last fitted: the
      // width closed it, as it closes one whose message a narrower page
      // hides (page.js, W7).
      if (q.size !== size) slk.windowMoved();
    });
  }

  // pending is, for each target, the action an answer to it posted,
  // until slk's outcome for it is final, or gone from slk's list once
  // seen there; it is looked at each time the outcomes change. answering is the target whose answer runs now: every
  // answer posts at once, before it waits on anything.
  const pending = new Map(); // target -> { id, seen }
  let answering = null;
  slk.posted((action, res) => {
    const t = answering;
    if (t === null) return;
    pending.set(t, { id: action.id, seen: false });
    res.then((r) => r?.status !== 202 && pending.get(t)?.id === action.id && pending.delete(t));
  });
  function waiting(t) {
    const p = pending.get(t);
    if (!p) return false;
    const o = outcomes.find((x) => x.id === p.id);
    if (o) p.seen = true;
    if (o ? o.state !== 'pending' : p.seen) {
      pending.delete(t);
      return false;
    }
    return true;
  }
  // Each time slk's outcomes change, as the actions' own settles hear.
  const settleAll = slk.settleAll;
  slk.settleAll = function () {
    settleAll.call(this);
    for (const t of [...pending.keys()]) waiting(t);
  };

  function choose(q, a) {
    if (current !== q) return;
    if (!holds(q)) return end(q);
    end(q);
    answering = q.target;
    try {
      a.run();
    } finally {
      answering = null;
    }
  }

  function dismiss(q) {
    if (current !== q) return;
    end(q);
    q.dismiss.run?.();
  }

  const buttons = (q) => [...q.answers, q.dismiss].map((a) => a.button).filter(Boolean)
    .sort((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const answerOf = (q, b) => [...q.answers, q.dismiss].find((a) => a.button === b);

  // hints is the question's key line, from its answers and the focus.
  function hints(q) {
    const on = document.activeElement;
    const out = [];
    for (const a of [...q.answers, q.dismiss]) {
      const keys = a.button && a.button === on ? ['↵'] : a === q.dismiss ? [] : a.key ? [a.key] : [];
      if (keys.length) out.push({ keys, label: a.label, dismisses: a === q.dismiss, run: () => (a === q.dismiss ? dismiss(q) : choose(q, a)) });
    }
    if (q.answers.some((a) => !a.key && a.button && a.button !== on)) {
      const all = buttons(q);
      const next = all[(all.indexOf(on) + 1) % all.length];
      out.push({ keys: ['Tab'], label: answerOf(q, next).label, run: () => slk.cursor(next) });
    }
    // Esc dismisses whichever button has the focus: named last, as in
    // every layer, also while the dismissal shows ↵.
    out.push({ keys: ['Esc'], label: q.dismiss.label, run: () => dismiss(q) });
    return out;
  }

  // marks puts on each button the key that answers it now, as the key
  // line names it: ↵ on the focused one, Esc on the dismissal, else its
  // letter, or none: an empty cap, which keeps the button as wide as with
  // a key (ask.css), so no button moves as the cursor moves.
  function marks(q) {
    const on = document.activeElement;
    for (const a of [...q.answers, q.dismiss]) {
      const b = a.button;
      if (!b) continue;
      const key = b === on ? '↵' : a === q.dismiss ? 'Esc' : a.key || '';
      let k = b.querySelector(':scope > kbd');
      if (!k) {
        k = document.createElement('kbd');
        b.append(' ', k);
      }
      k.textContent = key;
      // The letter that answers it whatever has the cursor (page.js,
      // lettersOf): ↵ shows only while it has it.
      k.dataset.letter = a === q.dismiss ? 'Esc' : a.key || '';
    }
  }

  // moved says the reader has done something since the ask whose token
  // (slk.late) is since: a key, a press, a layer or another question
  // open, or the cursor in a field.
  const moved = (since) => !slk.may(since) || !!slk.top() || inField();

  slk.ask = (spec) => {
    const layer = kinds.get(spec.kind);
    if (!layer) throw new Error(`slk.ask: no kind of question named ${spec.kind}`);
    if (!spec.el) throw new Error('slk.ask: a question needs its element');
    // A question asked on slk's answer opens only if nothing happened
    // since it was asked for, so it never takes a key meant for something
    // else, ends another question, closes a menu or leaves a field; and
    // only on its message, selected and on screen. If it cannot, it says
    // so quietly under the message (missed), and nothing is asked.
    const late = !!spec.since;
    const missed = () => {
      if (late && spec.msg && spec.missed && slk.find(spec.msg)) note(spec.msg.id, '', spec.missed);
      return false;
    };
    if (late && moved(spec.since)) return missed();
    const target = spec.target ?? (spec.msg ? `${spec.kind} ${spec.msg.place} ${spec.msg.id}` : spec.kind);
    if (waiting(target)) {
      if (spec.msg && slk.find(spec.msg)) note(spec.msg.id, '', 'slk is still working on your last answer to this. Ask again once it is done.');
      return false;
    }
    if (current) end(current);
    const q = { ...spec, target, layer, over: layer.over, put: spec.put || (spec.msg && underMessage(spec.msg)), host: null, focusAt: null };
    if (!q.put) throw new Error('slk.ask: a question needs put, or a message to go under');
    // What it asks about is selected and on screen before the question
    // goes in and scrolls into view.
    if (q.msg) {
      const now = slk.find(q.msg);
      const sel = slk.selected();
      if (!now || sel?.id !== q.msg.id || sel.place !== q.msg.place || !onScreen(now.el)) return missed();
    }
    if (q.selected && !q.selected()) return missed();
    q.host = q.put(q.el);
    if (!q.host) return missed();
    q.drawn = q.host.dataset?.drawn;
    current = q;
    q.size = `${innerWidth}x${innerHeight}`;
    q.host.classList.add('asking');
    q.el.classList.add('ask-open');
    q.watch = new MutationObserver(recheck);
    q.watch.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    q.view = new IntersectionObserver(recheck, { threshold: [0, 0.5, 1] });
    q.view.observe(q.el);
    if (q.focus) slk.cursor(q.focus, spec.since, { scroll: false });
    marks(q);
    show(q);
    // Once more after the page has put its columns' scroll back, which it
    // does after the marks go on.
    requestAnimationFrame(() => current === q && show(q));
    if (!holds(q)) {
      end(q);
      return missed();
    }
    if (late) slk.askedOn(spec.since);
    slk.keyline();
    return true;
  };

  // kind declares a kind of question and returns its ask.
  slk.ask.kind = (name, { over } = {}) => {
    const layer = slk.layer({
      name,
      label: 'a question',
      rank: over ? over.rank + 0.5 : slk.rank.question,
      open: () => current?.layer === layer,
      // What it draws (the trap keeps Tab in it), and the message it asks
      // about, which ends it once that is no longer the target (target.js),
      // as its own check below does.
      el: () => (current?.layer === layer ? current.el : null),
      target: () => (current?.layer === layer ? current.msg || null : null),
      close: () => current?.layer === layer && end(current),
      mode: slk.mode({ active: () => current?.layer === layer && !inField(), hints: () => hints(current) }),
    });
    layer.over = over;
    // The keys' place names the question by what it asks about (page.js,
    // partsNow).
    layer.ident = () => (current?.layer === layer ? current.target : '');
    // Which of the kind's questions is open: every question of a kind is
    // this one layer, and a press outside one closes that one, not one
    // the press itself asks (page.js, closesAtClick).
    layer.which = () => (current?.layer === layer ? current : null);
    kinds.set(name, layer);
    return (spec) => slk.ask({ ...spec, kind: name });
  };
  slk.ask.kinds = kinds;
  // onScreen is the check's test that some of an element (share of it,
  // with share) shows, for the marks wait (marks.js), which is no question.
  slk.ask.onScreen = onScreen;
  slk.ask.waiting = waiting;
  // under is where a message's question goes, for a put that does more
  // than place it.
  slk.ask.under = underMessage;
  // current is the open question's kind and answers, for a check to read.
  slk.ask.current = () => current && { kind: current.layer.name, answers: current.answers, dismiss: current.dismiss, el: current.el };
  // end ends the open question if it is of kind, as a dismissal that does
  // nothing.
  slk.ask.end = (kind) => current?.layer.name === kind && end(current);

  // The question stays in the page through slk's redraw while its host
  // does (slk.swap and slk.keyed keep what slk did not change): taken off
  // and put back, it would take out what his button is down on, and the
  // stream's scroll would be pulled back while the content was shorter.
  // A host slk drew anew took the question out with it: it goes back
  // where put says, with the focus where it was.
  slk.marks.push({
    clear() {
      const q = current;
      if (q?.el.isConnected) q.shown = onScreen(q.el, 0.5);
    },
    apply() {
      const q = current;
      if (!q || (q.el.isConnected && q.host?.isConnected && q.host.contains(q.el))) return;
      q.host = q.put(q.el);
      if (!q.host) return end(q);
      q.host.classList.add('asking');
      // The page keeps its place with the question off, so a question at
      // the bottom of its stream would come back below it: one that was
      // on screen is scrolled back into view, as at its open.
      if (q.shown && !onScreen(q.el, 0.5)) show(q);
    },
  });
  // focusAt is the question's button that has the keyboard, kept while the
  // page takes the question off and puts it back.
  document.addEventListener('focusin', (e) => {
    if (!current) return;
    current.focusAt = current.el.contains(e.target) ? e.target : null;
    marks(current);
  });
  document.addEventListener('focusout', (e) => {
    const q = current;
    if (!q || e.relatedTarget || !q.el.contains(e.target)) return;
    // The caps turn now, inside the act that moved the cursor: what each
    // letter acts on is part of the keys' place (page.js, samePlace).
    marks(q);
    // Blurred in place, not taken off with the question and put back.
    queueMicrotask(() => {
      if (q.el.isConnected && e.target.isConnected && !q.el.contains(document.activeElement)) q.focusAt = null;
      if (current === q) marks(q);
    });
  });

  // A pinch zoom moves no box the IntersectionObserver watches.
  for (const type of ['resize', 'scroll']) window.visualViewport?.addEventListener(type, recheck);

  // A click on one of its buttons answers.
  addEventListener('click', (e) => {
    const q = current;
    const b = q && e.target.closest?.('button');
    const a = b && q.el.contains(b) && answerOf(q, b);
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    if (a === q.dismiss) dismiss(q);
    else choose(q, a);
  }, true);

  const moves = { Tab: 1, ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  addEventListener('keydown', (e) => {
    const q = current;
    if (!q || slk.top() !== q.layer || e.isComposing || e.metaKey || inField()) return;
    const all = buttons(q);
    const on = all.indexOf(document.activeElement);
    if (e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key in moves) {
      const d = e.key === 'Tab' && e.shiftKey ? -1 : moves[e.key];
      slk.cursor(all[on < 0 ? (d > 0 ? 0 : all.length - 1) : (on + d + all.length) % all.length]);
      slk.keyline();
      return;
    }
    const onButton = (e.key === 'Enter' || e.key === ' ') && on >= 0;
    const a = onButton ? answerOf(q, all[on]) : q.answers.find((x) => x.key && x.key === e.key);
    // Enter or Space answers with the button that has the cursor only
    // once that button has been still on screen as long as a click on it
    // must be (page.js, slk.keyStill): the Enter that opened the question,
    // pressed twice, answers nothing, and the question stays.
    if (onButton && a && a !== q.dismiss && !slk.keyStill(all[on], e.timeStamp)) {
      slk.toast('The question just opened. Look, then press again.', 'refused');
      return;
    }
    if (a && a !== q.dismiss) choose(q, a);
    else dismiss(q);
    slk.keyline();
  }, true);
})();

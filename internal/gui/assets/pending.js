// The page's one sign that slk took a press and has not answered it yet
// (CLAUDE.md, "Every press shows at once that it was taken"). Every
// request the reader's own key or click sends (slk.post) puts it on what
// he pressed, in the same frame, and it stays until slk says how the
// request ended: slk refusing it or not answering, its outcome done,
// refused or failed, or its outcome lost (page.js, settleLost). It goes
// too when he stops waiting for the request (Esc, page.js giveUpWait).
//
// What he pressed is, the first of these the page shows now:
//
//   - what the sender names (slk.post's on: an element, or a function
//     that finds it now), for a sender whose press lands somewhere else;
//   - the control his press landed on, or the one with the cursor for
//     Enter or Space, unless it is a field (a field's own words say its
//     wait: "Searching…", Send's "Sending");
//   - for Enter or Space, the row the keys are on (the list's row, a
//     layer's row, the selected message);
//   - the message the request names, unless he was typing in a field.
//
// So a press in a layer that closes at once (a picker, a menu) shows on
// the message it was opened for, and a letter key shows on the message
// it acts on. A request with none of them on the page has no sign here:
// for one that moves the keys, the key line names the wait (page.js,
// waitWords).
//
// The sign is aria-busy="true" and the class taken on the thing, which
// gives it the pressed fill (pending.css, --taken) in the press's own
// frame, and the page's turning arc in it. The arc takes the place of the
// thing's icon, or of a list row's glyph, at once. Where it has neither,
// what the arc will replace is drawn dim at once (a reaction's emoji, a
// message's time, a button's label, a link's words) and the arc comes
// after arcAfter ms, so an answer that comes at once flashes no arc: in
// the place of the emoji, the time or the label, or of the first glyph
// of a link's, a mention's or a name's words, which stay dim. It is one
// arc everywhere: one stroke (pending.css), its middle on the middle of
// what it replaces, as wide as that is and arcMost px at most. None of it
// is part of a control's name (slk.identity), and nothing moves: the arc
// takes a place that is there already.
//
// A control that carries the sign takes no second press, and the same
// request on the same message goes once (slk.taking), where slk itself
// would refuse the second (onceTypes, page.js): not for a type slk takes
// again while the first waits, where the keys' own wait is what holds a
// later press back if the request moves them (page.js, admit), and not
// for a control whose next press is another request (a box's Send: its
// sender passes on: null and says the wait in its own words). Every wait has an end: a request that does not
// move the keys (those have Esc) and that slk has not answered after
// answerWithin ms ends here, with words beside what he pressed.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const arcAfter = 150; // ms: a wait shorter than this shows no arc where there is no icon
  const arcMost = 13; // px: the arc's width where what it replaces is wider
  const glyphsFrom = 8; // px: the arc takes the first glyphs of words that are together this wide
  const answerWithin = 10000; // ms: a request slk has not answered by then ends, as an app's button's does (press.js)
  // taken is every request of the reader's slk has not answered, by action
  // id: { same, things, shown, tracked, once }. same names the request
  // without its id; things are what he pressed, most his first; shown
  // says the arc's wait is over; tracked that slk took it and the page
  // follows its outcome (slk.track); once that slk refuses a second one
  // while it waits.
  const taken = new Map();
  // signed is every thing that carries a sign this script put there.
  const signed = new Set();

  // What the arc takes the place of in a thing: its glyph (a list row's,
  // at once, as an icon), its icon (an svg.i of its own, not one of a
  // control inside it), or what it shows first (a reaction's emoji, a
  // message's time).
  const glyphOf = (el) => el.querySelector(':scope > .g');
  const slotOf = (el) => el.querySelector(':scope > .emoji, :scope > time.time');
  const iconOf = (el) => [...el.querySelectorAll('svg.i')].find((i) => (slk.acting(i) || el) === el && i.getClientRects().length) || null;

  function arc(cls) {
    const a = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    a.setAttribute('class', cls);
    // The ring and half its stroke fill the box, so the arc is as wide
    // as its box says.
    a.setAttribute('viewBox', '1.5 1.5 13 13');
    a.setAttribute('aria-hidden', 'true');
    a.innerHTML = '<path d="M8 2.5A5.5 5.5 0 1 0 13.5 8"/>';
    return a;
  }

  // whatOf names a control by what it is, apart from what it says now:
  // its slk.identity without its state (pressed, his) and its label. slk
  // draws a control again with those changed as it takes a press (a
  // reaction becomes his and counts one more, a replies line counts a
  // reply more), and it is still the control he pressed.
  const whatOf = (el) => JSON.stringify(JSON.parse(slk.identity(el) || '[]').slice(0, 7));
  // drawnAs is the one control on the page that is what el was (what, its
  // whatOf while it was on the page), once el is gone; null with none or
  // with more than one.
  function drawnAs(el, what) {
    const all = [...document.querySelectorAll(el.tagName)].filter((x) => whatOf(x) === what);
    return all.length === 1 ? all[0] : null;
  }

  // now is the thing t names, on the page now and in view of the reader's
  // eye (drawn), or null: the element itself, a message drawn again under
  // its id, or the control slk drew again in its place, the same by what
  // it does or, as slk changed that, by what it is. So the sign stays on
  // the control he pressed across slk's draws, and goes to its message
  // only when the control is gone. An element the page put back as
  // another thing is gone too: the edit box is one element, and its Save
  // in the next message he edits is not the Save he pressed.
  function now(t) {
    let el = typeof t.el === 'function' ? t.el() : t.el;
    const other = !!el?.isConnected && t.what !== undefined && whatOf(el) !== t.what;
    if (el && (other || !el.isConnected)) el = t.msg ? document.getElementById(t.msg) : (!other && drawnAgain(el, t.named)) || drawnAs(el, t.what);
    return el?.getClientRects().length ? el : null;
  }
  const thing = (el) => (typeof el === 'function' ? { el } : { el, named: slk.identity(el), what: whatOf(el), msg: el.matches('article.msg') ? el.id : '' });

  // pressed is what the reader pressed to send action, most his first.
  function pressed(action, on) {
    if (on) return [thing(on)];
    const out = [];
    if (slk.inAct()) {
      const aim = act.aim || (act.kind === 'key' ? keyAim : pressAim);
      // Only Enter and Space press what the keys are on; any other key
      // acts on what its request names.
      const presses = act.kind !== 'key' || keyDown?.key === 'Enter' || keyDown?.key === ' ';
      const field = inField(aim?.el);
      // What he types in a field is no press on a thing: the field says
      // its own wait.
      if (act.kind === 'key' && field && keyDown?.key !== 'Enter') return [];
      if (aim?.el && !field && presses) out.push(thing(aim.el));
      if (act.kind === 'key' && presses) {
        const top = slk.top();
        const a = document.activeElement;
        const col = (!top && a !== document.body && columnOf(a)) || (slk.list?.active() ? 'list' : slk.col?.id || '');
        const s = selectedEl(top, col, a);
        const el = s?.list !== undefined ? document.querySelector('#list .kb') : s?.el;
        if (el && !inField(el) && !out.some((t) => t.el === el)) out.push(thing(el));
      }
    }
    const m = action.message && ['m-', 'c-'].map((p) => document.getElementById(p + action.message)).find((el) => el?.matches('article.msg') && slk.place(el) === `${action.team || ''} ${action.channel || ''}/${action.thread || ''}`);
    if (m && !out.some((t) => t.el === m)) out.push(thing(m));
    return out;
  }

  // inkOf is where text, set in the type cs gives, puts its ink beside
  // its start: [left, right] in px, found by drawing it. A glyph's ink is
  // not its room: an emoji's stands left of its room's middle, and a "#"
  // has air on both sides, which is its gap to the next letter.
  const inks = new Map();
  function inkOf(text, cs) {
    const font = slk.canvasFont(cs);
    const key = `${font}\n${text}`;
    if (inks.has(key)) return inks.get(key);
    const [k, w, h, x0] = [4, 96, 48, 24]; // device px to the px, the canvas, the start
    const c = document.createElement('canvas');
    [c.width, c.height] = [w * k, h * k];
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.scale(k, k);
    ctx.font = font;
    ctx.fillText(text, x0, h * 0.7);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let [l, r] = [c.width, -1];
    for (let x = 0; x < c.width; x++) for (let y = 0; y < c.height; y++) if (px[(y * c.width + x) * 4 + 3] > 24) {
      if (x < l) l = x;
      r = x;
      break;
    }
    const ink = r < 0 ? null : [l / k - x0, (r + 1) / k - x0];
    inks.set(key, ink);
    return ink;
  }
  // wordsOf is the box of the words el shows in the line (not of a part
  // of it that is out of the line), or null.
  function wordsOf(el) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      let out = !n.data.trim();
      for (let p = n.parentElement; !out && p !== el; p = p.parentElement) out = getComputedStyle(p).position === 'absolute';
      if (out) continue;
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) [l, t, r, b] = [Math.min(l, q.left), Math.min(t, q.top), Math.max(r, q.right), Math.max(b, q.bottom)];
    }
    return r > l ? { left: l, top: t, width: r - l, height: b - t } : null;
  }
  // roomOf is the box of what the arc replaces in what: an icon's or a
  // glyph column's own box; the ink of an emoji or of first glyphs, as
  // tall as their line; else the words.
  function roomOf(what) {
    if (what.matches('svg, .g')) return what.getBoundingClientRect();
    const words = wordsOf(what) || what.getBoundingClientRect();
    if (!what.matches('.emoji, .taken-first')) return words;
    const ink = inkOf(what.textContent, getComputedStyle(what));
    return ink ? { left: words.left + ink[0], top: words.top, width: ink[1] - ink[0], height: words.height } : words;
  }
  // put puts the arc in holds, its middle on the middle of what it
  // replaces there (what), as wide as that and arcMost px at most.
  function put(what, holds = what) {
    const r = roomOf(what);
    const box = holds.getBoundingClientRect();
    // The arc is placed in what holds it, which must be a positioned box
    // for that; one that is placed some other way already stays.
    if (getComputedStyle(holds).position === 'static') holds.classList.add('taken-holds');
    const a = arc('taken-arc');
    const side = Math.min(arcMost, r.width, r.height);
    a.setAttribute('width', side);
    a.setAttribute('height', side);
    a.style.left = `${r.left + (r.width - side) / 2 - box.left - holds.clientLeft}px`;
    a.style.top = `${r.top + (r.height - side) / 2 - box.top - holds.clientTop}px`;
    holds.append(a);
  }
  // firstGlyphs wraps the first glyph el shows, and the next while their
  // ink is narrower than glyphsFrom px (an "i" alone is no place for an
  // arc), in a span the arc can take the place of, and gives the span;
  // off puts the words back as they were.
  function firstGlyphs(el) {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const at = n.data.search(/\S/);
      if (at < 0) continue;
      const head = at ? n.splitText(at) : n;
      const glyphs = Array.from(head.data);
      const cs = getComputedStyle(el);
      let take = 1;
      for (; take < Math.min(3, glyphs.length); take++) {
        const ink = inkOf(glyphs.slice(0, take).join(''), cs);
        if (ink && ink[1] - ink[0] >= glyphsFrom) break;
      }
      head.splitText(glyphs.slice(0, take).join('').length);
      const span = document.createElement('span');
      span.className = 'taken-first';
      head.before(span);
      span.append(head);
      return span;
    }
    return null;
  }

  // ownOf is the parts of el's sign that match sel, while el carries it:
  // not those of a thing in el that carries a sign of its own (an app's
  // button that waits, in a message a key signed), which keeps them.
  const ownOf = (el, sel) => [...el.querySelectorAll(sel)].filter((x) => !x.classList.contains('taken') && x.parentElement.closest('.taken') === el);

  // sign draws the sign on el: the fill and aria-busy; the arc in the
  // place of its icon or its glyph; else what the arc will replace drawn
  // dim, and the arc itself once shown says the wait is long enough to
  // notice. off takes it off el.
  const sign = {
    on(el, shown = true, place = null) {
      el.classList.add('taken');
      el.setAttribute('aria-busy', 'true');
      if (place === false) return;
      const glyph = !place && glyphOf(el);
      if (glyph) {
        glyph.classList.add('taken-slot');
        return put(glyph);
      }
      const slot = !place && slotOf(el);
      const icon = place || (!slot && iconOf(el));
      if (icon) {
        // The icon keeps its room and is not drawn; the arc is laid on it.
        icon.classList.add('taken-slot');
        return put(icon, icon.parentElement);
      }
      if (slot) {
        slot.classList.add(shown ? 'taken-slot' : 'taken-dim');
        if (shown) put(slot);
        return;
      }
      // A message with no time drawn: the arc at its end.
      if (el.matches('article.msg')) {
        if (!shown) return;
        if (getComputedStyle(el).position === 'static') el.classList.add('taken-holds');
        return el.append(arc('taken-arc at-end'));
      }
      // A button: its label dim, then the arc in its place. Words in a
      // line of text: dim, then the arc in the place of their first glyph.
      const button = el.matches('.btn');
      el.classList.add(button && shown ? 'taken-label' : 'taken-words');
      if (!shown) return;
      if (button) return put(el);
      const first = firstGlyphs(el);
      if (!first) return;
      first.classList.add('taken-slot');
      put(first);
    },
    off(el) {
      const own = ownOf(el, '.taken-arc, .taken-first, .taken-slot, .taken-dim, .taken-holds');
      el.classList.remove('taken', 'taken-once', 'taken-holds', 'taken-words', 'taken-label');
      el.removeAttribute('aria-busy');
      for (const x of own) {
        if (x.matches('.taken-arc')) x.remove();
        else if (x.matches('.taken-first')) {
          const words = x.parentNode;
          x.replaceWith(...x.childNodes);
          words.normalize();
        } else x.classList.remove('taken-slot', 'taken-dim', 'taken-holds');
      }
    },
  };
  // slk.sign is the sign for a sender whose wait ends some other way than
  // with slk's answer (an app's button waits for the app, press.js): it
  // posts with on: null, puts the sign on el with the time of the press
  // (performance.now()) and takes it off itself. place, if given, is the
  // icon of el whose place the arc takes, where that is not its first (a
  // chip whose first icon says its value: session.js), or false for the
  // fill alone.
  slk.sign = {
    on(el, since, place = null) {
      const wait = arcAfter - (performance.now() - since);
      sign.on(el, !(wait > 0), place);
      if (wait > 0 && place === null) setTimeout(() => el.classList.contains('taken') && !el.querySelector('.taken-arc') && (sign.off(el), sign.on(el)), wait);
    },
    off: sign.off,
  };

  // The mark: it comes off before a swap of the messages, so a message
  // compares as slk drew it, and goes back onto what is there after.
  const mark = {
    clear() {
      // Its own signs only: one a sender drew itself (slk.sign) is the
      // sender's to take off.
      for (const el of signed) {
        for (const a of ownOf(el, '.taken-arc')) a.remove();
        sign.off(el);
      }
      signed.clear();
    },
    apply() {
      for (const [id, p] of taken) {
        // A sender that stopped following the request (an edit's save
        // whose outcome slk let go of, edit.js) ended it.
        if (p.tracked && !slk.tracked.has(id)) {
          taken.delete(id);
          continue;
        }
        const el = p.things.map(now).find(Boolean);
        if (!el || el.classList.contains('taken')) continue;
        sign.on(el, p.shown);
        signed.add(el);
        // A control that carries the sign for slk's answer takes no
        // second press (onTaken), where slk would refuse one.
        if (p.once) el.classList.add('taken-once');
      }
    },
  };
  slk.marks.push(mark);

  function draw() {
    mark.clear();
    mark.apply();
  }

  function end(id) {
    if (taken.delete(id)) draw();
  }
  // He stopped waiting for request id (page.js, giveUpWait): its sign
  // goes, and what he pressed takes a press again.
  slk.sign.end = end;
  // The signs drawn again on what carries them now: for a sender that
  // held a second press back (slk.awaits) when that press drew its
  // control again (a click on a button of a message's bar, select.js).
  slk.sign.redraw = draw;
  // unanswered says, beside what he pressed (el), that slk did not answer
  // the press what names: under its message, else in a toast.
  function unanswered(el, what) {
    const msg = el?.closest('article.msg');
    if (msg) note(msg.id, 'failed', `slk did not answer. Check the message before you press ${what} again.`);
    else slk.toast(`slk did not answer. Look at slk before you press ${what} again.`, 'failed');
  }

  slk.posted((action, res, on) => {
    // A type slk names no outcome for (page.js, neverNamed) gets its
    // answer as a part of its own, and its sender says the wait until then.
    // The page's report of what he looks at (look.js) is no request of
    // his, though it can go out inside his press: slk answers it with
    // nothing.
    if (on === null || neverNamed.has(action.type) || action.type === 'look') return;
    if (!on && !slk.inAct()) return;
    const things = pressed(action, on);
    if (!things.length) return;
    const p = { same: JSON.stringify({ ...action, id: '' }), things, shown: false, tracked: false, once: onceTypes.has(action.type) };
    taken.set(action.id, p);
    draw();
    setTimeout(() => {
      p.shown = true;
      if (taken.get(action.id) === p) draw();
    }, arcAfter);
    // slk has not answered the request after answerWithin: the wait ends
    // and says so, naming the key he pressed. One that moves the keys
    // waits on: he stops it with Esc.
    let answered = false;
    const what = slk.inAct() && act.kind === 'key' && keyDown ? keyName(keyDown).replace(/^Enter$/, '↵') : 'that';
    if (!movers.has(action.type)) {
      setTimeout(() => {
        if (answered || taken.get(action.id) !== p) return;
        const el = things.map(now).find(Boolean);
        end(action.id);
        unanswered(el, what);
      }, answerWithin);
    }
    res.then((r) => {
      answered = true;
      if (taken.get(action.id) !== p) return;
      if (r?.status !== 202) return end(action.id);
      p.tracked = true;
      slk.track(action.id, (state) => state !== 'pending' && end(action.id));
    });
  });

  // slk.taking says whether a request like action (its id apart) is one
  // slk has not answered yet: a second press of the same thing sends
  // nothing more (slk.act), where slk would refuse a second (onceTypes).
  slk.taking = (action) => {
    const same = JSON.stringify({ ...action, id: '' });
    return [...taken.values()].some((p) => p.once && p.same === same);
  };

  // slk.awaits says whether a request like action (its id apart) carries
  // the sign: slk has not answered it. For the sender of a type slk takes
  // again (not in onceTypes) whose second press slk would only answer
  // with a refusal of its own: a pin in place, "pinned already"
  // (picker.js, threadstate.js).
  slk.awaits = (action) => {
    const same = JSON.stringify({ ...action, id: '' });
    return [...taken.values()].some((p) => p.same === same);
  };

  // A control that carries the sign takes no second press: the click, and
  // Enter or Space on it, do nothing until slk answers the first.
  const onTaken = (e) => {
    const c = slk.acting(e.target);
    if (!c?.classList.contains('taken-once') || c.matches('article.msg')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener('click', onTaken, true);
  window.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && e.target === slk.acting(e.target) && onTaken(e), true);
})();

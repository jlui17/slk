// Reactions. A reaction under a message is a button: a click adds the
// reader's reaction when they have none and takes it off when they have
// one, through slk's own toggle, and the page shows the change as slk
// shows it, at once, and back again if Slack refuses. r on the selected
// message, or React in its bar, opens the emoji picker under it. slk
// searches for the picker, in the order its own picker lists emoji, so
// the same letters find the same emoji first.

// Its names stay inside this function: every feature's script shares
// the page's global scope.
(() => {
  // reactable: slk takes reactions on msg. A message still being sent and
  // one only the reader sees take none.
  function reactable(msg) {
    return !!msg && !msg.pending && !msg.el.classList.contains('ephemeral');
  }

  slk.action({
    name: 'react',
    label: 'React…',
    hint: 'React',
    key: 'r',
    order: 10,
    group: 'On the selected message',
    icon: '<circle cx="7.5" cy="8.8" r="5.2"/><path d="M5.4 9.8c.5.9 1.2 1.4 2.1 1.4s1.6-.5 2.1-1.4M5.8 7.4h.01M9.2 7.4h.01M13 1.3v3.6M11.2 3.1h3.6"/>',
    applies: reactable,
    run: (msg) => picker.open(msg),
  });

  // toggle has slk add or take off the reader's emoji reaction on msg. Its
  // label words slk.act's note when slk does not answer.
  function toggle(msg, emoji) {
    slk.act({ name: 'react', label: 'React to' }, msg, { emoji });
  }

  for (const col of document.querySelectorAll('.stream-in')) {
    col.addEventListener('click', (e) => {
      const pill = e.target.closest('button.react');
      const msg = pill && slk.message(pill.closest('article.msg'));
      if (reactable(msg)) toggle(msg, pill.dataset.emoji);
    });
  }

  // ---------- The picker ----------

  const picker = (() => {
    const pop = document.createElement('div');
    pop.id = 'emoji-picker';
    pop.hidden = true;
    pop.innerHTML = '<label class="field"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
      + '<input type="text" placeholder="Search emoji" aria-label="Search emoji" autocomplete="off" spellcheck="false"></label>'
      + '<div class="found"></div><div class="picked"></div>';
    // The picker sits in its message's stream, outside every part, so a
    // swap of the messages never touches it or its search field's cursor.
    stream.append(pop);
    const input = pop.querySelector('input');
    const found = pop.querySelector('.found');
    const picked = pop.querySelector('.picked');

    // at is the open picker: the message it reacts to (as slk.message
    // gives it) or the host it picks for (openFor), what slk found for the
    // search, and the emoji the keyboard is on. null when closed.
    let at = null;
    const results = slk.results(input, undefined, { row: () => kb.el() });

    function open(msg) {
      select(msg.el);
      show(msg.el.closest('.stream'), { msg });
    }

    // openFor opens the picker for what is not a message (the status
    // form's emoji, presence.js). host is { anchor, ask(id), pick(emoji),
    // closed() }: the picker opens under anchor, over the page; ask posts
    // the action that has slk feed the list; pick gets the emoji chosen.
    function openFor(host) {
      show(document.body, { host });
    }

    function show(parent, who) {
      parent.append(pop);
      at = { ...who, emoji: [], used: 0, q: null, said: 'Loading emoji…' };
      slk.layerOf(pop, who.msg);
      redrawSelection(); // its message's bar is the only one
      input.value = '';
      pop.hidden = false;
      draw();
      slk.cursor(input, null, { scroll: false });
      place(true);
      slk.keyline();
      ask();
      search();
    }

    function close() {
      if (!at) return;
      const host = at.host;
      at = null;
      slk.layerOf(pop, null);
      redrawSelection();
      pop.hidden = true;
      // The messages may shrink back under a picker that reached past
      // them: that scroll is the page's, and asks for no older messages.
      const stream = pop.parentElement;
      if (stream && !host) slk.keepScroll(stream, stream.scrollTop);
      if (pop.contains(document.activeElement)) document.activeElement.blur();
      results.reset();
      host?.closed();
      slk.keyline();
    }

    // ask has slk feed the emoji part, which reads the reader's emoji
    // history again, as slk's own picker does each time it opens.
    async function ask() {
      const id = newID();
      const res = await (at.host ? at.host.ask(id) : slk.post({ type: 'emoji-list', id, ...slk.target(at.msg) }));
      if (res?.status === 202) {
        slk.track(id, (state, reason) => {
          if (at && (state === 'refused' || state === 'failed')) say(reason);
        });
      } else if (at) {
        say(res?.text || 'slk did not answer. Press Esc and open the picker again.');
      }
    }

    // The emoji part moves each time slk feeds the list: search again. An
    // emptied part means slk let it go (the page reconnected): ask again.
    slk.part('emoji', (html) => {
      if (!at) return;
      if (html.firstElementChild) search();
      else ask();
    });

    async function search() {
      const q = results.ask();
      const res = await fetch(`emoji?q=${encodeURIComponent(q.text)}`, { cache: 'no-store' }).catch(() => null);
      if (!q.fresh() || !at || !res?.ok) return; // no list yet: the emoji part brings it
      const got = await res.json();
      if (!q.fresh() || !at) return;
      // The answer may land in the task of a scroll or a pinch zoom that
      // took the picker's message out of view, before the frame that ends
      // the picker (target.js): it ends here. Drawn, this answer would
      // scroll the keyboard's emoji into view and the message back with
      // it, and the picker would stay open on a message he had left.
      slk.target.settle();
      if (!at) return;
      // slk taking its list again answers the same words: the keyboard
      // stays on its emoji, and the messages do not scroll under it.
      const again = q.text === at.q && at.emoji.length > 0;
      Object.assign(at, { emoji: got.emoji, used: q.text ? 0 : got.used, q: q.text, said: '' });
      draw();
      if (!again) kb.set(found.querySelector('button'), q.since);
      mark();
      q.show();
      // It grew: the messages scroll so all of it shows.
      if (!again) place(true);
    }

    function say(text) {
      at.emoji = [];
      at.said = text;
      draw();
    }

    // draw shows what slk found: with nothing typed, the reader's own
    // emoji under "Often used" and the rest after them.
    function draw() {
      found.replaceChildren();
      picked.replaceChildren();
      const q = at.q || '';
      if (!at.emoji.length) {
        const p = document.createElement('p');
        p.className = 'none';
        p.textContent = at.said || 'No emoji matches. Keep typing, or press Esc.';
        found.append(p);
        return;
      }
      const n = at.emoji.length;
      let sections = [['All emoji', 0, n]];
      if (q) sections = [[`Emoji matching “${q}”`, 0, n]];
      else if (at.used) sections = [['Often used', 0, at.used], ['Other emoji', at.used, n]];
      for (const [label, start, end] of sections) {
        if (start === end) continue;
        const lab = document.createElement('div');
        lab.className = 'lab';
        lab.textContent = label;
        const grid = document.createElement('div');
        grid.className = 'grid';
        for (let i = start; i < end; i++) grid.append(button(at.emoji[i], i));
        found.append(lab, grid);
      }
      mark();
    }

    function button(e, i) {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.title = `:${e.name}:`;
      b.dataset.i = i;
      b.dataset.name = e.name;
      b.append(face(e));
      return b;
    }

    // face is an emoji as slk drew it (its HTML is escaped in Go); a
    // custom one's image loads only when it scrolls into view.
    function face(e) {
      const t = document.createElement('template');
      t.innerHTML = e.html;
      for (const img of t.content.querySelectorAll('img')) img.loading = 'lazy';
      return t.content;
    }

    // kb is the keyboard's emoji, kept by its name (page.js).
    const kb = slk.rows('emoji', () => [...found.querySelectorAll('button')], (b) => b.dataset.name);
    const kbEmoji = () => kb.el()?.dataset.i;

    // mark shows the keyboard's emoji and names it under the grid. The
    // name goes in before the emoji scrolls into view: draw() empties it,
    // and a scroll with the picker that much shorter has the browser pull
    // the messages back, cutting off the picker's foot.
    function mark() {
      const b = kb.mark();
      const e = b && at.emoji[b.dataset.i];
      if (e) {
        const name = document.createElement('span');
        name.textContent = `:${e.name}:`;
        const glyph = document.createElement('span');
        glyph.className = 'e';
        glyph.append(face(e));
        picked.replaceChildren(glyph, name);
      } else picked.replaceChildren();
      slk.ownScroll(b, (e) => e.scrollIntoView({ block: 'nearest' }));
    }

    // step moves d emoji on, in the grid's order.
    function step(d) {
      kb.move(d);
      mark();
    }

    // row moves to the emoji in the next row down (dir 1) or up (-1)
    // nearest the one the keyboard is on: "Often used" can end in a short
    // row, so rows are read from where the buttons sit.
    function row(dir) {
      const cur = kb.el()?.getBoundingClientRect();
      if (!cur) return step(dir);
      let best = null;
      for (const b of found.querySelectorAll('button')) {
        const r = b.getBoundingClientRect();
        if (dir * (r.top - cur.top) < 1) continue;
        const score = [Math.abs(r.top - cur.top), Math.abs(r.left - cur.left)];
        if (!best || score[0] < best.score[0] - 1 || (Math.abs(score[0] - best.score[0]) < 1 && score[1] < best.score[1])) best = { b, score };
      }
      if (best) {
        kb.set(best.b);
        mark();
      }
    }

    // pick reacts with the keyboard's emoji (or emoji i) and closes.
    function pick(i = kbEmoji()) {
      const e = results.ready() && at?.emoji[i];
      if (!e) return;
      const { msg, host } = at;
      close();
      if (host) host.pick(e);
      else toggle(msg, e.react);
    }

    input.addEventListener('input', () => search());
    // The keys follow slk's picker: the arrows (and Ctrl+N, Ctrl+P, one
    // emoji at a time, as in slk's list) move, Enter reacts, Esc closes.
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
      const act = {
        ArrowLeft: () => step(-1),
        ArrowRight: () => step(1),
        'Ctrl+p': () => step(-1),
        'Ctrl+n': () => step(1),
        ArrowUp: () => row(-1),
        ArrowDown: () => row(1),
        Enter: () => pick(),
        Escape: close,
      }[k];
      if (!act) return;
      e.preventDefault();
      act();
    });
    // The search field keeps the cursor while the mouse picks.
    pop.addEventListener('mousedown', (e) => {
      if (e.target !== input) e.preventDefault();
    });
    found.addEventListener('mouseover', (e) => {
      const b = e.target.closest('button');
      if (b && b !== kb.el() && slk.pointerMoved()) {
        kb.set(b);
        mark();
      }
    });
    found.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b) pick(Number(b.dataset.i));
    });

    // The picker opens under its message, at the message's right edge
    // (slk.placeLayer, target.js), with scroll the messages scrolled to
    // show it. It follows the message through every swap, and closes once
    // its message is no longer the target (target.js).
    function place(scroll = false) {
      if (at.host) {
        // Over the page, under its anchor, or over it where the window
        // ends first.
        const a = at.host.anchor;
        if (!a.getClientRects().length) return close();
        slk.placeLayer(layer, { beside: a });
        if (scroll) slk.ownScroll(pop, (p) => p.scrollIntoView({ block: 'nearest' }));
        return;
      }
      const m = slk.find(at.msg)?.el.getBoundingClientRect();
      if (m) slk.placeLayer(layer, { hang: m.bottom + 12, right: m.right, scroll });
    }
    slk.marks.push({ clear() {}, apply() { if (at) place(); } });
    addEventListener('resize', () => requestAnimationFrame(() => at && place()));

    // Its keys are its field's; with the cursor out of the field, no key
    // reaches what is under it.
    const layer = slk.layer({ name: 'react', row: () => kb.el(), label: 'the emoji picker', rank: slk.rank.menu, open: () => !!at, el: () => pop, target: () => at?.msg, close, place: () => place() });
    slk.keepField(layer, pop, input, close);
    slk.mode({
      active: () => !!at && document.activeElement === input,
      hints: () => [
        { keys: ['←', '→', '↑', '↓'], label: 'Move' },
        { keys: ['↵'], label: at?.host ? 'Pick' : 'React', run: () => pick() },
        { keys: ['Esc'], label: 'Close', run: close },
      ],
    });

    return { open, openFor };
  })();
  slk.pickEmoji = picker.openFor;
})();

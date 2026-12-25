// The message's More menu, and the less common actions on a message
// that it lists. More in the selected message's bar, or M, opens one
// list under the message: copy its text (y), its link (Y), or a code
// block or URL in it (c); open a link of it in a second slk, in a new
// herdr tab (O) or pane (Alt+O); who reacted (L); view its images (v),
// download its files (d), load images slk holds back (I); mark unread
// (U); and, apart under "Cannot be undone", forward it (F) and remove a link
// preview from your own message (x). Every key works on the selected
// message without the menu too, where slk has that key. Copy link is on
// the bar as well, as the design has it.
//
// slk does each through its own code for the key. The page asks slk what
// the menu offers for the message (message-more): the pieces c copies,
// the links O and Alt+O open, who reacted, the previews x removes, each
// read as the key reads it. A copy goes through slk's own copy, and slk
// gives the page what it copied, which the page puts on the browser's
// clipboard (slk.copy, copy.js): it says "Copied", in a toast
// (toasts.js), only once that write is done.
//
// Its names stay inside this function: every feature's script shares
// the page's global scope.
(() => {
  // usable: a message the menu acts on. One slk is still sending has no
  // menu, as it has no other action.
  const usable = (msg) => !!msg && !msg.pending;

  // ---------- Asking slk ----------

  // waiting is the message-more actions the page waits on, by id.
  const waiting = new Map(); // id -> { resolve, reject }

  // info asks slk what the menu offers for msg, and calls got with its
  // answer, or why with the reason slk gave none. got runs inside the
  // apply of slk's answer, so what it opens is part of that answer.
  function info(msg, got, why) {
    const id = newID();
    waiting.set(id, { resolve: got, reject: why });
    slk.post({ type: 'message-more', id, ...slk.target(msg) }).then((res) => {
      if (res?.status !== 202) {
        if (waiting.delete(id)) why(res?.text || 'slk did not answer. Try again.');
        return;
      }
      slk.track(id, (state, reason) => {
        if (state !== 'refused' && state !== 'failed') return;
        waiting.get(id)?.reject(reason);
        waiting.delete(id);
      });
    });
  }

  // The more part is slk's answer to one page's message-more: only the
  // page that asked uses it.
  // since is the token of the message-more a more part answers
  // (slk.late): what a key opens on that answer opens with it.
  const late = slk.late('more', { asks: ['message-more'] });
  slk.part('more', (html) => {
    const d = html.firstElementChild;
    if (!d) return;
    const list = (cls) => [...d.querySelector(`ul.${cls}`).children];
    const reacted = () => list('reacted').map((li) => ({ emoji: li.dataset.emoji, count: Number(li.dataset.count), names: [...li.children].map((i) => i.textContent) }));
    const w = waiting.get(d.dataset.id);
    if (!w) {
      // slk sends its answer again when Slack says who a reactor is, one
      // it had listed by id: the open menu made from that answer takes
      // the names, its rows where they were.
      if (at?.got?.id !== d.dataset.id) return;
      at.got.reacted = reacted();
      if (at.view === 'reacted') pop.querySelectorAll('.more-reacted').forEach((row, i) => row.replaceWith(reactedRow(at.got.reacted[i])));
      return;
    }
    waiting.delete(d.dataset.id);
    w.resolve({
      id: d.dataset.id,
      since: late.of(d.dataset.id),
      pieces: d.dataset.pieces,
      own: d.dataset.own === 'true',
      tab: d.dataset.tab === 'true',
      pane: d.dataset.pane === 'true',
      piece: list('pieces').map((li) => ({ code: li.dataset.kind === 'code', label: li.textContent, text: li.dataset.text, detail: li.dataset.detail })),
      links: list('links').map((li) => ({ url: li.dataset.url, where: li.textContent })),
      reacted: reacted(),
      previews: list('previews').map((li) => ({ id: Number(li.dataset.preview), url: li.dataset.url, label: li.textContent })),
    });
  });

  // ---------- Saying what happened ----------

  // tell puts words under msg: where an action on it stands, or why it
  // did nothing.
  const tell = (msg, kind, text) => note(msg.id, kind, text);
  // did says that an action on msg is done, in a toast (toasts.js): what
  // was said under msg goes.
  function did(msg, text) {
    notes.delete(msg.id);
    redraw();
    slk.toast(text, 'done');
  }

  // send posts one action on msg and has done(state, reason) hear where
  // it stands until slk settles it.
  async function send(type, msg, fields, done) {
    const id = newID();
    // Inside withInfo the reader's key is behind it, answered: its token.
    const res = await slk.post({ type, id, ...slk.target(msg), ...fields }, { since: answering });
    if (res?.status !== 202) {
      done('failed', res?.text || 'slk did not answer. Check the message, then try again.');
      return;
    }
    slk.track(id, (state, reason, copied) => state !== 'pending' && done(state, reason, copied));
  }

  // ---------- The actions ----------

  // copy has slk copy what (text, link or piece) from msg, and puts what
  // slk copied on the browser's clipboard: the write starts here, in his
  // press, and waits for slk's answer.
  function copy(msg, what, fields = {}, said = 'Copied') {
    if (what === 'link') tell(msg, 'busy', 'Getting the link from Slack…');
    const text = Promise.withResolvers();
    const written = slk.copy(text.promise);
    send('copy', msg, { what, ...fields }, async (state, reason, copied) => {
      if (state !== 'done') {
        text.reject();
        return tell(msg, state, reason);
      }
      text.resolve(copied);
      const why = await written;
      if (why) tell(msg, 'refused', `Not copied: the browser refused (${why}). It is in the key line below to copy by hand.`);
      else did(msg, said);
    });
  }
  const copyText = (msg) => copy(msg, 'text', {}, 'Copied the text');
  const copyLink = (msg) => copy(msg, 'link', {}, 'Copied the link to this message');
  function copyPiece(msg, got, i) {
    const p = got.piece[i];
    copy(msg, 'piece', { piece: i, pieces: got.pieces }, p.code ? 'Copied the code block' : 'Copied the URL');
  }

  const where = { tab: 'a new herdr tab', pane: 'a new herdr pane to the right' };
  function openIn(msg, link, into) {
    send('open-link-in', msg, { url: link.url, in: into }, (state, reason) => {
      if (state === 'done') did(msg, `Opened ${link.where} in ${where[into]}`);
      else tell(msg, state, reason);
    });
  }

  function removePreview(msg, p) {
    tell(msg, 'busy', 'Removing the preview…');
    send('remove-preview', msg, { preview: p.id, url: p.url }, (state, reason) => {
      if (state === 'done') did(msg, 'Preview removed. It goes once Slack sends the message again.');
      else tell(msg, state, reason);
    });
  }

  // ---------- The menu ----------

  const pop = document.createElement('div');
  pop.id = 'more-menu';
  pop.hidden = true;
  pop.setAttribute('role', 'menu');
  pop.setAttribute('aria-label', 'More actions');
  stream.append(pop);

  // at is the open menu: the message it acts on, slk's answer once it
  // came, the view it shows (main, pieces, tab, pane, reacted, previews)
  // and whether its rows were drawn (listed). null when closed.
  let at = null;

  function open(msg, view = 'main') {
    close();
    select(msg.el);
    msg.el.closest('.stream').append(pop);
    at = { msg, got: null, view, listed: false, said: 'Asking slk…' };
    slk.layerOf(pop, msg);
    redrawSelection(); // its message's bar is the only one
    pop.hidden = false;
    draw();
    place();
    slk.cursor(pop, null, { scroll: false });
    slk.keyline();
    const mine = at;
    const done = () => {
      if (at !== mine) return;
      draw();
      place(true);
    };
    info(
      msg,
      (got) => ((mine.got = got), done()),
      (why) => ((mine.said = String(why)), done()),
    );
  }

  function close() {
    if (!at) return;
    at = null;
    slk.layerOf(pop, null);
    redrawSelection();
    pop.hidden = true;
    const s = pop.parentElement;
    if (s) slk.keepScroll(s, s.scrollTop);
    if (pop.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  // rows is what the open menu's view lists: { label, sub, key, run,
  // apart } each, or a { head } line. An apart row is one that cannot be
  // undone: it sits under the others, after a rule.
  function rows() {
    const { msg, got } = at;
    const n = (k) => got[k].length;
    switch (at.view) {
      case 'pieces':
        return [{ head: 'Copy from this message' }, ...got.piece.map((p, i) => ({
          label: p.code ? `${p.label} · ${p.detail}` : (p.label || 'URL'), sub: p.text, key: i < 9 ? String(i + 1) : '', run: () => copyPiece(msg, got, i),
        }))];
      case 'tab':
      case 'pane':
        return [{ head: `Open in ${where[at.view]}` }, ...got.links.map((l, i) => ({
          label: l.where, sub: l.url, key: i < 9 ? String(i + 1) : '', run: () => openIn(msg, l, at.view),
        }))];
      case 'reacted':
        return [{ head: 'Who reacted' }, ...got.reacted.map((r) => ({ reacted: r }))];
      case 'previews':
        return [{ head: 'Remove which preview?' }, ...got.previews.map((p, i) => ({
          label: p.label, sub: p.label === p.url ? '' : p.url, key: i < 9 ? String(i + 1) : '', run: () => asker.ask(msg, p),
        }))];
      case 'run':
        return slk.foldrules.runMore(document.getElementById(at.run));
    }
    // A message one of the reader's rules matches says which, and lists
    // what to do about the rule, ahead of its own rows (foldrules.js).
    const fold = slk.foldrules.more(msg);
    const out = [
      ...(fold.says ? [{ says: fold.says }, ...fold.rows.map((r) => ({ ...r, rule: true }))] : []),
      { label: 'Copy text', key: 'y', run: () => copyText(msg) },
      { label: 'Copy link', key: 'Y', run: () => copyLink(msg) },
    ];
    if (n('piece')) out.push({ label: piecesLabel(got.piece), key: 'c', run: () => pieces(msg, got) });
    if (n('links')) {
      const one = n('links') === 1 ? got.links[0].where : 'a link';
      const more = n('links') === 1 ? '' : '…';
      const sub = 'Starts a second slk there';
      if (got.tab) out.push({ label: `Open ${one} in a new herdr tab${more}`, sub, key: 'O', run: () => herdr(msg, got, 'tab') });
      if (got.pane) out.push({ label: `Open ${one} in a herdr pane to the right${more}`, sub, key: 'Alt+O', run: () => herdr(msg, got, 'pane') });
    }
    if (n('reacted')) out.push({ label: 'Who reacted', key: 'L', run: () => show('reacted') });
    // The other scripts' actions on the message that have no button on
    // the bar: its files (files.js, viewer.js) and Mark unread.
    for (const name of ['view-image', 'download', 'load-images', 'mark-unread']) {
      const a = slk.actions.find((x) => x.name === name);
      if (a?.applies(msg)) out.push({ label: a.label, key: a.key, run: () => slk.runAction(a) });
    }
    out.push({ label: 'Message shortcuts…', key: '.', run: () => slk.shortcuts.open(msg) }); // shortcuts.js
    out.push(...(fold.own || []));
    out.push({ label: 'Forward…', key: 'F', apart: true, run: () => slk.forward.open(msg) });
    if (got.own && n('previews')) out.push({ label: n('previews') === 1 ? 'Remove link preview…' : 'Remove a link preview…', key: 'x', apart: true, run: () => previews(msg, { ...got, since: null }) }); // the row's press is the act: it asks at once
    return out;
  }

  function piecesLabel(ps) {
    const code = ps.filter((p) => p.code).length;
    if (ps.length === 1) return code ? 'Copy the code block' : 'Copy the URL in it';
    if (code === ps.length) return 'Copy a code block…';
    if (!code) return 'Copy a URL from it…';
    return 'Copy a code block or URL…';
  }

  // show moves the open menu to another view, its first row on the
  // keyboard.
  function show(view) {
    at.view = view;
    at.listed = false;
    draw();
    place(true);
  }

  function draw() {
    pop.replaceChildren();
    if (!at.got) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = at.said;
      pop.append(p);
      return;
    }
    if (at.view !== 'main' && at.view !== 'run') {
      const back = document.createElement('button');
      back.type = 'button';
      back.tabIndex = -1;
      back.className = 'more-back';
      back.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5"/></svg><span></span>';
      back.querySelector('span').textContent = rows()[0].head;
      back.addEventListener('click', () => show('main'));
      pop.append(back);
    }
    let apart = false;
    let ofRule = false;
    for (const r of rows()) {
      if (r.head) continue;
      if (r.says) {
        pop.append(r.says);
        continue;
      }
      // A rule under the rule's rows parts them from the message's own.
      if (ofRule && !r.rule) pop.append(Object.assign(document.createElement('div'), { className: 'more-sep' }));
      ofRule = !!r.rule;
      if (r.reacted) {
        pop.append(reactedRow(r.reacted));
        continue;
      }
      if (r.apart && !apart) {
        apart = true;
        const rule = document.createElement('div');
        rule.className = 'more-apart';
        rule.textContent = 'Cannot be undone';
        pop.append(rule);
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = r.apart ? 'more-row apart' : 'more-row';
      b.setAttribute('role', 'menuitem');
      b.dataset.k = `${r.label}\n${r.sub || ''}`;
      const text = document.createElement('span');
      text.className = 'txt';
      const lab = document.createElement('span');
      lab.className = 'lab';
      lab.textContent = r.label;
      text.append(lab);
      if (r.sub) {
        const sub = document.createElement('span');
        sub.className = 'sub';
        sub.textContent = r.sub;
        text.append(sub);
      }
      b.append(text);
      if (r.key) b.append(slk.keyCap(r.key));
      b.addEventListener('click', (e) => run(r, e));
      pop.append(b);
    }
    // The keyboard starts on the view's first row: a menu just opened
    // lets go of the row it had when it last closed.
    if (!at.listed && buttons().length) {
      at.listed = true;
      kb.set(null);
      kb.set(buttons()[0]);
    }
    mark();
  }

  // reactedRow is one emoji and who reacted with it, the emoji as the
  // message's own reaction draws it.
  function reactedRow(r) {
    const row = document.createElement('div');
    row.className = 'more-reacted';
    const e = document.createElement('span');
    e.className = 'emoji';
    const face = slk.find(at.msg)?.el.querySelector(`.reacts button.react[data-emoji="${CSS.escape(r.emoji)}"] .emoji`);
    if (face) e.append(...[...face.childNodes].map((c) => c.cloneNode(true)));
    else {
      e.classList.add('named');
      e.textContent = `:${r.emoji}:`;
    }
    const who = document.createElement('span');
    who.className = 'who-reacted';
    const others = r.count - r.names.length;
    who.textContent = r.names.join(', ') + (others > 0 ? `, and ${others} more` : '');
    row.title = `:${r.emoji}:`;
    row.append(e, who);
    return row;
  }

  function buttons() {
    return [...pop.querySelectorAll('.more-row')];
  }
  // kb is the keyboard's row, kept by its label and the line under it (page.js).
  const kb = slk.rows('more', buttons, (b) => b.dataset.k, { wrap: true });

  function mark() {
    slk.ownScroll(kb.mark(), (m) => m.scrollIntoView({ block: 'nearest' }));
  }

  // run closes the menu and does what row r does, unless it opens
  // another view of the menu. The row gets the click that ran it (Enter
  // clicks the cursor's row), and nothing when its letter ran it.
  function run(r, click) {
    const view = at.view;
    r.run(click);
    if (at && at.view === view) close();
    slk.keyline();
  }

  // The key rows of the main view: each row's key does it at once.
  function rowByKey(k) {
    return rows().find((r) => !r.head && r.key && r.key === k);
  }

  // The menu takes the keys while it is open: the arrows (or j and k)
  // move (in Who reacted, scroll), Enter does the row, a row's key does it at once, Esc closes it
  // (or goes back from a list), ← goes back. Any other key closes it and
  // does nothing else, so no key acts under it.
  document.addEventListener('keydown', (e) => {
    if (slk.top() !== menuLayer || e.isComposing || e.metaKey || inField()) return;
    const k = e.altKey ? (e.code === 'KeyO' ? 'Alt+O' : '') : e.key;
    const stop = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const step = e.ctrlKey ? undefined : { ArrowDown: 1, j: 1, Tab: e.shiftKey ? -1 : 1, ArrowUp: -1, k: -1 }[k];
    if (e.ctrlKey) {
      stop();
      close();
    } else if (step !== undefined && at.view === 'reacted' && k !== 'Tab') {
      // Who reacted has nothing to choose: the arrows scroll it.
      stop();
      slk.ownScroll(pop, (p) => p.scrollBy({ top: step * 40 }));
    } else if (step !== undefined) {
      stop();
      kb.move(step);
      mark();
    } else if (k === 'Enter') {
      stop();
      kb.el()?.click();
    } else if (k === 'Escape' || k === 'ArrowLeft' || k === 'h') {
      stop();
      if (at.view !== 'main' && at.view !== 'run' && at.got) show('main');
      else if (k === 'Escape') close();
    } else if (at.got && rowByKey(k)) {
      stop();
      run(rowByKey(k));
    } else {
      stop();
      close();
    }
  }, true);
  pop.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.more-row');
    if (b && slk.pointerMoved()) kb.set(b);
  });
  pop.tabIndex = -1;

  // The menu opens under its message's bar and the author's name, at the
  // message's right edge, so it covers neither (slk.placeLayer, target.js),
  // with scroll the messages scrolled to show it. It follows the message
  // through every swap; it closes once its message is no longer the
  // target (target.js).
  function place(scroll = false) {
    if (at.run) {
      // Under its run's line, at the line's right edge.
      const line = document.getElementById(at.run)?.getBoundingClientRect();
      if (line) slk.placeLayer(menuLayer, { hang: line.bottom + 4, right: line.right, scroll });
      return;
    }
    const el = slk.find(at.msg)?.el;
    if (!el) return;
    const m = el.getBoundingClientRect();
    const under = [el.querySelector(':scope > .acts'), el.querySelector(':scope > .main > .who')]
      .map((e) => e?.getBoundingClientRect().bottom || 0);
    slk.placeLayer(menuLayer, { hang: Math.max(m.top + 14, ...under) + 4, right: m.right, scroll });
  }
  slk.marks.push({
    clear() {},
    apply() {
      // A run's line that is gone (its rule off, its messages shown)
      // takes its menu with it.
      if (at?.run && !document.getElementById(at.run)) close();
      else if (at) place();
    },
  });
  // After the frame has followed the new width (page.js's media queries).
  addEventListener('resize', () => requestAnimationFrame(() => at && place()));

  const menuLayer = slk.layer({ name: 'more', row: () => kb.el(), label: 'the More menu', rank: slk.rank.menu, open: () => !!at, el: () => pop, repeats: ['j', 'k'], target: () => at?.msg, close, place: () => place() });

  // openRun opens the menu for a run's line of folded messages
  // (foldrules.js), which is several messages and no message: it lists
  // the rule's rows alone, and asks slk nothing.
  function openRun(line) {
    close();
    if (!select(line)) return;
    line.closest('.stream').append(pop);
    at = { msg: null, run: line.id, got: {}, view: 'run', listed: false };
    pop.dataset.of = line.id;
    redrawSelection();
    pop.hidden = false;
    draw();
    place();
    slk.cursor(pop, null, { scroll: false });
    slk.keyline();
  }
  for (const col of [thread, channel]) {
    col.addEventListener('click', (e) => {
      const b = e.target.closest('.fm-more');
      if (b) (at?.run === b.parentElement.id ? close : openRun)(b.parentElement);
    });
  }
  menuLayer.mode = slk.mode({
    active: () => !!at,
    hints: () => [
      { keys: ['↑', '↓'], label: at.view === 'reacted' ? 'Scroll' : 'Move' },
      // Who reacted lists people, with nothing to choose.
      ...(at.view === 'reacted' ? [] : [{ keys: ['↵'], label: 'Choose', run: () => kb.el()?.click() }]),
      { keys: ['Esc'], label: at.view === 'main' || at.view === 'run' ? 'Close' : 'Back', run: () => (at.view === 'main' || at.view === 'run' ? close() : show('main')) },
    ],
  });

  // ---------- The keys on the selected message ----------

  // withInfo runs fn(msg, got) once slk said what the menu offers for
  // msg, if msg is still the target and the reader did nothing since key
  // asked (got.since: what fn opens would take the keys from what the
  // reader went on to), or says under msg why it could not. What fn opens
  // takes the cursor with that token (answering).
  let answering = null;
  function withInfo(msg, fn, key) {
    info(
      msg,
      (got) => {
        const now = slk.find(msg);
        if (!slk.target.is(msg) || !slk.may(got.since) || (slk.top() && slk.top() !== got.since.top)) return now && tell(now, '', missed(key));
        answering = got.since;
        try {
          fn(now, got);
        } finally {
          answering = null;
        }
      },
      (why) => tell(msg, 'refused', String(why)),
    );
  }

  // pieces is c: one piece is copied at once, several are listed.
  function pieces(msg, got) {
    if (!got.piece.length) return tell(msg, 'refused', 'Nothing to copy in this message: it has no code block or URL.');
    if (got.piece.length === 1) return copyPiece(msg, got, 0);
    openWith(msg, got, 'pieces');
  }

  // herdr is O (tab) or Alt+O (pane): one link opens at once, several are
  // listed.
  function herdr(msg, got, into) {
    if (!got[into]) return tell(msg, 'refused', `slk is not running inside herdr, so it cannot open a herdr ${into}.`);
    if (!got.links.length) return tell(msg, 'refused', 'No link in this message opens in slk.');
    if (got.links.length === 1) return openIn(msg, got.links[0], into);
    openWith(msg, got, into);
  }

  // previews is x: one preview asks at once, several are listed first.
  // The question opens with the token of x's ask (got.since), for the
  // answer of slk's that comes after: if the reader did something since,
  // nothing opens (slk.ask).
  function previews(msg, got) {
    if (!got.own) return tell(msg, 'refused', 'You can only remove previews from your own messages.');
    if (!got.previews.length) return tell(msg, 'refused', 'This message has no link preview.');
    if (got.previews.length === 1) return asker.ask(msg, got.previews[0], got.since);
    openWith(msg, got, 'previews');
  }
  // missed is the note under a message whose key's answer came after the
  // reader went on.
  const missed = (key) => `You went on before slk answered, so nothing was done. Press ${key} to ask again.`;

  // openWith opens the menu on view with slk's answer already in hand.
  function openWith(msg, got, view) {
    close();
    select(msg.el, answering);
    msg.el.closest('.stream').append(pop);
    at = { msg, got, view, listed: false };
    slk.layerOf(pop, msg);
    redrawSelection();
    pop.hidden = false;
    draw();
    slk.cursor(pop, answering, { scroll: false });
    place(true);
    slk.keyline();
  }

  const group = 'On the selected message';
  slk.action({
    name: 'copy',
    label: 'Copy link',
    key: 'Y',
    order: 75,
    group,
    icon: '<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.4-2.4a2.6 2.6 0 0 0-3.7-3.7l-.9.9"/><path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.1 9.2a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/>',
    applies: usable,
    run: copyLink,
  });
  slk.action({
    name: 'more',
    label: 'More for this message…',
    hint: 'More',
    key: 'M',
    order: 80,
    // In the key line it comes right after Reply: it reaches every action
    // after it, so a narrow line drops those first.
    line: 25,
    group,
    icon: '<circle cx="3.5" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12.5" cy="8" r=".9"/>',
    applies: usable,
    run: (msg) => (at?.msg?.id === msg.id ? close() : open(msg)),
  });
  slk.action({
    name: 'more-of-run',
    // All keys has one line for M: the label is the message's.
    label: 'More for this message…',
    inActions: () => 'More for these folded messages…',
    hint: 'More',
    key: 'M',
    order: 80,
    line: 25,
    group,
    applies: (msg) => !msg && !!slk.foldrules.runAt(),
    run: () => openRun(slk.foldrules.runAt()),
  });

  // key registers a key of slk's that acts on the selected message
  // without the menu. It does nothing while the keyboard is in the list.
  function key(keys, label, fn) {
    const applies = () => usable(slk.target.message()) && !slk.list?.active();
    slk.key(keys, () => applies() && fn(slk.target.message()), { label, group, applies });
  }
  key('y', 'Copy text', copyText);
  key('C', 'Copy link', copyLink);
  key('c', 'Copy code block or URL', (msg) => withInfo(msg, pieces, 'c'));
  key('O', 'Open link in herdr tab', (msg) => withInfo(msg, (m, got) => herdr(m, got, 'tab'), 'O'));
  // page.js leaves every key with Alt to the browser: Alt+O is caught
  // here, and registered for All keys and the list of actions.
  key('Alt+O', 'Open link in herdr pane', (msg) => withInfo(msg, (m, got) => herdr(m, got, 'pane'), 'Alt+O'));
  document.addEventListener('keydown', (e) => {
    if (slk.top() || e.isComposing || e.defaultPrevented || inField() || !e.altKey || e.ctrlKey || e.metaKey || e.code !== 'KeyO') return;
    const msg = slk.target.message();
    if (!usable(msg) || slk.list?.active()) return;
    e.preventDefault();
    withInfo(msg, (m, got) => herdr(m, got, 'pane'), 'Alt+O');
  });
  key('L', 'Show who reacted', (msg) => withInfo(msg, (m, got) => got.reacted.length && openWith(m, got, 'reacted'), 'L'));
  key('F', 'Forward…', (msg) => slk.forward.open(msg));
  key('x', 'Remove a link preview…', (msg) => withInfo(msg, previews, 'x')); // it asks which, or whether, first

  // ---------- Removing a link preview: the question ----------

  // asker asks under the message before a preview goes, as x's prompt
  // does in slk: Remove has the keyboard, Enter or y removes, Esc, n or
  // any other key keeps.
  const asker = (() => {
    const el = document.createElement('div');
    el.className = 'notice ask-preview';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-label', 'Remove this preview?');
    el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>'
      + '<span class="txt"><b>Remove the preview of <span class="what"></span>?</b> It goes for everyone and cannot be brought back.</span>'
      + '<span class="do"><button type="button" class="btn main yes">Remove <kbd>↵</kbd></button>'
      + '<button type="button" class="btn no">Keep <kbd>Esc</kbd></button></span>';
    const yes = el.querySelector('.yes');
    const no = el.querySelector('.no');
    const ask = slk.ask.kind('remove-preview');
    return {
      // since: x asked slk first (previews); a row of the open menu
      // asks at once, and closes the menu.
      ask(msg, preview, since) {
        if (!since) close();
        el.querySelector('.what').textContent = `“${preview.label}”`;
        notes.delete(msg.id);
        redraw();
        ask({
          msg, el, focus: yes, since, missed: missed('x'),
          answers: [{ key: 'y', label: 'Remove', button: yes, sends: 'remove-preview', run: () => removePreview(msg, preview) }],
          dismiss: { label: 'Keep', button: no },
        });
      },
    };
  })();
})();

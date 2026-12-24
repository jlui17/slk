// People: a person's card, and New message.
//
// The card: a click on an @person mention or on a message's author, Enter
// on a mention the cursor is on, or K on the selected message (its
// author, as K in slk) opens the card slk's K shows, over the page: the
// name, presence, handle, title, huddle, status and local time, from the
// profile part. Its buttons: Message (m) opens the direct message with
// the person, Open in Slack (o) opens their profile in Slack in a new
// tab, Copy email (e) and Copy huddle link (c) copy through slk's copy,
// as e and c do on slk's card, and onto the browser's clipboard (slk.copy):
// the email the card shows, the huddle link slk gives. Esc, q or K closes it.
//
// New message: the pencil at the right of the list's header, or Ctrl+N
// as in slk, opens a picker of the people slk's Ctrl+N picker offers,
// ranked by its filter. Enter opens the direct message with the row the
// keyboard is on, as in slk. Tab, or a click, picks a row and picks it
// off again, for a group message; with two or more picked, Enter goes to
// the Open button, which names them by slk's own names, and only that
// button opens the group. Backspace in an empty field drops the last
// pick. slk opens the conversation through its own picker's call and
// switches to it, unless the terminal is busy when Slack answers.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // team is the workspace the page shows.
  const team = () => document.querySelector('#list .ls')?.dataset.team || slk.target().team;
  const inWorkspace = (t) => ({ team: t, channel: '', thread: '', message: '' });

  // panelOf makes a shade with a panel in Jump's look, under a class of
  // its own so nothing that finds Jump's finds it.
  function panelOf(cls, label, inner) {
    const shade = document.createElement('div');
    shade.className = `people-shade ${cls}`;
    shade.hidden = true;
    shade.innerHTML = `<div class="jump-panel" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1">${inner}</div>`;
    document.body.append(shade);
    return [shade, shade.querySelector('.jump-panel')];
  }

  // ---------- The card ----------

  const [cardShade, cardPanel] = panelOf('card-shade', 'Profile',
    '<div class="pc-body"></div>'
    + '<div class="pc-do">'
    + '<button type="button" class="btn main" data-do="message">Message <kbd>m</kbd></button>'
    + '<a class="btn" data-do="slack" target="_blank" rel="noopener noreferrer">Open in Slack <kbd class="letter">o</kbd></a>'
    + '<button type="button" class="btn" data-do="email">Copy email <kbd>e</kbd></button>'
    + '<button type="button" class="btn" data-do="huddle">Copy huddle link <kbd>c</kbd></button>'
    + '</div><p class="note pc-note" role="status"></p>');
  const cardBody = cardPanel.querySelector('.pc-body');
  const cardNote = cardPanel.querySelector('.pc-note');
  const button = (d) => cardPanel.querySelector(`[data-do="${d}"]`);

  // card is the open card: the action that asked for it, the message it
  // came from, and the profile part's card once it came. null when
  // closed.
  let card = null;

  // The card is opened for its message, which a click on a mention or a
  // name selects first, as a click on the message does; it closes once
  // that message is no longer the target (target.js).
  function openCard(msg, user) {
    closeCard();
    select(msg.el);
    const id = newID();
    card = { id, msg, pc: null };
    slk.layerOf(cardPanel, msg);
    sayCard('', '');
    drawCard();
    cardShade.hidden = false;
    slk.placeLayer(cardLayer);
    slk.cursor(cardPanel);
    slk.keyline();
    ask(id, msg, user);
  }

  async function ask(id, msg, user) {
    const res = await slk.post({ type: 'profile', id, ...slk.target(msg), user });
    if (res?.status !== 202) {
      if (card?.id === id) refusedCard(msg, 'failed', res?.text || 'slk did not answer. Look at slk, then try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (card?.id === id && (state === 'refused' || state === 'failed')) refusedCard(msg, state, reason);
    });
  }

  // refusedCard closes a card slk would not open and says why under its
  // message.
  function refusedCard(msg, state, reason) {
    closeCard();
    note(msg.id, state, reason);
  }

  function closeCard() {
    if (!card) return;
    card = null;
    slk.layerOf(cardPanel, null);
    cardShade.hidden = true;
    if (cardShade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  function sayCard(kind, text) {
    cardNote.dataset.kind = kind;
    cardNote.textContent = text;
  }

  // The profile part: slk's card. One for another action (another page,
  // or a card this page closed) leaves this card waiting; once this card
  // came, the part moving off it closes it (slk dropped it: the
  // workspace changed).
  slk.part('profile', (html) => {
    const pc = html.firstElementChild;
    if (!card) return;
    if (pc?.dataset.id === card.id) card.pc = pc;
    else if (card.pc) return closeCard();
    drawCard();
  });

  // drawCard shows the card's rows, and the buttons it has. The buttons
  // stay put, so the one the cursor is on keeps it.
  function drawCard() {
    const pc = card?.pc;
    if (!pc) {
      cardBody.innerHTML = '<p class="pc-wait">Loading profile…</p>';
    } else {
      cardBody.replaceChildren(...[...pc.children].map((el) => el.cloneNode(true)));
    }
    cardPanel.setAttribute('aria-label', pc ? `Profile of ${pc.dataset.name}` : 'Profile');
    const url = pc?.dataset.url || '';
    const slack = button('slack');
    if (url.startsWith('https://')) slack.href = url;
    else slack.removeAttribute('href');
    const has = { message: !!pc, slack: url.startsWith('https://'), email: pc?.dataset.email === 'true', huddle: pc?.dataset.huddle === 'true' };
    for (const [d, on] of Object.entries(has)) {
      const b = button(d);
      if (!on && b.contains(document.activeElement)) slk.cursor(cardPanel);
      b.hidden = !on;
    }
  }

  function message() {
    const pc = card?.pc;
    if (!pc) return;
    openConversation([pc.dataset.user], [pc.dataset.name], pc.dataset.team, sayCard, closeCard);
  }

  function inSlack() {
    if (card?.pc && !button('slack').hidden) button('slack').click();
  }

  async function copy(what) {
    const pc = card?.pc;
    if (!pc || button(what).hidden) return;
    const id = newID();
    const at = card.id;
    sayCard('', '');
    // The write starts in his press and waits for slk's answer (copy.js).
    const text = Promise.withResolvers();
    const written = slk.copy(text.promise);
    const email = [...pc.querySelectorAll('.pc-details dt')].find((dt) => dt.textContent === 'Email')?.nextElementSibling?.textContent;
    const res = await slk.post({ type: 'copy-profile', id, ...inWorkspace(pc.dataset.team), user: pc.dataset.user, what });
    if (res?.status !== 202) {
      text.reject();
      if (card?.id === at) sayCard('failed', res?.text || 'slk did not answer. Try again.');
      return;
    }
    slk.track(id, async (state, reason, copied) => {
      if (state === 'pending') return;
      if (state !== 'done') text.reject();
      else text.resolve(what === 'email' ? email : copied);
      if (card?.id !== at) return;
      if (state !== 'done') return sayCard(state, reason);
      const why = await written;
      if (card?.id !== at) return;
      if (why) sayCard('refused', `Not copied: the browser refused (${why}). It is in the key line below to copy by hand.`);
      else slk.toast(what === 'email' ? 'Copied the email' : 'Copied huddle link', 'done');
    });
  }

  cardPanel.addEventListener('click', (e) => {
    const d = e.target.closest('[data-do]')?.dataset.do;
    if (d === 'message') message();
    else if (d === 'email' || d === 'huddle') copy(d);
    else if (d === 'slack') queueMicrotask(closeCard); // the link opens its tab first
  });

  // The card's keys, ahead of every other while it is on top: Tab moves
  // between its buttons and Enter does the focused one, as a button
  // does; any other key does nothing under it.
  // Its Copy email, Copy huddle link and Open in Slack show once slk has
  // the profile, and it swallows every key (below): lettersArriveLater.
  const cardLayer = slk.layer({ name: 'profile', label: 'a profile', rank: slk.rank.panel, open: () => !!card, el: () => cardPanel, target: () => card?.msg, close: () => closeCard(), lettersArriveLater: true });
  addEventListener('keydown', (e) => {
    if (slk.top() !== cardLayer || e.isComposing || e.metaKey) return;
    if (e.key === 'Tab') return;
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && cardPanel.querySelector('.pc-do').contains(document.activeElement)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.altKey) return;
    const keys = { m: message, o: inSlack, e: () => copy('email'), c: () => copy('huddle'), Escape: closeCard, q: closeCard, K: closeCard };
    keys[e.key]?.();
  }, true);
  cardLayer.mode = slk.mode({
    active: () => !!card,
    hints: () => {
      const pc = card?.pc;
      const shown = (d) => pc && !button(d).hidden;
      return [
        ...(pc ? [{ keys: ['m'], label: 'Message', run: message }] : []),
        ...(shown('slack') ? [{ keys: ['o'], label: 'Open in Slack', run: inSlack }] : []),
        ...(shown('email') ? [{ keys: ['e'], label: 'Copy email', run: () => copy('email') }] : []),
        ...(shown('huddle') ? [{ keys: ['c'], label: 'Copy huddle link', run: () => copy('huddle') }] : []),
        { keys: ['Esc'], label: 'Close', run: closeCard },
      ];
    },
  });

  // What opens a card: a mention, an author's name, and K.
  const mentionIn = (el) => el?.closest?.('.stream-in button.mention[data-user]');
  const authorIn = (el) => el?.closest?.('.stream-in article.msg > .main > .who .name');
  for (const col of document.querySelectorAll('.stream-in')) col.addEventListener('click', (e) => {
    if (e.button !== 0 || slk.top()) return;
    const m = mentionIn(e.target);
    const who = !m && authorIn(e.target);
    if (!m && !who) return;
    const msg = slk.message((m || who).closest('article.msg'));
    if (!msg || msg.pending) return;
    e.preventDefault();
    openCard(msg, m ? m.dataset.user : '');
  });
  // Ahead of the page's own Enter, which opens the selected message's
  // thread.
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.key !== 'Enter' || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || slk.top()) return;
    const m = mentionIn(document.activeElement);
    const msg = m && slk.message(m.closest('article.msg'));
    if (!msg || msg.pending) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openCard(msg, m.dataset.user);
  }, true);
  slk.action({
    name: 'profile',
    label: "Show the author's profile",
    hint: 'Profile',
    key: 'K',
    order: 85,
    group: 'On the selected message',
    applies: (msg) => !!msg && !msg.pending,
    run: (msg) => openCard(msg, ''),
  });

  // ---------- Opening a conversation ----------

  // openConversation asks slk to open the direct message with users (one)
  // or the group message (several), names being how the page showed
  // them. say tells where it stands; done runs once slk switched to it,
  // or opened it without switching (slk's words then show in a toast,
  // toasts.js).
  async function openConversation(users, names, t, say, done) {
    const id = newID();
    say('', 'Opening…');
    const res = await slk.post({ type: 'open-direct-message', id, ...inWorkspace(t), users, names });
    if (res?.status !== 202) {
      say('failed', res?.text || 'slk did not answer. Look at slk before you try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'pending') return;
      if (state !== 'done') return say(state, reason);
      done();
      if (reason) slk.toast(reason, 'done');
    });
  }

  // ---------- New message ----------

  const [pickShade, pickPanel] = panelOf('pick-shade', 'New message',
    '<div class="lab pk-what">New message</div>'
    + '<div class="pk-picks" hidden></div>'
    + '<label class="field"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.6 13.4 5.4 6 12.8H3.2V10z"/><path d="M9 4.2 11.8 7"/></svg>'
    + '<input type="text" placeholder="Find a person" aria-label="Find a person" autocomplete="off" spellcheck="false"></label>'
    + '<div class="jump-rows" role="listbox" aria-multiselectable="true"></div>'
    + '<div class="pk-foot" hidden><button type="button" class="btn main pk-open"><span class="pk-to"></span> <kbd>↵</kbd></button></div>'
    + '<p class="note jump-note pk-note" role="status"></p>');
  const picksEl = pickPanel.querySelector('.pk-picks');
  const input = pickPanel.querySelector('input');
  const rowsEl = pickPanel.querySelector('.jump-rows');
  const foot = pickPanel.querySelector('.pk-foot');
  const openBtn = pickPanel.querySelector('.pk-open');
  const pickNote = pickPanel.querySelector('.pk-note');

  // A group message holds this many people besides the user at most, as
  // slk's picker (newmessagepicker.MaxRecipients).
  const most = 8;

  // pick is the open picker: slk's rows for what is typed, the keyboard's
  // row, the people picked ({ id, name }) and the workspace slk's rows
  // are from. null when closed.
  let pick = null;
  const results = slk.results(input, undefined, { row: () => kb.el() });

  function openPicker() {
    if (pick) return;
    closeCard();
    pick = { rows: [], picked: [], team: '', q: null, said: 'Loading…' };
    input.value = '';
    sayPick('', '');
    pickShade.hidden = false;
    drawPicks();
    drawRows();
    slk.cursor(input);
    slk.keyline();
    list();
    search();
  }

  function closePicker() {
    if (!pick) return;
    pick = null;
    results.reset();
    pickShade.hidden = true;
    if (pickShade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  function sayPick(kind, text) {
    pickNote.dataset.kind = kind;
    pickNote.textContent = text;
  }

  // list has slk take its picker's people as they stand, as Ctrl+N does
  // each time it opens the picker.
  async function list() {
    const id = newID();
    const res = await slk.post({ type: 'people-list', id, ...inWorkspace(team()) });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (pick && (state === 'refused' || state === 'failed')) sayPick(state, reason);
      });
    } else if (pick) {
      sayPick('failed', res?.text || 'slk did not answer. Press Esc and try again.');
    }
  }

  // The people part moves each time slk takes the list: search again. An
  // emptied part means slk let it go: ask again.
  slk.part('people', (html) => {
    if (!pick) return;
    if (html.firstElementChild) search();
    else list();
  });

  async function search() {
    const ask = results.ask();
    const q = ask.text;
    let got = null;
    try {
      const res = await fetch(`people?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
      if (res.ok) got = await res.json();
    } catch {}
    if (!ask.fresh() || !pick || !got) return;
    if (got.team !== pick.team) pick.picked = [];
    // Another answer for the same words (slk took its list again) keeps
    // the keyboard on its person, or on none once they are gone; new
    // words, or the first answer with rows, start at the top.
    const again = q === pick.q && got.team === pick.team && pick.rows.length > 0;
    pick.team = got.team;
    pick.q = q;
    pick.rows = got.rows;
    pick.said = q ? 'Nobody matches.' : 'slk has no people to offer yet.';
    drawPicks();
    drawRows();
    if (!again) kb.set(rowsEl.querySelector('.jump-row'), ask.since);
    mark();
    ask.show();
  }

  const picked = (id) => pick.picked.some((p) => p.id === id);

  function drawRows() {
    rowsEl.replaceChildren();
    if (!pick.rows.length) {
      const p = document.createElement('p');
      p.className = 'none';
      p.textContent = pick.said;
      rowsEl.append(p);
      return;
    }
    pick.rows.forEach((r, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'jump-row pk-row';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(picked(r.id)));
      b.dataset.i = i;
      b.dataset.id = r.id;
      // Each row's HTML is slk's, escaped in Go.
      const t = document.createElement('template');
      t.innerHTML = r.html;
      b.append(t.content);
      const tick = document.createElement('span');
      tick.className = 'pk-tick';
      tick.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';
      b.append(tick);
      rowsEl.append(b);
    });
    mark();
  }

  // kb is the keyboard's row, kept by its person (page.js).
  const kb = slk.rows('new-message', () => [...rowsEl.querySelectorAll('.jump-row')], (b) => b.dataset.id);
  const kbRow = () => kb.el()?.dataset.i;

  function mark() {
    slk.ownScroll(kb.mark(), (m) => m.scrollIntoView({ block: 'nearest' }));
  }

  function move(d) {
    if (!pick) return;
    kb.move(d);
    mark();
  }

  // drawPicks shows the people picked, each a chip that picks them off,
  // and the Open button naming them.
  function drawPicks() {
    picksEl.replaceChildren(...pick.picked.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'pk-chip';
      b.dataset.id = p.id;
      b.setAttribute('aria-label', `Remove ${p.name}`);
      b.innerHTML = '<span class="nm"></span><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>';
      b.querySelector('.nm').textContent = p.name;
      return b;
    }));
    picksEl.hidden = !pick.picked.length;
    foot.hidden = !pick.picked.length;
    const names = pick.picked.map((p) => p.name);
    openBtn.querySelector('.pk-to').textContent = names.length > 1
      ? `Open a group message with ${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
      : `Open a direct message with ${names[0] || ''}`;
    if (!pick.picked.length && document.activeElement === openBtn) slk.cursor(input);
  }

  // toggle picks row i, or picks it off.
  function toggle(i = kbRow()) {
    const r = results.ready() && pick?.rows[i];
    if (!r) return;
    if (picked(r.id)) {
      pick.picked = pick.picked.filter((p) => p.id !== r.id);
    } else if (pick.picked.length >= most) {
      sayPick('refused', `A group message holds ${most} people besides you at most.`);
      return;
    } else {
      pick.picked.push({ id: r.id, name: r.name });
    }
    sayPick('', '');
    drawPicks();
    rowsEl.querySelector(`.jump-row[data-i="${i}"]`)?.setAttribute('aria-selected', String(picked(r.id)));
  }

  function unpick(id) {
    pick.picked = pick.picked.filter((p) => p.id !== id);
    sayPick('', '');
    drawPicks();
    for (const b of rowsEl.querySelectorAll('.jump-row')) b.setAttribute('aria-selected', String(picked(pick.rows[b.dataset.i].id)));
  }

  // enter is Enter in the field: with nobody picked, the direct message
  // with the keyboard's row; with one, theirs; with more, the Open
  // button, which names them.
  function enter() {
    if (!pick) return;
    if (pick.picked.length > 1) {
      slk.cursor(openBtn);
      slk.keyline();
      return;
    }
    const p = pick.picked[0] || (results.ready() && pick.rows[kbRow()]);
    if (p) go([p]);
  }

  function go(people = pick?.picked) {
    if (!pick || !people?.length) return;
    openConversation(people.map((p) => p.id), people.map((p) => p.name), pick.team || team(), (kind, text) => pick && sayPick(kind, text), closePicker);
  }

  input.addEventListener('input', search);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + (e.shiftKey && e.key === 'Tab' ? 'Shift+' : '') + e.key;
    const act = {
      ArrowDown: () => move(1), 'Ctrl+n': () => move(1),
      ArrowUp: () => move(-1), 'Ctrl+p': () => move(-1),
      Tab: () => toggle(),
      Enter: () => enter(),
      Escape: closePicker,
    }[k] || (k === 'Backspace' && !input.value && pick.picked.length && (() => unpick(pick.picked.at(-1).id)));
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
  // The Open button takes the keys while it has the cursor: Enter opens
  // (a held Enter never does), Esc goes back to the field.
  openBtn.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey || e.key === 'Tab') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Enter') go();
    else if (e.key === 'Escape') {
      slk.cursor(input);
      slk.keyline();
    }
  });
  openBtn.addEventListener('click', () => go());
  picksEl.addEventListener('click', (e) => {
    const b = e.target.closest('.pk-chip');
    if (b) unpick(b.dataset.id);
  });
  pickShade.addEventListener('mousedown', (e) => {
    if (e.target !== input && e.target !== openBtn && !openBtn.contains(e.target)) e.preventDefault();
  });
  rowsEl.addEventListener('mouseover', (e) => {
    const b = e.target.closest('.jump-row');
    if (b && b !== kb.el() && slk.pointerMoved()) {
      kb.set(b);
      mark();
    }
  });
  rowsEl.addEventListener('click', (e) => {
    const b = e.target.closest('.jump-row');
    if (b) toggle(Number(b.dataset.i));
  });

  const pickLayer = slk.layer({ name: 'new-message', row: () => kb.el(), label: 'New message', rank: slk.rank.panel, open: () => !!pick, el: () => pickPanel });
  slk.keepField(pickLayer, pickPanel, input, closePicker);
  pickLayer.mode = slk.mode({
    active: () => !!pick,
    hints: () => (document.activeElement === openBtn
      ? [{ keys: ['↵'], label: 'Open', run: () => go() }, { keys: ['Esc'], label: 'Back' }]
      : [
        { keys: ['↑', '↓'], label: 'Move' },
        { keys: ['Tab'], label: 'Pick', run: () => toggle() },
        { keys: ['↵'], label: pick?.picked.length > 1 ? 'Open the group' : 'Open', run: enter },
        { keys: ['Esc'], label: 'Close', run: closePicker },
      ]),
  });

  // Ctrl+N, slk's key. The pencil at the right of the list's header opens
  // it too.
  slk.key('Ctrl+N', openPicker, { label: 'Start a new message…', group: 'Move' });

  const pencil = document.createElement('button');
  pencil.type = 'button';
  pencil.tabIndex = -1;
  pencil.className = 'new-msg';
  pencil.title = 'New message (Ctrl+N)';
  pencil.setAttribute('aria-label', 'New message');
  pencil.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M13 9v3.5a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 2 12.5v-8A1.5 1.5 0 0 1 3.5 3H7"/><path d="M11.6 1.9 14.1 4.4 8.3 10.2 5.5 10.5 5.8 7.7z"/></svg>';
  // A press leaves the cursor where it was: the list's header is drawn
  // again with every list part, which would take the cursor off a pencil
  // that had it, out of the place the reader chose.
  pencil.addEventListener('mousedown', (e) => e.preventDefault());
  pencil.addEventListener('click', (e) => {
    e.stopPropagation();
    openPicker();
  });
  // The list's header is drawn again with every list part, and the
  // workspace switcher (workspaces.js, a mark after this one) fills it
  // anew: put the pencil in it once every mark has run.
  slk.marks.push({
    clear() {},
    apply: () => queueMicrotask(() => {
      const ws = document.querySelector('#list .ls > .ws');
      if (ws && pencil.parentElement !== ws) ws.append(pencil);
    }),
  });
})();

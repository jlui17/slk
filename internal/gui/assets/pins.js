// Pins and bookmarks: slk's p and B dialog as a view of the page's own,
// over the conversation's column (slk.cover, as search does). p opens it
// on the pins and B on the bookmarks, from either column, and so do the
// two rows in the conversation header's ⋯ menu. Each open has slk read
// both lists again, as its dialog does (pins-list); the pins part brings
// them. The keys are the dialog's: j and k (or the arrows) move through
// the pins and on into the bookmarks, g g and G go to the ends of a
// list, Tab moves to the other list, p and B go to theirs (or close it
// from their own), / filters, r reads again a list that failed, Enter
// or a click opens, O and Alt+O open in a new slk in herdr, Esc or q
// closes. A pin goes to its message, its thread opened for a reply, and
// the page selects the message once it shows it (landing.js); a
// bookmark to this workspace opens in slk, any other link in a new tab.
//
// Its names stay inside this function: every feature's script shares
// the page's global scope.
(() => {
  const head = document.createElement('div');
  head.className = 'head-in pins-head';
  head.dataset.title = 'Pins and bookmarks';
  head.innerHTML = '<span class="chan">Pins and bookmarks</span><span class="topic"></span>'
    + '<label class="searchbar pins-filter"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M4.5 8h7M6.5 12h3"/></svg>'
    + '<input type="text" placeholder="Filter  /" aria-label="Filter pins and bookmarks" autocomplete="off" spellcheck="false"></label>';
  const where = head.querySelector('.topic');
  const input = head.querySelector('input');
  const body = document.createElement('div');
  body.className = 'pins-in';
  body.setAttribute('aria-label', 'Pins and bookmarks');
  body.innerHTML = '<p class="note pins-note" role="status"></p><div class="pins-lists"><p class="pempty">Asking slk…</p></div>';
  const note = body.querySelector('.pins-note');
  const lists = body.querySelector('.pins-lists');

  let shown = false;
  let asked = null; // { team, channel, list }: the conversation and list the open was for
  let onList = ''; // the keyboard's list: 'pins' or 'bookmarks'
  let landed = false; // the keyboard has been on a row since the view opened
  let data = null; // the pins part's root, while it is for the conversation asked about
  let chord = false;
  slk.chordDrops.push(() => (chord = false));

  const say = (kind, text) => {
    note.dataset.kind = kind;
    note.textContent = text;
  };
  const visible = (list) => [...lists.querySelectorAll(`.plist[data-list="${list}"] .prow`)].filter((r) => !r.hidden);
  const all = () => [...visible('pins'), ...visible('bookmarks')];
  const listOf = (r) => r.closest('.plist').dataset.list;
  // kb is the keyboard's row, kept by its list and what it opens (page.js);
  // a file pinned with no link has only its place.
  const kb = slk.rows('pins', all, (r) => `${listOf(r)} ${r.dataset.key || r.dataset.href || `#${r.dataset.i}`}`);
  const current = () => kb.el();
  const at = (r) => {
    if (r) {
      onList = listOf(r);
      landed = true;
    }
    kb.set(r);
    mark();
  };

  slk.part('pins', (html) => {
    const root = html.firstElementChild;
    data = root && asked && root.dataset.team === asked.team && root.dataset.channel === asked.channel ? root : null;
    if (shown) draw();
  });

  // open shows the lists of the conversation slk shows, on list, and has
  // slk read them.
  async function open(list) {
    const root = channel.firstElementChild;
    const team = root?.dataset.team || '';
    const conv = (root?.dataset.thread || '').split('/')[0];
    if (!conv) {
      slk.sayMove?.('Open a conversation to see its pins and bookmarks.', 'refused');
      return;
    }
    if (shown && asked?.channel === conv) return toggle(list);
    slk.sayMove?.('');
    if (!shown) slk.cover(view);
    shown = true;
    // The keyboard goes to the view, from the thread or the list too.
    slk.list?.leave();
    slk.focusColumn(channel);
    asked = { team, channel: conv, list };
    onList = list;
    landed = false;
    kb.set(null);
    data = null;
    input.value = '';
    say('', '');
    where.textContent = (chanHead.querySelector('.head-in')?.dataset.title || '').trim();
    draw();
    slk.keyline();
    ask();
  }
  // ask has slk read the lists again, as each open of its dialog does.
  async function ask() {
    say('', '');
    const id = newID();
    const res = await slk.post({ type: 'pins-list', id, team: asked.team, channel: asked.channel, thread: '', message: '' });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') say(state, reason);
      });
      return;
    }
    say('failed', res?.text || 'slk did not answer. Press p to ask again.');
  }
  const view = { key: 'pins', head, body, closed, row: () => kb.el() };
  function close() {
    if (shown) slk.cover(null);
  }
  function closed() {
    shown = false;
    asked = null;
  }

  // draw puts the part's lists in the body, filtered, with the keyboard's
  // row marked.
  function draw() {
    if (!data) {
      lists.replaceChildren(Object.assign(document.createElement('p'), { className: 'pempty', textContent: 'Asking slk…' }));
      return;
    }
    const was = lists.querySelector('.pins');
    if (!was || !was.isEqualNode(data)) lists.replaceChildren(data.cloneNode(true));
    filter(!landed);
  }

  // filter keeps the rows whose text holds the filter, case and accents
  // aside, as the dialog's filter does (text.Fold). land (the reader typed
  // in the filter, or the rows just came) puts the keyboard on a row that
  // shows; slk drawing the lists again leaves it on its row, or on none
  // once that row is gone.
  const fold = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC').toLowerCase();
  function filter(land = true) {
    const want = fold(input.value);
    for (const r of lists.querySelectorAll('.prow')) r.hidden = !r.dataset.fold.includes(want);
    for (const sec of lists.querySelectorAll('.plist')) {
      const none = sec.querySelector('.pnone') || sec.appendChild(Object.assign(document.createElement('p'), { className: 'pempty pnone' }));
      none.textContent = want && sec.querySelector('.prow') && !visible(sec.dataset.list).length ? 'Nothing here matches the filter.' : '';
    }
    if (land && !current()) {
      const r = visible(onList)[0] || all()[0];
      if (r) return at(r);
    }
    mark();
  }

  function mark() {
    for (const el of lists.querySelectorAll('.prow.at')) el.classList.remove('at'); // a row the filter hid
    slk.ownScroll(kb.mark(), (m) => m.scrollIntoView({ block: 'nearest' }));
  }

  // move steps through the rows shown, from the last pin on into the
  // bookmarks: the dialog's j and k.
  function move(d) {
    const r = kb.move(d);
    if (r) onList = listOf(r);
    mark();
  }
  // end goes to the first or the last row of the keyboard's list.
  function end(last) {
    const rows = visible(onList || 'pins');
    const r = last ? rows[rows.length - 1] : rows[0];
    if (r) at(r);
  }
  // switchTo moves the keyboard to list, when it shows any row, keeping
  // nothing else: the dialog's Tab, p and B.
  function switchTo(list) {
    const r = visible(list)[0];
    if (r) at(r);
  }
  // toggle is p and B: on their own list they close, on the other they
  // move there.
  function toggle(list) {
    if ((onList || asked?.list) === list) close();
    else switchTo(list);
  }

  // go opens row r: in: '' here, 'tab' or 'pane' in herdr.
  async function go(r, inHerdr = '') {
    if (!r) return;
    say('', '');
    const href = r.dataset.href;
    if (href) {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      close();
      return;
    }
    if (!r.dataset.key || (listOf(r) === 'bookmarks' && !('app' in r.dataset))) {
      say('refused', 'The page cannot open this link. Open it from slk.');
      return;
    }
    const id = newID();
    const res = await slk.post({
      type: 'pins-open', id, team: asked.team, channel: asked.channel, thread: '', message: '',
      list: listOf(r), index: Number(r.dataset.i), key: r.dataset.key, in: inHerdr,
    });
    if (res?.status !== 202) {
      say('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'done') close();
      else if (state === 'refused' || state === 'failed') say(state, reason);
    });
  }

  // retry reads the lists again, when one failed: the dialog's r.
  function retry() {
    if (lists.querySelector('.plist[data-state="failed"]')) ask();
  }

  // here: the keyboard is in the conversation's column, which this view
  // covers, and no field has the cursor.
  const here = () => shown && !inField() && !slk.list?.active() && !slk.pinnedList?.active() && slk.col === channel;
  const herdr = (kind) => data?.dataset[kind] === 'true';
  document.addEventListener('keydown', (e) => {
    if (!here() || e.defaultPrevented || e.isComposing || e.metaKey || slk.top()) return;
    if (e.key === '?' || (e.ctrlKey && ['t', 'p', 'k'].includes(e.key.toLowerCase()))) return; // All keys, Jump and the list of actions work over it
    e.preventDefault();
    e.stopImmediatePropagation();
    const first = chord;
    chord = false;
    const k = e.altKey ? (e.code === 'KeyO' ? 'Alt+O' : '') : e.key;
    const keys = {
      j: () => move(1), ArrowDown: () => move(1),
      k: () => move(-1), ArrowUp: () => move(-1),
      G: () => end(true),
      Tab: () => switchTo(onList === 'bookmarks' ? 'pins' : 'bookmarks'),
      Enter: () => go(current()), o: () => go(current()),
      O: () => herdr('tab') && go(current(), 'tab'),
      'Alt+O': () => herdr('pane') && go(current(), 'pane'),
      '/': () => slk.cursor(input),
      Escape: () => (input.value ? clearFilter() : close()),
      q: close,
      r: retry,
      p: () => toggle('pins'),
      B: () => toggle('bookmarks'),
    };
    if (k === 'g') {
      if (first) end(false);
      else chord = true;
    } else keys[k]?.();
    slk.keyline();
  }, true);
  function clearFilter() {
    input.value = '';
    filter();
  }

  // The filter field takes the dialog's filter keys: Esc drops the filter,
  // Tab hands the keys back to the list with the filter kept, Enter
  // opens, the arrows and Ctrl+N / Ctrl+P move.
  input.addEventListener('input', () => filter());
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    const act = {
      Escape: () => {
        clearFilter();
        input.blur();
      },
      Tab: () => input.blur(),
      Enter: () => {
        input.blur();
        go(current());
      },
      ArrowDown: () => move(1), 'Ctrl+n': () => move(1),
      ArrowUp: () => move(-1), 'Ctrl+p': () => move(-1),
    }[k];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
    slk.keyline();
  });

  // A click on a row opens it, as in slk's dialog and the Slack app.
  lists.addEventListener('click', (e) => {
    const r = e.target.closest('.prow');
    if (!r) return;
    slk.list?.leave();
    slk.focusColumn(channel);
    at(r);
    go(r);
  });

  // p and B from either column, as in slk's normal mode.
  slk.key('p', () => open('pins'), { label: 'Show pins', group: 'Pins and bookmarks' });
  slk.key('B', () => open('bookmarks'), { label: 'Show bookmarks', group: 'Pins and bookmarks' });
  // And two rows in the conversation header's ⋯ menu (header.js).
  slk.pins = { open }; // :pins and :bookmarks (cmdline.js)
  (slk.headerRows ||= []).push((col) => (col === 'channel'
    ? [{ label: 'Pins', key: 'p', run: () => open('pins') }, { label: 'Bookmarks', key: 'B', run: () => open('bookmarks') }]
    : []));

  slk.mode({
    group: 'Pins and bookmarks',
    active: () => shown && (document.activeElement === input || here()),
    all: () => [
      { keys: ['j', 'k'], label: 'Move' }, { keys: ['Tab'], label: 'Other list' }, { keys: ['↵'], label: 'Open' },
      { keys: ['O'], label: 'Open in a new herdr tab' }, { keys: ['Alt+O'], label: 'Open in a herdr pane' },
      { keys: ['/'], label: 'Filter' }, { keys: ['r'], label: 'Read a list that failed again' }, { keys: ['Esc'], label: 'Back' },
    ],
    hints: () => {
      if (document.activeElement === input) {
        return [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Open', run: () => go(current()) }, { keys: ['Esc'], label: 'Clear' }];
      }
      const r = current();
      return [
        ...(all().length ? [{ keys: ['j', 'k'], label: 'Move' }] : []),
        ...(r ? [{ keys: ['↵'], label: 'Open', run: () => go(r) }] : []),
        ...(lists.querySelector('.plist[data-state="failed"]') ? [{ keys: ['r'], label: 'Try again', run: retry }] : []),
        { keys: ['Esc'], label: 'Back', run: close },
        ...(all().length ? [{ keys: ['Tab'], label: 'Other list' }, { keys: ['/'], label: 'Filter', run: () => slk.cursor(input) }] : []),
        ...(r && r.dataset.key && herdr('tab') ? [{ keys: ['O'], label: 'Open in herdr tab', run: () => go(r, 'tab') }] : []),
      ];
    },
  });
})();

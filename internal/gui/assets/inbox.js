// The Inbox: what waits for the reader in the workspace slk shows, as a
// view of the page's own. Its row is the first of the list; a click or
// Enter on it shows the Inbox in the conversation's column, over what
// slk shows there (slk.cover, views.js), and Esc, or slk moving to
// another conversation or view, goes back. slk renders the rows (the
// inbox part, internal/gui/inbox.go); the page keeps its own selected
// row, by key, through slk.rows, as it does in slk's views.
//
// Keys while the keyboard is in its column: j and k (or the arrows),
// g g and G move; Enter or a click opens the row's thread or
// conversation in slk; e marks a row that waits done; Esc goes back.
// The keyboard coming into the column starts on the first row. A row
// that waits has a Mark done button while it is selected or under the
// mouse, as a view's row has its keys' buttons (views.js). slk says a
// row was marked done in the sidebar's notice (pinned.js), whose Undo,
// or u, takes the mark back.
// a and A are the terminal's here too: the next or previous unread
// conversation, which takes slk, and so the column, elsewhere.
//
// slk reads the Activity feed (for mentions in threads) when the Inbox
// opens and again when the workspace's activity count moves while it
// shows (inbox-fetch), never on its own.
(() => {
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const head = make('div', 'head-in');
  head.dataset.title = 'Inbox';
  const body = make('div', 'ibody');
  const note = make('p', 'note inote-top');
  note.setAttribute('role', 'status');
  const list = make('div', 'ilist');
  body.append(note, list);

  let root = null; // the part's .vw, null while slk renders none
  let shown = false;
  let activity = null; // the activity count the feed was last read at
  const view = { key: 'inbox', head, body, closed, row: () => kb.el() };

  slk.part('inbox', (html) => {
    root = html.firstElementChild;
    if (shown) draw();
  });

  const team = () => root?.dataset.team || document.querySelector('#list .ls')?.dataset.team || '';
  // The t3 look leaves the pinned threads out (picker.css): the sidebar
  // has them.
  const rows = () => [...list.querySelectorAll(document.documentElement.dataset.look === 't3' ? '.irow:not([data-pinned])' : '.irow')];
  // The page's selected row, kept by its key (page.js slk.rows), named as
  // a view's so the checks that walk the views walk it too.
  const kb = slk.rows('view inbox', rows, (r) => r.dataset.key);
  const selectedRow = () => kb.el();
  // A thread or a conversation slk opens for the Inbox's Enter: the Inbox
  // goes once slk has, only while the reader did nothing since.
  const opened = slk.late('inbox open', { asks: ['inbox-open'] });

  // draw puts the part's header and rows in the column, keeping the
  // selected row by its key.
  function draw() {
    if (!root) {
      head.innerHTML = '<span class="chan">Inbox</span>';
      list.replaceChildren();
      return;
    }
    const h = root.querySelector(':scope > .head-in');
    head.replaceChildren(...[...(h?.childNodes || [])].map((n) => n.cloneNode(true)));
    const copy = root.cloneNode(true);
    copy.querySelector(':scope > .head-in')?.remove();
    // Rows by their key: a commit takes out only the rows it changes.
    slk.keyed(list, [copy], (el) => el.dataset.key, (el) => !el.dataset.key && !!el.querySelector('[data-key]'));
    mark();
    if (activity !== null && root.dataset.activity !== activity) fetchFeed();
    activity = root.dataset.activity;
  }

  // here says the keyboard is in the Inbox: it shows, and the keyboard
  // is in its column.
  const here = () => shown && slk.col === channel && !slk.list?.active() && !slk.pinnedList?.active() && !inField();

  // mark draws the selected row (its fill, and the bar while the
  // keyboard is here), marks the list's Inbox row as what the column
  // shows, and titles the page for it.
  function mark() {
    frameEl.classList.toggle('inbox-keys', here());
    kb.mark();
    for (const r of rows()) {
      const had = r.querySelector(':scope > .vacts');
      if (had && r.hasAttribute('data-waits')) continue;
      had?.remove();
      if (r.hasAttribute('data-waits')) r.append(doneBar(r));
    }
    document.querySelector('#list .lrow[data-view="inbox"]')?.toggleAttribute('data-shown', shown);
    if (shown && !thread.firstElementChild?.dataset.thread) document.title = 'Inbox'; // as views.js titles slk's views
  }
  slk.marks.push({ clear() {}, apply: mark });
  // Every key and click ends in the key line: the keyboard that just
  // came into the column, with no row selected, starts on the first.
  let wasHere = false;
  const keyline = slk.keyline;
  slk.keyline = function () {
    const now = here();
    frameEl.classList.toggle('inbox-keys', now);
    if (now && !wasHere && !kb.el() && rows().length) select(rows()[0]);
    wasHere = now;
    return keyline.call(this);
  };

  // doneBar is the bar of a row that waits: its Mark done button, which
  // selects the row, brings the keyboard here and marks it, as e does.
  const doneIcon = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';
  function doneBar(row) {
    const bar = make('div', 'vacts');
    const b = make('button', 'vact');
    b.type = 'button';
    b.tabIndex = -1;
    b.title = 'Mark done (e)'; // named with its key, as a pinned row's buttons are (pinned.js)
    b.setAttribute('aria-label', 'Mark done (e)');
    b.innerHTML = doneIcon;
    // The cursor stays where it is, as for a hint on the key line: the
    // row leaves once slk has marked it, and a cursor on its button would
    // leave with it, which the page takes for slk moving his keys.
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      // The second click of a double-click marks nothing more, as on a
      // pinned row (pinned.js): slk would refuse it for a row the first
      // click marked.
      if (e.detail > 1) return;
      slk.list?.leave();
      slk.focusColumn(channel);
      select(row, false);
      done(row);
      slk.keyline();
    });
    bar.append(b);
    return bar;
  }

  function say(text, kind) {
    note.textContent = text;
    note.dataset.kind = kind || '';
  }

  // send posts an action on a row, naming the workspace and where the
  // row is; a refusal or failure says why at the top of the Inbox.
  // track(state, id) hears where it stands.
  async function send(type, row, track) {
    const id = newID();
    say('', '');
    const d = row.dataset;
    const res = await slk.post({ type, id, team: team(), channel: d.channel, thread: d.thread, message: d.message, key: d.key, ask: d.ask });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') say(reason, state);
        track?.(state, id);
      });
      return;
    }
    say(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
  }

  // fetchFeed has slk read the Activity feed again. It keeps no outcome:
  // what comes back is the Inbox's next rows.
  function fetchFeed() {
    slk.post({ type: 'inbox-fetch', id: newID(), team: team(), channel: '', thread: '', message: '' });
  }

  // show opens the Inbox in the column, from the list's row.
  function show() {
    if (!shown) {
      shown = true;
      slk.cover(view);
    }
    say('', '');
    draw();
    activity = root?.dataset.activity ?? null;
    fetchFeed();
    slk.keyline();
  }
  (slk.ownViews ||= {}).inbox = show;
  // It has a row in the channel list and no key: the list of actions
  // opens it from anywhere (slk.runnable).
  slk.more((place) => (place === 'everywhere' && root && !shown ? [{ label: 'Open the Inbox', run: show }] : []));

  function close() {
    if (shown) slk.cover(null);
  }
  function closed() {
    shown = false;
    say('', '');
    mark();
  }

  function select(row, scroll = true) {
    kb.set(row);
    mark();
    if (scroll) slk.ownScroll(row, (r) => r.scrollIntoView({ block: 'nearest' }));
  }

  // move steps the selection by d rows, to the ends with ±Infinity. With
  // none selected it starts at the first.
  function move(d) {
    const all = rows();
    if (!all.length) return;
    const row = Math.abs(d) === Infinity ? all.at(d > 0 ? -1 : 0) : kb.el() ? kb.move(d) : all[0];
    select(row);
  }

  // open has slk open the row: the Inbox goes once slk has, unless the
  // reader went on since (slk.late).
  function open(row) {
    select(row, false);
    send('inbox-open', row, (state, id) => {
      if (state === 'done' && slk.may(opened.of(id))) close();
    });
  }

  // rowNow is the row a hint drawn for drawn acts on when it is clicked:
  // the selected row now, if the keyboard is still here, nothing is open
  // over the Inbox, and that row is drawn's (by its key) and on screen,
  // as views.js's hints do.
  function rowNow(drawn) {
    const now = here() && !slk.top() ? selectedRow() : null;
    return now && now.dataset.key === drawn.dataset.key && slk.ask.onScreen(now) ? now : null;
  }

  // done marks a row that waits done, only as the reader sees it: the
  // selected row, at least half of it on screen, with nothing open over
  // the Inbox (the check slk.ask makes before an answer). It names the
  // ask the row shows, so slk marks nothing newer. The selection goes on
  // to the next row that waits, as the row leaves.
  function done(row) {
    if (!shown || slk.top() || row !== selectedRow() || !slk.ask.onScreen(row, 0.5)) return;
    const waits = rows().filter((r) => r.hasAttribute('data-waits'));
    const next = waits[waits.indexOf(row) + 1] || waits[waits.indexOf(row) - 1];
    send('inbox-done', row);
    if (next) select(next);
  }

  // A click on a row selects it, brings the keyboard here and opens it,
  // as in slk's views, a click on a mention in its text too (views.js).
  list.addEventListener('click', (e) => {
    const row = e.target.closest('.irow');
    if (!row || e.target.closest('a, button:not(.mention)')) return;
    slk.list?.leave();
    slk.focusColumn(channel);
    open(row);
    slk.keyline();
  });

  // The Inbox's keys, ahead of the page's while the keyboard is here.
  // The conversation under it keeps none of its keys: the columns' (h,
  // l), All keys and Jump work over it, as over search.
  const toPage = ['?', ',', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', 'a', 'A'];
  // u too: the handler below leaves it to the page while the notice's
  // Undo shows, the only time a row has it.
  slk.letsThrough.push(() => (here() ? [...toPage, 'u'] : null));
  let chord = false;
  document.addEventListener('keydown', (e) => {
    if (!here() || slk.top() || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || e.ctrlKey) {
      chord = false;
      return;
    }
    const first = chord;
    chord = false;
    const k = e.key;
    const row = selectedRow();
    let fn = null;
    if (k === 'g' && !first) {
      chord = true;
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (k === 'g') fn = () => move(-Infinity);
    else if (k === 'j' || k === 'ArrowDown') fn = () => move(1);
    else if (k === 'k' || k === 'ArrowUp') fn = () => move(-1);
    else if (k === 'G') fn = () => move(Infinity);
    else if (k === 'Enter') fn = () => row && open(row);
    else if (k === 'e') fn = () => row?.hasAttribute('data-waits') && done(row);
    else if (k === 'Escape') fn = close;
    // u is the notice's Undo while it shows (pinned.js): a row marked
    // done comes back.
    else if (k === 'u' && document.querySelector('#pn-toast:not([hidden]) .pn-undo')) return;
    else if (toPage.includes(k)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn?.();
    slk.keyline();
  }, true);

  slk.mode({
    group: 'Inbox',
    active: here,
    all: () => [
      { keys: ['j', 'k'], label: 'Move' },
      { keys: ['↵'], label: 'Open' },
      { keys: ['e'], label: 'Mark done' },
      { keys: ['Esc'], label: 'Back' },
    ],
    hints: () => {
      const row = selectedRow();
      const out = rows().length ? [{ keys: ['j', 'k'], label: 'Move' }] : [];
      if (row) out.push({ keys: ['↵'], label: 'Open', run: () => rowNow(row) && open(rowNow(row)) });
      if (row?.hasAttribute('data-waits')) out.push({ keys: ['e'], label: 'Mark done', run: () => rowNow(row) && done(rowNow(row)) });
      out.push({ keys: ['Esc'], label: 'Back', run: close });
      out.push(...actionHints(slk.actions.filter((a) => (a.inList || a.name === 'close-thread') && a.applies(null))));
      return out;
    },
  });
})();

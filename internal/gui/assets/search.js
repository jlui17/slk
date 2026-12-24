// Search: slk's message search (Ctrl+F in slk) as a view of the page's
// own, over the columns. Enter searches Slack through slk's own search
// service, once per Enter as in slk; nothing searches as the user types.
// The results show as the page's messages, each under where and when it
// was, with the words slk's search marks marked. The arrows or Ctrl+N /
// Ctrl+P move, Enter or a click goes to the message through slk's own
// path for its search's Enter, so slk moves there and the page follows;
// Esc goes back. slk's own search never opens and its mode never moves.
//
// It is the page's own view: it shows in the conversation column, where
// slk's views show, over whatever slk shows there (slk.cover, views.js),
// and slk moving to another conversation or view closes it.

// Its names stay inside this function: every feature's script shares
// the page's global scope.
(() => {
  const head = document.createElement('div');
  head.className = 'head-in search-head';
  head.dataset.title = 'Search';
  head.innerHTML = '<label class="searchbar"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<input type="text" placeholder="Search messages" aria-label="Search all of Slack" autocomplete="off" spellcheck="false"></label>'
    + '<span class="count" role="status"></span>';
  const body = document.createElement('div');
  body.className = 'search-in';
  body.setAttribute('aria-label', 'Search messages');
  body.innerHTML = '<p class="note search-note" role="status"></p><div class="search-hits"></div>'
    + '<p class="search-hint">Narrow a search with <code>from:@name</code>, <code>in:#channel</code> or <code>before:2026-12-01</code>.</p>';
  const input = head.querySelector('input');
  const count = head.querySelector('.count');
  const hitsEl = body.querySelector('.search-hits');
  const note = body.querySelector('.search-note');

  // st follows slk's search: typing (input), a search on its way
  // (loading), its results, or its failure. searched is the query the
  // results are for; found what the count says of them ('' with none);
  // next a query sent with Enter while a search ran, which runs once
  // that one is done; i the result the keyboard is on.
  let st = 'input';
  let searched = '';
  let found = '';
  let next = '';
  let i = 0;
  // results drops a late answer (page.js); the count says "Searching…".
  const results = slk.results(count, () => input.value, { field: () => input, row: () => (st === 'results' ? hits()[i] || null : null) });

  function team() {
    return document.querySelector('#list .ls')?.dataset.team || slk.target().team;
  }

  let shown = false;
  const isOpen = () => shown;

  // open starts a new search, as slk's Ctrl+F does: an empty field and no
  // results.
  // Its key is its scope and the query his last Enter sent (asked):
  // another search is another place (page.js, partsNow). A query sent
  // while one runs is his when he sends it, not when it runs.
  let asked = '';
  const view = {
    get key() {
      return `search ${slk.searchHere?.scope() || 'all'} ${JSON.stringify(asked)}`;
    },
    head, body, closed, row: () => (st === 'results' ? hits()[i] || null : null),
  };
  slk.coverQuery = () => (shown ? asked || input.value : null);
  function open() {
    if (!shown) slk.cover(view);
    shown = true;
    input.value = '';
    asked = '';
    st = 'input';
    searched = '';
    found = '';
    next = '';
    hitsEl.replaceChildren();
    showCount();
    say('', '');
    slk.searchHere?.opened(); // the scope (searchhere.js)
    slk.cursor(input);
    slk.keyline();
  }

  // close goes back to what slk shows; closed is the view leaving, by
  // Esc or by slk moving elsewhere.
  function close() {
    if (isOpen()) slk.cover(null);
  }
  function closed() {
    shown = false;
    results.reset();
  }

  function say(kind, text) {
    note.dataset.kind = kind;
    note.textContent = text;
  }

  // showCount says a search is on its way, or how many results show,
  // naming their query when the field holds another: results never stand
  // under a query they are not for.
  function showCount() {
    if (st === 'loading') count.textContent = 'Searching…';
    else count.textContent = found && input.value !== searched ? `${found} for “${searched}”` : found;
  }

  const hits = () => [...hitsEl.querySelectorAll('.hit')];

  // submit has slk search Slack for what is typed: one search per Enter,
  // as in slk. An Enter on another query while one is on its way runs it
  // next, if the field still holds it then: typing on since means the
  // user has not sent what the field holds.
  async function submit() {
    asked = input.value;
    if (slk.searchHere?.submit()) return; // in this conversation (searchhere.js)
    const q = input.value;
    if (!q) return;
    if (st === 'loading') {
      if (q !== searched) {
        next = q;
        say('', `Searching “${searched}”. “${q}” is next.`);
      }
      return;
    }
    const ask = results.ask();
    st = 'loading';
    searched = q;
    next = '';
    showCount();
    say('', '');
    slk.keyline();
    let res = null;
    let got = null;
    try {
      res = await fetch('search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ team: team(), query: q }) });
      got = res.ok ? await res.json() : { error: (await res.text()).trim() };
    } catch {}
    if (!ask.fresh() || !isOpen()) return;
    if (next && next === input.value) {
      st = 'input';
      submit();
      return;
    }
    next = '';
    if (!got || got.error) {
      st = 'error';
      found = '';
      showCount();
      hitsEl.replaceChildren();
      say('failed', got?.error || 'slk did not answer. Press Enter to search again.');
      slk.keyline();
      return;
    }
    // An answer with no results leaves nothing to move to or open: the
    // field is as before the search, and Enter searches again.
    st = got.count && input.value === q ? 'results' : 'input';
    i = 0;
    found = got.total > got.count ? `${got.count} of ${got.total} results` : got.count === 1 ? '1 result' : `${got.count} results`;
    showCount();
    // The results are slk's HTML, escaped in Go.
    const t = document.createElement('template');
    t.innerHTML = got.html;
    hitsEl.replaceChildren(t.content);
    say('', got.count ? '' : `No messages match “${q}”.`);
    slk.ownScroll(body.closest('.stream'), (s) => { s.scrollTop = 0; });
    ask.show();
    mark();
    slk.keyline();
  }

  // mark shows the result the keyboard is on while the results are the
  // field's: once the field changes, Enter searches again, as in slk.
  function mark() {
    for (const el of hitsEl.querySelectorAll('.hit.at')) el.classList.remove('at');
    if (st !== 'results') return;
    const el = hits()[i];
    el?.classList.add('at');
    slk.ownScroll(el, (e) => e.scrollIntoView({ block: 'nearest' }));
  }

  function move(d) {
    if (st !== 'results') return;
    i = Math.max(0, Math.min(hits().length - 1, i + d));
    mark();
  }

  // go has slk go to the result's message, as Enter on it in slk's
  // search: the view closes once slk has, and says why under the result
  // when it would not.
  async function go(el) {
    if (!el) return;
    for (const old of hitsEl.querySelectorAll('.hit > .note')) old.remove();
    const d = el.dataset;
    const id = newID();
    const res = await slk.post({ type: 'open-search-result', id, team: team(), channel: d.channel, thread: d.thread, message: d.ts, name: d.name });
    const why = (kind, text) => {
      const p = document.createElement('p');
      p.className = 'note';
      p.dataset.kind = kind;
      p.setAttribute('role', 'status');
      p.textContent = text;
      // Beside the message, not in it: the page's notes on messages are
      // taken off and put back on every swap.
      el.append(p);
    };
    if (res?.status !== 202) {
      why('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'done') close();
      else if (state === 'refused' || state === 'failed') why(state, reason);
    });
  }

  function enter() {
    if (st === 'results' && results.ready()) go(hits()[i]);
    else submit();
  }

  input.addEventListener('input', () => {
    if (st === 'results' || st === 'error') st = 'input';
    showCount();
    mark();
    slk.keyline();
  });
  // The keys follow slk's search: Enter searches, and on results opens
  // the one the keyboard is on; the arrows and Ctrl+N / Ctrl+P (Ctrl+J /
  // Ctrl+K too) move; Esc goes back.
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const k = (e.ctrlKey ? 'Ctrl+' : '') + e.key;
    const act = {
      ArrowDown: () => move(1), 'Ctrl+n': () => move(1), 'Ctrl+j': () => move(1),
      ArrowUp: () => move(-1), 'Ctrl+p': () => move(-1), 'Ctrl+k': () => move(-1),
      Enter: enter,
      Escape: close,
    }[k];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  });
  // A click on a result goes to it; the field keeps the cursor.
  hitsEl.addEventListener('mousedown', (e) => {
    if (e.target.closest('.hit') && !e.target.closest('a')) e.preventDefault();
  });
  hitsEl.addEventListener('click', (e) => {
    if (e.target.closest('a')) return;
    const el = e.target.closest('.hit');
    if (!el) return;
    if (st === 'results') {
      i = hits().indexOf(el);
      mark();
    }
    go(el);
  });
  // While the view is open the conversation's keys under it do nothing:
  // a key with the keyboard in its column and the cursor out of the
  // field puts the cursor back, and the field's own keys (the key line
  // names them) do what they do there. The channel list and a thread
  // beside the view keep their own keys.
  const here = () => isOpen() && !inField() && !slk.list?.active() && !slk.pinnedList?.active() && slk.col === channel;
  document.addEventListener('keydown', (e) => {
    if (!here() || e.defaultPrevented || e.isComposing || e.metaKey || slk.top()) return;
    if (e.key === '?' || (e.ctrlKey && ['t', 'p', 'k'].includes(e.key.toLowerCase()))) return; // All keys, Jump and the list of actions work over it
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') return close();
    slk.cursor(input);
    ({ Enter: enter, ArrowDown: () => move(1), ArrowUp: () => move(-1) })[e.key]?.();
    slk.keyline();
  }, true);

  slk.key('Ctrl+F', open, { label: 'Search messages', group: 'Move' });
  slk.search = { open, close, head, body, input }; // for searchhere.js
  slk.mode({
    active: () => isOpen() && (document.activeElement === input || here()),
    hints: () => [
      ...(st === 'results' ? [{ keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Open the message', run: enter }] : [{ keys: ['↵'], label: 'Search', run: enter }]),
      ...[slk.searchHere?.tab()].filter(Boolean), // Tab, while there is another scope (searchhere.js)
      { keys: ['Esc'], label: 'Back', run: close },
    ],
  });
})();

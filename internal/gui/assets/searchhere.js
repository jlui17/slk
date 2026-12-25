// Search in this conversation: slk's own `/` search, which reads slk's
// cache of the conversation slk shows, with n and N to step through its
// matches. The search view (search.js) has a scope beside its field: All
// of Slack, or the conversation. `/` with the keyboard in the
// conversation's column opens the view in the conversation's scope, as
// `/` does in slk, and Tab or Shift+Tab in the field switches the scope. Enter there
// has slk search; when slk finds the query, the view closes, a bar under
// the conversation's header says the query and which match slk is on,
// the page selects that match and marks the query's words in the
// conversation. n and N (or the bar's arrows) step to the older and the
// newer match, wrapping as in slk, and Esc (or the bar's ✕) ends the
// search, as Esc on it does in slk. The bar shows slk's search whichever
// view started it: one search, two views.
(() => {
  const view = slk.search;
  const make = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });

  // ---------- The scope, in the search view's header ----------
  const scope = make('div', 'sh-scope', '<button type="button" data-scope="all" title="Search all of Slack (Tab)">All of Slack</button><button type="button" data-scope="here" title="Search this conversation (Tab)"></button>');
  scope.setAttribute('role', 'group');
  scope.setAttribute('aria-label', 'Where to search');
  const hereBtn = scope.querySelector('[data-scope=here]');
  view.input.closest('.searchbar').after(scope);
  const hint = make('p', 'search-hint sh-hint', 'Searches slk’s copy of the conversation. Once slk finds it, <kbd>n</kbd> and <kbd>N</kbd> step through the matches and <kbd>Esc</kbd> ends the search.');
  view.body.append(hint);
  let here = false; // the view searches the conversation
  let askHere = false; // `/` opened the view

  // conversation is the conversation slk shows, as the page draws it:
  // { place: 'T C/', name }, or null.
  function conversation() {
    const root = channel.firstElementChild;
    const where = root?.dataset.thread || '';
    // None while slk shows a view (Threads, Activity) in the column.
    if (!where || where.split('/')[1] || (frameEl.classList.contains('has-view') && !view.head.isConnected)) return null;
    return { place: `${root.dataset.team} ${where}`, name: chanHead.querySelector('.head-in')?.dataset.title || 'this conversation' };
  }

  function setScope(toHere) {
    const conv = conversation();
    here = !!(toHere && conv);
    hereBtn.textContent = conv?.name || 'This conversation';
    hereBtn.hidden = !conv;
    for (const b of scope.children) b.setAttribute('aria-pressed', String((b === hereBtn) === here));
    view.head.classList.toggle('here', here);
    view.body.classList.toggle('here', here);
    view.input.placeholder = here ? `Search ${conv.name}` : 'Search messages';
    view.head.dataset.title = here ? `Search in ${conv.name}` : 'Search all of Slack';
    view.input.setAttribute('aria-label', here ? `Search ${conv.name}` : 'Search all of Slack');
    viewSay('', '');
    // Results of Slack's search are not this scope's: Enter searches.
    view.input.dispatchEvent(new Event('input'));
    slk.keyline();
  }
  scope.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the cursor
  scope.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) setScope(b === hereBtn);
  });
  view.input.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey || hereBtn.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    setScope(!here);
  });

  function viewSay(kind, text) {
    const n = view.body.querySelector('.search-note');
    n.dataset.kind = kind;
    n.textContent = text;
  }

  // sent is the query the view sent, while slk has not said it is done;
  // landed the one slk said is done, until the batch it came in ends,
  // when the bar shows whether slk found it.
  let sent = null;
  let landed = null;

  slk.searchHere = {
    // scope is where the view searches: 'all', or 'here' and the
    // conversation.
    scope: () => (here ? `here ${conversation()?.place || ''}` : 'all'),
    opened() {
      setScope(askHere);
      askHere = false;
    },
    // tab is Tab's hint for the view's key line (search.js), named as the
    // button of the scope it goes to; null with no conversation to search.
    tab: () => (hereBtn.hidden ? null : { keys: ['Tab'], label: (here ? scope.firstElementChild : hereBtn).textContent, run: () => setScope(!here) }),
    // submit sends the field's query when the view searches here, and
    // says whether it did.
    submit() {
      if (!here) return false;
      if (sent !== null) return true; // one search at a time, as slk's prompt
      const conv = conversation();
      if (!conv) {
        viewSay('refused', 'slk no longer shows a conversation here.');
        return true;
      }
      const q = view.input.value.trim();
      const [team, where] = conv.place.split(' ');
      sent = q;
      viewSay('', q ? 'Searching…' : '');
      sayBar();
      post('search-here', { team, channel: where.split('/')[0], query: q }, (state, reason) => {
        if (state === 'done') landed = sent;
        else viewSay(state, reason);
        if (state !== 'done') sent = null;
      });
      return true;
    },
  };

  async function post(type, fields, settle) {
    const id = newID();
    const res = await slk.post({ type, id, thread: '', message: '', ...fields });
    if (res?.status === 202) slk.track(id, (state, reason) => {
      if (state !== 'pending') settle(state, reason);
    });
    else settle('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
  }

  // ---------- The bar, under the conversation's header ----------
  const bar = make('div', 'sh-bar', '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<span class="sh-q"></span><span class="sh-at" role="status"></span><span class="note sh-note" role="status"></span>'
    + '<button type="button" class="sh-btn" data-step="-1" title="Newer match (N)" aria-label="Newer match">↑</button>'
    + '<button type="button" class="sh-btn" data-step="1" title="Older match (n)" aria-label="Older match">↓</button>'
    + '<button type="button" class="sh-btn" data-end title="End the search (Esc)" aria-label="End the search">✕</button>');
  bar.hidden = true;
  chanHead.after(bar);
  const q = bar.querySelector('.sh-q');
  const at = bar.querySelector('.sh-at');
  const barNote = bar.querySelector('.sh-note');

  let cur = null; // slk's search, from its part: { place, query, terms, index, count, ts }
  let stepping = false;
  let said = ['', '']; // the bar's note: [text, kind]

  slk.part('search-here', (html) => {
    const d = html.firstElementChild?.dataset;
    if (d?.query !== cur?.query) said = ['', '']; // a note was on another search
    cur = d ? { place: d.place, query: d.query, terms: d.terms.split('\n').filter(Boolean), index: Number(d.index), count: Number(d.count), ts: d.ts } : null;
    draw();
  });

  function shows() {
    return !!cur && conversation()?.place === cur.place;
  }

  function sayBar(text = '', kind = '') {
    said = [text, kind];
    draw();
  }

  function draw() {
    const [note, kind] = said;
    bar.hidden = !shows() && !note;
    q.textContent = cur ? `“${cur.query}”` : '';
    at.textContent = shows() ? `${cur.index + 1} of ${cur.count}` : '';
    for (const b of bar.querySelectorAll('.sh-btn')) b.hidden = !shows();
    barNote.dataset.kind = kind;
    barNote.textContent = note;
  }

  async function step(d) {
    if (!shows() || stepping) return;
    const from = cur.index;
    const wraps = d > 0 ? from === cur.count - 1 : from === 0;
    const [team, where] = cur.place.split(' ');
    stepping = true;
    sayBar();
    post('search-step', { team, channel: where.split('/')[0], query: cur.query, from, step: d }, (state, reason) => {
      stepping = false;
      if (state === 'done') sayBar(wraps ? 'Search wrapped' : '');
      else sayBar(reason, state);
    });
  }

  function end() {
    if (!shows()) return;
    const [team, where] = cur.place.split(' ');
    sayBar();
    post('search-here', { team, channel: where.split('/')[0], query: '' }, (state, reason) => {
      if (state !== 'done') sayBar(reason, state);
    });
  }

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.sh-btn');
    if (!b) return;
    if ('end' in b.dataset) end();
    else step(Number(b.dataset.step));
  });

  // The words of slk's search, marked in the conversation, as slk marks
  // them; folded as slk folds them (text.Fold), so case and accents
  // aside.
  const fold = (s) => s.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC').toLowerCase();
  function markTerms() {
    if (!window.CSS?.highlights) return;
    CSS.highlights.delete('slk-search-here');
    if (!shows() || !cur.terms.length) return;
    const ranges = [];
    const walk = document.createTreeWalker(channel, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest('.msg .body') && !n.parentElement.closest('.acts') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
    });
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.data;
      // f is s folded; from[i] is where f's unit i starts in s.
      let f = '';
      const from = [];
      let i = 0;
      for (const ch of s) {
        const g = fold(ch);
        for (let k = 0; k < g.length; k++) from.push(i);
        f += g;
        i += ch.length;
      }
      from.push(s.length);
      for (const t of cur.terms) {
        for (let x = f.indexOf(t); x >= 0; x = f.indexOf(t, x + t.length)) {
          const r = new Range();
          r.setStart(n, from[x]);
          r.setEnd(n, from[x + t.length] ?? s.length);
          ranges.push(r);
        }
      }
    }
    if (ranges.length) CSS.highlights.set('slk-search-here', new Highlight(...ranges));
  }

  slk.marks.push({
    clear() {},
    apply() {
      if (landed !== null) {
        const asked = landed;
        landed = null;
        sent = null;
        if (!asked) view.close();
        else if (shows() && cur.query === asked) view.close();
        else viewSay('', `No messages in ${conversation()?.name || 'this conversation'} match “${asked}”.`);
      }
      draw();
      reveal();
      markTerms();
    },
  });
  // The match slk is on shows whole: a message one of his rules folds
  // (foldrules.js) opens as the search comes to it, once, so z folds it
  // again while the search stands.
  let revealed = '';
  function reveal() {
    const on = shows() ? `${cur.place} ${cur.query} ${cur.ts}` : '';
    if (on === revealed) return;
    const el = on && document.getElementById(`c-${cur.ts}`);
    if (on && !el) return;
    revealed = on;
    if (el) slk.foldrules.whole(el);
  }

  // ---------- Keys ----------
  const inChannel = () => slk.col === channel && !slk.list?.active() && !slk.pinnedList?.active() && !frameEl.classList.contains('has-view');
  // An action, so the key line names it where it works: in the list `/`
  // is the list's filter (listfilter.js), and in the thread column
  // nothing, as in slk.
  slk.action({
    name: 'search-here',
    label: 'Search this conversation',
    hint: 'Search here',
    key: '/',
    order: 98,
    group: 'Search in the conversation',
    applies: () => inChannel() && !!conversation(),
    run: () => {
      askHere = true;
      view.open();
    },
  });
  // n, N and Esc while slk holds a search: actions, so the key line
  // names them while they work, first after Move.
  for (const [key, label, hint, run] of [['n', 'Older match', 'Older', () => step(1)], ['N', 'Newer match', 'Newer', () => step(-1)], ['Escape', 'End the search', 'End search', end]]) {
    slk.action({ name: `search-here-${key}`, label, hint, key, keyLabel: key === 'Escape' ? 'Esc' : key, order: 97, line: 5, group: 'Search in the conversation', applies: () => inChannel() && shows(), run });
  }

  // Tab in the search field, for All keys.
  slk.mode({
    active: () => false,
    group: 'Search in the conversation',
    hints: () => [{ keys: ['Tab'], label: 'In the search field: all of Slack or this conversation' }],
  });
})();

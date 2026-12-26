// Moving between conversations with slk's keys: a and A open the next
// and the previous unread conversation, Z the previous one with a
// mention, Ctrl+H and Ctrl+L go back and forward through the
// conversations slk visited, Ctrl+A opens Activity or leaves it, and P
// opens Jump to take a pasted link to a Slack message. Each is an action
// slk runs through its own key's code; slk works out where to go, and
// the page follows slk there. When slk does not move, a line under the
// header of the keyboard's column says why.
//
// Jump takes a pasted link: while its field holds a link to a Slack
// message, its rows give way to one row that opens the link, as slk's
// Open Slack link dialog (P in slk) does, and Jump asks Slack nothing.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // A line under each column's header, after the lines already there
  // (the thread's own, columns.js); say uses the one the keyboard's
  // column shows.
  const notes = ['chan-head', 'head'].map((id) => {
    const p = document.createElement('p');
    p.className = 'note head-note move-note';
    p.setAttribute('role', 'status');
    let at = document.getElementById(id);
    while (at.nextElementSibling?.classList.contains('head-note')) at = at.nextElementSibling;
    at.after(p);
    return p;
  });
  const shows = (el) => !!el && el.getClientRects().length > 0;
  let saying = 0;
  function say(text, kind) {
    for (const n of notes) n.textContent = '';
    clearTimeout(saying);
    if (!text) return;
    const [chan, thr] = notes;
    const inThread = slk.col?.id === 'thread' && shows(document.getElementById('head'));
    const n = inThread || !shows(document.getElementById('col-chan')) ? thr : chan;
    n.textContent = text;
    n.dataset.kind = kind;
    saying = setTimeout(() => say(''), 6000);
  }
  slk.sayMove = say;

  // team is the workspace the page shows.
  function team() {
    return document.querySelector('#list .ls')?.dataset.team || slk.target().team;
  }

  // move asks slk to move as one of its keys does (what names the key).
  // done runs once slk has moved, with the request's id; tell says why
  // it did not (say, by default). on names what he pressed, where the
  // press landed somewhere else (slk.post).
  async function move(type, fields = {}, { done, tell = say, what = '', on } = {}) {
    const id = newID();
    say('');
    tell('');
    const res = await slk.post({ type, id, team: team(), channel: '', thread: '', message: '', ...fields }, { on });
    if (res?.status !== 202) {
      // A move changes nothing: he can press its key (what) again.
      tell(res?.text || (what ? `slk did not answer. Press ${what} again.` : 'slk did not answer. Look at slk, then try again.'), 'failed');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'refused' || state === 'failed') tell(reason, state);
      else if (state === 'done') done?.(id);
    });
  }
  slk.move = move;

  // slk's walks move it to a conversation (or to Activity), which the
  // thread view does not show: once slk has moved, the Slack view shows
  // in its place (unpinned.js, toSlack), whatever he did since the key:
  // slk closes the thread it showed, and the thread view would show
  // nothing. Ctrl+A alone keeps the thread, which then shows beside
  // Activity. While he did nothing since (the walk's token) his keys go
  // to the conversation at once; after Ctrl+A, keys he took on in the
  // thread stay in it. A walk with nowhere to go leaves the thread view
  // on its thread, with slk's words under its header.
  const walked = slk.late('walk', { asks: ['walk-unread', 'walk-mentions', 'walk-history', 'toggle-activity'] });
  const walk = (type, fields = {}, what = '') => move(type, fields, { what, done: (id) => slk.threadFull?.toSlack(walked.of(id), true) });
  slk.key('a', () => walk('walk-unread', { step: 1 }, 'a'), { label: 'Go to next unread conversation', group: 'Move', at: 'everywhere' });
  slk.key('A', () => walk('walk-unread', { step: -1 }, 'A'), { label: 'Go to previous unread conversation', group: 'Move', at: 'everywhere' });
  slk.key('Z', () => walk('walk-mentions', { step: -1 }, 'Z'), { label: 'Go to previous mention', group: 'Move', at: 'everywhere' });
  slk.key('Ctrl+H', () => walk('walk-history', { step: -1 }, 'Ctrl+H'), { label: 'Go back', group: 'Move' });
  slk.key('Ctrl+L', () => walk('walk-history', { step: 1 }, 'Ctrl+L'), { label: 'Go forward', group: 'Move' });
  slk.key('Ctrl+A', () => walk('toggle-activity'), { label: 'Open or leave Activity', inActions: () => (slk.viewKey?.().startsWith('activity ') ? 'Leave Activity' : 'Open Activity'), group: 'Move' });

  // ---------- A pasted link in Jump ----------

  // slackLink says whether text is a link to a Slack message, as slk's
  // Open Slack link dialog takes it; slk checks it again.
  const slackLink = (text) => /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.slack\.com\/archives\/[A-Z0-9]+\/p\d{11,}(\?\S*)?$/i.test(text.trim());

  const shade = document.querySelector('.jump-shade');
  const panel = shade?.querySelector('.jump-panel');
  const input = panel?.querySelector('input');
  const jumpNote = panel?.querySelector('.jump-note');
  if (!input) return;
  const asked = input.placeholder;
  const row = document.createElement('div');
  row.className = 'jump-link';
  row.setAttribute('role', 'listbox');
  row.innerHTML = '<button type="button" class="jump-open" tabindex="-1" role="option" aria-selected="true">'
    + '<span class="g" aria-hidden="true"><svg class="i" viewBox="0 0 16 16"><path d="M7 9a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9 7a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.8-.8"/></svg></span>'
    + '<span class="nm">Open this Slack link</span><span class="why"></span></button>';
  panel.querySelector('.jump-rows').before(row);
  const where = row.querySelector('.why');
  const openBtn = row.querySelector('.jump-open');

  // linked shows the link's row in place of Jump's rows while the field
  // holds a link: true when it does.
  function linked() {
    const on = slackLink(input.value);
    if (on !== panel.classList.contains('has-link')) {
      panel.classList.toggle('has-link', on);
      slk.keyline();
    }
    if (on) where.textContent = new URL(input.value.trim()).hostname.replace(/\.slack\.com$/, '');
    return on;
  }

  // openLink asks slk to open the field's link; Jump closes once slk has.
  // From the thread view the link's thread will fill the view: the
  // sidebar shows its row at once, and slk lists it (full; unpinned.js).
  // The link's row carries the page's sign of the wait (on: Enter is
  // pressed in the field).
  function openLink() {
    const url = input.value.trim();
    const row = slk.threadFull?.opening(url);
    move('open-slack-link', { url, ...(row ? { full: true } : {}) }, {
      on: openBtn,
      done() {
        row?.done();
        close();
      },
      tell(text, kind) {
        if (text) row?.done();
        sayInJump(text, kind);
      },
    });
  }
  function sayInJump(text, kind = '') {
    jumpNote.dataset.kind = kind;
    jumpNote.textContent = text;
  }
  function close() {
    if (!shade.hidden) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  // Ahead of Jump's own listeners (on the field): a link is not searched
  // for, and Enter opens it.
  shade.addEventListener('input', (e) => {
    if (e.target === input && linked()) e.stopPropagation();
  }, true);
  shade.addEventListener('keydown', (e) => {
    if (e.target !== input || e.isComposing || e.key !== 'Enter' || !linked()) return;
    e.preventDefault();
    e.stopPropagation();
    openLink();
  }, true);
  row.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the cursor
  row.addEventListener('click', (e) => {
    e.stopPropagation();
    openLink();
  });
  // Jump opens empty, or holding the link a paste opened it with: the
  // link's row follows the field, and the field asks for what P opened it
  // for.
  let viaP = false;
  new MutationObserver(() => {
    if (shade.hidden) {
      viaP = false;
      input.placeholder = asked;
      return;
    }
    linked();
    if (viaP) input.placeholder = 'Paste a link to a Slack message, or jump to a conversation';
  }).observe(shade, { attributes: true, attributeFilter: ['hidden'] });

  // A link to a Slack message pasted while no field has the cursor opens
  // Jump holding it, so Enter opens it: nothing opens on the paste alone.
  document.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain') || '';
    if (e.defaultPrevented || inField() || slk.top() || !slackLink(text)) return;
    e.preventDefault();
    slk.jump?.open();
    input.value = text.trim();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // P, slk's key for its Open Slack link dialog, opens Jump asking for a
  // link.
  slk.key('P', () => {
    viaP = true;
    slk.jump?.open();
  }, { label: 'Open a pasted Slack link…', group: 'Move', at: 'everywhere' });
  // While a link shows, the key line says what Enter does: ahead of
  // Jump's own hints, which are active as long as Jump is open.
  slk.modes.unshift({
    active: () => !shade.hidden && panel.classList.contains('has-link'),
    hints: () => [
      { keys: ['↵'], label: 'Open link', run: openLink },
      { keys: ['Esc'], label: 'Close', run: close },
    ],
  });
})();

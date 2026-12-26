// New thread, the picker, and the plain Slack view, in the t3 look
// (docs/fork.md, "Pinned threads", "The picker and plain Slack"): the
// frame's 'pick' and 'slack' views (slk.pinned.view). The picker is
// Slack's own lists with a bar over them: the keyboard moves through the
// channel list and the conversation or a view (the middle list) as in
// plain Slack, the thread under the middle list's cursor shows in a
// preview beside it once the cursor rests for 150 ms, and Enter pins it
// and opens it, f pins it and stays, Esc pins nothing and goes back.
// slk reads the preview from its cache (preview-thread), which marks
// nothing read, and decides every pin (pin-thread, and
// pin-thread-in-place for the pin that stays): this script sends what
// the reader picked and draws what slk sent.
//
// Which columns show is the frame's data-room (picker.css): the column
// the keyboard is in, 'list', 'mid' or 'right', which narrow windows
// show alone or with a neighbour (spec section 8).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const keys = slk.pinned.keys;
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const t3 = () => document.documentElement.dataset.look === 't3';
  const view = () => (t3() ? frameEl.dataset.view || '' : '');
  const picking = () => view() === 'pick';
  const slackLike = () => view() === 'pick' || view() === 'slack';
  const side = document.getElementById('col-side');
  const chanCol = document.getElementById('col-chan');
  const slot = document.getElementById('pinned');

  // ---------- Late arrivals ----------

  // slk's answer to a pin: with open, the frame shows the thread view
  // and the keyboard goes to the thread, once slk has opened it and only
  // while the reader did nothing since.
  const pinAnswered = slk.late('picker pin', { asks: ['pin-thread'] });
  // An Undo of the pin that opened a thread brings the picker back on
  // the row it was on, under the same rule.
  const undoOfOpened = (a) => a.type === 'undo-thread-move' && !!lastOpened && `${a.channel}/${a.thread}` === lastOpened.key;
  const undoAnswered = slk.late('picker undo', { asks: undoOfOpened });
  // The preview moves no cursor and no keyboard: it is drawn only for
  // the row the cursor is on when it arrives. Registered so the walk of
  // late arrivals (tools/pagetest/late.mjs) checks that it takes nothing.
  slk.late('picker preview', { asks: ['preview-thread'] });

  // ---------- The middle list's cursor ----------

  // cursor is the thread under the middle list's cursor: a view's row
  // (the Inbox, Threads) when a view shows, else the conversation's
  // selected message; null for none. key is "C/ts", as slk names it.
  function cursor() {
    if (frameEl.classList.contains('has-view')) return threadAt(chanCol.querySelector('.vrow.at'));
    return slk.col === channel ? threadAt(slk.selected()?.el) : null;
  }
  // threadAt is the thread of the view's row or the conversation's
  // message that holds target, as cursor names it; null for none.
  function threadAt(target) {
    if (frameEl.classList.contains('has-view')) {
      const row = target?.closest?.('.vrow');
      if (!row || !chanCol.contains(row)) return null;
      const d = row.dataset;
      const team = document.querySelector('#list .ls')?.dataset.team || '';
      return { team, channel: d.channel || '', thread: d.thread || '', key: d.thread ? `${d.channel}/${d.thread}` : '', row };
    }
    const el = target?.closest?.('article.msg');
    if (!el || !channel.contains(el)) return null;
    const [team, where] = slk.place(el).split(' ');
    const ch = (where || '/').split('/')[0];
    const ts = el.id.slice(2);
    return { team, channel: ch, thread: ts, key: `${ch}/${ts}`, el };
  }

  // pinnedNow says slk lists the thread key as pinned: the sidebar has
  // its row, or the preview or the replies line says so.
  function pinnedNow(c) {
    if (!c?.key) return false;
    const k = CSS.escape(c.key);
    if (slot.querySelector(`.pn-row:not([data-unpinned])[data-key="${k}"]`)) return true;
    if (side.querySelector(`.pv[data-key="${k}"][data-pinned]`)) return true;
    return !!c.el?.querySelector('.replies[data-pinned]') || c.row?.hasAttribute('data-pinned');
  }

  // ---------- The preview ----------

  let part = null; // the thread-preview part's .pv as slk drew it last
  let wantKey = null; // the cursor's key the preview follows, null when not picking
  let rest = 0;
  let inPreview = false; // the keyboard is in the preview's column
  const previewKeys = () => slk.keyboardIn('preview', inPreview); // or is supposed there (slk.runnable)

  slk.part('thread-preview', (html) => {
    part = html.firstElementChild || null;
    drawPreview();
  });

  // drawPreview shows slk's preview when it is of the thread under the
  // cursor; one of another row (the cursor has moved on) is not drawn,
  // and the preview drawn already dims until the cursor's own arrives.
  function drawPreview() {
    if (!picking()) {
      if (side.firstChild) side.replaceChildren();
      inPreview = false;
      return;
    }
    const mine = part && part.dataset.key === (wantKey ?? '');
    const shownEl = side.querySelector(':scope > .pv');
    if (mine) {
      const top = shownEl?.dataset.key === part.dataset.key ? shownEl.querySelector('.pv-stream')?.scrollTop ?? 0 : 0;
      const copy = part.cloneNode(true);
      side.replaceChildren(copy);
      const s = copy.querySelector('.pv-stream');
      if (s) slk.ownScroll(s, (x) => { x.scrollTop = top; });
    } else if (shownEl && shownEl.dataset.key !== (wantKey ?? '')) {
      shownEl.classList.add('stale');
    }
    drawDraft();
  }

  // follow has the preview follow the cursor: 150 ms after it rests on
  // a row, slk is asked for that row's thread. The ask is quiet: slk
  // sends the part, and no outcome.
  function follow() {
    if (!picking()) {
      wantKey = null;
      clearTimeout(rest);
      return;
    }
    const c = cursor();
    const key = c?.key || '';
    if (key === wantKey) return;
    wantKey = key;
    drawPreview();
    clearTimeout(rest);
    rest = setTimeout(() => {
      if (!picking() || (cursor()?.key || '') !== key) return;
      slk.post({ type: 'preview-thread', id: newID(), team: c?.team || slk.target().team || '', channel: c?.channel || '', thread: key ? c.thread : '', message: '' });
    }, 150);
  }

  // ---------- The sidebar's draft row ----------

  // The dashed "New thread · Picking" row at the top of the pinned list
  // while the picker is open; its title is the preview's (slk's words:
  // the thread's title, "Already pinned: …", or "Move to a thread").
  const draft = make('div', 'pn-draft');
  draft.innerHTML = '<div class="pn-dl1"><span class="pn-dnew"></span><span class="pn-dpick">Picking</span></div><div class="pn-dttl"></div>'
    + '<button type="button" class="pn-dx" tabindex="-1" title="Cancel   Esc" aria-label="Cancel New thread"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg></button>';
  draft.querySelector('.pn-dnew').append(slot.querySelector('.pn-nav[data-nav="new"] svg')?.cloneNode(true) || '', 'New thread');
  draft.addEventListener('mousedown', (e) => e.preventDefault());
  draft.querySelector('.pn-dx').addEventListener('click', () => cancel());
  function drawDraft() {
    const list = slot.querySelector('.pn-list');
    if (!picking() || !list) {
      draft.remove();
      return;
    }
    if (!draft.querySelector('.pn-dnew svg')) draft.querySelector('.pn-dnew').prepend(slot.querySelector('.pn-nav[data-nav="new"] svg')?.cloneNode(true) || '');
    const pv = side.querySelector(':scope > .pv:not(.stale)');
    if (pv) draft.querySelector('.pn-dttl').textContent = pv.dataset.draft || '';
    if (list.firstElementChild !== draft) list.prepend(draft);
  }
  // pinned.js draws the sidebar afresh: the draft row goes back on top.
  new MutationObserver(drawDraft).observe(slot, { childList: true });

  // ---------- Open, cancel ----------

  let from = ''; // the view the picker opened from, for Esc

  // open opens the picker where the reader last was in Slack: the same
  // conversation or view, the same message or row under the cursor (the
  // newest message when none was), with the keyboard in the middle list.
  function open() {
    if (!t3() || picking()) return;
    const was = view();
    if (!slk.pinned.view('pick')) return;
    from = was;
    lastOpened = null;
    slk.pinnedList?.leave();
    slk.list?.leave();
    inPreview = false;
    slk.focusColumn(channel);
    if (!frameEl.classList.contains('has-view') && !channel.querySelector('article.msg.sel')) select([...channel.querySelectorAll('article.msg')].at(-1));
    after();
  }
  slk.pinned.newThread = open;

  // cancel closes the picker, pins nothing, and goes back to the view it
  // opened from, with the keyboard where it was there. The thread view
  // it opened from may have lost its thread since (a walk, slk closing
  // it): the Slack view then, as the thread view would show nothing.
  function cancel() {
    if (!picking()) return;
    const back = from === 'thread' && thread.firstElementChild?.dataset.thread ? 'thread' : 'slack';
    if (!slk.pinned.view(back)) return;
    inPreview = false;
    if (back === 'thread') slk.focusColumn(thread);
    after();
  }

  // after redraws what follows the view and the cursor.
  function after() {
    follow();
    drawPreview();
    room();
    slk.keyline();
  }

  // ---------- Pin ----------

  let lastOpened = null; // { key, from } of the last Pin and open, for Undo

  // pin has slk pin the thread c, by default the cursor's, and with open
  // open it (pin-thread; without, pin-thread-in-place, which moves
  // nothing): on a thread pinned already, open opens it and f
  // unpins it.
  async function pin(open, c = cursor()) {
    if (!c?.thread) return;
    if (!open && pinnedNow(c)) return send('unpin-thread', c, {});
    // A pin in place moves nothing, so no key waits for it: what he
    // pressed f on, the message or the view's row, carries the page's
    // sign until slk answers, and f again sends nothing more (send). A
    // click on the message's own Pin button signs that button.
    send(open ? 'pin-thread' : 'pin-thread-in-place', c, {}, (state, id) => {
      if (state !== 'done' || !open) return;
      const since = pinAnswered.of(id);
      if (!slk.may(since)) return;
      lastOpened = { key: c.key, from };
      if (picking() && slk.pinned.view('thread', since)) {
        inPreview = false;
        slk.pinnedList?.leave();
        slk.focusColumn(thread, since);
      }
      after();
    }, open ? undefined : c.el || c.row);
  }

  // send posts an action on the thread c; a refusal or a failure says
  // why in a toast, by the key line. on names what he pressed, for the
  // page's sign (pending.js): while a request like this one carries it,
  // slk not having answered, the same press sends nothing more, and a
  // refusal or no answer says why under the message he pressed it on.
  // What the last press on that message said goes as this one is made,
  // as for every act on a message (slk.act). A click that is held back
  // drew the message's bar again (select.js), so the sign is drawn again
  // on the button it now has.
  async function send(type, c, fields, track = null, on = undefined) {
    const action = { type, team: c.team, channel: c.channel, thread: c.thread, message: '', ...fields };
    if (on && slk.awaits(action)) return slk.sign.redraw();
    const msg = on?.matches('article.msg') ? on : null;
    if (msg) {
      notes.delete(msg.id);
      redraw();
    }
    const say = (state, reason) => (msg ? note(msg.id, state, reason) : slk.toast(reason, state));
    const id = newID();
    // A key lands on no control, so the sender names what carries the
    // sign; a click's sign is on the control he clicked, which the page
    // finds itself (pending.js).
    const res = await slk.post({ ...action, id }, { on: slk.inAct() && act.kind === 'key' ? on : undefined });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') say(state, reason);
        track?.(state, id);
      });
      return;
    }
    say('failed', res?.text || (on ? `slk did not answer. Press ${keys.pin} again.` : 'slk did not answer. Look at slk, then try again.'));
  }

  // Undo of the pin that opened a thread: slk unpins it, and the picker
  // comes back on the row it was on. The sidebar sends the Undo and
  // tracks its outcome (pinned.js); this hears the same outcome, after
  // the sidebar's own.
  slk.posted((a, res) => {
    if (!undoOfOpened(a)) return;
    const was = lastOpened;
    const back = (state) => {
      const since = undoAnswered.of(a.id);
      if (state !== 'done' || !slk.may(since)) return;
      if (!slk.pinned.view('pick', since)) return;
      from = was.from;
      lastOpened = null;
      slk.pinnedList?.leave();
      slk.focusColumn(channel, since);
      const [ch, ts] = was.key.split('/');
      const row = chanCol.querySelector(`.vrow[data-channel="${CSS.escape(ch)}"][data-thread="${CSS.escape(ts)}"]`);
      const el = document.getElementById(`c-${ts}`);
      // A view's row, through the view's own list (page.js slk.rows); a
      // list that does not hold the row keeps nothing of it.
      if (row) slk.rows.lists.find((l) => l.name.startsWith('view ') && l.set(row, since) === row);
      else if (el && channel.contains(el)) select(el, since);
      after();
    };
    res.then(() => setTimeout(() => slk.track(a.id, back)));
  });

  // ---------- Keys ----------

  // The picker's keys, ahead of the lists' own while it is open (the
  // Inbox and the views take every key while the keyboard is in them):
  // Enter pins and opens, f pins and stays (or unpins), Esc cancels; in
  // the preview j and k scroll it. In plain Slack, f pins (or unpins) the
  // thread under the cursor.
  // toPage is the plain keys the preview leaves to the page: the
  // columns' (h, l), All keys, Tab and New thread.
  const toPage = ['?', ',', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', keys.newThread];
  slk.letsThrough.push(() => (slackLike() && inPreview ? toPage : null));
  addEventListener('keydown', (e) => {
    if (!slackLike() || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented || inField() || slk.top()) return;
    if (slk.pinnedList?.active()) return;
    const k = e.key;
    let fn = null;
    if (slk.list?.active()) {
      if (k === 'Escape' && picking()) fn = cancel;
    } else if (slk.col === channel || inPreview) {
      const scrollPreview = (d) => () => slk.ownScroll(side.querySelector('.pv-stream'), (s) => s.scrollBy({ top: d * 60 }));
      if (picking() && k === 'Enter') fn = () => pin(true);
      else if (k === keys.pin) fn = () => pin(false);
      else if (k === 'Escape' && picking()) fn = cancel;
      else if (inPreview && (k === 'j' || k === 'ArrowDown')) fn = scrollPreview(1);
      else if (inPreview && (k === 'k' || k === 'ArrowUp')) fn = scrollPreview(-1);
      else if (inPreview && !toPage.includes(k)) fn = () => {};
    }
    if (!fn) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
    after();
  }, true);
  // In plain Slack, Esc that nothing on the page took (Esc ends a search
  // in the conversation, searchhere.js) moves the keyboard to the sidebar.
  // The page's one Esc key (threadstate.js's slk.key) runs it: the
  // page's key handler takes every Esc no action and no layer took.
  function escToSidebar() {
    if (!slackLike() || picking()) return false;
    if (slk.pinnedList?.active() || slk.list?.active() || !(slk.col === channel || inPreview)) return false;
    if (!slk.pinnedList?.reachable() || frameEl.classList.contains('covered')) return false;
    slk.pinnedList.enter('nav:slack');
    after();
    return true;
  }

  // n opens the picker from anywhere outside a field (the sidebar passes
  // it on), and from the channel list.
  slk.action({
    name: 'new-thread',
    label: 'Start a new thread…',
    hint: 'New thread',
    key: keys.newThread,
    order: 98,
    // On the key line it follows a message's own keys (Delete's 50) and
    // comes before the rest, so a selected message's many keys do not
    // push it off the line at 1440.
    line: 55,
    inList: true,
    group: 'Pinned threads',
    at: 'everywhere',
    applies: () => t3() && !!view() && !picking(),
    run: open,
  });

  // The message's own "Pin" button, on the selected message and the one
  // under the mouse, in the picker and in plain Slack: it pins the
  // message's thread and stays (or unpins it), as f does.
  slk.action({
    name: 'pin-here',
    get label() {
      return pinnedNow(cursor()) ? 'Unpin' : picking() ? 'Pin and stay' : 'Pin';
    },
    key: keys.pin,
    order: 16,
    // No group: All keys has f's line from the thread's key (threadstate.js).
    icon: '<path d="M9.8 2.5 13.5 6.2l-2.1.8-2.6 2.6.3 3-1.4 1.4-2.3-2.3L3 14.1M5.4 11.7 3.1 9.4l1.4-1.4 3 .3 2.6-2.6z"/>',
    applies: (msg) => slackLike() && !!msg && msg.col === channel && !msg.pending,
    run: () => pin(false),
  });

  // While the picker is open the key line names its keys where the
  // keyboard is: the middle list or the preview.
  slk.mode({
    ahead: true,
    group: 'New thread',
    active: () => picking() && !slk.list?.active() && !slk.pinnedList?.active() && (slk.col === channel || previewKeys()),
    all: () => [
      { keys: ['j', 'k'], label: 'Move or scroll the preview' },
      { keys: ['h', 'l'], label: 'Columns' },
      { keys: ['↵'], label: 'Pin and open' },
      { keys: [keys.pin], label: 'Pin or unpin and stay' },
      { keys: ['/'], label: 'Search' },
      { keys: ['Ctrl+P'], label: 'Jump to a channel' },
      { keys: ['Esc'], label: 'Cancel' },
    ],
    hints: () => {
      const c = cursor();
      const on = pinnedNow(c);
      const out = [{ keys: ['j', 'k'], label: previewKeys() ? 'Scroll' : 'Move' }, { keys: ['h', 'l'], label: 'Columns' }];
      if (c?.thread) {
        out.push({ keys: ['↵'], label: on ? 'Open' : 'Pin and open', run: () => cursor()?.key === c.key && pin(true) });
        out.push({ keys: [keys.pin], label: on ? 'Unpin' : 'Pin and stay', run: () => cursor()?.key === c.key && pin(false) });
      }
      if (!previewKeys() && !frameEl.classList.contains('has-view')) out.push({ keys: ['/'], label: 'Search', run: () => slk.runAction(slk.actions.find((a) => a.name === 'search-here')) }); // searchhere.js
      if (slk.jump) out.push({ keys: ['Ctrl+P'], label: 'Jump to a channel', run: slk.jump.open });
      out.push({ keys: ['Esc'], label: 'Cancel', run: cancel });
      return out;
    },
  });

  // ---------- Mouse ----------

  // In the picker a double click on a message or a row pins it and opens
  // it: its second click (detail 2), which the page judges as it judges
  // every press (page.js: the second press of a multi-click acts only on
  // what the first one hit); the preview's main button does the same, and
  // its "‹ List" goes back to the list in a narrow window.
  chanCol.addEventListener('click', (e) => {
    if (e.detail !== 2 || !picking() || e.target.closest('a, button, input, textarea')) return;
    // The thread it was on, never the cursor's: the second click selects
    // a word, so the page's own select skips it (select.js).
    const c = threadAt(e.target);
    if (!c?.thread) return;
    if (c.row) slk.rows.lists.find((l) => l.name.startsWith('view ') && l.set(c.row) === c.row);
    else select(c.el);
    pin(true, c);
    after();
  });
  side.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });
  side.addEventListener('click', (e) => {
    if (e.target.closest('.pv-go')) {
      const pv = e.target.closest('.pv');
      if (pv.dataset.key === cursor()?.key) pin(true);
    } else if (e.target.closest('.pv-back')) {
      slk.columns.go(channel);
    } else {
      enterPreview();
    }
    after();
  });

  // ---------- The keyboard in the preview ----------

  function enterPreview() {
    if (!picking() || !side.firstElementChild) return false;
    slk.pinnedList?.leave();
    slk.list?.leave();
    slk.focusColumn(channel);
    inPreview = true;
    after();
    return true;
  }
  function leavePreview() {
    if (!inPreview) return;
    inPreview = false;
    after();
  }
  document.addEventListener('focusin', () => {
    if (inField()) leavePreview();
  });
  for (const el of [slot, document.getElementById('list'), chanCol]) el.addEventListener('click', leavePreview);

  // ---------- Rooms: which columns show ----------

  // room names the column the keyboard is in, as the frame's data-room,
  // for picker.css to show it (and its neighbour) in a narrow window. The
  // sidebar is no room: the column shown beside it stays.
  function room() {
    if (!slackLike()) {
      delete frameEl.dataset.room;
      return;
    }
    let r = frameEl.dataset.room || 'mid';
    if (slk.list?.active()) r = 'list';
    else if (slk.pinnedList?.active()) r = frameEl.dataset.room || 'mid';
    else if (inPreview || (slk.col === thread && view() === 'slack')) r = 'right';
    else if (slk.col === channel) r = 'mid';
    if (frameEl.dataset.room !== r) slk.keepPlaces(() => { frameEl.dataset.room = r; });
  }
  const keyline = slk.keyline;
  slk.keyline = function () {
    room();
    follow();
    return keyline.call(this);
  };

  // ---------- Slack's list: its heading and its filter ----------

  // In the Slack and pick views the channel list is Slack's list: headed
  // "Slack" (the workspace's name is the sidebar's), with the filter's
  // field at its top. The slk look, and the thread view, draw neither.
  const head = make('h2', 'sl-head');
  head.textContent = 'Slack';
  const find = make('button', 'sl-find');
  find.type = 'button';
  find.tabIndex = -1;
  find.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg><span>Channel or person</span><kbd>/</kbd>';
  find.addEventListener('mousedown', (e) => e.preventDefault());
  find.addEventListener('click', (e) => {
    e.stopPropagation();
    slk.pinnedList?.leave();
    slk.list?.enter();
    slk.listFilter?.hint().run();
    slk.keyline();
  });

  // The back buttons of a window too narrow for two columns: "‹ Slack"
  // over the middle list.
  const backSlack = make('button', 'sl-back');
  backSlack.type = 'button';
  backSlack.tabIndex = -1;
  backSlack.title = 'Slack’s list   h';
  backSlack.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m10 3.5-4.5 4.5 4.5 4.5"/></svg>Slack';
  backSlack.addEventListener('mousedown', (e) => e.preventDefault());
  backSlack.addEventListener('click', (e) => {
    e.stopPropagation();
    slk.columns.go('list');
    after();
  });

  // The bar over the picker's columns. Its keys (the two sentences',
  // .pb-enter and .pb-esc, and the Cancel button's cap) are the
  // picker's: while the keyboard is in the sidebar Enter opens the
  // sidebar's row and Esc goes back to the picker (the key line says
  // so), and the bar shows none of them (picker.css).
  const bar = make('div', 'pickbar');
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span class="nm"></span><span class="tx">Pick the Slack thread to pin.<span class="pb-enter"> <kbd>↵</kbd> pins it and opens it.</span><span class="pb-esc"> <kbd>Esc</kbd> pins nothing.</span></span>'
    + '<button type="button" class="btn pb-cancel" tabindex="-1">Cancel<kbd class="pb-esc">Esc</kbd></button>';
  bar.querySelector('.nm').append(draft.querySelector('.pn-dnew').cloneNode(true));
  bar.querySelector('.pb-cancel').addEventListener('mousedown', (e) => e.preventDefault());
  bar.querySelector('.pb-cancel').addEventListener('click', () => cancel());
  frameEl.append(bar);

  slk.marks.push({
    clear() {},
    apply() {
      const ls = document.querySelector('#list .ls');
      if (ls && ls.firstElementChild !== head) ls.prepend(head);
      if (ls && head.nextElementSibling !== find) head.after(find);
      if (chanCol.firstElementChild !== backSlack) chanCol.prepend(backSlack);
      if (!bar.querySelector('.nm svg')) bar.querySelector('.nm').replaceChildren(draft.querySelector('.pn-dnew').cloneNode(true));
      // After every mark has drawn the cursor (the views' rows mark
      // after this script's).
      queueMicrotask(() => {
        follow();
        drawPreview();
        room();
      });
    },
  });
  // A key or a click that moves the cursor: the preview follows it, once
  // the lists have taken it (they stop it from going further).
  for (const type of ['keydown', 'click']) addEventListener(type, () => setTimeout(follow), true);
  // A change of view moves the columns (columns.js): the thread hidden
  // under the picker, or the preview gone with it.
  new MutationObserver(() => {
    slk.redrawMarks();
    after();
  }).observe(frameEl, { attributes: true, attributeFilter: ['data-view'] });

  // For the columns (columns.js): whether the preview is a place for h
  // and l, and moving the keyboard into it or out.
  slk.picker = {
    place: () => picking() && !!side.firstElementChild, active: previewKeys, enter: enterPreview, leave: leavePreview,
    hidesThread: picking, slackLike, escToSidebar,
  };
  // For Jump (jump.js): beside the pinned sidebar it lists pinned threads
  // too, except in the picker, which pins a thread of Slack's.
  slk.jumpPinned = () => t3() && !!slot.querySelector('.pn') && !picking();
})();

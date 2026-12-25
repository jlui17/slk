// The views slk shows in place of a conversation (Threads, Drafts,
// Activity): the page shows the one slk shows, in the channel column, in
// place of the conversation and its box. Choosing a view in the list
// chooses it in slk (open-view), and the page follows slk.
//
// A view of the page's own (search, search.js) shows in the same place,
// over whatever slk shows there: slk.cover({ key, head, body, closed,
// row }) puts its header and its body in the column (row() is its
// keyboard's row by its own state, or null), and slk.cover(null) gives the
// column back to slk's. Esc in it goes back; slk showing another
// conversation or view closes it too, since the page follows slk. While
// it shows, no row of the list is current: the list marks what the
// column shows.
//
// Each view is a script of its own (views-<name>.js) that describes it:
//
//   (slk.viewDefs ||= []).push({
//     name,          its part is view-<name>, as slk renders it
//     open(row, v),  Enter or a click on a row
//     keys: [{ key, label, icon, applies(row), run(row, v) }],
//     more,          the action that asks slk for more rows, if any
//   })
//
// where v is this script's helpers for the view: send(type, fields),
// which posts an action naming the workspace and says a refusal under
// the view's header, and ask(row, question), the page's own question
// under a row. The page's selected row is its own, as the selected
// message is: j and k (or the arrows), g g and G move it while the
// keyboard is in the channel column, and slk's own cursor in its view
// stays where it is. A selection outlives a swap, by the row's key.
//
// Its names stay inside one function, so they meet no other script's.
(() => {
  const colBody = document.querySelector('#col-chan .colbody');
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const vhead = make('header', 'head vhead');
  const vnote = make('p', 'note head-note vnote');
  vnote.setAttribute('role', 'status');
  const vstream = make('div', 'stream vstream');
  const vin = make('div', 'vin');
  vstream.append(vin);
  chanHead.after(vhead, vnote);
  chanStream.after(vstream);

  const views = new Map(); // name -> { def, root }: root is the part's, null while slk does not show it
  let shown = null; // the { def, root } on the page
  let place = ''; // the view and workspace drawn, so another one opens at its top
  // askedAt is how many rows the view held when the page last asked slk
  // for more: it asks again only once slk gave more, however often the
  // view draws meanwhile. -1: not asked here, or slk did not take it.
  let askedAt = -1;

  // cover is the page's own view over the column, or null; under is what
  // slk showed there when it opened, so a move of slk's closes it; back
  // is where slk's view under it was scrolled, to go back to.
  let cover = null;
  let under = '';
  let back = null;
  const slkShows = () => `${channel.firstElementChild?.dataset.thread || ''} ${[...views.values()].find((v) => v.root)?.def.name || ''}`;
  slk.cover = (c) => {
    if (c && !c.key) throw new Error('slk.cover: a cover names itself by its key');
    const was = cover;
    if (c && !was) back = vstream.scrollTop;
    cover = c;
    under = slkShows();
    say('', '');
    draw();
    // His act that opens or closes a cover leaves his keys in its column.
    slk.lands('channel');
    if (was && was !== c) was.closed?.();
    // The frame's columns follow it (columns.js): under besideFrom it
    // takes the column back from an open thread.
    slk.redrawMarks();
    slk.keyline();
  };
  // A view slk shows or stops showing in the column on the reader's ask (a
  // row of the list, a conversation, a workspace, a jump, an app's tab)
  // moves the place of his keys with it while he waits for it (page.js,
  // choice): his next key goes there. One slk shows on its own says
  // nothing, and his next key acts where his keys are then (W4).
  const asked = slk.late('view', { asks: ['open-view', 'open-conversation', 'switch-workspace', 'open-direct-message', 'jump', 'jump-to-mark', 'back-jump', 'open-search-result', 'pins-open', 'apphome-tab'] });
  let over = '';
  slk.marks.push({
    clear() {},
    apply() {
      if (cover && slkShows() !== under) slk.cover(null);
      if (slk.overColumn() !== over) slk.may(asked.since());
      over = slk.overColumn();
    },
  });

  function add(def) {
    // The page's selected row of the view, kept by its key (page.js).
    def.kb = slk.rows(`view ${def.name}`, () => (shown?.def === def ? rows() : []), (r) => r.dataset.key);
    views.set(def.name, { def, root: null });
    slk.part(`view-${def.name}`, (html) => {
      views.get(def.name).root = html.firstElementChild;
      draw();
    });
  }
  for (const def of slk.viewDefs || []) add(def);
  slk.view = add;

  // draw shows the view slk shows, if the page draws it, in place of the
  // conversation: its header in the column's header, its rows in the
  // column. Parts apply one by one, so it runs once per view part.
  function draw() {
    shown = cover ? null : [...views.values()].find((v) => v.root) || null;
    frameEl.classList.toggle('has-view', !!(shown || cover));
    frameEl.classList.toggle('covered', !!cover);
    if (cover) {
      if (vhead.firstElementChild !== cover.head) vhead.replaceChildren(cover.head);
      if (vin.firstElementChild !== cover.body) vin.replaceChildren(cover.body);
      return;
    }
    if (!shown) {
      vhead.replaceChildren();
      vin.replaceChildren();
      place = '';
      return;
    }
    const root = shown.root.cloneNode(true);
    const now = `${shown.def.name} ${root.dataset.team}`;
    const top = now !== place ? 0 : back ?? vstream.scrollTop;
    back = null;
    if (now !== place) {
      say('', '');
      askedAt = -1;
    }
    place = now;
    // Rows by their key (slk's name for the row): a commit takes out only
    // the rows it changes.
    const heads = [...root.querySelectorAll(':scope > .head-in')];
    for (const h of heads) h.remove();
    slk.keyed(vhead, heads);
    slk.keyed(vin, [root], (el) => el.dataset.key, holdsRows);
    slk.ownScroll(vstream, (s) => { s.scrollTop = top; });
    mark();
  }

  const rows = () => [...vin.querySelectorAll('.vrow')];
  // holdsRows: a part of a view that holds rows, kept through a commit.
  const holdsRows = (el) => !el.dataset.key && !!el.querySelector('[data-key]');
  const selectedRow = () => shown?.def.kb.el() || null;

  // here says the keyboard is in the view: the channel column has it and
  // the column shows the view. Under the wide width an open thread takes
  // the column's place, but in the t3 look's Slack and pick views, which
  // keep the keyboard's column on the page (picker.js, room).
  function here() {
    const hidden = frameEl.classList.contains('has-thread') && !frameEl.classList.contains('wide') && !slk.picker?.slackLike();
    return !!shown && slk.col === channel && !slk.list?.active() && !slk.pinnedList?.active() && !hidden;
  }

  // mark draws the selected row (its fill, and the bar while the
  // keyboard is here), and the buttons of the keys that apply to it and
  // to the row under the mouse.
  // A row keeps its bar while the keys that apply to it stay the same: a
  // commit that did not change the row leaves its buttons in the page.
  // A button is titled for what it does to its row as slk drew it (the
  // key's hint), as the key line names it for the selected row.
  // The bar of the keyboard's row, drawn again while the keyboard stays
  // on the row (slk drew the row again, or its keys changed), is no new
  // thing: it takes its first style marked (data-again), so it shows
  // whole and does not fade in a second time (motion.css).
  let barAt = ''; // the view and the keyboard's row when the bars were last drawn
  function mark() {
    frameEl.classList.toggle('view-keys', here());
    if (!shown) {
      // A cover's rows keep the buttons it drew on them (the Inbox's
      // Mark done, inbox.js): they are its own.
      if (!cover) for (const el of vin.querySelectorAll('.vacts')) el.remove();
      barAt = '';
      return;
    }
    shown.def.kb.mark();
    for (const r of rows()) {
      const acts = (shown.def.keys || []).filter((k) => k.icon && k.applies(r));
      const had = r.querySelector(':scope > .vacts');
      if (had && had.dataset.keys === acts.map((k) => k.key).join(' ')) continue;
      had?.remove();
      if (!acts.length) continue;
      const bar = make('div', 'vacts');
      bar.dataset.keys = acts.map((k) => k.key).join(' ');
      for (const k of acts) {
        const b = make('button', 'vact');
        b.type = 'button';
        b.title = `${k.hint?.(r) || k.label}   ${k.key}`;
        b.setAttribute('aria-label', k.hint?.(r) || k.label);
        b.innerHTML = `<svg class="i" viewBox="0 0 16 16" aria-hidden="true">${k.icon}</svg>`;
        // Its press brings the keyboard here first, wherever it was (the
        // pinned sidebar, the reply box of the thread beside the view),
        // as a press on the row does: a question it asks holds only here.
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          slk.columns.go(channel);
          select(r, false);
          k.run(r, helpers);
          slk.keyline();
        });
        bar.append(b);
      }
      r.append(bar);
      if (r.classList.contains('at') && barAt === `${place} ${r.dataset.key}`) {
        bar.dataset.again = '';
        void getComputedStyle(bar).opacity;
        delete bar.dataset.again;
      }
    }
    barAt = `${place} ${vin.querySelector('.vrow.at')?.dataset.key}`;
    if (!thread.firstElementChild?.dataset.thread) {
      document.title = vhead.querySelector('.head-in')?.dataset.title || document.title;
    }
  }
  // The bar follows the keyboard (h, l, a click elsewhere): every key and
  // click ends in the key line.
  const keyline = slk.keyline;
  slk.keyline = function () {
    frameEl.classList.toggle('view-keys', here());
    return keyline.call(this);
  };
  slk.marks.push({ clear() {}, apply: mark });

  function select(row, scroll = true) {
    shown.def.kb.set(row);
    mark();
    if (scroll) slk.ownScroll(row, (r) => r.scrollIntoView({ block: 'nearest' }));
  }

  // move steps the selection by d rows, to the ends with ±Infinity. With
  // none selected it starts at the first, where the view opens. Near the
  // end it asks for more, as slk's view does when its end comes on
  // screen.
  function move(d) {
    const all = rows();
    if (!all.length) return;
    const row = Math.abs(d) === Infinity ? all.at(d > 0 ? -1 : 0) : shown.def.kb.move(d);
    select(row);
    if (all.indexOf(row) >= all.length - 3) more();
  }

  function more() {
    const root = vin.querySelector('.vw');
    if (askedAt === rows().length || !shown?.def.more || !root?.dataset.more) return;
    askedAt = rows().length;
    send(shown.def.more, {}, (state) => {
      if (state === 'refused' || state === 'failed') askedAt = -1; // the next move asks again
    });
  }
  vstream.addEventListener('scroll', () => {
    if (vstream.scrollTop + vstream.clientHeight >= vstream.scrollHeight - 300) more();
  });

  // say puts a line under the view's header: why slk did not do what the
  // page asked.
  function say(text, kind) {
    vnote.textContent = text;
    vnote.dataset.kind = kind;
  }

  // send posts an action on the view slk shows: the target names the
  // workspace, and fields the rest. A refusal or failure says why under
  // the header.
  async function send(type, fields, track) {
    const id = newID();
    say('', '');
    const team = vin.querySelector('.vw')?.dataset.team || '';
    const res = await slk.post({ type, id, team, channel: '', thread: '', message: '', ...fields });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') say(reason, state);
        track?.(state, reason);
      });
      return;
    }
    say(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
    track?.('failed');
  }

  // ask puts the page's own question under row, as a message's delete
  // asks: { title, text, yes (the button's word), sends (the action type
  // run posts), run, kind } runs on Enter or y; Esc, n or any other key
  // keeps, Tab moves to Keep. It holds while the row is the selected one
  // and the keyboard is in the view (slk.ask). kind is the view's own
  // kind of question (slk.ask.kind), when it has one.
  const askRow = slk.ask.kind('view-question');
  function ask(row, q) {
    const el = make('div', 'notice vask');
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-label', q.title);
    el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>'
      + '<span class="txt"><b></b> </span><span class="do"><button type="button" class="btn main yes"><kbd>↵</kbd></button>'
      + '<button type="button" class="btn no">Keep <kbd>Esc</kbd></button></span>';
    el.querySelector('b').textContent = q.title;
    el.querySelector('.txt').append(q.text);
    const yes = el.querySelector('.yes');
    yes.prepend(`${q.yes} `);
    const key = row.dataset.key;
    const target = `${q.sends} ${key}`;
    const asked = (q.kind || askRow)({
      el, focus: yes, target,
      put: (e) => {
        const r = rows().find((x) => x.dataset.key === key);
        r?.append(e);
        return r || null;
      },
      selected: () => here() && selectedRow()?.dataset.key === key,
      answers: [{ key: 'y', label: q.yes, button: yes, sends: q.sends, run: q.run }],
      dismiss: { label: 'Keep', button: el.querySelector('.no') },
    });
    if (!asked && slk.ask.waiting(target)) say('slk is still working on your last answer to this. Ask again once it is done.', '');
  }
  const helpers = { send, ask, say };

  // rowNow is the row a hint drawn for drawn acts on when it is clicked:
  // the keyboard's row now, if the view still shows with the keyboard
  // here and that row is drawn's (by its key) and on screen, as
  // slk.runAction does for a message's hints.
  function rowNow(drawn) {
    const now = here() ? selectedRow() : null;
    return now && now.dataset.key === drawn.dataset.key && slk.ask.onScreen(now) ? now : null;
  }

  function open(row) {
    select(row, false);
    shown.def.open(row, helpers);
  }

  // A click on a row selects it, brings the keyboard here and opens it,
  // as in the Slack app; a click on a link in it does only what that
  // does, and one on a button of a key (mark) brings the keyboard here
  // and does what the key does. A mention in the row's text is a chip
  // there, with no card to open (people.js opens one in a message): a
  // click on it is a click on the row. A row of a cover is the cover's
  // (inbox.js).
  vin.addEventListener('click', (e) => {
    const row = e.target.closest('.vrow');
    if (!row || !shown || e.target.closest('a, button:not(.mention), .vask')) return;
    slk.list?.leave();
    slk.focusColumn(channel);
    open(row);
    slk.keyline();
  });

  // A button of the view's header that names a key of the view
  // (Activity's Unread only) does what that key does.
  vhead.addEventListener('click', (e) => {
    const name = e.target.closest('button[data-key]')?.dataset.key;
    const key = name && (shown?.def.keys || []).find((x) => x.key === name && x.applies(selectedRow()));
    if (!key) return;
    key.run(selectedRow(), helpers);
    slk.keyline();
  });

  // The view's keys, ahead of the page's while the keyboard is here.
  let chord = false;
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey || e.altKey || e.ctrlKey || inField() || slk.top()) return;
    if (!here() || e.defaultPrevented) {
      chord = false;
      return;
    }
    const first = chord;
    chord = false;
    const row = selectedRow();
    const k = e.key;
    let fn = null;
    if (k === 'g' && !first) {
      chord = true;
      e.preventDefault();
      return;
    }
    if (k === 'g') fn = () => move(-Infinity);
    else if (k === 'j' || k === 'ArrowDown') fn = () => move(1);
    else if (k === 'k' || k === 'ArrowUp') fn = () => move(-1);
    else if (k === 'G') fn = () => move(Infinity);
    else if (k === 'Enter' && vhead.contains(document.activeElement)) return; // Enter presses the header's button the cursor is on
    else if (k === 'Enter') fn = row && (() => open(row));
    else {
      const key = (shown.def.keys || []).find((x) => x.key === k && x.applies(row));
      fn = key && (() => key.run(row, helpers));
    }
    if (!fn) return;
    e.preventDefault();
    fn();
    slk.keyline();
  }, true);

  // The key line, while the keyboard is here: Move, the view's keys, and
  // the keys between the columns. All keys lists every key of every
  // view, whatever the state (all).
  slk.mode({
    group: 'Threads, Activity and Drafts',
    active: () => here(),
    all: () => {
      const out = [{ keys: ['j', 'k'], label: 'Move' }, { keys: ['↵'], label: 'Open' }];
      for (const v of views.values()) for (const k of v.def.keys || []) out.push({ keys: [k.key], label: k.label });
      return out;
    },
    hints: () => {
      const row = selectedRow();
      const out = rows().length ? [{ keys: ['j', 'k'], label: 'Move' }] : [];
      if (row) out.push({ keys: ['↵'], label: 'Open', run: () => rowNow(row) && open(rowNow(row)) });
      for (const k of shown.def.keys || []) {
        if (k.applies(row)) out.push({ keys: [k.key], label: k.hint?.(row) || k.label, inActions: k.inActions, run: () => rowNow(row) && k.applies(rowNow(row)) && k.run(rowNow(row), helpers) });
      }
      out.push(...actionHints(slk.actions.filter((a) => (a.inList || a.name === 'close-thread') && a.applies(null))));
      return out;
    },
  });

  // The list's view rows open a view (list.js), and the list's Enter on
  // one too. say is the list's own line for a refusal.
  slk.openView = async (name, sayList) => {
    if (slk.ownViews?.[name]) return slk.ownViews[name](sayList); // a view of the page's own with a row in the list (inbox.js)
    const team = listSlot().querySelector('.ls')?.dataset.team || '';
    const id = newID();
    sayList('', '');
    const res = await slk.post({ type: 'open-view', id, team, channel: '', thread: '', message: '', view: name });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') sayList(state, reason);
      });
      return;
    }
    sayList('failed', res?.text || 'slk did not answer. Look at slk, then try again.');
  };
  const listSlot = () => document.getElementById('list');
  // Threads and Drafts have a row in the channel list and no key: the
  // list of actions opens them from anywhere (slk.runnable).
  slk.more((place) => (place !== 'everywhere' ? [] : [['threads', 'Open Threads'], ['drafts', 'Open Drafts']].map(([name, label]) => ({
    label, run: () => slk.openView(name, (state, reason) => reason && slk.toast(reason, state)),
  }))));

  // The keyboard's place in the frame is named for the view (columns.js).
  slk.viewTitle = () => (shown ? vhead.querySelector('.head-in')?.dataset.title : '');
  // overColumn names what is over the conversation's column, a view of
  // slk's or a cover of the page's own, or '' (page.js, keyboardAt).
  slk.overColumn = () => (cover ? cover.head?.dataset?.title || cover.head?.textContent.trim() || 'a view' : shown ? vhead.querySelector('.head-in')?.dataset.title || shown.def.name : '');
  // The keys' place (page.js, partsNow) names slk's view and the page's
  // own cover apart, by their own keys, never their titles: a cover he
  // opens is his, and closing it shows slk's again. viewKey is slk's view
  // under any cover: its name, its workspace and, for an app's Home, the
  // app's conversation and Home view; viewName its title.
  const slkView = () => [...views.values()].find((v) => v.root) || null;
  slk.viewKey = () => {
    const v = slkView();
    if (!v) return '';
    const d = v.root.dataset || {};
    return `${v.def.name} ${d.team || ''} ${d.channel || ''} ${d.homeView || ''}`;
  };
  slk.viewName = () => {
    const v = slkView();
    return v ? v.root.querySelector(':scope > .head-in')?.dataset.title || v.def.name : '';
  };
  slk.coverKey = () => cover?.key || '';
  // overRow is the keyboard's row of what is over the conversation's
  // column (the cover's, else slk's view's), by its own state; null when
  // none is selected or nothing is over it.
  slk.overRow = () => (cover ? cover.row?.() || null : shown ? shown.def.kb.el() : null);
  // coverHas says whether el is in the cover the column shows.
  slk.coverHas = (el) => !!cover && (vhead.contains(el) || vstream.contains(el));
})();

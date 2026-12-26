// The open thread's state in the t3 look (docs/fork.md, "Pinned
// threads", P1.6): the thread-state part slk renders (threadstate.go),
// placed around the thread's column. The part has four slots: the title
// (the thread view's header), the controls (the header's right: Claude
// Code's control, then Snooze, Settle and Unpin, or Pin when the thread
// is not pinned), the sentence under the header, and the line above the
// box (a Claude Code session that waits for him, while its panel is
// hidden); and
// the reply its New line goes above. With no thread open it holds the
// thread view's "No thread is open" text. slk words everything; this
// script places what slk sent and sends the moves.
//
// Every control acts on the thread the part was rendered for, and only
// while that is the thread the page's messages show: a part for another
// thread (slk opened one, and the parts came in apart) draws nothing,
// and a control drawn for a thread does nothing once another shows.
// The moves are P1.4's (pinned.js and pinned.go: settle-thread,
// unsettle-thread, wake-thread, unpin-thread, and the snooze menu, opened
// through slk.pinnedList.snooze), P1.5's pin-thread-in-place, start-session, and
// "panel", the page's own move that shows or hides the Claude Code
// panel (session.js; docs/fork.md, "Claude Code beside the thread");
// none of slk's moves moves the keyboard. Only his own key or click
// sends start-session. Esc moves the keyboard to the sidebar, on the
// open thread's row (slk.pinnedList.enter).
//
// Keys, while the keyboard is in the thread and no field or layer has
// it: in the thread view s follows with Claude Code or shows or hides
// its panel, e settles or un-settles, w snoozes (the menu) or wakes, f
// unpins or pins, Esc goes to the sidebar; in the Slack view f pins or
// unpins. They are slk.pinned.keys (look-t3-pinned.js).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const keys = slk.pinned.keys;
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const t3 = () => document.documentElement.dataset.look === 't3';
  const view = () => frameEl.dataset.view || '';

  let root = null; // the part's .ts as slk sent it, or null for none
  slk.part('thread-state', (html) => {
    root = html.firstElementChild || null;
  });

  // drawn says the part is for what the page's messages show now: the
  // same workspace and thread, or no thread open (slk's thread part then
  // names no workspace).
  const drawn = () => {
    const d = thread.firstElementChild?.dataset;
    return !!root && !!d && d.thread === root.dataset.thread && (d.thread === '' || d.team === root.dataset.team);
  };
  // open is the open thread's key ("C/ts") the part is drawn for, or ''.
  const open = () => (drawn() ? root.dataset.thread : '');
  const pinned = () => drawn() && 'pinned' in root.dataset;
  // listed says the sidebar lists the open thread without a pin
  // (unpinned.js): s starts a Claude Code session on it as on a pinned
  // one, and slk pins it first (a session needs a pin).
  const listed = () => drawn() && 'listed' in root.dataset;

  // ---------- Where the slots go ----------

  // The sentence sits right under the thread's header, the line above
  // the box, the "No thread is open" text in the thread's stream.
  const sentenceRow = make('div', 'ts-row');
  head.after(sentenceRow);
  const lineRow = make('div', 'ts-linerow');
  document.getElementById('box-shell').before(lineRow);
  const noneRow = make('div', 'ts-nonerow');
  document.getElementById('stream').append(noneRow);

  const slot = (name) => root?.querySelector(`[data-slot="${name}"]`)?.cloneNode(true) || null;

  // A control's key cap: the design's key for its move.
  function caps(el) {
    for (const c of el.querySelectorAll('[data-key]')) {
      const k = keys[c.dataset.key];
      if (k && !c.querySelector(':scope > kbd')) c.append(slk.keyCap(k));
    }
  }

  // scrolledFor is the thread and New line the view last scrolled to.
  let scrolledFor = '';

  // placeControls puts controls (the part's, or null for none) in the
  // thread's header inner. The ones there stay through a redraw of the
  // marks when the part words them as it did when they were put there
  // (placed: the page sets the Snooze control's aria-expanded on the
  // ones in the header), as header.js leaves its ⋯: a press a commit of
  // slk's spans keeps its click.
  let placed = null;
  function placeControls(controls, inner) {
    const was = head.querySelector('.ts-controls');
    if (!controls) return void was?.remove();
    if (was && placed?.isEqualNode(controls)) return;
    placed = controls.cloneNode(true);
    if (was) was.replaceWith(controls);
    else inner.insertBefore(controls, inner.querySelector(':scope > .zoom, :scope > .cmd-more, :scope > .x'));
  }

  const mark = {
    clear() {
      for (const el of document.querySelectorAll('.ts-title, .ts-new')) el.remove();
      sentenceRow.replaceChildren();
      lineRow.replaceChildren();
      noneRow.replaceChildren();
    },
    apply() {
      const k = drawn() ? root.dataset.thread : '';
      const inner = head.firstElementChild;
      const controls = k && inner ? slot('controls') : null;
      if (controls) {
        controls.dataset.for = k;
        caps(controls);
      }
      placeControls(controls, inner);
      if (controls) onItsWay();
      if (!drawn()) return;
      if (!k) {
        const none = slot('none');
        if (none) noneRow.append(none);
        return;
      }
      const title = slot('title');
      if (inner && title) inner.prepend(title);
      const sentence = slot('sentence');
      if (sentence) {
        sentence.dataset.for = k;
        caps(sentence);
        sentenceRow.append(sentence);
      }
      const line = slot('line');
      if (line) {
        line.dataset.for = k;
        caps(line);
        lineRow.append(line);
      }
      newLine(k);
    },
  };
  slk.marks.push(mark);
  // onItsWay shows the header's Claude Code control as the chip of a
  // start on its way ("Claude Code | Starting", which slk's part holds
  // hidden beside the control: threadstate.go, followStartingHTML) while
  // the page has a start of his on its way for the open thread
  // (session.js, which calls this as that changes), and as slk drew it
  // otherwise.
  // The chip of a continue on its way ("Claude Code | Continuing",
  // followContinuingHTML) stands the same way beside a stopped session's
  // chip while the page has a continue of his on its way.
  function onItsWay() {
    const chip = document.querySelector('#head .ts-controls [data-starting]');
    if (!chip) return;
    const k = chip.closest('.ts-controls').dataset.for;
    const way = slk.session?.starting(k) ? 'starting' : slk.session?.continuing(k) ? 'continuing' : '';
    const shown = (way && chip.parentElement.querySelector(`[data-${way}]`)) || chip.parentElement.firstElementChild;
    for (const el of chip.parentElement.children) el.hidden = el !== shown;
  }
  // working says slk words the open thread as Working (themes.js).
  // newAt is the id of the open thread's first reply under the New line,
  // or '' (foldrules.js counts a run's new messages from it).
  slk.threadState = {
    working: () => drawn() && root.querySelector('[data-slot="sentence"]')?.dataset.kind === 'working',
    newAt: () => (drawn() && root.dataset.new ? `m-${root.dataset.new}` : ''),
    onItsWay,
    // thread is the open thread as slk names it in the part, for the row
    // the sidebar draws of it before slk lists it (unpinned.js): null
    // with none open.
    thread() {
      const key = open();
      if (!key) return null;
      const [ch, ts] = key.split('/');
      const title = root.querySelector('[data-slot="title"]');
      return {
        key, team: root.dataset.team, channel: ch, thread: ts, pinned: pinned(), listed: listed(),
        title: title?.querySelector('.tt')?.textContent || '', where: title?.querySelector('.tw > span')?.textContent || '', glyph: title?.querySelector('.tw > svg')?.outerHTML || '',
      };
    },
  };

  // newLine draws the New line above the first reply slk's pane draws
  // its own above, and the first time the thread shows it, while the
  // view is at the newest message (as an opened thread is), scrolls the
  // view so the line is at its top.
  function newLine(k) {
    const ts = root.dataset.new;
    const msg = ts && document.getElementById(`m-${ts}`);
    if (!msg || !thread.contains(msg)) return;
    const line = make('div', 'newline ts-new');
    line.textContent = 'New';
    (slk.foldrules?.over(msg) || msg).before(line); // above the line of the run it starts
    const want = `${k} ${ts}`;
    if (scrolledFor === want) return;
    scrolledFor = want;
    // After the frame's layout settles: the sentence row and the box
    // change the stream's height in this same frame, and a stream at its
    // newest message keeps to it then (page.js).
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const at = thread.querySelector('.ts-new');
      if (!at || open() !== k || stream.scrollTop + stream.clientHeight < stream.scrollHeight - 4) return;
      const top = at.getBoundingClientRect().top - stream.getBoundingClientRect().top;
      if (top < 12) slk.keepScroll(stream, stream.scrollTop + top - 12);
    }));
  }

  // ---------- The moves ----------

  // send posts a move on the open thread k; a refusal or failure says why
  // in a toast. track hears where it stands. on names what he pressed,
  // for the page's sign (pending.js): while a request like this one
  // carries it, slk not having answered, the same press sends nothing
  // more.
  async function send(type, k, fields = {}, track = null, on = undefined) {
    const [channel, ts] = k.split('/');
    const action = { type, team: root.dataset.team, channel, thread: ts, message: '', ...fields };
    if (on && slk.awaits(action)) return;
    const id = newID();
    const res = await slk.post({ ...action, id }, { on });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') slk.toast(reason, state);
        track?.(state);
      });
      return;
    }
    slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
    track?.('failed');
  }

  // menuFor is the thread whose snooze menu the header's Snooze opened,
  // while that menu is open: the Snooze shows open (aria-expanded), as a
  // row's "…" does for its menu.
  let menuFor = '';

  // move makes the move control el names on the open thread k, for the
  // key or click that came at t. The snooze menu is the sidebar's, placed
  // under the header's Snooze, with the sidebar open, closed or out of
  // sight in full screen.
  function move(el, k, t) {
    const action = el.dataset.action;
    // Only his own key or click starts a Claude Code session: never a
    // redraw, a load or anything slk sent. And only on a control that has
    // been still: the chip shows the panel while the session runs and
    // starts one once it stopped, so an s pressed as it stops meant show
    // or hide.
    if (action === 'start-session') {
      if (!slk.inAct()) return;
      if (!slk.keyStill(el, t)) {
        slk.toast(`The Claude Code button just changed. Look, then ${window.event?.type?.startsWith('key') ? `press ${keys.session} again` : 'click again'}.`, 'refused');
        return;
      }
    }
    if (action === 'panel') {
      if (!slk.inAct()) return; // only his own key or click shows or hides it
      slk.session?.toggle(k);
      slk.keyline();
      return;
    }
    if (action === 'snooze') {
      const at = document.querySelector('#head .ts-controls [data-action="snooze"]');
      if (slk.pinnedList?.snooze(k, at)) menuFor = k;
      else slk.toast('slk has not drawn this thread in the sidebar yet. Try again in a moment.', 'refused');
      slk.keyline();
      return;
    }
    // Unpin in the thread view keeps the thread's row in the sidebar,
    // under "Not pinned": he is in it (stay). A pin of a thread listed
    // there, and that unpin, move the row at once, drawn as waiting until
    // slk answers (pinned.js, moveEarly).
    // While that row waits, f waits with it: the row's own key.
    if (rowMoves(el, k)) return;
    const stay = action === 'unpin-thread' && view() === 'thread';
    const track = action === 'pin-thread-in-place' ? slk.pinnedList?.moveEarly(k, 'pinned') : stay ? slk.pinnedList?.moveEarly(k, 'unpinned') : null;
    // A pin of a thread with no row to move has nothing drawn as waiting:
    // the control he pressed, or f names, carries the page's sign.
    send(action, k, stay ? { stay: true } : {}, track, action === 'pin-thread-in-place' && !track ? el : undefined);
  }

  // rowMoves says el is the thread k's Pin or Unpin while the row that
  // press moved still waits for slk (pinned.js, moveEarly).
  const rowMoves = (el, k) => ['pin-thread-in-place', 'unpin-thread'].includes(el.dataset.action) && !!slk.pinnedList?.moving(k);

  // control is the header control (or the sentence's or the line's
  // button) of a move with key name, as drawn now: the header's first.
  const control = (name) => {
    for (const el of document.querySelectorAll('#head .ts-controls [data-key], .ts-row [data-key], .ts-linerow [data-key]')) if (el.dataset.key === name && !el.hidden) return el;
    return null;
  };

  // inThread says the keyboard is in the open thread's messages, with
  // the part drawn for it, in a view vs allows.
  const inThread = (views) => t3() && !!open() && views.includes(view()) && slk.col === thread
    && !slk.pinnedList?.active() && !slk.list?.active();

  // The keys: each runs the move its header control shows now, on the
  // thread drawn now. label is All keys' line for the key, which names
  // both things it does; the sidebar's key of the same letter is that
  // line too (pinned.js).
  for (const m of [
    { keyName: 'settle', order: 21, views: ['thread'], when: pinned, label: 'Settle or un-settle' },
    { keyName: 'snooze', order: 22, views: ['thread'], when: pinned, label: 'Snooze… or wake' },
    { keyName: 'pin', order: 23, views: ['thread', 'slack'], when: () => true, label: 'Pin or unpin' },
    // Show or hide the Claude Code panel (the header's button, or the chip). With
    // [claude_code] not set the header's button has no key and s does
    // nothing.
    { keyName: 'session', order: 20, views: ['thread'], when: () => pinned() || listed(), label: 'Show or hide the Claude Code session' },
  ]) {
    const { keyName } = m;
    slk.action({
      name: `thread-${keyName}`,
      key: keys[keyName],
      order: m.order,
      group: 'Pinned threads',
      // The key line's word is the control's. The session's control
      // shows or hides the Claude Code panel (session.js, toggle): slk
      // names it "Claude Code" before a session and "Claude Code
      // session" from its start on (threadstate.go, followHTML), and the
      // hint says which of the two the key does.
      get hint() {
        const words = control(keyName)?.getAttribute('aria-label') || m.label;
        return words === 'Claude Code' || words === 'Claude Code session' ? `${slk.session?.shows() ? 'Hide' : 'Show'} ${words}` : words;
      },
      label: m.label,
      // The list of actions names what the key does now. Snooze asks
      // for a time first (move): its name there ends in "…".
      inActions() {
        return control(keyName)?.dataset.action === 'snooze' ? `${this.hint}…` : this.hint;
      },
      // The sidebar's key for the open thread's row does the same to
      // the same thread (pinned.js): the list of actions names it once.
      same: () => `${keyName} ${open()}`,
      // Not while the thread is closing (columns.js): its keys go with it.
      // Nor f while the row it moved waits: the key line names no key
      // that does nothing.
      applies: () => inThread(m.views) && m.when() && !!control(keyName) && !slk.threadClosing() && !rowMoves(control(keyName), open()),
      run: () => {
        const el = control(keyName);
        if (el) move(el, open(), window.event?.timeStamp ?? performance.now());
      },
    });
  }

  // A click on a control, the sentence's button or the line's makes its
  // move, only on the thread it was drawn for, and only while that thread
  // shows.
  document.addEventListener('click', (e) => {
    const el = e.target.closest('#head .ts-controls [data-action], .ts-row [data-action], .ts-linerow [data-action]');
    if (!el || !t3() || !open() || el.closest('[data-for]')?.dataset.for !== open()) return;
    move(el, open(), e.timeStamp);
    slk.keyline();
  });
  // A press on a control keeps the cursor where it is.
  head.addEventListener('mousedown', (e) => {
    if (e.target.closest('.ts-controls')) e.preventDefault();
  });
  for (const row of [sentenceRow, lineRow]) {
    row.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) e.preventDefault();
    });
  }

  // ---------- Esc: the sidebar ----------

  // In the thread view Esc moves the keyboard from the thread's column to
  // the sidebar, on the open thread's row, or with none open the row it
  // was on, else the first. It has one place in the key line, at the
  // right before All keys, outside #keyline-right, which stays page.js's
  // and the toasts'.
  const toSidebar = () => t3() && view() === 'thread' && slk.col === thread
    && !slk.pinnedList?.active() && !slk.list?.active() && !!slk.pinnedList?.shown();
  const sidebar = () => toSidebar() && slk.pinnedList.enter();
  // The page's one Esc key: the page's key handler takes every Esc it
  // gets, so plain Slack's Esc to the sidebar (picker.js) runs here too.
  slk.key('Escape', () => sidebar() || slk.picker?.escToSidebar(), { label: 'Sidebar, on the open thread', group: 'Pinned threads' });
  const escHint = make('button', 'ts-esc');
  escHint.type = 'button';
  escHint.append(slk.keyCap('Esc'), ' Sidebar');
  escHint.hidden = true;
  escHint.addEventListener('mousedown', (e) => e.preventDefault());
  escHint.addEventListener('click', () => {
    sidebar();
    slk.keyline();
  });
  document.getElementById('keyline-right').before(escHint);

  // ---------- The keyboard stays where he can see it ----------

  // The pinned frame's views hide columns (look-t3-pinned.css): the
  // thread view the channel list and the channel's column, the Slack view
  // the thread's column while no thread is open. A keyboard left in one
  // of those, when the view changed under it, the thread closed or the
  // window crossed besideFrom, would act on what he cannot see, and the
  // key line would name its keys. Every change of view, size and part
  // ends with the key line, so before it names the keys that work, a
  // keyboard in what the view hides goes to the column that shows
  // (select.js lets a column that stopped showing give the keyboard up).
  // One rule for what the views hide, not a list of keys; a column the
  // zoom hides is zoom.js's, which moves the keyboard itself.
  const hidden = (el) => !el?.getClientRects().length;
  const colOf = (stream) => stream.closest('.col');
  function keyboardShows() {
    if (!t3()) return;
    if (view() === 'thread' && !hidden(colOf(thread))) {
      if (slk.list?.active() && hidden(document.getElementById('list'))) slk.list.leave();
      if (slk.col === channel && hidden(colOf(channel))) slk.focusColumn(thread);
    } else if (view() === 'slack' && !thread.firstElementChild?.dataset.thread && slk.col === thread && hidden(colOf(thread)) && !hidden(colOf(channel))) {
      // Only with no thread open: with one open, the Slack view's columns
      // are picker.js's rooms, which show the keyboard's column (P1.5),
      // and the room may not have followed the keyboard yet.
      slk.focusColumn(channel);
    }
  }

  const keyline = slk.keyline;
  slk.keyline = function () {
    keyboardShows();
    if (slk.top()?.name !== 'pinned-snooze') menuFor = '';
    const snoozeCtl = document.querySelector('#head .ts-controls [data-action="snooze"]');
    snoozeCtl?.setAttribute('aria-expanded', String(!!menuFor && snoozeCtl.closest('.ts-controls').dataset.for === menuFor));
    // One Esc in the key line: where what has the keys names an Esc of
    // its own (a message box, the Claude Code panel), a press runs that.
    escHint.hidden = !toSidebar() || !!slk.top() || currentHints().some((h) => h.keys.includes('Esc'));
    return keyline.call(this);
  };
})();

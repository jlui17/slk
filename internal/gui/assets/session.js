// The Claude Code panel (docs/fork.md, "Claude Code beside the thread"):
// the session that follows the open pinned thread, beside it in the
// thread view of the t3 look, drawn from the session part slk renders
// (internal/gui/sessionpanel.go). slk words all of it: the state, the
// transcript, the ask, why it stopped. This script places the part's
// slots in the panel, keeps what is the page's own (the box he writes
// in, whether he hid the panel, where the transcript is scrolled), and
// sends the actions its controls name, each on the thread the part was
// drawn for.
//
// The panel sits in the thread's column (#col-main), so the gate counts
// it as the thread's: beside the thread from 1100 px, under it below.
// It shows while the part is drawn for the thread the page shows, a
// session follows that thread, and he has not hidden it (s, its chip,
// the panel's hide button); it shows again for a session that starts.
//
// The keyboard is in the panel or not, a state of the page's own as in
// the pinned sidebar (pinned.js): l from the thread moves it here
// (columns.js), h or Esc back. While it is here: j and k scroll, i (or
// Enter) goes to the box, o opens or folds the newest fold of tool calls
// in view, x interrupts a turn, X stops the session, y
// and n answer the open ask, s hides the panel or, once the session
// stopped, starts a new one. y, n, X, s as a start and Enter in the box
// act only on a control that has been still for the press's still time
// (slk.keyStill): a key pressed as the card or the panel appears, as one
// card replaces another, as the session stops (the start button is new)
// or as an ask opens or closes (the Send button's word changes) does
// nothing. An answer names the ask it was drawn for, which slk and the
// claude host check again. Only his own key or click starts a session.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const keys = slk.pinned.keys;
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const t3 = () => document.documentElement.dataset.look === 't3';
  const visible = (el) => !!el && el.getClientRects().length > 0;

  let root = null; // the part's .sp as slk sent it, or null for none
  slk.part('session', (html) => {
    root = html.firstElementChild || null;
  });

  // ---------- The panel ----------

  const panel = make('aside', 'sp-panel');
  panel.id = 'session';
  panel.setAttribute('aria-label', 'Claude Code session');
  // The head and the foot are the part's slots themselves; the
  // transcript and the card go into boxes of the page's own.
  const headSlot = make('div', 'sp-head');
  const talk = make('div', 'sp-scroll');
  const cardSlot = make('div', 'sp-cardslot');
  const dock = make('div', 'sp-dock');
  const field = make('textarea', 'sp-field');
  field.id = 'session-box';
  field.rows = 1;
  field.setAttribute('aria-label', 'Tell Claude Code');
  const sendBtn = make('button', 'sp-send');
  sendBtn.type = 'button';
  // Its word is the move Enter makes now: Send, or Deny with an ask open.
  const sendWord = document.createTextNode('Send ');
  sendBtn.append(sendWord, slk.keyCap('↵'));
  const fieldRow = make('div', 'sp-boxrow');
  fieldRow.append(field, sendBtn);
  const footSlot = make('p', 'sp-foot');
  dock.append(cardSlot, fieldRow, footSlot);
  panel.append(headSlot, talk, dock);
  document.getElementById('col-main').append(panel);

  // drawn says the part is for the thread the page's messages show.
  const drawn = () => {
    const d = thread.firstElementChild?.dataset;
    return !!root && !!d && !!d.thread && d.thread === root.dataset.thread && d.team === root.dataset.team;
  };
  // hidden holds the threads ("C/ts") whose panel he hid.
  const hidden = new Set();
  const key = () => root?.dataset.thread || '';
  const hasSession = () => drawn() && !!root.dataset.state;
  const running = () => hasSession() && root.dataset.running === 'true';
  const shows = () => t3() && frameEl.dataset.view === 'thread' && hasSession() && !hidden.has(key());
  // reachable says the keyboard can go into the panel: it is on screen.
  const reachable = () => shows() && visible(panel);

  let shownFor = ''; // the thread the panel showed at the last draw
  // stateOf is each thread's session state at the last draw: a session
  // that starts, or starts again, shows its panel though he hid the
  // panel of the one before.
  const stateOf = new Map();

  // draw places the part's slots in the panel when it shows. A slot
  // drawn as before keeps its elements (slk.keyed), so a control slk
  // drew again unchanged keeps its still time. The transcript stays at
  // its newest line while he has it there.
  function draw() {
    if (drawn()) {
      const st = root.dataset.state || '';
      const was = stateOf.get(key()) || '';
      if (st && st !== 'stopped' && (!was || was === 'stopped')) hidden.delete(key());
      stateOf.set(key(), st);
    }
    const on = shows();
    frameEl.classList.toggle('session-open', on);
    if (!on) {
      if (inPanel) leave();
      shownFor = '';
      return;
    }
    const k = key();
    const fresh = shownFor !== k;
    const slots = [[headSlot, 'head'], [talk, 'talk'], [cardSlot, 'card'], [footSlot, 'foot']];
    for (const [h, name] of slots) {
      const src = root.querySelector(`[data-slot="${name}"]`);
      const next = src ? [...src.cloneNode(true).children] : [];
      if (h === talk) keepFolds(next);
      slk.keyed(h, next);
    }
    if (fresh || atEnd) toEnd();
    // A stopped session's box takes nothing: s starts a new one.
    field.placeholder = root.dataset.placeholder || '';
    field.disabled = !running();
    sendBtn.disabled = !running();
    sendWord.data = root.dataset.ask ? 'Deny ' : 'Send ';
    if (fresh) field.value = '';
    shownFor = k;
  }
  // The transcript's folds (sessiongroups.go: a run of tool calls, a
  // command's output, an edit's lines) are drawn shut; opened holds the
  // ones the reader opened, by thread and key, and each draw opens them again
  // before the transcript keeps to its end. o opens or folds the newest
  // fold in view.
  const opened = new Set();
  const foldKey = (d) => `${key()} ${d.dataset.fold}`;
  talk.addEventListener('toggle', (e) => {
    if (!e.target.dataset?.fold) return;
    if (e.target.open) opened.add(foldKey(e.target));
    else opened.delete(foldKey(e.target));
  }, true);
  const keepFolds = (els) => {
    for (const el of els) for (const d of [el, ...el.querySelectorAll('details[data-fold]')]) if (d.dataset.fold) d.open = opened.has(foldKey(d));
  };
  const foldInView = () => {
    const t = talk.getBoundingClientRect();
    const rows = [...talk.querySelectorAll('details[data-fold] > summary')].filter((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.top >= t.top && b.bottom <= t.bottom;
    });
    const d = rows.at(-1)?.parentElement;
    if (d) d.open = !d.open;
  };
  // A code block's Copy puts its code on the clipboard (slk.copy): the
  // write starts in the reader's press, which the page's press rule has judged.
  talk.addEventListener('click', async (e) => {
    const code = e.target.closest('.md-copy')?.closest('.md-code')?.querySelector('pre');
    if (!code) return;
    const why = await slk.copy(code.innerText);
    if (!why) slk.toast('Copied the code');
    else slk.toast(`Not copied: the browser refused (${why}). It is in the key line below to copy by hand.`, 'refused');
  });
  // The transcript keeps to its newest line while he has it there: as
  // lines come, and as the panel's height changes (the window, the card
  // over the box).
  let atEnd = true;
  const toEnd = () => slk.ownScroll(talk, (t) => { t.scrollTop = t.scrollHeight; });
  talk.addEventListener('scroll', () => {
    atEnd = talk.scrollTop + talk.clientHeight >= talk.scrollHeight - 4;
  }, { passive: true });
  new ResizeObserver(() => {
    if (atEnd && shownFor) toEnd();
  }).observe(talk);

  // After every batch of parts, once the thread's part and this one are
  // both applied.
  slk.marks.push({ clear() {}, apply: draw });
  new MutationObserver(() => {
    draw();
    slk.keyline();
  }).observe(frameEl, { attributes: true, attributeFilter: ['data-view'] });


  // ---------- The keyboard in the panel ----------

  let inPanel = false;
  function enter(since = null) {
    if (!reachable() || !slk.may(since)) return false;
    slk.pinnedList?.leave();
    slk.list?.leave();
    slk.picker?.leave();
    slk.focusColumn(thread, since);
    inPanel = true;
    frameEl.classList.add('session-keys');
    slk.keyline();
    return true;
  }
  function leave() {
    if (!inPanel) return;
    inPanel = false;
    frameEl.classList.remove('session-keys');
    slk.keyline();
  }
  // back is Esc (or h) in the panel: the keyboard goes to the thread.
  function back() {
    leave();
    slk.columns.go(thread);
  }

  // toggle is s on the thread, its chip and the panel's hide button: the
  // panel shows, with the keyboard in it, or hides.
  function toggle(k) {
    if (k !== key()) return;
    if (shows()) {
      hidden.add(k);
      leave();
      draw();
      slk.focusColumn(thread);
    } else {
      hidden.delete(k);
      draw();
      enter();
    }
    slk.keyline();
  }

  // ---------- The moves ----------

  // send posts an action on the thread the part was drawn for; a refusal
  // or failure says why in a toast, and failed(), if given, runs then.
  async function send(type, fields = {}, failed = null) {
    const [channel, ts] = key().split('/');
    const id = newID();
    const res = await slk.post({ type, id, team: root.dataset.team, channel, thread: ts, message: '', ...fields });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state !== 'refused' && state !== 'failed') return;
        slk.toast(reason, state);
        failed?.();
      });
      return true;
    }
    slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
    failed?.();
    return false;
  }

  // The card's and the header's controls, as drawn now.
  const askBtn = (allow) => cardSlot.querySelector(`.sp-ask [data-action="answer-session"][data-allow="${allow}"]`);
  const stopBtn = () => headSlot.querySelector('[data-action="stop-session"]');
  const startBtn = () => cardSlot.querySelector('[data-action="start-session"]');
  // stillAt is when the key or click being handled came.
  const stillAt = () => window.event?.timeStamp ?? performance.now();
  // again is what a refused press does next: press key k again, or click.
  const again = (k) => (window.event?.type?.startsWith('key') ? `press ${k} again` : 'click again');

  // answer allows or denies the open ask, by its button: only one that
  // has been still for the still time, so a key pressed as the card
  // appears, or as another replaces it, allows nothing.
  function answer(allow, t = stillAt()) {
    const b = askBtn(allow);
    if (!b) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The question just changed. Read it, then answer again.', 'refused');
      return;
    }
    send('answer-session', { request: b.dataset.request, allow, text: '' });
  }
  function interrupt() {
    if (root?.dataset.state === 'session-working') send('interrupt-session');
  }
  // stop stops the session at once, with no question: only by a Stop
  // that has been still for the still time.
  function stop(t = stillAt()) {
    const b = stopBtn();
    if (!b || !running()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The panel just changed. Look, then press X again.', 'refused');
      return;
    }
    send('stop-session');
  }
  // start starts a new session for a stopped one: only his own key or
  // click (slk.inAct), and only once its button has been still. s hides
  // the panel while the session runs and starts one once it stopped: an
  // s pressed as it stops meant hide, and the new button refuses it.
  function start(t = stillAt()) {
    const b = startBtn();
    if (!slk.inAct() || running() || !b) return;
    if (!slk.keyStill(b, t)) {
      slk.toast(`The session just stopped. Look, then ${again(keys.session)}.`, 'refused');
      return;
    }
    send('start-session');
  }

  // submit sends the box's text: a prompt, or with an ask open, its
  // denial in his words. The box empties at once and gets the text back
  // when slk refuses it. An Enter that came as an ask opened or closed
  // (the Send button's word changed) sends nothing and keeps the text.
  function submit(t = stillAt()) {
    const text = field.value.trim();
    if (!text || !running()) return;
    const ask = root.dataset.ask;
    if (!slk.keyStill(sendBtn, t)) {
      slk.toast(ask ? `A question just came. Read it, then ${again('Enter')}.` : `The panel just changed. Look, then ${again('Enter')}.`, 'refused');
      return;
    }
    field.value = '';
    const giveBack = () => {
      if (!field.value) field.value = text;
    };
    if (ask) send('answer-session', { request: ask, allow: false, text }, giveBack);
    else send('send-to-session', { text }, giveBack);
  }

  // The box: Enter sends, Shift+Enter starts a new line, Esc leaves it
  // with the keyboard in the panel.
  slk.writesTo(field, () => (shownFor ? `session ${root?.dataset.team || ''} ${shownFor}` : ''));
  field.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      submit(e.timeStamp);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      field.blur();
      inPanel = reachable();
      frameEl.classList.toggle('session-keys', inPanel);
      slk.keyline();
    }
  });
  field.addEventListener('input', () => {
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  });
  field.addEventListener('focus', () => {
    inPanel = true;
    frameEl.classList.add('session-keys');
  });
  sendBtn.addEventListener('click', (e) => submit(e.timeStamp));

  // A click on a control of the panel makes its move, only on the thread
  // the part was drawn for; a press elsewhere in it moves the keyboard in.
  panel.addEventListener('click', (e) => {
    if (!shows()) return;
    const el = e.target.closest('[data-action]');
    const a = el?.dataset.action;
    if (a === 'answer-session') answer(el.dataset.allow === 'true', e.timeStamp);
    else if (a === 'stop-session') stop(e.timeStamp);
    else if (a === 'start-session') start(e.timeStamp);
    else if (a === 'panel') return toggle(key());
    if (!inPanel && e.target !== field) enter();
    slk.keyline();
  });
  panel.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });
  // A click outside the panel, or the cursor going into another field,
  // takes the keyboard out.
  document.addEventListener('click', (e) => {
    if (inPanel && !panel.contains(e.target) && !e.target.closest('#keyline, .toast')) leave();
  });
  document.addEventListener('focusin', (e) => {
    if (inPanel && inField() && e.target !== field) leave();
  });

  // ---------- Keys ----------

  // The panel's keys, ahead of the page's while the keyboard is here.
  // h and l (the columns), ?, [ and ], Tab and the Ctrl keys go on to the
  // page; every other key does nothing here. n is Deny here, never New
  // thread: a deny pressed just as the card went must not open the
  // picker.
  const step = 64; // px a j or k scrolls the transcript
  document.addEventListener('keydown', (e) => {
    if (!inPanel || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || inField() || slk.top()) return;
    if (!reachable()) {
      leave();
      return;
    }
    const k = e.key;
    let fn = null;
    if (k === 'j' || k === 'ArrowDown') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop += step; });
    else if (k === 'k' || k === 'ArrowUp') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop -= step; });
    else if (k === 'i' || k === 'Enter') fn = () => !field.disabled && slk.cursor(field);
    else if (k === 'x') fn = interrupt;
    else if (k === 'o') fn = foldInView;
    else if (k === 'X') fn = () => stop(e.timeStamp);
    else if (k === 'y') fn = () => answer(true, e.timeStamp);
    else if (k === 'n') fn = () => answer(false, e.timeStamp);
    else if (k === keys.session) fn = () => (running() ? toggle(key()) : start(e.timeStamp));
    else if (k === 'Escape') fn = back;
    else if (['?', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', keys.prevThread, keys.nextThread].includes(k)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn?.();
    slk.keyline();
  }, true);

  // While the keyboard is in the panel, the key line names its keys.
  const here = () => inPanel && reachable() && !slk.top();
  slk.mode({
    group: 'Claude Code panel',
    active: () => here() && !inField(),
    all: () => [
      { keys: ['j', 'k'], label: 'Scroll' },
      { keys: ['i'], label: 'Write to Claude Code' },
      { keys: ['o'], label: 'Open or fold the newest tool calls in view' },
      { keys: ['y', 'n'], label: 'Allow or deny what it asks' },
      { keys: ['x'], label: 'Interrupt its turn' },
      { keys: ['X'], label: 'Stop the session' },
      { keys: [keys.session], label: 'Hide the panel, or start a new session' },
      { keys: ['Esc'], label: 'Back to the thread' },
    ],
    hints: () => {
      const out = [];
      if (askBtn(true)) {
        out.push({ keys: ['y'], label: 'Allow', run: () => here() && answer(true) });
        out.push({ keys: ['n'], label: 'Deny', run: () => here() && answer(false) });
      }
      if (running()) out.push({ keys: ['i'], label: 'Write', run: () => here() && slk.cursor(field) });
      out.push({ keys: ['j', 'k'], label: 'Scroll' });
      if (root?.dataset.state === 'session-working') out.push({ keys: ['x'], label: 'Interrupt', run: () => here() && interrupt() });
      if (running()) out.push({ keys: ['X'], label: 'Stop', run: () => here() && stop() });
      out.push(running()
        ? { keys: [keys.session], label: 'Hide', run: () => here() && toggle(key()) }
        : { keys: [keys.session], label: 'Start a new session', run: () => here() && start() });
      out.push({ keys: ['Esc'], label: 'Back to the thread', run: back });
      return out;
    },
  });
  // In the box: Enter sends (or denies the open ask in his words).
  slk.mode({
    active: () => document.activeElement === field,
    hints: () => [
      { keys: ['↵'], label: root?.dataset.ask ? 'Deny with these words' : 'Send', run: () => submit() },
      { keys: ['⇧↵'], label: 'New line' },
      { keys: ['Esc'], label: 'Stop writing', run: () => field.blur() },
    ],
  });

  // For the columns (columns.js), the open thread's chip and the pinned
  // sidebar: whether the panel shows, whether the keyboard is in it,
  // moving the keyboard in or out, showing or hiding it, and showing it
  // for a thread about to open (unhide, "C/ts"). working says the open
  // thread's session works on a turn, as x can interrupt (themes.js).
  slk.session = { reachable, active: () => inPanel && reachable(), enter, leave, toggle, unhide: (k) => hidden.delete(k),
    working: () => drawn() && root.dataset.state === 'session-working' };
})();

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
// A pinned thread with no session shows it only when he asks (s, or the
// header's Follow): before its first session it says none runs yet,
// asks slk for the thread's kept options (read-session-options) and
// then shows them in the row with Start, so he chooses them before
// anything starts. s again, or a click on Start, starts it with what the
// row shows (never Enter, which a menu takes); hiding it starts nothing
// and keeps his choice.
//
// The keyboard is in the panel or not, a state of the page's own as in
// the pinned sidebar (pinned.js): l from the thread moves it here
// (columns.js), h or Esc back. While it is here: j and k scroll, i (or
// Enter) goes to the box, o opens or folds the newest fold in view (tool
// calls, or a background end), r shows what it runs in the background or folds it
// (sessionwork.go), x interrupts a turn, X stops the session, y
// and n answer the open ask, s hides the panel or, once the session
// stopped, starts a new one; c continues a stopped session slk can
// resume (its card has Continue). y, n, X, s as a start, c and Enter in
// the box act only on a control that has been still for the press's still
// time (slk.keyStill): a key pressed as the card or the panel appears, as
// one card replaces another, as the session stops (the start button is new)
// or as an ask opens or closes (the Send button's word changes) does
// nothing. An answer names the ask it was drawn for, which slk and the
// claude host check again. Only his own key or click starts a session.
//
// Under the box, the options row (sessionoptions.go) shows the model,
// the effort, the permission mode, where the session runs and Chrome (or,
// with none running, what the next one starts with); m, e, p, w and b in the
// panel, or a click on one, open its menu, a layer: j and k move, Enter
// or a click chooses, Esc closes. Where is set when a session starts:
// while one runs its button opens nothing and says so. A choice acts only inside his own act, on
// an item that has been still for the still time, and only with a name
// the page offers (offered); the row changes once slk shows the host's
// word for it.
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
  // The box's button, where T3 Code's composer has its own: Interrupt
  // while the session works and the box is empty (x's move, its square
  // shape); else the move Enter makes, Send, Queue while it works (Claude
  // Code takes the prompt when its turn ends; it does not steer it), Deny
  // with an ask open. When slk changes its meaning (a turn starts or
  // ends, an ask opens or closes) it is a new button, so a press aimed
  // at the old one, within the still time, does nothing; typing changes
  // it in place, at one width, so Enter right after typing still sends.
  // While it works with text typed, a small Interrupt sits beside it.
  const primaries = {
    send: { action: 'send-to-session', word: 'Send', key: '↵' },
    queue: { action: 'send-to-session', word: 'Queue', key: '↵', title: 'Claude Code takes it when its turn ends' },
    deny: { action: 'answer-session', word: 'Deny', key: '↵' },
    interrupt: { action: 'interrupt-session', word: 'Interrupt', key: 'x', title: 'Interrupt its turn' },
  };
  const squareShape = '<svg class="i sq" viewBox="0 0 16 16" aria-hidden="true"><rect x="4" y="4" width="8" height="8" rx="1.5"/></svg>';
  let sendBtn = make('button', 'sp-send');
  let primaryMode = '';
  let primarySlk = ''; // what of slk's the button's meaning came from
  let primarySlkAt = -Infinity; // when slk last changed it
  const pressStillMs = 400; // the press's still time (page.js, clickStill)
  const intBtn = make('button', 'sp-int');
  intBtn.type = 'button';
  intBtn.dataset.action = 'interrupt-session';
  intBtn.title = 'Interrupt its turn (x)';
  intBtn.setAttribute('aria-label', 'Interrupt its turn');
  intBtn.innerHTML = squareShape;
  intBtn.append('Interrupt');
  intBtn.hidden = true;
  const fieldRow = make('div', 'sp-boxrow');
  fieldRow.append(field, intBtn, sendBtn);
  const optsSlot = make('div', 'sp-opts');
  const footSlot = make('p', 'sp-foot');
  dock.append(cardSlot, fieldRow, optsSlot, footSlot);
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
  // prestart says the part is the panel of the thread before its first
  // session; wanted holds the threads ("C/ts") whose panel he showed so.
  const prestart = () => drawn() && root.dataset.prestart === 'true';
  const wanted = new Set();
  const shows = () => t3() && frameEl.dataset.view === 'thread' && (hasSession() || (prestart() && wanted.has(key()))) && !hidden.has(key());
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
      if (st) wanted.delete(key());
      stateOf.set(key(), st);
    }
    const on = shows();
    frameEl.classList.toggle('session-open', on);
    if (!on) {
      // slk took the panel away with his keys in it: they hold, so a
      // key meant for the panel does nothing elsewhere (e would settle
      // the thread, w snooze it). His own act that hides it holds none.
      if (inPanel) {
        leave();
        if (!slk.inAct()) slk.holdMoved();
      }
      closeMenu();
      shownFor = '';
      return;
    }
    const k = key();
    const fresh = shownFor !== k;
    const slots = [[headSlot, 'head'], [talk, 'talk'], [cardSlot, 'card'], [optsSlot, 'opts'], [footSlot, 'foot']];
    for (const [h, name] of slots) {
      const src = root.querySelector(`[data-slot="${name}"]`);
      const next = src ? [...src.cloneNode(true).children] : [];
      if (h === talk) keepFolds(next);
      slk.keyed(h, next);
    }
    fitWork();
    if (fresh || atEnd) toEnd();
    // A stopped session's box takes nothing: s starts a new one.
    field.placeholder = root.dataset.placeholder || '';
    field.disabled = !running();
    if (fresh) field.value = '';
    drawPrimary(true);
    if (fresh && shownFor) closeMenu();
    shownFor = k;
    drawMenu();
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
    const rows = [...talk.querySelectorAll('details[data-fold]:not(.sp-workfold):not(.sp-workend:not([data-cut])) > summary')].filter((r) => {
      const b = r.getBoundingClientRect();
      return b.height > 0 && b.top >= t.top && b.bottom <= t.bottom;
    });
    const d = rows.at(-1)?.parentElement;
    if (d?.matches('.sp-workend')) turnWork(d, !d.open);
    else if (d) d.open = !d.open;
  };
  // What the session runs in the background (sessionwork.go): its line at
  // the transcript's end is a fold when it counts more than one task, and
  // when its one task's name and start time do not both fit the line.
  // fitWork finds that after each draw and each change of width: it
  // measures the line with both on it, and marks it data-cut when the
  // name is cut, which takes the time off the shut line and lets it open
  // (session-work.css): "time" when the name alone would fit the line,
  // "name" when it would not, and the line then opens to the name whole;
  // "under" beside either when the opened line has its time under the
  // name, which is when the name stays on its one line, and when the
  // name's first word and the time do not fit one line; "below" beside
  // "name" when the room beside the line's words holds fewer than 28 of
  // the name's characters, and the opened name then has its own lines
  // under the words, the line's whole width. A line that fits both opens
  // nothing, so one drawn open is shut. The transcript's lines for work
  // that ended are fitted the same way: one whose name is cut is a fold,
  // which a click or o opens to the name whole. So are the open list's
  // rows: a name that does not fit its row's line wraps ("name"), under
  // the row's first line where the room is that narrow ("below").
  //
  // turnWork opens or folds one of these lines at the reader's key or
  // click. A line opened with the transcript at its end keeps it there,
  // unless its first line would then be above the view: that line goes
  // to the view's top. r shows what the background line folds from
  // anywhere in the transcript, and folds it when the line was in view
  // and open.
  const fitWork = () => {
    const lines = [...talk.querySelectorAll('details.sp-workfold[data-one], details.sp-workend, details.sp-workfold[open] .sp-calls > .sp-tool')].map((d) => [d, d.querySelector('code')]).filter(([, what]) => what);
    for (const [d] of lines) d.removeAttribute('data-cut');
    const cut = lines.map(([d, what]) => {
      if (what.scrollWidth <= what.clientWidth) return '';
      const time = d.matches('.sp-workfold') && what.parentElement.querySelector('.sp-n');
      const room = time ? what.parentElement.clientWidth : what.clientWidth;
      if (time && what.scrollWidth < room) return 'time under';
      // On its one line the name is scrollWidth wide, so a character of it is scrollWidth over its length.
      if (room * what.textContent.length < 28 * what.scrollWidth) return 'name below';
      return time && what.querySelector('.sp-w').offsetWidth + 7 + time.offsetWidth > room ? 'name under' : 'name';
    });
    lines.forEach(([d], i) => {
      if (cut[i]) d.dataset.cut = cut[i];
      else if (d.open) d.open = false;
    });
  };
  const workFold = () => talk.querySelector('details.sp-workfold:not([data-one]), details.sp-workfold[data-cut]');
  const turnWork = (d, open, toIt = atEnd) => {
    d.open = open;
    fitWork(); // the rows it shows now, before the transcript is placed by their height
    if (open && toIt) {
      const line = d.querySelector('summary');
      const above = () => talk.getBoundingClientRect().top - line.getBoundingClientRect().top;
      toEnd();
      if (above() > 0) slk.ownScroll(talk, (t) => { t.scrollTop -= above(); });
    }
    seeEnd();
  };
  const toggleWork = () => {
    const d = workFold();
    if (!d) return;
    const line = d.querySelector('summary').getBoundingClientRect();
    const view = talk.getBoundingClientRect();
    turnWork(d, !(d.open && line.top >= view.top && line.bottom <= view.bottom), true);
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details:is(.sp-workfold, .sp-workend) > summary')?.parentElement;
    if (!d) return;
    e.preventDefault(); // a line that holds nothing back opens nothing
    if (d.matches('.sp-workfold:not([data-one]), [data-cut]')) turnWork(d, !d.open);
  });
  talk.addEventListener('toggle', (e) => {
    if (!e.target.classList?.contains('sp-workfold')) return;
    if (e.target.open && atEnd) toEnd();
    fitWork();
  }, true);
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
  const seeEnd = () => {
    atEnd = talk.scrollTop + talk.clientHeight >= talk.scrollHeight - 4;
  };
  talk.addEventListener('scroll', seeEnd, { passive: true });
  new ResizeObserver(() => {
    fitWork();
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
      if (hasSession()) hidden.add(k);
      else wanted.delete(k);
      leave();
      draw();
      slk.focusColumn(thread);
    } else {
      hidden.delete(k);
      if (prestart()) {
        wanted.add(k);
        send('read-session-options');
      }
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
  const contBtn = () => cardSlot.querySelector('[data-action="continue-session"]');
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
    if (!slk.inAct() || running()) return;
    if (!b) {
      if (prestart()) slk.toast(`slk is still reading this thread's options. Look, then ${again(keys.session)}.`, 'refused');
      return;
    }
    if (!slk.keyStill(b, t)) {
      slk.toast(hasSession() ? `The session just stopped. Look, then ${again(keys.session)}.` : `The panel just opened. Look, then ${again(keys.session)}.`, 'refused');
      return;
    }
    // The row says what starts: it, too, must have held still, and the
    // start names what it shows, which slk starts with only if it is
    // still the thread's.
    if ([...optsSlot.querySelectorAll('.sp-opt')].some((o) => !slk.keyStill(o, t))) {
      slk.toast(`The options just changed. Look at them, then ${again(keys.session)}.`, 'refused');
      return;
    }
    send('start-session', { shown: root.dataset.choice || '' });
  }
  // cont continues the stopped session where it stopped, with the options
  // its row shows: only his own key or click, only on a Continue that has
  // been still, so a c pressed as the card appears continues nothing. As
  // with Start, the row must have held still too, and the continue names
  // what it shows.
  function cont(t = stillAt()) {
    const b = contBtn();
    if (!b || !slk.inAct() || running()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast(`The session just stopped. Look, then ${again('c')}.`, 'refused');
      return;
    }
    if ([...optsSlot.querySelectorAll('.sp-opt')].some((o) => !slk.keyStill(o, t))) {
      slk.toast(`The options just changed. Look at them, then ${again('c')}.`, 'refused');
      return;
    }
    send('continue-session', { shown: root.dataset.choice || '' });
  }

  // submit sends the box's text: a prompt, or with an ask open, its
  // denial in his words. The box empties at once and gets the text back
  // when slk refuses it. An Enter that came as an ask opened or closed
  // (the Send button's word changed) sends nothing and keeps the text.
  function submit(t = stillAt()) {
    const text = field.value.trim();
    if (!text || !running()) return;
    const ask = root.dataset.ask;
    // Enter in the box is his own key: only slk changing the button's
    // meaning just then (an ask, a turn) refuses it. A click must land on
    // a button that held still.
    const byKey = window.event?.type?.startsWith('key');
    if (byKey ? t - primarySlkAt < pressStillMs : !slk.keyStill(sendBtn, t)) {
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
    drawPrimary(false);
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
  });
  field.addEventListener('focus', () => {
    inPanel = true;
    frameEl.classList.add('session-keys');
  });
  // working says a turn runs now.
  const working = () => running() && root?.dataset.state === 'session-working';
  function modeNow() {
    if (!running()) return 'send';
    if (root.dataset.ask) return 'deny';
    if (working()) return field.value.trim() ? 'queue' : 'interrupt';
    return 'send';
  }
  // drawPrimary draws the box's button for the mode now: a new button
  // when slk's state changed its meaning (bySlk), the same one when his
  // typing did.
  function drawPrimary(bySlk) {
    const mode = modeNow();
    const slkNow = `${running()} ${root?.dataset.ask || ''} ${working()}`;
    if (bySlk && slkNow !== primarySlk && primarySlk !== '') {
      primarySlkAt = performance.now();
      // A new meaning, or Deny for another question (the question is
      // part of what it answers, as the card's own buttons carry it): a
      // new button, so a press aimed at the old one does nothing.
      if (mode !== primaryMode || mode === 'deny') {
        const fresh = make('button', 'sp-send');
        sendBtn.replaceWith(fresh);
        sendBtn = fresh;
        primaryMode = '';
      }
    }
    primarySlk = slkNow;
    sendBtn.disabled = !running();
    intBtn.hidden = mode !== 'queue';
    // Its words change only with its mode: a change of what a control
    // says counts as a change for the press's still time.
    if (mode === primaryMode) return;
    primaryMode = mode;
    const p = primaries[mode];
    sendBtn.type = 'button';
    sendBtn.dataset.action = p.action;
    sendBtn.dataset.mode = mode;
    if (mode === 'deny') sendBtn.dataset.request = root.dataset.ask;
    else delete sendBtn.dataset.request;
    sendBtn.title = p.title ? `${p.title} (${p.key})` : '';
    sendBtn.setAttribute('aria-label', p.title || p.word);
    sendBtn.replaceChildren();
    if (mode === 'interrupt') sendBtn.insertAdjacentHTML('beforeend', squareShape);
    sendBtn.append(`${p.word} `, slk.keyCap(p.key));
  }
  // interruptPress is a press on Interrupt (the box's button, or the small
  // one beside it): only one that has held still, only while it works.
  function interruptPress(b, t) {
    if (!working()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The button just changed. Look, then click again.', 'refused');
      return;
    }
    send('interrupt-session');
  }
  fieldRow.addEventListener('click', (e) => {
    const b = e.target.closest('.sp-send, .sp-int');
    if (!b || b.disabled) return;
    // The box's own move: the panel's handler would take its Deny for
    // the card's.
    e.stopPropagation();
    if (!inPanel) enter();
    if (b.dataset.action === 'interrupt-session') interruptPress(b, e.timeStamp);
    else submit(e.timeStamp);
  });

  // A click on a control of the panel makes its move, only on the thread
  // the part was drawn for; a press elsewhere in it moves the keyboard in.
  panel.addEventListener('click', (e) => {
    if (!shows()) return;
    const el = e.target.closest('[data-action]');
    const a = el?.dataset.action;
    if (a === 'answer-session') answer(el.dataset.allow === 'true', e.timeStamp);
    else if (a === 'stop-session') stop(e.timeStamp);
    else if (a === 'start-session') start(e.timeStamp);
    else if (a === 'continue-session') cont(e.timeStamp);
    else if (a === 'panel') return toggle(key());
    const opt = e.target.closest('.sp-opt');
    if (opt) {
      if (!inPanel) enter();
      return menuFor === opt.dataset.option ? closeMenu() : openMenu(opt.dataset.option);
    }
    if (!inPanel && e.target !== field) enter();
    slk.keyline();
  });
  panel.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });
  // A click outside the panel, or the cursor going into another field,
  // takes the keyboard out.
  document.addEventListener('click', (e) => {
    if (inPanel && !panel.contains(e.target) && !menu.contains(e.target) && !e.target.closest('#keyline, .toast')) leave();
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
    // The panel went with his keys in it (slk drew no session for the
    // thread): the key was meant for it, so it does nothing elsewhere (e
    // would settle, w snooze), and the keys hold as for any change slk
    // made on its own, which says why.
    if (!reachable()) {
      leave();
      e.preventDefault();
      e.stopImmediatePropagation();
      slk.holdMoved();
      return;
    }
    // A key that comes within the still time of a menu's choice or close
    // was typed fast after it: it does nothing (a second Enter starts
    // nothing, an s starts nothing).
    if (e.timeStamp - menuClosedAt < stillAfterMenu) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const k = e.key;
    let fn = null;
    if (k === 'j' || k === 'ArrowDown') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop += step; });
    else if (k === 'k' || k === 'ArrowUp') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop -= step; });
    else if (k === 'i' || k === 'Enter') fn = () => !field.disabled && slk.cursor(field);
    else if (k === 'x') fn = interrupt;
    else if (k === 'o') fn = foldInView;
    else if (k === 'r') fn = toggleWork;
    else if (k === 'X') fn = () => stop(e.timeStamp);
    else if (k === 'y') fn = () => answer(true, e.timeStamp);
    else if (k === 'n') fn = () => answer(false, e.timeStamp);
    else if (k === keys.session) fn = () => (running() ? toggle(key()) : start(e.timeStamp));
    else if (k === 'c') fn = () => cont(e.timeStamp);
    else if (optionKeys[k]) fn = () => openMenu(optionKeys[k]);
    else if (k === 'Escape') fn = back;
    // keys.undo goes on to the notice's Undo (pinned.js), which takes it only while a notice with Undo shows.
    else if (['?', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', keys.prevThread, keys.nextThread, keys.undo].includes(k)) return;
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
      { keys: ['o'], label: 'Open or fold the newest tool calls or background end in view' },
      { keys: ['r'], label: 'Open or fold what runs in the background' },
      { keys: ['y', 'n'], label: 'Allow or deny what it asks' },
      { keys: ['x'], label: 'Interrupt its turn' },
      { keys: ['X'], label: 'End the session' },
      { keys: [keys.session], label: 'Hide the panel, or start a session' },
      { keys: ['c'], label: 'Continue a session that stopped' },
      { keys: ['m', 'e', 'p', 'w', 'b'], label: 'Choose the model, the effort, the permission mode, where it runs, Chrome' },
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
      if (workFold()) out.push({ keys: ['r'], label: 'Background work', run: () => here() && toggleWork() });
      if (root?.dataset.state === 'session-working') out.push({ keys: ['x'], label: 'Interrupt', run: () => here() && interrupt() });
      if (running()) out.push({ keys: ['X'], label: 'End session', run: () => here() && stop() });
      out.push({ keys: ['m', 'e', 'p', 'w', 'b'], label: 'Model, effort, mode, where, Chrome' });
      if (contBtn() && !running()) out.push({ keys: ['c'], label: 'Continue', run: () => here() && cont() });
      out.push(running()
        ? { keys: [keys.session], label: 'Hide', run: () => here() && toggle(key()) }
        : { keys: [keys.session], label: hasSession() ? 'Start a new session' : 'Start', run: () => here() && start() });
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

  // ---------- The options' menu ----------

  // offered is every name the page sends for each option: slk's table
  // (internal/claudesession/options.go) and the claude host's (host.py)
  // hold the same, and each refuses any other. bypassPermissions is
  // not one.
  const offered = {
    model: ['default', 'opus', 'sonnet', 'haiku', 'fable'],
    effort: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    mode: ['default', 'acceptEdits', 'plan', 'auto'],
    where: ['folder', 'worktree'],
    chrome: ['on', 'off'],
  };
  // The key that opens each option's menu in the panel.
  const optionKeys = { m: 'model', e: 'effort', p: 'mode', w: 'where', b: 'chrome' };

  const menu = make('div', 'sp-menu');
  menu.hidden = true;
  menu.tabIndex = -1; // the open menu takes the cursor, as every layer does (page.js, cursorToTop)
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  let menuFor = ''; // the option whose menu is open
  let menuClosedAt = -Infinity; // when the menu last closed, a choice included
  const stillAfterMenu = 400; // ms: the press's still time (page.js, clickStill)
  const menuKb = slk.rows('session options', () => [...menu.querySelectorAll('.sp-oi')], (i) => i.dataset.value, { wrap: true });
  const optBtn = (o) => optsSlot.querySelector(`.sp-opt[data-option="${o}"]`);

  // openMenu opens option's menu with the keyboard on the thread's
  // choice, inside his act.
  function openMenu(option) {
    if (!shows() || !optBtn(option)) return;
    // A fixed option (Where or Chrome while a session runs, Chrome on a
    // Mac without it) opens nothing; its title says why.
    if (optBtn(option).dataset.fixed) {
      slk.toast(`${optBtn(option).title.replace(/ \(\w\)$/, '')}.`, 'refused');
      return;
    }
    closeMenu();
    menuFor = option;
    menu.hidden = false;
    drawMenu();
    menuKb.set(menu.querySelector('.sp-oi[aria-checked="true"]') || menu.querySelector('.sp-oi'));
    slk.keyline();
  }
  function closeMenu() {
    if (menu.hidden) return;
    menuClosedAt = performance.now();
    menu.hidden = true;
    optBtn(menuFor)?.removeAttribute('aria-expanded');
    menuFor = '';
    slk.keyline();
  }
  // drawMenu draws the open menu from the items slk drew last; an item
  // drawn as before keeps its element, and so its still time.
  function drawMenu() {
    if (menu.hidden) return;
    const btn = optBtn(menuFor);
    const src = optsSlot.querySelector(`.sp-optmenu[data-option="${menuFor}"]`);
    if (!btn || !src) return closeMenu();
    const lab = make('p', 'sp-ml');
    lab.dataset.key = `lab-${menuFor}`;
    lab.textContent = src.getAttribute('aria-label') || '';
    slk.keyed(menu, [lab, ...[...src.children].map((c) => c.cloneNode(true))]);
    menu.setAttribute('aria-label', lab.textContent);
    btn.setAttribute('aria-expanded', 'true');
    menuKb.mark();
    // Over its button when there is room (the row is the panel's
    // last), else under it; 8 px inside the window.
    const a = btn.getBoundingClientRect();
    const left = Math.max(8, Math.min(a.left, innerWidth - 8 - menu.offsetWidth));
    let top = a.top - 4 - menu.offsetHeight;
    if (top < 8) top = Math.min(a.bottom + 4, innerHeight - 8 - menu.offsetHeight);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }
  addEventListener('resize', () => drawMenu());

  // choose sends the item's option and name: only inside his own act,
  // only a name the page offers, and only once the item has been still
  // for the still time, so a key or a click as the menu opens or changes
  // chooses nothing (a mode that asks less included).
  function choose(item, t = stillAt()) {
    const option = menuFor;
    if (!item || !slk.inAct() || !offered[option]?.includes(item.dataset.value) || item.dataset.option !== option) return;
    if (!slk.keyStill(item, t)) {
      slk.toast(`The menu just opened or changed. Look, then ${again('Enter')}.`, 'refused');
      return;
    }
    closeMenu();
    send('set-session-option', { option, value: item.dataset.value });
  }
  menu.addEventListener('click', (e) => choose(e.target.closest('.sp-oi'), e.timeStamp));
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  menu.addEventListener('mouseover', (e) => {
    const item = e.target.closest('.sp-oi');
    if (item && slk.pointerMoved()) menuKb.set(item);
  });
  const menuLayer = slk.layer({ name: 'session-option', label: "the session's option menu", rank: slk.rank.menu, open: () => !menu.hidden, el: () => menu, row: () => menuKb.el(), repeats: ['j', 'k'], close: closeMenu, origin: () => 'thread' });
  menuLayer.mode = slk.mode({
    active: () => !menu.hidden,
    hints: () => [
      { keys: ['↑', '↓'], label: 'Move' },
      { keys: ['↵'], label: 'Choose', run: () => choose(menuKb.el()) },
      { keys: ['Esc'], label: 'Close', run: closeMenu },
    ],
  });
  // Its keys, ahead of every other while it is open: ↑ ↓ (or j k) move,
  // Enter chooses, Esc closes; any other key closes it and does nothing
  // else (y and n answer no ask from here). Cmd and Alt keys are the
  // browser's and the page's.
  addEventListener('keydown', (e) => {
    if (slk.top() !== menuLayer || e.isComposing || e.metaKey || e.altKey) return;
    if (e.key === 'Tab') return;
    const own = {
      ArrowDown: () => menuKb.move(1),
      j: () => menuKb.move(1),
      ArrowUp: () => menuKb.move(-1),
      k: () => menuKb.move(-1),
      Enter: () => choose(menuKb.el(), e.timeStamp),
      Escape: closeMenu,
    };
    const fn = (!e.ctrlKey && own[e.key]) || closeMenu;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
    slk.keyline();
  }, true);

  // For the columns (columns.js), the open thread's chip and the pinned
  // sidebar: whether the panel shows, whether the keyboard is in it,
  // moving the keyboard in or out, showing or hiding it, and showing it
  // for a thread about to open (unhide, "C/ts"). working says the open
  // thread's session works on a turn, as x can interrupt (themes.js).
  // quiet says the panel's keys are still ignored after a menu's choice
  // or close (for tools/pagetest, which waits it out as a reader does).
  slk.session = { reachable, active: () => inPanel && reachable(), enter, leave, toggle, unhide: (k) => hidden.delete(k),
    working: () => drawn() && root.dataset.state === 'session-working', quiet: () => performance.now() - menuClosedAt < stillAfterMenu };
})();

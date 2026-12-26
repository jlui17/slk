  // The box: Enter sends and Shift+Enter starts a new line, or Enter
  // starts one too and ⌘ Enter sends, as he set it (enterkey.js); Esc
  // leaves it with the keyboard in the panel.
  // What the box writes to, for the page's send guard (page.js,
  // retargeted): the thread, and which of the two panels of a stopped
  // session the words are for. Words he wrote for a new session are not
  // sent as a continue when slk draws the stopped session, or another,
  // under him: the first send after that is kept back, once.
  const boxTarget = () => (shownFor ? `session ${root?.dataset.team || ''} ${shownFor}${asNew.has(shownFor) || startedNew === shownFor ? ' new' : ''}` : '');
  slk.writesTo(field, boxTarget, { sends: true, named: () => (ended() && !newPart() ? 'the stopped session' : '') });
  field.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (slk.enterKey.sends(e)) {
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
    boxChanged();
    fitField(field.selectionStart === field.value.length);
  });
  // The box's height, as T3 Code's composer's: two lines at least (its
  // rows), then the height of its text (slk.fitToText) up to the
  // stylesheet's max-height, past which the text scrolls inside it; no
  // handle drags it. fitField sets it after every change of the text (his
  // typing, a send that empties it, a refusal that gives the text back,
  // another thread's panel) and of the room it has (the panel's size, a
  // card over the box, the buttons beside it), so it never keeps the
  // height of text that is gone. In a panel too short for it (under the
  // thread, in a short window) it takes the whole lines the transcript
  // has left and no more (fieldRoom), so the options row stays in the
  // panel, and gives a line up when even two do not fit. The
  // transcript stays where he has it, at its end or at the line he
  // scrolled to, and so does the box's own text (the measure moves both).
  // After his own change with the caret at the text's end, the end is
  // what the box shows (showEnd): the browser showed the caret before the
  // button changed (Interrupt to Queue) and narrowed the box, which wraps
  // the text to more lines than it showed the last of.
  // fieldRoom is asked with the box at its least height: that height, and
  // a line more for each whole line the transcript can give up (all but
  // its padding), or a line less for each the panel lacks already.
  const fieldRoom = () => {
    const pad = getComputedStyle(talk);
    const spare = talk.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom) - Math.max(0, panel.scrollHeight - panel.clientHeight);
    const line = parseFloat(getComputedStyle(field).lineHeight);
    return field.offsetHeight + Math.floor(spare / line) * line;
  };
  function fitField(showEnd = false) {
    if (!field.clientWidth) return; // the panel is hidden: it fits when it shows
    const inside = field.scrollTop;
    slk.ownScroll(talk, (t) => { const top = t.scrollTop; slk.fitToText(field, fieldRoom); t.scrollTop = atEnd && !glide ? endAt(t) : top; }); // a glide goes on from where it is
    slk.ownScroll(field, (f) => { f.scrollTop = showEnd ? f.scrollHeight : inside; });
  }
  slk.marks.push({ clear() {}, apply: () => fitField() }); // after draw's (above): what slk drew is in the panel
  new ResizeObserver(() => fitField()).observe(panel);
  // Its own width changes with the buttons beside it, whoever draws them.
  let fieldWidth = 0;
  new ResizeObserver(() => {
    if (field.clientWidth === fieldWidth) return;
    fieldWidth = field.clientWidth;
    fitField();
  }).observe(field);
  field.addEventListener('focus', () => {
    inPanel = true;
    frameEl.classList.add('session-keys');
  });
  // working says a turn runs now.
  const working = () => running() && root?.dataset.state === 'session-working';
  function modeNow() {
    if (!running()) return starting() ? 'starting' : continuing() ? 'continuing' : begins() ? 'begin' : wakes() ? 'wake' : 'send';
    if (root.dataset.ask) return 'deny';
    if (working()) return field.value.trim() ? 'queue' : 'interrupt';
    return 'send';
  }
  // drawPrimary draws the box's button for the mode now: a new button
  // when slk's state changed its meaning (bySlk), the same one when his
  // typing did.
  function drawPrimary(bySlk) {
    if (interrupting && (interrupting !== boxKey() || !working())) interrupting = '';
    const mode = modeNow();
    const slkNow = `${running()} ${wakes()} ${begins()} ${starting()} ${continuing()} ${root?.dataset.ask || ''} ${working()}`;
    // A change of the box's words inside a batch that also changed what
    // slk says (a refusal in the commit that brings a question) draws
    // nothing: draw follows in that batch, with the new button and its
    // still time, which this call would have taken from it.
    if (!bySlk && slkNow !== primarySlk) return;
    if (bySlk && slkNow !== primarySlk && primarySlk !== '') {
      primarySlkAt = slk.shownStamp();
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
    sendBtn.disabled = !takes();
    const beside = intBtn.hidden;
    intBtn.hidden = mode !== 'queue';
    // Nothing typed: nothing to send, said by its look, on the same
    // button (a class and no word, so it stays the control it was).
    const none = mode === 'starting' || mode === 'continuing' || (mode !== 'interrupt' && !field.value.trim());
    sendBtn.classList.toggle('sp-none', none);
    doesNote.hidden = mode !== 'deny' || none;
    pendingNote.textContent = interruptingSays;
    pendingNote.hidden = mode !== 'queue' || !interrupting;
    if (none) sendBtn.setAttribute('aria-disabled', 'true');
    else sendBtn.removeAttribute('aria-disabled');
    // What it says changes only with its mode: a change of what a control
    // says counts as a change for the press's still time.
    if (mode !== primaryMode) {
      primaryMode = mode;
      const p = primaries[mode];
      sendBtn.type = 'button';
      sendBtn.dataset.action = p.action;
      sendBtn.dataset.mode = mode;
      if (mode === 'deny') sendBtn.dataset.request = root.dataset.ask;
      else delete sendBtn.dataset.request;
      sendBtn.title = `${p.title || p.word} (${p.key || slk.enterKey.cap()})`;
      sendBtn.setAttribute('aria-label', p.word);
      sendBtn.removeAttribute('aria-busy');
      sendBtn.innerHTML = shapes[p.shape];
      slk.typingHelp?.caps(); // the key its title names, where Enter is a code block's
    }
    // An interrupt on its way shows on every Interrupt of the box.
    for (const b of mode === 'interrupt' ? [sendBtn, intBtn] : [intBtn]) {
      if ((b.getAttribute('aria-busy') === 'true') === !!interrupting) continue;
      b.innerHTML = interrupting ? shapes.pending : shapes.square;
      b.title = interrupting ? interruptingSays : 'Interrupt its turn (x)';
      if (interrupting) b.setAttribute('aria-busy', 'true');
      else b.removeAttribute('aria-busy');
    }
    if ((field.title === interruptingSays) !== !!interrupting) fitPlaceholder();
    if (beside !== intBtn.hidden) fitControls();
  }
  // sendKey draws the button again with the key that sends as it is now
  // (enterkey.js): the same button, its meaning unchanged.
  function sendKey() {
    primaryMode = '';
    drawPrimary(false);
  }
  // interruptPress is a press on Interrupt (the box's button, or the small
  // one beside it): only one that has held still, only while it works,
  // and not as another thread's panel came under it (primarySlkAt: the
  // button is the same one, the turn another thread's).
  function interruptPress(b, t) {
    if (!working() || interrupting) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The button just changed. Look, then click again.', 'refused');
      return;
    }
    if (t - primarySlkAt.at < pressStillMs) {
      slk.toast('The panel just changed. Look, then click again.', 'refused');
      return;
    }
    interrupt(t);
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
    else if (a === 'start-session') start(el, e.timeStamp);
    else if (a === 'continue-session') cont(e.timeStamp);
    else if (a === 'to-session') toSession();
    else if (a === 'panel') return toggle(key());
    const opt = e.target.closest('.sp-opt');
    if (opt) {
      if (!inPanel) enter();
      return menuShows(opt.dataset.option) ? closeMenu() : openMenu(opt.dataset.option);
    }
    if (!inPanel && e.target !== field) enter();
    slk.keyline();
  });
  panel.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });
  // A click outside the panel, or the cursor going into another field,
  // takes the keyboard out. The open menu's search field is the panel's
  // own: the menu closes with the keyboard still in the panel. A click
  // on a row of the list of actions is none: the row it ran put the
  // keyboard here, as its Enter does (palette.js). A field a layer has
  // (Jump's) takes nothing, so the layer closes back onto the panel,
  // until his request from it may move slk's place (Jump's Enter): the
  // keyboard then goes with him, as from Slack's list (list.js).
  const inLayerField = () => {
    const a = document.activeElement;
    return inField() && slk.layers.some((l) => l.open() && l.el?.()?.contains(a));
  };
  // A click on a button of the panel that its own press took away (the
  // follow: the card goes as the start shows) was in the panel all the
  // same: where the click went is asked of its path,
  // which holds the panel though the button has left it.
  document.addEventListener('click', (e) => {
    if (inPanel && !e.composedPath().includes(panel) && !menu.contains(e.target) && !e.target.closest('#keyline, .toast, .palette-shade')) leave();
  });
  document.addEventListener('focusin', (e) => {
    if (inPanel && inField() && e.target !== field && !menu.contains(e.target) && !inLayerField()) leave();
  });
  slk.posted((action) => {
    if (inPanel && inLayerField() && slk.movesPlace(action)) leave();
  });


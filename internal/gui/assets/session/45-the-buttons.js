  // The card's and the header's controls, as drawn now.
  const askBtn = (allow) => cardSlot.querySelector(`.sp-ask [data-action="answer-session"][data-allow="${allow}"]`);
  const stopBtn = () => headSlot.querySelector('[data-action="stop-session"]');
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
  // interrupt interrupts the turn, and says so at once on the control
  // and in the box: the pending sign and "Interrupting…", until the turn
  // ends, slk refuses, or the wait is over (a turn that went on after the
  // host took the interrupt would leave x and the buttons dead for its
  // rest). One on its way is not sent again, by x or by a press. Only
  // while it works, and not as another thread's panel came or a turn
  // began (primarySlkAt), which would stop a turn he has not seen: the
  // key x presses no control, so this is its still time.
  function interrupt(t = stillAt()) {
    if (!working() || interrupting) return;
    if (t - primarySlkAt.at < pressStillMs) {
      slk.toast(`The panel just changed. Look, then ${again('x')}.`, 'refused');
      return;
    }
    const mine = (interruptOn = {});
    const over = () => {
      if (interruptOn !== mine) return;
      clearTimeout(interruptWait);
      interrupting = '';
      drawPrimary(false);
      slk.keyline();
    };
    interrupting = boxKey();
    clearTimeout(interruptWait);
    interruptWait = setTimeout(over, interruptWaitMs);
    drawPrimary(false);
    slk.keyline();
    send('interrupt-session', {}, over, null, null, null);
  }
  // stop stops the session at once, with no question: only by a Stop
  // that has been still for the still time.
  function stop(t = stillAt()) {
    const b = stopBtn();
    if (!b || !takes()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The panel just changed. Look, then press X again.', 'refused');
      return;
    }
    send('stop-session');
  }
  // What a start or a continue says when the page refuses it because
  // the row was just drawn again: the sentence slk refuses the same press
  // with when the row it names is not the thread's (startChanged and
  // continueSession, internal/ui), so the reader meets one sentence.
  const startChanged = "The thread's options changed as it started, so nothing was started. Look at them, then start again.";
  const continueChanged = "The session's options changed as you pressed Continue, so nothing was continued. Look at them, then continue again.";
  // rowStill says the options' row has held still: it says what a start
  // or a continue runs with, and the press names what it shows, which slk
  // acts on only if it is still the thread's.
  // A chip the box does not show (the mode's while the mode is the
  // default, session.css) has no place for the still rule to judge it
  // by: it is still once the still time has passed since slk drew it
  // (unshownAt, which draw notes), so a mode that goes back to the
  // default holds a press back as any change of the row does, and a
  // chip nobody sees holds none back for good.
  const unshownAt = new WeakMap();
  function noteUnshown() {
    for (const o of dock.querySelectorAll('.sp-opt')) {
      if (o.getClientRects().length) unshownAt.delete(o);
      else if (!unshownAt.has(o)) unshownAt.set(o, slk.shownStamp());
    }
  }
  const rowStill = (t) => [...dock.querySelectorAll('.sp-opt')].every((o) => (o.getClientRects().length ? slk.keyStill(o, t) : t - (unshownAt.get(o)?.at ?? t) >= pressStillMs));
  // start is a press on the follow, b, which starts a session with
  // nothing typed. Only his own key or click (slk.inAct), and only once
  // the button has been still.
  function start(b, t = stillAt()) {
    if (!slk.inAct() || running()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast(`The panel just changed. Look, then ${again('Enter')}.`, 'refused');
      return;
    }
    if (!rowStill(t)) {
      slk.toast(startChanged, 'refused');
      return;
    }
    // The press shows at once: the follow's own message stands in the
    // transcript as one on its way (slk's words for it, the part's
    // data-says: first_message with an ellipsis where the thread's link
    // comes), and the panel says Starting, until slk draws the session.
    const early = pinsEarly();
    const m = showSent(b.dataset.says || '', () => {}, true, true);
    send('start-session', { shown: partSays('choice') }, null, (state, reason) => {
      early?.(state);
      settleSent(m, state, reason);
    });
    draw();
    toEnd();
    slk.keyline();
  }
  // cont continues the stopped session where it stopped: only his own key
  // or click, only on a Continue that has been still, so a c pressed as
  // the card appears continues nothing. A session he ended has no card
  // and no Continue (ended): c alone continues it, once the panel has
  // held still since slk last changed what the box does (primarySlkAt,
  // as x has it), so a c pressed as the session stops continues nothing.
  // As with Start, the row must have held still too, and the continue
  // names what the part says Continue resumes with (data-continues: the
  // row's options).
  const continues = () => !running() && !continuing() && (!!contBtn() || ended());
  function cont(t = stillAt()) {
    const b = contBtn();
    // A continue of his is on its way: a second c continues nothing more,
    // and says so.
    if (continuing() && slk.inAct()) {
      slk.toast('Claude Code is continuing. Wait for it.', 'refused');
      return;
    }
    if (!continues() || !slk.inAct()) return;
    if (b ? !slk.keyStill(b, t) : t - primarySlkAt.at < pressStillMs) {
      // The stopped session's panel he just came back to (toSession) did
      // not just stop.
      slk.toast(`${primarySlkAt === viewAt ? 'The panel just changed' : 'The session just stopped'}. Look, then ${again('c')}.`, 'refused');
      return;
    }
    if (!rowStill(t)) {
      slk.toast(continueChanged, 'refused');
      return;
    }
    // The press shows at once: the panel says Continuing until slk draws
    // the session again, and a thread listed without a pin has its row
    // under "Pinned" (pinsEarly).
    const early = pinsEarly();
    const heard = continueSent();
    send('continue-session', { shown: root.dataset.continues || '' }, null, (state) => {
      early?.(state);
      heard(state);
    });
    draw();
    slk.keyline();
  }

  // submit sends the box's text: a prompt, or with an ask open, its
  // denial in his words; with no process running the session, the
  // message that starts it again, or that starts one, as its first
  // (start-session with the words as its text: a start with no text is a
  // follow, which only the follow's button sends). The box empties at
  // once and gets the text back when slk refuses it. An Enter that came
  // as an ask opened or closed (the Send button's word changed) sends
  // nothing and keeps the text.
  function submit(t = stillAt()) {
    const text = field.value.trim();
    if (!text || !takes()) return;
    // A start of his is on its way: there is no session yet for a second
    // message to go to. His words stay in the box.
    if (starting() || continuing()) {
      slk.toast(`Claude Code is ${starting() ? 'starting' : 'continuing'}. Wait for it, then ${again(slk.enterKey.word())}.`, 'refused');
      return;
    }
    const ask = root.dataset.ask;
    // Enter in the box is his own key: only slk changing what it sends
    // just then (an ask, a turn, another thread's words in the box:
    // primarySlkAt) refuses it. That refuses a click too, which must
    // also land on a button that held still: the button is the same one
    // over another thread's words.
    const byKey = window.event?.type?.startsWith('key');
    if (t - primarySlkAt.at < pressStillMs || (!byKey && !slk.keyStill(sendBtn, t))) {
      slk.toast(ask ? `A question just came. Read it, then ${again(slk.enterKey.word())}.` : `The panel just changed. Look, then ${again(slk.enterKey.word())}.`, 'refused');
      return;
    }
    // His message starts a session, or starts one again, with what the
    // row shows: the row, too, must have held still, and the message names
    // what the part says it starts with (data-choice) or resumes with
    // (data-continues, as Continue does). Before slk has read the
    // thread's options there is no row yet, and nothing starts.
    const first = !running() && begins();
    const resume = !running() && !first && wakes();
    if (first && !partSays('choice')) {
      // slk said it could not read them: nothing reads them by itself, so
      // this Enter asks again, and says what happened.
      const why = unread.get(boxKey());
      if (why === undefined) slk.toast(`slk is still reading this thread's options. Look, then ${again(slk.enterKey.word())}.`, 'refused');
      else {
        readOptions();
        slk.toast(`slk could not read this thread's options: ${why} It is asking again. Look, then ${again(slk.enterKey.word())}.`, 'refused');
      }
      return;
    }
    if ((first || resume) && !rowStill(t)) {
      slk.toast(`The options just changed. Look at them, then ${again(slk.enterKey.word())}.`, 'refused');
      return;
    }
    field.value = '';
    fitField();
    // A refusal gives the words back to the thread he sent them on: into
    // the box while it still holds that thread's words, else into what is
    // kept for that thread, never into the box of the thread shown since.
    // They go under the words that are there by then (what he wrote
    // since, an earlier refusal's), on a new line, his caret where it
    // was: nothing he typed or sent is thrown away.
    const sentOn = boxFor;
    const under = (above) => (above ? `${above}\n${text}` : text);
    let back = false;
    const giveBack = () => {
      if (back) return; // slk said nothing in time, then refused it: the words went back once
      back = true;
      if (boxFor !== sentOn) {
        keep(sentOn, under(typed.get(sentOn) || ''));
        return;
      }
      const caret = field.value ? [field.selectionStart, field.selectionEnd] : null;
      field.value = under(field.value);
      if (caret) slk.caret(field, ...caret);
      // The box's words changed with no key of his: a press that comes
      // just then would send words he has not looked at.
      primarySlkAt = slk.shownStamp();
      boxChanged(); // the button first: its width is the box's
      fitField();
    };
    if (ask) send('answer-session', { request: ask, allow: false, text }, giveBack, null, null, null, field);
    else {
      const early = first || resume ? pinsEarly() : null;
      const m = showSent(text, giveBack, first);
      // His message continues a stopped session: the panel says so until
      // slk draws it (continuing), as a first message's says Starting.
      if (resume && root.dataset.state === 'stopped') continueSent(m);
      const heard = (state, reason) => {
        early?.(state);
        settleSent(m, state, reason);
      };
      if (first) send('start-session', { shown: partSays('choice'), text }, giveBack, heard, null, null, field);
      else send('send-to-session', resume ? { text, shown: root.dataset.continues || '' } : { text }, giveBack, heard, null, null, field);
    }
    // His click's send emptied the box, which turns the button under his
    // pointer (Queue to Interrupt): a second click, the rest of a double
    // click, interrupts nothing. The page's own rule would let it through
    // (a control his click changed in place stays his aim).
    const mode = primaryMode;
    boxChanged();
    if (!byKey && primaryMode !== mode) primarySlkAt = slk.shownStamp();
    // His message shows now, after the lines above: the draw turns the
    // button too, and they must see his click turn it.
    if (!ask) {
      draw();
      toEnd();
    }
  }


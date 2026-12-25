// Buttons on messages: the ones slk's terminal can press draw as buttons
// (button.press), and a click, or Enter once b has put the keyboard on
// them, presses one through slk. A button Slack marks with a
// confirmation shows it here first, in Slack's words, and presses only
// on its OK. A button that is a link opens it as a link on the page
// does. From the press until the app draws the message again the button
// says so; a refusal or a failure shows under the message. A form the
// app opens in answer opens on the page (forms.js).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // presses is every press on its way, by action id: { msg, index, block,
  // action, label, state, over, at }, at the time he pressed, msg as
  // slk.message gives it when he pressed, in the thread or the channel;
  // state, slk's last word on it. A press is on its way until slk refuses it or says it failed,
  // Slack took it and the app has drawn its message again since he
  // pressed, answerWithin is over with slk no longer waiting for Slack,
  // or he presses a button of that message again after Slack took it.
  const presses = new Map();
  // unanswered is every message that says Slack took a press of it and
  // its app has not answered, by message id: { msg, said }, said being
  // the note that says it.
  const unanswered = new Map();
  // answerWithin is how long after a press a change of its message is the
  // app's answer to it: the time slk takes a form as the answer to a
  // press (pageFormWithin, the terminal's appViewWait).
  const answerWithin = 10000; // ms
  // newest is the last press sent, { id, msg, at }, until slk refuses it
  // or says it failed: the one press that can be the last thing he did
  // (page.js judges that).
  let newest = null;
  const ask = slk.ask.kind('confirm');

  function pressButtons(el) {
    return el ? [...el.querySelectorAll('button.press')] : [];
  }

  // buttonOf finds the button p names on the page now, or null.
  function buttonOf(p) {
    const el = slk.find(p.msg)?.el;
    return pressButtons(el).find((b) => Number(b.dataset.index) === p.index && b.dataset.block === p.block && b.dataset.action === p.action && (!p.drawn || b.dataset.drawn === p.drawn)) || null;
  }

  function who(btn) {
    const d = btn.dataset;
    return { msg: slk.message(btn.closest('article.msg')), index: Number(d.index), block: d.block, action: d.action, drawn: d.drawn };
  }

  // press does what the button does: ask first when Slack says to, then
  // open its link or have slk press it. A button that asks selects its
  // message first, as a click on the message does: the question is about
  // the selected message.
  // labelOf is the words on btn, without what its wait puts in it.
  const labelOf = (btn) => [...btn.childNodes].filter((n) => !n.matches?.('.busy, .taken-arc')).map((n) => n.textContent).join('').trim();
  function press(btn, confirmed = false) {
    if (btn.getAttribute('aria-disabled') === 'true') return;
    const w = who(btn);
    const msg = w.msg;
    if (btn.dataset.confirmTitle !== undefined && !confirmed) {
      select(msg.el);
      confirm(btn, w);
      return;
    }
    if (btn.dataset.url !== undefined) {
      slk.openLink(btn.dataset.url, msg);
      return;
    }
    send(w, msg, labelOf(btn), confirmed);
  }

  async function send(w, msg, label, confirmed) {
    const id = newID();
    notes.delete(msg.id);
    redraw();
    // A new press of the message is what the app answers next.
    for (const [old, o] of presses) if (o.state === 'done' && o.msg.el === msg.el) presses.delete(old);
    const p = { ...w, label, state: '', over: false, at: performance.now() };
    presses.set(id, p);
    newest = { id, msg, at: performance.now() };
    redrawPresses();
    setTimeout(() => {
      p.over = true;
      if (presses.get(id) === p) redrawPresses();
    }, answerWithin);
    // on: null. The button's wait ends with the app's answer, not with
    // slk's (pressMark draws the page's sign on it, slk.sign), so the
    // page's own sign stays off it (pending.js).
    const res = await slk.post({ type: 'press', id, ...slk.target(msg), index: w.index, block: w.block, action: w.action, drawn: w.drawn, confirmed }, { on: null });
    if (res?.status === 202) {
      // slk letting go of the press before it said how it ended (page.js,
      // settleLost) ends it as failed, in slk's words for that.
      slk.track(id, (state, reason) => {
        if (state !== 'failed' || !presses.delete(id)) return;
        if (newest?.id === id) newest = null;
        redrawPresses();
        note(msg.id, 'failed', reason);
      });
      return;
    }
    presses.delete(id);
    if (newest?.id === id) newest = null;
    redrawPresses();
    note(msg.id, 'failed', res?.text || `slk did not answer. Check the message before you press ${label} again.`);
  }

  // confirm asks before a press, in Slack's words, under the buttons of
  // the message: OK presses the button, and Cancel or any other key leaves
  // it unpressed, with the keyboard back on it.
  function confirm(btn, w) {
    const d = btn.dataset;
    const n = document.createElement('div');
    n.className = 'notice confirm';
    n.setAttribute('role', 'alertdialog');
    n.setAttribute('aria-label', d.confirmTitle);
    n.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg><span class="txt"><b></b> <span></span></span><span class="do"><button type="button" class="btn main" data-answer="ok"><span></span><kbd>↵</kbd></button><button type="button" class="btn" data-answer="dismiss"><span></span><kbd>Esc</kbd></button></span>';
    n.querySelector('b').textContent = d.confirmTitle;
    n.querySelector('.txt > span').textContent = d.confirmText;
    const ok = n.querySelector('[data-answer="ok"]');
    const no = n.querySelector('[data-answer="dismiss"]');
    ok.firstChild.textContent = d.confirmOk;
    no.firstChild.textContent = d.confirmDismiss;
    ask({
      msg: w.msg, el: n, focus: ok, target: `press ${w.msg.place} ${w.msg.id} ${w.block} ${w.action} ${w.index}`,
      // Under the buttons, while the button it asks about is the one
      // Slack drew: one that changed or left ends the question.
      put: (el) => {
        const b = buttonOf(w);
        b?.closest('.buttons').after(el);
        return b ? slk.find(w.msg).el : null;
      },
      answers: [{
        label: d.confirmOk, button: ok, sends: 'press',
        run: () => {
          const b = buttonOf(w);
          slk.cursor(b);
          if (b) press(b, true);
        },
      }],
      dismiss: { label: d.confirmDismiss, button: no, run: () => slk.cursor(buttonOf(w)) },
    });
  }

  // The mark: the page's sign (slk.sign, pending.js) on a button on its
  // way, and the word "Sending" in it. Until slk says Slack took
  // the press the button takes no second one (aria-disabled); after that
  // it keeps the word and the look, and takes a press as Slack's app
  // does. It comes off before a swap of the messages, so a message
  // compares as slk drew it.
  const pressMark = {
    clear() {
      for (const b of document.querySelectorAll('button.press.waiting')) {
        b.classList.remove('waiting');
        b.removeAttribute('aria-disabled');
        b.querySelector(':scope > .busy')?.remove();
        slk.sign.off(b);
      }
    },
    apply() {
      // The line that says the app has not answered goes once the app
      // draws the message again; something else said there since took
      // its place already.
      for (const [at, u] of unanswered) {
        if (notes.get(at) === u.said && slk.find(u.msg)?.el === u.msg.el) continue;
        unanswered.delete(at);
        if (notes.get(at) !== u.said) continue;
        notes.delete(at);
        redraw();
      }
      for (const [id, p] of presses) {
        const o = outcomes.find((x) => x.id === id);
        if (o) p.state = o.state;
        if (o?.state === 'refused' || o?.state === 'failed') {
          presses.delete(id);
          if (newest?.id === id) newest = null;
          note(p.msg.id, o.state, o.reason);
          continue;
        }
        // The app's answer: slk drew the message again (slk.keyed puts
        // another element in its place), or took it away, once slk said
        // Slack took the press. Before that word the press stays on its
        // way, whatever was drawn again: slk may still refuse it or say
        // it failed, and that is said above; its button, where one with
        // the same ids is drawn, keeps the word.
        const el = slk.find(p.msg)?.el;
        if (el !== p.msg.el && p.state === 'done') {
          presses.delete(id);
          continue;
        }
        // answerWithin passed. Slack took the press and the app answered
        // some other way, or not at all: the sign comes off, and a quiet
        // line says where the press stands, or he would be back at a
        // button that looks untouched; it goes when the app draws the
        // message again or he presses again (unanswered). slk still
        // waiting for Slack settles it itself. slk silent all that time
        // is said as any request slk did not answer is.
        if (p.over && p.state !== 'pending') {
          presses.delete(id);
          if (p.state !== 'done') note(p.msg.id, 'failed', `slk did not answer. Check the message before you press ${p.label} again.`);
          else unanswered.set(p.msg.id, { msg: p.msg, said: note(p.msg.id, 'info', `Slack took ${p.label}. ${p.msg.el.querySelector('.who .name')?.textContent.trim() || 'The app'} has not answered yet.`) });
          continue;
        }
        const b = buttonOf(p);
        if (!b) continue;
        // Not disabled: a disabled button would drop the keyboard.
        b.classList.add('waiting');
        if (p.state !== 'done') b.setAttribute('aria-disabled', 'true');
        if (b.querySelector(':scope > .busy')) continue;
        // The word is for a reader who cannot see the arc: it takes no
        // room (press.css), so the buttons beside this one stay put.
        const word = document.createElement('span');
        word.className = 'busy';
        word.textContent = 'Sending';
        b.append(word);
        slk.sign.on(b, p.at);
      }
    },
    // The keyboard goes back onto the button drawn in the place of the
    // one it was on (slk.marksOn). With none drawn there, the button went:
    // when it is a button of the message he last pressed in, as drawn
    // when he pressed, and that press is no older than answerWithin, the
    // page is told (slk.pressAnswered), and his keys stay his (page.js,
    // W9) if that press is still the last thing he did.
    replaces(old) {
      if (!old.matches?.('button.press')) return null;
      const was = old.closest('article.msg');
      const m = document.getElementById(was?.id);
      const d = old.dataset;
      const again = m && pressButtons(m).find((b) => b.dataset.index === d.index && b.dataset.block === d.block && b.dataset.action === d.action && b.dataset.drawn === d.drawn);
      if (again) return again;
      if (newest && was === newest.msg.el && performance.now() - newest.at < answerWithin) slk.pressAnswered(newest.msg, newest.id);
      return null;
    },
  };
  slk.marks.push(pressMark);

  function redrawPresses() {
    pressMark.clear();
    pressMark.apply();
    slk.keyline();
  }

  const cols = document.querySelectorAll('.stream-in');
  for (const col of cols) col.addEventListener('click', (e) => {
    const b = e.target.closest('button.press');
    if (b) press(b);
  });

  // ---------- The keyboard on the buttons ----------

  // b puts the keyboard on the selected message's buttons, first one
  // first, as b answers a message's buttons in slk. A button inside a
  // container that is shut (plans.js) is not on the page to go to.
  const shownButtons = (el) => pressButtons(el).filter((b) => !b.closest('.cb.shut'));
  slk.action({
    name: 'buttons',
    label: 'Respond',
    key: 'b',
    order: 60,
    group: 'On the selected message',
    applies: (msg) => !!msg && shownButtons(msg.el).length > 0,
    run: (msg) => slk.cursor(shownButtons(msg.el)[0]),
  });

  // On the buttons: Tab or the arrows move between them, Enter presses,
  // Esc leaves them. Any other key leaves them and does what it does.
  const steps = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
  for (const col of cols) col.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t.matches?.('button.press') || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const d = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : steps[e.key];
    if (d !== undefined) {
      e.preventDefault();
      const all = shownButtons(t.closest('article.msg'));
      slk.cursor(all[(all.indexOf(t) + d + all.length) % all.length]);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // As it lands: a button whose message is no longer on screen
      // presses nothing (target.js also takes the focus off it).
      if (slk.ask.onScreen(t.closest('article.msg'))) press(t);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      t.blur();
    } else if (e.key !== ' ') {
      t.blur();
    }
  });

  slk.mode({
    active: () => !!document.activeElement?.matches?.('button.press'),
    hints: () => {
      const b = document.activeElement;
      return [
        { keys: ['Tab'], label: 'Next button' },
        { keys: ['↵'], label: 'Press', run: () => press(b) },
        { keys: ['Esc'], label: 'Leave the buttons' },
      ];
    },
  });
})();

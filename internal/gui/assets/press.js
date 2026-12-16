// Buttons on messages: the ones slk's terminal can press draw as buttons
// (button.press), and a click, or Enter once b has put the keyboard on
// them, presses one through slk. A button Slack marks with a
// confirmation shows it here first, in Slack's words, and presses only
// on its OK. A button that is a link opens it as a link on the page
// does. While slk waits for Slack's answer the button says so; a refusal
// or a failure shows under the message. A form the app opens in answer
// opens on the page (forms.js).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // presses is every press slk took or may take, by action id, until slk
  // settles it: { msg, index, block, action, label, seen }, msg as
  // slk.message gives it, in the thread or the channel.
  const presses = new Map();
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
  function press(btn, confirmed = false) {
    if (btn.classList.contains('waiting')) return;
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
    send(w, msg, btn.textContent, confirmed);
  }

  async function send(w, msg, label, confirmed) {
    const id = newID();
    notes.delete(msg.id);
    redraw();
    presses.set(id, { ...w, label, seen: false });
    redrawPresses();
    const res = await slk.post({ type: 'press', id, ...slk.target(msg), index: w.index, block: w.block, action: w.action, drawn: w.drawn, confirmed });
    if (res?.status === 202) return;
    presses.delete(id);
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

  // The mark: the word on a button slk is pressing. It comes off before a
  // swap of the messages, so a message compares as slk drew it.
  const pressMark = {
    clear() {
      for (const b of document.querySelectorAll('button.press.waiting')) {
        b.classList.remove('waiting');
        b.removeAttribute('aria-disabled');
        b.querySelector(':scope > .busy')?.remove();
      }
    },
    apply() {
      for (const [id, p] of presses) {
        const o = outcomes.find((x) => x.id === id);
        if (!o && p.seen) {
          presses.delete(id); // slk keeps only its last outcomes
          continue;
        }
        if (o) p.seen = true;
        if (o?.state === 'refused' || o?.state === 'failed') {
          presses.delete(id);
          note(p.msg.id, o.state, o.reason);
          continue;
        }
        const b = o?.state === 'done' ? null : buttonOf(p);
        if (!b) continue;
        // Not disabled: a disabled button would drop the keyboard.
        b.classList.add('waiting');
        b.setAttribute('aria-disabled', 'true');
        const word = document.createElement('span');
        word.className = 'busy';
        word.textContent = 'Sending';
        b.append(word);
      }
    },
    // The keyboard goes back onto the button drawn in the place of the
    // one it was on (slk.marksOn).
    replaces(old) {
      const m = old.matches?.('button.press') && document.getElementById(old.closest('article.msg')?.id);
      const d = old.dataset;
      return (m && pressButtons(m).find((b) => b.dataset.index === d.index && b.dataset.block === d.block && b.dataset.action === d.action && b.dataset.drawn === d.drawn)) || null;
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
  // first, as b answers a message's buttons in slk.
  slk.action({
    name: 'buttons',
    label: 'Respond',
    key: 'b',
    order: 60,
    group: 'On the selected message',
    applies: (msg) => !!msg && pressButtons(msg.el).length > 0,
    run: (msg) => slk.cursor(pressButtons(msg.el)[0]),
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
      const all = pressButtons(t.closest('article.msg'));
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

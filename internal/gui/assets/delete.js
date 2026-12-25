// Deleting your own message. D on the selected message, or Delete in its
// bar, asks first, in place under the message, with Delete focused as
// slk's own prompt highlights it: Enter or y deletes, Esc, n or any other
// key keeps, as in slk's prompt. Only then does the page send the delete;
// slk's prompt never opens. The message says "Deleting" until Slack's
// echo of the delete takes it away; a refusal or failure says why under
// it. When the thread's first message goes, Slack deletes the whole
// thread and slk closes it: the page says so (the gone part).
(() => {
  // deleting holds the messages slk was asked to delete and Slack has not
  // echoed yet, by element id.
  const deleting = new Map();
  // gone is what the page shows when the thread it showed was deleted.
  let gone = null;
  // Slack's echo takes the message his keys were on away (page.js, W2).
  slk.pageLands.add('delete');
  // The question, made once and put under the message it asks about.
  const el = document.createElement('div');
  el.className = 'notice ask-delete';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', 'Delete this message?');
  el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>'
    + '<span class="txt"><b>Delete this message?</b> It goes away for everyone and cannot be brought back.</span>'
    + '<span class="do"><button type="button" class="btn main yes">Delete <kbd>↵</kbd></button>'
    + '<button type="button" class="btn no">Keep <kbd>Esc</kbd></button></span>';
  const yes = el.querySelector('.yes');
  const no = el.querySelector('.no');
  const ask = slk.ask.kind('delete');

  const redrawAll = () => {
    slk.redrawMarks();
    slk.keyline();
  };

  slk.action({
    name: 'delete',
    label: 'Delete message…', // it asks first: its name ends in "…", as Slack's does
    hint: 'Delete',
    key: 'D',
    order: 50,
    group: 'On the selected message',
    icon: '<path d="M2.8 4.4h10.4M6.3 4.4V2.8h3.4v1.6M4.3 4.4l.6 8.8h6.2l.6-8.8"/>',
    applies: (msg) => !!msg && msg.own && !msg.pending && !msg.el.matches('.saving, .deleting'),
    run: (msg) => slk.askDelete(msg),
  });

  // askDelete asks whether to delete msg. An edit saved with no text
  // asks it too (edit.js): on.yes runs as Delete is answered, on.no as
  // Keep is.
  slk.askDelete = (msg, on = {}) => {
    notes.delete(msg.id);
    redraw();
    ask({
      msg, el, focus: yes,
      answers: [{ key: 'y', label: 'Delete', button: yes, sends: 'delete', run: () => (on.yes?.(), confirm(msg)) }],
      dismiss: { label: 'Keep', button: no, run: on.no },
    });
  };

  async function confirm(a) {
    deleting.set(a.id, a);
    redrawAll();
    const id = newID();
    // The delete says the wait itself (the message marked Deleting): the
    // page's sign is not on the message beside it (on: null, pending.js).
    const res = await slk.post({ type: 'delete', id, ...slk.target(a) }, { on: null });
    const done = (state, reason) => {
      deleting.delete(a.id);
      if (state !== 'done') note(a.id, state, reason);
      redrawAll();
    };
    if (res?.status === 202) {
      slk.track(id, (state, reason) => state !== 'pending' && done(state, reason));
      return;
    }
    done('failed', res?.text || 'slk did not answer, so the message may not be deleted. Check it before you delete it again.');
  }

  slk.part('gone', (html) => {
    gone = html.firstElementChild?.firstElementChild || null;
  });

  // The word on a message being deleted (beside its name, on a line of
  // its own for a run's later message, which has no name) stays through
  // a swap that keeps the message (slk.retag); the gone state comes off
  // before a swap of the messages and goes back after.
  slk.marks.push({
    clear() {
      gone?.remove();
      for (const el of thread.querySelectorAll('.msgs > .empty[hidden]')) el.hidden = false;
    },
    apply() {
      const want = new Map();
      for (const msg of deleting.values()) {
        const m = slk.find(msg)?.el;
        if (m) want.set(m, [['Deleting', 'busy']]);
      }
      for (const el of document.querySelectorAll('.msg.deleting')) if (!want.has(el)) el.classList.remove('deleting');
      for (const m of want.keys()) m.classList.add('deleting');
      slk.retag('delete-mark', want);
      const empty = thread.querySelector('.msgs[data-thread=""] > .empty');
      if (empty && gone) {
        empty.hidden = true;
        empty.after(gone);
      }
    },
  });
})();

// Editing your own message, in place, as the Slack app does. E on the
// selected message, or Edit in its bar, asks slk for the text slk's own
// edit box starts with (served in the edit part, for this edit only) and
// turns the message into a box holding it. Enter saves, Shift+Enter
// starts a new line, Esc cancels; an edit saved with no text asks whether
// to delete the message (delete.js). One edit at a time: E on another of the
// reader's messages meanwhile says so under it. The reply box keeps its
// text meanwhile. A save shows "Saving" beside the name until Slack
// answers it, and Slack's echo of the change brings the new text, as the
// terminal shows it; a refused or failed save puts the box back with
// the text typed, and says why under the message.
(() => {
  // editor is the open edit: { msg, source, waiting }: its message (as
  // slk.message gives it, in the thread or the channel), the text slk
  // started it with, and the id of a save slk has not answered.
  let editor = null;
  // asking is a begin-edit on its way, { id, msg }; served is the edit
  // part as slk last served it, { id, ts, text }.
  let asking = null;
  let served = null;
  // saving holds the saves slk took and Slack has not answered yet, by
  // their message's element id: { msg, id }, id the save's action id.
  const saving = new Map();
  // The box, made once and moved onto the message it edits, so a swap of
  // any part keeps its text and caret.
  const form = document.createElement('div');
  form.className = 'editor';
  form.innerHTML = '<textarea rows="1" aria-label="Edit message"></textarea>'
    + '<div class="editor-btns"><button type="button" class="btn main save">Save <kbd>↵</kbd></button>'
    + '<button type="button" class="btn cancel">Cancel <kbd>Esc</kbd></button></div>';
  const area = form.querySelector('textarea');
  slk.writesTo(area, () => (editor ? `edit ${editor.msg.id} ${editor.msg.place}` : ''));
  // The box takes the cursor when it is drawn next with focusSince, the
  // token of the reader's E, or of the begin-edit or save it answers
  // (slk.cursor): a box that opens or comes back after the reader went
  // on opens without it, and says how to take it.
  const late = slk.late('edit', { asks: ['begin-edit', 'edit'] });
  let focusSince = null;
  const takeIt = 'Press E to go on editing.';
  // hadCursor says the box had the cursor when the marks came off (the
  // first time, of the swaps of one batch); away, that the swap then took
  // the box off the page with it, so the box comes back without it and
  // says how to take it.
  let hadCursor = false;
  let away = false;
  // elsewhere is what E on other messages said under each while this edit
  // was open, { id, note } each: all taken back when the edit ends.
  const elsewhere = [];

  const redrawAll = () => {
    slk.redrawMarks();
    slk.keyline();
  };

  slk.action({
    name: 'edit',
    label: 'Edit',
    key: 'E',
    order: 40,
    group: 'On the selected message',
    icon: '<path d="M10.6 2.9l2.5 2.5-7.2 7.2-3.2.7.7-3.2z"/>',
    applies: (msg) => !!msg && msg.own && !msg.pending && !msg.el.matches('.saving, .deleting'),
    run: (msg) => {
      if (!editor) return begin(msg);
      // One edit at a time: on another message it says so.
      if (editor.msg.id !== msg.id) {
        elsewhere.push({ id: msg.id, note: note(msg.id, 'refused', 'You are editing another message. Save or cancel that edit first.') });
        return;
      }
      focusSince = late.ask();
      notes.delete(editor.msg.id);
      redrawAll();
    },
  });

  // Writing in the box: the key line names its keys.
  slk.mode({
    active: () => document.activeElement === area,
    hints: () => [
      { keys: ['↵'], label: 'Save', run: save },
      { keys: ['Shift+↵'], label: 'New line' },
      { keys: ['Esc'], label: 'Cancel', run: cancel },
    ],
  });

  // On Save or Cancel the line names what Enter does there, as a message
  // box's does on its buttons (box.js). Tab from Cancel, the last, leaves
  // the edit, which stays open; Esc cancels it from both, and a narrow
  // line keeps that Esc (keepsEsc; page.js, keyline).
  slk.mode({
    keepsEsc: true,
    active: () => form.contains(document.activeElement) && document.activeElement !== area,
    hints: () => {
      const last = document.activeElement.matches('.cancel');
      return [{ keys: ['↵'], label: last ? 'Cancel' : 'Save', dismisses: last }, { keys: ['Tab'], label: last ? 'Leave the edit' : 'Next button' }, { keys: ['Esc'], label: 'Cancel', run: cancel }];
    },
  });

  async function begin(msg) {
    if (asking) return;
    const id = newID();
    asking = { id, msg };
    notes.delete(msg.id);
    redraw();
    const res = await slk.post({ type: 'begin-edit', id, ...slk.target(msg) });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state !== 'refused' && state !== 'failed') return;
        if (asking?.id === id) asking = null;
        note(msg.id, state, reason);
      });
      open(); // the edit part may have come before this answer
      return;
    }
    if (asking?.id === id) asking = null;
    note(msg.id, 'failed', res?.text || 'slk did not answer. Try again in a moment.');
  }

  slk.part('edit', (html) => {
    const el = html.firstElementChild;
    served = el ? { id: el.dataset.id, ts: el.dataset.message, text: el.textContent } : null;
    open();
  });

  // open opens the box once slk served the text for the edit this page
  // asked for, and the page still shows its message.
  function open() {
    if (!asking || served?.id !== asking.id) return;
    const a = asking;
    asking = null;
    if (editor || !slk.find(a.msg)) return;
    // The box takes the text as it takes any that comes whole
    // (richview.js): what it starts with is what a save is compared with.
    slk.richView.attach(area, 'slack');
    const text = slk.richView.arrives(area, served.text);
    editor = { msg: a.msg, source: text, waiting: null };
    area.value = text;
    area.readOnly = false;
    focusSince = late.of(a.id);
    if (!slk.may(focusSince)) note(a.msg.id, '', `slk opened the edit after you went on. ${takeIt}`);
    redrawAll();
  }

  // slk taking the edit closes the box, which puts his keys back on the
  // message (page.js, W2).
  slk.pageLands.add('edit');

  async function save() {
    const ed = editor;
    if (!ed || ed.waiting) return;
    const text = area.value;
    // Saved as it started, it changes nothing, as in Slack.
    if (text === ed.source) return cancel();
    // Saved with no text, it asks whether to delete the message, as in
    // Slack: Keep gives the box the cursor back; Delete ends the edit,
    // which leaves his keys on the message (select declares it: the box
    // they were in is gone from under the question).
    if (!text.trim()) {
      const own = () => select(slk.find(ed.msg)?.el);
      if (own()) slk.askDelete(ed.msg, { yes: () => { cancel(); own(); }, no: () => { focusSince = late.ask(); redrawAll(); } });
      return;
    }
    const id = newID();
    ed.waiting = id;
    area.readOnly = true;
    notes.delete(ed.msg.id);
    redraw();
    const res = await slk.post({ type: 'edit', id, ...slk.target(ed.msg), text }, { field: area });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => settle(ed, id, text, state, reason));
      return;
    }
    if (editor === ed) {
      ed.waiting = null;
      area.readOnly = false;
    }
    note(ed.msg.id, 'failed', res?.text || 'slk did not answer, so the edit may not be saved. Check the message, then save again.');
  }

  // settle follows a save to where slk says it stands: taken, the box
  // closes and the message says "Saving" until Slack answers; refused or
  // failed, the box is back with the text typed.
  function settle(ed, id, text, state, reason) {
    if (state === 'pending' || state === 'done') {
      if (editor === ed) editor = null;
      if (state === 'pending') saving.set(ed.msg.id, { msg: ed.msg, id });
      else saving.delete(ed.msg.id);
    } else {
      saving.delete(ed.msg.id);
      if (editor === ed) {
        ed.waiting = null;
        area.readOnly = false;
      } else if (!editor && slk.find(ed.msg)) {
        editor = { ...ed, waiting: null };
        area.value = text;
        area.readOnly = false;
      }
      focusSince = editor ? late.of(id) : null;
      note(ed.msg.id, state, editor && document.activeElement !== area && !slk.may(focusSince) ? `${reason} ${takeIt}` : reason);
    }
    redrawAll();
  }

  function cancel() {
    editor = null;
    redrawAll();
  }

  function fit() {
    slk.fitToText(area);
  }

  // Enter in the text saves. Esc cancels from the text and from Save and
  // Cancel, which are in the edit as its text is.
  form.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.target === area && slk.typingHelp.sends(e) && !e.altKey) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });
  area.addEventListener('input', fit);
  // The box fits again when its width changes (the window, a column
  // dragged, the Claude Code panel shown beside the thread): its text
  // wraps anew.
  let width = 0;
  new ResizeObserver(() => {
    if (form.clientWidth === width) return;
    width = form.clientWidth;
    if (width) fit();
  }).observe(form);
  // The buttons take their click without taking the cursor out of the box.
  for (const b of form.querySelectorAll('button')) b.addEventListener('mousedown', (e) => e.preventDefault());
  form.querySelector('.save').addEventListener('click', save);
  form.querySelector('.cancel').addEventListener('click', cancel);

  // The words the edit puts beside messages' names (a run's later message
  // has no name, so it gets a line of its own for them) stay through a
  // swap that keeps the message (slk.retag). The box stays on its message while a
  // swap keeps the message, with its cursor, typing and undo; it moves to
  // the message drawn in its place when the message changed. A message
  // that left its column, or another thread or conversation in its
  // column, ends the edit, as slk ends its own on a switch.
  slk.marks.push({
    clear() {
      hadCursor ||= document.activeElement === area;
    },
    apply() {
      const want = new Map(); // message -> its words, with their class
      const say = (m, word, cls) => want.set(m, [...(want.get(m) || []), [word, cls]]);
      // While its column shows nothing (a reconnect, a moment between
      // threads) the edit waits undrawn, with its text, for it to return.
      const showing = !!editor?.msg.col.firstElementChild?.dataset.thread;
      const el = editor && slk.find(editor.msg)?.el;
      if (editor && showing && !el) editor = null;
      if (!el) {
        away ||= !!editor && hadCursor;
        form.remove();
      }
      if (el) {
        el.classList.add('editing');
        say(el, 'Editing', 'editing');
        const body = el.querySelector(':scope > .main > .body');
        if (body.nextElementSibling !== form) {
          body.after(form);
          fit();
        }
        if (focusSince && slk.cursor(area, focusSince, { range: [area.value.length, area.value.length] })) slk.ownScroll(form, (f) => f.scrollIntoView({ block: 'nearest' }));
        else if (away) {
          const id = editor.msg.id;
          queueMicrotask(() => note(id, '', `slk drew the edit again. ${takeIt}`));
        }
        away = false;
      }
      if (el || !editor) focusSince = null;
      if (!editor) away = false;
      if (!editor && elsewhere.length) {
        for (const x of elsewhere.splice(0)) if (notes.get(x.id) === x.note) notes.delete(x.id);
        redraw();
      }
      hadCursor = false;
      for (const [key, s] of saving) {
        // slk keeps only its last outcomes: a save whose outcome it let
        // go of has ended, though the page never heard how.
        if (!outcomes.some((o) => o.id === s.id)) {
          saving.delete(key);
          slk.tracked.delete(s.id);
          continue;
        }
        const m = slk.find(s.msg)?.el;
        if (m) say(m, 'Saving', 'busy');
      }
      const has = (m, word) => !!want.get(m)?.some(([w]) => w === word);
      for (const m of new Set([...document.querySelectorAll('.msg.editing, .msg.saving'), ...want.keys()])) {
        m.classList.toggle('editing', has(m, 'Editing'));
        m.classList.toggle('saving', has(m, 'Saving'));
      }
      slk.retag('edit-mark', want);
    },
  });
})();

// Editing your own message, in place, as the Slack app does. E on the
// selected message, or Edit in its bar, asks slk for the text slk's own
// edit box starts with (served in the edit part, for this edit only) and
// turns the message into a box holding it. Enter saves and Shift+Enter
// starts a new line, or Enter starts one too and ⌘ Enter saves, as the
// reader set it (enterkey.js); Esc cancels; an edit saved with no text
// asks whether to delete the message (delete.js). One edit at a time: E
// on another of the reader's messages meanwhile says so under it. The
// reply box keeps its text meanwhile. A save shows at once: the box
// closes and the message reads as saved, its new text as slk will draw it
// (slk.readsAs, with its edited mark) and "Saving" where its time stands,
// as a reply being sent says Sending, until Slack answers and slk draws
// the message with the change (Slack's echo of it, as the terminal shows
// it). A refused or failed save shows the message as it was, puts the box
// back with the text typed, and says why under the message: "Not saved."
// and slk's reason, or, when nothing says how the save ended, that it may
// have been saved.
(() => {
  // editor is the open edit: { msg, source }: its message (as slk.message
  // gives it, in the thread or the channel) and the text slk started it
  // with.
  let editor = null;
  // asking is a begin-edit on its way, { id, msg }; served is the edit
  // part as slk last served it, { id, ts, text }.
  let asking = null;
  let served = null;
  // saving holds each save the message still shows, by its message's
  // element id, from his Enter until slk draws the message's text anew:
  //   { msg, id, text, source, was, named, done, until, body, bound }
  // id is the save's action id; text what he saved and source what the
  // edit started with; was the message's text as slk drew it then (its
  // body's markup); named that slk said where the save stands, and done
  // that Slack took it; until when the message stops waiting for slk's
  // drawing of a save that is done; body the saved text as slk will
  // draw it, null until the page has it; bound the timer that ends its
  // wait for slk to name it.
  const saving = new Map();
  // The mark of a save on its way, where the message's time stands: the
  // ring and the word a reply being sent has (box.js, sendingRing).
  const savingMark = `<span class="time sending saving-mark">${sendingRing}Saving</span>`;
  // What a save says when nothing says how it ended; the answers that
  // are slk's own refusal of a post (box.js, refusals).
  const unknownEnd = "slk can't tell whether this was saved. Look at the message before you save it again.";
  const refusals = new Set([0, 400, 403, 415, 503]);
  // drawing is slk's newest drawing of the box's text as the saved
  // message will read, asked on each change of a text of up to askEach
  // characters and of a longer one once the typing rests (box.js says
  // why): { id, text, html }.
  const askEach = 1000;
  let drawing = null;
  let askTimer = 0;
  const placeOf = (msg) => {
    const t = slk.target(msg);
    return { team: t.team, channel: t.channel, ts: t.thread };
  };
  async function askNow() {
    const ed = editor;
    const text = area.value;
    if (!ed || !text.trim() || (drawing?.id === ed.msg.id && drawing.text === text)) return;
    const html = await slk.readsAs(placeOf(ed.msg), text, true);
    if (html !== null) drawing = { id: ed.msg.id, text, html };
  }
  function askSoon() {
    clearTimeout(askTimer);
    if (area.value.length <= askEach) askNow();
    else askTimer = setTimeout(askNow, 150);
  }
  function plainBody(text) {
    const el = document.createElement('p');
    el.textContent = text;
    return el.outerHTML.replace(/\n/g, '<br>').replace(/<\/p>$/, '<span class="edited">(edited)</span></p>');
  }
  // What he saved stands in the old text's place, inside the body: the
  // body's nodes up to where its text ends (slk's mark, render.go
  // textEnd; the whole body with none) are taken out and kept, and the
  // new text's put there, so the files, the reactions and the replies
  // under the text stay where they are. swapped is each message that
  // shows a save so: its element -> { s, old, now }.
  const swapped = new Map();
  const textOf = (body) => {
    const end = [...body.childNodes].find((n) => n.nodeType === Node.COMMENT_NODE && n.data === 'text-end') || null;
    const nodes = [];
    for (let n = body.firstChild; n && n !== end; n = n.nextSibling) nodes.push(n);
    return { nodes, end };
  };
  function swapIn(m, s) {
    const body = m.querySelector(':scope > .main > .body');
    const { nodes, end } = textOf(body);
    for (const n of nodes) n.remove();
    const t = document.createElement('template');
    t.innerHTML = s.body;
    const now = [...t.content.childNodes];
    for (const n of now) if (n.nodeType === Node.ELEMENT_NODE) n.classList.add('saved-words');
    body.insertBefore(t.content, end);
    swapped.set(m, { s, old: nodes, now });
  }
  function swapOut(m) {
    const w = swapped.get(m);
    swapped.delete(m);
    // A message slk drew anew is another element: this one is gone.
    if (!m.isConnected) return;
    for (const n of w.now) n.remove();
    m.querySelector(':scope > .main > .body').prepend(...w.old);
  }
  // How long a message whose save is done goes on showing what he saved
  // while slk has not drawn the change: Slack's echo of it may be lost,
  // or draw the same text again.
  const echoWait = 10000;
  // drawnText is el's text as slk drew it: the markup of its body's text
  // in the copy the page keeps of slk's drawing (page.js, drawn), which
  // nothing the page puts on the message is part of. What stands under
  // the text is no part of it: a reaction that comes while a save is on
  // its way is not the save's change.
  const drawnText = (el) => {
    const body = drawn.get(el)?.querySelector(':scope > .main > .body');
    return body && textOf(body).nodes.map((n) => n.outerHTML ?? n.data).join('');
  };
  // The box, made once and moved onto the message it edits, so a swap of
  // any part keeps its text and caret.
  const form = document.createElement('div');
  form.className = 'editor';
  form.innerHTML = '<textarea rows="1" aria-label="Edit message"></textarea><div class="unsaved"></div>'
    + '<div class="editor-btns"><button type="button" class="btn main save">Save <kbd class="sendkey">↵</kbd></button>'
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
    hints: () => [...slk.enterKey.hints('Save', save), { keys: ['Esc'], label: 'Cancel', run: cancel }],
  });

  // On Save or Cancel the line names what Enter does there, as a message
  // box's does on its buttons (box.js). Tab from Cancel, the last, leaves
  // the edit, which stays open; Esc cancels it from both, and a narrow
  // line keeps that Esc (keepsEsc; page.js, keyline).
  slk.mode({
    keepsEsc: true,
    active: () => form.contains(document.activeElement) && document.activeElement !== area,
    hints: () => {
      // An edit Slack takes no more of has Cancel alone, and a line
      // that fits the narrowest column: Esc, as on the button.
      if (editor?.off) return [{ keys: ['Esc'], label: 'Cancel', run: cancel }];
      const last = document.activeElement.matches('.cancel');
      return [{ keys: ['↵'], label: last ? 'Cancel' : 'Save', dismisses: last }, { keys: ['Tab'], label: last ? 'Leave the edit' : 'Next button' }, { keys: ['Esc'], label: 'Cancel', run: cancel }];
    },
  });

  async function begin(msg) {
    // One on its way is enough, unless he stopped waiting for it (Esc,
    // page.js givenUp): then E asks again.
    if (asking && !givenUp.has(asking.id)) return;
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
    note(msg.id, 'failed', res?.text || 'slk did not answer. Press E or the Edit button again.');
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
    editor = { msg: a.msg, source: text };
    area.value = text;
    focusSince = late.of(a.id);
    if (!slk.may(focusSince)) note(a.msg.id, '', `slk opened the edit after you went on. ${takeIt}`);
    redrawAll();
  }

  // slk taking the edit closes the box, which puts his keys back on the
  // message (page.js, W2).
  slk.pageLands.add('edit');

  async function save() {
    const ed = editor;
    if (!ed) return;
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
    // One press saves once: a second on the same open edit, before the
    // first closed it, posts nothing.
    if (ed.saving) return;
    ed.saving = true;
    const id = newID();
    notes.delete(ed.msg.id);
    // The save says the wait itself (the message marked Saving): the
    // page's sign is not on the message beside it (on: null, pending.js).
    const posted = slk.post({ type: 'edit', id, ...slk.target(ed.msg), text }, { field: area, on: null });
    // The page itself refuses some saves before they leave it (a text he
    // had not seen, slk gone): that answer is here already, and the box
    // stays as it is.
    const early = await Promise.race([posted, Promise.resolve()]);
    if (early) {
      ed.saving = false;
      note(ed.msg.id, 'failed', early.text);
      return;
    }
    // The message reads as saved from here (the marks): in slk's drawing
    // of the text when the page has it, else once that comes, or plain
    // after drawWait.
    const s = {
      msg: ed.msg, id, text, source: ed.source, was: drawnText(slk.find(ed.msg)?.el), named: false, done: false, until: 0,
      body: drawing?.id === ed.msg.id && drawing.text === text ? drawing.html : null,
    };
    saving.set(ed.msg.id, s);
    if (s.body === null) {
      Promise.race([slk.readsAs(placeOf(ed.msg), text, true), new Promise((end) => setTimeout(end, drawWait, null))]).then((html) => {
        s.body = html ?? plainBody(text);
        redrawAll();
      });
    }
    if (editor === ed) editor = null;
    redrawAll();
    // slk may name the save before its post answers.
    // One slk will never name again (lost; settleLost, page.js) may have
    // been saved: it says what a save nothing says the end of says. One
    // Slack would refuse again (blocks) puts the box back with Save off.
    slk.track(id, (state, reason, _, lost, blocks) => settle(s, state, lost ? unknownEnd : state === 'refused' || state === 'failed' ? `Not saved. ${reason}` : reason, blocks));
    const res = await posted;
    const waits = () => saving.get(ed.msg.id) === s && !s.named;
    if (!waits()) return;
    // slk queued it (202) and names it in a commit. One whose slk
    // started again ends as unknown through the track above (lost). One
    // no slk names, with no other slk in sight, ends so once
    // slk.unnamedWait has passed. A refusal in slk's words is slk's; any
    // other answer leaves the end unknown.
    if (res?.status === 202) s.bound = setTimeout(() => waits() && settle(s, 'failed', unknownEnd), slk.unnamedWait);
    else if (res?.text && refusals.has(res.status)) settle(s, 'failed', `Not saved. ${res.text}`);
    else settle(s, 'failed', unknownEnd);
  }
  const drawWait = 100;

  // settle follows a save to where slk says it stands. Taken, the message
  // says "Saving" until Slack answers, and shows what he saved until slk
  // draws the change. Refused or failed, the message is as it was and the
  // box is back with the text typed. off: Slack takes no edit of this
  // message any more, and slk refuses the next one in the same words
  // (Outcome.Blocks): his text is back so that it is not lost, to read
  // and copy, as text of the page and no field (.unsaved; edit.css): it
  // has no cursor, there is no Save, and his keys are on Cancel.
  function settle(s, state, reason, off = false) {
    s.named = true;
    clearTimeout(s.bound);
    if (state === 'done') {
      s.done = true;
      s.until = performance.now() + echoWait;
      setTimeout(redrawAll, echoWait);
    } else if (state !== 'pending') {
      if (saving.get(s.msg.id) === s) saving.delete(s.msg.id);
      if (!editor && slk.find(s.msg)) {
        editor = { msg: s.msg, source: s.source, off };
        area.value = s.text;
      }
      focusSince = editor ? late.of(s.id) : null;
      note(s.msg.id, state, editor && document.activeElement !== area && !slk.may(focusSince) ? `${reason} ${takeIt}` : reason);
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
    if (e.target === area && slk.enterKey.sends(e)) {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  });
  area.addEventListener('input', fit);
  area.addEventListener('input', askSoon);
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
      const colShows = !!editor?.msg.col.firstElementChild?.dataset.thread;
      const el = editor && slk.find(editor.msg)?.el;
      if (editor && colShows && !el) editor = null;
      if (!el) {
        away ||= !!editor && hadCursor;
        form.remove();
      }
      // An edit Slack takes no more of shows its text to read, in no
      // field and with no Save (edit.css).
      form.classList.toggle('off', !!editor?.off);
      form.querySelector('.unsaved').textContent = editor?.off ? area.value : '';
      if (el) {
        el.classList.add('editing');
        say(el, 'Editing', 'editing');
        const body = el.querySelector(':scope > .main > .body');
        if (body.nextElementSibling !== form) {
          // Save's key, as it is now: off the page it was not kept
          // (enterkey.js).
          form.querySelector('kbd.sendkey').textContent = slk.enterKey.cap();
          body.after(form);
          fit();
        }
        const took = focusSince && (editor.off ? slk.cursor(form.querySelector('.cancel'), focusSince) : slk.cursor(area, focusSince, { range: [area.value.length, area.value.length] }));
        if (took) slk.ownScroll(form, (f) => f.scrollIntoView({ block: 'nearest' }));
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
      const showing = new Map(); // message -> the save whose text it shows
      const busy = new Set(); // the messages whose save is on its way
      for (const [key, s] of saving) {
        // slk keeps only its last outcomes: a save it named whose outcome
        // it let go of has ended, though the page never heard how.
        if (s.named && !s.done && !outcomes.some((o) => o.id === s.id)) {
          saving.delete(key);
          slk.tracked.delete(s.id);
          continue;
        }
        const m = slk.find(s.msg)?.el;
        // slk drew the message's text anew: the change is there, or
        // another one is. A save that is done waits for that only so long.
        const drawnAnew = m && drawnText(m) !== s.was;
        if (s.done && (drawnAnew || !m || performance.now() >= s.until)) {
          saving.delete(key);
          continue;
        }
        if (!m) continue;
        if (!s.done) busy.add(m);
        if (!drawnAnew && s.body !== null) showing.set(m, s);
      }
      const has = (m, word) => !!want.get(m)?.some(([w]) => w === word);
      for (const m of new Set([...document.querySelectorAll('.msg.editing, .msg.saving, .msg.saved-text'), ...want.keys(), ...busy, ...showing.keys()])) {
        m.classList.toggle('editing', has(m, 'Editing'));
        // Saving stands where the time stands, which the stylesheet hides
        // meanwhile.
        m.classList.toggle('saving', busy.has(m));
        const mark = m.querySelector(':scope > .saving-mark');
        if (busy.has(m) && !mark) m.querySelector(':scope > .time').insertAdjacentHTML('afterend', savingMark);
        else if (!busy.has(m)) mark?.remove();
        // What he saved stands where the message's text was (swapIn).
        const s = showing.get(m);
        m.classList.toggle('saved-text', !!s);
        if (swapped.has(m) && swapped.get(m).s !== s) swapOut(m);
        if (s && !swapped.has(m)) swapIn(m, s);
      }
      for (const m of [...swapped.keys()]) if (!m.isConnected) swapped.delete(m);
      slk.retag('edit-mark', want);
    },
  });
})();

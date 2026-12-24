// An app's form: a panel over the whole page, opened when an app answers
// something the page did (a button pressed on a message or on an app's
// Home, a message shortcut, a slash command) with a modal. slk holds the
// form and draws it in the form part; the page holds what is typed into
// it, across every update of the part and a reload, until Submit sends
// every field as the page shows it.
//
// Only the form's own Submit button submits: a click on it, or Enter or
// Space while it has the keyboard. Enter in a one-line field does
// nothing, as in slk's terminal form; Enter in a box of several lines
// starts a new line. Esc or Cancel closes the form, in Slack too. Tab
// moves through the form and stays in it. No key reaches anything under
// the panel while it is open. A form slk cannot draw offers "Open in
// Slack", as slk's terminal does.
//
// A form that answers the page's press, shortcut or slash command (within
// 10 s of it) and comes once the reader has gone on (a key or a press
// since, or a layer opened since: the token of that ask, slk.late in
// page.js) waits: the key line says so, and Ctrl+O opens it, from a
// field too. The form's close gives the cursor back.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const shade = document.createElement('div');
  shade.className = 'app-shade form-shade';
  shade.hidden = true;
  const panel = document.createElement('div');
  panel.className = 'form-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'form-title');
  const slot = document.createElement('div');
  slot.className = 'form-slot';
  const noteEl = document.createElement('p');
  noteEl.className = 'note form-note';
  noteEl.setAttribute('role', 'status');
  panel.append(slot, noteEl);
  shade.append(panel);
  document.body.append(shade);

  // shown is the form on the page: { team, view, gen, app, title, sending,
  // needsSlack }, or null.
  let shown = null;
  // typed is what is typed or chosen in each field of the shown form, by
  // the field's key, kept in the page's memory only: a reload loses a
  // half-written form, and nothing typed in one stays in the browser.
  let typed = new Map();
  // sent is the action id of the submit, close or open on its way.
  let sent = '';
  // waiting: the shown form came after the reader went on, and is not
  // open until Ctrl+O.
  let waiting = false;
  // openSaid is what the key line said when slk opened the form of its
  // own accord, taken away when the form closes.
  let openSaid = '';
  // A form answers the page's last action that an app may answer with
  // one: a button's press, a shortcut's run, a slash command (the posts
  // slk takes forms for, as the answer to its last, threadpage_forms_fork.go).
  const late = slk.late('form', { asks: (a) => ['press', 'apphome-press', 'shortcut-run'].includes(a.type) || ((a.type === 'send' || a.type === 'reply') && slk.movesPlace(a)) });
  // The form closes on slk's answer to the reader's Submit, Cancel or Open
  // in Slack: his keys go where the close leaves them (page.js, the hold).
  const closing = slk.late('form close', { asks: ['form-submit', 'form-close', 'form-open-in-slack'] });
  const keyOf = (ff) => `${ff.dataset.block}\n${ff.dataset.action}`;

  function say(kind, text) {
    noteEl.dataset.kind = kind;
    noteEl.textContent = text;
  }

  // controlOf is ff's control the keyboard goes to: its text, its select,
  // or its checked radio (else its first).
  function controlOf(ff) {
    return ff.querySelector('input[type="radio"]:checked') || ff.querySelector('.ff-in, input[type="radio"]');
  }

  function valueOf(ff) {
    if (ff.dataset.kind === 'radio_buttons') return ff.querySelector('input[type="radio"]:checked')?.value || '';
    return ff.querySelector('.ff-in').value;
  }

  // put shows value in ff as the page holds it: a choice the form no longer
  // offers is left as slk drew it.
  function put(ff, value) {
    if (ff.dataset.kind === 'radio_buttons') {
      const r = [...ff.querySelectorAll('input[type="radio"]')].find((x) => x.value === value);
      if (r) r.checked = true;
      else if (value === '') for (const x of ff.querySelectorAll('input[type="radio"]')) x.checked = false;
      return;
    }
    const el = ff.querySelector('.ff-in');
    if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === value)) return;
    el.value = value;
  }

  // where is what has the keyboard in the panel, to give it back after
  // the part is drawn again.
  function where() {
    const f = document.activeElement;
    if (!f || !panel.contains(f)) return null;
    const ff = f.closest('.ff');
    if (ff) return { key: keyOf(ff), radio: f.type === 'radio' ? f.value : null, start: f.selectionStart ?? null, end: f.selectionEnd ?? null };
    for (const c of ['form-cancel', 'form-submit', 'form-slack']) if (f.classList.contains(c)) return { button: c };
    return null;
  }

  // at is the control w names, else the form's first.
  function at(w) {
    let el = null;
    if (w?.button) el = slot.querySelector(`.${w.button}`);
    else if (w) {
      const ff = [...slot.querySelectorAll('.ff')].find((x) => keyOf(x) === w.key);
      el = ff && (w.radio !== null ? [...ff.querySelectorAll('input[type="radio"]')].find((x) => x.value === w.radio) : null) || (ff && controlOf(ff));
    }
    return el || first();
  }
  // back puts the cursor on the control w names, with since (slk.cursor).
  function back(w, since = null) {
    const el = at(w);
    const range = w?.start != null && el?.setSelectionRange && el.value.length >= w.end ? [w.start, w.end] : null;
    slk.cursor(el, since, { range });
  }

  // first is where a new form puts the keyboard: its first field, else its
  // main button.
  function first() {
    const ff = slot.querySelector('.ff');
    return (ff && controlOf(ff)) || slot.querySelector('.form-slack') || slot.querySelector('.form-cancel');
  }

  slk.part('form', (html) => {
    const root = html.firstElementChild;
    if (!root) {
      if (shown) close();
      return;
    }
    const d = root.dataset;
    const next = { team: d.team, view: d.view, gen: d.gen, app: d.app, sending: d.sending === '1', needsSlack: d.needsSlack === '1' };
    const same = shown?.view === next.view && shown?.team === next.team;
    // The same form drawn again keeps the cursor where it was in it.
    const w = same ? where() : null;
    const kept = w ? slk.keep() : null;
    if (!same) {
      typed = new Map();
      say('', '');
      sent = '';
      last = null;
    }
    // The time it opened, with seconds, tells it from another form of the
    // same title and app (page.js, finishName).
    next.opened = same ? shown.opened : new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    shown = next;
    slot.replaceChildren(root);
    // Each field writes to its block in this view, in the step as the
    // reader reads it (slk.reading): a step the app changed anywhere is
    // another place (page.js, keyboardAt), and the same step drawn again
    // (a new gen) is the same.
    for (const f of slot.querySelectorAll('.ff input, .ff textarea, .ff select')) {
      const ff = f.closest('.ff');
      slk.writesTo(f, () => `form ${next.team} ${next.view} ${keyOf(ff)} ${slk.reading(root)}`);
    }
    // Submit sends the step, so it names it too (its identity, page.js
    // selectedAt): on Submit, a step the app changed is another place.
    const submit = slot.querySelector('.form-submit');
    if (submit) submit.dataset.step = slk.reading(root);
    next.title = slot.querySelector('.form-title')?.textContent || '';
    for (const ff of slot.querySelectorAll('.ff')) {
      if (typed.has(keyOf(ff))) put(ff, typed.get(keyOf(ff)));
    }
    // An answer is a form that comes within 10 s of its ask, the time slk
    // takes a form as the page's (pageFormWithin).
    const since = late.since();
    if (!same && shade.hidden) {
      const top = slk.top();
      waiting = !!since && performance.now() - since.at < 10000 && (since.acted() || !!(top && top !== layer && top !== since.top));
      if (waiting) slk.toast(`A form from ${next.app || next.title || 'an app'} is ready. Press Ctrl+O to open it.`);
    }
    if (waiting) {
      slk.keyline();
      return;
    }
    const opening = shade.hidden;
    shade.hidden = false;
    if (kept) kept.back(at(w));
    else if (opening || !same) {
      // One slk sent of its own accord, or that came after the reader
      // went on, opens without the cursor (slk.cursor), and says how to
      // take it: any key puts it in the form.
      back(null, since);
      if (!panel.contains(document.activeElement)) {
        openSaid = `A form from ${next.app || next.title || 'an app'} is open. Your next key goes to it; Esc closes it.`;
        slk.toast(openSaid);
      }
    }
    if (opening) slk.ownScroll(slot.querySelector('.form-body'), (b) => { b.scrollTop = 0; });
    slk.keyline();
  });

  function close() {
    // What the key line said of the form is no longer so.
    slk.untoast(openSaid);
    waiting = false;
    shown = null;
    typed = new Map();
    sent = '';
    shade.hidden = true;
    slot.replaceChildren();
    say('', '');
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.may(closing.since());
    slk.keyline();
  }

  for (const type of ['input', 'change']) {
    slot.addEventListener(type, (e) => {
      const ff = e.target.closest('.ff');
      if (!ff || !shown) return;
      typed.set(keyOf(ff), valueOf(ff));
    });
  }

  // post sends one of the form's actions, naming the form as drawn; what
  // slk says of it shows at the foot of the panel.
  async function post(type, fields, done) {
    if (!shown || sent) return;
    const f = shown;
    const id = newID();
    sent = id;
    say('', '');
    const res = await slk.post({ type, id, team: f.team, channel: '', thread: '', message: '', view: f.view, ...fields });
    if (res?.status !== 202) {
      if (sent === id) sent = '';
      say('failed', res?.text || (type === 'form-submit' ? 'slk did not answer, so the form may not have gone. Look for the app\'s answer before you submit again.' : 'slk did not answer. Try again.'));
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'pending') return;
      if (sent === id) sent = '';
      if (state === 'done') {
        done?.();
        return;
      }
      if (shown?.view === f.view) say(state, reason);
    });
  }

  function submit() {
    if (!shown || shown.sending || shown.needsSlack || !slot.querySelector('.form-submit')) return;
    const values = [...slot.querySelectorAll('.ff')].map((ff) => ({ block: ff.dataset.block, action: ff.dataset.action, value: valueOf(ff) }));
    const label = shown.app || shown.title;
    post('form-submit', { gen: Number(shown.gen), values }, () => slk.toast(label ? `Sent to ${label}.` : 'Sent.', 'done'));
  }
  const cancel = () => post('form-close', {});
  const openInSlack = () => post('form-open-in-slack', {});

  slot.addEventListener('click', (e) => {
    if (e.target.closest('.form-submit')) submit();
    else if (e.target.closest('.form-cancel')) cancel();
    else if (e.target.closest('.form-slack')) openInSlack();
  });

  // The panel's keys: Esc closes, Tab stays in the panel, Enter in a
  // one-line field does nothing, and Enter or Space on a button is its
  // click (the browser's).
  const focusable = () => [...panel.querySelectorAll('input, textarea, select, button')]
    .filter((el) => el.type !== 'radio' || el === controlOf(el.closest('.ff')));
  panel.addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    e.stopPropagation();
    const t = e.target;
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    } else if (e.key === 'Tab') {
      const all = focusable();
      const i = all.indexOf(t.type === 'radio' ? controlOf(t.closest('.ff')) : t);
      const to = e.shiftKey ? (i <= 0 ? all.at(-1) : null) : (i === all.length - 1 ? all[0] : null);
      if (to) {
        e.preventDefault();
        slk.cursor(to);
      }
    } else if (e.key === 'Enter' && t.matches('input')) {
      e.preventDefault();
    }
  });
  // A key while the keyboard is outside the panel (a click on the shade)
  // puts it back in the panel, where it was; Esc closes.
  let last = null;
  panel.addEventListener('focusout', () => { last = where() || last; });
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey || panel.contains(document.activeElement)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') cancel();
    else back(last);
    slk.keyline();
  }, true);

  const layer = slk.layer({ name: 'form', label: 'a form', rank: slk.rank.viewer + 1, open: () => !shade.hidden, el: () => panel });
  // The keys' place names the form by its view and the step as the
  // reader reads it, so the app drawing another step is another target,
  // and the same step drawn again is not (page.js, partsNow); the banner
  // names it by its title and its app.
  layer.ident = () => (shown && slot.firstElementChild ? `${shown.team} ${shown.view} ${slk.reading(slot.firstElementChild)}` : '');
  layer.title = () => shown?.title || '';
  layer.from = () => shown?.app || '';
  layer.opened = () => shown?.opened || '';
  layer.view = () => shown?.view || '';
  layer.mode = slk.mode({
    active: () => !shade.hidden,
    hints: () => {
      const close = slot.querySelector('.form-cancel')?.firstChild?.textContent.trim() || 'Cancel';
      // On a button, Enter presses it: the line names it, as a
      // question's does (ask.js). Submit takes no press while it sends.
      const on = document.activeElement;
      const press = on?.matches('.form-do button:not([aria-disabled])') ? [{ keys: ['↵'], label: on.firstChild.textContent.trim(), dismisses: on.matches('.form-cancel') }] : [];
      return [...press, { keys: ['Tab'], label: 'Next field' }, { keys: ['Esc'], label: close, run: cancel }];
    },
  });

  // Ctrl+O opens a form that waits, wherever the cursor is.
  function openWaiting() {
    waiting = false;
    shade.hidden = false;
    back(null);
    slk.ownScroll(slot.querySelector('.form-body'), (b) => { b.scrollTop = 0; });
    slk.keyline();
  }
  addEventListener('keydown', (e) => {
    if (!waiting || !e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.key.toLowerCase() !== 'o') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    openWaiting();
  }, true);
  slk.action({ name: 'form-waiting', label: 'Open the form', hint: 'Form', key: 'Ctrl+O', order: 0, at: 'everywhere', applies: () => waiting, run: openWaiting });

  slk.form = { shown: () => shown };
})();

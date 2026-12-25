// Folded messages (docs/fork.md, "Folded messages"): a message one of
// the reader's rules matches shows as one quiet line where it was sent,
// and opens in place. slk says which rows a rule matches, in attributes
// on each row (internal/gui/foldrules.go); the page reads them and
// evaluates no rule.
//
//   A folded message is one line: a chevron, its sender, the words of
//   its line, its time. Folded messages in a row, of one rule, with no
//   other message and no day between them, are a run: one line with the
//   rule's name, how many they are, what differs in their senders' names
//   and from when to when. A run opens to its messages' lines, and each
//   of those to its message.
//
//   z on a line opens and closes it; the chevron does the same. V, or
//   the button in the column's header, shows every folded message of the
//   conversation whole, and folds them again. Enter and every other key
//   of a message do on a folded message what they do on it whole.
//
//   A run's line is a row the selection stops on (select.js) and no
//   message: no key of a message acts on it. A message folded away
//   inside a run's line is no stop; the selection on one goes to its
//   run's line, and comes back to the message when the line is gone.
//
// What is open is the page's own and slk is told nothing of it. A
// matched message that mentions the reader is never folded: slk marks
// it, and a note under its sender says which rule it matches.
//
//   The rules are slk's (the fold-rules part): the page lists them in
//   Settings (settings.js), edits one in the dialog (folddialog.js), and
//   says a rule as slk's sentence in a message's More menu (more.js).
//   A rule saved, turned off or removed is said in a toast with Undo
//   (u), in the corner where the pinned sidebar's Undo shows: slk takes
//   back the page's last change, and no other.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const cols = [{ col: thread, head }, { col: channel, head: chanHead }];
  const opened = new Set(); // the folded messages he opened, by element id
  const openRuns = new Set(); // the runs he opened, by their line's id
  const shown = new Set(); // the conversations (slk.place) whose folded messages all show
  const counts = new Map(); // column -> how many of its messages a rule folds

  const runID = (first) => `fm-run-${first.id}`;
  // The mark of Folded messages: lines drawn together. It stands in the
  // header's count and before the note on a message kept whole.
  const GLYPH = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 8h11M5.5 3.5 8 6l2.5-2.5M5.5 12.5 8 10l2.5 2.5"/></svg>';
  function make(tag, cls, text) {
    const el = document.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    return el;
  }
  function button(cls) {
    const b = make('button', cls);
    b.type = 'button';
    return b;
  }
  // set changes what differs, so a redraw that changes nothing writes
  // nothing.
  const set = (el, text) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const attr = (el, name, value) => {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  };
  const turnOf = (el, open, what) => {
    const b = el.querySelector(':scope > .fm-turn');
    attr(b, 'aria-expanded', String(open));
    attr(b, 'aria-label', `${open ? 'Collapse' : 'Expand'} ${what}`);
    attr(b, 'title', `${open ? 'Collapse' : 'Expand'}   z`);
  };

  // clock is a row's time as its row shows it: "3:02" and "PM".
  function clock(el) {
    const t = el.querySelector(':scope > time.time');
    const ap = t?.querySelector('.ampm')?.textContent || '';
    const all = t?.textContent || '';
    return { hm: all.slice(0, all.length - ap.length).trim(), ap };
  }
  // span is from when to when a run's messages came: "3:02 to 3:19 PM".
  function span(first, last) {
    const a = clock(first), b = clock(last);
    const say = (c) => (c.ap ? `${c.hm} ${c.ap}` : c.hm);
    if (a.hm === b.hm && a.ap === b.ap) return say(a);
    return a.ap === b.ap ? `${a.hm} to ${say(b)}` : `${say(a)} to ${say(b)}`;
  }
  // keysOf is what differs in the names of a run's senders, each once,
  // in the order they came: the first three, and how many more.
  function keysOf(els) {
    const keys = [...new Set(els.map((el) => el.dataset.foldKey).filter(Boolean))];
    return keys.length > 3 ? `${keys.slice(0, 3).join(', ')} and ${keys.length - 3} more` : keys.join(', ');
  }

  // line puts el's line on it: the chevron, and the sender and the words
  // that show while it is folded.
  function line(el) {
    if (!el.querySelector(':scope > .fm-turn')) {
      const l = make('div', 'fm-line');
      l.append(make('span', 'fm-who'), make('span', 'fm-words'));
      el.prepend(button('fm-turn'), l);
    }
    const l = el.querySelector(':scope > .fm-line');
    set(l.firstChild, el.querySelector(':scope > .main > .who .name')?.textContent || '');
    set(l.lastChild, el.dataset.foldLine);
  }

  // kept puts the note on a matched message that mentions the reader.
  function kept(el) {
    const who = el.querySelector(':scope > .main > .who');
    if (!who) return;
    let note = el.querySelector(':scope > .main > .fm-kept');
    if (!note) {
      note = make('div', 'fm-kept');
      note.innerHTML = GLYPH;
      const rule = button('fm-rule');
      note.append('Not folded: it mentions you. Matches your rule ', rule, '.');
      who.after(note);
    }
    set(note.querySelector('.fm-rule'), el.dataset.foldName);
  }

  // runLine is the line of run, before its first message, drawn or
  // brought up to date.
  function runLine(run, open) {
    const first = run.els[0];
    const id = runID(first);
    let el = first.previousElementSibling;
    if (el?.id !== id) {
      el = make('div', 'msg fm-run');
      el.id = id;
      const more = button('fm-more');
      more.setAttribute('aria-label', 'More for these messages');
      more.setAttribute('aria-haspopup', 'menu');
      more.title = 'More   M';
      more.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12.5" cy="8" r=".9"/></svg>';
      const news = make('span', 'fm-new');
      news.append(make('i', 'fm-dot'), make('span', ''));
      el.append(button('fm-turn'), make('span', 'fm-name'), make('span', 'fm-what'), news, more, make('span', 'time fm-span'));
      first.before(el);
    }
    el.dataset.foldRule = run.rule;
    el.classList.toggle('fm-open', open);
    turnOf(el, open, 'these messages');
    set(el.querySelector('.fm-name'), first.dataset.foldName);
    const keys = keysOf(run.els);
    set(el.querySelector('.fm-what'), `${run.els.length} messages${keys ? ` · ${keys}` : ''}`);
    const news = el.querySelector('.fm-new');
    news.hidden = !run.news;
    set(news.lastChild, `${run.news} new`);
    set(el.querySelector('.fm-span'), span(first, run.els.at(-1)));
    return el;
  }

  // marked is, for each column, the rule slk marked each of its messages
  // with when the column was last drawn, '' for none.
  const marked = new Map();
  // draw brings col's rows up to date with what slk marked and what he
  // opened. It says whether the rules changed since it last drew col: a
  // message that was there then is marked with another rule, or with
  // none. Messages that came in are no such change.
  function draw({ col, head: at }) {
    const root = col.firstElementChild;
    const live = new Set(); // the lines of runs that stand
    const was = marked.get(col);
    const now = new Map();
    let n = 0, changed = false;
    if (root?.matches('.msgs')) {
      const all = shown.has(slk.place(root));
      const firstNew = col === thread ? slk.threadState?.newAt() || '' : '';
      const runs = [];
      let run = null, isNew = false;
      for (const el of root.children) {
        if (el.matches('.fm-run')) continue;
        if (el.id === 'c-new') isNew = true;
        if (el.matches('.newline')) continue; // a New line stands inside a run
        if (!el.matches('article.msg')) {
          run = null; // a day ends a run
          continue;
        }
        if (el.id === firstNew) isNew = true;
        const rule = el.dataset.foldRule || '';
        if (was?.has(el.id) && was.get(el.id) !== rule) changed = true;
        now.set(el.id, rule);
        const folds = el.dataset.foldLine !== undefined && !el.matches('.pending');
        if (el.dataset.foldKept) kept(el);
        if (!folds) {
          el.classList.remove('fm-row', 'fm-folded', 'fm-in', 'fm-inrun');
          run = null;
          continue;
        }
        n++;
        if (run?.rule === el.dataset.foldRule) run.els.push(el);
        else runs.push(run = { rule: el.dataset.foldRule, els: [el], news: 0 });
        if (isNew) run.news++;
      }
      for (const r of runs) {
        const many = !all && r.els.length > 1;
        const open = many && openRuns.has(runID(r.els[0]));
        if (many) live.add(runLine(r, open));
        for (const el of r.els) {
          if (!all) line(el);
          const whole = opened.has(el.id);
          el.classList.toggle('fm-row', !all);
          el.classList.toggle('fm-folded', !all && !whole);
          el.classList.toggle('fm-in', many && !open);
          el.classList.toggle('fm-inrun', open);
          if (!all) turnOf(el, whole, 'this message');
        }
      }
      for (const old of root.querySelectorAll(':scope > .fm-run')) if (!live.has(old)) old.remove();
      chip(at, n, all);
    } else chip(at, 0, false);
    counts.set(col, n);
    marked.set(col, now);
    return changed;
  }

  // chip is the count in a column's header, with the button that shows
  // every folded message and folds them again. A header with nothing
  // folded under it has none.
  //
  // Its right edge stands a fixed gap before those controls and its
  // button is one width for both words, so the button is where the
  // pointer left it once it is pressed: the count, to its left, takes
  // the change in width. While every folded message shows, the count's
  // part is filled.
  const chips = new Map(); // header -> its chip
  function chip(at, n, all) {
    const inner = at.firstElementChild;
    let c = chips.get(at);
    if (!n || !inner) {
      c?.parentElement?.classList.remove('fm-tight');
      c?.remove();
      fitted.delete(at);
      return;
    }
    if (!c) {
      c = make('span', 'fm-chip');
      const part = make('span', 'fm-part');
      part.innerHTML = GLYPH;
      part.append(make('span', 'fm-count'));
      c.append(part, button('fm-all'));
      chips.set(at, c);
    }
    c.says = { n, all };
    c.classList.toggle('fm-shown', all);
    const b = c.querySelector('.fm-all');
    set(b, all ? 'Fold' : 'Show');
    attr(b, 'aria-pressed', String(all));
    attr(b, 'title', `${all ? 'Fold them again' : 'Show every folded message whole'}   V`);
    // It stands before the header's own controls, whichever of them
    // comes first: the thread's (Pin, threadstate.js) and the
    // full-screen button (zoom.js), which every redraw takes out and
    // puts back, and the close button.
    const before = inner.querySelector(':scope > .ts-controls, :scope > .zoom, :scope > .cmd-more, :scope > .x');
    if (c.parentElement !== inner || (before && c.nextElementSibling !== before)) inner.insertBefore(c, before);
    fitSoon(at);
  }
  // fit words the count of at's header for the room the header has: in
  // full ("10 folded messages shown") while the title beside it shows
  // whole. Where the title is cut, the header's reply count goes first,
  // whole, and then the shown count reads short ("10 shown").
  function fit(at) {
    const c = chips.get(at);
    const inner = c?.parentElement;
    if (!inner) return;
    const { n, all } = c.says;
    const count = c.querySelector('.fm-count');
    const cut = (sel) => [...inner.querySelectorAll(sel)].some((e) => e.scrollWidth > e.clientWidth);
    inner.classList.remove('fm-tight');
    set(count, all ? `${n} folded ${n === 1 ? 'message' : 'messages'} shown` : `${n} folded`);
    if (cut(':scope > .where, :scope > .chan, :scope > .count')) {
      inner.classList.add('fm-tight');
      if (all && cut(':scope > .where, :scope > .chan')) set(count, `${n} shown`);
    }
    fitted.set(at, { inner, says: saysNow(c, inner) });
  }
  // The header is fitted once every mark has drawn it: the thread's Pin
  // and the full-screen button go back in after the count, and take
  // room. It is fitted again only when what it holds changed, the count
  // or anything beside it, and when its width did: a fit reads the
  // layout, and a redraw that changes nothing in the header reads none.
  // A count taken out of its header is fitted anew when it comes back.
  const fitted = new Map(); // header -> what it said, and in which element, when it was last fitted
  const saysNow = (c, inner) => `${c.says.n} ${c.says.all} ${inner.children.length} ${inner.textContent}`;
  const due = new Set(); // the headers to look at once the marks are drawn
  function fitSoon(at) {
    if (due.has(at)) return;
    due.add(at);
    queueMicrotask(() => {
      due.delete(at);
      const c = chips.get(at);
      const inner = c?.parentElement;
      const was = fitted.get(at);
      if (inner && (was?.inner !== inner || was.says !== saysNow(c, inner))) fit(at);
    });
  }
  const widths = new ResizeObserver((seen) => {
    for (const e of seen) fit(e.target);
  });
  for (const { head: at } of cols) widths.observe(at);

  // A change to the rules (one turned off in More, its Undo) reaches
  // the page as slk's rows drawn again, many of them another height.
  // The row the cursor is on then stays where it stood in the window, as
  // it does when he opens or closes one himself, and the stream follows
  // its end no longer: left to itself a stream at its end would stay
  // there, and the message he acted on would be out of view. A cursor
  // that was not in view holds nothing.
  const stood = new Map(); // column -> the top, in the window, of its cursor's row before the marks came off
  const mark = {
    clear() {
      for (const { col } of cols) {
        if (stood.has(col)) continue;
        const el = document.getElementById(slk.pickedIn(col));
        if (el?.getClientRects().length) stood.set(col, el.getBoundingClientRect().top);
      }
    },
    apply() {
      for (const c of cols) {
        const changed = draw(c);
        const y = stood.get(c.col);
        stood.delete(c.col);
        if (!changed || y === undefined) continue;
        const s = c.col.closest('.stream');
        const box = s.getBoundingClientRect();
        const el = document.getElementById(slk.pickedIn(c.col));
        if (y < box.top || y >= box.bottom || !el?.getClientRects().length) continue;
        // The page's keeper first: it notes the rows' places as they are
        // now, so its next keep moves nothing (page.js, keepPlace).
        slk.keepPlace(s);
        slk.keepScroll(s, s.scrollTop + el.getBoundingClientRect().top - y);
      }
    },
  };
  slk.marks.push(mark);

  // ---------- Opening and closing ----------

  // held runs turn, which opens or closes at (a message's line, a run's)
  // and leaves at where it stood in the window: what opens, opens
  // downward. The selection of at's column goes, inside this act of
  // his, to the row that stands for its row now: the run's line once its
  // message is folded away into it, the run's first message once the
  // line is gone. With the cursor on at, that row is the one left where
  // at stood. A stream at its end follows it no longer: it stays where
  // he acted.
  function held(at, turn) {
    const y = at.getBoundingClientRect().top;
    const col = at.closest('.stream-in');
    const was = slk.pickedIn(col);
    turn();
    cols.forEach(draw);
    const now = slk.pickedIn(col);
    if (now !== was) select(document.getElementById(now));
    slk.redrawMarks();
    const s = col.closest('.stream');
    // The page's keeper first: it notes the rows' places as they are
    // now, so its next keep moves nothing (page.js, keepPlace).
    slk.keepPlace(s);
    const to = was === at.id ? document.getElementById(now) : at;
    if (to?.getClientRects().length) slk.keepScroll(s, s.scrollTop + to.getBoundingClientRect().top - y);
    slk.keyline(); // the keys of a message that is in view now
  }
  const flip = (of, id) => {
    if (!of.delete(id)) of.add(id);
  };
  // turn opens or closes row: a run's line, or a folded message.
  function turn(row) {
    held(row, () => flip(row.matches('.fm-run') ? openRuns : opened, row.id));
  }
  // showAll shows every folded message of col's conversation whole, or
  // folds them again.
  function showAll(col) {
    const root = col.firstElementChild;
    if (!root?.matches('.msgs')) return;
    const at = document.getElementById(slk.pickedIn(col)) || root;
    held(at, () => flip(shown, slk.place(root)));
  }

  // runAt is the run's line the keyboard is on, if it is one.
  function runAt() {
    const el = document.getElementById(slk.pickedIn(slk.col));
    return el?.matches('.fm-run') && slk.ask.onScreen(el) ? el : null;
  }
  // turns is the row z turns for msg, the message the keys act on, or
  // with none the run's line the keyboard is on.
  const turns = (msg) => (msg ? (msg.el.matches('.fm-row') ? msg.el : null) : runAt());
  const isOpen = (row) => (row.matches('.fm-run') ? openRuns : opened).has(row.id);

  // ---------- The rules, and changing one ----------

  // rules is the rules of the workspace slk shows, the oldest first, as
  // slk last sent them: { id, name, on, conversation, rule, says }.
  let rules = { team: '', list: [] };
  const heard = []; // what draws the rules: called when they change
  slk.part('fold-rules', (html) => {
    const root = html.firstElementChild;
    rules = {
      team: root?.dataset.team || '',
      list: [...(root?.children || [])].map((r) => ({ id: r.dataset.id, name: r.dataset.name, on: r.dataset.on === '1', conversation: r.dataset.conversation, rule: JSON.parse(r.dataset.rule), says: r.textContent })),
    };
    for (const fn of heard) fn();
  });
  const ruleOf = (id) => rules.list.find((r) => r.id === id) || null;
  // team is the workspace a change to a listed rule is for: the one
  // the list was drawn for, which slk refuses once it shows another.
  // The dialog's save names its own (folddialog.js).
  const team = () => rules.team;

  // The toast of a change: slk's words, Undo with its key, and a close
  // button, in the stack every toast shows in (toasts.js), for 5 s and
  // while the pointer is on the stack. The slk look draws no toasts:
  // there the words show in the key line, without Undo.
  const toastShows = 5000;
  const toastEl = make('div', 'fm-toast');
  toastEl.id = 'fm-toast';
  toastEl.hidden = true;
  const toastSays = make('b', '');
  const undoBtn = button('fm-undo');
  undoBtn.tabIndex = -1;
  undoBtn.title = 'Undo (u)';
  undoBtn.append('Undo', slk.keyCap('u'));
  const closeBtn = button('fm-close');
  closeBtn.tabIndex = -1;
  closeBtn.title = 'Dismiss';
  closeBtn.setAttribute('aria-label', 'Dismiss');
  closeBtn.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>';
  const toastWords = make('div', 't');
  toastWords.append(toastSays);
  toastEl.append(toastWords, undoBtn, closeBtn);
  const stack = document.getElementById('toasts');
  stack.append(toastEl);
  let undoable = 0; // the number of the change the toast's Undo takes back
  let toastTimer = 0;
  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
    undoable = 0;
  }
  function wait() {
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (stack.matches(':hover') ? wait() : hideToast()), toastShows);
  }
  // said says what a change did, with the Undo of the change numbered
  // undo (0: nothing to take back).
  function said(text, undo) {
    if (!text) return;
    if (document.documentElement.dataset.look !== 't3') return slk.toast(text, 'done');
    set(toastSays, text);
    undoBtn.hidden = !undo;
    undoable = undo || 0;
    // Under the toasts that show already: none of them moves for it.
    if (toastEl.hidden) stack.append(toastEl);
    toastEl.hidden = false;
    wait();
  }
  // write sends slk a change to the rules and has say tell how it went:
  // say(text, undo) once it is done, say('', 0, why, field) when slk
  // refused it or did not answer.
  async function write(fields, say = said) {
    const id = newID();
    const fail = (why, field) => (say === said ? slk.toast(why, 'failed') : say('', 0, why, field));
    const res = await slk.post({ id, team: team(), channel: '', thread: '', message: '', ...fields });
    if (res?.status !== 202) return fail(res?.text || 'slk did not answer. The rules are as they were.');
    slk.track(id, (state, reason, _copied, lost, _blocks, made) => {
      if (state === 'pending') return;
      const m = made ? JSON.parse(made) : {};
      if (state === 'done') say(m.said || '', m.undo || 0);
      else fail(lost ? 'slk did not say whether it kept the change. Look at the rules in Settings.' : reason || 'slk did not change the rule.', m.field);
    });
  }
  // undo takes back the change numbered n, the page's last.
  function undo(n) {
    hideToast();
    write({ type: 'undo-fold-rule', change: n }, (_text, _undo, why) => why && slk.toast(why, 'refused'));
  }
  stack.addEventListener('click', (e) => {
    if (e.target.closest('.fm-close')) hideToast();
    else if (e.target.closest('.fm-undo') && undoable) undo(undoable);
  });
  // u while the toast's Undo shows takes the change back, wherever the
  // keyboard is but a field or a layer, as the pinned sidebar's u does
  // (pinned.js): only an Undo that has been still for the still time.
  // With both toasts up, u is the later one's, which stands lower.
  const pinnedUndoIsLater = () => {
    const theirs = document.querySelector('#pn-toast .pn-undo');
    return !!theirs?.getClientRects().length && !!(toastEl.compareDocumentPosition(theirs) & Node.DOCUMENT_POSITION_FOLLOWING);
  };
  const undoShown = () => (undoable && !toastEl.hidden && undoBtn.getClientRects().length && !toastEl.matches('.under-layer') && !pinnedUndoIsLater() ? undoBtn : null);
  function undoKey(t) {
    if (!slk.keyStill(undoBtn, t)) return void slk.toast('The notice just changed. Read it, then press u again.', 'refused');
    undo(undoable);
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'u' || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented || inField() || slk.top()) return;
    if (!undoShown()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    undoKey(e.timeStamp);
  }, true);
  slk.more((place) => (place === 'everywhere' && undoShown() ? [{ keys: ['u'], label: 'Undo the change to the rule', run: () => undoKey(window.event?.timeStamp ?? performance.now()) }] : []));

  // ---------- What More says of a rule ----------

  // lower is a rule's sentence after a colon: its first letter small.
  const lower = (says) => (says ? says[0].toLowerCase() + says.slice(1) : '');
  // caption is the line over a menu's rows: lead, the rule's name in
  // bold, and what follows.
  function caption(lead, name, rest) {
    const p = make('div', 'more-says');
    p.append(lead, make('b', '', name), rest);
    return p;
  }
  const ruleRows = (id) => [
    { label: 'Edit rule…', run: () => slk.folddialog.edit(id) },
    { label: ruleOf(id)?.on === false ? 'Turn this rule on' : 'Turn this rule off', run: () => write({ type: 'set-fold-rule-on', rule_id: id, on: ruleOf(id)?.on === false }) },
  ];
  const inPlace = (col) => (col === channel ? 'in this channel' : 'in this thread');
  const allRow = (col, all) => ({ label: all ? `Fold all shown messages ${inPlace(col)}` : `Show all folded messages ${inPlace(col)}`, key: 'V', run: () => showAll(col) });
  const tells = (id) => (ruleOf(id) ? `: ${lower(ruleOf(id).says)}` : '.');
  // more is what a message's More menu says and lists for the rule that
  // matches it, { says, rows }, ahead of the message's own rows; for a
  // message no rule matches, the row that makes a rule from it, among
  // its own ({ own }).
  function more(msg) {
    const el = msg.el;
    const id = el.dataset.foldRule;
    if (!id) return { own: msg.pending ? [] : [{ label: 'Fold messages like this…', run: () => slk.folddialog.like(msg) }] };
    const name = el.dataset.foldName;
    if (el.dataset.foldKept) return { says: caption('Matches your rule ', name, '. Not folded: it mentions you.'), rows: ruleRows(id) };
    if (shown.has(msg.place)) return { says: caption('Matches your rule ', name, tells(id)), rows: [allRow(msg.col, true), ...ruleRows(id)] };
    return {
      says: caption('Folded by your rule ', name, tells(id)),
      rows: [{ label: opened.has(el.id) ? 'Collapse' : 'Expand', key: 'z', run: () => turn(el) }, allRow(msg.col, false), ...ruleRows(id)],
    };
  }
  // runMore is the same for a run's line, which is several messages:
  // the rule's rows alone.
  function runMore(line) {
    const id = line.dataset.foldRule;
    return [
      { says: caption('Folded by your rule ', line.querySelector('.fm-name').textContent, tells(id)) },
      { label: openRuns.has(line.id) ? 'Collapse' : 'Expand', key: 'z', run: () => turn(line) }, allRow(line.closest('.stream-in'), false), ...ruleRows(id),
    ];
  }
  // In the list of actions: the row that makes a rule from the selected
  // message, which has no key, and the way to the rules in Settings.
  slk.more((place) => {
    if (place === 'everywhere') return [{ label: 'Edit rules for Folded messages', run: () => slk.settings.open('fold:') }];
    const msg = place.nodeType ? slk.target.message() : null;
    return msg ? more(msg).own || [] : [];
  });

  slk.foldrules = {
    // rules is the rules as slk last sent them; heard has fn called when
    // they change; write changes one, said says what a change did in
    // the toast with Undo, and undo takes the last change back
    // (Settings, the dialog).
    rules: () => rules,
    heard: (fn) => heard.push(fn),
    write,
    said,
    undo,
    more,
    runMore,
    runAt,
    // turns says whether z opens or closes msg as a folded message: then
    // it does not turn the cards in it (plans.js).
    turns: (msg) => !!turns(msg),
    // stands is the id of the row that stands for id now: its run's line
    // while the message is folded away into one, and the run's first
    // message once a selected run's line is gone (select.js).
    stands(id) {
      const el = document.getElementById(id);
      if (el?.matches('.fm-in')) {
        let p = el.previousElementSibling;
        while (p && !p.matches('.fm-run')) p = p.previousElementSibling;
        return p?.id || id;
      }
      return !el && id.startsWith('fm-run-') && document.getElementById(id.slice(7)) ? id.slice(7) : id;
    },
    // reveal shows el before it is selected by anything but a step (a
    // link to it, a search's result): folded away inside a run's line,
    // its run opens and so does it (select.js).
    reveal(el) {
      if (el.matches('.fm-in')) slk.foldrules.whole(el);
    },
    // whole shows the message el whole where a search stopped on it
    // (searchhere.js): a folded message opens, and so does the run's
    // line it is folded away in.
    whole(el) {
      if (!el.matches('.fm-row')) return;
      if (el.matches('.fm-in')) openRuns.add(slk.foldrules.stands(el.id));
      opened.add(el.id);
      cols.forEach(draw);
    },
    // over is the run's line that stands over msg, its first message:
    // the thread's New line goes above it (threadstate.js).
    over: (msg) => (msg.previousElementSibling?.id === runID(msg) ? msg.previousElementSibling : null),
  };

  for (const { col, head: at } of cols) {
    col.addEventListener('click', (e) => {
      const b = e.target.closest('.fm-turn');
      if (!b) return;
      const row = b.parentElement;
      if (select(row)) turn(row);
    });
    at.addEventListener('click', (e) => {
      if (e.target.closest('.fm-all')) showAll(col);
    });
    col.addEventListener('click', (e) => {
      const b = e.target.closest('.fm-rule');
      if (b) slk.folddialog.edit(b.closest('article.msg').dataset.foldRule);
    });
  }

  slk.action({
    name: 'fold-message',
    // All keys has one line for z: this is the label of the z that turns
    // a message's folded parts (plans.js).
    label: 'Expand or collapse folded parts',
    get hint() {
      const row = turns(slk.target.message?.() || null);
      return row && isOpen(row) ? 'Collapse' : 'Expand';
    },
    inActions() {
      return `${this.hint} this folded message`;
    },
    key: 'z',
    order: 76,
    // On a row it turns, z is the row's main key: next after Move in the
    // key line, and never dropped from it.
    line: 3,
    stays: true,
    group: 'On the selected message',
    applies: (msg) => !!turns(msg),
    run: (msg) => turn(turns(msg)),
  });
  const allShown = () => shown.has(slk.place(slk.col.firstElementChild));
  // onMatched says whether the keys are on a message a rule folds,
  // folded, opened or shown whole with the rest, or on a run's line.
  function onMatched() {
    const msg = slk.target.message?.() || null;
    return msg ? msg.el.dataset.foldLine !== undefined && !msg.pending : !!runAt();
  }
  slk.action({
    name: 'show-folded',
    get label() {
      return allShown() ? 'Fold the shown messages again' : 'Show all folded messages';
    },
    get hint() {
      return allShown() ? 'Fold shown' : 'Show folded';
    },
    key: 'V',
    order: 77,
    // On a message a rule folds and on a run's line it comes before New
    // thread in the key line and is never dropped from it; elsewhere it
    // has its order's place.
    get line() {
      return onMatched() ? 54 : undefined;
    },
    get stays() {
      return onMatched();
    },
    group: 'Thread',
    applies: () => counts.get(slk.col) > 0,
    run: () => showAll(slk.col),
  });
})();

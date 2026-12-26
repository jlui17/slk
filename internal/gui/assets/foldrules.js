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
//   the word beside the count in the column's header, shows every folded
//   message of the conversation whole, and folds them again once none is
//   folded. The count itself opens the list of the rules that fold
//   messages there (foldlist.js), where one rule's messages show while
//   the others stay folded. Enter and every other key of a message do on
//   a folded message what they do on it whole.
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
//   The rules are slk's (the fold-rules part): the page lists the ones
//   that fold messages in a conversation from its count (foldlist.js)
//   and all of them in All rules (foldall.js), edits one in the dialog
//   (folddialog.js), and says a rule as slk's sentence in a message's
//   More menu (more.js). A rule saved, turned off or removed is said in
//   a toast with Undo (u), in the corner where the pinned sidebar's Undo
//   shows: slk takes back the page's last change, and after it offers
//   the one before.
//
//   A message a rule that is off would fold is drawn as with no rule:
//   slk names that rule on its row (data-fold-would), and the page
//   counts them for the list, where the rule can be turned on again.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const cols = [{ col: thread, head }, { col: channel, head: chanHead }];
  const opened = new Set(); // the folded messages he opened, by element id
  const openRuns = new Set(); // the runs he opened, by their line's id
  const shown = new Map(); // conversation (slk.place) -> the rules whose folded messages show whole there
  const counts = new Map(); // column -> how many of its messages a rule folds
  // tallies is, for each column, what each rule does in it, in the order
  // its first message stands: { n (the messages it folds), would (the
  // messages it would fold, were it on) }.
  const tallies = new Map();
  const none = new Set();
  const shownIn = (place) => shown.get(place) || none;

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
    const tally = new Map();
    const count = (id, what) => {
      if (!tally.has(id)) tally.set(id, { n: 0, would: 0 });
      tally.get(id)[what]++;
    };
    let n = 0, changed = false;
    if (root?.matches('.msgs')) {
      const mine = shownIn(slk.place(root));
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
        if (el.dataset.foldWould) count(el.dataset.foldWould, 'would');
        if (!folds) {
          // remove writes the attribute even when it takes nothing off, and
          // most messages have no mark, each time the column is drawn.
          if (el.matches('.fm-row')) el.classList.remove('fm-row', 'fm-folded', 'fm-in', 'fm-inrun');
          run = null;
          continue;
        }
        n++;
        count(rule, 'n');
        if (run?.rule === el.dataset.foldRule) run.els.push(el);
        else runs.push(run = { rule: el.dataset.foldRule, els: [el], news: 0 });
        if (isNew) run.news++;
      }
      for (const r of runs) {
        const all = mine.has(r.rule);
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
      let whole = 0, would = 0;
      for (const [id, t] of tally) {
        if (mine.has(id)) whole += t.n;
        would += t.would;
      }
      chip(at, col, n, whole, would);
    } else chip(at, col, 0, 0, 0);
    counts.set(col, n);
    tallies.set(col, tally);
    marked.set(col, now);
    return changed;
  }
  // drawAll draws every column, and brings the open list of the rules
  // here up to date with what it counted (foldlist.js).
  function drawAll() {
    cols.forEach(draw);
    slk.foldlist.sync();
  }

  // chip is the count in a column's header, in two parts: the count,
  // which opens the list of the rules that fold messages there
  // (foldlist.js), and the word that shows every folded message and,
  // once none is folded, folds them again. n is how many messages rules
  // fold in col, whole how many of them a rule's row in the list shows
  // whole, would how many a rule that is off would fold. A header with
  // nothing folded under it has no count; one where only rules that are
  // off would fold something keeps it, as "0 folded" with no word, so
  // the way back to a rule he turned off is in view.
  //
  // Its right edge stands a fixed gap before those controls and its
  // word is one width for both words, so the word is where the pointer
  // left it once it is pressed: the count, to its left, takes the change
  // in width. While every folded message shows, the count's part is
  // filled.
  const DOWN = '<svg class="i fm-down" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 6 3.5 3.5L11.5 6"/></svg>';
  const chips = new Map(); // header -> its chip
  // CONTROLS is a header's own controls, which the count stands before.
  const CONTROLS = ':scope > .ts-controls, :scope > .zoom, :scope > .cmd-more, :scope > .x';
  function chip(at, col, n, whole, would) {
    const inner = at.firstElementChild;
    let c = chips.get(at);
    if ((!n && !would) || !inner) {
      c?.parentElement?.classList.remove('fm-tight');
      c?.remove();
      fitted.delete(at);
      return;
    }
    if (!c) {
      c = make('span', 'fm-chip');
      const part = button('fm-part');
      part.setAttribute('aria-haspopup', 'menu');
      part.innerHTML = GLYPH;
      part.append(make('span', 'fm-count'));
      part.insertAdjacentHTML('beforeend', DOWN);
      c.append(part, button('fm-all'));
      chips.set(at, c);
    }
    const all = n > 0 && whole === n;
    c.says = { n, whole, all };
    c.classList.toggle('fm-shown', all);
    const part = c.querySelector('.fm-part');
    attr(part, 'title', listTitle(col));
    attr(part, 'aria-expanded', String(slk.foldlist.openOn(col)));
    const b = c.querySelector('.fm-all');
    if (b.hidden !== !n) b.hidden = !n;
    set(b, all ? 'Fold' : 'Show');
    attr(b, 'aria-pressed', String(all));
    attr(b, 'title', `${all ? 'Fold them again' : 'Show every folded message whole'}   V`);
    // It stands before the header's own controls, whichever of them
    // comes first: the thread's (Pin, threadstate.js) and the
    // full-screen button (zoom.js), which every redraw takes out and
    // puts back, and the close button.
    const before = inner.querySelector(CONTROLS);
    if (c.parentElement !== inner || (before && c.nextElementSibling !== before)) inner.insertBefore(c, before);
    fitSoon(at);
  }
  // countAt is where col's count stands in its header, for the list of
  // its rules to hang from: the count itself, or with nothing folded the
  // place it would have, a fixed gap before the header's own controls
  // and as high as a count is.
  const HIGH = 28;
  function countAt(col) {
    const at = col === channel ? chanHead : head;
    const c = chips.get(at);
    if (c?.getClientRects().length) return c;
    const inner = at.firstElementChild || at;
    const box = inner.getBoundingClientRect();
    const before = inner.querySelector(CONTROLS);
    const right = before?.getClientRects().length ? before.getBoundingClientRect().left - (parseFloat(getComputedStyle(inner).columnGap) || 0) : box.right;
    const top = (box.top + box.bottom - HIGH) / 2;
    return { getBoundingClientRect: () => new DOMRect(right, top, 0, HIGH) };
  }
  // listTitle is what the list of col's rules is called: the count's
  // title, the list's heading and its row in More say the same.
  const listTitle = (col) => (col === channel ? 'Folded in this channel' : 'Folded in this thread');
  // fit words the count of at's header for the room the header has: in
  // full ("10 folded messages shown") while the title beside it shows
  // whole. Where the title is cut, the header's reply count goes first,
  // whole, and then the shown count reads short ("10 shown"). With one
  // rule's messages shown and the rest folded it says both ("12 folded ·
  // 18 shown").
  function fit(at) {
    const c = chips.get(at);
    const inner = c?.parentElement;
    if (!inner) return;
    const { n, whole, all } = c.says;
    const count = c.querySelector('.fm-count');
    const cut = (sel) => [...inner.querySelectorAll(sel)].some((e) => e.scrollWidth > e.clientWidth);
    inner.classList.remove('fm-tight');
    set(count, all ? `${n} folded ${n === 1 ? 'message' : 'messages'} shown` : whole ? `${n - whole} folded · ${whole} shown` : `${n} folded`);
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
  const saysNow = (c, inner) => `${c.says.n} ${c.says.whole} ${inner.children.length} ${inner.textContent}`;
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
      slk.foldlist.sync();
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
    drawAll();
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
  // folding is the rules that fold messages in col.
  const folding = (col) => [...(tallies.get(col) || [])].filter(([, t]) => t.n).map(([id]) => id);
  // allShown says whether every folded message of col shows whole: every
  // rule that folds one there is shown.
  function allShown(col) {
    const mine = shownIn(slk.place(col.firstElementChild));
    const ids = folding(col);
    return ids.length > 0 && ids.every((id) => mine.has(id));
  }
  // showing changes which rules' messages show whole in col's
  // conversation: change gets the rules that are shown there and changes
  // them.
  function showing(col, change) {
    const root = col.firstElementChild;
    if (!root?.matches('.msgs')) return;
    const at = document.getElementById(slk.pickedIn(col)) || root;
    const place = slk.place(root);
    held(at, () => {
      if (!shown.has(place)) shown.set(place, new Set());
      change(shown.get(place));
    });
  }
  // showAll shows every folded message of col's conversation whole: one
  // press shows the rest when a rule's messages show already. With none
  // folded it folds them again.
  function showAll(col) {
    const all = allShown(col);
    showing(col, (mine) => (all ? mine.clear() : folding(col).forEach((id) => mine.add(id))));
  }
  // showRule shows the messages of the rule id whole in col's
  // conversation while the others stay folded, or folds them again.
  const showRule = (col, id) => showing(col, (mine) => flip(mine, id));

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

  // rules is the rules of the workspace slk shows, in the reader's
  // order (the order they were made in, until he moves one), as slk
  // last sent them: { id, name, on, conversation, thread (the title
  // slk has for the thread of a rule for one thread), reach (how far it
  // reaches, said after "in" and "for": "#dock-scheduler", "every
  // channel", "this thread"), short (what it matches in a few words),
  // rule, says }.
  let rules = { team: '', list: [] };
  const heard = []; // what draws the rules: called when they change
  slk.part('fold-rules', (html) => {
    const root = html.firstElementChild;
    rules = {
      team: root?.dataset.team || '',
      list: [...(root?.children || [])].map((r) => ({
        id: r.dataset.id, name: r.dataset.name, on: r.dataset.on === '1', conversation: r.dataset.conversation, thread: r.dataset.threadTitle,
        reach: r.dataset.reach, short: r.dataset.short, rule: JSON.parse(r.dataset.rule), says: r.textContent,
      })),
    };
    // A rule turned off, or removed, shows nothing: turned on again it
    // folds.
    for (const mine of shown.values()) for (const id of mine) if (!ruleOf(id)?.on) mine.delete(id);
    for (const fn of heard) fn();
    slk.foldlist.sync();
    slk.foldall.sync();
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
  // undo. An answer that changed nothing (a rule turned off that was off
  // already) brings no Undo: the one that shows stays, for the change it
  // names. The button carries the change's number, so the Undo of
  // another change is another control (page.js, slk.identity), still for
  // the still time before a press or u takes it.
  function said(text, undo) {
    if (!text) return;
    if (document.documentElement.dataset.look !== 't3') return slk.toast(text, 'done');
    set(toastSays, text);
    if (undo) undoable = undo;
    undoBtn.hidden = !undoable;
    attr(undoBtn, 'data-change', String(undoable));
    // Under the toasts that show already: none of them moves for it.
    if (toastEl.hidden) stack.append(toastEl);
    toastEl.hidden = false;
    wait();
  }
  // write sends slk a change to the rules and has say tell how it went:
  // say(text, undo, '', '', rule) once it is done (rule: the id of the
  // rule a save kept), say('', 0, why, field) when slk refused it or did
  // not answer.
  async function write(fields, say = said) {
    const id = newID();
    const fail = (why, field) => (say === said ? slk.toast(why, 'failed') : say('', 0, why, field));
    const res = await slk.post({ id, team: team(), channel: '', thread: '', message: '', ...fields });
    if (res?.status !== 202) return fail(res?.text || 'slk did not answer. The rules are as they were.');
    slk.track(id, (state, reason, _copied, lost, _blocks, made) => {
      if (state === 'pending') return;
      const m = made ? JSON.parse(made) : {};
      if (state === 'done') say(m.said || '', m.undo || 0, '', '', m.rule || '');
      else fail(lost ? 'slk did not say whether it kept the change. Look at all rules.' : reason || 'slk did not change the rule.', m.field);
    });
  }
  // undo takes back the change numbered n, the page's last. slk then
  // says the change before it again, with its Undo: after two rules
  // removed, two Undos bring both back.
  function undo(n) {
    hideToast();
    write({ type: 'undo-fold-rule', change: n }, (text, before, why) => (why ? slk.toast(why, 'refused') : said(text, before)));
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

  // cut shows text in el, one line that clips what does not fit: whole
  // where it fits, else its longest start that fits with the ellipsis
  // right after its last letter, never after a space. A rule's name is
  // cut this way wherever it is cut (the lists, the line that says what
  // a change did). room is what the fit depends on beside the text (a
  // width): with the same text and room nothing is measured again.
  function cut(el, text, room = '') {
    const of = `${room}\n${text}`;
    if (el.dataset.cutOf === of) return;
    el.dataset.cutOf = of;
    el.textContent = text;
    if (el.scrollWidth <= el.clientWidth) return;
    const start = (n) => `${text.slice(0, n).trimEnd()}…`;
    let fits = 0;
    for (let over = text.length - 1; fits < over;) {
      const mid = Math.ceil((fits + over) / 2);
      el.textContent = start(mid);
      if (el.scrollWidth <= el.clientWidth) fits = mid;
      else over = mid - 1;
    }
    el.textContent = start(fits);
  }

  // sayer is what a list of rules (foldlist.js, foldall.js) says of its
  // changes, in el, a line of its own head: a toast never stands where a
  // layer does (toasts.js), so a list says its changes itself, with Undo
  // (u), until the next change. The line takes room nothing else has, so
  // the row he pressed is where it was for his next press. Closing the
  // list hands that Undo to the page's toast.
  //
  // Undo takes back the last change slk made. An answer that changed
  // nothing (slk refused it, or the rule stood that way already) is said
  // in the line, and the Undo of the change before it stays. A rule slk
  // no longer keeps is said by its name ("Wind holds is already gone."),
  // where slk's own sentence names its id. A rule
  // whose change slk has not answered takes no other: a second press on
  // it does nothing, where it would be refused or do nothing at slk and
  // its answer would stand over the first's.
  //
  //   open()         the list opened: it says nothing yet
  //   write(fields)  changes a rule and says here how it went
  //   say(did)       says what the dialog did, { text, undo }
  //   back(rowOf)    the list drew slk's rules anew: lights the rows of
  //                  the rules an Undo just changed back, for a second
  //   undo(t)        takes the change it names back, at the time t of
  //                  the key that asks: the Undo must have been still
  //                  for the still time, as a press on it must
  //   offers()       whether it names a change u takes back
  //   fit()          cuts the rule's name to the room the line has now
  //   close()        the list closed
  //   away()         the list closed for the rule's dialog, which comes
  //                  back to it: what it said, to say again then
  const backShows = 1000; // how long a row an Undo changed back is lit, in ms
  function sayer(el) {
    el.setAttribute('role', 'status');
    el.hidden = true;
    // did is what the line says, null for nothing: what the last answer
    // did ({ text }) or why slk did not do it ({ why }), with the Undo
    // that stands (undo: the change's number; of: that change's words,
    // where the line says a later answer's).
    let did = null;
    let live = false;
    const busy = new Set(); // the rules whose change slk has not answered
    // undid is the rules as they stood when an Undo was asked for that
    // slk's rules do not show yet: each rule's id with what it said
    // then, and their order.
    let undid = null;
    const stands = (r) => `${r.on} ${r.name} ${r.says}`;
    const order = () => rules.list.map((r) => r.id).join();
    // names is every rule's name this line has seen: slk's words start
    // with the name of the rule they are about, also once it is removed.
    const names = new Set();
    const learn = () => rules.list.forEach((r) => names.add(r.name));
    const nameIn = (text) => [...names].filter((n) => text.startsWith(`${n} `)).sort((x, y) => y.length - x.length)[0] || '';
    // fit cuts the rule's name where the line is too narrow for its
    // words: the name gives way first, to an ellipsis right after its
    // last letter, and what was done, where, and Undo stay whole.
    // The name keeps a few letters (48 px, or all of a shorter one).
    const fit = () => {
      const name = el.querySelector('.fm-said-name');
      if (!name || !el.getClientRects().length) return;
      if (!name.style.minWidth) name.style.minWidth = `${Math.min(name.scrollWidth, 48)}px`;
      cut(name, name.dataset.whole, String(el.parentElement.clientWidth));
    };
    const draw = () => {
      const key = JSON.stringify(did);
      if (el.dataset.of !== key) {
        el.dataset.of = key;
        el.classList.toggle('fm-said-why', !!did?.why);
        // One line, and the pointer on it reads it whole.
        const text = did?.why || did?.text || '';
        learn();
        const name = nameIn(text);
        const words = make('span', 'fm-said-words');
        if (name) {
          const n = make('span', 'fm-said-name', name);
          n.dataset.whole = name;
          words.append(n, make('span', 'fm-said-rest', text.slice(name.length)));
        } else words.textContent = text;
        words.title = text;
        const undoB = button('fm-said-undo');
        undoB.tabIndex = -1;
        undoB.append('Undo', slk.keyCap('u'));
        if (did?.undo) undoB.dataset.change = did.undo;
        if (did?.of) undoB.title = `Undo: ${did.of}`;
        el.replaceChildren(...(did?.why ? [make('span', 'st-bang', '!')] : []), words, ...(did?.undo ? [undoB] : []));
      }
      el.hidden = !did;
      fit();
      slk.keyline();
    };
    addEventListener('resize', () => requestAnimationFrame(() => fit()));
    const heard = (text, n, why) => {
      if (!live) return void (why ? slk.toast(why, 'failed') : said(text, n));
      // An answer with no Undo of its own leaves the one that stands.
      const kept = !n && did?.undo ? { undo: did.undo, of: did.of || did.text } : {};
      did = why ? { why, ...kept } : text ? { text, undo: n, ...kept } : null;
      draw();
    };
    const me = {
      open() {
        live = true;
        did = null;
        draw();
      },
      write(fields) {
        const id = fields.rule_id;
        if (busy.has(id)) return;
        busy.add(id);
        undid = null;
        learn();
        // slk refuses a change to a rule it no longer keeps for the
        // field "id", and can name only the id, which no row shows:
        // the line says the rule by the name its row still has.
        const name = rules.list.find((r) => r.id === id)?.name;
        return write(fields, (text, n, why, field) => {
          busy.delete(id);
          heard(text, n, field === 'id' && name ? `${name} is already gone.` : why);
        });
      },
      say(d) {
        did = d?.text ? { text: d.text, undo: d.undo } : null;
        draw();
      },
      offers: () => !!did?.undo,
      fit,
      undo(t) {
        const n = did?.undo;
        if (!n) return;
        const b = el.querySelector('.fm-said-undo');
        if (t !== undefined && b && !slk.keyStill(b, t)) return void slk.toast('That line just changed. Read it, then press u again.', 'refused');
        did = null;
        draw();
        undid = { stood: new Map(rules.list.map((r) => [r.id, stands(r)])), order: order() };
        write({ type: 'undo-fold-rule', change: n }, (text, before, why) => {
          if (why) undid = null;
          heard(text, before, why);
        });
      },
      back(rowOf) {
        if (!undid) return;
        const changed = rules.list.filter((r) => undid.stood.get(r.id) !== stands(r));
        // The Undo of a move changes the order alone, and rings no row.
        if (!changed.length && order() === undid.order) return;
        undid = null;
        for (const r of changed) {
          const row = rowOf(r.id);
          if (!row?.isConnected) continue;
          row.classList.add('fm-back');
          setTimeout(() => row.classList.remove('fm-back'), backShows);
        }
      },
      close() {
        live = false;
        if (did?.undo) said(did.of || did.text, did.undo);
        did = null;
        draw();
      },
      away() {
        const was = did?.undo ? { text: did.of || did.text, undo: did.undo } : null;
        live = false;
        did = null;
        draw();
        return was;
      },
    };
    el.addEventListener('click', (e) => {
      if (e.target.closest('.fm-said-undo')) me.undo();
    });
    return me;
  }

  // ---------- Moving a rule ----------

  // The rules have one order, the reader's, which both lists show
  // (foldlist.js: those that fold here; foldall.js: all, or those the
  // field finds). He moves a rule with K and J, or drags its row
  // (dragrows.js). A move names two rules, never a place: the rule that
  // moves, and the rule it then stands right before, "" for last
  // (move-fold-rule). slk keeps the order and sends the rules again.

  // moveBefore is that second rule, for the rule id going to the place
  // to among the rules a list shows (ids, in the list's order: id is
  // one of them, and to counts the others): the rule it then stands
  // over when it goes up, and going down the rule that follows the one
  // it then stands under in the whole order. So in a list that shows
  // some of the rules it passes the rows he sees it pass and no rule
  // more. null where it would stand where it stands.
  function moveBefore(id, ids, to) {
    const at = ids.indexOf(id);
    const others = ids.filter((x) => x !== id);
    if (at < 0 || to === at || to < 0 || to > others.length) return null;
    if (to < at) return others[to];
    const all = rules.list.map((r) => r.id).filter((x) => x !== id);
    const under = all.indexOf(others[to - 1]);
    return under < 0 ? null : all[under + 1] || '';
  }
  // moveRule moves the rule id to the place to among ids, and says how
  // it went in the line of says (a sayer); false where there is nowhere
  // to go.
  function moveRule(says, id, ids, to) {
    const before = moveBefore(id, ids, to);
    if (before === null) return false;
    says.write({ type: 'move-fold-rule', rule_id: id, before });
    return true;
  }
  // dragRules has the rows of a list of rules dragged: list is the
  // element that holds them and scrolls, rowsOf() its rows of rules as
  // drawn (each names its rule in data-rule and its name in data-name),
  // and says the list's sayer. A row is held by any part of it but a
  // button that is not the row itself (press: the selector of what a
  // press on is the row's own). The slot a release would take is
  // between two rows, wherever in the list's width the pointer is; one
  // beside the row held changes nothing, and has no line.
  function dragRules({ root, list, rowsOf, says, press }) {
    slk.dragRows({
      root,
      rowAt(e) {
        const row = e.target.closest('[data-rule]');
        if (!row || !list.contains(row) || rules.list.length < 2) return null;
        const b = e.target.closest('button, input, a');
        return b && !b.matches(press) ? null : row;
      },
      title: (row) => ruleOf(row.dataset.rule)?.name || '',
      order: () => rowsOf().map((r) => r.dataset.rule).join('|'),
      observe: [list, { childList: true }],
      scroller: () => list,
      targetAt(d, x, y) {
        const box = list.getBoundingClientRect();
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
        const rows = rowsOf();
        const at = rows.indexOf(d.el);
        let i = rows.findIndex((r) => y < (r.getBoundingClientRect().top + r.getBoundingClientRect().bottom) / 2);
        if (i < 0) i = rows.length;
        if (at < 0 || i === at || i === at + 1) return null;
        const beside = (rows[i] || rows[rows.length - 1]).getBoundingClientRect();
        return { to: i > at ? i - 1 : i, y: rows[i] ? beside.top : beside.bottom, left: beside.left, right: beside.right };
      },
      drop: (d, t) => moveRule(says(), d.el.dataset.rule, rowsOf().map((r) => r.dataset.rule), t.to),
    });
  }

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
  const allRow = (col) => ({ label: allShown(col) ? `Fold all shown messages ${inPlace(col)}` : `Show all folded messages ${inPlace(col)}`, key: 'V', run: () => showAll(col) });
  // listRow opens the list of the rules that fold messages in col: on
  // every message, so the mouse has a way to it where no count shows.
  // The list opens with its cursor on its first rule, which Enter shows
  // or turns on: an Enter typed with the Enter that ran this row (More's
  // Enter clicks it) does nothing there (page.js, slk.rowRan, told the
  // time of the click that ran the row, as the list of actions tells it).
  const listRow = (col) => ({
    label: `${listTitle(col)}…`,
    run: (click) => {
      slk.rowRan(listTitle(col), click?.timeStamp);
      slk.foldlist.open(col);
    },
  });
  const tells = (id) => (ruleOf(id) ? `: ${lower(ruleOf(id).says)}` : '.');
  // more is what a message's More menu says and lists for the rule that
  // matches it, { says, rows }, ahead of the message's own rows, and
  // what it lists among its own ({ own }): the way to the list of the
  // rules here, and for a message no rule matches the row that makes a
  // rule from it.
  // likeRows is the row that makes a rule from msg, a message Slack has
  // and no rule matches.
  const likeRows = (msg) => (msg.pending || msg.el.dataset.foldRule ? [] : [{ label: 'Fold messages like this…', run: () => slk.folddialog.like(msg) }]);
  function more(msg) {
    const el = msg.el;
    const id = el.dataset.foldRule;
    const own = [...likeRows(msg), listRow(msg.col)];
    if (!id) return { own };
    const name = el.dataset.foldName;
    if (el.dataset.foldKept) return { says: caption('Matches your rule ', name, '. Not folded: it mentions you.'), rows: ruleRows(id), own };
    if (shownIn(msg.place).has(id)) return { says: caption('Matches your rule ', name, tells(id)), rows: [allRow(msg.col), ...ruleRows(id)], own };
    return {
      says: caption('Folded by your rule ', name, tells(id)),
      rows: [{ label: opened.has(el.id) ? 'Collapse' : 'Expand', key: 'z', run: () => turn(el) }, allRow(msg.col), ...ruleRows(id)],
      own,
    };
  }
  // runMore is the same for a run's line, which is several messages:
  // the rule's rows alone.
  function runMore(line) {
    const id = line.dataset.foldRule;
    return [
      { says: caption('Folded by your rule ', line.querySelector('.fm-name').textContent, tells(id)) },
      { label: openRuns.has(line.id) ? 'Collapse' : 'Expand', key: 'z', run: () => turn(line) }, allRow(line.closest('.stream-in')), ...ruleRows(id),
      listRow(line.closest('.stream-in')),
    ];
  }
  // In the list of actions: all rules, from everywhere; and in a column
  // of messages the row that makes a rule from the selected message and
  // the list of the rules that fold messages there, named as an action
  // is, by its verb. None has a key.
  slk.more((place) => {
    if (place === 'everywhere') return [{ label: 'Open all Folded messages rules', run: () => slk.foldall.open() }];
    if (!place.nodeType) return [];
    const msg = slk.target.message();
    return [...(msg ? likeRows(msg) : []), { label: 'List rules that fold here…', run: () => slk.foldlist.open(slk.col) }];
  });

  slk.foldrules = {
    // rules is the rules as slk last sent them; heard has fn called when
    // they change; write changes one, said says what a change did in
    // the toast with Undo, and undo takes the last change back
    // (the dialog, the lists).
    rules: () => rules,
    heard: (fn) => heard.push(fn),
    write,
    said,
    undo,
    sayer,
    // here is what each rule does in col, in the order its first message
    // stands there: { id, n (the messages it folds), would (those it
    // would fold, were it on), shown (its messages show whole) }.
    // showRule shows one rule's messages whole there, or folds them
    // again; showAll is V; allShown says V folds; listTitle is what the
    // list of col's rules is called (foldlist.js).
    here(col) {
      const mine = shownIn(slk.place(col.firstElementChild));
      return [...(tallies.get(col) || [])].map(([id, t]) => ({ id, n: t.n, would: t.would, shown: mine.has(id) }));
    },
    showRule,
    showAll,
    allShown,
    listTitle,
    // countAt is where the list hangs from; cut cuts a name to its room.
    countAt,
    cut,
    // moveRule moves a rule among the rules a list shows, and dragRules
    // has a list's rows dragged (the lists).
    moveRule,
    dragRules,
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
      drawAll();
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
      else if (e.target.closest('.fm-part')) slk.foldlist.toggle(col);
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
  // onMatched says whether the keys are on a message a rule folds,
  // folded, opened or shown whole with the rest, or on a run's line.
  function onMatched() {
    const msg = slk.target.message?.() || null;
    return msg ? msg.el.dataset.foldLine !== undefined && !msg.pending : !!runAt();
  }
  slk.action({
    name: 'show-folded',
    get label() {
      return allShown(slk.col) ? 'Fold the shown messages again' : 'Show all folded messages';
    },
    get hint() {
      return allShown(slk.col) ? 'Fold shown' : 'Show folded';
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

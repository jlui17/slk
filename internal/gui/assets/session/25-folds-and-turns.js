  // The transcript's folds (sessiongroups.go: a run of tool calls, a
  // call's line) are drawn shut; opened holds the ones the reader
  // opened, by thread and key, and each draw opens them again before the
  // transcript keeps to its end. A run's row is open while a call's line
  // under it is: a line he opened stays in view when the next call folds
  // it under a row with that call, and a row he shuts shuts its lines.
  // o opens or folds one line (foldOfO): the line the keyboard is on (its
  // ring: a line he clicked or went to with Tab), or else the newest line
  // in view that opens. The key line names o while there is one, by what
  // o does to it: "Open", or "Fold" when it is open. Which line that is
  // changes with his scroll, where the keyboard is, a fold he turns, a
  // draw and the panel's width, and oMoved draws the key line again when
  // o's hint is no longer the one it shows.
  const opened = new Set();
  const foldKey = (d) => `${key()} ${d.dataset.fold}`;
  talk.addEventListener('toggle', (e) => {
    if (!e.target.dataset?.fold) return;
    if (e.target.matches('.sp-turnfold')) {
      // One the browser opened (its find in the page): his, as a click is.
      if (e.target.open && !bySlk(e.target) && !turns.has(foldKey(e.target))) turns.set(foldKey(e.target), 'open');
      oMoved();
      return;
    }
    if (e.target.open) opened.add(foldKey(e.target));
    else opened.delete(foldKey(e.target));
    if (e.target.matches('.sp-group')) {
      if (e.target.open) fitCalls();
      else for (const c of e.target.querySelectorAll('details.sp-call[open]')) c.open = false;
    }
    settleTurns();
    oMoved();
  }, true);
  const keepFolds = (els, fresh) => {
    let began = false;
    if (fresh) {
      for (const d of [...folding.keys()]) stopFold(d);
      for (const [k, st] of turns) if (st === 'held' || st === 'folding') turns.delete(k);
    }
    for (const [i, el] of els.entries()) {
      if (el.parentNode === talk) continue; // it stands as it is (lineOf)
      for (const d of [el, ...el.querySelectorAll('details[data-fold]')]) {
        if (!d.dataset.fold) continue;
        if (d.matches('.sp-turnfold')) {
          if (keepTurn(d, fresh, els[i - 1])) began = true;
          continue;
        }
        if (d.matches('.sp-group') && [...d.querySelectorAll('details.sp-call')].some((c) => opened.has(foldKey(c)))) opened.add(foldKey(d));
        d.open = opened.has(foldKey(d));
      }
    }
    return began;
  };
  // A line of work is the fold of its stretch's work (sessionturns.go):
  // open while the stretch runs, where it does not fold, and shut once it
  // ended, so an ended one reads as his message, the line and the reply. turns holds
  // each fold he turned, by thread and key ('open', 'shut'), and each
  // draw leaves them so. The fold's element and the box of its work stay
  // through a draw (turnHolds), so what he has there (the keyboard, a
  // selection, a line he opened) is still his when the turn ends.
  //
  // When a turn ends the page folds its work (settleTurns): over foldMs
  // as a motion, the fold closing from its foot to where it ends shut
  // (its line) as its work fades, so a reply that rides up reads as the
  // fold it is; in one step with reduced motion set, and when the work
  // is out of view. With the transcript at its end and taller than the
  // panel the reply stays where it stood, and what is above comes down.
  // Scrolled up, with the work above his view, the line at the view's
  // top stays where it is (turnTo).
  //
  // A line with nothing under it goes when its stretch ends: slk draws
  // its fold gone (data-gone, which shows only while open), and the page
  // folds the line away by the same rules, the line fading as the fold
  // closes to nothing. Nothing turns a gone line: no click, no o.
  //
  // The fold waits while he reads the work ('held'): a line of it he
  // opened, the keyboard or a selection in it, or, scrolled up, the work
  // in his view. It folds when he leaves (the line shut and the keyboard
  // out, the selection gone, the work scrolled out of view, the
  // transcript back at its end), and when his next message begins a
  // turn. A turn that was interrupted stays open as slk draws it, and
  // folds the same way when a newer turn begins.
  const turns = new Map(); // a turn's fold, by thread and key -> 'open' | 'shut' | 'held' | 'folding'
  const foldMs = 180;
  const noMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const folding = new Map(); // a fold that closes now -> its animations
  const bySlk = (d) => !!(d.dataset.live || d.dataset.stopped); // open as slk draws it
  const turnKey = (el) => (el.matches('.sp-turnfold') ? el.dataset.fold : '');
  // A text grows in place (docs/fork.md, "A reply grows in place"). slk
  // draws a text that is still coming again at each of its pieces, and
  // the page makes the text it shows what slk drew (grow), where the
  // keyed update would put a new element in its place: a node both have
  // stays the node it was, a run of characters takes those that came,
  // and what is new is put in after it. So a selection in the text, a
  // code block he scrolled sideways and a press on a block's Copy are
  // his through every draw. The text's whole line takes its place the
  // same way, and changes nothing where it says what came.
  //
  // A block that starts while the text comes fades in (fadeMs, opacity
  // alone, as T3 Code's does; in one step with reduced motion set): one
  // put in after the text's last block, and each block of a text that
  // starts in a draw (draw). A block that takes another's place ("1",
  // a paragraph until the next piece makes it a list) does not fade:
  // nothing he saw goes dark. A table is no such block: slk draws none
  // of it until it is a table (internal/gui/sessioncoming.go). A text
  // the panel first drew with words in it (a thread he opens, a reload)
  // fades nothing.
  const fadeMs = 600;
  const fadeIn = (el) => {
    if (!noMotion.matches) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: 'ease-out' });
  };
  function grow(old, next, block = (old.dataset.coming && next.dataset.coming ? fadeIn : null)) {
    for (const a of [...old.attributes]) if (!next.hasAttribute(a.name)) old.removeAttribute(a.name);
    for (const a of next.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
    let at = old.firstChild;
    for (const n of [...next.childNodes]) {
      if (!at) {
        old.append(n);
        if (n.nodeType === 1) block?.(n);
        continue;
      }
      if (at.nodeType !== n.nodeType || at.nodeName !== n.nodeName) at.replaceWith(n);
      else if (n.nodeType !== 1) {
        if (at.data !== n.data) n.data.startsWith(at.data) ? at.appendData(n.data.slice(at.data.length)) : (at.data = n.data);
      } else if (!at.isEqualNode(n)) grow(at, n, null);
      at = (at.parentNode ? at : n).nextSibling;
    }
    while (at) {
      const gone = at;
      at = at.nextSibling;
      gone.remove();
    }
  }
  const turnHolds = (el) => el.matches('.sp-turnfold, .sp-turnfold > summary, .sp-turnwork') || (el.matches('.sp-text') && grow);
  const coming = () => [...talk.querySelectorAll('.sp-text[data-coming]')];
  // keepTurn opens d, a fold slk drew under above, as the page has it, and
  // says whether d is a turn his message just began.
  const keepTurn = (d, fresh, above) => {
    const k = foldKey(d);
    const now = fresh ? null : talk.querySelector(`details.sp-turnfold[data-fold="${d.dataset.fold}"]`);
    if (d.dataset.live) {
      d.open = true;
      return !fresh && !now && !!above?.matches('.sp-you');
    }
    if (now?.open && bySlk(now) && !bySlk(d)) turns.set(k, 'held'); // it ended, or a newer turn began, in this draw
    const st = turns.get(k);
    d.open = st ? st !== 'shut' : !!d.dataset.stopped;
    return false;
  };
  const reading = (d) => {
    const work = d.querySelector('.sp-turnwork');
    const sel = getSelection();
    if (work.querySelector('details[open]') || work.contains(document.activeElement) || (!sel.isCollapsed && sel.containsNode(work, true))) return true;
    if (atEnd) return false;
    const view = talk.getBoundingClientRect();
    const box = work.getBoundingClientRect();
    return box.bottom > view.top && box.top < view.bottom;
  };
  const settleTurns = (began = false) => {
    for (const d of talk.querySelectorAll('details.sp-turnfold[open]')) {
      if (turns.get(foldKey(d)) === 'held' && (began || !reading(d))) foldTurn(d);
    }
  };
  const stopFold = (d) => {
    for (const a of folding.get(d) || []) a.cancel();
    folding.delete(d);
  };
  const foldTurn = (d) => {
    if (glide) toEnd(); // the fold's is the one motion: it closes from the transcript's end
    const k = foldKey(d);
    const work = d.querySelector('.sp-turnwork');
    const view = talk.getBoundingClientRect();
    const box = work.getBoundingClientRect();
    if (noMotion.matches || box.bottom <= view.top || box.top >= view.bottom) {
      turns.delete(k);
      turnTo(d, false);
      return;
    }
    // How much shorter the transcript is with the fold shut, measured
    // shut and opened again before anything is drawn: the fold closes by
    // that much, and what follows it comes to rest where it will stand.
    // A gone fold is shorter by more than its own height (its line, and
    // the gap that was between the line and what follows): its foot's
    // margin takes the rest, over a height that stays 1 px, since a box
    // with no height would let the gaps on its two sides fall into one.
    const foot = () => [...talk.children].findLast((c) => c.checkVisibility()).getBoundingClientRect().bottom + talk.scrollTop;
    const at = talk.scrollTop;
    const open = foot();
    d.open = false;
    const less = open - foot();
    d.open = true;
    if (talk.scrollTop !== at) slk.ownScroll(talk, (t) => { t.scrollTop = at; });
    turns.set(k, 'folding');
    const how = { duration: foldMs, easing: 'ease-out', fill: 'forwards' };
    const tall = d.getBoundingClientRect().height;
    const rest = Math.max(tall - less, 1);
    // The box of the work closes to nothing with the fold, and the gap
    // over it with it, and it cuts what is under its own foot: nothing
    // then reaches past the fold's foot, and the fold itself cuts
    // nothing, so the ring of a line the keyboard is on, which stands
    // 3 px out of the fold's top edge, is whole. A gone fold has no
    // work: it cuts its own line as it closes over it.
    const inner = work.getBoundingClientRect();
    const gap = inner.top - work.previousElementSibling.getBoundingClientRect().bottom;
    const cut = d.dataset.gone ? { overflowY: 'clip' } : {};
    const moves = [
      d.animate([{ height: `${tall}px`, marginBottom: '0px', ...cut }, { height: `${rest}px`, marginBottom: `${tall - less - rest}px`, ...cut }], how),
      d.dataset.gone ? d.animate([{ opacity: 1 }, { opacity: 0 }], how)
        : work.animate([{ opacity: 1, height: `${inner.height}px`, marginTop: '0px', overflowY: 'clip' }, { opacity: 0, height: '0px', marginTop: `${-gap}px`, overflowY: 'clip' }], how),
    ];
    folding.set(d, moves);
    moves[0].finished.then(() => {
      if (folding.get(d) !== moves) return;
      turns.delete(k);
      turnTo(d, false);
    }, () => {});
  };
  // turnTo opens or shuts a turn's fold in one step.
  const turnTo = (d, open) => {
    const top = talk.getBoundingClientRect().top;
    const mark = !atEnd && d.getBoundingClientRect().bottom <= top && [...talk.children].find((c) => c.getBoundingClientRect().bottom > top);
    const was = mark && mark.getBoundingClientRect().top;
    d.open = open;
    stopFold(d);
    if (mark) {
      const by = mark.getBoundingClientRect().top - was;
      if (by) slk.ownScroll(talk, (t) => { t.scrollTop += by; });
    }
    seeEnd();
  };
  // His click or o on a turn's line. Shut is how slk draws an ended
  // turn's fold, but for one that was interrupted.
  const turnFold = (d, open) => {
    if (open || d.dataset.stopped) turns.set(foldKey(d), open ? 'open' : 'shut');
    else turns.delete(foldKey(d));
    turnTo(d, open);
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details.sp-turnfold > summary')?.parentElement;
    if (!d) return;
    e.preventDefault();
    if (!d.dataset.live && !d.dataset.gone) turnFold(d, !d.open);
  });
  // A line that takes no press takes no keyboard: it is no Tab stop
  // (sessionturns.go), and a click on it leaves the keyboard off it.
  talk.addEventListener('focusin', (e) => {
    if (e.target.matches('details.sp-turnfold:is([data-live], [data-gone]) > summary')) e.target.blur();
    else oMoved();
  });
  talk.addEventListener('focusout', () => setTimeout(() => { // once the keyboard is where it goes
    settleTurns();
    oMoved();
  }));
  document.addEventListener('selectionchange', () => settleTurns());
  const foldOfO = () => {
    const t = talk.getBoundingClientRect();
    const rows = [...talk.querySelectorAll('details[data-fold]:not(.sp-workfold):not(.sp-turnfold:is([data-live], [data-gone])):not(:is(.sp-workend, .sp-byslk):not([data-cut])):not(.sp-call:not([data-opens], [data-cut])) > summary')].filter((r) => {
      // A line under a shut row has a box where it would lie: it is not
      // in view (checkVisibility).
      const b = r.getBoundingClientRect();
      return r.checkVisibility() && b.height > 0 && b.top >= t.top && b.bottom <= t.bottom;
    });
    return (rows.includes(document.activeElement) ? document.activeElement : rows.at(-1))?.parentElement;
  };
  const foldInView = () => {
    const d = foldOfO();
    if (d?.matches('.sp-workend, .sp-byslk')) turnWork(d, !d.open);
    else if (d?.matches('.sp-turnfold')) turnFold(d, !d.open);
    else if (d) d.open = !d.open;
  };
  const oSays = () => {
    const d = foldOfO();
    return !d ? '' : d.open ? 'Fold' : 'Open';
  };
  let oSaid = '';
  const oMoved = () => {
    if (here() && !inField() && oSays() !== oSaid) slk.keyline();
  };
  // The list of actions names what o turns, where the key line says
  // "Open" or "Fold" alone (slk.runnable).
  const oTurns = () => {
    const d = foldOfO();
    return d?.matches('.sp-workend') ? 'the background end' : d?.matches('.sp-byslk') ? 'the message slk sent' : d?.matches('.sp-call') ? 'the tool call' : 'the tool calls';
  };
  // What the session runs in the background (sessionwork.go): its line at
  // the transcript's end is a fold when it counts more than one task, and
  // when its one task's name and start time do not both fit the line.
  // fitWork finds that after each draw and each change of width: it
  // measures the line with both on it, and marks it data-cut when the
  // name is cut, which takes the time off the shut line and lets it open
  // (session-work.css): "time" when the name alone would fit the line,
  // "name" when it would not, and the line then opens to the name whole;
  // "under" beside either when the opened line has its time under the
  // name, which is when the name stays on its one line, and when the
  // name's first word and the time do not fit one line; "below" beside
  // "name" when the room beside the line's words holds fewer than 28 of
  // the name's characters, and the opened name then has its own lines
  // under the words, the line's whole width. A line that fits both opens
  // nothing, so one drawn open is shut. The transcript's lines for work
  // that ended are fitted the same way: one whose name is cut is a fold,
  // which a click or o opens to the name whole. The open list's rows
  // are tool calls' lines, which fitCalls fits.
  //
  // turnWork opens or folds one of these lines at the reader's key or
  // click. A line opened with the transcript at its end keeps it there,
  // unless its first line would then be above the view: that line goes
  // to the view's top. r shows what the background line folds from
  // anywhere in the transcript, and folds it when the line was in view
  // and open.
  const fitWork = () => {
    const lines = [...talk.querySelectorAll('details.sp-workfold[data-one], details.sp-workend')].map((d) => [d, d.querySelector('.sp-task')]).filter(([, what]) => what);
    for (const [d] of lines) d.removeAttribute('data-cut');
    const cut = lines.map(([d, what]) => {
      if (what.scrollWidth <= what.clientWidth) return '';
      const time = d.matches('.sp-workfold') && what.parentElement.querySelector('.sp-n');
      const room = time ? what.parentElement.clientWidth : what.clientWidth;
      if (time && what.scrollWidth < room) return 'time under';
      // On its one line the name is scrollWidth wide, so a character of it is scrollWidth over its length.
      if (room * what.textContent.length < 28 * what.scrollWidth) return 'name below';
      return time && what.querySelector('.sp-w').offsetWidth + 7 + time.offsetWidth > room ? 'name under' : 'name';
    });
    lines.forEach(([d], i) => {
      if (cut[i]) d.dataset.cut = cut[i];
      else if (d.open) d.open = false;
    });
  };
  // A row that counts (a run of calls, the background work) is one line
  // whatever its width, and no clause on it is cut: slk gives the forms
  // it may say, the longest first (sessionFormsHTML), and fitForms says
  // the first that fits the line whole, after each draw and each change
  // of width. Only the last form can end in an ellipsis. Every row is
  // set to a form and then every row is measured, so a long transcript
  // is laid out once for each form and not once for each row. The words'
  // width is measured in parts of a pixel: scrollWidth is a whole
  // number, and a form half a pixel too wide passed for one that fits
  // and was drawn with an ellipsis.
  const fitForms = () => {
    const words = document.createRange();
    let rows = [...talk.querySelectorAll('.sp-counts')].map((c) => [c, JSON.parse(c.dataset.forms)]);
    for (let k = 0; rows.length; k++) {
      for (const [c, forms] of rows) if (c.textContent !== forms[k]) c.textContent = forms[k];
      rows = rows.filter(([c, forms]) => {
        if (k + 1 === forms.length) return false;
        words.selectNodeContents(c.parentElement);
        return words.getBoundingClientRect().width > c.parentElement.getBoundingClientRect().width + 0.02;
      });
    }
  };
  // A message slk sent by itself (sessionpanel.go) is one line. fitBySlk
  // marks it data-cut when that line cuts it, after each draw and each
  // change of width, and it is then a fold as an end's line is: a click
  // or o opens it to the message whole. One that fits opens nothing.
  const fitBySlk = () => {
    for (const d of talk.querySelectorAll('details.sp-byslk')) {
      d.removeAttribute('data-cut');
      const said = d.querySelector('.sp-said');
      if (said.scrollWidth > said.clientWidth) d.dataset.cut = 'true';
      else if (d.open) d.open = false;
    }
  };
  // A tool call's line (sessiongroups.go) is one line: what it acts on is
  // cut at the line's end. A call that holds more than its line opens to
  // it (data-opens); fitCalls marks any other data-cut when its line cuts
  // what it acts on, after each draw, each change of width and each run
  // of calls he opens, and it is then a fold too, which opens in place:
  // the line wraps to that whole. One that fits opens nothing. A line is
  // measured without the mark, whose chevron takes room on it; an open
  // one is cut while what it acts on is more than one line.
  const fitCalls = () => {
    const lines = [...talk.querySelectorAll('details.sp-call:not([data-opens])')].map((d) => [d, d.querySelector(':scope > summary .sp-det')]);
    for (const [d] of lines) d.removeAttribute('data-cut');
    const cut = lines.map(([d, det]) => !!det && (d.open ? det.getBoundingClientRect().height > 30 : det.scrollWidth > det.clientWidth));
    lines.forEach(([d], i) => {
      if (cut[i]) d.dataset.cut = 'true';
      else if (d.open) d.open = false;
    });
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details.sp-call > summary')?.parentElement;
    if (d && !d.matches('[data-opens], [data-cut]')) e.preventDefault(); // a line that holds nothing back opens nothing
  });
  // countTurn writes how long a running turn has worked in its line
  // (sessionturns.go), each second and after each draw, in slk's words
  // (claudesession.Took). slk sends when the turn started, and when it
  // drew the transcript (data-now, on the talk slot). The page counts on
  // by its own clock while that agreed with slk's, to within clockSlack,
  // as slk's drawing came: a page whose clock is elsewhere shows how long
  // it was at slk's drawing, which slk draws again at each of the
  // session's lines and each minute. An slk that sends no data-now there
  // wrote the time in the line itself, which stays as slk wrote it.
  const clockSlack = 90; // s
  const took = (secs) => (secs >= 60 ? `${Math.floor(secs / 60)} min ${secs % 60} s` : `${secs} s`);
  let judged = null; // slk's drawing the page last held its clock to
  let agrees = false; // the page's clock was slk's as that came
  const countTurn = () => {
    const drawing = slot('talk');
    if (!drawing?.dataset.now) return;
    const now = Math.floor(Date.now() / 1000);
    const at = Number(drawing.dataset.now);
    if (drawing !== judged) [judged, agrees] = [drawing, Math.abs(now - at) <= clockSlack];
    for (const el of talk.querySelectorAll('.sp-turn .sp-took')) {
      const words = took(Math.max(0, (agrees ? now : at) - Number(el.dataset.since)));
      if (el.textContent !== words) el.textContent = words;
    }
  };
  setInterval(countTurn, 1000);
  const workFold = () => talk.querySelector('details.sp-workfold:not([data-one]), details.sp-workfold[data-cut]');
  const turnWork = (d, open, toIt = atEnd) => {
    d.open = open;
    fitCalls(); // the rows it shows now: one whose name is cut opens
    if (open && toIt) {
      const line = d.querySelector('summary');
      const above = () => talk.getBoundingClientRect().top - line.getBoundingClientRect().top;
      toEnd();
      if (above() > 0) slk.ownScroll(talk, (t) => { t.scrollTop -= above(); });
    }
    seeEnd();
  };
  // workInView says the list of what runs is open with its line in
  // view: r folds it then, and opens it or brings it into view
  // otherwise. The key line's word for r says which (hints), so a scroll
  // that takes the open list out of view, or back, draws the line again.
  const workInView = () => {
    const d = workFold();
    if (!d?.open) return false;
    const line = d.querySelector('summary').getBoundingClientRect();
    const view = talk.getBoundingClientRect();
    return line.top >= view.top && line.bottom <= view.bottom;
  };
  let workSaid = false; // what the key line last said of it
  talk.addEventListener('scroll', () => {
    if (workInView() !== workSaid) slk.keyline();
  }, { passive: true });
  const toggleWork = () => {
    const d = workFold();
    if (d) turnWork(d, !workInView(), true);
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details:is(.sp-workfold, .sp-workend, .sp-byslk) > summary')?.parentElement;
    if (!d) return;
    e.preventDefault(); // a line that holds nothing back opens nothing
    if (d.matches('.sp-workfold:not([data-one]), [data-cut]')) turnWork(d, !d.open);
  });
  talk.addEventListener('toggle', (e) => {
    if (!e.target.classList?.contains('sp-workfold')) return;
    if (e.target.open && atEnd) toEnd();
    fitWork();
  }, true);
  // A code block's Copy puts its code on the clipboard (slk.copy): the
  // write starts in the reader's press, which the page's press rule has judged.
  talk.addEventListener('click', async (e) => {
    const code = e.target.closest('.md-copy')?.closest('.md-code')?.querySelector('pre');
    if (!code) return;
    const why = await slk.copy(code.innerText);
    if (!why) slk.toast('Copied the code', 'done');
    else slk.toast(`Not copied: the browser refused (${why}). It is in the key line below to copy by hand.`, 'refused');
  });

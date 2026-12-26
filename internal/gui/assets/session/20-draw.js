  let talkOf = null; // slk's drawing of the transcript that shows with nothing of his in it, or null
  // lineOf is, for a line that shows in the panel, the line of slk's
  // transcript it was drawn from. slk sends the lines that changed
  // (page.js, heldLines), so one it did not send is the element it was, and
  // what shows it stands as it is, its folds as he has them: a draw neither
  // copies nor compares it, and a line that leaves at the top leaves the
  // others theirs. The first draw of a thread (fresh) makes each anew: its
  // folds start as keepFolds says.
  const lineOf = new WeakMap();
  const talkLines = (src, fresh) => {
    const shown = new Map(fresh ? [] : [...talk.children].map((el) => [lineOf.get(el), el]));
    return [...src.children].map((line) => {
      if (shown.has(line)) return shown.get(line);
      const copy = line.cloneNode(true);
      lineOf.set(copy, line);
      return copy;
    });
  };
  // draw places the part's slots in the panel when it shows. A slot
  // drawn as before keeps its elements (slk.keyed), so a control slk
  // drew again unchanged keeps its still time. The transcript stays at
  // its newest line while he has it there.
  function draw() {
    // The new session's panel is of the thread he is on: another thread
    // in the panel, or no thread on screen, forgets it.
    const onThread = t3() && frameEl.dataset.view === 'thread' && drawn() ? key() : '';
    for (const k of [...asNew.keys()]) if (k !== onThread) asNew.delete(k);
    if (startedNew !== key()) startedNew = '';
    if (drawn()) {
      const st = root.dataset.state || '';
      const was = stateOf.get(key()) || '';
      if (st && st !== 'stopped' && (!was || was === 'stopped')) hidden.delete(key());
      if (st) wanted.delete(key());
      // A session runs on the thread again, slk drew another session of
      // the thread than the stopped one he asked beside, or slk offers no
      // new one beside it: the new session he asked for is over.
      if (st !== 'stopped' || !root.querySelector(':scope > [data-new]') || asNew.get(key()) !== (root.dataset.began || '')) {
        // The session his own start from that panel made is drawn: the
        // box is the one he wrote in, and his next words go where he
        // sent the first.
        if (asNew.has(key()) && st && st !== 'stopped' && starting()) {
          startedNew = key();
          // That session takes the new panel's box whole: what he typed
          // there since his Enter stays in it, and a draft left in the
          // stopped session's box goes with that session, never into the
          // running one's box. The box is not swapped.
          const own = `${root.dataset.team || ''} ${key()}`;
          keep(own, typed.get(`${own} new`) || '');
          keep(`${own} new`, '');
          if (boxFor === `${own} new`) boxFor = own;
        }
        asNew.delete(key());
      }
      stateOf.set(key(), st);
      drewSent(); // a start slk has drawn the session of is over, though the panel is hidden
      if (continuingOn.has(key()) && !continueLive()) continuingOn.delete(key());
    }
    slk.threadState?.onItsWay();
    const on = shows();
    frameEl.classList.toggle('session-open', on);
    if (!on) {
      // The panel went with his keys in it: they are in the thread.
      leave();
      closeMenu();
      shownFor = '';
      return;
    }
    const k = key();
    // Another thread than the last draw showed: the same thread's name
    // in another workspace is one (boxFor still names the last draw's).
    const fresh = shownFor !== k || boxFor !== boxKey();
    // Each keeps its own folds: a line both threads have, such as a turn
    // that reads the same, is not the element he opened in the other.
    if (boxFor !== boxKey()) talk.replaceChildren();
    let began = false; // his message began a turn in this draw
    anchoring(fresh || atEnd);
    const slots = [[headSlot, 'head'], [talk, 'talk'], [cardSlot, 'card'], [saysSlot, 'says'], [optsSlot, 'opts'], [footSlot, 'foot']];
    for (const [chip, p] of [...onItsWay]) if (p.box !== boxKey() || p.drawn !== pickedFrom(chip)) unpick(chip);
    for (const [h, name] of slots) {
      const src = slot(name);
      // The transcript stands as it is while slk drew no other and no
      // message of his (one that starts a session too) shows in it: a draw
      // comes after every batch of slk's, a letter typed in another box
      // among them.
      if (h === talk && src && src === talkOf && !fresh && !sent.has(k)) continue;
      let next = !src ? [] : h === talk ? talkLines(src, fresh) : [...src.cloneNode(true).children];
      const way = starting() ? 'starting' : continuing() ? 'continuing' : '';
      if (way) {
        // Starting, or Continuing, stands where the session's word does:
        // after the name, in a stopped session's head in its word's
        // place. The card goes (a second press would start, or continue,
        // twice), and so does the way back from a new session's panel:
        // his first message there is sent.
        const word = h === headSlot && root.querySelector(`:scope > [data-${way}] > .st`)?.cloneNode(true);
        const at = next.findIndex((el) => el.matches('.st'));
        if (word) next.splice(at < 0 ? 1 : at, at < 0 ? 0 : 1, word);
        if (h === cardSlot) next.length = 0;
        if (h === talk) next = next.filter((el) => !el.matches('.sp-toold'));
      }
      if (h !== talk) {
        // A piece of the options' slots is known by its chip (pieceOf), not
        // by its place: one that goes (unpick) leaves the others their own
        // elements, and so a choice on its way on another chip.
        slk.keyed(h, next, h === optsSlot || h === footSlot ? pieceOf : undefined);
        continue;
      }
      began = keepFolds(next, fresh);
      placeSent(next);
      const came = new Set(coming());
      slk.keyed(h, next, turnKey, turnHolds);
      next.forEach((el, i) => lineOf.set(h.children[i], lineOf.get(el)));
      // A text that starts in this draw: its blocks fade in (grow).
      if (!fresh) for (const t of coming()) if (!came.has(t)) for (const b of t.children) fadeIn(b);
      talkOf = sent.has(k) ? null : src;
    }
    fitFollow();
    fitForms();
    fitWork();
    fitBySlk();
    fitCalls();
    countTurn();
    if (fresh) toEnd();
    else if (atEnd) follow();
    trimTop();
    settleTurns(began);
    oMoved();
    // The box takes his message wherever it does something: it goes to
    // the session, starts it again, or starts one.
    fitPlaceholder();
    field.disabled = !takes();
    panel.classList.toggle('sp-connecting', connecting());
    // Another thread's words come into the box: an Enter or a click that
    // comes as they arrive would send words he has not looked at, or
    // interrupt a turn that is not the one he saw, so it waits as after
    // any change of what the button does (primarySlkAt).
    if (boxFor !== boxKey()) {
      boxFor = boxKey();
      field.value = typed.get(boxFor) || '';
      primarySlkAt = slk.shownStamp();
      fitFollow(); // the follow shows over this box's words, or none, not the last box's
    }
    // Every control in the panel acts on this thread's session: the
    // thread is part of what each one is (page.js, slk.identity), so over
    // another thread's session it is a control that just came, though
    // slk drew the same element with the same words, and a press aimed at
    // the first thread's (End session, Allow, Start) waits the still time.
    panel.dataset.of = `session ${boxFor}`;
    drawPrimary(true);
    if (fresh && shownFor) closeMenu();
    shownFor = k;
    fitControls();
    noteUnshown();
    fit();
    drawMenu();
    overdue();
  }
  // fitControls keeps the box's controls on one line, each whole, in a
  // box too narrow for all they say, as T3 Code's composer footer folds
  // its own: a step at a time until they fit (session.css, data-tight).
  // First the chips lose the chevron that says they open; then the
  // model's chip says its name alone (its speed keeps the bolt); then the
  // mode's chip keeps its shape alone; last the model's name is cut, at
  // a word's end where it has one that fits, with an ellipsis, as the
  // placeholder is (fitPlaceholder). What a chip no longer says is in
  // its title, its aria-label and its menu. What the row says at its
  // left takes a line of its own before any of that (session.css,
  // .sp-boxfoot).
  const tightest = 4;
  // cutAtWord shows whole in el, which keeps one line: where it does not
  // fit, cut at a word's end with an ellipsis; where not one word fits,
  // whole, for the stylesheet's ellipsis to cut.
  const cutAtWord = (el, whole) => {
    if (el.textContent !== whole) el.textContent = whole;
    const words = whole.split(' ');
    for (let n = words.length - 1; n > 0 && el.scrollWidth > el.clientWidth; n--) el.textContent = `${words.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
    if (el.scrollWidth > el.clientWidth) el.textContent = whole;
  };
  function fitControls() {
    if (!ctlRow.clientWidth) return; // the panel is hidden: they fit when it shows
    // The model's name whole again, as slk drew it: a cut of an earlier,
    // narrower fit is not kept.
    const name = optsSlot.querySelector('.sp-opt[data-option="model"]:not([aria-busy]) b');
    const whole = slot('opts')?.querySelector('.sp-opt[data-option="model"] b')?.textContent || '';
    if (name && name.textContent !== whole) name.textContent = whole;
    // The chips' own slot shrinks before the row overflows, its chips
    // then lying over Send: it is asked too. Whole px: a width of half a
    // pixel is no overflow.
    const over = (el) => el.scrollWidth > el.clientWidth + 1;
    for (let n = 0; n <= tightest; n++) {
      ctlRow.dataset.tight = n;
      if (!over(ctlRow) && !over(optsSlot)) break;
    }
    if (name && ctlRow.dataset.tight === String(tightest)) cutAtWord(name, whole);
  }
  new ResizeObserver(fitControls).observe(boxFoot);
  // fit keeps what the reader acts on in view when the panel is short
  // (under the thread, in a short window): the box with its controls, the
  // foot, and the card's buttons with what it says of them. A stopped
  // session's card becomes one row, why it stopped at
  // the left of its buttons, without claude's stderr (.sp-short), and if
  // that is not enough the panel takes the height it needs. An ask's
  // card stays whole. A
  // transcript left with less than a line's height is not shown
  // (.sp-tight).
  const lineHeight = 22; // px, a line of the transcript (session.css, .sp-scroll)
  function fit() {
    if (!shownFor) return;
    const card = cardSlot.querySelector('.sp-stopped');
    // A class says it of the box, and no :has(): a rule with one made each
    // letter typed there restyle all of the box (gesture-restyle.mjs).
    const short = (on) => {
      card?.classList.toggle('sp-short', on);
      fieldRow.classList.toggle('sp-nofield', on && field.disabled);
    };
    short(false);
    panel.style.minHeight = '';
    const over = () => panel.scrollHeight > panel.clientHeight;
    if (over() && card) short(true);
    if (over()) panel.style.minHeight = `${panel.scrollHeight}px`;
    const pad = getComputedStyle(talk);
    panel.classList.toggle('sp-tight', talk.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom) < lineHeight);
  }
  new ResizeObserver(fit).observe(document.getElementById('col-main'));
  for (const el of [fieldRow, footSlot]) new ResizeObserver(fit).observe(el);
  // The placeholder is one line whatever the field's width (session.css):
  // a placeholder never makes the box tall. Where the field is narrower
  // than slk's words it shows as many as fit, cut at a word's end, and an
  // ellipsis, measured in the field's own type (a textarea's placeholder
  // takes no text-overflow), and the field's title holds them whole. The
  // reply box cuts its placeholder the same way (box.js, fitPlaceholder).
  // Under an open menu the box shows none (underMenu, set by drawMenu).
  // While his interrupt is on its way the box says so in slk's words'
  // place (interruptingSays; drawPrimary writes it and takes it away).
  // While a start of his is on its way it says that, and what the key
  // that sends does then (startingSays). Nothing else writes the placeholder.
  const ruler = document.createElement('canvas').getContext('2d');
  let underMenu = false;
  const interruptingSays = 'Interrupting…';
  function fitPlaceholder() {
    const whole = interrupting && interrupting === boxKey() ? interruptingSays : starting() ? startingSays() : continuing() ? continuingSays() : partSays('placeholder');
    let shown = underMenu ? '' : whole;
    if (shown && field.clientWidth) {
      const cs = getComputedStyle(field);
      const room = field.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1;
      ruler.font = slk.canvasFont(cs);
      ruler.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const fits = (text) => ruler.measureText(text).width <= room;
      const words = whole.split(' ');
      let n = words.length;
      const cut = () => `${words.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
      if (!fits(shown)) {
        n--;
        while (n > 1 && !fits(cut())) n--;
        shown = cut();
      }
    }
    if (field.placeholder !== shown) field.placeholder = shown;
    field.title = whole;
  }
  new ResizeObserver(fitPlaceholder).observe(field);

  // ---------- The keyboard in the panel ----------

  let inPanel = false;
  function enter(since = null) {
    if (!reachable() || !slk.may(since)) return false;
    slk.pinnedList?.leave();
    slk.list?.leave();
    slk.picker?.leave();
    slk.focusColumn(thread, since);
    inPanel = true;
    frameEl.classList.add('session-keys');
    slk.keyline();
    return true;
  }
  // leave takes the keyboard out of the panel, and the cursor off a
  // button of it (the follow, Continue, Allow, reached with Tab): Enter
  // in the thread, where his keys are from here, presses nothing here.
  function leave() {
    if (!inPanel) return;
    const on = document.activeElement;
    if (on && on !== field && panel.contains(on)) on.blur();
    inPanel = false;
    frameEl.classList.remove('session-keys');
    slk.keyline();
  }
  // back is Esc (or h) in the panel: the keyboard goes to the thread.
  function back() {
    leave();
    slk.columns.go(thread);
  }

  // toggle is s on the thread, its chip and the panel's hide button: the
  // panel shows, with the keyboard in it, or hides. Where no process runs
  // a session and the box takes his message (it starts one, or starts it
  // again) the cursor goes into the box as the panel shows, so his next
  // letters are his message, as T3 Code's composer has the cursor when a
  // thread opens; Esc takes it out, to the panel's keys.
  function toggle(k) {
    if (k !== key()) return;
    if (shows()) {
      if (hasSession()) hidden.add(k);
      else wanted.delete(k);
      asNew.delete(k);
      leave();
      draw();
      slk.focusColumn(thread);
    } else {
      hidden.delete(k);
      if (prestart()) {
        wanted.add(k);
        readOptions();
      }
      draw();
      if (enter() && !running() && takes()) slk.cursor(field);
    }
    slk.keyline();
  }

  // newSession shows the panel as a new session's, in the place of a
  // stopped one his message would continue (asNew), with the cursor in
  // its box: nothing starts, and nothing of the stopped session goes,
  // until his first message there, or the follow. toSession is the way
  // back: the stopped session's panel again, his keys still in the panel.
  const offersNew = () => drawn() && !starting() && !continuing() && !asNew.has(key()) && !!root.querySelector(':scope > [data-new]');
  function newSession() {
    if (!offersNew()) return;
    asNew.set(key(), root.dataset.began || '');
    startedNew = '';
    closeMenu();
    draw();
    viewAt = primarySlkAt;
    if (enter()) slk.cursor(field);
    slk.keyline();
  }
  function toSession() {
    if (!asNew.delete(key())) return;
    closeMenu();
    draw();
    viewAt = primarySlkAt;
    // His keys are the panel's, as after Esc there: a press on the way
    // back with the cursor in the new session's box does not leave it in
    // the stopped session's, where his next letters would be a message
    // to that session.
    if (document.activeElement === field) field.blur();
    inPanel = reachable();
    frameEl.classList.toggle('session-keys', inPanel);
    slk.keyline();
  }


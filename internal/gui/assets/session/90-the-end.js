  // For the columns (columns.js), the open thread's chip and the pinned
  // sidebar: whether the panel shows, whether the keyboard is in it,
  // moving the keyboard in or out, showing or hiding it, and showing it
  // for a thread about to open (unhide, "C/ts"). working says the open
  // thread's session works on a turn, as x can interrupt (themes.js).
  // quiet says the panel's keys are still ignored after a menu's choice
  // or close (for tools/pagetest, which waits it out as a reader does).
  // sendKey draws the box's button with the key that sends (enterkey.js).
  //
  // The transcript has the thread's button to its end (toend.js, which
  // asks here what it needs): it says how many lines came in or changed
  // below since he left the end. A line is one as he reads the
  // transcript: a text, a call, a row of calls, an answer, an end of
  // background work, in the open or in a turn's open work; what a shut
  // turn holds is under its line, and no line to read, and the failed
  // call it keeps in sight is a copy of one. The lines that say what
  // runs now and in the background are not the transcript's, and a
  // message of his own is no news to him.
  //
  // slk draws a line again as it changes (a row of calls takes the next
  // call, a text grows), so a line is seen as the words it had: seen
  // holds each line he has seen, at the end or by scrolling down to its
  // last line, with what it said then, for the session seenIn. A fold
  // says what its line says: what it holds comes with the line. unseen
  // holds the lines counted at the last draw: a line of an ended turn
  // that is in neither is work he has just opened, which came in long
  // ago and is no news.
  let seenIn = '', seen = new Map(), unseen = new Set();
  const said = (el) => (el.matches('details') ? el.firstElementChild : el).textContent;
  const end = {
    s: talk, one: 'line', many: 'lines',
    put: (at) => dock.prepend(at),
    count(shown) {
      const now = shows() ? key() : '';
      const all = now !== seenIn || (shown && atEnd); // another session opens at its end
      const foot = talk.getBoundingClientRect().bottom;
      const lines = [...talk.children].flatMap((e) => (e.matches('details.sp-turnfold') ? (e.open ? [...e.lastElementChild.children] : []) : e.matches('.sp-working, .sp-wants, .sp-work, .sp-workfold') ? [] : [e]));
      const next = new Map(), news = new Set();
      for (const l of lines) {
        const says = said(l);
        const opened = !seen.has(l) && !unseen.has(l) && !!l.parentElement.closest('details.sp-turnfold:not([data-live])');
        if (all || opened || seen.get(l) === says || (shown && l.getBoundingClientRect().bottom <= foot)) next.set(l, says);
        else if (!l.matches('.sp-you')) news.add(l);
      }
      seenIn = now;
      seen = next;
      unseen = news;
      return news.size;
    },
    go: () => goEnd(),
    takesG: () => inPanel && reachable() && !inField() && !slk.top(),
  };
  slk.session = { end, shows, reachable, active: () => slk.keyboardIn('session', inPanel) && reachable(), enter, leave, toggle, unhide: (k) => hidden.delete(k),
    starting: (k) => k === key() && starting(), // threadstate.js: the header's control says Starting
    continuing: (k) => k === key() && continueLive(), // and Continuing, whichever panel shows
    working: () => drawn() && root.dataset.state === 'session-working', quiet: () => performance.now() - menuClosedAt < stillAfterMenu,
    // How many ms Enter in the box, or c, is still refused for by the
    // box's own still rule (primarySlkAt): the checks' reader waits them
    // out, as he looks at what changed before he presses.
    boxWaits: () => (Number.isFinite(primarySlkAt.at) ? Math.max(0, pressStillMs - (performance.now() - primarySlkAt.at)) : pressStillMs), sendKey };
})();

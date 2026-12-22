// What slk says in its status bar because of something the page did
// ("Marked unread", "Couldn't set star") shows in the key line, as slk
// shows its toasts in its status bar: one line, the newest only, gone
// after a few seconds. slk keeps only the toasts the page says nowhere
// else (threadpage_toasts_fork.go), so none shows twice; the terminal's
// own toasts stay in the terminal. A toast takes room from the key
// line's hints, so the line is drawn again when one shows and when it
// goes: a hint the toast leaves no room for goes whole, and comes back
// with the room.
//
//   slk.toast(text, kind)  shows text the same way (the command line's
//                          answers); kind 'refused' or 'failed' marks it
//                          as a note under a message is marked
//   slk.untoast(text)      takes text away if it still shows: what it
//                          says is no longer so (a form it names closed);
//                          with no text, whatever shows (a drag starts)
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const shows = 4000;
  const el = document.createElement('span');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.hidden = true;
  const words = el.appendChild(document.createElement('span'));
  document.getElementById('keyline-right').prepend(el);

  // fit cuts the words at a word's end when the line is too narrow for
  // them all, as the banner's quotes are (the title keeps them whole).
  function fit() {
    const text = el.title;
    words.textContent = text;
    if (el.hidden || words.scrollWidth <= words.clientWidth) return;
    const w = text.split(' ');
    for (let n = w.length - 1; n > 0; n--) {
      words.textContent = `${w.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
      if (words.scrollWidth <= words.clientWidth) return;
    }
  }
  addEventListener('resize', fit);

  let timer = 0;
  function hide() {
    clearTimeout(timer);
    el.hidden = true;
    slk.keyline();
  }
  function toast(text, kind = '') {
    if (!text) return;
    el.dataset.kind = kind;
    el.title = text;
    el.hidden = false;
    fit();
    slk.keyline();
    clearTimeout(timer);
    timer = setTimeout(hide, shows);
  }

  // seen is the ids shown already; the first part only fills it, so a
  // page opened or reloaded does not say again what slk said before.
  let seen = null;
  slk.part('toasts', (html) => {
    const all = [...(html.firstElementChild?.children || [])].map((i) => ({ id: i.dataset.id, text: i.textContent }));
    if (!seen) {
      seen = new Set(all.map((t) => t.id));
      return;
    }
    const fresh = all.filter((t) => !seen.has(t.id));
    for (const t of fresh) seen.add(t.id);
    if (fresh.length) toast(fresh.at(-1).text);
  });
  slk.toast = toast;
  slk.untoast = (text) => {
    if (el.hidden || (text !== undefined && el.title !== text)) return;
    hide();
  };
})();

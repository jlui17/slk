// ---------- Notes under messages ----------

// notes says, under a message, why an action on it did nothing, until
// the next action on it: the message's element id -> { kind, text }.
const notes = new Map();
// note says text under message id, the one way a note comes, and returns
// it (notes.get(id) is it while nothing else was said there since). A
// note under a message on screen is scrolled into view once what drew it
// is done (the edit's box goes in above its note after this): one drawn
// under the box or below the fold is never seen.
function note(id, kind, text) {
  const n = { kind, text };
  notes.set(id, n);
  redraw();
  queueMicrotask(() => {
    const p = document.getElementById(id)?.querySelector(':scope > .main > .note');
    const stream = p?.closest('.stream');
    if (!stream || notes.get(id) !== n) return;
    const s = stream.getBoundingClientRect();
    const m = p.closest('article.msg').getBoundingClientRect();
    if (m.bottom > s.top && m.top < s.bottom) slk.ownScroll(p, (e) => e.scrollIntoView({ block: 'nearest' }));
  });
  return n;
}
function redraw() {
  noteMark.apply();
}
// slk.retag brings the words a script of the page puts beside messages'
// names (cls marks them as its own) up to date: want is, for each message
// element, its words and their class. A word that stays stays in the
// page; the line a run's later message gets for them goes with its last.
slk.retag = (cls, want) => {
  const kept = new Map(); // message -> the words it kept
  for (const t of document.querySelectorAll(`span.tag.${cls}`)) {
    const m = t.closest('article.msg');
    const k = kept.get(m) || new Set();
    if ((want.get(m) || []).some(([w]) => w === t.textContent) && !k.has(t.textContent)) {
      kept.set(m, k.add(t.textContent));
      continue;
    }
    const who = t.parentElement;
    t.remove();
    if (who.matches(`.who.${cls}`) && !who.children.length) who.remove();
  }
  for (const [m, words] of want) {
    for (const [word, wcls] of words) {
      if (kept.get(m)?.has(word)) continue;
      const main = m.querySelector(':scope > .main');
      let who = main.querySelector(':scope > .who');
      if (!who) {
        who = document.createElement('div');
        who.className = `who ${cls}`;
        main.prepend(who);
      }
      const t = document.createElement('span');
      t.className = `tag ${wcls} ${cls}`;
      t.textContent = word;
      who.append(t);
    }
  }
};
// A note stays in the page while it is still the one said there: taken
// off around slk's redraw, the stream's content was shorter for a moment
// (a stream near its bottom pulled up) and what his button was on left.
const noteMark = {
  clear() {},
  apply() {
    for (const el of document.querySelectorAll('.msg > .main > .note')) {
      const n = notes.get(el.closest('article.msg').id);
      if (!n || el.dataset.kind !== n.kind || el.textContent !== n.text) el.remove();
    }
    for (const [id, n] of notes) {
      const main = document.getElementById(id)?.querySelector(':scope > .main');
      if (!main || main.querySelector(':scope > .note')) continue;
      const p = document.createElement('p');
      p.className = 'note';
      p.dataset.kind = n.kind;
      p.setAttribute('role', 'status');
      p.textContent = n.text;
      main.append(p);
    }
  },
};
slk.marks.push(noteMark);


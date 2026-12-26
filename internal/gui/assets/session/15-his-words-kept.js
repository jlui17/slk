  // typed is what he wrote in each thread's box and has not sent, by
  // workspace and thread (boxKey); boxFor is the thread whose words the
  // box holds. The box holds the open thread's words: its panel hidden
  // and shown again, another thread's panel and back, a reload
  // (sessionStorage keeps typed where the browser lets it) lose none of
  // them. Only a send empties it. keep stores a thread's words, or
  // forgets them when there are none; a write the storage refuses (it is
  // full) takes the stored copy away, so a reload never brings back
  // words he sent since. boxChanged follows each change of the box's
  // words, his (input) or the page's own (a send empties it, a refusal
  // gives the words back): typed has them, and the box's button says
  // what Enter does with them now.
  const typedKey = 'slk.session.typed';
  const typed = new Map();
  try {
    for (const [k, text] of JSON.parse(sessionStorage.getItem(typedKey)) || []) typed.set(k, text);
  } catch {
    // A page with no storage keeps them until a reload.
  }
  // The new session's panel over a stopped one has a box of its own
  // (" new"): words he wrote for a new session are never in the stopped
  // session's box, where Enter would send them to that session, and
  // stand in their own box again when he shows the new panel again.
  const boxKey = () => (key() ? `${root.dataset.team || ''} ${key()}${newPart() ? ' new' : ''}` : '');
  let boxFor = '';
  function keep(k, text) {
    if (text) typed.set(k, text);
    else typed.delete(k);
    try {
      sessionStorage.setItem(typedKey, JSON.stringify([...typed]));
    } catch {
      try {
        sessionStorage.removeItem(typedKey);
      } catch {
        // No storage, as above.
      }
    }
  }
  function boxChanged() {
    if (boxFor) keep(boxFor, field.value);
    drawPrimary(false);
    fitFollow();
  }
  // The follow starts a session with no message of his, so it shows only
  // over an empty box: while the box holds any text it is not shown and
  // takes no press, and its place is kept, so nothing moves as he types
  // (session.css, .sp-away). The class is the page's, on the element slk
  // drew: no part of its drawing (slk.keyed).
  const followBtn = () => cardSlot.querySelector('[data-action="start-session"][data-start="follow"]');
  const followShown = () => !!followBtn() && !field.value && visible(followBtn());
  function fitFollow() {
    const b = followBtn();
    if (!b || b.classList.contains('sp-away') === !!field.value) return;
    b.classList.toggle('sp-away', !!field.value);
    slk.keyline();
  }


// The switch to slk's terminal: Alt+W, or the Terminal button at the key
// line's right, asks slk to have herdr fill its tab with slk's terminal,
// with the cursor in it. alt+w in slk comes back to the page. The page
// and the terminal stay open; only what herdr shows changes.
//
// Alt+W is the one page key that acts while a layer is open or a field
// has the cursor (page.js hands it here ahead of every layer): it leaves
// the layer, the cursor and what is typed exactly as they were, so the
// page is as it was when it shows again. The button shows only while
// slk runs in herdr and the page has a pane there (the pane-switch
// part); in a browser elsewhere it says, when pressed, that the tab is
// not on screen.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const label = 'Terminal';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'switch';
  button.title = "Show slk's terminal full size in herdr";
  button.append(slk.keyCap('Alt+W'), ` ${label}`);
  // A press keeps the cursor where it is: in a box, the box keeps it.
  button.addEventListener('mousedown', (e) => e.preventDefault());
  button.addEventListener('click', () => show());

  // The button is in the key line only while slk has a terminal to show;
  // it sits just before "? All keys", which stays the line's last, with
  // anything else of the line's right side (toasts.js) before it.
  slk.part('pane-switch', (html) => {
    if (html.firstElementChild?.dataset.terminal) document.getElementById('keyline-right').lastElementChild.before(button);
    else button.remove();
    slk.keyline();
  });

  // A line under each column's header, after the lines already there:
  // why the terminal did not show.
  const notes = ['chan-head', 'head'].map((id) => {
    const p = document.createElement('p');
    p.className = 'note head-note switch-note';
    p.setAttribute('role', 'status');
    let at = document.getElementById(id);
    while (at.nextElementSibling?.classList.contains('head-note')) at = at.nextElementSibling;
    at.after(p);
    return p;
  });
  let saying = 0;
  function say(text, kind) {
    for (const n of notes) n.textContent = '';
    clearTimeout(saying);
    if (!text) return;
    const shows = (el) => !!el && el.getClientRects().length > 0;
    const n = (slk.col?.id === 'thread' && shows(document.getElementById('head'))) || !shows(document.getElementById('col-chan')) ? notes[1] : notes[0];
    n.textContent = text;
    n.dataset.kind = kind;
    saying = setTimeout(() => say(''), 6000);
  }

  // show asks for the terminal by name, never "the other side", so a
  // press that lands late cannot switch back.
  async function show() {
    const id = newID();
    say('');
    const res = await slk.post({ type: 'show-pane', id, pane: 'terminal' });
    if (res?.status !== 202) {
      say(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
      return;
    }
    slk.track(id, (state, reason) => {
      if (state === 'refused' || state === 'failed') say(reason, state);
    });
  }

  // Alt+W: on a Mac, Option+W types "∑", so the key is known by its
  // place on the keyboard (code) as well as by its letter.
  slk.switchKey = (e) => {
    if (e.isComposing || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.code !== 'KeyW' && e.key.toLowerCase() !== 'w') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    show();
  };
  // Listed in All keys and in the list of actions, which runs it; page.js
  // hands the key to slk.switchKey.
  slk.key('Alt+W', show, { label: "Show slk's terminal full size", group: 'Move' });
})();

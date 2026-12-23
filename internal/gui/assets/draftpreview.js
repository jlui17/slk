// The draft preview, as slk's Ctrl+R in its message box: Ctrl+R in a
// box, or the box's Preview button, shows above the box what its text
// will look like once sent, and again hides it. While it shows it
// follows the text. slk draws it (draft-preview, threadpage_draftpreview_fork.go):
// the text converted as a send converts it and drawn by the renderer
// that draws every message; a slash command, a caption sent with files
// and an empty box get slk's note instead. It is each box's own: the
// terminal's preview stays as it was.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const eye = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>';
  // asked counts every ask of the page's, so an answer says which box and
  // which text it is for.
  let asked = 0;
  const boxes = [];

  function ask(b) {
    clearTimeout(b.timer);
    if (!b.to) return;
    b.seq = ++asked;
    slk.post({ type: 'draft-preview', id: newID(), team: b.to.team, channel: b.to.channel, thread: b.to.ts, message: '', seq: b.seq, text: b.api.area.value });
  }
  function toggle(b) {
    b.on = !b.on;
    b.btn.setAttribute('aria-pressed', String(b.on));
    b.btn.classList.toggle('on', b.on);
    b.panel.hidden = !b.on;
    b.body.replaceChildren();
    if (b.on) ask(b);
  }

  for (const api of slk.boxes) {
    const shell = api.dock.querySelector('.box');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tool dp-tool';
    btn.title = 'Preview the draft   Ctrl+R';
    btn.setAttribute('aria-label', 'Preview the draft');
    btn.setAttribute('aria-pressed', 'false');
    btn.innerHTML = eye;
    const tools = shell.querySelector('.tools');
    tools.insertBefore(btn, tools.querySelector(':scope > .also'));
    const panel = document.createElement('div');
    panel.className = 'dpreview';
    panel.hidden = true;
    panel.innerHTML = '<p class="dp-title">Draft preview <kbd>Ctrl+R</kbd></p><div class="dp-in"></div>';
    shell.before(panel);
    const b = { api, btn, panel, body: panel.querySelector('.dp-in'), on: false, to: null, seq: 0, timer: 0 };
    boxes.push(b);

    // The button leaves the cursor in the box, as the box's other tools.
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => toggle(b));
    api.area.addEventListener('keydown', (e) => {
      if (e.isComposing || keyName(e) !== 'Ctrl+R' || e.metaKey || e.altKey) return;
      e.preventDefault(); // the browser's reload
      e.stopPropagation();
      toggle(b);
    });
    api.area.addEventListener('input', () => {
      if (!b.on) return;
      clearTimeout(b.timer);
      b.timer = setTimeout(() => ask(b), 120);
    });
    // Text the page puts in the box raises no input event.
    api.ext.changes.push(() => {
      if (b.on) ask(b);
    });
    // A box that moves to another thread or conversation asks again.
    api.ext.parts.push((html, to) => {
      const was = b.to?.key;
      b.to = to;
      if (b.on && to && to.key !== was) ask(b);
    });
  }

  // All keys lists Ctrl+R among the box's keys; the key line keeps the
  // box's own.
  slk.mode({ active: () => false, group: 'Write', hints: () => [], all: () => [{ keys: ['Ctrl+R'], label: 'Show or hide the draft preview (in a box)' }] });

  slk.part('draft-preview', (html) => {
    const root = html.firstElementChild;
    const b = root && boxes.find((x) => x.on && x.seq === Number(root.dataset.seq));
    if (b) b.body.replaceChildren(...root.childNodes);
  });
})();

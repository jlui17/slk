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
  // asked counts every ask of the page's, so an answer says which text
  // it is for. It starts at a number of this page's own: slk has one
  // preview part for every page that reads, and another page's answer
  // names an ask this page never made.
  const first = Math.floor(Math.random() * 2 ** 31) * 2 ** 20;
  let asked = first;
  const boxes = [];
  // asks holds each ask that waits for its answer, by its number:
  // { key, end }. One text is asked once at a time (same).
  const asks = new Map();
  const same = new Map();
  function answer(seq, html) {
    const a = asks.get(seq);
    if (!a) return;
    asks.delete(seq);
    same.delete(a.key);
    clearTimeout(a.timer);
    a.end(html);
  }

  // slk.readsAs asks slk how text will read once sent from the box at
  // to ({ team, channel, ts }), or once saved as an edit there (edited:
  // with its edited mark). It resolves with the body's HTML as the
  // renderer that draws every message draws it, or with null: slk draws
  // none (a slash command, a caption sent with files, no text), slk
  // answered a newer ask instead, or no answer came in askWait. The ask
  // reads: it changes nothing of slk's, and asks Slack nothing.
  const askWait = 2000;
  slk.readsAs = (to, text, edited = false) => {
    const key = [to.team, to.channel, to.ts, edited, text].join('\n');
    if (same.has(key)) return same.get(key);
    const seq = ++asked;
    const got = new Promise((end) => asks.set(seq, { key, end, timer: setTimeout(() => answer(seq, null), askWait) }));
    same.set(key, got);
    slk.post({ type: 'draft-preview', id: newID(), team: to.team, channel: to.channel, thread: to.ts, message: '', seq, text, ...(edited ? { edited: true } : {}) })
      .then((res) => res?.status !== 202 && answer(seq, null));
    return got;
  };

  // ask shows b's text in its preview: slk's body, or its note.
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
    // Over the line that says why a send failed (box.js), which stands
    // directly over the box.
    (shell.previousElementSibling?.matches('.box-said') ? shell.previousElementSibling : shell).before(panel);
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
    const seq = Number(root?.dataset.seq);
    // slk answers its newest ask: an older one of this page's that still
    // waits was overtaken, and gets none.
    if (seq > first && seq <= asked) for (const n of [...asks.keys()]) if (n < seq) answer(n, null);
    answer(seq, root?.querySelector(':scope > .body')?.innerHTML ?? null);
    const b = root && boxes.find((x) => x.on && x.seq === seq);
    if (b) b.body.replaceChildren(...root.childNodes);
  });
})();

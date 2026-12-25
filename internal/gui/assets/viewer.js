// The image viewer: a message's image at full size over the page, as
// slk's v and a click on an image open its preview. v on the selected
// message opens its first image, a click on an image opens that one.
// The keys are the preview's: h or ← and l or → step through the
// message's images (round from the last to the first), Esc or q closes,
// d downloads the image's file through slk. Every other key waits until
// it closes. The full-size image is the one slk's preview would pick
// (data-full); one that does not load shows the message's own.
(() => {
  const view = document.createElement('div');
  view.className = 'viewer';
  view.hidden = true;
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-modal', 'true');
  view.innerHTML = '<div class="vbar"><span class="vname"></span><span class="vcount"></span>'
    + '<button type="button" class="btn vdl">Download <kbd>d</kbd></button>'
    + '<button type="button" class="btn vclose">Close <kbd>Esc</kbd></button></div>'
    + '<div class="vstage"><button type="button" class="vstep vprev" aria-label="Previous image"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg></button>'
    + '<img alt=""><button type="button" class="vstep vnext" aria-label="Next image"><svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3 5 5-5 5"/></svg></button></div>';
  document.body.append(view);
  const img = view.querySelector('img');
  const name = view.querySelector('.vname');
  const count = view.querySelector('.vcount');
  const dl = view.querySelector('.vdl');

  // shown is the open viewer: { list, i, back }: the message's images,
  // each { full, thumb, name, file }, the one shown, and where the focus
  // was. null when closed.
  let shown = null;

  const images = (msg) => [...msg.el.querySelectorAll('img[data-full]')];

  function open(msg, el, back = document.activeElement) {
    const els = images(msg);
    if (!els.length) return;
    shown = {
      list: els.map((x) => ({ full: x.dataset.full, thumb: x.getAttribute('src'), name: x.alt, file: x.dataset.file || '' })),
      i: Math.max(0, els.indexOf(el)),
      back,
    };
    view.hidden = false;
    draw();
    slk.cursor(view.querySelector('.vclose'));
    slk.keyline();
  }

  function close() {
    if (!shown) return;
    const back = shown.back;
    shown = null;
    view.hidden = true;
    img.removeAttribute('src');
    // Back through slk.cursor, which declares where his keys go (page.js).
    // Opened from the body (a message selected), its own Close button lets
    // go of the cursor now, inside his act: the browser would move it off
    // the hidden button only at its next frame, after his act was judged,
    // and that move would read as slk's.
    if (back && back !== document.body && !slk.cursor(back)) slk.ownScroll(back, (b) => b.focus?.());
    else if ((!back || back === document.body) && view.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
  }

  // download saves the shown image's file through slk.
  function download() {
    const it = shown?.list[shown.i];
    if (!it?.file) return;
    const a = document.createElement('a');
    a.href = `file/${it.file}`;
    a.download = it.name;
    a.click();
  }
  dl.addEventListener('click', download);

  function step(d) {
    if (!shown || shown.list.length < 2) return;
    shown.i = (shown.i + d + shown.list.length) % shown.list.length;
    draw();
  }

  function draw() {
    const it = shown.list[shown.i];
    img.onerror = () => {
      img.onerror = null;
      img.src = it.thumb;
    };
    img.src = `img/${it.full}`;
    img.alt = it.name;
    name.textContent = it.name;
    count.textContent = shown.list.length > 1 ? `${shown.i + 1} of ${shown.list.length}` : '';
    dl.hidden = !it.file;
    view.classList.toggle('one', shown.list.length < 2);
  }

  slk.action({
    name: 'view-image',
    label: 'View image',
    key: 'v',
    order: 73,
    group: 'On the selected message',
    applies: (msg) => !!msg && !msg.pending && images(msg).length > 0,
    run: (msg) => open(msg, null),
  });
  // A press on an image takes the focus from the box before its click
  // opens the viewer: the focus it had is where Esc returns it.
  let pressedFrom = null;
  document.addEventListener('pointerdown', () => { pressedFrom = document.activeElement; }, true);
  for (const col of document.querySelectorAll('.stream-in')) col.addEventListener('click', (e) => {
    const el = e.target.closest('img[data-full]');
    const msg = el && slk.message(el.closest('article.msg'));
    if (msg) open(msg, el, pressedFrom);
  });
  view.querySelector('.vclose').addEventListener('click', close);
  view.querySelector('.vprev').addEventListener('click', () => step(-1));
  view.querySelector('.vnext').addEventListener('click', () => step(1));
  // A click on the dark around the image closes it.
  view.addEventListener('click', (e) => {
    if (e.target === view || e.target.classList.contains('vstage')) close();
  });

  // Every key is the viewer's while it is open, as slk's preview takes
  // every key, Ctrl's too: nothing under it hears one. Tab still moves
  // between its buttons, and Enter presses the one it is on.
  const layer = slk.layer({
    name: 'viewer', label: 'the image viewer',
    rank: slk.rank.viewer,
    open: () => !!shown,
    el: () => view,
    repeats: ['h', 'l'], // they step through the images, held too
    mode: {
      group: 'Image viewer',
      active: () => !!shown,
      hints: () => [
        ...(!shown || shown.list.length > 1 ? [{ keys: ['←', '→', 'h', 'l'], label: 'Previous, next' }] : []),
        ...(!shown || !dl.hidden ? [{ keys: ['d'], label: 'Download', run: download }] : []),
        { keys: ['Esc'], label: 'Close', run: close },
      ],
    },
  });
  slk.mode(layer.mode);
  addEventListener('keydown', (e) => {
    // Tab goes on to the layers' trap (page.js), which keeps it here.
    if (slk.top() !== layer || e.isComposing || e.metaKey || e.key === 'Tab') return;
    e.stopImmediatePropagation();
    if (e.key === 'Enter' && view.contains(document.activeElement)) return;
    e.preventDefault();
    if (e.ctrlKey || e.altKey) return;
    ({
      Escape: close, q: close,
      h: () => step(-1), ArrowLeft: () => step(-1),
      l: () => step(1), ArrowRight: () => step(1),
      d: download,
    })[e.key]?.();
  }, true);
})();

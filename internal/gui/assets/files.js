// Files: a box's attachments, a message's downloads, and images slk
// holds back.
//
// A box takes files from its Attach button (a file picker), from a paste
// of an image or a file, and from a file dropped on its column, each
// where the browser offers it. Each file goes to slk on its own request
// (POST upload, the bytes as application/octet-stream) and into slk's
// own message box for the thread or conversation, as a file pasted in
// the terminal does: the box part brings slk's files back, so both boxes
// show the same files. A file shows as a chip over the text, with its
// name and size and a button that takes it out; one on its way says how
// far it is, and one slk refused says why. Send names the files it sends
// (an upload cannot be taken back) and slk sends only those, through its
// own upload; the box keeps text and files, muted, until Slack has them,
// and says how many went.
//
// d downloads the selected message's file through slk (with several, the
// keyboard goes to them); a click on a file does too. I asks, under the
// message, to load the images slk's image_loading holds back, as slk's I
// asks, and so does a held image's Load button.
(() => {
  const MAX = 10 << 20; // as slk's terminal (gui.MaxFileBytes)
  const MOST = 10; // files in one message (pageMaxFiles)
  const PAGE = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 1.5h6l3 3v10h-9z"/><path d="M9.5 1.5v3h3"/></svg>';
  const PICTURE = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><circle cx="5.5" cy="6.25" r="1.25"/><path d="m2.5 12 3.5-3.5 2.5 2.5 2-2 3 3"/></svg>';
  const CLIP = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m13.2 7.4-5.5 5.5a3.2 3.2 0 0 1-4.6-4.6l5.6-5.6a2.1 2.1 0 0 1 3 3l-5.6 5.6a1.1 1.1 0 0 1-1.5-1.5l5.1-5.1"/></svg>';
  const CROSS = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/></svg>';

  // What the browser offers: a file picker, and dropped files. A paste
  // carries files where the browser hands them over, and nothing else.
  const probe = document.createElement('input');
  probe.type = 'file';
  const canPick = probe.type === 'file' && !probe.disabled;
  const canDrop = 'ondrop' in document.body && typeof DataTransfer !== 'undefined';

  // size is a file's size as slk's chips say it (gui.fileSize).
  function size(n) {
    if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
    if (n >= 1 << 10) return `${Math.floor(n / (1 << 10))} KB`;
    return `${n} B`;
  }
  const isPicture = (name) => /\.(png|jpe?g|gif|webp|heic|bmp|svg)$/i.test(name);
  const plural = (n, one) => (n === 1 ? `1 ${one}` : `${n} ${one}s`);

  // One upload at a time, in the order the files came: slk takes each
  // into its box in that order.
  const queue = [];
  let pumping = false;
  async function pump() {
    if (pumping) return;
    pumping = true;
    while (queue.length) {
      const [b, e] = queue.shift();
      await upload(b, e);
    }
    pumping = false;
  }

  // upload sends one file's bytes to slk, which puts it in its box, and
  // follows where that stands.
  function upload(b, e) {
    return new Promise((done) => {
      const q = new URLSearchParams({ id: e.id, team: e.to.team, channel: e.to.channel, thread: e.to.ts, name: e.name, 'place.process': e.place?.process ?? '', 'place.n': e.place?.n ?? '' });
      const x = new XMLHttpRequest();
      x.open('POST', `upload?${q}`);
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      x.upload.onprogress = (p) => {
        if (!p.lengthComputable) return;
        e.part = p.loaded / p.total;
        draw(b);
      };
      x.onload = () => {
        if (x.status === 202) {
          e.part = 1;
          slk.track(e.id, (state, reason) => {
            if (state === 'done') drop(b, e);
            // slk refused it for an old counter: nothing of it was sent,
            // so it keeps its bytes and its chip offers Retry.
            else if (state !== 'pending') fail(b, e, reason || `slk did not add ${e.name}.`, reason === movedReason);
          });
        } else fail(b, e, x.responseText.trim() || `slk did not add ${e.name}.`, x.status === 503);
        done();
      };
      x.onerror = () => {
        fail(b, e, `slk did not answer, so ${e.name} may not be in the box. Look at the box before you add it again.`);
        done();
      };
      x.send(e.file);
    });
  }

  function drop(b, e) {
    b.adding = b.adding.filter((x) => x !== e);
    draw(b);
  }

  // fail says on e's chip why slk did not add it. A file slk did not take
  // and may take again (keep: slk was too busy, 503, or had moved) keeps
  // its bytes, and its chip offers Retry.
  function fail(b, e, why, keep = false) {
    e.error = why;
    if (!keep) e.file = null;
    draw(b);
  }

  // retry sends e again, a new act of the reader's: a new id, and the
  // counter his choice names now. It still goes only to the box it was
  // added for (e.to), which slk refuses if it no longer shows it.
  function retry(b, e) {
    e.id = newID();
    e.place = slk.placeChosen();
    e.error = '';
    e.part = 0;
    queue.push([b, e]);
    draw(b);
    pump();
  }

  // pasteName names a pasted image as slk's terminal names one
  // ("slk-paste-2026-12-05-14-07-09.png"); a pasted file keeps its name.
  function pasteName(f) {
    if (f.name && f.name !== 'image.png') return f;
    const p = (n) => String(n).padStart(2, '0');
    const d = new Date();
    const stamp = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
    const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
    return new File([f], `slk-paste-${stamp}.${ext}`, { type: f.type });
  }

  // add takes files into box b: each goes to slk unless it is too big,
  // empty, or one too many, which its chip says.
  // add takes files for b's box: in the reader's act (a paste, a drop),
  // or with since, the ticket of the act that asked for them. Each keeps
  // the box's target it was added for, however long its upload waits.
  function add(b, files, since = null) {
    const to = b.to;
    if (!to || !b.api.ready() || !files.length || !slk.mayWrite('upload', since)) return;
    b.note = '';
    for (const f of files) {
      // slk's place counter the reader's choice names, as he adds it.
      const e = { id: newID(), place: slk.placeChosen(), key: to.key, to, name: f.name || 'file', size: f.size, part: 0, error: '', file: f };
      if (f.size > MAX) e.error = `${e.name} is over 10 MB, the most slk sends.`;
      else if (f.size === 0) e.error = `${e.name} is empty, so slk did not add it.`;
      else if (count(b) >= MOST) e.error = `A message takes ${MOST} files at most, so slk did not add ${e.name}.`;
      b.adding.push(e);
      if (!e.error) queue.push([b, e]);
    }
    draw(b);
    pump();
  }

  // count is how many files b's message would carry: slk's, and those on
  // their way.
  function count(b) {
    return b.files.length + b.adding.filter((e) => e.key === b.to?.key && !e.error).length;
  }

  // remove takes slk's file i out of its box.
  async function remove(b, i) {
    const f = b.files[i];
    if (!f || !b.to) return;
    b.note = '';
    const id = newID();
    const res = await slk.post({ type: 'detach', id, team: b.to.team, channel: b.to.channel, thread: b.to.ts, message: '', index: i, name: f.name, size: f.size });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') say(b, reason);
      });
      return;
    }
    say(b, res?.text || `slk did not answer. Look at the box before you take ${f.name} out again.`);
  }

  function say(b, why) {
    b.note = why;
    draw(b);
  }

  // chip is one file over the box's text.
  function chip(name, bytes, meta, kind, onRemove, onRetry) {
    const el = document.createElement('div');
    el.className = `fchip${kind ? ` ${kind}` : ''}`;
    el.innerHTML = isPicture(name) ? PICTURE : PAGE;
    const what = document.createElement('span');
    what.className = 'fwhat';
    const n = document.createElement('span');
    n.className = 'fname';
    n.textContent = name;
    n.title = name;
    const m = document.createElement('span');
    m.className = 'fmeta';
    m.textContent = meta || size(bytes);
    what.append(n, m);
    el.append(what);
    if (onRetry) {
      const r = document.createElement('button');
      r.type = 'button';
      r.className = 'fretry';
      r.textContent = 'Retry';
      r.addEventListener('click', onRetry);
      el.append(r);
    }
    if (onRemove) {
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'fx';
      x.innerHTML = CROSS;
      x.setAttribute('aria-label', `Remove ${name}`);
      x.title = 'Remove';
      x.addEventListener('click', onRemove);
      el.append(x);
    }
    return el;
  }

  // draw shows b's files: slk's, then those on their way or refused, with
  // how far slk's upload is while it sends them.
  function draw(b) {
    const key = b.to?.key;
    const mine = b.adding.filter((e) => e.key === key);
    // Drawn again only when it changed: a chip redrawn under a press
    // would lose the click.
    const drawn = JSON.stringify([b.uploading, b.files, mine.map((e) => [e.name, e.size, e.error, Math.round(e.part * 100)]), b.note]);
    if (drawn === b.drawn) return b.api.ext.look();
    b.drawn = drawn;
    const kids = [];
    if (b.uploading) {
      const s = document.createElement('p');
      s.className = 'fstatus';
      s.textContent = `Sending to Slack: ${b.uploading.sent} of ${plural(b.uploading.of, 'file')} done`;
      kids.push(s);
    }
    b.files.forEach((f, i) => {
      kids.push(chip(f.name, f.size, '', b.uploading ? 'sending' : '', b.uploading ? null : () => remove(b, i)));
    });
    for (const e of mine) {
      if (e.error) kids.push(chip(e.name, e.size, e.error, 'bad', () => drop(b, e), e.file ? () => retry(b, e) : null));
      else kids.push(chip(e.name, e.size, `Adding ${Math.round(e.part * 100)}%`, 'adding', null));
    }
    b.chips.replaceChildren(...kids);
    b.chips.hidden = !kids.length;
    b.fnote.textContent = b.note;
    b.fnote.dataset.kind = b.note ? 'failed' : '';
    b.api.ext.look();
  }

  for (const api of slk.boxes) {
    const shell = api.dock.querySelector('.box');
    const chips = document.createElement('div');
    chips.className = 'fchips';
    chips.hidden = true;
    shell.prepend(chips);
    // A press on a chip leaves the cursor where it is: the box opens when
    // it takes the cursor and closes when it loses it, which would move
    // the chip from under the press.
    chips.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
    });
    const fnote = document.createElement('p');
    fnote.className = 'note fnote';
    fnote.setAttribute('role', 'status');
    // After the box's own note (the dock's first note is the line over
    // the box).
    api.note.after(fnote);
    // b is the box's files: to, where it sends; files, slk's files for it;
    // uploading, { sent, of } while slk uploads them; adding, files on
    // their way or refused, each { id, key, to, name, size, part, error,
    // file }; note, why the last removal did nothing.
    const b = { api, shell, chips, fnote, to: null, files: [], uploading: null, adding: [], note: '' };

    api.ext.files = () => b.files;
    api.ext.adding = () => (b.adding.some((e) => e.key === b.to?.key && !e.error) ? 'Wait until every file is in the box, then send.' : '');
    api.ext.parts.push((html, to) => {
      const root = html.firstElementChild;
      if (to?.key !== b.to?.key) b.note = '';
      b.to = to;
      b.files = to && root ? [...root.querySelectorAll(':scope > i')].map((i) => ({ name: i.dataset.name, size: Number(i.dataset.size) })) : [];
      const up = to && root?.querySelector(':scope > b');
      b.uploading = up ? { sent: Number(up.dataset.sent), of: Number(up.dataset.of) } : null;
      draw(b);
    });

    if (canPick) {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.hidden = true;
      api.dock.append(input);
      // The file dialog gives its files back after the act that opened it
      // ended: they go only on that act's ticket, and only to the box's
      // target as it was then. If slk moved the box meanwhile, nothing goes
      // anywhere, and the box says so.
      let picking = null;
      input.addEventListener('change', () => {
        const files = [...input.files];
        const ticket = picking;
        picking = null;
        input.value = '';
        if (!slk.inAct() && (!ticket || ticket.acted())) {
          b.note = 'The conversation changed while you picked. Nothing was attached: attach the file again.';
          draw(b);
          return;
        }
        add(b, files, ticket);
      });
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tool';
      button.dataset.attach = '';
      button.setAttribute('aria-label', 'Attach a file');
      button.title = 'Attach a file';
      button.innerHTML = CLIP;
      api.dock.querySelector('.tool[data-list="mention"]').after(button);
      button.addEventListener('click', () => {
        if (!api.ready()) return;
        picking = slk.ticket(button, () => b.to?.key || '');
        input.click();
      });
    }

    // A paste that carries files attaches them, as slk's Ctrl+V attaches
    // an image before it pastes text.
    api.area.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (!files.length) return;
      e.preventDefault();
      add(b, files.map(pasteName));
    });

    // A file dropped anywhere on the box's column goes in its box.
    if (canDrop) {
      const col = api.dock.closest('.col');
      const over = (e) => [...(e.dataTransfer?.types || [])].includes('Files') && api.ready();
      col.addEventListener('dragover', (e) => {
        if (!over(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        shell.classList.add('dropping');
      });
      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) shell.classList.remove('dropping');
      });
      col.addEventListener('drop', (e) => {
        shell.classList.remove('dropping');
        if (!over(e)) return;
        e.preventDefault();
        add(b, [...e.dataTransfer.files]);
      });
    }
  }

  // A file dropped anywhere else is refused, not opened in place of the
  // page.
  addEventListener('dragover', (e) => {
    if (e.defaultPrevented || ![...(e.dataTransfer?.types || [])].includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  });
  addEventListener('drop', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault();
  });

  // ---------- Downloads ----------

  slk.action({
    name: 'download',
    label: 'Download',
    key: 'd',
    order: 72,
    group: 'On the selected message',
    applies: (msg) => !!msg && !msg.pending && !!msg.el.querySelector('a.dl'),
    run: (msg) => {
      const links = msg.el.querySelectorAll('a.dl');
      if (links.length === 1) links[0].click();
      else slk.cursor(links[0]);
    },
  });
  // With the keyboard on a message's files, as slk's file picker.
  slk.mode({
    active: () => !!document.activeElement?.matches('a.dl'),
    hints: () => [
      { keys: ['Tab'], label: 'Next' },
      { keys: ['↵'], label: 'Download' },
      { keys: ['Esc'], label: 'Back', run: () => document.activeElement.blur() },
    ],
  });
  document.addEventListener('keydown', (e) => {
    if (slk.top()) return;
    if (e.key === 'Escape' && document.activeElement?.matches('a.dl')) {
      e.preventDefault();
      e.stopPropagation();
      document.activeElement.blur();
      slk.keyline();
    }
  }, true);

  // ---------- Images slk holds back ----------

  // The question, made once and put under the message it asks about.
  const el = document.createElement('div');
  el.className = 'notice ask-load';
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-label', 'Load images?');
  el.innerHTML = `${PICTURE}<span class="txt"><b>Load images?</b> <span class="what"></span></span>`
    + '<span class="do"><button type="button" class="btn main yes">Load <kbd>↵</kbd></button>'
    + '<button type="button" class="btn trust"></button>'
    + '<button type="button" class="btn no">Cancel <kbd>Esc</kbd></button></span>';
  const yes = el.querySelector('.yes');
  const trust = el.querySelector('.trust');
  const no = el.querySelector('.no');
  const ask = slk.ask.kind('load-images');

  const heldIn = (msg) => [...msg.el.querySelectorAll('[data-held="ask"]')];
  // named is what a question about held names: the images, by their
  // keys, and their hosts.
  const named = (held) => ({ images: [...new Set(held.map((e) => e.dataset.image))].sort(), hosts: [...new Set(held.map((e) => e.dataset.host))].sort() });
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

  // askLoad asks about msg's held images in slk's words, as slk's prompt
  // does: y or Enter loads, a trusts, anything else cancels. The answer
  // names the images and hosts the question showed, as slk's prompt binds
  // them when it opens, and the question ends when they change.
  function askLoad(msg) {
    const held = heldIn(msg);
    if (!held.length) return;
    const names = named(held);
    const { hosts } = names;
    let what = `${plural(held.length, 'image')} from ${hosts.join(', ')}.`;
    if (held.some((e) => e.dataset.external)) what += ' Not hosted by Slack: loading tells that server your IP address and when you read this.';
    el.querySelector('.what').textContent = what;
    trust.textContent = hosts.length > 1 ? 'Trust these hosts this session' : 'Trust this host this session';
    trust.insertAdjacentHTML('beforeend', ' <kbd>a</kbd>');
    notes.delete(msg.id);
    redraw();
    ask({
      msg, el, focus: yes,
      selected: () => { const now = slk.find(msg); return !!now && same(named(heldIn(now)), names); },
      answers: [
        { key: 'y', label: 'Load', button: yes, sends: 'load-images', run: () => load(msg, false, names) },
        { key: 'a', label: 'Trust host', button: trust, sends: 'load-images', run: () => load(msg, true, names) },
      ],
      dismiss: { label: 'Cancel', button: no },
    });
  }

  function load(msg, trusted, names) {
    slk.act({ name: 'load-images', label: 'Load images of' }, msg, { trust: trusted, ...names });
  }

  slk.action({
    name: 'load-images',
    label: 'Load images…', // it asks first
    hint: 'Load images',
    key: 'I',
    order: 74,
    group: 'On the selected message',
    applies: (msg) => !!msg && !msg.pending && heldIn(msg).length > 0,
    run: askLoad,
  });
  // The Load button on a message selects it and asks.
  for (const col of document.querySelectorAll('.stream-in')) col.addEventListener('click', (e) => {
    const button = e.target.closest('.held-load');
    const m = button?.closest('article.msg');
    if (!m) return;
    select(m);
    askLoad(slk.message(m));
  });
})();

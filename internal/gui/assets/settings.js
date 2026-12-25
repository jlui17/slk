// Settings: one panel over the page, opened with `,` or the Settings row
// at the foot of the pinned sidebar. It lists what the reader can change
// (slk's list of settings, internal/settings, as GET settings gives it):
// each row shows the value in effect, and says why whenever that is not
// the built-in default: "Changed" with Reset (his own choice), "Set in
// config.toml.", a restart that is still due, or a saved value that is
// gone. The Mode's row (Light, Dark, or as the system is set) is first,
// then the theme picker: a picture of the page in each theme's colours,
// Built-in over Custom, with Add (a theme file) and Remove
// (docs/fork.md, "Settings").
//
// A choice is written at once and shows at once: the page takes the new
// look or theme as the key is pressed, slk saves it, and a write slk
// refuses or cannot make puts the old value back. What went wrong is
// said in the panel, under the row or the hint it is about, as "!" in
// an amber circle and the reason, whole and in view, until his next
// key. The page decides nothing about a value or a theme file: slk
// checks every write and every file. The page reads the settings again
// when Settings opens, after each write, and when the window gets the
// focus, which is how a change made in another slk or another page shows.
//
// Keys: j and k (or the arrows) move between rows, and h and l between
// the tiles of a row of themes; Enter or Space chooses the theme, or the
// row's next value; r resets a changed row; a adds a theme and D removes
// the custom theme, or the broken file, the cursor is on, after asking;
// g g and G go to the first and the last, and the sheet to its true end
// with them; Esc closes. The key line shows the keys that do something
// where the cursor is, the cursor's own first: the line drops from its
// end what does not fit. Enter on a row is named by what it does
// ("Change", "Change to Light"), never by a bare value. No key reaches
// anything under the panel.
//
// What the keys act on stays what the reader last saw (page.js, the
// keys' place): a stop is named by its setting, theme or file, never by
// words that change, and the cursor moves only in his own act or in the
// commit that settles his request (a theme added or removed). Reset and
// Remove show their key (r, D) on the cursor's row only, where the key
// acts. They come and go with slk's answers: slk's answer to his write
// carries the row as it is now (Outcome.Made), so Reset comes in the
// commit that settles his request; one that comes with another slk's
// change takes a key that did nothing (the layer says
// lettersArriveLater, and swallows every key it does not claim).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const cap = (key) => make('kbd', '', key);
  const SLIDERS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5h5M11.5 4.5h2M2.5 11.5h2M8.5 11.5h5"/><circle cx="9.5" cy="4.5" r="1.75"/><circle cx="6.5" cy="11.5" r="1.75"/></svg>';
  const CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';
  const WARN = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5 14 13H2z"/><path d="M8 6.6v2.9M8 11.3h.01"/></svg>';
  const CHEVRON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg>'; // the sidebar's (pinned.go)
  const modeKey = 'page.mode';
  const themeKey = 'page.theme';
  const lookKey = 'page.look';
  const across = 3; // tiles in a row of themes, at every width (settings.css)
  const brokenShown = 3; // broken files named before the fold

  // ---------- What the settings are ----------

  // list is the settings as slk last gave them: none until its first
  // answer, when what the page's files read is on the root already, as
  // slk wrote it serving the page (settings.go, withSettings).
  let list = [];
  // failed is slk's sentence when its cache did not answer: the settings
  // shown are then not what he changed (GET settings, failed).
  let failed = '';
  const setting = (key) => list.find((s) => s.key === key) || null;
  const value = (key) => setting(key)?.value;
  // refused is why the last write of a setting was not made, or why Enter
  // did nothing on its row, by the setting's key: said under the row
  // until his next key or press.
  const refused = new Map();

  // after is what a change of a setting takes beyond its attribute. A
  // look that changes takes things off the page (the slk look draws no
  // Claude Code panel), so what follows the page's parts is drawn again
  // at once: inside his act when the change is his, where a panel that
  // goes with his keys in it holds none. Left to the next commit, which
  // the write's own answer is, it held his keys as slk's doing.
  const after = {
    [lookKey]: () => {
      slk.themes.show(); // Default's appearance is the look's
      slk.redrawMarks();
    },
    [themeKey]: (id) => slk.themes.choose(id),
    [modeKey]: () => slk.themes.show(),
  };

  // show puts on the page what the settings say. A setting the page's
  // files read has its value on the root, under the attribute slk names
  // for it (attr; internal/settings, PageAttr): the page's styles and
  // files read it there, at first paint and after every change.
  function show() {
    for (const s of list) {
      if (!s.attr || root.getAttribute(s.attr) === s.value) continue;
      root.setAttribute(s.attr, s.value);
      after[s.key]?.(s.value);
    }
  }

  // refresh reads the settings from slk and shows them. What slk says to
  // a read that began before the last of his writes was answered may not
  // know that write: shown, it would put the older value back with no act
  // of his behind it. Such an answer is dropped, and the write reads again
  // once slk answered it (write).
  //
  // A read slk could not make (failed) lists what a reset gives, which
  // is not what he chose. Put on the root, those values would change
  // what the page does with no act of his. So a setting the root holds
  // stays as the root has it, in the list too (a later change of
  // another setting shows the whole list), under slk's sentence. One
  // that names a value for a read that failed takes that (onFailedRead,
  // internal/settings: when slk cannot say what Enter does, Enter does
  // not send), until a read slk can make says what he chose.
  let writing = 0; // his writes on their way
  let wrote = 0; // his writes slk answered
  async function refresh() {
    const at = wrote;
    const res = await fetch('settings', { cache: 'no-store' }).catch(() => null);
    const got = res?.ok ? await res.json().catch(() => null) : null;
    if (!got || writing || at !== wrote) return;
    list = got.settings;
    failed = got.failed || '';
    if (failed) for (const s of list) if (s.attr) s.value = s.onFailedRead ?? root.getAttribute(s.attr) ?? s.value;
    show();
    if (isOpen) draw();
  }

  // reread reads the themes and then the settings again: what another
  // slk, another page, or a file put into a themes folder changed. The
  // themes come first, so a theme chosen elsewhere is there to show.
  async function reread() {
    await slk.themes.load();
    await refresh();
  }

  // hold is what a setting reads as while its write is on its way: the
  // value he chose. Whether that is a change (it is none when it is what
  // Reset gives) slk says in its answer.
  function hold(key, v) {
    Object.assign(setting(key), { value: v, unavailable: '' });
    show();
    if (isOpen) draw();
  }

  // sent hears how a request slk took (202) went, as slk.track does. slk
  // keeps what it took in memory: one that starts again before it said
  // how the request went never will, and the page would wait for ever
  // (the Add button busy, a row never read again). So when the page
  // learns slk is another process, the request settles as 'lost': what
  // it asked for may or may not have been done.
  const waiting = new Map(); // request id -> { process, settle }
  function sent(id, settle) {
    waiting.set(id, { process: slk.process(), settle });
    slk.track(id, (state, reason, _copied, _lost, _blocks, made) => {
      if (state !== 'pending') waiting.delete(id);
      settle(state, reason, made);
    });
  }
  function settleLost() {
    const now = slk.process();
    for (const [id, w] of [...waiting]) {
      if (!now || !w.process || w.process === now) continue;
      waiting.delete(id);
      slk.tracked.delete(id);
      w.settle('lost');
    }
  }
  const lost = 'slk restarted before it answered.';

  // refuse says why under the setting's row, in view. With Settings
  // closed (Ctrl+E switches the look from anywhere) it is a toast.
  function refuse(key, why) {
    if (!isOpen) return void slk.toast(why, 'failed');
    refused.set(key, why);
    draw();
    const line = body.querySelector(`.st-row[data-key="${CSS.escape(key)}"] .st-refused`);
    if (line) slk.ownScroll(body, () => line.scrollIntoView({ block: 'nearest' }));
  }

  // write sends one of the two writes of a setting. When slk refuses it
  // or does not answer, it puts back what the page showed and says why
  // under the row. slk's answer to a write it made carries the row as it
  // is now, which shows in the commit that settles the request: Changed
  // and Reset come with his own request. Answered either way, the page
  // reads the settings again.
  async function write(action, key, was) {
    writing++;
    let open = true;
    const answered = (state, why, made) => {
      if (!open) return;
      open = false;
      writing--;
      wrote++;
      const s = setting(key);
      if (state === 'done') {
        let now = null;
        try {
          now = JSON.parse(made);
        } catch {
          // An slk that sends no row: it comes with the next read.
        }
        if (s && now?.key === key) Object.assign(s, now);
      } else if (state !== 'lost' && s) {
        Object.assign(s, was);
      }
      show();
      if (isOpen) draw();
      // A lost write may have been made: the read says which.
      if (state !== 'done') refuse(key, state === 'lost' ? `${lost} This is what it kept.` : why);
      refresh();
    };
    const id = newID();
    const res = await slk.post({ type: action, id, team: '', channel: '', thread: '', message: '', key, ...(action === 'set-setting' ? { value: value(key) } : {}) });
    if (res?.status !== 202) return answered('failed', res?.text || 'slk did not answer, so the setting was not saved.');
    sent(id, (state, reason, made) => {
      if (state === 'refused' || state === 'failed') answered(state, reason || 'slk did not save the setting.');
      else if (state === 'done' || state === 'lost') answered(state, '', made);
    });
  }

  // set makes v the setting's value, at once. One made before slk's
  // first answer is made when that is in: the page knows no setting
  // until then.
  function set(key, v) {
    const s = setting(key);
    if (!s) return void read.then(() => setting(key) && set(key, v));
    if (s.value === v && !s.unavailable) return;
    const was = { ...s };
    hold(key, v);
    write('set-setting', key, was);
  }

  // reset takes his change of the setting away. What the default is, slk
  // says in its answer: until then the row shows the value as it was.
  function reset(key) {
    const s = setting(key);
    if (!s || !resettable(s)) return;
    write('reset-setting', key, { ...s });
  }
  const resettable = (s) => s.source === 'override' || !!s.unavailable;

  // ---------- The panel ----------

  const shade = make('div', 'app-shade st-shade');
  shade.hidden = true;
  const panel = make('div', 'form-panel st-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'st-title');
  panel.tabIndex = -1;
  const head = make('div', 'st-head');
  const title = make('h2', 'st-title', 'Settings');
  title.id = 'st-title';
  const closeBtn = make('button', 'st-close', 'Close ');
  closeBtn.type = 'button';
  closeBtn.tabIndex = -1;
  closeBtn.append(cap('Esc'));
  head.append(title, closeBtn);
  const body = make('div', 'st-body');
  panel.append(head, body);
  shade.append(panel);
  document.body.append(shade);

  // The file dialog for Add: one .json file.
  const fileInput = make('input');
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.hidden = true;
  shade.append(fileInput);

  let isOpen = false;
  // said is what Add or Remove did not do, { file, text }: the file's
  // name and the rest of the sentence, shown under the Custom hint until
  // his next key.
  let said = null;
  // allBroken says the fold was opened.
  let allBroken = false;
  // drawn is what the rows and the tiles were built from: they are built
  // again only when it changes, so a control he is about to press is not
  // replaced under him.
  let drawn = '';

  // stops is everything the cursor can be on, in order: a theme's cell, a
  // broken file's line, the fold, and each row but the theme's.
  const stops = () => [...body.querySelectorAll('[data-stop]')];
  const kb = slk.rows('settings', stops, (el) => el.dataset.stop);
  // lines is the stops as the keys walk them: each row of themes is a
  // line of up to `across`, and everything else is a line of its own.
  function lines() {
    const out = [];
    for (const el of stops()) {
      const grid = el.closest('.st-tiles');
      const last = out.at(-1);
      if (grid && last?.grid === grid && last.els.length < across) last.els.push(el);
      else out.push({ grid, els: [el] });
    }
    return out;
  }
  // col is the column the cursor keeps as it moves down and up.
  let col = 0;
  function move(dy, dx) {
    const all = lines();
    if (!all.length) return;
    const el = kb.el();
    let y = all.findIndex((l) => l.els.includes(el));
    if (y < 0) {
      y = dy < 0 ? all.length - 1 : 0;
      col = 0;
    } else if (dx) {
      col = Math.max(0, Math.min(all[y].els.length - 1, all[y].els.indexOf(el) + dx));
    } else {
      if (all[y].els.length > 1) col = all[y].els.indexOf(el);
      y = Math.max(0, Math.min(all.length - 1, y + dy));
    }
    kb.set(all[y].els[Math.min(col, all[y].els.length - 1)]);
    mark();
  }
  // step is Tab: one stop on, in reading order.
  function step(d) {
    kb.move(d);
    col = 0;
    mark();
  }
  function ends(last) {
    const all = stops();
    if (!all.length) return;
    kb.set(last ? all.at(-1) : all[0]);
    col = 0;
    mark();
  }
  // mark draws the cursor and scrolls the list to it. A redraw with no
  // act of his behind it (draw) keeps the list where he scrolled it: a
  // list that went back to the cursor as slk's answer came would put
  // another tile under his click.
  function mark(scroll = true) {
    // The cursor is the stop's class alone: a tile that said it were
    // current would be another control each time the cursor came to it
    // (page.js, slk.identity), and Enter there would wait.
    const el = kb.mark();
    // Reset and Remove show their key where it acts: on the cursor's row.
    for (const k of body.querySelectorAll('kbd.st-key')) k.remove();
    const key = (on, letter) => {
      if (!on || on.hidden) return;
      const k = cap(letter);
      k.className = 'st-key';
      on.append(k);
    };
    key(el?.querySelector(':scope > .st-remove'), 'D');
    key(el?.matches('.st-fold') ? null : el?.closest('.st-row')?.querySelector('.st-reset'), 'r');
    key(el?.querySelector('.st-fold-edit'), 'e');
    key(el?.querySelector('.st-fold-remove'), 'D');
    if (el && scroll) {
      // The end of the broken files' list (its fold, and the line on the
      // files slk does not read) comes into view with a stop of the list
      // it fits in the sheet with: the fold's count and that line are
      // read together.
      const end = el.parentElement.classList.contains('st-brokens') ? el.parentElement.lastElementChild : null;
      if (end && end !== el && end.getBoundingClientRect().bottom - el.getBoundingClientRect().top <= body.clientHeight - 24) slk.ownScroll(body, () => end.scrollIntoView({ block: 'nearest' }));
      slk.ownScroll(body, () => el.scrollIntoView({ block: 'nearest' }));
      // The first and the last stop take the sheet to its true end: the
      // section's heading over the first, the sheet's own padding under
      // the last, which "nearest" leaves out of view.
      const all = stops();
      if (el === all[0]) slk.ownScroll(body, (b) => { b.scrollTop = 0; });
      else if (el === all.at(-1)) slk.ownScroll(body, (b) => { b.scrollTop = b.scrollHeight; });
    }
    slk.keyline();
  }

  // ---------- Drawing ----------

  // picture is the small picture of the page in theme's colours for
  // appearance (settings.css, .st-pic; themes.js, paint).
  function picture(theme, appearance) {
    const pic = make('span', 'st-pic');
    pic.dataset.look = lookOf(theme);
    pic.innerHTML = '<span class="st-pic-side"><i class="st-p-s"></i><i class="st-p-open"></i><i class="st-p-m"></i><i class="st-p-yours"></i><i class="st-p-s"></i></span>'
      + '<span class="st-pic-main"><span><span class="st-p-who">Ines</span><span class="st-p-when">9:41</span></span><span>Kiosks are back up.</span>'
      + '<span class="st-p-thread"><span class="st-p-link">#launch</span> <span class="st-p-quiet">2 replies</span></span><span class="st-p-box"><span class="st-p-send">Send</span></span></span>';
    slk.themes.paint(pic, theme, appearance);
    return pic;
  }
  // lookOf is the look whose stylesheet a theme's picture is drawn on:
  // Default is the stylesheet of the look the page is in, with no
  // colours of its own (in the slk look page.css's one palette, which
  // settings.css gives the picture); every other theme's colours go
  // over the t3 look's, as on the page.
  const isDefault = (theme) => theme.id === slk.themes.builtin()[0].id;
  const lookOf = (theme) => (isDefault(theme) && root.dataset.look === 'slk' ? 'slk' : 't3');
  // showsOf is what theme's picture shows under the Mode: "light" or
  // "dark", or "both" for a theme with both appearances while the Mode
  // follows the system.
  function showsOf(theme) {
    const mode = value(modeKey) || 'system';
    return theme.both && mode === 'system' ? 'both' : slk.themes.appearanceOf(theme, mode);
  }
  // pictureOf is theme's picture: the appearance the Mode gives it, or
  // both, light over dark.
  function pictureOf(theme) {
    const shows = showsOf(theme);
    let pic;
    if (shows === 'both') {
      pic = make('span', 'st-pic split');
      pic.append(picture(theme, 'light'), picture(theme, 'dark'));
    } else {
      pic = picture(theme, shows);
    }
    pic.dataset.shows = shows;
    pic.dataset.of = lookOf(theme);
    pic.setAttribute('aria-hidden', 'true');
    return pic;
  }
  const fileOf = (path) => path.slice(path.lastIndexOf('/') + 1);
  const dirOf = (path) => path.slice(0, path.lastIndexOf('/')) || '/';
  // pathEl is a path as the panel writes one: it breaks after a "/" and
  // nowhere else (settings.css, .st-path).
  function pathEl(path) {
    const el = make('span', 'st-path');
    for (const part of path.match(/[^/]*\/|[^/]+$/g) || [path]) el.append(make('span', '', part), document.createElement('wbr'));
    return el;
  }
  // metaOf is a tile's second line, null for a theme with both
  // appearances: the one appearance a theme has and, for a file slk only
  // reads, the folder it is from. A file whose accent or warning is a
  // red or a green says so: the page draws state in those two, and slk
  // offers the file all the same (colorrule.go).
  function metaOf(theme) {
    if (theme.both) return null;
    const meta = make('span', 'st-meta', theme.appearance === 'dark' ? 'Always dark' : 'Always light');
    if (theme.redGreen?.length) meta.append(` · states in ${theme.redGreen.join(' and ')}`);
    if (theme.origin === 'folder') meta.append(' · from ', pathEl(dirOf(theme.path)));
    else if (theme.over) meta.append(' · over the copy in ', pathEl(slk.themes.folder() || 'your themes folder'));
    return meta;
  }
  // removable says slk may delete the file: it is in slk's own folder.
  const removable = (t) => t.origin === 'slk' && !!t.path;

  // removeButton is Remove for the file at path. Its file is part of what
  // it is (slk.identity), so D on another tile is another control.
  function removeButton(path) {
    const b = make('button', 'st-remove', 'Remove');
    b.type = 'button';
    b.tabIndex = -1;
    b.dataset.file = fileOf(path);
    return b;
  }
  // stopOf makes el a stop of the cursor, named name: what the keys'
  // place calls it, whatever its words say now.
  function stopOf(el, stop, name) {
    el.dataset.stop = stop;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', name);
    return el;
  }

  function tile(theme) {
    const cell = stopOf(make('div', 'st-cell'), `theme:${theme.id}`, theme.name);
    cell.dataset.theme = theme.id;
    const b = make('button', 'st-tile');
    b.type = 'button';
    b.tabIndex = -1;
    b.title = theme.name;
    const capLine = make('span', 'st-cap');
    const tick = make('span', 'st-chosen');
    tick.innerHTML = CHECK;
    tick.append('Chosen');
    capLine.append(make('span', 'st-nm', theme.name), tick);
    b.append(pictureOf(theme), capLine);
    const meta = metaOf(theme);
    if (meta) b.append(meta);
    cell.append(b);
    if (removable(theme)) {
      cell.classList.add('removable');
      cell.append(removeButton(theme.path));
    }
    return cell;
  }

  // note is one line of what went wrong: "!" and the words (settings.css,
  // .st-note).
  function note(cls, ...words) {
    const line = make('p', `st-note ${cls}`);
    const txt = make('span');
    txt.append(...words);
    line.append(make('span', 'st-bang', '!'), txt);
    return line;
  }

  function brokenLine(k) {
    const line = stopOf(make('div', 'st-broken'), `broken:${k.path}`, k.file);
    const txt = make('span', 'txt');
    txt.append(make('b', '', k.file), ` does not load. ${k.why}`, pathEl(k.path));
    line.append(make('span', 'st-bang', '!'), txt);
    if (removable(k)) line.append(removeButton(k.path));
    return line;
  }

  function picker() {
    const box = make('div', 'st-picker');
    const builtin = make('div', 'st-tiles');
    builtin.append(...slk.themes.builtin().map(tile));
    const customHead = make('div', 'st-grp', 'Custom');
    const add = make('button', 'st-add', 'Add theme ');
    add.type = 'button';
    add.tabIndex = -1;
    add.append(cap('a'));
    customHead.append(add);
    // The folders by their paths: where Add saves, and the other one slk
    // reads, when there is one.
    const help = make('p', 'st-grp-help', 'Add takes one .json theme file. slk saves it in ');
    help.append(slk.themes.saved() ? pathEl(slk.themes.saved()) : 'its themes folder', '.');
    if (slk.themes.folder()) help.append(' It also reads the theme files in ', pathEl(slk.themes.folder()), '.');
    const saidEl = note('st-said');
    saidEl.setAttribute('role', 'status');
    saidEl.hidden = true;
    box.append(make('div', 'st-grp', 'Built-in'), builtin, customHead, help, saidEl);
    const custom = slk.themes.custom();
    if (custom.length) {
      const tiles = make('div', 'st-tiles');
      tiles.append(...custom.map(tile));
      box.append(tiles);
    } else {
      box.append(make('p', 'st-none', 'No custom themes yet.'));
    }
    // A file that does not load is a line the cursor stops on; what slk
    // does not read at all (files past its limit, a folder it cannot
    // open) has no file to act on, and is said under them, outside the
    // fold and its count.
    const skipped = slk.themes.skipped();
    const broken = skipped.filter((k) => k.file);
    const unread = skipped.filter((k) => !k.file);
    if (skipped.length) {
      const list = make('div', 'st-brokens');
      const shown = allBroken ? broken : broken.slice(0, brokenShown);
      list.append(...shown.map(brokenLine));
      if (broken.length > shown.length) {
        const more = make('button', 'st-more');
        more.type = 'button';
        more.tabIndex = -1;
        more.dataset.stop = 'more';
        more.innerHTML = CHEVRON;
        more.append(`Show ${broken.length - shown.length} more that do not load`);
        list.append(more);
      }
      list.append(...unread.map((k) => note('', k.why, ...(k.path ? [' ', pathEl(k.path)] : []))));
      box.append(list);
    }
    return box;
  }

  function row(s) {
    const el = make('div', 'st-row');
    el.dataset.key = s.key;
    const line = make('div', 'st-line');
    const what = make('div', 'st-what');
    const lab = make('div', 'st-lab');
    const changed = make('span', 'st-changed', 'Changed');
    const resetBtn = make('button', 'st-reset', 'Reset');
    resetBtn.type = 'button';
    resetBtn.tabIndex = -1;
    lab.append(make('span', '', s.label), changed, resetBtn);
    what.append(lab, make('p', 'st-help', s.help), make('p', 'st-why'), note('st-gone'), note('st-refused'));
    line.append(what);
    el.append(line);
    if (s.key === themeKey) {
      el.classList.add('st-theme');
      el.append(picker());
      return el;
    }
    stopOf(el, `row:${s.key}`, s.label);
    const ctl = make('div', 'st-ctl');
    const seg = make('div', 'st-seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', s.label);
    for (const c of s.choices) {
      const b = make('button', '', c.label);
      b.type = 'button';
      b.tabIndex = -1;
      b.dataset.value = c.value;
      seg.append(b);
    }
    ctl.append(seg);
    line.append(ctl);
    return el;
  }

  // build makes the sections, their rows and the tiles, as the list and
  // the themes are now.
  function build() {
    const out = [];
    for (const s of list) {
      let sec = out.find((x) => x.dataset.section === s.section);
      if (!sec) {
        sec = make('section', 'st-sec');
        sec.dataset.section = s.section;
        sec.append(make('h3', 'st-h', s.section), make('div', 'st-card'));
        out.push(sec);
      }
      sec.lastElementChild.append(row(s));
    }
    if (!out.length) out.push(make('p', 'st-none', 'Reading the settings…'));
    else out.push(foldSection());
    if (failed) out.unshift(note('st-failed', failed));
    body.replaceChildren(...out);
  }

  // ---------- Folded messages: the rules ----------

  // The rules of Folded messages (foldrules.js; docs/fork.md, "Folded
  // messages") are slk's, of the workspace it shows, and no setting:
  // their section lists each with its name, what it says as slk's
  // sentence, Off and On, Edit and Remove, under New rule. Enter turns
  // the cursor's rule on or off, e edits it, D removes it, with no
  // question: the line under the section's words says what was done,
  // with Undo (u), until the next change. Closing Settings hands that
  // Undo to the page's toast.
  const foldRules = () => slk.foldrules.rules().list;
  // foldSaid is what the last change did, { text, undo }, or why slk
  // did not make it, { why }.
  let foldSaid = null;
  const foldOf = (el) => (el?.dataset.stop?.startsWith('fold:') ? el.dataset.stop.slice(5) : '');
  function foldSection() {
    const sec = make('section', 'st-sec st-folds');
    sec.dataset.section = 'Folded messages';
    const grp = make('div', 'st-fold-head');
    const add = stopOf(make('button', 'st-newrule', 'New rule'), 'fold:new', 'New rule');
    add.type = 'button';
    add.tabIndex = -1;
    add.removeAttribute('role');
    const said = make('p', 'st-fold-said');
    said.setAttribute('role', 'status');
    said.hidden = true;
    grp.append(make('h3', 'st-h', 'Folded messages'), said, add);
    const card = make('div', 'st-card');
    for (const r of foldRules()) {
      const el = stopOf(make('div', 'st-row st-fold'), `fold:${r.id}`, r.name);
      const line = make('div', 'st-line');
      const what = make('div', 'st-what');
      const lab = make('div', 'st-lab');
      lab.append(make('span', '', r.name));
      what.append(lab, make('p', 'st-help', r.says));
      const ctl = make('div', 'st-ctl');
      const seg = make('div', 'st-seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', `${r.name}: off or on`);
      for (const [on, label] of [['', 'Off'], ['1', 'On']]) {
        const b = make('button', '', label);
        b.type = 'button';
        b.tabIndex = -1;
        b.dataset.on = on;
        seg.append(b);
      }
      const edit = make('button', 'st-reset st-fold-edit', 'Edit');
      const remove = make('button', 'st-reset st-fold-remove', 'Remove');
      for (const b of [edit, remove]) {
        b.type = 'button';
        b.tabIndex = -1;
      }
      ctl.append(seg, edit, remove);
      line.append(what, ctl);
      el.append(line);
      card.append(el);
    }
    if (!foldRules().length) card.append(make('p', 'st-none st-fold-none', 'No rules yet. To make one, open More on a message and choose “Fold messages like this…”.'));
    sec.append(grp, make('p', 'st-fold-help', 'A message that matches a rule shows as one line where it was sent. Nothing is removed: the line opens in place, search still finds the message, and a message that mentions you always shows whole. A folded message makes its thread unread like any other.'), card);
    return sec;
  }
  // foldSync puts each rule's state, and what the last change did, on
  // the section, in place.
  function foldSync() {
    for (const r of foldRules()) {
      const el = body.querySelector(`.st-fold[data-stop="fold:${CSS.escape(r.id)}"]`);
      if (!el) continue;
      el.classList.toggle('st-fold-off', !r.on);
      for (const b of el.querySelectorAll('.st-seg button')) b.setAttribute('aria-pressed', String(!!b.dataset.on === r.on));
    }
    const said = body.querySelector('.st-fold-said');
    if (!said) return;
    const key = JSON.stringify(foldSaid);
    if (said.dataset.of !== key) {
      said.dataset.of = key;
      said.classList.toggle('st-note', !!foldSaid?.why);
      // One line, in the heading's row: words too long for it are cut
      // with an ellipsis, and the pointer on them reads them whole.
      const words = make('span', 'st-fold-words', foldSaid?.why || (foldSaid ? `${foldSaid.text}.` : ''));
      words.title = words.textContent;
      if (foldSaid?.why) said.replaceChildren(make('span', 'st-bang', '!'), words);
      else if (foldSaid) {
        const undo = make('button', 'st-reset st-fold-undo', 'Undo');
        undo.type = 'button';
        undo.tabIndex = -1;
        undo.append(cap('u'));
        said.replaceChildren(words, ...(foldSaid.undo ? [undo] : []));
      }
    }
    said.hidden = !foldSaid;
  }
  // foldWrite changes a rule and says in the section's heading row how
  // it went: there it takes no room from the rules, so the switch he
  // pressed is where it was for his next press.
  function foldWrite(fields) {
    slk.cursor(panel, null, { scroll: false });
    slk.foldrules.write(fields, (text, undo, why) => {
      if (!isOpen) return void (why ? slk.toast(why, 'failed') : slk.foldrules.said(text, undo));
      foldSaid = why ? { why } : { text, undo };
      draw();
    });
  }
  const foldSet = (id, on) => foldRules().find((r) => r.id === id)?.on !== on && foldWrite({ type: 'set-fold-rule-on', rule_id: id, on });
  // foldUndo takes the last change back. t is the time of the key that
  // asks: the Undo it names must have been still for the still time, as
  // a press on it must (page.js, slk.keyStill), so a u pressed as a
  // later change's line arrives undoes nothing.
  const foldUndo = (t) => {
    const n = foldSaid?.undo;
    if (!n) return;
    const b = body.querySelector('.st-fold-undo');
    if (t !== undefined && b && !slk.keyStill(b, t)) return void slk.toast('That line just changed. Read it, then press u again.', 'refused');
    foldSaid = null;
    slk.cursor(panel, null, { scroll: false });
    slk.foldrules.undo(n);
    draw();
  };
  // A rule that goes takes the cursor's stop with it: the cursor goes to
  // the rule that takes its place, else to the last of the section.
  slk.foldrules.heard(() => {
    if (!isOpen) return;
    const was = kb.el();
    const i = was && foldOf(was) ? stops().indexOf(was) : -1;
    draw();
    if (i < 0 || kb.el()) return;
    const all = stops();
    kb.set((all[i]?.classList.contains('st-fold') ? all[i] : all.findLast((el) => el.dataset.stop.startsWith('fold:'))) || null);
    mark();
  });

  const labelOf = (s, v) => s.choices.find((c) => c.value === v)?.label || v;
  const themeName = (id) => [...slk.themes.builtin(), ...slk.themes.custom()].find((t) => t.id === id)?.name || id;
  const nameOf = (s, v) => (s.key === themeKey ? themeName(v) : labelOf(s, v));
  // oneAppearance is the theme the page shows when it has one appearance,
  // which it shows whatever the Mode says; else null. Default is one in
  // the slk look, whose stylesheet has one palette.
  const oneAppearance = () => (slk.themes.shown().both ? null : slk.themes.shown());
  // whyOf is why a setting's value is not the built-in default, or does
  // nothing now, in the order a reader needs it: the Mode under a theme
  // with one appearance, a restart still due, config.toml (a choice in
  // Settings comes before config.toml's value, and the line says so).
  // His own change says "Changed" on the label, and a saved value that
  // is gone has its own line (sync).
  function whyOf(s) {
    const one = s.key === modeKey && oneAppearance();
    if (one) return `${one.name} is always ${one.appearance}${isDefault(one) ? ' in the slk look' : ''}.`;
    if (s.unavailable) return '';
    if (s.restart && s.started !== s.value) return `Restart slk to show ${nameOf(s, s.value)}.`;
    if (s.source === 'config') return `Set in config.toml${s.words ? `: ${s.words}` : ''}. A choice here replaces it.`;
    return '';
  }

  // cameAt is when a row last came to show another value with no act of
  // the reader's behind it (slk's answer, another slk's change), by the
  // setting's key, on the events' clock.
  const shownValue = new Map();
  const cameAt = new Map();
  const seeTime = 400; // ms he gets to see it, as a press waits for a control that moved (page.js, clickStill)

  // sync puts each setting's state on its row, in place.
  function sync() {
    const say = (line, text) => {
      if (line.dataset.text !== text) {
        line.dataset.text = text;
        line.lastElementChild.textContent = text;
      }
      line.hidden = !text;
    };
    for (const s of list) {
      const el = body.querySelector(`.st-row[data-key="${CSS.escape(s.key)}"]`);
      if (!el) continue;
      if (shownValue.get(s.key) !== s.value) {
        if (shownValue.has(s.key) && !slk.inAct()) cameAt.set(s.key, performance.now());
        shownValue.set(s.key, s.value);
      }
      // A saved value that is gone is his change too: Reset takes it away.
      el.querySelector('.st-changed').hidden = !resettable(s);
      el.querySelector('.st-reset').hidden = !resettable(s);
      const why = whyOf(s);
      const whyEl = el.querySelector('.st-why');
      whyEl.textContent = why;
      whyEl.hidden = !why;
      say(el.querySelector('.st-gone'), s.unavailable ? `${nameOf(s, s.unavailable)} is not available. Showing ${nameOf(s, s.value)}.` : '');
      say(el.querySelector('.st-refused'), refused.get(s.key) || '');
      // The Mode's other choices do nothing under a theme with one
      // appearance.
      const inert = s.key === modeKey && !!oneAppearance();
      for (const b of el.querySelectorAll('.st-seg button')) {
        b.setAttribute('aria-pressed', String(b.dataset.value === s.value));
        b.toggleAttribute('aria-disabled', false);
        if (inert && b.dataset.value !== s.value) b.setAttribute('aria-disabled', 'true');
      }
    }
    // No tile is the chosen one while the saved theme is gone: the page
    // shows Default, which he did not choose.
    const theme = setting(themeKey);
    const picked = theme && !theme.unavailable ? theme.value : null;
    for (const cell of body.querySelectorAll('.st-cell')) {
      cell.querySelector('.st-tile').setAttribute('aria-pressed', String(cell.dataset.theme === picked));
      // A picture shows what the Mode gives its theme.
      const of = [...slk.themes.builtin(), ...slk.themes.custom()].find((t) => t.id === cell.dataset.theme);
      const pic = cell.querySelector('.st-tile > .st-pic');
      if (of && (pic.dataset.shows !== showsOf(of) || pic.dataset.of !== lookOf(of))) pic.replaceWith(pictureOf(of));
    }
    const saidEl = body.querySelector('.st-said');
    if (saidEl) {
      saidEl.lastElementChild.replaceChildren(...(said ? [...(said.file ? [make('b', '', said.file), ' '] : []), said.text] : []));
      saidEl.hidden = !said;
    }
    panel.querySelector('.st-add')?.toggleAttribute('aria-busy', adding);
  }

  // draw shows the settings and the themes as they are now. The rows are
  // built again only when what they are built from changed.
  function draw() {
    const from = JSON.stringify([list.map((s) => [s.key, s.section, s.label, s.help, s.choices]), slk.themes.builtin().map((t) => [t.id, t.both]),
      slk.themes.custom().map((t) => [t.id, t.name, t.appearance, t.vars, t.origin, t.path, t.over, t.redGreen]), slk.themes.skipped(), slk.themes.saved(), slk.themes.folder(), allBroken, failed,
      foldRules().map((r) => [r.id, r.name, r.says])]);
    if (from !== drawn) {
      drawn = from;
      build();
    }
    sync();
    foldSync();
    mark(false);
  }

  // ---------- Open and close ----------

  // The sidebar's Settings row says whether Settings is open, from the
  // act that opens or closes it.
  const sayOpen = () => way.setAttribute('aria-expanded', String(isOpen));

  // open shows Settings, the cursor on the theme the page shows, or with
  // at on the first stop whose name starts with it ('fold:': the rules
  // of Folded messages).
  function open(at) {
    if (isOpen) return;
    // Rows that came after it opened would move his keys with no act of
    // his behind them: it opens once slk has said what the settings are.
    if (!list.length) {
      refresh();
      return slk.toast('slk has not sent the settings yet. Press , again.', 'refused');
    }
    isOpen = true;
    sayOpen();
    said = null;
    refused.clear();
    allBroken = false;
    shade.hidden = false;
    draw();
    // The cursor starts on the theme the page shows.
    kb.set(null);
    kb.set((typeof at === 'string' && stops().find((el) => el.dataset.stop.startsWith(at))) || stops().find((el) => el.dataset.theme === value(themeKey)) || stops()[0] || null);
    col = 0;
    slk.cursor(panel, null, { scroll: false });
    mark();
    // What another slk or a new file changed since the page last asked.
    reread();
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    sayOpen();
    shade.hidden = true;
    if (shade.contains(document.activeElement)) document.activeElement.blur();
    slk.keyline();
    if (away) return;
    // The Undo of a rule's change goes on in the page's toast.
    if (foldSaid?.undo) slk.foldrules.said(foldSaid.text, foldSaid.undo);
    foldSaid = null;
  }
  // The dialog of a rule (folddialog.js) opens in Settings' place:
  // makeWay closes Settings for it, keeping what the last change did, and
  // comeBack opens it again on the stop named, with what the dialog did,
  // { text, undo }, on the line under the section's words.
  let away = false;
  function makeWay() {
    away = true;
    close();
    away = false;
  }
  function comeBack(stop, did) {
    open(stop);
    if (!isOpen || !did) return;
    foldSaid = did;
    draw();
  }

  // ---------- Themes: choose, add, remove ----------

  // adding is true while a file is on its way to slk.
  let adding = false;
  // say shows what Add or Remove did not do under the Custom hint, in
  // view. With Settings closed it is a toast.
  function say(what) {
    if (!isOpen) return void slk.toast(`${what.file ? `${what.file} ` : ''}${what.text}`, 'failed');
    said = what;
    draw();
    const line = body.querySelector('.st-said');
    if (line) slk.ownScroll(body, () => line.scrollIntoView({ block: 'nearest' }));
  }
  // picking is the ticket of the act that opened the file dialog: the
  // file it gives back goes to slk only on it.
  let picking = null;
  // An act's leave to add lasts until his next key or press, or until
  // Settings closes: the Add button is drawn again as tiles come.
  const whileOpen = () => (isOpen ? 'open' : '');
  function pickFile() {
    if (!isOpen || adding) return;
    picking = slk.ticket(panel, whileOpen);
    fileInput.click();
  }
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0];
    // The file is his: the dialog gave it inside his act, or on the
    // ticket of the key or click that opened the dialog.
    const ticket = slk.inAct() ? slk.ticket(panel, whileOpen) : picking;
    picking = null;
    fileInput.value = '';
    if (!file || !isOpen) return;
    const fail = (why, text = `was not added. ${why}`) => {
      adding = false;
      say({ file: file.name, text });
    };
    if (!ticket || ticket.acted()) return fail('Settings changed while you picked the file. Add it again.');
    // A file that would not fit in one request is not sent: it is over
    // slk's limit, and the page says what slk would.
    if (file.size > 900000) return fail(`It is over ${slk.themes.maxFileKB()} KB.`);
    adding = true;
    said = null;
    draw();
    const text = await file.text().catch(() => null);
    if (text === null) return fail('The browser could not read it.');
    const id = newID();
    const res = await slk.post({ type: 'add-theme', id, team: '', channel: '', thread: '', message: '', file: file.name, text }, { since: ticket });
    if (res?.status !== 202) return fail(res?.text || 'slk did not answer, so nothing was added.');
    sent(id, (state, reason, made) => {
      if (state === 'refused' || state === 'failed') return fail(reason);
      if (state === 'lost') {
        fail('', `may not be added: ${lost}`);
        return void slk.themes.load().then(() => isOpen && draw());
      }
      if (state !== 'done') return;
      adding = false;
      // slk's answer carries the theme: its tile shows, and the cursor
      // lands on it, in the commit that settles his request. It is not
      // chosen until he chooses it.
      let theme = null;
      try {
        theme = JSON.parse(made);
      } catch {
        // An slk that sends none: the tile comes with the next read.
      }
      if (theme) slk.themes.add(theme);
      // The whole theme, with its css.
      slk.themes.load().then(() => isOpen && draw());
      if (!isOpen) return;
      draw();
      const cell = theme && stops().find((el) => el.dataset.theme === theme.id);
      if (cell) kb.set(cell, ticket);
      mark();
    });
  });

  // The question before a file is deleted: it names the file whole.
  const askRemoveEl = make('div', 'notice st-ask');
  askRemoveEl.setAttribute('role', 'alertdialog');
  askRemoveEl.innerHTML = `${WARN}<span class="txt"><b></b> <span class="what"></span> <span class="where"></span></span>`
    + '<span class="do"><button type="button" class="btn main yes">Remove <kbd>↵</kbd></button><button type="button" class="btn no">Keep <kbd>Esc</kbd></button></span>';
  const yes = askRemoveEl.querySelector('.yes');
  const no = askRemoveEl.querySelector('.no');

  // remove has slk delete the file at path, which the stop named stop
  // shows. Its tile or line goes in the commit that settles the request,
  // and the cursor goes to what stands in its place.
  async function remove(path, name, stop) {
    slk.cursor(panel, null, { scroll: false });
    const id = newID();
    const res = await slk.post({ type: 'remove-theme', id, team: '', channel: '', thread: '', message: '', file: fileOf(path) });
    const fail = (why) => say({ file: fileOf(path), text: `was not removed. ${why}` });
    if (res?.status !== 202) return fail(res?.text || 'slk did not answer.');
    sent(id, (state, reason, made) => {
      if (state === 'refused' || state === 'failed') return fail(reason);
      if (state === 'lost') {
        say({ file: fileOf(path), text: `may not be removed: ${lost}` });
        return void reread();
      }
      if (state !== 'done') return;
      const was = stops();
      const i = was.findIndex((el) => el.dataset.stop === stop);
      const kind = was[i]?.className.split(' ')[0];
      slk.themes.drop(path);
      // slk took the theme setting's row with the chosen theme's file,
      // and its answer carries the row as it is now.
      try {
        const now = JSON.parse(made);
        if (now.key === themeKey && setting(themeKey)) Object.assign(setting(themeKey), now);
        show();
      } catch {
        // An slk that sends no row: it comes with the read.
      }
      refresh();
      slk.themes.load().then(() => isOpen && draw());
      slk.toast(`Removed ${name}.`, 'done');
      if (!isOpen) return;
      draw();
      if (i < 0 || kb.el()) return;
      const all = stops();
      kb.set((all[i]?.classList.contains(kind) ? all[i] : all[i - 1]) || all[i] || null);
      mark();
    });
  }

  // ---------- Keys and presses ----------

  // act is Enter, Space or a click on the stop el.
  function act(el, t) {
    if (!el) return;
    if (el.dataset.theme) {
      set(themeKey, el.dataset.theme);
    } else if (el.dataset.stop === 'more') {
      // The rest open in place, and the cursor goes to the first of them.
      allBroken = true;
      draw();
      kb.set(stops().filter((x) => x.classList.contains('st-broken'))[brokenShown] || null);
      mark();
    } else if (el.dataset.stop === 'fold:new') {
      slk.folddialog.blank('fold:new');
    } else if (foldOf(el)) {
      foldSet(foldOf(el), !foldRules().find((r) => r.id === foldOf(el))?.on);
    } else if (el.dataset.stop?.startsWith('row:')) {
      const s = setting(el.dataset.key);
      const next = nextOf(el);
      if (!next) return;
      // Enter gives the value after the one shown: one that came with no
      // act of his waits until he has seen it.
      if (t - (cameAt.get(s.key) ?? -Infinity) < seeTime) return refuse(s.key, `${s.label} just changed. Look, then press Enter again.`);
      set(s.key, next.value);
    }
  }
  // keyOf is the setting the cursor's stop belongs to.
  const keyOf = (el) => (el?.closest('.st-row')?.dataset.key) || '';
  // nextOf is the choice Enter gives the row el, null where Enter does
  // nothing: the Mode's row under a theme with one appearance.
  function nextOf(el) {
    const s = setting(keyOf(el));
    if (!s?.choices.length || (s.key === modeKey && oneAppearance())) return null;
    return s.choices[(s.choices.findIndex((c) => c.value === s.value) + 1) % s.choices.length];
  }
  // unsay takes away what was said once, at his next key or press.
  function unsay() {
    if (!said && !refused.size) return;
    said = null;
    refused.clear();
    sync();
  }

  let gAt = 0; // when g was last pressed, for g g
  addEventListener('keydown', (e) => {
    if (slk.top() !== layer || e.isComposing || e.metaKey) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    unsay();
    if (e.ctrlKey || e.altKey) return;
    const el = kb.el();
    const k = e.key;
    const wasG = e.timeStamp - gAt < 600;
    gAt = k === 'g' ? e.timeStamp : 0;
    if (k === 'Escape') close();
    else if (k === 'Tab') step(e.shiftKey ? -1 : 1);
    else if (k === 'j' || k === 'ArrowDown') move(1, 0);
    else if (k === 'k' || k === 'ArrowUp') move(-1, 0);
    else if (k === 'l' || k === 'ArrowRight') move(0, 1);
    else if (k === 'h' || k === 'ArrowLeft') move(0, -1);
    else if (k === 'G' || k === 'End') ends(true);
    else if ((k === 'g' && wasG) || k === 'Home') {
      gAt = 0;
      ends(false);
    } else if (e.repeat) return;
    else if (k === 'Enter' || k === ' ') act(el, e.timeStamp);
    else if (k === 'r') {
      const s = setting(keyOf(el));
      if (s && resettable(s)) reset(s.key);
    } else if (k === 'a' && keyOf(el) === themeKey) pickFile();
    else if (k === 'D' && foldOf(el) && foldOf(el) !== 'new') foldWrite({ type: 'remove-fold-rule', rule_id: foldOf(el) });
    else if (k === 'D') askRemove(el);
    else if (k === 'e' && foldOf(el) && foldOf(el) !== 'new') slk.folddialog.edit(foldOf(el), el.dataset.stop);
    else if (k === 'u') foldUndo(e.timeStamp);
  }, true);

  body.addEventListener('click', (e) => {
    const t = e.timeStamp;
    const stop = e.target.closest('[data-stop]');
    if (stop && kb.el() !== stop) {
      kb.set(stop);
      mark();
    }
    unsay();
    const seg = e.target.closest('.st-seg button');
    if (e.target.closest('.st-fold-undo')) foldUndo();
    else if (e.target.closest('.st-newrule')) act(stop, t);
    else if (foldOf(stop) && seg) foldSet(foldOf(stop), !!seg.dataset.on);
    else if (e.target.closest('.st-fold-edit')) slk.folddialog.edit(foldOf(stop), stop.dataset.stop);
    else if (e.target.closest('.st-fold-remove')) foldWrite({ type: 'remove-fold-rule', rule_id: foldOf(stop) });
    else if (e.target.closest('.st-remove')) askRemove(stop);
    else if (e.target.closest('.st-add')) pickFile();
    else if (e.target.closest('.st-reset')) reset(e.target.closest('.st-row').dataset.key);
    else if (seg && seg.getAttribute('aria-disabled') !== 'true') set(seg.closest('.st-row').dataset.key, seg.dataset.value);
    else if (e.target.closest('.st-tile, .st-more')) act(stop, t);
  });
  body.addEventListener('mouseover', (e) => {
    const stop = e.target.closest('[data-stop]');
    if (stop && isOpen && slk.pointerMoved() && kb.el() !== stop) {
      kb.set(stop);
      mark();
    }
  });
  closeBtn.addEventListener('click', close);

  // lettersArriveLater: every key Settings does not claim does nothing
  // (the keydown above takes them all), so Reset's r coming with another
  // slk's change takes a key that did nothing before.
  const layer = slk.layer({ name: 'settings', row: () => kb.el(), label: 'Settings', rank: slk.rank.panel, open: () => isOpen, el: () => panel, repeats: ['j', 'k', 'h', 'l'], close, lettersArriveLater: true });
  layer.mode = slk.mode({
    active: () => isOpen,
    // Move stands first, as in every part's key line, then what the
    // cursor's stop does, then Add theme in the theme row, then Close:
    // the Esc that leaves a layer ends its line and never goes
    // (slk.keyline). Where the line is short of room Move goes first
    // (dropFirst) and Add theme, the hint before Close, next: the panel
    // shows both anyway.
    hints() {
      const el = kb.el();
      const s = setting(keyOf(el));
      const inThemes = keyOf(el) === themeKey;
      const tileAt = el?.dataset.theme;
      const out = [{ keys: inThemes && tileAt ? ['h', 'j', 'k', 'l'] : ['j', 'k'], label: 'Move', dropFirst: true }];
      const enter = () => act(kb.el(), performance.now());
      if (tileAt && el.querySelector('.st-tile').getAttribute('aria-pressed') !== 'true') out.push({ keys: ['↵'], label: 'Choose', run: enter });
      if (el?.dataset.stop === 'more') out.push({ keys: ['↵'], label: 'Show', run: enter });
      // Enter on a row says what the key does, never a bare value, which
      // reads as what the setting is: "Change" where the control shows
      // both of its two values, and which value comes where it has more.
      const next = !inThemes && nextOf(el);
      if (next) out.push({ keys: ['↵'], label: s.choices.length === 2 ? 'Change' : `Change to ${next.label}`, run: enter });
      if (s && resettable(s)) out.push({ keys: ['r'], label: 'Reset', run: () => reset(s.key) });
      if (el?.querySelector(':scope > .st-remove')) out.push({ keys: ['D'], label: 'Remove', run: () => askRemove(kb.el()) });
      if (el?.dataset.stop === 'fold:new') out.push({ keys: ['↵'], label: 'New rule', run: enter });
      else if (foldOf(el)) {
        out.push({ keys: ['↵'], label: 'Change', run: enter },
          { keys: ['e'], label: 'Edit', run: () => slk.folddialog.edit(foldOf(kb.el()), kb.el().dataset.stop) },
          { keys: ['D'], label: 'Remove', run: () => foldWrite({ type: 'remove-fold-rule', rule_id: foldOf(kb.el()) }) });
      }
      if (foldSaid?.undo) out.push({ keys: ['u'], label: 'Undo', run: () => foldUndo() });
      if (inThemes) out.push({ keys: ['a'], label: 'Add theme', run: pickFile });
      out.push({ keys: ['Esc'], label: 'Close', run: close });
      return out;
    },
  });

  // askRemove asks before the file of the stop el is deleted: a custom
  // theme's, or a broken file's. It holds while Settings is open and the
  // stop is still there (slk.ask).
  const ask = slk.ask.kind('settings-remove', { over: layer });
  function askRemove(el) {
    if (!el?.querySelector(':scope > .st-remove')) return;
    const stop = el.dataset.stop;
    const theme = slk.themes.custom().find((t) => t.id === el.dataset.theme);
    const broken = slk.themes.skipped().find((k) => `broken:${k.path}` === stop);
    const path = theme?.path || broken?.path;
    if (!path) return;
    const name = theme ? theme.name : fileOf(path);
    askRemoveEl.querySelector('b').textContent = `Remove ${name}?`;
    askRemoveEl.querySelector('.what').textContent = !theme ? 'This deletes the file:' : theme.id === value(themeKey)
      ? 'It is the chosen theme, so the page goes back to Default. This deletes its file:' : 'This deletes its file:';
    askRemoveEl.querySelector('.where').replaceChildren(pathEl(path));
    const target = `remove-theme ${path}`;
    const asked = ask({
      el: askRemoveEl, focus: yes, target,
      put: (q) => {
        // Under the tiles, or the broken files, it asks about.
        const at = stops().find((x) => x.dataset.stop === stop)?.closest('.st-tiles, .st-brokens');
        if (at && at.nextElementSibling !== q) at.after(q);
        return at ? at.parentElement : null;
      },
      selected: () => isOpen && kb.el()?.dataset.stop === stop,
      answers: [{ key: 'y', label: 'Remove', button: yes, sends: 'remove-theme', run: () => remove(path, name, stop) }],
      dismiss: { label: 'Keep', button: no, run: () => slk.cursor(panel, null, { scroll: false }) },
    });
    if (!asked && slk.ask.waiting(target)) say({ file: fileOf(path), text: 'is still being removed.' });
  }

  // ---------- The ways in ----------

  slk.key([','], open, { label: 'Open Settings', group: 'Settings', id: 'settings.open', at: 'everywhere' });
  // The themes are Settings' first stops, where it opens: the list of
  // actions has a row that says so, for the reader who types "theme".
  slk.more((place) => (place === 'everywhere' ? [{ label: 'Choose a theme…', run: open }] : []));

  // The Settings row at the foot of the pinned sidebar, put back after
  // every part: slk draws the sidebar again as its threads change.
  const way = make('button', 'pn-settings');
  way.type = 'button';
  way.tabIndex = -1;
  way.innerHTML = SLIDERS;
  way.append(make('span', 'nm', 'Settings'), cap(','));
  way.addEventListener('click', (e) => {
    e.stopPropagation();
    open();
  });
  slk.marks.push({
    clear() {},
    apply() {
      const pn = document.querySelector('#pinned > .pn');
      if (pn && way.parentElement !== pn) pn.append(way);
      // In every commit: one from another slk process settles what
      // the earlier one took and never answered. The marks go back while
      // the commit is being applied, when slk.process is already that
      // commit's, and before page.js settles as failed, in its own
      // words, every request the earlier slk took (settleLost there):
      // a request settled here it no longer tracks.
      settleLost();
    },
  });

  // The first read waits until every file of the page has run: what it
  // shows asks the themes (themes.js), a file that runs after this one,
  // and slk's answer can be here before that file is. Another page, or
  // another slk on the same cache, may have changed a setting: the page
  // reads them again when it comes back. read is done once slk's first
  // answer is in, or did not come.
  const read = new Promise((done) => {
    document.addEventListener('DOMContentLoaded', () => {
      addEventListener('focus', (e) => e.target === window && reread());
      refresh().then(done);
    });
  });

  slk.settings = { open, close, set, value, refresh, makeWay, comeBack };
})();

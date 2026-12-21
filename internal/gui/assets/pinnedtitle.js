// A pinned thread's title (docs/fork.md, "Pinned threads", "Titles"):
// the row's "…" menu has Rename… (r), which opens a one-line field over
// the row's title, filled with it and selected, and Auto rename (a),
// which asks slk's model again. Enter saves what is typed, an empty
// field takes the typed title away; Esc, or the cursor leaving, cancels.
// slk keeps the title and draws it; this script only asks.
//
// The field takes no maxlength: the browser's counts UTF-16 units (40
// emoji), slk counts characters; save says what slk would.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const box = document.createElement('div');
  box.className = 'pn-rename-box';
  box.hidden = true;
  box.innerHTML = '<input class="pn-rename" type="text" aria-label="Title of this thread" autocomplete="off" spellcheck="false">'
    + '<p class="fn">↵ saves, Esc cancels. Empty goes back to slk\'s title.</p>';
  document.body.append(box);
  const field = box.querySelector('input');
  let key = ''; // the row's "C/ts" while the field is open, '' while closed
  let shown = ''; // the title the field opened with

  const rowOf = (k) => [...document.querySelectorAll('#pinned .pn-row')].find((r) => r.dataset.key === k && r.getClientRects().length) || null;

  // place lays the field over the row's title, the row's width, and the
  // hint under it.
  function place() {
    const row = rowOf(key);
    if (!row) return close();
    const t = (row.querySelector('.ttl') || row).getBoundingClientRect();
    const r = row.getBoundingClientRect();
    box.style.left = `${Math.round(r.left + 4)}px`;
    box.style.top = `${Math.round(t.top - 4)}px`;
    box.style.width = `${Math.round(r.width - 8)}px`;
  }

  function open(row) {
    key = row.dataset.key;
    shown = row.querySelector('.ttl')?.textContent || '';
    field.value = shown;
    box.hidden = false;
    place();
    slk.cursor(field);
    slk.caret(field, 0, field.value.length);
    slk.keyline();
  }

  // close puts the field away; back puts the keyboard on the row again,
  // as the menu that opened it left it.
  function close(back = false) {
    if (!key) return;
    const was = key;
    key = '';
    box.hidden = true;
    if (back) {
      slk.pinnedList?.enter(was);
      slk.pinnedFieldBack(was); // a key on the row in the still time is the field's (pinned.js)
    }
    slk.keyline();
  }

  // send posts type on the row key's thread; a refusal or failure says
  // why in the key line.
  async function send(type, k, fields = {}) {
    const [channel, thread] = k.split('/');
    const id = newID();
    const team = document.querySelector('#pinned .pn')?.dataset.team || '';
    const res = await slk.post({ type, id, team, channel, thread, message: '', ...fields });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        if (state === 'refused' || state === 'failed') slk.toast(reason, state);
      });
      return;
    }
    slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
  }

  // save sends what is typed; the title it opened with, untouched, is no
  // rename (it may be the root's line).
  function save() {
    const k = key;
    const title = field.value.trim();
    if ([...title].length > 80) {
      slk.toast('That title is longer than 80 characters.', 'refused');
      return;
    }
    close(true);
    if (title !== shown.trim()) send('rename-thread', k, { title });
  }

  field.addEventListener('keydown', (e) => {
    // An IME's Enter ends its composition and saves nothing.
    if (e.isComposing || e.keyCode === 229 || e.metaKey) return;
    const k = keyName(e);
    if (k === 'Enter') save();
    else if (k === 'Escape') close(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  field.addEventListener('blur', () => slk.holding() || close()); // the hold gives the cursor back

  // The sidebar drawn again, scrolled or resized: the field follows its
  // row, and goes with it.
  slk.marks.push({ clear() {}, apply: () => key && place() });
  document.getElementById('pinned').addEventListener('scroll', () => key && place(), true);
  addEventListener('resize', () => key && place());

  slk.layer({
    name: 'pinned-rename', label: 'the title field',
    rank: slk.rank.menu,
    open: () => !!key,
    el: () => box,
    inPlace: true,
    mode: slk.mode({
      active: () => !!key,
      hints: () => [
        { keys: ['↵'], label: 'Save' },
        { keys: ['Esc'], label: 'Cancel', run: () => close(true) },
      ],
    }),
  });

  // The row menu's two items, with their keys (pinned.js asks here).
  const itemKeys = slk.pinnedItemKeys;
  itemKeys['rename-thread'] = 'r';
  itemKeys['auto-rename-thread'] = 'a';
  slk.pinnedTitle = {
    // choose does the title items of the row menu: true when item is one.
    choose(row, action, closeMenu) {
      if (action === 'rename-thread') {
        closeMenu();
        open(row);
        return true;
      }
      if (action === 'auto-rename-thread') {
        closeMenu();
        send('auto-rename-thread', row.dataset.key);
        return true;
      }
      return false;
    },
  };
})();

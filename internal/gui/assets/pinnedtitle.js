// A pinned thread's title (docs/fork.md, "Pinned threads", "Titles"):
// the row's "…" menu has Rename… (r), which opens a one-line field over
// the row's title, filled with it and selected, and Auto rename (a),
// which asks slk's model again. Enter saves what is typed, an empty
// field takes the typed title away; Esc, or the cursor leaving, cancels.
// slk keeps the title and draws it; this script only asks.
//
// A group's Rename… (its header's menu, pinned.js) opens the same field
// in the group's header, in the name's place: it starts where the name
// starts, in the name's size and weight, as tall as the header, and
// covers the name, the count and the "…" only. It has no hint under it:
// the key line names it ("Group name") and its two keys.
//
// The field takes no maxlength: the browser's counts UTF-16 units (40
// emoji), slk counts characters; save says what slk would.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const box = document.createElement('div');
  box.className = 'pn-rename-box';
  box.hidden = true;
  box.innerHTML = '<input class="pn-rename" type="text" autocomplete="off" spellcheck="false"><p class="fn"></p>';
  document.body.append(box);
  const field = box.querySelector('input');
  const hint = box.querySelector('.fn');
  // What the field says for a thread's title and for a group's name.
  const words = {
    thread: ['Title of this thread', '↵ saves, Esc cancels. Empty goes back to slk\'s title.'],
    group: ['Name of this group', ''],
  };
  let key = ''; // while the field is open, the row's "C/ts" or the group header's "group:N"; '' while closed
  let shown = ''; // the title or name the field opened with
  const forGroup = () => key.startsWith('group:');

  const rowOf = (k) => [...document.querySelectorAll('#pinned .pn-row, #pinned .pn-ghead')].find((r) => r.dataset.key === k && r.getClientRects().length) || null;
  // nameOf is the words the field edits: a row's title, a header's name.
  const nameOf = (el) => el.querySelector(el.classList.contains('pn-ghead') ? ':scope > .nm' : '.ttl');

  // place lays the field over the row's title, the row's width, with the
  // hint under it; or in a group's header, its text where the name's
  // was, to the header's right edge. A group that went says so.
  function place() {
    const row = rowOf(key);
    if (!row) {
      const gone = forGroup();
      close();
      if (gone) slk.toast('That group is gone.', 'refused');
      return;
    }
    const t = (nameOf(row) || row).getBoundingClientRect();
    const r = row.getBoundingClientRect();
    if (forGroup()) {
      const cs = getComputedStyle(field);
      const left = t.left - parseFloat(cs.paddingLeft) - parseFloat(cs.borderLeftWidth);
      box.style.left = `${left}px`;
      box.style.top = `${r.top}px`;
      box.style.width = `${r.right - left}px`;
      return;
    }
    box.style.left = `${Math.round(r.left + 4)}px`;
    box.style.top = `${Math.round(t.top - 4)}px`;
    box.style.width = `${Math.round(r.width - 8)}px`;
  }

  function open(row) {
    key = row.dataset.key;
    shown = nameOf(row)?.textContent || '';
    const [label, says] = words[forGroup() ? 'group' : 'thread'];
    field.setAttribute('aria-label', label);
    hint.textContent = says;
    field.value = shown;
    box.classList.toggle('in-head', forGroup());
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

  // sendGroupName has slk rename the group of header key k, as typed:
  // slk holds the name to its rules and says why when it refuses it.
  async function sendGroupName(k, name) {
    const id = newID();
    const team = document.querySelector('#pinned .pn')?.dataset.team || '';
    const res = await slk.post({ type: 'edit-thread-group', id, team, channel: '', thread: '', message: '', group: Number(k.slice('group:'.length)), name });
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
    if (forGroup()) {
      const name = field.value;
      close(true);
      if (name.trim() !== shown.trim()) sendGroupName(k, name);
      return;
    }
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
  field.addEventListener('blur', close);

  // The sidebar drawn again, scrolled or resized: the field follows its
  // row, and goes with it.
  slk.marks.push({ clear() {}, apply: () => key && place() });
  document.getElementById('pinned').addEventListener('scroll', () => key && place(), true);
  addEventListener('resize', () => key && place());

  slk.layer({
    name: 'pinned-rename',
    get label() { return forGroup() ? 'the group name' : 'the title field'; }, // the key line's name for it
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
    // renameGroup opens the field over the name on a group's header.
    renameGroup: open,
  };
})();

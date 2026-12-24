// slk's ":" command line: ":" opens a field at the start of the key
// line, where slk's terminal shows its prompt. Tab completes the
// command's name as slk's prompt does: the names that start with what is
// typed, sorted, Tab again for the next and Shift+Tab for the one
// before, listed after the field while there is a choice: a click on a
// listed name takes it. Enter runs the line and Esc (or Backspace on an
// empty line) cancels.
//
// slk says what each of its commands does from the page (the
// command-line part, from threadpage_cmdline_fork.go): one the page has
// an action for runs that action here (routes below); any other line
// goes to slk, which runs the command through its own handler or says
// why not. What it says shows in the key line (slk.toast).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // kinds is slk's command names, sorted, and what each does: 'run',
  // 'route' or 'refuse'.
  let kinds = new Map();
  slk.part('command-line', (html) => {
    kinds = new Map([...(html.firstElementChild?.children || [])].map((i) => [i.dataset.name, i.dataset.kind]));
  });

  const say = (state, reason) => reason && slk.toast(reason, state);

  // A command routed to the header menu's item of the column the keyboard
  // is in: the item's own refusal, when it has one, is said.
  const header = (said) => () => {
    const col = slk.headerMenu.col();
    const it = slk.headerMenu.items(col).find((i) => i.said === said || i.key === said);
    if (!it) return slk.toast("slk's commands need a conversation or a thread open.", 'refused');
    if (it.off) return slk.toast(`${it.label}.`, 'refused');
    slk.headerMenu.run(it);
  };
  // A command of the open thread's, routed to the thread column's header
  // item whichever column has the keyboard, as slk's :agent and :retitle
  // act on its thread panel from any pane.
  const thread = (said) => () => {
    const it = slk.headerMenu.items('thread').find((i) => i.said === said);
    if (!it) return slk.toast('Open a thread first.', 'refused');
    slk.headerMenu.run(it);
  };
  // routes is the commands the page runs itself, with what runs them: the
  // marks list for :marks, the pins and bookmarks view for :pins and
  // :bookmarks, as their keys open them
  // (TestPageCommandLineRoutesAreThePages holds them to slk's table).
  const routes = {
    // The menu hangs under the list's header, and under 900 px the list
    // shows only while the keyboard is in it (picker.css): the command
    // takes the keyboard to the list first, where the menu opens.
    ws: () => {
      const pick = document.querySelector('#list .ws-pick');
      if (!pick) return slk.toast('The workspace menu shows when slk is signed in to more than one workspace.', 'refused');
      if (!pick.getClientRects().length) slk.list.enter();
      if (!pick.getClientRects().length) return slk.toast('The workspace menu opens from the channel list, which is hidden now.', 'refused');
      pick.click();
    },
    activity: () => slk.openView('activity', say),
    drafts: () => slk.openView('drafts', say),
    help: () => slk.keys.find((k) => k.keys.includes('?'))?.fn(),
    huddle: header('H'),
    reload: header('Ctrl+R'),
    agent: thread(':agent'),
    retitle: thread(':retitle'),
    suppress: header(':suppress'),
    suppressed: header(':suppressed'),
    marks: () => slk.marksList.open(),
    pins: () => slk.pins.open('pins'),
    bookmarks: () => slk.pins.open('bookmarks'),
  };

  const keyline = document.getElementById('keyline');
  const box = document.createElement('label');
  box.className = 'cmdline';
  box.innerHTML = '<b aria-hidden="true">:</b><input type="text" aria-label="slk\'s command line" autocomplete="off" spellcheck="false"><span class="cands"></span>';
  const field = box.querySelector('input');
  const cands = box.querySelector('.cands');

  // cycle is a Tab completion in progress, as slk's cmdCompletion: the
  // names matched when it started and the one in the field.
  let cycle = null;
  let open = false;

  function start() {
    open = true;
    field.value = '';
    cycle = null;
    cands.replaceChildren();
    keyline.prepend(box);
    keyline.classList.add('cmd-open');
    slk.cursor(field);
    slk.keyline();
  }
  function close() {
    if (!open) return;
    open = false;
    box.remove();
    keyline.classList.remove('cmd-open');
    slk.keyline();
  }

  // complete is slk's completeCommandName: a line holding a space names a
  // command's arguments and completes nothing. It leaves out the names the
  // page refuses every time (kind 'refuse': slk's windows), which typed by
  // hand still go to slk for its reason.
  function complete(back) {
    const line = field.value;
    if (line.includes(' ')) return show(null);
    if (cycle && cycle.names[cycle.at] === line) {
      cycle.at = (cycle.at + (back ? -1 : 1) + cycle.names.length) % cycle.names.length;
    } else {
      const names = [...kinds.keys()].filter((n) => kinds.get(n) !== 'refuse' && n.startsWith(line)).sort();
      if (!names.length) return show(null);
      cycle = { names, at: back ? names.length - 1 : 0 };
    }
    field.value = cycle.names[cycle.at];
    show(cycle);
  }
  // show lists the choice over the field, the one taken marked; a single
  // match adds nothing to what the field shows.
  function show(c) {
    if (!c) cycle = null;
    cands.replaceChildren(...(c && c.names.length > 1 ? c.names.map((n, i) => {
      const s = document.createElement('span');
      s.textContent = n;
      if (i === c.at) s.className = 'at';
      return s;
    }) : []));
    place();
  }
  // place puts the list just over the key line, from the field's left
  // edge, no wider than leaves 16 px to the window's right edge: the
  // names wrap onto another row.
  function place() {
    if (!cands.childElementCount) return;
    const k = keyline.getBoundingClientRect();
    const left = Math.max(8, field.getBoundingClientRect().left);
    cands.style.bottom = `${innerHeight - k.top + 6}px`;
    cands.style.left = `${left}px`;
    cands.style.maxWidth = `${Math.min(560, innerWidth - left - 16)}px`;
  }
  addEventListener('resize', () => open && place());
  // A click on a listed name takes it, as Tab onto it does.
  cands.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the cursor
  cands.addEventListener('click', (e) => {
    const at = [...cands.children].indexOf(e.target.closest('span'));
    if (at < 0 || !cycle) return;
    cycle.at = at;
    field.value = cycle.names[at];
    show(cycle);
  });

  async function run(line) {
    close();
    const name = line.trim().split(/\s+/)[0];
    if (!name) return;
    if (kinds.get(name) === 'route' && routes[name]) return routes[name]();
    const id = newID();
    const team = document.querySelector('#list .ls')?.dataset.team || slk.target().team;
    const res = await slk.post({ type: 'command-line', id, team, channel: '', thread: '', message: '', line });
    if (res?.status !== 202) return slk.toast(res?.text || 'slk did not answer. Look at slk, then try again.', 'failed');
    slk.track(id, (state, reason) => state !== 'pending' && say(state, reason));
  }

  field.addEventListener('keydown', (e) => {
    if (e.isComposing || e.metaKey) return;
    const k = keyName(e);
    if (k === 'Tab') complete(e.shiftKey);
    else if (k === 'Enter') run(field.value);
    else if (k === 'Escape' || (k === 'Backspace' && !field.value)) close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  field.addEventListener('input', () => show(null));
  field.addEventListener('blur', () => slk.holding() || close()); // the hold gives the cursor back

  slk.layer({
    name: 'command-line', label: 'the command line',
    rank: slk.rank.menu,
    open: () => open,
    el: () => box,
    inPlace: true,
    mode: slk.mode({
      active: () => open,
      hints: () => [
        { keys: ['Tab'], label: 'Complete' },
        { keys: ['↵'], label: 'Run' },
        { keys: ['Esc'], label: 'Cancel', run: close },
      ],
    }),
  });
  slk.action({
    name: 'command-line',
    label: "Open slk's command line",
    hint: 'Commands',
    key: ':',
    order: 99,
    inList: true,
    group: "slk's commands",
    at: 'everywhere',
    applies: () => true,
    run: start,
  });
})();

// What Enter does where a message is written: the thread's reply box and
// the channel's message box (box.js), the box a message is edited in
// (edit.js) and the Claude Code panel's box (session.js). It is one
// setting for all of them (page.compose_enter, internal/settings): Enter
// sends what the box holds, as the page always did, or starts a new line
// in it, as the Slack app's "When writing a message, press Enter to"
// chooses. Under either value Shift+Enter starts a new line, and ⌘ Enter
// and Ctrl+Enter send.
//
// Every box asks here whether a key sends (sends) and names its keys
// from here (cap, word, hints), so no box differs from another and no
// hint names a key that does something else. Enter keeps the meanings
// that come before a box's own, under either value: it chooses the row
// of an open list (complete.js), where the cap on the box's button is
// dimmed (listOver). A one-line field (search, Jump, a
// title, the command line) is no message box: Enter acts there always.
//
// The value is read as the key is pressed, from the root element, where
// slk writes it as it serves the page and the page with every change
// (the setting's PageAttr; settings.js, show): an Enter pressed before
// the page has read its settings does not send a message he meant to go
// on writing. A change of the attribute draws each box's hints again
// (show) and touches no box's text.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;

  // newLine says a plain Enter starts a new line in a message box.
  const newLine = () => root.dataset.composeEnter === 'newline';

  // inBox says el is a box a message is written in.
  const inBox = (el) => !!el?.matches?.('.box textarea, .editor textarea, #session-box');

  // startsLine says the keydown e is a plain Enter in the message box
  // that has the cursor, where he set Enter to start a new line. It is
  // typing, as Shift+Enter is (page.js: typedOn, startsLines).
  const startsLine = (e) => e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && newLine() && inBox(document.activeElement);

  // sends says the keydown e, in a message box, sends what the box holds.
  // Shift keeps Enter a new line and Alt keeps its own meaning in each
  // box, alone or with ⌘ or Ctrl (box.js: from the reply box it sends to
  // the channel too, from the channel's it sends).
  const sends = (e) => e.key === 'Enter' && !e.shiftKey && !e.altKey && (e.metaKey || e.ctrlKey || !newLine());

  // cap is the key that sends as a key cap names it, word as a sentence
  // does. A key with a modifier is written with a plus, as the key line
  // writes Shift+↵ and Alt+↵.
  const cap = () => (newLine() ? '⌘+↵' : '↵');
  const word = () => (newLine() ? '⌘+Enter' : 'Enter');

  // hints is a box's hints for the key that sends, named label, and for
  // the key that starts a new line: one key each, as the key line shows
  // them, or with all every key that does the same, as All keys lists
  // them.
  function hints(label, run, all = false) {
    const send = newLine() ? ['⌘+↵', 'Ctrl+↵'] : ['↵', '⌘+↵', 'Ctrl+↵'];
    const line = newLine() ? ['↵', 'Shift+↵'] : ['Shift+↵'];
    return [
      { keys: all ? send : send.slice(0, 1), label, run },
      { keys: all ? line : line.slice(0, 1), label: 'New line' },
    ];
  }

  // caps writes the key that sends on every key cap on the page that
  // names it (kbd.sendkey: Send's in each box, Save's in the edit box).
  // A cap that is off the page is written as it goes on (edit.js).
  function caps() {
    for (const k of document.querySelectorAll('kbd.sendkey')) k.textContent = cap();
  }

  // show draws the key that sends again wherever a box names it: the
  // key caps, the panel's button and the key line. It runs when the
  // root's attribute changes, whoever wrote it: settings.js has no list
  // of what follows a setting but the look's and the theme's.
  function show() {
    caps();
    slk.session.sendKey();
    slk.keyline();
  }
  caps();
  new MutationObserver(show).observe(root, { attributeFilter: ['data-compose-enter'] });

  // listOver says a list opened over the message box area is in
  // (complete.js), or closed again. While it is open no Enter sends the
  // box: the cap on the box's button is dimmed, at its width.
  function listOver(area, open) {
    area.closest('.box, .editor')?.querySelector('kbd.sendkey')?.classList.toggle('off', open);
  }

  slk.enterKey = { newLine, inBox, startsLine, sends, cap, word, hints, listOver };
})();

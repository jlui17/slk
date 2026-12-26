// Every way a person sends slk an action from the page, and where the
// page must show at once that it was taken (CLAUDE.md, "Every press shows
// at once that it was taken"). tools/pagetest/feedback.mjs presses each
// row of presses and holds it to the rule; tools/pagetest/static.mjs
// fails on an action type of slk's (pageActions,
// internal/ui/threadpage_actions_fork.go) that is in none of presses,
// undriven and noPress, so a new action gets a row the day it is added.
//
// A row of presses:
//
//   type   the action it sends
//   way    the press, in words
//   setup  presses made first, to put the keys where the press needs them;
//          { until, still } waits for what one of them asked slk for,
//          and until a press on still (a selector) acts
//   press  { click: selector } or { keys: [...] }
//   repeat  the presses that make the same press again, where press alone
//          does not (the list of actions closed as it ran the row)
//   on     a selector the thing that carries the sign must match: what
//          was pressed. null when nothing on the page was pressed (a
//          letter key that acts on no message); such a row owes 'frame'
//          until its sender names what shows the wait
//   line   for a type that moves the keys: the key line's word for the
//          wait
//   stays  why the sign does not go when slk says done (an app's button
//          waits for the app's answer, press.js)
//   takesAgain  slk takes a second one while the first waits (again in
//          pageActions: reply, send, attach, react), so the page sends it
//   changes  the act changes something in Slack (a reaction, a mark, an
//          app's button): with no answer he checks before he presses
//          again. Without it the act opens, closes or moves, and he
//          presses again
//   owes   what the row fails today, by name; feedback.mjs fails on an
//          owed name that passes, so a fix takes its mark off here:
//            frame     one frame after the press, the sign is on `on`
//            fill      in that frame what was pressed has the pressed
//                      fill, 1.2 to 1 or more against the ground (a
//                      primary button: its own colour, thinner)
//            first     in that frame the arc is in the icon's or the
//                      glyph's place, or what the arc will replace is
//                      drawn dim
//            arc       once the arc shows: one arc, its stroke 1.5 px
//                      on the screen, square and 13 px wide at most, no
//                      wider or taller than what it replaces (an icon's
//                      or a glyph column's box, words, the ink of an
//                      emoji or of first glyphs), its middle within
//                      0.5 px of the middle of that
//            second    the same press again, before slk answers, sends
//                      nothing more; for a takesAgain row it sends another
//            line      the key line names the wait
//            still     what was pressed, and everything beside it in its
//                      parent, is drawn where it was: before the press,
//                      after it, with the arc, and after slk's answer
//            ends      the sign goes when slk says done
//            refused   slk refusing it: the sign goes and the reason is
//                      in view
//            beside    the refusal's reason stands within 80 px of what
//                      was pressed, or of the message it is in
//            noanswer  slk giving no answer (its server's error, with no
//                      words): the sign goes and words that say so are
//                      in view
//            again     with no answer the words are "slk did not
//                      answer. Press <what> again.", or for a row that
//                      changes "slk did not answer. Check … before you …
//                      again."
//            lost      slk letting go of its outcome: the sign goes and
//                      words that say so are in view
//            stopped   for a type that moves the keys: he stops waiting
//                      (Esc), the sign goes and the same press sends again
//            clickstops  the same, by a click on the key line's "Esc Stop
//                      waiting"
export const presses = [
  { type: 'react', way: 'a click on a reaction', press: { click: '#col-chan button.react' }, on: 'button.react', changes: true, takesAgain: true },
  { type: 'open-thread', way: 'a click on the replies line', press: { click: '#col-chan button.replies' }, on: 'button.replies', line: 'Opening…' },
  { type: 'mark-unread', way: 'U on the selected message', setup: [{ keys: ['k'] }], press: { keys: ['U'] }, on: 'article.msg', changes: true },
  // The list of actions runs a row as its key would: the sign is on the
  // message it acts on, as the list closes with the row he pressed. The
  // same press again is the list opened again and the row run again: an
  // Enter alone, with the list closed, is the message's own Enter (in the
  // channel it opens the thread).
  { type: 'mark-unread', way: 'Enter on "Mark unread" in the list of actions (Ctrl+K)', setup: [{ keys: ['k'] }, { keys: ['Ctrl+K', ...'mark unread'] }], press: { keys: ['Enter'] }, repeat: [{ keys: ['Ctrl+K', ...'mark unread'] }, { keys: ['Enter'] }], on: 'article.msg', changes: true },
  { type: 'begin-edit', way: 'E on his own message', setup: [{ click: '#col-chan article.msg.own .body p' }], press: { keys: ['E'] }, on: 'article.msg', line: 'Opening…' },
  { type: 'copy', way: 'y on the selected message', setup: [{ keys: ['k'] }], press: { keys: ['y'] }, on: 'article.msg', owes: ['second', 'again'] },
  { type: 'open-link', way: 'a click on a link in a message', press: { click: '#col-chan .body a[href^="https://acme.slack.com/"]' }, on: 'a[href]', line: 'Opening…' },
  { type: 'open-conversation', way: 'a click on a row of the channel list', press: { click: '#list .lrow[data-id="C3"]' }, on: 'button.lrow', line: 'Opening…' },
  // The card's shade opens inside the press, and with it goes the page's
  // report of what he looks at (look.js): no request the sign waits for.
  { type: 'profile', way: "a click on a message's author", press: { click: '#col-chan article.msg .who .name' }, on: '.who .name' },
  { type: 'press', way: "a click on an app's button", press: { click: '#col-chan button.press.main' }, on: 'button.press', line: 'Sending…', changes: true, stays: 'until the app draws the message again' },
  { type: 'close-thread', way: "a click on the thread's ✕", press: { click: '#col-main button.x' }, on: 'button.x', line: 'Closing…' },
  { type: 'close-thread', way: 'q', setup: [{ click: '#col-main article.msg .body p' }], press: { keys: ['q'] }, on: null, line: 'Closing…', owes: ['frame'] },
  { type: 'walk-unread', way: 'a', press: { keys: ['a'] }, on: null, line: 'Moving…', owes: ['frame'] },
  // Enter is pressed in Jump's field: the sign is on the row the keys are
  // on. It owes still, which measures the selected message (there is none
  // under Jump, and the row itself goes as Jump closes), and again: with
  // no answer Jump says "Look at slk, then try again.", not which key.
  // f is a letter key and its request names no message: the sender names
  // the selected message, which carries the sign (picker.js, send).
  { type: 'pin-thread-in-place', way: 'f on a message of the conversation', setup: [{ click: '#col-chan article.msg .body p' }], press: { keys: ['f'] }, on: 'article.msg' },
  { type: 'jump', way: 'Enter on a row of Jump (Ctrl+P)', setup: [{ keys: ['Ctrl+P', ...'rent'] }, { until: "document.querySelectorAll('.jump-row').length === 1", still: '.jump-row' }], press: { keys: ['Enter'] }, on: '.jump-row', line: 'Opening…', owes: ['still', 'again'] },
];

// undriven is every type a person sends that feedback.mjs does not press
// yet, under what its row needs first. Nothing holds these to the rule:
// each is a debt, and a row in presses takes it off.
export const undriven = {
  'a scene with the box and a file to attach': ['reply', 'send', 'attach', 'detach', 'edit', 'delete', 'remove-preview', 'load-images'],
  'a scene with a layer open over the page (a menu, a picker, a card)': [
    'message-more', 'open-link-in', 'forward-list', 'forward', 'open-search-result', 'hide-author', 'unhide-author', 'copy-profile', 'people-list',
    'open-direct-message', 'presence', 'set-status', 'marks-list', 'set-mark', 'set-channel-mark', 'jump-to-mark', 'delete-mark', 'pins-list', 'pins-open', 'shortcut-list', 'shortcut-run',
    'search-here', 'search-step', 'command', 'command-line', 'read-session-options', 'set-session-option', 'show-pane',
  ],
  'a scene with a view over the conversation (Threads, Activity, Drafts, Inbox, an app\'s Home)': [
    'open-view', 'threads-open', 'activity-open', 'activity-read', 'activity-unread-only', 'drafts-open', 'drafts-delete', 'inbox-open', 'inbox-done', 'toggle-activity', 'apphome-tab', 'apphome-press',
  ],
  'a scene with the pinned sidebar and a thread\'s header': [
    'unpin-thread', 'settle-thread', 'unsettle-thread', 'snooze-thread', 'wake-thread', 'open-pinned-thread', 'undo-thread-move', 'rename-thread', 'auto-rename-thread', 'set-thread-group',
    'new-thread-group', 'edit-thread-group', 'ungroup-threads', 'place-thread', 'place-thread-group', 'pin-thread', 'show-thread-full', 'close-unpinned-thread',
  ],
  'a scene with a Claude Code session': ['start-session', 'send-to-session', 'answer-session', 'interrupt-session', 'stop-session', 'continue-session'],
  'a scene with a Slack link, a channel mention and a form': ['open-slack-link', 'open-mentioned-channel', 'form-submit', 'form-close', 'form-open-in-slack'],
  'a scene with the header\'s controls and more than one workspace': ['star', 'switch-workspace', 'dm-order', 'walk-mentions', 'walk-history', 'back-jump'],
  'a scene with Settings open': ['set-setting', 'reset-setting', 'add-theme', 'remove-theme'],
  'a scene with Folded messages (its dialog, and its lists of rules)': ['save-fold-rule', 'set-fold-rule-on', 'remove-fold-rule', 'move-fold-rule', 'undo-fold-rule'],
};

// noPress is every type no press of the reader's sends, and why: the
// page posts it alone (postedAlone, internal/gui/actions.go), or its
// sender shows the wait in a part of its own that slk answers with
// (quiet in pageActions; page.js, neverNamed).
export const noPress = {
  older: 'posted alone', newest: 'posted alone', draft: 'posted alone', 'complete-list': 'posted alone', 'jump-list': 'posted alone', 'emoji-list': 'posted alone',
  'threads-more': 'posted alone', 'inbox-fetch': 'posted alone', 'preview-thread': 'posted alone', 'status-emoji-list': 'posted alone', 'draft-preview': 'posted alone', 'fold-rule-preview': 'posted alone',
  'hidden-list': 'quiet: the Hidden people list says "Asking slk…" until its part comes',
  'presence-open': 'quiet: the status menu opens at once and its rows come with its part',
};

// ownSigns is every script but pending.js that draws a wait of its own,
// with how many of its lines do (they set aria-busy or name 'busy') and
// why the page's sign is not what says it.
export const ownSigns = {
  'page.js': [1, 'slk.results: a field whose results are on their way says "Searching…" beside it'],
  'press.js': [1, 'the word "Sending" inside an app\'s button, for a reader who cannot see the arc: it takes no room, and the button carries the page\'s sign (slk.sign) until the app answers'],
  'presence.js': [1, 'a row of the status menu says "Waiting for Slack" while the menu stays open'],
  'listsort.js': [1, 'the direct messages\' order button dims until slk has the order'],
  'delete.js': [1, 'the message says "Deleting" beside its name, the one sign of that wait: the delete posts with on: null'],
  'forward.js': [1, 'the note under the message names who it goes to'],
  'more.js': [2, 'the notes under the message say what is fetched or removed'],
  'channelmention.js': [1, 'the note under the message says slk is asking Slack what the channel is called: words the arc does not say'],
  'session.js': [3, 'the Claude Code panel\'s box: an interrupt on its way is a dotted ring on every Interrupt of the box until the turn ends, which is later than slk\'s answer, and a choice of an option shows dim on its chip, as the item pressed closes with its menu; both post with on: null'],
};

// landings declares, for each action slk takes from the page (pageActions
// in internal/ui, the wire's types in internal/gui), where its commit
// leaves his keys (W2): the ground part it names, 'here' (the ground
// part his act was in when it sent it: an edit box, a button's answer),
// 'returns' (it closes what has his keys), 'opens a layer', or 'stays'
// (it moves no keys, and W2 never takes it). 'channel|thread' names the
// conversation or its thread, as slk picks, as Slack does (a next
// unread, a jump, a mark, an Inbox row, a link, another workspace, a
// send or a reply that is a slash command such as /open, a command
// from the command line (:open) or the commands menu, a message
// shortcut, a link or an app Home's button that opens a conversation or
// a thread): his own act names where it goes, from a box or a layer.
// tools/pagetest/static.mjs fails on a type with no entry.
const landings = {
  reply: 'channel|thread', send: 'channel|thread', 'open-thread': 'thread', 'close-thread': 'channel|thread', older: 'stays', newest: 'stays',
  draft: 'stays', 'complete-list': 'stays', attach: 'stays', detach: 'stays',
  'open-conversation': 'list', 'jump-list': 'stays', jump: 'channel|thread', 'open-search-result': 'channel|thread',
  react: 'stays', 'emoji-list': 'stays', 'begin-edit': 'here', edit: 'here', delete: 'channel|thread', press: 'here', 'open-link': 'channel|thread',
  'load-images': 'stays', 'message-more': 'stays', copy: 'stays', 'open-link-in': 'stays', 'forward-list': 'stays', forward: 'stays', 'remove-preview': 'stays',
  'open-view': 'channel', 'threads-open': 'thread', 'threads-more': 'stays', 'activity-open': 'channel|thread', 'activity-read': 'stays', 'activity-unread-only': 'stays',
  'drafts-open': 'channel|thread', 'drafts-delete': 'stays', 'inbox-open': 'channel|thread', 'inbox-done': 'stays', 'inbox-fetch': 'stays',
  'mark-unread': 'stays', command: 'channel|thread', star: 'stays', 'hide-author': 'stays', 'hidden-list': 'stays', 'unhide-author': 'stays',
  'walk-unread': 'channel|thread', 'walk-mentions': 'channel|thread', 'walk-history': 'channel|thread', 'open-slack-link': 'channel|thread', 'toggle-activity': 'channel',
  'switch-workspace': 'channel|thread', 'open-mentioned-channel': 'channel|thread', 'show-pane': 'stays',
  'set-mark': 'stays', 'set-channel-mark': 'stays', 'jump-to-mark': 'channel|thread', 'back-jump': 'channel|thread', 'delete-mark': 'stays', 'marks-list': 'stays',
  profile: 'stays', 'copy-profile': 'stays', 'people-list': 'stays', 'open-direct-message': 'channel',
  presence: 'stays', 'set-status': 'stays', 'presence-open': 'stays', 'status-emoji-list': 'stays',
  'pins-list': 'stays', 'pins-open': 'channel|thread', 'dm-order': 'stays', 'search-here': 'channel|thread', 'search-step': 'channel|thread',
  'form-submit': 'returns', 'form-close': 'returns', 'form-open-in-slack': 'returns', 'shortcut-list': 'stays', 'shortcut-run': 'channel|thread',
  'apphome-tab': 'channel', 'apphome-press': 'channel|thread', 'command-line': 'channel|thread', 'draft-preview': 'stays', look: 'stays',
  // Folded messages (foldrules.js, folddialog.js): a rule changes how
  // messages are drawn where he is; a rule saved closes the dialog it
  // was saved from.
  'save-fold-rule': 'returns', 'set-fold-rule-on': 'stays', 'remove-fold-rule': 'stays', 'move-fold-rule': 'stays', 'undo-fold-rule': 'stays', 'fold-rule-preview': 'stays',
  // Pinned threads (pinned.js, picker.js, threadstate.js): an open of a
  // pinned thread, and a pin with open, open it in slk's thread panel; a
  // move in the sidebar, its Undo, a change of a thread group, the preview
  // and a Claude Code session move none of the reader's keys (the sidebar puts its
  // own row back by its late arrival).
  'open-pinned-thread': 'thread', 'pin-thread': 'thread', 'unpin-thread': 'stays', 'settle-thread': 'stays', 'unsettle-thread': 'stays',
  'snooze-thread': 'stays', 'wake-thread': 'stays', 'undo-thread-move': 'channel|thread', 'preview-thread': 'stays', 'start-session': 'stays',
  'send-to-session': 'stays', 'answer-session': 'stays', 'interrupt-session': 'stays', 'stop-session': 'stays', 'set-session-option': 'stays',
  'read-session-options': 'stays', 'continue-session': 'stays',
  'rename-thread': 'stays', 'auto-rename-thread': 'stays', // a pinned thread's title (pinnedtitle.js)
  'set-thread-group': 'stays', 'new-thread-group': 'stays', 'edit-thread-group': 'stays', 'ungroup-threads': 'stays',
  // Settings (settings.js): a setting and a theme file name no place.
  'set-setting': 'stays', 'reset-setting': 'stays', 'add-theme': 'stays', 'remove-theme': 'stays',
  'place-thread': 'stays', 'place-thread-group': 'stays', // a row or a group dragged to a place (pinneddrag.js)
  // A thread listed in the sidebar without a pin, and taken out of it
  // (unpinned.js, pinned.js): slk's place stays; the page's own t moves
  // the view, and the close-thread that follows the second closes the
  // thread (columns.js).
  'show-thread-full': 'stays', 'close-unpinned-thread': 'stays', 'pin-thread-in-place': 'stays',
};

// groundMoves gives, for each type whose landing is a ground part (landings),
// what its commit may change of the ground, each part with one rule for
// its target (rowOf):
//   named      the target his request named: the conversation it names
//              (the mentioned one for open-mentioned-channel, the view
//              for open-view), the thread it names, closed when it names
//              none (open-thread names its message, whose thread it is)
//   closed     the part is closed after it
//   same       the part keeps its target: only what it shows changes
//   slk picks  the request cannot name the target before slk's answer,
//              as slk's terminal moves (each says why)
// A part a row does not list is not his request's to change.
// tools/pagetest/static.mjs fails on a type with a ground landing and no
// row.
const movesSame = { channel: 'same', thread: 'same' };
const movesPicks = { channel: 'slk picks', thread: 'slk picks' };
const groundMoves = {
  // A reply or a send of text moves nothing: his next words go to the
  // same box. One whose text is a slash command is slashMoves'.
  reply: movesSame, send: movesSame,
  'open-thread': { channel: 'same', thread: 'named' }, 'close-thread': { channel: 'same', thread: 'closed' },
  'open-conversation': { channel: 'named', thread: 'closed' }, jump: { channel: 'named', thread: 'closed' },
  'open-search-result': { channel: 'named', thread: 'named', cover: 'closed' },
  'begin-edit': movesSame, edit: movesSame, press: movesSame, delete: movesSame, 'search-here': movesSame, 'search-step': movesSame, 'shortcut-run': movesSame, 'apphome-press': movesSame,
  // slk reads the link: a conversation, a message or a thread.
  'open-link': movesPicks, 'open-slack-link': movesPicks,
  'open-view': { channel: 'named', thread: 'closed' }, 'threads-open': { channel: 'same', thread: 'named' },
  // The Activity and Drafts rows are named by their keys: slk reads
  // where each goes (a thread, or a message in its conversation).
  'activity-open': movesPicks, 'drafts-open': movesPicks,
  'inbox-open': { channel: 'named', thread: 'named', cover: 'closed' },
  // A command of the header's menus does what slk's command does.
  command: movesPicks,
  // The next unread, the next mention, back and forward in slk's history,
  // Activity or back, another workspace's last place, a mark, the last
  // jump, a direct message Slack opens or finds, a line of slk's command
  // line: slk works each out from what it holds.
  'walk-unread': movesPicks, 'walk-mentions': movesPicks, 'walk-history': movesPicks, 'switch-workspace': movesPicks,
  'jump-to-mark': movesPicks, 'back-jump': movesPicks, 'command-line': movesPicks,
  // Activity or back leaves the thread as it is (pageToggleActivity).
  'toggle-activity': { channel: 'slk picks', thread: 'same' },
  // A direct message Slack opens or finds; every switch closes the thread.
  'open-direct-message': { channel: 'slk picks', thread: 'closed' },
  'open-mentioned-channel': { channel: 'named', thread: 'closed' },
  // A bookmark goes to its link, and a pin's thread is slk's.
  'pins-open': { ...movesPicks, cover: 'closed' },
  // An app's Home is named by slk's view of it.
  'apphome-tab': { channel: 'slk picks', thread: 'same' },
  // A pinned thread opens in the thread panel, the conversation as it is.
  'open-pinned-thread': { channel: 'same', thread: 'named' }, 'pin-thread': { channel: 'same', thread: 'named' },
  // An Undo moves nothing of slk's: the page lands his keys (pageLands).
  'undo-thread-move': movesSame,
};

// slashMoves is a reply's or a send's row when its text is a slash
// command (slashText, as movesPlace tests it): /open or /msg goes where
// its text says, as slk reads it.
const slashMoves = { reply: movesPicks, send: movesPicks };

// threadsViewMoves is the row of a request for the Threads view (the
// view's open, or the Jump list's Threads row): slk opens the view's
// selected thread (ThreadsViewActivatedMsg), which the request cannot
// name.
const threadsViewMoves = { 'open-view': { channel: 'named', thread: 'slk picks' }, jump: { channel: 'named', thread: 'slk picks' } };
// threadsViewID is the Jump list's Threads row (channelfinder.ThreadsViewID).
const threadsViewID = '__slk_view_threads';
// rowOf is the row a request's commit is held to, from what it named.
const rowOf = (named) => (named.slash && slashMoves[named.type]) || (named.view === 'threads' && threadsViewMoves[named.type]) || groundMoves[named.type] || {};

// namesPlace says, for each type with a groundMoves row, whether his
// request names where it goes: a row, a link, a mark, a workspace or a
// tab he picked. Its commit approves the parts it lands him in
// (namedLanding) even where slk had put them there before it, so his own
// jump to where slk moved under a layer is never left as slk's move. A send or
// a reply (a slash command's too) lands where he already is; the next
// unread or mention, slk's history and its commands go where slk works
// out. tools/pagetest/static.mjs fails on a groundMoves type with no
// entry, and on an entry for another type.
const namesPlace = {
  reply: false, send: false, 'open-thread': true, 'close-thread': false, 'open-conversation': true, jump: true, 'open-search-result': true,
  'begin-edit': false, edit: false, press: false, delete: false, 'search-here': false, 'search-step': false, 'shortcut-run': false, 'apphome-press': false,
  'open-link': true, 'open-slack-link': true, 'open-view': true, 'threads-open': true, 'activity-open': true, 'drafts-open': true, 'inbox-open': true,
  command: false, 'walk-unread': false, 'walk-mentions': false, 'walk-history': false, 'switch-workspace': true, 'jump-to-mark': true, 'back-jump': false,
  'command-line': false, 'toggle-activity': false, 'open-direct-message': true, 'open-mentioned-channel': true, 'pins-open': true, 'apphome-tab': true,
  'open-pinned-thread': true, 'pin-thread': true, 'undo-thread-move': false,
};
// namedLanding is the parts of place a commit of sent lands him in by
// his naming (namesPlace): each part its row names that holds the named
// target, and each part whose target slk picks that is open.
const namedLanding = (sent, place) => (sent.named.slash || !namesPlace[sent.type] ? [] : Object.entries(rowOf(sent.named))
  .filter(([p, rule]) => place.parts[p] && (rule === 'slk picks' || (rule === 'named' && meets(rule, place.parts[p], '', p, sent.named))))
  .map(([p]) => p));

// onAMessage is the types that act on one message: slk refuses each when
// the message it names is not in its pane (pageMessage in internal/ui).
// post refuses one that names no message the page shows there
// (shownMessage) before slk hears of it, so a key or a click that found no
// message sends nothing.
const onAMessage = new Set(['react', 'begin-edit', 'edit', 'delete', 'press', 'load-images', 'message-more', 'copy', 'open-link-in', 'forward', 'remove-preview', 'mark-unread', 'open-thread', 'shortcut-run', 'profile', 'open-mentioned-channel', 'hide-author', 'set-mark']);
// shownMessage says whether the page shows the message action names, in
// the conversation or thread it names (slk.message's id and slk.place):
// a name of the page's own, never one only trimmed or shaped like one.
const shownMessage = (a) => ['m-', 'c-'].some((p) => {
  const el = a.message ? document.getElementById(p + a.message) : null;
  return !!el?.matches('article.msg') && slk.place(el) === `${a.team || ''} ${a.channel || ''}/${a.thread || ''}`;
});

// pageLands is the types whose answer the page itself lands his keys on
// (landing.js: a pin opened, a search match; edit.js: a saved edit
// closes its box; delete.js: the message his keys were on goes), though
// slk's place may not move: W2 takes their commits as a mover's.
slk.pageLands = new Set();


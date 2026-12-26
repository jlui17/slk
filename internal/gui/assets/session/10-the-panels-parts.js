// The Claude Code panel (docs/fork.md, "Claude Code beside the thread"):
// the session that follows the open pinned thread, beside it in the
// thread view of the t3 look, drawn from the session part slk renders
// (internal/gui/sessionpanel.go). slk words all of it: the state, the
// transcript, the ask, why it stopped. This script places the part's
// slots in the panel, keeps what is the page's own (the box he writes
// in, whether he hid the panel, where the transcript is scrolled), and
// sends the actions its controls name, each on the thread the part was
// drawn for.
//
// The panel sits in the thread's column (#col-main), so the gate counts
// it as the thread's: beside the thread from 1100 px, under it below.
// It shows while the part is drawn for the thread the page shows, a
// session follows that thread, and he has not hidden it (s, its chip,
// the panel's hide button); it shows again for a session that starts.
// A pinned thread with no session shows it only when he asks (s, or the
// header's control): before its first session it is an empty transcript
// and the box, with the cursor in it, as T3 Code shows a new thread
// (docs/fork.md, "A session starts on his first message"). It asks slk
// for the thread's kept options (read-session-options) and shows them in
// the row, so he chooses them before anything starts. The session starts
// when he sends his first message, with what the row shows; hiding the
// panel starts nothing and keeps his choice and his words.
//
// The keyboard is in the panel or not, a state of the page's own as in
// the pinned sidebar (pinned.js): l from the thread moves it here
// (columns.js), h or Esc back. While it is here: j and k scroll, i (or
// Enter) goes to the box, o opens or folds the line the keyboard is on,
// or else the newest line in view that opens, r shows what it runs in the background or folds it
// (sessionwork.go), x interrupts a turn, X stops the session, y
// and n answer the open ask, s hides the panel; c continues a stopped
// session slk can resume (its card has Continue). y, n, X, c, a press on
// a button that starts a session and Enter in the box act only on a
// control that has been still for the press's still time (slk.keyStill):
// a key pressed as the card or the panel appears, as one card replaces
// another, as the session stops (what Enter does is new) or as an ask
// opens or closes (the Send button's word changes) does nothing. x presses no control and waits the box's still time
// (primarySlkAt). An answer names the ask it was drawn for, which slk and
// the claude host check again. Only his own key or click starts a session.
//
// Under the box, the options row (sessionoptions.go) shows the model
// with its effort and speed, the permission mode, where the session runs
// and Chrome (or, with none running, what the next one starts with); m,
// p, W and b in the panel, or a click on one, open its menu, a layer: j
// and k move, Enter or a click chooses, Esc closes. Where, Chrome and
// the speed are set when a session starts: while one runs W and b open
// nothing and say so, and the model's menu says the speed in a row that
// cannot be chosen. A choice acts only inside his own act, on an item
// that has been still for the still time, and only with a name the page
// offers (offered); the row changes once slk shows the host's word for
// it.
//
// The box, the options row, the foot and the card's buttons with what it
// says of them are on screen in a window of any height (fit): a panel
// too short for its whole card puts the card's first line beside its
// buttons and drops claude's stderr, then takes the height it needs from
// the thread above it.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const keys = slk.pinned.keys;
  const make = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
  const t3 = () => document.documentElement.dataset.look === 't3';
  const visible = (el) => !!el && el.getClientRects().length > 0;

  let root = null; // the part's .sp as slk sent it, or null for none
  slk.part('session', (html) => {
    root = html.firstElementChild || null;
  });

  // ---------- The panel ----------

  const panel = make('aside', 'sp-panel');
  panel.id = 'session';
  panel.setAttribute('aria-label', 'Claude Code session');
  // The head and the foot are the part's slots themselves; the
  // transcript and the card go into boxes of the page's own.
  const headSlot = make('div', 'sp-head');
  const talk = make('div', 'sp-scroll');
  const cardSlot = make('div', 'sp-cardslot');
  const dock = make('div', 'sp-dock');
  const field = make('textarea', 'sp-field');
  field.id = 'session-box';
  field.rows = 2; // its least height, T3 Code's composer's: two lines (fitField)
  field.setAttribute('aria-label', 'Tell Claude Code');
  // The box's button, in its foot row's right end, drawn as T3 Code's
  // composer draws its own: one round control, a shape and no word. An
  // arrow sends (Enter's move); while the session works it queues, with
  // the queue's shape (Claude Code takes the prompt when its turn ends;
  // it does not steer it), and with the box empty it interrupts (x's
  // move), the square on the foreground's fill. With an ask open the
  // arrow denies it in his words. With nothing typed there is nothing to
  // send, and it is dim (.sp-none). Its title says the word and the key,
  // its aria-label the word. When slk changes its meaning (a turn starts
  // or ends, an ask opens or closes) it is a new button, so a press aimed
  // at the old one, within the still time, does nothing; typing changes
  // it in place, in one place at one size, so Enter right after typing
  // still sends. While it works with text typed, a second round control
  // beside it interrupts. A move with no key of its own here is made by
  // the key that sends (enterkey.js).
  const primaries = {
    send: { action: 'send-to-session', word: 'Send', shape: 'send' },
    // A session that comes back (no process runs it, nobody ended it):
    // his message starts it again, with what the row shows.
    wake: { action: 'send-to-session', word: 'Send', shape: 'send', title: 'Send: Claude Code starts again and takes it' },
    // No session yet, or a stopped one slk cannot continue: his message
    // starts one, as its first.
    begin: { action: 'start-session', word: 'Send', shape: 'send', title: 'Send: Claude Code starts with it' },
    starting: { action: 'start-session', word: 'Send', shape: 'send', title: 'Claude Code is starting: Send takes your next message once it runs' },
    continuing: { action: 'send-to-session', word: 'Send', shape: 'send', title: 'Claude Code is continuing: Send takes your next message once it runs' },
    queue: { action: 'send-to-session', word: 'Queue', shape: 'queue', title: 'Queue: Claude Code takes it when its turn ends' },
    deny: { action: 'answer-session', word: 'Deny', shape: 'send', title: 'Deny with these words' },
    interrupt: { action: 'interrupt-session', word: 'Interrupt', key: 'x', shape: 'square', title: 'Interrupt its turn' },
  };
  const shape = (inner, cls = 'i') => `<svg class="${cls}" viewBox="0 0 16 16" aria-hidden="true">${inner}</svg>`;
  const shapes = {
    send: shape('<path d="M8 13V3.5M3.75 7.5 8 3.25l4.25 4.25"/>'),
    queue: shape('<path d="M2.75 4.5h10.5M2.75 8h5.5M2.75 11.5h3.5M11.5 8.25v5.5M8.75 11h5.5"/>'),
    square: shape('<rect x="4" y="4" width="8" height="8" rx="1.5"/>', 'i sq'),
    // An interrupt on its way: the dotted ring, the page's sign for what
    // it does not know yet (pinned.go, ShapeDottedRing), in a .busy span,
    // which is no part of what the control says (page.js, identity).
    pending: `<span class="busy">${shape('<circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/>')}</span>`,
  };
  let sendBtn = make('button', 'sp-send');
  let primaryMode = '';
  let primarySlk = ''; // what of slk's the button's meaning came from
  // primarySlkAt is when the reader could first see the last change of
  // what a press on the box does that no key of his made in it: slk's
  // (an ask, a turn), another thread's words or a refusal's in the box,
  // the button his click's send turned. A stamp of the page's
  // (slk.shownStamp): no time until the frame that shows the change is
  // on screen, so a press before that, or less than the still time
  // after it, does nothing, however long the page took to paint.
  let primarySlkAt = { at: -Infinity };
  const pressStillMs = 400; // the press's still time (page.js, clickStill)
  const intBtn = make('button', 'sp-int');
  intBtn.type = 'button';
  intBtn.dataset.action = 'interrupt-session';
  intBtn.title = 'Interrupt its turn (x)';
  intBtn.setAttribute('aria-label', 'Interrupt');
  intBtn.innerHTML = shapes.square;
  intBtn.hidden = true;
  // interrupting is the thread (boxKey) whose turn he interrupted, until
  // that turn ends or the wait for it does (interruptWaitMs): its
  // Interrupt shows the pending sign and takes no other press.
  let interrupting = '';
  const interruptWaitMs = 10000; // the wait for a turn he interrupted to end, as long as the page's other waits for slk (forms.js)
  let interruptWait = 0; // that wait's timer
  let interruptOn = null; // the interrupt on its way: what ends an earlier one ends nothing of it
  // The box: the field, and under it in the same card its foot row, as
  // T3 Code's composer has its footer. At the row's left what slk says of
  // the session's options (saysSlot: "Next session", a warning, a line)
  // and, while his words would deny an open ask, what Enter does with
  // them (doesNote: the arrow alone does not say it), or, with words
  // typed, that his interrupt is on its way (pendingNote: the box's hint,
  // which says it in an empty box, is not there then); at its right the
  // controls (ctlRow): slk's chips for the model and the mode (optsSlot),
  // then the box's own buttons. Under the box, the foot (footSlot): the
  // folder, and the chips for where it runs and Chrome.
  const saysSlot = make('div', 'sp-says');
  const doesNote = make('span', 'sp-does');
  const doesKey = slk.keyCap(slk.enterKey.cap());
  doesKey.className = 'sendkey'; // enterkey.js writes it again when the key that sends changes
  doesNote.append(doesKey, ` ${primaries.deny.title}`);
  doesNote.hidden = true;
  const pendingNote = make('span', 'sp-does');
  pendingNote.hidden = true;
  const optsSlot = make('div', 'sp-opts');
  const ctlRow = make('div', 'sp-ctls');
  ctlRow.append(optsSlot, intBtn, sendBtn);
  const boxFoot = make('div', 'sp-boxfoot');
  boxFoot.append(saysSlot, doesNote, pendingNote, ctlRow);
  const fieldRow = make('div', 'sp-boxrow');
  fieldRow.append(field, boxFoot);
  const footSlot = make('div', 'sp-foot');
  dock.append(cardSlot, fieldRow, footSlot);
  panel.append(headSlot, talk, dock);
  document.getElementById('col-main').append(panel);
  slk.richView.attach(field, 'markdown');

  // drawn says the part is for the thread the page's messages show.
  const drawn = () => {
    const d = thread.firstElementChild?.dataset;
    return !!root && !!d && !!d.thread && d.thread === root.dataset.thread && d.team === root.dataset.team;
  };
  // hidden holds the threads ("C/ts") whose panel he hid.
  const hidden = new Set();
  const key = () => root?.dataset.thread || '';
  const hasSession = () => drawn() && !!root.dataset.state;
  const running = () => hasSession() && root.dataset.running === 'true';
  // resumes says no process runs the session and nobody ended it.
  const resumes = () => hasSession() && root.dataset.resumes === 'true';
  // asNew holds the threads ("C/ts") whose panel shows the new session he
  // asked for in the place of a stopped one his message would continue
  // (newSession). The part holds that panel, in no slot ([data-new],
  // sessionpanel.go): newPart is it while the panel shows it, and the page
  // then draws its slots and reads there what the root says of a session
  // (partSays: what his message does, with what, and the box's words). The
  // stopped session is as it was until his first message there: Esc from
  // the panel's keys, hiding the panel, or the row of the list of actions
  // shows it again (toSession). The view is of the thread he is on:
  // leaving the thread forgets it (draw), and coming back shows the
  // stopped session.
  // startedNew is the thread whose session he started from that panel,
  // from the draw of that session on: the box is the one he wrote the new
  // session's words in, and the send guard is told so (boxTarget), where
  // a new session's panel that slk took from under him is another box.
  const asNew = new Map(); // thread -> the stopped session's data-began
  let startedNew = '';
  // viewAt is the stamp the box took (primarySlkAt) when he last changed
  // which of the two panels shows: a c pressed inside its still time is
  // refused in the words for a panel that changed.
  let viewAt = null;
  const newPart = () => (drawn() && asNew.has(key()) ? root.querySelector(':scope > [data-new]') : null);
  const partSays = (name) => (newPart() || root)?.dataset[name] || '';
  // slot is slk's drawing of the slot name: the new session's panel's
  // while that shows, else the session's own.
  const slot = (name) => (newPart() || root)?.querySelector(`:scope > [data-slot="${name}"]`) || null;
  // What his message does while no process runs the session (the part's
  // data-message): wakes says it starts the session again (one that comes
  // back, a stopped one slk can continue), begins that it starts one, as
  // its first message (before a session, beside a stopped one slk cannot
  // continue, and in the new session's panel). takes says the box takes
  // a message. ended says the session stopped and his message, or c,
  // continues it: one he ended has no card and no Continue to press.
  const wakes = () => hasSession() && partSays('message') === 'resume';
  const begins = () => drawn() && partSays('message') === 'start';
  const takes = () => running() || wakes() || begins();
  const ended = () => root?.dataset.state === 'stopped' && wakes();
  // What the box says while a start of his is on its way (starting, below).
  const startingSays = () => `It is starting. Wait, then press ${slk.enterKey.word()}.`;
  const continuingSays = () => `It is continuing. Wait, then press ${slk.enterKey.word()}.`;
  // connecting says slk has not heard from the claude host whether the
  // session still runs: nothing in the panel but scrolling and hiding
  // does anything, and the key line names no other key.
  const connecting = () => hasSession() && root.dataset.connecting === 'true';
  // prestart says the part is the panel of the thread before its first
  // session; wanted holds the threads ("C/ts") whose panel he showed so.
  const prestart = () => drawn() && root.dataset.prestart === 'true';
  const wanted = new Set();
  const shows = () => t3() && frameEl.dataset.view === 'thread' && (hasSession() || (prestart() && wanted.has(key()))) && !hidden.has(key());
  // reachable says the keyboard can go into the panel: it is on screen.
  const reachable = () => shows() && visible(panel);

  let shownFor = ''; // the thread the panel showed at the last draw
  // stateOf is each thread's session state at the last draw: a session
  // that starts, or starts again, shows its panel though he hid the
  // panel of the one before.
  const stateOf = new Map();


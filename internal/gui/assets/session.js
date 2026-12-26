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

  // typed is what he wrote in each thread's box and has not sent, by
  // workspace and thread (boxKey); boxFor is the thread whose words the
  // box holds. The box holds the open thread's words: its panel hidden
  // and shown again, another thread's panel and back, a reload
  // (sessionStorage keeps typed where the browser lets it) lose none of
  // them. Only a send empties it. keep stores a thread's words, or
  // forgets them when there are none; a write the storage refuses (it is
  // full) takes the stored copy away, so a reload never brings back
  // words he sent since. boxChanged follows each change of the box's
  // words, his (input) or the page's own (a send empties it, a refusal
  // gives the words back): typed has them, and the box's button says
  // what Enter does with them now.
  const typedKey = 'slk.session.typed';
  const typed = new Map();
  try {
    for (const [k, text] of JSON.parse(sessionStorage.getItem(typedKey)) || []) typed.set(k, text);
  } catch {
    // A page with no storage keeps them until a reload.
  }
  // The new session's panel over a stopped one has a box of its own
  // (" new"): words he wrote for a new session are never in the stopped
  // session's box, where Enter would send them to that session, and
  // stand in their own box again when he shows the new panel again.
  const boxKey = () => (key() ? `${root.dataset.team || ''} ${key()}${newPart() ? ' new' : ''}` : '');
  let boxFor = '';
  function keep(k, text) {
    if (text) typed.set(k, text);
    else typed.delete(k);
    try {
      sessionStorage.setItem(typedKey, JSON.stringify([...typed]));
    } catch {
      try {
        sessionStorage.removeItem(typedKey);
      } catch {
        // No storage, as above.
      }
    }
  }
  function boxChanged() {
    if (boxFor) keep(boxFor, field.value);
    drawPrimary(false);
    fitFollow();
  }
  // The follow starts a session with no message of his, so it shows only
  // over an empty box: while the box holds any text it is not shown and
  // takes no press, and its place is kept, so nothing moves as he types
  // (session.css, .sp-away). The class is the page's, on the element slk
  // drew: no part of its drawing (slk.keyed).
  const followBtn = () => cardSlot.querySelector('[data-action="start-session"][data-start="follow"]');
  const followShown = () => !!followBtn() && !field.value && visible(followBtn());
  function fitFollow() {
    const b = followBtn();
    if (!b || b.classList.contains('sp-away') === !!field.value) return;
    b.classList.toggle('sp-away', !!field.value);
    slk.keyline();
  }

  let talkOf = null; // slk's drawing of the transcript that shows with nothing of his in it, or null
  // lineOf is, for a line that shows in the panel, the line of slk's
  // transcript it was drawn from. slk sends the lines that changed
  // (page.js, heldLines), so one it did not send is the element it was, and
  // what shows it stands as it is, its folds as he has them: a draw neither
  // copies nor compares it, and a line that leaves at the top leaves the
  // others theirs. The first draw of a thread (fresh) makes each anew: its
  // folds start as keepFolds says.
  const lineOf = new WeakMap();
  const talkLines = (src, fresh) => {
    const shown = new Map(fresh ? [] : [...talk.children].map((el) => [lineOf.get(el), el]));
    return [...src.children].map((line) => {
      if (shown.has(line)) return shown.get(line);
      const copy = line.cloneNode(true);
      lineOf.set(copy, line);
      return copy;
    });
  };
  // draw places the part's slots in the panel when it shows. A slot
  // drawn as before keeps its elements (slk.keyed), so a control slk
  // drew again unchanged keeps its still time. The transcript stays at
  // its newest line while he has it there.
  function draw() {
    // The new session's panel is of the thread he is on: another thread
    // in the panel, or no thread on screen, forgets it.
    const onThread = t3() && frameEl.dataset.view === 'thread' && drawn() ? key() : '';
    for (const k of [...asNew.keys()]) if (k !== onThread) asNew.delete(k);
    if (startedNew !== key()) startedNew = '';
    if (drawn()) {
      const st = root.dataset.state || '';
      const was = stateOf.get(key()) || '';
      if (st && st !== 'stopped' && (!was || was === 'stopped')) hidden.delete(key());
      if (st) wanted.delete(key());
      // A session runs on the thread again, slk drew another session of
      // the thread than the stopped one he asked beside, or slk offers no
      // new one beside it: the new session he asked for is over.
      if (st !== 'stopped' || !root.querySelector(':scope > [data-new]') || asNew.get(key()) !== (root.dataset.began || '')) {
        // The session his own start from that panel made is drawn: the
        // box is the one he wrote in, and his next words go where he
        // sent the first.
        if (asNew.has(key()) && st && st !== 'stopped' && starting()) {
          startedNew = key();
          // That session takes the new panel's box whole: what he typed
          // there since his Enter stays in it, and a draft left in the
          // stopped session's box goes with that session, never into the
          // running one's box. The box is not swapped.
          const own = `${root.dataset.team || ''} ${key()}`;
          keep(own, typed.get(`${own} new`) || '');
          keep(`${own} new`, '');
          if (boxFor === `${own} new`) boxFor = own;
        }
        asNew.delete(key());
      }
      stateOf.set(key(), st);
      drewSent(); // a start slk has drawn the session of is over, though the panel is hidden
      if (continuingOn.has(key()) && !continueLive()) continuingOn.delete(key());
    }
    slk.threadState?.onItsWay();
    const on = shows();
    frameEl.classList.toggle('session-open', on);
    if (!on) {
      // The panel went with his keys in it: they are in the thread.
      leave();
      closeMenu();
      shownFor = '';
      return;
    }
    const k = key();
    // Another thread than the last draw showed: the same thread's name
    // in another workspace is one (boxFor still names the last draw's).
    const fresh = shownFor !== k || boxFor !== boxKey();
    // Each keeps its own folds: a line both threads have, such as a turn
    // that reads the same, is not the element he opened in the other.
    if (boxFor !== boxKey()) talk.replaceChildren();
    let began = false; // his message began a turn in this draw
    anchoring(fresh || atEnd);
    const slots = [[headSlot, 'head'], [talk, 'talk'], [cardSlot, 'card'], [saysSlot, 'says'], [optsSlot, 'opts'], [footSlot, 'foot']];
    for (const [chip, p] of [...onItsWay]) if (p.box !== boxKey() || p.drawn !== pickedFrom(chip)) unpick(chip);
    for (const [h, name] of slots) {
      const src = slot(name);
      // The transcript stands as it is while slk drew no other and no
      // message of his (one that starts a session too) shows in it: a draw
      // comes after every batch of slk's, a letter typed in another box
      // among them.
      if (h === talk && src && src === talkOf && !fresh && !sent.has(k)) continue;
      let next = !src ? [] : h === talk ? talkLines(src, fresh) : [...src.cloneNode(true).children];
      const way = starting() ? 'starting' : continuing() ? 'continuing' : '';
      if (way) {
        // Starting, or Continuing, stands where the session's word does:
        // after the name, in a stopped session's head in its word's
        // place. The card goes (a second press would start, or continue,
        // twice), and so does the way back from a new session's panel:
        // his first message there is sent.
        const word = h === headSlot && root.querySelector(`:scope > [data-${way}] > .st`)?.cloneNode(true);
        const at = next.findIndex((el) => el.matches('.st'));
        if (word) next.splice(at < 0 ? 1 : at, at < 0 ? 0 : 1, word);
        if (h === cardSlot) next.length = 0;
        if (h === talk) next = next.filter((el) => !el.matches('.sp-toold'));
      }
      if (h !== talk) {
        // A piece of the options' slots is known by its chip (pieceOf), not
        // by its place: one that goes (unpick) leaves the others their own
        // elements, and so a choice on its way on another chip.
        slk.keyed(h, next, h === optsSlot || h === footSlot ? pieceOf : undefined);
        continue;
      }
      began = keepFolds(next, fresh);
      placeSent(next);
      const came = new Set(coming());
      slk.keyed(h, next, turnKey, turnHolds);
      next.forEach((el, i) => lineOf.set(h.children[i], lineOf.get(el)));
      // A text that starts in this draw: its blocks fade in (grow).
      if (!fresh) for (const t of coming()) if (!came.has(t)) for (const b of t.children) fadeIn(b);
      talkOf = sent.has(k) ? null : src;
    }
    fitFollow();
    fitForms();
    fitWork();
    fitBySlk();
    fitCalls();
    countTurn();
    if (fresh) toEnd();
    else if (atEnd) follow();
    trimTop();
    settleTurns(began);
    oMoved();
    // The box takes his message wherever it does something: it goes to
    // the session, starts it again, or starts one.
    fitPlaceholder();
    field.disabled = !takes();
    panel.classList.toggle('sp-connecting', connecting());
    // Another thread's words come into the box: an Enter or a click that
    // comes as they arrive would send words he has not looked at, or
    // interrupt a turn that is not the one he saw, so it waits as after
    // any change of what the button does (primarySlkAt).
    if (boxFor !== boxKey()) {
      boxFor = boxKey();
      field.value = typed.get(boxFor) || '';
      primarySlkAt = slk.shownStamp();
      fitFollow(); // the follow shows over this box's words, or none, not the last box's
    }
    // Every control in the panel acts on this thread's session: the
    // thread is part of what each one is (page.js, slk.identity), so over
    // another thread's session it is a control that just came, though
    // slk drew the same element with the same words, and a press aimed at
    // the first thread's (End session, Allow, Start) waits the still time.
    panel.dataset.of = `session ${boxFor}`;
    drawPrimary(true);
    if (fresh && shownFor) closeMenu();
    shownFor = k;
    fitControls();
    noteUnshown();
    fit();
    drawMenu();
    overdue();
  }
  // fitControls keeps the box's controls on one line, each whole, in a
  // box too narrow for all they say, as T3 Code's composer footer folds
  // its own: a step at a time until they fit (session.css, data-tight).
  // First the chips lose the chevron that says they open; then the
  // model's chip says its name alone (its speed keeps the bolt); then the
  // mode's chip keeps its shape alone; last the model's name is cut, at
  // a word's end where it has one that fits, with an ellipsis, as the
  // placeholder is (fitPlaceholder). What a chip no longer says is in
  // its title, its aria-label and its menu. What the row says at its
  // left takes a line of its own before any of that (session.css,
  // .sp-boxfoot).
  const tightest = 4;
  // cutAtWord shows whole in el, which keeps one line: where it does not
  // fit, cut at a word's end with an ellipsis; where not one word fits,
  // whole, for the stylesheet's ellipsis to cut.
  const cutAtWord = (el, whole) => {
    if (el.textContent !== whole) el.textContent = whole;
    const words = whole.split(' ');
    for (let n = words.length - 1; n > 0 && el.scrollWidth > el.clientWidth; n--) el.textContent = `${words.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
    if (el.scrollWidth > el.clientWidth) el.textContent = whole;
  };
  function fitControls() {
    if (!ctlRow.clientWidth) return; // the panel is hidden: they fit when it shows
    // The model's name whole again, as slk drew it: a cut of an earlier,
    // narrower fit is not kept.
    const name = optsSlot.querySelector('.sp-opt[data-option="model"]:not([aria-busy]) b');
    const whole = slot('opts')?.querySelector('.sp-opt[data-option="model"] b')?.textContent || '';
    if (name && name.textContent !== whole) name.textContent = whole;
    // The chips' own slot shrinks before the row overflows, its chips
    // then lying over Send: it is asked too. Whole px: a width of half a
    // pixel is no overflow.
    const over = (el) => el.scrollWidth > el.clientWidth + 1;
    for (let n = 0; n <= tightest; n++) {
      ctlRow.dataset.tight = n;
      if (!over(ctlRow) && !over(optsSlot)) break;
    }
    if (name && ctlRow.dataset.tight === String(tightest)) cutAtWord(name, whole);
  }
  new ResizeObserver(fitControls).observe(boxFoot);
  // fit keeps what the reader acts on in view when the panel is short
  // (under the thread, in a short window): the box with its controls, the
  // foot, and the card's buttons with what it says of them. A stopped
  // session's card becomes one row, why it stopped at
  // the left of its buttons, without claude's stderr (.sp-short), and if
  // that is not enough the panel takes the height it needs. An ask's
  // card stays whole. A
  // transcript left with less than a line's height is not shown
  // (.sp-tight).
  const lineHeight = 22; // px, a line of the transcript (session.css, .sp-scroll)
  function fit() {
    if (!shownFor) return;
    const card = cardSlot.querySelector('.sp-stopped');
    // A class says it of the box, and no :has(): a rule with one made each
    // letter typed there restyle all of the box (gesture-restyle.mjs).
    const short = (on) => {
      card?.classList.toggle('sp-short', on);
      fieldRow.classList.toggle('sp-nofield', on && field.disabled);
    };
    short(false);
    panel.style.minHeight = '';
    const over = () => panel.scrollHeight > panel.clientHeight;
    if (over() && card) short(true);
    if (over()) panel.style.minHeight = `${panel.scrollHeight}px`;
    const pad = getComputedStyle(talk);
    panel.classList.toggle('sp-tight', talk.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom) < lineHeight);
  }
  new ResizeObserver(fit).observe(document.getElementById('col-main'));
  for (const el of [fieldRow, footSlot]) new ResizeObserver(fit).observe(el);
  // The placeholder is one line whatever the field's width (session.css):
  // a placeholder never makes the box tall. Where the field is narrower
  // than slk's words it shows as many as fit, cut at a word's end, and an
  // ellipsis, measured in the field's own type (a textarea's placeholder
  // takes no text-overflow), and the field's title holds them whole. The
  // reply box cuts its placeholder the same way (box.js, fitPlaceholder).
  // Under an open menu the box shows none (underMenu, set by drawMenu).
  // While his interrupt is on its way the box says so in slk's words'
  // place (interruptingSays; drawPrimary writes it and takes it away).
  // While a start of his is on its way it says that, and what the key
  // that sends does then (startingSays). Nothing else writes the placeholder.
  const ruler = document.createElement('canvas').getContext('2d');
  let underMenu = false;
  const interruptingSays = 'Interrupting…';
  function fitPlaceholder() {
    const whole = interrupting && interrupting === boxKey() ? interruptingSays : starting() ? startingSays() : continuing() ? continuingSays() : partSays('placeholder');
    let shown = underMenu ? '' : whole;
    if (shown && field.clientWidth) {
      const cs = getComputedStyle(field);
      const room = field.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1;
      ruler.font = slk.canvasFont(cs);
      ruler.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
      const fits = (text) => ruler.measureText(text).width <= room;
      const words = whole.split(' ');
      let n = words.length;
      const cut = () => `${words.slice(0, n).join(' ').replace(/[,;:.]$/, '')}…`;
      if (!fits(shown)) {
        n--;
        while (n > 1 && !fits(cut())) n--;
        shown = cut();
      }
    }
    if (field.placeholder !== shown) field.placeholder = shown;
    field.title = whole;
  }
  new ResizeObserver(fitPlaceholder).observe(field);
  // The transcript's folds (sessiongroups.go: a run of tool calls, a
  // call's line) are drawn shut; opened holds the ones the reader
  // opened, by thread and key, and each draw opens them again before the
  // transcript keeps to its end. A run's row is open while a call's line
  // under it is: a line he opened stays in view when the next call folds
  // it under a row with that call, and a row he shuts shuts its lines.
  // o opens or folds one line (foldOfO): the line the keyboard is on (its
  // ring: a line he clicked or went to with Tab), or else the newest line
  // in view that opens. The key line names o while there is one, by what
  // o does to it: "Open", or "Fold" when it is open. Which line that is
  // changes with his scroll, where the keyboard is, a fold he turns, a
  // draw and the panel's width, and oMoved draws the key line again when
  // o's hint is no longer the one it shows.
  const opened = new Set();
  const foldKey = (d) => `${key()} ${d.dataset.fold}`;
  talk.addEventListener('toggle', (e) => {
    if (!e.target.dataset?.fold) return;
    if (e.target.matches('.sp-turnfold')) {
      // One the browser opened (its find in the page): his, as a click is.
      if (e.target.open && !bySlk(e.target) && !turns.has(foldKey(e.target))) turns.set(foldKey(e.target), 'open');
      oMoved();
      return;
    }
    if (e.target.open) opened.add(foldKey(e.target));
    else opened.delete(foldKey(e.target));
    if (e.target.matches('.sp-group')) {
      if (e.target.open) fitCalls();
      else for (const c of e.target.querySelectorAll('details.sp-call[open]')) c.open = false;
    }
    settleTurns();
    oMoved();
  }, true);
  const keepFolds = (els, fresh) => {
    let began = false;
    if (fresh) {
      for (const d of [...folding.keys()]) stopFold(d);
      for (const [k, st] of turns) if (st === 'held' || st === 'folding') turns.delete(k);
    }
    for (const [i, el] of els.entries()) {
      if (el.parentNode === talk) continue; // it stands as it is (lineOf)
      for (const d of [el, ...el.querySelectorAll('details[data-fold]')]) {
        if (!d.dataset.fold) continue;
        if (d.matches('.sp-turnfold')) {
          if (keepTurn(d, fresh, els[i - 1])) began = true;
          continue;
        }
        if (d.matches('.sp-group') && [...d.querySelectorAll('details.sp-call')].some((c) => opened.has(foldKey(c)))) opened.add(foldKey(d));
        d.open = opened.has(foldKey(d));
      }
    }
    return began;
  };
  // A line of work is the fold of its stretch's work (sessionturns.go):
  // open while the stretch runs, where it does not fold, and shut once it
  // ended, so an ended one reads as his message, the line and the reply. turns holds
  // each fold he turned, by thread and key ('open', 'shut'), and each
  // draw leaves them so. The fold's element and the box of its work stay
  // through a draw (turnHolds), so what he has there (the keyboard, a
  // selection, a line he opened) is still his when the turn ends.
  //
  // When a turn ends the page folds its work (settleTurns): over foldMs
  // as a motion, the fold closing from its foot to where it ends shut
  // (its line) as its work fades, so a reply that rides up reads as the
  // fold it is; in one step with reduced motion set, and when the work
  // is out of view. With the transcript at its end and taller than the
  // panel the reply stays where it stood, and what is above comes down.
  // Scrolled up, with the work above his view, the line at the view's
  // top stays where it is (turnTo).
  //
  // A line with nothing under it goes when its stretch ends: slk draws
  // its fold gone (data-gone, which shows only while open), and the page
  // folds the line away by the same rules, the line fading as the fold
  // closes to nothing. Nothing turns a gone line: no click, no o.
  //
  // The fold waits while he reads the work ('held'): a line of it he
  // opened, the keyboard or a selection in it, or, scrolled up, the work
  // in his view. It folds when he leaves (the line shut and the keyboard
  // out, the selection gone, the work scrolled out of view, the
  // transcript back at its end), and when his next message begins a
  // turn. A turn that was interrupted stays open as slk draws it, and
  // folds the same way when a newer turn begins.
  const turns = new Map(); // a turn's fold, by thread and key -> 'open' | 'shut' | 'held' | 'folding'
  const foldMs = 180;
  const noMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const folding = new Map(); // a fold that closes now -> its animations
  const bySlk = (d) => !!(d.dataset.live || d.dataset.stopped); // open as slk draws it
  const turnKey = (el) => (el.matches('.sp-turnfold') ? el.dataset.fold : '');
  // A text grows in place (docs/fork.md, "A reply grows in place"). slk
  // draws a text that is still coming again at each of its pieces, and
  // the page makes the text it shows what slk drew (grow), where the
  // keyed update would put a new element in its place: a node both have
  // stays the node it was, a run of characters takes those that came,
  // and what is new is put in after it. So a selection in the text, a
  // code block he scrolled sideways and a press on a block's Copy are
  // his through every draw. The text's whole line takes its place the
  // same way, and changes nothing where it says what came.
  //
  // A block that starts while the text comes fades in (fadeMs, opacity
  // alone, as T3 Code's does; in one step with reduced motion set): one
  // put in after the text's last block, and each block of a text that
  // starts in a draw (draw). A block that takes another's place ("1",
  // a paragraph until the next piece makes it a list) does not fade:
  // nothing he saw goes dark. A table is no such block: slk draws none
  // of it until it is a table (internal/gui/sessioncoming.go). A text
  // the panel first drew with words in it (a thread he opens, a reload)
  // fades nothing.
  const fadeMs = 600;
  const fadeIn = (el) => {
    if (!noMotion.matches) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: 'ease-out' });
  };
  function grow(old, next, block = (old.dataset.coming && next.dataset.coming ? fadeIn : null)) {
    for (const a of [...old.attributes]) if (!next.hasAttribute(a.name)) old.removeAttribute(a.name);
    for (const a of next.attributes) if (old.getAttribute(a.name) !== a.value) old.setAttribute(a.name, a.value);
    let at = old.firstChild;
    for (const n of [...next.childNodes]) {
      if (!at) {
        old.append(n);
        if (n.nodeType === 1) block?.(n);
        continue;
      }
      if (at.nodeType !== n.nodeType || at.nodeName !== n.nodeName) at.replaceWith(n);
      else if (n.nodeType !== 1) {
        if (at.data !== n.data) n.data.startsWith(at.data) ? at.appendData(n.data.slice(at.data.length)) : (at.data = n.data);
      } else if (!at.isEqualNode(n)) grow(at, n, null);
      at = (at.parentNode ? at : n).nextSibling;
    }
    while (at) {
      const gone = at;
      at = at.nextSibling;
      gone.remove();
    }
  }
  const turnHolds = (el) => el.matches('.sp-turnfold, .sp-turnfold > summary, .sp-turnwork') || (el.matches('.sp-text') && grow);
  const coming = () => [...talk.querySelectorAll('.sp-text[data-coming]')];
  // keepTurn opens d, a fold slk drew under above, as the page has it, and
  // says whether d is a turn his message just began.
  const keepTurn = (d, fresh, above) => {
    const k = foldKey(d);
    const now = fresh ? null : talk.querySelector(`details.sp-turnfold[data-fold="${d.dataset.fold}"]`);
    if (d.dataset.live) {
      d.open = true;
      return !fresh && !now && !!above?.matches('.sp-you');
    }
    if (now?.open && bySlk(now) && !bySlk(d)) turns.set(k, 'held'); // it ended, or a newer turn began, in this draw
    const st = turns.get(k);
    d.open = st ? st !== 'shut' : !!d.dataset.stopped;
    return false;
  };
  const reading = (d) => {
    const work = d.querySelector('.sp-turnwork');
    const sel = getSelection();
    if (work.querySelector('details[open]') || work.contains(document.activeElement) || (!sel.isCollapsed && sel.containsNode(work, true))) return true;
    if (atEnd) return false;
    const view = talk.getBoundingClientRect();
    const box = work.getBoundingClientRect();
    return box.bottom > view.top && box.top < view.bottom;
  };
  const settleTurns = (began = false) => {
    for (const d of talk.querySelectorAll('details.sp-turnfold[open]')) {
      if (turns.get(foldKey(d)) === 'held' && (began || !reading(d))) foldTurn(d);
    }
  };
  const stopFold = (d) => {
    for (const a of folding.get(d) || []) a.cancel();
    folding.delete(d);
  };
  const foldTurn = (d) => {
    if (glide) toEnd(); // the fold's is the one motion: it closes from the transcript's end
    const k = foldKey(d);
    const work = d.querySelector('.sp-turnwork');
    const view = talk.getBoundingClientRect();
    const box = work.getBoundingClientRect();
    if (noMotion.matches || box.bottom <= view.top || box.top >= view.bottom) {
      turns.delete(k);
      turnTo(d, false);
      return;
    }
    // How much shorter the transcript is with the fold shut, measured
    // shut and opened again before anything is drawn: the fold closes by
    // that much, and what follows it comes to rest where it will stand.
    // A gone fold is shorter by more than its own height (its line, and
    // the gap that was between the line and what follows): its foot's
    // margin takes the rest, over a height that stays 1 px, since a box
    // with no height would let the gaps on its two sides fall into one.
    const foot = () => [...talk.children].findLast((c) => c.checkVisibility()).getBoundingClientRect().bottom + talk.scrollTop;
    const at = talk.scrollTop;
    const open = foot();
    d.open = false;
    const less = open - foot();
    d.open = true;
    if (talk.scrollTop !== at) slk.ownScroll(talk, (t) => { t.scrollTop = at; });
    turns.set(k, 'folding');
    const how = { duration: foldMs, easing: 'ease-out', fill: 'forwards' };
    const tall = d.getBoundingClientRect().height;
    const rest = Math.max(tall - less, 1);
    // The box of the work closes to nothing with the fold, and the gap
    // over it with it, and it cuts what is under its own foot: nothing
    // then reaches past the fold's foot, and the fold itself cuts
    // nothing, so the ring of a line the keyboard is on, which stands
    // 3 px out of the fold's top edge, is whole. A gone fold has no
    // work: it cuts its own line as it closes over it.
    const inner = work.getBoundingClientRect();
    const gap = inner.top - work.previousElementSibling.getBoundingClientRect().bottom;
    const cut = d.dataset.gone ? { overflowY: 'clip' } : {};
    const moves = [
      d.animate([{ height: `${tall}px`, marginBottom: '0px', ...cut }, { height: `${rest}px`, marginBottom: `${tall - less - rest}px`, ...cut }], how),
      d.dataset.gone ? d.animate([{ opacity: 1 }, { opacity: 0 }], how)
        : work.animate([{ opacity: 1, height: `${inner.height}px`, marginTop: '0px', overflowY: 'clip' }, { opacity: 0, height: '0px', marginTop: `${-gap}px`, overflowY: 'clip' }], how),
    ];
    folding.set(d, moves);
    moves[0].finished.then(() => {
      if (folding.get(d) !== moves) return;
      turns.delete(k);
      turnTo(d, false);
    }, () => {});
  };
  // turnTo opens or shuts a turn's fold in one step.
  const turnTo = (d, open) => {
    const top = talk.getBoundingClientRect().top;
    const mark = !atEnd && d.getBoundingClientRect().bottom <= top && [...talk.children].find((c) => c.getBoundingClientRect().bottom > top);
    const was = mark && mark.getBoundingClientRect().top;
    d.open = open;
    stopFold(d);
    if (mark) {
      const by = mark.getBoundingClientRect().top - was;
      if (by) slk.ownScroll(talk, (t) => { t.scrollTop += by; });
    }
    seeEnd();
  };
  // His click or o on a turn's line. Shut is how slk draws an ended
  // turn's fold, but for one that was interrupted.
  const turnFold = (d, open) => {
    if (open || d.dataset.stopped) turns.set(foldKey(d), open ? 'open' : 'shut');
    else turns.delete(foldKey(d));
    turnTo(d, open);
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details.sp-turnfold > summary')?.parentElement;
    if (!d) return;
    e.preventDefault();
    if (!d.dataset.live && !d.dataset.gone) turnFold(d, !d.open);
  });
  // A line that takes no press takes no keyboard: it is no Tab stop
  // (sessionturns.go), and a click on it leaves the keyboard off it.
  talk.addEventListener('focusin', (e) => {
    if (e.target.matches('details.sp-turnfold:is([data-live], [data-gone]) > summary')) e.target.blur();
    else oMoved();
  });
  talk.addEventListener('focusout', () => setTimeout(() => { // once the keyboard is where it goes
    settleTurns();
    oMoved();
  }));
  document.addEventListener('selectionchange', () => settleTurns());
  const foldOfO = () => {
    const t = talk.getBoundingClientRect();
    const rows = [...talk.querySelectorAll('details[data-fold]:not(.sp-workfold):not(.sp-turnfold:is([data-live], [data-gone])):not(:is(.sp-workend, .sp-byslk):not([data-cut])):not(.sp-call:not([data-opens], [data-cut])) > summary')].filter((r) => {
      // A line under a shut row has a box where it would lie: it is not
      // in view (checkVisibility).
      const b = r.getBoundingClientRect();
      return r.checkVisibility() && b.height > 0 && b.top >= t.top && b.bottom <= t.bottom;
    });
    return (rows.includes(document.activeElement) ? document.activeElement : rows.at(-1))?.parentElement;
  };
  const foldInView = () => {
    const d = foldOfO();
    if (d?.matches('.sp-workend, .sp-byslk')) turnWork(d, !d.open);
    else if (d?.matches('.sp-turnfold')) turnFold(d, !d.open);
    else if (d) d.open = !d.open;
  };
  const oSays = () => {
    const d = foldOfO();
    return !d ? '' : d.open ? 'Fold' : 'Open';
  };
  let oSaid = '';
  const oMoved = () => {
    if (here() && !inField() && oSays() !== oSaid) slk.keyline();
  };
  // The list of actions names what o turns, where the key line says
  // "Open" or "Fold" alone (slk.runnable).
  const oTurns = () => {
    const d = foldOfO();
    return d?.matches('.sp-workend') ? 'the background end' : d?.matches('.sp-byslk') ? 'the message slk sent' : d?.matches('.sp-call') ? 'the tool call' : 'the tool calls';
  };
  // What the session runs in the background (sessionwork.go): its line at
  // the transcript's end is a fold when it counts more than one task, and
  // when its one task's name and start time do not both fit the line.
  // fitWork finds that after each draw and each change of width: it
  // measures the line with both on it, and marks it data-cut when the
  // name is cut, which takes the time off the shut line and lets it open
  // (session-work.css): "time" when the name alone would fit the line,
  // "name" when it would not, and the line then opens to the name whole;
  // "under" beside either when the opened line has its time under the
  // name, which is when the name stays on its one line, and when the
  // name's first word and the time do not fit one line; "below" beside
  // "name" when the room beside the line's words holds fewer than 28 of
  // the name's characters, and the opened name then has its own lines
  // under the words, the line's whole width. A line that fits both opens
  // nothing, so one drawn open is shut. The transcript's lines for work
  // that ended are fitted the same way: one whose name is cut is a fold,
  // which a click or o opens to the name whole. The open list's rows
  // are tool calls' lines, which fitCalls fits.
  //
  // turnWork opens or folds one of these lines at the reader's key or
  // click. A line opened with the transcript at its end keeps it there,
  // unless its first line would then be above the view: that line goes
  // to the view's top. r shows what the background line folds from
  // anywhere in the transcript, and folds it when the line was in view
  // and open.
  const fitWork = () => {
    const lines = [...talk.querySelectorAll('details.sp-workfold[data-one], details.sp-workend')].map((d) => [d, d.querySelector('.sp-task')]).filter(([, what]) => what);
    for (const [d] of lines) d.removeAttribute('data-cut');
    const cut = lines.map(([d, what]) => {
      if (what.scrollWidth <= what.clientWidth) return '';
      const time = d.matches('.sp-workfold') && what.parentElement.querySelector('.sp-n');
      const room = time ? what.parentElement.clientWidth : what.clientWidth;
      if (time && what.scrollWidth < room) return 'time under';
      // On its one line the name is scrollWidth wide, so a character of it is scrollWidth over its length.
      if (room * what.textContent.length < 28 * what.scrollWidth) return 'name below';
      return time && what.querySelector('.sp-w').offsetWidth + 7 + time.offsetWidth > room ? 'name under' : 'name';
    });
    lines.forEach(([d], i) => {
      if (cut[i]) d.dataset.cut = cut[i];
      else if (d.open) d.open = false;
    });
  };
  // A row that counts (a run of calls, the background work) is one line
  // whatever its width, and no clause on it is cut: slk gives the forms
  // it may say, the longest first (sessionFormsHTML), and fitForms says
  // the first that fits the line whole, after each draw and each change
  // of width. Only the last form can end in an ellipsis. Every row is
  // set to a form and then every row is measured, so a long transcript
  // is laid out once for each form and not once for each row. The words'
  // width is measured in parts of a pixel: scrollWidth is a whole
  // number, and a form half a pixel too wide passed for one that fits
  // and was drawn with an ellipsis.
  const fitForms = () => {
    const words = document.createRange();
    let rows = [...talk.querySelectorAll('.sp-counts')].map((c) => [c, JSON.parse(c.dataset.forms)]);
    for (let k = 0; rows.length; k++) {
      for (const [c, forms] of rows) if (c.textContent !== forms[k]) c.textContent = forms[k];
      rows = rows.filter(([c, forms]) => {
        if (k + 1 === forms.length) return false;
        words.selectNodeContents(c.parentElement);
        return words.getBoundingClientRect().width > c.parentElement.getBoundingClientRect().width + 0.02;
      });
    }
  };
  // A message slk sent by itself (sessionpanel.go) is one line. fitBySlk
  // marks it data-cut when that line cuts it, after each draw and each
  // change of width, and it is then a fold as an end's line is: a click
  // or o opens it to the message whole. One that fits opens nothing.
  const fitBySlk = () => {
    for (const d of talk.querySelectorAll('details.sp-byslk')) {
      d.removeAttribute('data-cut');
      const said = d.querySelector('.sp-said');
      if (said.scrollWidth > said.clientWidth) d.dataset.cut = 'true';
      else if (d.open) d.open = false;
    }
  };
  // A tool call's line (sessiongroups.go) is one line: what it acts on is
  // cut at the line's end. A call that holds more than its line opens to
  // it (data-opens); fitCalls marks any other data-cut when its line cuts
  // what it acts on, after each draw, each change of width and each run
  // of calls he opens, and it is then a fold too, which opens in place:
  // the line wraps to that whole. One that fits opens nothing. A line is
  // measured without the mark, whose chevron takes room on it; an open
  // one is cut while what it acts on is more than one line.
  const fitCalls = () => {
    const lines = [...talk.querySelectorAll('details.sp-call:not([data-opens])')].map((d) => [d, d.querySelector(':scope > summary .sp-det')]);
    for (const [d] of lines) d.removeAttribute('data-cut');
    const cut = lines.map(([d, det]) => !!det && (d.open ? det.getBoundingClientRect().height > 30 : det.scrollWidth > det.clientWidth));
    lines.forEach(([d], i) => {
      if (cut[i]) d.dataset.cut = 'true';
      else if (d.open) d.open = false;
    });
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details.sp-call > summary')?.parentElement;
    if (d && !d.matches('[data-opens], [data-cut]')) e.preventDefault(); // a line that holds nothing back opens nothing
  });
  // A running turn's line (sessionturns.go) says how long the turn has
  // worked, as slk drew it; countTurn counts on from there, each second
  // and after each draw, in slk's words (claudesession.Took). It counts
  // only on a line slk drew while the page's clock agreed with slk's, to
  // within clockSlack: a page whose clock is elsewhere shows slk's own
  // figure, which slk draws again at each of the session's lines and
  // each minute.
  const clockSlack = 90; // s
  const took = (secs) => (secs >= 60 ? `${Math.floor(secs / 60)} min ${secs % 60} s` : `${secs} s`);
  const counts = new WeakMap(); // a turn's time -> whether the page counts it on
  const countTurn = () => {
    const now = Math.floor(Date.now() / 1000);
    for (const el of talk.querySelectorAll('.sp-turn .sp-took')) {
      if (!counts.has(el)) counts.set(el, Math.abs(now - Number(el.dataset.now)) <= clockSlack);
      const words = took(Math.max(0, now - Number(el.dataset.since)));
      if (counts.get(el) && el.textContent !== words) el.textContent = words;
    }
  };
  setInterval(countTurn, 1000);
  const workFold = () => talk.querySelector('details.sp-workfold:not([data-one]), details.sp-workfold[data-cut]');
  const turnWork = (d, open, toIt = atEnd) => {
    d.open = open;
    fitCalls(); // the rows it shows now: one whose name is cut opens
    if (open && toIt) {
      const line = d.querySelector('summary');
      const above = () => talk.getBoundingClientRect().top - line.getBoundingClientRect().top;
      toEnd();
      if (above() > 0) slk.ownScroll(talk, (t) => { t.scrollTop -= above(); });
    }
    seeEnd();
  };
  // workInView says the list of what runs is open with its line in
  // view: r folds it then, and opens it or brings it into view
  // otherwise. The key line's word for r says which (hints), so a scroll
  // that takes the open list out of view, or back, draws the line again.
  const workInView = () => {
    const d = workFold();
    if (!d?.open) return false;
    const line = d.querySelector('summary').getBoundingClientRect();
    const view = talk.getBoundingClientRect();
    return line.top >= view.top && line.bottom <= view.bottom;
  };
  let workSaid = false; // what the key line last said of it
  talk.addEventListener('scroll', () => {
    if (workInView() !== workSaid) slk.keyline();
  }, { passive: true });
  const toggleWork = () => {
    const d = workFold();
    if (d) turnWork(d, !workInView(), true);
  };
  talk.addEventListener('click', (e) => {
    const d = e.target.closest?.('details:is(.sp-workfold, .sp-workend, .sp-byslk) > summary')?.parentElement;
    if (!d) return;
    e.preventDefault(); // a line that holds nothing back opens nothing
    if (d.matches('.sp-workfold:not([data-one]), [data-cut]')) turnWork(d, !d.open);
  });
  talk.addEventListener('toggle', (e) => {
    if (!e.target.classList?.contains('sp-workfold')) return;
    if (e.target.open && atEnd) toEnd();
    fitWork();
  }, true);
  // A code block's Copy puts its code on the clipboard (slk.copy): the
  // write starts in the reader's press, which the page's press rule has judged.
  talk.addEventListener('click', async (e) => {
    const code = e.target.closest('.md-copy')?.closest('.md-code')?.querySelector('pre');
    if (!code) return;
    const why = await slk.copy(code.innerText);
    if (!why) slk.toast('Copied the code', 'done');
    else slk.toast(`Not copied: the browser refused (${why}). It is in the key line below to copy by hand.`, 'refused');
  });
  // The transcript keeps to its newest line while he has it there: as
  // lines come, and as the panel's height changes (the window, the card
  // over the box).
  let atEnd = true;
  // A draw that finds the transcript at its end places it alone: the
  // browser does not anchor its scroll through that draw (it does
  // through a draw that finds him above the end, and keeps what he reads
  // where it is as lines above change). Chrome's anchoring made up for
  // height the transcript had lost at its end (a turn's work folding, at
  // every turn's end) by moving it to its new end by itself in the draws
  // after, which left follow no way to go (docs/fork.md, "The transcript
  // follows a new line by a short glide"). Set as a draw begins, and as
  // his scroll leaves the end or comes back to it (seeEnd): in the
  // transcript's scroll listener as his hover is (slk.hisHover), since
  // set plainly in a scroll of his, a change of the page there took what
  // his scroll brought into view away from him (the click guard); from
  // every other caller of seeEnd plainly.
  const anchoring = (end) => { if ((talk.style.overflowAnchor === 'none') !== end) talk.style.overflowAnchor = end ? 'none' : ''; };
  anchoring(true);
  // endAt is where the transcript rests at its end. His first message on
  // its way is all a transcript holds until slk draws the session: where
  // the view holds that bubble whole from its top, the transcript rests
  // there, with the room over the bubble, since its end would cut the
  // bubble's top for the empty room under it (a first message of three
  // lines at 760x700).
  const endAt = (t) => {
    const only = t.children.length === 1 && t.firstElementChild.matches('.sp-you.sp-pending') ? t.firstElementChild : null;
    const whole = only && only.getBoundingClientRect().bottom - t.getBoundingClientRect().top + t.scrollTop <= t.clientHeight;
    return whole ? 0 : t.scrollHeight;
  };
  // The transcript's last lines are none of its text: the line that
  // says what runs now, or waits on an ask, and the line of the
  // background work over it. A cut to the end leaves them on the px
  // they stood on; a glide would take them under the lower edge at
  // every line that comes and bring them back, at the spot he looks at
  // while a reply comes. So through a glide they hold their place: hold
  // says, on each of them (--hold), how far over the transcript's lower
  // edge it stands where the glide will rest, and the styles keep each
  // there on the panel's ground (.sp-holds, session-tools.css), so the
  // new lines come up from behind them. On the lines, not on the
  // transcript: a property written there restyles every element of the
  // transcript when its value changes (docs/fork.md, "The transcript
  // follows a new line by a short glide"). Nothing is written at a step.
  // Called with the transcript where it will rest; they are let go
  // wherever a glide ends (toEnd, and the frame a scroll of his ends it).
  const tailRow = ':is(.sp-working, .sp-wants)', tailWork = ':is(.sp-workfold, p.sp-work)';
  const tail = () => {
    const last = talk.lastElementChild;
    const row = last?.matches(tailRow) ? last : null;
    const over = row ? row.previousElementSibling : last;
    return [row, over?.matches(tailWork) ? over : null];
  };
  let rests = []; // what the last hold said for each of them
  // stand writes that on the lines as they are now: a draw through a
  // glide that changes one puts another element in its place.
  const stand = () => tail().forEach((e, i) => { if (e && rests[i] && e.style.getPropertyValue('--hold') !== rests[i]) e.style.setProperty('--hold', rests[i]); });
  const hold = (on) => {
    if (!on) {
      if (talk.classList.contains('sp-holds')) talk.classList.remove('sp-holds');
      return;
    }
    // A line is kept over the foot of the transcript's own room, which
    // ends its padding above the lower edge.
    const foot = talk.getBoundingClientRect().top + talk.clientTop + talk.clientHeight - parseFloat(getComputedStyle(talk).paddingBottom);
    rests = tail().map((e) => e && `${foot - e.getBoundingClientRect().bottom}px`); // both read before either is written
    stand();
    if (rests.some(Boolean)) talk.classList.add('sp-holds');
  };
  const toEnd = () => {
    glide = null;
    hold(false);
    slk.ownScroll(talk, (t) => { t.scrollTop = endAt(t); });
    slk.ownGlideEnd(talk);
  };
  const endSlack = 4; // px short of its end at which the transcript still counts as there
  const fromEnd = () => talk.scrollHeight - talk.clientHeight - talk.scrollTop;
  const endInView = () => fromEnd() <= endSlack;
  // A line slk draws at the transcript's end while he has it there
  // brings the transcript to its new end by a short glide, where it cut
  // there in one frame (docs/fork.md, "The transcript follows a new line
  // by a short glide"). The line is drawn at once; only the place the
  // transcript is scrolled to eases, over the page's one time (--reveal,
  // motion.css), each step a scroll of the page's own (slk.ownScroll),
  // so the still rule judges what moves as it judges a cut. A line that
  // comes while it glides aims it again from where it is. Through a
  // glide the transcript counts as at its end (seeEnd, trimTop): the
  // button to the end stays away and the top edge cuts no line.
  //
  // follow cuts to the end, as before, when the end is no further than
  // the slack the transcript may rest short of it, with reduced motion
  // set, when the end is more than the view's height away (a glide never
  // falls behind what comes), while a turn's work folds (the fold's own
  // motion), and while a scroll of his may be on its way (his wheel on
  // the transcript, a scroll key, his press held). Every other way to
  // the end but his own (goEnd, below) is a cut and ends a glide (toEnd):
  // another thread, a change of the panel's size, his own message, a fold
  // he opens.
  let glide = null; // { from, to, t0, ms, end, at }: where it began and where it goes, when it began, how long it takes, the end it was aimed at, where its last step left it
  let glideFrame = 0;
  const endTop = () => Math.max(0, Math.min(endAt(talk), talk.scrollHeight - talk.clientHeight));
  const revealMs = () => {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--reveal').trim();
    return parseFloat(v) * (v.endsWith('ms') ? 1 : 1000);
  };
  const follow = (his = false) => {
    const end = endTop();
    if (glide && Math.abs(end - glide.end) < 1) return stand(); // the end it goes to stands: a draw that added no line
    // His own way to the end (goEnd) from further than the view's height
    // begins that far short of the end: a cut to there, and the glide
    // from there.
    const from = his ? Math.max(talk.scrollTop, Math.ceil(end - talk.clientHeight) + 1) : talk.scrollTop;
    if (end - from <= endSlack || noMotion.matches || end - from > talk.clientHeight || folding.size || slk.hisScrollOn(talk)) return toEnd();
    // Where it will rest is where a cut leaves it: at its end, or short
    // of it by what keeps the line at the top edge whole (trimTop). The
    // transcript is put there, read, and put back before a frame is drawn.
    toEnd();
    trimTop();
    const to = talk.scrollTop;
    if (to - from <= endSlack) return;
    hold(true);
    slk.ownScroll(talk, (t) => { t.scrollTop = from; });
    glide = { from, to, t0: performance.now(), ms: revealMs(), end, at: from };
    glideFrame ||= requestAnimationFrame(glideStep);
  };
  // goEnd is his own way to the end, G and the button to the end
  // (toend.js): the same glide, from where the transcript stands, or from
  // the view's height short of the end when it stands further away (no
  // glide is longer than what the view shows, and none takes more than
  // the page's one time). The transcript counts as at its end from the
  // press itself, as through any glide (seeEnd): the button goes in the
  // press's frame, and a line that comes is followed. Said here, not
  // left to the event of the scroll follow makes: a draw of slk's that
  // comes before that event and finds the transcript not at its end
  // follows nothing and leaves the browser's scroll anchoring on, and
  // when it takes a line off above the view the anchoring moves the
  // transcript, which the glide's first step reads as a scroll of his:
  // it ended where it stood, short of the end, following nothing. A
  // press during a glide is a cut, as before: the transcript counted as
  // at its end already.
  const goEnd = () => {
    if (glide) return toEnd();
    follow(true);
    seeEnd();
  };
  // glideStep is one frame of a glide. It ends the glide, where the
  // transcript stands, in the frame another scroll than its own moved
  // the transcript (his wheel, his key, the browser holding the scroll
  // in range): whether that is the end is then read as after any scroll.
  // How far it is on its way is by the clock the glide began by, not by
  // the frame's own time (static.mjs: no script reads one).
  function glideStep() {
    glideFrame = 0;
    const g = glide;
    if (!g) return;
    if (Math.abs(talk.scrollTop - g.at) > 1) {
      // Toward the end (his wheel down, his j): the end is where he
      // sends it, and where it was going. Left where his scroll put it,
      // short of the end, it was no longer at its end and followed
      // nothing more.
      if (talk.scrollTop > g.at) {
        toEnd();
        return trimTop();
      }
      glide = null;
      hold(false);
      slk.ownGlideEnd(talk);
      return seeEnd();
    }
    const p = (performance.now() - g.t0) / g.ms;
    if (!(p < 1) || endTop() - talk.scrollTop > talk.clientHeight) {
      toEnd();
      return trimTop();
    }
    // The next frame is asked for first: a step that throws leaves the
    // glide on its way, not stuck short of its end.
    glideFrame = requestAnimationFrame(glideStep);
    // The guard measures once, at the glide's end, not at each step
    // (slk.ownGlide).
    slk.ownGlide(talk, () => {
      slk.ownScroll(talk, (t) => { t.scrollTop = g.from + (g.to - g.from) * (1 - (1 - p) ** 3); }); // eases out
      g.at = talk.scrollTop;
      trimTop(); // the clip for where it stands in this frame; the scroll's event comes with the next
    });
  }
  // seeEnd reads whether the transcript is at its end. inScroll says the
  // transcript's scroll listener calls it.
  const seeEnd = (inScroll = false) => {
    atEnd = !!glide || endInView();
    // Above the end the browser keeps what he reads in place from his
    // scroll on, not from slk's next draw (anchoring). In the scroll's
    // listener it is set as his hover is, which the guard takes for no
    // change of the page: set plainly in his scroll, it took what the
    // scroll brought into view away from him for the still time. Only
    // there: slk.hisHover hands every change waiting to the guard as the
    // page's own, and a draw of slk's reaches seeEnd too (a fold that
    // settles in the draw), whose changes are slk's apply's.
    if (inScroll) slk.hisHover(() => anchoring(atEnd));
    else anchoring(atEnd);
    // A glide's step set the clip for where it left the transcript, in
    // its own frame: the event of that scroll finds it there and reads
    // nothing again (trimTop reads every line at the top edge). Whatever
    // else changed there, the glide's next step comes before a frame is
    // drawn and sets the clip anew.
    if (!glide || Math.abs(talk.scrollTop - glide.at) > 1) trimTop();
    oMoved();
  };
  // slk holds the transcript at its end, so the line its top edge runs
  // through there is slk's to answer for: trimTop takes that line off
  // whole. It clips the transcript from its top to the foot of the line
  // the edge runs through, and the reader has every line whole or not at
  // all. With no line to take off it gives the clip back to the
  // stylesheet, which keeps one there that takes nothing off
  // (session.css, .sp-scroll): a clip that comes to the transcript, or
  // goes from it, has Chrome work out the paint of every element under
  // it again, 4 to 7 ms of a frame beside a long session's, and a new
  // value of a clip that is there does not (docs/fork.md, "The
  // transcript follows a new line by a short glide"). The end stays at
  // the end: nothing moves, but for a line that
  // stands above the edge by no more than the slack the end has
  // (endSlack), where the transcript rests that much short of its end
  // and the line is whole. That keeps the line turnWork put at the
  // view's top there. A box the edge runs through goes with its lines
  // when none of them is left, and is cut as it was while it still has
  // lines to show (a code block, the reader's own message, a list under
  // its rule). Once he
  // scrolls away from the end the transcript is his to place, and its
  // edge is any scroller's.
  const trimTop = () => {
    let cut = 0;
    if ((glide || endInView()) && talk.scrollTop > 0) {
      const top = talk.getBoundingClientRect().top;
      const under = (c) => c.getBoundingClientRect().bottom > top;
      let at = [...talk.children].find(under);
      // The edge runs through an open turn's work: through one line of it.
      if (at?.matches('.sp-turnfold[open]') && !under(at.firstElementChild)) at = [...at.lastElementChild.children].find(under) || at;
      // What is under a shut fold has a box where it would lie, and is
      // no line of the transcript's (checkVisibility).
      const within = at ? [at, ...at.querySelectorAll('*')].filter((e) => e.checkVisibility()) : [];
      // What a line is made of, each with the node it is of: its text,
      // the boxes set in it (a word of code, a failure's mark and word)
      // and its icons.
      const parts = [];
      if (at) {
        for (let w = document.createTreeWalker(at, NodeFilter.SHOW_TEXT), n; (n = w.nextNode());) {
          if (!n.parentElement.checkVisibility()) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const b of r.getClientRects()) parts.push([n, b]);
        }
      }
      for (const e of within) if (e.matches('svg') || getComputedStyle(e).display.startsWith('inline')) for (const b of e.getClientRects()) parts.push([e, b]);
      const through = (b, y) => b.height > 0 && b.top < y - 0.5 && b.bottom > y + 0.5;
      // One part may reach a pixel or two under the others: the edge
      // goes down until it runs through none.
      let edge = top;
      let above = 0; // how far the line the edge runs through stands above it
      for (let hit; (hit = parts.filter(([, b]) => through(b, edge))).length;) {
        above = Math.max(above, ...hit.map(([, b]) => top - b.top));
        edge = Math.max(...hit.map(([, b]) => b.bottom));
      }
      if (above && above <= endSlack - fromEnd() && !folding.size && !glide) { // a fold's motion, and a glide, go through many places: the transcript rests where they end
        slk.ownScroll(talk, (t) => { t.scrollTop -= above; });
        return trimTop(); // from where it rests now: the foot of a box may be left there
      }
      // A box left with none of its lines under the edge, and less than
      // a line of itself, is the foot of something gone (the reader's
      // own message, a code block): it goes with them.
      const feet = within.filter((e) => {
        const b = e.getBoundingClientRect();
        return through(b, edge) && b.bottom - edge < lineHeight && !parts.some(([of, p]) => p.bottom > edge + 0.5 && e.contains(of));
      });
      if (feet.length) edge = Math.max(...feet.map((e) => e.getBoundingClientRect().bottom));
      cut = Math.ceil(edge - top);
    }
    talk.style.clipPath = cut ? `inset(${cut}px 0 0 0)` : '';
  };
  talk.addEventListener('scroll', () => {
    seeEnd(true);
    settleTurns();
  }, { passive: true });
  new ResizeObserver(() => {
    fitForms();
    fitWork();
    fitBySlk();
    fitCalls();
    if (atEnd && shownFor) toEnd();
    trimTop();
    oMoved();
  }).observe(talk);

  // After every batch of parts, once the thread's part and this one are
  // both applied.
  slk.marks.push({ clear() {}, apply: draw });
  new MutationObserver(() => {
    draw();
    slk.keyline();
  }).observe(frameEl, { attributes: true, attributeFilter: ['data-view'] });


  // ---------- The keyboard in the panel ----------

  let inPanel = false;
  function enter(since = null) {
    if (!reachable() || !slk.may(since)) return false;
    slk.pinnedList?.leave();
    slk.list?.leave();
    slk.picker?.leave();
    slk.focusColumn(thread, since);
    inPanel = true;
    frameEl.classList.add('session-keys');
    slk.keyline();
    return true;
  }
  // leave takes the keyboard out of the panel, and the cursor off a
  // button of it (the follow, Continue, Allow, reached with Tab): Enter
  // in the thread, where his keys are from here, presses nothing here.
  function leave() {
    if (!inPanel) return;
    const on = document.activeElement;
    if (on && on !== field && panel.contains(on)) on.blur();
    inPanel = false;
    frameEl.classList.remove('session-keys');
    slk.keyline();
  }
  // back is Esc (or h) in the panel: the keyboard goes to the thread.
  function back() {
    leave();
    slk.columns.go(thread);
  }

  // toggle is s on the thread, its chip and the panel's hide button: the
  // panel shows, with the keyboard in it, or hides. Where no process runs
  // a session and the box takes his message (it starts one, or starts it
  // again) the cursor goes into the box as the panel shows, so his next
  // letters are his message, as T3 Code's composer has the cursor when a
  // thread opens; Esc takes it out, to the panel's keys.
  function toggle(k) {
    if (k !== key()) return;
    if (shows()) {
      if (hasSession()) hidden.add(k);
      else wanted.delete(k);
      asNew.delete(k);
      leave();
      draw();
      slk.focusColumn(thread);
    } else {
      hidden.delete(k);
      if (prestart()) {
        wanted.add(k);
        readOptions();
      }
      draw();
      if (enter() && !running() && takes()) slk.cursor(field);
    }
    slk.keyline();
  }

  // newSession shows the panel as a new session's, in the place of a
  // stopped one his message would continue (asNew), with the cursor in
  // its box: nothing starts, and nothing of the stopped session goes,
  // until his first message there, or the follow. toSession is the way
  // back: the stopped session's panel again, his keys still in the panel.
  const offersNew = () => drawn() && !starting() && !continuing() && !asNew.has(key()) && !!root.querySelector(':scope > [data-new]');
  function newSession() {
    if (!offersNew()) return;
    asNew.set(key(), root.dataset.began || '');
    startedNew = '';
    closeMenu();
    draw();
    viewAt = primarySlkAt;
    if (enter()) slk.cursor(field);
    slk.keyline();
  }
  function toSession() {
    if (!asNew.delete(key())) return;
    closeMenu();
    draw();
    viewAt = primarySlkAt;
    // His keys are the panel's, as after Esc there: a press on the way
    // back with the cursor in the new session's box does not leave it in
    // the stopped session's, where his next letters would be a message
    // to that session.
    if (document.activeElement === field) field.blur();
    inPanel = reachable();
    frameEl.classList.toggle('session-keys', inPanel);
    slk.keyline();
  }

  // ---------- The moves ----------

  // send posts an action on the thread the part was drawn for; a refusal
  // or failure says why in a toast, with what still() says after it if
  // given, and failed(), if given, runs then. heard(state, reason), if
  // given, hears each word of slk's on it.
  // on is slk.post's: null from the box's button, whose next press is
  // another request (other words, Queue then Interrupt), and from the
  // two moves that say their own wait, the interrupt (on every Interrupt
  // of the box) and a choice of an option (on its chip), so the page's
  // sign neither holds the button back nor draws beside theirs. from is
  // the box whose words it sends: the page's send guard keeps back the
  // first one after slk gave the box another thread's session (page.js,
  // retargeted).
  async function send(type, fields = {}, failed = null, heard = null, still = null, on = undefined, from = null) {
    const [channel, ts] = key().split('/');
    const id = newID();
    const says = (why) => [why, still?.()].filter(Boolean).join(' ');
    const res = await slk.post({ type, id, team: root.dataset.team, channel, thread: ts, message: '', ...fields }, { on, field: from });
    if (res?.status === 202) {
      slk.track(id, (state, reason) => {
        heard?.(state, reason);
        if (state !== 'refused' && state !== 'failed') return;
        slk.toast(says(reason), state);
        failed?.();
      });
      return true;
    }
    const why = res?.text || 'slk did not answer. Look at slk, then try again.';
    heard?.('failed', why);
    slk.toast(says(why), 'failed');
    failed?.();
    return false;
  }
  // A start or a continue on a thread listed without a pin pins it (a
  // session needs a pin): its row goes under "Pinned" in the press's own
  // frame, dim until slk answers, as f moves it (pinned.js, moveEarly).
  // null for a pinned thread.
  const pinsEarly = () => slk.pinnedList?.moveEarly(key(), 'pinned') || null;

  // readOptions asks slk for the thread's kept options, which the row
  // before a session shows and a first message starts with. unread holds
  // the threads (boxKey) where slk refused the last ask or failed it,
  // with its reason: Enter there asks again (submit).
  const unread = new Map();
  function readOptions() {
    const k = boxKey();
    unread.delete(k);
    send('read-session-options', {}, null, (state, reason) => {
      if (state === 'refused' || state === 'failed') unread.set(k, reason);
    });
  }

  // ---------- His message, before slk has it ----------

  // A prompt he sends shows at once where slk will draw it, at the
  // transcript's end above the line that says what runs now: his bubble
  // an outline with the quiet ink, a dotted ring at its left, outside
  // its box (session.css): the ring the panel has for what slk does not
  // know yet, grey and still, so one thing turns in the transcript while
  // a turn works. slk's draw with the message in it takes the bubble's
  // place, the same box at the same place: slk counts his prompts in the
  // part (data-prompts), and the page's own bubble goes when that count
  // has passed what it was when he sent it, or at slk's first draw after
  // it said it took the message. When slk refuses it or fails (send
  // hears it), the ring goes and a line comes under the bubble, in the
  // transcript's column: a triangle, "Not sent." in amber and slk's
  // reason, whole at every width (the key line's toast, which says it
  // too where submit gives the words back, is cut in a narrow window and
  // goes after a while). The bubble keeps its box, and no line over it
  // moves. The same when slk says nothing of it for sendWaitMs: slk
  // gives the host 10 s to answer a request, so that long without a
  // word is a slk that started again
  // and will not name the request. A message slk has counted by then
  // was sent, whatever slk said of the request or did not: its bubble is
  // slk's, nothing says "Not sent", and no words go back into the box.
  // The count is on the thread's part, so the wait's end is judged with
  // that thread in the panel (overdue), and slk keeps the count across
  // its own restart (claudesession.EncodeItems). A message that was not
  // sent stays where it stood, as the session's lines come under it,
  // until his next message on the thread.
  const sent = new Map(); // thread -> his messages slk has not drawn: { text, state: 'sending' | 'taken' | 'failed', why, had, at, on, late, lost, began }
  const sendWaitMs = 30000;
  const lostWords = 'slk did not say whether it took your message. Look at the session before you send it again.';
  const ringShape = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="4.6" stroke-dasharray="1.4 2.7"/></svg>';
  const triangleShape = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.4 14.2 13H1.8z"/><path d="M8 6.6v3M8 11.3v.1"/></svg>';
  const slkTalk = () => [...(slot('talk')?.children || [])];
  const prompts = () => Number(root?.dataset.prompts) || 0;
  // What stands at the transcript's end whatever comes: the line that
  // says what runs now, and the background line.
  const endOf = (els) => {
    let at = els.length;
    while (at > 0 && els[at - 1].matches('.sp-working, .sp-wants, .sp-workfold, p.sp-work')) at--;
    return at;
  };
  const sentEl = (m) => {
    const failed = m.state === 'failed';
    const you = make('div', failed ? 'sp-you sp-pending sp-unsent' : 'sp-you sp-pending');
    const p = document.createElement('p');
    m.text.split('\n').forEach((line, i) => p.append(...(i ? [document.createElement('br'), line] : [line])));
    const mark = make('span', failed ? 'sp-sendmark sp-notsent' : 'sp-sendmark');
    mark.innerHTML = failed ? triangleShape : ringShape;
    if (failed) {
      const says = document.createElement('span');
      says.append(Object.assign(document.createElement('b'), { textContent: 'Not sent.' }), ` ${m.why}`);
      mark.append(says);
    }
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', failed ? `Not sent. ${m.why}` : 'Sending');
    mark.title = failed ? `Not sent. ${m.why}` : 'Sending: slk has not said yet that it took this message';
    you.append(p, mark);
    return you;
  };
  // placeSent puts them among next, the transcript slk drew: one slk has
  // drawn by now is left out for good.
  const drewSent = () => {
    const list = sent.get(key());
    if (!list) return [];
    // A first message is slk's once slk draws another session than the
    // one he sent it beside (or beside none): it is that session's first.
    const drew = (m) => (m.began === undefined ? prompts() > m.had : m.began !== (root.dataset.began || ''));
    const left = list.filter((m) => !drew(m) && !(m.state === 'taken' && root !== m.on));
    for (const m of list) if (m.state === 'sending' && !left.includes(m)) m.state = 'taken'; // slk counted it
    if (left.length) sent.set(key(), left);
    else sent.delete(key());
    return left;
  };
  // starting says a start of his is on its way on the shown thread: his
  // first message, or the follow's (showSent with first), from his Enter
  // or his press until slk draws the session it started (drewSent takes
  // the message out), refuses it, or says nothing in time (settleSent).
  // While it is, the panel shows the start as taken: the head and the
  // thread header's control say Starting where Working will stand (slk's
  // own word, which the part holds in no slot), the follow and the card
  // are gone (a second press would start a second session), and the box
  // says that it is starting and keeps his next message's words, which
  // Enter sends once the session runs.
  const starting = () => drawn() && (sent.get(key()) || []).some((m) => m.first && m.state !== 'failed');
  // continuing says a continue of his is on its way for the stopped
  // session shown: his c, or his message that resumes it, from the press
  // until slk draws the session again after it said it took the
  // continue (as a start: a part drawn after its done), refuses it, or
  // says nothing in time. While it is, the panel shows the continue as
  // taken, as it shows a start: the head and the thread header's chip
  // say Continuing where Working will stand (slk's own word, which the
  // part holds in no slot), the card is gone, c continues nothing more,
  // and the box says that it is continuing and keeps his next message's
  // words. continuingOn holds, by thread, the session it was pressed
  // beside (data-began), his message if one continued it (m), and the
  // part slk's done was heard on (on).
  const continuingOn = new Map();
  const continueLive = () => {
    const c = continuingOn.get(key());
    if (!c || root.dataset.state !== 'stopped' || c.began !== (root.dataset.began || '') || !root.querySelector(':scope > [data-continuing]')) return false;
    if (c.m) return c.m.state !== 'failed' && (sent.get(key()) || []).includes(c.m);
    return !c.late && !(c.on && c.on !== root);
  };
  const continuing = () => drawn() && !newPart() && continueLive();
  // continueSent keeps that a continue was sent on the shown thread, with
  // his message m if one carried it, and returns what hears slk's word
  // on a c: a refusal ends it at once (send says why in a toast).
  const continueSent = (m = null) => {
    const k = key();
    const c = { began: root.dataset.began || '', m, on: null, late: false };
    continuingOn.set(k, c);
    if (!m) {
      setTimeout(() => {
        if (continuingOn.get(k) !== c || c.on) return;
        c.late = true;
        if (key() === k) {
          draw();
          slk.keyline();
        }
      }, sendWaitMs);
    }
    return (state) => {
      if (continuingOn.get(k) !== c || state === 'pending') return;
      if (state === 'done') c.on = root;
      else continuingOn.delete(k);
      if (key() === k) {
        draw();
        slk.keyline();
      }
    };
  };
  const placeSent = (next) => {
    const left = drewSent();
    if (!left.length) return;
    const end = endOf(next);
    left.forEach((m, added) => next.splice((m.state === 'failed' ? Math.min(m.at, end) : end) + added, 0, sentEl(m)));
  };
  // showSent keeps text as sent, for the draw that follows (submit's,
  // with the transcript at its end); settleSent hears what slk says of
  // it. lost() runs when slk says nothing in time. first says the message
  // starts a session: began is then the session it was sent beside.
  const showSent = (text, lost, first = false, follow = false) => {
    const k = key();
    const list = (sent.get(k) || []).filter((m) => m.state !== 'failed');
    const m = { text, state: 'sending', why: '', had: prompts() + list.length, at: 0, on: null, late: false, lost, began: first ? root.dataset.began || '' : undefined, first, follow, of: k };
    sent.set(k, [...list, m]);
    setTimeout(() => {
      m.late = true;
      if (key() === k) draw(); // which takes out what slk has counted, then gives up on the rest (overdue)
    }, sendWaitMs);
    return m;
  };
  // overdue gives up on the shown thread's messages slk said nothing of
  // in time; draw runs it once placeSent has taken out the ones slk
  // counted.
  const overdue = () => {
    for (const m of sent.get(key()) || []) {
      if (m.state !== 'sending' || !m.late) continue;
      settleSent(m, 'failed', lostWords);
      slk.toast(lostWords, 'failed');
      m.lost();
    }
  };
  // slk's done is heard for a message the wait gave up on too: slk has
  // it after all, and its own draw shows it.
  // A start that failed is no longer on its way (starting): the head goes
  // back to the name alone and the follow comes back, in the draw that
  // marks his words Not sent (submit gives them back to the box). The
  // follow's own message was never his to send again: it goes whole, and
  // the toast says why.
  const settleSent = (m, state, reason) => {
    if (state === 'pending') return;
    if (state === 'done') [m.state, m.on] = ['taken', root];
    else if (m.state !== 'failed') {
      [m.state, m.why, m.at] = ['failed', reason, endOf(slkTalk())];
      if (m.follow) sent.set(m.of, (sent.get(m.of) || []).filter((x) => x !== m));
    }
    draw();
    slk.keyline();
  };

  // The card's and the header's controls, as drawn now.
  const askBtn = (allow) => cardSlot.querySelector(`.sp-ask [data-action="answer-session"][data-allow="${allow}"]`);
  const stopBtn = () => headSlot.querySelector('[data-action="stop-session"]');
  const contBtn = () => cardSlot.querySelector('[data-action="continue-session"]');
  // stillAt is when the key or click being handled came.
  const stillAt = () => window.event?.timeStamp ?? performance.now();
  // again is what a refused press does next: press key k again, or click.
  const again = (k) => (window.event?.type?.startsWith('key') ? `press ${k} again` : 'click again');

  // answer allows or denies the open ask, by its button: only one that
  // has been still for the still time, so a key pressed as the card
  // appears, or as another replaces it, allows nothing.
  function answer(allow, t = stillAt()) {
    const b = askBtn(allow);
    if (!b) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The question just changed. Read it, then answer again.', 'refused');
      return;
    }
    send('answer-session', { request: b.dataset.request, allow, text: '' });
  }
  // interrupt interrupts the turn, and says so at once on the control
  // and in the box: the pending sign and "Interrupting…", until the turn
  // ends, slk refuses, or the wait is over (a turn that went on after the
  // host took the interrupt would leave x and the buttons dead for its
  // rest). One on its way is not sent again, by x or by a press. Only
  // while it works, and not as another thread's panel came or a turn
  // began (primarySlkAt), which would stop a turn he has not seen: the
  // key x presses no control, so this is its still time.
  function interrupt(t = stillAt()) {
    if (!working() || interrupting) return;
    if (t - primarySlkAt.at < pressStillMs) {
      slk.toast(`The panel just changed. Look, then ${again('x')}.`, 'refused');
      return;
    }
    const mine = (interruptOn = {});
    const over = () => {
      if (interruptOn !== mine) return;
      clearTimeout(interruptWait);
      interrupting = '';
      drawPrimary(false);
      slk.keyline();
    };
    interrupting = boxKey();
    clearTimeout(interruptWait);
    interruptWait = setTimeout(over, interruptWaitMs);
    drawPrimary(false);
    slk.keyline();
    send('interrupt-session', {}, over, null, null, null);
  }
  // stop stops the session at once, with no question: only by a Stop
  // that has been still for the still time.
  function stop(t = stillAt()) {
    const b = stopBtn();
    if (!b || !takes()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The panel just changed. Look, then press X again.', 'refused');
      return;
    }
    send('stop-session');
  }
  // What a start or a continue says when the page refuses it because
  // the row was just drawn again: the sentence slk refuses the same press
  // with when the row it names is not the thread's (startChanged and
  // continueSession, internal/ui), so the reader meets one sentence.
  const startChanged = "The thread's options changed as it started, so nothing was started. Look at them, then start again.";
  const continueChanged = "The session's options changed as you pressed Continue, so nothing was continued. Look at them, then continue again.";
  // rowStill says the options' row has held still: it says what a start
  // or a continue runs with, and the press names what it shows, which slk
  // acts on only if it is still the thread's.
  // A chip the box does not show (the mode's while the mode is the
  // default, session.css) has no place for the still rule to judge it
  // by: it is still once the still time has passed since slk drew it
  // (unshownAt, which draw notes), so a mode that goes back to the
  // default holds a press back as any change of the row does, and a
  // chip nobody sees holds none back for good.
  const unshownAt = new WeakMap();
  function noteUnshown() {
    for (const o of dock.querySelectorAll('.sp-opt')) {
      if (o.getClientRects().length) unshownAt.delete(o);
      else if (!unshownAt.has(o)) unshownAt.set(o, slk.shownStamp());
    }
  }
  const rowStill = (t) => [...dock.querySelectorAll('.sp-opt')].every((o) => (o.getClientRects().length ? slk.keyStill(o, t) : t - (unshownAt.get(o)?.at ?? t) >= pressStillMs));
  // start is a press on the follow, b, which starts a session with
  // nothing typed. Only his own key or click (slk.inAct), and only once
  // the button has been still.
  function start(b, t = stillAt()) {
    if (!slk.inAct() || running()) return;
    if (!slk.keyStill(b, t)) {
      slk.toast(`The panel just changed. Look, then ${again('Enter')}.`, 'refused');
      return;
    }
    if (!rowStill(t)) {
      slk.toast(startChanged, 'refused');
      return;
    }
    // The press shows at once: the follow's own message stands in the
    // transcript as one on its way (slk's words for it, the part's
    // data-says: first_message with an ellipsis where the thread's link
    // comes), and the panel says Starting, until slk draws the session.
    const early = pinsEarly();
    const m = showSent(b.dataset.says || '', () => {}, true, true);
    send('start-session', { shown: partSays('choice') }, null, (state, reason) => {
      early?.(state);
      settleSent(m, state, reason);
    });
    draw();
    toEnd();
    slk.keyline();
  }
  // cont continues the stopped session where it stopped: only his own key
  // or click, only on a Continue that has been still, so a c pressed as
  // the card appears continues nothing. A session he ended has no card
  // and no Continue (ended): c alone continues it, once the panel has
  // held still since slk last changed what the box does (primarySlkAt,
  // as x has it), so a c pressed as the session stops continues nothing.
  // As with Start, the row must have held still too, and the continue
  // names what the part says Continue resumes with (data-continues: the
  // row's options).
  const continues = () => !running() && !continuing() && (!!contBtn() || ended());
  function cont(t = stillAt()) {
    const b = contBtn();
    // A continue of his is on its way: a second c continues nothing more,
    // and says so.
    if (continuing() && slk.inAct()) {
      slk.toast('Claude Code is continuing. Wait for it.', 'refused');
      return;
    }
    if (!continues() || !slk.inAct()) return;
    if (b ? !slk.keyStill(b, t) : t - primarySlkAt.at < pressStillMs) {
      // The stopped session's panel he just came back to (toSession) did
      // not just stop.
      slk.toast(`${primarySlkAt === viewAt ? 'The panel just changed' : 'The session just stopped'}. Look, then ${again('c')}.`, 'refused');
      return;
    }
    if (!rowStill(t)) {
      slk.toast(continueChanged, 'refused');
      return;
    }
    // The press shows at once: the panel says Continuing until slk draws
    // the session again, and a thread listed without a pin has its row
    // under "Pinned" (pinsEarly).
    const early = pinsEarly();
    const heard = continueSent();
    send('continue-session', { shown: root.dataset.continues || '' }, null, (state) => {
      early?.(state);
      heard(state);
    });
    draw();
    slk.keyline();
  }

  // submit sends the box's text: a prompt, or with an ask open, its
  // denial in his words; with no process running the session, the
  // message that starts it again, or that starts one, as its first
  // (start-session with the words as its text: a start with no text is a
  // follow, which only the follow's button sends). The box empties at
  // once and gets the text back when slk refuses it. An Enter that came
  // as an ask opened or closed (the Send button's word changed) sends
  // nothing and keeps the text.
  function submit(t = stillAt()) {
    const text = field.value.trim();
    if (!text || !takes()) return;
    // A start of his is on its way: there is no session yet for a second
    // message to go to. His words stay in the box.
    if (starting() || continuing()) {
      slk.toast(`Claude Code is ${starting() ? 'starting' : 'continuing'}. Wait for it, then ${again(slk.enterKey.word())}.`, 'refused');
      return;
    }
    const ask = root.dataset.ask;
    // Enter in the box is his own key: only slk changing what it sends
    // just then (an ask, a turn, another thread's words in the box:
    // primarySlkAt) refuses it. That refuses a click too, which must
    // also land on a button that held still: the button is the same one
    // over another thread's words.
    const byKey = window.event?.type?.startsWith('key');
    if (t - primarySlkAt.at < pressStillMs || (!byKey && !slk.keyStill(sendBtn, t))) {
      slk.toast(ask ? `A question just came. Read it, then ${again(slk.enterKey.word())}.` : `The panel just changed. Look, then ${again(slk.enterKey.word())}.`, 'refused');
      return;
    }
    // His message starts a session, or starts one again, with what the
    // row shows: the row, too, must have held still, and the message names
    // what the part says it starts with (data-choice) or resumes with
    // (data-continues, as Continue does). Before slk has read the
    // thread's options there is no row yet, and nothing starts.
    const first = !running() && begins();
    const resume = !running() && !first && wakes();
    if (first && !partSays('choice')) {
      // slk said it could not read them: nothing reads them by itself, so
      // this Enter asks again, and says what happened.
      const why = unread.get(boxKey());
      if (why === undefined) slk.toast(`slk is still reading this thread's options. Look, then ${again(slk.enterKey.word())}.`, 'refused');
      else {
        readOptions();
        slk.toast(`slk could not read this thread's options: ${why} It is asking again. Look, then ${again(slk.enterKey.word())}.`, 'refused');
      }
      return;
    }
    if ((first || resume) && !rowStill(t)) {
      slk.toast(`The options just changed. Look at them, then ${again(slk.enterKey.word())}.`, 'refused');
      return;
    }
    field.value = '';
    fitField();
    // A refusal gives the words back to the thread he sent them on: into
    // the box while it still holds that thread's words, else into what is
    // kept for that thread, never into the box of the thread shown since.
    // They go under the words that are there by then (what he wrote
    // since, an earlier refusal's), on a new line, his caret where it
    // was: nothing he typed or sent is thrown away.
    const sentOn = boxFor;
    const under = (above) => (above ? `${above}\n${text}` : text);
    let back = false;
    const giveBack = () => {
      if (back) return; // slk said nothing in time, then refused it: the words went back once
      back = true;
      if (boxFor !== sentOn) {
        keep(sentOn, under(typed.get(sentOn) || ''));
        return;
      }
      const caret = field.value ? [field.selectionStart, field.selectionEnd] : null;
      field.value = under(field.value);
      if (caret) slk.caret(field, ...caret);
      // The box's words changed with no key of his: a press that comes
      // just then would send words he has not looked at.
      primarySlkAt = slk.shownStamp();
      boxChanged(); // the button first: its width is the box's
      fitField();
    };
    if (ask) send('answer-session', { request: ask, allow: false, text }, giveBack, null, null, null, field);
    else {
      const early = first || resume ? pinsEarly() : null;
      const m = showSent(text, giveBack, first);
      // His message continues a stopped session: the panel says so until
      // slk draws it (continuing), as a first message's says Starting.
      if (resume && root.dataset.state === 'stopped') continueSent(m);
      const heard = (state, reason) => {
        early?.(state);
        settleSent(m, state, reason);
      };
      if (first) send('start-session', { shown: partSays('choice'), text }, giveBack, heard, null, null, field);
      else send('send-to-session', resume ? { text, shown: root.dataset.continues || '' } : { text }, giveBack, heard, null, null, field);
    }
    // His click's send emptied the box, which turns the button under his
    // pointer (Queue to Interrupt): a second click, the rest of a double
    // click, interrupts nothing. The page's own rule would let it through
    // (a control his click changed in place stays his aim).
    const mode = primaryMode;
    boxChanged();
    if (!byKey && primaryMode !== mode) primarySlkAt = slk.shownStamp();
    // His message shows now, after the lines above: the draw turns the
    // button too, and they must see his click turn it.
    if (!ask) {
      draw();
      toEnd();
    }
  }

  // The box: Enter sends and Shift+Enter starts a new line, or Enter
  // starts one too and ⌘ Enter sends, as he set it (enterkey.js); Esc
  // leaves it with the keyboard in the panel.
  // What the box writes to, for the page's send guard (page.js,
  // retargeted): the thread, and which of the two panels of a stopped
  // session the words are for. Words he wrote for a new session are not
  // sent as a continue when slk draws the stopped session, or another,
  // under him: the first send after that is kept back, once.
  const boxTarget = () => (shownFor ? `session ${root?.dataset.team || ''} ${shownFor}${asNew.has(shownFor) || startedNew === shownFor ? ' new' : ''}` : '');
  slk.writesTo(field, boxTarget, { sends: true, named: () => (ended() && !newPart() ? 'the stopped session' : '') });
  field.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (slk.enterKey.sends(e)) {
      e.preventDefault();
      submit(e.timeStamp);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      field.blur();
      inPanel = reachable();
      frameEl.classList.toggle('session-keys', inPanel);
      slk.keyline();
    }
  });
  field.addEventListener('input', () => {
    boxChanged();
    fitField(field.selectionStart === field.value.length);
  });
  // The box's height, as T3 Code's composer's: two lines at least (its
  // rows), then the height of its text (slk.fitToText) up to the
  // stylesheet's max-height, past which the text scrolls inside it; no
  // handle drags it. fitField sets it after every change of the text (his
  // typing, a send that empties it, a refusal that gives the text back,
  // another thread's panel) and of the room it has (the panel's size, a
  // card over the box, the buttons beside it), so it never keeps the
  // height of text that is gone. In a panel too short for it (under the
  // thread, in a short window) it takes the whole lines the transcript
  // has left and no more (fieldRoom), so the options row stays in the
  // panel, and gives a line up when even two do not fit. The
  // transcript stays where he has it, at its end or at the line he
  // scrolled to, and so does the box's own text (the measure moves both).
  // After his own change with the caret at the text's end, the end is
  // what the box shows (showEnd): the browser showed the caret before the
  // button changed (Interrupt to Queue) and narrowed the box, which wraps
  // the text to more lines than it showed the last of.
  // fieldRoom is asked with the box at its least height: that height, and
  // a line more for each whole line the transcript can give up (all but
  // its padding), or a line less for each the panel lacks already.
  const fieldRoom = () => {
    const pad = getComputedStyle(talk);
    const spare = talk.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom) - Math.max(0, panel.scrollHeight - panel.clientHeight);
    const line = parseFloat(getComputedStyle(field).lineHeight);
    return field.offsetHeight + Math.floor(spare / line) * line;
  };
  function fitField(showEnd = false) {
    if (!field.clientWidth) return; // the panel is hidden: it fits when it shows
    const inside = field.scrollTop;
    slk.ownScroll(talk, (t) => { const top = t.scrollTop; slk.fitToText(field, fieldRoom); t.scrollTop = atEnd && !glide ? endAt(t) : top; }); // a glide goes on from where it is
    slk.ownScroll(field, (f) => { f.scrollTop = showEnd ? f.scrollHeight : inside; });
  }
  slk.marks.push({ clear() {}, apply: () => fitField() }); // after draw's (above): what slk drew is in the panel
  new ResizeObserver(() => fitField()).observe(panel);
  // Its own width changes with the buttons beside it, whoever draws them.
  let fieldWidth = 0;
  new ResizeObserver(() => {
    if (field.clientWidth === fieldWidth) return;
    fieldWidth = field.clientWidth;
    fitField();
  }).observe(field);
  field.addEventListener('focus', () => {
    inPanel = true;
    frameEl.classList.add('session-keys');
  });
  // working says a turn runs now.
  const working = () => running() && root?.dataset.state === 'session-working';
  function modeNow() {
    if (!running()) return starting() ? 'starting' : continuing() ? 'continuing' : begins() ? 'begin' : wakes() ? 'wake' : 'send';
    if (root.dataset.ask) return 'deny';
    if (working()) return field.value.trim() ? 'queue' : 'interrupt';
    return 'send';
  }
  // drawPrimary draws the box's button for the mode now: a new button
  // when slk's state changed its meaning (bySlk), the same one when his
  // typing did.
  function drawPrimary(bySlk) {
    if (interrupting && (interrupting !== boxKey() || !working())) interrupting = '';
    const mode = modeNow();
    const slkNow = `${running()} ${wakes()} ${begins()} ${starting()} ${continuing()} ${root?.dataset.ask || ''} ${working()}`;
    // A change of the box's words inside a batch that also changed what
    // slk says (a refusal in the commit that brings a question) draws
    // nothing: draw follows in that batch, with the new button and its
    // still time, which this call would have taken from it.
    if (!bySlk && slkNow !== primarySlk) return;
    if (bySlk && slkNow !== primarySlk && primarySlk !== '') {
      primarySlkAt = slk.shownStamp();
      // A new meaning, or Deny for another question (the question is
      // part of what it answers, as the card's own buttons carry it): a
      // new button, so a press aimed at the old one does nothing.
      if (mode !== primaryMode || mode === 'deny') {
        const fresh = make('button', 'sp-send');
        sendBtn.replaceWith(fresh);
        sendBtn = fresh;
        primaryMode = '';
      }
    }
    primarySlk = slkNow;
    sendBtn.disabled = !takes();
    const beside = intBtn.hidden;
    intBtn.hidden = mode !== 'queue';
    // Nothing typed: nothing to send, said by its look, on the same
    // button (a class and no word, so it stays the control it was).
    const none = mode === 'starting' || mode === 'continuing' || (mode !== 'interrupt' && !field.value.trim());
    sendBtn.classList.toggle('sp-none', none);
    doesNote.hidden = mode !== 'deny' || none;
    pendingNote.textContent = interruptingSays;
    pendingNote.hidden = mode !== 'queue' || !interrupting;
    if (none) sendBtn.setAttribute('aria-disabled', 'true');
    else sendBtn.removeAttribute('aria-disabled');
    // What it says changes only with its mode: a change of what a control
    // says counts as a change for the press's still time.
    if (mode !== primaryMode) {
      primaryMode = mode;
      const p = primaries[mode];
      sendBtn.type = 'button';
      sendBtn.dataset.action = p.action;
      sendBtn.dataset.mode = mode;
      if (mode === 'deny') sendBtn.dataset.request = root.dataset.ask;
      else delete sendBtn.dataset.request;
      sendBtn.title = `${p.title || p.word} (${p.key || slk.enterKey.cap()})`;
      sendBtn.setAttribute('aria-label', p.word);
      sendBtn.removeAttribute('aria-busy');
      sendBtn.innerHTML = shapes[p.shape];
      slk.typingHelp?.caps(); // the key its title names, where Enter is a code block's
    }
    // An interrupt on its way shows on every Interrupt of the box.
    for (const b of mode === 'interrupt' ? [sendBtn, intBtn] : [intBtn]) {
      if ((b.getAttribute('aria-busy') === 'true') === !!interrupting) continue;
      b.innerHTML = interrupting ? shapes.pending : shapes.square;
      b.title = interrupting ? interruptingSays : 'Interrupt its turn (x)';
      if (interrupting) b.setAttribute('aria-busy', 'true');
      else b.removeAttribute('aria-busy');
    }
    if ((field.title === interruptingSays) !== !!interrupting) fitPlaceholder();
    if (beside !== intBtn.hidden) fitControls();
  }
  // sendKey draws the button again with the key that sends as it is now
  // (enterkey.js): the same button, its meaning unchanged.
  function sendKey() {
    primaryMode = '';
    drawPrimary(false);
  }
  // interruptPress is a press on Interrupt (the box's button, or the small
  // one beside it): only one that has held still, only while it works,
  // and not as another thread's panel came under it (primarySlkAt: the
  // button is the same one, the turn another thread's).
  function interruptPress(b, t) {
    if (!working() || interrupting) return;
    if (!slk.keyStill(b, t)) {
      slk.toast('The button just changed. Look, then click again.', 'refused');
      return;
    }
    if (t - primarySlkAt.at < pressStillMs) {
      slk.toast('The panel just changed. Look, then click again.', 'refused');
      return;
    }
    interrupt(t);
  }
  fieldRow.addEventListener('click', (e) => {
    const b = e.target.closest('.sp-send, .sp-int');
    if (!b || b.disabled) return;
    // The box's own move: the panel's handler would take its Deny for
    // the card's.
    e.stopPropagation();
    if (!inPanel) enter();
    if (b.dataset.action === 'interrupt-session') interruptPress(b, e.timeStamp);
    else submit(e.timeStamp);
  });

  // A click on a control of the panel makes its move, only on the thread
  // the part was drawn for; a press elsewhere in it moves the keyboard in.
  panel.addEventListener('click', (e) => {
    if (!shows()) return;
    const el = e.target.closest('[data-action]');
    const a = el?.dataset.action;
    if (a === 'answer-session') answer(el.dataset.allow === 'true', e.timeStamp);
    else if (a === 'stop-session') stop(e.timeStamp);
    else if (a === 'start-session') start(el, e.timeStamp);
    else if (a === 'continue-session') cont(e.timeStamp);
    else if (a === 'to-session') toSession();
    else if (a === 'panel') return toggle(key());
    const opt = e.target.closest('.sp-opt');
    if (opt) {
      if (!inPanel) enter();
      return menuShows(opt.dataset.option) ? closeMenu() : openMenu(opt.dataset.option);
    }
    if (!inPanel && e.target !== field) enter();
    slk.keyline();
  });
  panel.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) e.preventDefault();
  });
  // A click outside the panel, or the cursor going into another field,
  // takes the keyboard out. The open menu's search field is the panel's
  // own: the menu closes with the keyboard still in the panel. A click
  // on a row of the list of actions is none: the row it ran put the
  // keyboard here, as its Enter does (palette.js). A field a layer has
  // (Jump's) takes nothing, so the layer closes back onto the panel,
  // until his request from it may move slk's place (Jump's Enter): the
  // keyboard then goes with him, as from Slack's list (list.js).
  const inLayerField = () => {
    const a = document.activeElement;
    return inField() && slk.layers.some((l) => l.open() && l.el?.()?.contains(a));
  };
  // A click on a button of the panel that its own press took away (the
  // follow: the card goes as the start shows) was in the panel all the
  // same: where the click went is asked of its path,
  // which holds the panel though the button has left it.
  document.addEventListener('click', (e) => {
    if (inPanel && !e.composedPath().includes(panel) && !menu.contains(e.target) && !e.target.closest('#keyline, .toast, .palette-shade')) leave();
  });
  document.addEventListener('focusin', (e) => {
    if (inPanel && inField() && e.target !== field && !menu.contains(e.target) && !inLayerField()) leave();
  });
  slk.posted((action) => {
    if (inPanel && inLayerField() && slk.movesPlace(action)) leave();
  });

  // ---------- Keys ----------

  // The panel's keys, ahead of the page's while the keyboard is here.
  // h and l (the columns), ?, [ and ], Tab and the Ctrl keys go on to the
  // page; every other key does nothing here. n is Deny here, never New
  // thread: a deny pressed just as the card went must not open the
  // picker.
  const step = 64; // px a j or k scrolls the transcript
  const toPage = ['?', ',', 'h', 'l', 'ArrowLeft', 'ArrowRight', 'Tab', keys.prevThread, keys.nextThread, keys.undo];
  slk.letsThrough.push(() => (inPanel ? toPage : null));
  document.addEventListener('keydown', (e) => {
    if (!inPanel || e.defaultPrevented || e.isComposing || e.metaKey || e.altKey || e.ctrlKey || inField() || slk.top()) return;
    // The panel went with his keys in it (slk drew no session for the
    // thread): they are in the thread, and the key is the thread's.
    if (!reachable()) {
      leave();
      return;
    }
    // A key that comes within the still time of a menu's choice or close
    // was typed fast after it: it does nothing (a second Enter starts
    // nothing, an s starts nothing).
    if (e.timeStamp - menuClosedAt < stillAfterMenu) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const k = e.key;
    // Enter or Space presses the button of the card the cursor is on, as
    // a button anywhere: the follow, which has no letter and is reached
    // with Tab, and Allow, Deny and Continue too. It is
    // the browser's click on it, so the button's own rules hold: one that
    // just came takes no press inside the still time.
    if ((k === 'Enter' || k === ' ') && cardSlot.contains(document.activeElement)) return;
    // Tab with the keyboard on nothing in the panel goes to the follow,
    // while it shows: the key line names Tab for it.
    if (k === 'Tab' && followShown() && !panel.contains(document.activeElement)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      slk.cursor(followBtn());
      slk.keyline();
      return;
    }
    let fn = null;
    if (k === 'j' || k === 'ArrowDown') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop += step; });
    else if (k === 'k' || k === 'ArrowUp') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop -= step; });
    else if (k === 'G') fn = goEnd; // as in a column: to the newest, where it follows again
    else if (k === 'i' || k === 'Enter') fn = () => !field.disabled && slk.cursor(field);
    else if (k === 'x') fn = () => interrupt(e.timeStamp);
    else if (k === 'o') fn = foldInView;
    else if (k === 'r') fn = toggleWork;
    else if (k === 'X') fn = () => stop(e.timeStamp);
    else if (k === 'y') fn = () => answer(true, e.timeStamp);
    else if (k === 'n') fn = () => answer(false, e.timeStamp);
    else if (k === keys.session) fn = () => toggle(key());
    else if (k === 'c') fn = () => cont(e.timeStamp);
    else if (optionKeys[k]) fn = () => openMenu(optionKeys[k]);
    else if (k === 'Escape') fn = newPart() ? toSession : back; // out of the new session he asked for, to the stopped one
    // keys.undo goes on to the notice's Undo (pinned.js), which takes it only while a notice with Undo shows.
    else if (toPage.includes(k)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    fn?.();
    slk.keyline();
  }, true);

  // While the keyboard is in the panel, the key line names its keys.
  const here = () => slk.keyboardIn('session', inPanel) && reachable() && !slk.top();
  slk.mode({
    group: 'Claude Code panel',
    active: () => here() && !inField(),
    all: () => [
      { keys: ['j', 'k'], label: 'Scroll' },
      { keys: ['G'], label: 'Newest' }, // the columns' word for G
      { keys: ['i'], label: 'Write to Claude Code' },
      { keys: ['o'], label: 'Open or fold the newest line in view that opens' },
      { keys: ['r'], label: 'Open or fold what runs in the background' },
      { keys: ['y', 'n'], label: 'Allow or deny what it asks' },
      { keys: ['x'], label: 'Interrupt its turn' },
      { keys: ['X'], label: 'End the session' },
      { keys: [keys.session], label: 'Hide the panel' },
      { keys: ['c'], label: 'Continue a session that stopped' },
      { keys: ['m'], label: 'Model, effort and speed' },
      { keys: ['p'], label: 'Permission mode' },
      { keys: ['W', 'b'], label: 'Where it runs and Chrome, before a session starts' },
      { keys: ['Esc'], label: 'Back to the thread or to the stopped session' },
    ],
    // The session's own acts come first: a line too narrow for every hint
    // drops hints whole from its end (page.js, keyline), Esc, Scroll and o
    // before a key that acts on the session.
    hints: () => {
      oSaid = oSays();
      const o = oSaid ? [{ keys: ['o'], label: oSaid, inActions: `${oSaid} ${oTurns()}`, run: () => here() && foldInView() }] : [];
      // The thread's own s hides the same panel (threadstate.js): the
      // list of actions names the two once, in the thread's words
      // ("Claude Code" alone before a session).
      const hide = { keys: [keys.session], label: 'Hide', inActions: `Hide Claude Code${hasSession() || starting() ? ' session' : ''}`, same: `session ${key()}`, run: () => here() && toggle(key()) };
      if (connecting()) {
        return [...o, { keys: ['j', 'k'], label: 'Scroll' }, hide, { keys: ['Esc'], label: 'Back to the thread', run: back }];
      }
      const out = [];
      // The follow has no letter: Tab reaches it, and Enter presses it
      // while the keyboard is on it.
      const onFollow = followShown() && document.activeElement === followBtn();
      if (onFollow) out.push({ keys: ['↵'], label: 'Follow this thread', run: () => here() && start(followBtn()) });
      if (askBtn(true)) {
        // same names the request: a row of the list of actions drawn
        // for one question answers no other (palette.js).
        const request = askBtn(true).dataset.request;
        out.push({ keys: ['y'], label: 'Allow', same: `allow ${request}`, run: () => here() && answer(true) });
        out.push({ keys: ['n'], label: 'Deny', same: `deny ${request}`, run: () => here() && answer(false) });
      }
      if (takes()) out.push({ keys: ['i'], label: 'Write', run: () => here() && slk.cursor(field) });
      if (workFold()) {
        workSaid = workInView();
        out.push({ keys: ['r'], label: `${workSaid ? 'Fold' : 'Show'} background work`, run: () => here() && toggleWork() });
      }
      // The line names only keys that act: one interrupt is on its way.
      if (working() && !interrupting) out.push({ keys: ['x'], label: 'Interrupt', run: () => here() && interrupt() });
      if (stopBtn()) out.push({ keys: ['X'], label: 'End session', run: () => here() && stop() });
      if (continues()) out.push({ keys: ['c'], label: 'Continue', inActions: 'Continue this session', run: () => here() && cont() });
      // While it runs W and b change nothing (set at start), and so for
      // a stopped one his message continues; for one that comes back, W
      // alone.
      if (running() || ended()) out.push({ keys: ['m', 'p'], label: 'Model, mode' });
      else if (resumes()) out.push({ keys: ['m', 'p', 'b'], label: 'Model, mode, Chrome' });
      else out.push({ keys: ['m', 'p', 'W', 'b'], label: 'Model, mode, where, Chrome' });
      // Tab's hint stands after the options' keys: m and p are the one
      // sign of a mode at its default, which has no chip, so in a narrow
      // line the follow's hint, whose button is in sight, goes first.
      if (followShown() && !onFollow && !panel.contains(document.activeElement)) out.push({ keys: ['Tab'], label: 'To Follow this thread' });
      out.push(hide);
      out.push(...o);
      // An empty transcript has nothing to scroll (the new session's has
      // its way back alone).
      if (talk.querySelector(':scope > :not(.sp-toold)')) out.push({ keys: ['j', 'k'], label: 'Scroll' });
      // The Esc of a new session's panel stays where the line has no
      // room: the others give way to it, from the line's end. "Back to
      // the thread" is the line's last and the first to go, a stopped
      // session's too: the options' keys outlast it.
      out.push(newPart() ? { keys: ['Esc'], label: 'Back to the stopped session', run: toSession, stays: true } : { keys: ['Esc'], label: 'Back to the thread', run: back });
      return out;
    },
  });
  // In the box: the key that sends does what the box's button says: it
  // sends, queues while a turn runs, or denies the open ask in his
  // words.
  const enterSays = () => {
    const mode = modeNow();
    if (mode === 'deny') return primaries.deny.title;
    return mode === 'queue' || mode === 'interrupt' ? primaries.queue.word : primaries.send.word;
  };
  slk.mode({
    active: () => document.activeElement === field,
    // While a start is on its way Enter sends nothing, so the line does
    // not name it (the box's own words say when it will). The follow has
    // no letter: Shift+Tab goes to it from the box, while it shows; its
    // hint is the line's last, so a line too narrow for all of it keeps
    // Esc, the way out.
    hints: () => [
      ...slk.enterKey.hints(enterSays(), () => submit()).slice(starting() || continuing() ? 1 : 0),
      { keys: ['Esc'], label: 'Stop writing', run: () => field.blur() },
      ...(followShown() ? [{ keys: ['Shift+Tab'], label: 'To Follow this thread' }] : []),
    ],
  });

  // ---------- The options' menu ----------

  // offered is every name the page sends for each option: slk's table
  // (internal/claudesession/options.go) and the claude host's (host.py)
  // hold the same, and each refuses any other. bypassPermissions is
  // sent only as the reader's own choice in the mode's menu; slk holds
  // it for the thread's next start or continue alone (docs/fork.md,
  // "Bypass permissions is chosen for one session").
  const offered = {
    model: ['default', 'opus', 'sonnet', 'haiku', 'fable'],
    effort: ['default', 'low', 'medium', 'high', 'xhigh', 'max'],
    mode: ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'],
    where: ['folder', 'worktree'],
    chrome: ['on', 'off'],
    fast: ['off', 'on'],
  };
  // The key that opens each option's menu in the panel. None is a key
  // that acts on a thread in the sidebar (slk.pinned.keys: e settles, w
  // snoozes; tools/pagetest/static.mjs holds the two apart): the effort
  // is reached through m, and where it runs is W.
  const optionKeys = { m: 'model', p: 'mode', W: 'where', b: 'chrome' };

  const menu = make('div', 'sp-menu');
  menu.hidden = true;
  menu.tabIndex = -1; // the open menu takes the cursor, as every layer does (page.js, cursorToTop)
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  let menuFor = ''; // the option whose menu is open
  let menuClosedAt = -Infinity; // when the menu last closed, a choice included
  const stillAfterMenu = 400; // ms: the press's still time (page.js, clickStill)
  const menuGap = 6; // px between a chip and its open menu
  const menuKb = slk.rows('session options', () => [...menu.querySelectorAll('.sp-oi:not([hidden])')], (i) => `${i.dataset.option} ${i.dataset.value}`, { wrap: true });
  const optBtn = (o) => dock.querySelector(`.sp-opt[data-option="${o}"]`);
  // menuOf is the option whose button and menu hold option: its own, or
  // the one slk drew it in (the effort is in the model's, as in T3
  // Code's composer). columns is the open menu's options, in order.
  const menuOf = (o) => dock.querySelector(`.sp-optmenu[data-option="${o}"]`)?.dataset.in || o;
  const columns = () => [...new Set([...menu.querySelectorAll('.sp-oi')].map((i) => i.dataset.option))];
  // The mode's list is in the model's picker, as T3 Code's picker has its
  // permissions: a button at the right of the picker's foot says the mode
  // (modeBtn) and shows the list over itself (modeOpen), and the mode's
  // own chip and key open the picker with the list shown (modeDoor). The
  // mode keeps its chip (menuOf), which shows a choice at once, and which
  // is in the box only while the mode is not the default (session.css,
  // data-default); pickerOf is the option whose menu holds option's
  // list. The list is one row of shapes, a mode each, and under it the
  // name and the line of the one the keyboard or the pointer is on
  // (modeSays; the session's mode while the keyboard is elsewhere). Its
  // rows are hidden rows of the picker until it shows: the keyboard
  // reaches no hidden row, and a row that comes to show has its still
  // time from then (page.js, stillLeft).
  let modeOpen = false;
  let modeDoor = false;
  const pickerOf = (o) => (o === 'mode' && optBtn('model') && !optBtn('model').dataset.fixed && dock.querySelector('.sp-optmenu[data-in="model"]') ? 'model' : menuOf(o));
  const menuShows = (o) => (pickerOf(o) === menuOf(o) ? menuFor === o : modeOpen);
  const modeBtn = make('button', 'sp-mode');
  modeBtn.type = 'button';
  modeBtn.setAttribute('aria-haspopup', 'menu');
  const modeOpens = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.5 9.5 3.5-3.5 3.5 3.5"/></svg>';
  const modeSays = make('p', 'sp-msay');
  const inModes = () => modeOpen && !typing() && menuKb.el()?.dataset.option === 'mode';
  // sayMode shows the name and the line under the shapes. Every mode's
  // words lie in the one place, one of them showing (session.css): the
  // place is as tall as the tallest of them at the box's width, and no
  // taller, so the box is one height and no shape moves as the keyboard
  // does.
  function sayMode() {
    const list = menu.querySelector('.sp-modes');
    if (!list || !modeOpen) return;
    if (list.lastElementChild !== modeSays) list.append(modeSays); // under the shapes, also once slk drew more of them
    const wordsOf = (row) => [row.title, row.querySelector('.sp-oin')?.textContent || ''];
    const all = JSON.stringify([...list.querySelectorAll('.sp-oi')].map((row) => [row.dataset.value, ...wordsOf(row)]));
    if (modeSays.dataset.all !== all) {
      modeSays.dataset.all = all;
      modeSays.replaceChildren(...JSON.parse(all).map(([value, name, line]) => {
        const words = make('span', 'sp-mof');
        words.dataset.value = value;
        words.append(Object.assign(make('b', ''), { textContent: name }), line);
        return words;
      }));
    }
    const row = inModes() ? menuKb.el() : list.querySelector('.sp-oi[aria-checked="true"]');
    // The name of a mode that is not the session's is quiet (session.css).
    modeSays.toggleAttribute('data-preview', !!row && row.getAttribute('aria-checked') !== 'true');
    modeSays.dataset.of = row ? wordsOf(row).join('\n') : '\n';
    for (const words of modeSays.children) words.toggleAttribute('data-on', words.dataset.value === row?.dataset.value);
  }
  // onRow puts the keyboard on a row of the open menu.
  const onRow = (el) => {
    const at = menuKb.set(el);
    sayMode();
    return at;
  };
  // showModes shows the mode's list in the open picker, or hides it, as
  // modeOpen says: every draw of the picker applies it again.
  function showModes() {
    const list = menu.querySelector('.sp-modes');
    if (!list) modeOpen = false;
    if (!list) return;
    list.hidden = !modeOpen;
    for (const row of list.querySelectorAll('.sp-oi')) {
      row.hidden = !modeOpen;
      if (!modeOpen) row.classList.remove('at');
    }
    modeBtn.setAttribute('aria-expanded', String(modeOpen));
    // The mode's chip is marked open while its list shows, as the
    // model's is while its picker does.
    if (modeOpen) optBtn('mode')?.setAttribute('aria-expanded', 'true');
    else optBtn('mode')?.removeAttribute('aria-expanded');
    sayMode();
  }
  // toModes shows the list, or hides it, in the open picker: a change of
  // the picker under the pointer, which starts its still time.
  function toModes(on) {
    if (modeOpen === on || !menu.querySelector('.sp-modes')) return;
    modeOpen = on;
    showModes();
    fitModes();
    menuChangedAt = slk.shownStamp();
  }
  // fitMode says the mode on the foot's button by its name where that
  // fits whole on the switch's line, else by its shape alone, never by a
  // part of the name ("Accept" on a button at a popup's foot reads as the
  // button that confirms it); and where the shape alone has no room
  // either (a picker under some 270 px wide), the speed's noun gives its
  // own (session.css, data-fold). The button's title says the name whole.
  function fitMode() {
    const foot = modeBtn.parentElement;
    if (!foot) return;
    // Its right edge stands at the foot's, inside the foot's padding, while
    // it fits; a button too wide for the line ends past that.
    const end = foot.getBoundingClientRect().right - parseFloat(getComputedStyle(foot).paddingRight);
    // What a running session's speed is set to gives way before the
    // button does, its name cut short: the button folds for that too.
    const set = foot.querySelector('.sp-oset .sp-oil');
    for (const fold of ['', '1', '2']) {
      if (fold) modeBtn.dataset.fold = fold;
      else delete modeBtn.dataset.fold;
      if (modeBtn.getBoundingClientRect().right <= end + 0.5 && !(set && set.scrollWidth > set.clientWidth)) break;
    }
  }
  // fitModes lays the mode's box over the lists (session.css). It takes
  // the picker's inner width where a model's name would show in part
  // beside it (sp-mfull). It is as tall as what is in it where its top
  // edge then stands at the top of a row of both lists: the stylesheet
  // makes it three of the usual rows tall. Else (the closer rows of a
  // short window, a list that scrolled, words on two lines in a narrow
  // picker) the edge goes up to the next row's top, under a row's height
  // away, so it crosses no word of a list. Its heading, its shapes and
  // its words stay together at its top, and the room it gains is its
  // padding under the words. A box taller than the lists is over the
  // search field and has nothing to cross.
  function fitModes() {
    const box = menu.querySelector('.sp-modes');
    if (!box || box.hidden) return;
    const lists = [...menu.querySelectorAll('.sp-mc')].slice(0, 2);
    if (lists.length < 2) return;
    box.style.paddingBottom = '';
    menu.classList.remove('sp-mfull');
    const wordsOf = (el) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect();
    };
    const names = [...lists[0].querySelectorAll('.sp-oi:not([hidden]) > .sp-oil, .sp-nofind:not([hidden])')].map((el) => wordsOf(el).right);
    if (box.getBoundingClientRect().left < Math.max(0, ...names) + 8) menu.classList.add('sp-mfull');
    const b = box.getBoundingClientRect();
    const area = lists[0].getBoundingClientRect();
    if (b.top <= area.top + 0.5) return;
    const under = lists.map((l) => ({ at: l.getBoundingClientRect(), head: l.querySelector(':scope > .sp-ml')?.getBoundingClientRect().bottom ?? area.top, rows: [...l.querySelectorAll(':scope > .sp-oi:not([hidden]), :scope > .sp-nofind:not([hidden])')].map((r) => r.getBoundingClientRect()) }))
      .filter((l) => l.at.left < b.right && l.at.right > b.left && l.rows.length);
    // y is a clean place for the edge in a list: the top of one of its
    // rows that shows under its heading, or under its last row.
    const clean = (l, y) => y >= l.rows.at(-1).bottom - 1 || l.rows.some((r) => Math.abs(r.top - y) < 1 && r.top >= l.head - 1);
    const tops = under.flatMap((l) => l.rows.map((r) => r.top)).filter((y) => y <= b.top + 0.5 && y > area.top).sort((x, y) => y - x);
    const to = tops.find((y) => under.every((l) => clean(l, y))) ?? area.top;
    const grow = b.top - to;
    if (grow >= 0.5) box.style.paddingBottom = `${parseFloat(getComputedStyle(box).paddingBottom) + grow}px`;
  }
  const offeredNoun = (o) => dock.querySelector(`.sp-optmenu[data-option="${o}"]`)?.getAttribute('aria-label') || '';
  // toColumn puts the keyboard on option's choice in the open menu.
  // reveal brings the keyboard's row into view in a list that scrolls (a
  // window too short for the menu whole): the menu itself, or the row's
  // own list of the model's picker (session.css), under the heading that
  // stays in place (scroll-padding).
  const wholeOf = new WeakMap(); // a picker row's name, whole, by the element that shows it
  // The mode's list, where it scrolls, shows its end: the shapes and the
  // words under them (modeSays), its heading out of view.
  const reveal = () => {
    const at = menuKb.el();
    const list = at?.closest('.sp-mc, .sp-modes') || menu;
    if (at && list.scrollHeight > list.clientHeight) slk.ownScroll(list.contains(modeSays) ? modeSays : at, (e) => e.scrollIntoView({ block: 'nearest' }));
    sayMore();
  };
  // sayMore marks the edges of each list that hide rows, above and below:
  // session.css draws an arrow at each.
  function sayMore() {
    for (const list of [menu, ...menu.querySelectorAll('.sp-mc')]) {
      const more = [list.scrollTop > 1 && 'above', list.scrollHeight - list.clientHeight - list.scrollTop > 1 && 'below'].filter(Boolean).join(' ');
      if ((list.dataset.more || '') !== more) list.dataset.more = more;
    }
  }
  // A scroll does not bubble: the lists' are heard on their way down. A
  // list that scrolled has other rows under the mode's box (fitModes).
  menu.addEventListener('scroll', (e) => {
    sayMore();
    if (e.target.classList?.contains('sp-mc')) fitModes();
  }, { capture: true, passive: true });
  const toColumn = (o) => {
    onRow(menu.querySelector(`.sp-oi[data-option="${o}"][aria-checked="true"]:not([hidden])`) || menu.querySelector(`.sp-oi[data-option="${o}"]:not([hidden])`));
    reveal();
  };

  // The model's picker has a search field at its top, as T3 Code's has:
  // / puts the cursor in it (a click too), and what he types leaves the
  // models whose name holds each word of it, case aside, with the
  // keyboard on the one he named (landOn); "No models found." when none
  // does. It is the
  // channel list's filter field (listfilter.js), as All keys' is
  // (allkeys.js): in it ↑ and ↓ move among the models left, Enter chooses
  // and every other key types; Esc clears the search and leaves the
  // field, and Esc again closes the picker. The efforts and the speed
  // are not searched. The picker opens with the cursor on it, not in the
  // field: its keys move as in every other menu until / is pressed.
  const searchBox = make('label', 'lfilter');
  searchBox.id = 'sp-search';
  searchBox.innerHTML = '<svg class="i" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg>'
    + '<input type="text" placeholder="Search models" aria-label="Search models" autocomplete="off" spellcheck="false"><kbd>/</kbd><kbd>Esc</kbd>';
  const searchField = searchBox.querySelector('input');
  const noneFound = make('p', 'sp-nofind');
  noneFound.textContent = 'No models found.';
  const searchable = () => searchBox.parentElement === menu && !menu.hidden;
  const typing = () => document.activeElement === searchField;
  const searching = () => searchable() && (typing() || !!searchField.value);
  const found = () => [...menu.querySelectorAll(`.sp-oi[data-option="${menuFor}"]:not([hidden])`)];
  // narrow leaves the picker's models the field's text finds: a name is
  // read whole, as its row's title says it where the row cuts it, with
  // the word beside it after it ("default" finds the model Default runs).
  const typedWords = () => searchField.value.toLowerCase().split(/\s+/).filter(Boolean);
  const nameOf = (row) => {
    const name = row.querySelector('.sp-oil');
    return [wholeOf.get(name) || name?.textContent || '', row.querySelector('.sp-otag')?.textContent || ''].join(' ').trim().toLowerCase();
  };
  function narrow() {
    if (!searchable()) return;
    const words = typedWords();
    for (const row of menu.querySelectorAll(`.sp-oi[data-option="${menuFor}"]`)) {
      const name = nameOf(row);
      row.hidden = !words.every((w) => name.includes(w));
      // menuKb marks the rows left only: a row narrowed away is not the
      // keyboard's when it comes back.
      if (row.hidden) row.classList.remove('at');
    }
    noneFound.hidden = found().length > 0;
  }
  // landOn puts the keyboard on the model he named: the first one left
  // whose name starts with what he typed ("s" is Sonnet 5.5, not Opus
  // 5.6 above it), else the first one left; with nothing
  // typed, the session's model, as the picker opens. The rows keep their
  // order.
  function landOn() {
    const typed = typedWords().join(' ');
    if (!typed) return toColumn(menuFor);
    const rows = found();
    onRow(rows.find((row) => nameOf(row).startsWith(typed)) || rows[0] || null);
    reveal();
  }
  // typedLeft is the models his own typing in the field left (every one,
  // so the one landOn put the keyboard on and any ↑ or ↓ takes it to),
  // each with the box it then had: Enter on one acts at once (choose),
  // as Jump's and All keys' Enter does on what a search found, since the
  // row is where his own letters put it. Only his input in the field
  // writes it, and it holds for a row only while the row is where it was
  // then.
  // menuChangedAt is when the picker last opened, moved, or had a row
  // drawn anew by slk (drawMenu), as the page's still rule counts it:
  // from when the change is on screen (slk.shownStamp), not from the
  // draw. None of those is his typing, and Enter inside the still time
  // of one is refused as before, whatever he typed since.
  let typedLeft = new WeakMap();
  let menuChangedAt = { at: -Infinity };
  // A press on the mode's row waits when the name under the row was
  // changed by something other than the device he presses with. namedAt
  // is when a press on a shape last put that shape's name under the row
  // (the menu's click, for a pointer at rest): a click on a shape inside
  // the still time from then chooses nothing. pointedAt is when the
  // pointer last changed the name, by that press or by coming onto a
  // shape (pointTo): Enter inside the still time from then chooses
  // nothing (enterShape). A click on a shape the pointer came onto is his
  // own aim at a shape he sees, and waits for neither.
  let namedAt = { at: -Infinity };
  let pointedAt = { at: -Infinity };
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left, r.top, r.width, r.height].map(Math.round).join(' ');
  };
  const leftByTyping = (item, t) => typedLeft.get(item) === boxOf(item) && t - menuChangedAt.at >= stillAfterMenu;
  searchField.addEventListener('input', () => {
    const his = slk.inAct();
    narrow();
    landOn();
    typedLeft = new WeakMap();
    if (his) for (const row of found()) typedLeft.set(row, boxOf(row));
    slk.keyline();
  });
  // search puts the cursor in the field, with the keyboard among the
  // models: on its row there, or on the session's model.
  const search = () => {
    toModes(false);
    if (menuKb.el()?.dataset.option !== menuFor) toColumn(menuFor);
    slk.cursor(searchField, null, { all: true });
  };
  // endSearch clears the search and takes the cursor out of the field,
  // to the picker; the keyboard stays on its row, or goes to the model
  // chosen when the search left none.
  function endSearch() {
    searchField.value = '';
    typedLeft = new WeakMap();
    narrow();
    if (!menuKb.el()) toColumn(menuFor);
    slk.cursor(menu);
  }
  // Esc from the mode's list goes back to the picker it was opened in;
  // from the list the mode's own chip or key opened, it closes the
  // picker, as it closed the mode's menu.
  const leavesModes = () => modeOpen && !modeDoor;
  function leaveModes() {
    toModes(false);
    toColumn(columns().filter((o) => o !== 'mode').at(-1));
  }
  const escMenu = () => (searching() ? endSearch() : leavesModes() ? leaveModes() : closeMenu());
  // The cursor comes into the field by a click, or by Tab, while the
  // mode's list shows: the list goes and the keyboard is on the session's
  // model, as after / (search), so ↑, ↓ and Enter in the field act among
  // the models and never on a mode.
  searchField.addEventListener('focus', () => {
    if (!modeOpen) return;
    toModes(false);
    toColumn(menuFor);
    slk.keyline();
  });
  // A click on the field's cap is its key, / or Esc (allkeys.js).
  searchBox.addEventListener('click', (e) => {
    const cap = e.target.closest('kbd');
    if (!cap) return;
    e.preventDefault(); // the label's own click puts the cursor in the field
    (cap.textContent === 'Esc' ? escMenu : search)();
    slk.keyline();
  });

  // openMenu opens the menu that holds option, with the keyboard on the
  // thread's choice of it, inside his act.
  function openMenu(option) {
    const own = menuOf(option);
    const of = pickerOf(option);
    if (!shows() || !optBtn(own) || connecting()) return;
    // A fixed option (Where or Chrome while a session runs, Chrome on a
    // Mac without it) opens nothing; its title says why, and its key says
    // the same, plainly: nothing is wrong.
    if (optBtn(own).dataset.fixed) {
      slk.toast(`${optBtn(own).title.replace(/ \(\w\)$/, '')}.`);
      return;
    }
    closeMenu();
    menuFor = of;
    modeOpen = modeDoor = of !== own;
    menu.hidden = false;
    searchField.value = '';
    typedLeft = new WeakMap();
    drawMenu();
    menuChangedAt = slk.shownStamp();
    toColumn(option);
    if (searchable()) slk.cursor(menu); // where the page would put it in the field (page.js, placeIn)
    slk.keyline();
  }
  // Each option's menu is a row of the list of actions (slk.runnable):
  // the key line names the options' keys together ("m p Model, mode")
  // with nothing to run, and a row opens the menu its key opens. An
  // option that is set (Where and Chrome while a session runs) has no
  // row: its key only says so. While slk is connecting to the session
  // no option opens, and none has a row.
  const optionRows = { model: 'Choose the model and effort…', mode: 'Choose the permission mode…', where: 'Choose where it runs…', chrome: 'Choose the Chrome setting…' };
  slk.more((place) => (place !== 'session' ? [] : Object.entries(optionKeys)
    .filter(([, o]) => !connecting() && optBtn(menuOf(o)) && !optBtn(menuOf(o)).dataset.fixed)
    .map(([k, o]) => ({ label: optionRows[o], keys: [k], run: () => here() && openMenu(o) }))));
  // The follow has no letter (Tab reaches it): while it shows it is a
  // row of the list of actions with no key, which presses it as a click
  // does (start: his own act, on a button and a row that held still).
  slk.more((place) => (place === 'session' && followShown() ? [{ label: 'Follow this thread', keys: [], run: () => here() && start(followBtn()) }] : []));
  // Beside a stopped session his message would continue, a new session
  // is a row of the list of actions with no key, and nothing in the
  // panel: it shows the panel as a new session's (newSession), and while
  // that shows, the row is the way back to the stopped one.
  slk.more((place) => {
    if (place !== 'session') return [];
    if (newPart()) return [{ label: 'Back to the stopped session', keys: [], run: () => here() && toSession() }];
    return offersNew() ? [{ label: 'Start a new session', keys: [], run: () => here() && newSession() }] : [];
  });
  function closeMenu() {
    if (menu.hidden) return;
    menuClosedAt = performance.now();
    menu.hidden = true;
    underMenu = false;
    fitPlaceholder();
    optBtn(menuFor)?.removeAttribute('aria-expanded');
    optBtn('mode')?.removeAttribute('aria-expanded');
    menuFor = '';
    modeOpen = modeDoor = false;
    slk.keyline();
  }
  // drawMenu draws the open menu from the items slk drew last; an item
  // drawn as before keeps its element, and so its still time.
  function drawMenu() {
    if (menu.hidden) return;
    // What the picker is before the draw: where it is and which rows it
    // has, by their elements (one drawn as before keeps its own).
    const shape = () => [boxOf(menu), ...menu.querySelectorAll('.sp-oi')];
    const was = shape();
    const btn = optBtn(menuFor);
    const srcs = [...dock.querySelectorAll(`.sp-optmenu[data-option="${menuFor}"], .sp-optmenu[data-in="${menuFor}"]`)];
    if (!btn || !srcs.length) return closeMenu();
    // A list has its noun over it, but for the chip that says its noun
    // itself (Where, Chrome: .sp-on): the menu opens right over the word.
    const list = (src) => {
      const items = [...src.children].map((c) => c.cloneNode(true));
      if (btn.querySelector('.sp-on')) return items;
      const lab = make('p', 'sp-ml');
      lab.dataset.key = `lab-${src.dataset.option}`;
      lab.textContent = src.getAttribute('aria-label') || '';
      return [lab, ...items];
    };
    // One option: its list. More (the model, its effort and its speed): a
    // list each, the first the menu's own; session.css puts the first two
    // side by side and the speed under both, as T3 Code's model picker.
    const cols = srcs.length > 1;
    menu.classList.toggle('sp-cols', cols);
    if (!cols) slk.keyed(menu, list(srcs[0]));
    else {
      // The picker's search field is the page's own, first in it: slk's
      // drawing of the lists leaves it, and the "No models found." line
      // at the models' foot, as they are, and the search is applied to the
      // rows drawn anew.
      // The mode's list is the picker's last piece, over its foot's right
      // end (session.css), and the foot's last piece is the button that
      // shows it, the page's own as the search field is.
      const group = (src, cls) => {
        const col = make('div', cls);
        col.setAttribute('role', 'group');
        col.setAttribute('aria-label', src.getAttribute('aria-label') || '');
        col.append(...list(src));
        return col;
      };
      // A shape says its mode's name in its title and its label, and its
      // line as its description.
      const shapes = (src) => {
        const col = group(src, 'sp-modes');
        for (const row of col.querySelectorAll('.sp-oi')) {
          row.title = row.querySelector('.sp-oil').textContent;
          row.setAttribute('aria-label', row.title);
          row.setAttribute('aria-description', row.querySelector('.sp-oin')?.textContent || '');
        }
        return col;
      };
      const modes = pickerOf('mode') === menuFor && dock.querySelector('.sp-optmenu[data-option="mode"]');
      slk.keyed(menu, [searchBox, ...srcs.map((src) => group(src, 'sp-mc')), ...(modes ? [shapes(modes)] : [])], undefined, (el) => el.classList.contains('sp-mc') || el.classList.contains('sp-modes'));
      menu.querySelector('.sp-mc').append(noneFound);
      // The foot is the speed's list, which slk draws for every model
      // (sessionoptions.go).
      const foot = [...menu.querySelectorAll('.sp-mc')].at(-1);
      if (!modes) modeBtn.remove();
      else if (foot.lastElementChild !== modeBtn) foot.append(modeBtn);
      narrow();
    }
    menu.setAttribute('aria-label', btn.title.replace(/ \(\w\)$/, ''));
    btn.setAttribute('aria-expanded', 'true');
    markPicks();
    // The foot's button says the mode as the list marks it, a choice on
    // its way included, by its shape and its name; where the list marks
    // none (a config that names Bypass permissions, which he has not
    // chosen), the mode its chip says. It is drawn anew only when that
    // changes.
    const shapeRows = [...menu.querySelectorAll('.sp-modes .sp-oi')];
    const chipSays = optBtn('mode')?.querySelector('b')?.textContent || '';
    const mode = shapeRows.find((row) => row.getAttribute('aria-checked') === 'true') || shapeRows.find((row) => row.title === chipSays);
    const says = mode ? mode.dataset.value : `:${chipSays}`;
    if (shapeRows.length && modeBtn.dataset.says !== says) {
      modeBtn.dataset.says = says;
      modeBtn.dataset.value = mode?.dataset.value || '';
      const name = mode ? mode.title : chipSays;
      modeBtn.replaceChildren(...(mode ? [mode.querySelector('.sp-ois').cloneNode(true)] : []), Object.assign(make('span', 'sp-mname'), { textContent: name }));
      modeBtn.insertAdjacentHTML('beforeend', modeOpens);
      modeBtn.title = name;
      modeBtn.setAttribute('aria-label', `${offeredNoun('mode')}: ${name}`);
    }
    // Before a session a list that marks no mode says so beside its noun:
    // a config that names Bypass permissions, which he has not chosen,
    // starts nothing until he chooses one here.
    const noun = menu.querySelector('.sp-modes > .sp-ml');
    const nounSays = offeredNoun('mode') + (!running() && !shapeRows.some((row) => row.getAttribute('aria-checked') === 'true') ? ' · none chosen yet' : '');
    if (noun && noun.textContent !== nounSays) noun.textContent = nounSays;
    showModes();
    menuKb.mark();
    sayMode();
    // A search keeps the keyboard on a model while one is left: when slk
    // took its row away, it goes where what he typed puts it (landOn),
    // not to none as in a list (slk.rows), where Enter would do nothing
    // under a key line that says Choose. slk put that row there, so its
    // still time holds for Enter.
    if (searching() && !menuKb.el()) landOn();
    // A popover over its chip, 6 px above it (slk.placeLayer): its left
    // edge at the chip's where it then ends inside the box, else its
    // right edge at the box's, so every menu too wide for that ends at
    // one edge. It is at most as wide as the box, so it never hangs off
    // the panel (session.css draws the model's picker in less width),
    // and takes at most the room between the thread's header and its
    // chip, scrolling inside itself when it is taller (a short window):
    // it is whole or it scrolls, never off the window. The box has no
    // hint while a menu lies over it.
    const a = btn.getBoundingClientRect();
    const head = document.getElementById('head').getBoundingClientRect();
    const box = fieldRow.getBoundingClientRect();
    menu.style.maxWidth = `${box.width}px`;
    // The foot folds at that width before the picker is placed: a fold
    // can give the speed's line a second line, and the picker is placed
    // by the height it then has.
    fitMode();
    menu.style.maxHeight = `${Math.max(0, a.top - menuGap - Math.max(8, head.bottom < a.top ? head.bottom + 4 : 0))}px`;
    const edge = box.right;
    const fromChip = a.left + menu.offsetWidth <= edge;
    const beside = fromChip ? btn : { getBoundingClientRect: () => ({ top: a.top, bottom: a.bottom, left: a.left, right: edge }) };
    slk.placeLayer(menuLayer, { beside, side: 'over', align: fromChip ? 'left' : 'right', gap: menuGap });
    // A name too long for its row of the picker is cut as the chip's is
    // (cutAtWord), and the row's title says it whole.
    for (const l of menu.querySelectorAll('.sp-mc .sp-oi > .sp-oil')) {
      if (l.childElementCount) continue;
      if (!wholeOf.has(l)) wholeOf.set(l, l.textContent);
      // The word beside the name gives way before the name is cut.
      const tag = l.parentElement.querySelector('.sp-otag');
      if (tag) {
        l.textContent = wholeOf.get(l);
        tag.hidden = false;
        tag.hidden = l.scrollWidth > l.clientWidth;
      }
      cutAtWord(l, wholeOf.get(l));
      if (l.textContent === wholeOf.get(l)) l.parentElement.removeAttribute('title');
      else l.parentElement.title = wholeOf.get(l);
    }
    sayMore();
    fitModes();
    const m = menu.getBoundingClientRect();
    const f = field.getBoundingClientRect();
    underMenu = f.left < m.right && m.left < f.right && f.top < m.bottom && m.top < f.bottom;
    fitPlaceholder();
    const now = shape();
    if (now.length !== was.length || now.some((x, i) => x !== was[i])) menuChangedAt = slk.shownStamp();
  }
  addEventListener('resize', () => drawMenu());

  // choose sends the item's option and name: only inside his own act,
  // only a name the page offers, and only once the item has been still
  // for the still time, so a key or a click as the menu opens or changes
  // chooses nothing (a mode that asks less included). Enter in the
  // search field (typed) acts at once on a model his own typing left
  // (leftByTyping): that one change he made himself.
  // A choice in the menu's first column of several (a model) keeps the
  // menu open and takes the keyboard to the next (its effort), as T3
  // Code's picker does; every other choice closes it. The choice the
  // thread already has sends nothing; any other shows on its chip at
  // once (showPick).
  function choose(item, t = stillAt(), typed = false) {
    const option = item?.dataset.option;
    if (!item || item.hidden || !slk.inAct() || pickerOf(option) !== menuFor || !offered[option]?.includes(item.dataset.value)) return;
    if (!slk.keyStill(item, t) && !(typed && leftByTyping(item, t))) {
      slk.toast(`The menu just opened or changed. Look, then ${again('Enter')}.`, 'refused');
      return;
    }
    const next = option === menuFor && columns()[1];
    if (searching()) endSearch();
    // A choice of a model takes the keyboard to the effort's list, which
    // the mode's box lies over: the box goes, and the key line names the
    // lists' keys again.
    if (next) {
      toModes(false);
      toColumn(next);
      slk.keyline();
    } else closeMenu();
    if (item.getAttribute('aria-checked') === 'true') return;
    // A refusal that comes with another thread's panel showing is not of
    // what the panel shows now: it puts back no chip there and says
    // nothing of that thread's option.
    const box = boxKey();
    const chip = showPick(item);
    markPicks();
    const value = item.dataset.value;
    // The choice names the panel it was made in (data-for: the session's
    // own row by its start, or the new session's), which slk checks: the
    // two panels hold two choices.
    send('set-session-option', { option, value, for: partSays('for') }, () => {
      if (boxKey() !== box) return;
      unpick(chip);
      draw();
    }, (state) => {
      // slk took a choice its drawing shows already (one taken back
      // before slk answered the first): no new drawing of the chip comes
      // to end what is on its way, so slk's word that it is done does.
      const picks = onItsWay.get(chip)?.picks;
      if (state !== 'done' || boxKey() !== box || picks?.[option] !== value || !slkMarks(option, value)) return;
      delete picks[option];
      if (Object.keys(picks).length) return markPicks();
      unpick(chip);
      draw();
    }, () => (boxKey() === box ? stillSays(option) : ''), null);
  }
  // stillSays is what option still is, by slk's own drawing of its menu
  // ("Mode is still Auto."): a refusal's toast ends with it, since the
  // chip showed the choice from the press on and a message sent meanwhile
  // went by what slk has.
  const stillSays = (option) => {
    const src = dock.querySelector(`.sp-optmenu[data-option="${option}"]`);
    const at = src?.querySelector('.sp-oi[aria-checked="true"] .sp-oil')?.textContent.trim();
    return at ? `${src.getAttribute('aria-label')} is still ${at}.` : '';
  };
  // A choice shows at once on its chip, in the item's own words and
  // shape, dim (aria-busy) as what is on its way: slk's answer comes
  // later, and a press that showed nothing would look lost. It is what
  // the chip shows and nothing else: slk's next drawing of the chip or of
  // its menus (pickedFrom), a refusal, or another thread takes it away
  // (unpick: the piece of its slot the chip is in goes, what slk.keyed
  // keeps or draws anew, and the draw puts slk's own in its place). Each
  // chip has its own (onItsWay, by the chip's option): a refusal of a
  // choice on one chip leaves another chip's choice on its way.
  const onItsWay = new Map();
  const pieceOf = (el) => el.querySelector('.sp-opt')?.dataset.option || '';
  const pickedFrom = (chip) => (newPart() || root)?.querySelector(`:scope > [data-slot] .sp-opt[data-option="${chip}"]`)?.parentElement.innerHTML || '';
  function unpick(name) {
    if (!onItsWay.delete(name)) return;
    const chip = dock.querySelector(`.sp-opt[data-option="${name}"][aria-busy]`);
    [...(chip?.closest('.sp-opts, .sp-foot')?.children || [])].find((c) => c.contains(chip))?.remove();
  }
  // showPick shows item's choice on its chip, and answers the chip's
  // option ('' when nothing is shown).
  function showPick(item) {
    const option = item.dataset.option;
    const chip = optBtn(menuOf(option));
    const says = item.querySelector('.sp-oil');
    if (!chip || !says) return '';
    const shape = says.querySelector('.sp-ois')?.innerHTML || '';
    if (option === chip.dataset.option) {
      chip.querySelector('b').textContent = says.textContent;
      const lead = chip.querySelector('.sp-ico, .sp-mark');
      if (lead && shape) {
        lead.innerHTML = shape;
        lead.className = item.dataset.value === 'bypassPermissions' ? 'sp-mark' : 'sp-ico';
      }
    } else {
      // An option in another's chip (the effort, the speed): its word
      // after the name, where slk draws it; standard speed has none.
      let also = chip.querySelector(`.sp-also[data-option="${option}"]`);
      if (option === 'fast' && item.dataset.value !== 'on') also?.remove();
      else {
        if (!also) {
          also = make('span', 'sp-also');
          also.dataset.option = option;
          chip.insertBefore(also, option === 'effort' ? chip.querySelector('.sp-also, .sp-opens') : chip.querySelector('.sp-opens'));
        }
        also.innerHTML = shape;
        also.append(says.textContent);
      }
    }
    const before = onItsWay.get(chip.dataset.option);
    onItsWay.set(chip.dataset.option, { box: boxKey(), drawn: pickedFrom(chip.dataset.option), picks: { ...(before?.box === boxKey() ? before.picks : null), [option]: item.dataset.value } });
    // The chip carries the page's sign from the press on, until slk's
    // drawing takes the chip's place (unpick): the pressed fill, and the
    // turning arc in its chevron's place, so its shape stays (Bypass
    // permissions' triangle). A chip folded to no chevron (fitControls)
    // has the fill alone.
    slk.sign.off(chip);
    chip.setAttribute('aria-busy', 'true');
    fitControls();
    const opens = chip.querySelector('.sp-opens');
    slk.sign.on(chip, performance.now(), opens?.getClientRects().length ? opens : false);
    return chip.dataset.option;
  }
  // slkMarks says slk's own drawing of option's menu marks value.
  const slkMarks = (option, value) => dock.querySelector(`.sp-optmenu[data-option="${option}"] > .sp-oi[data-value="${CSS.escape(value)}"]`)?.getAttribute('aria-checked') === 'true';
  // markPicks shows a choice on its way in the open menu as its chip
  // shows it: the check is on the row chosen, dim (aria-busy), and off
  // the row slk still marks, from the press on; a row with no choice on
  // its way is checked as slk drew it, so a refusal puts the check back.
  // It marks the rows where they are: no row is drawn anew for it, so
  // none starts its still time over.
  function markPicks() {
    for (const row of menu.querySelectorAll('.sp-oi')) {
      const { option, value } = row.dataset;
      const picked = onItsWay.get(menuOf(option))?.picks[option];
      const on = picked === undefined ? slkMarks(option, value) : picked === value;
      row.setAttribute('aria-checked', String(on));
      row.toggleAttribute('aria-busy', on && picked !== undefined);
    }
  }
  // moveRow moves the keyboard d rows in its column, round its ends;
  // moveColumn to the column d on, on that option's choice.
  function moveRow(d) {
    const at = menuKb.el();
    const of = typing() ? menuFor : at?.dataset.option; // from the search field, among the models it leaves
    const all = [...menu.querySelectorAll('.sp-oi:not([hidden])')].filter((i) => !of || i.dataset.option === of);
    if (all.length) onRow(all[at ? (all.indexOf(at) + d + all.length) % all.length : d > 0 ? 0 : all.length - 1]);
    reveal();
  }
  // moveShape moves the keyboard d shapes on in the mode's row, and
  // stays at its ends.
  function moveShape(d) {
    const all = [...menu.querySelectorAll('.sp-modes .sp-oi:not([hidden])')];
    const to = all[all.indexOf(menuKb.el()) + d];
    if (to) onRow(to);
  }
  function moveColumn(d) {
    const all = columns();
    const to = all[all.indexOf(menuKb.el()?.dataset.option) + d];
    if (!to) return;
    toModes(to === 'mode');
    toColumn(to);
  }
  // A click on an arrow (session.css: its band takes the click, which
  // comes here as a click on the list itself) shows the next row the
  // arrow hides and chooses nothing: no row under an arrow is chosen by a
  // pointer. The rows it moves are judged by the still time as any moved
  // control is.
  function showHidden(list, y) {
    const box = list.getBoundingClientRect();
    const tall = parseFloat(getComputedStyle(list).getPropertyValue('--sp-more'));
    const under = list.querySelector(':scope > .sp-ml')?.getBoundingClientRect().bottom ?? box.top;
    const rows = [...list.querySelectorAll(':scope > .sp-oi')];
    const more = (list.dataset.more || '').split(' ');
    let to = null;
    if (more.includes('below') && y >= box.bottom - list.clientTop - tall) to = rows.find((r) => r.getBoundingClientRect().bottom > box.bottom - list.clientTop - tall);
    else if (more.includes('above') && y >= under && y <= under + tall) to = rows.findLast((r) => r.getBoundingClientRect().top < under + tall);
    if (to) slk.ownScroll(to, (e) => e.scrollIntoView({ block: 'nearest' }));
    sayMore();
  }
  menu.addEventListener('click', (e) => {
    if (e.target === menu || e.target.classList.contains('sp-mc')) showHidden(e.target, e.clientY);
    else if (e.target.closest('.sp-mode')) {
      // The foot's button shows the mode's list and hides it; the keyboard
      // goes with it.
      const on = !modeOpen;
      modeDoor = false;
      // The keyboard goes to the list: the cursor does not stay in the
      // search field, whose ↑, ↓ and Enter are the models'.
      if (on && typing()) slk.cursor(menu);
      if (on) toModes(true);
      else leaveModes();
      if (on) toColumn('mode');
      slk.keyline();
    } else {
      // A shape says its mode's name only under the row: a press on one
      // the words do not name (the list came to show under a pointer at
      // rest, which then did not move) names it and chooses nothing.
      const item = e.target.closest('.sp-oi');
      const shape = item?.dataset.option === 'mode' && modeOpen;
      if (shape && item !== menuKb.el()) {
        onRow(item);
        namedAt = pointedAt = slk.shownStamp();
        slk.toast(`${item.title} is now named under the row. Read it, then click again.`, 'refused');
        slk.keyline();
        return;
      }
      // The name that press put under the row has its still time too.
      if (shape && e.timeStamp - Math.min(namedAt.at, e.timeStamp) < pressStillMs) {
        slk.toast('The name under the row just changed. Read it, then click again.', 'refused');
        return;
      }
      choose(item, e.timeStamp);
    }
  });
  // A press in the menu moves no cursor, but one in the search field,
  // which takes it; a press on the field's cap leaves it where it is.
  menu.addEventListener('mousedown', (e) => {
    if (!e.target.closest('.lfilter') || e.target.closest('kbd')) e.preventDefault();
  });
  // pointTo puts the keyboard on the row the pointer is on. Where that
  // changes the name under the mode's row, Enter's wait starts.
  const pointTo = (item) => {
    const was = modeSays.dataset.of;
    onRow(item);
    if (modeSays.dataset.of !== was) pointedAt = slk.shownStamp();
  };
  // enterShape is Enter on the keyboard's shape of the mode's row.
  function enterShape(t = stillAt()) {
    if (t - Math.min(pointedAt.at, t) < pressStillMs) {
      slk.toast(`The name under the row just changed. Read it, then ${again('Enter')}.`, 'refused');
      return;
    }
    choose(menuKb.el(), t);
  }
  menu.addEventListener('mouseover', (e) => {
    const item = e.target.closest('.sp-oi');
    if (item && slk.pointerMoved()) pointTo(item);
  });
  // The pointer in a shape the keyboard is not on (the list came to show
  // under a pointer at rest, or an arrow key took the keyboard away): its
  // next move inside the shape puts the keyboard on it, so the words
  // under the row name the mode a press there would choose.
  menu.addEventListener('mousemove', (e) => {
    const item = e.target.closest('.sp-modes .sp-oi');
    if (item && item !== menuKb.el() && slk.pointerMoved()) pointTo(item);
  });
  const menuLayer = slk.layer({ name: 'session-option', label: "the session's option menu", rank: slk.rank.menu, open: () => !menu.hidden, el: () => menu, row: () => menuKb.el(), repeats: ['j', 'k'], close: closeMenu });
  menuLayer.mode = slk.mode({
    active: () => !menu.hidden,
    // In the search field the line names what each key does there: ← and
    // → move its caret, Enter chooses only while a model is found, and
    // Esc clears the search or, from an empty field, goes back to the
    // picker (All keys' words, allkeys.js).
    hints: () => (inModes() ? [
      { keys: ['←', '→'], label: 'Move' },
      { keys: ['↵'], label: 'Choose', run: () => enterShape() },
      { keys: ['Esc'], label: leavesModes() ? 'Back' : 'Close', run: escMenu },
    ] : [
      ...(typing() && !found().length ? [] : [{ keys: ['↑', '↓'], label: 'Move' }]),
      ...(columns().length > 1 && !typing() ? [{ keys: ['←', '→'], label: columns().map((o, i) => (i ? offeredNoun(o).toLowerCase() : offeredNoun(o))).join(', ').replace(/, ([^,]*)$/, ' or $1') }] : []),
      ...(typing() && !found().length ? [] : [{ keys: ['↵'], label: 'Choose', run: () => choose(menuKb.el()) }]),
      ...(searchable() && !typing() ? [{ keys: ['/'], label: 'Search', run: search }] : []),
      { keys: ['Esc'], label: !searching() ? (leavesModes() ? 'Back' : 'Close') : searchField.value ? 'Clear' : 'Back', run: escMenu },
    ]),
  });
  // Its keys, ahead of every other while it is open: ↑ ↓ (or j k) move
  // in a list, ← → (or h l) between the lists of a menu that has
  // several, Enter chooses, Esc closes; any other key closes it and does
  // nothing else (y and n answer no ask from here). In the model's
  // picker any other key does nothing and the picker stays: a letter
  // there may be one he meant for its search field, and closing on it
  // would give the rest of the word to the panel (s shows or starts a
  // session). Cmd and Alt keys are the browser's and the page's.
  addEventListener('keydown', (e) => {
    if (slk.top() !== menuLayer || e.isComposing || e.metaKey || e.altKey) return;
    if (e.key === 'Tab') return;
    // In the search field ↑, ↓, Enter and Esc are the picker's, and every
    // other key types.
    const inField = typing();
    if (inField && !['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(e.key)) return;
    const cols = columns().length > 1;
    // In the mode's row the arrows move among its shapes (↑ and ↓ as ←
    // and →, as on the speed's switch), Enter chooses and Esc leaves;
    // every other key does nothing.
    const own = inModes() ? {
      ArrowRight: () => moveShape(1),
      l: () => moveShape(1),
      ArrowDown: () => moveShape(1),
      j: () => moveShape(1),
      ArrowLeft: () => moveShape(-1),
      h: () => moveShape(-1),
      ArrowUp: () => moveShape(-1),
      k: () => moveShape(-1),
      Enter: () => enterShape(e.timeStamp),
      Escape: escMenu,
    } : {
      ArrowDown: () => moveRow(1),
      j: () => moveRow(1),
      ArrowUp: () => moveRow(-1),
      k: () => moveRow(-1),
      ArrowRight: cols && (() => moveColumn(1)),
      l: cols && (() => moveColumn(1)),
      ArrowLeft: cols && (() => moveColumn(-1)),
      h: cols && (() => moveColumn(-1)),
      '/': searchable() && search,
      Enter: () => choose(menuKb.el(), e.timeStamp, inField),
      Escape: escMenu,
    };
    const fn = (!e.ctrlKey && own[e.key]) || (inField || searchable() ? () => {} : closeMenu);
    e.preventDefault();
    e.stopImmediatePropagation();
    fn();
    slk.keyline();
  }, true);

  // For the columns (columns.js), the open thread's chip and the pinned
  // sidebar: whether the panel shows, whether the keyboard is in it,
  // moving the keyboard in or out, showing or hiding it, and showing it
  // for a thread about to open (unhide, "C/ts"). working says the open
  // thread's session works on a turn, as x can interrupt (themes.js).
  // quiet says the panel's keys are still ignored after a menu's choice
  // or close (for tools/pagetest, which waits it out as a reader does).
  // sendKey draws the box's button with the key that sends (enterkey.js).
  //
  // The transcript has the thread's button to its end (toend.js, which
  // asks here what it needs): it says how many lines came in or changed
  // below since he left the end. A line is one as he reads the
  // transcript: a text, a call, a row of calls, an answer, an end of
  // background work, in the open or in a turn's open work; what a shut
  // turn holds is under its line, and no line to read, and the failed
  // call it keeps in sight is a copy of one. The lines that say what
  // runs now and in the background are not the transcript's, and a
  // message of his own is no news to him.
  //
  // slk draws a line again as it changes (a row of calls takes the next
  // call, a text grows), so a line is seen as the words it had: seen
  // holds each line he has seen, at the end or by scrolling down to its
  // last line, with what it said then, for the session seenIn. A fold
  // says what its line says: what it holds comes with the line. unseen
  // holds the lines counted at the last draw: a line of an ended turn
  // that is in neither is work he has just opened, which came in long
  // ago and is no news.
  let seenIn = '', seen = new Map(), unseen = new Set();
  const said = (el) => (el.matches('details') ? el.firstElementChild : el).textContent;
  const end = {
    s: talk, one: 'line', many: 'lines',
    put: (at) => dock.prepend(at),
    count(shown) {
      const now = shows() ? key() : '';
      const all = now !== seenIn || (shown && atEnd); // another session opens at its end
      const foot = talk.getBoundingClientRect().bottom;
      const lines = [...talk.children].flatMap((e) => (e.matches('details.sp-turnfold') ? (e.open ? [...e.lastElementChild.children] : []) : e.matches('.sp-working, .sp-wants, .sp-work, .sp-workfold') ? [] : [e]));
      const next = new Map(), news = new Set();
      for (const l of lines) {
        const says = said(l);
        const opened = !seen.has(l) && !unseen.has(l) && !!l.parentElement.closest('details.sp-turnfold:not([data-live])');
        if (all || opened || seen.get(l) === says || (shown && l.getBoundingClientRect().bottom <= foot)) next.set(l, says);
        else if (!l.matches('.sp-you')) news.add(l);
      }
      seenIn = now;
      seen = next;
      unseen = news;
      return news.size;
    },
    go: () => goEnd(),
    takesG: () => inPanel && reachable() && !inField() && !slk.top(),
  };
  slk.session = { end, shows, reachable, active: () => slk.keyboardIn('session', inPanel) && reachable(), enter, leave, toggle, unhide: (k) => hidden.delete(k),
    starting: (k) => k === key() && starting(), // threadstate.js: the header's control says Starting
    continuing: (k) => k === key() && continueLive(), // and Continuing, whichever panel shows
    working: () => drawn() && root.dataset.state === 'session-working', quiet: () => performance.now() - menuClosedAt < stillAfterMenu,
    // How many ms Enter in the box, or c, is still refused for by the
    // box's own still rule (primarySlkAt): the checks' reader waits them
    // out, as he looks at what changed before he presses.
    boxWaits: () => (Number.isFinite(primarySlkAt.at) ? Math.max(0, pressStillMs - (performance.now() - primarySlkAt.at)) : pressStillMs), sendKey };
})();

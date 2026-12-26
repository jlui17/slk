// ---------- The gate ----------

// admit says whether the act e starts (of kind) may act: any act once
// the page has painted, but one that comes while his keys wait for his
// own request. Where slk moved since he chose, the choice follows his
// keys first (W4), and the act acts where they are.
function admit(e, kind) {
  const c = choice.chosen();
  // Before the first paint the page shows nothing he could have chosen.
  if (!c) return false;
  if (c.waiting) {
    if ((e.type === 'keydown' && e.key === 'Escape') || (kind === 'press' && e.target.closest?.('#keyline .stop-wait'))) giveUpWait(e);
    else if (kind !== 'hover' && !opening) {
      opening = true;
      slk.keyline();
    }
    return false;
  }
  if (!choice.admits() && !(e.type === 'input' && choice.admitsText())) choice.follows();
  return true;
}

// giveUpWait stops waiting for slk's answer, on the reader's Esc: an act
// of his, so the request is no longer his last act's, and the keys stay
// where his act left them (W5). What he pressed stops showing the wait
// and takes a press again (pending.js).
function giveUpWait(e) {
  markActed(e);
  givenUp.add(choice.chosen().waiting);
  slk.sign.end(choice.chosen().waiting);
  for (const fn of stoppedWaiting) fn(choice.chosen().waiting);
  if (givenUp.size > 64) givenUp.delete(givenUp.values().next().value);
  choice.stayPut();
  opening = false;
  slk.keyline();
}

// refusedHere takes slk's answer to the request the keys wait for that
// was no 202 (reason: its text, or that slk did not answer): the keys
// stay where his act left them (W5), and its sender says the reason, as
// every sender does for an answer that is no 202. (A refusal in the
// outcomes part goes the same way in watchTyping.)
function refusedHere() {
  choice.stayPut();
}

// openingLine draws the key line while the page waits for slk to answer
// the reader's request, from waitNamedAfter ms after his press or from
// his next act, the sooner: a quiet word for what it waits for
// (waitWords, "Opening…" by default; page.css shows it only if the wait
// goes on), and Esc.
// waitWords is the word for a request that opens nothing. The page's own
// for now: slk could name it beside moves.
const waitWords = {
  'form-submit': 'Sending…', send: 'Sending…', reply: 'Sending…', press: 'Sending…', 'apphome-press': 'Sending…',
  'close-thread': 'Closing…', 'form-close': 'Closing…',
  'switch-workspace': 'Switching…',
  'walk-unread': 'Moving…', 'walk-mentions': 'Moving…', 'walk-history': 'Moving…', 'back-jump': 'Moving…', 'jump-to-mark': 'Moving…', 'toggle-activity': 'Moving…',
  command: 'Running…', 'command-line': 'Running…', 'shortcut-run': 'Running…',
};
function openingLine() {
  const text = document.createElement('span');
  text.className = 'opening';
  text.setAttribute('role', 'status');
  text.textContent = waitWords[choice.chosen().waitingType] || 'Opening…';
  // The word shows waitNamedAfter ms after the press it waits for, not
  // after the act that drew this line.
  text.style.animationDelay = `${Math.max(0, waitNamedAfter - (performance.now() - choice.chosen().at))}ms`;
  // A press on it stops the wait as Esc does (admit): what a key
  // dismisses a click dismisses.
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.className = 'stop-wait';
  stop.tabIndex = -1;
  stop.append(slk.keyCap('Esc'), ' Stop waiting');
  hints.replaceChildren(text, stop);
}

// restOf opens the rest of his press mid, which slk's data came into
// while its button was down, as an act of its own: the same press, with
// all its pointerdown noted (what it is on and aims at, the layer its click
// closes, its pointer), taking its events to its release and ending as it
// would have. What his pointerdown did is his, and what the data changed
// is no act of his: the press acts on what it pressed while that still
// stands where it stood (aimed), whatever else slk changed.
function restOf(mid) {
  const c = choice.chosen();
  act = lastAct = {
    ...mid, closed: false, judged: false, sent: [], backstop: 0, moving: '', movingType: '', movingSince: null,
    admitted: !!c && !c.waiting,
    waited: !!c?.waiting,
    restOf: mid, from: keyboardAt(),
  };
}

// watchTyping applies what slk sent (apply, with commit, the commit it
// is; t0, when the page asked for it): the reader's act ends first, so
// nothing slk changes is taken for his. Then one writer at most takes it
// (choice): W3 for a terminal commit, W5 for his request refused or
// failed, W2 for a commit of his moving request, W6 for one of his
// request that moved nothing, W5 when his request settled where W2 could
// not take it, W9 for the app's answer to his own press. Any other commit
// by no one writes nothing, nor does a snapshot.
let settling = '';
// sentRequests is, for each request the page sent (the last 256), whether
// it was sent as a mover.
const sentRequests = new Map();
// refusing is the outcome of the request the keys wait for, refused or
// failed in this apply.
let refusing = null;
// answeredByQuestion says a question opened in this apply on the answer
// to the request chosen waits for (slk.askedOn): a refusal so answered
// is settled by it.
let answeredByQuestion = false;
// lastSeen is the last commit applied, as choice.look noted it; while a
// commit's parts are applied it is that commit already, so what a part
// asks slk for as it is applied (an emptied list's part asking again)
// names the counter of the commit that emptied it.
let lastSeen = null;
// keysMovedBySlk counts slk's commits whose apply moved his keys: after
// the apply, before a writer takes the commit (no writer moves his
// keys), his keys' place with its letters, or the ground his next key
// acts from (groundOf: the selection under a control), is not what it
// was before it (choice.look's was). These are what choice.admits asks
// of the place he chose, by the same functions; admits itself asks the
// ground of the place he approved (groundOk), which a before and an
// after have none of. slk's place counter is not asked. Counted in
// watchTyping alone; choice's mayTake reads it, and chosen notes it when
// written.
let keysMovedBySlk = 0;
// givenUp is the requests he stopped waiting for (the last 64).
const givenUp = new Set();
// stoppedWaiting is who hears, with the request's id, that he stopped
// waiting for it (giveUpWait): a sender that keeps keys off for the wait
// in its own way (columns.js, a thread that is closing) gives them back.
const stoppedWaiting = [];
slk.stoppedWaiting = (fn) => stoppedWaiting.push(fn);

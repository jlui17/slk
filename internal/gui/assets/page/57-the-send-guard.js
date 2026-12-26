// ---------- The one send guard ----------
//
// retargeted is the boxes (sendFields: box.js's reply box and message
// box, session.js's box in the Claude Code panel) that slk gave another
// thread, conversation or session to write to with no press of his: a
// commit that changed what the box writes to, made by no request of this
// page that moves his keys and that he still waits for or saw answered (a
// switch, an open: sentRequests' moves; one he stopped waiting for,
// givenUp, is no longer his) and by no key in slk's terminal that he
// pressed after his last act here (hisMove, noteRetargeted, from
// watchTyping). The page is signed in as him and a send is a real Slack
// message, and a prompt goes to a session that acts on it, so the first
// send from such a box is not sent, once, whenever it comes and whatever
// he typed there since (he may have typed straight through the change):
// slk.post refuses it, and the box says where it would go, with its text
// kept. Nothing shows before he sends. The mark goes when he puts the
// cursor in the box himself after the change (he looked at it: tookBox),
// when a commit of his own request changes what the box writes to, when
// the box closes, and with its one refusal.
const retargeted = new WeakSet();
// A draft-preview draws his words as slk would and sends nothing: it is
// never kept back. An answer to a session's question from the box is his
// words to that session, as a prompt is.
const sendTypes = new Set(['send', 'reply', 'send-to-session', 'answer-session']);
// keyLaterThanAct says whether commit is of a key in slk's terminal proven
// later than his last act in the page: t0 - age is when slk had handled
// it at the latest (age is truncated to whole ms: 1), less a second for a
// busy slk to read it. He had left the page for the terminal by then.
const keyLaterThanAct = (commit, t0) => commit.by === 'terminal' && typeof commit.age === 'number' && t0 - commit.age - 1 - 1000 > actedAt;
// boxTargets is what each box writes to now.
const boxTargets = () => new Map([...sendFields].map((f) => [f, writesTo.get(f)?.() || '']));
// hisMove says whether commit is a move of his own: a commit of a request
// of this page's that moves his keys (slk may carry out in the answer to
// another request of his, a reply say, a change someone else set up: that
// move is not his) and that he did not stop waiting for (givenUp: he went
// on, and it lands under what he does now), or of a key in slk's terminal
// he pressed after his last act here.
const hisMove = (commit, t0) => !commit.snapshot && ((!!sentRequests.get(commit.by || '')?.moves && !givenUp.has(commit.by)) || keyLaterThanAct(commit, t0));
// noteRetargeted marks the boxes a commit gave another target than they
// had (was, boxTargets before it), and clears the mark of one his own
// commit (his: hisMove) changed or that closed. A box that wrote to
// nothing before (the page has just loaded, its thread was closed) is
// opened, not pointed elsewhere: nothing in it was typed for another
// place.
function noteRetargeted(was, his) {
  for (const [f, before] of was) {
    const now = writesTo.get(f)?.() || '';
    if (now === before) continue;
    if (his || !now) retargeted.delete(f);
    else if (before) retargeted.add(f);
  }
}
// tookBox says whether his open act put the cursor in the box f itself:
// his press on the box, or his key (a keydown: aim.down) pressed with the
// cursor in no field and no layer open (i from a message). A cursor the
// page gives back to the box is neither, and he has not looked at it: a
// layer of his closing over it, text that came with no key and went into
// the box.
const tookBox = (f) => slk.inAct() && (act.kind === 'press'
  ? !!act.aim?.on && (f.closest('.box') || f).contains(act.aim.on)
  : act.kind === 'key' && !!act.aim?.down && !!act.from && act.from.focus.field === undefined && !act.from.focus.part.startsWith('layer '));
document.addEventListener('focusin', (e) => {
  if (tookBox(e.target)) retargeted.delete(e.target);
}, true);
// boxNow is where the box field writes now, as the refusal names it: the
// thread or the conversation by the name the page gives it (nameOfPart).
function boxNow(field) {
  const place = keyboardAt(field);
  const part = place.focus.part;
  const n = namesOf(place, field)[part];
  const line = n && nameOfPart(place.parts[part], n, { pre: '' }, '', teamOf(place.parts.channel || '')).line;
  return plain(line?.bold) || (part === 'thread' ? 'another thread' : 'another conversation');
}

slk.watchTyping = (apply, commit, t0 = performance.now()) => {
  // His press whose button is still down (its end event has not come).
  const mid = act?.kind === 'press' && act.admitted && !act.closed && !act.judged && !act.released ? act : null;
  // A press the gate stopped, its click still to come: its release and
  // click land nothing once its act is closed here, as when it was open.
  if (act?.kind === 'press' && !act.admitted && !act.closed && !act.clicked) {
    cutPress = true;
    cutWaited = act.waited ? act : null;
  }
  closeAct(act, { judged: true });
  settling = '';
  refusing = null;
  answeredByQuestion = false;
  answeredPress = null;
  const seen = choice.look(commit, t0);
  const { was } = seen;
  const c = choice.chosen();
  const by = commit.snapshot ? '' : commit.by || '';
  const boxesWas = boxTargets();
  lastSeen = seen;
  slkApplies(() => {
    apply();
    letGo();
  }, () => !!by && (by === 'terminal' || by === c?.waiting || !!c?.sent.includes(by)));
  const his = hisMove(commit, t0);
  noteRetargeted(boxesWas, his);
  // A layer the apply closed gives the cursor back now, inside the apply,
  // not in the observer's later microtask: it is part of slk's answer.
  giveFocusBack();
  // His own move took the cursor out of the field he typed in: he left
  // it (wasTyping). Any other commit that did took it from him.
  if (his && wasTyping && !cursorInField()) leftField();
  else noteFieldLost();
  answeredByQuestion = false;
  choice.applied(seen);
  // The app's answer to a press of his last act took the button his keys
  // were on: they go to the message he pressed in, where it still shows.
  const pressed = !by && answeredPress && c?.at === actedAt && (answeredPress.id === c.waiting || c.sent.includes(answeredPress.id)) ? answeredPress : null;
  answeredPress = null;
  if (pressed) select(slk.find(pressed.msg)?.el, { at: actedAt, acted: () => false });
  // Counted before the writers: one that takes this commit as his notes
  // the count with this commit's move in it.
  const after = keyboardAt();
  if (!samePlace(was, after) || JSON.stringify(groundOf(was)) !== JSON.stringify(groundOf(after))) keysMovedBySlk++;
  const waited = c?.waiting || '';
  if (by && choice.terminalCommit(seen)) {
    // his: he moved slk in its terminal
  } else if (refusing) choice.stayPut();
  else if (by && choice.moverCommit(seen, !!waited && settling === waited)) {
    // his: the keys are where it left them
  } else if (by && choice.ownCommit(seen)) {
    // his: the keys are where it left them
  } else if (waited && settling === waited) choice.stayPut(); // settled where W2 could not take it, or in a snapshot
  else if (pressed && choice.pressAnswered(seen, pressed.id, after)) {
    // his: the keys are on the message he pressed in
  }
  const r = refusing;
  refusing = null;
  settling = '';
  if (!choice.chosen()?.waiting) opening = false;
  choice.closed(after);
  // His request refused or failed: its sender says slk's reason (one slk
  // let go of unsaid is said here).
  if (r?.unsaid) slk.toast(r.reason, 'failed');
  if (mid) restOf(mid);
};
// meets says whether part p, whose target was before and is now, meets
// rule for the request that named named.
function meets(rule, now, before, p, named) {
  if (rule === 'slk picks') return true;
  if (rule === 'closed') return !now;
  if (rule === 'same') return now === before;
  // A layer his act opened: closed, or still about its message.
  if (rule === 'about') return !now || now.split('|')[0] === before.split('|')[0];
  if (rule === 'about the message') return !now || aboutNamed(now, named);
  return now === namedTarget(p, named) || (p === 'channel' && named.view && now.startsWith(`view ${named.view} ${named.team || ''} `));
}
// aboutNamed says whether a layer's target (partsNow's form) is about the
// message request named names: its id, its workspace and its conversation.
function aboutNamed(target, named) {
  const [id = '', team = '', conv = ''] = target.split('|')[0].split(' ');
  return id.slice(2) === named.message && team === named.team && conv.startsWith(`${named.channel}/`);
}
// namedTarget is the target of part p that request named names
// (partsNow's form): a conversation, or its thread, or none.
function namedTarget(p, named) {
  const { team = '', channel = '' } = named;
  if (p === 'channel') return named.view ? '' : `conv ${team} ${named.type === 'open-mentioned-channel' ? named.mentioned : channel}/`;
  if (p === 'thread') {
    const ts = named.type === 'open-thread' ? named.thread || named.message : named.thread;
    return ts ? `${team} ${channel}/${ts}` : '';
  }
  return '';
}
// letGo: what slk's apply took from under his keys lets go of them inside
// the apply, as part of slk's answer, where the observer's later
// microtask or the browser's next frame would: a layer whose message is
// no longer the target closes (target.js), and a field the apply hid (the
// thread's reply box when the thread closes, the message box under a
// view) gives up the cursor. A writer then takes the place his keys are
// in, not one they are about to leave.
function letGo() {
  slk.target.settle();
  const f = document.activeElement;
  if (inField(f) && !f.getClientRects().length) f.blur();
}
// settles is the outcomes part's word on R, the request chosen waits for:
// done, or refused with the question slk asks on it, settles it; refused
// or failed, W5 takes it.
function settles(o) {
  if (o.state === 'done' || (o.state === 'refused' && answeredByQuestion)) settling = o.id;
  else if (o.state === 'refused' || o.state === 'failed') refusing = o;
}
// askedOn is slk.ask's word that it opened a question on the answer whose
// token is since. Only the token of the request chosen waits for counts,
// and only inside an apply (tools/pagetest/static.mjs: only ask.js says it).
slk.askedOn = (since) => {
  const c = choice.chosen();
  if (since && c?.waiting && since === c.since) answeredByQuestion = true;
};
// pressAnswered is press.js's word, inside an apply, that the button his
// keys were on went with the message msg drawn again or gone, answerWithin
// or less after his press of it (the request id). W9 takes the commit
// when that press is of his last act.
let answeredPress = null;
slk.pressAnswered = (msg, id) => {
  answeredPress = { msg, id };
};
// placeChosen is slk's place counter the reader's choice names, for a
// request that is not a post (an upload's query).
slk.placeChosen = () => choice.chosen()?.gen || null;
slk.actedAt = () => actedAt;
// For tools/pagetest: where the reader chose, the request it waits for,
// and the counter it names.
slk.chosen = () => {
  const c = choice.chosen();
  return c ? Object.freeze({ key: c.place.key, waiting: c.waiting || '', gen: c.gen }) : null;
};


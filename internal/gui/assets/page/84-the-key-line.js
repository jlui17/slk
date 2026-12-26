// ---------- Key line ----------

const hints = document.getElementById('hints');

// currentMode is the mode whose line shows: the open layer's, else the
// first active one.
function currentMode() {
  const top = slk.top()?.mode;
  return top?.active() ? top : slk.modes.find((m) => m.active());
}

// A hint is { keys: ['j', 'k'], label, run }: with run it is a button.
// Move comes first and the actions follow in their order, whether or not
// a message is selected, so a key keeps its place on the line. Actions
// of one hint share it, as in All keys (h and l): a hint of two keys is
// no button.
function currentHints() {
  const mode = currentMode();
  if (mode) return mode.hints();
  const msg = slk.target.message?.() || null;
  const move = slk.col.querySelector('article.msg') ? [{ keys: ['j', 'k'], label: 'Move' }] : [];
  const place = (a) => a.line ?? a.order;
  return [...move, ...actionHints(slk.actions.filter((x) => x.applies(msg)).sort((x, y) => place(x) - place(y)))];
}

// saidOnce is hints with what Enter and the closing Esc both do named
// once, in Esc's place: "Tab Join, ↵ Esc Cancel" with the cursor on a
// question's Cancel, where the line read "↵ Cancel, Tab Join, Esc Cancel".
// The hint's maker says its ↵ is the dismissal (dismisses): two buttons
// that read the same are still two acts.
function saidOnce(hints) {
  const esc = hints.at(-1);
  const enter = hints.find((h) => h !== esc && h.dismisses);
  if (!enter || esc.keys.join() !== 'Esc') return hints;
  return [...hints.filter((h) => h !== enter && h !== esc), { ...esc, keys: ['↵', 'Esc'] }];
}

// actionHints is the hints of actions, in their order: actions of one
// hint share it. A hint's click acts as its key would then
// (slk.runAction), on the target then.
function actionHints(actions) {
  const acts = [];
  for (const a of actions) {
    const label = a.hint || a.label;
    const same = acts.find((h) => h.label === label);
    if (same) {
      same.keys.push(a.keyLabel || a.key);
      same.run = null;
    } else acts.push({ keys: [a.keyLabel || a.key], label, run: () => slk.runAction(a), stays: !!a.stays });
  }
  return acts;
}

// runAction is the one place an action (slk.action) runs: on the message
// every key acts on at that moment (slk.target.message, resolved as the
// key or click lands, never when its button was drawn), if the action
// applies to it.
slk.runAction = (a) => {
  const now = slk.target.message?.() || null;
  if (!a.applies(now)) return false;
  actionRuns.get(a)(now);
  return true;
};

function hintElement(h) {
  const el = document.createElement(h.run ? 'button' : 'span');
  if (h.run) {
    el.type = 'button';
    // The focus stays where it is: the line is drawn again on every focus
    // change, which would take this hint away before the click lands.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    el.addEventListener('click', () => {
      h.run();
      slk.keyline();
    });
  }
  if (h.dropFirst) el.dataset.dropFirst = '';
  for (const k of h.keys) el.append(slk.keyCap(k));
  el.append(` ${h.label}`);
  return el;
}

// keyCap is the key cap of k. A cap with the letter O is set in the
// label face: Menlo's narrow O reads as a zero.
slk.keyCap = (k) => {
  const kbd = document.createElement('kbd');
  kbd.textContent = k;
  if (k.includes('O')) kbd.className = 'letter';
  return kbd;
};

for (const type of ['focusin', 'focusout']) {
  document.addEventListener(type, () => queueMicrotask(() => slk.keyline()));
}


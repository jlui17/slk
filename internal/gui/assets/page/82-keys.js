// ---------- Keys ----------

// A held key acts once: every repeat of its keydown is dropped here,
// ahead of every other listener, but for the keys that move, which go
// on moving while held: the arrows, PgUp, PgDn, Home and End, Ctrl+N and
// Ctrl+P (a field's list), j and k with no layer open (the messages, the
// list, a view's rows), the keys the open layer names in its repeats,
// and typing in a field the hold began in (a held i opens the box once
// and types nothing).
const moveKeys = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']);
function typing() {
  const el = document.activeElement;
  return el?.matches('textarea, input:not([type="radio"], [type="checkbox"], [type="button"], [type="submit"])') || el?.isContentEditable;
}
let heldTyping = false; // the held key's first press was typing
const moves = (e) => moveKeys.has(e.key)
  || (e.ctrlKey && !e.altKey && ['n', 'p'].includes(e.key))
  || (!e.ctrlKey && !e.altKey && ['j', 'k'].includes(e.key) && !slk.top() && !inField())
  || (!e.ctrlKey && !e.altKey && !!slk.top()?.repeats?.includes(e.key))
  || (heldTyping && typing() && (
    // Enter in a text field acts (but a new line), Esc and Tab leave it.
    (!e.ctrlKey && !e.altKey && !['Enter', 'Escape', 'Tab'].includes(e.key))
    || ['Backspace', 'Delete'].includes(e.key)
    || (e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && document.activeElement.matches('textarea'))
    || startsLines(e)));
// startsLines says the held key is a plain Enter that goes on starting
// lines in a message box, where the reader set Enter to start one
// (enterkey.js), and its first press started one: after a press that
// chose a list's row it does nothing more.
function startsLines(e) {
  const el = document.activeElement;
  return slk.enterKey.startsLine(e) && el.value[el.selectionStart - 1] === '\n';
}
addEventListener('keydown', (e) => {
  if (!e.repeat) {
    heldTyping = typing();
    return;
  }
  if (moves(e)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
// Enter runs a row of the list of actions (palette.js), and what the row
// opened takes Enter too: a menu chooses its first row, a picker opens
// its first thread, a message box sends the draft that waited in it. An
// Enter within clickStill of the one that ran the row was typed with it
// (Enter pressed twice), before the reader saw what opened: it does
// nothing, here, ahead of every layer and field, and a note says to
// press again: Enter, or in a message box the key that sends there as
// he set it (enterkey.js), when that is the key he pressed.
// slk.rowRan(label, at) is the list saying it ran the row
// label on the event of time at; slk.enterWaits() is how many ms an
// Enter is still refused for (the checks' reader waits them out). A row
// run with no event has no time to tell: that is told nothing, where a
// time that is no number would refuse every Enter until the next row.
let rowRan = { label: '', at: -Infinity };
slk.rowRan = (label, at) => {
  if (Number.isFinite(at)) rowRan = { label, at };
};
slk.enterWaits = () => Math.max(0, clickStill - (performance.now() - rowRan.at));
addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.timeStamp - rowRan.at >= clickStill) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const key = slk.enterKey.inBox(document.activeElement) && slk.enterKey.sends(e) ? slk.enterKey.word() : 'Enter';
  slk.toast(`“${rowRan.label}” just ran. Look, then press ${key} again.`, 'refused');
}, true);
// Enter or Space with Ctrl, Alt or Shift is no press of a row, a button,
// a select's choice or a question's answer, and Enter with any of them
// nor Cmd does what Enter does in a one-line field. In a box, Shift+Enter
// and Alt+Enter keep their own meanings, and Space with Shift types a
// space.
addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.altKey || e.shiftKey;
  const el = document.activeElement;
  if (el?.matches('input')) {
    if (e.key !== 'Enter' || !(mod || e.metaKey)) return;
    e.stopImmediatePropagation();
    if (!e.metaKey) e.preventDefault();
    return;
  }
  if (!mod || e.metaKey || !['Enter', ' '].includes(e.key) || (inField() && !el.matches('select'))) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

// Alt+W, the switch to slk's terminal (switch.js), is the one key that
// acts over every layer and in every field. It is handed over here,
// ahead of every layer's listener, so none takes it.
addEventListener('keydown', (e) => slk.switchKey?.(e), true);
// Next, a layer whose message is lost ends on the key or press that
// finds it so, which does nothing else (target.js).
for (const type of ['keydown', 'pointerdown']) addEventListener(type, (e) => slk.guard?.(e), true);
// A button of a message box, and Save and Cancel of an edit, are in that
// box, which has the keys: a key from one goes no further than the box,
// so no page key acts on the message under a box that looks open (D and
// then y deleted it, Enter in the channel's column opened its thread).
// Enter and Space still press the button, which is the browser's doing
// and no listener's; Tab moves on, and Esc ends the writing or the edit
// (box.js, edit.js). With Ctrl or Alt a key from an edit's buttons goes
// no further either, as from its text: Ctrl+], Ctrl+H and Ctrl+A leave
// the thread or the conversation, which ends the edit and drops what was
// typed in it, and Alt+O is the message's. From a message box's buttons
// those go on as from any other button (its text is a draft slk keeps):
// Ctrl+R there reloads the connections, where in the box's text it shows
// the preview. A key with Cmd is the browser's, and Alt+W and the guards
// above come first. On window, in the capture phase, and ahead of every
// part's script, which load after this file (server.go): the listeners
// that would act are the page's own keys, below, and capture listeners
// of parts (the picker's pin key). Under an open layer the keys are the
// layer's.
addEventListener('keydown', (e) => {
  const edit = e.target.closest?.('.editor');
  if (!(edit || e.target.closest?.('.box')) || e.target.matches('textarea') || e.metaKey || (!edit && (e.ctrlKey || e.altKey)) || e.key === 'Tab' || e.key === 'Escape' || slk.top()) return;
  e.stopImmediatePropagation();
}, true);

// inField: the cursor is in a field, which takes every key itself.
function inField(el = document.activeElement) {
  return el?.matches('input, textarea, select') || el?.isContentEditable;
}

function keyName(e) {
  return (e.ctrlKey ? 'Ctrl+' : '') + (e.ctrlKey && e.key.length === 1 ? e.key.toUpperCase() : e.key);
}

// chord is the first key of a two-key chord (g of g g) while it waits
// for the second. As in slk, any other key drops it and does what it
// does alone.
let chord = '';
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.metaKey || e.altKey || e.defaultPrevented || inField() || slk.top()) return;
  const k = keyName(e);
  const first = chord;
  chord = '';
  const run = (fn) => {
    e.preventDefault();
    fn();
    slk.keyline();
  };
  if (first) {
    const c = slk.keys.find((x) => x.keys.includes(`${first} ${k}`));
    if (c) return run(c.fn);
  }
  if (slk.keys.some((x) => x.keys.some((s) => s.startsWith(`${k} `)))) {
    chord = k;
    e.preventDefault();
    return;
  }
  // While the keyboard is in the list only the actions marked inList run
  // (h and l): a message's keys (r, E, D, b, i, q) do nothing there.
  const msg = slk.target.message?.() || null;
  const inList = slk.list?.active();
  const a = slk.actions.find((x) => x.key === k && (!inList || x.inList) && x.applies(msg));
  if (a) return run(() => slk.runAction(a));
  const own = slk.keys.find((x) => x.keys.includes(k));
  if (own) run(own.fn);
});


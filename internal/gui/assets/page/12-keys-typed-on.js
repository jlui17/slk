// ---------- Keys typed on after his box closed ----------
//
// He types in a text field, and something that is not his own act takes
// the cursor out of every text field (slk's commit disabled, hid or
// removed the field, or moved the cursor; the page did): the letters he
// goes on typing would be page keys where the keyboard then is (e settles
// a thread, f unpins it and stops its session, y allows what a session
// asks). So from there a typing key (typingKey: one character, Space,
// Enter, Backspace, with no Ctrl, Meta or Alt) does nothing for up to
// typedOnMs after the field lost the cursor, while he has not paused:
// while less than typedPauseMs passed since the field lost it, or since
// his key before this one. The key dropped says so in a toast that goes
// by itself, and says it again when the words are no longer on the key
// line. Nothing is held and there is nothing to end: the first key after
// such a pause acts, every key acts once typedOnMs passed, whatever his
// rhythm, and so does, at once, any key that is no typing (Esc, an arrow,
// a chord) and any press.
// wasTyping: his last key typed into a text field, and he has not left
// the field himself. He leaves it by an act of his that began with the
// cursor in a field and ended with it in none (actEnded: Esc, a send
// that closes it), by Enter, Esc or Tab in the field (what closes it
// after them is his own doing), by a press anywhere, and by a move of his
// own that slk commits (slk.watchTyping, hisMove). A field the page draws
// again with the cursor put back in it (a form's next gen) he never
// left: only a cursor in no text field counts. It is set only by typing
// in a field: a key pressed anywhere else acts at once, whatever slk
// moved (tools/pagetest/box-closed-while-typing.mjs).
let wasTyping = false;
// When the cursor left that field for no field (noteFieldLost); null
// while a text field has it.
let lostAt = null;
let lastKeyAt = -Infinity; // his last keydown (no modifier alone)
const typedPauseMs = 1000;
const typedOnMs = 3000;
const typedOnWords = 'The box closed while you were typing. Those keys did nothing.';
const droppedTyped = new Set(); // the codes of the keys dropped, until their keyup
const typingKey = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && ([...e.key].length === 1 || e.key === 'Enter' || e.key === 'Backspace');
// cursorInField: the cursor is in a text field that takes text.
const cursorInField = () => {
  const a = document.activeElement;
  return !!inField(a) && !a.disabled;
};
// leftField: he left the field himself, or the dropping is over.
function leftField() {
  wasTyping = false;
  lostAt = null;
}
// noteFieldLost stamps the moment the field he was typing in lost the
// cursor: after every change of the page (the observer under
// giveFocusBack) and after a commit's apply (slk.watchTyping).
function noteFieldLost() {
  if (!wasTyping) return;
  if (cursorInField()) lostAt = null;
  else if (lostAt === null) lostAt = performance.now();
}
// typedOn says whether keydown e is dropped as one typed on after his
// field lost the cursor, and keeps wasTyping for the key it lets by.
function typedOn(e) {
  const before = lastKeyAt;
  lastKeyAt = e.timeStamp;
  const field = cursorInField();
  if (wasTyping && !field) {
    // No change of the page was seen taking the cursor (a script moved
    // it): it left since his key before this one.
    if (lostAt === null) lostAt = before;
    const since = e.timeStamp - lostAt;
    if (typingKey(e) && since < typedOnMs && (since < typedPauseMs || e.timeStamp - before < typedPauseMs)) {
      if (!slk.saying(typedOnWords)) slk.toast(typedOnWords);
      droppedTyped.add(e.code);
      return true;
    }
    leftField();
    return false;
  }
  lostAt = null;
  if (!field) return false;
  // An Enter that starts a new line is typing: Shift+Enter, and a plain
  // Enter in a message box where he set it to start one (enterkey.js).
  if ((typingKey(e) && (e.key !== 'Enter' || e.shiftKey || slk.enterKey.startsLine(e))) || e.isComposing || e.key === 'Process') wasTyping = true;
  else if (['Enter', 'Escape', 'Tab'].includes(e.key)) wasTyping = false;
  return false;
}

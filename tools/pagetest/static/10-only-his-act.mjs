import { check } from '../lib.mjs';
import { at, block, cut, find, inside, named, rule, scripts } from './helpers.mjs';

// ---------- R1: only the reader's own act moves the cursor ----------
const chokes = {
  cursor: cut('page.js', 'slk.cursor = '),
  caret: cut('page.js', 'slk.caret = '),
};
check('page.js has the one function that moves the cursor (slk.cursor) and the caret in the field that has it (slk.caret)', chokes.cursor && chokes.caret, chokes);
rule('nothing else calls focus(), select(), setSelectionRange, showModal or showPopover, or writes autofocus or contenteditable',
  find(/\.focus\s*\(|\bfocus\s*\.\s*(call|apply|bind)\b|\[\s*['"`]focus['"`]\s*\]|\.select\s*\(\s*\)|\bsetSelectionRange\s*\(|\bshowModal\s*\(|\bshowPopover\s*\(|\bautofocus\b|\bcontenteditable\b/i));
rule('nothing else changes how the page knows an act (the prototypes of events and elements)',
  find(/\b(EventTarget|HTMLElement|Element|Node|Event|KeyboardEvent|MouseEvent)\s*\.\s*prototype\b|__proto__|Object\.setPrototypeOf|Reflect\.(set|apply)/, ['page.js']));

// ---------- R2: only the reader's own act moves the selection, the keyboard's column or a list's row ----------
export const selects = {
  select: cut('select.js', 'function select(', '}'),
  focusColumn: cut('select.js', 'slk.focusColumn = '),
  rows: cut('page.js', 'slk.rows = '),
};
check('select.js has the one function that selects a message (select) and the one that moves the keyboard\'s column (slk.focusColumn); page.js the one for a list\'s row (slk.rows)', Object.values(selects).every(Boolean), selects);
rule('nothing else writes slk.col (the keyboard\'s column) or a column\'s selected message (picked)',
  find(/\bslk\s*\.\s*col\s*=(?!=)|\bslk\s*\[\s*['"`]col['"`]\s*\]\s*=(?!=)|Object\.assign\s*\(\s*slk\b|\bpicked\s*\.\s*set\s*\(/));
// The sidebar (list.js) and search's hits (search.js) keep a row of their
// own that only their keys and clicks move; every other list's row is
// slk.rows'.
rule('only slk.rows marks a list\'s keyboard row (but the sidebar\'s and search\'s own)',
  find(/classList\s*\.\s*(add|toggle)\s*\(\s*['"`](at|kb)['"`]/, ['list.js', 'search.js']));
// The pinned frame's view (thread, slack, pick) hides the columns the
// keyboard and the cursor are in, so it moves as the selection does.
export const views = { view: cut('look-t3-pinned.js', 'slk.pinned.view = ') };
check('look-t3-pinned.js has the one function that changes the frame\'s view (slk.pinned.view)', views.view, views);
rule('nothing else writes a data-view (the frame\'s view) or puts itself in front of slk.pinned.view',
  find(/\bdataset\s*(\.\s*view|\[\s*['"`]view['"`]\s*\])\s*=(?!=)|\bdelete\s+[\w$.]*dataset\s*(\.\s*view\b|\[\s*['"`]view['"`])|\b(set|remove|toggle)Attribute\s*\(\s*['"`]data-view['"`]|\b(frame|frameEl)\s*\.\s*dataset\s*\[|Object\s*\.\s*assign\s*\(\s*(frame|frameEl)\s*\.\s*dataset\b|\bslk\s*\.\s*pinned\s*(\.\s*view\s*|\s*)=(?!=)/)
    .filter((l) => !/^look-t3-pinned\.js:\d+: slk\.pinned = \{$/.test(l)));

export const watch = block('page.js', /slk\.watchTyping\(\(\) => \{/);
export const applies = find(/\.p\s*\.\s*apply\s*\(|\bpart\s*\.\s*apply\s*\(|\bparts\s*\.\s*get\s*\([^)]*\)\s*\.\s*apply\s*\(/);
rule('every part slk sends is applied inside slk.watchTyping, which ends his act first and notes a box slk gave another place to send to',
  !watch || !applies.length ? ['page.js: no slk.watchTyping block around the parts\' apply'] : applies.filter((h) => {
    const [f, n] = h.split(':');
    return f !== 'page.js' || Number(n) - 1 < watch[0] || Number(n) - 1 > watch[1];
  }));
// The gate (page.js, top) is the first listener of every act's event:
// page.js adds it before it adds any other listener, and only after the
// page's listeners are made to end through ends (actEnded).
export const pj = scripts.get('page.js') || [];
const firstAdd = pj.findIndex((l) => /^\S.*\b(addEventListener|ownAdd\.call)\s*\(/.test(l));
const wrapAt = pj.findIndex((l) => l.startsWith('EventTarget.prototype.addEventListener = function'));
rule('the gate is the page\'s first listener of every act\'s event, added after every listener is made to end through actEnded',
  wrapAt >= 0 && wrapAt < firstAdd && /^for \(const type of actTypes\) ownAdd\.call\(window, type, gate, true\);$/.test(pj[firstAdd] || '') ? [] : [`page.js:${firstAdd + 1}: ${pj[firstAdd]?.trim()}`]);
rule('no listener goes around the gate or its end: no on<event> handler for an act\'s event or a focus event, and only page.js adds with the browser\'s own addEventListener',
  [...find(/\.on(keydown|keypress|keyup|beforeinput|input|paste|cut|copy|composition\w+|change|submit|click|dblclick|auxclick|contextmenu|pointerdown|pointerup|mousedown|mouseup|mouseover|mousemove|drop|focusin|focusout)\s*=(?!=)/), ...find(/\bownAdd\b/, ['page.js'])]);
// trusted is the one test of the reader's own input.
const trustedFn = cut('page.js', 'function trusted(e) {', '}');
check('page.js has the one test of the reader\'s own input (trusted)', trustedFn, { trustedFn });
rule('nothing else asks whether an event is the reader\'s: no other isTrusted', find(/\bisTrusted\b/));

// ---------- R5: an action resolves its message when it acts ----------
export const runs = { runAction: cut('page.js', 'slk.runAction = ') };
check('page.js has the one function that runs an action (slk.runAction)', runs.runAction, runs);
// slk.action keeps an action's run apart, in actionRuns, so what holds an
// action (a hint, a bar button, More's row) cannot run it on the message
// it was drawn for: only slk.runAction reads it.
rule('only slk.runAction runs an action: nothing else reads actionRuns, where slk.action keeps its run',
  find(/\bactionRuns\b/).filter((l) => !/^page\.js:\d+: (const actionRuns = new WeakMap\(\);|actionRuns\.set\(a, a\.run\);)/.test(l)));

// ---------- R3 and R6: a token belongs to its request, and comes from the registry ----------
rule('no script reads a global "last ask" or takes a token of its own (slk.since, slk.asked, focusMoved, slk.ask.since)',
  find(/\bslk\s*\.\s*(since|asked)\b|\bfocusMoved\b|\bslk\s*\.\s*ask\s*\.\s*since\b/));
rule('a token is made only in page.js: no other script names its maker, the reader\'s last act, or writes an acted()',
  find(/\b(mintToken|actedAt|actedToken|dispatchedInAct|keptCursor|lastIn)\b|\bacted\s*[:(]\s*(\(|function|[a-z_$][\w$]*\s*=>)|\bacted\s*\(\s*\)\s*\{/i, ['page.js']));
rule('no script puts itself in front of slk.post (the one place that hands a request its token)',
  find(/\bslk\s*\.\s*post\s*=(?!=)|\bslk\s*\[\s*['"`]post['"`]\s*\]\s*=(?!=)|defineProperty\s*\(\s*slk\b/, ['page.js']));

// ---------- A write goes only for the reader ----------
// slk.post is the one way to send slk an action, and it refuses a type
// slk does not list as posted alone (postedAlone) unless slk.mayWrite
// finds the reader's act or a live token of his behind it.
export const pageSrc = (scripts.get('page.js') || []).join('\n');
export const refuses = /\n\s*if \(!postedAlone\.has\(action\.type\) && !slk\.mayWrite\(action\.type, since\)\) \{\n\s*return /.test(pageSrc)
  && /\nslk\.mayWrite = \(what, since\) => \{\n\s*if \(slk\.inAct\(\) \|\| \(since && !since\.acted\(\)\)\) return true;\n\s*console\.error\(/.test(pageSrc);
export const guard = { post: cut('page.js', '  post(action, {', '  },'), refuses };
check('page.js has the one function that sends slk an action (slk.post), and it first refuses a type not posted alone with no act or live token of the reader\'s behind it', guard.post && guard.refuses, guard);
rule('nothing else sends slk an action: no other fetch of "action"', find(/\bfetch\s*\(\s*['"`]action['"`]/));
rule('the types posted alone come only from slk, in the page\'s template: nothing else fills or reads postedAlone',
  find(/\bpostedAlone\b/).filter((l) => !/^page\.js:\d+: const postedAlone = new Set\(\(document\.querySelector\('meta\[name="posted-alone"\]'\)/.test(l)));

// ---------- A note under a message comes where it can be seen ----------
export const noted = { note: cut('page.js', 'function note(', '}') };
check('page.js has the one function that says a note under a message (note), which scrolls it into view', noted.note, noted);
rule('nothing else writes a note under a message: no other notes.set',
  find(/\bnotes\s*\.\s*set\s*\(/));

// ---------- Where the reader chose: chosen and its writers ----------
// chosen ({ place, gen }) and the counter of the last commit applied live
// in one closure (page.js, choice), which exports only its writers: the
// first paint and W1 to W9 (design version 3; docs/fork.md). Inside it,
// only write sets chosen, and only applied sets the counter; outside it,
// nothing names chosen or the counter but through choice, and no script
// writes a place it read from the page as chosen.
const choiceBlock = block('page.js', /^const choice = \(\(\) => \{$/);
const writerNames = ['firstPaint', 'actEnds', 'actSent', 'moverCommit', 'terminalCommit', 'follows', 'stayPut', 'ownCommit', 'givenBack', 'windowMoves', 'pressAnswered'];
const choiceLines = choiceBlock ? scripts.get('page.js').slice(choiceBlock[0], choiceBlock[1] + 1) : [];
const exported = choiceLines.map((l) => /^ {4}(\w+)(?:\([^)]*\) \{$|: )/.exec(l)?.[1]).filter(Boolean);
check('page.js keeps chosen in one closure (choice) whose methods are the reads, look, applied, closed (what he approved of a part that closed is forgotten) and the writers: the first paint and W1 to W9',
  !!choiceBlock && JSON.stringify(exported.filter((n) => !['chosen', 'counter', 'approved', 'admits', 'look', 'applied', 'closed'].includes(n)).sort()) === JSON.stringify([...writerNames].sort()), exported);
// write, the one setter of chosen, is called once by each writer above
// and by nothing else (docs/fork.md says for each why the place it
// writes is his own act's or his own commit's): a new caller fails here
// until it is added to writerNames on purpose. W7 and W8 take where his
// keys are now with no act or commit of his, so each writes only where
// mayTake says slk moved nothing since he chose.
const writeCalls = choiceLines.map((l, i) => [l, i]).filter(([l]) => /\bwrite\(/.test(l) && !/^\s*const write = /.test(l))
  .map(([, i]) => { for (let j = i; j >= 0; j--) { const m = /^ {4}(\w+)\([^)]*\) \{$/.exec(choiceLines[j]); if (m) return m[1]; } return `line ${i}`; });
check('write, the one setter of chosen, is called once by each named writer and by nothing else', JSON.stringify([...writeCalls].sort()) === JSON.stringify([...writerNames].sort()), writeCalls);
const methodBody = (name) => {
  const s = choiceLines.findIndex((l) => new RegExp(`^ {4}${name}\\([^)]*\\) \\{$`).test(l));
  return s < 0 ? [] : choiceLines.slice(s, choiceLines.findIndex((l, i) => i > s && /^ {4}\},?$/.test(l)) + 1);
};
check('W7 (windowMoves) and W8 (givenBack) write only after mayTake(place) says slk moved nothing since he chose', ['givenBack', 'windowMoves'].every((n) => {
  const b = methodBody(n);
  const asks = b.findIndex((l) => /\bmayTake\(place\)/.test(l));
  return asks >= 0 && b.findIndex((l) => /\bwrite\(/.test(l)) > asks;
}), ['givenBack', 'windowMoves'].map((n) => methodBody(n).join('\n')));
const inChoice = (h) => {
  const [f, n] = h.split(':');
  return f === 'page.js' && choiceBlock && Number(n) - 1 >= choiceBlock[0] && Number(n) - 1 <= choiceBlock[1];
};
const namesChosen = /(?<![.\w'"`])(chosen|counter)\s*(=(?!=)|\.|\?\.|\[)/;
// approved (what he approved, part by part; design v4) lives in the same
// closure: only approve, land (its keysIn) and the first paint set it,
// and nothing outside choice names it but through choice.approved().
rule('inside choice, only approve, land and the first paint set approved',
  choiceLines.map((l, i) => [l, i + (choiceBlock?.[0] ?? 0) + 1]).filter(([l]) => /(?<![.\w])approved\s*=(?!=)/.test(l))
    .filter(([l]) => !/^\s*let approved = Object\.freeze\(\{\}\);$|^\s*approved = Object\.freeze\(next\);$|^\s*approved = Object\.freeze\(\{ \.\.\.was\.approved \}\);$|^\s*approved = Object\.freeze\(\{ \.\.\.approved, keysIn: g \}\);$/.test(l)).map(([l, n]) => `page.js:${n}: ${l.trim()}`));
rule('nothing outside choice names approved as a variable',
  find(/(?<![.\w'"`])approved\s*(=(?!=)|\.|\?\.|\[)/).filter((l) => !inChoice(l) && !/^page\.js:\d+:\s*\/\//.test(l)));
// An act is judged at its start (admit) and at its end (judgeEnd), never
// in its middle: actEnded, which runs after every event and every focus
// event, judges nothing; choice.actEnds is called in judgeEnd alone, and
// judgeEnd only by the end task (judgeDue, which a multi-click's next
// press runs early) and closeAct (when its end event came).
export const ended = block('page.js', /^function actEnded\(e\) \{$/);
export const endedLines = ended ? scripts.get('page.js').slice(ended[0], ended[1] + 1) : [];
check('actEnded judges no place: no keyboardAt, choice.actEnds, land or admits in it', !!ended && !endedLines.some((l) => /keyboardAt\(|choice\.(actEnds|admits|follows)\(|\bland\(/.test(l)), endedLines.filter((l) => /keyboardAt\(|choice\.|land\(/.test(l)));
export const judge = block('page.js', /^function judgeEnd\(a\) \{$/);
const inJudge = (h) => { const [f, n] = h.split(':'); return f === 'page.js' && judge && Number(n) - 1 >= judge[0] && Number(n) - 1 <= judge[1]; };
rule('choice.actEnds is called only in judgeEnd', find(/choice\.actEnds\(/).filter((l) => !inJudge(l)));
rule('judgeEnd is called only by the end task and closeAct', find(/\bjudgeEnd\(/).filter((l) => !/function judgeEnd\(|if \(a\) judgeEnd\(a\);|^page\.js:\d+:\s*if \(judged\) judgeEnd\(a\);$/.test(l)));
// The end is judged early only for the next act (the gate, and in it a
// press that goes on after a key that came while its button was down) and
// slk's data (watchTyping); anything else that ends an act judges nothing.
// A press gone (pressGone: the window's blur, the page hidden, another
// pointer down) and a press Escape cut (escapeCutsPress, also after its
// release) are judged as a key ends one (keyEndsPress), and a press
// whose click has not come by its backstop (a busy page delays a tap's)
// is judged there (backstopPress). A hover of the touch's own between a
// press's backstop and its late click ends there, as the next act would
// end it (pressClickAgain).
rule('closeAct judges an end only for the next act, slk\'s data, a press gone, a press\'s backstop and a hover before a press\'s late click', find(/closeAct\([^)]*judged: true/).filter((l) => !/^page\.js:\d+:\s*closeAct\((act|p|a), \{ judged: true \}\);$/.test(l)).concat(find(/closeAct\(act, \{ judged: true \}\)/).length === 4 ? [] : ['not exactly four callers'], find(/closeAct\(p, \{ judged: true \}\)/).length === 2 && find(/^\s*const pressGone = /).length === 1 && find(/^\s*function escapeCutsPress\(\) \{$/).length === 1 ? [] : ['not exactly one press gone and one Escape cut']));
// The press gone's judged end is pressGone's own line, inside its body.
{
  const pj = scripts.get('page.js') || [];
  const at = pj.findIndex((l) => l.startsWith('const pressGone = () => {'));
  const end = pj.findIndex((l, i) => i > at && l === '};');
  const judged = pj.findIndex((l) => /closeAct\(p, \{ judged: true \}\)/.test(l));
  const bAt = pj.findIndex((l) => l.startsWith('function backstopPress(a) {'));
  const bEnd = pj.findIndex((l, i) => i > bAt && l === '}');
  const bJudged = pj.findIndex((l) => /closeAct\(a, \{ judged: true \}\)/.test(l));
  rule('closeAct(a, { judged: true }) is the one line of backstopPress\'s body that judges', bAt >= 0 && bEnd > bJudged && bJudged > bAt && find(/closeAct\(a, \{ judged: true \}\)/).length === 1 ? [] : [`backstopPress at ${bAt + 1}, its end at ${bEnd + 1}, the judged end at ${bJudged + 1}`]);
  // A late click is the press's own act again (pressClickAgain), so the
  // backstop hands nothing over to it: its body is the judged end alone.
  const bBody = pj.slice(bAt + 1, bEnd).map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  rule('backstopPress hands nothing to a late click: its body judges the end and closes the act, and nothing more', JSON.stringify(bBody) === JSON.stringify(["if (a === act && !a.closed && !a.judged && a.admitted) endPress(a, 'backstop');", 'closeAct(a, { judged: true });']) ? [] : bBody);
  // Every way his press ends goes through endPress (its click or release
  // in actEnded, its backstop, pressGone, keyEndsPress), which leaves the
  // cursor where the press put it or in the top layer: an act's end is
  // written (endDue set to it) only in endPress and endLater, and each of
  // those ends calls endPress.
  const bodyOf = (head, close) => { const i = pj.findIndex((l) => l.startsWith(head)); const j = pj.findIndex((l, k) => k > i && l === close); return i < 0 || j < 0 ? null : pj.slice(i, j + 1); };
  const ePress = bodyOf('function endPress(p, how) {', '}');
  const eLater = bodyOf('function endLater(a) {', '}');
  const writes = pj.map((l, i) => [i, l]).filter(([, l]) => /\bendDue = (?!null)/.test(l)).filter(([, l]) => !(ePress || []).includes(l) && !(eLater || []).includes(l)).map(([i, l]) => `page.js:${i + 1}: ${l.trim()}`);
  rule("an act's end is written only in endPress and endLater", ePress && eLater ? writes : ['no endPress or endLater']);
  const ends = [['actEnded', 'function actEnded(e) {', '}', "if (a.kind === 'press') return endPress(a, "], ['backstopPress', 'function backstopPress(a) {', '}', "endPress(a, 'backstop')"], ['pressGone', 'const pressGone = () => {', '};', "endPress(p, 'gone')"], ['keyEndsPress', 'function keyEndsPress(e, p) {', '}', "endPress(p, 'key')"], ['escapeCutsPress', 'function escapeCutsPress() {', '}', "endPress(p, 'gone')"]];
  rule('every way his press ends goes through endPress: its click or release (actEnded), its backstop, pressGone, keyEndsPress, escapeCutsPress', ends.filter(([, h, c, call]) => !(bodyOf(h, c) || []).some((l) => l.includes(call))).map(([n]) => `${n} does not call endPress`));
  rule('closeAct(p, { judged: true }) is a line of pressGone\'s body', at >= 0 && end > judged && judged > at && pj[judged] === '  closeAct(p, { judged: true });' ? [] : [`pressGone at ${at + 1}, its end at ${end + 1}, the judged end at ${judged + 1}`]);
  const eAt = pj.findIndex((l) => l === 'function escapeCutsPress() {');
  const eEnd = pj.findIndex((l, i) => i > eAt && l === '}');
  const eJudged = pj.findIndex((l, i) => i > judged && /closeAct\(p, \{ judged: true \}\)/.test(l));
  rule('the other closeAct(p, { judged: true }) is a line of escapeCutsPress\'s body', eAt >= 0 && eEnd > eJudged && eJudged > eAt ? [] : [`escapeCutsPress at ${eAt + 1}, its end at ${eEnd + 1}, the judged end at ${eJudged + 1}`]);
  // Escape cuts the press only from the gate, which asks trusted(e) first.
  rule('escapeCutsPress is called only from the gate, on a keydown of Escape while his button is down', find(/escapeCutsPress\(\)/).filter((l) => !/^page\.js:\d+:\s*(function escapeCutsPress\(\) \{|if \(e\.type === 'keydown' && e\.key === 'Escape' && !e\.repeat && pressDown\) escapeCutsPress\(\);)$/.test(l)));
}
// Only his own input ends his press: every listener that ends it (calls
// pressGone, pressEnds or pressEndsUnclicked, the press's own helpers
// aside) asks trusted(e) first, so an event a script sends (a synthetic
// blur or visibilitychange) is not his and leaves his press on.
{
  const pj = scripts.get('page.js') || [];
  const helpers = /^(function pressEnds\(|function pressEndsUnclicked\(|const pressGone = |function escapeCutsPress\(\) \{$)/;
  const starts = (l) => /^(function \w+\(|const \w+ = |ownAdd\.call\(|addEventListener\(|slk\.\w+ = )/.test(l);
  const enders = [];
  const bad = [];
  pj.forEach((l, i) => {
    if (!/\b(pressGone|pressEnds|pressEndsUnclicked)\((e)?\)/.test(l) || /^(function pressEnds|function pressEndsUnclicked|const pressGone)/.test(l)) return;
    let s = i;
    while (s > 0 && !starts(pj[s])) s--;
    if (helpers.test(pj[s])) return;
    const head = pj[s];
    const on = /^(?:ownAdd\.call\((\w+), |addEventListener\()'(\w+)'/.exec(head);
    const name = on ? `the ${on[2]} listener of ${on[1] || 'window'}` : head.replace(/\(.*$/, '');
    if (!enders.includes(name)) enders.push(name);
    const guarded = /\(e\) => trusted\(e\) && /.test(head) || pj[s + 1]?.trim() === 'if (!trusted(e)) return;';
    if (!guarded) bad.push(`page.js:${i + 1}: ${l.trim()} (in ${name})`);
  });
  rule(`every listener that ends his press asks trusted(e) first (${enders.length}: ${enders.join('; ')})`, enders.length >= 4 ? bad : [...bad, `only ${enders.length} found`]);
}
// An opener lets go of a ground field's cursor only once its layer is
// open: a blur() with an open…() after it in the same block leaves his
// keys in the column, with no layer over it, in the middle of his act
// (page.js judges such a place only when the act's listener is done; this
// keeps the openers from relying on that).
rule('no opener blurs a field before it opens its layer: no blur() with an open…() call after it in the same block',
  [...scripts].flatMap(([f, lines]) => lines.flatMap((l, i) => {
    if (!/\.blur\(\);/.test(l) || /^\s*\/\//.test(l)) return [];
    const indent = l.match(/^\s*/)[0].length;
    const after = [];
    for (const m of lines.slice(i + 1)) {
      if (m.trim() && m.match(/^\s*/)[0].length < indent) break;
      after.push(m);
    }
    return after.some((m) => /(?<![.\w])open\w*\(|\.open\(/.test(m) && !/^\s*\/\//.test(m)) ? [`${f}:${i + 1}: ${l.trim()}`] : [];
  })));
// Text that comes with no key is admitted (admitsText) only in the ground
// part and target he last put his keys in (keysIn), and never while a
// layer of his closed over a ground that changed (closedOverNow): the
// clauses are pinned here.
const admitsTextLine = choiceLines.find((l) => /^\s*const admitsText = /.test(l)) || '';
check('admitsText admits text with no key only where admits would but for the place inside the part: never with closedOverNow, and in the ground only in keysIn\'s part and target',
  admitsTextLine.includes('&& !closedOverNow() &&') && admitsTextLine.includes("(!groundPart(place.focus.part) || (approved.keysIn?.part === place.focus.part && approved.keysIn?.target === (place.parts[place.focus.part] || '')))"), admitsTextLine.trim());
// The keys' place has one shape and one key, built in keyboardAt only.
const keyAt = block('page.js', /^function keyboardAt\(/);
const keyBuilt = find(/\bkey:\s*JSON\.stringify\(/).filter((l) => l.startsWith('page.js:'));
check('the place\'s key is built in keyboardAt and nowhere else', keyBuilt.length === 1 && !!keyAt && Number(keyBuilt[0].split(':')[1]) - 1 > keyAt[0] && Number(keyBuilt[0].split(':')[1]) - 1 < keyAt[1], keyBuilt);
rule('nothing outside choice names chosen or the counter as a variable',
  find(namesChosen).filter((l) => !inChoice(l) && !/^page\.js:\d+:\s*\/\//.test(l)));
rule('inside choice, only write sets chosen, and only applied sets the counter',
  choiceLines.map((l, i) => [l, i + (choiceBlock?.[0] ?? 0) + 1]).filter(([l]) => /(?<![.\w])chosen\s*=(?!=)|(?<![.\w])chosen\s*\.\s*\w+\s*=(?!=)|chosen\.sent\.push|(?<![.\w])counter\s*=(?!=)/.test(l))
    .filter(([l]) => !/^\s*let chosen = null;|^\s*let counter = null;|^\s*chosen = Object\.freeze\(\{$|^\s*counter = seen\.after;$/.test(l)).map(([l, n]) => `page.js:${n}: ${l.trim()}`));
// What choice hands out (choice.chosen(), slk.chosen(), slk.placeChosen())
// is frozen (page.js, write); and no script writes through it either:
// not a property of the call, not Object.assign onto it, not a property
// of a name bound to it.
export const handedOut = /(?:choice|slk)\.(?:chosen|placeChosen)\(\)/;
function writesThroughChoice(files) {
  const out = [];
  for (const [f, lines] of files) {
    const names = new Set();
    for (const l of lines) for (const m of l.matchAll(new RegExp(`(?:const|let|var)\\s+(\\w+)\\s*=\\s*${handedOut.source}(?:\\??\\.\\w+)*\\s*(?:;|$)`, 'g'))) names.add(m[1]);
    const via = [handedOut.source, ...[...names].map((n) => `(?<![.\\w])${n}`)].map((x) => `(?:${x})`).join('|');
    const re = new RegExp(`(?:${via})(?:\\??\\.\\w+|\\[[^\\]]+\\])+\\s*(?:[-+*/|&]|\\?\\?|\\|\\||&&)?=(?!=)|Object\\.(?:assign|defineProperty|defineProperties|setPrototypeOf)\\(\\s*(?:${via})`);
    lines.forEach((l, i) => re.test(l) && out.push(`${f}:${i + 1}: ${l.trim()}`));
  }
  return out;
}
rule('no script writes through what choice hands out', writesThroughChoice(scripts));
// The gate's mutants, each a write the rule above must find.
const throughMutants = {
  'a property of the call': 'choice.chosen().place = keyboardAt();',
  'a name bound to the call': '{ const cc = choice.chosen(); if (cc) cc.gen = choice.counter(); }',
  'Object.assign onto the call': 'Object.assign(choice.chosen() || {}, { place: keyboardAt(), gen: choice.counter() });',
  'the counter slk.placeChosen hands out': '{ const g = slk.placeChosen(); const now = choice.counter(); if (g && now) { g.process = now.process; g.n = now.n; } }',
  'the counter in what slk.chosen hands out': '{ const g = slk.chosen()?.gen; if (g) g.n = -1; }',
};
for (const [name, line] of Object.entries(throughMutants)) {
  check(`the rule finds a write through what choice hands out: ${name}`, writesThroughChoice(new Map([['x.js', [line]]])).length === 1, line);
}
check('the rule above finds a direct write of chosen outside choice', namesChosen.test('  chosen = null;'), 'chosen = null;');
rule('every writer that takes a commit takes what choice.look noted of it, never a bare number or place',
  choiceLines.filter((l) => /^ {4}(moverCommit|terminalCommit|ownCommit|firstPaint|pressAnswered)\(/.test(l) && !/\(seen[,)]/.test(l)).map((l) => l.trim()));
const poster = block('page.js', /^ {2}post\(action, \{/);
rule('only slk.post marks the reader\'s act as one that moves the keys',
  find(/\.moving\s*=(?!=)/).filter((l) => { const [f, n] = l.split(':'); return !(f === 'page.js' && poster && Number(n) - 1 >= poster[0] && Number(n) - 1 <= poster[1]); }));
// A refused moving request settles like a done one only when slk.ask
// opened a question on its own token in that apply: slk.askedOn is the
// one claim, said only by slk.ask with the question's since, once it holds.
const askedOn = block('page.js', /^slk\.askedOn = \(since\) => \{/);
rule('only slk.askedOn marks a refusal as answered by a question',
  find(/(?<![.\w])answeredByQuestion\s*=\s*true/).filter((l) => { const [f, n] = l.split(':'); return !(f === 'page.js' && askedOn && Number(n) - 1 >= askedOn[0] && Number(n) - 1 <= askedOn[1]); }));
rule('only slk.ask says slk.askedOn, with the question\'s since',
  find(/slk\.askedOn\(/).filter((l) => !/^ask\.js:\d+:\s*if \(late\) slk\.askedOn\(spec\.since\);$/.test(l)));

// The page's choke points, read from its scripts without a browser: what
// may move the cursor, the selection or the keyboard, and where a token
// may come from, is written in one place each (page.js "The reader's
// act", "The cursor"; select.js), and a script that does it anywhere else
// fails here. Run on another copy of the assets with PAGE_TEST_ASSETS.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { placers } from './placers/table.mjs';
import { assets, check, done, here } from './lib.mjs';
import { always, jumping, realOnly } from './clock/checks.mjs';
import { areaNames, checkNames, tierOf } from '../page-test-tiers.mjs';
import { scrollers } from './scrollers/table.mjs';
import { redOrGreenIn } from './color/rule.mjs';
import { messageBoxes, otherTextBoxes } from './boxes/table.mjs';
import { presses, undriven, noPress, ownSigns } from './feedback/table.mjs';

// code is a script with its comments taken out, line for line (a line
// comment, and a block comment's lines), so line numbers stay true.
function code(text) {
  let inBlock = false;
  return text.split('\n').map((line) => {
    if (inBlock) {
      const end = line.indexOf('*/');
      if (end < 0) return '';
      inBlock = false;
      line = line.slice(end + 2);
    }
    if (/^\s*\/\//.test(line)) return '';
    const start = line.indexOf('/*');
    if (start >= 0 && !line.slice(0, start).includes('`') && !/['"]/.test(line.slice(0, start).replace(/[^'"]/g, '').slice(-1))) {
      const end = line.indexOf('*/', start + 2);
      if (end < 0) {
        inBlock = true;
        return line.slice(0, start);
      }
      return line.slice(0, start) + line.slice(end + 2);
    }
    return line.replace(/\s\/\/\s.*$/, '');
  });
}

// Each script's lines, comments out; and page.js's and select.js's own
// choke points cut out of what is looked at (blank lines in their place).
const scripts = new Map();
for (const f of fs.readdirSync(assets).filter((f) => f.endsWith('.js') || f.endsWith('.html')).sort()) {
  scripts.set(f, code(fs.readFileSync(path.join(assets, f), 'utf8')));
}

// cut blanks the lines of file from the line that starts with from to
// the first line after it that is exactly to, and says whether it found
// them: the one place a rule allows.
function cut(file, from, to = '};') {
  const lines = scripts.get(file);
  const i = lines?.findIndex((l) => l.startsWith(from));
  if (i === undefined || i < 0) return false;
  const j = lines.findIndex((l, k) => k > i && l === to);
  if (j < 0) return false;
  for (let k = i; k <= j; k++) lines[k] = '';
  return true;
}

// find is every line, in every script but the allowed ones, that matches re.
function find(re, allowed = []) {
  const out = [];
  for (const [f, lines] of scripts) {
    if (allowed.includes(f)) continue;
    lines.forEach((l, i) => re.test(l) && out.push(`${f}:${i + 1}: ${l.trim()}`));
  }
  return out;
}

const rule = (name, hits) => check(name, hits.length === 0, hits);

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
const selects = {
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
const views = { view: cut('look-t3-pinned.js', 'slk.pinned.view = ') };
check('look-t3-pinned.js has the one function that changes the frame\'s view (slk.pinned.view)', views.view, views);
rule('nothing else writes a data-view (the frame\'s view) or puts itself in front of slk.pinned.view',
  find(/\bdataset\s*(\.\s*view|\[\s*['"`]view['"`]\s*\])\s*=(?!=)|\bdelete\s+[\w$.]*dataset\s*(\.\s*view\b|\[\s*['"`]view['"`])|\b(set|remove|toggle)Attribute\s*\(\s*['"`]data-view['"`]|\b(frame|frameEl)\s*\.\s*dataset\s*\[|Object\s*\.\s*assign\s*\(\s*(frame|frameEl)\s*\.\s*dataset\b|\bslk\s*\.\s*pinned\s*(\.\s*view\s*|\s*)=(?!=)/)
    .filter((l) => !/^look-t3-pinned\.js:\d+: slk\.pinned = \{$/.test(l)));

// ---------- R4: typing is never turned into page keys ----------
// block is the lines [i, j] of the block that starts on the first line
// of file matching re, to the line that closes its first brace.
function block(file, re) {
  const lines = scripts.get(file) || [];
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  let depth = 0;
  for (let j = i; j < lines.length; j++) {
    for (const c of lines[j].replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
    if (j > i && depth <= 0) return [i, j];
  }
  return null;
}
const watch = block('page.js', /slk\.watchTyping\(\(\) => \{/);
const applies = find(/\.p\s*\.\s*apply\s*\(|\bpart\s*\.\s*apply\s*\(|\bparts\s*\.\s*get\s*\([^)]*\)\s*\.\s*apply\s*\(/);
rule('every part slk sends is applied inside slk.watchTyping, which ends his act first and notes a box slk gave another place to send to',
  !watch || !applies.length ? ['page.js: no slk.watchTyping block around the parts\' apply'] : applies.filter((h) => {
    const [f, n] = h.split(':');
    return f !== 'page.js' || Number(n) - 1 < watch[0] || Number(n) - 1 > watch[1];
  }));
// The gate (page.js, top) is the first listener of every act's event:
// page.js adds it before it adds any other listener, and only after the
// page's listeners are made to end through ends (actEnded).
const pj = scripts.get('page.js') || [];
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
const runs = { runAction: cut('page.js', 'slk.runAction = ') };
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
const pageSrc = (scripts.get('page.js') || []).join('\n');
const refuses = /\n\s*if \(!postedAlone\.has\(action\.type\) && !slk\.mayWrite\(action\.type, since\)\) \{\n\s*return /.test(pageSrc)
  && /\nslk\.mayWrite = \(what, since\) => \{\n\s*if \(slk\.inAct\(\) \|\| \(since && !since\.acted\(\)\)\) return true;\n\s*console\.error\(/.test(pageSrc);
const guard = { post: cut('page.js', '  post(action, {', '  },'), refuses };
check('page.js has the one function that sends slk an action (slk.post), and it first refuses a type not posted alone with no act or live token of the reader\'s behind it', guard.post && guard.refuses, guard);
rule('nothing else sends slk an action: no other fetch of "action"', find(/\bfetch\s*\(\s*['"`]action['"`]/));
rule('the types posted alone come only from slk, in the page\'s template: nothing else fills or reads postedAlone',
  find(/\bpostedAlone\b/).filter((l) => !/^page\.js:\d+: const postedAlone = new Set\(\(document\.querySelector\('meta\[name="posted-alone"\]'\)/.test(l)));

// ---------- A note under a message comes where it can be seen ----------
const noted = { note: cut('page.js', 'function note(', '}') };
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
const ended = block('page.js', /^function actEnded\(e\) \{$/);
const endedLines = ended ? scripts.get('page.js').slice(ended[0], ended[1] + 1) : [];
check('actEnded judges no place: no keyboardAt, choice.actEnds, land or admits in it', !!ended && !endedLines.some((l) => /keyboardAt\(|choice\.(actEnds|admits|follows)\(|\bland\(/.test(l)), endedLines.filter((l) => /keyboardAt\(|choice\.|land\(/.test(l)));
const judge = block('page.js', /^function judgeEnd\(a\) \{$/);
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
const handedOut = /(?:choice|slk)\.(?:chosen|placeChosen)\(\)/;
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

// ---------- Writes: every listener's event is an act's, or passive ----------
// A write goes from inside a gated act's event (page.js, actTypes and the
// focus moves inside it) or on that act's ticket (slk.ticket, a since
// token). A listener on any other event can write nothing on its own
// (slk.post refuses it), and is one of these, each for a reason.
const passive = {
  resize: 'lays the page out again',
  scroll: 'follows where a stream is; what it asks of slk is posted alone (look, older, newest); the click guard moves its boxes with his scroll',
  wheel: 'the reader scrolling, which is no act: the click guard knows his scroll from a script\'s',
  pointermove: 'the reader is here, for the last look',
  pointercancel: 'the browser took the pointer away: a row held in a list he drags rows of (the pinned sidebar, the rules of Folded messages) is let go (dragrows.js), and nothing is sent',
  load: 'an image that loaded may move controls: the click guard measures',
  transitionend: 'a transition that ended may have moved controls: the click guard measures',
  animationend: 'an animation that ended may have moved controls: the click guard measures',
  animationstart: 'an arc that starts to turn is put in step with the others (spin.js): it moves no control and writes nothing',
  loadingdone: 'a font that loaded may move controls: the click guard measures',
  mouseleave: 'the pointer leaving a column ends its hover',
  selectionchange: 'the caret in a box, for the completion list',
  visibilitychange: 'the page going out of view saves the draft (posted alone)',
  pagehide: 'the page going away saves the draft (posted alone)',
  beforeunload: 'the page going away (stream.js): the stream that closes next is not slk stopping',
  pageshow: 'the page shown again (stream.js): it is not going away',
  dragover: 'shows where a drop would go',
  dragleave: 'stops showing where a drop would go',
  DOMContentLoaded: 'the page starting',
  commit: 'slk\'s event stream naming its last commit: the page fetches the commits and applies each in slk.watchTyping',
  error: 'slk\'s event stream down (stream.js): the notice shows, and slk.post sends nothing',
  open: 'slk\'s event stream up again (stream.js): the notice goes',
  toggle: 'a fold of the session panel opened or shut (session.js): the page keeps which, to open it again as slk redraws',
};
const gated = new Set(['keydown', 'beforeinput', 'paste', 'compositionstart', 'keypress', 'input', 'cut', 'copy', 'compositionupdate', 'compositionend', 'change', 'submit', 'click', 'keyup',
  'pointerdown', 'mousedown', 'dblclick', 'auxclick', 'contextmenu', 'pointerup', 'mouseup', 'mouseover', 'mousemove', 'drop', 'focusin', 'focusout', 'focus', 'blur']);
const pageGated = (() => {
  const src = scripts.get('page.js').join('\n');
  const kinds = src.match(/^const actKinds = \{[\s\S]*?^\};/m)?.[0] || '';
  return new Set([...kinds.matchAll(/'([a-z]+)'/g)].map((m) => m[1]).concat(src.match(/^const focusTypes = new Set\(\[([^\]]*)\]\)/m)?.[1].match(/[a-z]+/g) || []));
})();
check('the static rule\'s gated types are page.js\'s act and focus types', [...gated].every((t) => pageGated.has(t)) && [...pageGated].every((t) => gated.has(t)), { rule: [...gated].filter((t) => !pageGated.has(t)), page: [...pageGated].filter((t) => !gated.has(t)) });
const listened = [];
for (const [f, lines] of scripts) {
  lines.forEach((l, i) => {
    for (const m of l.matchAll(/addEventListener\(\s*'([a-zA-Z]+)'/g)) listened.push([`${f}:${i + 1}`, m[1]]);
    if (/addEventListener\(\s*type\b/.test(l)) {
      // for (const type of [...]) on this line or the one above it
      const loop = [l, lines[i - 1] || ''].map((x) => x.match(/for \(const type of \[([^\]]*)\]\)/)).find(Boolean);
      if (!loop) listened.push([`${f}:${i + 1}`, '(a type the rule cannot read)']);
      else for (const t of loop[1].match(/[a-zA-Z]+/g)) listened.push([`${f}:${i + 1}`, t]);
    }
  });
}
rule('every listener is on an act\'s event or a passive one with its reason',
  listened.filter(([, t]) => !gated.has(t) && !(t in passive)).map(([at, t]) => `${at}: ${t}`));

// ---------- Writes: every POST goes through the one guard ----------
// The page POSTs only where this names, each for its reason, and every
// write asks slk.mayWrite (page.js) before it goes: inside the reader's
// act, or on his act's live token or ticket. Read from the scripts
// themselves, comments out (the cuts above leave them be).
const postSites = {
  'page.js': [1, 'slk.post: every action, which asks slk.mayWrite unless slk lists its type as posted alone (postedAlone)'],
  'files.js': [1, 'a file\'s upload, only of a file add took, and add asks slk.mayWrite'],
  'jump.js': [1, 'Jump\'s search in Slack, a read'],
  'search.js': [1, 'a search of messages, a read'],
};
const fresh = (f) => code(fs.readFileSync(path.join(assets, f), 'utf8'));
const posting = [];
for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.js') || x.endsWith('.html'))) {
  fresh(f).forEach((l, i) => /method:\s*'POST'|\.open\(\s*'POST'/i.test(l) && posting.push([f, i + 1]));
}
const linesOf = (f) => posting.filter(([x]) => x === f).map(([, n]) => n);
const postFiles = new Set([...posting.map(([f]) => f), ...Object.keys(postSites)]);
rule('the page POSTs only where the rule names, as often as it names',
  [...postFiles].filter((f) => linesOf(f).length !== (postSites[f]?.[0] ?? 0)).map((f) => `${f}: POST at lines ${linesOf(f).join(', ') || 'none'}, the rule names ${postSites[f]?.[0] ?? 0}`));
const between = (f, from, to) => {
  const src = fresh(f).join('\n');
  const i = src.indexOf(from);
  const j = i < 0 ? -1 : src.indexOf(to, i);
  return j < 0 ? null : src.slice(i, j);
};
const postAsks = between('page.js', '  post(action,', "fetch('action'");
const addAsks = between('files.js', '  function add(b, files', 'queue.push(');
check('every write asks slk.mayWrite before it goes: slk.post before its fetch, and a file before it is queued for upload',
  !!postAsks?.includes('slk.mayWrite(') && !!addAsks?.includes('slk.mayWrite('), { post: !!postAsks?.includes('slk.mayWrite('), add: !!addAsks?.includes('slk.mayWrite(') });
const queued = (fresh('files.js').join('\n').match(/queue\.push\(/g) || []).length;
check('files.js queues a file for upload only in add, and again in retry, of one add took', queued === 2 && !!between('files.js', '  function retry(b, e)', 'queue.push('), { queued });

// The keys' focus comes from the state of what has the keys, never from
// what the DOM holds or shows (design v4, addendum 1, item 3): selectedEl
// asks the open top layer's row(), the list's stop, the cover's or the
// view's row (slk.overRow) and the selected message, and reads no
// element it finds by looking.
const domReads = /querySelector|closest\(|getClientRects|getBoundingClientRect|offsetParent|\.hidden\b|slk\.rows\.lists|\.children\b|innerText|textContent/;
const selBlock = block('page.js', /^function selectedEl\(/);
check('the rule below finds a focus found by looking in the DOM', domReads.test('    for (const kb of slk.rows.lists) {') && domReads.test("  const r = box.querySelector('.at');"), '');
rule('selectedEl, where the keys\' focus comes from, reads no element it finds by looking in the DOM',
  !selBlock ? ['page.js: no selectedEl'] : scripts.get('page.js').slice(selBlock[0], selBlock[1] + 1).map((l, i) => [l, i + selBlock[0] + 1]).filter(([l]) => domReads.test(l)).map(([l, n]) => `page.js:${n}: ${l.trim()}`));
// Every layer or cover with a keyboard's rows (slk.rows) gives them to
// the place by its own state, row(); slk's views give theirs through
// slk.overRow (views.js), and a field's picker through pickerAt.
rule('every script with a keyboard\'s rows (slk.rows) gives its layer or cover a row() of its own state',
  [...scripts].filter(([f, lines]) => !['page.js', 'views.js', 'complete.js'].includes(f) && lines.some((l) => /slk\.rows\(/.test(l)) && !lines.some((l) => /\brow: \(\) =>/.test(l))).map(([f]) => f));

// Where each act leaves his keys (design v4, addendum 1, item 1): every
// action slk takes from the page has a declaration in landings, and
// approved.keysIn is written in land only, which reads a declaration and
// never asks keyboardAt where the keys ended.
const goDir = path.join(assets, '..');
const wire = fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
  .flatMap((f) => [...fs.readFileSync(path.join(goDir, f), 'utf8').matchAll(/^(?:const\s+|\t)Action\w+\s*=\s*"([a-z0-9-]+)"/gm)].map((m) => m[1]));
const landBlock = block('page.js', /^const landings = \{$/);
const declared = landBlock ? scripts.get('page.js').slice(landBlock[0], landBlock[1] + 1).join('\n') : '';
const landed = new Set([...declared.matchAll(/(?:'([a-z0-9-]+)'|\b([a-z]+)):\s*'(list|channel|thread|channel\|thread|here|returns|opens a layer|stays)'/g)].map((m) => m[1] || m[2]));
check('every action slk takes from the page declares where it leaves his keys (landings), and landings names no other', wire.length > 70 && wire.every((t) => landed.has(t)) && [...landed].every((t) => wire.includes(t)),
  { missing: wire.filter((t) => !landed.has(t)), extra: [...landed].filter((t) => !wire.includes(t)), wire: wire.length });
// What his own request's commit may change of the ground is what that
// request's type declares (page.js, groundMoves, rowOf):
// every type whose landing is a ground part or 'here' has a row, no row
// names a type landings does not, and each part's rule is one of four.
const guardSrc = scripts.get('page.js').join('\n');
// pageCode is page.js with nothing cut (slk.post is one of its choke
// points).
const pageCode = code(fs.readFileSync(path.join(assets, 'page.js'), 'utf8')).join('\n');
const tables = new Function(`${guardSrc.match(/^const landings = \{[\s\S]*?^\};$/m)[0]}\n${guardSrc.match(/^const movesSame = [\s\S]*?^const groundMoves = \{[\s\S]*?^\};$/m)[0]}\n${guardSrc.match(/^const slashMoves = .*$/m)[0]}\n${guardSrc.match(/^const threadsViewMoves = .*$/m)[0]}\nreturn { landings, groundMoves, slashMoves, threadsViewMoves };`)();
const groundLanding = (l) => l.split('|').some((d) => ['list', 'channel', 'thread', 'here'].includes(d));
const needRow = Object.keys(tables.landings).filter((t) => groundLanding(tables.landings[t]));
const otherRows = [...Object.entries(tables.slashMoves), ...Object.entries(tables.threadsViewMoves)];
const rowRules = [...Object.entries(tables.groundMoves), ...otherRows].flatMap(([t, row]) => Object.entries(row).map(([p, r]) => [t, p, r]));
check('every type whose landing is a ground part has a groundMoves row (the paint guard spares nothing by default), no row is for another type (nor a slashMoves or threadsViewMoves row), and every rule is named, closed, same or slk picks, on a ground part',
  needRow.length > 30 && needRow.every((t) => tables.groundMoves[t]) && Object.keys(tables.groundMoves).every((t) => needRow.includes(t)) && otherRows.every(([t]) => tables.groundMoves[t])
    && rowRules.every(([, p, r]) => ['channel', 'thread', 'cover'].includes(p) && ['named', 'closed', 'same', 'slk picks'].includes(r)),
  { missing: needRow.filter((t) => !tables.groundMoves[t]), extra: Object.keys(tables.groundMoves).filter((t) => !needRow.includes(t)), rules: rowRules.filter(([, p, r]) => !['channel', 'thread', 'cover'].includes(p) || !['named', 'closed', 'same', 'slk picks'].includes(r)) });
// A commit of his request approves what it lands him in only where the
// request names its destination: namesPlace decides that for every type
// with a groundMoves row, and for no other.
const namesSrc = guardSrc.match(/^const namesPlace = \{[\s\S]*?^\};$/m);
const namesPlace = namesSrc ? new Function(`${namesSrc[0]}\nreturn namesPlace;`)() : {};
check('every type with a groundMoves row says in namesPlace whether it names its destination (true or false), namesPlace names no other type, and a send and a reply name none',
  Object.keys(tables.groundMoves).every((t) => typeof namesPlace[t] === 'boolean') && Object.keys(namesPlace).every((t) => tables.groundMoves[t]) && namesPlace.send === false && namesPlace.reply === false,
  { missing: Object.keys(tables.groundMoves).filter((t) => typeof namesPlace[t] !== 'boolean'), extra: Object.keys(namesPlace).filter((t) => !tables.groundMoves[t]) });
// No action on a message goes out naming no message: onAMessage, which
// slk.post refuses with an empty message, is every type whose handler in
// internal/ui (the table in threadpage_actions_fork.go) looks its message
// up, read from the handlers here, so a new one cannot be left out. The
// handlers are read from this checkout's internal/ui, whatever assets
// PAGE_TEST_ASSETS names.
const uiDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../internal/ui');
const actionNames = new Map(fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
  .flatMap((f) => [...fs.readFileSync(path.join(goDir, f), 'utf8').matchAll(/^(?:const\s+|\t)(Action\w+)\s*=\s*"([a-z0-9-]+)"/gm)].map((m) => [m[1], m[2]])));
const uiGo = fs.readdirSync(uiDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go')).map((f) => fs.readFileSync(path.join(uiDir, f), 'utf8')).join('\n');
const handlerOf = (fn) => { const i = uiGo.indexOf(`func (a *App) ${fn}(`); return i < 0 ? '' : uiGo.slice(i, uiGo.indexOf('\n}\n', i)); };
const handled = [...fs.readFileSync(path.join(uiDir, 'threadpage_actions_fork.go'), 'utf8').matchAll(/gui\.(Action\w+):\s*\{do: \(\*App\)\.(\w+)/g)];
const onMessage = handled.filter(([, , fn]) => /\bpage(Message|OwnMessage|MessageMark)\(/.test(handlerOf(fn))).map(([, c]) => actionNames.get(c));
const onABlock = scripts.get('page.js').join('\n').match(/^const onAMessage = new Set\(\[(.*)\]\);$/m);
const onA = onABlock ? [...onABlock[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]) : [];
check('onAMessage, the types slk.post refuses with no message, is every type whose handler in slk looks its message up', handled.length > 70 && onMessage.length > 10 && onMessage.every((t) => onA.includes(t)) && onA.every((t) => onMessage.includes(t)),
  { missing: onMessage.filter((t) => !onA.includes(t)), extra: onA.filter((t) => !onMessage.includes(t)), handlers: handled.length });
// A second press the page holds back is one slk would refuse: an action
// identical to one that still waits for Slack, but of a row marked again
// (threadpage_samechange_fork.go). Only a row with settle waits for
// Slack, and the page's list of the types it holds back (onceTypes:
// pending.js locks no other) is slk's rows with settle and without again.
const listOf = (name) => new Set([...(pageCode.match(new RegExp(`^const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\);$`, 'm'))?.[1] || '').matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]));
const rowOfType = new Map([...fs.readFileSync(path.join(uiDir, 'threadpage_actions_fork.go'), 'utf8').matchAll(/gui\.(Action\w+):\s*\{do: \(\*App\)\.(\w+)([^}]*)\}/g)].map(([, c, fn, rest]) => [actionNames.get(c), { settles: /settle:/.test(rest), fn }]));
const againRows = [...fs.readFileSync(path.join(uiDir, 'threadpage_actions_fork.go'), 'utf8').matchAll(/gui\.(Action\w+):\s*\{[^}]*\bagain: true[^}]*\}/g)].map((m) => actionNames.get(m[1])).sort();
const onceRows = [...rowOfType].filter(([t, r]) => r.settles && !againRows.includes(t)).map(([t]) => t).sort();
check("the page's onceTypes is slk's rows that wait for Slack and are not marked again", againRows.length >= 4 && onceRows.length >= 10 && JSON.stringify([...listOf('onceTypes')].sort()) === JSON.stringify(onceRows), { page: [...listOf('onceTypes')].sort(), slk: onceRows, again: againRows });
// A send or a reply is judged by the box whose text it sends (page.js,
// retargeted), never by where the cursor is: its Send button may have it.
// Each script that posts one names that field (an edit names its own),
// and the Claude Code panel's send names its box for a prompt and for an
// answer typed in it (session.js, send's from).
const textPosts = [...scripts.keys()].filter((f) => f.endsWith('.js')).flatMap((file) => [...fs.readFileSync(path.join(assets, file), 'utf8').matchAll(/slk\.post\(\{\s*type: ('send'|'reply'|'edit'|o\.type),[\s\S]*?\}(, \{[^}]*\})?\);/g)].map((m) => ({ file, type: m[1], opts: m[2] || '' })));
const sessionSrc = scripts.get('session.js').join('\n');
check('every send, reply and edit names the field whose text it sends, the Claude Code panel\'s prompt and typed answer name its box, and slk.post asks whether slk changed where that box sends of that field, not of the cursor',
  textPosts.length >= 2 && textPosts.every((p) => /\bfield: area\b/.test(p.opts))
    && /slk\.post\(\{ type, id, [^\n]*\}, \{ on, field: from \}\);/.test(sessionSrc) && /send\('answer-session', [^\n]*, null, null, field\);/.test(sessionSrc) && /send\('send-to-session', [^\n]*, null, field\);/.test(sessionSrc)
    && /^ {4}if \(sendTypes\.has\(action\.type\) && field && retargeted\.has\(field\)\) \{$/m.test(pageSrc) && (pageSrc.match(/retargeted\.has\(/g) || []).length === 1,
  textPosts);
check('slk.post refuses an action on a message that names no message before anything else', /^ {2}post\(action, [^\n]*\n {4}if \(onAMessage\.has\(action\.type\) && !shownMessage\(action\)\) \{\n {6}return Promise\.resolve\(\{ status: 0,/m.test(fs.readFileSync(path.join(assets, 'page.js'), 'utf8')), '');
// No action goes to slk around that lookup: slk.post's fetch is the one
// request to the action endpoint in the page's scripts (an upload goes to
// its own endpoint).
const actionFetches = [...scripts.keys()].flatMap((f) => fresh(f).map((l, i) => [f, i + 1, l]).filter(([, , l]) => /fetch\(\s*['"`]action\b|\.open\([^)]*['"`]action\b|sendBeacon\(/.test(l)));
// slk.post's lines: from its head to the next member of slk at its indent.
const pageLines = fresh('page.js');
const postAt = pageLines.findIndex((l) => /^ {2}post\(action, /.test(l));
const postFn = postAt < 0 ? null : [postAt, postAt + pageLines.slice(postAt + 1).findIndex((l) => /^ {2}[\w$]+[(:]/.test(l))];
check('no action reaches slk but through slk.post, so none goes around its message lookup', actionFetches.length === 1 && actionFetches[0][0] === 'page.js' && !!postFn && actionFetches[0][1] - 1 >= postFn[0] && actionFetches[0][1] - 1 <= postFn[1], actionFetches.map(([f, n, l]) => `${f}:${n} ${l.trim()}`));
const landFn = block('page.js', /^ {2}const land = \(place, decl\) => \{$/);
const landLines = landFn ? scripts.get('page.js').slice(landFn[0], landFn[1] + 1) : [];
check('land, the one writer of approved.keysIn, takes the part from a declaration and never asks keyboardAt', landFn && !landLines.some((l) => /keyboardAt\(/.test(l)), landLines);
// (slk.keysIn, the read-only hook for the checks, is a function that
// reads it.)
rule('nothing but land writes approved.keysIn',
  find(/\bkeysIn\s*:(?!:)|\.keysIn\s*=(?!=)|\[['"]keysIn['"]\]\s*=(?!=)/).filter((l) => { const n = Number(l.split(':')[1]) - 1; return !(l.startsWith('page.js:') && landFn && n >= landFn[0] && n <= landFn[1]) && !/^page\.js:\d+: slk\.keysIn = \(\) => choice\.approved\(\)\.keysIn \|\| null;$/.test(l); }));
check('W2 lands where its request\'s declaration says (landings), not where the keys ended', /land\(place, landings\[sent\.type\]/.test(scripts.get('page.js').join('\n')), '');
// land's callers, in page order, each with what it lands: his act's
// declaration (landNow), the ground the window's width moved his keys to
// (landUnder), the place a new tab opens on, the ground a reload puts
// them back in, W1 its act's declaration (declaredBy; under a layer that
// did not take the cursor, the ground field or control that has it), W2 its request's
// (landings), W3 the ground he looked at in the terminal, W4 the ground
// part his keys are in when the choice follows them, W9 the ground part his keys stay in when the
// app's answer to his press took its button, W8 the ground the page gave
// the cursor back to after a refused press. A caller more or less (W5
// and W6 land nothing), or one that lands something else, fails here.
const landCalls = [
  'if (chosen && isApproved(place)) land(place, decl);',
  "if (chosen && isApproved(g) && (back || !JSON.parse(approved.keysIn?.focus || '{}').field)) land(g, columnOfPart(g.focus.part));",
  'land(place, columnOfPart(place.focus.part));',
  'if (k && g && k.part === g.part && k.target === g.target) land(place, columnOfPart(g.part));',
  'if (isApproved(at)) land(at, decl);',
  'if (namesPlace[type] && isApproved(place)) land(place, landings[type]);',
  "land(place, landings[sent.type] === 'here' ? sent.from : landings[sent.type] || '');",
  'if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));',
  'if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));',
  'land(place, columnOfPart(part));',
  'if (groundPart(place.focus.part)) land(place, columnOfPart(place.focus.part));',
];
const landCalled = scripts.get('page.js').map((l) => l.trim()).filter((l) => /(?<![\w.])land\(/.test(l) && !/^const land = /.test(l));
check('land is called from its eleven callers only, each with what it lands', JSON.stringify(landCalled) === JSON.stringify(landCalls), landCalled);
// Every layer has a noun in layerKinds (page.js), which the page's name
// of a place says: none is named "a layer with no name".
const kindsBlock = block('page.js', /^const layerKinds = \{$/);
const kinds = new Set(kindsBlock ? [...scripts.get('page.js').slice(kindsBlock[0], kindsBlock[1] + 1).join('\n').matchAll(/(?:'([a-z-]+)'|\b([a-z]+)):\s*'/g)].map((m) => m[1] || m[2]) : []);
const layerNames = [...scripts].flatMap(([f, lines]) => [...lines.join('\n').matchAll(/slk\.layer\(\{\s*name: '([a-z-]+)'/g)].map((m) => [f, m[1]]));
check('every layer has a noun (layerKinds)', layerNames.length >= 15 && layerNames.every(([, n]) => kinds.has(n)), layerNames.filter(([, n]) => !kinds.has(n)));
// Every kind of layer and question there is, as the scripts register
// them.
const allLayerKinds = [...new Set([...scripts].flatMap(([, lines]) => [...lines.join('\n').matchAll(/slk\.layer\(\{\s*name: '([a-z-]+)'|slk\.ask\.kind\('([a-z-]+)'/g)].map((m) => m[1] || m[2])))];
const gateText = scripts.get('page.js').join('\n');
// outsidePress (page.js) says, for every kind of layer and question there
// is, what his press outside the top layer does, one of three; the
// page's one pointerdown listener for it does it, actEnded reads it for
// a question closed before the press; none says the layer stays while
// the cursor leaves.
const outsideBlock = block('page.js', /^const outsidePress = \{$/);
const outsideText = outsideBlock ? scripts.get('page.js').slice(outsideBlock[0] + 1, outsideBlock[1]).join('\n') : '';
const outsideEntries = [...outsideText.matchAll(/(?:'([a-z-]+)'|\b([a-z]+)):\s*'([a-z ]+)'/g)].map((m) => [m[1] || m[2], m[3]]);
const outsideValues = ['closes it', 'closes it and acts', 'keeps the cursor'];
check('outsidePress names every kind of layer and question once, each with one of its three outcomes, read by one listener and actEnded',
  allLayerKinds.length >= 25 && allLayerKinds.every((n) => outsideEntries.filter(([k]) => k === n).length === 1) && outsideEntries.length === allLayerKinds.length && outsideEntries.every(([, v]) => outsideValues.includes(v))
  && (gateText.match(/outsidePress\[/g) || []).length === 2 && /^ {2}const does = outsidePress\[t\.name\];$/m.test(gateText),
  { missing: allLayerKinds.filter((n) => !outsideEntries.some(([k]) => k === n)), extra: outsideEntries.filter(([n, v]) => !allLayerKinds.includes(n) || !outsideValues.includes(v)) });
// declaredBy reads the act (its declaration, where it started, the
// field it left), never where the keys ended.
const declFn = block('page.js', /^function declaredBy\(a, place\) \{$/);
rule('declaredBy reads the act, never keyboardAt', !declFn ? ['page.js: no declaredBy'] : scripts.get('page.js').slice(declFn[0], declFn[1] + 1).map((l, i) => [l, i + declFn[0] + 1]).filter(([l]) => /keyboardAt\(/.test(l)).map(([l, n]) => `page.js:${n}: ${l.trim()}`));

// N5: a part's name reaches his eyes only through nameOfPart, the one
// function that finishes its name line against the record's map (page.js,
// nameRecord): boxNow calls it once, for the place a box sends to, in the
// one sentence the page says with a name in it (the send guard's), and
// the record keys the focus line only together with its part's name line.
const at = (re) => scripts.get('page.js').map((l, i) => [l.trim(), i + 1]).filter(([l]) => re.test(l));
const nameFn = block('page.js', /^function nameOfPart\(target, e, focus, focusKey, okTeam = ''\) \{$/);
const boxNowFn = block('page.js', /^function boxNow\(field\) \{$/);
const inside = (b, n) => !!b && n - 1 >= b[0] && n - 1 <= b[1];
const calls = at(/(?<![\w.])nameOfPart\(/).filter(([l]) => !l.startsWith('function '));
const shown = at(/nameRecord\.shown\(/);
const pairShown = 'nameRecord.shown(text, key, `${text}\\n${focusText(f)}`, `${key}\\n${focusKey}`);';
check('a part\'s name reaches his eyes only through nameOfPart: boxNow calls it for the place a box sends to, and nothing else does',
  !!nameFn && calls.length === 1 && calls.every(([, n]) => inside(boxNowFn, n)) && (pageCode.match(/(?<![\w.])boxNow\(/g) || []).length === 2, { calls });
// The backstop: before a line is shown, nameOfPart asks the record whose
// it is, and whose its pair with the focus line is, and climbs while
// either is another place's (another focus of the same target, not a
// message, is no other place: no rung of the target's tells it apart).
const nameBody = nameFn ? scripts.get('page.js').slice(nameFn[0], nameFn[1] + 1).map((l) => l.trim()) : [];
check('the backstop: nameOfPart shows a line only when the record has it, and its pair with the focus line, for no other place, and climbs otherwise',
  nameBody.includes('const owner = nameRecord.lineOwner(text);')
    && nameBody.includes("const ownPair = pairOwner?.split('\\n')[0] === key && !f?.msg;")
    && nameBody.includes('if ((!owner || owner === key) && (!pairOwner || pairOwner === `${key}\\n${focusKey}` || ownPair)) {')
    && nameBody.includes('const up = nextRung(kind, me, on);') && nameBody.includes('on = up;'), nameBody.filter((l) => /Owner|nextRung|on = up/.test(l)));
const asked = at(/nameRecord\.pairOwner\(/);
check('the record maps a shown line only in nameOfPart, and the focus line only with its part\'s name line',
  shown.length >= 1 && shown.every(([l, n]) => inside(nameFn, n) && l === pairShown)
    && asked.length === 1 && inside(nameFn, asked[0][1]) && asked[0][0] === 'const pairOwner = nameRecord.pairOwner(`${text}\\n${focusText(f)}`);', { shown, asked });


// A modifier alone has one test, modifierAlone (page.js), whose gate
// stops its keydown and keyup before any listener: no other script names
// a modifier key, so no handler keeps a list of its own that could miss
// one (Fn, AltGraph).
// The UI Events list of modifier key values (w3.org/TR/uievents-key,
// "Modifier Keys"), and OS, Firefox's old name for Meta.
const uiEventsModifiers = ['Alt', 'AltGraph', 'CapsLock', 'Control', 'Fn', 'FnLock', 'Hyper', 'Meta', 'NumLock', 'OS', 'ScrollLock', 'Shift', 'Super', 'Symbol', 'SymbolLock'];
const modLine = scripts.get('page.js').find((l) => /^const modifierKeys = new Set\(/.test(l)) || '';
const modNow = [...modLine.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
check('modifierKeys (page.js) is the UI Events list of modifier keys', JSON.stringify([...modNow].sort()) === JSON.stringify([...uiEventsModifiers].sort()), { missing: uiEventsModifiers.filter((k) => !modNow.includes(k)), extra: modNow.filter((k) => !uiEventsModifiers.includes(k)) });
rule('no list of modifier names but modifierKeys (page.js)', [...scripts].flatMap(([f, lines]) => lines.map((l, i) => [l, i + 1]).filter(([l]) => new RegExp(`'(${uiEventsModifiers.join('|')})'`).test(l) && !(f === 'page.js' && /^const modifierKeys = new Set\(/.test(l))).map(([l, n]) => `${f}:${n}: ${l.trim()}`)));
// Every layer draws something (el) or says it draws nothing
// (drawsNothing), never both: page.js placeIn and lib's keepsLayerRule
// pass over a layer with no el only when it says so.
const layerSpecs = [];
for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.js')).sort()) {
  const text = code(fs.readFileSync(path.join(assets, f), 'utf8')).join('\n');
  for (const m of text.matchAll(/slk\.layer\(\{/g)) {
    let depth = 0;
    let end = m.index + 'slk.layer('.length;
    for (; end < text.length; end++) {
      if ('{(['.includes(text[end])) depth++;
      else if ('})]'.includes(text[end]) && --depth === 0) break;
    }
    const spec = text.slice(m.index, end + 1);
    layerSpecs.push({ at: `${f}:${text.slice(0, m.index).split('\n').length}`, name: spec.match(/name: '([^']+)'/)?.[1] || '(each question)', menu: /\brank: slk\.rank\.menu\b|\.\.\.menuLayer\(/.test(spec), el: /[{,\s]el: /.test(spec), nothing: /\bdrawsNothing: true\b/.test(spec), nullEl: /\bel: \(\) => null\b/.test(spec) });
  }
}
// A layer is named with a string where it registers, its name first:
// the tables above (layerKinds, outsidePress) are held to the
// names read there, and a name put together as the script runs is read
// by none of them (the sidebar's five menus were once `pinned-${name}`:
// no row of outsidePress, so a press outside one closed nothing). The
// questions are the one layer with no name of its own: slk.ask.kind
// names each kind, read above.
const unread = layerSpecs.filter((l) => (l.name === '(each question)' ? !l.at.startsWith('ask.js:') : !allLayerKinds.includes(l.name)));
check('every layer is named with a string where it registers, its name first, so the page\'s tables of layer kinds are held to it (a question is named by slk.ask.kind)',
  layerSpecs.filter((l) => l.name === '(each question)').length === 1 && !unread.length, unread);
// What a script draws over the page, it appends to the body: each such
// element is what a layer draws, so the page's one rule for a press
// outside it holds (outsidePress), or is named here as no layer, with
// why. A new one fails until it is a row: a new menu cannot be left out
// of the rule. Not covered: a popup a script draws inside a column (More
// and the emoji picker are layers; nothing holds the next one to it).
const overPage = {
  'allkeys.js: shade': ['all-keys'], 'forms.js: shade': ['form'], 'forward.js: shade': ['forward', 'forward-ask'], 'header.js: menu.el': ['commands'],
  'jump.js: shade': ['jump'], 'marks.js: shade': ['marks-list'], 'palette.js: shade': ['palette'], 'people.js: shade': ['profile', 'new-message'],
  'pinned.js: el': ['pinned-snooze', 'pinned-row', 'pinned-sessions', 'pinned-groups', 'pinned-group'], 'pinned.js: fieldEl': ['pinned-field'],
  'pinnedtitle.js: box': ['pinned-rename'], 'presence.js: menu': ['presence'], 'session.js: menu': ['session-option'], 'settings.js: shade': ['settings', 'settings-remove'], 'folddialog.js: shade': ['fold-rule'], 'foldall.js: shade': ['fold-all'], 'foldlist.js: pop': ['fold-list'], 'shortcuts.js: shade': ['shortcuts'],
  'viewer.js: view': ['viewer'], 'workspaces.js: menu': ['workspaces'],
  'complete.js: pop': "no layer: a box's completion list is its field's own, open only while the box has the cursor, and closes as the cursor leaves the box or on a press outside it and the box",
  'page.js: toastStack': 'no layer: a toast takes no keys and goes by itself, or by its own close button',
  'dragrows.js: el': 'no layer: a drag\'s drop line and chip show only while the mouse button holds a row, take no press and no key, and go when the drag ends',
  'stream.js: notice': 'no layer: the line that says slk is not answering has no control and goes when slk answers',
};
const drawnOver = [...scripts].filter(([f]) => f.endsWith('.js')).flatMap(([f, lines]) => [...lines.join('\n').matchAll(/document\.body\.(?:append|prepend|appendChild)\(([\w.]+)/g)].map((m) => `${f}: ${m[1]}`));
check('what a script draws over the page (it appends it to the body) is a layer\'s, or is named as no layer with why (overPage)',
  drawnOver.length >= 15 && drawnOver.every((d) => overPage[d]) && Object.keys(overPage).every((d) => drawnOver.includes(d))
  && Object.values(overPage).every((v) => (Array.isArray(v) ? v.every((n) => allLayerKinds.includes(n)) : /^no layer: ./.test(v))),
  { notNamed: drawnOver.filter((d) => !overPage[d]), gone: Object.keys(overPage).filter((d) => !drawnOver.includes(d)), noSuchLayer: Object.entries(overPage).filter(([, v]) => Array.isArray(v) && !v.every((n) => allLayerKinds.includes(n))).map(([d]) => d) });
const drawsNothing = layerSpecs.filter((l) => l.nothing).map((l) => l.name);
check(`every layer has an el or says it draws nothing (drawsNothing), never both and never an el of null (${layerSpecs.length} layers; draws nothing: ${drawsNothing.join(', ') || 'none'})`,
  layerSpecs.length >= 18 && layerSpecs.every((l) => l.el !== l.nothing && !l.nullEl), layerSpecs.filter((l) => l.el === l.nothing || l.nullEl));
// ---------- a kind of control looks one way ----------
// A menu is one kind of control: a card of rows, the same card and the
// same row whichever script opens it. Its look is written where each
// menu's stylesheet is (three places), so the rule is on what they say:
// controlKinds names what every member declares in the default look
// (the t3 look), and each menu is a member by its layer's name with the
// selectors of its card, its row, the row under the pointer and the row
// the keys are on. A layer of the menus' rank that is no card of rows
// says so (notMenus), so a new menu cannot be left out; a member that
// lacks a declaration, or has one the kind rules out, fails with what to
// write, unless a row of kindsKnown names it with what the reader sees
// and what its fix waits for. A rule for a size of window (@media) is
// not read: it is that size's own.
{
  const controlKinds = {
    menu: {
      card: ['background: var(--float)', 'border: 1px solid var(--line-strong)', 'border-radius: 12px', 'box-shadow: var(--pop-shadow)'],
      row: ['border-radius: 8px', ['min-height: 32px', 'height: 32px'], { not: /^height: (?!32px$)/, says: 'a height other than 32px' }],
      hover: ['background: var(--hover)'],
      at: ['background: var(--sel)'],
    },
  };
  const pinned = { card: '.pn-menu', row: '.pn-menu .pn-ri', hover: '.pn-menu .pn-ri:hover', at: '.pn-menu .at' };
  const menus = {
    more: { card: '#more-menu', row: '.more-row', hover: '.more-row:hover', at: '.more-row.at' },
    commands: { card: '.cmd-menu', row: '.cmd-item', hover: '.cmd-item:hover', at: '.cmd-item.at' },
    workspaces: { card: '.ws-menu', row: '.wsrow', hover: '.wsrow:hover', at: '.wsrow.at' },
    presence: { card: '.me-menu', row: '.me-row', hover: '.me-row:hover', at: '.me-row.at' },
    'pinned-snooze': { ...pinned, row: '.pn-menu .pn-si', hover: '.pn-menu .pn-si:hover' }, 'pinned-row': pinned, 'pinned-sessions': pinned, 'pinned-groups': pinned, 'pinned-group': pinned,
    'session-option': { card: '.sp-menu', row: '.sp-menu .sp-oi', hover: '.sp-menu .sp-oi:hover', at: '.sp-menu .sp-oi.at' },
    'fold-list': { card: '.fl-pop', row: '.fl-row', hover: '.fl-row:hover', at: '.fl-row.at' },
  };
  const notMenus = {
    'command-line': 'a field in the key line; its list is names in a wrap, no rows',
    'list-filter': 'a field over the list',
    'pinned-field': 'a field for a group\'s name or icon',
    'pinned-rename': 'a field on the title it renames',
    react: 'the emoji picker: a grid of emoji under a field',
  };
  const kindsKnown = [];
  // t3 is every rule of the stylesheets that holds in the t3 look alone:
  // [selector, its declarations], a rule inside a [data-look="t3"] block
  // or one whose selector starts with it.
  const t3 = [];
  for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.css')).sort()) {
    const text = fs.readFileSync(path.join(assets, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const open = [];
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '{') {
        open.push(text.slice(from, i).split(';').pop().trim());
        from = i + 1;
      } else if (text[i] === '}') {
        const sel = open.pop();
        const look = '[data-look="t3"]';
        if ((open.includes(look) || sel.startsWith(`${look} `)) && !open.some((o) => o.startsWith('@media'))) for (const one of sel.split(',')) t3.push([one.trim().replace(`${look} `, ''), text.slice(from, i).split(';').map((d) => d.trim().replace(/\s+/g, ' ')).filter((d) => d && !d.includes('{'))]);
        from = i + 1;
      }
    }
  }
  const lacks = (members, rules) => Object.entries(members).flatMap(([name, m]) => Object.entries(controlKinds.menu).flatMap(([part, needs]) => {
    const says = rules.filter(([sel]) => sel === m[part]).flatMap(([, d]) => d);
    return needs.flatMap((n) => {
      if (n.not) return says.filter((d) => n.not.test(d)).map((d) => `${name}: ${m[part]} has ${n.says} in the t3 look: "${d}" (controlKinds.menu.${part})`);
      return [].concat(n).some((d) => says.includes(d)) ? [] : [`${name}: ${m[part]} lacks "${[].concat(n).join('" or "')}" in the t3 look (controlKinds.menu.${part})`];
    });
  }));
  const rankMenu = layerSpecs.filter((l) => l.menu).map((l) => l.name);
  const found = [...new Set(lacks(menus, t3))];
  rule('every layer of the menus\' rank is a menu of controlKinds (static.mjs) or says why it is no card of rows (notMenus)',
    [...rankMenu.filter((n) => !menus[n] && !notMenus[n]).map((n) => `${n}: in neither`), ...[...Object.keys(menus), ...Object.keys(notMenus)].filter((n) => !rankMenu.includes(n)).map((n) => `${n}: no layer of the menus' rank has this name`)]);
  rule('a menu\'s card, its row, the row under the pointer and the row the keys are on declare what every menu does (controlKinds.menu, static.mjs): write the declaration in the menu\'s stylesheet, in the t3 look',
    [...found.filter((b) => !kindsKnown.some((k) => k.breach === b)), ...kindsKnown.filter((k) => !found.includes(k.breach)).map((k) => `no menu has the known breach "${k.breach}" any more: take its row out of kindsKnown`)]);
  const own = lacks({ x: { card: '.x-menu', row: '.x-row', hover: '.x-row:hover', at: '.x-row.at' } }, [['.x-menu', controlKinds.menu.card.slice(1)], ['.x-row', ['border-radius: 8px', 'height: 32px', 'height: 30px']], ['.x-row:hover', ['background: var(--hover)']], ['.x-row.at', ['background: var(--sel)']]]);
  check(`the menus' rule reads the t3 look's rules (${t3.length}) and fails a card that lacks a declaration and a row with a second height, and nothing else of a menu that has the rest`,
    t3.length >= 1000 && own.length === 2 && /lacks "background: var\(--float\)"/.test(own[0]) && /has a height other than 32px in the t3 look: "height: 30px"/.test(own[1]), own);
}
const libText = fs.readFileSync(new URL('./lib.mjs', import.meta.url), 'utf8');
check('placeIn and lib\'s keepsLayerRule pass over a layer with no el only when it says it draws nothing',
  /^function placeIn\(t\) \{\n {2}if \(!t \|\| t\.drawsNothing\) return null;\n {2}const el = t\.el\(\);\n/m.test(fs.readFileSync(path.join(assets, 'page.js'), 'utf8'))
  && /if \(t\.drawsNothing\) \{[\s\S]*?\n {6}\}\n {6}const el = t\.el\?\.\(\);\n {6}if \(!el\) return open \+ /.test(libText), '');
check('the gate stops a modifier alone before any listener', /^function gate\(e\) \{\n {2}if \(!trusted\(e\)\) return;\n {2}if \(modifierAlone\(e\)\) \{\n {4}e\.stopImmediatePropagation\(\);\n {4}return;\n {2}\}$/m.test(scripts.get('page.js').join('\n')), '');
// The keep (page.js, keepPlace) is the one keeper of a stream's place.
// The browser's scroll anchoring is off in every stream, in the
// stylesheet, and nothing turns it on again. Every write of a scrollTop
// is one of the writers named here, each with its reason: a new one fails
// until it is named, and a named one the scripts no longer have fails as
// stale. The same for the calls of slk.keepScroll, the page's write that
// says the scroll is its own.
const anchorRules = fs.readdirSync(assets).filter((f) => f.endsWith('.css')).sort()
  .flatMap((f) => fs.readFileSync(path.join(assets, f), 'utf8').split('\n').map((l, i) => [f, i + 1, l]).filter(([, , l]) => /overflow-anchor/.test(l)).map(([f, n, l]) => `${f}:${n}: ${l.trim()}`));
check("every stream's scroll anchoring is off in the stylesheet (.stream), and no other rule names it", anchorRules.length === 1 && /^page\.css:\d+: \.stream \{[^}]*overflow-anchor: none;/.test(anchorRules[0]), anchorRules);
// One box that is no stream names it from script: the Claude Code panel's
// transcript, whose place the browser keeps through a draw that finds
// him above its end and the panel alone keeps through one that finds it
// at its end (session.js, anchoring: a glide to a new line needs the line
// to leave the transcript short of its end, and Chrome's anchoring took
// it there by itself).
const anchorSetter = "session.js: const anchoring = (end) => { if ((talk.style.overflowAnchor === 'none') !== end) talk.style.overflowAnchor = end ? 'none' : ''; };";
const anchorSets = fs.readdirSync(assets).filter((f) => f.endsWith('.js')).sort()
  .flatMap((f) => fresh(f).map((l) => l.trim()).filter((l) => /overflowAnchor|overflow-anchor/.test(l)).map((l) => `${f}: ${l}`));
rule("no script sets scroll anchoring (overflowAnchor, overflow-anchor) but the Claude Code panel, for its transcript at its end", JSON.stringify(anchorSets) === JSON.stringify([anchorSetter]) ? [] : anchorSets.length ? anchorSets : ['session.js no longer sets it: take anchorSetter out']);
// Every rule that lets a box scroll is a row of the scrollers' table
// (scrollers/table.mjs), with its gain cells in still-scrollers.mjs or
// why it needs none, and every row is such a rule; no script makes a box
// scroll.
const scrollRules = fs.readdirSync(assets).filter((f) => f.endsWith('.css')).sort()
  .flatMap((f) => [...fs.readFileSync(path.join(assets, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(^|;)\s*overflow(-[xy])?\s*:[^;]*\b(auto|scroll)\b/.test(body)).map(([, sel]) => `${f} ${sel.trim()}`));
const scrollRows = scrollers.map((r) => `${r.css} ${r.rule}`);
check('every rule that lets a box scroll is a row of the scrollers\' table, and every row is one', scrollRules.length === new Set(scrollRules).size && scrollRules.every((r) => scrollRows.includes(r)) && scrollRows.every((r) => scrollRules.includes(r)), { notInTable: scrollRules.filter((r) => !scrollRows.includes(r)), noSuchRule: scrollRows.filter((r) => !scrollRules.includes(r)) });
check('each row of the scrollers\' table has its gain cells or why it needs none', scrollers.every((r) => !!r.cells?.length !== !!r.none), scrollers.filter((r) => !!r.cells?.length === !!r.none));
// A rule makes a box of the chain fixed or sticky when the last compound
// of one of its selectors has that box's selector among its simple
// selectors (.stream, not .stream-in; body as a tag).
const pinRules = fs.readdirSync(assets).filter((f) => f.endsWith('.css')).sort()
  .flatMap((f) => [...fs.readFileSync(path.join(assets, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(^|;)\s*position\s*:\s*(fixed|sticky)\b/.test(body)).map(([, sel]) => [f, sel.trim()]));
const holds = (sel, box) => sel.split(',').some((s) => {
  const last = s.trim().split(/\s*[>+~]\s*|\s+/).at(-1);
  return (last.replace(/::?[\w-]+(\([^)]*\))?/g, '').match(/[.#]?[\w-]+|\[[^\]]*\]/g) || []).includes(box);
});
const pinnedAbove = scrollers.filter((r) => r.above).flatMap((r) => r.above.flatMap((box) => pinRules.filter(([, sel]) => holds(sel, box)).map(([f, sel]) => `${r.css} ${r.rule}: ${box} by ${f} ${sel}`)));
check("a scroller's row that says no fixed or sticky box holds it names every box from it up to the page, and no rule of the stylesheets makes one of them fixed or sticky", scrollers.every((r) => !r.above || (r.above.at(-1) === 'body' && r.none)) && !pinnedAbove.length, { pinnedAbove, rows: scrollers.filter((r) => r.above).map((r) => r.rule) });
// Every text box the page's code makes is a row of the boxes' table
// (boxes/table.mjs): a message box, which box-contract.mjs holds to every
// row of its contract, or another text box with why the rows are not its.
// A text box is made by a <textarea (a script's, the markup's, or a Go
// file's that writes the page's HTML), a textarea element a script
// creates, a contenteditable, or a call of makeBox (box.js).
{
  const makes = /<textarea\b|createElement\(\s*['"`]textarea|\bmake\(\s*['"`]textarea|(?<!function )\bmakeBox\(|\bcontenteditable\s*=|\.contentEditable\s*=(?!=)/;
  const sites = [];
  for (const [f, lines] of scripts) lines.forEach((l, i) => makes.test(l) && sites.push({ file: f, n: i + 1, line: l }));
  const goDir = path.join(assets, '..');
  for (const f of fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go')).sort()) {
    fs.readFileSync(path.join(goDir, f), 'utf8').split('\n').forEach((l, i) => makes.test(l) && sites.push({ file: `../${f}`, n: i + 1, line: l }));
  }
  const made = [...messageBoxes.map((b) => [b.name, b.made]), ...otherTextBoxes.map((b) => [b.field, b.made])]
    .flatMap(([name, list]) => list.map((m) => ({ name, file: m.slice(0, m.indexOf(' ')), text: m.slice(m.indexOf(' ') + 1) })));
  const rowsOf = (s) => made.filter((r) => r.file === s.file && s.line.includes(r.text));
  rule('every text box the page\'s code makes is a row of the boxes\' table (tools/pagetest/boxes/table.mjs): add a message box to messageBoxes with the line that makes it (made), and box-contract.mjs holds it to every row; add any other text box to otherTextBoxes with why', [
    ...sites.filter((s) => rowsOf(s).length !== 1).map((s) => `${s.file}:${s.n}: ${s.line.trim().slice(0, 90)}: ${rowsOf(s).length ? 'more than one row names it' : 'no row names it'}`),
    ...made.filter((r) => !sites.some((s) => s.file === r.file && s.line.includes(r.text))).map((r) => `the row ${r.name}: no line of ${r.file} makes a text box with "${r.text}"`),
  ]);
  check('the rule above finds a text box made each way', ['<textarea rows="1">', "document.createElement('textarea')", "make('textarea', 'x')", 'const b = makeBox(dock, {', 'el.contentEditable = true;', '<div contenteditable="true">'].every((l) => makes.test(l)) && !makes.test('function makeBox(dock, o) {') && !makes.test("if (t.isContentEditable) return;"), '');
}
rule('no script makes a box scroll (an overflow of auto or scroll)', find(/\.overflow[XY]?\s*=(?!=)|setProperty\(\s*['"`]overflow|overflow(-[xy])?\s*:[^;'"`]*\b(auto|scroll)\b/));
// One routine sets the height of a box he writes in: slk.fitToText
// (page.js), the height of its text up to its stylesheet's max-height.
// Every other line of a script that sets an element's height is a row of
// heightWriters, with why it is no fit of its own: by its file and the
// line itself (line) where the element is a box he writes in, so another
// height set on the same box still fails, or by the element it sets
// (sets, the words before .height) where it is no such box.
{
  const heightWriters = [
    { file: 'box.js', line: "area.style.height = '';", why: "the message box showing a draft gives its height back to its stylesheet, whose one line is a draft's row" },
    { file: 'richview.js', sets: 'layer.style', why: "the layer a box draws its text on: no box he writes in, it takes the height slk.fitToText gave its textarea (2px more while the text ends in an open code block, for the well under the last row)" },
  ];
  const sets = /([\w.$[\]]+\.style)\.(?:height\s*=(?!=)|setProperty\(\s*['"`]height['"`])/;
  const fit = block('page.js', /^slk\.fitToText = \(area, room = null\) => \{$/);
  const sites = [];
  for (const [f, lines] of scripts) lines.forEach((l, i) => sets.test(l) && !(f === 'page.js' && fit && i >= fit[0] && i <= fit[1]) && sites.push({ file: f, n: i + 1, line: l.trim(), sets: l.match(sets)[1] }));
  const names = (r, x) => r.file === x.file && (r.line ? r.line === x.line : r.sets === x.sets);
  const words = (r) => `${r.file} ${r.line ? `"${r.line}"` : r.sets}`;
  const breaches = (rows, found) => [
    ...(fit ? [] : ['page.js: no slk.fitToText = (area, room = null) => {']),
    ...found.filter((x) => !rows.some((r) => names(r, x))).map((x) => `${x.file}:${x.n}: ${x.line.slice(0, 90)}: no row names it`),
    ...rows.filter((r) => !found.some((x) => names(r, x))).map((r) => `the row ${words(r)}: no such line now: take the row out`),
    ...rows.filter((r) => !r.line === !r.sets || !r.why).map((r) => `the row ${words(r)}: give it line or sets, one of them, and why`),
  ];
  rule('a box he writes in gets its height from slk.fitToText (page.js) and from nowhere else: call slk.fitToText(area) after its text or its width changes, and set no height beside it; a height that is no box\'s gets a row of heightWriters (static.mjs) with why', breaches(heightWriters, sites));
  // The rule's own check: a fit written beside the one routine fails it
  // though its box has a row for another line, and so does a row no line
  // has.
  const own = { file: 'box.js', n: 1, line: 'area.style.height = `${area.scrollHeight}px`;', sets: 'area.style' };
  check('the height rule fails on a second height set on a box that has a row, and on a row no line has', breaches(heightWriters, [...sites, own]).length === 1 && breaches([...heightWriters, { file: 'edit.js', sets: 'area.style', why: 'x' }], sites).length === 1, { second: breaches(heightWriters, [...sites, own]), stale: breaches([...heightWriters, { file: 'edit.js', sets: 'area.style', why: 'x' }], sites) });
}
// One routine puts a layer on screen: slk.placeLayer (target.js), for a
// message's layer and for one opened from a control. A line of a script
// that sets where an element is (its left, top, right, bottom, inset or
// transform, or its whole style) is in target.js, or is a row of the
// placers' table (placers/table.mjs): what places no layer, with why, and
// the layers that still place themselves, each with what its fold waits
// for.
{
  const places = /([\w.$\]\[]+)\.style\.(?:left|top|right|bottom|inset\w*|transform|translate|cssText)\s*=(?!=)|([\w.$\]\[]+)\.style\.setProperty\(\s*['"`](?:left|top|right|bottom|inset[\w-]*|transform|translate)['"`]|([\w.$\]\[]+)\.setAttribute\(\s*['"`]style['"`]/;
  const sites = [];
  for (const [f, lines] of scripts) {
    if (f === 'target.js') continue;
    lines.forEach((l, i) => {
      const m = places.exec(l);
      if (m) sites.push({ file: f, n: i + 1, sets: `${m[1] || m[2] || m[3]}.style`, line: l });
    });
  }
  const rowOf = (s) => placers.filter((r) => r.file === s.file && r.sets === s.sets);
  rule('a script puts a layer on screen through slk.placeLayer (target.js) and sets no element\'s left, top, right or bottom itself: place a new layer with slk.placeLayer(layer, { beside: the control it opens from }), or add what places no layer to tools/pagetest/placers/table.mjs with why (none)', [
    ...sites.filter((s) => rowOf(s).length !== 1).map((s) => `${s.file}:${s.n}: ${s.line.trim().slice(0, 90)}: ${rowOf(s).length ? 'more than one row names it' : 'no row names it'}`),
    ...placers.filter((r) => !sites.some((s) => s.file === r.file && s.sets === r.sets)).map((r) => `the row ${r.file} ${r.sets}: no line of ${r.file} sets it now: take the row out`),
    ...placers.filter((r) => !!r.none === !!r.known).map((r) => `the row ${r.file} ${r.sets}: it says one of none and known`),
  ]);
  check('the rule above finds a line that places an element each way', ["menu.style.left = `${x}px`;", 'pop.style.top = top;', "el.style.setProperty('bottom', '4px');", 'menu.el.style.inset = "0";', "box.style.transform = 'translate(4px)';", "tip.style.cssText = 'left: 4px';", "tip.setAttribute('style', 'top: 0');"].every((l) => places.test(l)) && !places.test("if (el.style.left === '') return;") && !places.test("el.style.maxHeight = '';") && !places.test("banner.style.setProperty('--held-left', x);"));
}
const scrollWriters = [
  // A stream's.
  ['page.js', 'slk.ownScroll(stream, (s) => { s.scrollTop = s.scrollHeight; });', 'swap: another thread or conversation opens at its newest message'],
  ['page.js', 'slk.ownScroll(stream, (s) => { s.scrollTop = top; });', 'keepScroll itself'],
  ['columns.js', 'slk.ownScroll(s, (el) => { el.scrollTop = keep ? p.top : el.scrollHeight; });', "a column's place given back as it shows again (keepPlaces), or another conversation at its newest message"],
  ['select.js', 'slk.toEnd = (s) => slk.ownScroll(s, (x) => { x.scrollTop = x.scrollHeight; });', 'G, j onto the newest message, a press on the new-messages button, or his own message sent: the column at its end, where it follows what comes in'],
  ['search.js', "slk.ownScroll(body.closest('.stream'), (s) => { s.scrollTop = 0; });", 'new search results show from their first'],
  ['views.js', 'slk.ownScroll(vstream, (s) => { s.scrollTop = top; });', 'a view opens at its top, or where he left it'],
  // Not a stream's.
  ['allkeys.js', 'slk.ownScroll(panel, (p) => { p.scrollTop = 0; });', 'the list of all keys: its own panel'],
  ['allkeys.js', "else if (e.key === 'Home') slk.ownScroll(panel, (p) => { p.scrollTop = 0; });", 'the list of all keys: its own panel'],
  ['allkeys.js', "else if (e.key === 'End') slk.ownScroll(panel, (p) => { p.scrollTop = p.scrollHeight; });", 'the list of all keys: its own panel'],
  ['forms.js', "if (opening) slk.ownScroll(slot.querySelector('.form-body'), (b) => { b.scrollTop = 0; });", "an app's form: its own body"],
  ['forms.js', "slk.ownScroll(slot.querySelector('.form-body'), (b) => { b.scrollTop = 0; });", "an app's form: its own body"],
  ['folddialog.js', "slk.ownScroll($('.fd-body'), (b) => { b.scrollTop = 0; });", 'the rule dialog: its own body, at its top as it opens'],
  ['foldall.js', 'const toTop = () => slk.ownScroll(list, (l) => { l.scrollTop = 0; });', 'All rules: its own list, at its top as it opens and when the words in its field change what it lists'],
  ['pinned.js', 'if (list) slk.ownScroll(list, (l) => { l.scrollTop = listTop; });', "the pinned sidebar's list: the place it had, given back after slk draws it again"],
  ['pinned.js', 'if (shelf) slk.ownScroll(shelf, (l) => { l.scrollTop = shelfTop; });', "the pinned sidebar's open shelf: the same"],
  ['pinned.js', 'if (r.top < b.top + pad) slk.ownScroll(box, (x) => { x.scrollTop -= b.top + pad - r.top; });', "the pinned sidebar: the smallest scroll that shows the row the keyboard or an open went to, clear of the fade at the list's edge"],
  ['pinned.js', 'else if (r.bottom > b.bottom - pad) slk.ownScroll(box, (x) => { x.scrollTop += r.bottom - b.bottom + pad; });', 'the pinned sidebar: the same'],
  ['pinned.js', 'if (it === items[0]) slk.ownScroll(box, (x) => { x.scrollTop = 0; });', "a sidebar menu taller than the window, or its list of groups: its top, with its label, while the keyboard is on its first item"],
  ['pinned.js', 'else if (it === items.at(-1)) slk.ownScroll(box, (x) => { x.scrollTop = x.scrollHeight; });', 'a sidebar menu taller than the window, or its list of groups: its end, while the keyboard is on its last item'],
  ['dragrows.js', 'if (by) slk.ownScroll(list, (l) => { l.scrollTop += by; });', "a list he drags rows of (the pinned sidebar's, the rules of Folded messages): a row held near its top or bottom edge scrolls it, a few pixels a frame"],
  ['picker.js', 'if (s) slk.ownScroll(s, (x) => { x.scrollTop = top; });', "the picker's preview: the place it had, given back when slk draws the same thread again"],
  ['richview.js', 'if (layer.scrollTop !== area.scrollTop) slk.ownScroll(layer, (l) => { l.scrollTop = area.scrollTop; });', "a box's drawn text (the layer over its textarea): where the textarea's own scroll is, which is his or the browser's"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = endAt(t); });', "the Claude Code panel's transcript: at its newest line while he has it there, and at his G or his press on its button to the end (toEnd; endAt: at its top while his first message on its way is all it holds and fits)"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = from; });', "the Claude Code panel's transcript: where it stood, after follow put it at its end to read where it will rest there, before anything is drawn: a glide to a new line starts from it"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop = g.from + (g.to - g.from) * (1 - (1 - p) ** 3); });', "the Claude Code panel's transcript: one frame of its glide to a new line at its end (glideStep)"],
  ['session.js', 'slk.ownScroll(talk, (t) => { const top = t.scrollTop; slk.fitToText(field, fieldRoom); t.scrollTop = atEnd && !glide ? endAt(t) : top; });', "the Claude Code panel's transcript: at its newest line, or at the line he has it at, or where its glide has it, while the box under it changes height"],
  ['session.js', 'slk.ownScroll(field, (f) => { f.scrollTop = showEnd ? f.scrollHeight : inside; });', "the Claude Code panel's box: its own text where he has it, or its end after he wrote at the end, while the box changes height"],
  ['session.js', "if (k === 'j' || k === 'ArrowDown') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop += step; });", "the Claude Code panel's transcript: his j"],
  ['session.js', "else if (k === 'k' || k === 'ArrowUp') fn = () => slk.ownScroll(talk, (t) => { t.scrollTop -= step; });", "the Claude Code panel's transcript: his k"],
  ['session.js', 'if (above() > 0) slk.ownScroll(talk, (t) => { t.scrollTop -= above(); });', "the Claude Code panel's transcript: his r, click or o on a line of background work, its first line at the view's top when what it opened is taller than the view"],
  ['session.js', 'if (talk.scrollTop !== at) slk.ownScroll(talk, (t) => { t.scrollTop = at; });', "the Claude Code panel's transcript: where it was, after the page shut a turn's fold and opened it again to measure it, before anything is drawn"],
  ['session.js', 'if (by) slk.ownScroll(talk, (t) => { t.scrollTop += by; });', "the Claude Code panel's transcript, scrolled above its end: by what a turn's fold above his view lost or gained, so the line at the view's top stays where it is"],
  ['session.js', 'slk.ownScroll(talk, (t) => { t.scrollTop -= above; });', "the Claude Code panel's transcript at its end: short of the end by the few pixels, within what still counts as its end, that make the line at its top edge whole (trimTop)"],
  ['settings.js', 'if (el === all[0]) slk.ownScroll(body, (b) => { b.scrollTop = 0; });', "Settings: its own sheet, at its top with the cursor on its first row"],
  ['settings.js', 'else if (el === all.at(-1)) slk.ownScroll(body, (b) => { b.scrollTop = b.scrollHeight; });', "Settings: its own sheet, at its true end with the cursor on its last row"],
];
const keepCallers = [
  ['page.js', 'slk.keepScroll(s, s.scrollHeight);', 'keepPlace: a stream at its newest message stays at the bottom of all it shows, after the layers hung in it are placed'],
  ['page.js', 'if (Math.abs(by) >= 1) slk.keepScroll(s, s.scrollTop + by);', 'keepPlace: the content above the anchor grew or shrank by by'],
  ['page.js', 'slk.keepScroll(s, atBottom ? s.scrollHeight : from + height - s.clientHeight);', "a stream's box grew or shrank: its bottom edge stays"],
  ['target.js', 'if (by) slk.keepScroll(stream, stream.scrollTop + by);', 'placeLayer: the smallest scroll that shows the layer his act opened'],
  ['more.js', 'if (s) slk.keepScroll(s, s.scrollTop);', 'More closed: the top the browser pulled back into range is the page\'s'],
  ['react.js', 'if (stream && !host) slk.keepScroll(stream, stream.scrollTop);', 'the emoji picker closed: the same'],
  ['plans.js', 'if (s) slk.keepScroll(s, s.scrollTop + at.getBoundingClientRect().top - y);', "a fold turned (a click on a container's header, z): the header pressed, or the message z is on, stays where it stood, in a stream at its end too"],
  ['foldrules.js', 'if (to?.getClientRects().length) slk.keepScroll(s, s.scrollTop + to.getBoundingClientRect().top - y);', "a folded message or a run of them turned (z, its chevron, V, the header's button): the row turned, or the row that stands for the cursor's now, stays where it stood, in a stream at its end too"],
  ['foldrules.js', 'slk.keepScroll(s, s.scrollTop + el.getBoundingClientRect().top - y);', "the rules changed what folds (one turned off in More, its Undo): the row the cursor is on stays where it stood, in a stream at its end too"],
  ['threadstate.js', 'if (top < 12) slk.keepScroll(stream, stream.scrollTop + top - 12);', "a pinned thread opened at its newest message: the smallest scroll that shows its New line, only while the stream is at its end"],
  ['page.js', "slk.keepScroll(s, want === 'end' ? s.scrollHeight : want);", 'givePlacesBack: a batch of parts and marks ends with each stream where it was, or at its end, where the browser pulled it back into range in the middle of the batch'],
];
const sitesOf = (re) => fs.readdirSync(assets).filter((f) => f.endsWith('.js')).sort().flatMap((f) => fresh(f).map((l) => [f, l.trim()]).filter(([, l]) => re.test(l)));
const named = (sites, list) => ({
  unnamed: sites.filter(([f, l]) => !list.some(([lf, ll]) => lf === f && ll === l)).map(([f, l]) => `${f}: ${l}`),
  stale: list.filter(([lf, ll]) => !sites.some(([f, l]) => f === lf && l === ll)).map(([f, l]) => `${f}: ${l}`),
});
// scrollWrite is a write of a scroll place: =, any op=, ++ or --, after it
// or before. scrollCall is that, or a call that scrolls, optional
// (el.focus?.()) or not.
const scrollWrite = (place) => `\\.${place}\\s*(\\+\\+|--|(\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?|[-+*/%&|^])?=(?!=))|(\\+\\+|--)\\s*[\\w$.?\\[\\]]*\\.${place}\\b`;
const topWrite = new RegExp(scrollWrite('scrollTop'));
const writes = named(sitesOf(topWrite), scrollWriters);
check(`every write of a scrollTop is a named writer (${scrollWriters.length}: ${scrollWriters.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, !writes.unnamed.length && !writes.stale.length, writes);
// Every scroll the page makes itself goes through slk.ownScroll (page.js),
// which notes by how much it moved each scroller, so the scroll event
// (scrolledBy) takes the page's part out before it asks whether the rest
// is his: a scroll call around it would count as his while his wheel, key
// or held press is there. A focus that does not scroll says so.
// A call with no object before it is the window's (the scripts are
// classic), so scroll, scrollTo and scrollBy count bare too; the one bare
// call is ownScroll's own of the scroll it is given.
const scrollCall = new RegExp(`\\.(scrollIntoView(IfNeeded)?|scrollBy|scrollTo|scroll|focus)(\\?\\.)?\\(|${scrollWrite('scroll(Top|Left)')}|(^|[^\\w$.])scroll(To|By)?(\\?\\.)?\\(`);
check('the rule below finds a scroll each way it is written, and no read of a scroll place',
  ['a.scrollIntoView(b)', 'a.scrollIntoView?.(b)', 'a?.scrollTo?.(0, 1)', 'a.scrollBy(b)', 'a.scroll(0, 1)', 'scrollTo(0, 1)', 'a.focus()', 'back.focus?.();', 'a.scrollTop = 1', 'a.scrollTop += 1', 'a.scrollLeft -= 1', 'a.scrollTop ||= 1', 'a.scrollTop++', 'a.scrollTop--', '++a.b.scrollTop', '--a[0].scrollLeft'].every((l) => scrollCall.test(l))
  && !['if (a.scrollTop === b)', 'a.scrollTop == b', 'a.scrollTop >= b', 'a.scrollTop <= b', 'a.scrollTop !== b', 'a.scrollTop + 1', 'const b = a.scrollTop;', 'i++, a.scrollTop', 'slk.keepScroll(s, b)', 'onscroll(b)'].some((l) => scrollCall.test(l)), '');
const ownScrollCall = ['page.js', 'scroll(el);'];
const isOwnScrollCall = ([f, l]) => f === ownScrollCall[0] && l === ownScrollCall[1];
const ownScrollCalls = sitesOf(scrollCall).filter(isOwnScrollCall).length;
rule('every scroll the page makes goes through slk.ownScroll (page.js), and a focus outside it says preventScroll: true',
  [...sitesOf(scrollCall).filter(([f, l]) => !isOwnScrollCall([f, l]) && !/slk\.ownScroll\(/.test(l) && !/\.focus\(\{ preventScroll: true \}\)/.test(l)).map(([f, l]) => `${f}: ${l}`),
    ...(ownScrollCalls === 1 ? [] : [`${ownScrollCalls} lines "${ownScrollCall[1]}" in ${ownScrollCall[0]}, where ownScroll's own call is the one`])]);
rule('no script goes to a fragment (a write of location.hash, or a location with a #)', find(/location\.hash\s*=(?!=)|location(\.href)?\s*=(?!=)[^;]*#|location\.(assign|replace)\([^)]*#/));
const keeps = named(sitesOf(/slk\.keepScroll\(/), keepCallers);
// The keep's anchor (anchorOf) is known by the message's name: a swap
// takes the marks' classes off (slk.marksOff) while it keeps the place,
// so anchorOf tests no class.
const anchorAt = pj.findIndex((l) => l.startsWith('const anchorOf = (s, at) => {'));
const anchorEnd = pj.findIndex((l, i) => i > anchorAt && l === '};');
rule("the keep's anchor (anchorOf) is known by the message's name: it tests no class, which a swap's marksOff takes off",
  anchorAt < 0 || anchorEnd < 0 ? ['page.js: no anchorOf'] : pj.slice(anchorAt, anchorEnd).map((l, k) => [anchorAt + k, l]).filter(([, l]) => /classList|className|\.matches\(|\.closest\(|querySelector(All)?\([^)]*\.(?!stream-in')[a-z]/.test(l)).map(([k, l]) => `page.js:${k + 1}: ${l.trim()}`));
check(`every call of slk.keepScroll is a named caller (${keepCallers.length}: ${keepCallers.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, !keeps.unnamed.length && !keeps.stale.length, keeps);

// ---------- The button-down rules: what a press acts on held still ----------
// Read from the scripts as written (the cuts above blank some lines).
const raw = (f) => code(fs.readFileSync(path.join(assets, f), 'utf8'));
const pageRaw = raw('page.js');
const selectRaw = raw('select.js');
const lineOf = (lines, re) => lines.findIndex((l) => re.test(l));
// S1: one judge for every press. pressOn is the control under the press,
// else the stream message it lies in; the pointerdown judges that against
// the still time, and clickWaits (what the checks wait on) asks the same.
const pressOnAt = lineOf(pageRaw, /^const pressOn = \(target\) => slk\.acting\(target\) \|\| target\?\.closest\?\.\('\.stream-in article\.msg'\) \|\| null;$/);
const judgeAt = lineOf(pageRaw, /^\s+const on = pressOn\(e\.target\);$/);
rule('a press is judged against the still time on what it acts on: the control under it, else the stream message it lies in (page.js, pressOn), at the pointerdown, and clickWaits asks the same', [
  ...(pressOnAt < 0 ? ['page.js: no pressOn = slk.acting(target) || the stream message'] : []),
  ...(judgeAt < 0 || !/^\s+if \(on && !stillUnder\(e, on\)\) return refuse\(a\);$/.test(pageRaw[judgeAt + 1]) ? ['page.js: the pointerdown does not judge pressOn(e.target) with stillUnder'] : []),
  ...(lineOf(pageRaw, /^\s+const c = pressOn\(document\.elementFromPoint\(x, y\)\);$/) < 0 || lineOf(pageRaw, /^\s+return c \? stillLeft\(c, performance\.now\(\), x, y\) : 0;$/) < 0 || lineOf(pageRaw, /^\s+return stillLeft\(c, e\.timeStamp, e\.clientX, e\.clientY\) === 0;$/) < 0 ? ['page.js: clickWaits does not ask what stillUnder asks (pressOn, stillLeft)'] : []),
  // Both take in first the scrolls whose events have not come (scrollsSeen):
  // the gate at every pointerdown, before the press changes the act.
  ...(!/^function gate\(e\) \{\n {2}if \(!trusted\(e\)\) return;\n {2}if \(modifierAlone\(e\)\) \{\n {4}e\.stopImmediatePropagation\(\);\n {4}return;\n {2}\}\n(?:\s*\/\/.*\n|\s*\n)*\s+if \(e\.type === 'pointerdown'\) scrollsSeen\(e\.timeStamp\);$/m.test(pageRaw.join('\n')) || !/^slk\.clickWaits = \(x, y\) => \{\n\s+scrollsSeen\(performance\.now\(\)\);$/m.test(pageRaw.join('\n')) ? ['page.js: the gate (at a pointerdown, first) or clickWaits does not take in the scrolls still to come (scrollsSeen)'] : []),
  ...(lineOf(pageRaw, /^const blockSel = 'article\.msg, \.sp-scroll > :not\(\.sp-turnfold\[open\]\), \.sp-turnfold\[open\] > \.sp-turnwork > \*, #hints';$/) < 0 || !/\n {4}const blocks = document\.querySelectorAll\(blockSel\);\n {4}const outside = controlsOutside\(blocks\);\n {4}found = \{ blocks: new Set\(blocks\), outside, all: new Set\(\[\.\.\.blocks, \.\.\.outside\]\) \};\n/.test(pageRaw.join('\n')) || !/\n {2}const \{ blocks, outside \} = foundNow\(\);\n {2}const els = \[\.\.\.outside\];\n {2}for \(const b of blocks\) \{\n {4}if \(!inView\(boxOf\(b\)\)\) continue;\n {4}if \(isMsg\(b\) \|\| b\.matches\(controlSel\)\) els\.push\(b\);\n {4}els\.push\(\.\.\.b\.querySelectorAll\(controlSel\)\);\n {2}\}\n/.test(pageRaw.join('\n')) ? ['page.js: measure does not take in each message in view'] : []),
  ...find(/stillUnder\(/, []).filter((l) => !/^page\.js:\d+: (function stillUnder\(e, c\) \{|if \(on && !stillUnder\(e, on\)\) return refuse\(a\);|if \(u\) pressAim\.underStill = stillUnder\(e, u\);)$/.test(l)),
]);
// S1f: the lists measure goes by (page.js, found) are dropped by foundLost
// and made by foundNow, and by nothing else: the page's watcher tells
// foundLost of every change a selector can see, and foundNow asks it for
// those the watcher has not told of yet.
{
  const text = pageRaw.join('\n');
  const writes = [...text.matchAll(/(?<![\w.$-])found = .*$/gm)].map((m) => m[0]);
  rule('the controls and blocks the click guard keeps (page.js, found) are dropped by foundLost alone, on what its watcher hears and foundNow asks for first, made anew by foundNow alone, and written into by nothing', [
    ...(!/\n {2}if \(list\.some\(\(m\) => \[\.\.\.m\.removedNodes\]\.some\(wasFound\) \|\| \(!inBlock\(m\) && changes\(m\)\)\)\) found = null;\n\};\nconst foundWatch = new MutationObserver\(foundLost\);\n/.test(text) ? ['page.js: foundLost does not drop the lists, or the watcher does not tell it'] : []),
    ...(!text.includes("\nfoundWatch.observe(document.documentElement, { subtree: true, childList: true, attributeFilter: foundAttrs, attributeOldValue: true });\nfunction foundNow() {\n  foundLost(foundWatch.takeRecords());\n  if (!found) {\n") ? ['page.js: the watcher does not hear the whole page, or foundNow does not ask it first'] : []),
    ...(writes.length !== 3 || writes[0] !== 'found = null;' || writes[1] !== 'found = null;' || !writes[2].startsWith('found = { blocks: ') ? [`page.js: found is written elsewhere: ${writes.join(' | ')}`] : []),
    // Whoever is given the lists reads them, and never writes into them
    // (another script's found is its own).
    ...find(/(?<![\w.$-])found\.|\bfoundNow\(/).filter((l) => /^page\.js|foundNow/.test(l) && !/^page\.js:\d+: (const wasFound = \(n\) => n instanceof Element && \(found\.all\.has\(n\) \|\| \[\.\.\.n\.querySelectorAll\('\*'\)\]\.some\(\(x\) => found\.all\.has\(x\)\)\);|const inBlock = \(m\) => found\.blocks\.has\(m\.target\.closest\(blockSel\)\);|function foundNow\(\) \{|const \{ blocks, outside \} = foundNow\(\);)$/.test(l)),
    ...find(/\bfoundWatch\b/).filter((l) => !/^page\.js:\d+: (const foundWatch = |foundWatch\.observe\(|foundLost\(foundWatch\.takeRecords)/.test(l)),
  ]);
}
// S1s: a scroller is taken in (scrollers, then scrolledTo at the
// measure's end) the first time a measure draws a control it holds
// (scrollersHeld), not first at its own first scroll event: his first
// scroll of it then moves the boxes by its delta.
const heldAt = block('page.js', /^function scrollersHeld\(els\) \{$/);
const measureFn = block('page.js', /^function measure\(t\) \{$/);
const measureBody = measureFn ? pageRaw.slice(measureFn[0] + 1, measureFn[1]) : [];
rule('a scroller is taken in the first time a measure draws a control it holds (scrollersHeld, called in measure before it sets where each scroller stands), so his first scroll of it counts from there', [
  ...(!heldAt ? ['page.js: no function scrollersHeld(els)'] : []),
  ...(heldAt && (measureBody.indexOf('  scrollersHeld(now);') < 0 || measureBody.indexOf('  scrollersHeld(now);') > measureBody.indexOf('  for (const s of scrollers) {')) ? ['page.js: measure does not call scrollersHeld(now) before it sets where each scroller stands'] : []),
  ...find(/\bscrollersHeld\(/).filter((l) => !/^page\.js:\d+: (function scrollersHeld\(els\) \{|scrollersHeld\(now\);)$/.test(l)),
]);
// S1k: whether his key scrolls a pane (and so makes that scroll his) is
// decided in one function, scrollKeyScrolls, asked once, when the key's
// event is done (actEnded's first line): nothing else tests a key against
// the scroll keys. A second listener that called willScroll itself would
// make his what no key or wheel of his scrolled, so its callers are held.
const skAt = block('page.js', /^function scrollKeyScrolls\(e\) \{$/);
rule('whether his key scrolls a pane is decided in scrollKeyScrolls alone (page.js), asked at the top of actEnded, when the key\'s event is done; nothing else tests a key against the scroll keys. What scrolls are his by a wheel or a key is written in willScroll alone, which the page\'s one wheel listener and that place call', [
  ...(!skAt ? ['page.js: no function scrollKeyScrolls(e)'] : []),
  ...find(/\bscrollKeys\b/).filter((l) => { const [f, n] = l.split(':'); return !(f === 'page.js' && (/^page\.js:\d+: const scrollKeys = new Set\(/.test(l) || (skAt && Number(n) - 1 > skAt[0] && Number(n) - 1 < skAt[1]))); }),
  ...find(/\bscrollKeyScrolls\(/).filter((l) => !/^page\.js:\d+: (function scrollKeyScrolls\(e\) \{|if \(scrollKeyScrolls\(e\)\) keyHeard\(e\);)$/.test(l)),
  ...find(/\bhisWays\.set\(/).filter((l) => !/^page\.js:\d+: if \(room\) hisWays\.set\(n, /.test(l)),
  ...find(/\b(willScroll|keyHeard|wheelHeard)\(/).filter((l) => !/^page\.js:\d+: (function (willScroll\(el, i, d\)|keyHeard\(e\)|wheelHeard\(e\)) \{|if \(e\.deltaX\) willScroll\(e\.target, 0, e\.deltaX\);|if \(e\.deltaY\) willScroll\(e\.target, 1, e\.deltaY\);|willScroll\(from, 1, .*|if \(trusted\(e\)\) wheelHeard\(e\);|if \(scrollKeyScrolls\(e\)\) keyHeard\(e\);)$/.test(l)),
  ...(!/^function actEnded\(e\) \{\n {2}if \(scrollKeyScrolls\(e\)\) keyHeard\(e\);$/m.test(pageRaw.join('\n')) ? ['page.js: actEnded does not ask scrollKeyScrolls first'] : []),
]);
// Space on a control the browser clicks at the keyup is one act that ends
// at that click, whatever event comes between: actEnded marks the act
// (endsAtClick) at its keydown, on one line, by spaceClicks, the page's
// one list of what Space clicks, and returns before endLater for every
// other event of it. Nothing else marks it.
{
  const at = (re) => endedLines.findIndex((l) => re.test(l));
  const mark = at(/^ {2}if \(a\.kind === 'key' && e\.type === 'keydown' && e\.key === ' ' && !e\.defaultPrevented && spaceClicks\(a\.cursorFrom\)\) a\.endsAtClick = true;$/);
  const stop = at(/^ {2}if \(a\.endsAtClick && e\.type !== 'click'\) return;$/);
  const later = at(/^ {2}endLater\(a\);$/);
  rule('a Space on a control the browser clicks at the keyup ends at that click alone: actEnded marks its act by spaceClicks on one line, then returns before endLater for every other event of it; nothing else marks it', [
    ...(mark < 0 ? ['page.js: actEnded marks no Space act by spaceClicks'] : []),
    ...(stop !== mark + 1 ? ['page.js: actEnded does not return for the marked act\'s other events right after marking it'] : []),
    ...(later < stop ? ['page.js: endLater comes before that return in actEnded'] : []),
    ...find(/\bendsAtClick\b/).filter((l) => !/^page\.js:\d+: (if \(a\.kind === 'key' && e\.type === 'keydown' && e\.key === ' ' && !e\.defaultPrevented && spaceClicks\(a\.cursorFrom\)\) a\.endsAtClick = true;|if \(a\.endsAtClick && e\.type !== 'click'\) return;)$/.test(l)),
    ...find(/button, summary, input:is\(/).filter((l) => !/^page\.js:\d+: const spaceClicks = /.test(l)),
  ]);
}
// A held key is one key: aimed takes a key's aim (keyAim) and a Space's
// click due at its keyup (spaceDue) at its first keydown alone, and a
// repeat keeps the aim that keydown took. keyDown, the keydown a repeat
// is held from, is set in one place: where the gate clears spaceDue for
// a keydown that is no repeat.
{
  const aimedAt = lineOf(pageRaw, /^function aimed\(e, a\) \{$/);
  const body = aimedAt < 0 ? [] : pageRaw.slice(aimedAt + 1).filter((l) => l.trim()).slice(0, 6);
  rule("a held key keeps its first keydown's aim: aimed's keydown branch returns for a repeat with keyAim, before it takes an aim or spaceDue; keyDown is set where the gate clears spaceDue alone", [
    ...(body.join('\n') !== ["  if (e.type === 'keydown') {", '    if (e.repeat) {', '      if (keyAim?.down === keyDown) a.aim = keyAim;', '      return true;', '    }', '    const el = slk.acting(document.activeElement);'].join('\n') ? ['page.js: aimed does not return for a repeat first in its keydown branch'] : []),
    ...find(/\bkeyAim = /).filter((l) => !/^page\.js:\d+: (let keyAim = null;|a\.aim = keyAim = \{ el, id: slk\.identity\(el\), msg: messageOf\(document\.activeElement\), at: e\.timeStamp, down: e \};)$/.test(l)),
    ...find(/\bspaceDue = a\b/).filter((l) => !/^page\.js:\d+: if \(e\.code === 'Space' && el && \(!inField\(el\) \|\| spaceClicks\(el\)\)\) spaceDue = a;$/.test(l)),
    ...find(/\bkeyDown = /).filter((l) => !/^page\.js:\d+: (let keyDown = null;|keyDown = e;)$/.test(l)),
    ...(!/\n {2}if \(e\.type === 'keydown' && !e\.repeat\) \{\n {4}spaceDue = null;\n {4}keyDown = e;\n {2}\}\n/.test(pageRaw.join('\n')) ? ['page.js: the gate does not set keyDown where it clears spaceDue for a keydown that is no repeat'] : []),
  ]);
}
// S1a: after his scroll, a control new in view is still (his) only when
// his scroll is all the page knows of since the last measure (hisAlone).
// Every change the page hears of asks for a measure through measureSoon,
// and measureSoon marks it (changedSince) before it can return, whatever
// the cause but those hisOwn names: his own input that lays nothing out
// anew, each given by the one function that makes it, at the sites named.
const hisOwn = {
  'his-hover': {
    maker: 'slk.hisHover = (change) => {',
    sites: ['select.js: slk.hisHover(redrawSelection);', 'select.js: slk.hisHover(redrawSelection);', 'session.js: if (inScroll) slk.hisHover(() => anchoring(atEnd));'],
    why: 'the action bar follows his pointer onto the message under it (and goes when the pointer leaves the column); the bar is absolute over the message (page.css .acts), so nothing moves. And the Claude Code panel turns the browser\'s scroll anchoring of its transcript on as his scroll leaves the end and off as it comes back: a property that moves nothing when it is set. Its one caller is the transcript\'s scroll listener (seeEnd(true)); seeEnd called from a draw of slk\'s sets the property plainly, since slk.hisHover hands every waiting change to the guard as the page\'s own (session-glide.mjs holds it)',
  },
  'his-scroll': {
    maker: 'function scrolledBy(el, t) {',
    sites: ['page.js: scrolledBy(e.target === document ? document.scrollingElement : e.target, e.timeStamp);', 'page.js: if (s.isConnected && (s.scrollLeft !== was[0] || s.scrollTop !== was[1])) scrolledBy(s, t);'],
    why: 'his scroll, measured at the next frame once drawn, so what it brought into view is his there and his scroll\'s mark (hisScroll) ends: it lasts one frame, not until whatever change comes next',
  },
};
// A glide's steps ask the guard for no measure and its end asks for the
// one (slk.ownGlide, slk.ownGlideEnd). The guard's rules were read
// against the one glide there is: the Claude Code panel's transcript
// following a new line (session.js). Another caller is another glide to
// read them against, so the callers are named. And one measure a glide
// is sound only while a glide is shorter than the still time: a measure
// in the middle of a longer one (a press asks for one) is 400 ms old at
// its end, and the end's measure then takes the place the control had in
// the middle as one it stood still at, where a press acts. The glide's
// time is --reveal (motion.css).
{
  const sites = (name) => find(new RegExp(`slk\\.${name}\\(`)).map((l) => l.replace(/:\d+:/, ':'));
  const want = { ownGlide: ['session.js: slk.ownGlide(talk, () => {'], ownGlideEnd: ['session.js: slk.ownGlideEnd(talk);', 'session.js: slk.ownGlideEnd(talk);'] };
  rule("a glide the guard measures once for is the Claude Code panel's transcript's alone: slk.ownGlide is called in glideStep, slk.ownGlideEnd where that glide ends (toEnd, and the frame a scroll of his ends it), and nowhere else", Object.entries(want).flatMap(([name, at]) => (JSON.stringify(sites(name)) === JSON.stringify(at) ? [] : [`slk.${name} is called at ${JSON.stringify(sites(name))}, not at ${JSON.stringify(at)}`])));
  // Where a glide's hold has a line stand is written on the line
  // (session.js, stand): a custom property that inherits restyles every
  // element below the one it is written on when its value changes, and
  // on the transcript that was all of a long session's, at the first
  // line of a reply (gesture-restyle.mjs counts them).
  rule("no script writes a custom property on the Claude Code panel's transcript (talk.style.setProperty): a glide's hold writes on the lines it holds", find(/\btalk\.style\.setProperty\(/));
  // The transcript always has a clip (session.css keeps one that takes
  // nothing off), and the cut at its top edge is a new value of it: a
  // clip that comes to the transcript, or goes from it, has Chrome go
  // through every element under it before the next frame
  // (gesture-restyle.mjs counts them).
  {
    const sheet = fs.readFileSync(path.join(assets, 'session.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const own = [...sheet.matchAll(/^\[data-look="t3"\] #session \.sp-scroll \{([^}]*)\}/gm)].map((m) => m[1]);
    const writes = find(/\btalk\.style\.clipPath\s*=(?!=)/).map((l) => l.replace(/:\d+:/, ':'));
    const want = ["session.js: talk.style.clipPath = cut ? `inset(${cut}px 0 0 0)` : '';"];
    rule("the Claude Code panel's transcript always has a clip: its rule in session.css has one that takes nothing off (clip-path: inset(-100vmax)), and the one line of a script that writes its clip (trimTop) sets an inset or gives the clip back to that rule",
      [...(own.length === 1 && /(^|;)\s*clip-path:\s*inset\(-100vmax\)\s*(;|$)/.test(own[0]) ? [] : [`session.css: the rule of [data-look="t3"] #session .sp-scroll has no clip-path: inset(-100vmax) (${own.length} such rules)`]),
        ...(JSON.stringify(writes) === JSON.stringify(want) ? [] : [`the transcript's clip is written at ${JSON.stringify(writes)}, not at ${JSON.stringify(want)}`])]);
  }
  const reveal = /--reveal:\s*([\d.]+)(ms|s)\b/.exec(fs.readFileSync(path.join(assets, 'motion.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''));
  const still = /^const clickStill = (\d+);/m.exec(pageRaw.join('\n'));
  const ms = reveal ? Number(reveal[1]) * (reveal[2] === 's' ? 1000 : 1) : NaN;
  rule('a glide is shorter than the still time: --reveal (motion.css), the time a glide takes, is under clickStill (page.js), so no measure in the middle of a glide is that old at its end', ms > 0 && ms < Number(still?.[1]) ? [] : [`--reveal is ${reveal ? reveal[0] : 'not found'}, clickStill ${still ? still[1] : 'not found'}`]);
}
const soon = block('page.js', /^function measureSoon\(cause\) \{$/);
const soonLines = soon ? pageRaw.slice(soon[0] + 1, soon[1]) : [];
const markLine = `  if (${Object.keys(hisOwn).map((c) => `cause !== '${c}'`).join(' && ')}) changedSince = true;`;
const markAt = soonLines.findIndex((l) => l === markLine);
const sinceWrites = pageRaw.map((l, k) => [k, l.trim()]).filter(([, l]) => /\bchangedSince\s*=(?!=)/.test(l));
// paneSizesSeen marks too, at measure's start: a stream whose box or
// content changed size since the last measure, heard of or not.
const sizes = block('page.js', /^function paneSizesSeen\(\) \{$/);
const measureAt = block('page.js', /^function measure\(t\) \{$/);
const sizesCalls = find(/\bpaneSizesSeen\(\)/).filter((l) => !/function paneSizesSeen\(\)/.test(l));
const sizesAt = measureAt ? pageRaw.slice(measureAt[0] + 1, measureAt[1]).findIndex((l) => l === '  paneSizesSeen();') : -1;
const aloneAt = measureAt ? pageRaw.slice(measureAt[0] + 1, measureAt[1]).findIndex((l) => l === '  const hisAlone = hisScroll && !changedSince;') : -1;
const causeSites = find(/\b(changed|measureSoon)\(.*'[a-z-]+'\)/).map((l) => [l, /'([a-z-]+)'\)/.exec(l)[1]]);
const makerOf = (m) => block('page.js', new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
rule(`after his scroll a control new in view is his only when nothing asked for a measure since the last: measureSoon marks every caller at once (changedSince), measure marks a stream whose box or content changed size since the last first (paneSizesSeen), reads the mark into hisAlone and clears it, and the new-in-view branch asks hisAlone; the causes that do not mark, his own input that lays nothing out anew, are named (${Object.keys(hisOwn).length}: ${Object.entries(hisOwn).map(([c, o]) => `${c}, ${o.why}`).join('; ')})`, [
  ...(!soon ? ['page.js: no function measureSoon(cause)'] : []),
  ...(soon && markAt < 0 ? [`page.js: measureSoon does not mark changedSince at its top level for every cause but the named ones (${markLine.trim()})`] : []),
  ...(markAt >= 0 && soonLines.slice(0, markAt).some((l) => /\breturn\b/.test(l)) ? ['page.js: measureSoon can return before it marks changedSince'] : []),
  ...sinceWrites.filter(([k, l]) => !(l === markLine.trim() && soon && k === soon[0] + 1 + markAt) && !(l === 'changedSince = false;' && /^ {2}const hisAlone = hisScroll && !changedSince;$/.test(pageRaw[k - 1])) && !/^let changedSince = false;/.test(l) && !(l === 'changedSince = true;' && sizes && k > sizes[0] && k < sizes[1])).map(([k, l]) => `page.js:${k + 1}: ${l}`),
  ...(!sizes ? ['page.js: no function paneSizesSeen()'] : []),
  ...(sizes && !pageRaw.slice(sizes[0] + 1, sizes[1]).some((l) => l === "  for (const s of document.querySelectorAll('.stream')) {") ? ['page.js: paneSizesSeen does not look at every stream'] : []),
  ...(sizesAt < 0 || aloneAt < 0 || sizesAt > aloneAt ? ['page.js: measure does not call paneSizesSeen() at its top level before it takes hisAlone'] : []),
  ...(sizes && sizesCalls.length !== 1 ? [`page.js: paneSizesSeen() is called at ${JSON.stringify(sizesCalls)}, not once, in measure`] : []),
  // A cause is given only inside its maker, and the maker is called only
  // at its named sites.
  ...causeSites.filter(([l, c]) => { const [f, n] = l.split(':'); const b = hisOwn[c] && makerOf(hisOwn[c].maker); return !(f === 'page.js' && b && Number(n) - 1 > b[0] && Number(n) - 1 < b[1]); }).map(([l]) => l),
  ...Object.entries(hisOwn).flatMap(([c, o]) => {
    const name = /^(slk\.\w+|function \w+)/.exec(o.maker)[1].replace('function ', '');
    const calls = find(new RegExp(`${name.replace('.', '\\.')}\\(`)).filter((l) => !l.includes(o.maker)).map((l) => l.replace(/:\d+:/, ':'));
    const want = [...o.sites].sort();
    return [...(makerOf(o.maker) ? [] : [`page.js: no ${o.maker}`]), ...(causeSites.some(([, x]) => x === c) ? [] : [`${c}: no measure asked with it`]), ...(JSON.stringify(calls.sort()) === JSON.stringify(want) ? [] : [`${c}: ${name} is called at ${JSON.stringify(calls)}, not at the named sites ${JSON.stringify(want)}`])];
  }),
  ...(lineOf(pageRaw, /^ {2}const hisAlone = hisScroll && !changedSince;$/) < 0 ? ['page.js: measure does not take hisAlone from the mark (hisScroll && !changedSince)'] : []),
  ...(lineOf(pageRaw, /^ {6}r = hisAlone && !scrolledByScript\(el, t\) && !inView\(cameFrom\(el, box, r\)\) \? /) < 0 ? ['page.js: the new-in-view branch does not ask hisAlone and that the control stood out of view before the scrolls since the last measure that move it (cameFrom)'] : []),
  // A pin says nothing of a scroll but between the control and the
  // scroller that scrolled: cameFrom leaves out a scroller that pins the
  // control (pinned, a sticky or fixed box inside it), and pinOf is read
  // only for the record: as it is made, and once its box no longer holds
  // the control (slk drew that box again).
  ...(lineOf(pageRaw, /^ {4}if \(!at \|\| pinned\(r, n\)\) continue;$/) < 0 ? ['page.js: cameFrom does not leave out a scroller that pins the control (pinned)'] : []),
  ...(lineOf(pageRaw, /^const pinned = \(r, holder\) => !!r\.pin && r\.pin !== holder && holder\.contains\(r\.pin\);$/) < 0 ? ['page.js: pinned does not count only a pin inside the scroller'] : []),
  ...find(/\bpinOf\(/).filter((l) => !/^page\.js:\d+: (function pinOf\(el, seen\) \{|const pin = pos === 'sticky' \|\| pos === 'fixed' \? el : pinOf\(el\.parentElement, seen\);|r = \{ pin: pinOf\(el, pins\) \};|if \(r\.pin === undefined \|\| \(r\.pin && !r\.pin\.contains\(el\)\)\) r\.pin = pinOf\(el, pins\);)$/.test(l)),
  // cameFrom moves back by where each scroller stood at the last measure:
  // measuredAt is set only there.
  ...find(/\bmeasuredAt\.(set|delete)\(/).filter((l) => !/^page\.js:\d+: measuredAt\.set\(s, \[s\.scrollLeft, s\.scrollTop\]\);$/.test(l)),
  ...find(/\bhisScroll\b/, []).filter((l) => !/^page\.js:\d+: (let hisScroll = false;|const hisAlone = hisScroll && !changedSince;|hisScroll = (true|false);)$/.test(l)),
]);
// S1b: no click a pointer made acts unless its own pointerdown went
// through the gate's decision, aimed included, and was admitted there:
// every pointerdown that reaches it is recorded at that one place
// (downJudged), admitted or not (refused by aimed, or stopped by the
// wait), and the decision asks ownDown.
const decideAt = lineOf(pageRaw, /^  const ok = a\.admitted && !a\.refused && ownDown\(e\) && aimed\(e, a\);$/);
rule('a click a pointer made acts only when its own pointerdown was admitted at the gate\'s decision (page.js, downJudged, ownDown), and every pointerdown there is recorded', [
  ...(decideAt < 0 ? ['page.js: the gate\'s decision is not a.admitted && !a.refused && ownDown(e) && aimed(e, a)'] : []),
  ...(decideAt < 0 || pageRaw[decideAt + 1] !== "  if (e.type === 'pointerdown') downJudged = { no: pressCount, ok };" || pageRaw[decideAt + 2] !== '  if (ok) {' ? ['page.js: the pointerdown is not recorded right after the gate\'s decision, or the gate acts on something else'] : []),
  ...(lineOf(pageRaw, /^const ownDown = \(e\) => !\(\(e\.type === 'click' \|\| e\.type === 'auxclick'\) && e\.detail > 0\) \|\| \(downJudged\.no === pressCount && downJudged\.ok\);$/) < 0 ? ['page.js: ownDown does not ask the last pointerdown\'s record'] : []),
  ...find(/\bdownJudged\s*=(?!=)/, []).filter((l) => !/^page\.js:\d+: (let downJudged = \{ no: 0, ok: false \};.*|if \(e\.type === 'pointerdown'\) downJudged = \{ no: pressCount, ok \};)$/.test(l)),
  ...find(/\bpressCount\s*(\+\+|=(?!=)|\+=)/, []).filter((l) => !/^page\.js:\d+: (let pressCount = 0;.*|pressCount\+\+;)$/.test(l)),
]);
// S1d: a multi-click's later press is held to what its first press hit
// for the whole multi-click time and place, also once slk's answer to
// the first click ended that act (nextClickOf): what moved inside his
// own act is no excuse for it.
{
  const nextAt = lineOf(pageRaw, /^    a\.nextClickOf = e\.type === 'pointerdown' && last\?\.kind === 'press' && last\.aim && e\.timeStamp - last\.at < multiClick\.ms && Math\.abs\(e\.clientX - last\.x\) <= multiClick\.px && Math\.abs\(e\.clientY - last\.y\) <= multiClick\.px \? last\.aim : null;$/);
  const aimAt = lineOf(pageRaw, /^    if \(a\.aim\) return \(isAim\(c, a\.aim\) && messageOf\(e\.target\) === a\.aim\.msg\) \|\| refuse\(a\);$/);
  rule("a multi-click's later press acts only on what its first press hit, also after that press's act ended (page.js, nextClickOf, aimed)", [
    ...(nextAt < 0 || !/^    const last = lastAct;$/.test(pageRaw[nextAt - 1]) || !/^    if \(kind !== 'hover'\) lastAct = a;$/.test(pageRaw[nextAt + 1]) ? ['page.js: the new act does not take the last press\'s aim as nextClickOf, before it becomes the last act'] : []),
    ...(aimAt < 0 || pageRaw[aimAt + 1] !== '    const first = a.nextClickOf;' || pageRaw[aimAt + 2] !== '    if (first && (first.detached || !(isAim(c, first) && messageOf(e.target) === first.msg))) return refuse(a);' ? ['page.js: aimed does not judge a pointerdown by nextClickOf right after a.aim'] : []),
  ]);
}
// S1c: a pointerdown reaches the gate's decision: the gate's returns
// before it are these, and none is a pointer's own press. A return added
// before the decision fails here until it is named.
{
  const notAPress = new Map([
    ['if (!trusted(e)) return;', 'not his event'],
    ['if (modifierAlone(e)) {', 'a modifier key alone'],
    ["if (e.type === 'pointerdown' && !pressDown) otherPointers.delete(e.pointerId);", 'a pointer other than the press\'s while the press is down: no press of its own'],
    ["if (e.type === 'pointerdown' && pressDown && e.pointerId !== pressPointer) {", 'a second pointer during a press: "Finish the click first."'],
    ["if (e.type === 'keydown' && e.repeat && act?.kind === 'press' && !act.released && !act.closed) {", 'a key'],
    ["if (e.type === 'keydown' && act?.kind === 'press' && act.overLayer && (!act.released || pressDown) && !act.closed) {", 'a key'],
    ["if (e.type === 'keyup' && droppedKey && e.code === droppedKey) {", 'a key'],
    ["if ((e.type === 'keydown' && typedOn(e)) || (e.type === 'keyup' && droppedTyped.delete(e.code))) {", 'a key typed on after his box closed'],
    ['if (k.closed && !k.refused && !spaceActed(k) && spaceOff(k.aim)) {', 'a Space\'s keyup'],
    ['if (!moved) return;', 'a mouse move'],
    ["if (cutPress && (release || e.type === 'mousedown')) {", 'a pointerdown clears cutPress above it'],
    ['if (!kind) return;', 'kindStarted gives a pointerdown press'],
  ]);
  const gateAt = lineOf(pageRaw, /^function gate\(e\) \{$/);
  const unnamed = [];
  for (let i = gateAt + 1; gateAt >= 0 && decideAt > 0 && i < decideAt; i++) {
    const l = pageRaw[i];
    if (!/\breturn\b/.test(l.replace(/\/\/.*$/, ''))) continue;
    const ind = l.length - l.trimStart().length;
    let j = i;
    if (!l.trimStart().startsWith('if (')) for (j = i - 1; j > gateAt && !(pageRaw[j].length - pageRaw[j].trimStart().length < ind && /^(\} else )?if \(/.test(pageRaw[j].trimStart())); j--);
    if (!notAPress.has(pageRaw[j].trim())) unnamed.push(`page.js:${i + 1}: a return before the gate's decision under ${pageRaw[j].trim()}`);
  }
  rule("a pointerdown is not stopped before the gate's decision: each return before it is a named one that no pointer's own press takes (page.js, gate)", [
    ...(gateAt < 0 ? ['page.js: no function gate(e)'] : []),
    ...(lineOf(pageRaw, /^\s+if \(e\.type === 'pointerdown'\) \{$/) < 0 || lineOf(pageRaw, /^\s+cutPress = false;$/) < 0 ? ['page.js: a pointerdown does not clear cutPress'] : []),
    ...(/press: \{ starts: \[[^\]]*'pointerdown'/.test(pageRaw.join('\n')) ? [] : ['page.js: a pointerdown does not start a press']),
    ...unnamed,
  ]);
}
// S2: a press selects only what the judge judged: the selection's rule
// (select.js, slk.pressSelects) gives a row of a stream (a message, or
// the line of a run of folded messages) or nothing, and its click
// listener selects only what that rule gives.
const psAt = lineOf(selectRaw, /^slk\.pressSelects = \(target\) => \{$/);
const psEnd = selectRaw.findIndex((l, i) => i > psAt && l === '};');
const psBody = psAt < 0 ? [] : selectRaw.slice(psAt + 1, psEnd).filter((l) => l.trim());
rule("a press selects only a row of a stream, the one the still rule judges (select.js, slk.pressSelects returns target.closest('.stream-in article.msg, .stream-in .fm-run') or null), and the stream's click listener selects only what slk.pressSelects gives", [
  ...(psAt < 0 ? ['select.js: no slk.pressSelects'] : psBody.filter((l) => /return /.test(l) && !/return null;$/.test(l) && !/^\s+return target\.closest\('\.stream-in article\.msg, \.stream-in \.fm-run'\);$/.test(l)).map((l) => `select.js: pressSelects ${l.trim()}`)),
  ...(lineOf(selectRaw, /^\s+const el = slk\.pressSelects\(e\.target\);$/) < 0 ? ["select.js: the stream's click listener does not take its message from slk.pressSelects"] : []),
]);
// S3: the identity a click is checked against covers what its handler
// reads: every data-* attribute but the page's own marks (was, keys),
// which no press listener reads, and the message a layer outside it was
// opened for (data-of).
const pressListeners = [];
for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.js'))) {
  const text = raw(f).join('\n');
  for (const m of text.matchAll(/addEventListener\('(click|mousedown|pointerdown|mouseup|pointerup|touchend|auxclick|dblclick|contextmenu)'/g)) {
    let d = 0;
    let k = text.indexOf('(', m.index);
    const from = k;
    for (; k < text.length; k++) {
      if (text[k] === '(') d++;
      else if (text[k] === ')' && --d === 0) break;
    }
    pressListeners.push([f, text.slice(0, m.index).split('\n').length, text.slice(from, k + 1)]);
  }
}
rule("a press listener reads no data-* attribute the identity leaves out (was, keys), and the identity names the message a layer outside it was opened for (data-of)", [
  ...pressListeners.filter(([, , b]) => /dataset\.(was|keys)\b|data-(was|keys)\b/.test(b)).map(([f, n]) => `${f}:${n}: a press listener reads was or keys`),
  ...(lineOf(pageRaw, /^\s+else if \(el\.closest\('\[data-of\]'\)\) own\.push\(`of \$\{el\.closest\('\[data-of\]'\)\.dataset\.of\}`\);$/) < 0 ? ['page.js: identity does not name data-of'] : []),
  ...(lineOf(pageRaw, /filter\(\(\[k\]\) => !\['was', 'keys'\]\.includes\(k\)\)/) < 0 ? ['page.js: identity leaves out other data-* than was and keys'] : []),
]);
// S9b: a press's late click off its aim is refused, as at once, but one of
// a press that only closed a layer lands nothing, as at once, and one of
// a press that became a drag (slk.pressDrags) is the drop's, not a click.
rule("a late click off its aim is refused, unless its press only closed a layer (landsNothing) or became a drag (drags)", lineOf(pageRaw, /^\s+if \(again\.aim && !again\.landsNothing && !again\.drags && offAim\(e, again\.aim\)\) refuse\(again\);$/) < 0 ? ['page.js: a late click of a press that only closed a layer, or of one that became a drag, is judged off its aim'] : []);
// S6: Chrome sends no click for a mouse release on another element than
// its press's, or with its press's element taken out of the page: such a
// release is refused there, at its mouseup, and he is told. The release
// of a press that became a drag is the drop, and is not judged.
rule('a mouse release off the control or message its press aimed at (releasedOffAim), or with what it pressed gone or taken out and put back (detached on its aim), is refused at its mouseup (actEnded), unless the press became a drag (drags)', lineOf(pageRaw, /^\s+if \(a\.kind === 'press' && e\.type === 'mouseup' && a\.pointerType === 'mouse' && !a\.refused && !a\.landsNothing && !a\.drags && a\.aim\?\.on && \(a\.aim\.detached \|\| releasedOffAim\(a\)\)\) refuse\(a\);$/) < 0 ? ['page.js: no such refusal'] : []);
// A drag's release is no click on the row it pressed: the click the
// browser makes of it passes the gate unjudged (dragrows.js swallows
// it), and dragrows.js says so when the drag starts.
rule('the click of a press that became a drag is not judged against its aim (aimed), and dragrows.js marks the press when the drag starts (slk.pressDrags)', [
  ...(lineOf(pageRaw, /^\s+if \(a\.landsNothing \|\| a\.drags\) return true;$/) < 0 ? ['page.js: aimed judges the click of a press that became a drag'] : []),
  ...(lineOf(pageRaw, /^\s+if \(act\?\.kind === 'press' && !act\.released\) act\.drags = true;$/) < 0 ? ['page.js: slk.pressDrags does not mark the open press'] : []),
  ...(lineOf(raw('dragrows.js'), /^\s+slk\.pressDrags\(\);$/) < 0 ? ['dragrows.js: start does not call slk.pressDrags'] : []),
]);
// S9: a finger lifted off its aim is refused at its pointerup, where it
// lifted (the touch holds its pointerdown's element as the target), before
// its mousedown, mouseup and click come on what lies there. What lies at
// the point is compared with what lay there at the pointerdown (aim.under),
// not with the pointerdown's target, which Chrome's touch adjustment can
// move onto a control beside the point. A finger on what slk took out of
// the page is refused there too, as a mouse is at its mouseup.
rule('a touch released off its aim (judged where it lifted, elementFromPoint, against what lay there at its pointerdown), or with what it pressed gone or taken out and put back (detached on its aim), is refused at its pointerup', [
  ...(lineOf(pageRaw, /^\s+if \(a\.kind === 'press' && e\.type === 'pointerup'\) a\.up = \{ on: e\.pointerType === 'touch' \? liftedOn\(e, a\) : e\.target, x: e\.clientX, y: e\.clientY \};$/) < 0 ? ['page.js: a touch\'s release is not placed by liftedOn'] : []),
  ...(lineOf(pageRaw, /^\s+return !at \|\| at === a\.aim\?\.under \? e\.target : at;$/) < 0 ? ['page.js: liftedOn does not take the same element at the point as the press\'s own target'] : []),
  ...(lineOf(pageRaw, /^\s+a\.aim = pressAim = \{ .*under: e\.pointerType === 'touch' \? document\.elementFromPoint\(e\.clientX, e\.clientY\) : null \};$/) < 0 ? ['page.js: a touch\'s pointerdown does not note what lies at its point'] : []),
  ...(lineOf(pageRaw, /^\s+if \(a\.kind === 'press' && e\.type === 'pointerup' && e\.pointerType === 'touch' && a\.admitted && !a\.refused && !a\.landsNothing && a\.aim\?\.on && \(a\.aim\.detached \|\| releasedOffAim\(a\)\)\) refuse\(a\);$/) < 0 ? ['page.js: no refusal at a touch\'s pointerup, off its aim or with what it pressed taken out'] : []),
]);
// S9c: the aim is the element the press or key began on. One the page drew
// again in its place, with the same identity, is not; and a press whose
// element left the page at any time before its click, even if put back,
// is refused at the click too: a finger's comes after its pointerup, on
// what lies there now, at once or late.
rule('a click acts only on the element its press or key began on, never after that element left the page: isAim takes no control drawn again in its place, the press\'s element is watched until the next press, and a detached aim is refused at the click and off aim for a late click', [
  ...(lineOf(pageRaw, /^const isAim = \(c, aim\) => c === aim\.el && slk\.identity\(c\) === aim\.id;$/) < 0 ? ['page.js: isAim is not the same element with the same identity'] : []),
  ...(lineOf(pageRaw, /^  const on = pressAim\?\.on;$/) < 0 ? ['page.js: the observer does not watch the press\'s element until the next press'] : []),
  ...(!/\n  if \(!aim\) return true;\n  if \(aim\.detached\) return refuse\(a\);\n/.test(pageRaw.join('\n')) ? ['page.js: aimed does not refuse a click whose press\'s element left the page'] : []),
  ...(!/\nfunction offAim\(e, aim\) \{\n  if \(aim\.detached\) return true;\n/.test(pageRaw.join('\n')) ? ['page.js: offAim does not take a detached aim as off aim'] : []),
]);
// S9d: at a zero contact radius Chrome puts a tap's pointerdown on a
// control beside its point and its click on the element at the point: that
// click is a press on that text, judged as one (the still rule on its
// message at the pointerdown, the element never taken out), after the
// detached refusal, never as the control.
rule('a tap\'s click on the element at its point, its pointerdown put on a control beside it, is a press on that text: still at the pointerdown, never taken out, after the detached refusal', [
  ...(!/\n  if \(aim\.detached\) return refuse\(a\);\n(\s*\n)*  if \(e\.target === aim\.under && !slk\.acting\(e\.target\) && aim\.underStill && !aim\.underGone\) return true;\n/.test(pageRaw.join('\n')) ? ['page.js: aimed does not take a tap\'s click on its point as a press on that text, right after the detached refusal'] : []),
  ...(lineOf(pageRaw, /^    if \(u\) pressAim\.underStill = stillUnder\(e, u\);$/) < 0 ? ['page.js: the pointerdown does not judge the message at a tap\'s point by the still rule'] : []),
  ...(lineOf(pageRaw, /^  if \(pressAim\?\.under && !pressAim\.underGone && gone\(pressAim\.under\)\) pressAim\.underGone = true;$/) < 0 ? ['page.js: the element at a tap\'s point is not watched'] : []),
]);
// S5: slk's data while his button is down leaves the press his: the act
// it makes is the press itself (restOf: { ...mid }), with the press's own
// fields (closesAtClick, outsideOf, overLayer, pointerId, pressNo).
{
  const at = lineOf(pageRaw, /^function restOf\(mid\) \{$/);
  const end = pageRaw.findIndex((l, i) => i > at && l === '}');
  const body = at < 0 ? [] : pageRaw.slice(at + 1, end);
  rule("slk's data during his press makes the press's own rest: restOf's act is { ...mid }, admitted unless the page waits for his own request", [
    ...(at < 0 ? ['page.js: no restOf(mid)'] : []),
    ...(body.some((l) => /^\s+act = lastAct = \{$/.test(l)) && body.some((l) => /^\s+\.\.\.mid, closed: false, judged: false, /.test(l)) ? [] : ['page.js: restOf does not make its act from { ...mid }']),
    ...(body.some((l) => /^\s+admitted: !!c && !c\.waiting,$/.test(l)) ? [] : ['page.js: restOf does not admit the rest by the wait alone']),
  ]);
}
// S7: a commit takes out of the page only what it changes (Chrome sends
// no click for a press whose element left it): every stream and row list
// goes through one keyed update, slk.keyed, and only the whole container
// of another thread or team is replaced in a swap.
{
  const at = lineOf(pageRaw, /^slk\.swap = function swap\(container, stream, html, ids\) \{$/);
  const end = pageRaw.findIndex((l, i) => i > at && l === '};');
  const body = at < 0 ? [] : pageRaw.slice(at + 1, end);
  const k = lineOf(pageRaw, /^slk\.keyed = function keyed\(box, next, key = \(el\) => el\.id, deep = \(\) => false, merged = false\) \{$/);
  const kEnd = pageRaw.findIndex((l, i) => i > k && l === '};');
  const keyed = k < 0 ? [] : pageRaw.slice(k + 1, kEnd).map((l) => l.trim());
  const src = (f) => (scripts.get(f) || []).map((l) => l.trim());
  rule('a commit takes out of the page only what it changes: slk.keyed keeps what is unchanged, replaces what changed, removes what went and moves only on a change of order; slk.swap, the views, the Inbox and the channel list apply their commits through it, and a view row keeps its buttons while its keys stay', [
    ...(at < 0 ? ['page.js: no slk.swap'] : []),
    ...(k < 0 ? ['page.js: no slk.keyed'] : []),
    ...(keyed.includes('if (old && drawn.get(old)?.isEqualNode(el)) return old;') ? [] : ['page.js: slk.keyed does not keep an unchanged element']),
    ...(keyed.includes('const stays = new Set([...want, ...[...box.children].filter(pages)]);') && keyed.includes('for (const el of [...box.childNodes]) if (!stays.has(el)) el.remove();') ? [] : ['page.js: slk.keyed does not remove only what goes']),
    ...(keyed.includes('if (el === at) at = at.nextSibling;') && keyed.includes('else box.insertBefore(el, at);') ? [] : ['page.js: slk.keyed moves what is in order']),
    ...body.filter((l) => /replaceChildren|innerHTML|outerHTML|\.replaceWith\(|\.remove\(\)|insertBefore/.test(l) && l.trim() !== 'container.replaceChildren(html);').map((l) => `page.js: slk.swap ${l.trim()}`),
    ...(body.some((l) => l.trim() === 'slk.keyed(shown, [...next.children]);') ? [] : ['page.js: slk.swap does not apply the stream through slk.keyed']),
    ...(src('views.js').includes('slk.keyed(vin, [root], (el) => el.dataset.key, holdsRows);') && src('views.js').includes('slk.keyed(vhead, heads);') ? [] : ['views.js: draw does not apply the view through slk.keyed']),
    ...(src('inbox.js').includes("slk.keyed(list, [copy], (el) => el.dataset.key, (el) => !el.dataset.key && !!el.querySelector('[data-key]'));") ? [] : ['inbox.js: draw does not apply the Inbox through slk.keyed']),
    ...(src('list.js').some((l) => l.startsWith('slk.keyed(listSlot, [ls, ...own],')) ? [] : ['list.js: the list part does not apply the list through slk.keyed']),
    ...(src('views.js').includes("if (had && had.dataset.keys === acts.map((k) => k.key).join(' ')) continue;") ? [] : ["views.js: mark draws every row's buttons again"]),
    ...(src('shortcuts.js').some((l) => l.startsWith("if (d && d.dataset.team === slk.target(at.msg).team) slk.keyed(list, [...d.cloneNode(true).children],")) ? [] : ['shortcuts.js: the shortcuts are not applied through slk.keyed']),
    ...(src('presence.js').some((l) => l.startsWith("slk.keyed(body, [...data.querySelector('.me-rows').cloneNode(true).children], key,")) ? [] : ['presence.js: the presence rows are not applied through slk.keyed']),
  ]);
}
// S7b: no other place takes out what holds messages or rows but the named
// ones, each for its reason. Holders are the stream containers, the
// views', the Inbox's, the list's and the layers' rows; a take-out is a
// replaceChildren, replaceWith, innerHTML or outerHTML on one, or a loop
// that removes from one.
{
  const holder = /\b(container|shown|chanHead|head|channel|thread|vin|vhead|list|listSlot|was|hitsEl|rowsEl|lists|menuRows|cands|rows|chips|strip|body)\.(replaceChildren|replaceWith|innerHTML|outerHTML)\b|for \(const [a-zA-Z]+ of .*\b(vin|list|listSlot|container|shown|channel|thread|rowsEl|hitsEl)\b.*\.remove\(\)/;
  const FIRST = 'a first paint or an empty part: nothing in it to keep';
  const LAYER = "a layer's own body, drawn by the page when it opens or its own list changes, not by a commit of slk's";
  const named = [
    ['agents.js', 'strip.replaceChildren();', "the agents strip emptied: herdr's agents, not slk's"],
    ['agents.js', 'strip.replaceChildren(box);', "the agents strip: herdr's agents, not slk's"],
    ['allkeys.js', /^list\.replaceChildren\(\.\.\.\[\.\.\.rows\(\)\]\.map\(/, LAYER],
    ['threadstate.js', 'if (was) was.replaceWith(controls);', "the pinned thread's controls in the thread's header, drawn again only when slk changed them: they hold no messages or rows"],
    ['settings.js', 'body.replaceChildren(...out);', LAYER],
    ['foldall.js', 'if (!same) list.replaceChildren(...next);', LAYER],
    ['foldlist.js', 'if (!same) list.replaceChildren(...next);', LAYER],
    ['page.js', 'container.replaceChildren(html);', 'a swap to another thread or conversation, or the first paint: none of the old messages stays'],
    ['cmdline.js', 'cands.replaceChildren();', LAYER],
    ['cmdline.js', /^cands\.replaceChildren\(\.\.\.\(c && c\.names\.length > 1 \? c\.names\.map\(/, LAYER],
    ['complete.js', 'rows.replaceChildren();', LAYER],
    ['draftpreview.js', 'b.body.replaceChildren();', LAYER],
    ['draftpreview.js', 'if (b) b.body.replaceChildren(...root.childNodes);', LAYER],
    ['files.js', 'b.chips.replaceChildren(...kids);', "the box's attachment chips: the box's own, not a commit's"],
    ['forward.js', 'rowsEl.replaceChildren();', LAYER],
    ['jump.js', 'rowsEl.replaceChildren();', LAYER],
    ['palette.js', 'rowsEl.replaceChildren();', LAYER],
    ['marks.js', 'rowsEl.replaceChildren(...rows);', LAYER],
    ['people.js', 'rowsEl.replaceChildren();', LAYER],
    ['inbox.js', 'list.replaceChildren();', FIRST],
    ['inbox.js', "head.innerHTML = '<span class=\"chan\">Inbox</span>';", FIRST],
    ['inbox.js', 'head.replaceChildren(...[...(h?.childNodes || [])].map((n) => n.cloneNode(true)));', "the Inbox's header: it holds no rows"],
    ['list.js', 'listSlot.replaceChildren();', FIRST],
    ['pins.js', /^head\.innerHTML = '<span class="chan">Pins and bookmarks<\/span>/, FIRST],
    ['pins.js', /^body\.innerHTML = '<p class="note pins-note"/, FIRST],
    ['pins.js', /^lists\.replaceChildren\(Object\.assign\(document\.createElement\('p'\), \{ className: 'pempty'/, FIRST],
    ['pins.js', 'if (!was || !was.isEqualNode(data)) lists.replaceChildren(data.cloneNode(true));', 'KNOWN: the pins and bookmarks drawn whole when slk reads them again (each open, r): a row carries its index (data-i), so a pin added above changes every row below; named in docs/fork.md'],
    ['search.js', /^head\.innerHTML = '<label class="searchbar">/, FIRST],
    ['search.js', /^body\.innerHTML = '<p class="note search-note"/, FIRST],
    ['search.js', 'hitsEl.replaceChildren();', FIRST],
    ['search.js', 'hitsEl.replaceChildren(t.content);', "search's hits, drawn when the answer to his search comes: one answer per search"],
    ['search.js', "for (const old of hitsEl.querySelectorAll('.hit > .note')) old.remove();", "search's own notes under a hit, the page's"],
    ['shortcuts.js', /^else list\.replaceChildren\(Object\.assign\(document\.createElement\('p'\), \{ className: 'sc-none'/, FIRST],
    ['shortcuts.js', 'list.replaceChildren();', FIRST],
    ['presence.js', "head.replaceChildren(...data.querySelector('.me-now').cloneNode(true).childNodes);", "the presence menu's header: it holds no rows"],
    ['presence.js', /^body\.innerHTML = '<p class="me-title">Set a status<\/p>'/, LAYER],
    ['presence.js', /^body\.innerHTML = '<p class="me-title">Snooze for how many minutes\?<\/p>'/, LAYER],
    ['views.js', 'if (vhead.firstElementChild !== cover.head) vhead.replaceChildren(cover.head);', "a cover of the page's own put in when it opens (search, the Inbox, pins)"],
    ['views.js', 'if (vin.firstElementChild !== cover.body) vin.replaceChildren(cover.body);', "a cover of the page's own put in when it opens (search, the Inbox, pins)"],
    ['views.js', 'vhead.replaceChildren();', 'no view shows: the column goes back to the conversation'],
    ['views.js', 'vin.replaceChildren();', 'no view shows: the column goes back to the conversation'],
    ['views.js', "if (!cover) for (const el of vin.querySelectorAll('.vacts')) el.remove();", "no view shows and no cover: the rows' buttons go with it (a cover's rows keep their own: the Inbox's Mark done)"],
  ];
  const hits = find(holder).filter((h) => {
    const [, f, l] = h.match(/^([^:]+):\d+: (.*)$/);
    return !named.some(([nf, line]) => nf === f && (typeof line === 'string' ? line === l : line.test(l)));
  });
  const unused = named.filter(([nf, line]) => !(scripts.get(nf) || []).some((l) => (typeof line === 'string' ? line === l.trim() : line.test(l.trim()))));
  rule(`nothing else takes out what holds messages or rows: every replaceChildren, replaceWith, innerHTML and removing loop on such a holder is slk.keyed or on the named list (${named.length} named, ${named.filter(([, , why]) => why.startsWith('KNOWN')).length} of them known faults)`, [...hits, ...unused.map(([f, l]) => `named but not found: ${f}: ${l}`)]);
  check('(listed for reading) the named take-outs and why', true, named.map(([f, l, why]) => `${f}: ${typeof l === 'string' ? l : l.source} — ${why}`));
}
// S8: the page putting the cursor back in the top layer (cursorToTop)
// keeps where the layer gives it back on close (focusFrom): the move is
// the page's, not the cursor coming in from what the press focused.
{
  const at = lineOf(pageRaw, /^function cursorToTop\(\) \{$/);
  const end = pageRaw.findIndex((l, i) => i > at && l === '}');
  const body = at < 0 ? [] : pageRaw.slice(at + 1, end).map((l) => l.trim());
  const had = body.indexOf('const had = focusFrom.has(t);');
  const from = body.indexOf('const from = focusFrom.get(t);');
  const move = body.findIndex((l) => l.startsWith('if (slk.cursor(placeIn(t)'));
  const back = body.indexOf('if (had) focusFrom.set(t, from);');
  rule('cursorToTop keeps the layer\'s give-back place (focusFrom) across its own move of the cursor', at < 0 ? ['page.js: no cursorToTop'] : had >= 0 && from >= 0 && move > Math.max(had, from) && back > move ? [] : [`cursorToTop: had ${had}, from ${from}, the move ${move}, put back ${back}`]);
}
// S10: a cut press's release lands nothing, a touch's mousedown with it
// (it comes after the pointerup, with no pointerdown of its own).
rule("a cut press's touch mousedown lands nothing, as its release and click (the gate, cutPress)", lineOf(pageRaw, /^\s+if \(cutPress && \(release \|\| e\.type === 'mousedown'\)\) \{$/) < 0 ? ['page.js: cutPress does not take the mousedown'] : []);
// S11: an open question stays in the page through slk's redraw while its
// host does (ask.js: the marks take it off nowhere, and apply puts it
// back only where its host was drawn anew), and a press element taken out
// anyway is known (its aim's detached).
{
  const askRaw = raw('ask.js');
  const marksAt = lineOf(askRaw, /^\s+slk\.marks\.push\(\{$/);
  const marksEnd = marksAt < 0 ? -1 : askRaw.findIndex((l, i) => i > marksAt && /^\s{2}\}\);$/.test(l));
  const marksBody = marksAt < 0 ? [] : askRaw.slice(marksAt, marksEnd + 1);
  rule('an open question stays in the page through the marks while its host does (ask.js clear and apply), and a press element taken out while the button is down is noted on its aim (page.js, detached)', [
    ...(marksAt < 0 || marksEnd < 0 ? ['ask.js: no marks of the question'] : []),
    ...(marksBody.some((l) => /\.remove\(\)|scrollTop|keepScroll/.test(l)) ? ['ask.js: the marks take the question off or write a scroll'] : []),
    ...(marksBody.some((l) => /^\s+if \(!q \|\| \(q\.el\.isConnected && q\.host\?\.isConnected && q\.host\.contains\(q\.el\)\)\) return;$/.test(l)) ? [] : ['ask.js: apply puts back a question that stayed in its host']),
    ...(lineOf(pageRaw, /^\s+const gone = \(el\) => records\.some\(\(r\) => \[\.\.\.r\.removedNodes\]\.some\(\(n\) => n === el \|\| n\.contains\?\.\(el\)\)\);$/) < 0 || lineOf(pageRaw, /^\s+if \(on && !pressAim\.detached && gone\(on\)\) pressAim\.detached = true;$/) < 0 ? ['page.js: no observer of the pressed element taken out'] : []),
  ]);
}
// S12: around slk's redraw the marks (slk.marks, cleared and applied
// about every commit) take nothing of his off a stream: a question, a
// passing note, a fold row, the words on a message being edited, saved
// or deleted stay where they are and are brought up to date in apply.
// Every removal left in a mark's clear() is named here with its reason;
// a new one fails until it is named, and a named one gone fails as stale.
{
  const clears = [];
  for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.js')).sort()) {
    const ls = fresh(f);
    ls.forEach((l, i) => {
      const m = l.match(/^(\s*)clear\(\) \{$/);
      if (!m) return;
      for (let j = i + 1; j < ls.length && !new RegExp(`^${m[1]}\\},?$`).test(ls[j]); j++) {
        if (/\.remove\(\)|replaceChildren\(|innerHTML\s*=/.test(ls[j])) clears.push([f, ls[j].trim()]);
      }
    });
  }
  const clearNamed = [
    ['agents.js', "for (const el of document.querySelectorAll('.agent-pill')) el.remove();", "herdr's agents on a thread's replies line: inline in a line that stays, no control of their own (a press there is on the replies line), and not slk's"],
    ['press.js', "b.querySelector(':scope > .busy')?.remove();", 'the Sending word inside a Block Kit button waiting for slk: the button, what a press is on, stays'],
    ['pending.js', "for (const a of ownOf(el, '.taken-arc')) a.remove();", 'the arc inside what he pressed while slk has not answered: what he pressed stays, and the arc is under no pointer where it is no icon of a control'],
    ['delete.js', 'gone?.remove();', 'the gone state of a deleted thread: its stream is empty, with no message or layer of his in it'],
    ['threadstate.js', "for (const el of document.querySelectorAll('.ts-title, .ts-new')) el.remove();", "the pinned thread's title in the thread's header, not a stream and no control; and its New line, a divider of slk's with no control, drawn again in apply"],
    ['threadstate.js', 'sentenceRow.replaceChildren();', "the pinned thread's sentence under the thread's header, not a stream"],
    ['threadstate.js', 'lineRow.replaceChildren();', 'the line above the reply box, not a stream'],
    ['threadstate.js', 'noneRow.replaceChildren();', 'the "No thread is open" text, in a thread stream with no message in it'],
  ];
  const cl = named(clears, clearNamed);
  rule(`the marks take nothing of his off a stream around slk's redraw: every removal in a mark's clear() is named (${clearNamed.length}: ${clearNamed.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, [...cl.unnamed.map((x) => `unnamed: ${x}`), ...cl.stale.map((x) => `named but not found: ${x}`)]);
}
// S13: slk.keyed leaves where it is what the page put in a list it merges
// in place (one with no copy as slk drew it). Every element the page puts
// there is named: put beside an element of the channel list, a view, the
// Inbox or the presence menu (after, before, insertBefore), or into one of
// their merged parts (append, prepend). A new one fails until it is named,
// and a named one gone fails as stale.
{
  const LISTISH = /#list|\.ls\b|\.lsec|\.lviews|\.lrow|\.lhead|\.ws\b|\.vin\b|\.vrow|\.vlist|\.me-group|\.me-row|\[data-key/;
  const MERGED = /(\.ls|\.lsec|\.lviews|\.me-group)['"`]?\)?$/;
  const sites = [];
  for (const f of fs.readdirSync(assets).filter((x) => x.endsWith('.js')).sort()) {
    const ls = fresh(f);
    const from = new Map(); // a name -> the selector it was found by
    for (const l of ls) {
      const m = l.match(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*.*querySelector(?:All)?\((['"`])(.*?)\2/) || l.match(/for \(const ([A-Za-z_$][\w$]*) of .*querySelectorAll\((['"`])(.*?)\2/);
      if (m) from.set(m[1], m[3]);
    }
    for (const l of ls) {
      for (const m of l.matchAll(/\b([A-Za-z_$][\w$]*)\.(after|before|insertBefore|append|prepend)\(/g)) {
        const sel = from.get(m[1]);
        if (!sel || !LISTISH.test(sel)) continue;
        if ((m[2] === 'append' || m[2] === 'prepend') && !MERGED.test(sel)) continue;
        sites.push([f, l.trim()]);
      }
    }
  }
  const ownNamed = [
    ['jump.js', 'if (ws && ws.nextElementSibling !== jumpTo) ws.after(jumpTo);', "the Jump to button, after the workspace's name at the list's top"],
    ['list.js', 'if (row) row.after(listNote);', "the list's note, under the row it is about while it says something"],
    ['picker.js', 'if (ls && ls.firstElementChild !== head) ls.prepend(head);', "the t3 look's \"Slack\" heading at the list's top (picker.css shows it in the Slack and pick views only), with its filter button after it"],
  ];
  const own = named(sites, ownNamed);
  const keyedRaw = raw('page.js');
  rule(`what the page puts in a list slk.keyed merges in place stays there and is named (${ownNamed.length}: ${ownNamed.map(([f, , why]) => `${f}, ${why}`).join('; ')})`, [
    ...own.unnamed.map((x) => `unnamed: ${x}`),
    ...own.stale.map((x) => `named but not found: ${x}`),
    ...(lineOf(keyedRaw, /^\s+const pages = \(el\) => merged && el\.nodeType === 1 && !drawn\.has\(el\);$/) < 0 ? ["page.js: slk.keyed does not leave the page's own elements in a merged list"] : []),
  ]);
}
// S4: a key during a press that began over a layer is dropped until the
// press's click or its own end, also after its pointerup.
rule('a key during a press that began with a layer open is dropped until its click or its end, also after the pointerup (page.js, the gate: overLayer, released, pressDown)', lineOf(pageRaw, /^\s+if \(e\.type === 'keydown' && act\?\.kind === 'press' && act\.overLayer && \(!act\.released \|\| pressDown\) && !act\.closed\) \{$/) < 0 ? ['page.js: no such drop'] : []);
// One result for a refused press: the words a refusal shows are raised
// in refuse alone, a toast.
{
  const refuseAt = lineOf(pageRaw, /^function refuse\(a\) \{$/);
  const refuseEnd = refuseAt < 0 ? -1 : pageRaw.findIndex((l, i) => i > refuseAt && l === '}');
  const said = [...scripts].flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /The page moved\./.test(l))).filter(([f, i]) => !(f === 'page.js' && i > refuseAt && i < refuseEnd)).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`);
  const body = refuseAt < 0 ? '' : pageRaw.slice(refuseAt, refuseEnd).join('\n');
  rule('a refused press says so in one place, refuse (page.js), and says one thing, the toast', [
    ...said,
    ...(/^  if \(!a\.refused\) slk\.toast\(\(refusalSaid = a\.kind === 'key' \? 'The page moved\. Press again\.' : 'The page moved\. Click again\.'\)\);$/m.test(body) ? [] : ['page.js: refuse does not say the toast once']),
  ]);
  // Whether slk's own change moved his keys is counted in the commit path
  // alone: the place with its letters and the ground after the apply
  // against before it, before any writer takes the commit, so a writer
  // that takes it notes the count with its move in it. mayTake reads
  // the count; an act notes it at its start, and chosen when it is
  // written; nothing else.
  {
    const COUNT = 'if (!samePlace(was, after) || JSON.stringify(groundOf(was)) !== JSON.stringify(groundOf(after))) keysMovedBySlk++;';
    const uses = [...scripts.keys()].map((f) => [f, raw(f)]).flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /\bkeysMovedBySlk\b/.test(l))).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`);
    const allowed = [
      /^let keysMovedBySlk = 0;$/,
      (l) => l === COUNT,
      /^const mayTake = \(place\) => !!chosen && sameCounter\(counter, chosen\.gen\) && chosen\.keysMovedAt === keysMovedBySlk && isApproved\(place\);$/,
      /, keysMovedAt: keysMovedBySlk \};$/,
      /^keysMovedAt: c\.place === chosen\?\.place \? chosen\.keysMovedAt : keysMovedBySlk,$/,
    ];
    const strayUse = uses.filter((u) => !u.startsWith('page.js:') || !allowed.some((re) => (typeof re === 'function' ? re(u.replace(/^[^:]+:\d+: /, '')) : re.test(u.replace(/^[^:]+:\d+: /, '')))));
    const counted = uses.filter((u) => /keysMovedBySlk\+\+/.test(u));
    const countAt = pageRaw.findIndex((l) => l.trim() === COUNT);
    const wt = pageRaw.findIndex((l) => l.startsWith('slk.watchTyping = ('));
    const appliedAt = pageRaw.findIndex((l, i) => i > wt && l.trim() === 'choice.applied(seen);');
    const firstWriter = pageRaw.findIndex((l, i) => i > wt && /choice\.(terminalCommit|stayPut|moverCommit|ownCommit)\(/.test(l));
    const marks = [...scripts.keys()].map((f) => [f, raw(f)]).flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /\.keysMovedAt\s*=(?!=)|keysMovedAt:/.test(l))).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`);
    rule('slk\'s own change moving his keys is counted in one place, the commit path (watchTyping, after the apply and before the writers: the place with its letters and the ground against choice.look\'s before it); mayTake reads the count, and an act notes it at its start and chosen when written, alone (page.js)', [
      ...strayUse,
      ...(counted.length === 1 && wt >= 0 && appliedAt > wt && countAt > appliedAt && countAt < firstWriter ? [] : [`page.js: keysMovedBySlk counted at ${JSON.stringify(counted)}, not between choice.applied and the first writer of watchTyping`]),
      ...(marks.length === 2 && marks.some((m) => /, keysMovedAt: keysMovedBySlk \};$/.test(m)) && marks.some((m) => /keysMovedAt: c\.place === chosen\?\.place/.test(m)) ? [] : marks),
    ]);
  }
  // A double click is two presses: its dblclick starts no act, no script
  // listens for it, and aimed judges nothing at it.
  rule('a dblclick starts no act and raises nothing (page.js, actKinds, aimed; no listener in the page)', [
    ...(/press: \{ starts: \[[^\]]*'dblclick'/.test(pageRaw.join('\n')) ? ['page.js: a dblclick starts a press'] : []),
    ...(lineOf(pageRaw, /^\s+if \(!\['click', 'auxclick', 'contextmenu'\]\.includes\(e\.type\)\) return true;$/) < 0 ? ['page.js: aimed judges a dblclick'] : []),
    ...[...scripts].flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /['"]dblclick['"]|ondblclick/.test(l) && !/^\s+press: \{|^const releaseTypes|^const actKinds/.test(l))).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`),
  ]);
}
// A check's Chrome resolves 127.0.0.1 and nothing else, so no check can
// reach by its name an app that runs on this machine, a person's own
// signed-in one above all. Three files alone ask lib.mjs's browser() for
// loopback names, each for the ones it needs and no other:
// shortaddress.mjs; the behavior tests' page (behavior/harness/page.mjs),
// which asks for the agent role's name; and the harness's own test of a
// modifier pressed alone (page-modifier-alone.test.mjs), which asks for
// that name too: it listens in the page with script of its own, so it
// holds its Chrome's driver itself, where page.mjs hands a test the page
// and never the driver. No check and no other file under behavior/ asks,
// and none sets Chrome's resolver itself (browser() refuses that too).
{
  const repo = path.resolve(here, '../..');
  const mayAsk = {
    'tools/pagetest/shortaddress.mjs': "loopbackNames: ['t3slack.localhost', 'other.localhost'] });",
    'behavior/harness/page.mjs': "loopbackNames: ['t3slack-agent.localhost'] });",
    'behavior/harness/test/page-modifier-alone.test.mjs': "loopbackNames: ['t3slack-agent.localhost'] });",
  };
  const asks = [];
  const walk = (dir) => {
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const p = path.join(dir, f.name);
      const rel = path.relative(repo, p);
      if (f.isDirectory()) walk(p);
      else if (!f.name.endsWith('.mjs') || (p.startsWith(here + path.sep) && /^zz[_-]/.test(f.name)) || ['tools/pagetest/lib.mjs', 'tools/pagetest/static.mjs', 'tools/pagetest/reach.mjs'].includes(rel)) continue;
      else {
        const text = fs.readFileSync(p, 'utf8');
        const names = text.match(/loopbackNames\s*[:=][^\n]*/g) || [];
        if (/host-resolver-rules|host-rules/.test(text)) asks.push(`${rel} sets Chrome's resolver`);
        if (rel in mayAsk ? names.length !== 1 || names[0] !== mayAsk[rel] : names.length) asks.push(`${rel} asks for ${names.join(' | ') || 'no names, where it must ask for its own'}`);
      }
    }
  };
  walk(here);
  walk(path.join(repo, 'behavior'));
  rule("no file but shortaddress.mjs, the behavior tests' page.mjs and their harness's page-modifier-alone.test.mjs has its Chrome resolve a name (browser's loopbackNames), each asks for its own names alone, and none sets Chrome's resolver (reach.mjs holds what that leaves in reach)", asks);
}
// Every press a check sends goes through lib.mjs's b.cdp, which waits
// for the still time and fails a press refused at its start: no check
// opens a connection to Chrome of its own.
{
  const own = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !f.name.startsWith('zz_') && f.name !== 'lib.mjs' && f.name !== 'static.mjs' && /new WebSocket\(|Target\.attachToTarget|rawCdp/.test(fs.readFileSync(p, 'utf8'))) own.push(path.relative(here, p));
    }
  };
  walk(here);
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  if (!/const mouse = method === 'Input\.dispatchMouseEvent' && params\.type === 'mousePressed';\n\s+const finger = method === 'Input\.dispatchTouchEvent' && params\.type === 'touchStart';/.test(lib)) own.push('lib.mjs: b.cdp no longer judges each press at its start');
  rule('every press a check sends starts through lib.mjs (b.cdp: the still time waited, the press admitted, or refused by name)', own);
}
// The runner checks what each check reads against what the lists tool
// sees it reach (tools/page-test-reads.mjs), and a child process or a
// worker reads where that preload does not record it: no file here
// starts one, but lib.mjs (Chrome, which reads the page over the stub),
// static.mjs (git, and it reads the whole tree), slots-test.mjs and
// chrome-leaves-no-folder.mjs (no page asset in either). passes/ is no
// check: the runner's own (git), and the recorder a reused pass rests on,
// which names both modules to refuse the pass of a check that uses one.
{
  const own = [];
  const may = new Set(['lib.mjs', 'static.mjs', 'slots-test.mjs', 'chrome-leaves-no-folder.mjs', 'passes/passes.mjs', 'passes/reads.mjs']);
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (p !== path.join(here, 'fixture')) walk(p); }
      else if (/\.m?js$/.test(f.name) && !may.has(path.relative(here, p)) && /\bchild_process\b|\bworker_threads\b|\bnew Worker\(/.test(fs.readFileSync(p, 'utf8'))) own.push(path.relative(here, p));
    }
  };
  walk(here);
  rule("no check starts a child process or a worker, whose reads the runner's reads guard does not see (but lib.mjs, static.mjs, slots-test.mjs, chrome-leaves-no-folder.mjs and the runner's passes/)", own);
}
// No check works on the Mac's clipboard, which the person at this Mac is
// using: the page's clipboard in a check is lib.mjs's stand-in
// (clipboardStandIn, clipboardOf). So no file here sends Chrome a copy,
// cut or paste command (Chrome runs those on the Mac's clipboard), runs
// pbcopy or pbpaste, asks for the Mac's pasteboard, or sets Chrome's own
// clipboard permission, which the stand-in does not ask. lib.mjs is held
// to the same, and to the two lines that keep it so for what no pattern
// sees: b.cdp refuses such a command, and browser() puts the stand-in in
// every document.
{
  const real = /commands\s*:\s*\[[^\]]*\b(copy|cut|paste)|\bpbcopy\b|\bpbpaste\b|NSPasteboard|clipboard-(read|write)|clipboardReadWrite|clipboardSanitizedWrite/i;
  const hits = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && p !== path.join(here, 'static.mjs')) fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => real.test(l) && hits.push(`${path.relative(here, p)}:${i + 1}: ${l.trim().slice(0, 160)}`));
    }
  };
  walk(here);
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  if (!/const toMac = method === 'Input\.dispatchKeyEvent' && \(params\.commands \|\| \[\]\)\.find\(\(c\) => \/copy\|cut\|paste\/i\.test\(c\)\);\n\s+if \(toMac\) throw /.test(lib)) hits.push("lib.mjs: b.cdp no longer refuses Chrome's copy, cut and paste commands");
  if (!/await b\.cdp\('Page\.addScriptToEvaluateOnNewDocument', \{ source: `\(\$\{clipboardStandIn\}\)\(/.test(lib)) hits.push('lib.mjs: browser() no longer puts the stand-in clipboard in every document');
  rule("a check uses the stand-in clipboard (clipboardOf), never the Mac's", hits);
}
// A check waits for the still rule only through lib.mjs's untilClickActs,
// which asks slk.clickWaits again after each wait: a press after one
// sleep of its answer can land inside the still time (the sleep's clock
// is not the press's). A check may still read clickWaits to report or
// assert it. Nor does a check wait out the still time with a sleep of its
// own: a sleep whose length names the still time, or one of 380 to 1000
// ms that its line or the line above calls still, or that a press the
// page judges follows within 8 lines (a raw mousePressed or touchStart,
// or a check's own press helper) with no untilClickActs between. A press
// through lib.mjs's click and mouse waits by itself. stillSleeps lists
// the sleeps the rule allows, by file and line, each with its reason; a
// line it lists that the rule does not find fails too.
const stillSleeps = {
  'feedback.mjs:437': 'the double click\'s time (page.js, multiClick), not the still time: the press after it waits out that one itself',
  'still-folds.mjs:73': 'what a shut fold hides has to have lain under the pointer for longer than the still time, and is no control a click acts on meanwhile',
  // Long still on purpose: the cell needs what lies under the pointer to
  // have held still past the still time before slk moves it.
  'still-back-in-view.mjs:82': 'what goes out of view or comes back long still before the next scroll or change, so that only that one is judged',
  'still-bless.mjs:63': 'the twin under the pointer long still before his 1 px move and the script\'s move',
  'still-unseen.mjs:177': 'the mention long still before the picture\'s header moves it',
  'row-actions.mjs:327': 'the sidebar long still, the pointer resting off it, before the hover and the press in the same breath (the cell reads clickWaits)',
  // Owed to the still-time waits commit.
  'choice.mjs:507': 'owed to the still-time waits commit',
  'commit-keeps.mjs:341': 'owed to the still-time waits commit',
  'pointer.mjs:243': 'owed to the still-time waits commit',
  'pointer.mjs:323': 'owed to the still-time waits commit',
  'pointer.mjs:326': 'owed to the still-time waits commit',
  'pointer.mjs:503': 'owed to the still-time waits commit',
  'pointer.mjs:532': 'owed to the still-time waits commit: the still rule under test, to wait on the page\'s clock',
  'pointer.mjs:730': 'owed to the still-time waits commit: the still rule under test, to wait on the page\'s clock',
  'pointer.mjs:779': 'owed to the still-time waits commit',
  'pointer.mjs:794': 'owed to the still-time waits commit',
  'press-commit.mjs:141': 'owed to the still-time waits commit',
  'press-commit.mjs:234': 'owed to the still-time waits commit',
  'press-still.mjs:343': 'owed to the still-time waits commit',
  'press-still.mjs:569': 'owed to the still-time waits commit',
  'press-still.mjs:639': 'owed to the still-time waits commit',
  'press-still.mjs:655': 'owed to the still-time waits commit',
  'press-still.mjs:703': 'owed to the still-time waits commit',
  'press-under-blur.mjs:249': 'owed to the still-time waits commit',
  'still-clock/parts.mjs:212':'the mention long still in the middle of the stream before the cell\'s change moves it',
};
{
  const sleeps = [];
  const margins = [];
  const found = new Set();
  const rawPress = /mousePressed|touchStart|\b(?:press|rightPress|pressAt|abTap|tap)\(/;
  const comment = (l) => /^\s*\/\//.test(l);
  // A sleep that waits for a press: one within 8 lines, no
  // untilClickActs before it.
  const beforePress = (lines, i) => {
    for (const n of lines.slice(i + 1, i + 9)) {
      if (comment(n)) continue;
      if (n.includes('untilClickActs')) return false;
      if (rawPress.test(n)) return true;
    }
    return false;
  };
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'lib.mjs' && f.name !== 'static.mjs') {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        lines.forEach((l, i) => {
          if (comment(l)) return;
          const s = l.match(/\bsleep\(([^;]*)\)/);
          const ms = s && /^\d+$/.test(s[1].trim()) ? +s[1].trim() : NaN;
          if (s && (/still/i.test(s[1]) || (ms >= 380 && ms <= 1000 && (/still/i.test(l) || /still/i.test(lines[i - 1] || '') || beforePress(lines, i))))) {
            const at = `${path.relative(here, p)}:${i + 1}`;
            found.add(at);
            if (!stillSleeps[at]) margins.push(`${at}: ${l.trim()}`);
          }
          if (!l.includes('clickWaits')) return;
          const name = l.match(/(?:const|let|var)\s+(\w+)\s*=|^\s*(\w+)\s*=[^=]/);
          const v = name && (name[1] || name[2]);
          const slept = /\bsleep\(/.test(l) || (v && lines.slice(i + 1, i + 5).some((n) => new RegExp(`\\bsleep\\(\\(?${v}\\b`).test(n)));
          if (slept) sleeps.push(`${path.relative(here, p)}:${i + 1}: ${l.trim()}`);
        });
      }
    }
  };
  walk(here);
  rule('no check sleeps an answer of slk.clickWaits: it waits with untilClickActs (lib.mjs), which asks again until the page says 0', sleeps);
  rule('no check waits out the still time with a sleep of its own (stillSleeps lists the ones allowed, each with its reason): it waits with untilClickActs', margins);
  rule('every sleep stillSleeps allows is one the rule finds, at its line', Object.keys(stillSleeps).filter((at) => !found.has(at)));
}
// A check loads the page with lib.mjs's open and loads it again with
// reload: both wait until the new page is drawn (b.drawn), however long
// the machine takes. A check that sent Page.navigate itself and slept a
// second read a page slk had not fed yet, on a machine busy with other
// checks. So no check sends Page.navigate or Page.reload, or has the page
// load itself again (location.reload), but in the files rawLoads lists,
// each with how many it sends and why, and none of those is followed by
// a sleep; a file that sends fewer than it lists fails too.
//
// A sleep right after open or reload comes after the first draw, so it
// no longer stands for the page being loaded; it still stands for
// something being ready that the check does not name (the quiet after
// the first paint, a part that draws later). sleepsAfterLoad counts the
// ones each file has, all owed a wait for the thing itself: no file gains
// one, and a file that loses one says so here.
const sleepsAfterLoad = {
  'apps.mjs': 1, 'choice.mjs': 1, 'cmdline.mjs': 1, 'containers.mjs': 2, 'draftpreview.mjs': 1, 'fold.mjs': 1, 'home-lists.mjs': 2, 'inbox.mjs': 1,
  'listfilter.mjs': 1, 'listsort.mjs': 1, 'marks.mjs': 1, 'moves.mjs': 1, 'numbered-lists.mjs': 1, 'people.mjs': 1, 'pins.mjs': 1, 'placement/walk.mjs': 1,
  'presence.mjs': 1, 'searchhere.mjs': 1, 'still-shown.mjs': 1, 'threadkey.mjs': 1, 'toasts.mjs': 1, 'views.mjs': 1, 'zoom.mjs': 1,
};
const rawLoads = {
  'pending-stamp.mjs': [1, 'the cell holds the paint before slk\'s first answer, so it acts before the page is drawn; it waits for the new page\'s script instead'],
  'reach.mjs': [1, 'reads how Chrome answers an address, most of which must not load: there is no page to wait for'],
  'shortaddress.mjs': [1, 'reads Chrome\'s refusal of an address that must not resolve: there is no page to wait for'],
};
{
  const hits = [];
  const raws = {};
  const slept = {};
  const comment = (l) => /^\s*\/\//.test(l);
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'lib.mjs' && f.name !== 'static.mjs') {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        const name = path.relative(here, p);
        lines.forEach((l, i) => {
          if (comment(l)) return;
          const raw = /Page\.navigate|Page\.reload|location\.reload\(/.test(l);
          const loads = /\b(?:page|tab|b)\.(?:open\([^)]|reload\(\))/.test(l) && /\);\s*$/.test(l);
          if (!raw && !loads) return;
          const next = lines.slice(i + 1).find((n) => n.trim() && !comment(n)) || '';
          const sleeps = /^\s*await sleep\(/.test(next);
          if (loads && sleeps) slept[name] = (slept[name] || 0) + 1;
          if (!raw) return;
          const at = `${name}:${i + 1}`;
          raws[name] = (raws[name] || 0) + 1;
          if (raws[name] > (rawLoads[name]?.[0] || 0)) hits.push(`${at}: ${l.trim().slice(0, 120)} (open or reload of lib.mjs waits until the page is drawn)`);
          if (sleeps) hits.push(`${at}: a sleep follows the load: ${next.trim().slice(0, 80)}`);
        });
      }
    }
  };
  walk(here);
  rule(`no check gains a sleep right after open or reload: it waits for what the sleep stands for (sleepsAfterLoad counts the ${Object.values(sleepsAfterLoad).reduce((a, b) => a + b, 0)} owed, by file)`, [...new Set([...Object.keys(slept), ...Object.keys(sleepsAfterLoad)])].filter((f) => (slept[f] || 0) !== (sleepsAfterLoad[f] || 0)).map((f) => `${f}: ${slept[f] || 0} found, ${sleepsAfterLoad[f] || 0} listed`));
  rule(`a check loads and reloads the page through lib.mjs's open and reload, which wait until it is drawn, and never with Page.navigate, Page.reload or location.reload and a sleep (rawLoads lists the ${Object.keys(rawLoads).length} files that send one themselves, each with its reason)`, hits);
  rule('every load rawLoads allows is one the rule finds', Object.keys(rawLoads).filter((f) => (raws[f] || 0) !== rawLoads[f][0]).map((f) => `${f}: ${raws[f] || 0} found, ${rawLoads[f][0]} listed`));
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  rule('lib.mjs\'s open and reload end in drawn, which throws what the page still waits for', [
    ...(/b\.open = async \(url\) => \{\n\s+await b\.leaving\(\);\n\s+await b\.cdp\('Page\.navigate', \{ url \}\);\n\s+await b\.drawn\(\);\n\s+\};/.test(lib) ? [] : ['b.open does not end in b.drawn']),
    ...(/b\.reload = async \(\) => \{\n\s+await b\.leaving\(\);\n\s+await b\.cdp\('Page\.reload', \{\}\);\n\s+await b\.drawn\(\);\n\s+\};/.test(lib) ? [] : ['b.reload does not end in b.drawn']),
    ...(/throw new Error\(`the page was not drawn in \$\{DRAWN_IN \/ 1000\} s: \$\{waits\}`\);/.test(lib) ? [] : ['b.drawn does not throw what the page waits for']),
    ...(/^let version = 0;/m.test(scripts.get('page.js').join('\n')) && /^let firstPaintDue = false;/m.test(scripts.get('page.js').join('\n')) ? [] : ['page.js no longer has version and firstPaintDue, which b.drawn reads']),
  ]);
}
// A timed press (lib.mjs: a key or a refusedPress with at) goes out when
// the page's clock is at its moment, so no sleep stands before it: a
// sleep on this side's clock is the race the named time takes away.
{
  const hits = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'lib.mjs' && f.name !== 'static.mjs') {
        const lines = fs.readFileSync(p, 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l));
        lines.forEach((l, i) => /\b(?:key|refusedPress)\([^\n]*\bat: /.test(l) && /\bsleep\(/.test(lines[i - 1] || '') && hits.push(`${path.relative(here, p)}: ${l.trim()}`));
      }
    }
  };
  walk(here);
  rule('no check sleeps before a timed press (a key or a refusedPress with at): lib.mjs sends it once the page\'s clock is at its moment', hits);
}
// Before a press it judges, lib.mjs brings a page behind another tab to
// the front (b.seen) and waits out the still time on what the press
// lands on (b.untilClickActs): every press b.cdp sends that refusedPress
// did not name waits on both.
{
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  const seen = lib.match(/\n {2}b\.seen = async \(\) => \{\n[\s\S]*?\n {2}\};\n/)?.[0] || '';
  const libHits = [];
  if (!seen) libHits.push('lib.mjs: no b.seen = async () => {…}');
  if (seen && !/=== 'hidden'\) await b\.cdp\('Page\.bringToFront'/.test(seen)) libHits.push('lib.mjs: b.seen no longer brings a hidden page to the front');
  if (!/presses\.named\.set\(why[^\n]*\n\s+return rawCdp\(method, params\);\n\s+\}\n[^\n]*\n\s+await b\.seen\(\);\n\s+const still = await b\.untilClickActs\(\.\.\.points\);\n\s+if \(still\.left\) throw /.test(lib)) libHits.push('lib.mjs: b.cdp sends a press refusedPress did not name without b.seen first, or while the still time on what it lands on is running');
  rule('lib.mjs sends every press it judges to a page in front (b.seen) and after the still time on what it lands on (b.untilClickActs)', libHits);
}
// No check changes the page's clock (performance.now, Date, a timer
// function) but on the lines clockChanges lists, by file and line, each
// with its reason; a line it lists that the rule does not find fails too.
// The page compares performance.now() with an event's timeStamp and an
// element timing entry's times (the still rule, a paint's time against an
// input's): a check that skews performance.now moves those by the same
// skew (skewedWith), or a press waits on the wrong time. Frames and timers held,
// and Date stood still, move no time the still rule reads. Frames held
// alone do not hold the paint's stamp (element timing stamps the marker
// without them): a check holds the paint through paint/held.mjs.
const clockChanges = {
  'feedback.mjs:422': 'the page\'s 10 s timers kept for the check to run (the bound on a wait), its other timers run',
  'box-contract.mjs:1557': 'the page\'s frames come 400 ms late while a box\'s draw fails, as on a busy machine, and are given back once the row has waited',
  'paint/held.mjs:24': 'the page\'s paint held: its frames, with the stamp\'s marker hidden, for the checks that send an input before the paint',
  'paint/held.mjs:32': 'the paint given back: its frames run, the marker shown',
  'pointer.mjs:206': 'the held measures freed',
  'pointer.mjs:207': 'the page\'s measures held, its other frames run',
  'pointer.mjs:573':'the key act\'s 100 ms backstop kept until the keyup (holdBackstop), the page\'s other timers run',
  'press-still.mjs:96': 'the backstop\'s timer marked, and run at once by __backstopNow',
  'read.mjs:52': 'the skew, none at the start',
  'read.mjs:54': 'performance.now skewed, so the look\'s heartbeat and its idle minute pass without waiting a minute',
  'read.mjs:61': 'an event\'s timeStamp skewed with it (skewedWith)',
  'read.mjs:62': 'an element timing entry\'s renderTime skewed with it (skewedWith)',
  'read.mjs:63': 'an element timing entry\'s presentationTime skewed with it (skewedWith), and absent while __noPresentation is set',
  'read.mjs:140': 'the skew: the heartbeat\'s 15 seconds',
  'read.mjs:144': 'the skew: a minute with no input',
  'read.mjs:148': 'the skew: a minute more',
  'read.mjs:178': 'the skew: a minute with no input, in each box',
  'session-sent.mjs:297': 'the page\'s 30 s wait for slk\'s word on a sent message made 700 ms; its other timers run as asked',
  'session-stream.mjs:1204': 'Date set to the second slk drew the frame at, so the page\'s clock agrees with slk\'s and the turn\'s line counts on',
  'session-stream.mjs:1207': 'Date three seconds on',
  'session-stream.mjs:1209': 'Date a minute on',
  'session-stream.mjs:1211': 'Date given back',
};
const skewedWith = ['timeStamp', 'renderTime', 'presentationTime'];
{
  const changes = /['"](?:timeStamp|renderTime|presentationTime)['"]|\bperformance\.now\s*=[^=]|\bDate\.now\s*=[^=]|\b(?:window|globalThis|self)\.Date\s*=[^=]|\b(?:setTimeout|setInterval|requestAnimationFrame|clearTimeout|clearInterval|cancelAnimationFrame)\s*=[^=>]|defineProperty\(\s*(?:performance|Date|window|globalThis|self)\s*,\s*['"](?:now|Date|setTimeout|setInterval|requestAnimationFrame)['"]|__skew\s*[-+]?=[^=]/;
  const unlisted = [];
  const found = new Set();
  const alone = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      // clock/ is the checks' clock itself: it moves all of them together.
      if (f.isDirectory()) f.name !== 'clock' && walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'static.mjs') {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        let skews = false;
        const moves = new Set();
        lines.forEach((l, i) => {
          if (/^\s*\/\//.test(l) || !changes.test(l)) return;
          const at = `${path.relative(here, p)}:${i + 1}`;
          found.add(at);
          if (!clockChanges[at]) unlisted.push(`${at}: ${l.trim()}`);
          if (/\bperformance\.now\s*=[^=]|defineProperty\(\s*performance\b/.test(l)) skews = true;
          for (const t of skewedWith) if (l.includes(`'${t}'`) || l.includes(`"${t}"`)) moves.add(t);
        });
        if (skews && skewedWith.some((t) => !moves.has(t))) alone.push(`${path.relative(here, p)}: does not move ${skewedWith.filter((t) => !moves.has(t)).join(', ')}`);
      }
    }
  };
  walk(here);
  rule('no check changes the page\'s clock (performance.now, Date, a timer function, an event\'s or a paint\'s time) but on a line clockChanges lists with its reason', unlisted);
  rule('every clock change clockChanges lists is one the rule finds, at its line', Object.keys(clockChanges).filter((at) => !found.has(at)));
  rule('a check that skews performance.now moves an event\'s timeStamp and an element timing entry\'s times with it (skewedWith)', alone);
}
// A commands menu row whose words name a state (Star or Unstar, Mark or
// Unmark) sends the state those words promised: an open menu is not drawn
// again when slk changes it, so its run takes the entry items() drew it
// from, and star and command read the state from that entry (shown), not
// from slk's entry at the press.
{
  const h = raw('header.js');
  const s = lineOf(h, /^ {2}function items\(col\) \{$/);
  const body = s < 0 ? [] : h.slice(s, h.findIndex((l, i) => i > s && l === '  }') + 1);
  const toggles = body.map((l, i) => [l, s + i + 1]).filter(([l]) => /label: e\.\w+ \?/.test(l));
  rule('a commands menu row whose words name a state sends the state they promised: its run passes the entry the menu was drawn from, and star and command read it (header.js)', [
    ...(toggles.length >= 2 ? [] : [`header.js: ${toggles.length} rows with words that name a state, where star and :agent are 2`]),
    ...toggles.filter(([l]) => !/run: \(\) => \w+\(col, (?:'[\w-]+', )?e\) \}\);$/.test(l.trim())).map(([l, n]) => `header.js:${n}: ${l.trim()}`),
    ...(lineOf(h, /^\s+if \(e\) send\(col, \{ type: 'star', \.\.\.target\(e\), starred: !shown\.starred \}\);$/) >= 0 ? [] : ['header.js: star does not ask for the other state than shown showed']),
    ...(lineOf(h, /name === 'agent' \? \{ marked: !!shown\.agent \}/) >= 0 ? [] : ['header.js: :agent does not send the mark shown showed']),
  ]);
}
// A builder runs the checks of the area he changed (tools/page-test.sh
// --area NAME): every check's own line says one, and what else it
// says is a word the runner knows (tools/page-test-tiers.mjs).
{
  const checks = checkNames();
  rule('every check says its areas in its file ("// page-test: areas=NAME", tools/page-test-tiers.mjs), each one of tools/page-test-areas.txt, and no word the runner does not know', checks.flatMap((c) => {
    const { areas, wrong } = tierOf(c);
    return [...(areas.length ? [] : [`${c}: no area`]), ...areas.filter((a) => !areaNames().includes(a)).map((a) => `${c}: no area is named ${a}`), ...wrong.map((w) => `${c}: ${w} is no word of it`)];
  }));
  rule('every check clock/checks.mjs names is a check, and none is on both of its lists', [
    ...[...always, ...jumping, ...realOnly.keys()].filter((n) => !checks.includes(n)).map((n) => `${n}: no such check`),
    ...[...jumping].filter((n) => realOnly.has(n)).map((n) => `${n}: on both`),
  ]);
}
// The lists tool (tools/page-test-lists.mjs --reaches) names the checks
// that reach a file, by each way it follows that a plain import does not
// show: a module loaded by await import, a folder listed with
// fs.readdirSync, a folder placed by hand.
{
  const reaches = (p) => {
    try {
      return execFileSync(process.execPath, [path.join(here, '..', 'page-test-lists.mjs'), '--reaches', p], { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch (e) {
      return `the tool failed: ${String(e.stdout || e.message).trim()}`;
    }
  };
  // The fixture's path is in two strings, so that this file's own text
  // does not name it and reach it that way.
  const asks = [
    ['tools/pagetest/pointer/measures.mjs', 'pointer', 'by await import'],
    ['internal/gui/people.go', 'header', "by lib.mjs's listing of internal/gui"],
    ['tools/pagetest/fixture/workspaces/' + 'before.html', 'static', "by static's walk, placed by hand"],
  ];
  rule('the lists tool names the checks that reach a file through await import, a folder listed and a folder placed by hand (page-test-lists.mjs --reaches)', asks.flatMap(([p, n, how]) => {
    const got = reaches(p);
    return typeof got === 'string' ? [`${p}: ${got}`] : got.includes(n) ? [] : [`${p}: ${n} is not named (${how})`];
  }));
}
// The still clocks (page.js whenShown): a time a still rule reads is
// meant to be no earlier than the moment the reader could first see the
// change. A frame's own time can be (the
// argument requestAnimationFrame gives, document.timeline, an
// animation's currentTime), so no script under internal/gui/assets reads
// one, and every stamp takes its time from whenShown, which gives the
// presentationTime of its marker's frame and adds shownSlack.
{
  const assetScripts = fs.readdirSync(assets).filter((f) => f.endsWith('.js')).sort();
  const frameArgs = assetScripts.flatMap((f) => {
    const lines = raw(f);
    const src = lines.join('\n');
    return lines.flatMap((l, i) => [...l.matchAll(/requestAnimationFrame\(/g)].flatMap((m) => {
      const arg = l.slice(m.index + m[0].length);
      if (/^\(\)\s*=>/.test(arg)) return [];
      const name = arg.match(/^(\w+)\)/)?.[1];
      if (name && new RegExp(`function ${name}\\(\\)`).test(src)) return [];
      return [`${f}:${i + 1}: ${l.trim()}`];
    }));
  });
  rule('no script under internal/gui/assets takes a frame\'s time: every requestAnimationFrame callback takes no parameter', frameArgs);
  rule('no script under internal/gui/assets reads document.timeline, an animation\'s currentTime or performance.timeOrigin', assetScripts.flatMap((f) => raw(f).flatMap((l, i) => (/document\.timeline|\.currentTime\b|performance\.timeOrigin/.test(l) ? [`${f}:${i + 1}: ${l.trim()}`] : []))));
  // whenShown puts its marker into the page in the calling task (so it
  // paints in the change's frame or a later one) and gives each fn of
  // that marker the presentationTime its 'element' entry reports, plus
  // shownSlack. Three frames deep (three nested requestAnimationFrame
  // callbacks, then performance.now()) is only for a browser with no
  // 'element' entries, decided once at load.
  const src = pageRaw.join('\n');
  const ws = src.match(/^function whenShown\(fn\) \{\n([\s\S]*?)\n\}$/m)?.[1] || '';
  const wsLines = ws.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  const want = [
    'if (!shownByElement) {',
    'requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => fn(performance.now() + shownSlack))));',
    'return;',
    '}',
    'if (!shownMark) {',
    "const el = document.createElement('span');",
    "el.className = 'shown-mark';",
    "el.setAttribute('elementtiming', `shown-${++shownMarkN}`);",
    "el.setAttribute('aria-hidden', 'true');",
    'el.inert = true;',
    "el.textContent = '.';",
    'document.documentElement.append(el);',
    'const m = (shownMark = { el, fns: [], in: performance.now(), n: shownMarkN });',
    "shownMarks.set(el.getAttribute('elementtiming'), m);",
    'const end = () => {',
    'if (shownMark === m) shownMark = null;',
    '};',
    "if (document.visibilityState === 'hidden') requestAnimationFrame(() => end());",
    'else queueMicrotask(end);',
    '}',
    'shownMark.fns.push(fn);',
  ];
  const whenShownHits = [];
  if (JSON.stringify(wsLines) !== JSON.stringify(want)) whenShownHits.push(`whenShown is: ${wsLines.join(' ')}`);
  if (!/^const shownByElement = PerformanceObserver\.supportedEntryTypes\?\.includes\('element'\);$/m.test(src)) whenShownHits.push('shownByElement is not read once, at load, from PerformanceObserver.supportedEntryTypes');
  // The entries: each marker's fns get its presentationTime (or the time
  // the entry came, for one not after the marker went in) + shownSlack,
  // and the marker goes; an older marker with no entry takes a newer
  // one's time. (whenShown's want above: a visible page's marker ends
  // with the script run's microtasks, a hidden page's at the first frame.)
  const entryLines = (src.match(/^function markShown\(m, at\) \{\n[\s\S]*?\n\}\nif \(shownByElement\) \{\n[\s\S]*?\n\}$/m)?.[0] || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
  const entryWant = [
    'function markShown(m, at) {',
    "shownMarks.delete(m.el.getAttribute('elementtiming'));",
    'm.el.remove();',
    'for (const fn of m.fns) fn(at + shownSlack);',
    '}',
    'if (shownByElement) {',
    'new PerformanceObserver((l) => {',
    'let newest = null;',
    'for (const e of l.getEntries()) {',
    'const m = shownMarks.get(e.identifier);',
    'if (!m) continue;',
    'const given = e.presentationTime || e.renderTime;',
    'const at = given > m.in ? given : performance.now();',
    'markShown(m, at);',
    'if (!newest || m.n > newest.n) newest = { n: m.n, at };',
    '}',
    'if (newest) for (const m of shownMarks.values()) if (m.n < newest.n) markShown(m, newest.at);',
    "}).observe({ type: 'element' });",
    '}',
  ];
  if (JSON.stringify(entryLines) !== JSON.stringify(entryWant)) whenShownHits.push(`the marker's entries are taken as: ${entryLines.join(' ')}`);
  if ((src.match(/\bmarkShown\(/g) || []).length !== 3) whenShownHits.push('markShown is called from somewhere other than the entries');
  // The marker counts for an entry only while it paints: transparent ink,
  // opacity 0 or a place below the window got none (page.css).
  const css = fs.readFileSync(path.join(assets, 'page.css'), 'utf8');
  const markRule = css.match(/^\.shown-mark \{\n([\s\S]*?)\n\}$/m)?.[1].replace(/\s+/g, ' ').trim();
  if (markRule !== 'position: fixed; left: 0; top: 0; z-index: 2147483647; font: 1px/1px sans-serif; color: rgba(0, 0, 0, 0.01); pointer-events: none; user-select: none;') whenShownHits.push(`page.css .shown-mark is: ${markRule}`);
  const marksStyled = fs.readdirSync(assets).filter((f) => f.endsWith('.css')).reduce((n, f) => n + (fs.readFileSync(path.join(assets, f), 'utf8').match(/\.shown-mark\b/g) || []).length, 0);
  if (marksStyled !== 1) whenShownHits.push(`the stylesheets name .shown-mark ${marksStyled} times, not in its one rule only`);
  rule("whenShown gives a change the presentationTime of the frame its marker painted in ('element' entries), plus shownSlack; three frames deep only where the browser has no 'element' entries", whenShownHits);
  const slack = +pageRaw.join('\n').match(/^const shownSlack = (\d+);/m)?.[1];
  rule('shownSlack is a constant of 17 ms or more (a frame at 60 Hz)', slack >= 17 ? [] : [`shownSlack is ${slack}`]);
  // Each stamp is given a time only from whenShown's argument (t, inside a
  // whenShown((t) => { … }) block), a shownStamp, the press's own time for
  // a control the measure did not take (stillLeft), or a constant.
  const inWhenShown = new Set();
  pageRaw.forEach((l, i) => {
    const m = l.match(/^(\s*)whenShown\(\(t\) => \{$/);
    if (!m) return;
    for (let j = i + 1; j < pageRaw.length && pageRaw[j] !== `${m[1]}});`; j++) inWhenShown.add(j);
  });
  // There t is whenShown's value as given: no line of the block sets t
  // again or names another t, so a stamp's `= t` below is that value.
  const tMoved = [...inWhenShown].filter((i) => /\bt\s*(?:[-+*/%]=|=(?![=>]))|\+\+t\b|\bt\+\+|--t\b|\bt--|\b(?:const|let|var)\s+t\b|\bt\s*=>|\(\s*t\s*\)\s*=>/.test(pageRaw[i]));
  rule("in a whenShown((t) => { … }) block, t stays whenShown's value: no line sets it again or names another t", tMoved.map((i) => `page.js:${i + 1}: ${pageRaw[i].trim()}`));
  const allowed = [
    [/^scriptScrolled\.set\(doc \? document : el, shownStamp\(\)\);$/, false],
    [/^scriptScrolled\.set\(el, shownStamp\(\)\);$/, false], // a glide's end (slk.ownGlideEnd)
    [/^r\.moved = movedNow\(\);$/, false],
    [/^r = \{ box: boxOf\(c\), moved: \{ at: t \}, still: null, id: recordId\(c\) \};$/, false],
  ];
  // A stamp line is any line that writes a stamp's name, in any form: an
  // assignment, a compound one, ++ or --, or a destructuring target.
  const assign = String.raw`(?:[-+*/%&|^]|\*\*|<<|>>>?|&&|\|\||\?\?)?=(?!=)`;
  const writes = (n) => String.raw`(?<!\.)\b(?:${n})\s*${assign}|(?:\+\+|--)\s*(?:${n})\b|(?<!\.)\b(?:${n})\s*(?:\+\+|--)|\[[^\]]*(?<!\.)\b(?:${n})\b[^\]]*\]\s*=(?!=)|\{[^{}]*(?<!\.)\b(?:${n})\b[^{}]*\}\s*=(?!=)`;
  const stampLine = new RegExp(String.raw`\.moved\s*${assign}|\.moved\s*(?:\+\+|--)|(?:\+\+|--)\s*[\w.]*\.moved\b|scriptScrolled\.set\(|\bmoved:\s`);
  const stamps = pageRaw.flatMap((l, i) => {
    const s = l.trim();
    if (!stampLine.test(s) || /^moved: '/.test(s)) return [];
    // The measure's records take movedNow() or longAgo, nothing else.
    if (/\bmoved:\s/.test(s) && !/\.moved\s*=|scriptScrolled/.test(s) && !/^r = \{ box: boxOf/.test(s)) {
      const vals = [...s.matchAll(/\bmoved: ([^,}]+)/g)].map((m) => m[1].trim());
      return vals.every((v) => v === 'movedNow()' || v === 'longAgo') ? [] : [`page.js:${i + 1}: ${s}`];
    }
    const ok = allowed.some(([re, needsWS]) => re.test(s) && (!needsWS || inWhenShown.has(i)));
    return ok ? [] : [`page.js:${i + 1}: ${s}`];
  });
  rule('every still clock takes its time from whenShown (a record\'s moved, scriptScrolled), the press\'s own time or a constant', stamps);
  // whenShown and markShown are each bound once, by their function
  // declarations, and named nowhere but in a call: no alias or second
  // binding stands between a stamp and its marker's time. A comment is
  // // after a space or at the start of a line.
  const code = (l) => l.replace(/(^|\s)\/\/.*$/, '$1');
  const bound = [];
  for (const name of ['whenShown', 'markShown']) {
    let decls = 0;
    pageRaw.forEach((l, i) => {
      const c = code(l);
      for (const m of c.matchAll(new RegExp(String.raw`\b${name}\b`, 'g'))) {
        const called = /^\s*\(/.test(c.slice(m.index + name.length));
        if (called && /\bfunction\s+$/.test(c.slice(0, m.index))) decls++;
        else if (!called) bound.push(`page.js:${i + 1}: ${l.trim()}`);
      }
    });
    if (decls !== 1) bound.push(`${name} is declared ${decls} times, not once`);
  }
  rule('whenShown and markShown are each bound once, by their declarations, and named nowhere but in a call', bound);
  // The markers' state is written only where whenShown, markShown and the
  // handler of the marker's entries keep it.
  const body = (re) => {
    const s = pageRaw.findIndex((l) => re.test(l));
    let e = s;
    while (s >= 0 && e < pageRaw.length && pageRaw[e] !== '}') e++;
    return [s, e];
  };
  const homes = [body(/^function whenShown\(/), body(/^function markShown\(/), body(/^if \(shownByElement\) \{$/)];
  const markWrite = new RegExp(String.raw`${writes('shownMark|shownMarks|shownMarkN')}|\bshownMarks\.(?:set|delete|clear)\(`);
  const declared = /^(?:const shownMarks = new Map\(\);|let shownMark = null;|let shownMarkN = 0;)(?:\s*\/\/.*)?$/;
  const markWrites = pageRaw.flatMap((l, i) => (markWrite.test(code(l)) && !declared.test(l.trim()) && !homes.some(([s, e]) => s >= 0 && i > s && i < e) ? [`page.js:${i + 1}: ${l.trim()}`] : []));
  if (homes.some(([s]) => s < 0)) markWrites.push('whenShown, markShown or the handler of the marker\'s entries is not where this rule looks');
  rule("shownMark, shownMarks and shownMarkN are written only in whenShown, markShown and the handler of the marker's entries", markWrites);
  // A record's moved and scriptScrolled are stamps from shownStamp: it
  // starts each as { at: Infinity } and its whenShown block writes .at
  // once, whenShown's value unchanged. No other line of page.js writes an
  // .at, in any form. The measure hands its records one shownStamp
  // through movedNow, and its stamp is named nowhere else.
  const [ss] = body(/^function shownStamp\(\) \{$/);
  const ssWant = ['const s = { at: Infinity };', 'whenShown((t) => {', 's.at = t;', '});', 'return s;', '}'];
  const ssGot = ss < 0 ? [] : pageRaw.slice(ss + 1, ss + 1 + ssWant.length).map((l) => l.trim());
  const atWrite = new RegExp(String.raw`\.at\s*${assign}|\.at\s*(?:\+\+|--)|(?:\+\+|--)\s*[\w.]*\.at\b|\[[^\]]*\.at\b[^\]]*\]\s*=(?!=)|\{[^{}]*:\s*[\w.]*\.at\b[^{}]*\}\s*=(?!=)`);
  const atWrites = pageRaw.flatMap((l, i) => (atWrite.test(code(l)) && i !== ss + 3 ? [`page.js:${i + 1}: ${l.trim()}`] : []));
  if (ssGot.join('\n') !== ssWant.join('\n')) atWrites.unshift(`shownStamp is not ${ssWant.join(' ')}: ${ss < 0 ? 'not found' : ssGot.join(' ')}`);
  const mn = pageRaw.findIndex((l) => /\bmovedNow\s*=/.test(code(l)));
  if (mn < 1 || pageRaw[mn - 1].trim() !== 'let stamp = null;' || pageRaw[mn].trim() !== 'const movedNow = () => (stamp ||= shownStamp());') atWrites.push(`movedNow is not let stamp = null; const movedNow = () => (stamp ||= shownStamp());: ${mn < 0 ? 'not found' : pageRaw.slice(Math.max(0, mn - 1), mn + 1).map((l) => l.trim()).join(' ')}`);
  for (const [i, l] of pageRaw.entries()) if (/\bstamp\b/.test(code(l)) && i !== mn && i !== mn - 1) atWrites.push(`page.js:${i + 1}: ${l.trim()}`);
  rule("a stamp's .at is written only in shownStamp's whenShown block, once, as whenShown's value unchanged (s.at = t), and starts as Infinity; the measure's records take theirs through movedNow (stamp ||= shownStamp())", atWrites);
  // The script scrolls' stamps are read only by scrolledAt, unchanged
  // (a scroller the page is gliding reads as scrolled now, whatever its
  // stamp: slk.ownGlide), and scrolledByScript compares the newest with
  // t. No cell sees that
  // read come early: a pending stamp reads Infinity whatever is taken
  // from it, and no cell presses in the last ms of a script scroll's
  // still time.
  const sa = pageRaw.indexOf('const scrolledAt = (el) => {');
  const saWant = ['const scrolledAt = (el) => {', '  let at = scriptScrolled.get(document)?.at ?? -Infinity;', '  for (let n = el.parentElement; n; n = n.parentElement) at = Math.max(at, gliding.has(n) ? Infinity : (scriptScrolled.get(n)?.at ?? -Infinity));', '  return at;', '};', 'const scrolledByScript = (el, t) => t - scrolledAt(el) < clickStill;'];
  const saGot = sa < 0 ? [] : pageRaw.slice(sa, sa + saWant.length);
  const scrollReads = pageRaw.flatMap((l, i) => (/\bscriptScrolled\b/.test(code(l)) && !/^\s*scriptScrolled\.set\((?:doc \? document : )?el, shownStamp\(\)\);$/.test(l) && !/^const scriptScrolled = new WeakMap\(\);/.test(l) && !(sa >= 0 && i > sa && i < sa + 3) ? [`page.js:${i + 1}: ${l.trim()}`] : []));
  if (saGot.join('\n') !== saWant.join('\n')) scrollReads.unshift(`scrolledAt and scrolledByScript are not ${saWant.map((l) => l.trim()).join(' ')}: ${sa < 0 ? 'not found' : saGot.map((l) => l.trim()).join(' ')}`);
  rule("a script scroll's stamp is read only in scrolledAt, as it is, and scrolledByScript compares the newest with t (t - scrolledAt(el) < clickStill)", scrollReads);
  // A record's moved is read on five lines, each as it is: the test
  // hook, the measure's three compares that keep a still box (a control
  // that moved again, a message drawn again, one more of which shows),
  // and stillLeft's.
  const movedReadsWant = [
    'slk.movedAt = (el) => records.get(el)?.moved.at ?? null;',
    'if (t - r.moved.at >= clickStill) r.still = r.box;',
    'r = old ? { ...old } : msg ? { box, moved: movedNow(), still: t - msg.moved.at >= clickStill ? msg.box : msg.still, id } : { box, moved: movedNow(), still: null, id };',
    'const still = t - r.moved.at >= clickStill ? box : r.still;',
    'return inBox(r.still, x, y) ? 0 : Math.max(0, clickStill - (t - Math.min(r.moved.at, t)));',
  ];
  const movedReads = pageRaw.flatMap((l, i) => (/\.moved\.at\b/.test(code(l)) ? [[i, l.trim()]] : []));
  rule("a record's moved is read only on its five lines, as they are: slk.movedAt, the measure's compares (t - r.moved.at >= clickStill twice, t - msg.moved.at >= clickStill) and stillLeft's", [
    ...movedReads.filter(([, l]) => !movedReadsWant.includes(l)).map(([i, l]) => `page.js:${i + 1}: ${l}`),
    ...movedReadsWant.filter((w) => !movedReads.some(([, l]) => l === w)).map((w) => `missing: ${w}`),
  ]);
  // The limit of the rules above: they hold the writers, a stamp's .at,
  // the stamps' reads and the bindings by name; a value carried
  // through another name is beyond them, and the runtime cells hold there
  // (still-clock for a record's moved).
}
// A record's moved is a stamp, { at }: a check that reads a record from
// the page's records map reads its time as .moved.at, never .moved as a
// number. It holds the lines that take the record from records.get; one
// carried to another line is beyond it.
{
  const asNumber = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'static.mjs') {
        fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
          if (!/\brecords\.get\(/.test(l)) return;
          const names = [...l.matchAll(/\b(\w+)\s*=[^;=]*\brecords\.get\(/g)].map((m) => m[1]);
          const bare = new RegExp(String.raw`(?:\brecords\.get\([^)]*\)\??|\b(?:${names.join('|') || '(?!)'}))\.moved\b(?!\.at\b)`);
          if (bare.test(l)) asNumber.push(`${path.relative(here, p)}:${i + 1}`);
        });
      }
    }
  };
  walk(here);
  rule("no check reads a record's moved as a number: a record taken from records.get gives its time as .moved.at", asNumber);
}
// A key that opens one of the session panel's options is no key that
// acts on a thread in the sidebar (slk.pinned.keys: e settles, w
// snoozes): the same letter would do two things a column apart. The
// page's table (session.js, optionKeys) and slk's rows
// (threadpage_sessionoptions_fork.go) hold the same keys.
{
  const pinnedSrc = fs.readFileSync(path.join(assets, 'look-t3-pinned.js'), 'utf8');
  const sidebar = [...(pinnedSrc.match(/\n  keys: \{([\s\S]*?)\n  \},/)?.[1] || '').matchAll(/^\s*(\w+): '([^']+)'/gm)].map((m) => [m[2], m[1]]);
  const sessionSrc = fs.readFileSync(path.join(assets, 'session.js'), 'utf8');
  const panel = [...(sessionSrc.match(/const optionKeys = \{([^}]*)\};/)?.[1] || '').matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]);
  const goSrc = fs.readFileSync(path.join(here, '..', '..', 'internal', 'ui', 'threadpage_sessionoptions_fork.go'), 'utf8');
  const rows = [...goSrc.matchAll(/\{claudesession\.Option(\w+), "\w+", "(\w*)"\}/g)].filter((m) => m[2]).map((m) => [m[2], m[1].toLowerCase()]);
  const same = JSON.stringify(panel.map((p) => p.join(' ')).sort()) === JSON.stringify(rows.map((p) => p.join(' ')).sort());
  check('the sidebar\'s keys and the session panel\'s option keys are read (9 and at least 3), and slk\'s rows name the keys the page opens them with', sidebar.length === 9 && panel.length >= 3 && same, { sidebar, panel, rows });
  const taken = new Map(sidebar);
  rule('no key that opens a session option\'s menu is a key that acts on a thread in the sidebar (slk.pinned.keys)',
    panel.filter(([k]) => taken.has(k)).map(([k, option]) => `${k} opens the session's ${option} and is the sidebar's ${taken.get(k)}`));
}
// A file a comment names is in the repo: a comment of the page's assets,
// or of a script under tools/, that names a .md file, or a .json file in
// a folder, names one git tracks, by its path from the root or by the
// end of its path. What a comment rests on is where its next reader can
// open it. A name that starts with /, ~ or $ is a file outside the repo
// and is not asked about.
{
  const root = path.resolve(here, '../..');
  const tracked = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 1 << 27 }).split('\n').filter(Boolean);
  const inRepo = (name) => tracked.some((t) => t === name || t.endsWith(`/${name}`));
  const text = /\.(js|mjs|css|html|sh|py|txt)$/;
  const files = [
    ...fs.readdirSync(assets).filter((f) => text.test(f)).map((f) => path.join(assets, f)),
    ...tracked.filter((t) => t.startsWith('tools/') && text.test(t) && !/(^|\/)zz[_-]/.test(t)).map((t) => path.join(root, t)),
  ];
  // comment is the part of a line that is a comment: all of a line that
  // starts with a comment's mark, else what follows one after a space.
  const comment = (l) => (/^\s*(\/\/|#|\*|\/\*|<!--)/.test(l) ? l : /\s(?:\/\/|#)\s(.*)$/.exec(l)?.[1] || '');
  const unknown = [];
  for (const p of files) {
    if (!fs.existsSync(p)) continue; // tracked, and taken out of this tree
    fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
      for (const [name] of comment(l).matchAll(/[\w.~$/-]*\w\.(?:md|json)\b/g)) {
        const rel = name.replace(/^(\.\/)+/, '');
        if (/^[/~$]/.test(rel) || (rel.endsWith('.json') && !rel.includes('/')) || inRepo(rel)) continue;
        unknown.push(`${path.relative(root, p)}:${i + 1}: ${rel}`);
      }
    });
  }
  rule('a comment of the page\'s assets or of a script under tools/ names no .md file, and no .json file in a folder, that git does not track: say the fact in the comment, or name the tracked file or the code that says it', unknown);
}
// The page works in a browser with WebAssembly turned off (CLAUDE.md):
// no file under assets names it, a .wasm file, its streaming compile or
// its media type. Formatting is Go's on the server, or plain JavaScript.
// One mark for the part that has the keys (haskeys.js; docs/fork.md,
// "One mark for the part that has the keys"): the classes has-keys and
// keys-target are written in one place, haskeys.js, and haskeys.css is
// the one stylesheet that draws by them, so the mark has one look.
{
  const named = /has-keys|keys-target/;
  const sheets = fs.readdirSync(assets).filter((f) => f.endsWith('.css') && f !== 'haskeys.css').sort();
  rule('only haskeys.js writes the classes has-keys and keys-target, in one line, and only haskeys.css draws by them', [
    ...find(named, ['haskeys.js']),
    ...sheets.flatMap((f) => fs.readFileSync(path.join(assets, f), 'utf8').split('\n').flatMap((l, i) => (named.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 120)}`] : []))),
    ...((scripts.get('haskeys.js') || []).filter((l) => /classList\.(add|toggle)\(/.test(l)).length === 1 ? [] : ['haskeys.js: the classes are not written in exactly one line']),
  ]);
}
{
  const wasm = /WebAssembly|\.wasm\b|instantiateStreaming|application\/wasm/i;
  const hits = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.wasm$/i.test(f.name)) hits.push(path.relative(assets, p));
      else fs.readFileSync(p, 'latin1').split('\n').forEach((l, i) => wasm.test(l) && hits.push(`${path.relative(assets, p)}:${i + 1}: ${l.trim().slice(0, 120)}`));
    }
  };
  walk(assets);
  rule('no file the page loads uses WebAssembly: none names WebAssembly, a .wasm file, instantiateStreaming or application/wasm', hits);
}
// The list of actions (palette.js) has no list of its own: it shows what
// slk.runnable (page.js) reads from the registry the key line and All
// keys are drawn from (a mode's hints, slk.action, slk.key, slk.more).
// So what is registered there must be something it can run:
//   a key-line hint (outside a mode's all(), which is All keys' text)
//   has a run, unless its keys only move or type (keysOnly) or it is on
//   the named list labelOnlyForNow, each with why; a named one gone
//   fails as stale;
//   no slk.key is registered with a function that does nothing;
//   palette.js reads slk.runnable() and none of the registry's lists.
{
  const keysOnly = new Set(['j', 'k', 'h', 'l', '↑', '↓', '←', '→', 'Tab', 'Shift+Tab', 'Esc', 'Shift+↵', '⇧↵', 'a–z', 'A–Z']);
  const inALayer = 'in a layer or a field, where the list of actions does not open';
  const onAButton = "the browser's own Enter or Space on the message box's button that has the cursor: the list of actions takes the cursor from a button before it reads its rows (palette.js, open)";
  const optionsTogether = "the Claude Code panel's options, whose keys the line names together: each option's menu is a row of its own (slk.more in session.js)";
  const moveARule = "the two keys that move the cursor's rule up and down in a list of Folded messages' rules, named together: one press on the hint could say neither way, and they work in a layer, where the list of actions does not open";
  const labelOnlyForNow = [
    ['session.js', "'m', 'p'", optionsTogether],
    ['session.js', "'m', 'p', 'b'", optionsTogether],
    ['session.js', "'m', 'p', 'W', 'b'", optionsTogether],
    ['cmdline.js', "'↵'", inALayer],
    ['header.js', "'⌫'", inALayer],
    ['header.js', "'↵'", inALayer],
    ['listfilter.js', "'↵'", inALayer],
    ['pinned.js', "'y'", inALayer],
    ['pinned.js', "'n'", inALayer],
    ['pinnedtitle.js', "'↵'", inALayer],
    ['files.js', "'↵'", "the browser's own Enter on the file link that has the cursor"],
    ['box.js', "'Space'", onAButton],
    ['box.js', "'↵'", onAButton],
    ['forms.js', "'↵'", inALayer],
    ['edit.js', "'↵'", "the browser's own Enter on an edit's Save or Cancel that has the cursor, where no page key acts and the list of actions does not open (page.js)"],
    ['foldlist.js', "'K', 'J'", moveARule],
    ['foldall.js', "'K', 'J'", moveARule],
  ];
  const bare = [];
  for (const [f, lines] of scripts) {
    if (!f.endsWith('.js')) continue;
    let allEnds = null; // inside a mode's all(): the line that ends it
    for (const l of lines) {
      if (allEnds) {
        if (allEnds.test(l)) allEnds = null;
        continue;
      }
      const all = l.match(/^((\s*).*?)\ball: \(\) => (.*)$/);
      if (all && /[[{]$/.test(all[3])) allEnds = new RegExp(`^${all[2]}[\\]}]`);
      for (const m of (all ? all[1] : l).matchAll(/\{ keys: \[([^\]]*)\], label: [^{}]*\}/g)) {
        if (/\brun\b/.test(m[0])) continue;
        if (m[1].split(',').every((k) => keysOnly.has(k.trim().replace(/^'|'$/g, '')))) continue;
        bare.push([f, m[1]]);
      }
    }
  }
  const named = (f, keys) => labelOnlyForNow.some(([lf, lk]) => lf === f && lk === keys);
  const hits = {
    unnamed: bare.filter(([f, keys]) => !named(f, keys)).map(([f, keys]) => `${f}: ${keys}`),
    stale: labelOnlyForNow.filter(([lf, lk]) => !bare.some(([f, keys]) => f === lf && keys === lk)).map(([f, keys]) => `${f}: ${keys}`),
  };
  check(`every key-line hint has a run, so the list of actions can run it, but one whose keys only move or type, and the named ones (${labelOnlyForNow.length}: ${labelOnlyForNow.map(([f, keys, why]) => `${f} ${keys}, ${why}`).join('; ')})`, !hits.unnamed.length && !hits.stale.length, hits);
  rule('no slk.key is registered with a function that does nothing: the list of actions runs what the key runs', find(/slk\.key\([^)]*\(\) => \{\}/));
  const own = scripts.get('palette.js') || [];
  check('palette.js has no list of its own: it reads slk.runnable() and none of slk.keys, slk.actions, slk.modes, slk.mores', own.some((l) => l.includes('slk.runnable()')) && !own.some((l) => /slk\.(keys|actions|modes|mores)\b/.test(l)), own.filter((l) => /slk\.(keys|actions|modes|mores)\b/.test(l)));
}
// A colour that carries meaning is blue against yellow or orange, never
// red against green (CLAUDE.md). What carries meaning is a judgement, so
// the rule held here is wider: no file the page loads, and no Go file
// that writes its HTML, holds a red or a green colour (color/rule.mjs has
// the bands, and notState for one that carries no state).
{
  const samples = [
    ['a.css', 'a { color: #e5534b }', 'red'], ['a.css', 'a { color: #2DA44E }', 'green'], ['a.css', 'a { color: #f00 }', 'red'],
    ['a.css', 'a { background: rgba(46, 160, 67, .15) }', 'green'], ['a.css', 'a { color: hsl(0 70% 50%) }', 'red'], ['a.css', 'a { color: hsl(0 70 50) }', 'red'], ['a.css', 'a { color: hsl(120, 60, 40) }', 'green'], ['a.css', 'a { color: hsl(217 91 60) }', ''],
    ['a.css', 'a { color: oklch(62% 0.2 142) }', 'green'], ['a.css', 'a { border: 1px solid crimson }', 'red'],
    ['a.js', "el.style.color = '#3fb950';", 'green'], ['a.go', 'const bad = "#cf222e"', 'red'],
    ['a.css', 'a { color: #93bbf0 }', ''], ['a.css', 'a { color: #eab562 }', ''], ['a.css', 'a { color: #d97b57 }', ''],
    ['a.css', 'a { color: #2f2824 }', ''], ['a.css', '/* never #ff0000 against #00ff00 */', ''], ['a.css', '.red-letter { color: var(--blue) }', ''], ['a.css', 'a:hover .red {', ''],
    ['a.js', "document.querySelector('#add-row'); // #f00", ''], ['a.html', '&#128308;', ''],
  ];
  const wrong = samples.filter(([name, text, want]) => (redOrGreenIn(name, text)[0]?.hue || '') !== want).map(([name, text, want]) => `${name}: ${text}: want ${want || 'neither'}`);
  check('the colour rule knows a red and a green, in each way a colour is written, from the page\'s blue, amber, orange and greys', wrong.length === 0, wrong);
  const hits = [];
  const scan = (p, shown) => redOrGreenIn(path.basename(p), fs.readFileSync(p, 'utf8')).forEach((h) => hits.push(`${shown}:${h.line}: ${h.literal} is ${h.hue}`));
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(css|js|html|svg)$/.test(f.name)) scan(p, path.relative(assets, p));
    }
  };
  walk(assets);
  const goDir = path.resolve(here, '../../internal/gui');
  for (const f of fs.readdirSync(goDir)) if (f.endsWith('.go') && !f.endsWith('_test.go')) scan(path.join(goDir, f), `internal/gui/${f}`);
  rule('no file of the page holds a red or a green colour: draw what carries meaning in the page\'s blue (--blue) against its amber (--amber), beside a label or a shape; a red or green that carries no meaning gets a row in notState (tools/pagetest/color/rule.mjs)', hits);
}
// ---------- a key has one spelling ----------
// A key cap names its key the one way the page does (capSpelling): the
// reply box and an edit said Shift+↵ where the Claude Code panel's box
// said ⇧↵ for the same key. The Mac's command key keeps its sign (⌘+↵),
// as a Mac writes it. Read: every key a script or a Go template
// of the page writes in a key cap (<kbd>…</kbd>, slk.keyCap('…'), a
// hint's keys). capsKnown is a cap that still spells its key another
// way, by its file and the cap, with what its fix waits for; a row no
// cap has fails.
{
  const capSpelling = {
    'Shift+': ['⇧', 'shift+'], 'Ctrl+': ['⌃', 'Control+', 'ctrl+'], 'Alt+': ['⌥', 'Option+', 'Opt+', 'alt+'], '⌘+': ['Cmd+', 'Command+', 'Meta+'],
    '↵': ['Enter', 'Return', '⏎'], Esc: ['Escape', 'ESC'], '⌫': ['Backspace'], Tab: ['⇥'], '↑': ['Up'], '↓': ['Down'], '←': ['Left'], '→': ['Right'],
  };
  const capsKnown = [];
  const capsOf = (text) => [
    ...[...text.matchAll(/<kbd[^>]*>([^<`$%]+)<\/kbd>/g), ...text.matchAll(/\bkeyCap\('((?:[^'\\]|\\.)+)'\)/g)].map((m) => m[1]),
    ...[...text.matchAll(/\bkeys: \[((?:'(?:[^'\\]|\\.)*'|[\s,])*)\]/g)].flatMap((m) => [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((k) => k[1])),
  ];
  const other = (cap) => Object.entries(capSpelling).find(([, others]) => others.some((o) => (o.endsWith('+') ? cap.includes(o) : cap.split('+').includes(o) || (o.length === 1 && cap.includes(o)))));
  const breaches = (known, caps) => [
    ...caps.filter((c) => other(c.cap) && !known.some((k) => k.file === c.file && k.cap === c.cap)).map((c) => `${c.file}: the key cap "${c.cap}" spells ${other(c.cap)[0]} another way`),
    ...known.filter((k) => !caps.some((c) => c.file === k.file && c.cap === k.cap)).map((k) => `${k.file}: no key cap "${k.cap}" is left: take its row out of capsKnown`),
  ];
  const goDir = path.resolve(here, '../../internal/gui');
  const caps = [
    ...[...scripts].flatMap(([f, lines]) => capsOf(lines.join('\n')).map((cap) => ({ file: f, cap }))),
    ...fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go')).flatMap((f) => capsOf(fs.readFileSync(path.join(goDir, f), 'utf8')).map((cap) => ({ file: `internal/gui/${f}`, cap }))),
  ];
  rule(`a key cap spells its key the page's one way (capSpelling, static.mjs: ${Object.keys(capSpelling).join(' ')}): write the key that way in the cap`, breaches(capsKnown, caps));
  const own = [{ file: 'box.js', cap: 'Shift+↵' }, { file: 'box.js', cap: '⌥K' }, { file: 'edit.js', cap: 'Enter' }, { file: 'edit.js', cap: 'Center' }];
  check(`the key cap rule reads the page's caps (${caps.length}), fails on a symbol for a modifier and on a key's long name, passes a word that only holds one, and fails on a row no cap has`,
    caps.length >= 150 && breaches([], own).length === 2 && breaches([{ file: 'edit.js', cap: '⇧↵', waits: 'x' }], []).length === 1, { caps: caps.length, own: breaches([], own), stale: breaches([{ file: 'edit.js', cap: '⇧↵', waits: 'x' }], []) });
}
// The types the page never judges lost (page.js, neverNamed) are the ones
// slk names no outcome for: the quiet rows of pageActions.
{
  const lib = await import('./lib.mjs');
  const neverNamed = eval(pageSrc.match(/^const neverNamed = new Set\((\[.*\])\);$/m)?.[1] || '[]');
  check("page.js's list of the types slk names no outcome for (neverNamed) is slk's quiet rows", JSON.stringify([...neverNamed].sort()) === JSON.stringify([...lib.quietTypes].sort()), { page: neverNamed, slk: lib.quietTypes });
}

// ---------- a field's type goes to a canvas part by part ----------
// A script that measures words in a field's own type gives its canvas
// slk.canvasFont(cs). The font shorthand of a computed style (cs.font)
// reads empty where a font variant is set, as on a box drawn rich
// (richview.css, figures of one width), and a canvas given that keeps
// its own 10 px type: the reply box and the Claude Code panel's box cut
// their placeholder to a line of that type, and showed words a third
// wider than the box.
{
  const reads = (lines) => lines.flatMap((l, i) => (/\b(?:cs|getComputedStyle\([^)]*\))\.font\b/.test(l) ? [i + 1] : []));
  rule('no script reads the font shorthand of a computed style, which is empty where a font variant is set: slk.canvasFont(cs) is a field\'s type as a canvas takes it',
    [...scripts].flatMap(([f, lines]) => reads(lines).map((n) => `${f}:${n}: ${lines[n - 1].trim()}`)));
  check('the font rule fails on a canvas given cs.font, and passes one given slk.canvasFont(cs) and a read of the font\'s size',
    reads(['ruler.font = cs.font;', 'c.font = getComputedStyle(area).font;']).length === 2 && reads(['ruler.font = slk.canvasFont(cs);', 'const size = parseFloat(cs.fontSize);']).length === 0);
}

// Every press shows at once that it was taken (CLAUDE.md). Every action
// type slk takes is in the feedback table (feedback/table.mjs): pressed
// by feedback.mjs, listed as not pressed yet, or one no press sends. The
// page has one sign for the wait (pending.js), which every request of
// the reader's gets from slk.post: a script that draws a wait of its own
// is a row of ownSigns, with why.
{
  const lib = await import('./lib.mjs');
  const types = lib.actionRows.map((r) => r.type);
  const unpressed = Object.values(undriven).flat();
  const rows = [...presses.map((r) => r.type), ...unpressed, ...Object.keys(noPress)];
  rule('every action type slk takes is in the feedback table (tools/pagetest/feedback/table.mjs): add the action to presses with the press that sends it, and feedback.mjs holds it to the rule', [
    ...types.filter((t) => !rows.includes(t)).map((t) => `${t}: no row`),
    ...[...new Set(rows)].filter((t) => !types.includes(t)).map((t) => `${t}: a row for a type slk does not take`),
    ...unpressed.filter((t) => presses.some((r) => r.type === t) || t in noPress).map((t) => `${t}: listed as not pressed yet, and in another list`),
  ]);
  const alone = [...new Set([...lib.postedAlone.filter((t) => types.includes(t)), ...lib.quietTypes])].sort();
  check('the types the feedback table says no press sends are the ones slk lists as posted alone or quiet', JSON.stringify(Object.keys(noPress).sort()) === JSON.stringify(alone), { table: Object.keys(noPress).sort(), slk: alone });
  const signRe = /setAttribute\(\s*['"`]aria-busy['"`]|['"`]busy['"`]/;
  const counts = {};
  for (const l of find(signRe, ['pending.js'])) counts[l.slice(0, l.indexOf(':'))] = (counts[l.slice(0, l.indexOf(':'))] || 0) + 1;
  rule('a script draws no wait of its own: a request shows on what was pressed through the page\'s sign (pending.js; name what was pressed with slk.post\'s on), or the script is a row of ownSigns (tools/pagetest/feedback/table.mjs) with why and how many lines draw it', [
    ...Object.entries(counts).filter(([f, n]) => ownSigns[f]?.[0] !== n).map(([f, n]) => `${f}: ${n} lines set aria-busy or name 'busy', the table says ${ownSigns[f]?.[0] ?? 'nothing'}`),
    ...Object.keys(ownSigns).filter((f) => !counts[f]).map((f) => `${f}: a row, and no line of it draws a wait`),
  ]);
  check('the rule above finds a wait drawn each way', ["r.setAttribute('aria-busy', 'true');", "tell(msg, 'busy', 'Forwarding…');", "word.className = 'busy';"].every((l) => signRe.test(l)) && !signRe.test("r.removeAttribute('aria-busy');"), '');
}

// The hold is gone from the page, and with it slk.holding, slk.holds,
// slk.heldPainted, slk.seenPaint, slk.shownUntil, slk.holdMoved and
// slk.chordDrops. A script that read one would throw where it reads it
// (a branch made before the hold went may bring one in, on a path no
// check walks): no script names one, a line inside a cut choke point
// neither (the rule reads each script as written, raw).
{
  const gone = /\bslk\.(?:holding|holds|heldPainted|seenPaint|shownUntil|holdMoved|chordDrops)\b/;
  const names = (lines) => lines.flatMap((l, i) => (gone.test(l) ? [i + 1] : []));
  rule('no script of the page names a name the hold had (slk.holding, slk.holds, slk.heldPainted, slk.seenPaint, slk.shownUntil, slk.holdMoved, slk.chordDrops)',
    [...scripts.keys()].flatMap((f) => { const lines = raw(f); return names(lines).map((n) => `${f}:${n}: ${lines[n - 1].trim()}`); }));
  check('the rule fails on a script that asks slk.holding(), and passes one that asks slk.inAct()',
    names(['if (slk.holding()) return;']).length === 1 && names(['if (slk.inAct()) return;', 'const holding = 1;']).length === 0);
}
// What only the hold's gate read went after it: the ground a layer's
// acts work on, the part a layer was opened on (with the origin a layer
// could declare), his wheel turns as part of a place, the marks of a
// layer closed or a width moved since he chose, and choice's handing out
// of groundOk and closedOverNow, which only choice itself asks. No
// script names one, for the same reason. gone is the one list of them:
// how a line of a script names each (re), lines that do (bad), and lines
// that name a record that stays and reads alike (ok). The rule reads
// each script as written (raw), not as the cuts above left it: a line
// inside a choke point names one as well as any other.
{
  const word = (n) => new RegExp(`\\b${n}\\b`);
  // handedOut: choice hands n out again (a line of its returned object),
  // or a script asks choice for it by any spelling.
  const handedOut = (n) => new RegExp(`\\bchoice\\s*\\??\\.\\s*${n}\\b|\\bchoice\\s*(?:\\?\\.)?\\s*\\[\\s*['"\`]${n}['"\`]\\s*\\]|\\{[^}]*\\b${n}\\b[^}]*\\}\\s*=\\s*choice\\b|(?:^|[{,])\\s*${n}\\s*(?:[,:}]|$)`);
  const gone = [
    { name: 'layerActs', re: word('layerActs'), bad: ["const over = layerActs[l.name] || 'every ground part';"] },
    { name: 'actsOnParts', re: word('actsOnParts'), bad: ['for (const p of actsOnParts(l)) parts.add(p);'] },
    { name: 'originOf', re: word('originOf'), bad: ['if (originOf(slk.top())) 0;'] },
    { name: 'originAtOpen', re: word('originAtOpen'), bad: ['const o = originAtOpen(l, null, depth);'] },
    { name: 'originAt', re: word('originAt'), bad: ['originAt.set(l, part);'] },
    { name: 'openerNow', re: word('openerNow'), bad: ['const el = openerNow(l);'] },
    { name: 'pressedPart', re: word('pressedPart'), bad: ['const p = pressedPart(el, depth + 1);'] },
    { name: 'dispatchedOn', re: word('dispatchedOn'), bad: ['dispatchedOn = this;'] },
    { name: 'dispatchOver', re: word('dispatchOver'), bad: ['dispatchOver.port2.postMessage(0);'] },
    { name: "a layer's origin", re: /\borigin\s*:\s*(?:async\b|function\b|\(|[\w$]+\s*=>)|\.origin\s*(?:\?\.)?\s*\(/, bad: ['close: () => closeMenu(), origin: () => menu.col });', 'const declared = l.origin?.();', 'const declared = l.origin();'], ok: ["if (theme.origin === 'folder') return;", 'return [t.id, t.origin, t.path];', 'return location.origin;'] },
    { name: "a place's wheels", re: word('wheels'), bad: ['if (place.wheels !== was.wheels) return;', 'let wheels = 0;'], ok: ["addEventListener('wheel', measure, { passive: true });"] },
    { name: "choice's closedLayer", re: /(?<![.\w$])closedLayer\b/, bad: ["let closedLayer = '';", 'if (closedOver === chosen) closedLayer = part;'], ok: ['a.closedLayer = true;', 'if (a.pressedIn && !a.closedLayer) return;'] },
    { name: 'closedLayerNow', re: word('closedLayerNow'), bad: ['if (choice.closedLayerNow()) return;'] },
    { name: 'widthMoved', re: word('widthMoved'), bad: ['widthMoved = { to: part, ground: approved.keysIn };'] },
    { name: 'widthMovedNow', re: word('widthMovedNow'), bad: ['if (choice.widthMovedNow(part)) return;'] },
    ...['groundOk', 'closedOverNow'].map((n) => ({
      name: `choice.${n}`, re: handedOut(n),
      bad: [`if (choice.${n}(place)) return;`, `if (choice?.${n}(place)) return;`, `if (choice['${n}'](place)) return;`, `const { ${n} } = choice;`, `    ${n},`, `    ${n}: ${n},`, `  return { chosen: () => chosen, ${n} };`],
      ok: [`  const ${n} = (place) => !!chosen;`, `  const admits = (place) => isApproved(place) && !${n}(place) && ${n}(place);`],
    })),
  ];
  const hit = (l) => gone.some((g) => g.re.test(l));
  const scanned = (f) => raw(f);
  const names = (lines) => lines.flatMap((l, i) => (hit(l) ? [i + 1] : []));
  rule(`no script of the page names a record only the hold's gate read (${gone.map((g) => g.name).join(', ')})`,
    [...scripts.keys()].flatMap((f) => { const lines = scanned(f); return names(lines).map((n) => `${f}:${n}: ${lines[n - 1].trim()}`); }));
  const bad = gone.flatMap((g) => g.bad.map((l) => [g.name, l]));
  const ok = gone.flatMap((g) => (g.ok || []).map((l) => [g.name, l]));
  const missed = bad.filter(([, l]) => !hit(l));
  const taken = ok.filter(([, l]) => hit(l));
  const whole = scanned('page.js').filter(Boolean).length > scripts.get('page.js').filter(Boolean).length;
  check(`the rule fails on a line that names each of them (${bad.length} lines, every name of the ${gone.length} at least once), passes ${ok.length} lines that name a record that stays (a theme's origin, the act's own closedLayer, choice's own groundOk and closedOverNow), and reads page.js as written, the lines of its cut choke points too`,
    gone.every((g) => g.bad.length > 0) && !missed.length && !taken.length && whole, { missed, taken, whole });
}

// ---------- a list's row is a button to a screen reader ----------
// A row of a list in a column takes a click, and is no <button> as the
// conversation list's rows are: it says so by role="button". The row
// carries it where it holds no link, button or status of its own (a
// button's content is only its name); else the line the row starts with
// does, or the button the row draws. Each such list is a row here: the Go file
// that draws it, what it draws, what every line of the file that opens
// one matches, and the role as that line writes it. A list added here is
// added to page.js's rowButton, which keeps the pointer's press on it as
// it is on any other part of the row.
{
  const goDir = path.join(assets, '..');
  const whereLine = [/<div class="where"/, '<div class="where" role="button">'];
  const rowLists = [
    ['pins.go', 'a pin or a bookmark', /<div class="prow"/, '<div class="prow" role="button" '],
    ['search.go', 'the line a search result starts with', ...whereLine],
    ['threadsview.go', 'the line a Threads row starts with', ...whereLine],
    ['activityview.go', 'the line an Activity row starts with', ...whereLine],
    ['draftsview.go', 'the line a Drafts row starts with', ...whereLine],
    ['inbox.go', 'the line an Inbox row starts with', ...whereLine],
    ['apphome.go', "the button of an app's Home row", /<span class="(?:btn hbtn|` \+ cls \+ `)"/, '" role="button"'],
  ];
  const noRole = (file, what, lines, opens, role) => {
    const drawn = lines.flatMap((l, i) => (opens.test(l) ? [[l, i + 1]] : []));
    if (!drawn.length) return [`internal/gui/${file}: no line draws ${what} as this rule knows it`];
    return drawn.filter(([l]) => !l.includes(role)).map(([l, n]) => `internal/gui/${file}:${n}: ${what} is drawn with no role="button": ${l.trim().slice(0, 100)}`);
  };
  rule('a row of a list that takes a click is a button to a screen reader: its renderer writes role="button" on the row, or on the line the row starts with or the button it draws where the row holds a link, a button or a status of its own',
    rowLists.flatMap(([file, what, opens, role]) => noRole(file, what, fs.existsSync(path.join(goDir, file)) ? fs.readFileSync(path.join(goDir, file), 'utf8').split('\n') : [], opens, role)));
  const pin = rowLists[0];
  check('the rule above fails on a row drawn with no role and on a renderer that draws no row, and passes a row drawn with its role',
    noRole('x.go', 'a row', ['<div class="prow" data-i="%d">'], pin[2], pin[3]).length === 1 && noRole('x.go', 'a row', ['<p>'], pin[2], pin[3]).length === 1 && noRole('x.go', 'a row', ['<div class="prow" role="button" data-i="%d">'], pin[2], pin[3]).length === 0);
  rule('every selector of a script that names role="button" leaves a list\'s row out (:not(${rowButton}), page.js): such a row cannot take the cursor, and its press is the browser\'s',
    find(/\[role="button"\]/).filter((l) => !l.includes(':not(${rowButton})')));
}
done();
// page-test: fast gate areas=hold-press,server

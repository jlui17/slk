import { assetNames, check, here } from '../lib.mjs';
import { at, between, block, cut, fresh, rule, scripts } from './helpers.mjs';
import { applies, ended, guard, views } from './10-only-his-act.mjs';

// ---------- Writes: every listener's event is an act's, or passive ----------
// A write goes from inside a gated act's event (page.js, actTypes and the
// focus moves inside it) or on that act's ticket (slk.ticket, a since
// token). A listener on any other event can write nothing on its own
// (slk.post refuses it), and is one of these, each for a reason.
export const passive = {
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
const posting = [];
for (const f of assetNames().filter((x) => x.endsWith('.js') || x.endsWith('.html'))) {
  fresh(f).forEach((l, i) => /method:\s*'POST'|\.open\(\s*'POST'/i.test(l) && posting.push([f, i + 1]));
}
const linesOf = (f) => posting.filter(([x]) => x === f).map(([, n]) => n);
const postFiles = new Set([...posting.map(([f]) => f), ...Object.keys(postSites)]);
rule('the page POSTs only where the rule names, as often as it names',
  [...postFiles].filter((f) => linesOf(f).length !== (postSites[f]?.[0] ?? 0)).map((f) => `${f}: POST at lines ${linesOf(f).join(', ') || 'none'}, the rule names ${postSites[f]?.[0] ?? 0}`));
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

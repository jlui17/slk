import fs from 'node:fs';
import path from 'node:path';
import { assetNames, assetText, assets, check, here } from '../lib.mjs';
import { at, block, code, isRules, named, pageRaw, raw, rule } from './helpers.mjs';
import { declared } from './25-where-an-act-lands.mjs';
import { shown } from './40-names-he-reads.mjs';
import { writes } from './60-scroll-writers.mjs';

// The still clocks (page.js whenShown): a time a still rule reads is
// meant to be no earlier than the moment the reader could first see the
// change. A frame's own time can be (the
// argument requestAnimationFrame gives, document.timeline, an
// animation's currentTime), so no script under internal/gui/assets reads
// one, and every stamp takes its time from whenShown, which gives the
// presentationTime of its marker's frame and adds shownSlack.
{
  const assetScripts = assetNames().filter((f) => f.endsWith('.js')).sort();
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
  const css = assetText('page.css');
  const markRule = css.match(/^\.shown-mark \{\n([\s\S]*?)\n\}$/m)?.[1].replace(/\s+/g, ' ').trim();
  if (markRule !== 'position: fixed; left: 0; top: 0; z-index: 2147483647; font: 1px/1px sans-serif; color: rgba(0, 0, 0, 0.01); pointer-events: none; user-select: none;') whenShownHits.push(`page.css .shown-mark is: ${markRule}`);
  const marksStyled = assetNames().filter((f) => f.endsWith('.css')).reduce((n, f) => n + (assetText(f).match(/\.shown-mark\b/g) || []).length, 0);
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
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && !isRules(p)) {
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

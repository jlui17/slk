// What the session runs in the background, in the Claude Code panel
// (internal/gui/sessionwork.go, session-work.css, session.js): one quiet
// line at the transcript's end while anything runs there, a rank under
// Working: grey, nothing turning, the turn rule's gap above it in every
// form. It has the transcript's own shape: its work's icon, then the
// words, and on a line that opens a chevron at the line's end. One task
// is on the line
// by its name, its kind before it when it is not a command, and when it
// started; when both do not fit the time goes first, and the line opens
// to it under the name; then the name is cut, at its last character that
// fits, and the line opens to the name whole around its time. More are
// counted by kind and fold under the line, a row each in the line's
// order, each a tool call's line: its kind, its name on that one line in
// the row's own face, cut at the row's end, whole in its title, and its
// time; a row whose name is cut opens to it, and the row he opened stays
// open as other work ends. r or a click opens the list, and o leaves it
// alone; r brings the list into view from anywhere in the
// transcript. It changes as work ends and goes when none is left; an end
// is a line that starts its turn and says how, in the same two shapes (a
// failed one by a triangle before its words and the word, the same
// whether its name fits or is cut; one whose name is cut opens to it, by
// a click or o, its first line kept in view); an agent's work wears
// Claude's mark where a command's wears the tool calls' icon, and so does the
// transcript's own Agent call; a name is in its line's own face whatever
// its kind; with the transcript at
// its end no line of text is sliced by its top edge; it shows again
// after slk restarted, and says it
// does not know after lines slk missed, with a question mark for its
// icon; and a command of hostile marks shows as the text it is. The sessions are the fake claude's background scenarios
// (fixture/session/work-*). Shot at 1440 and 760, and at 1100 where the
// panel is narrowest, the keys in the panel.
// Run on lib.mjs's stub and headless Chrome; every name is invented.
//
//   node tools/pagetest/session-work.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture, turnTimed } from './lib.mjs';

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const fx = (st, n) => read('session', st, `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];

const state = { name: 'following' };
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => quiet('thread'),
  box: () => quiet('box'),
  pinned: () => fx(state.name, 'pinned'),
  'thread-state': () => fx(state.name, 'thread-state'),
  session: () => fx(state.name, 'session'),
};
const s = await stub({
  part: (n) => parts[n]?.(),
  parts: Object.keys(parts),
  action(b, res) {
    res.statusCode = 202;
    res.end();
  },
});

const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};
const shown = () => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-head .st')`);
// show has slk draw the state name, and waits until the page drew it: the
// transcript's text is the state's.
const show = async (name) => {
  state.name = name;
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  await until(shown);
  await until(() => js(`(() => {
    const want = new DOMParser().parseFromString(${JSON.stringify(turnTimed(fx(name, 'session')))}, 'text/html').querySelector('[data-slot="talk"]');
    return document.querySelector('#session .sp-scroll')?.textContent === want.textContent;
  })()`));
  await sleep(150);
};
// work is what the page draws of the background work now. Its line is
// what a reader sees of it, in the order he sees it: nothing the page
// hides.
const work = () => js(`(() => {
  const p = document.getElementById('session');
  const t = p.querySelector('.sp-scroll');
  const vis = (e) => !!e && e.getClientRects().length > 0 && e.checkVisibility({ visibilityProperty: true });
  // Where a line's words end: its box less the ring's room at its right (end), and before the chevron's place where it has one (before).
  const end = (r) => r.getBoundingClientRect().right - parseFloat(getComputedStyle(r).paddingRight);
  const before = (r) => { const c = r.querySelector(':scope > .sp-chev'); return c && c.getClientRects().length ? c.getBoundingClientRect().left - parseFloat(getComputedStyle(r).columnGap) : end(r); };
  const txt = (e) => e.innerText.replace(/\\s+/g, ' ').trim();
  const ink = (v) => { const i = document.createElement('i'); i.style.color = 'var(' + v + ')'; document.body.append(i); const c = getComputedStyle(i).color; i.remove(); return c; };
  const tone = (e) => { const c = getComputedStyle(e).color; return c === ink('--pn-amber') ? 'amber' : c === ink('--blue') ? 'blue' : c === ink('--ink-muted') ? 'grey' : c; };
  const line = t.querySelector('.sp-work');
  const fold = t.querySelector('details.sp-workfold');
  const whole = fold || line;
  const box = t.getBoundingClientRect();
  // The transcript's top edge as the reader has it: the scroller's top,
  // lowered by what the page clips off it. A line of text the edge runs
  // through is sliced; one wholly above it is gone, and is not in view.
  const clip = getComputedStyle(t).clipPath.match(/^inset\\(([\\d.]+)px/);
  const edge = box.top + (clip ? parseFloat(clip[1]) : 0);
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= edge - 1 && r.bottom <= box.bottom + 1 && r.left >= box.left - 1 && r.right <= box.right + 1; };
  const round = (n) => Math.round(n * 2) / 2;
  const x = (e) => vis(e) ? round(e.getBoundingClientRect().left - box.left) : null;
  const lines = (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
  // A word the page broke: needless when it would fit a line of its name whole.
  const broken = (code) => [...code.querySelectorAll('.sp-w')].filter((w) => w.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(code).lineHeight)).map((w) => {
    const c = w.cloneNode(true); c.style.cssText = 'display:inline-block;white-space:nowrap;max-width:none;position:absolute;visibility:hidden'; code.append(c);
    const need = c.getBoundingClientRect().width; c.remove();
    return { word: txt(w), needless: need <= (code.clientWidth || code.parentElement.clientWidth) };
  });
  // The spaces of a name on one line: the widest space's own width, and the gaps between its words in the widths of one character.
  const spaces = (code) => {
    const ch = document.createElement('span'); ch.textContent = '0'; ch.style.cssText = 'position:absolute;visibility:hidden;margin:0'; code.append(ch);
    const one = ch.getBoundingClientRect().width; ch.remove();
    const own = [...code.childNodes].filter((n) => n.nodeType === 3).map((n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect().width; });
    const ws = [...code.querySelectorAll('.sp-w')].map((w) => w.getBoundingClientRect());
    const gaps = ws.slice(1).map((w, i) => Math.round(10 * (w.left - ws[i].right) / one) / 10);
    return { own: Math.round(10 * Math.max(0, ...own)) / 10, gaps: [Math.min(...gaps), Math.max(...gaps)] };
  };
  // A tool call's line (a row of the list is one): its summary r, with
  // its icon, the one mark at its start (marks counts the marks there),
  // whether it opens (glyph: 'chevron' when it has the chevron, which
  // is then the last thing on the line: chevEnd), its verb or kind,
  // what it acts on, and a row's time. A row of the list holds its name
  // and its time in one piece (.sp-what): cells has them as he reads
  // them, the name then the time.
  // early is the lines of an opened name that end before they must: a
  // line breaks only where its next word would not fit before the row's
  // end, or, on the line the time stands on, before the time.
  const early = (r, code, age) => {
    const rows = [];
    for (const b of [...code.querySelectorAll('.sp-w')].map((w) => w.getBoundingClientRect()).filter((b) => b.width > 0)) {
      if (rows.length && Math.abs(rows.at(-1)[0].top - b.top) < 4) rows.at(-1).push(b); else rows.push([b]);
    }
    return rows.slice(0, -1).map((l, i) => {
      const beside = vis(age) && Math.abs(age.getBoundingClientRect().top - l[0].top) < 6;
      return { line: i + 1, ends: round(l.at(-1).right), next: round(rows[i + 1][0].width), limit: round(beside ? age.getBoundingClientRect().left - 7 : before(r)) };
    }).filter((l) => l.ends + l.next + 5 <= l.limit);
  };
  const rowOf = (r) => {
    const b = r.getBoundingClientRect(), code = r.querySelector('.sp-det'), age = r.querySelector('.sp-n'), kind = r.querySelector('.sp-verb'), d = r.parentElement;
    const marks = [...r.querySelectorAll(':scope > svg:not(.sp-chev)')].filter(vis), mark = marks[0], chev = r.querySelector(':scope > .sp-chev');
    return { cells: [...r.children].flatMap((c) => c.matches('.sp-what') ? [code, age].filter(Boolean) : [c]).filter((c) => c.tagName !== 'svg' && !c.matches('.sp-failed')).map(txt), height: round(b.height), fold: d.dataset.fold,
      cut: code.scrollWidth > code.clientWidth, title: code.title, ageRight: !age || Math.abs(age.getBoundingClientRect().right - before(r)) < 1, inside: b.right <= box.right + 1,
      kindX: x(kind), nameX: x(code), marks: marks.length, glyph: vis(chev) ? 'chevron' : 'icon', iconFirst: mark === r.firstElementChild,
      chevEnd: vis(chev) && chev === r.lastElementChild && [...r.children].every((e) => e === chev || !vis(e) || e.getBoundingClientRect().left < chev.getBoundingClientRect().left),
      icon: r.querySelector(':scope > svg:not(.sp-chev) path')?.getAttribute('d'), iconSize: mark?.getBoundingClientRect().width, iconTone: mark ? tone(mark) : '',
      failed: r.querySelector('.sp-failed') ? { mark: r.querySelector('.sp-failed path')?.getAttribute('d'), tone: tone(r.querySelector('.sp-failed')), says: txt(r.querySelector('.sp-failed')) } : null,
      face: getComputedStyle(code).fontFamily, kindFace: getComputedStyle(kind).fontFamily, bold: r.querySelectorAll('b, code').length, x: x(mark),
      // Open, the line shows its name whole, in place; under counts what else says it.
      open: d.open, whole: d.open ? code.innerText : '', under: d.open ? d.innerText.split(code.title.slice(-16)).length - 2 : 0,
      // Open, its name's lines (early: those that end before they must) and its time on the first of them.
      nameLines: lines(code), early: d.open ? early(r, code, age) : [], ageFirst: !age || age.getBoundingClientRect().top - b.top < 6 };
  };
  const calls = [...t.querySelectorAll('details:not(.sp-workfold) .sp-calls > details.sp-call > summary, :is(.sp-scroll, .sp-turnwork) > details.sp-call > summary')].filter(vis).map(rowOf);
  const textLines = [];
  for (let w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT), n; (n = w.nextNode());) {
    if (!n.data.trim() || !n.parentElement.checkVisibility()) continue; // under a shut fold it has a box where it would lie
    const r = document.createRange(); r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (b.width > 0 && b.height > 0) textLines.push({ node: n, top: b.top, bottom: b.bottom, text: n.data.trim().slice(0, 40) });
  }
  // A box with a face of its own (a ground, a border) that the edge runs
  // through with none of its lines left under it, and less than a line
  // of itself: the foot of something gone.
  const feet = [...t.querySelectorAll('*')].filter((e) => {
    if (!e.checkVisibility()) return false;
    const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (!(b.top < edge - 0.5 && b.bottom > edge + 0.5 && b.bottom - edge < 22)) return false;
    const faced = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs['border' + s + 'Width']) > 0);
    return faced && !textLines.some((l) => l.bottom > edge + 0.5 && e.contains(l.node));
  }).map((e) => e.className + ' ' + round(e.getBoundingClientRect().bottom - edge));
  const ends = [...t.querySelectorAll('.sp-workend')].filter(vis);
  // The line he sees before or after e: a line that is gone (a stretch with no work) has no box.
  const beside = (e, to) => { for (let n = e[to]; n; n = n[to]) if (n.getClientRects().length) return n; return null; };
  const says = line?.querySelector('.sp-sumw'), code = line?.querySelector('code, .sp-task'), age = line?.querySelector('.sp-n');
  const chev = line?.querySelector(':scope > .sp-chev'), icon = line?.querySelector(':scope > svg:not(.sp-chev)');
  // The forms slk gives a row that counts (the background line with
  // more than one task, a run of calls), the longest first, each with
  // whether it fits the row whole: its width on one line against the
  // room from the words' start to what stands after them (a failure's
  // mark, the chevron's place).
  const formsOf = (row) => {
    const words = row.querySelector('.sp-sumw'), counts = words?.querySelector('.sp-counts');
    if (!counts) return [];
    const after = [...row.children].slice([...row.children].indexOf(words) + 1).find((e) => e.getClientRects().length);
    // Where what stands after the words has its place, which a turn about its middle does not move: a chevron's box is wider while it turns.
    const place = (e) => { const b = e.getBoundingClientRect(); return (b.left + b.right - parseFloat(getComputedStyle(e).width)) / 2; };
    const room = (after ? place(after) - parseFloat(getComputedStyle(row).columnGap) : end(row)) - words.getBoundingClientRect().left;
    return JSON.parse(counts.dataset.forms).map((form) => {
      const c = words.cloneNode(true); c.querySelector('.sp-counts').textContent = form; c.style.cssText = 'position:absolute;visibility:hidden;max-width:none;overflow:visible;flex:none'; row.append(c);
      const w = c.getBoundingClientRect().width; c.remove();
      return { says: form, fits: w <= room + 0.05 };
    });
  };
  // The words' own width against their box's, in parts of a pixel: wider, and the line ends in an ellipsis.
  const wordsWide = (e) => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(100 * (r.getBoundingClientRect().width - e.getBoundingClientRect().width)) / 100; };
  // The transcript's own shapes: a run's row, a tool call's line, the line that says what runs now.
  const sum = [...t.querySelectorAll('details.sp-group:not(.sp-workfold, .sp-workend) > summary.sp-sum')].filter(vis).at(-1);
  const call = [...t.querySelectorAll(':is(.sp-scroll, .sp-turnwork) > details.sp-call > summary')].filter(vis).at(-1);
  const working = t.querySelector('.sp-working');
  // The top of an element's own text, whatever its line's height.
  const textTop = (e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects()[0].top; };
  const wordOf = (e) => { const r = document.createRange(); r.selectNodeContents([...e.childNodes].find((n) => n.nodeType === 3)); return round(r.getBoundingClientRect().left - box.left); };
  return {
    line: vis(line) ? [says, code, age].filter(vis).map(txt).join(' ') : '', says: vis(says) ? txt(says) : '',
    tone: vis(line) ? tone(line) : '', weight: vis(line) ? getComputedStyle(line).fontWeight : '', turns: !!line?.querySelector('svg.spin'),
    // Its icon is at the line's start in every form; glyph says whether
    // it opens ('chevron': it has the chevron, the last thing on it).
    glyph: vis(chev) ? 'chevron' : 'icon', icon: vis(icon) ? icon.querySelector('path').getAttribute('d') : '', iconSize: vis(icon) ? icon.getBoundingClientRect().width : 0,
    iconFirst: vis(icon) && icon === line.firstElementChild, chevEnd: vis(chev) && chev === line.lastElementChild && [...line.children].every((e) => e === chev || !vis(e) || e.getBoundingClientRect().left < chev.getBoundingClientRect().left),
    saysTitle: says?.title ?? '', saysOver: vis(says) ? wordsWide(says) : 0, forms: vis(line) ? formsOf(line) : [],
    // The runs of calls in view: what each row says, how far its words pass their box, its title and its forms.
    runs: [...t.querySelectorAll('details.sp-group:not(.sp-workfold, .sp-workend) > summary.sp-sum')].filter(vis).map((r) => ({ says: txt(r.querySelector('.sp-sumw')), over: wordsWide(r.querySelector('.sp-sumw')), title: r.querySelector('.sp-sumw').title, forms: formsOf(r) })),
    glyphX: x(icon), wordsX: x(says), nameX: x(code), nameFace: vis(code) ? getComputedStyle(code).fontFamily : '', saysFace: vis(says) ? getComputedStyle(says).fontFamily : '',
    gap: vis(line) ? round(whole.getBoundingClientRect().top - whole.previousElementSibling.getBoundingClientRect().bottom) : 0,
    nameTitle: code?.title ?? '', bold: line ? line.querySelectorAll('b, code').length : 0, sumTitles: [...t.querySelectorAll('details.sp-group:not(.sp-workfold, .sp-workend) > summary .sp-sumw')].map((e) => e.title),
    cut: vis(code) && code.scrollWidth > code.clientWidth, nameLines: vis(code) ? lines(code) : 0, nameBroken: vis(code) ? broken(code) : [],
    age: vis(age), ageRight: vis(age) && Math.abs(age.getBoundingClientRect().right - before(line)) < 1, ageFirst: vis(age) && age.getBoundingClientRect().top - line.getBoundingClientRect().top < 6,
    nameBelow: vis(code) && vis(says) && code.getBoundingClientRect().top >= says.getBoundingClientRect().bottom - 1, nameRight: vis(code) ? round(end(line) - code.getBoundingClientRect().right) : null,
    ageDy: vis(age) ? round(textTop(age) - textTop(says)) : null, nameDy: vis(code) && vis(says) ? round(textTop(code) - textTop(says)) : null,
    ageUnder: vis(age) && vis(code) && age.getBoundingClientRect().top >= code.getBoundingClientRect().bottom - 1, ageX: x(age), ageTone: vis(age) ? tone(age) : '', ageSize: vis(age) ? getComputedStyle(age).fontSize : '',
    spaces: vis(code) && code.querySelectorAll('.sp-w').length > 1 ? spaces(code) : null, lineBottom: vis(line) ? round(box.bottom - whole.getBoundingClientRect().bottom) : null,
    toolsOpen: [...t.querySelectorAll('details[data-fold]:not(.sp-workfold):not(.sp-workend)')].filter((x) => x.open).length,
    toolsInView: [...t.querySelectorAll('details[data-fold]:not(.sp-workfold):not(.sp-workend) > summary')].filter((x) => vis(x) && inView(x)).length,
    saysLines: vis(says) ? lines(says) : 0, saysWhole: vis(says) && says.scrollWidth <= says.clientWidth + 1,
    lineInView: vis(line) && inView(line), lineTop: vis(line) ? round(line.getBoundingClientRect().top - edge) : null, last: vis(line) && (whole === t.lastElementChild || (whole.nextElementSibling === t.lastElementChild && whole.nextElementSibling.matches('.sp-working, .sp-wants'))),
    sum: sum ? { glyphX: x(sum.querySelector(':scope > svg:not(.sp-chev)')), wordsX: x(sum.querySelector('.sp-sumw')), icons: sum.querySelectorAll(':scope > svg:not(.sp-chev)').length, iconFirst: !!sum.firstElementChild?.matches('svg:not(.sp-chev)'), chevEnd: !!sum.lastElementChild?.matches('.sp-chev') } : null,
    call: call ? { glyphX: x([...call.querySelectorAll(':scope > svg')].filter(vis)[0]), wordsX: x(call.querySelector('.sp-verb')) } : null,
    working: vis(working), workingLast: vis(working) && working === t.lastElementChild, workingSays: vis(working) ? txt(working) : '', workingTone: vis(working) ? tone(working.querySelector('.sp-verb')) : '', workingTurns: !!t.querySelector('.sp-working svg.spin'), workingWordX: vis(working) ? x(working.querySelector('.sp-verb')) : null,
    fold: fold ? { open: fold.open, rows: [...fold.querySelectorAll('.sp-calls > details.sp-call > summary')].filter(vis).map(rowOf),
      rowsInView: [...fold.querySelectorAll('.sp-calls > details.sp-call > summary')].every((r) => !vis(r) || inView(r)) } : null,
    calls,
    sums: [...t.querySelectorAll('details.sp-group:not(.sp-workfold, .sp-workend) > summary.sp-sum')].map(txt),
    ends: ends.map((e) => {
      const b = e.getBoundingClientRect(), code = e.querySelector('code, .sp-task'), c = code.getBoundingClientRect(), words = e.querySelector('.sp-endw');
      const mark = [...e.querySelectorAll('summary > svg:not(.sp-chev)')].filter(vis), chev = e.querySelector('summary > .sp-chev'), sumEl = e.querySelector('summary');
      // The failure's own mark, with the words: the same on an end that fits and on a cut one.
      const fail = [...words.querySelectorAll('svg')].filter(vis)[0];
      return { text: txt(e), says: txt(words), title: code.title, failed: e.dataset.failed === 'true', fold: e.dataset.fold, open: e.open, inView: inView(e), top: round(b.top - box.top),
        nameBelow: c.top >= words.getBoundingClientRect().bottom - 1, nameRight: round(b.right - c.right),
        spaces: code.querySelectorAll('.sp-w').length > 1 ? spaces(code) : null,
        // Its work's icon is at its start; glyph is 'chevron' when it opens, else the icon's shape.
        glyph: vis(chev) ? 'chevron' : mark.map((m) => m.querySelector('path').getAttribute('d')).join('+'), icon: mark[0]?.querySelector('path').getAttribute('d') ?? '', glyphX: x(mark[0]), glyphTone: mark[0] ? tone(mark[0]) : '',
        iconFirst: mark.length === 1 && mark[0] === sumEl.firstElementChild, chevEnd: vis(chev) && chev === sumEl.lastElementChild,
        failMark: fail ? fail.querySelector('path').getAttribute('d') : '', failTone: fail ? tone(fail) : '', failX: fail ? x(fail) : null,
        wordsX: x(words), tone: tone(words), weight: getComputedStyle(words).fontWeight, nameX: x(code),
        nameFace: getComputedStyle(code).fontFamily, saysFace: getComputedStyle(words).fontFamily, nameTone: tone(code), nameDy: round(textTop(code) - textTop(words)),
        cut: code.scrollWidth > code.clientWidth, lines: lines(code), broken: broken(code),
        height: round(b.height), codeTop: round(c.top - b.top), above: round(b.top - beside(e, 'previousElementSibling').getBoundingClientRect().bottom),
        below: beside(e, 'nextElementSibling') ? round(beside(e, 'nextElementSibling').getBoundingClientRect().top - b.bottom) : null };
    }),
    sliced: textLines.filter((l) => l.top < edge - 0.5 && l.bottom > edge + 0.5).map((l) => l.text), clipTop: round(edge - box.top), clipKept: getComputedStyle(t).clipPath !== 'none', feet,
    gone: textLines.filter((l) => l.bottom <= edge + 0.5 && l.bottom > box.top + 0.5).map((l) => l.text),
    place: [Math.round(t.scrollTop), t.clientHeight, t.scrollHeight], atEnd: t.scrollTop + t.clientHeight >= t.scrollHeight - 4, wide: t.scrollWidth > t.clientWidth + 1, scrolls: t.scrollHeight > t.clientHeight + 40,
    word: txt(p.querySelector('.sp-head .st')),
    hints: [...document.querySelectorAll('#hints > *')].map((h) => txt(h)),
    tags: [...p.querySelectorAll('.sp-scroll *')].map((e) => e.tagName.toLowerCase()).filter((n) => ['img', 'script', 'iframe', 'a', 'style'].includes(n)),
    alerts: window.__alerts || 0,
  };
})()`);
const cells = (d) => d.fold.rows.map((r) => r.cells);
const brief = (d) => ({ line: d.line, open: d.fold?.open, place: d.place, atEnd: d.atEnd, lineInView: d.lineInView, hints: d.hints });
const inPanel = async () => {
  await page.asReader('(slk.session.leave(), document.activeElement?.blur?.(), slk.focusColumn(thread), true)');
  await page.key('l');
  await until(() => js('slk.session.active()'), 1000);
};
// shut folds every line the reader may have opened; a turn's fold is the
// page's to keep (session.js, turns), and he folds it with a click.
const shut = () => js(`(() => { for (const x of document.querySelectorAll('#session details[data-fold]:not(.sp-turnfold)')) x.open = false; return true; })()`);
const toEnd = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = t.scrollHeight; return true; })()`);
// An ended stretch's work is under its line (session.js, turns), and its
// calls with it. turnsTo(true) has the reader open every such line, a
// click on each, where a row measures the calls beside the background
// work; turnsTo(false) folds them again, as slk draws them. The keys are
// in the panel after it and on no line, and the transcript is at its end.
const turnsTo = async (open) => {
  for (const k of await js(`[...document.querySelectorAll('#session details.sp-turnfold:not([data-live], [data-gone])')].filter((d) => d.open !== ${open}).map((d) => d.dataset.fold)`)) {
    await page.click(`#session details.sp-turnfold[data-fold="${k}"] > summary`, { scroll: true });
  }
  await page.mouse(5, 5, false);
  await inPanel();
  await toEnd();
  await sleep(150);
};
const toTop = () => js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop = 0; return true; })()`);
// narrow and wide set the window 760 and 1440 wide, the keys in the panel
// and the transcript at its end.
const sized = async (w, h = 900) => {
  await page.size(w, h);
  await inPanel();
  await toEnd();
  await sleep(150);
};
const narrow = () => sized(760);
const wide = () => sized(1440);
// shots photographs the panel as it is, at 1440 and at 760 wide, as
// session-work-<width>-<tag>.png: the transcript at its end and the keys
// in the panel, so every shot has the panel's focus mark and its keys.
// With at, the 760 picture has that line in the transcript's view: at
// 760 the view holds two ends, and the transcript's end would leave the
// line the picture is for above it (tallFor).
// tallFor makes a window w wide taller until the transcript at its end
// has the line at in view, 12 px under the view's top. The transcript
// stays at its end, where slk cuts no line: scrolled to that line
// instead, the picture's last line was cut by the box, as any line under
// a scrolled view's edge is, and read as a fault.
const tallFor = async (w, at) => {
  for (let h = 900; h < 2400;) {
    const up = await js(`(() => { const t = document.querySelector('#session .sp-scroll'), e = document.querySelector(${JSON.stringify(at)}); return t.getBoundingClientRect().top + 12 - e.getBoundingClientRect().top; })()`);
    if (up <= 0) return;
    h += Math.ceil(up);
    await sized(w, h);
  }
};
const shots = async (tag, at = '') => {
  await inPanel();
  await toEnd();
  await sleep(100);
  await page.shot(`session-work-1440-${tag}.png`);
  await narrow();
  if (at) await tallFor(760, at);
  await page.shot(`session-work-760-${tag}.png`);
  await wide();
};
// mid photographs it at 1100, where the panel is narrowest, as
// session-work-1100-<tag>.png, the same way.
const mid = async (tag, at = '') => {
  await sized(1100);
  if (at) await tallFor(1100, at);
  await page.shot(`session-work-1100-${tag}.png`);
  await wide();
};
// AGENT_END is the first line of an agent that ended.
const AGENT_END = '#session .sp-workend:has(.sp-task)';

if (look !== 't3') {
  await show('work-one');
  check('slk: the panel does not show', !(await js("!!document.getElementById('session')?.getClientRects().length")));
  done();
}

await js('(() => { window.__alerts = 0; window.alert = () => { window.__alerts++; }; return true; })()');
await page.asReader(`slk.pinned.view('thread')`);
const HOSTILE = `echo "<img src=x onerror=alert(1)>" && cat '</code></p><script>alert(1)</script>' && sleep 600`;
const LONG = 'docker compose -f deploy/staging.yml up --build --remove-orphans api worker scheduler 2>&1 | tee /tmp/staging-up.log | grep -E "ERROR|WARN|listening"';
const LINE = 'Running in the background: ';
const TOOL = 'm3.5 5 3 3-3 3M8.5 11.5h4'; // the tool calls' icon (sessionpanel.go)
const TRIANGLE = 'M8 2.4 14.2 13H1.8z'; // the failure's triangle (pinned.go)
const CLAUDE = 'M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4'; // Claude's mark, an agent's (pinned.go)
const MONITOR = 'M1.8 8.5h2.6l1.7-4.3 3.2 7.6 1.6-3.3h3.3'; // a monitor's pulse (sessionpanel.go)
const TASK = 'M5 3h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z'; // a task's box (sessionpanel.go)
// The line that counts more than one task says the first of slk's forms
// that fits it whole, on one line: no count on it is cut.
const saidWhole = (d) => d.saysOver <= 0.05 && d.saysLines === 1 && d.line === LINE + d.forms.find((f) => f.fits)?.says;
const forms = (d) => ({ line: d.line, over: d.saysOver, lines: d.saysLines, forms: d.forms });
// A run's row says the first of its forms that fits it whole: no clause on it is cut.
const runWhole = (r) => r.over <= 0.05 && r.says === r.forms.find((f) => f.fits)?.says;
const UNKNOWN = 'M6.4 6.6a1.6 1.6 0 1 1 2.4 1.4c-.5.3-.8.6-.8 1.2M8 11.3v.1'; // the question mark in its circle (sessionwork.go)
const still = (d) => d.tone === 'grey' && d.weight === '400' && !d.turns;
// The two shapes: a tool call's line, a tool fold's header.
const plain = (d, icon = TOOL) => still(d) && d.glyph === 'icon' && d.icon === icon && d.iconFirst;
const opens = (d) => still(d) && d.glyph === 'chevron' && d.iconFirst && d.chevEnd;
// r names what it does now: it shows the list, or folds one that is open and in view.
const hasR = (d) => d.hints.some((h) => /^r (Show|Fold) background work$/.test(h));

// ---------- nothing runs: no line ----------
await show('following');
let d = await work();
check('nothing runs in the background: the panel has no line for it', d.line === '' && !d.fold && d.ends.length === 0 && d.word === 'Following', d);
await inPanel();
d = await work();
check('nothing runs: the key line names no r', !d.hints.some((h) => h.startsWith('r ')), d.hints);
await shots('nothing');

// ---------- one command: the line itself says what and since when ----------
await show('work-one');
await inPanel();
d = await work();
const one = d;
check('one command left in the background: a line at the transcript\'s end says "Running in the background:", the command and, at its right end, when it started',
  d.line === LINE + 'npm run dev 11 min ago' && d.last && d.atEnd && d.lineInView && d.ageRight && !d.cut, d);
check('the line is a rank under Working: grey, regular weight, nothing turning; the session reads Following', still(d) && d.word === 'Following' && !d.working, d);
// The call that started it is under the turn's line: he opens the line.
await turnsTo(true);
const oneCall = (await work()).call;
await turnsTo(false);
check('it opens nothing, so it has a tool call\'s shape: the tool icon where the "Bash npm run dev" line under the turn\'s line has its icon, its words where that line\'s start, no chevron, no r in the key line',
  plain(d) && oneCall && d.glyphX === oneCall.glyphX && d.wordsX === oneCall.wordsX && !d.hints.some((h) => h.startsWith('r ')), { line: [d.glyph, d.glyphX, d.wordsX], call: oneCall, hints: d.hints });
await page.key('r');
await page.click('#session details.sp-workfold > summary');
await sleep(250);
d = await work();
check('r and a click on it open nothing', d.fold && !d.fold.open && d.line === one.line && plain(d), d);
await page.mouse(5, 5, false);
await shots('one');
// The panel is at its narrowest beside the thread in a window 1100 wide.
await sized(1100);
d = await work();
check('the same command in the narrowest panel (a window 1100 wide): its name whole, its time off the line, and the line opens', d.line === LINE + 'npm run dev' && !d.cut && !d.age && opens(d) && hasR(d) && !d.wide, d);
await page.shot('session-work-1100-one.png');
await page.key('r');
await until(async () => (await work()).fold?.open);
await sleep(150);
d = await work();
check('r opens it for its time: the name stays whole on its line, and the time is on the next line, at the name\'s start, in the grey and size it has on the wide line',
  d.fold.open && d.line === LINE + 'npm run dev 11 min ago' && d.nameLines === 1 && !d.cut && d.ageUnder && d.ageX === d.nameX && d.ageTone === one.ageTone && d.ageSize === one.ageSize && opens(d) && d.lineInView && !d.wide, d);
await page.shot('session-work-1100-one-open.png');
await page.key('r');
await until(async () => !(await work()).fold?.open);
await wide();

// ---------- one command whose name the line cannot hold: it opens ----------
await show('work-onelong');
await inPanel();
d = await work();
const cutLine = d;
check('a name too long for the line: the time goes and the name has the line to its end, cut there; nothing is wider than the panel',
  d.line === LINE + LONG && !d.age && d.cut && !d.wide && !d.fold.open, d);
check('it opens, and keeps its shape: its icon where the short name\'s line has it, a chevron at the line\'s end, its words where the short name\'s start, the same gap above it, and "r Show background work" in the key line',
  opens(d) && d.glyphX === one.glyphX && d.wordsX === one.wordsX && d.gap === one.gap && hasR(d), { long: [d.glyph, d.glyphX, d.wordsX, d.gap], one: [one.glyphX, one.wordsX, one.gap], hints: d.hints });
check('the cut name is on one line in the line\'s own face and ink, no bold and no code face in the line, its words a space apart as the line\'s own are; its title holds it whole',
  d.nameFace === d.saysFace && d.bold === 0 && d.spaces.own > 0 && d.spaces.gaps[1] < 0.75 && d.nameTitle === LONG, { faces: [d.nameFace, d.saysFace], bold: d.bold, spaces: d.spaces, title: d.nameTitle });
await shots('one-long');
await sized(1100);
d = await work();
const cutNarrow = d;
check('the narrowest panel (a window 1100 wide): the same line, cut sooner', d.line === LINE + LONG && !d.age && d.cut && opens(d) && !d.wide, d);
await page.shot('session-work-1100-one-long.png');
await page.key('r');
await until(async () => (await work()).fold?.open);
await sleep(150);
d = await work();
check('and r opens it to the name whole on its own lines: fewer than 28 of its characters fit beside the words there, so it starts on the next line at the words\' x and runs to the line\'s end, no word of it broken, and its time is on the line after, at the same x',
  d.fold.open && !d.cut && d.says === LINE.trim() && d.nameBelow && d.nameX === d.wordsX && d.nameRight === 0 && d.nameLines > 1 && d.nameLines <= 5 && d.nameBroken.length === 0
  && d.ageUnder && d.ageX === d.wordsX && d.ageTone === one.ageTone && d.ageSize === one.ageSize && d.glyphX === cutNarrow.glyphX && d.wordsX === cutNarrow.wordsX && d.lineInView && !d.wide, d);
await page.shot('session-work-1100-one-long-open.png');
await page.key('r');
await until(async () => !(await work()).fold?.open);
await wide();
await page.key('r');
await until(async () => (await work()).fold?.open);
await sleep(150);
d = await work();
check('r opens it in place: the same words, the name whole under its own start, the time at the end of its first line',
  d.says === LINE.trim() && d.line === LINE + LONG + ' 11 min ago' && !d.cut && d.nameLines > 1 && d.nameX === cutLine.nameX && d.ageFirst && d.ageRight && opens(d) && d.lineInView && !d.wide, d);
check('the name breaks between its words only: no word of it is broken', d.nameBroken.length === 0, d.nameBroken);
check('its time is on the words\' own line of text, as it is on the shut line of a short name', d.ageDy === 0 && one.ageDy === 0, [d.ageDy, one.ageDy]);
await shots('one-long-open');
d = await work();
check('760 wide, still open: the name whole, no word broken, the time on its first line', d.fold.open && !d.cut && d.nameBroken.length === 0 && d.ageFirst && d.ageRight, d);
await page.key('r');
await until(async () => !(await work()).fold?.open);
d = await work();
check('r again folds it: the name is cut on the line again, its time off it', !d.fold.open && d.line === LINE + LONG && d.cut && opens(d), d);
await page.click('#session details.sp-workfold > summary');
await until(async () => (await work()).fold?.open);
d = await work();
check('a click on the line opens it too', d.fold.open && d.line === LINE + LONG + ' 11 min ago', d);
await page.mouse(5, 5, false);
// The command ends while its line is open.
await show('work-onelongended');
await inPanel();
d = await work();
check('the last task ended while its line was open: the line is gone, no r in the key line, and the transcript says "Background command finished:" and the command',
  d.line === '' && !d.fold && !d.hints.some((h) => h.startsWith('r ')) && d.ends.length === 1 && d.ends[0].text === 'Background command finished: ' + LONG, d);
check('the end\'s name is cut, so the end is a fold, shut: its work\'s icon where the background line\'s was, a chevron at its end, its words where the background line\'s were',
  d.ends[0].cut && !d.ends[0].open && d.ends[0].glyph === 'chevron' && d.ends[0].iconFirst && d.ends[0].icon === TOOL && d.ends[0].chevEnd && d.ends[0].glyphX === one.glyphX && d.ends[0].wordsX === one.wordsX && !d.wide, d.ends);
await shots('one-long-ended');
await page.key('o');
await until(async () => (await work()).ends[0]?.open);
await sleep(150);
d = await work();
check('o, on the newest fold in view, opens it: the same words, the command whole under its own start, broken between its words only',
  d.ends[0].open && d.ends[0].text === 'Background command finished: ' + LONG && !d.ends[0].cut && d.ends[0].lines > 1 && d.ends[0].broken.length === 0 && d.ends[0].wordsX === one.wordsX && !d.wide, d.ends);
await shots('one-long-ended-open');
await page.key('o');
await until(async () => !(await work()).ends[0]?.open);
d = await work();
check('o again folds it', !d.ends[0].open && d.ends[0].cut, d.ends);
await shut();
// The same end with a later turn under it, its work folded under its
// line: o opens that.
const laterTurn = () => js(`(() => { const d = [...document.querySelectorAll('#session details.sp-turnfold')].at(-1); return d ? { says: d.querySelector('summary').innerText.trim(), open: d.open } : null; })()`);
await show('work-endthentools');
await inPanel();
await until(async () => (await laterTurn())?.open === false, 1500);
d = await work();
const later = await laterTurn();
check('a cut end with a later turn under it, the turn\'s work folded under its line: both in view and shut', d.ends.length === 1 && d.ends[0].cut && d.ends[0].inView && !d.ends[0].open && d.toolsInView > 0 && d.toolsOpen === 0 && later?.says === 'Worked for 12 s' && !later.open, [d.ends, d.toolsInView, later]);
await page.key('o');
await until(async () => (await work()).toolsOpen === 1);
await sleep(150);
d = await work();
check('o opens the newest fold in view, which is the later turn\'s line: its tool calls show under it, and the end above stays shut', d.toolsOpen === 1 && (await laterTurn()).open && d.sums.at(-1) === 'Read 3 files and searched 1 time' && !d.ends[0].open && d.ends[0].cut, [d.toolsOpen, d.sums, d.ends]);
await page.shot('session-work-1440-end-then-tools-o.png');
await page.click('#session details.sp-turnfold > summary'); // a click on the turn's line folds it again
await until(async () => (await work()).toolsOpen === 0);
await shut();

// ---------- a long first word: no room for it beside the time ----------
await show('work-onelongword');
await inPanel();
const LONGWORD = '/opt/kiosk/bin/kiosk-sync-all-shelves --since yesterday --verbose --dry-run --report /tmp/kiosk-sync.txt';
// The reader left the background line open (the click above, before its
// task ended), and slk's page draws it as he left it.
await until(async () => (await work()).fold?.open);
await sleep(150);
d = await work();
check('a cut name whose first word does not fit beside the time: opened, the name starts beside the words and wraps under its own start, no word broken, and the time is on the line after it, at the name\'s start, where it would have stood alone above the line',
  d.fold.open && d.line === LINE + LONGWORD + ' 11 min ago' && !d.cut && !d.nameBelow && d.nameX > d.wordsX && d.nameLines > 1 && d.nameBroken.length === 0 && d.ageUnder && d.ageX === d.nameX && d.lineInView && !d.wide, d);
await page.shot('session-work-1440-one-long-word-open.png');
await page.key('r');
await until(async () => !(await work()).fold?.open);
await shut();

// ---------- one command slk did not see start ----------
await show('work-notime');
d = await work();
check('a command that started while slk had lost the host: its name, and no start time', d.line === LINE + 'npm run dev' && plain(d) && d.last, d);
await shots('no-time');

// ---------- several: counted by kind, folded; r and a click open it ----------
await show('work-many');
d = await work();
check('two commands, a monitor and an agent: the line says two counts and how many others, its title every kind, and the list under it is folded',
  d.line === LINE + '2 commands, 1 agent and 1 other' && d.saysTitle === LINE + '2 commands, 1 agent, 1 monitor' && d.fold && !d.fold.open && d.fold.rows.length === 0 && d.last, d);
// The rows of calls that started them are under the turn's line: he opens the line.
await turnsTo(true);
const manyOpen = await work();
await turnsTo(false);
check('it has the shape of the row of calls under the turn\'s line: each header starts with the icon of what it says first (a command\'s on both), under one another, and ends with its chevron, its words under that row\'s words',
  opens(d) && d.icon === TOOL && manyOpen.sum && manyOpen.sum.icons === 1 && manyOpen.sum.iconFirst && manyOpen.sum.chevEnd && d.glyphX === manyOpen.sum.glyphX && d.wordsX === manyOpen.sum.wordsX, { line: [d.glyph, d.glyphX, d.wordsX], sum: manyOpen.sum });
check('in the one place: its words start where one task\'s do, under the same gap, which is the gap above the turn\'s "Worked for"', d.wordsX === one.wordsX && d.gap === one.gap && d.gap === 10, { many: [d.wordsX, d.gap], one: [one.wordsX, one.gap] });
check('the run of calls that started them says two kinds and its other action, and its title names the monitor as it names commands and agents, the kinds in the order they came, as the row says its two (the monitor was started before the agent)',
  manyOpen.sums.at(-1) === 'Ran 2 commands, started 1 agent and performed 1 other action' && manyOpen.sumTitles.at(-1) === 'Ran 2 commands, started 1 monitor, started 1 agent'
  && manyOpen.sums.at(-2) === 'Started 1 agent and read 1 file' && manyOpen.sumTitles.at(-2) === 'Started 1 agent, read 1 file', [manyOpen.sums, manyOpen.sumTitles]);
await shots('many');
d = await work();
check('with the keys in the panel, the key line names "r Show background work"', d.hints.includes('r Show background work'), d.hints);
await page.key('o');
await sleep(150);
d = await work();
check('o, which opens the newest line of the transcript that opens (the turn\'s line of work), leaves the background list folded', d.fold && !d.fold.open && (await laterTurn()).open, d.fold);
await turnsTo(false);
await shut();
await page.key('r');
await until(async () => (await work()).fold?.open);
await sleep(150);
d = await work();
const rows = [
  ['Command', 'npm run dev', '13 min ago'],
  ['Command', HOSTILE, '11 min ago'],
  ['Agent', 'Audit the <b>auth</b> module & its "tokens"', '7 min ago'],
  ['Monitor', 'tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR', '9 min ago'],
];
check('r opens it: a row for each in the line\'s order (commands, agents, monitors), the oldest first in a kind, with its kind, what it is and when it started', d.fold.open && JSON.stringify(cells(d)) === JSON.stringify(rows), d.fold);
check('opened at the transcript\'s end, the whole list is in view, and no row is wider than the panel', d.atEnd && d.fold.rowsInView && d.lineInView && !d.wide, d);
check('with the list open and in view, the key line names "r Fold background work": the key says what it does now', d.hints.includes('r Fold background work'), d.hints);
check('each row wears its kind\'s icon, so the list does not read as four commands: the commands\' rows the tool calls\' icon, the agent\'s Claude\'s mark, the monitor\'s a pulse, all in the rows\' one column of icons',
  JSON.stringify(d.fold.rows.map((r) => r.icon)) === JSON.stringify([TOOL, TOOL, CLAUDE, MONITOR]) && d.fold.rows.every((r) => r.x === d.fold.rows[0].x), d.fold.rows.map((r) => [r.cells[0], r.icon, r.x]));
// A row is a tool call's line: one line, whatever its name's length.
const oneLine = (r) => r.height === 20 && r.inside && r.ageRight && r.marks === 1 && r.iconFirst && r.glyph === (r.cut ? 'chevron' : 'icon') && (!r.cut || r.chevEnd) && r.face === r.kindFace && r.bold === 0 && r.title === r.cells[1];
check('each row is one line: its kind, its name in the row\'s own face, cut at the row\'s end where it does not fit and whole in its title, and its time at the row\'s end; every row starts with its work\'s icon, and a cut one ends with the chevron',
  d.fold.rows.every(oneLine) && !d.fold.rows[0].cut && d.fold.rows[1].cut && d.fold.rows.every((r) => !r.open), d.fold.rows);
check('a command and a description of hostile marks show as their text: no element of theirs, and nothing ran', d.tags.length === 0 && d.alerts === 0, { tags: d.tags, alerts: d.alerts });
// A click opens a cut row to its name whole, and does nothing on a row that fits.
const rowSel = (r) => `#session details.sp-workfold details.sp-call[data-fold="${r.fold}"] > summary`;
const HOSTILE_ROW = d.fold.rows[1].fold;
await sleep(450);
await page.click(rowSel(d.fold.rows[0]));
await page.click(rowSel(d.fold.rows[1]));
await until(async () => (await work()).fold.rows[1].open);
await page.mouse(5, 5, false);
await sleep(150);
d = await work();
check('a click on a cut row opens it in place: the row wraps to its name whole, said once, nothing under it; a click on a row that fits opens nothing; the hostile command is text there too',
  d.fold.rows[1].open && d.fold.rows[1].whole === HOSTILE && d.fold.rows[1].height > 20 && d.fold.rows[1].under === 0 && !d.fold.rows[0].open && d.tags.length === 0 && d.alerts === 0 && d.atEnd && !d.wide, d.fold.rows.slice(0, 2));
check('the opened row keeps its time on its first line, at the row\'s end, and the name is around it: no line of the name ends before its next word would pass the row\'s end (the first line: the time)',
  d.fold.rows[1].ageFirst && d.fold.rows[1].ageRight && d.fold.rows[1].early.length === 0 && d.fold.rows[1].nameLines > 1, d.fold.rows[1]);
await shots('many-open');
await mid('many-open');
await narrow();
d = await work();
check('760 wide, the list open at the transcript\'s end: its line is whole in view above its rows, every row in view, and the transcript\'s top edge slices no line',
  d.fold.open && d.atEnd && d.lineInView && d.fold.rowsInView && d.fold.rows.every((r) => r.open ? r.early.length === 0 && r.ageFirst : oneLine(r)) && d.sliced.length === 0, { atEnd: d.atEnd, lineTop: d.lineTop, sliced: d.sliced, gone: d.gone, clipTop: d.clipTop, place: d.place, rows: d.fold.rows });
await wide();

// ---------- it updates as work ends, and what the reader opened stays open ----------
await show('work-some');
d = await work();
check('the agent ended with the list open: the line counts what still runs, the list stays open with its three rows, the row he opened still open to its name, and a line of the transcript says "Background agent finished"',
  d.line === LINE + '2 commands and 1 monitor' && d.fold?.open && d.fold.rows.length === 3 && cells(d).every((r) => r[0] !== 'Agent') && d.fold.rows.find((r) => r.fold === HOSTILE_ROW)?.whole === HOSTILE
  && d.ends.length === 1 && d.ends[0].text === 'Background agent finished: Audit the <b>auth</b> module & its "tokens"' && !d.ends[0].failed && d.last, d);
await shots('many-open-one-ended', AGENT_END);
await inPanel();
await page.key('r');
await until(async () => !(await work()).fold?.open);
d = await work();
check('r again folds it', d.fold && !d.fold.open, d.fold);
await page.click('#session details.sp-workfold > summary');
await until(async () => (await work()).fold?.open);
d = await work();
check('a click on the line opens it too', d.fold.open && d.fold.rows.length === 3, d.fold);
await page.mouse(5, 5, false);
await shut();
await sleep(100);
// The same end with the list shut.
await show('work-many');
await inPanel();
await toEnd();
await sleep(100);
const before = await work();
await show('work-some');
d = await work();
check('the agent ended with the list shut: the line is still the transcript\'s last line, shut, in view, and counts what still runs; the end and the session\'s words about it are lines above it',
  before.line === LINE + '2 commands, 1 agent and 1 other' && !before.fold.open && d.line === LINE + '2 commands and 1 monitor' && !d.fold.open && d.last && d.atEnd && d.lineInView
  && d.glyphX === before.glyphX && d.wordsX === before.wordsX && d.ends.length === 1 && d.ends[0].inView, { before: brief(before), after: brief(d), bottoms: [before.lineBottom, d.lineBottom] });
await shots('many-one-ended');

// ---------- two agents, beside the transcript's own Agent calls ----------
await show('work-agents');
await js(`(() => { for (const x of document.querySelectorAll('#session details[data-fold]:not([data-gone])')) x.open = true; return true; })()`);
await sleep(200);
d = await work();
// An agent's task is in the face of the row's kind beside it, as what
// any tool call acts on is.
check('two agents: their rows wear Claude\'s mark, and each agent\'s task is in the face of its row\'s words',
  d.line === LINE + '2 agents' && JSON.stringify(cells(d)) === JSON.stringify([['Agent', 'Review the cache code', '17 min ago'], ['Agent', 'Write the cache tests', '15 min ago']])
  && d.fold.rows.every((r) => r.icon === CLAUDE) && d.fold.rows.every((r) => r.face === r.kindFace && r.bold === 0), d.fold);
// The same task stands twice, a few lines apart: the transcript's own
// call ("Ran an agent: Review the cache code") and the row of what it
// started ("Agent Review the cache code").
check('the transcript\'s own Agent calls above them wear the same mark, in the rows\' size, grey and place, with the task in the face a row has it in',
  d.calls.length === 2 && d.calls.every((c, i) => c.cells[0] === 'Ran an agent:' && c.icon === CLAUDE && c.iconSize === d.fold.rows[i].iconSize && c.iconTone === 'grey' && d.fold.rows[i].iconTone === 'grey'
    && c.x === d.fold.rows[i].x && c.kindX === d.fold.rows[i].kindX && c.face === d.fold.rows[i].face && c.bold === 0),
  { calls: d.calls.map((c) => [c.cells[0], c.icon, c.iconSize, c.iconTone, c.x, c.kindX]), rows: d.fold.rows.map((r) => [r.icon, r.iconSize, r.iconTone, r.x, r.kindX]) });
check('the two folds line up: icon under icon, words under words, rows under rows', d.glyphX === d.sum.glyphX && d.wordsX === d.sum.wordsX && d.fold.rows.every((r) => r.x === d.calls[0].x),
  { line: [d.glyphX, d.wordsX, d.fold.rows.map((r) => r.x)], sum: d.sum, calls: d.calls.map((c) => c.x) });
await shots('agents');
// The second of the two calls failed and started nothing. The tool
// folds are open and the background line, which the page keeps open
// from the list before it, is shut.
await show('work-agentfailed');
await js(`(() => { for (const x of document.querySelectorAll('#session details[data-fold]:not([data-gone])')) x.open = !x.matches('.sp-workfold'); return true; })()`);
await sleep(200);
d = await work();
check('an Agent call that failed: Claude\'s mark, grey, as the call beside it that did not fail, then the failure\'s triangle and "failed" in amber after its task',
  d.calls.length === 2 && d.calls.every((c) => c.cells[0] === 'Ran an agent:' && c.icon === CLAUDE && c.iconTone === 'grey' && c.x === d.calls[0].x) && !d.calls[0].failed
  && d.calls[1].failed?.mark === TRIANGLE && d.calls[1].failed.tone === 'amber' && d.calls[1].failed.says === 'failed' && d.line.startsWith(LINE + 'agent Review the cache code'),
  { calls: d.calls.map((c) => [c.cells, c.icon, c.iconTone, c.x, c.failed]), line: d.line });
await shots('agent-failed');
await mid('agent-failed');
// One of the two ends with the list open: the line becomes the other's.
await show('work-reconnected');
await inPanel();
d = await work();
// Its task, as words, and its time fit the line at 1440 (in the code
// face the time was held back, and the line stayed open for it).
check('one of two agents ended with the list open: the line is the other agent\'s, its name and its time on it; it holds nothing back, so it is shut and opens nothing',
  !d.fold.open && plain(d, CLAUDE) && d.line === LINE + 'agent Write the cache tests 15 min ago' && d.ageRight && !hasR(d), d);
await narrow();
d = await work();
check('760 wide, the same: it is shut and opens nothing', !d.fold.open && plain(d, CLAUDE) && d.line === LINE + 'agent Write the cache tests 15 min ago' && !hasR(d), d);
await wide();
await turnsTo(false); // the turn's line, open since the two agents' calls were measured
await shut();

// ---------- everything ended: the line is gone, each end says how ----------
await show('work-ended');
d = await work();
check('all of it ended: the line is gone', d.line === '' && !d.fold, d);
check('each end is a line of the transcript in words, then a colon as the background line has one, then what it was: finished, failed, finished, stopped',
  JSON.stringify(d.ends.map((e) => e.says)) === JSON.stringify(['Background agent finished:', 'Background command failed:', 'Background monitor finished:', 'Background command stopped:'])
  && d.ends[3].text === 'Background command stopped: npm run dev', d.ends);
check('what ended is in the face of its line\'s words and the quiet grey, whatever its kind: an agent\'s task, a command, a monitor\'s command; each is whole in its title',
  d.ends.every((e) => e.nameFace === e.saysFace && e.nameTone === 'grey' && e.title === e.text.slice(e.says.length + 1)), d.ends.map((e) => [e.says, e.nameFace, e.nameTone, e.title]));
check('the failed one says "failed" in amber and bold, its colon with it, and its command; the others are quiet grey text',
  d.ends[1].failed && d.ends[1].tone === 'amber' && d.ends[1].weight === '600' && d.ends[1].text === 'Background command failed: ' + HOSTILE
  && d.ends.filter((e, i) => i !== 1).every((e) => !e.failed && e.tone === 'grey' && e.weight === '400'), d.ends);
check('every end starts where the background line does: its mark in that line\'s icon slot, its words at that line\'s words',
  d.ends.every((e) => e.glyphX === one.glyphX && e.wordsX === one.wordsX), { ends: d.ends.map((e) => [e.glyphX, e.wordsX]), one: [one.glyphX, one.wordsX] });
check('an end whose name fits opens nothing and has its work\'s mark, grey: the tool calls\' icon for the stopped command, and Claude\'s mark for the agent, whose task fits as words; one whose name is cut has the chevron in its place',
  d.ends[0].glyph === CLAUDE && d.ends[3].glyph === TOOL && [d.ends[0], d.ends[3]].every((e) => e.glyphTone === 'grey' && !e.cut) && d.ends.slice(1, 3).every((e) => e.cut && e.glyph === 'chevron'), d.ends.map((e) => [e.glyph, e.cut]));
check('each end wears its kind\'s icon at its start: the agent\'s Claude\'s mark, the commands\' the tool calls\' icon, the monitor\'s a pulse', JSON.stringify(d.ends.map((e) => e.icon)) === JSON.stringify([CLAUDE, TOOL, MONITOR, TOOL]), d.ends.map((e) => [e.says, e.icon]));
check('the failed end, its name cut, has the failure\'s triangle at the start of its words, in their amber; the icon in its slot is the grey of a finished end\'s icon, and no other end has a triangle',
  d.ends[1].glyph === 'chevron' && d.ends[1].glyphTone === 'grey' && d.ends[2].glyphTone === 'grey' && d.ends[1].failMark === TRIANGLE && d.ends[1].failTone === 'amber' && d.ends[1].failX === d.ends[1].wordsX
  && d.ends.filter((e, i) => i !== 1).every((e) => e.failMark === ''), d.ends.map((e) => [e.glyph, e.glyphTone, e.failMark, e.failTone, e.failX, e.wordsX]));
const cutFailed = d.ends[1];
check('every end\'s name keeps its words\' own spaces, as the line\'s words have them: a command\'s as an agent\'s task',
  d.ends.every((e) => e.spaces.own > 0 && e.spaces.gaps[1] < 0.75), d.ends.map((e) => e.spaces));
check('the failed line\'s words and its command sit on one baseline, as a finished line\'s do; the agent\'s task, in its words\' face, is on its words\' line, and every end is as tall',
  d.ends[1].codeTop === d.ends[2].codeTop && d.ends[0].nameDy === 0 && d.ends.every((e) => e.height === d.ends[1].height), d.ends.map((e) => [e.says, e.codeTop, e.nameDy, e.height]));
check('an end starts the turn that reports it: 28 px above it, 16 px to the report below', d.ends.every((e) => e.above === 28 && e.below === 16), d.ends);
check('the hostile command in the end line is text too', d.tags.length === 0 && d.alerts === 0 && !d.wide, { tags: d.tags, alerts: d.alerts, wide: d.wide });
await shots('ended', AGENT_END);
await mid('ended', AGENT_END);
// A click opens a cut end, and does nothing on one that fits.
const lastCut = d.ends[2].fold;
await page.click(`#session details.sp-workend[data-fold="${d.ends[3].fold}"] > summary`);
await page.click(`#session details.sp-workend[data-fold="${lastCut}"] > summary`);
await until(async () => (await work()).ends[2].open);
await page.mouse(5, 5, false);
await sleep(150);
d = await work();
check('a click on a cut end opens it in place: its name whole under its own start, "--line-buffered" unbroken; a click on one that fits opens nothing',
  d.ends[2].open && !d.ends[2].cut && d.ends[2].lines > 1 && d.ends[2].broken.length === 0 && d.ends[2].text === 'Background monitor finished: tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR' && !d.ends[3].open && !d.wide, d.ends);
await inPanel();
await toEnd();
await sleep(100);
await page.shot('session-work-1440-ended-open.png');
await shut();
// o opens the newest fold whose header is whole in view, an end or a line of work alike.
await sleep(100);
d = await work();
check('the transcript at its end shows the turn\'s line of work and, under it, cut ends, all shut', d.toolsInView > 0 && d.toolsOpen === 0 && d.ends[2].inView && d.ends.every((e) => !e.open), [d.toolsInView, d.toolsOpen, d.ends.map((e) => [e.inView, e.open])]);
await page.key('o');
await until(async () => (await work()).ends[2].open);
d = await work();
check('o opens the newest fold in view, which is the monitor\'s end: the turn\'s line above it and the older ends stay shut', d.ends[2].open && !d.ends[0].open && !d.ends[1].open && d.toolsOpen === 0, [d.toolsOpen, d.ends.map((e) => e.open)]);
await page.key('o');
await until(async () => !(await work()).ends[2].open);
// 760 wide, the transcript at its end: the monitor's end is the view's
// first line. The window is 1006 px tall for it: at 900 the box's two lines
// leave the transcript 22 px less than its one line did, and the end is
// the line above the view.
await sized(760, 1006);
d = await work();
const shutPlace = d.place;
check('760 wide, the transcript at its end: the monitor\'s end is in view, cut and shut', d.atEnd && d.ends[2].inView && d.ends[2].cut && !d.ends[2].open, d.ends[2]);
await page.click(`#session details.sp-workend[data-fold="${lastCut}"] > summary`);
await until(async () => (await work()).ends[2].open);
await page.mouse(5, 5, false);
await inPanel(); // the shot's focus mark is the panel's, as in every shot
await sleep(150);
d = await work();
check('a click opens it there, and its first line stays in view: at the view\'s top when the transcript\'s end would have pushed it above', d.ends[2].open && !d.ends[2].cut && d.ends[2].top >= 0 && d.ends[2].top < d.place[1] && d.ends[2].inView && !d.wide, [d.ends[2], d.place, shutPlace]);
await page.shot('session-work-760-ended-open.png');
const openPlace = d.place;
await show('work-ended'); // slk draws the session again
await inPanel();
d = await work();
check('and it stays there when slk draws the session again: the transcript does not go back to its end over the opened line', d.ends[2].open && d.ends[2].top >= 0 && d.ends[2].inView && JSON.stringify(d.place) === JSON.stringify(openPlace), [d.ends[2], d.place, openPlace]);
await page.click(`#session details.sp-workend[data-fold="${lastCut}"] > summary`);
await until(async () => !(await work()).ends[2].open);
await page.mouse(5, 5, false);
await sleep(150);
d = await work();
check('a click again folds it, and the transcript is at its end again', !d.ends[2].open && d.atEnd && JSON.stringify(d.place) === JSON.stringify(shutPlace), [d.place, shutPlace]);
await page.key('o');
await until(async () => (await work()).ends[2].open);
await sleep(150);
d = await work();
check('o opens it the same way: its first line in view', d.ends[2].open && d.ends[2].top >= 0 && d.ends[2].inView, [d.ends[2], d.place]);
await page.key('o');
await until(async () => !(await work()).ends[2].open);
d = await work();
check('o again folds it, the transcript at its end', !d.ends[2].open && d.atEnd, d.place);
// The failed end at 760: its name is cut there too.
await inPanel();
await js(`(() => { document.querySelector('#session details.sp-workend[data-failed]').scrollIntoView({ block: 'start' }); return true; })()`);
await sleep(150);
d = await work();
check('760 wide, the failed end in view: its name cut, its grey icon in the slot and a chevron at its end, the triangle at the start of its words, amber and bold as they are',
  d.ends[1].inView && d.ends[1].cut && d.ends[1].glyph === 'chevron' && d.ends[1].glyphTone === 'grey' && d.ends[1].failMark === TRIANGLE && d.ends[1].failTone === 'amber' && d.ends[1].tone === 'amber' && d.ends[1].weight === '600' && d.ends[1].glyphX === one.glyphX, d.ends[1]);
await page.shot('session-work-760-failed-cut.png');
await page.click('#session details.sp-workend[data-failed] > summary');
await until(async () => (await work()).ends[1].open);
await page.mouse(5, 5, false);
await inPanel();
await sleep(150);
d = await work();
check('a click opens it: the command whole, the icon and the triangle as they were, the words where they were', d.ends[1].open && !d.ends[1].cut && d.ends[1].glyph === 'chevron' && d.ends[1].glyphTone === 'grey' && d.ends[1].failMark === TRIANGLE && d.ends[1].failTone === 'amber' && d.ends[1].wordsX === one.wordsX && d.ends[1].inView && !d.wide && d.tags.length === 0 && d.alerts === 0, d.ends[1]);
await page.shot('session-work-760-failed-cut-open.png');
await shut();
await wide();

// The narrowest panel: an opened end has its name on its own lines.
await show('work-ended');
await sized(1100);
d = await work();
check('a window 1100 wide, the transcript at its end: the monitor\'s end is cut and shut', d.ends[2].inView && d.ends[2].cut && !d.ends[2].open && !d.wide, d.ends[2]);
await page.click(`#session details.sp-workend[data-fold="${lastCut}"] > summary`);
await until(async () => (await work()).ends[2].open);
await page.mouse(5, 5, false);
await inPanel();
await sleep(150);
d = await work();
check('a click opens it to its name on its own lines: under the words, from the words\' x to the line\'s end, no word broken, the icon and the words where they were',
  d.ends[2].open && !d.ends[2].cut && d.ends[2].nameBelow && d.ends[2].nameX === d.ends[2].wordsX && d.ends[2].nameRight === 0 && d.ends[2].broken.length === 0 && d.ends[2].glyph === 'chevron'
  && d.ends[2].glyphX === one.glyphX && d.ends[2].wordsX === one.wordsX && d.ends[2].says === 'Background monitor finished:' && d.ends[2].inView && !d.wide, d.ends[2]);
await page.shot('session-work-1100-ended-open.png');
await shut();
await wide();

// ---------- an agent and a monitor that failed ----------
await show('work-failures');
await inPanel();
d = await work();
check('an agent, a command and a monitor failed, and a command was stopped: each failed end says its kind and "failed:" in amber and bold after the failure\'s triangle, amber too, whether its name fits or is cut; the mark in every slot is grey, and the stopped one, grey, has no triangle',
  JSON.stringify(d.ends.map((e) => e.says)) === JSON.stringify(['Background agent failed:', 'Background command failed:', 'Background monitor failed:', 'Background command stopped:'])
  && d.ends.slice(0, 3).every((e) => e.failed && e.tone === 'amber' && e.weight === '600' && e.failMark === TRIANGLE && e.failTone === 'amber' && e.failX === e.wordsX && e.glyphTone === 'grey' && e.glyphX === one.glyphX && e.wordsX === one.wordsX)
  && !d.ends[3].failed && d.ends[3].failMark === '' && d.ends[3].tone === 'grey' && d.ends[3].glyphTone === 'grey' && d.line === '' && !d.wide, d.ends);
await shots('failures', AGENT_END);
await mid('failures', AGENT_END);
await sized(1100);
const failedAgent = d.ends[0].fold;
await js(`(() => { document.querySelector('#session details.sp-workend[data-fold="${failedAgent}"]').scrollIntoView({ block: 'start' }); return true; })()`);
await sleep(150);
await page.click(`#session details.sp-workend[data-fold="${failedAgent}"] > summary`);
await until(async () => (await work()).ends[0].open);
await page.mouse(5, 5, false);
await inPanel();
await sleep(150);
d = await work();
check('a window 1100 wide, the failed agent\'s end opened: its grey icon, its triangle and its amber words on the first line, its name whole on its own lines under them',
  d.ends[0].open && d.ends[0].glyph === 'chevron' && d.ends[0].glyphTone === 'grey' && d.ends[0].failMark === TRIANGLE && d.ends[0].tone === 'amber' && d.ends[0].nameBelow && d.ends[0].nameX === d.ends[0].wordsX && d.ends[0].broken.length === 0
  && d.ends[0].text === 'Background agent failed: Audit the <b>auth</b> module & its "tokens"' && d.ends[0].inView && d.tags.length === 0 && !d.wide, d.ends[0]);
await page.shot('session-work-1100-failures-open.png');
await shut();
await wide();

// ---------- a task of no other kind ended ----------
await show('work-taskended');
await inPanel();
d = await work();
check('a task that is no command, agent or monitor ended while a command runs: its end says "Background task finished:" and its name in the line\'s own face, quiet grey, and the command is still the background line',
  d.ends.length === 1 && d.ends[0].text === 'Background task finished: Nightly search index rebuild' && d.ends[0].nameFace === d.ends[0].saysFace && !d.ends[0].failed && d.ends[0].tone === 'grey'
  && d.line.startsWith(LINE + 'npm run dev') && d.last, d);
await shots('task-ended');

// ---------- one command that failed ----------
await show('work-failed');
d = await work();
check('a background command that failed: no line any more, and "Background command failed:" in amber after the failure\'s triangle, amber too, then the command; its name fits, so its slot has the tool calls\' icon in grey, as an end that did not fail has',
  d.line === '' && d.ends.length === 1 && d.ends[0].failed && !d.ends[0].cut && d.ends[0].glyph === TOOL && d.ends[0].glyphTone === 'grey' && d.ends[0].failMark === TRIANGLE && d.ends[0].failTone === 'amber' && d.ends[0].tone === 'amber'
  && d.ends[0].glyphX === one.glyphX && d.ends[0].wordsX === one.wordsX && d.ends[0].text === 'Background command failed: make deploy ENV=staging', d);
check('a failed end has one mark whether its name fits or is cut: this one, whose name fits, and the cut one among the four ends have the same triangle at the start of their words, in one amber',
  !d.ends[0].cut && cutFailed.cut && d.ends[0].failMark === cutFailed.failMark && d.ends[0].failTone === cutFailed.failTone && d.ends[0].failX === cutFailed.failX && d.ends[0].failX === d.ends[0].wordsX,
  { fits: [d.ends[0].failMark, d.ends[0].failTone, d.ends[0].failX], cut: [cutFailed.failMark, cutFailed.failTone, cutFailed.failX] });
await shots('failed');
await mid('failed');

// ---------- while a turn works ----------
await show('work-working');
d = await work();
check('while its turn works: the background line under the same gap, then Working under it, the transcript\'s last line', d.working && d.workingLast && d.last && d.line === LINE + '2 commands and 1 monitor' && d.word === 'Working' && d.gap === one.gap, d);
check('Working is the one blue, turning thing: the background line over it is grey and still, its words over Working\'s word', d.workingTone === 'blue' && d.workingTurns && opens(d) && d.wordsX === d.workingWordX, d);
await shots('working');
await inPanel();
await page.key('r');
await until(async () => (await work()).fold?.open);
await sleep(150);
d = await work();
check('r opens the list while the turn works: the three rows under the line, Working under them, the transcript at its end', d.working && d.workingLast && d.fold.open && d.fold.rows.length === 3 && d.fold.rowsInView && d.atEnd && d.last, d);
await shots('working-open');
await shut();

// ---------- one agent, after slk restarted ----------
await show('work-reconnected');
await inPanel();
d = await work();
check('slk restarted while two agents ran, and one ended meanwhile: the other still shows, named with its kind before its name, and the first one\'s end is a line',
  d.says === LINE + 'agent' && d.line.startsWith(LINE + 'agent Write the cache tests') && d.last && d.ends.length === 1 && d.ends[0].text === 'Background agent finished: Review the cache code', d);
check('the one agent\'s task is in the face of the line\'s words, as the one command\'s name is', d.nameFace === d.saysFace && one.nameFace === one.saysFace, { agent: [d.nameFace, d.saysFace], command: [one.nameFace, one.saysFace] });
// A line whose time is off it, and what r opens then, is held for a
// command in the narrowest panel (above).
check('1440 wide, both fit: kind, name and time on a line that opens nothing, the task\'s words a space apart as the line\'s own are',
  d.line === LINE + 'agent Write the cache tests 15 min ago' && plain(d, CLAUDE) && d.ageRight && !hasR(d) && d.wordsX === one.wordsX && d.spaces.gaps[1] < 0.75, d);
check('the one agent\'s line wears Claude\'s mark in the slot, in the size and grey the tool calls\' icon has on the one command\'s line: an agent is no command',
  d.icon === CLAUDE && one.icon === TOOL && d.glyphX === one.glyphX && d.iconSize === one.iconSize && d.tone === 'grey', [d.icon, d.glyphX, d.iconSize, one.icon, one.glyphX, one.iconSize]);
await narrow();
d = await work();
check('760 wide, both fit: kind, name and time on a line that opens nothing', d.line === LINE + 'agent Write the cache tests 15 min ago' && plain(d, CLAUDE) && d.ageRight && !hasR(d), d);
await wide();
await shots('reconnected');
await mid('reconnected');

// ---------- after lines slk missed ----------
await show('work-unknown');
d = await work();
check('slk missed lines the host no longer had: the line says it does not know and why, in a tool call\'s shape and the same place, and counts nothing',
  d.line === LINE + 'not known, slk missed lines' && still(d) && !d.fold && d.last && d.glyphX === one.glyphX && d.wordsX === one.wordsX && d.gap === one.gap, d);
check('its icon is a question mark in a circle, the tool icon\'s size and grey, where one running command has the tool icon', d.glyph === 'icon' && d.icon === UNKNOWN && d.icon !== one.icon && d.iconSize === one.iconSize, [d.glyph, d.icon, d.iconSize, one.iconSize]);
await shots('unknown');

// ---------- work of every age ----------
await show('work-ages');
await inPanel();
await page.key('r');
await until(async () => (await work()).fold?.open);
d = await work();
check('work that started days, hours, minutes and a moment ago: each row says so in the footer\'s words without its "started", at the row\'s end',
  JSON.stringify(cells(d)) === JSON.stringify([['Command', 'npm run dev', '3 d ago'], ['Agent', 'Index the photo archive', '5 h ago'],
    ['Monitor', 'Watch the staging queue for stuck jobs', '59 min ago'], ['Task', 'Nightly search index rebuild', 'a moment ago']])
  && d.fold.rows.every((r) => oneLine(r) && !r.cut) && !d.wide, d.fold);
await shots('ages-open');
await shut();

// ---------- more counts than the line holds ----------
await show('work-counts');
await inPanel();
d = await work();
const COUNTS = LINE + '22 commands, 14 agents and 28 others';
const COUNTED = LINE + '22 commands, 14 agents, 12 monitors, 16 tasks';
const RUN_FORMS = ['Ran 2 commands, started 1 agent and performed 1 other action', 'Ran 2 commands and performed 2 other actions', 'Performed 4 actions'];
const COUNT_FORMS = ['22 commands, 14 agents and 28 others', '22 commands and 42 others', '64 tasks'];
check('64 tasks, as many as slk tracks, every kind in two digits: at 1440 wide the line says two counts and how many others, whole on the one line, and its title counts every kind', d.line === COUNTS && d.saysTitle === COUNTED && saidWhole(d) && !d.wide && opens(d) && d.wordsX === one.wordsX, d);
await narrow();
d = await work();
check('760 wide: the same', d.line === COUNTS && saidWhole(d) && !d.wide, d);
await wide();
await shots('counts');
// The panel is at its narrowest beside the thread in a window 1100 wide.
await sized(1100);
d = await work();
check('in the narrowest panel (a window 1100 wide) the line is one line still, as every header of the transcript is, and no count on it is cut: too narrow for two counts and the others, and for one count and the others, it says how many run, whole; its title still counts every kind',
  d.line === LINE + '64 tasks' && saidWhole(d) && !d.forms[0].fits && !d.forms[1].fits && d.saysTitle === COUNTED && !d.wide && d.lineInView && d.wordsX === one.wordsX, forms(d));
await page.shot('session-work-1100-counts.png');
s.push('session');
await sleep(300);
d = await work();
check('slk draws the line again there: it says the number still', d.line === LINE + '64 tasks' && saidWhole(d), forms(d));
// Every width between the narrowest panel and the widest: the line says
// the first form that fits, whole, and the forms get longer with the room.
const said = [];
for (let w = 1100; w <= 1440; w += 20) {
  await page.size(w, 900);
  await sleep(120);
  d = await work();
  said.push({ w, says: d.line.slice(LINE.length), ok: saidWhole(d) && !d.wide, over: d.saysOver });
}
const longer = said.map((x) => COUNT_FORMS.indexOf(x.says));
check('from 1100 to 1440 wide, every 20 px: the line says the first of its three forms that fits it whole, never a cut count, each of the three at some width, and a longer one as the room grows',
  said.every((x) => x.ok) && COUNT_FORMS.every((f) => said.some((x) => x.says === f)) && longer.every((n, i) => n >= 0 && (i === 0 || n <= longer[i - 1])), said);
await sized(1100);
await page.key('r');
await until(async () => { const w = await work(); return w.fold?.open && w.lineInView; });
await sleep(150);
d = await work();
check('r opens the 64 rows there: the list is taller than the view, so its line is at the view\'s top, one line, and no row is wider than the panel',
  d.fold.open && d.fold.rows.length > 0 && d.line === LINE + '64 tasks' && saidWhole(d) && d.lineInView && !d.atEnd && !d.wide, brief(d));
await page.shot('session-work-1100-counts-open.png');
await page.key('r');
await until(async () => !(await work()).fold?.open);
await wide();

// ---------- nine tasks of every kind, narrow ----------
await show('work-long');
await page.size(760, 900);
await sleep(250);
await turnsTo(true); // he opened the turn's line: the runs of calls that started the nine are in the transcript
await toTop();
await sleep(100);
d = await work();
check('760 wide, nine tasks: the line says two counts and the others, whole on one line, and its title counts every kind, tasks last', d.line === LINE + '3 commands, 2 agents and 4 others' && saidWhole(d) && d.saysTitle === LINE + '3 commands, 2 agents, 2 monitors, 2 tasks' && !d.fold.open, d);
check('the reader is up in the transcript, the line out of view', d.scrolls && !d.lineInView && !d.atEnd, brief(d));
await page.shot('session-work-760-out-of-view.png');
await page.key('r');
await until(async () => { const w = await work(); return w.fold?.open && w.lineInView; });
await sleep(150);
d = await work();
const long = [
  ['Command', 'npm run dev', '13 min ago'],
  ['Command', HOSTILE, '11 min ago'],
  ['Command', 'make watch'],
  ['Agent', 'Audit the <b>auth</b> module & its "tokens"', '7 min ago'],
  ['Agent', 'Compare the three caching strategies in the design notes and say which one fits the kiosk\'s offline mode', '5 min ago'],
  ['Monitor', 'tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR', '9 min ago'],
  ['Monitor', 'Watch the staging queue for stuck jobs', '4 min ago'],
  ['Task', 'Nightly search index rebuild', '3 min ago'],
  ['Task', 'Export the March orders to the warehouse sheet', '2 min ago'],
];
check('r from up there opens the list and brings its line into view: at the top of the view, the list being taller than it', d.fold.open && d.lineInView && d.place[0] > 0, brief(d));
await page.shot('session-work-760-out-of-view-r.png');
check('its rows: every kind in the line\'s order, a task of a type slk has no name for as "Task", and no start time on the one slk did not see start', JSON.stringify(cells(d)) === JSON.stringify(long), d.fold);
check('each row wears its kind\'s icon, so nine rows do not read as nine commands: three with the tool calls\' icon, two with Claude\'s mark, two with a monitor\'s pulse, two with a task\'s box, in one column',
  JSON.stringify(d.fold.rows.map((r) => r.icon)) === JSON.stringify([TOOL, TOOL, TOOL, CLAUDE, CLAUDE, MONITOR, MONITOR, TASK, TASK]) && d.fold.rows.every((r) => r.x === d.fold.rows[0].x && r.iconTone === 'grey' && r.iconSize === d.fold.rows[0].iconSize),
  d.fold.rows.map((r) => [r.cells[0], r.icon, r.x, r.iconTone, r.iconSize]));
check('every row is one line with its age at the row\'s end: a long name is cut at the row\'s end, whole in its title, and its row ends with the chevron; nothing is wider than the panel',
  !d.wide && d.fold.rows.every(oneLine) && d.fold.rows[4].cut && !d.fold.rows[0].cut, d.fold);
await toTop();
await sleep(100);
await page.key('r');
await until(async () => (await work()).lineInView);
d = await work();
check('r with the list open and out of view brings it into view and leaves it open', d.fold.open && d.lineInView, brief(d));
await page.key('r');
await until(async () => !(await work()).fold?.open);
d = await work();
check('r with the list open and its line in view folds it', !d.fold.open, brief(d));
// The narrowest panel: every row is still one line, and a cut one opens.
await page.size(1100, 900);
await inPanel();
await page.key('r');
await until(async () => { const w = await work(); return w.fold?.open && w.lineInView; });
await sleep(150);
d = await work();
check('a window 1100 wide, the list open: every row is one line, its kind, its name and its time; a name that does not fit is cut and its row opens, a short one opens nothing',
  d.fold.open && JSON.stringify(cells(d)) === JSON.stringify(long) && d.fold.rows.every(oneLine) && !d.fold.rows[0].cut && !d.fold.rows[2].cut && [1, 4].every((i) => d.fold.rows[i].cut) && !d.wide, d.fold.rows);
check('the line above them is too narrow there for its counts by kind: it says how many run, whole, and no count is cut', d.line === LINE + '9 tasks' && saidWhole(d), forms(d));
check('the run of calls above it is too narrow there for its sentence: it says the first shorter form that fits, whole, and no clause of it is cut; the short run above fits and says its sentence',
  d.runs.length === 2 && d.runs.every(runWhole) && d.runs[0].says === 'Started 1 agent and read 1 file' && d.runs[1].says === RUN_FORMS[1] && !d.runs[1].forms[0].fits, d.runs);
await sleep(450);
await page.click(rowSel(d.fold.rows[4]));
await until(async () => (await work()).fold.rows[4].open);
await page.mouse(5, 5, false);
await sleep(150);
d = await work();
check('a click on the long task\'s row opens it in place: the row wraps to the task whole, said once, and nothing is wider than the panel',
  d.fold.rows[4].open && d.fold.rows[4].whole === long[4][1] && d.fold.rows[4].height > 20 && d.fold.rows[4].under === 0 && !d.wide, d.fold.rows[4]);
check('its time stays on its first line, at the row\'s end, and the task\'s other lines run under the time to the row\'s end: no line ends before its next word would pass the row\'s end, so the task is three lines, not held to a column between its start and the times',
  d.fold.rows[4].ageFirst && d.fold.rows[4].ageRight && d.fold.rows[4].early.length === 0 && d.fold.rows[4].nameLines === 3, d.fold.rows[4]);
await page.shot('session-work-1100-long-open.png');
// The chevron turns for 120 ms when its fold opens, and its box is wider
// while it turns. The room a form has ends at the chevron's place, so a
// measure taken in the turn reads the forms as one taken at rest does.
{
  const CHEV = `document.querySelector('#session .sp-workfold > summary > .sp-chev')`;
  await js(`(${CHEV}.style.cssText = 'transition: none; transform: rotate(45deg)', true)`);
  const turning = await work();
  await js(`(${CHEV}.style.cssText = '', true)`);
  check('the forms that fit the line are the same while its chevron turns: their room ends at the chevron\'s place, not at its turning box',
    turning.forms.some((f) => f.fits) && JSON.stringify(turning.forms) === JSON.stringify(d.forms), { turning: turning.forms, atRest: d.forms });
}
await page.key('r');
await until(async () => !(await work()).fold?.open);
// The whole list, for the packet: a window tall enough to hold it.
await page.key('r');
await until(async () => (await work()).fold?.open);
await page.size(760, 1500);
await inPanel();
await toEnd();
await sleep(150);
await page.shot('session-work-760-long-open.png');
await page.size(1440, 900);
await inPanel();
await toEnd();
await sleep(150);
await page.shot('session-work-1440-long-open.png');
// Every width between the narrowest panel and the widest: a run's row
// says the first of its forms that fits, whole, and a longer one as the
// room grows.
const ran = [];
for (let w = 1100; w <= 1440; w += 20) {
  await page.size(w, 900);
  await sleep(120);
  d = await work();
  ran.push({ w, says: d.runs.at(-1)?.says, ok: d.runs.length === 2 && d.runs.every(runWhole) && !d.wide, over: d.runs.at(-1)?.over });
}
const runForm = ran.map((x) => RUN_FORMS.indexOf(x.says));
check('from 1100 to 1440 wide, every 20 px: the run\'s row says the first of its forms that fits it whole, never a cut clause, and a longer one as the room grows: the first kind and the other actions in the narrowest panel, the whole sentence at 1440',
  ran.every((x) => x.ok) && runForm.every((n, i) => n >= 0 && (i === 0 || n <= runForm[i - 1])) && runForm[0] === 1 && runForm.at(-1) === 0, ran);
await page.size(1440, 900);
await inPanel();
await toEnd();
await sleep(150);

// ---------- the transcript's top edge slices no line ----------
// slk keeps the transcript at its end, so what its top edge runs through
// there is slk's doing: a line of text shows whole or not at all. Once
// the reader scrolls, the transcript is his to place.
await page.key('r');
await until(async () => !(await work()).fold?.open);
await shut();
await turnsTo(false);
const edges = {};
for (const w of [1440, 1100, 760]) {
  edges[w] = [];
  for (const name of ['work-one', 'work-many', 'work-failed', 'work-ended', 'work-working', 'work-long']) {
    await show(name);
    await sized(w);
    d = await work();
    edges[w].push({ name, atEnd: d.atEnd, scrolls: d.scrolls, sliced: d.sliced, feet: d.feet, gone: d.gone, clipTop: d.clipTop });
  }
  check(`${w} wide, the transcript at its end in six sessions: its top edge runs through no line of text, and leaves no foot of a box whose lines are gone`, edges[w].every((e) => e.atEnd && e.sliced.length === 0 && e.feet.length === 0), edges[w]);
}
// A window height at which the edge would run through a line: the
// first of a few, so the rows below do not hang on one layout. (From
// 860: with the composer's controls in its box the transcript is
// taller, and from 898 to 958 its edge lies between two blocks.)
await show('work-ended');
for (let h = 860; h < 1020; h += 2) {
  await sized(760, h);
  d = await work();
  if (d.sliced.length || d.gone.length) break;
}
const trimmed = d;
const everyEdge = [...Object.values(edges).flat(), { name: 'work-ended', atEnd: d.atEnd, scrolls: d.scrolls, sliced: d.sliced, feet: d.feet, gone: d.gone, clipTop: d.clipTop }];
check('what is taken off the top is the one line the edge would run through, and the foot of its box: less than two lines\' height, and only where the transcript is taller than its view',
  everyEdge.some((e) => e.clipTop > 0 && e.gone.length > 0) && everyEdge.every((e) => e.clipTop < 44 && (e.scrolls || e.clipTop === 0)), everyEdge);
check('760 wide, a transcript taller than its view, at its end, its edge at a line: that line is gone and the first line left is whole',
  d.atEnd && d.scrolls && d.clipTop > 0 && d.gone.length > 0 && d.sliced.length === 0, { atEnd: d.atEnd, clipTop: d.clipTop, gone: d.gone, sliced: d.sliced });
await page.shot('session-work-760-top-edge.png');
await js(`(() => { const t = document.querySelector('#session .sp-scroll'); t.scrollTop -= 60; return true; })()`);
await sleep(150);
d = await work();
const clipKept = [trimmed.clipKept, d.clipKept];
check('the reader scrolls up: the transcript is his to place, and nothing is taken off its top', !d.atEnd && d.clipTop === 0 && d.gone.length === 0, { atEnd: d.atEnd, clipTop: d.clipTop, place: d.place });
await toEnd();
await sleep(150);
d = await work();
check('back at its end, the same line is gone again', d.atEnd && d.clipTop === trimmed.clipTop && JSON.stringify(d.gone) === JSON.stringify(trimmed.gone) && d.sliced.length === 0, { clipTop: [d.clipTop, trimmed.clipTop], gone: d.gone, sliced: d.sliced });
// The transcript has a clip through all of it, one that takes nothing
// off while no line is gone (session.css): the line that goes is a new
// value of that clip, not a clip that comes (session.js, trimTop).
clipKept.push(d.clipKept);
check('the transcript has a clip at each of the three: with the line gone, scrolled up with nothing taken off (a clip that takes nothing off), and back at its end', clipKept.length === 3 && clipKept.every(Boolean), clipKept);
await page.size(1440, 900);
await inPanel();
await toEnd();
await sleep(150);

// ---------- All keys ----------
await page.key('?');
await until(() => js("!!document.querySelector('.allkeys') && !document.querySelector('.allkeys').hidden"));
const allKeys = await js(`(() => {
  const sec = [...document.querySelectorAll('.allkeys section')].find((s) => s.querySelector('h3').textContent === 'Claude Code panel');
  const rows = [...sec?.querySelectorAll('.row') || []];
  rows.find((r) => r.querySelector('.keys').textContent.trim() === 'r')?.scrollIntoView({ block: 'center' });
  return rows.map((r) => r.querySelector('.keys').textContent.replace(/\\s+/g, '') + ' ' + r.querySelector('.what').textContent);
})()`);
check('All keys lists r among the panel\'s keys: "Open or fold what runs in the background"', allKeys.includes('r Open or fold what runs in the background'), allKeys);
check('and says of o in one short line what it turns, a background end among them: "Open or fold the newest line in view that opens"', allKeys.includes('o Open or fold the newest line in view that opens'), allKeys);
await sleep(150);
await page.shot('session-work-1440-all-keys.png');
await page.key('Escape');

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=session

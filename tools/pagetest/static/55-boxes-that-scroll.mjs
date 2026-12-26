import fs from 'node:fs';
import path from 'node:path';
import { messageBoxes, otherTextBoxes } from '../boxes/table.mjs';
import { assetNames, assetText, assets, check } from '../lib.mjs';
import { placers } from '../placers/table.mjs';
import { scrollers } from '../scrollers/table.mjs';
import { at, block, code, find, fresh, holds, rule, scripts } from './helpers.mjs';
import { goDir } from './25-where-an-act-lands.mjs';

// The keep (page.js, keepPlace) is the one keeper of a stream's place.
// The browser's scroll anchoring is off in every stream, in the
// stylesheet, and nothing turns it on again. Every write of a scrollTop
// is one of the writers named here, each with its reason: a new one fails
// until it is named, and a named one the scripts no longer have fails as
// stale. The same for the calls of slk.keepScroll, the page's write that
// says the scroll is its own.
const anchorRules = assetNames().filter((f) => f.endsWith('.css')).sort()
  .flatMap((f) => assetText(f).split('\n').map((l, i) => [f, i + 1, l]).filter(([, , l]) => /overflow-anchor/.test(l)).map(([f, n, l]) => `${f}:${n}: ${l.trim()}`));
check("every stream's scroll anchoring is off in the stylesheet (.stream), and no other rule names it", anchorRules.length === 1 && /^page\.css:\d+: \.stream \{[^}]*overflow-anchor: none;/.test(anchorRules[0]), anchorRules);
// One box that is no stream names it from script: the Claude Code panel's
// transcript, whose place the browser keeps through a draw that finds
// him above its end and the panel alone keeps through one that finds it
// at its end (session.js, anchoring: a glide to a new line needs the line
// to leave the transcript short of its end, and Chrome's anchoring took
// it there by itself).
const anchorSetter = "session.js: const anchoring = (end) => { if ((talk.style.overflowAnchor === 'none') !== end) talk.style.overflowAnchor = end ? 'none' : ''; };";
const anchorSets = assetNames().filter((f) => f.endsWith('.js')).sort()
  .flatMap((f) => fresh(f).map((l) => l.trim()).filter((l) => /overflowAnchor|overflow-anchor/.test(l)).map((l) => `${f}: ${l}`));
rule("no script sets scroll anchoring (overflowAnchor, overflow-anchor) but the Claude Code panel, for its transcript at its end", JSON.stringify(anchorSets) === JSON.stringify([anchorSetter]) ? [] : anchorSets.length ? anchorSets : ['session.js no longer sets it: take anchorSetter out']);
// Every rule that lets a box scroll is a row of the scrollers' table
// (scrollers/table.mjs), with its gain cells in still-scrollers.mjs or
// why it needs none, and every row is such a rule; no script makes a box
// scroll.
const scrollRules = assetNames().filter((f) => f.endsWith('.css')).sort()
  .flatMap((f) => [...assetText(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(^|;)\s*overflow(-[xy])?\s*:[^;]*\b(auto|scroll)\b/.test(body)).map(([, sel]) => `${f} ${sel.trim()}`));
const scrollRows = scrollers.map((r) => `${r.css} ${r.rule}`);
check('every rule that lets a box scroll is a row of the scrollers\' table, and every row is one', scrollRules.length === new Set(scrollRules).size && scrollRules.every((r) => scrollRows.includes(r)) && scrollRows.every((r) => scrollRules.includes(r)), { notInTable: scrollRules.filter((r) => !scrollRows.includes(r)), noSuchRule: scrollRows.filter((r) => !scrollRules.includes(r)) });
check('each row of the scrollers\' table has its gain cells or why it needs none', scrollers.every((r) => !!r.cells?.length !== !!r.none), scrollers.filter((r) => !!r.cells?.length === !!r.none));
// A rule makes a box of the chain fixed or sticky when the last compound
// of one of its selectors has that box's selector among its simple
// selectors (.stream, not .stream-in; body as a tag).
const pinRules = assetNames().filter((f) => f.endsWith('.css')).sort()
  .flatMap((f) => [...assetText(f).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, , body]) => /(^|;)\s*position\s*:\s*(fixed|sticky)\b/.test(body)).map(([, sel]) => [f, sel.trim()]));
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

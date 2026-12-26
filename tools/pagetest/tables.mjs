// A table's cells are evenly spaced in both places the page draws one:
//
//   message     a Slack message's table block (internal/gui/blocks.go,
//               page.css): a grid, a line on every side of every cell,
//               as Slack's app draws it
//   transcript  a Markdown table of a Claude Code session's reply
//               (internal/markdownhtml, session-markdown.css; the t3
//               look, which alone has the panel): row lines only, its
//               outer columns flush with the text around it, as T3
//               Code's
//
// In each, at 1440 and at 760: the lines are the place's own and no
// others; every cell has its neighbours' padding; no text is nearer than
// CLEAR to a line at its side; the rows of one line are one height, with
// a code chip or without; the chip's text sits on its row's baseline;
// the table is as far from the blocks above and below it as a code block
// is from a paragraph; and nothing leaves the column. In the transcript
// no cell's text is cut: a short cell is on one line, a long one (the
// renderer marks it) wraps between words into lines of near equal
// length and is never squeezed narrow, a table still too wide scrolls
// sideways inside its own box, and the panel never scrolls sideways.
// The tables are slk's own rendering of invented text (fixture/tables,
// TestTablesFixture). Run on lib.mjs's stub and headless Chrome.
//
//   node tools/pagetest/tables.mjs   (tools/page-test.sh runs every check)
import fs from 'node:fs';
import { lookOf, stub, browser, check, done, sleep, fixture } from './lib.mjs';

// CLEAR is how far a cell's text keeps from a line drawn at its side, in
// px: the side padding of the panel's code block (.md-code pre), and of
// a message's table cell and its Block Kit input (.input).
const CLEAR = 10;
// CAP is the widest a cell of the transcript's table may be, in px: a
// word longer than it breaks inside its cell (session-markdown.css).
const CAP = 384;
// NINE_LINES is how many lines the highest row of the fixture's table of
// nine columns may take: its one long cell holds 33 characters, three
// past the most a short cell shows, and a long cell is never narrower
// than about that many.
const NINE_LINES = 2;

const read = (...p) => fs.readFileSync(fixture(...p), 'utf8');
const quiet = (n) => read('threadstate', 'quiet', `${n}.html`);
const OPEN = quiet('thread-state').match(/data-thread="([^"]*)"/)[1];
// The session of the Markdown fixture, its replies the one reply with the
// table: they run from the first to the transcript's end, under the line
// that says how long the turn took. A session the reply did not go into
// would have the rows below measure the Markdown fixture's own table.
const REPLIES = /<div class="sp-text">[\s\S]*(?=<\/div><div class="sp-card" data-slot="card">)/;
const reply = read('tables', 'reply.html'), markdown = read('session', 'markdown', 'session.html');
const session = markdown.replace(REPLIES, reply);
if (session === markdown) throw new Error(`the reply with the table did not go into the session: nothing of the Markdown fixture's session is ${REPLIES}`);
// The body rows of the reply's first table, which the rows below measure.
const ROWS = reply.match(/<tbody>[\s\S]*?<\/tbody>/)[0].split('<tr>').length - 1;
const parts = {
  ...Object.fromEntries(['list', 'channel-head', 'channel-box'].map((n) => [n, () => read('merged', 'thread', `${n}.html`)])),
  head: () => quiet('head'),
  thread: () => read('tables', 'thread.html'),
  box: () => quiet('box'),
  pinned: () => read('session', 'markdown', 'pinned.html'),
  'thread-state': () => read('session', 'markdown', 'thread-state.html'),
  session: () => session,
};
const s = await stub({ part: (n) => parts[n]?.(), parts: Object.keys(parts), action(b, res) { res.statusCode = 202; res.end(); } });
const page = await browser({ width: 1440, height: 900 });
await page.open(s.url);
const { js } = page;
const { look } = await lookOf(page);
const until = async (fn, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(40)) if (await fn()) return true;
  return false;
};

// Each place: the element its blocks are the children of, the table's
// own block there, its code block, and which sides of a cell have a line
// (top, right, bottom, left).
const places = [{ name: 'message', root: '#thread .msg .body', box: 'table', code: '.code', lines: [1, 1, 1, 1], said: 'a line on every side of every cell, as Slack draws a table' }];
check('the thread shows the message with the table', await until(() => js(`!!document.querySelector('#thread .msg .body table')`)));
if (look === 't3') {
  await page.asReader(`slk.pinned.view('thread')`);
  s.push('head', 'thread', 'box', 'pinned', 'thread-state', 'session');
  check('the panel shows the reply with the table', await until(() => js(`(document.querySelector('#thread > .msgs')?.dataset.thread ?? '') === ${JSON.stringify(OPEN)} && !!document.querySelector('#session .sp-text table')`)));
  const rows = await js(`document.querySelector('#session .sp-text table')?.tBodies[0].rows.length ?? 0`);
  if (rows !== ROWS) throw new Error(`the panel's table has ${rows} body rows where the tables fixture's reply has ${ROWS}: it is not that reply's table`);
  places.push({ name: 'transcript', root: '#session .sp-text', box: '.md-table', code: '.md-code', lines: [0, 0, 1, 0], said: 'a line under every cell and none at its side or above it, as T3 Code draws a table' });
}

// measure is the table of a place as Chrome lays it out, in px.
const measure = ({ root, box, code }) => js(`(() => {
  const r1 = (n) => Math.round(n * 10) / 10;
  const root = document.querySelector(${JSON.stringify(root)});
  const box = root.querySelector(${JSON.stringify(box)});
  const table = box.matches('table') ? box : box.querySelector('table');
  const rect = (e) => e.getBoundingClientRect();
  const sides = (cs, what, end = '') => ['Top', 'Right', 'Bottom', 'Left'].map((s) => r1(parseFloat(cs[what + s + end])));
  // The baseline of the text at an end of el: a box of no size sits on it.
  const baseline = (el, where) => { const p = document.createElement('span'); p.style.cssText = 'display:inline-block;width:0;height:0'; el.insertAdjacentElement(where, p); const y = rect(p).bottom; p.remove(); return r1(y); };
  const text = (c) => c.querySelector('p') || c;
  const rows = [...table.rows].map((tr) => ({
    height: r1(rect(tr).height),
    chip: tr.querySelector('code') ? baseline(tr.querySelector('code'), 'afterbegin') : null,
    cells: [...tr.cells].map((c) => {
      const cs = getComputedStyle(c), t = text(c), first = baseline(t, 'afterbegin');
      const glyphs = document.createRange();
      glyphs.selectNodeContents(t);
      return {
        tag: c.localName, pad: sides(cs, 'padding'), line: sides(cs, 'border', 'Width'), bold: +cs.fontWeight >= 600, link: !!c.querySelector('a'),
        textLeft: r1(rect(glyphs).left - rect(c).left), base: first, lines: 1 + Math.round((baseline(t, 'beforeend') - first) / parseFloat(getComputedStyle(t).lineHeight)),
      };
    }),
  }));
  const prev = box.previousElementSibling, next = box.nextElementSibling, block = root.querySelector(${JSON.stringify(code)});
  const column = root.closest('.stream, .sp-scroll');
  const glyphs = document.createRange();
  glyphs.selectNodeContents(prev);
  return {
    rows,
    above: prev.localName, below: next.localName, beforeCode: block.previousElementSibling.localName,
    gaps: { above: r1(rect(box).top - rect(prev).bottom), below: r1(rect(next).top - rect(box).bottom), code: r1(rect(block).top - rect(block.previousElementSibling).bottom) },
    paragraphLeft: r1(rect(glyphs).left), tableLeft: r1(rect(table).left),
    past: r1(rect(box).right - rect(root).right),
    scrolls: [box.scrollWidth, box.clientWidth, getComputedStyle(box).overflowX],
    column: [column.scrollWidth, column.clientWidth], window: [document.documentElement.scrollWidth, innerWidth],
  };
})()`);
const one = (values) => new Set(values.map((v) => JSON.stringify(v))).size === 1;
const near = (a, b) => Math.abs(a - b) <= 0.5;

for (const w of [1440, 760]) {
  await page.size(w, 900);
  for (const place of places) {
    const m = await measure(place);
    const at = `${place.name} at ${w}: `;
    const cells = m.rows.flatMap((r) => r.cells);
    const body = m.rows.slice(1);
    const cols = m.rows[0].cells.length;
    check(at + 'the table has a bold header row, a code chip and a link, under a paragraph and over a list, and a code block follows a paragraph',
      cols >= 2 && m.rows[0].cells.every((c) => c.tag === 'th' && c.bold) && body.length >= 3 && body.every((r) => r.cells.every((c) => c.tag === 'td' && !c.bold))
      && body.some((r) => r.chip !== null) && cells.some((c) => c.link) && m.above === 'p' && m.below === 'ul' && m.beforeCode === 'p', m);

    check(at + `its lines are ${place.said}`, cells.every((c) => JSON.stringify(c.line) === JSON.stringify(place.lines)), cells.filter((c) => JSON.stringify(c.line) !== JSON.stringify(place.lines)).map((c) => c.line).slice(0, 3));

    const between = m.rows.flatMap((r) => r.cells.flatMap((c, i) => [...(i > 0 ? [c.pad[3]] : []), ...(i < cols - 1 ? [c.pad[1]] : [])]));
    const outer = m.rows.map((r) => [r.cells[0].pad[3], r.cells[cols - 1].pad[1]]);
    check(at + 'every cell has its neighbours\' padding: one above and below in the header and one in the body, one at the sides between two columns, and one at the table\'s two outer sides',
      one(m.rows[0].cells.map((c) => [c.pad[0], c.pad[2]])) && one(body.flatMap((r) => r.cells.map((c) => [c.pad[0], c.pad[2]]))) && one(between) && one(outer) && outer[0][0] === outer[0][1],
      { header: m.rows[0].cells.map((c) => c.pad), body: body[0].cells.map((c) => c.pad) });

    // A side with a line keeps the text CLEAR of it; an outer side
    // without one is flush with the text around the table.
    const tight = m.rows.flatMap((r, i) => r.cells.flatMap((c, j) => [1, 3].filter((side) => c.line[side] > 0 && c.pad[side] < CLEAR).map((side) => ({ row: i, column: j, side: side === 3 ? 'left' : 'right', padding: c.pad[side], line: c.line[side] }))));
    const lined = place.lines[3] > 0;
    const firstColumn = m.rows.map((r) => r.cells[0].textLeft);
    check(at + `no cell's text is nearer than ${CLEAR} px to a line at its side` + (lined ? `, and the first column's text starts ${CLEAR} px inside the table's left line` : ', and the first column\'s text starts where the paragraph above the table starts'),
      !tight.length && (lined ? firstColumn.every((x) => x >= CLEAR) : firstColumn.every((x) => near(x, 0)) && near(m.tableLeft, m.paragraphLeft)),
      { tight: tight.slice(0, 6), firstColumnTextFromItsCellsEdge: firstColumn, tableLeft: m.tableLeft, paragraphLeft: m.paragraphLeft });

    const single = body.filter((r) => r.cells.every((c) => c.lines === 1));
    const chips = single.filter((r) => r.chip !== null);
    // The fixture's rows of one line: one without a chip and two with.
    check(at + 'every body row of one line is one height, with a code chip or without',
      single.length >= 3 && chips.length >= 2 && one(single.map((r) => r.height)), { heights: body.map((r) => r.height), lines: body.map((r) => r.cells.map((c) => c.lines)), chip: body.map((r) => r.chip !== null) });

    const offLine = m.rows.filter((r) => !r.cells.every((c) => near(c.base, r.cells[0].base)) || (r.chip !== null && !near(r.chip, r.cells[0].base)));
    check(at + 'the first line of every cell of a row is on one baseline, and the code chip\'s text is on it', !offLine.length, offLine.map((r) => ({ cells: r.cells.map((c) => c.base), chip: r.chip })));

    check(at + 'the table is as far under the paragraph above it and over the list below it as a code block is under a paragraph', near(m.gaps.above, m.gaps.code) && near(m.gaps.below, m.gaps.code), m.gaps);

    const wraps = cells.some((c) => c.lines > 1);
    check(at + 'nothing leaves the column: the table ends inside it, and neither the column nor the window scrolls sideways' + (w === 760 ? '; the long cell wraps' : ''),
      m.past <= 0.5 && m.column[0] <= m.column[1] + 1 && m.window[0] <= m.window[1] && (w !== 760 || wraps), { past: m.past, column: m.column, window: m.window, scrolls: m.scrolls, wraps });
  }
  if (look === 't3') {
    // The reply's three tables: the one measured above, the one of nine
    // columns and the one with the long word. A cell's lines are its
    // text's; a row's are its own height, so a row that is mostly blank
    // counts as high as it is.
    const fit = await js(`(() => {
      const r1 = (n) => Math.round(n * 10) / 10;
      const rect = (e) => e.getBoundingClientRect();
      const px = (e, what) => parseFloat(getComputedStyle(e)[what]);
      const panel = document.getElementById('session'), talk = panel.querySelector('.sp-scroll');
      const tables = [...panel.querySelectorAll('.sp-text .md-table')].map((box) => {
        const table = box.querySelector('table');
        const cells = [...table.querySelectorAll('th, td')].map((c) => {
          const glyphs = document.createRange();
          glyphs.selectNodeContents(c);
          // How wide each line of the cell's text is, top to bottom.
          const lineWidths = [];
          for (const g of glyphs.getClientRects()) {
            const line = Math.round((g.top - rect(glyphs).top) / px(c, 'lineHeight'));
            lineWidths[line] = [Math.min(g.left, lineWidths[line]?.[0] ?? g.left), Math.max(g.right, lineWidths[line]?.[1] ?? g.right)];
          }
          return {
            text: c.textContent.slice(0, 20), long: c.classList.contains('md-long'), right: rect(glyphs).right, lineWidths: lineWidths.map((l) => r1(l[1] - l[0])),
            lines: Math.max(1, Math.round(rect(glyphs).height / px(c, 'lineHeight'))), width: rect(c).width - px(c, 'paddingLeft') - px(c, 'paddingRight'),
          };
        });
        const rowLines = [...table.rows].map((r) => r1((rect(r).height - px(r.cells[0], 'paddingTop') - px(r.cells[0], 'paddingBottom') - px(r.cells[0], 'borderBottomWidth')) / px(r.cells[0], 'lineHeight')));
        return {
          columns: table.rows[0].cells.length, textPastTheBox: r1(Math.max(...cells.map((c) => c.right)) - rect(box).right), scrolls: [box.scrollWidth, box.clientWidth, getComputedStyle(box).overflowX],
          width: r1(rect(table).width), rowLines, long: cells.filter((c) => c.long).map((c) => c.text), wrappedShort: cells.filter((c) => !c.long && c.lines > 1).map((c) => c.text),
          twoLines: cells.filter((c) => c.long && c.lineWidths.length === 2).map((c) => c.lineWidths),
          wrapped: cells.filter((c) => c.lines > 1).length, widestCell: r1(Math.max(...cells.map((c) => c.width))),
        };
      });
      return { tables, panel: [panel.scrollWidth, panel.clientWidth], transcript: [talk.scrollWidth, talk.clientWidth], window: [document.documentElement.scrollWidth, innerWidth] };
    })()`);
    const [long, nine, word] = fit.tables;
    const whole = (t) => t.textPastTheBox <= 0.5 && t.scrolls[0] <= t.scrolls[1];
    check(`transcript at ${w}: no cell's text is cut: the table with the long cell wraps it and ends inside the panel, with no sideways scroll, and so does the table with a word longer than a cell may be wide (${CAP} px), which breaks inside its cell`,
      fit.tables.length === 3 && whole(long) && long.wrapped >= 1 && whole(word) && word.wrapped >= 1 && word.widestCell <= CAP + 0.5, { long, word });
    const marked = fit.tables.map((t) => t.long.join(' | '));
    check(`transcript at ${w}: a short cell beside a long one is on one line, a header too: the cells marked long are the sentence with the link, the sentence at the far end of the nine columns and the one long word, and every other cell is on one line`,
      marked.join('; ') === 'see the site plan be; the nightly batch ov; kiosk_receipts_night' && fit.tables.every((t) => !t.wrappedShort.length), { marked, wrappedShort: fit.tables.map((t) => t.wrappedShort) });
    check(`transcript at ${w}: no row of the table of nine columns is higher than ${NINE_LINES} lines: its far sentence wraps, in a cell no narrower than a long cell may be`,
      nine?.columns === 9 && nine.wrapped >= 1 && Math.max(...nine.rowLines) <= NINE_LINES + 0.1, nine);
    const twoLines = fit.tables.flatMap((t) => t.twoLines);
    check(`transcript at ${w}: a long cell that wraps to two lines has no line shorter than a third of the other: no word stands alone on its second line`,
      twoLines.length === 3 && twoLines.every((l) => Math.min(...l) >= Math.max(...l) / 3), twoLines);
    check(`transcript at ${w}: the table of nine columns is wider than the panel, and it scrolls sideways inside its own box`,
      nine?.columns === 9 && nine.scrolls[0] > nine.scrolls[1] && nine.scrolls[2] === 'auto', nine);
    check(`transcript at ${w}: the panel does not scroll sideways, and neither does its transcript or the window`,
      fit.panel[0] <= fit.panel[1] && fit.transcript[0] <= fit.transcript[1] && fit.window[0] <= fit.window[1], { panel: fit.panel, transcript: fit.transcript, window: fit.window });
  }
  await js(`(document.querySelector('#session .sp-scroll')?.scrollTo(0, 0), document.querySelector('#thread .msg .body table').scrollIntoView({ block: 'center' }), true)`);
  await page.shot(`tables-${w}.png`);
}

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=session,thread

import fs from 'node:fs';
import path from 'node:path';
import { noPress, ownSigns, presses, undriven } from '../feedback/table.mjs';
import { assets, check } from '../lib.mjs';
import { at, cut, find, holds, raw, rule, scripts } from './helpers.mjs';
import { handedOut } from './10-only-his-act.mjs';
import { passive } from './20-listeners-and-posts.mjs';
import { declared, goDir } from './25-where-an-act-lands.mjs';
import { writes } from './60-scroll-writers.mjs';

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
  const lib = await import('../lib.mjs');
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

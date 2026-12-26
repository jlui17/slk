import fs from 'node:fs';
import path from 'node:path';
import { assetText, check, here } from '../lib.mjs';
import { at, block, find, fresh, rule, scripts } from './helpers.mjs';
import { ended, pageSrc, refuses } from './10-only-his-act.mjs';
import { goDir, namesPlace, pageCode } from './25-where-an-act-lands.mjs';

// No action on a message goes out naming no message: onAMessage, which
// slk.post refuses with an empty message, is every type whose handler in
// internal/ui (the table in threadpage_actions_fork.go) looks its message
// up, read from the handlers here, so a new one cannot be left out. The
// handlers are read from this checkout's internal/ui, whatever assets
// PAGE_TEST_ASSETS names.
const uiDir = path.resolve(here, '../../internal/ui');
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
const textPosts = [...scripts.keys()].filter((f) => f.endsWith('.js')).flatMap((file) => [...assetText(file).matchAll(/slk\.post\(\{\s*type: ('send'|'reply'|'edit'|o\.type),[\s\S]*?\}(, \{[^}]*\})?\);/g)].map((m) => ({ file, type: m[1], opts: m[2] || '' })));
export const sessionSrc = scripts.get('session.js').join('\n');
check('every send, reply and edit names the field whose text it sends, the Claude Code panel\'s prompt and typed answer name its box, and slk.post asks whether slk changed where that box sends of that field, not of the cursor',
  textPosts.length >= 2 && textPosts.every((p) => /\bfield: area\b/.test(p.opts))
    && /slk\.post\(\{ type, id, [^\n]*\}, \{ on, field: from \}\);/.test(sessionSrc) && /send\('answer-session', [^\n]*, null, null, field\);/.test(sessionSrc) && /send\('send-to-session', [^\n]*, null, field\);/.test(sessionSrc)
    && /^ {4}if \(sendTypes\.has\(action\.type\) && field && retargeted\.has\(field\)\) \{$/m.test(pageSrc) && (pageSrc.match(/retargeted\.has\(/g) || []).length === 1,
  textPosts);
check('slk.post refuses an action on a message that names no message before anything else', /^ {2}post\(action, [^\n]*\n {4}if \(onAMessage\.has\(action\.type\) && !shownMessage\(action\)\) \{\n {6}return Promise\.resolve\(\{ status: 0,/m.test(assetText('page.js')), '');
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

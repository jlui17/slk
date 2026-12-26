import { check } from '../lib.mjs';
import { at, block, inside, rule, scripts } from './helpers.mjs';
import { pageCode } from './25-where-an-act-lands.mjs';

// declaredBy reads the act (its declaration, where it started, the
// field it left), never where the keys ended.
const declFn = block('page.js', /^function declaredBy\(a, place\) \{$/);
rule('declaredBy reads the act, never keyboardAt', !declFn ? ['page.js: no declaredBy'] : scripts.get('page.js').slice(declFn[0], declFn[1] + 1).map((l, i) => [l, i + declFn[0] + 1]).filter(([l]) => /keyboardAt\(/.test(l)).map(([l, n]) => `page.js:${n}: ${l.trim()}`));

const nameFn = block('page.js', /^function nameOfPart\(target, e, focus, focusKey, okTeam = ''\) \{$/);
const boxNowFn = block('page.js', /^function boxNow\(field\) \{$/);
export const calls = at(/(?<![\w.])nameOfPart\(/).filter(([l]) => !l.startsWith('function '));
export const shown = at(/nameRecord\.shown\(/);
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
export const asked = at(/nameRecord\.pairOwner\(/);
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

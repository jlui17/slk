import fs from 'node:fs';
import path from 'node:path';
import { assetText, assets, check, here } from '../lib.mjs';
import { block, code, named, rule, scripts } from './helpers.mjs';
import { guard } from './10-only-his-act.mjs';

// Where each act leaves his keys (design v4, addendum 1, item 1): every
// action slk takes from the page has a declaration in landings, and
// approved.keysIn is written in land only, which reads a declaration and
// never asks keyboardAt where the keys ended.
export const goDir = path.join(assets, '..');
const wire = fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go'))
  .flatMap((f) => [...fs.readFileSync(path.join(goDir, f), 'utf8').matchAll(/^(?:const\s+|\t)Action\w+\s*=\s*"([a-z0-9-]+)"/gm)].map((m) => m[1]));
const landBlock = block('page.js', /^const landings = \{$/);
export const declared = landBlock ? scripts.get('page.js').slice(landBlock[0], landBlock[1] + 1).join('\n') : '';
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
export const pageCode = code(assetText('page.js')).join('\n');
export const tables = new Function(`${guardSrc.match(/^const landings = \{[\s\S]*?^\};$/m)[0]}\n${guardSrc.match(/^const movesSame = [\s\S]*?^const groundMoves = \{[\s\S]*?^\};$/m)[0]}\n${guardSrc.match(/^const slashMoves = .*$/m)[0]}\n${guardSrc.match(/^const threadsViewMoves = .*$/m)[0]}\nreturn { landings, groundMoves, slashMoves, threadsViewMoves };`)();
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
export const namesPlace = namesSrc ? new Function(`${namesSrc[0]}\nreturn namesPlace;`)() : {};
check('every type with a groundMoves row says in namesPlace whether it names its destination (true or false), namesPlace names no other type, and a send and a reply name none',
  Object.keys(tables.groundMoves).every((t) => typeof namesPlace[t] === 'boolean') && Object.keys(namesPlace).every((t) => tables.groundMoves[t]) && namesPlace.send === false && namesPlace.reply === false,
  { missing: Object.keys(tables.groundMoves).filter((t) => typeof namesPlace[t] !== 'boolean'), extra: Object.keys(namesPlace).filter((t) => !tables.groundMoves[t]) });

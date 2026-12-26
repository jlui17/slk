import { check } from '../lib.mjs';
import { block, scripts } from './helpers.mjs';

// Every layer has a noun in layerKinds (page.js), which the page's name
// of a place says: none is named "a layer with no name".
const kindsBlock = block('page.js', /^const layerKinds = \{$/);
export const kinds = new Set(kindsBlock ? [...scripts.get('page.js').slice(kindsBlock[0], kindsBlock[1] + 1).join('\n').matchAll(/(?:'([a-z-]+)'|\b([a-z]+)):\s*'/g)].map((m) => m[1] || m[2]) : []);
const layerNames = [...scripts].flatMap(([f, lines]) => [...lines.join('\n').matchAll(/slk\.layer\(\{\s*name: '([a-z-]+)'/g)].map((m) => [f, m[1]]));
check('every layer has a noun (layerKinds)', layerNames.length >= 15 && layerNames.every(([, n]) => kinds.has(n)), layerNames.filter(([, n]) => !kinds.has(n)));
// Every kind of layer and question there is, as the scripts register
// them.
export const allLayerKinds = [...new Set([...scripts].flatMap(([, lines]) => [...lines.join('\n').matchAll(/slk\.layer\(\{\s*name: '([a-z-]+)'|slk\.ask\.kind\('([a-z-]+)'/g)].map((m) => m[1] || m[2])))];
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

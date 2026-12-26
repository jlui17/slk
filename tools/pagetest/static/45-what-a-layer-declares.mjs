import { assetNames, assetText, check } from '../lib.mjs';
import { at, code, holds, named, rule, scripts } from './helpers.mjs';
import { tables } from './25-where-an-act-lands.mjs';
import { allLayerKinds, kinds } from './35-kinds-of-layer.mjs';

// Every layer draws something (el) or says it draws nothing
// (drawsNothing), never both: page.js placeIn and lib's keepsLayerRule
// pass over a layer with no el only when it says so.
export const layerSpecs = [];
for (const f of assetNames().filter((x) => x.endsWith('.js')).sort()) {
  const text = code(assetText(f)).join('\n');
  for (const m of text.matchAll(/slk\.layer\(\{/g)) {
    let depth = 0;
    let end = m.index + 'slk.layer('.length;
    for (; end < text.length; end++) {
      if ('{(['.includes(text[end])) depth++;
      else if ('})]'.includes(text[end]) && --depth === 0) break;
    }
    const spec = text.slice(m.index, end + 1);
    layerSpecs.push({ at: `${f}:${text.slice(0, m.index).split('\n').length}`, name: spec.match(/name: '([^']+)'/)?.[1] || '(each question)', menu: /\brank: slk\.rank\.menu\b|\.\.\.menuLayer\(/.test(spec), el: /[{,\s]el: /.test(spec), nothing: /\bdrawsNothing: true\b/.test(spec), nullEl: /\bel: \(\) => null\b/.test(spec) });
  }
}
// A layer is named with a string where it registers, its name first:
// the tables above (layerKinds, outsidePress) are held to the
// names read there, and a name put together as the script runs is read
// by none of them (the sidebar's five menus were once `pinned-${name}`:
// no row of outsidePress, so a press outside one closed nothing). The
// questions are the one layer with no name of its own: slk.ask.kind
// names each kind, read above.
const unread = layerSpecs.filter((l) => (l.name === '(each question)' ? !l.at.startsWith('ask.js:') : !allLayerKinds.includes(l.name)));
check('every layer is named with a string where it registers, its name first, so the page\'s tables of layer kinds are held to it (a question is named by slk.ask.kind)',
  layerSpecs.filter((l) => l.name === '(each question)').length === 1 && !unread.length, unread);
// What a script draws over the page, it appends to the body: each such
// element is what a layer draws, so the page's one rule for a press
// outside it holds (outsidePress), or is named here as no layer, with
// why. A new one fails until it is a row: a new menu cannot be left out
// of the rule. Not covered: a popup a script draws inside a column (More
// and the emoji picker are layers; nothing holds the next one to it).
const overPage = {
  'allkeys.js: shade': ['all-keys'], 'forms.js: shade': ['form'], 'forward.js: shade': ['forward', 'forward-ask'], 'header.js: menu.el': ['commands'],
  'jump.js: shade': ['jump'], 'marks.js: shade': ['marks-list'], 'palette.js: shade': ['palette'], 'people.js: shade': ['profile', 'new-message'],
  'pinned.js: el': ['pinned-snooze', 'pinned-row', 'pinned-sessions', 'pinned-groups', 'pinned-group'], 'pinned.js: fieldEl': ['pinned-field'],
  'pinnedtitle.js: box': ['pinned-rename'], 'presence.js: menu': ['presence'], 'session.js: menu': ['session-option'], 'settings.js: shade': ['settings', 'settings-remove'], 'folddialog.js: shade': ['fold-rule'], 'foldall.js: shade': ['fold-all'], 'foldlist.js: pop': ['fold-list'], 'shortcuts.js: shade': ['shortcuts'],
  'viewer.js: view': ['viewer'], 'workspaces.js: menu': ['workspaces'],
  'complete.js: pop': "no layer: a box's completion list is its field's own, open only while the box has the cursor, and closes as the cursor leaves the box or on a press outside it and the box",
  'page.js: toastStack': 'no layer: a toast takes no keys and goes by itself, or by its own close button',
  'dragrows.js: el': 'no layer: a drag\'s drop line and chip show only while the mouse button holds a row, take no press and no key, and go when the drag ends',
  'stream.js: notice': 'no layer: the line that says slk is not answering has no control and goes when slk answers',
};
const drawnOver = [...scripts].filter(([f]) => f.endsWith('.js')).flatMap(([f, lines]) => [...lines.join('\n').matchAll(/document\.body\.(?:append|prepend|appendChild)\(([\w.]+)/g)].map((m) => `${f}: ${m[1]}`));
check('what a script draws over the page (it appends it to the body) is a layer\'s, or is named as no layer with why (overPage)',
  drawnOver.length >= 15 && drawnOver.every((d) => overPage[d]) && Object.keys(overPage).every((d) => drawnOver.includes(d))
  && Object.values(overPage).every((v) => (Array.isArray(v) ? v.every((n) => allLayerKinds.includes(n)) : /^no layer: ./.test(v))),
  { notNamed: drawnOver.filter((d) => !overPage[d]), gone: Object.keys(overPage).filter((d) => !drawnOver.includes(d)), noSuchLayer: Object.entries(overPage).filter(([, v]) => Array.isArray(v) && !v.every((n) => allLayerKinds.includes(n))).map(([d]) => d) });
const drawsNothing = layerSpecs.filter((l) => l.nothing).map((l) => l.name);
check(`every layer has an el or says it draws nothing (drawsNothing), never both and never an el of null (${layerSpecs.length} layers; draws nothing: ${drawsNothing.join(', ') || 'none'})`,
  layerSpecs.length >= 18 && layerSpecs.every((l) => l.el !== l.nothing && !l.nullEl), layerSpecs.filter((l) => l.el === l.nothing || l.nullEl));

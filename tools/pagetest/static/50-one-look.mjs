import fs from 'node:fs';
import path from 'node:path';
import { assetNames, assetText, check, here } from '../lib.mjs';
import { at, rule, scripts } from './helpers.mjs';
import { layerSpecs } from './45-what-a-layer-declares.mjs';

// ---------- a kind of control looks one way ----------
// A menu is one kind of control: a card of rows, the same card and the
// same row whichever script opens it. Its look is written where each
// menu's stylesheet is (three places), so the rule is on what they say:
// controlKinds names what every member declares in the default look
// (the t3 look), and each menu is a member by its layer's name with the
// selectors of its card, its row, the row under the pointer and the row
// the keys are on. A layer of the menus' rank that is no card of rows
// says so (notMenus), so a new menu cannot be left out; a member that
// lacks a declaration, or has one the kind rules out, fails with what to
// write, unless a row of kindsKnown names it with what the reader sees
// and what its fix waits for. A rule for a size of window (@media) is
// not read: it is that size's own.
{
  const controlKinds = {
    menu: {
      card: ['background: var(--float)', 'border: 1px solid var(--line-strong)', 'border-radius: 12px', 'box-shadow: var(--pop-shadow)'],
      row: ['border-radius: 8px', ['min-height: 32px', 'height: 32px'], { not: /^height: (?!32px$)/, says: 'a height other than 32px' }],
      hover: ['background: var(--hover)'],
      at: ['background: var(--sel)'],
    },
  };
  const pinned = { card: '.pn-menu', row: '.pn-menu .pn-ri', hover: '.pn-menu .pn-ri:hover', at: '.pn-menu .at' };
  const menus = {
    more: { card: '#more-menu', row: '.more-row', hover: '.more-row:hover', at: '.more-row.at' },
    commands: { card: '.cmd-menu', row: '.cmd-item', hover: '.cmd-item:hover', at: '.cmd-item.at' },
    workspaces: { card: '.ws-menu', row: '.wsrow', hover: '.wsrow:hover', at: '.wsrow.at' },
    presence: { card: '.me-menu', row: '.me-row', hover: '.me-row:hover', at: '.me-row.at' },
    'pinned-snooze': { ...pinned, row: '.pn-menu .pn-si', hover: '.pn-menu .pn-si:hover' }, 'pinned-row': pinned, 'pinned-sessions': pinned, 'pinned-groups': pinned, 'pinned-group': pinned,
    'session-option': { card: '.sp-menu', row: '.sp-menu .sp-oi', hover: '.sp-menu .sp-oi:hover', at: '.sp-menu .sp-oi.at' },
    'fold-list': { card: '.fl-pop', row: '.fl-row', hover: '.fl-row:hover', at: '.fl-row.at' },
  };
  const notMenus = {
    'command-line': 'a field in the key line; its list is names in a wrap, no rows',
    'list-filter': 'a field over the list',
    'pinned-field': 'a field for a group\'s name or icon',
    'pinned-rename': 'a field on the title it renames',
    react: 'the emoji picker: a grid of emoji under a field',
  };
  const kindsKnown = [];
  // t3 is every rule of the stylesheets that holds in the t3 look alone:
  // [selector, its declarations], a rule inside a [data-look="t3"] block
  // or one whose selector starts with it.
  const t3 = [];
  for (const f of assetNames().filter((x) => x.endsWith('.css')).sort()) {
    const text = assetText(f).replace(/\/\*[\s\S]*?\*\//g, '');
    const open = [];
    let from = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '{') {
        open.push(text.slice(from, i).split(';').pop().trim());
        from = i + 1;
      } else if (text[i] === '}') {
        const sel = open.pop();
        const look = '[data-look="t3"]';
        if ((open.includes(look) || sel.startsWith(`${look} `)) && !open.some((o) => o.startsWith('@media'))) for (const one of sel.split(',')) t3.push([one.trim().replace(`${look} `, ''), text.slice(from, i).split(';').map((d) => d.trim().replace(/\s+/g, ' ')).filter((d) => d && !d.includes('{'))]);
        from = i + 1;
      }
    }
  }
  const lacks = (members, rules) => Object.entries(members).flatMap(([name, m]) => Object.entries(controlKinds.menu).flatMap(([part, needs]) => {
    const says = rules.filter(([sel]) => sel === m[part]).flatMap(([, d]) => d);
    return needs.flatMap((n) => {
      if (n.not) return says.filter((d) => n.not.test(d)).map((d) => `${name}: ${m[part]} has ${n.says} in the t3 look: "${d}" (controlKinds.menu.${part})`);
      return [].concat(n).some((d) => says.includes(d)) ? [] : [`${name}: ${m[part]} lacks "${[].concat(n).join('" or "')}" in the t3 look (controlKinds.menu.${part})`];
    });
  }));
  const rankMenu = layerSpecs.filter((l) => l.menu).map((l) => l.name);
  const found = [...new Set(lacks(menus, t3))];
  rule('every layer of the menus\' rank is a menu of controlKinds (static.mjs) or says why it is no card of rows (notMenus)',
    [...rankMenu.filter((n) => !menus[n] && !notMenus[n]).map((n) => `${n}: in neither`), ...[...Object.keys(menus), ...Object.keys(notMenus)].filter((n) => !rankMenu.includes(n)).map((n) => `${n}: no layer of the menus' rank has this name`)]);
  rule('a menu\'s card, its row, the row under the pointer and the row the keys are on declare what every menu does (controlKinds.menu, static.mjs): write the declaration in the menu\'s stylesheet, in the t3 look',
    [...found.filter((b) => !kindsKnown.some((k) => k.breach === b)), ...kindsKnown.filter((k) => !found.includes(k.breach)).map((k) => `no menu has the known breach "${k.breach}" any more: take its row out of kindsKnown`)]);
  const own = lacks({ x: { card: '.x-menu', row: '.x-row', hover: '.x-row:hover', at: '.x-row.at' } }, [['.x-menu', controlKinds.menu.card.slice(1)], ['.x-row', ['border-radius: 8px', 'height: 32px', 'height: 30px']], ['.x-row:hover', ['background: var(--hover)']], ['.x-row.at', ['background: var(--sel)']]]);
  check(`the menus' rule reads the t3 look's rules (${t3.length}) and fails a card that lacks a declaration and a row with a second height, and nothing else of a menu that has the rest`,
    t3.length >= 1000 && own.length === 2 && /lacks "background: var\(--float\)"/.test(own[0]) && /has a height other than 32px in the t3 look: "height: 30px"/.test(own[1]), own);
}
const libText = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
check('placeIn and lib\'s keepsLayerRule pass over a layer with no el only when it says it draws nothing',
  /^function placeIn\(t\) \{\n {2}if \(!t \|\| t\.drawsNothing\) return null;\n {2}const el = t\.el\(\);\n/m.test(assetText('page.js'))
  && /if \(t\.drawsNothing\) \{[\s\S]*?\n {6}\}\n {6}const el = t\.el\?\.\(\);\n {6}if \(!el\) return open \+ /.test(libText), '');
check('the gate stops a modifier alone before any listener', /^function gate\(e\) \{\n {2}if \(!trusted\(e\)\) return;\n {2}if \(modifierAlone\(e\)\) \{\n {4}e\.stopImmediatePropagation\(\);\n {4}return;\n {2}\}$/m.test(scripts.get('page.js').join('\n')), '');

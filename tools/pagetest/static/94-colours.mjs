import fs from 'node:fs';
import path from 'node:path';
import { redOrGreenIn } from '../color/rule.mjs';
import { assets, check, here } from '../lib.mjs';
import { holds, rule } from './helpers.mjs';
import { goDir } from './25-where-an-act-lands.mjs';
import { shown } from './40-names-he-reads.mjs';

// A colour that carries meaning is blue against yellow or orange, never
// red against green (CLAUDE.md). What carries meaning is a judgement, so
// the rule held here is wider: no file the page loads, and no Go file
// that writes its HTML, holds a red or a green colour (color/rule.mjs has
// the bands, and notState for one that carries no state).
{
  const samples = [
    ['a.css', 'a { color: #e5534b }', 'red'], ['a.css', 'a { color: #2DA44E }', 'green'], ['a.css', 'a { color: #f00 }', 'red'],
    ['a.css', 'a { background: rgba(46, 160, 67, .15) }', 'green'], ['a.css', 'a { color: hsl(0 70% 50%) }', 'red'], ['a.css', 'a { color: hsl(0 70 50) }', 'red'], ['a.css', 'a { color: hsl(120, 60, 40) }', 'green'], ['a.css', 'a { color: hsl(217 91 60) }', ''],
    ['a.css', 'a { color: oklch(62% 0.2 142) }', 'green'], ['a.css', 'a { border: 1px solid crimson }', 'red'],
    ['a.js', "el.style.color = '#3fb950';", 'green'], ['a.go', 'const bad = "#cf222e"', 'red'],
    ['a.css', 'a { color: #93bbf0 }', ''], ['a.css', 'a { color: #eab562 }', ''], ['a.css', 'a { color: #d97b57 }', ''],
    ['a.css', 'a { color: #2f2824 }', ''], ['a.css', '/* never #ff0000 against #00ff00 */', ''], ['a.css', '.red-letter { color: var(--blue) }', ''], ['a.css', 'a:hover .red {', ''],
    ['a.js', "document.querySelector('#add-row'); // #f00", ''], ['a.html', '&#128308;', ''],
  ];
  const wrong = samples.filter(([name, text, want]) => (redOrGreenIn(name, text)[0]?.hue || '') !== want).map(([name, text, want]) => `${name}: ${text}: want ${want || 'neither'}`);
  check('the colour rule knows a red and a green, in each way a colour is written, from the page\'s blue, amber, orange and greys', wrong.length === 0, wrong);
  const hits = [];
  const scan = (p, shown) => redOrGreenIn(path.basename(p), fs.readFileSync(p, 'utf8')).forEach((h) => hits.push(`${shown}:${h.line}: ${h.literal} is ${h.hue}`));
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.(css|js|html|svg)$/.test(f.name)) scan(p, path.relative(assets, p));
    }
  };
  walk(assets);
  const goDir = path.resolve(here, '../../internal/gui');
  for (const f of fs.readdirSync(goDir)) if (f.endsWith('.go') && !f.endsWith('_test.go')) scan(path.join(goDir, f), `internal/gui/${f}`);
  rule('no file of the page holds a red or a green colour: draw what carries meaning in the page\'s blue (--blue) against its amber (--amber), beside a label or a shape; a red or green that carries no meaning gets a row in notState (tools/pagetest/color/rule.mjs)', hits);
}

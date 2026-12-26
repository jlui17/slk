import fs from 'node:fs';
import path from 'node:path';
import { presses } from '../feedback/table.mjs';
import { check, here } from '../lib.mjs';
import { at, isRules, rule } from './helpers.mjs';

// A timed press (lib.mjs: a key or a refusedPress with at) goes out when
// the page's clock is at its moment, so no sleep stands before it: a
// sleep on this side's clock is the race the named time takes away.
{
  const hits = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'lib.mjs' && !isRules(p)) {
        const lines = fs.readFileSync(p, 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l));
        lines.forEach((l, i) => /\b(?:key|refusedPress)\([^\n]*\bat: /.test(l) && /\bsleep\(/.test(lines[i - 1] || '') && hits.push(`${path.relative(here, p)}: ${l.trim()}`));
      }
    }
  };
  walk(here);
  rule('no check sleeps before a timed press (a key or a refusedPress with at): lib.mjs sends it once the page\'s clock is at its moment', hits);
}
// Before a press it judges, lib.mjs brings a page behind another tab to
// the front (b.seen) and waits out the still time on what the press
// lands on (b.untilClickActs): every press b.cdp sends that refusedPress
// did not name waits on both.
{
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  const seen = lib.match(/\n {2}b\.seen = async \(\) => \{\n[\s\S]*?\n {2}\};\n/)?.[0] || '';
  const libHits = [];
  if (!seen) libHits.push('lib.mjs: no b.seen = async () => {…}');
  if (seen && !/=== 'hidden'\) await b\.cdp\('Page\.bringToFront'/.test(seen)) libHits.push('lib.mjs: b.seen no longer brings a hidden page to the front');
  if (!/presses\.named\.set\(why[^\n]*\n\s+return rawCdp\(method, params\);\n\s+\}\n[^\n]*\n\s+await b\.seen\(\);\n\s+const still = await b\.untilClickActs\(\.\.\.points\);\n\s+if \(still\.left\) throw /.test(lib)) libHits.push('lib.mjs: b.cdp sends a press refusedPress did not name without b.seen first, or while the still time on what it lands on is running');
  rule('lib.mjs sends every press it judges to a page in front (b.seen) and after the still time on what it lands on (b.untilClickActs)', libHits);
}

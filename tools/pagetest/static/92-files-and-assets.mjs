import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assetNames, assetText, assets, check, here } from '../lib.mjs';
import { at, code, find, named, rule, scripts } from './helpers.mjs';
import { sessionSrc } from './30-actions-on-a-message.mjs';
import { writes } from './60-scroll-writers.mjs';

// A key that opens one of the session panel's options is no key that
// acts on a thread in the sidebar (slk.pinned.keys: e settles, w
// snoozes): the same letter would do two things a column apart. The
// page's table (session.js, optionKeys) and slk's rows
// (threadpage_sessionoptions_fork.go) hold the same keys.
{
  const pinnedSrc = assetText('look-t3-pinned.js');
  const sidebar = [...(pinnedSrc.match(/\n  keys: \{([\s\S]*?)\n  \},/)?.[1] || '').matchAll(/^\s*(\w+): '([^']+)'/gm)].map((m) => [m[2], m[1]]);
  const sessionSrc = assetText('session.js');
  const panel = [...(sessionSrc.match(/const optionKeys = \{([^}]*)\};/)?.[1] || '').matchAll(/(\w+): '(\w+)'/g)].map((m) => [m[1], m[2]]);
  const goSrc = fs.readFileSync(path.join(here, '..', '..', 'internal', 'ui', 'threadpage_sessionoptions_fork.go'), 'utf8');
  const rows = [...goSrc.matchAll(/\{claudesession\.Option(\w+), "\w+", "(\w*)"\}/g)].filter((m) => m[2]).map((m) => [m[2], m[1].toLowerCase()]);
  const same = JSON.stringify(panel.map((p) => p.join(' ')).sort()) === JSON.stringify(rows.map((p) => p.join(' ')).sort());
  check('the sidebar\'s keys and the session panel\'s option keys are read (9 and at least 3), and slk\'s rows name the keys the page opens them with', sidebar.length === 9 && panel.length >= 3 && same, { sidebar, panel, rows });
  const taken = new Map(sidebar);
  rule('no key that opens a session option\'s menu is a key that acts on a thread in the sidebar (slk.pinned.keys)',
    panel.filter(([k]) => taken.has(k)).map(([k, option]) => `${k} opens the session's ${option} and is the sidebar's ${taken.get(k)}`));
}
// A file a comment names is in the repo: a comment of the page's assets,
// or of a script under tools/, that names a .md file, or a .json file in
// a folder, names one git tracks, by its path from the root or by the
// end of its path. What a comment rests on is where its next reader can
// open it. A name that starts with /, ~ or $ is a file outside the repo
// and is not asked about.
{
  const root = path.resolve(here, '../..');
  const tracked = execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 1 << 27 }).split('\n').filter(Boolean);
  const inRepo = (name) => tracked.some((t) => t === name || t.endsWith(`/${name}`));
  const text = /\.(js|mjs|css|html|sh|py|txt)$/;
  const files = [
    ...fs.readdirSync(assets, { recursive: true }).filter((f) => text.test(f)).map((f) => path.join(assets, f)),
    ...tracked.filter((t) => t.startsWith('tools/') && text.test(t) && !/(^|\/)zz[_-]/.test(t)).map((t) => path.join(root, t)),
  ];
  // comment is the part of a line that is a comment: all of a line that
  // starts with a comment's mark, else what follows one after a space.
  const comment = (l) => (/^\s*(\/\/|#|\*|\/\*|<!--)/.test(l) ? l : /\s(?:\/\/|#)\s(.*)$/.exec(l)?.[1] || '');
  const unknown = [];
  for (const p of files) {
    if (!fs.existsSync(p)) continue; // tracked, and taken out of this tree
    fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => {
      for (const [name] of comment(l).matchAll(/[\w.~$/-]*\w\.(?:md|json)\b/g)) {
        const rel = name.replace(/^(\.\/)+/, '');
        if (/^[/~$]/.test(rel) || (rel.endsWith('.json') && !rel.includes('/')) || inRepo(rel)) continue;
        unknown.push(`${path.relative(root, p)}:${i + 1}: ${rel}`);
      }
    });
  }
  rule('a comment of the page\'s assets or of a script under tools/ names no .md file, and no .json file in a folder, that git does not track: say the fact in the comment, or name the tracked file or the code that says it', unknown);
}
// The page works in a browser with WebAssembly turned off (CLAUDE.md):
// no file under assets names it, a .wasm file, its streaming compile or
// its media type. Formatting is Go's on the server, or plain JavaScript.
// One mark for the part that has the keys (haskeys.js; docs/fork.md,
// "One mark for the part that has the keys"): the classes has-keys and
// keys-target are written in one place, haskeys.js, and haskeys.css is
// the one stylesheet that draws by them, so the mark has one look.
{
  const named = /has-keys|keys-target/;
  const sheets = assetNames().filter((f) => f.endsWith('.css') && f !== 'haskeys.css').sort();
  rule('only haskeys.js writes the classes has-keys and keys-target, in one line, and only haskeys.css draws by them', [
    ...find(named, ['haskeys.js']),
    ...sheets.flatMap((f) => assetText(f).split('\n').flatMap((l, i) => (named.test(l) ? [`${f}:${i + 1}: ${l.trim().slice(0, 120)}`] : []))),
    ...((scripts.get('haskeys.js') || []).filter((l) => /classList\.(add|toggle)\(/.test(l)).length === 1 ? [] : ['haskeys.js: the classes are not written in exactly one line']),
  ]);
}
{
  const wasm = /WebAssembly|\.wasm\b|instantiateStreaming|application\/wasm/i;
  const hits = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.wasm$/i.test(f.name)) hits.push(path.relative(assets, p));
      else fs.readFileSync(p, 'latin1').split('\n').forEach((l, i) => wasm.test(l) && hits.push(`${path.relative(assets, p)}:${i + 1}: ${l.trim().slice(0, 120)}`));
    }
  };
  walk(assets);
  rule('no file the page loads uses WebAssembly: none names WebAssembly, a .wasm file, instantiateStreaming or application/wasm', hits);
}

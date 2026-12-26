import fs from 'node:fs';
import path from 'node:path';
import { check, here } from '../lib.mjs';
import { holds, rule, scripts } from './helpers.mjs';
import { pageSrc } from './10-only-his-act.mjs';
import { goDir } from './25-where-an-act-lands.mjs';

// ---------- a key has one spelling ----------
// A key cap names its key the one way the page does (capSpelling): the
// reply box and an edit said Shift+↵ where the Claude Code panel's box
// said ⇧↵ for the same key. The Mac's command key keeps its sign (⌘+↵),
// as a Mac writes it. Read: every key a script or a Go template
// of the page writes in a key cap (<kbd>…</kbd>, slk.keyCap('…'), a
// hint's keys). capsKnown is a cap that still spells its key another
// way, by its file and the cap, with what its fix waits for; a row no
// cap has fails.
{
  const capSpelling = {
    'Shift+': ['⇧', 'shift+'], 'Ctrl+': ['⌃', 'Control+', 'ctrl+'], 'Alt+': ['⌥', 'Option+', 'Opt+', 'alt+'], '⌘+': ['Cmd+', 'Command+', 'Meta+'],
    '↵': ['Enter', 'Return', '⏎'], Esc: ['Escape', 'ESC'], '⌫': ['Backspace'], Tab: ['⇥'], '↑': ['Up'], '↓': ['Down'], '←': ['Left'], '→': ['Right'],
  };
  const capsKnown = [];
  const capsOf = (text) => [
    ...[...text.matchAll(/<kbd[^>]*>([^<`$%]+)<\/kbd>/g), ...text.matchAll(/\bkeyCap\('((?:[^'\\]|\\.)+)'\)/g)].map((m) => m[1]),
    ...[...text.matchAll(/\bkeys: \[((?:'(?:[^'\\]|\\.)*'|[\s,])*)\]/g)].flatMap((m) => [...m[1].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((k) => k[1])),
  ];
  const other = (cap) => Object.entries(capSpelling).find(([, others]) => others.some((o) => (o.endsWith('+') ? cap.includes(o) : cap.split('+').includes(o) || (o.length === 1 && cap.includes(o)))));
  const breaches = (known, caps) => [
    ...caps.filter((c) => other(c.cap) && !known.some((k) => k.file === c.file && k.cap === c.cap)).map((c) => `${c.file}: the key cap "${c.cap}" spells ${other(c.cap)[0]} another way`),
    ...known.filter((k) => !caps.some((c) => c.file === k.file && c.cap === k.cap)).map((k) => `${k.file}: no key cap "${k.cap}" is left: take its row out of capsKnown`),
  ];
  const goDir = path.resolve(here, '../../internal/gui');
  const caps = [
    ...[...scripts].flatMap(([f, lines]) => capsOf(lines.join('\n')).map((cap) => ({ file: f, cap }))),
    ...fs.readdirSync(goDir).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go')).flatMap((f) => capsOf(fs.readFileSync(path.join(goDir, f), 'utf8')).map((cap) => ({ file: `internal/gui/${f}`, cap }))),
  ];
  rule(`a key cap spells its key the page's one way (capSpelling, static.mjs: ${Object.keys(capSpelling).join(' ')}): write the key that way in the cap`, breaches(capsKnown, caps));
  const own = [{ file: 'box.js', cap: 'Shift+↵' }, { file: 'box.js', cap: '⌥K' }, { file: 'edit.js', cap: 'Enter' }, { file: 'edit.js', cap: 'Center' }];
  check(`the key cap rule reads the page's caps (${caps.length}), fails on a symbol for a modifier and on a key's long name, passes a word that only holds one, and fails on a row no cap has`,
    caps.length >= 150 && breaches([], own).length === 2 && breaches([{ file: 'edit.js', cap: '⇧↵', waits: 'x' }], []).length === 1, { caps: caps.length, own: breaches([], own), stale: breaches([{ file: 'edit.js', cap: '⇧↵', waits: 'x' }], []) });
}
// The types the page never judges lost (page.js, neverNamed) are the ones
// slk names no outcome for: the quiet rows of pageActions.
{
  const lib = await import('../lib.mjs');
  const neverNamed = eval(pageSrc.match(/^const neverNamed = new Set\((\[.*\])\);$/m)?.[1] || '[]');
  check("page.js's list of the types slk names no outcome for (neverNamed) is slk's quiet rows", JSON.stringify([...neverNamed].sort()) === JSON.stringify([...lib.quietTypes].sort()), { page: neverNamed, slk: lib.quietTypes });
}

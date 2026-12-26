// What the rules of this folder share: the page's scripts with their
// comments out, and how a rule looks in them. cut() blanks the one place a
// rule allows for every rule after it, so the files run in name order.
import path from 'node:path';
import { here, assetNames, assetText, check } from '../lib.mjs';

// code is a script with its comments taken out, line for line (a line
// comment, and a block comment's lines), so line numbers stay true.
export function code(text) {
  let inBlock = false;
  return text.split('\n').map((line) => {
    if (inBlock) {
      const end = line.indexOf('*/');
      if (end < 0) return '';
      inBlock = false;
      line = line.slice(end + 2);
    }
    if (/^\s*\/\//.test(line)) return '';
    const start = line.indexOf('/*');
    if (start >= 0 && !line.slice(0, start).includes('`') && !/['"]/.test(line.slice(0, start).replace(/[^'"]/g, '').slice(-1))) {
      const end = line.indexOf('*/', start + 2);
      if (end < 0) {
        inBlock = true;
        return line.slice(0, start);
      }
      return line.slice(0, start) + line.slice(end + 2);
    }
    return line.replace(/\s\/\/\s.*$/, '');
  });
}

// Each script's lines, comments out; and page.js's and select.js's own
// choke points cut out of what is looked at (blank lines in their place).
export const scripts = new Map();
for (const f of assetNames().filter((f) => f.endsWith('.js') || f.endsWith('.html')).sort()) {
  scripts.set(f, code(assetText(f)));
}

// cut blanks the lines of file from the line that starts with from to
// the first line after it that is exactly to, and says whether it found
// them: the one place a rule allows.
export function cut(file, from, to = '};') {
  const lines = scripts.get(file);
  const i = lines?.findIndex((l) => l.startsWith(from));
  if (i === undefined || i < 0) return false;
  const j = lines.findIndex((l, k) => k > i && l === to);
  if (j < 0) return false;
  for (let k = i; k <= j; k++) lines[k] = '';
  return true;
}

// find is every line, in every script but the allowed ones, that matches re.
export function find(re, allowed = []) {
  const out = [];
  for (const [f, lines] of scripts) {
    if (allowed.includes(f)) continue;
    lines.forEach((l, i) => re.test(l) && out.push(`${f}:${i + 1}: ${l.trim()}`));
  }
  return out;
}

export const rule = (name, hits) => check(name, hits.length === 0, hits);

// ---------- R4: typing is never turned into page keys ----------
// block is the lines [i, j] of the block that starts on the first line
// of file matching re, to the line that closes its first brace.
export function block(file, re) {
  const lines = scripts.get(file) || [];
  const i = lines.findIndex((l) => re.test(l));
  if (i < 0) return null;
  let depth = 0;
  for (let j = i; j < lines.length; j++) {
    for (const c of lines[j].replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '')) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
    if (j > i && depth <= 0) return [i, j];
  }
  return null;
}
export const fresh = (f) => code(assetText(f));
export const between = (f, from, to) => {
  const src = fresh(f).join('\n');
  const i = src.indexOf(from);
  const j = i < 0 ? -1 : src.indexOf(to, i);
  return j < 0 ? null : src.slice(i, j);
};
// N5: a part's name reaches his eyes only through nameOfPart, the one
// function that finishes its name line against the record's map (page.js,
// nameRecord): boxNow calls it once, for the place a box sends to, in the
// one sentence the page says with a name in it (the send guard's), and
// the record keys the focus line only together with its part's name line.
export const at = (re) => scripts.get('page.js').map((l, i) => [l.trim(), i + 1]).filter(([l]) => re.test(l));
export const inside = (b, n) => !!b && n - 1 >= b[0] && n - 1 <= b[1];
export const holds = (sel, box) => sel.split(',').some((s) => {
  const last = s.trim().split(/\s*[>+~]\s*|\s+/).at(-1);
  return (last.replace(/::?[\w-]+(\([^)]*\))?/g, '').match(/[.#]?[\w-]+|\[[^\]]*\]/g) || []).includes(box);
});
export const sitesOf = (re) => assetNames().filter((f) => f.endsWith('.js')).sort().flatMap((f) => fresh(f).map((l) => [f, l.trim()]).filter(([, l]) => re.test(l)));
export const named = (sites, list) => ({
  unnamed: sites.filter(([f, l]) => !list.some(([lf, ll]) => lf === f && ll === l)).map(([f, l]) => `${f}: ${l}`),
  stale: list.filter(([lf, ll]) => !sites.some(([f, l]) => f === lf && l === ll)).map(([f, l]) => `${f}: ${l}`),
});
// ---------- The button-down rules: what a press acts on held still ----------
// Read from the scripts as written (the cuts above blank some lines).
export const raw = (f) => code(assetText(f));
export const pageRaw = raw('page.js');
export const selectRaw = raw('select.js');
export const lineOf = (lines, re) => lines.findIndex((l) => re.test(l));

// isRules says whether p is a file of these rules. A rule names what it
// forbids, so a rule that reads every check's text leaves them out.
export const isRules = (p) => p === path.join(here, 'static.mjs') || p.startsWith(path.join(here, 'static') + path.sep);

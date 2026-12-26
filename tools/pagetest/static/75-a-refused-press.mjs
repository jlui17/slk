import path from 'node:path';
import { at, between, lineOf, pageRaw, raw, rule, scripts } from './helpers.mjs';

// One result for a refused press: the words a refusal shows are raised
// in refuse alone, a toast.
{
  const refuseAt = lineOf(pageRaw, /^function refuse\(a\) \{$/);
  const refuseEnd = refuseAt < 0 ? -1 : pageRaw.findIndex((l, i) => i > refuseAt && l === '}');
  const said = [...scripts].flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /The page moved\./.test(l))).filter(([f, i]) => !(f === 'page.js' && i > refuseAt && i < refuseEnd)).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`);
  const body = refuseAt < 0 ? '' : pageRaw.slice(refuseAt, refuseEnd).join('\n');
  rule('a refused press says so in one place, refuse (page.js), and says one thing, the toast', [
    ...said,
    ...(/^  if \(!a\.refused\) slk\.toast\(\(refusalSaid = a\.kind === 'key' \? 'The page moved\. Press again\.' : 'The page moved\. Click again\.'\)\);$/m.test(body) ? [] : ['page.js: refuse does not say the toast once']),
  ]);
  // Whether slk's own change moved his keys is counted in the commit path
  // alone: the place with its letters and the ground after the apply
  // against before it, before any writer takes the commit, so a writer
  // that takes it notes the count with its move in it. mayTake reads
  // the count; an act notes it at its start, and chosen when it is
  // written; nothing else.
  {
    const COUNT = 'if (!samePlace(was, after) || JSON.stringify(groundOf(was)) !== JSON.stringify(groundOf(after))) keysMovedBySlk++;';
    const uses = [...scripts.keys()].map((f) => [f, raw(f)]).flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /\bkeysMovedBySlk\b/.test(l))).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`);
    const allowed = [
      /^let keysMovedBySlk = 0;$/,
      (l) => l === COUNT,
      /^const mayTake = \(place\) => !!chosen && sameCounter\(counter, chosen\.gen\) && chosen\.keysMovedAt === keysMovedBySlk && isApproved\(place\);$/,
      /, keysMovedAt: keysMovedBySlk \};$/,
      /^keysMovedAt: c\.place === chosen\?\.place \? chosen\.keysMovedAt : keysMovedBySlk,$/,
    ];
    const strayUse = uses.filter((u) => !u.startsWith('page.js:') || !allowed.some((re) => (typeof re === 'function' ? re(u.replace(/^[^:]+:\d+: /, '')) : re.test(u.replace(/^[^:]+:\d+: /, '')))));
    const counted = uses.filter((u) => /keysMovedBySlk\+\+/.test(u));
    const countAt = pageRaw.findIndex((l) => l.trim() === COUNT);
    const wt = pageRaw.findIndex((l) => l.startsWith('slk.watchTyping = ('));
    const appliedAt = pageRaw.findIndex((l, i) => i > wt && l.trim() === 'choice.applied(seen);');
    const firstWriter = pageRaw.findIndex((l, i) => i > wt && /choice\.(terminalCommit|stayPut|moverCommit|ownCommit)\(/.test(l));
    const marks = [...scripts.keys()].map((f) => [f, raw(f)]).flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /\.keysMovedAt\s*=(?!=)|keysMovedAt:/.test(l))).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`);
    rule('slk\'s own change moving his keys is counted in one place, the commit path (watchTyping, after the apply and before the writers: the place with its letters and the ground against choice.look\'s before it); mayTake reads the count, and an act notes it at its start and chosen when written, alone (page.js)', [
      ...strayUse,
      ...(counted.length === 1 && wt >= 0 && appliedAt > wt && countAt > appliedAt && countAt < firstWriter ? [] : [`page.js: keysMovedBySlk counted at ${JSON.stringify(counted)}, not between choice.applied and the first writer of watchTyping`]),
      ...(marks.length === 2 && marks.some((m) => /, keysMovedAt: keysMovedBySlk \};$/.test(m)) && marks.some((m) => /keysMovedAt: c\.place === chosen\?\.place/.test(m)) ? [] : marks),
    ]);
  }
  // A double click is two presses: its dblclick starts no act, no script
  // listens for it, and aimed judges nothing at it.
  rule('a dblclick starts no act and raises nothing (page.js, actKinds, aimed; no listener in the page)', [
    ...(/press: \{ starts: \[[^\]]*'dblclick'/.test(pageRaw.join('\n')) ? ['page.js: a dblclick starts a press'] : []),
    ...(lineOf(pageRaw, /^\s+if \(!\['click', 'auxclick', 'contextmenu'\]\.includes\(e\.type\)\) return true;$/) < 0 ? ['page.js: aimed judges a dblclick'] : []),
    ...[...scripts].flatMap(([f, lines]) => lines.map((l, i) => [f, i, l]).filter(([, , l]) => /['"]dblclick['"]|ondblclick/.test(l) && !/^\s+press: \{|^const releaseTypes|^const actKinds/.test(l))).map(([f, i, l]) => `${f}:${i + 1}: ${l.trim()}`),
  ]);
}

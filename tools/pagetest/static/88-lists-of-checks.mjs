import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { areaNames, checkNames, tierOf } from '../../page-test-tiers.mjs';
import { always, realOnly } from '../clock/checks.mjs';
import { check, here } from '../lib.mjs';
import { lineOf, named, raw, rule } from './helpers.mjs';
import { shown } from './40-names-he-reads.mjs';

// A commands menu row whose words name a state (Star or Unstar, Mark or
// Unmark) sends the state those words promised: an open menu is not drawn
// again when slk changes it, so its run takes the entry items() drew it
// from, and star and command read the state from that entry (shown), not
// from slk's entry at the press.
{
  const h = raw('header.js');
  const s = lineOf(h, /^ {2}function items\(col\) \{$/);
  const body = s < 0 ? [] : h.slice(s, h.findIndex((l, i) => i > s && l === '  }') + 1);
  const toggles = body.map((l, i) => [l, s + i + 1]).filter(([l]) => /label: e\.\w+ \?/.test(l));
  rule('a commands menu row whose words name a state sends the state they promised: its run passes the entry the menu was drawn from, and star and command read it (header.js)', [
    ...(toggles.length >= 2 ? [] : [`header.js: ${toggles.length} rows with words that name a state, where star and :agent are 2`]),
    ...toggles.filter(([l]) => !/run: \(\) => \w+\(col, (?:'[\w-]+', )?e\) \}\);$/.test(l.trim())).map(([l, n]) => `header.js:${n}: ${l.trim()}`),
    ...(lineOf(h, /^\s+if \(e\) send\(col, \{ type: 'star', \.\.\.target\(e\), starred: !shown\.starred \}\);$/) >= 0 ? [] : ['header.js: star does not ask for the other state than shown showed']),
    ...(lineOf(h, /name === 'agent' \? \{ marked: !!shown\.agent \}/) >= 0 ? [] : ['header.js: :agent does not send the mark shown showed']),
  ]);
}
// A builder runs the checks of the area he changed (tools/page-test.sh
// --area NAME): every check's own line says one, and what else it
// says is a word the runner knows (tools/page-test-tiers.mjs).
{
  const checks = checkNames();
  rule('every check says its areas in its file ("// page-test: areas=NAME", tools/page-test-tiers.mjs), each one of tools/page-test-areas.txt, in one line, with no word the runner does not know', checks.flatMap((c) => {
    const { areas, wrong } = tierOf(c);
    return [...(areas.length ? [] : [`${c}: no area`]), ...areas.filter((a) => !areaNames().includes(a)).map((a) => `${c}: no area is named ${a}`), ...wrong.map((w) => `${c}: ${w}`)];
  }));
  rule('every check clock/checks.mjs names is a check, and none it keeps on the real clock says it skips', [
    ...[...always, ...realOnly.keys()].filter((n) => !checks.includes(n)).map((n) => `${n}: no such check`),
    ...[...realOnly.keys()].filter((n) => checks.includes(n) && tierOf(n).skips).map((n) => `${n}: says skips`),
  ]);
}
// The lists tool (tools/page-test-lists.mjs --reaches) names the checks
// that reach a file, by each way it follows that a plain import does not
// show: a module loaded by await import, a folder listed with
// fs.readdirSync, a folder placed by hand.
{
  const reaches = (p) => {
    try {
      return execFileSync(process.execPath, [path.join(here, '..', 'page-test-lists.mjs'), '--reaches', p], { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch (e) {
      return `the tool failed: ${String(e.stdout || e.message).trim()}`;
    }
  };
  // The fixture's path is in two strings, so that this file's own text
  // does not name it and reach it that way.
  const asks = [
    ['tools/pagetest/pointer/measures.mjs', 'pointer', 'by await import'],
    ['internal/gui/people.go', 'header', "by lib.mjs's listing of internal/gui"],
    ['tools/pagetest/fixture/workspaces/' + 'before.html', 'static', "by static's walk, placed by hand"],
  ];
  rule('the lists tool names the checks that reach a file through await import, a folder listed and a folder placed by hand (page-test-lists.mjs --reaches)', asks.flatMap(([p, n, how]) => {
    const got = reaches(p);
    return typeof got === 'string' ? [`${p}: ${got}`] : got.includes(n) ? [] : [`${p}: ${n} is not named (${how})`];
  }));
}

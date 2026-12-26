import fs from 'node:fs';
import path from 'node:path';
import { check, here } from '../lib.mjs';
import { at, holds, isRules, raw, rule, scripts } from './helpers.mjs';
import { views } from './10-only-his-act.mjs';
import { shown } from './40-names-he-reads.mjs';
import { keeps } from './60-scroll-writers.mjs';

// A check waits for the still rule only through lib.mjs's untilClickActs,
// which asks slk.clickWaits again after each wait: a press after one
// sleep of its answer can land inside the still time (the sleep's clock
// is not the press's). A check may still read clickWaits to report or
// assert it. Nor does a check wait out the still time with a sleep of its
// own: a sleep whose length names the still time, or one of 380 to 1000
// ms that its line or the line above calls still, or that a press the
// page judges follows within 8 lines (a raw mousePressed or touchStart,
// or a check's own press helper) with no untilClickActs between. A press
// through lib.mjs's click and mouse waits by itself. stillSleeps lists
// the sleeps the rule allows, by file and line, each with its reason; a
// line it lists that the rule does not find fails too.
const stillSleeps = {
  'feedback.mjs:437': 'the double click\'s time (page.js, multiClick), not the still time: the press after it waits out that one itself',
  'still-folds.mjs:73': 'what a shut fold hides has to have lain under the pointer for longer than the still time, and is no control a click acts on meanwhile',
  // Long still on purpose: the cell needs what lies under the pointer to
  // have held still past the still time before slk moves it.
  'still-back-in-view.mjs:82': 'what goes out of view or comes back long still before the next scroll or change, so that only that one is judged',
  'still-bless.mjs:63': 'the twin under the pointer long still before his 1 px move and the script\'s move',
  'still-unseen.mjs:177': 'the mention long still before the picture\'s header moves it',
  'row-actions.mjs:327': 'the sidebar long still, the pointer resting off it, before the hover and the press in the same breath (the cell reads clickWaits)',
  // Owed to the still-time waits commit.
  'choice.mjs:507': 'owed to the still-time waits commit',
  'commit-keeps.mjs:341': 'owed to the still-time waits commit',
  'pointer.mjs:243': 'owed to the still-time waits commit',
  'pointer.mjs:323': 'owed to the still-time waits commit',
  'pointer.mjs:326': 'owed to the still-time waits commit',
  'pointer.mjs:503': 'owed to the still-time waits commit',
  'pointer.mjs:532': 'owed to the still-time waits commit: the still rule under test, to wait on the page\'s clock',
  'pointer.mjs:730': 'owed to the still-time waits commit: the still rule under test, to wait on the page\'s clock',
  'pointer.mjs:779': 'owed to the still-time waits commit',
  'pointer.mjs:794': 'owed to the still-time waits commit',
  'press-commit.mjs:141': 'owed to the still-time waits commit',
  'press-commit.mjs:234': 'owed to the still-time waits commit',
  'press-still.mjs:343': 'owed to the still-time waits commit',
  'press-still.mjs:569': 'owed to the still-time waits commit',
  'press-still.mjs:639': 'owed to the still-time waits commit',
  'press-still.mjs:655': 'owed to the still-time waits commit',
  'press-still.mjs:703': 'owed to the still-time waits commit',
  'press-under-blur.mjs:249': 'owed to the still-time waits commit',
  'still-clock/parts.mjs:212':'the mention long still in the middle of the stream before the cell\'s change moves it',
};
{
  const sleeps = [];
  const margins = [];
  const found = new Set();
  const rawPress = /mousePressed|touchStart|\b(?:press|rightPress|pressAt|abTap|tap)\(/;
  const comment = (l) => /^\s*\/\//.test(l);
  // A sleep that waits for a press: one within 8 lines, no
  // untilClickActs before it.
  const beforePress = (lines, i) => {
    for (const n of lines.slice(i + 1, i + 9)) {
      if (comment(n)) continue;
      if (n.includes('untilClickActs')) return false;
      if (rawPress.test(n)) return true;
    }
    return false;
  };
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'lib.mjs' && !isRules(p)) {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        lines.forEach((l, i) => {
          if (comment(l)) return;
          const s = l.match(/\bsleep\(([^;]*)\)/);
          const ms = s && /^\d+$/.test(s[1].trim()) ? +s[1].trim() : NaN;
          if (s && (/still/i.test(s[1]) || (ms >= 380 && ms <= 1000 && (/still/i.test(l) || /still/i.test(lines[i - 1] || '') || beforePress(lines, i))))) {
            const at = `${path.relative(here, p)}:${i + 1}`;
            found.add(at);
            if (!stillSleeps[at]) margins.push(`${at}: ${l.trim()}`);
          }
          if (!l.includes('clickWaits')) return;
          const name = l.match(/(?:const|let|var)\s+(\w+)\s*=|^\s*(\w+)\s*=[^=]/);
          const v = name && (name[1] || name[2]);
          const slept = /\bsleep\(/.test(l) || (v && lines.slice(i + 1, i + 5).some((n) => new RegExp(`\\bsleep\\(\\(?${v}\\b`).test(n)));
          if (slept) sleeps.push(`${path.relative(here, p)}:${i + 1}: ${l.trim()}`);
        });
      }
    }
  };
  walk(here);
  rule('no check sleeps an answer of slk.clickWaits: it waits with untilClickActs (lib.mjs), which asks again until the page says 0', sleeps);
  rule('no check waits out the still time with a sleep of its own (stillSleeps lists the ones allowed, each with its reason): it waits with untilClickActs', margins);
  rule('every sleep stillSleeps allows is one the rule finds, at its line', Object.keys(stillSleeps).filter((at) => !found.has(at)));
}
// A check loads the page with lib.mjs's open and loads it again with
// reload: both wait until the new page is drawn (b.drawn), however long
// the machine takes. A check that sent Page.navigate itself and slept a
// second read a page slk had not fed yet, on a machine busy with other
// checks. So no check sends Page.navigate or Page.reload, or has the page
// load itself again (location.reload), but in the files rawLoads lists,
// each with how many it sends and why, and none of those is followed by
// a sleep; a file that sends fewer than it lists fails too.
//
// A sleep right after open or reload comes after the first draw, so it
// no longer stands for the page being loaded; it still stands for
// something being ready that the check does not name (the quiet after
// the first paint, a part that draws later). sleepsAfterLoad counts the
// ones each file has, all owed a wait for the thing itself: no file gains
// one, and a file that loses one says so here.
const sleepsAfterLoad = {
  'apps.mjs': 1, 'choice.mjs': 1, 'cmdline.mjs': 1, 'containers.mjs': 2, 'draftpreview.mjs': 1, 'fold.mjs': 1, 'home-lists.mjs': 2, 'inbox.mjs': 1,
  'listfilter.mjs': 1, 'listsort.mjs': 1, 'marks.mjs': 1, 'moves.mjs': 1, 'numbered-lists.mjs': 1, 'people.mjs': 1, 'pins.mjs': 1, 'placement/walk.mjs': 1,
  'presence.mjs': 1, 'searchhere.mjs': 1, 'still-shown.mjs': 1, 'threadkey.mjs': 1, 'toasts.mjs': 1, 'views.mjs': 1, 'zoom.mjs': 1,
};
const rawLoads = {
  'pending-stamp.mjs': [1, 'the cell holds the paint before slk\'s first answer, so it acts before the page is drawn; it waits for the new page\'s script instead'],
  'reach.mjs': [1, 'reads how Chrome answers an address, most of which must not load: there is no page to wait for'],
  'shortaddress.mjs': [1, 'reads Chrome\'s refusal of an address that must not resolve: there is no page to wait for'],
};
{
  const hits = [];
  const raws = {};
  const slept = {};
  const comment = (l) => /^\s*\/\//.test(l);
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && f.name !== 'lib.mjs' && !isRules(p)) {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        const name = path.relative(here, p);
        lines.forEach((l, i) => {
          if (comment(l)) return;
          const raw = /Page\.navigate|Page\.reload|location\.reload\(/.test(l);
          const loads = /\b(?:page|tab|b)\.(?:open\([^)]|reload\(\))/.test(l) && /\);\s*$/.test(l);
          if (!raw && !loads) return;
          const next = lines.slice(i + 1).find((n) => n.trim() && !comment(n)) || '';
          const sleeps = /^\s*await sleep\(/.test(next);
          if (loads && sleeps) slept[name] = (slept[name] || 0) + 1;
          if (!raw) return;
          const at = `${name}:${i + 1}`;
          raws[name] = (raws[name] || 0) + 1;
          if (raws[name] > (rawLoads[name]?.[0] || 0)) hits.push(`${at}: ${l.trim().slice(0, 120)} (open or reload of lib.mjs waits until the page is drawn)`);
          if (sleeps) hits.push(`${at}: a sleep follows the load: ${next.trim().slice(0, 80)}`);
        });
      }
    }
  };
  walk(here);
  rule(`no check gains a sleep right after open or reload: it waits for what the sleep stands for (sleepsAfterLoad counts the ${Object.values(sleepsAfterLoad).reduce((a, b) => a + b, 0)} owed, by file)`, [...new Set([...Object.keys(slept), ...Object.keys(sleepsAfterLoad)])].filter((f) => (slept[f] || 0) !== (sleepsAfterLoad[f] || 0)).map((f) => `${f}: ${slept[f] || 0} found, ${sleepsAfterLoad[f] || 0} listed`));
  rule(`a check loads and reloads the page through lib.mjs's open and reload, which wait until it is drawn, and never with Page.navigate, Page.reload or location.reload and a sleep (rawLoads lists the ${Object.keys(rawLoads).length} files that send one themselves, each with its reason)`, hits);
  rule('every load rawLoads allows is one the rule finds', Object.keys(rawLoads).filter((f) => (raws[f] || 0) !== rawLoads[f][0]).map((f) => `${f}: ${raws[f] || 0} found, ${rawLoads[f][0]} listed`));
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  rule('lib.mjs\'s open and reload end in drawn, which throws what the page still waits for', [
    ...(/b\.open = async \(url\) => \{\n\s+await b\.leaving\(\);\n\s+await b\.cdp\('Page\.navigate', \{ url \}\);\n\s+await b\.drawn\(\);\n\s+\};/.test(lib) ? [] : ['b.open does not end in b.drawn']),
    ...(/b\.reload = async \(\) => \{\n\s+await b\.leaving\(\);\n\s+await b\.cdp\('Page\.reload', \{\}\);\n\s+await b\.drawn\(\);\n\s+\};/.test(lib) ? [] : ['b.reload does not end in b.drawn']),
    ...(/throw new Error\(`the page was not drawn in \$\{DRAWN_IN \/ 1000\} s: \$\{waits\}`\);/.test(lib) ? [] : ['b.drawn does not throw what the page waits for']),
    ...(/^let version = 0;/m.test(scripts.get('page.js').join('\n')) && /^let firstPaintDue = false;/m.test(scripts.get('page.js').join('\n')) ? [] : ['page.js no longer has version and firstPaintDue, which b.drawn reads']),
  ]);
}

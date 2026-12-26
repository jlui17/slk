import fs from 'node:fs';
import path from 'node:path';
import { check, here } from '../lib.mjs';
import { at, isRules, rule } from './helpers.mjs';
import { asked, shown } from './40-names-he-reads.mjs';

// No check changes the page's clock (performance.now, Date, a timer
// function) but on the lines clockChanges lists, by file and line, each
// with its reason; a line it lists that the rule does not find fails too.
// The page compares performance.now() with an event's timeStamp and an
// element timing entry's times (the still rule, a paint's time against an
// input's): a check that skews performance.now moves those by the same
// skew (skewedWith), or a press waits on the wrong time. Frames and timers held,
// and Date stood still, move no time the still rule reads. Frames held
// alone do not hold the paint's stamp (element timing stamps the marker
// without them): a check holds the paint through paint/held.mjs.
const clockChanges = {
  'feedback.mjs:431': 'the page\'s 10 s timers kept for the check to run (the bound on a wait), its other timers run',
  'box-contract.mjs:1561': 'the page\'s frames come 400 ms late while a box\'s draw fails, as on a busy machine, and are given back once the row has waited',
  'paint/held.mjs:24': 'the page\'s paint held: its frames, with the stamp\'s marker hidden, for the checks that send an input before the paint',
  'paint/held.mjs:32': 'the paint given back: its frames run, the marker shown',
  'pointer.mjs:218': 'the held measures freed',
  'pointer.mjs:219': 'the page\'s measures held, its other frames run',
  'pointer.mjs:591':'the key act\'s 100 ms backstop kept until the keyup (holdBackstop), the page\'s other timers run',
  'press-still.mjs:120': 'the backstop\'s timer marked, and run at once by __backstopNow',
  'read.mjs:52': 'the skew, none at the start',
  'read.mjs:54': 'performance.now skewed, so the look\'s heartbeat and its idle minute pass without waiting a minute',
  'read.mjs:61': 'an event\'s timeStamp skewed with it (skewedWith)',
  'read.mjs:62': 'an element timing entry\'s renderTime skewed with it (skewedWith)',
  'read.mjs:63': 'an element timing entry\'s presentationTime skewed with it (skewedWith), and absent while __noPresentation is set',
  'read.mjs:140': 'the skew: the heartbeat\'s 15 seconds',
  'read.mjs:144': 'the skew: a minute with no input',
  'read.mjs:148': 'the skew: a minute more',
  'read.mjs:178': 'the skew: a minute with no input, in each box',
  'session-sent.mjs:297': 'the page\'s 30 s wait for slk\'s word on a sent message made 700 ms; its other timers run as asked',
  'session-stream.mjs:1204': 'Date set to the second slk drew the frame at, so the page\'s clock agrees with slk\'s and the turn\'s line counts on',
  'session-stream.mjs:1207': 'Date three seconds on',
  'session-stream.mjs:1209': 'Date a minute on',
  'session-stream.mjs:1211': 'Date given back',
  'session-stream.mjs:1217': 'Date set to a second of the turn, then to the next, whose tick the row presses after',
  'session-stream.mjs:1232': 'Date given back',
};
const skewedWith = ['timeStamp', 'renderTime', 'presentationTime'];
{
  const changes = /['"](?:timeStamp|renderTime|presentationTime)['"]|\bperformance\.now\s*=[^=]|\bDate\.now\s*=[^=]|\b(?:window|globalThis|self)\.Date\s*=[^=]|\b(?:setTimeout|setInterval|requestAnimationFrame|clearTimeout|clearInterval|cancelAnimationFrame)\s*=[^=>]|defineProperty\(\s*(?:performance|Date|window|globalThis|self)\s*,\s*['"](?:now|Date|setTimeout|setInterval|requestAnimationFrame)['"]|__skew\s*[-+]?=[^=]/;
  const unlisted = [];
  const found = new Set();
  const alone = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      // clock/ is the checks' clock itself: it moves all of them together.
      if (f.isDirectory()) f.name !== 'clock' && walk(p);
      else if (f.name.endsWith('.mjs') && !/^zz[_-]/.test(f.name) && !isRules(p)) {
        const lines = fs.readFileSync(p, 'utf8').split('\n');
        let skews = false;
        const moves = new Set();
        lines.forEach((l, i) => {
          if (/^\s*\/\//.test(l) || !changes.test(l)) return;
          const at = `${path.relative(here, p)}:${i + 1}`;
          found.add(at);
          if (!clockChanges[at]) unlisted.push(`${at}: ${l.trim()}`);
          if (/\bperformance\.now\s*=[^=]|defineProperty\(\s*performance\b/.test(l)) skews = true;
          for (const t of skewedWith) if (l.includes(`'${t}'`) || l.includes(`"${t}"`)) moves.add(t);
        });
        if (skews && skewedWith.some((t) => !moves.has(t))) alone.push(`${path.relative(here, p)}: does not move ${skewedWith.filter((t) => !moves.has(t)).join(', ')}`);
      }
    }
  };
  walk(here);
  rule('no check changes the page\'s clock (performance.now, Date, a timer function, an event\'s or a paint\'s time) but on a line clockChanges lists with its reason', unlisted);
  rule('every clock change clockChanges lists is one the rule finds, at its line', Object.keys(clockChanges).filter((at) => !found.has(at)));
  rule('a check that skews performance.now moves an event\'s timeStamp and an element timing entry\'s times with it (skewedWith)', alone);
}

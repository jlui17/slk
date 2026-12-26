import path from 'node:path';
import { always } from '../clock/checks.mjs';
import { assetNames, assetText, done } from '../lib.mjs';
import { at, block, cut, find, holds, inside, lineOf, named, pageRaw, raw, rule, selectRaw } from './helpers.mjs';
import { ended, endedLines, guard, judge, selects, watch } from './10-only-his-act.mjs';
import { asked, calls } from './40-names-he-reads.mjs';
import { keeps, writes } from './60-scroll-writers.mjs';

// S1: one judge for every press. pressOn is the control under the press,
// else the stream message it lies in; the pointerdown judges that against
// the still time, and clickWaits (what the checks wait on) asks the same.
const pressOnAt = lineOf(pageRaw, /^const pressOn = \(target\) => slk\.acting\(target\) \|\| target\?\.closest\?\.\('\.stream-in article\.msg'\) \|\| null;$/);
const judgeAt = lineOf(pageRaw, /^\s+const on = pressOn\(e\.target\);$/);
rule('a press is judged against the still time on what it acts on: the control under it, else the stream message it lies in (page.js, pressOn), at the pointerdown, and clickWaits asks the same', [
  ...(pressOnAt < 0 ? ['page.js: no pressOn = slk.acting(target) || the stream message'] : []),
  ...(judgeAt < 0 || !/^\s+if \(on && !stillUnder\(e, on\)\) return refuse\(a\);$/.test(pageRaw[judgeAt + 1]) ? ['page.js: the pointerdown does not judge pressOn(e.target) with stillUnder'] : []),
  ...(lineOf(pageRaw, /^\s+const c = pressOn\(document\.elementFromPoint\(x, y\)\);$/) < 0 || lineOf(pageRaw, /^\s+return c \? stillLeft\(c, performance\.now\(\), x, y\) : 0;$/) < 0 || lineOf(pageRaw, /^\s+return stillLeft\(c, e\.timeStamp, e\.clientX, e\.clientY\) === 0;$/) < 0 ? ['page.js: clickWaits does not ask what stillUnder asks (pressOn, stillLeft)'] : []),
  // Both take in first the scrolls whose events have not come (scrollsSeen):
  // the gate at every pointerdown, before the press changes the act.
  ...(!/^function gate\(e\) \{\n {2}if \(!trusted\(e\)\) return;\n {2}if \(modifierAlone\(e\)\) \{\n {4}e\.stopImmediatePropagation\(\);\n {4}return;\n {2}\}\n(?:\s*\/\/.*\n|\s*\n)*\s+if \(e\.type === 'pointerdown'\) scrollsSeen\(e\.timeStamp\);$/m.test(pageRaw.join('\n')) || !/^slk\.clickWaits = \(x, y\) => \{\n\s+scrollsSeen\(performance\.now\(\)\);$/m.test(pageRaw.join('\n')) ? ['page.js: the gate (at a pointerdown, first) or clickWaits does not take in the scrolls still to come (scrollsSeen)'] : []),
  ...(lineOf(pageRaw, /^const blockSel = 'article\.msg, \.sp-scroll > :not\(\.sp-turnfold\[open\]\), \.sp-turnfold\[open\] > \.sp-turnwork > \*, #hints';$/) < 0 || !/\n {4}const blocks = document\.querySelectorAll\(blockSel\);\n {4}const outside = controlsOutside\(blocks\);\n {4}found = \{ blocks: new Set\(blocks\), outside, all: new Set\(\[\.\.\.blocks, \.\.\.outside\]\) \};\n/.test(pageRaw.join('\n')) || !/\n {2}const \{ blocks, outside \} = foundNow\(\);\n {2}const els = \[\.\.\.outside\];\n {2}for \(const b of blocks\) \{\n {4}if \(!inView\(boxOf\(b\)\)\) continue;\n {4}if \(isMsg\(b\) \|\| b\.matches\(controlSel\)\) els\.push\(b\);\n {4}els\.push\(\.\.\.b\.querySelectorAll\(controlSel\)\);\n {2}\}\n/.test(pageRaw.join('\n')) ? ['page.js: measure does not take in each message in view'] : []),
  ...find(/stillUnder\(/, []).filter((l) => !/^page\.js:\d+: (function stillUnder\(e, c\) \{|if \(on && !stillUnder\(e, on\)\) return refuse\(a\);|if \(u\) pressAim\.underStill = stillUnder\(e, u\);)$/.test(l)),
]);
// S1f: the lists measure goes by (page.js, found) are dropped by foundLost,
// which also puts a whole block that came in them and takes one that went
// out, and made by foundNow, and by nothing else: the page's watcher tells
// foundLost of every change a selector can see, and foundNow asks it for
// those the watcher has not told of yet.
{
  const text = pageRaw.join('\n');
  const writes = [...text.matchAll(/(?<![\w.$-])found = .*$/gm)].map((m) => m[0]);
  rule('the controls and blocks the click guard keeps (page.js, found) are dropped by foundLost alone, on what its watcher hears and foundNow asks for first, made anew by foundNow alone, and written into by nothing but the two lines of foundLost that put in a whole block that came and take out one that went', [
    ...(!/\n {2}if \(list\.some\(\(m\) => \[\.\.\.m\.removedNodes\]\.some\(\(n\) => !wentWhole\(n\) && wasFound\(n\)\) \|\| \(!inBlock\(m\) && changes\(m\)\)\)\) found = null;\n\};\nconst foundWatch = new MutationObserver\(foundLost\);\n/.test(text) ? ['page.js: foundLost does not drop the lists, or the watcher does not tell it'] : []),
    ...(!text.includes("\nfoundWatch.observe(document.documentElement, { subtree: true, childList: true, attributeFilter: foundAttrs, attributeOldValue: true });\nfunction foundNow() {\n  foundLost(foundWatch.takeRecords());\n  if (!found) {\n") ? ['page.js: the watcher does not hear the whole page, or foundNow does not ask it first'] : []),
    ...(writes.length !== 3 || writes[0] !== 'found = null;' || writes[1] !== 'found = null;' || !writes[2].startsWith('found = { blocks: ') ? [`page.js: found is written elsewhere: ${writes.join(' | ')}`] : []),
    // Whoever is given the lists reads them, and never writes into them
    // (another script's found is its own).
    ...find(/(?<![\w.$-])found\.|\bfoundNow\(/).filter((l) => /^page\.js|foundNow/.test(l) && !/^page\.js:\d+: (const wasFound = \(n\) => n instanceof Element && \(found\.all\.has\(n\) \|\| \[\.\.\.n\.querySelectorAll\('\*'\)\]\.some\(\(x\) => found\.all\.has\(x\)\)\);|const cameWhole = \(n\) => n instanceof Element && n\.isConnected && n\.matches\(blockSel\) && found\.blocks\.add\(n\) && found\.all\.add\(n\);|const wentWhole = \(n\) => found\.blocks\.delete\(n\) && found\.all\.delete\(n\);|const inBlock = \(m\) => found\.blocks\.has\(m\.target\.closest\(blockSel\)\);|function foundNow\(\) \{|const \{ blocks, outside \} = foundNow\(\);)$/.test(l)),
    ...find(/\bfoundWatch\b/).filter((l) => !/^page\.js:\d+: (const foundWatch = |foundWatch\.observe\(|foundLost\(foundWatch\.takeRecords)/.test(l)),
  ]);
}
// S1s: a scroller is taken in (scrollers, then scrolledTo at the
// measure's end) the first time a measure draws a control it holds
// (scrollersHeld), not first at its own first scroll event: his first
// scroll of it then moves the boxes by its delta.
const heldAt = block('page.js', /^function scrollersHeld\(els\) \{$/);
const measureFn = block('page.js', /^function measure\(t\) \{$/);
const measureBody = measureFn ? pageRaw.slice(measureFn[0] + 1, measureFn[1]) : [];
rule('a scroller is taken in the first time a measure draws a control it holds (scrollersHeld, called in measure before it sets where each scroller stands), so his first scroll of it counts from there', [
  ...(!heldAt ? ['page.js: no function scrollersHeld(els)'] : []),
  ...(heldAt && (measureBody.indexOf('  scrollersHeld(now);') < 0 || measureBody.indexOf('  scrollersHeld(now);') > measureBody.indexOf('  for (const s of scrollers) {')) ? ['page.js: measure does not call scrollersHeld(now) before it sets where each scroller stands'] : []),
  ...find(/\bscrollersHeld\(/).filter((l) => !/^page\.js:\d+: (function scrollersHeld\(els\) \{|scrollersHeld\(now\);)$/.test(l)),
]);
// S1k: whether his key scrolls a pane (and so makes that scroll his) is
// decided in one function, scrollKeyScrolls, asked once, when the key's
// event is done (actEnded's first line): nothing else tests a key against
// the scroll keys. A second listener that called willScroll itself would
// make his what no key or wheel of his scrolled, so its callers are held.
const skAt = block('page.js', /^function scrollKeyScrolls\(e\) \{$/);
rule('whether his key scrolls a pane is decided in scrollKeyScrolls alone (page.js), asked at the top of actEnded, when the key\'s event is done; nothing else tests a key against the scroll keys. What scrolls are his by a wheel or a key is written in willScroll alone, which the page\'s one wheel listener and that place call', [
  ...(!skAt ? ['page.js: no function scrollKeyScrolls(e)'] : []),
  ...find(/\bscrollKeys\b/).filter((l) => { const [f, n] = l.split(':'); return !(f === 'page.js' && (/^page\.js:\d+: const scrollKeys = new Set\(/.test(l) || (skAt && Number(n) - 1 > skAt[0] && Number(n) - 1 < skAt[1]))); }),
  ...find(/\bscrollKeyScrolls\(/).filter((l) => !/^page\.js:\d+: (function scrollKeyScrolls\(e\) \{|if \(scrollKeyScrolls\(e\)\) keyHeard\(e\);)$/.test(l)),
  ...find(/\bhisWays\.set\(/).filter((l) => !/^page\.js:\d+: if \(room\) hisWays\.set\(n, /.test(l)),
  ...find(/\b(willScroll|keyHeard|wheelHeard)\(/).filter((l) => !/^page\.js:\d+: (function (willScroll\(el, i, d\)|keyHeard\(e\)|wheelHeard\(e\)) \{|if \(e\.deltaX\) willScroll\(e\.target, 0, e\.deltaX\);|if \(e\.deltaY\) willScroll\(e\.target, 1, e\.deltaY\);|willScroll\(from, 1, .*|if \(trusted\(e\)\) wheelHeard\(e\);|if \(scrollKeyScrolls\(e\)\) keyHeard\(e\);)$/.test(l)),
  ...(!/^function actEnded\(e\) \{\n {2}if \(scrollKeyScrolls\(e\)\) keyHeard\(e\);$/m.test(pageRaw.join('\n')) ? ['page.js: actEnded does not ask scrollKeyScrolls first'] : []),
]);
// Space on a control the browser clicks at the keyup is one act that ends
// at that click, whatever event comes between: actEnded marks the act
// (endsAtClick) at its keydown, on one line, by spaceClicks, the page's
// one list of what Space clicks, and returns before endLater for every
// other event of it. Nothing else marks it.
{
  const at = (re) => endedLines.findIndex((l) => re.test(l));
  const mark = at(/^ {2}if \(a\.kind === 'key' && e\.type === 'keydown' && e\.key === ' ' && !e\.defaultPrevented && spaceClicks\(a\.cursorFrom\)\) a\.endsAtClick = true;$/);
  const stop = at(/^ {2}if \(a\.endsAtClick && e\.type !== 'click'\) return;$/);
  const later = at(/^ {2}endLater\(a\);$/);
  rule('a Space on a control the browser clicks at the keyup ends at that click alone: actEnded marks its act by spaceClicks on one line, then returns before endLater for every other event of it; nothing else marks it', [
    ...(mark < 0 ? ['page.js: actEnded marks no Space act by spaceClicks'] : []),
    ...(stop !== mark + 1 ? ['page.js: actEnded does not return for the marked act\'s other events right after marking it'] : []),
    ...(later < stop ? ['page.js: endLater comes before that return in actEnded'] : []),
    ...find(/\bendsAtClick\b/).filter((l) => !/^page\.js:\d+: (if \(a\.kind === 'key' && e\.type === 'keydown' && e\.key === ' ' && !e\.defaultPrevented && spaceClicks\(a\.cursorFrom\)\) a\.endsAtClick = true;|if \(a\.endsAtClick && e\.type !== 'click'\) return;)$/.test(l)),
    ...find(/button, summary, input:is\(/).filter((l) => !/^page\.js:\d+: const spaceClicks = /.test(l)),
  ]);
}
// A held key is one key: aimed takes a key's aim (keyAim) and a Space's
// click due at its keyup (spaceDue) at its first keydown alone, and a
// repeat keeps the aim that keydown took. keyDown, the keydown a repeat
// is held from, is set in one place: where the gate clears spaceDue for
// a keydown that is no repeat.
{
  const aimedAt = lineOf(pageRaw, /^function aimed\(e, a\) \{$/);
  const body = aimedAt < 0 ? [] : pageRaw.slice(aimedAt + 1).filter((l) => l.trim()).slice(0, 6);
  rule("a held key keeps its first keydown's aim: aimed's keydown branch returns for a repeat with keyAim, before it takes an aim or spaceDue; keyDown is set where the gate clears spaceDue alone", [
    ...(body.join('\n') !== ["  if (e.type === 'keydown') {", '    if (e.repeat) {', '      if (keyAim?.down === keyDown) a.aim = keyAim;', '      return true;', '    }', '    const el = slk.acting(document.activeElement);'].join('\n') ? ['page.js: aimed does not return for a repeat first in its keydown branch'] : []),
    ...find(/\bkeyAim = /).filter((l) => !/^page\.js:\d+: (let keyAim = null;|a\.aim = keyAim = \{ el, id: slk\.identity\(el\), msg: messageOf\(document\.activeElement\), at: e\.timeStamp, down: e \};)$/.test(l)),
    ...find(/\bspaceDue = a\b/).filter((l) => !/^page\.js:\d+: if \(e\.code === 'Space' && el && \(!inField\(el\) \|\| spaceClicks\(el\)\)\) spaceDue = a;$/.test(l)),
    ...find(/\bkeyDown = /).filter((l) => !/^page\.js:\d+: (let keyDown = null;|keyDown = e;)$/.test(l)),
    ...(!/\n {2}if \(e\.type === 'keydown' && !e\.repeat\) \{\n {4}spaceDue = null;\n {4}keyDown = e;\n {2}\}\n/.test(pageRaw.join('\n')) ? ['page.js: the gate does not set keyDown where it clears spaceDue for a keydown that is no repeat'] : []),
  ]);
}
// S1a: after his scroll, a control new in view is still (his) only when
// his scroll is all the page knows of since the last measure (hisAlone).
// Every change the page hears of asks for a measure through measureSoon,
// and measureSoon marks it (changedSince) before it can return, whatever
// the cause but those hisOwn names: his own input that lays nothing out
// anew, each given by the one function that makes it, at the sites named.
const hisOwn = {
  'his-hover': {
    maker: 'slk.hisHover = (change) => {',
    sites: ['select.js: slk.hisHover(redrawSelection);', 'select.js: slk.hisHover(redrawSelection);', 'session.js: if (inScroll) slk.hisHover(() => anchoring(atEnd));'],
    why: 'the action bar follows his pointer onto the message under it (and goes when the pointer leaves the column); the bar is absolute over the message (page.css .acts), so nothing moves. And the Claude Code panel turns the browser\'s scroll anchoring of its transcript on as his scroll leaves the end and off as it comes back: a property that moves nothing when it is set. Its one caller is the transcript\'s scroll listener (seeEnd(true)); seeEnd called from a draw of slk\'s sets the property plainly, since slk.hisHover hands every waiting change to the guard as the page\'s own (session-glide.mjs holds it)',
  },
  'his-scroll': {
    maker: 'function scrolledBy(el, t) {',
    sites: ['page.js: scrolledBy(e.target === document ? document.scrollingElement : e.target, e.timeStamp);', 'page.js: if (s.isConnected && (s.scrollLeft !== was[0] || s.scrollTop !== was[1])) scrolledBy(s, t);'],
    why: 'his scroll, measured at the next frame once drawn, so what it brought into view is his there and his scroll\'s mark (hisScroll) ends: it lasts one frame, not until whatever change comes next',
  },
};
// A glide's steps ask the guard for no measure and its end asks for the
// one (slk.ownGlide, slk.ownGlideEnd). The guard's rules were read
// against the one glide there is: the Claude Code panel's transcript
// following a new line (session.js). Another caller is another glide to
// read them against, so the callers are named. And one measure a glide
// is sound only while a glide is shorter than the still time: a measure
// in the middle of a longer one (a press asks for one) is 400 ms old at
// its end, and the end's measure then takes the place the control had in
// the middle as one it stood still at, where a press acts. The glide's
// time is --reveal (motion.css).
{
  const sites = (name) => find(new RegExp(`slk\\.${name}\\(`)).map((l) => l.replace(/:\d+:/, ':'));
  const want = { ownGlide: ['session.js: slk.ownGlide(talk, () => {', 'session.js: slk.ownGlide(talk, () => {'], ownGlideEnd: ['session.js: slk.ownGlideEnd(talk);', 'session.js: slk.ownGlideEnd(talk);', 'session.js: slk.ownGlideEnd(talk);'] };
  rule("a glide the guard measures once for is the Claude Code panel's transcript's alone: slk.ownGlide is called in glideStep and in strideStep (a step of his k or j), slk.ownGlideEnd where such a glide ends (toEnd, the frame a scroll of his ends a line's glide, and the end of a step of his), and nowhere else", Object.entries(want).flatMap(([name, at]) => (JSON.stringify(sites(name)) === JSON.stringify(at) ? [] : [`slk.${name} is called at ${JSON.stringify(sites(name))}, not at ${JSON.stringify(at)}`])));
  // Where a glide's hold has a line stand is written on the line
  // (session.js, stand): a custom property that inherits restyles every
  // element below the one it is written on when its value changes, and
  // on the transcript that was all of a long session's, at the first
  // line of a reply (gesture-restyle.mjs counts them).
  rule("no script writes a custom property on the Claude Code panel's transcript (talk.style.setProperty): a glide's hold writes on the lines it holds", find(/\btalk\.style\.setProperty\(/));
  // The transcript always has a clip (session.css keeps one that takes
  // nothing off), and the cut at its top edge is a new value of it: a
  // clip that comes to the transcript, or goes from it, has Chrome go
  // through every element under it before the next frame
  // (gesture-restyle.mjs counts them).
  {
    const sheet = assetText('session.css').replace(/\/\*[\s\S]*?\*\//g, '');
    const own = [...sheet.matchAll(/^\[data-look="t3"\] #session \.sp-scroll \{([^}]*)\}/gm)].map((m) => m[1]);
    const writes = find(/\btalk\.style\.clipPath\s*=(?!=)/).map((l) => l.replace(/:\d+:/, ':'));
    const want = ["session.js: talk.style.clipPath = cut ? `inset(${cut}px 0 0 0)` : '';"];
    rule("the Claude Code panel's transcript always has a clip: its rule in session.css has one that takes nothing off (clip-path: inset(-100vmax)), and the one line of a script that writes its clip (trimTop) sets an inset or gives the clip back to that rule",
      [...(own.length === 1 && /(^|;)\s*clip-path:\s*inset\(-100vmax\)\s*(;|$)/.test(own[0]) ? [] : [`session.css: the rule of [data-look="t3"] #session .sp-scroll has no clip-path: inset(-100vmax) (${own.length} such rules)`]),
        ...(JSON.stringify(writes) === JSON.stringify(want) ? [] : [`the transcript's clip is written at ${JSON.stringify(writes)}, not at ${JSON.stringify(want)}`])]);
  }
  const reveal = /--reveal:\s*([\d.]+)(ms|s)\b/.exec(assetText('motion.css').replace(/\/\*[\s\S]*?\*\//g, ''));
  const still = /^const clickStill = (\d+);/m.exec(pageRaw.join('\n'));
  const ms = reveal ? Number(reveal[1]) * (reveal[2] === 's' ? 1000 : 1) : NaN;
  rule('a glide is shorter than the still time: --reveal (motion.css), the time a glide takes, is under clickStill (page.js), so no measure in the middle of a glide is that old at its end', ms > 0 && ms < Number(still?.[1]) ? [] : [`--reveal is ${reveal ? reveal[0] : 'not found'}, clickStill ${still ? still[1] : 'not found'}`]);
}
const soon = block('page.js', /^function measureSoon\(cause\) \{$/);
const soonLines = soon ? pageRaw.slice(soon[0] + 1, soon[1]) : [];
const markLine = `  if (${Object.keys(hisOwn).map((c) => `cause !== '${c}'`).join(' && ')}) changedSince = true;`;
const markAt = soonLines.findIndex((l) => l === markLine);
const sinceWrites = pageRaw.map((l, k) => [k, l.trim()]).filter(([, l]) => /\bchangedSince\s*=(?!=)/.test(l));
// paneSizesSeen marks too, at measure's start: a stream whose box or
// content changed size since the last measure, heard of or not.
const sizes = block('page.js', /^function paneSizesSeen\(\) \{$/);
const measureAt = block('page.js', /^function measure\(t\) \{$/);
const sizesCalls = find(/\bpaneSizesSeen\(\)/).filter((l) => !/function paneSizesSeen\(\)/.test(l));
const sizesAt = measureAt ? pageRaw.slice(measureAt[0] + 1, measureAt[1]).findIndex((l) => l === '  paneSizesSeen();') : -1;
const aloneAt = measureAt ? pageRaw.slice(measureAt[0] + 1, measureAt[1]).findIndex((l) => l === '  const hisAlone = hisScroll && !changedSince;') : -1;
const causeSites = find(/\b(changed|measureSoon)\(.*'[a-z-]+'\)/).map((l) => [l, /'([a-z-]+)'\)/.exec(l)[1]]);
const makerOf = (m) => block('page.js', new RegExp(`^${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
rule(`after his scroll a control new in view is his only when nothing asked for a measure since the last: measureSoon marks every caller at once (changedSince), measure marks a stream whose box or content changed size since the last first (paneSizesSeen), reads the mark into hisAlone and clears it, and the new-in-view branch asks hisAlone; the causes that do not mark, his own input that lays nothing out anew, are named (${Object.keys(hisOwn).length}: ${Object.entries(hisOwn).map(([c, o]) => `${c}, ${o.why}`).join('; ')})`, [
  ...(!soon ? ['page.js: no function measureSoon(cause)'] : []),
  ...(soon && markAt < 0 ? [`page.js: measureSoon does not mark changedSince at its top level for every cause but the named ones (${markLine.trim()})`] : []),
  ...(markAt >= 0 && soonLines.slice(0, markAt).some((l) => /\breturn\b/.test(l)) ? ['page.js: measureSoon can return before it marks changedSince'] : []),
  ...sinceWrites.filter(([k, l]) => !(l === markLine.trim() && soon && k === soon[0] + 1 + markAt) && !(l === 'changedSince = false;' && /^ {2}const hisAlone = hisScroll && !changedSince;$/.test(pageRaw[k - 1])) && !/^let changedSince = false;/.test(l) && !(l === 'changedSince = true;' && sizes && k > sizes[0] && k < sizes[1])).map(([k, l]) => `page.js:${k + 1}: ${l}`),
  ...(!sizes ? ['page.js: no function paneSizesSeen()'] : []),
  ...(sizes && !pageRaw.slice(sizes[0] + 1, sizes[1]).some((l) => l === "  for (const s of document.querySelectorAll('.stream')) {") ? ['page.js: paneSizesSeen does not look at every stream'] : []),
  ...(sizesAt < 0 || aloneAt < 0 || sizesAt > aloneAt ? ['page.js: measure does not call paneSizesSeen() at its top level before it takes hisAlone'] : []),
  ...(sizes && sizesCalls.length !== 1 ? [`page.js: paneSizesSeen() is called at ${JSON.stringify(sizesCalls)}, not once, in measure`] : []),
  // A cause is given only inside its maker, and the maker is called only
  // at its named sites.
  ...causeSites.filter(([l, c]) => { const [f, n] = l.split(':'); const b = hisOwn[c] && makerOf(hisOwn[c].maker); return !(f === 'page.js' && b && Number(n) - 1 > b[0] && Number(n) - 1 < b[1]); }).map(([l]) => l),
  ...Object.entries(hisOwn).flatMap(([c, o]) => {
    const name = /^(slk\.\w+|function \w+)/.exec(o.maker)[1].replace('function ', '');
    const calls = find(new RegExp(`${name.replace('.', '\\.')}\\(`)).filter((l) => !l.includes(o.maker)).map((l) => l.replace(/:\d+:/, ':'));
    const want = [...o.sites].sort();
    return [...(makerOf(o.maker) ? [] : [`page.js: no ${o.maker}`]), ...(causeSites.some(([, x]) => x === c) ? [] : [`${c}: no measure asked with it`]), ...(JSON.stringify(calls.sort()) === JSON.stringify(want) ? [] : [`${c}: ${name} is called at ${JSON.stringify(calls)}, not at the named sites ${JSON.stringify(want)}`])];
  }),
  ...(lineOf(pageRaw, /^ {2}const hisAlone = hisScroll && !changedSince;$/) < 0 ? ['page.js: measure does not take hisAlone from the mark (hisScroll && !changedSince)'] : []),
  ...(lineOf(pageRaw, /^ {6}r = hisAlone && !scrolledByScript\(el, t\) && !inView\(cameFrom\(el, box, r\)\) \? /) < 0 ? ['page.js: the new-in-view branch does not ask hisAlone and that the control stood out of view before the scrolls since the last measure that move it (cameFrom)'] : []),
  // A pin says nothing of a scroll but between the control and the
  // scroller that scrolled: cameFrom leaves out a scroller that pins the
  // control (pinned, a sticky or fixed box inside it), and pinOf is read
  // only for the record: as it is made, and once its box no longer holds
  // the control (slk drew that box again).
  ...(lineOf(pageRaw, /^ {4}if \(!at \|\| pinned\(r, n\)\) continue;$/) < 0 ? ['page.js: cameFrom does not leave out a scroller that pins the control (pinned)'] : []),
  ...(lineOf(pageRaw, /^const pinned = \(r, holder\) => !!r\.pin && r\.pin !== holder && holder\.contains\(r\.pin\);$/) < 0 ? ['page.js: pinned does not count only a pin inside the scroller'] : []),
  ...find(/\bpinOf\(/).filter((l) => !/^page\.js:\d+: (function pinOf\(el, seen\) \{|const pin = pos === 'sticky' \|\| pos === 'fixed' \? el : pinOf\(el\.parentElement, seen\);|r = \{ pin: pinOf\(el, pins\) \};|if \(r\.pin === undefined \|\| \(r\.pin && !r\.pin\.contains\(el\)\)\) r\.pin = pinOf\(el, pins\);)$/.test(l)),
  // cameFrom moves back by where each scroller stood at the last measure:
  // measuredAt is set only there.
  ...find(/\bmeasuredAt\.(set|delete)\(/).filter((l) => !/^page\.js:\d+: measuredAt\.set\(s, \[s\.scrollLeft, s\.scrollTop\]\);$/.test(l)),
  ...find(/\bhisScroll\b/, []).filter((l) => !/^page\.js:\d+: (let hisScroll = false;|const hisAlone = hisScroll && !changedSince;|hisScroll = (true|false);)$/.test(l)),
]);
// S1b: no click a pointer made acts unless its own pointerdown went
// through the gate's decision, aimed included, and was admitted there:
// every pointerdown that reaches it is recorded at that one place
// (downJudged), admitted or not (refused by aimed, or stopped by the
// wait), and the decision asks ownDown.
const decideAt = lineOf(pageRaw, /^  const ok = a\.admitted && !a\.refused && ownDown\(e\) && aimed\(e, a\);$/);
rule('a click a pointer made acts only when its own pointerdown was admitted at the gate\'s decision (page.js, downJudged, ownDown), and every pointerdown there is recorded', [
  ...(decideAt < 0 ? ['page.js: the gate\'s decision is not a.admitted && !a.refused && ownDown(e) && aimed(e, a)'] : []),
  ...(decideAt < 0 || pageRaw[decideAt + 1] !== "  if (e.type === 'pointerdown') downJudged = { no: pressCount, ok };" || pageRaw[decideAt + 2] !== '  if (ok) {' ? ['page.js: the pointerdown is not recorded right after the gate\'s decision, or the gate acts on something else'] : []),
  ...(lineOf(pageRaw, /^const ownDown = \(e\) => !\(\(e\.type === 'click' \|\| e\.type === 'auxclick'\) && e\.detail > 0\) \|\| \(downJudged\.no === pressCount && downJudged\.ok\);$/) < 0 ? ['page.js: ownDown does not ask the last pointerdown\'s record'] : []),
  ...find(/\bdownJudged\s*=(?!=)/, []).filter((l) => !/^page\.js:\d+: (let downJudged = \{ no: 0, ok: false \};.*|if \(e\.type === 'pointerdown'\) downJudged = \{ no: pressCount, ok \};)$/.test(l)),
  ...find(/\bpressCount\s*(\+\+|=(?!=)|\+=)/, []).filter((l) => !/^page\.js:\d+: (let pressCount = 0;.*|pressCount\+\+;)$/.test(l)),
]);
// S1d: a multi-click's later press is held to what its first press hit
// for the whole multi-click time and place, also once slk's answer to
// the first click ended that act (nextClickOf): what moved inside his
// own act is no excuse for it.
{
  const nextAt = lineOf(pageRaw, /^    a\.nextClickOf = e\.type === 'pointerdown' && last\?\.kind === 'press' && last\.aim && e\.timeStamp - last\.at < multiClick\.ms && Math\.abs\(e\.clientX - last\.x\) <= multiClick\.px && Math\.abs\(e\.clientY - last\.y\) <= multiClick\.px \? last\.aim : null;$/);
  const aimAt = lineOf(pageRaw, /^    if \(a\.aim\) return \(isAim\(c, a\.aim\) && messageOf\(e\.target\) === a\.aim\.msg\) \|\| refuse\(a\);$/);
  rule("a multi-click's later press acts only on what its first press hit, also after that press's act ended (page.js, nextClickOf, aimed)", [
    ...(nextAt < 0 || !/^    const last = lastAct;$/.test(pageRaw[nextAt - 1]) || !/^    if \(kind !== 'hover'\) lastAct = a;$/.test(pageRaw[nextAt + 1]) ? ['page.js: the new act does not take the last press\'s aim as nextClickOf, before it becomes the last act'] : []),
    ...(aimAt < 0 || pageRaw[aimAt + 1] !== '    const first = a.nextClickOf;' || pageRaw[aimAt + 2] !== '    if (first && (first.detached || !(isAim(c, first) && messageOf(e.target) === first.msg))) return refuse(a);' ? ['page.js: aimed does not judge a pointerdown by nextClickOf right after a.aim'] : []),
  ]);
}
// S1c: a pointerdown reaches the gate's decision: the gate's returns
// before it are these, and none is a pointer's own press. A return added
// before the decision fails here until it is named.
{
  const notAPress = new Map([
    ['if (!trusted(e)) return;', 'not his event'],
    ['if (modifierAlone(e)) {', 'a modifier key alone'],
    ["if (e.type === 'pointerdown' && !pressDown) otherPointers.delete(e.pointerId);", 'a pointer other than the press\'s while the press is down: no press of its own'],
    ["if (e.type === 'pointerdown' && pressDown && e.pointerId !== pressPointer) {", 'a second pointer during a press: "Finish the click first."'],
    ["if (e.type === 'keydown' && e.repeat && act?.kind === 'press' && !act.released && !act.closed) {", 'a key'],
    ["if (e.type === 'keydown' && act?.kind === 'press' && act.overLayer && (!act.released || pressDown) && !act.closed) {", 'a key'],
    ["if (e.type === 'keyup' && droppedKey && e.code === droppedKey) {", 'a key'],
    ["if ((e.type === 'keydown' && typedOn(e)) || (e.type === 'keyup' && droppedTyped.delete(e.code))) {", 'a key typed on after his box closed'],
    ['if (k.closed && !k.refused && !spaceActed(k) && spaceOff(k.aim)) {', 'a Space\'s keyup'],
    ['if (!moved) return;', 'a mouse move'],
    ["if (cutPress && (release || e.type === 'mousedown')) {", 'a pointerdown clears cutPress above it'],
    ['if (!kind) return;', 'kindStarted gives a pointerdown press'],
  ]);
  const gateAt = lineOf(pageRaw, /^function gate\(e\) \{$/);
  const unnamed = [];
  for (let i = gateAt + 1; gateAt >= 0 && decideAt > 0 && i < decideAt; i++) {
    const l = pageRaw[i];
    if (!/\breturn\b/.test(l.replace(/\/\/.*$/, ''))) continue;
    const ind = l.length - l.trimStart().length;
    let j = i;
    if (!l.trimStart().startsWith('if (')) for (j = i - 1; j > gateAt && !(pageRaw[j].length - pageRaw[j].trimStart().length < ind && /^(\} else )?if \(/.test(pageRaw[j].trimStart())); j--);
    if (!notAPress.has(pageRaw[j].trim())) unnamed.push(`page.js:${i + 1}: a return before the gate's decision under ${pageRaw[j].trim()}`);
  }
  rule("a pointerdown is not stopped before the gate's decision: each return before it is a named one that no pointer's own press takes (page.js, gate)", [
    ...(gateAt < 0 ? ['page.js: no function gate(e)'] : []),
    ...(lineOf(pageRaw, /^\s+if \(e\.type === 'pointerdown'\) \{$/) < 0 || lineOf(pageRaw, /^\s+cutPress = false;$/) < 0 ? ['page.js: a pointerdown does not clear cutPress'] : []),
    ...(/press: \{ starts: \[[^\]]*'pointerdown'/.test(pageRaw.join('\n')) ? [] : ['page.js: a pointerdown does not start a press']),
    ...unnamed,
  ]);
}
// S2: a press selects only what the judge judged: the selection's rule
// (select.js, slk.pressSelects) gives a row of a stream (a message, or
// the line of a run of folded messages) or nothing, and its click
// listener selects only what that rule gives.
const psAt = lineOf(selectRaw, /^slk\.pressSelects = \(target\) => \{$/);
const psEnd = selectRaw.findIndex((l, i) => i > psAt && l === '};');
const psBody = psAt < 0 ? [] : selectRaw.slice(psAt + 1, psEnd).filter((l) => l.trim());
rule("a press selects only a row of a stream, the one the still rule judges (select.js, slk.pressSelects returns target.closest('.stream-in article.msg, .stream-in .fm-run') or null), and the stream's click listener selects only what slk.pressSelects gives", [
  ...(psAt < 0 ? ['select.js: no slk.pressSelects'] : psBody.filter((l) => /return /.test(l) && !/return null;$/.test(l) && !/^\s+return target\.closest\('\.stream-in article\.msg, \.stream-in \.fm-run'\);$/.test(l)).map((l) => `select.js: pressSelects ${l.trim()}`)),
  ...(lineOf(selectRaw, /^\s+const el = slk\.pressSelects\(e\.target\);$/) < 0 ? ["select.js: the stream's click listener does not take its message from slk.pressSelects"] : []),
]);
// S3: the identity a click is checked against covers what its handler
// reads: every data-* attribute but the page's own marks (was, keys),
// which no press listener reads, and the message a layer outside it was
// opened for (data-of).
const pressListeners = [];
for (const f of assetNames().filter((x) => x.endsWith('.js'))) {
  const text = raw(f).join('\n');
  for (const m of text.matchAll(/addEventListener\('(click|mousedown|pointerdown|mouseup|pointerup|touchend|auxclick|dblclick|contextmenu)'/g)) {
    let d = 0;
    let k = text.indexOf('(', m.index);
    const from = k;
    for (; k < text.length; k++) {
      if (text[k] === '(') d++;
      else if (text[k] === ')' && --d === 0) break;
    }
    pressListeners.push([f, text.slice(0, m.index).split('\n').length, text.slice(from, k + 1)]);
  }
}
rule("a press listener reads no data-* attribute the identity leaves out (was, keys), and the identity names the message a layer outside it was opened for (data-of)", [
  ...pressListeners.filter(([, , b]) => /dataset\.(was|keys)\b|data-(was|keys)\b/.test(b)).map(([f, n]) => `${f}:${n}: a press listener reads was or keys`),
  ...(lineOf(pageRaw, /^\s+else if \(el\.closest\('\[data-of\]'\)\) own\.push\(`of \$\{el\.closest\('\[data-of\]'\)\.dataset\.of\}`\);$/) < 0 ? ['page.js: identity does not name data-of'] : []),
  ...(lineOf(pageRaw, /filter\(\(\[k\]\) => !\['was', 'keys'\]\.includes\(k\)\)/) < 0 ? ['page.js: identity leaves out other data-* than was and keys'] : []),
]);
// S9b: a press's late click off its aim is refused, as at once, but one of
// a press that only closed a layer lands nothing, as at once, and one of
// a press that became a drag (slk.pressDrags) is the drop's, not a click.
rule("a late click off its aim is refused, unless its press only closed a layer (landsNothing) or became a drag (drags)", lineOf(pageRaw, /^\s+if \(again\.aim && !again\.landsNothing && !again\.drags && offAim\(e, again\.aim\)\) refuse\(again\);$/) < 0 ? ['page.js: a late click of a press that only closed a layer, or of one that became a drag, is judged off its aim'] : []);
// S6: Chrome sends no click for a mouse release on another element than
// its press's, or with its press's element taken out of the page: such a
// release is refused there, at its mouseup, and he is told. The release
// of a press that became a drag is the drop, and is not judged.
rule('a mouse release off the control or message its press aimed at (releasedOffAim), or with what it pressed gone or taken out and put back (detached on its aim), is refused at its mouseup (actEnded), unless the press became a drag (drags)', lineOf(pageRaw, /^\s+if \(a\.kind === 'press' && e\.type === 'mouseup' && a\.pointerType === 'mouse' && !a\.refused && !a\.landsNothing && !a\.drags && a\.aim\?\.on && \(a\.aim\.detached \|\| releasedOffAim\(a\)\)\) refuse\(a\);$/) < 0 ? ['page.js: no such refusal'] : []);
// A drag's release is no click on the row it pressed: the click the
// browser makes of it passes the gate unjudged (dragrows.js swallows
// it), and dragrows.js says so when the drag starts.
rule('the click of a press that became a drag is not judged against its aim (aimed), and dragrows.js marks the press when the drag starts (slk.pressDrags)', [
  ...(lineOf(pageRaw, /^\s+if \(a\.landsNothing \|\| a\.drags\) return true;$/) < 0 ? ['page.js: aimed judges the click of a press that became a drag'] : []),
  ...(lineOf(pageRaw, /^\s+if \(act\?\.kind === 'press' && !act\.released\) act\.drags = true;$/) < 0 ? ['page.js: slk.pressDrags does not mark the open press'] : []),
  ...(lineOf(raw('dragrows.js'), /^\s+slk\.pressDrags\(\);$/) < 0 ? ['dragrows.js: start does not call slk.pressDrags'] : []),
]);
// S9: a finger lifted off its aim is refused at its pointerup, where it
// lifted (the touch holds its pointerdown's element as the target), before
// its mousedown, mouseup and click come on what lies there. What lies at
// the point is compared with what lay there at the pointerdown (aim.under),
// not with the pointerdown's target, which Chrome's touch adjustment can
// move onto a control beside the point. A finger on what slk took out of
// the page is refused there too, as a mouse is at its mouseup.
rule('a touch released off its aim (judged where it lifted, elementFromPoint, against what lay there at its pointerdown), or with what it pressed gone or taken out and put back (detached on its aim), is refused at its pointerup', [
  ...(lineOf(pageRaw, /^\s+if \(a\.kind === 'press' && e\.type === 'pointerup'\) a\.up = \{ on: e\.pointerType === 'touch' \? liftedOn\(e, a\) : e\.target, x: e\.clientX, y: e\.clientY \};$/) < 0 ? ['page.js: a touch\'s release is not placed by liftedOn'] : []),
  ...(lineOf(pageRaw, /^\s+return !at \|\| at === a\.aim\?\.under \? e\.target : at;$/) < 0 ? ['page.js: liftedOn does not take the same element at the point as the press\'s own target'] : []),
  ...(lineOf(pageRaw, /^\s+a\.aim = pressAim = \{ .*under: e\.pointerType === 'touch' \? document\.elementFromPoint\(e\.clientX, e\.clientY\) : null \};$/) < 0 ? ['page.js: a touch\'s pointerdown does not note what lies at its point'] : []),
  ...(lineOf(pageRaw, /^\s+if \(a\.kind === 'press' && e\.type === 'pointerup' && e\.pointerType === 'touch' && a\.admitted && !a\.refused && !a\.landsNothing && a\.aim\?\.on && \(a\.aim\.detached \|\| releasedOffAim\(a\)\)\) refuse\(a\);$/) < 0 ? ['page.js: no refusal at a touch\'s pointerup, off its aim or with what it pressed taken out'] : []),
]);
// S9c: the aim is the element the press or key began on. One the page drew
// again in its place, with the same identity, is not; and a press whose
// element left the page at any time before its click, even if put back,
// is refused at the click too: a finger's comes after its pointerup, on
// what lies there now, at once or late.
rule('a click acts only on the element its press or key began on, never after that element left the page: isAim takes no control drawn again in its place, the press\'s element is watched until the next press, and a detached aim is refused at the click and off aim for a late click', [
  ...(lineOf(pageRaw, /^const isAim = \(c, aim\) => c === aim\.el && slk\.identity\(c\) === aim\.id;$/) < 0 ? ['page.js: isAim is not the same element with the same identity'] : []),
  ...(lineOf(pageRaw, /^  const on = pressAim\?\.on;$/) < 0 ? ['page.js: the observer does not watch the press\'s element until the next press'] : []),
  ...(!/\n  if \(!aim\) return true;\n  if \(aim\.detached\) return refuse\(a\);\n/.test(pageRaw.join('\n')) ? ['page.js: aimed does not refuse a click whose press\'s element left the page'] : []),
  ...(!/\nfunction offAim\(e, aim\) \{\n  if \(aim\.detached\) return true;\n/.test(pageRaw.join('\n')) ? ['page.js: offAim does not take a detached aim as off aim'] : []),
]);
// S9d: at a zero contact radius Chrome puts a tap's pointerdown on a
// control beside its point and its click on the element at the point: that
// click is a press on that text, judged as one (the still rule on its
// message at the pointerdown, the element never taken out), after the
// detached refusal, never as the control.
rule('a tap\'s click on the element at its point, its pointerdown put on a control beside it, is a press on that text: still at the pointerdown, never taken out, after the detached refusal', [
  ...(!/\n  if \(aim\.detached\) return refuse\(a\);\n(\s*\n)*  if \(e\.target === aim\.under && !slk\.acting\(e\.target\) && aim\.underStill && !aim\.underGone\) return true;\n/.test(pageRaw.join('\n')) ? ['page.js: aimed does not take a tap\'s click on its point as a press on that text, right after the detached refusal'] : []),
  ...(lineOf(pageRaw, /^    if \(u\) pressAim\.underStill = stillUnder\(e, u\);$/) < 0 ? ['page.js: the pointerdown does not judge the message at a tap\'s point by the still rule'] : []),
  ...(lineOf(pageRaw, /^  if \(pressAim\?\.under && !pressAim\.underGone && gone\(pressAim\.under\)\) pressAim\.underGone = true;$/) < 0 ? ['page.js: the element at a tap\'s point is not watched'] : []),
]);
// S5: slk's data while his button is down leaves the press his: the act
// it makes is the press itself (restOf: { ...mid }), with the press's own
// fields (closesAtClick, outsideOf, overLayer, pointerId, pressNo).
{
  const at = lineOf(pageRaw, /^function restOf\(mid\) \{$/);
  const end = pageRaw.findIndex((l, i) => i > at && l === '}');
  const body = at < 0 ? [] : pageRaw.slice(at + 1, end);
  rule("slk's data during his press makes the press's own rest: restOf's act is { ...mid }, admitted unless the page waits for his own request", [
    ...(at < 0 ? ['page.js: no restOf(mid)'] : []),
    ...(body.some((l) => /^\s+act = lastAct = \{$/.test(l)) && body.some((l) => /^\s+\.\.\.mid, closed: false, judged: false, /.test(l)) ? [] : ['page.js: restOf does not make its act from { ...mid }']),
    ...(body.some((l) => /^\s+admitted: !!c && !c\.waiting,$/.test(l)) ? [] : ['page.js: restOf does not admit the rest by the wait alone']),
  ]);
}

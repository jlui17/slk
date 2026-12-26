// Every layer alike: Tab and Shift+Tab stay inside it, a click outside a
// menu closes it and presses nothing, and the key line draws over it and
// reads at 4.5:1 (layers/setup.mjs's layers).
//
//   node tools/pagetest/layers-alike.mjs   (tools/page-test.sh runs every check)
import { check, done, sleep, unreadable } from './lib.mjs';
import { page, js, until, frames, isOpen, layers, closeAll } from './layers/setup.mjs';

// ---------- every layer alike: Tab, a click outside, the key line, contrast ----------

// Tab and Shift+Tab stay inside every open layer (the trap in page.js):
// after each, the layer is still the top one, nothing was sent, and the
// cursor is inside the layer's el, on no row the keyboard's row moves
// through (tabindex -1, which a redraw of the list takes away), or where
// it was when the layer has nothing to tab to. A layer Tab ends (the wait after m) ends on it and
// sends nothing.
await js(`window.focusStep = () => { const t = slk.top(); const el = t?.el?.(); const a = document.activeElement;
  const r = { top: t?.name || '', inside: !!el && el.contains(a), stayed: a === window.focusWas, stop: a.tabIndex >= 0 || a === window.focusWas, at: a === document.body ? 'body' : a.tagName.toLowerCase() + '.' + String(a.className).split(' ')[0] };
  window.focusWas = a; return r; }`);
for (const L of layers) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  // A layer declares what it draws (el) or that it draws nothing but its
  // key line (drawsNothing, the wait for a mark letter).
  const declared = await js(`(() => { const l = slk.layers.find((l) => l.name === ${JSON.stringify(L.name)}); return typeof l.el === 'function' || l.drawsNothing === true; })()`);
  const strays = [];
  await js('focusStep()');
  if (L.own.includes('Tab')) {
    await js('sent.length = 0');
    await page.key('Tab');
    await sleep(15);
    const after = await js('[focusStep(), sent.slice()]');
    check(`over ${L.name}, Tab ends it and sends nothing`, declared && after[0].top !== L.name && !after[1].length, { declared, after });
    continue;
  }
  for (const shift of [false, false, false, false, true, true, true, true]) {
    await js('sent.length = 0');
    await page.key('Tab', { shift });
    await sleep(15);
    const [at, sent] = await js('[focusStep(), sent.slice()]');
    if (at.top !== L.name || sent.length || !(at.inside || at.stayed) || !at.stop) strays.push({ shift, ...at, sent });
  }
  check(`over ${L.name}, Tab and Shift+Tab keep the cursor in it`, declared && !strays.length, { declared, strays });
}

// A click outside an open menu closes it and does nothing else: the
// Block Kit button it lands on is not pressed, and the next click
// presses it. Every menu is walked: the layers of rank menu but those
// drawn in their place (inPlace: the list filter and the command line,
// where a click elsewhere is the reader's next act). A menu of the view
// that shows no channel (the Claude Code panel's option menu, beside a
// pinned thread) has no such button under it: menus-outside.mjs clicks
// outside it, and outside every menu, on each kind of place.
const menus = (await js('slk.layers.filter((l) => l.rank === slk.rank.menu && !l.inPlace).map((l) => l.name)')).filter((n) => layers.some((l) => l.name === n));
check('the click-outside walk finds the menus', ['more', 'commands', 'workspaces', 'presence', 'react'].every((n) => menus.includes(n)), menus);
// P1.5: beside Slack's 208 px list (the t3 look's Slack view) the
// presence menu, 300 px wide from the list's foot, covers the whole of a
// button at the conversation's left edge at 1440; at 1920 the
// conversation's measure is centred clear of it.
await page.size(1920, 900);
const noChannel = [];
for (const name of menus) {
  await closeAll();
  await js("document.querySelector('#c-7\\\\.0 button.press:not([data-confirm-title])').scrollIntoView({ block: 'center' })");
  await layers.find((l) => l.name === name).open();
  await until(() => isOpen(name));
  // The click lands on a part of the button the menu leaves uncovered
  // (the t3 look's presence menu reaches over the button's left half).
  const pt = await js(`(() => { const b = document.querySelector('#c-7\\\\.0 button.press:not([data-confirm-title])'); const r = b.getBoundingClientRect(); const y = r.top + r.height / 2; for (const f of [0.5, 0.25, 0.75, 0.9]) { const x = r.left + r.width * f; if (document.elementFromPoint(x, y)?.closest('button') === b) return [x, y]; } return null; })()`);
  if (!pt && (await js("document.getElementById('frame').dataset.view")) !== 'slack') {
    noChannel.push(name);
    continue;
  }
  await js('sent.length = 0');
  if (pt) await page.mouse(pt[0], pt[1], true);
  await sleep(50);
  const first = await js('[sent.slice(), slk.layers.filter((l) => l.open()).map((l) => l.name)]');
  if (pt) await page.mouse(pt[0], pt[1], true);
  await sleep(50);
  const second = await js('sent.slice()');
  check(`a click outside ${name} closes it and presses nothing; the next click presses`, !!pt && !first[0].length && !first[1].length && second.includes('press'), { pt, first, second });
}
check('the one menu with no channel under it is the Claude Code panel\'s option menu', JSON.stringify(noChannel) === JSON.stringify(menus.filter((n) => n === 'session-option')), noChannel);
await closeAll();
await page.size(1440, 900);

// The key line draws over every layer and its shade (its keys are read
// there), and the layer's text and the key line's read at 4.5:1. A
// theme's picture in Settings (.st-pic) is no text to read: it is the
// page drawn small in the theme's own colours, hidden from a screen
// reader, with a theme's light picture drawn over its dark one where it
// has both. What a built-in theme's text reads at is held in Go
// (internal/gui, builtinthemes_test.go). A control that is off and dim
// to say so (aria-disabled, drawn under its full strength: Save in the
// rule dialog before the rule can be saved, a choice of Where that
// names nothing) is not measured, as settings-states.mjs leaves out the
// Mode's dimmed choices, and the row names each it left out. One that
// is off and drawn at full strength is measured as any text.
for (const L of layers) {
  await closeAll();
  await L.open();
  await until(() => isOpen(L.name));
  await frames();
  const covered = await js(`[...document.querySelectorAll('#keyline #hints > *')].filter((h) => { const r = h.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !at?.closest('#keyline'); }).map((h) => h.textContent.trim())`);
  const dim = await js(`(() => { const d = [...(slk.top()?.el?.()?.querySelectorAll('[aria-disabled="true"]') || [])].filter((c) => Number(getComputedStyle(c).opacity) < 1); for (const c of d) c.style.visibility = 'hidden'; return d.map((c) => c.textContent.trim()); })()`);
  const quiet = await js(`(() => { const el = slk.top()?.el?.(); if (!el) return []; el.dataset.readCheck = '1'; return ${unreadable('[data-read-check], #keyline', '.st-pic')}; })()`);
  await js("document.querySelector('[data-read-check]')?.removeAttribute('data-read-check'); for (const c of document.querySelectorAll('[aria-disabled=\"true\"]')) c.style.visibility = ''");
  check(`over ${L.name}, the key line is drawn on top, and its text and the layer's read at 4.5:1${dim.length ? ` (off and dim, so not measured: ${dim.join(', ')})` : ''}`, !covered.length && !quiet.length, { covered, quiet, dim });
}
await closeAll();

check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
// page-test: areas=hold-press

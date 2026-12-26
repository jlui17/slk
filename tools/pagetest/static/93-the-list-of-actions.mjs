import { check } from '../lib.mjs';
import { find, inside, named, rule, scripts } from './helpers.mjs';
import { runs } from './10-only-his-act.mjs';

// The list of actions (palette.js) has no list of its own: it shows what
// slk.runnable (page.js) reads from the registry the key line and All
// keys are drawn from (a mode's hints, slk.action, slk.key, slk.more).
// So what is registered there must be something it can run:
//   a key-line hint (outside a mode's all(), which is All keys' text)
//   has a run, unless its keys only move or type (keysOnly) or it is on
//   the named list labelOnlyForNow, each with why; a named one gone
//   fails as stale;
//   no slk.key is registered with a function that does nothing;
//   palette.js reads slk.runnable() and none of the registry's lists.
{
  const keysOnly = new Set(['j', 'k', 'h', 'l', '↑', '↓', '←', '→', 'Tab', 'Shift+Tab', 'Esc', 'Shift+↵', '⇧↵', 'a–z', 'A–Z']);
  const inALayer = 'in a layer or a field, where the list of actions does not open';
  const onAButton = "the browser's own Enter or Space on the message box's button that has the cursor: the list of actions takes the cursor from a button before it reads its rows (palette.js, open)";
  const optionsTogether = "the Claude Code panel's options, whose keys the line names together: each option's menu is a row of its own (slk.more in session.js)";
  const moveARule = "the two keys that move the cursor's rule up and down in a list of Folded messages' rules, named together: one press on the hint could say neither way, and they work in a layer, where the list of actions does not open";
  const labelOnlyForNow = [
    ['session.js', "'m', 'p'", optionsTogether],
    ['session.js', "'m', 'p', 'b'", optionsTogether],
    ['session.js', "'m', 'p', 'W', 'b'", optionsTogether],
    ['cmdline.js', "'↵'", inALayer],
    ['header.js', "'⌫'", inALayer],
    ['header.js', "'↵'", inALayer],
    ['listfilter.js', "'↵'", inALayer],
    ['pinned.js', "'y'", inALayer],
    ['pinned.js', "'n'", inALayer],
    ['pinnedtitle.js', "'↵'", inALayer],
    ['files.js', "'↵'", "the browser's own Enter on the file link that has the cursor"],
    ['box.js', "'Space'", onAButton],
    ['box.js', "'↵'", onAButton],
    ['forms.js', "'↵'", inALayer],
    ['edit.js', "'↵'", "the browser's own Enter on an edit's Save or Cancel that has the cursor, where no page key acts and the list of actions does not open (page.js)"],
    ['foldlist.js', "'K', 'J'", moveARule],
    ['foldall.js', "'K', 'J'", moveARule],
  ];
  const bare = [];
  for (const [f, lines] of scripts) {
    if (!f.endsWith('.js')) continue;
    let allEnds = null; // inside a mode's all(): the line that ends it
    for (const l of lines) {
      if (allEnds) {
        if (allEnds.test(l)) allEnds = null;
        continue;
      }
      const all = l.match(/^((\s*).*?)\ball: \(\) => (.*)$/);
      if (all && /[[{]$/.test(all[3])) allEnds = new RegExp(`^${all[2]}[\\]}]`);
      for (const m of (all ? all[1] : l).matchAll(/\{ keys: \[([^\]]*)\], label: [^{}]*\}/g)) {
        if (/\brun\b/.test(m[0])) continue;
        if (m[1].split(',').every((k) => keysOnly.has(k.trim().replace(/^'|'$/g, '')))) continue;
        bare.push([f, m[1]]);
      }
    }
  }
  const named = (f, keys) => labelOnlyForNow.some(([lf, lk]) => lf === f && lk === keys);
  const hits = {
    unnamed: bare.filter(([f, keys]) => !named(f, keys)).map(([f, keys]) => `${f}: ${keys}`),
    stale: labelOnlyForNow.filter(([lf, lk]) => !bare.some(([f, keys]) => f === lf && keys === lk)).map(([f, keys]) => `${f}: ${keys}`),
  };
  check(`every key-line hint has a run, so the list of actions can run it, but one whose keys only move or type, and the named ones (${labelOnlyForNow.length}: ${labelOnlyForNow.map(([f, keys, why]) => `${f} ${keys}, ${why}`).join('; ')})`, !hits.unnamed.length && !hits.stale.length, hits);
  rule('no slk.key is registered with a function that does nothing: the list of actions runs what the key runs', find(/slk\.key\([^)]*\(\) => \{\}/));
  const own = scripts.get('palette.js') || [];
  check('palette.js has no list of its own: it reads slk.runnable() and none of slk.keys, slk.actions, slk.modes, slk.mores', own.some((l) => l.includes('slk.runnable()')) && !own.some((l) => /slk\.(keys|actions|modes|mores)\b/.test(l)), own.filter((l) => /slk\.(keys|actions|modes|mores)\b/.test(l)));
}

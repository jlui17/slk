// One mark for the part that has the keys (docs/fork.md, "One mark for
// the part that has the keys"). Exactly one element on the page has the
// class has-keys: the open top layer's own element (a menu, a picker, a
// panel), else the ground part the keys are in. The ground parts are the
// places of columns.js: the sidebar of threads (#pinned), Slack's channel
// list (#list), the conversation's column (#col-chan > .colbody: a
// conversation, a view or the Inbox), the thread (#col-main > .colbody),
// the picker's preview (#col-side) and the Claude Code panel (#session).
// A box with the cursor is in its part. While a layer has the keys, the
// message it was opened for (its target), if any, has keys-target. The
// key line starts with the name of what has the keys (#keys-part), so
// one word sits in the same place whatever has them; under 900 px the
// line has no room for it and shows its hints alone (haskeys.css).
//
// haskeys.css draws all of it. No other script writes these classes
// (tools/pagetest/static.mjs), and no other stylesheet draws a part's
// mark.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;
  const one = (sel) => () => document.querySelector(sel);
  // The header's title, as the column's header gives it for the page's
  // title: "#kiosk-app", "Threads", "Inbox".
  const shownTitle = () => [...document.querySelectorAll('#col-chan > .colbody > .head')].find((h) => h.getClientRects().length)?.querySelector('[data-title]')?.dataset.title;
  // Each ground part: the element that takes the class, the header its
  // line is under (the part itself where it has none), and its name in
  // the key line. In reading order; a part inside another comes first.
  const grounds = {
    pinned: { el: one('#pinned'), head: one('#pinned .pn-ws'), word: () => 'Sidebar' },
    list: { el: one('#list'), head: one('#list'), word: () => 'Channels' },
    preview: { el: one('#col-side'), head: one('#col-side .pv-head'), word: () => 'Preview' },
    session: { el: one('#session'), head: one('#session .sp-head'), word: () => 'Claude Code' },
    channel: { el: one('#col-chan > .colbody'), head: () => [...document.querySelectorAll('#col-chan > .colbody > .head')].find((h) => h.getClientRects().length), word: () => shownTitle() || 'Conversation' },
    thread: { el: one('#col-main > .colbody'), head: one('#col-main > .colbody > .head'), word: () => 'Thread' },
  };

  // slk.partName names a place of columns.js as the key line names it:
  // the list of actions heads each part's rows with it (slk.runnable).
  slk.partName = (place) => (grounds[typeof place === 'string' ? place : place?.id] || grounds.thread).word();

  // ground is the ground part the keys are in. A control with the cursor
  // is in its part, whichever place the keyboard was last moved to.
  // While the mouse holds a row of the sidebar every key is the drag's
  // (pinneddrag.js: Esc cancels it, no other key acts), so the sidebar
  // has the keys until the release, wherever they were and go back to.
  function ground() {
    if (root.classList.contains('pn-dragging')) return grounds.pinned;
    const a = document.activeElement;
    if (a && a !== document.body) for (const g of Object.values(grounds)) if (g.el()?.contains(a)) return g;
    const at = slk.columns.at();
    return grounds[typeof at === 'string' ? at : at?.id] || grounds.thread;
  }

  // layerWord names a layer in the key line by its own label, without
  // its article ("Jump", "Emoji picker"); every menu is "Menu", and the
  // forward picker is "Forward", as Jump is "Jump".
  function layerWord(l) {
    if (l.name === 'forward') return 'Forward';
    const w = (l.label || '').replace(/^(the|an?) /, '');
    return / menu$/.test(w) ? 'Menu' : w.charAt(0).toUpperCase() + w.slice(1);
  }

  const word = Object.assign(document.createElement('b'), { id: 'keys-part', className: 'keys-part' });
  document.getElementById('keyline').prepend(word);

  function mark() {
    const top = slk.top();
    const drawn = top?.el?.();
    const layer = drawn?.isConnected && drawn.getClientRects().length ? drawn : null;
    const g = ground();
    const has = layer || g.el();
    const target = (layer && slk.find(top.target?.())?.el) || null;
    for (const [cls, el] of [['has-keys', has], ['keys-target', target]]) {
      for (const old of document.querySelectorAll(`.${cls}`)) if (old !== el) old.classList.remove(cls);
      el?.classList.add(cls);
    }
    const name = layer ? layerWord(top) : g.word();
    if (word.textContent !== name) word.textContent = name;
    colour();
  }

  // ---------- The mark's colour ----------

  // The mark is drawn in the theme's blue (haskeys.css, --keys-mark). In
  // a theme whose blue stands under markContrast against the ground of a
  // part's header, it takes the theme's brightest text colour instead:
  // the root says data-keys-mark="ink". Measured again when the theme,
  // the look or the headers on the page change.
  const markContrast = 3; // WCAG's least for a mark that is not text
  const dot = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  // flat is the colour of colours painted over each other, the first at
  // the bottom, as the browser reads each: [r, g, b, a].
  function flat(colours) {
    dot.clearRect(0, 0, 1, 1);
    for (const c of colours) {
      dot.fillStyle = c;
      dot.fillRect(0, 0, 1, 1);
    }
    return dot.getImageData(0, 0, 1, 1).data;
  }
  const light = (c) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * (c[i] / 255 <= 0.03928 ? c[i] / 255 / 12.92 : ((c[i] / 255 + 0.055) / 1.055) ** 2.4), 0);
  const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
  // groundOf is the grounds painted under el, the page's first.
  function groundOf(el) {
    const out = [];
    for (let e = el; e; e = e.parentElement) out.unshift(getComputedStyle(e).backgroundColor);
    return out;
  }
  let measured = ''; // what the colour was last measured for
  function colour() {
    const heads = Object.values(grounds).map((g) => g.head()).filter((h) => h?.getClientRects().length);
    const now = [root.dataset.look, root.dataset.theme, root.getAttribute('style'), heads.length].join('\n');
    if (now === measured) return;
    measured = now;
    const blue = getComputedStyle(root).getPropertyValue('--blue').trim();
    const weak = heads.some((h) => contrast(flat([...groundOf(h), blue]), flat(groundOf(h))) < markContrast);
    if (weak) root.dataset.keysMark = 'ink';
    else delete root.dataset.keysMark;
  }
  new MutationObserver(mark).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'style'] });

  // Every key, click and change of the cursor ends in the key line, and
  // every batch of parts in the marks: the class follows both. It is set
  // before the line is drawn, so the hints fit beside the name.
  const keyline = slk.keyline;
  slk.keyline = function () {
    mark();
    return keyline.call(this);
  };
  slk.marks.push({ clear() {}, apply: mark });
  mark();
})();

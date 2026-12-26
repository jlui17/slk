// The page's themes, which Settings' theme picker offers (settings.js):
// the built-in ones, then the reader's theme files (T3 Code's format,
// read by slk from its two theme folders: pagethemes.go), in the order
// of their ids. A theme is a palette. Built-in are Default, which is the
// t3 look's own stylesheet, and T3 Code's five (builtinthemes.go): each
// has a light and a dark palette (both). A theme file has one
// appearance, and so has Default in the slk look: that look's
// stylesheet (page.css) is one palette, dark. Which appearance a theme with both shows is the Mode
// (page.mode): Light, Dark, or as the system is set; a theme with one
// shows it whatever the Mode says. The root's data-theme is "light" or
// "dark": the appearance of what is shown. A theme's colours sit on the
// root as custom properties, set with the CSSOM, never as style text,
// and only values slk checked are colours. A variable a theme gives no
// colour for takes the built-in t3 look's value of the theme's
// appearance, in either look, so a light file over the slk look's dark
// palette leaves no dark gap. A file's css keeps only its decorations
// (applyCSS, below).
//
// Which theme is chosen and the Mode are settings (page.theme and
// page.mode, internal/settings): slk writes them on the root
// (data-theme-id, data-theme-mode) as it serves the page, and Settings
// tells this file each change (slk.themes.choose, slk.themes.show). An
// id no theme has (its file is gone) shows Default. Until slk's themes
// are read, a page with a theme chosen stands as slk served it: the
// last stylesheet the page links (first-paint.css, firstpaint.go) gives
// a root with no data-theme the chosen theme's colours, the ones this
// file sets once it has read them, so the first frame has them and no
// frame shows Default in between.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  // The stylesheet's own colours: the t3 look's light and dark, or the
  // slk look's one palette.
  const sheet = { id: 'default', name: 'Default', appearance: 'dark', get both() { return root.dataset.look !== 'slk'; } };
  let palettes = []; // the built-in themes with colours of their own, as GET themes gave them
  let files = []; // the theme files slk offers
  let skipped = []; // the files it does not, and why
  let names = []; // every variable a theme may set
  let saved = ''; // slk's own folder of theme files
  let folder = ''; // the other folder slk reads theme files from, '' when there is none
  let maxFileKB = 0; // the size a theme file may have, as slk says it
  let chosenID = root.dataset.themeId || sheet.id;
  let read = false; // slk's themes were read: until then only Default is known here

  const systemTheme = () => (system.matches ? 'dark' : 'light');
  const builtins = () => [sheet, ...palettes];
  const all = () => [...builtins(), ...files];
  // modeNow is the Mode: "system", "light" or "dark". A page slk served
  // with no settings has none, and follows the system.
  const modeNow = () => root.dataset.themeMode || 'system';
  // appearanceOf is "light" or "dark" as theme shows under mode: a theme
  // with one appearance shows it whatever the mode says.
  const appearanceOf = (theme, mode = modeNow()) => (!theme.both ? theme.appearance : mode === 'system' ? systemTheme() : mode);
  // varsOf is the colours theme sets in appearance, null for the
  // stylesheet's own (Default).
  const varsOf = (theme, appearance = appearanceOf(theme)) => theme.vars || theme[appearance] || null;

  // ---------- A theme's css: decorations only ----------

  // A file's css (T3 Code's css field) may draw a picture in a band on the
  // thread's box's top edge and animate it, and do nothing else
  // (docs/fork.md, "Theme files for the thread page"). It is parsed into
  // a sheet of its own, cut down with the CSSOM, its images measured, and
  // only then adopted while its theme is chosen; none of its text goes
  // into the document. What stays:
  //   - a style rule whose every selector ends in ::before or ::after of
  //     decorHost, named in the selector's last compound outside any
  //     function, with no other pseudo-element before it. decorHost is the
  //     box's lane (index.html, page.css): an empty element on the box's
  //     top edge, inside a band that takes no press and clips all it
  //     holds. Each rule
  //     is forced out of the flow, under the pointer and within decorMax
  //     (forced); a rule nested in it goes;
  //   - in it, the declarations decorProps names, whose value loads
  //     nothing but a data: PNG, GIF, WebP or JPEG image, reads no
  //     variable or attribute, lists at most listMax items, scales by at
  //     most 1, and, for content, draws no text;
  //   - @keyframes of a name the page's own sheets do not use, holding
  //     the same declarations;
  //   - @media and @supports whose condition loads nothing, cut down the
  //     same way inside.
  // Every other rule, at-rule and declaration goes, and so does a
  // declaration whose image is over imageMax or past the theme's first
  // imagesMax images (cutImages).

  // T3 Code's selectors for "the agent works" (the Stop and Steer buttons
  // its composer shows meanwhile) become slk's own hook, which the lane's
  // mark carries while the open thread's state or its Claude Code session
  // works (the mark below). The CSSOM quotes a selector's text with ".
  const rewrites = [
    ['button[aria-label="Stop generation"]', '[data-agent-working]'],
    ['button[aria-label="Steer message"]', '[data-agent-working]'],
  ];
  const decorHost = '[data-chat-composer-form]';
  const decorWidth = 128; // px: a decoration's widest
  const decorHeight = 64; // px: its tallest, and the most room the box keeps for one (keepRoom)
  const forced = { position: 'absolute', 'pointer-events': 'none', 'max-width': `${decorWidth}px`, 'max-height': `${decorHeight}px` };
  const decorProps = /^(content|top|right|bottom|left|width|height|opacity|image-rendering|transform-origin|translate|rotate|scale|background-[a-z-]+|animation-[a-z-]+)$/;
  const dataImage = /^data:image\/(png|gif|webp|jpeg)[;,]/;
  const refused = /(image-set|image|src|element|paint|cross-fade|var|env|attr)\(/;
  // A value of thousands of animations or layers stalls the page for
  // minutes; a picture needs a few.
  const listMax = 16;
  // A data image of a few bytes can decode to a gigabyte.
  const imageMax = 1024; // px, an image's widest and tallest
  const imagesMax = 8; // different images in one theme

  // A css of thousands of nested blocks, selectors or conditions kills
  // the page's renderer in Chrome's parsers; each bracket is counted raw,
  // as pagethemes.go does, so no string, comment or url() can hide one.
  const bracketMax = 2000;
  const tooNested = (css) => ['{', '(', '['].some((b) => css.split(b).length - 1 > bracketMax);

  // urlsOf is the address of each url( in a value, as the CSSOM writes
  // one, url("…"), or null for any other form. The filter and the
  // measure read urls only through it.
  const urlsOf = (v) => {
    const out = [];
    for (let i = v.indexOf('url('); i >= 0; i = v.indexOf('url(', i + 1)) out.push(v.slice(i).match(/^url\("([^"\\]*)"\)/)?.[1] ?? null);
    return out;
  };
  // keptValue says a declaration's value, as the CSSOM gives it, stays.
  // An empty one is a shorthand waiting on a variable, and one with a
  // backslash has an escape a url could hide behind: both go.
  function keptValue(name, v) {
    if (!v || v.includes('\\') || refused.test(v) || atTop(v, ',').length >= listMax) return false;
    if (!urlsOf(v).every((u) => u !== null && dataImage.test(u))) return false;
    if (name === 'content') return ['""', 'none', 'normal'].includes(v);
    if (name === 'scale') return v.split(' ').every((n) => n === 'none' || Math.abs(parseFloat(n) / (n.endsWith('%') ? 100 : 1)) <= 1);
    return true;
  }
  function cutStyle(style, decoration) {
    for (const name of Array.from(style)) if (!decorProps.test(name) || !keptValue(name, style.getPropertyValue(name))) style.removeProperty(name);
    if (decoration) for (const [name, v] of Object.entries(forced)) style.setProperty(name, v, 'important');
  }

  // atTop is where text holds one of chars outside brackets, parentheses,
  // strings and escapes.
  function atTop(text, chars) {
    const at = [];
    let depth = 0;
    let quote = '';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '\\') i++;
      else if (quote) quote = c === quote ? '' : quote;
      else if (c === '"' || c === "'") quote = c;
      else {
        if (!depth && chars.includes(c)) at.push(i);
        if (c === '(' || c === '[') depth++;
        else if (c === ')' || c === ']') depth--;
      }
    }
    return at;
  }
  const splitAt = (text, at) => [...at, text.length].map((end, i) => text.slice(i ? at[i - 1] + 1 : 0, end).trim());
  // decorSelector says sel is a ::before or ::after of decorHost: the
  // rest holds no pseudo-element (no ::, and querySelector takes it)
  // and its last compound names the host.
  function decorSelector(sel) {
    const end = ['::before', '::after'].find((p) => sel.endsWith(p));
    if (!end) return false;
    const of = sel.slice(0, -end.length);
    if (of.includes('::')) return false;
    try {
      document.querySelector(of);
    } catch {
      return false;
    }
    const last = of.slice((atTop(of, ' ').at(-1) ?? -1) + 1);
    return atTop(last, '[').some((i) => last.startsWith(decorHost, i));
  }

  // pageAnimations is every animation name the page's own sheets define
  // or use: a theme's @keyframes of one of them would move a real control.
  function pageAnimations() {
    const names = new Set();
    const walk = (rules) => {
      for (const r of rules) {
        if (r instanceof CSSKeyframesRule) names.add(r.name);
        else if (r.style) for (const n of r.style.animationName.split(', ')) names.add(n);
        if (r.cssRules && !(r instanceof CSSKeyframesRule)) walk(r.cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return names;
  }

  function cutRules(owner, taken) {
    for (let i = owner.cssRules.length - 1; i >= 0; i--) {
      const r = owner.cssRules[i];
      let keep = false;
      if (r instanceof CSSStyleRule) {
        let text = r.selectorText;
        for (const [from, to] of rewrites) text = text.replaceAll(from, to);
        if (text !== r.selectorText) r.selectorText = text;
        const sel = r.selectorText;
        keep = !rewrites.some(([from]) => sel.includes(from)) && splitAt(sel, atTop(sel, ',')).every(decorSelector);
        if (keep) {
          while (r.cssRules?.length) r.deleteRule(0);
          cutStyle(r.style, true);
        }
      } else if (r instanceof CSSKeyframesRule) {
        keep = !taken.has(r.name);
        if (keep) for (const k of r.cssRules) cutStyle(k.style, false);
      } else if (r instanceof CSSMediaRule || r instanceof CSSSupportsRule) {
        keep = !/url\(/.test(r.conditionText) && !refused.test(r.conditionText);
        if (keep) cutRules(r, taken);
      }
      if (!keep) owner.deleteRule(i);
    }
  }

  // cutImages drops each declaration that names an image over imageMax
  // either way, one that does not load, or one past the sheet's first
  // imagesMax images. An image is measured from its header (an Image's
  // natural size); one that passes is kept (pictures), for the room to
  // read what it draws (drawnOf).
  // It fails closed: a declaration goes unless every url( in it was read
  // and its image measured and passed.
  const pictures = new Map(); // an image's address -> its Image, measured and passed
  async function cutImages(sheet) {
    const uses = []; // [style, property, images, url( count]
    const walk = (rules) => {
      for (const r of rules) {
        if (r.style) {
          for (const name of Array.from(r.style)) {
            const v = r.style.getPropertyValue(name);
            uses.push([r.style, name, urlsOf(v), v.split('url(').length - 1]);
          }
        }
        if (r.cssRules) walk(r.cssRules);
      }
    };
    walk(sheet.cssRules);
    const images = [...new Set(uses.flatMap(([, , urls]) => urls.filter((u) => u !== null)))].slice(0, imagesMax);
    const sizeOf = (url) => new Promise((done) => {
      const img = new Image();
      img.onload = () => done([img.naturalWidth, img.naturalHeight, img]);
      img.onerror = () => done([Infinity, Infinity]);
      img.src = url;
    });
    const sizes = await Promise.all(images.map(sizeOf));
    const fits = new Set(images.filter((_, i) => sizes[i][0] <= imageMax && sizes[i][1] <= imageMax));
    images.forEach((url, i) => fits.has(url) && pictures.set(url, sizes[i][2]));
    for (const [style, name, urls, n] of uses) if (urls.length !== n || !urls.every((u) => fits.has(u))) style.removeProperty(name);
  }

  // checked is a file's sheet, cut down and its images measured, made
  // once each load (null for none, or for a css that fails).
  const checked = new WeakMap();
  const done = new WeakMap(); // the sheets already checked
  function sheetOf(theme) {
    if (!checked.has(theme)) {
      checked.set(theme, (async () => {
        if (!theme.css || tooNested(theme.css)) return null;
        const sheet = new CSSStyleSheet();
        try {
          sheet.replaceSync(theme.css);
          cutRules(sheet, pageAnimations());
          await cutImages(sheet);
          return sheet;
        } catch {
          return null;
        }
      })().then((sheet) => {
        done.set(theme, sheet);
        return sheet;
      }));
    }
    return checked.get(theme);
  }
  // adopt puts sheet in place of the one adopted before; one the page
  // cannot adopt leaves none.
  let adopted = null;
  function adopt(sheet) {
    if (sheet === adopted) return;
    const others = document.adoptedStyleSheets.filter((s) => s !== adopted);
    try {
      document.adoptedStyleSheets = [...others, ...(sheet ? [sheet] : [])];
      adopted = sheet;
    } catch {
      document.adoptedStyleSheets = others;
      adopted = null;
    }
    keepRoom();
  }
  // drawnOf is which pixels of a kept image draw (an alpha above 0), read
  // once on a canvas; null for an image the canvas cannot read.
  const drawn = new Map();
  function drawnOf(url) {
    if (!drawn.has(url)) {
      let mask = null;
      try {
        const img = pictures.get(url);
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const g = canvas.getContext('2d');
        g.drawImage(img, 0, 0);
        const rgba = g.getImageData(0, 0, canvas.width, canvas.height).data;
        mask = { w: canvas.width, h: canvas.height, alpha: rgba.filter((_, i) => i % 4 === 3) };
      } catch {}
      drawn.set(url, mask);
    }
    return drawn.get(url);
  }
  // emptyOver is how many px from the top of a w x h box a pose of a
  // picture draws nothing: its image mask, each pixel [sx, sy] px, placed
  // at [x, y] in the box. h for a pose that draws nothing in the box.
  function emptyOver(mask, [sx, sy], [x, y], w, h) {
    const x0 = Math.max(0, Math.floor(-x / sx));
    const x1 = Math.min(mask.w, Math.ceil((w - x) / sx));
    const y1 = Math.min(mask.h, Math.ceil((h - y) / sy));
    for (let iy = Math.max(0, Math.floor(-y / sy)); iy < y1; iy++) {
      for (let ix = x0; ix < x1; ix++) if (mask.alpha[iy * mask.w + ix]) return Math.max(0, y + iy * sy);
    }
    return h;
  }
  // pxPair reads a background-position or background-size of two px
  // lengths (0% is 0 px); null for any other form.
  const pxPair = (v) => {
    const at = v.split(' ').map((n) => (n === '0%' ? 0 : /^-?[\d.]+px$/.test(n) ? parseFloat(n) : NaN));
    return at.length === 2 && at.every(Number.isFinite) ? at : null;
  };
  // posesOf is every background-position the adopted sheet names, in a
  // rule or a keyframe: the poses a sprite may show. null when one is in
  // a form pxPair does not read.
  function posesOf(sheet) {
    const poses = [];
    const walk = (rules) => {
      for (const r of rules) {
        const v = r.style?.getPropertyValue('background-position');
        if (v) poses.push(pxPair(v));
        if (r.cssRules) walk(r.cssRules);
      }
    };
    walk(sheet.cssRules);
    return poses.every((at) => at) ? poses : null;
  }
  // keepRoom gives the thread's box the room its picture needs (page.css,
  // --decor-room): how far the adopted sheet's ::before and ::after draw
  // over the box's top edge as they rest, decorHeight at most, and none
  // when it draws none. What a picture draws is read from its pixels: a
  // sprite's frame holds every pose, and the rows it leaves empty over
  // the resting one are no room to keep. The resting pose is the one the
  // sheet's rules give before any animation, read from a twin of the lane
  // that is never shown, so nothing runs on it and the room does not
  // change as the picture moves. --decor-over is how much higher the
  // tallest pose the sheet names draws: the band is the room and at most
  // the fade more (page.css), so a taller pose stands over the fade and
  // one an animation or a state of the page lifts higher is clipped
  // there and never lies over a message. A picture is read when it is
  // one kept image, not repeated, sized and placed in px over no colour,
  // neither turned nor flipped or moved up or down; any other keeps the
  // room of its box (reach). The measure needs the box laid out, so it
  // is taken again whenever the box changes size, as when it first shows.
  // The stream keeps its place as for any change of its height: what was
  // at its bottom edge stays there (page.js, its ResizeObserver).
  const shell = document.getElementById('box-shell');
  const lane = shell.querySelector(decorHost);
  const twin = lane.cloneNode(false);
  twin.hidden = true;
  lane.after(twin);
  // reach is how far a pseudo-element of the lane draws over the box's
  // top edge: [as it rests, in its tallest pose].
  function reach(pseudo) {
    const s = getComputedStyle(lane, pseudo);
    if (s.content === 'none') return [0, 0];
    const over = -parseFloat(s.top) || 0;
    const rest = getComputedStyle(twin, pseudo);
    const [url, ...more] = urlsOf(rest.backgroundImage);
    const mask = url && !more.length && rest.backgroundImage.startsWith('url(') && drawnOf(url);
    const still = rest.rotate === 'none' && (rest.scale === 'none' || rest.scale.split(' ')[1] === '1') && [undefined, '0px'].includes(rest.translate.split(' ')[1]);
    const at = pxPair(rest.backgroundPosition);
    if (!mask || !still || !at || rest.backgroundRepeat !== 'no-repeat' || rest.backgroundColor !== 'rgba(0, 0, 0, 0)') return [over, over];
    const size = rest.backgroundSize === 'auto' ? [mask.w, mask.h] : pxPair(rest.backgroundSize);
    if (!size) return [over, over];
    const [w, h] = [parseFloat(s.width), parseFloat(s.height)];
    const empty = (pose) => emptyOver(mask, [size[0] / mask.w, size[1] / mask.h], pose, w, h);
    if (empty(at) >= h) return [over, over];
    const poses = adopted && posesOf(adopted);
    return [over - empty(at), over - (poses ? Math.min(...[at, ...poses].map(empty)) : 0)];
  }
  function keepRoom() {
    const reaches = ['::before', '::after'].map(reach);
    const [room, tall] = [0, 1].map((i) => Math.min(decorHeight, Math.ceil(Math.max(0, ...reaches.map((r) => r[i])))));
    if (room) root.style.setProperty('--decor-room', `${room}px`);
    else root.style.removeProperty('--decor-room');
    if (tall > room) root.style.setProperty('--decor-over', `${tall - room}px`);
    else root.style.removeProperty('--decor-over');
  }
  new ResizeObserver(keepRoom).observe(shell);
  // applyCSS shows theme's decoration: at once when its sheet was checked
  // before, else once it is, if the theme is still the one shown.
  function applyCSS(theme) {
    if (done.has(theme)) return adopt(done.get(theme));
    adopt(null);
    sheetOf(theme).then((sheet) => shown() === theme && adopt(sheet));
  }

  // The hook for "the agent works", after every batch of parts: on the
  // lane's mark, an element no press lands on.
  const working = document.querySelector('#box-shell .decor-mark');
  slk.marks.push({
    clear() {},
    apply() {
      const on = !!(slk.threadState?.working() || slk.session?.working());
      if (working.hasAttribute('data-agent-working') !== on) working.toggleAttribute('data-agent-working', on);
    },
  });

  // builtin is the t3 look's value of each variable in appearance, read
  // once for each list of names from an element of its own that the t3
  // look's tokens apply to.
  const builtinOf = {};
  function builtin(appearance) {
    if (builtinOf[appearance]?.names === names) return builtinOf[appearance].values;
    const probe = document.createElement('div');
    probe.hidden = true;
    probe.dataset.look = 't3';
    probe.dataset.theme = appearance;
    root.append(probe);
    const style = getComputedStyle(probe);
    const values = Object.fromEntries(names.map((n) => [n, style.getPropertyValue(n).trim()]));
    probe.remove();
    builtinOf[appearance] = { names, values };
    return values;
  }

  // shown is the theme the page shows: the chosen one when it exists,
  // else Default.
  function shown() {
    return all().find((t) => t.id === chosenID) || sheet;
  }

  // paint puts theme's colours for appearance on el: its data-theme
  // names the appearance, which gives it the stylesheet's tokens, and the
  // theme's own colours go over them. The root is painted with it, and
  // so is each picture of a theme in the picker (an element with
  // data-look="t3"), so a picture is drawn by the values the page would
  // get.
  function paint(el, theme, appearance) {
    el.dataset.theme = appearance;
    for (const n of names) el.style.removeProperty(n);
    el.style.removeProperty('color-scheme');
    const vars = varsOf(theme, appearance);
    if (!vars) return;
    const fill = builtin(appearance);
    for (const n of names) {
      const v = vars[n];
      el.style.setProperty(n, v && CSS.supports('color', v) ? v : fill[n]);
    }
    el.style.setProperty('color-scheme', appearance);
  }

  function apply() {
    if (!read && chosenID !== sheet.id) return; // as slk served it (first-paint.css)
    const theme = shown();
    const appearance = appearanceOf(theme);
    applyCSS(theme);
    paint(root, theme, appearance);
  }

  // load asks slk for the themes, and shows the chosen one as slk gives
  // it now.
  async function load() {
    const res = await fetch('themes', { cache: 'no-store' }).catch(() => null);
    const got = res?.ok ? await res.json().catch(() => null) : null;
    if (!got) return false;
    // A file that reads as it did keeps its object, and with it its
    // checked sheet: the page asks each time its window gets the focus,
    // and a picture taken out and put back each time would blink.
    const was = new Map(files.map((t) => [t.id, t]));
    const same = (a, b) => !!a && JSON.stringify(a) === JSON.stringify(b);
    ({ skipped, names, saved } = got);
    folder = got.folder || '';
    maxFileKB = got.maxFileKB || 0;
    files = got.themes.map((t) => (same(was.get(t.id), t) ? was.get(t.id) : t));
    palettes = got.builtin.map((p) => ({ ...p, both: true }));
    read = true;
    apply();
    return true;
  }

  apply();
  const loaded = load();
  system.addEventListener('change', apply);

  slk.themes = {
    // builtin and custom are the themes the picker shows, skipped the
    // files slk does not offer, saved its own folder and folder the
    // other one it reads.
    builtin: builtins,
    custom: () => files,
    skipped: () => skipped,
    saved: () => saved,
    folder: () => folder,
    maxFileKB: () => maxFileKB,
    chosen: () => chosenID,
    // shown is the theme the page shows now, and show shows it again:
    // the Mode changed (settings.js).
    shown,
    show: apply,
    // choose shows the theme id from now on. Settings keeps the choice.
    choose(id) {
      chosenID = id;
      root.dataset.themeId = id;
      apply();
    },
    // add shows the file's theme slk just saved, in its place among
    // the files, and drop takes out the file at path slk just deleted:
    // what the next read will say, shown in the commit that settles the
    // request (settings.js).
    add(theme) {
      files = [...files.filter((t) => t.id !== theme.id), theme].sort((a, b) => (a.id < b.id ? -1 : 1));
    },
    drop(path) {
      files = files.filter((t) => t.path !== path);
      skipped = skipped.filter((k) => k.path !== path);
      apply();
    },
    // load reads the themes again; loaded settles once they were read
    // for the first time.
    load,
    loaded,
    appearanceOf,
    paint,
  };
})();

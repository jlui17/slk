// The page's themes: the built-in Light and Dark, then the reader's theme
// files (T3 Code's format, read by slk from its page-themes folder:
// pagethemes.go), in name order. Ctrl+Y steps to the next one and names
// it in the key line. The root's data-theme is "light" or "dark", the
// built-in's or the file's appearance; a file's colours sit on the root
// as custom properties, set with the CSSOM, never as style text, and
// only values slk checked are colours. A variable the file gives no
// colour for takes the built-in t3 look's value of the file's
// appearance, in either look, so a light file over the slk look's dark
// palette leaves no dark gap.
//
// Without a stored choice the theme follows the system's setting; a
// built-in equal to the system's is no choice. The choice is kept by id
// in a cookie, as look-t3.js keeps the look; an id no file has any more
// shows the system's built-in, and the cookie stays, so the file shows
// again if it comes back. slk reads the folder when the page loads, so a
// new file shows after a reload.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;
  const themeKey = 'slk.page.theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const builtins = [
    { id: 'light', name: 'Light', appearance: 'light' },
    { id: 'dark', name: 'Dark', appearance: 'dark' },
  ];
  let files = []; // the theme files slk offers, as GET themes gave them
  let names = []; // every variable a file may set

  // kept is the choice for a browser that refuses the cookie: it holds
  // for the visit.
  let kept = null;
  const stored = () => {
    try {
      return document.cookie.split('; ').find((c) => c.startsWith(themeKey + '='))?.slice(themeKey.length + 1) || null;
    } catch {
      return kept;
    }
  };
  // store keeps id for 400 days (Chrome's longest), or forgets it.
  const store = (id) => {
    kept = id;
    try {
      document.cookie = `${themeKey}=${id ?? ''}; path=/; max-age=${id === null ? 0 : 400 * 86400}; samesite=strict`;
    } catch {}
  };
  const systemTheme = () => (system.matches ? 'dark' : 'light');
  const all = () => [...builtins, ...files];

  // builtin is the t3 look's value of each variable in appearance, read
  // from an element of its own that the t3 look's tokens apply to.
  function builtin(appearance) {
    const probe = document.createElement('div');
    probe.hidden = true;
    probe.dataset.look = 't3';
    probe.dataset.theme = appearance;
    root.append(probe);
    const style = getComputedStyle(probe);
    const out = Object.fromEntries(names.map((n) => [n, style.getPropertyValue(n).trim()]));
    probe.remove();
    return out;
  }

  // shown is the theme the page shows: the stored one when it exists,
  // else the system's built-in.
  function shown() {
    const id = stored();
    return all().find((t) => t.id === id) || builtins.find((t) => t.id === systemTheme());
  }

  function apply() {
    const theme = shown();
    root.dataset.theme = theme.appearance;
    for (const n of names) root.style.removeProperty(n);
    root.style.removeProperty('color-scheme');
    if (!theme.vars) return;
    const fill = builtin(theme.appearance);
    for (const n of names) {
      const v = theme.vars[n];
      root.style.setProperty(n, v && CSS.supports('color', v) ? v : fill[n]);
    }
    root.style.setProperty('color-scheme', theme.appearance);
  }

  function nextTheme() {
    const list = all();
    const next = list[(list.indexOf(shown()) + 1) % list.length];
    store(builtins.includes(next) && next.id === systemTheme() ? null : next.id);
    apply();
    slk.toast(`Theme: ${next.name}.`);
  }

  // skippedLine names the first namedMax of the files slk skipped, each
  // name cut to nameMax, and counts the rest: the line has a bound
  // whatever the folder holds (the key line fits it a word at a time).
  const namedMax = 3;
  const nameMax = 40;
  function skippedLine(skipped) {
    const cut = (f) => (f.length > nameMax ? `${f.slice(0, nameMax - 1)}…` : f);
    const said = skipped.slice(0, namedMax).map((s) => (s.file ? `${cut(s.file)}: ${s.why}` : s.why));
    if (skipped.length > namedMax) said.push(`And ${skipped.length - namedMax} more.`);
    return `Theme ${skipped.length === 1 ? 'file' : 'files'} skipped. ${said.join(' ')}`;
  }

  // load asks slk for the theme files; a file it skipped is named in
  // the key line with why, once each load.
  async function load() {
    const res = await fetch('themes', { cache: 'no-store' }).catch(() => null);
    const got = res?.ok ? await res.json().catch(() => null) : null;
    if (!got) return;
    files = got.themes;
    names = got.names;
    apply();
    if (got.skipped.length) slk.toast(skippedLine(got.skipped), 'failed');
  }

  apply();
  load();
  system.addEventListener('change', apply);
  // Another tab of the page, or of a page slk served before, may have
  // switched: the page takes the kept choice again when it comes back.
  addEventListener('focus', (e) => e.target === window && apply());

  slk.key('Ctrl+Y', nextTheme, { label: 'Next theme: light, dark, your theme files', group: 'Look' });
})();

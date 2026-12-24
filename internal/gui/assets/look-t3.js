// The page's two looks. The root's data-look is "t3" (look-t3.css) or
// "slk" (the page's first look); Ctrl+E switches it. The choice is kept
// in a cookie where the browser allows it, and the page works the same
// without it. A cookie, not localStorage: slk's page server takes a free
// port each time slk starts, and the browser keeps localStorage per
// port, a cookie per host. It holds the one word only, is never read by
// the server, and works on a host that is not a secure context (plain
// http). Light, dark and the theme files are themes.js's.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;
  const lookKey = 'slk.page.look';

  const stored = (k) => {
    try {
      return document.cookie.split('; ').find((c) => c.startsWith(k + '='))?.slice(k.length + 1) ?? null;
    } catch {
      return null;
    }
  };
  // store keeps v under k for 400 days (Chrome's longest), or forgets k.
  const store = (k, v) => {
    try {
      document.cookie = `${k}=${v ?? ''}; path=/; max-age=${v === null ? 0 : 400 * 86400}; samesite=strict`;
    } catch {}
  };

  // Without a stored choice the look is index.html's (t3 on this branch).
  function apply() {
    const look = stored(lookKey);
    if (look === 't3' || look === 'slk') root.dataset.look = look;
  }

  function switchLook() {
    const next = root.dataset.look === 'slk' ? 't3' : 'slk';
    root.dataset.look = next;
    store(lookKey, next);
  }

  apply();
  // Another tab of the page, or of a page slk served before, may have
  // switched: the page takes the kept choice again when it comes back.
  addEventListener('focus', (e) => e.target === window && apply());

  slk.key('Ctrl+E', switchLook, { label: 'Switch look', inActions: () => `Switch to the ${root.dataset.look === 'slk' ? 'T3' : 'slk'} look`, group: 'Look' });
})();

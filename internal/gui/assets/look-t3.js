// The page's two looks. The root's data-look is "t3" (look-t3.css) or
// "slk" (the page's first look); Ctrl+E switches it, and so does the
// Look row of Settings. Which one is a setting (page.look,
// internal/settings): slk writes it on the root as it serves the page,
// and settings.js keeps a change and shows another page's. Light, dark
// and the themes are themes.js's.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const root = document.documentElement;

  function switchLook() {
    slk.settings.set('page.look', root.dataset.look === 'slk' ? 't3' : 'slk');
  }

  slk.key('Ctrl+E', switchLook, { label: 'Switch look', inActions: () => `Switch to the ${root.dataset.look === 'slk' ? 'T3' : 'slk'} look`, group: 'Look' });
})();

// paint/held.mjs: holds back the page's word that a change is on screen
// (page.js, whenShown), so a check can send an input while a paint is
// surely owed, and lets it go.
//
// The page takes that word from the element timing entry of a marker
// (.shown-mark) it puts in with the change; a marker that does not paint
// gives no entry, and a stamp waiting on it stays pending. So hold hides
// the markers, by a constructed style sheet (the page's style-src is
// 'self', which a constructed sheet does not need), and holds the frames'
// callbacks, the clock where the browser has no element timing. The
// change itself still paints. release takes the sheet away again, which
// leaves nothing behind, and runs the held callbacks: the markers paint
// and their stamps come at a frame after the release, later than the
// change's own paint, on the side that holds more. It gives the page's
// clock at the release. owed says whether a paint is owed now
// (slk.seenPaint gives a promise while it is).
export function paintHeld(js) {
  return {
    hold: () => js(`(() => {
      if (window.__paintHeld) return 0;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('html > .shown-mark { visibility: hidden !important; }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      const h = (window.__paintHeld = { sheet, frames: [], own: window.requestAnimationFrame });
      window.requestAnimationFrame = (f) => (h.frames.push(f), 0);
      return 0;
    })()`),
    release: () => js(`(() => {
      const h = window.__paintHeld;
      if (!h) return performance.now();
      window.__paintHeld = null;
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== h.sheet);
      window.requestAnimationFrame = h.own;
      for (const f of h.frames) requestAnimationFrame(f);
      return performance.now();
    })()`),
    owed: () => js('!!slk.seenPaint()'),
  };
}

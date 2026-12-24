// The log of the click guard's measures that pointer.mjs and
// pointer-cost.mjs read (page.js, "A click on what the reader aimed at").
//
// The test keeps a log of each measure, its frame (the document's
// timeline time, the same for every task of a frame), its time, the
// causes the page asked for it with, and what the test itself heard
// since the measure before, through wrappers of measure and
// measureSoon, the page unchanged: page.js is a classic script, so its
// functions are the window's and it calls them by name. A cause goes to
// the measure measureSoon asks for, so the wrapper adds it after the
// call: a measure the call makes at once (the measure due, in his act)
// takes the causes before. What the test hears, with listeners and a
// MutationObserver of its own: a scroll event (on the document, in
// capture: every scroller's); the pointer coming onto another message
// of a stream or leaving a stream, the two events on which select.js
// calls slk.hisHover (its mouseover finds another message under the
// pointer than the one it holds; its mouseleave of the stream); a
// mutation of the document, its records taken at each measure, so one
// the page's observer saw first is not counted late; and the page
// events the page measures at (load, transitionend, animationend,
// resize, the fonts' loadingdone), whose listeners in the page hold
// measureSoon itself, so the test adds each as a cause too.
// watchMeasures says whether it could wrap the two (false when page.js no
// longer calls them as the window's functions); the page then holds
// __measureTake, which gives the log and empties it, and __measureUnwatch.
export const watchMeasures = (js) =>
  js(`(() => {
    if (typeof measure !== 'function' || typeof measureSoon !== 'function') return false;
    let log = [];
    let due = [];
    let heard = new Set();
    const soon = measureSoon;
    const take = measure;
    measureSoon = function (cause) {
      const r = soon.apply(this, arguments);
      due.push(typeof cause === 'string' ? cause : cause?.type || 'change');
      return r;
    };
    const seen = new MutationObserver(() => heard.add('mutation'));
    seen.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    measure = function () {
      if (seen.takeRecords().length) heard.add('mutation');
      const ms = slk.clickGuardCost().ms;
      const r = take.apply(this, arguments);
      log.push({ frame: document.timeline.currentTime, at: Math.round(performance.now()), ms: slk.clickGuardCost().ms - ms, causes: due, heard: [...heard], boxes: measured.length });
      due = [];
      heard = new Set();
      return r;
    };
    let hovered = null;
    const over = (e) => {
      if (!e.target.closest?.('.stream-in')) return;
      const m = e.target.closest('article.msg');
      if (m !== hovered) heard.add('his-hover');
      hovered = m;
    };
    const leave = (e) => {
      if (!e.target.matches?.('.stream-in')) return;
      hovered = null;
      heard.add('his-hover');
    };
    const hear = (e) => heard.add(e.type);
    // The page's listeners for these hold measureSoon itself, not the
    // wrapper: the event is the cause, and heard.
    const pageEvent = (e) => {
      due.push(e.type);
      heard.add(e.type);
    };
    document.addEventListener('scroll', hear, { capture: true, passive: true });
    document.addEventListener('mouseover', over, { capture: true, passive: true });
    document.addEventListener('mouseleave', leave, { capture: true, passive: true });
    document.addEventListener('load', pageEvent, { capture: true, passive: true });
    for (const type of ['transitionend', 'animationend']) addEventListener(type, pageEvent, { capture: true, passive: true });
    addEventListener('resize', pageEvent);
    document.fonts?.addEventListener('loadingdone', pageEvent);
    window.__measureTake = () => {
      const was = log;
      log = [];
      return was;
    };
    window.__measureUnwatch = () => {
      measureSoon = soon;
      measure = take;
      seen.disconnect();
      document.removeEventListener('scroll', hear, { capture: true });
      document.removeEventListener('mouseover', over, { capture: true });
      document.removeEventListener('mouseleave', leave, { capture: true });
      document.removeEventListener('load', pageEvent, { capture: true });
      for (const type of ['transitionend', 'animationend']) removeEventListener(type, pageEvent, { capture: true });
      removeEventListener('resize', pageEvent);
      document.fonts?.removeEventListener('loadingdone', pageEvent);
    };
    return true;
  })()`);

// The causes measureSoon is given (docs/fork.md, its callers), each
// with what the test must have heard since the measure before for it:
// his scroll, a scroll event; the bar following his pointer, the
// pointer onto another message or out of the stream; a change, a
// mutation, a scroll event (the page's scroll listener asks with no
// cause for a scroll that was not his) or a page event; a page event,
// itself. A measure with no cause, or with a cause the test heard
// nothing for, is unnamed: a measure the page makes with no reason
// (one it keeps making after his scroll ended) names a cause it has no
// event for.
const pageEvents = ['load', 'transitionend', 'animationend', 'resize', 'loadingdone'];
const proof = { 'his-scroll': ['scroll'], 'his-hover': ['his-hover'], change: ['mutation', 'scroll', ...pageEvents], ...Object.fromEntries(pageEvents.map((e) => [e, [e]])) };
export const unproved = (m) => !m.causes.length || m.causes.some((c) => !proof[c]?.some((e) => m.heard.includes(e)));

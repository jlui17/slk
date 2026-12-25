// Looking: the page tells slk what someone is looking at, so reading here
// counts as reading in slk. slk marks read what arrives in the
// conversation and the thread it shows while someone can see them; with
// the keyboard in this pane its terminal has no focus, so this report
// stands in for it. The page marks nothing itself: slk's rule decides.
//
// Someone is looking while the page is visible and the reader's key,
// click, wheel or mouse came within lookIdle, with no blur since.
// terminal-browser may report visibility and focus unlike a browser
// window (document.hasFocus() is not trusted): input is what proves a
// reader, and a blur or a hidden page, when the browser reports one,
// ends the look at once. After a blur only a focus, a click or a key
// counts: a mouse passing over the page, or a wheel, on its way to
// another app is not a reader coming back. Each column counts while its
// place is shown, its newest message is on screen and no shade (Jump,
// All keys) covers it. No report, or none renewed within slk's
// pageLookLasts, means nobody is looking.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  const lookIdle = 60_000; // ms of no input after which nobody is looking
  const lookBeat = 15_000; // ms between reports while someone is looking
  const page = newID();
  let input = -Infinity; // performance.now() of the reader's last input
  let away = false; // the window blurred or hid, and no focus, click or key since
  let sent = null; // the last report's key, null before the first
  let sentAt = 0;

  // What covers the columns: the shades and the image viewer, made by
  // scripts that load before and after this one. All rules and a rule's
  // dialog join the page as they first open, and are heard from then on.
  const SHADES = '.jump-shade, .palette-shade, .marks-shade, .forward-shade, .people-shade, .app-shade, .allkeys, .viewer';
  let shades = [];

  // atNewest is whether stream shows its newest message: the bottom of
  // its last shown message is on screen. Not the end of the scroll: a
  // message's bar drawn half below the newest one (select.js) makes room
  // to scroll that holds no message, and the reader at the newest is no
  // less there.
  const atNewest = (s) => {
    if (!s.clientHeight) return false;
    const msgs = s.querySelectorAll('article.msg');
    let i = msgs.length - 1;
    while (i >= 0 && !msgs[i].getClientRects().length) i--;
    if (i < 0) return s.scrollTop + s.clientHeight >= s.scrollHeight - 4;
    return msgs[i].getBoundingClientRect().bottom <= s.getBoundingClientRect().bottom + 4;
  };

  // seen is the places (a column's data-thread) whose newest message is
  // on screen to someone, and the workspace they are in.
  function seen() {
    const looking = document.visibilityState === 'visible' && performance.now() - input < lookIdle;
    const out = { team: '', seen: [] };
    if (!looking || shades.some((el) => !el.hidden)) return out;
    for (const [col, s] of [[channel, chanStream], [thread, stream]]) {
      const root = col.firstElementChild?.dataset;
      if (!root?.team || !root.thread || !atNewest(s)) continue;
      out.team = root.team;
      out.seen.push(root.thread);
    }
    return out;
  }

  // report tells slk when what is seen changes, and again every lookBeat
  // while anything is.
  function report() {
    const now = seen();
    const key = JSON.stringify(now);
    const beat = now.seen.length > 0 && performance.now() - sentAt >= lookBeat;
    if (key === sent && !beat) return;
    sent = key;
    sentAt = performance.now();
    slk.post({ type: 'look', id: newID(), team: now.team, channel: '', thread: '', message: '', page, seen: now.seen });
  }

  const touched = () => {
    const idle = performance.now() - input >= lookIdle;
    input = performance.now();
    away = false;
    if (idle) report();
  };
  const left = () => {
    input = -Infinity;
    away = true;
    report();
  };
  for (const type of ['keydown', 'pointerdown']) addEventListener(type, touched, { capture: true, passive: true });
  for (const type of ['pointermove', 'wheel']) addEventListener(type, () => away || touched(), { capture: true, passive: true });
  // The window's own focus and blur: a field's do not bubble up here.
  addEventListener('focus', (e) => e.target === window && touched());
  addEventListener('blur', (e) => e.target === window && left());
  // A resize: after the frame's classes follow the new width (a column
  // hidden or shown), which happens after this event.
  addEventListener('resize', () => requestAnimationFrame(report));
  // A shade opened or closed (All keys takes every key before this script
  // hears it). One that opens where a shade already stood (a row of the
  // command palette that opens a dialog) comes whole: the fade of its
  // dimming (its ::before, motion.css) is ended here, before a frame is
  // drawn, so the page behind is never lighter than under a shade.
  let shaded = false; // a shade stood when the shades last changed
  const hear = (el) => shown.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  const shown = new MutationObserver((changes) => {
    let heard = false; // a shade or the frame changed, not only what else the body holds
    for (const { type, target, addedNodes } of changes) {
      const came = [...addedNodes].filter((el) => el.nodeType === 1 && el.matches(SHADES) && !shades.includes(el));
      for (const el of came) {
        shades.push(el);
        hear(el);
      }
      if (type === 'childList' && !came.length) continue;
      heard = true;
      for (const el of type === 'childList' ? came : [target]) {
        if (!shaded || el.hidden || !shades.includes(el)) continue;
        void getComputedStyle(el, '::before').opacity; // its first style, from which its fade starts
        for (const fade of el.getAnimations({ subtree: true })) if (fade instanceof CSSTransition && fade.effect.target === el) fade.finish();
      }
    }
    if (!heard) return;
    shaded = shades.some((el) => !el.hidden);
    report();
  });
  document.addEventListener('DOMContentLoaded', () => {
    shades = [...document.querySelectorAll(SHADES)];
    shades.forEach(hear);
    shown.observe(document.body, { childList: true });
    // P1.5: a narrow window shows the keyboard's column, named by the
    // frame's data-room (picker.js), which changes after a batch of parts.
    shown.observe(frameEl, { attributes: true, attributeFilter: ['data-room'] });
  });
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? touched() : left()));
  for (const s of [chanStream, stream]) s.addEventListener('scroll', report, { passive: true });
  // After every batch of parts: a message came in, or the page shows
  // another conversation or thread.
  slk.marks.push({ clear() {}, apply: () => queueMicrotask(report) });
  // The heartbeat, and the end of a look when input stops.
  setInterval(report, 5_000);
  // A page that goes away says so at once.
  addEventListener('pagehide', () => {
    slk.post({ type: 'look', id: newID(), team: '', channel: '', thread: '', message: '', page, seen: [] }, { keepalive: true });
  });
})();

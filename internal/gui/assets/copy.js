// The page's copies reach the browser's clipboard. slk copies through a
// terminal's clipboard, and slk gui has none, so slk gives the page what
// it copied (an outcome's data-copied) and the page writes it with the
// Clipboard API, on the page's secure address (localhost, or slk gui's
// t3slack.localhost). Chrome takes a write only inside the reader's
// press, for about 5 s after it, and slk's answer (Slack's link) may come
// later: so the write starts in his press,
// with the text a promise that slk's answer keeps, and Chrome waits for
// it. When the browser refuses (the page not focused, the permission
// denied) the page says so, never "Copied", and offers the text in the
// key line: a click on it writes it again inside that click, and selects
// all of it for ⌘C should the browser refuse again. The key line takes
// no mousedown (page.js), so the click selects it, not the browser.
//
//   slk.copy(text)  puts text, a string or a promise of one, on the
//                   clipboard; call it in the reader's press, before any
//                   await. Resolves to '' once text is on the clipboard,
//                   else to the browser's reason, with the text offered;
//                   to null when the promise of the text rejected (slk
//                   copied nothing; the caller says why).
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // The offer holds nothing while it is hidden: the key line's words are
  // only what it shows.
  const offer = document.createElement('span');
  offer.className = 'copy-offer';
  offer.hidden = true;
  const offered = () => offer.querySelector('.copy-offer-text');
  function show(t) {
    offer.innerHTML = '<span class="copy-offer-why">Not copied. Click it to copy:</span><code class="copy-offer-text"></code>'
      + '<button type="button" class="copy-offer-close" aria-label="Close" title="Close">×</button>';
    offered().textContent = t;
    offered().title = t;
    offer.hidden = false;
  }
  function hide() {
    offer.hidden = true;
    offer.replaceChildren();
  }
  offer.addEventListener('click', async (e) => {
    if (e.target.closest('.copy-offer-close')) return hide();
    if (!e.target.closest('.copy-offer-text')) return;
    const why = await slk.copy(offered().textContent);
    if (!why) return slk.toast('Copied', 'done');
    getSelection().selectAllChildren(offered());
    slk.toast(`The browser refused again (${why}). The text is selected: press ⌘C.`, 'refused');
  });
  // His own copy of it (⌘C) is the copy the browser refused. The offer
  // goes once the browser has copied the selection, which it shows.
  offer.addEventListener('copy', () => {
    setTimeout(() => {
      hide();
      slk.toast('Copied', 'done');
    });
  });
  document.getElementById('keyline-right').prepend(offer);

  slk.copy = async (s) => {
    const kept = Promise.resolve(s);
    kept.catch(() => {});
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': kept.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      hide();
      return '';
    } catch (e) {
      const t = await kept.catch(() => null);
      if (t === null) return null;
      show(t);
      return navigator.clipboard ? e.message.replace(/^Failed to execute '\w+' on '\w+': /, '').replace(/\.$/, '') : 'the browser gives this page no clipboard';
    }
  };
})();

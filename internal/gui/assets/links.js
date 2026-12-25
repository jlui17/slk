// Links to Slack. A plain click on a link to one of this workspace's
// conversations, messages or threads goes to slk, which moves there as a
// click on the same link in slk's terminal does, and the page follows
// slk. Every other link opens as any link on the page does, in a new
// tab, and so does a click with a modifier or the middle button.
//
// Its names stay inside it: every script shares one global scope.
(() => {
  // domains is the active workspace's Slack subdomains, from the links
  // part.
  let domains = [];
  slk.part('links', (html) => {
    domains = (html.firstElementChild?.dataset.domains || '').split(' ').filter(Boolean);
  });

  // slkOpens says whether slk opens href itself: a link to a conversation
  // or a message (slackurl.ParseChannel and slackurl.Parse) on one of the
  // workspace's subdomains.
  function slkOpens(href) {
    let u;
    try {
      u = new URL(href);
    } catch {
      return false;
    }
    const sub = u.hostname.endsWith('.slack.com') ? u.hostname.slice(0, -'.slack.com'.length) : '';
    return u.protocol === 'https:' && domains.includes(sub) && /^\/archives\/[A-Z0-9]+(\/p\d{11,}|\/?)$/.test(u.pathname);
  }

  // openLink opens href from msg: slk opens a link to the workspace's
  // conversations, and the browser any other, in a new tab.
  slk.openLink = (href, msg) => {
    if (slkOpens(href)) {
      slk.act({ name: 'open-link', label: 'Open', what: 'the link' }, msg, { url: href });
      return;
    }
    const a = document.createElement('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.click();
  };

  for (const col of document.querySelectorAll('.stream-in')) col.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    const el = a?.closest('article.msg');
    if (!el || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = a.getAttribute('href');
    if (!slkOpens(href)) return;
    e.preventDefault();
    slk.openLink(href, slk.message(el));
  });
})();

// Landing: a message an action of the page's moved slk to (a pin,
// pins.js; a search match, searchhere.js; a Slack link, moves.js) is selected on the page once
// the page shows it, in the column it shows in, and the keyboard goes
// there. The landing part names it; each landing is selected once, and
// one the page has not shown within 15 s, or one the reader went on from
// (a key or a press since the page asked), is let go. What the page loads
// with is not a landing of its own, so a reload selects nothing.
(() => {
  let seen = null; // the last landing's gen, null until the first part
  let want = null; // { id, place, until, since }
  // A landing answers the page's last pin opened, search step or Slack
  // link, as slk lands for its last: since is that request's token.
  const asks = ['pins-open', 'search-here', 'search-step', 'open-slack-link'];
  for (const t of asks) slk.pageLands.add(t);
  const late = slk.late('landing', { asks });

  slk.part('landing', (html) => {
    const d = html.firstElementChild?.dataset;
    const gen = d?.gen || '';
    if (seen !== null && gen && gen !== seen) {
      const thread = d.place.split('/')[1];
      want = { id: (thread ? 'm-' : 'c-') + d.ts, place: d.place, until: Date.now() + 15000, since: late.since() };
    }
    seen = gen;
  });

  // Every batch of parts ends in the marks: the message may have come in
  // with this one.
  slk.marks.push({
    clear() {},
    apply() {
      if (!want) return;
      // The reader's own key or press since the ask lets it go: the
      // selection is theirs (slk.may).
      if (Date.now() > want.until || !slk.may(want.since)) {
        want = null;
        return;
      }
      const el = document.getElementById(want.id);
      if (!el || slk.place(el) !== want.place) return;
      // A message of the conversation, which the thread view hides: the
      // Slack view shows it (unpinned.js), and its redraw of the marks
      // lands this one.
      if (!el.getClientRects().length && want.id.startsWith('c-')) slk.threadFull?.toSlack(want.since);
      if (!want || !el.getClientRects().length) return;
      const since = want.since;
      want = null;
      select(el, since);
      slk.ownScroll(el, (e) => e.scrollIntoView({ block: 'center' }));
    },
  });
})();

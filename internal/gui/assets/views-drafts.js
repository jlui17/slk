// The Drafts view (views.js): the workspace's drafts, as slk's Drafts view
// lists them. Enter or a click opens a draft's conversation or thread with
// the draft in slk's box, as Enter does in slk's view, and the page
// follows. d asks under the draft, as slk asks before it deletes one, and
// deletes it on yes.
(slk.viewDefs ||= []).push({
  name: 'drafts',
  open(row, v) {
    if (row.dataset.closed) return v.say('This draft has no recipient, so slk has nowhere to open it.', 'blocked');
    v.send('drafts-open', { draft: row.dataset.key });
  },
  keys: [
    {
      key: 'd',
      // It asks first: All keys and the list of actions say so with "…".
      label: 'Delete draft…',
      hint: () => 'Delete draft',
      inActions: 'Delete draft…',
      icon: '<path d="M2.8 4.4h10.4M6.3 4.4V2.8h3.4v1.6M4.3 4.4l.6 8.8h6.2l.6-8.8"/>',
      applies: (row) => !!row && !row.classList.contains('deleting'),
      run: (row, v) => v.ask(row, {
        title: 'Delete this draft?',
        text: 'It goes away from Slack on every device and cannot be brought back.',
        yes: 'Delete',
        sends: 'drafts-delete',
        run: () => {
          row.classList.add('deleting');
          v.send('drafts-delete', { draft: row.dataset.key, shown: row.dataset.shown }, (state) => {
            if (state !== 'pending') document.querySelector(`.vin .vrow[data-key="${CSS.escape(row.dataset.key)}"]`)?.classList.remove('deleting');
          });
        },
      }),
    },
  ],
});

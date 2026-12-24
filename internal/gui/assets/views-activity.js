// The Activity view (views.js): slk's Activity feed. Enter or a click
// opens an item as Enter does in slk's view: its thread, or its message
// in its conversation. U marks the selected item read or unread, u shows
// only unread items or every item, as in slk's view.
(slk.viewDefs ||= []).push({
  name: 'activity',
  open(row, v) {
    v.send('activity-open', { key: row.dataset.key });
    // An item with nothing to open (a reminder) is marked read in slk,
    // which says so in its terminal; the page says it here.
    if (row.dataset.closed) v.say('slk cannot open this item. Open Slack to see it.', 'blocked');
  },
  keys: [
    {
      key: 'U',
      label: 'Mark read or unread',
      hint: (row) => (row.dataset.read === 'true' ? 'Mark unread' : 'Mark read'),
      icon: '<circle cx="8" cy="8" r="5.5"/><path d="m5.5 8 1.8 1.8 3.2-3.6"/>',
      applies: (row) => !!row,
      run: (row, v) => v.send('activity-read', { key: row.dataset.key, read: row.dataset.read !== 'true' }),
    },
    {
      key: 'u',
      label: 'Show unread only or all',
      hint: () => (document.querySelector('.vin .vw[data-unread-only]') ? 'Show all' : 'Show unread only'),
      applies: () => true,
      run: (row, v) => v.send('activity-unread-only', { on: !document.querySelector('.vin .vw[data-unread-only]') }),
    },
  ],
});

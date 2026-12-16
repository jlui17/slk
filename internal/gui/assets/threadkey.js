// Ctrl+] closes the thread the page shows, as it does in slk, where it is
// the same close as q (closeThread, columns.js). As in slk it never
// opens one again: Enter on a message opens its thread.
slk.key('Ctrl+]', closeThread, { label: 'Close thread', group: 'Thread' });

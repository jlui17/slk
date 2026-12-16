// The Threads view (views.js): the threads the reader follows, as slk's
// Threads view lists them. Enter or a click opens a thread in slk, as
// Enter on its row does there, and the page shows it by the frame's
// rule. Near the end of the list the page asks slk for more, as slk's
// view loads the next page when its end comes on screen. i with a thread
// open puts the cursor in its reply box, as i does in slk's view.
(slk.viewDefs ||= []).push({
  name: 'threads',
  more: 'threads-more',
  open: (row, v) => v.send('threads-open', { channel: row.dataset.channel, thread: row.dataset.thread }),
  keys: [{ key: 'i', label: 'Reply in the open thread', hint: () => 'Reply', applies: () => !!box.getClientRects().length && replyBox.ready(), run: () => slk.cursor(box) }],
});

// The frame of pinned threads, in the t3 look only (docs/fork.md,
// "Pinned threads"): the view the frame shows and the design's keys,
// which pinned.js, picker.js and threadstate.js read from here.
slk.pinned = {
  // The design's keys, one line each, so a key changes here only. f, w,
  // [ and ] mean other things in slk's terminal (docs/fork.md, "Key
  // collisions kept on the fork's side"), and n yields to "Older match"
  // while the search in the conversation is open.
  keys: {
    newThread: 'n', // New thread: the picker
    pin: 'f', // pin and stay, or unpin
    settle: 'e', // settle or un-settle
    snooze: 'w', // snooze (its menu) or wake
    undo: 'u', // undo the move the notice's toast names (pinned.js)
    prevThread: '[', // the previous pinned thread
    nextThread: ']', // the next pinned thread
    session: 's', // show or hide the Claude Code panel (session.js)
    group: 'T', // a thread's group menu, or a group's own menu (thread groups)
  },
};

// The frame's views: 'thread' (the pinned sidebar and the open thread),
// 'slack' (plain Slack) and 'pick' (the picker).
slk.pinned.views = ['thread', 'slack', 'pick'];

// view is the one place the frame's view changes (its data-view): one of
// slk.pinned.views, or null, which shows the frame as it was before
// pinned threads, with nothing in #pinned. The frame is born in 'slack'
// (index.html), or in 'thread' when slk has a pinned thread open as the
// page loads (internal/gui/firstview.go): its first state, which moves
// nothing. A view hides what
// the keyboard or the cursor may be in, so it changes as the selection
// does: inside the reader's act, or with since, the token of the request
// whose answer asks for it, while the reader did nothing after that
// request (slk.may). The thread view gives way to the Slack view
// whatever he did since when slk has moved to a conversation (slkMoved:
// a walk, moves.js): the thread view shows no conversation, so it would
// hide where slk is, and the thread and the sidebar it shows stay in
// the Slack view. It says whether it changed. The
// slk look draws none of the views (look-t3-pinned.css).
slk.pinned.view = (v, since = null, slkMoved = false) => {
  const frame = document.getElementById('frame');
  const follows = slkMoved && v === 'slack' && frame.dataset.view === 'thread';
  if ((v && !slk.pinned.views.includes(v)) || !(slk.may(since) || follows)) return false;
  if (v) frame.dataset.view = v;
  else delete frame.dataset.view;
  slk.keyline();
  return true;
};

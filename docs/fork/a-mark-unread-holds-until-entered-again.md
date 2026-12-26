## A mark unread holds until entered again

After a mark unread, slk sends no read mark for that conversation or
thread while the user stays in it, as the Slack app keeps a conversation
marked unread for as long as it stays open. Before, the next message
that arrived under his eyes was marked read 5 s later, past the message
he had just marked unread.

- **What is held.** The conversation, or the thread, the mark unread
  names (`unreadHolds`, `markunread_hold_fork.go`), from the press of U
  in the terminal or on the page. A conversation's hold does not hold
  its threads, and a thread's does not hold its conversation.
- **What the hold does.** An arrival there is not seen as far as marks
  go (`arrivalSeen`): the conversation's dot shows and the thread's row
  in Threads turns unread, where a seen arrival draws neither. Nothing
  is staged for it (one hook each in `recordChannelMark` and
  `recordThreadMark`), and a fetch of the open thread that slk makes on
  its own, a reconnect's, marks nothing (`markFetchedThreadRead`). The
  terminal's flush and the page's send only what was staged, so the
  hold is the same for both
  (`TestMarkedUnreadStaysUnreadWhileHeStays`,
  `TestMarkedUnreadKeepsItsDotWhenAMessageArrives`). The fetch that
  entered the conversation marks it read when it returns, off the update
  loop, and a mark unread pressed before that holds its mark too: the
  holds sit behind a lock and `EntryMarkAllowed` reads them
  (`TestTheEntryFetchDoesNotMarkWhatWasMarkedUnreadSinceTheEntry`). A
  mark unread Slack refuses holds the same, until entered again.
- **When it ends.** When he enters again what he marked unread. The
  thread: when the thread panel comes to show it, having shown none or
  another (`setThreadPanel`). The conversation, by each of these:
  - it is selected, from another conversation or workspace, from the
    Threads view, or by Enter on its own row (one hook in
    `reduceChannelSelected`);
  - an app's Messages tab comes in front of its Home (`showMessagesTab`);
  - the Activity toggle goes back to it, by ctrl+a (one hook in
    `handleNormalMode`) or from the page (`pageToggleActivity`);
  - a jump lands in it while it is still slk's conversation, from the
    Threads or Activity view or from the conversation itself (the first
    landing, `landPendingLinkNav`);
  - the window that shows it takes the focus, by ctrl+w or by a window
    closing (one hook in `focusWindow`).

  That entry marks as any entry does, and arrivals mark again from then
  on (`TestMarkedUnreadMarksAgainOnceEnteredAgain`,
  `TestAppMessagesTabShownEndsTheMarkUnreadHold`,
  `TestComingBackToAConversationMarkedUnreadEndsTheHold`). slk has no
  key that marks a conversation read, so no key ends it.
- **His own send ends it.** A message he sends into a held conversation,
  or a reply into a held thread, from the terminal or the page, ends
  that hold when Slack answers the send (`ownSendEndsUnreadHold`, one
  hook each in the sent-message and sent-reply arms). He answered, so
  he has read it, and a conversation left unread under his own newest
  message would look wrong. As an entry does, the end marks it read:
  the mark is staged at his message and goes out by the usual rule, and
  arrivals after it mark as usual. A send into what is not held stages
  nothing, as before (`TestHisOwnSendEndsTheMarkUnreadHold`). A reply
  also sent to the channel ends its conversation's hold only where slk
  shows that conversation (`conversationShown`): sent from the Threads
  view, from another conversation, or with the thread over the whole
  window, it leaves that hold and stages nothing, since what arrived
  in the conversation behind was not seen. A message with a file
  (`ownFileSentEndsUnreadHold`, one hook in the upload's answer) and a
  forward into the conversation (one hook in its arm) end the hold and
  stage nothing, the upload's answer naming no message; a send or a
  file that fails leaves it
  (`TestHisOwnFileOrForwardEndsTheMarkUnreadHold`). This is slk's
  reading of what the Slack app does: nobody could check it without
  posting. His own message sent from another client does not end the
  hold, with one harmless exception: while a send of slk's own to that
  conversation is in flight, slk takes the other client's message for
  its answer, and that answer ends the hold as the send would have.
- **Known and left.** A send's answer that lands after he moved on to
  another conversation still ends the first one's hold and stages its
  mark, in the one slot a staged mark has: a mark staged for the
  conversation he is now in is overwritten, and its arrival is marked
  by the next one instead. A fetch whose mark was already on its way to
  Slack when he pressed U is not called back.
- **A restart forgets it.** The hold is kept in memory alone. A slk
  started again enters its conversation as a fresh open does, which
  marks it read, in slk gui once a page asks for it
  (`TestARestartForgetsWhatWasMarkedUnread`).

Rejected:

- **Ending the hold when he leaves.** Every way out would need naming
  (another conversation, a view, a workspace, a window, a closed
  thread, a zoomed thread). The ways in are fewer and are the ones
  listed above, each a place slk already does an entry's work or
  switches back to the channel view; and while he is away nothing is
  staged for a conversation slk does not show, so ending it on the way
  in comes to the same.
- **Holding back at the flush.** A mark staged under the hold would sit
  until the hold ended and then go out, older than the entry's own.
- **Keeping the hold across a restart.** It would need a file, and a
  rule for a conversation another client read meanwhile.

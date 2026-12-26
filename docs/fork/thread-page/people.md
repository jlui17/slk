## People

People (`threadpage_people_fork.go`, `internal/gui/people.go`,
`userprofile/page_fork.go`, `newmessagepicker/pagerank_fork.go`,
`people.js`, `people.css`):

- **A person's card is slk's K card.** An `@person` mention is a
  button (`personMention`, for mrkdwn and rich text alike). A click on
  it, Enter on it, a click on an author's name, or `K` on the selected
  message sends `profile` naming the message and, for a mention, the
  person; slk checks the person is the message's author (with K's rule
  for a huddle's starter) or a mention the page draws in it
  (`gui.MentionedPerson` renders the message again), so a page cannot
  ask for anyone else. slk fills the card from its own `userprofile`
  model (`Model.Page`), cached profile first, Slack's answer after,
  with the sidebar's presence and the huddle slk knows: the rows of
  the terminal's K dialog, in words. The `profile` part holds one card,
  keyed to the action's id, so only the page that asked opens it; a
  workspace switch empties it and the card closes.
- **Its buttons.** Message (`m`) opens the direct message as below.
  Open in Slack (`o`) is a link to `slackurl.ProfileURL` in a new tab:
  slk's browser opener runs inside docker, where no browser is.
  Copy email (`e`) and Copy huddle link (`c`) are `copy-profile`, which
  copies through slk's clipboard path and toasts as the K dialog's e
  and c do; slk copies only from the card it holds. The email reaches
  the page on the card and nowhere else: no log line, no outcome text.
- **New message is slk's Ctrl+N picker.** Ctrl+N, or the pencil at the
  right of the list's header, opens the page's picker. `people-list`
  has slk seed its picker's list as Ctrl+N does (unless the terminal's
  picker is open) and copy it; `GET <token>/people?q=` ranks that copy
  with the picker's own filter (`newmessagepicker.Rank`), 200 rows at
  most. Enter opens the direct message with the keyboard's row, as in
  slk. Tab or a click picks a row for a group, with a tick and a chip;
  with two or more picked Enter only moves to the Open button, whose
  words name everyone by slk's own names, and only that button opens a
  group. Eight people at most, as slk's picker.
- **Opening runs `openConversation`** (`open-direct-message`), with
  slk's checks first: the names the page showed must still be slk's
  names for those people, nobody twice, not the user in a group, eight
  at most, and the busy rule. Its answer is reduced by
  `pageConversationOpened`, the page's form of the picker's
  `NewMessageOpenedMsg` arm: the same hydrate and switch, with
  `KeepFocus`, and no insert mode. A conversation that lands while the
  terminal is busy is opened but not switched to, and the page says so;
  a `/msg`'s text then goes back to the box it was typed in
  (`abandonMsgPrefill`). A later open makes an earlier answer stale, as in the picker.
- **A conversation opened but not switched to stays in the list until
  he goes to it.** The list hides a direct message with no read state
  unless it is the conversation on screen (`sidebar.IsStale`), and a
  new one has none, so on a busy landing it was in neither the
  terminal's list nor the page's, though slk said it opened it. The
  list now keeps the row (`sidebar.KeepUntilVisited`,
  `unvisited_fork.go`) until it has been the conversation on screen;
  from then on the list's own rule holds, as after an open on a free
  terminal. The set is in memory, so a restart forgets it. A name
  filter and a deactivated person still hide the row.
  `TestPageOpenDirectMessage_BusyLandingShowsItsRow`,
  `TestKeepUntilVisited`.

Rejected for people:

- **Reducing through `reduceNewMessagePicker`.** Its arm enters insert
  mode, which clears the terminal's selections; no undo afterwards
  puts them back. The page's arm repeats its steps without that, and
  `TestPageOpenDirectMessageMatchesTheTerminal` holds the two to one
  result.
- **The mention card (`profilecard`) as the page's card.** It has no
  email, phone or huddle; K's model has every row.
- **Opening a group from Enter alone.** A group message is new to
  everyone in it, so the page names them first.
- **A letter key for New message.** Ctrl+N is slk's; where a browser
  keeps it, the pencil opens the picker.
- **A last-read time written for a new direct message, so the list's
  own rule shows it.** Read state is what Slack says he read; a time
  slk made up would say he read a conversation he has not seen, and
  would keep the row for the whole hide-inactive window.

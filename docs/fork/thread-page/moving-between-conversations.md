## Moving between conversations and workspaces

Moving between conversations and workspaces (`threadpage_moves_fork.go`,
`threadpage_channelmention_fork.go`, `threadpage_workspaces_fork.go`,
`internal/gui/moves.go`, `channelmention.go`, `workspaces.go`,
`moves.js`, `channelmention.js`, `workspaces.js`, `moves.css`,
`workspaces.css`):

- **slk's keys, through slk's code.** `a` and `A` (`walk-unread`), `Z`
  (`walk-mentions`), Ctrl+H and Ctrl+L (`walk-history`) and Ctrl+A
  (`toggle-activity`) are actions that run the code of the terminal's
  key: `NextUnread`/`NextMention` and `openSidebarChannel`, `walkNavCmd`,
  and ctrl+a's own steps. slk works out where to go, marks read by its
  own rules, and the page follows slk there. Each names only the
  workspace, which must be slk's active one; a step other than 1 or -1
  is refused. When slk has nowhere to go the page says what the key
  would leave unsaid ("No other unread channels.") under the header of
  the keyboard's column.
- **slk's focus stays.** Every move runs with `KeepFocus` on the
  channel it opens (`keepingFocusAll`) and `pageMove` puts the focused
  panel back afterwards, unless that was a thread the move closed; a
  link landing keeps focus through `threadPage.linkNav`, as Jump's
  does.
- **The busy rule.** Every move is refused while
  `pageTerminalBusy(true)`: text typed in slk's box, an edit, an upload,
  or a prompt or picker open. Each would leave the terminal on another
  conversation with that text or prompt behind it.
- **A pasted Slack link** goes through Jump: P opens it asking for a
  link, and while its field holds a link to a Slack message its rows
  give way to one row that opens it (`open-slack-link`), and Jump asks
  slk and Slack nothing: its search returns at once while the panel
  holds a link (one line in `jump.js`), so neither its wait before
  asking Slack nor a list slk sends meanwhile sends the link. slk checks the link with `slackurl.Parse` and opens it
  with `openFinderPermalink`, the code of slk's Open Slack link dialog,
  so a link to another workspace switches there first, as in slk.
- **A `#channel` mention is a button** (`channelMention` in
  `mrkdwn.go`; rich text channel elements render through the same
  token), so Tab reaches it and Enter or a click opens it
  (`open-mentioned-channel`). The action names the message the mention
  is in (its Target, the conversation under `channel`) and the
  mentioned channel under its own key, `mentioned`: no action field
  shares a key with the Target or another field
  (`TestActionKeysAreDistinct`), since the page sends them as one JSON
  object and a shared key would carry one value for both. slk renders that message again (`gui.MentionedChannel`) to
  check the mention is there, so a page cannot open a channel no
  message names. slk then runs `openChannelLink`, the terminal's click
  on a `slack://channel` link. A channel slk's finder lists as joined
  opens at once. Any other would be joined, so the page asks first,
  here more careful than the terminal's click, which joins without
  asking: a join shows to everyone in the channel, a stray click is
  likelier on a page, and the Slack app previews such a channel rather
  than join it. The action carries `join`, and slk refuses one without
  it with `gui.MentionJoinAsk`, so a page that never asked (an old one)
  joins nothing. The page asks on that refusal, matched word for word
  (`TestMentionJoinAskIsWhatThePageWaitsFor` holds the two together): a
  notice under the message, "You are not in #name. Join it and open
  it?", with Cancel focused; Enter answers with the focused button, Esc
  or any other key cancels, and only Join sends the action again with
  `join`. The question names the channel by slk's own name, which the
  button carries as `data-name`, never by the mention's label: the
  label is the author's text, and `<#C7|announcements>` can point at
  any channel. slk's own name is one Slack gave slk: the sidebar's or
  the finder's, a lookup's, or a row of Slack's channel search, whose
  names `rememberSearchedChannels` (`channel_search_fork.go`) records as
  a resolved mention's are, for the terminal's finder and the page's
  Jump alike, with no row added anywhere and nothing written to the
  cache. For a channel slk has no name for, slk asks Slack what
  it is called when the mention is opened, and only then
  (`pageAskMentionName`; `channelResolver.nameAtSlack` in `cmd/slk`):
  one `conversations.info` for the click. The open is Pending while
  Slack is asked, and the page says so under the message; the answer is
  the same refusal with the name in it (`gui.MentionJoinAskNamed`, "You
  are not in #b. slk joins it only after you confirm."), which the page
  reads the name from, so the first Join carries Slack's name. When
  Slack gives no name the open fails with "Slack did not tell slk that
  channel's name (code). Nothing was joined." and nothing is asked.
  The lookup gives up after 8 s (`nameAtSlackWait`), inside the 10 s an
  answer counts as the click's own, so the waiting line always ends. A
  second click on the mention while its open is unanswered sends
  nothing (the page), and slk would refuse it as a change it already
  waits on: one question to Slack, one line under the message. The
  open waits on the workspace and the channel together, so Slack's
  answer for the same id in another workspace settles nothing here. An
  answer that finds slk elsewhere (another workspace or conversation,
  the thread closed, the message gone) asks for no yes: the open fails
  with "slk no longer shows that message, so nothing was asked and
  nothing was joined." On the page every mention shares one question
  element, so the page writes the question's words where it puts the
  question (`put`), which `slk.ask` runs only once it opens it: an
  answer that comes after the reader went on opens none, and the
  question open for another mention keeps its own words and its own
  Join.
  Rejected: asking for every labelled mention as messages load, which
  costs a request for each channel a loaded message names where this
  costs one for a click, and changes upstream's resolver, which asks
  only for a mention with no label; and taking the label, for the
  reason above. Where nothing can ask Slack (no door set) and slk has
  no name, the question says slk does not know it. The join carries the name the user said yes to, and slk
  refuses it ("That mention calls the channel #a, but slk knows it as
  #b. Nothing was joined.") unless that is still its own name for the
  channel, taken in `openChannelLink`'s order: the finder's, the
  workspace's, the resolved name. The channel is joined and listed
  under that name, not under the mention's label. A join that carries a
  name while slk has none says so ("That mention calls the channel #a,
  but slk does not know that channel's name yet. Nothing was
  joined."), where it printed an empty name. A join asked with no name, for a
  channel slk has learned the name of since it drew the mention, is
  refused with "slk now knows this channel as #b. Ask again."
  (`gui.MentionNowKnown`); the page reads the name back from it, so its
  next question names the channel. A label of `unknown` counts as no
  name, as in `openChannelLink`. A channel slk knows only by name, or
  by `Lookup` outside the finder, is asked about too, though the user
  may be in it. A mention
  outside the two columns (a search result, a view's row) draws the
  same but does nothing. `MentionedChannel` recovers from a panic in
  rendering, as `Store.render` does: a message it cannot render names
  no channel.
- **The workspace switcher** draws only with more than one workspace:
  the `workspaces` part lists slk's rail in its order, and with one
  workspace it is empty and nothing on the page changes. The
  workspace's name at the top of the list stays the header's one
  thing; it becomes a button with a chevron, and a dot beside it when
  another workspace has unread messages. Its menu lists each
  workspace with its initials, a check on the current one, a dot for
  unread and its number. 1 to 9 switch from anywhere, as slk's number
  keys do, but never while a field has the cursor or a layer is open;
  the menu takes ↑ ↓ (j k), Enter, the digits and Esc, and any other
  key closes it.
  `switch-workspace` runs `switchWorkspace` and reduces its
  `WorkspaceSwitchedMsg` through `pageMove`, which keeps slk's focus;
  the outcome waits for it,
  and a switch that leaves slk where it was fails with slk's toast.
  Every part then follows slk to the other workspace, so no box text,
  selection or cover carries across (each is keyed to its
  workspace). The feeder keys on the rail's `Version()` and the
  active team, so a cursor move costs a comparison.

Rejected for moving:

- **A dialog of the page's own for P.** It would be a second Jump;
  Jump already takes a typed name, and a pasted link is a row in it.
- **Joining from a mention without asking**, as slk's terminal click
  does: see the mention above.
- **Marking membership in the message's markup**, so the page could
  ask without a round trip. Membership is not the renderer's input, and
  every cached message would go stale on a join or leave.
- **A key to open the workspace menu.** slk has none (`:ws` is a
  command); 1 to 9 switch directly, and the menu is for the mouse.
- **The switcher as a rail beside the list.** It would take width from
  the list on every page for a choice made rarely; with one workspace,
  the common case, it would be empty.

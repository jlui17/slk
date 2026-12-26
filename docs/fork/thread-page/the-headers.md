## What is happening now, and slk's own commands, on the two headers

What is happening now, and slk's own commands, on the two headers
(`threadpage_live_fork.go`, `threadpage_status_fork.go`,
`threadpage_commands_fork.go`; `internal/gui` `live.go`, `status.go`,
`commands.go`; `live.js`, `header.js`):

- **Who is typing and what apps are doing** shows in one grey line just
  above each column's box, the words slk's terminal draws there
  (`renderTypingLine`, and `ThreadBotStatuses` joined with " · " in the
  thread). The line lies over the fade the messages already have, so
  it comes and goes without moving anything. Its ground is the page's,
  whole and across the column: at their end the messages leave that
  room empty, and scrolled up, where they reach down to the box, the
  line covers them, so no text shows through its words
  (`typing-line.mjs`). Its ground used to fade in from clear, and a
  message's text was drawn under the words. The thread's line has only
  apps' statuses: slk records typing per conversation, not per thread
  (`events.go` drops Slack's `thread_ts`), and so does the terminal. Off
  when slk's typing is off. The feeder reads the tracker only when its
  maps for the conversation are non-empty.
- **A person's status** (huddle headphones, else their status emoji)
  follows their name in both columns and on a direct message's row in
  the list, its words as the mark's label (`peerstatus.PageWords`);
  slk's expiry tick drops it on the page as in the panes.
- **The headers' commands.** A star after the conversation's name (an
  outline, filled amber once starred, and labelled) and a ⋯ menu at
  each header's right; `H`, `S` and `Ctrl+R` work as in slk, and so
  does slk's `:` line (below). Each item is one action naming its
  thread or conversation, checked by `refusePageTarget` against the
  command's own targets, and runs slk's own code, which says the
  outcome in slk's toast words (`toastOf`):

  | Page | slk's code | Writes to |
  |---|---|---|
  | Mark / Unmark agent thread | `cmdAgent` | slk's marks (its database), herdr's row and tab |
  | Name the tab from this thread | `cmdRetitle` | herdr's tab name, through the tab-name model |
  | Save the thread as a file (`S`) | `saveThreadToFile` | a file in slk's export folder; the page downloads it from `saved/<id>` |
  | Copy the huddle link (`H`) | `cmdHuddle` | nothing: slk's copy (OSC 52) |
  | Reload connections (`Ctrl+R`) | `reloadConnections` | nothing: reconnects and refetches |
  | Star / Unstar | `setStarredChannel` | Slack (stars.add, stars.remove) |
  | Hide an author, Show again | `addSuppression`, `:suppressed`'s removal | slk's rules (config.toml) |

  The first two are offered only when slk runs in a herdr pane (the
  thread's entry carries `data-herdr`): in slk gui they could only
  refuse, so the menu leaves them out. Typed on the `:` line they still
  go to slk, which says why it does nothing there ("Agent threads need
  slk in a herdr pane.").

  `H` and `S` read slk's focus to find their target; the page sets the
  focus to the column it names for that one call and puts it back
  (`withFocus`). Hiding asks `:suppress`'s question under the message
  (only here, or everywhere in the workspace); the rule and its note are
  the ones that answer makes. The hide names its author as the list
  does (`hideNames`): the name the message carries, which is slk's name
  whenever slk has one; else the name an earlier hide of her wrote in
  another conversation's rule, kept in the new note and said with her
  id beside it ("Hiding Eli Marsh (U0ELI) in #kiosk-ops."); her id only
  when there is no name anywhere, as in the 200 ms after a first
  message from someone new, before Slack has answered who she is
  (`TestPageHideNamesTheAuthorAsTheListDoes`). The list of hidden people names each
  person and never by a bare id while a name is to be had (`hiddenWho`,
  the page's list and `:suppressed`'s alike, one hook in
  `refreshSuppressList`): slk's own name for her when it has one, else
  the name the hide wrote in the rule's note with her id beside it
  ("Dana Ito (U0DANA)"), and the id alone only for a rule whose note
  holds no name. The note of a rule for one conversation is the name
  and then the place ("Dana Ito in #kiosk-ops"), so the name is what
  stands ahead of the last " in ". Upstream reads the note only for a
  rule for everywhere, so a person hidden in one conversation whom slk
  had no name for was listed by her id. The page asking for the list
  also asks Slack for each person slk has no name for
  (`askHiddenNames`, `core.CallsIn.AskName`, the resolver a message's
  author goes through, once each), and the hidden part is keyed on the
  version of slk's names too, so the name's arrival redraws the row
  with slk's own name and no id
  (`TestHiddenListNamesAPersonSlkHasNoNameFor`,
  `TestAskNameAsksSlackForAPerson`). `:suppressed` in the terminal asks
  for nobody and is drawn once when it opens, as upstream's is. None of these undoes anything typed in the
  terminal, so none is refused while it is busy. `saved/<id>` serves
  only the 8 newest files slk saved for the page, under random ids, so
  it names no path of the machine; a failed save says only the os
  error's cause ("permission denied"), never the file or folder it names. The commands part is keyed on what
  slk shows, the header's star, a counter every command moves and one
  every `:agent` moves (`marksGen`), so a terminal `:agent` redraws the
  menu; the agent mark (a database read) is read only when that key
  moves, and the hidden people only after a page asks for them. `:agent`
  is a toggle, so the page's run carries the mark its menu showed
  (`marked`), and slk refuses it when the mark is not that one (another
  slk sharing the marks database can move it unseen): "This thread's
  agent mark changed in slk. The menu shows it now."
  An open menu is not drawn again, so the star and `:agent` rows send
  the state their words promised, read from the entry the menu was
  drawn from (`items`, then `star` and `command` read `shown`): Unstar
  asks for the conversation unstarred, Unmark sends `marked: true`.
  When slk moved the star or the mark while the menu was open, slk
  refuses the stale `:agent` in the words above, and sets the star the
  row promised. Enter closes the menu before slk answers, so the
  refusal's "The menu shows it now" holds when he opens it again.
  Before, both rows read slk's entry at the press and could send the
  opposite of their words (`header.mjs`, each beside the same with
  nothing changed; `static.mjs` pins the rows). The header's star, the
  Activity view's `u` and a file chip's × also read slk's state at the
  press, and are safe: slk draws each again in the commit that changes
  it (`header.mjs`, `views.mjs`, `files.mjs`).
  A ⋯ menu is for the place it opened on: when slk shows another thread
  or conversation in its column, or a view over it, the menu closes,
  as More and the reaction picker close with their message. Before,
  slk sending the commands for the new place left the menu open, and
  its rows acted on the place that came in under it
  (`header-menu-place.mjs`, both menus by each change, by slk and by
  his press).

Rejected for the headers:

- **The `:` key opening the ⋯ menu**: slk's `:` opens its command line,
  and the page's does too now (below); the menu opens by its button.
- **Sending every line to slk**: slk's handlers for the routed commands
  open the terminal's overlays (`:help`, `:ws`) or read the terminal's
  focus (`:huddle`, `:suppress`); the page's own actions for them
  already run slk's code with the target the page names.
- **A field for `:retitle`**: slk's command takes no text; the model
  names the tab.

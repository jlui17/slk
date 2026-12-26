## Replying from the page

Replying from the page (`threadpage_reply_fork.go`, `internal/gui/reply.go`, `box.js`):

- **The box.** It sits outside every part, so a swap of any part never
  touches it or its caret, at the bottom of the text
  column. Enter sends, Shift+Enter starts a new line (or Enter starts
  one too and ⌘ Enter sends: "Settings: what Enter does in a message
  box", below), a click on Send
  sends too, and "Also send to #channel" ("Also send as direct
  message" in a direct message, as Slack words it) is the broadcast
  flag. `i`
  puts the cursor in it when no field has it; Esc takes it out. Its
  look follows the design spec's box: resting with the `i` key cap,
  resting with a draft (its first line in the quote colour and an amber
  DRAFT tag) while it holds text and another place has the keyboard,
  writing with the checkbox and Send (amber once there is text) only
  while it has the keyboard, an
  amber caret, 220px at most, the messages fading over the 12px above
  it (`--fade` in `page.css`, one number for every column's box and for
  a note's scroll margin; the ramp is eased. 20px on a straight ramp
  dimmed a whole line of text). It has the keyboard while the cursor is
  anywhere in it, on its
  buttons too: Tab goes from the text through Emoji, Mention, Attach,
  Preview, the checkbox and Send, Enter or Space presses the one it is
  on, and Esc on one leaves the box as Esc in the text does. On a
  button the key line names it, as a form's line does: "↵ Emoji, Tab
  Next button, Esc Stop writing", the first hint by the button's own
  name ("↵ Attach a file", "↵ Send"), "Space Also send to #channel" on
  the checkbox, and "Tab Leave the box" on Send, the last
  (`composer.mjs`). Before, only the text counted, so Tab
  folded the box and hid the button it was going to, and Attach and the
  checkbox had no key at all.
  A key from one of its buttons goes no further than the box: with a
  message selected under the open box, `D` and then `y` does not delete
  it, `E`, `r`, `U`, `j` and `k` do nothing, and Enter in the channel's
  box presses the button and does not open the selected message's
  thread. An edit's Save and Cancel are in the edit the same way
  ("Editing and deleting your own message", below). One listener in
  `page.js`, on window in the capture phase, stops every key but Tab
  and Esc that comes from a button of a box or of an edit; Enter and
  Space still press the button, which the browser does. A key with Cmd
  goes on (the browser's). A key with Ctrl or Alt goes on from a box's
  button as from any other button (Ctrl+R reloads the connections
  there; in the box's text it shows the preview), and goes no further
  from an edit's, as from the edit's text: Ctrl+], Ctrl+H and Ctrl+A
  leave the thread or the conversation, which ends the edit and drops
  what was typed in it with no word, and Alt+O acts on the message
  under it. A box's text is a draft slk keeps, so nothing is lost
  there. Alt+W (the switch to slk's terminal), a held key's repeats and
  Enter or Space with Ctrl, Alt or Shift are taken by the guards ahead
  of the listener, as everywhere.
  `page.js` loads ahead of every part's script (`server.go`, held by
  `TestServerPageLoadsEveryAsset`), so the listener is ahead of theirs.
  `layers-keys-fields.mjs` walks every one-character page key on a
  button of each box, and on Save and Cancel of an edit in each column
  those, every page key with Ctrl and Alt+O (`edit.mjs`, `channel.mjs`
  too); the arrows, Home, End, PgUp and PgDn scroll the pane from a
  button, which the browser does, and are not walked.
  Before, the listener was in `box.js`, ahead of the
  parts only by its file's name, and covered no edit: Tab to Save and
  then `D`, `y` deleted the message being edited, and Enter on Save in
  the channel's column opened the message's thread in place of saving.
  Rejected: stopping the key as it
  bubbles from the box, which is after the capture listeners of the
  parts (the picker's pin key is one); counting a button as a field
  (`inField`), which the press rules read as a place that takes typed
  text.
- **The page sends actions, never keys.** `POST <token>/action` takes a
  JSON action naming its target: the team, channel and thread the page
  shows, the text and the broadcast flag. The handler reads nothing of slk's state: it queues the action
  on a buffered channel the `Server` owns (`Actions`) and answers 202,
  or 503 when the queue is full. `listenThreadPage`, the command that
  already waits for a page to start reading, waits on that channel too,
  so actions arrive in order through one command at a time and no
  upstream line was added; `reduceThreadPage` takes them.
- **slk checks each action against its own state** (`pageReply`): the
  team must be the active one and the thread the one the thread panel
  shows, or nothing is posted. Then the Enter key's own checks run in
  its order: an upload in flight, an edit in progress in the thread,
  `sendBlockedReason`, the terminal's test for a slash command
  (`parseSlashCommand`; a command runs as the Enter key runs it, see
  "One composer" below, and is never posted as text), then mention translation, the thread box emptied and its
  draft marked sent (`noteDraftSent`), and the same
  `SendThreadReplyMsg` into the same reducer. It leaves out
  `exitInsertAfterSend` and `tryOpenActionPrompt`, which move the
  terminal's mode and open dialogs in it: **a page send leaves slk's
  mode and focus alone, and selects the new reply in slk's thread panel
  as slk's own send does** (the page and slk share one thread panel).
  `TestPageReplyMatchesTheEnterKey` sends one reply each way through
  `App.Update`, the Enter key in insert mode and the page's action
  through `reducePageAction`, and checks they leave the same post
  (channel, thread, translated text, broadcast flag), placeholder, slk
  box and its broadcast toggle, draft bookkeeping and selected reply.
- **Drafts stay one thing.** The page's box and slk's box are one text
  ("One composer" below). The page writes its last change into slk's
  box before it sends, and slk sends only when its box holds exactly
  the text the page sent: a draft slk sent is never sent again.
- **Where a send stands reaches the page as the thread does.** slk keeps
  the outcomes of the page's last 16 actions (id, state, reason) in the
  `outcomes` part, and when a 17th comes the oldest that is no longer
  Pending goes first, so a reply waiting on Slack keeps its place while
  actions that settle at once come and go; the placeholder slk shows
  while it posts
  says "Sending" where its time will be. The page's box keeps the text
  and takes no typing until slk answers: it empties when the reply shows
  as sending, so a double Enter sends once; a refused or failed send
  puts the text back and says why under the box, in amber beside a mark.
  slk ignores an action id it already took, among the last 256 ids it
  remembers apart from the outcomes (`took`):
  when the page's POST gets no answer, slk may have queued it, so the
  page says to check the thread, and the same text sent again goes
  under the same id.
  A conversation slk takes no messages in turns the box off and says
  why, read when the thread renders; slk refuses in any case.
- **A request slk will never name again settles as failed** (`settleLost`
  in `page.js`, for every request a sender follows with `slk.track`), so
  nothing waits for it for good: a box that stays read-only, an edit that
  never opens. Two cases only. slk started again: the commit comes from
  another process than the one the request was tracked under, and its
  outcomes went with it. Or the `outcomes` part named the request and no
  longer does: slk keeps 16. The sender hears "slk did not say how this
  ended. It may have gone through: check before you do it again.", as a
  failure marked lost (`settle`'s fourth argument): one that says "Not
  sent" or "Not saved" of a failure does not say it of this one. A reply
  shown at once keeps its words on its message, which says No answer and
  its own sentence for an end nothing tells, the box as it was, and an
  edit's save says its own too ("A reply shows at once"); a send that
  kept the box (files, a slash command) has its words in the box still
  and says this rule's sentence. A request slk has not named yet,
  with slk the same, waits on: slk may not have taken it from its queue.
  An emptied `outcomes` part settles nothing either. slk empties every
  part when the last page stops reading (this page's stream dropping is
  enough) and names its outcomes again when it feeds a page, so a reply
  still going out then is not lost, and giving it back to the box would
  invite sending it twice. A type slk names no outcome for (`quiet`) is
  never judged. `settleLost` runs after the marks draw: an edit's save
  ends its own way there (it just stops saying "Saving", since the
  message's text shows whether the edit took) and is no longer tracked
  when `settleLost` looks.
- **Every write passes four checks** (`refuseWrite`), on top of the
  token in the path: POST only (405), `Content-Type: application/json`
  only (415; another page can send a form or plain text without a
  preflight, but not JSON, and the server answers no preflight),
  `Origin` equal to the page's own, or with no `Origin`,
  `Sec-Fetch-Site: same-origin` (403; keeps out other pages in the same
  browser, which terminal-browser shares across panes, even with the
  URL), and `Host` equal to the page URL's host and port (403; DNS
  rebinding). Only the action types on the allowlist (`actionArgs`)
  are queued, with arguments of their shape (400).
  No cookie: any local process that can read the URL can already type
  into slk's pane through herdr.
- **Every read is held to the Host too** (the server's handler, 403
  "Wrong host."), behind the token: a page that rebinds its own name
  to this machine and somehow learns the token still reads nothing
  (`TestReadsCheckTheHost`).

Rejected for replying:

- **Forwarding keys to slk.** A key acts on the terminal's mode, focus
  and selection, which the page cannot see: a forwarded `r` types into
  a message being written in slk, `D` deletes whatever slk selected, and
  every follow-up (pickers, confirms) opens in the terminal. Keys sent
  one request each can arrive out of order, and one endpoint that can do
  anything a keyboard can would make a leaked URL full control of slk.
- **A synthetic Enter into `handleInsertMode`.** The literal key path,
  but it needs slk's mode and focus moved to the thread box first.
- **Moving the Enter branch out of `mode_insert.go` into a shared
  helper.** The truest single path, but about 40 upstream lines moved;
  the parity test holds the two together instead.
- **`p.Send` handed to the App from `cmd/slk/main.go`.** A new upstream
  line and an App field holding the program; the channel the server
  owns needs neither.

## Editing and deleting your own message

Editing and deleting your own message (`threadpage_edit_fork.go`,
`threadpage_delete_fork.go`, `internal/gui/edit.go` and `delete.go`,
`edit.js`, `delete.js`):

- **In place, as in the Slack app.** `E` on the page's selected message,
  or Edit in its bar, turns the message into a box with an amber EDITING
  tag; Enter saves, Shift+Enter starts a new line (the key that saves
  is the setting's, as in every message box), Esc cancels, and text
  saved unchanged sends nothing. Tab goes from the text to Save and
  Cancel, which are in the edit as its text is: Enter or Space presses
  the one the cursor is on, Esc cancels the edit, no key of the page's
  acts on the message under it, alone or with Ctrl or Alt (one listener
  for both: "The box", above), and the key line names the button ("↵ Save, Tab Next
  button, Esc Cancel"; on Cancel "Tab Leave the edit, ↵ Esc Cancel").
  An edit saved with no text asks the
  delete question below instead of sending it, as the Slack app does:
  Delete deletes the message and ends the edit, Keep puts the cursor
  back in the edit's box; while it asks, the edit's own Save and Cancel
  row is hidden, so ↵ and Esc show on Delete and Keep alone, and the row
  is back on Keep (before, the page sent the empty edit and slk
  refused it with "An edit needs some text. To remove the message,
  delete it.", which slk still answers to an empty edit that reaches
  it). `D`, or Delete in the bar, asks under
  the message ("Delete this message? It goes away for everyone and
  cannot be brought back.") with Delete focused, as slk's prompt
  highlights its yes: Enter or `y` deletes, Esc, `n` or any other key
  keeps, Tab moves to Keep. Only messages slk marks as the reader's own
  (`own`) have the two buttons. One edit at a time: `E`, or Edit, on
  another of the reader's messages meanwhile says under it "You are
  editing another message. Save or cancel that edit first." (before, it
  did nothing and that message had no Edit button), and the words go
  when that edit ends, under every message `E` was pressed on. The reply
  box keeps
  its text throughout.
- **slk serves the edit's text when the edit starts.** The page sends
  `begin-edit`; slk checks the message and answers in the `edit` part
  with `MentionsForEdit(EditBoxSource(msg))`, the text its own edit box
  starts with, mentions as names and its invisible style edges kept,
  under the action's id so only the page that asked opens it. No
  message's source rides on the thread part.
- **The terminal's paths, without the terminal's state.** `pageEdit`
  runs `submitEdit`'s rules (a text an edit of the message opens with
  is done with nothing sent, a text of only spaces is refused), the
  `TranslateMentionsForSend` of the box for the message's column, and
  sends `EditMessageMsg` into `reduceSend`; `pageDelete` sends
  `DeleteMessageMsg` there, which slk's prompt would. Neither touches
  `editing`, a compose box, a draft, the mode or the focus, and slk's
  prompt never opens. `TestPageEditMatchesTheEKey` and
  `TestPageDeleteMatchesTheDKey` hold each to its key: the same starting
  text and the same call to Slack. `pageOwnMessage` refuses one that is
  not the reader's (`isOwnMessage`), is still being sent, or is the one
  slk is editing in the terminal: the two saves would overwrite each
  other, and a delete would cancel the terminal's edit. Slack's answer
  to a save from the page never reaches `MessageEditedMsg`'s arm, which
  ends a terminal edit of the same message, so an edit the terminal
  begins while the page's save is on its way keeps its text; a failure
  still toasts in the terminal (`EditFailedMsg`), as for its own save.
  An edit while slk uploads a file is refused, as the terminal's Enter
  is.
- **Where it stands.** A save stays Pending until Slack answers that
  save (`chat.update`): `pageEdit` hands the answer to the page as
  `pageEditedMsg` under the action's id, and not to slk's reducer
  (above), so two saves of one message settle apart and no other change
  to the message (a link preview, say) settles one. The new text
  shows when Slack's echo arrives, as in the terminal. A delete stays
  Pending until Slack's echo of it (`WSMessageDeletedMsg`), under its
  own key (`messageAwaits`: kind, message, id). The page says "Saving"
  or "Deleting" beside the name and greys the text meanwhile. A refusal
  or failure shows under the message, and a save that fails puts the
  box back with the text typed.
- **A deleted first message.** Slack deletes the whole thread with it
  and slk closes the thread panel. The `gone` part remembers that the
  thread the page showed went that way, and the page shows "This thread
  was deleted." in place of "No thread is open" until slk opens another.

Rejected for editing and deleting:

- **slk's `editing` state and compose box**, the terminal's own edit:
  the page would take over the terminal's thread box and stash its
  draft, and an edit begun in one view would trap the other.
- **The message's source on every message of the thread part**: each
  render would carry every message twice, and a page only ever needs
  one.
- **A GET endpoint for the source**: the server reads nothing of slk's
  state off the UI goroutine, so it would have to wait on the update
  loop for an answer; the action and a part already cross it.

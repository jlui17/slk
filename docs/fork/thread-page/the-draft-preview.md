## The draft preview

The draft preview (`threadpage_draftpreview_fork.go`, `internal/gui/draftpreview.go`, `draftpreview.js`):

- **Ctrl+R in a box, or its Preview button (an eye), shows above the
  box what its text will look like once sent**, as slk's Ctrl+R does,
  and hides it again; while it shows it follows the text, typed or
  put there by the page (a send that empties the box, a failed send
  that puts the text back, text typed in the terminal): the box tells
  its extensions of those (`ext.changes`), which raise no input event.
  Before, the preview went on showing a reply that was just sent, over
  the empty box, until the next key. All keys
  lists it under Write. The box keeps Ctrl+R from the browser, whose
  own Ctrl+R reloads the page; outside a box Ctrl+R is still Reload
  connections.
- **slk draws it.** The page sends the box's text (`draft-preview`, an
  action with no outcome); slk converts it as a send does (the box's
  mentions, `mrkdwn.Convert`, `convertForPlaceholder`) and draws it with
  the renderer that draws every message, into the `draft-preview`
  part. A test holds it to the message the page shows while that text
  is being sent. A slash command, a caption sent with files and an
  empty box get the terminal's note instead (`pageDraftPreviewNote`,
  held to `draftPreviewNote` by a test). Each ask carries a count, and
  the page shows only the answer to its newest.
- **Each box's own.** It never turns on the terminal's preview, which
  stays as Ctrl+R there left it.
- **Off the update loop, bounded.** The page asks on every typing
  pause with any text it likes. Before the parser's linear fix, `~_*`
  16 times took it 3 minutes; with it, 40,000 characters of the worst
  patterns still take 170 to 430 ms, too long for the loop at every
  pause. So the conversion runs in its own
  goroutine, one at a time; a text over 40,000 characters (the most
  Slack takes in a message) is not converted, and one that takes more
  than a second gets "No preview: slk took more than a second to lay
  this text out." while it runs on. Asks that come meanwhile wait, and
  only the newest converts once it ends ("No preview yet: slk is still
  laying out an earlier text."). `TestPageDraftPreviewNeverHoldsSlk`
  runs the review's texts through App.Update, shaped as
  `TestSendOfUnclosedMarkersReturnsAtOnce`: it returns in under 40 µs
  and each answers within the wait.

Rejected for the draft preview:

- **Drawing it in the page's script**: a second renderer, which would
  drift from what slk sends.
- **Previewing slk's box text instead of the page's**: the page writes
  its text a few times a second, so the preview would lag what shows.

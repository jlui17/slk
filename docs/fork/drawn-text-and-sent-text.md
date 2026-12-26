## Drawn text and sent text

A rich_text block becomes mrkdwn on two paths, and they use two
functions:

- **Drawing** goes through `blockkit.RichTextToDrawnMrkdwn`
  (`richtext_draw_fork.go`). It writes what the fork's renderer needs:
  a zero-width space where a style starts or ends inside a word, so the
  emphasis scanner can pair "*un*" in "unbelievable"; a guard before a
  marker inside a styled run; Slack's nested list heads (•, ◦, ▪ and
  1., a., i.); lists inside quotes; neighbouring sections on their own
  rows.
- **Sending** goes through upstream's `blockkit.RichTextToMrkdwn`,
  unchanged. Upstream now sends its output as the message's fallback
  `text` (`postMessage`, `sendWithChips`), which Slack shows in
  notifications, search and clients that ignore blocks. The sent
  placeholder (`selfsent_blocks_fork.go`) uses it too, so it matches
  what went out.

Why: before the merge the fork changed `RichTextToMrkdwn` itself for
drawing, and slk sent the text `mrkdwn.Convert` returned. Once upstream sent
that function's output, the zero-width spaces and the ◦ / ▪ heads would
have reached other people's notifications and search.
`TestRichTextToMrkdwn_SentTextHasNoDrawingMarks` pins the send side.

Rejected:

- **Keeping the drawing in `RichTextToMrkdwn` and stripping the marks
  before sending.** Every send path (`client.go`, `link_chips.go`,
  drafts) would need the strip, in upstream files, and one missed path
  leaks the marks.
- **A separate send function.** It would replace upstream's call in each
  send path, the same hooks for no gain; the draw callers were fewer and
  mostly in fork files already.

## Where the fork diverges in place: internal/ui/compose

- `internal/ui/compose/model.go`, `internal/slack/mrkdwn/parser.go`,
  `internal/ui/messages/blockkit/richtext_mrkdwn_user.go` —
  a name inside a word, in code, in a link or right after a link is
  sent as text, and a fence opened after text is a block:
  `TranslateMentionsForSend` hides the `@` and `#` of those places
  before upstream's loop and puts them back in what it returns
  (`hideTextMentions`), and the loop's test of a name it found asks
  `endsName` where the name ends and also `nameIsText`;
  `MentionsForEdit` leaves a token in any of those places in wire form
  (`textMentions.ifMention`); `sectionElement`'s choice is wrapped in
  `untilFence` and `notingLinks`, `fenced` notes where a block's
  text is (`notingCode`), a list item's text is parsed by
  `itemSection`, and `block` parses each element through
  `restOfFenceLine` (with three members of `mdState`, `lateFence`,
  `afterLateBlock` and `lateQuote`); `textToMarkdown` writes code through
  `codeSpanOfSomething`, since the parser no longer drops an empty pair
  of ticks. A rule upstream adds for where a mention
  starts belongs beside `nameIsText`, and an element of a section that
  upstream parses outside `sectionElement` is not stopped at a fence.
  See "Markers and names sent as text".

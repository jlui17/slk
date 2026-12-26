## Where the fork diverges in place: internal/ui/messages, internal/ui/thread

- `internal/ui/messages/blockkit/parse.go`, `render.go`,
  `internal/ui/messages/render_message.go`, `internal/ui/keys.go` —
  `plan` and `task_card` blocks (types in `blocks_fork.go`, parser and
  renderer in `plan_fork.go`; before, both drew
  `[unsupported block: ...]`). Hooks: two arms in `parseOne`
  (`case *slack.PlanBlock: return parsePlan(v)`, `case *slack.TaskCardBlock:
  return parseTaskCard(v)`), two arms in `appendBlock` (`appendPlan`, and
  `appendTask` with a blank lead for a lone `task_card`), a
  `PlanBlock, TaskCardBlock` case in `RendersBody` that returns true, which
  keeps the `msg.Text` fallback from drawing beside the rows, and in
  `render_message.go` the block branch sets `AttachmentFoldRows` from the
  blocks' `FoldRows` (the legacy branch appends to it instead of
  overwriting). The look is Slack's: no box, a collapsed header (status
  mark, title, `▸`) that opens onto one row per task on a `│` connector.
  The header's mark follows Slack's rule (`planStatus`): in progress while
  any task is in progress or pending, else error if any task failed, else
  complete when the plan has tasks and every one is complete. A plan the
  rule leaves open (no tasks, or a status slk does not know) draws `○`,
  as such a task's own row does. An
  in-progress mark turns while it is on screen; see "Plan marks turn only
  while on screen". The fold is the attachment cards' own: `z` and a click on any header row
  go through `ToggleAttachmentFold(At)` and `expandedAttachments`, and the
  renderer reads `ctx.Card.Expanded`, so a message with a card and a plan
  folds both together. A task's details, output and sources draw under its
  title when the plan is open, and their links reach the link picker
  (`taskCardLinks` in `messages/links_fork.go`). The `z` help text in
  `keys.go` names plans, so `golden/dialog_help.ansi` is re-blessed (that
  row only) and `wiki/Keybindings.md` says it too. `hide_title` and `icon`
  are not read: slack-go v0.29.0's `TaskCardBlock` has no fields for them,
  so a task always draws its title. A plan nested inside a legacy
  attachment's blocks draws its header and chevron, but folds only
  together with a card long enough to fold (`appendCard` ignores the inner
  `FoldRows`), and its in-progress mark stays a still `◐` (the legacy
  branch of `render_message.go` takes no `SpinRows`); Slack lists the plan
  block for messages only, so both were left unbuilt.
- `internal/ui/messages/blockkit/parse.go`, `render.go`, `types.go`,
  `internal/ui/messages/render_message.go`, `model.go`, `ephemeral.go`,
  `internal/ui/keys.go` — `container` blocks (type `ContainerBlock` in
  `blocks_fork.go`, named so that it is not taken for
  `block_action.go`'s `container`; parser and renderer in
  `container_fork.go`; before, a container drew `[unsupported block:
  container]`). Hooks: an arm in `parseOne`
  (`case *slack.ContainerBlock: return parseContainerBlock(v)`; slack-go
  v0.29.0 has the block, so the raw JSON goes through the one parse
  path), an arm in `appendBlock` (`appendContainer`), and a
  `ContainerBlock` case in `RendersBody` that returns true, which keeps
  the `msg.Text` fallback from drawing beside the containers. The parser
  keeps only what Slack applies: `default_collapsed` on a container that
  folds, `has_header_divider` on one that does not, and a width that is
  one of Slack's four (any other is standard).
  The look is Slack's as far as cells go: the attachment card's frame
  (`╭─╮`), the title bold with the subtitle muted under it, the blocks it
  holds drawn by their own renderers at the inner width, and a `├──┤`
  under the header where the app asked for the divider. A container that
  folds carries the plan's chevron after its title (`▸` shut, `▾` open)
  and shut is its header alone, title and subtitle, as Slack shows a
  collapsed one. The icon is not drawn: an image the size of a cell says
  nothing. Width: Slack's narrow, standard and wide are 320, 480 and 640
  px, drawn as 40, 60 and 80 cells (8 px a cell), and full is the pane's
  width; each is capped at the pane's, so in a pane narrower than 60
  cells every container is as wide as the pane.
  The fold is the attachment cards' own key and state. `z`
  (`ToggleAttachmentFold`) opens every card, plan and container of the
  selected message when any is shut and shuts them all otherwise
  (`TurnFolds`); a click on a container's header turns that container
  alone, as in Slack (`TurnFoldAt`), where a click on a card's fold row
  or a plan's header still turns the cards and plans together.
  `RenderResult.FoldRows` became `[]FoldRow`, a row and the container
  it turns (-1 for a card's or a plan's row), and the pane's
  `expandedAttachments` holds, beside each message's `ts`, a key per
  container he turned (`ContainerFoldKey`: the `ts` and the container's
  place among the message's containers that fold, in drawn order); a
  container with no key shows as its block says. The place and not the
  `block_id`: Slack tells an app to give a block a new id each time it
  updates the message, so a fold keyed by id would shut under the reader
  at every update of a report that is still being written. A host with
  no fold (an app's Home through `HomeBlockKitContext`, a legacy
  attachment's card: `ctx.Card.ContainerOpen` is nil) draws a container
  open with no chevron, where a shut one could never be opened. A form
  with a container is one slk does not draw (`View.supported`) and
  offers in Slack, as before. Its
  buttons are the message's: `ButtonActions` walks into containers
  (`blockButtons`, `ephemeral_fork.go`), as the page's `Buttons` reads
  `blocks.All`, so a button's place among the message's buttons is the
  same whatever is shut, and a click presses the one under it. A row of
  buttons inside a container is named by the section above it there, or
  by the container's title, never by a section outside the container.
  `b` lists the buttons the focused pane draws (`ShownButtonActions`,
  `action_prompt_fork.go`): a button inside a shut container is not
  among them, as on the page, and a message whose only buttons are shut
  away says "Its buttons are in a collapsed container: z expands it".
  The "b to respond" hint counts the controls inside containers too. A
  click on a link in a folding container's header opens the link and
  turns no fold (`reducer_mouse.go` asks `LinkURLAt` first). Its links
  reach the link picker (`linksOfBlock`), its text the invalidation
  walk (`walkForkBlock`), and its icon and the images inside it the
  message's images (`containerImageURLs`), so `Load images` loads one
  held there. Containers nest 4 deep at most (`containerDepthMost`): a
  deeper one parses as a block slk cannot draw, so a message built to
  nest without end costs a bounded walk. The `z` help text reads
  "expand or collapse folded parts" (`golden/dialog_help.ansi`
  re-blessed, that row only; the behavior test's row says it too). Not
  built: the `layout` block, which slack-go v0.29.0 does not have (it
  still draws `[unsupported block: layout]`), so a container inside a
  layout, the one nesting Slack allows, is not reached.
- `internal/ui/messages/model.go` — `PrependMessages` and `OldestTS` read
  past ephemerals (`ephemeral_fork.go`): paging anchors on the oldest
  message that is not one, the boundary guard compares against it, and the
  older page is merged by ts with the ephemerals ahead of it, the selection
  kept on its message. The hooks are `oldestNonEphemeralTS` in
  `OldestTS` and in `PrependMessages`' boundary guard. In this merge git
  auto-merged upstream's `oldest := m.messages[0].TS` above the conflict
  and dropped the `OldestTS` hook with the messages package's tests
  green;
  `TestOldestTS_ReadsPastEphemerals` (`ephemeral_fork_test.go`) now
  holds it in the package that owns it.
- `internal/ui/messages/render_message.go` — `RenderMessage` carries the
  fork's render inputs and outputs: `RenderContext` gains
  `WorkspaceDomain` and `ExpandedAttachments`, `RenderedMessage`
  `CodeBlockCopyLabels` and `AttachmentFoldRows`, and the body render takes
  the search terms, permalink chips and code-block copy labels, so the
  search highlight is drawn in the body rather than over the finished
  rows. Blocks go through `RenderMessageBlocks` with
  `BlockkitContextFork` (`render_message_fork.go`), and the interact hint
  is `InteractHint` (`links_fork.go`), which names `o` for a button's
  link, where upstream always says to open Slack (an ephemeral with
  pressable buttons still reads `b to respond`). `wrap_rows.go`'s
  `SelectedVariant` reasserts the selection tint after every reset
  (`ReapplyBgAfterResets`), so bare runs from block renderers take it;
  `wrap_rows_oracle_test.go`'s lipgloss oracle for it does the same.
  `WrapRows` builds the selected header through `SelectedContent`
  (`layout_fork.go`; a row with no header, such as a grouped reply, is
  returned unchanged), and upstream's direct row fill (`fillLines`) asks
  `lipglossFill` (`wrap_rows_fork.go`) right after its own width loop,
  passing the overflow that loop found, which fills through
  lipgloss for content the direct fill would not reproduce byte for
  byte: a row wider than the pane, no width, invalid UTF-8, a tab, CR or
  C1 control. The fork's own fill (`fillRows`) is gone; its oracle test
  caught those cases in upstream's.
- `internal/ui/messages/render.go` — a user mention is drawn inside an OSC 8
  link to the user's profile when `RenderSlackMarkdownOpts.WorkspaceDomain`
  is set (`profilelink_fork.go`), as the messages pane and thread panel set
  it, so a click on it opens the profile card (`profilecard.go`); upstream
  draws the mention plain. A `<url|label>` whose label is the URL of a
  Slack message draws as that message's chip (`PermalinkChips` in
  `permalinkchip_fork.go`), checked on the raw label before upstream's
  entity decode.
  Bold, italic (`renderItalics`) and strikethrough (`markStrike`,
  `strike_fork.go`) only mark their spans (`markSpan`), and `drawSpans`
  (`stylespans_fork.go`), the pass's last line, styles them once the
  links, mentions and emoji inside are drawn, keeping their escape
  sequences whole and turning the style back on after each inner reset;
  upstream styles on the spot, so lipgloss's strike cuts a `<@U1>` apart
  and prints it as text, the text after an inner span loses bold or
  italic, and `*_x_*` draws its underscores.
  Bold (`replaceBolds`) and strike share one scanner,
  `replaceDelimitedRuns` (`emphasis_fork.go`), so a `*` pairs only on a
  word boundary and against text, and `renderItalics` takes the same
  against-text check (`runHugsText`); upstream's bold regex pairs any two
  asterisks on a line, so "37 10 * * *" drew a bold space. Inline code is
  held out of the bold, italic and strike passes (`heldInlineCode`), where
  upstream draws it first and lets them style what's inside it. Rich text
  that styles part of a word reaches the scanner with a zero-width space
  between marker and letter (`runsToMrkdwn`, `richtext_runs_fork.go`,
  drawn through `RichTextToDrawnMrkdwn`; see "Drawn text and sent
  text"), so
  "*un*" of "unbelievable" still draws bold; `DropZeroWidthSpaces` removes
  the space once the markers are paired, and `y` (`app.go`) and the export
  (`export/markdown.go`, `export/channel.go`) call it so a paste carries
  none. Edit source reads `RichTextToMrkdwnUser` and never has it. A styled
  run whose own text holds its marker (a bold "5 * 3 = 15", an italic
  "snake_case") gets the same space before each inner marker
  (`guardInnerMarkers`), and the scanners never close on a guarded marker
  (`isGuardedMarker`, also hooked into `renderItalics`); typed mrkdwn has no
  guard, so a typed "*5 * 3 = 15*" stays literal.
  After each reset the text color put back is `RenderSlackMarkdownOpts.TextColor`
  (`textcolor_fork.go`), where upstream always puts back the primary
  color, and blockkit's `appendContext` renders through
  `Context.RenderMutedText`, so a context block's text after a bold span
  stays muted, as Slack draws it.
- `internal/ui/messages/highlight.go` — `HighlightSearchTerms` matches on the
  visible rune stream across escape sequences, so a term spanning a styled
  boundary (a colored token, an inline span) highlights as one run; upstream
  matches within one segment. Upstreaming candidate.
- `internal/ui/messages/blockkit/render.go` (+ `render_test.go`) — the
  `rich_text` arm draws in place instead of returning, which also makes
  rich_text nested in legacy attachments visible (it was dropped before);
  the host's body-block
  skip lives in `RenderMessageBlocks` in `render_fork.go`, mirroring
  `messages.MessageTextSource` and pinned by the panes' "appears exactly
  once" tests), a `table` arm (parsed by a `*slack.TableBlock` arm in
  `parse.go`), and the unsupported-block marker restyled as
  a warning badge; the zero-lines test retargeted to `RenderMessageBlocks`.
  Both panes' selected-variant builders reassert the selection tint after
  every reset (`ReapplyBgAfterResets`) so bare runs from block renderers
  take the tint.
- `internal/ui/messages/blockkit/richtext.go` — none: it is upstream's
  byte for byte, because upstream now sends `RichTextToMrkdwn`'s output
  as the message's fallback text. The fork's drawing rules live in
  `RichTextToDrawnMrkdwn` (`richtext_draw_fork.go`, with
  `richtext_lists_fork.go` and `richtext_runs_fork.go`): each list item
  behind the head `listHeads` gives it, as Slack draws nested lists (an
  ordered list numbers on across the deeper lists between its parts,
  markers cycle by indent through •, ◦, ▪ and 1., a., i., a nested list
  starts where its parent item's text starts; where each ordered list
  starts is `blocks.ListOffsets`, `internal/core/blocks`, which the
  page's lists start from too, so the two cannot count differently), one
  marker pair around
  neighbouring text and link elements that share bold, italic and
  strike (``~keep `x` y~``, where upstream wraps each element and drops a
  link's style), lists in quotes, the fence language, and neighbouring
  sections on their own rows (it does not call upstream's `mrkdwn.Merge`,
  which joins them). The hooks that pick it in upstream files:
  `MessageTextSource`, `legacyAttachmentText` and `BlocksCarryBody` in
  `messages/model.go`,
  the preview in `compose/preview.go`, and `convertAppView` in
  `cmd/slk/app_view.go`; the rich_text arm, table cells and task cards
  call it from fork files. See "Drawn text and sent text".
- `internal/ui/messages/blockkit/attachments.go` (+ `attachments_test.go`,
  `integration_test.go`, `messages/blockkit_integration_test.go`) —
  `RenderLegacy` draws each attachment through `appendCard`
  (`attachments_fork.go`), which wraps upstream's `appendLegacyAttachment`:
  it takes that function's `█ ` stripe prefix back off every row and puts
  the rows in a round box, drops the flat `Text` when the blocks carry the
  body, heads a Slack message unfurl with author, channel and local time
  in place of Slack's footer, and folds a long body. If upstream changes
  the stripe, `appendCard`'s `TrimPrefix` must follow. The stripe
  assertions in those tests now look for the frame, and the PagerDuty
  fixture renders expanded. `LegacyAttachment` gains `AuthorName` and
  `FromURL`, `RenderResult` `FoldRows`, `Context` `Card`; `golden_test.go`'s
  `█ deploy` assertion and the goldens with that card are re-blessed.
- `internal/ui/thread/model.go` (+ `TestNavigation` in `model_test.go` and
  `TestMoveUpFromFirstReplySelectsParent`) — `GoToTop`, which `gg` calls,
  selects the parent row, the thread's topmost, where upstream selects the
  first reply; pinned in `keyrouting_fork_test.go`.
- `internal/ui/thread/model.go` — the thread's parent entry and its
  list of entries are kept between frames (`parentRow`,
  `renderParentRow`, `setReplyList` in `viewmemo_fork.go`), where upstream
  renders the parent and hands the list new entries on every View.
  Upstream's later parent-row changes (selected tint, mention tint and
  pad, invisible border, button and link hits, hidden cursor, huddle
  view, sixel images) are ported into `renderParentRow`. An image
  landing for the parent invalidates the thread through upstream's
  `threadShowsMessage` (`reducer_io.go`), which replaced the fork's
  `ShowsMessage` check there.
- `internal/ui/messages/model.go`, `stale.go`, `internal/ui/thread/model.go`
  — a name resolving, a status change, a mark from another client, a
  reaction-nav step, a reload that brings back what is shown, older
  messages, a sent message's ts and (in the thread) a new reply, an edit
  or a reaction re-render only the entries they change. In the channel
  pane this now runs on upstream's `markStale` / `partialRebuild` and
  `stale.go`'s `markWhere` / `markAuthors`; the fork adds `markRelayout`
  (inline in `model.go`), and `markNavStale`, `markChangedStale`,
  `markColdEmojiStale` and `markMessageStale` (`invalidate_fork.go`),
  hooked where upstream still drops the cache. Upstream's user match
  `messageShowsUser` is widened by `RefersTo` through the exported
  `ShowsUser` (hooked in `SetUserNames` and `PatchUserName`), so a
  mention in a block upstream's text walk does not read (a task card) is
  redrawn. `stale.go`'s `walkBlocks` hands every block it has no case
  for to `walkForkBlock` (a one-line `default:`): table cells and a
  task's title, details, output and sources, so an emoji image or a
  channel rename inside a table, plan or task card reaches its row.
  `stale.go` reads the name map through `usernames.Store.Current()`.
  `PatchUserName` records only the patched user as seen (`seeName`),
  where taking the whole store would hide names other code wrote from
  the next `SetUserNames`. A
  debounced batch of emoji images (`HandleEmojiImageReady("")`) marks only
  the entries that drew a cold emoji, where upstream drops the cache. The
  thread pane's are the fork's own (`thread/invalidate_fork.go`,
  `renderReplyEntry`; `markUserStale` uses `messages.ShowsUser`), and
  upstream's `hasAuthor` first asks `parentDrawnBy`, which also counts a
  huddle parent's starter, so the parent redraws when the starter's name
  or status lands. Its `reconcileReplies` replaces upstream's
  cache-keeping thread reload (79e8bc7a), after upstream's hide filter.
  Every one is held to a full rebuild by `invalidate_oracle_fork_test.go`;
  the four upstream tests that asserted a nil cache after
  `PatchUserName` assert the re-resolved mention instead.
- `internal/ui/messages/model.go`, `internal/ui/thread/model.go` — a row
  whose author is still shown by id takes the name the pane's store
  holds as it enters the pane (`WithKnownNames`,
  `messages/knownnames_fork.go`; hooked in `SetMessages`,
  `AppendMessage`, `SetThread` and `AddReply`, and in the fork's
  `prependOlder`). A fetch gives a row the id as its name while the
  author is unknown and asks the resolver for the name; the answer and
  the rows reach the App on their own, and `PatchUserName` names only
  the rows a pane holds, so rows that came after the answer kept the id
  until the conversation was loaded again. The answer comes first
  whenever the fetch is still writing the cache as it lands: in 20 of 20
  fetches with another connection writing for 150 ms, and in none of 20
  on a quiet cache. Rejected: resolving at draw only (marks, prompts,
  the suppress rules, the page and the thread's breadcrumb read the
  row's name too), and naming the rows in the fetch as it returns them
  (the answer can still land between that and the rows' arrival). Held
  by `TestNameArrivedBeforeItsRows`, and with slk's own fetch and
  resolver by `TestUserResolved_BeforeTheRowsThatAskedForIt`.
- `internal/ui/messages/model.go` — the channel pane keeps the render
  cache of the width it was drawn at before (`widthSlot`,
  `widthcache_fork.go`), so a thread opening and closing switches
  between two cached widths, where upstream renders every message again
  at each width. `buildCache` and `partialRebuild` hook into it.
- `internal/ui/messages/render_message.go` — the body is styled by
  `renderBodyText` (`bodytext_fork.go`), which measures each line once and
  writes the bytes `styles.MessageText.Render` writes, where upstream
  calls lipgloss (`TestRenderBodyTextMatchesLipgloss` pins the bytes).
- `internal/ui/messages/render.go` — `substituteBgSGR` writes each
  escape's parameters through `writeSubstitutedSGRParams`
  (`sgr_fork.go`), which walks them in place; upstream's tokenizer
  (`splitSGRParams`, `sgrParam`) is deleted.
- `internal/ui/thread/model.go` — the thread pane sends the kitty uploads
  of the parent and replies on screen each frame (`flushVisible`,
  `kittyflush_fork.go`), where upstream sends every reply's on each
  layout change; the `flushKey` that gated it is gone. See "Kitty
  uploads follow the screen" below.
- `internal/ui/thread/model.go` — one line in `dropCache` bumps
  `replyMarks.content` (`contentversion_fork.go`): the thread page's
  signal that what the thread shows may have changed.

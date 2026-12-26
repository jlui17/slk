## Reading layout

Both content panes lay messages out for reading, in every theme:

- **A line cap.** Message text wraps at `min(message_width, what the
  pane leaves)` (`messages.TextWidth`; `message_width` defaults to 120,
  0 turns it off). The new-messages line, the thread's replies line
  and both compose boxes share that width. A code block is at least
  that wide and grows, up to all the pane leaves, to fit its longest
  line (`CodeWidth`): code wraps only where the pane is too narrow,
  since a split identifier or path is worse than a long block. Where
  it must wrap, a line breaks at the last space that fits and the next
  row starts at the next word; a run with no space that fits breaks at
  the block's edge, and a line's own indentation stays
  (`wrapCodeLine`). The copy label copies the source line. To leave
  blocks whole, prose is wrapped while the blocks are still held out
  (`wrapProse`).
- **A centred column.** In a pane wider than the text at the cap
  needs, the messages sit in a column of `ColumnWidth` cells (the
  selection bar, the gutter, the capped text and the three cells right
  of it) centred in the pane: `ColumnMargin(width)` cells of pane
  background on either side, the column taking an odd cell. A margin
  under `minColumnMargin` (4) is 0: a column a few cells off the edge
  reads as misplaced, not centred. Everything a message draws moves
  with it: the bar, the gutter, the body, reactions, cards, images and
  the sixel avatar, Block Kit buttons, the new-messages and replies
  lines, the thread's parent. A system notice (a join, a huddle) is
  centred in the column, as the day divider is; in a pane with a
  margin its text wraps two cells narrower than upstream's and its
  rows stop three cells short of the column's edge
  (`noticeWrapWidth`, `noticeInColumn`), so a selected notice is
  tinted across the column and no further, where `tintCells` would
  read the notice's padding as a code block and widen the tint.
  "-- more below --", "Loading older messages...", "No messages yet",
  "Loading messages..." and "No replies yet" start on the text column
  (`TextInset`), in a pane with a margin and in one without.
  - **The tint covers the column, not the pane.** A code block still
    grows to the right past the column, to four cells short of the
    pane's edge (`CodeWidth`); a selected message holding one stays
    one rectangle, every row tinted to three cells past the block's
    right edge, the three the column keeps right of its text, which
    leaves the pane's last column to the scrollbar (`tintCells`). The
    highlight of a message that mentions the user covers the same
    cells (`inColumn` draws both, from `SelectedVariant` and
    `WrapRows`), and the thread's parent is tinted the same way
    (`SelectedVariant`, `MentionVariant`). A drag highlight stops at
    the column's right edge too, or at the end of a wider code row
    (`columnPlain`).
  - **The pane's header rows and its scrollbar stay at the pane's
    edges.** The day divider, centred on the pane, is centred on the
    column too.
  - **Both compose boxes cover the column's cells**, the bar under the
    messages' selection bar and the text in their text column,
    wrapping at their text width (`columnCompose`, a text inset hooked
    into `compose.Model`); the placeholder is cut with "…" to one row,
    as the Slack app cuts it, and the attachment chips and the "can't
    post here" line start on the text column too. A pane too narrow
    for the inset draws the box as upstream does. In a pane with no
    margin the column is the pane, so the box spans it. The pickers,
    the paste preview, the typing line and the thread's status line
    span the column (`columnBox`). Upstream's draft preview is drawn
    for the pane's width, so it wraps where the sent message will, a
    code line included, and moved into the column: its title rule
    spans the column, its body moves the margin right as the sent
    message does (`columnDraftPreview`). A click, a middle click or a
    wheel notch in the margin beside the box, its popup or the rows
    around it does nothing (`composeBoxes` in `panellayout_fork.go`);
    with no margin the box spans the pane and nothing changes. The
    disabled box an unfocused split window draws its draft in
    (`compose.DraftView`, its "can't post here" line too) sits in that
    window's column the same way (`columnDraftView`,
    `columnBlockedPane`), so the box does not move when the window
    takes focus.
  - **Every pane centres on its own.** The margin is computed from the
    width each pane is drawn at: a window split, the thread beside the
    channel, the thread zoomed (`t`), a pane in upstream's full screen
    (`f`), in compact mode too. With no margin a pane does not
    centre, but the rules that do not need a margin hold at every
    width: the compose box, the code wrap, the parent's tint.
  - **Every pane builds its entries for its whole width with the margin
    in them** (`ShiftToColumn` in `WrapRows`; `RenderMessage` puts its
    hits, copy labels and image columns past it; the entry's
    `ColOffset` counts it), so each click and drag test still takes
    pane columns, and the caches, which key on the pane width, need
    nothing new.
  - **Only message panes centre.** The Drafts and Activity views and
    an app's Home tab draw lists and Block Kit of their own, at the
    pane's width.
- **A gutter** of 6 columns left of the text (`GutterCols`): the avatar
  in the channel pane (blank with `show_avatars = false`), the time
  right-aligned in the thread pane, which has no avatars. Row offsets
  (fold rows, spin rows, hits, sixel rows) count the rows `fillLines`
  really draws, at the fill width (the pane less its border and the
  reading column's margin): upstream's `RenderMessage` already wraps
  the header to fit beside the gutter (`headerBudget`), so `headerRows`
  counts its rows, and a body row too wide beside the gutter (the text
  width's 20-cell floor in a pane under 27 cells) counts as the rows it
  wraps to (`bodyRows` / `drawnRows`, counted once the label rows above
  it are known), as does a Block Kit or legacy attachment line, which
  the same floor lays out 20 cells wide (`placeBlockRows`: a fold row
  covers every row its line wraps to, and a spin row, block image or
  button starts on its line's first); the fast path relies on every
  gutter being 6 columns.
- **Grouping as Slack groups.** A message from the same author (user ID
  and display name, so a bot posting under two task names is two
  speakers) on the same day, under 5 minutes after the one above, with
  no divider between, continues it: no name row, no avatar, its time in
  the gutter on its first row (`core.Continues`, which the thread page
  shares). Slack documents no gap; 5 minutes is an assumption.
- **Spacing instead of rules**: one blank row between one person's
  messages, two when the speaker changes, one above and below each day
  divider and the new-messages line.

Why: slk was tiring to read. Text ran to 113 characters a line, every
reply carried a rule and a full name row, and one colour sat on names,
links and borders alike. With the cap, a wide pane (a thread in full
view on a large terminal) put all the text in its left two thirds and
left the right third empty; the column puts the text in the middle of
the pane, where the eye lands.

The cache rule ("Render caches") still holds with entries that depend
on their neighbours: a channel entry records whether it was drawn as a
continuation (`EntryPayload.Continuation`) and its spacer rows
(`Entry.Trail`), and a rebuild keeps an entry only while its neighbours
give the same answers (`groupingChanged`). The thread pane's replies
carry the same mark, and `setReplyList` redraws any reply whose mark no
longer matches (`regroupReplies`); its blank rows and dividers are
decorations built fresh. `layout_fork_test.go` and
`thread/grouping_fork_test.go` hold each grouping change to a full
rebuild.

**Focus is a shape and a colour.** A focused pane keeps the thick
border (`┏━┓`), in the `focus_border` role; unfocused panes stay rounded
in `border`. The colour alone would not do: coffee's focus border is
1.33:1 against its unfocused one, and meaning never rides on colour
alone (CLAUDE.md, "Status colors"). The sidebar draws the same
focused style as the other panes.

**Theme roles.** Colours come only from theme roles. Eight optional
roles (`core.ThemeRoles`: name, text_body, code, code_background,
focus_border, new_messages, online, time) each fall back to the colour
slk used for that job before (`styles.applyRoles`), so a theme that
sets none renders the same colours; `TestRolesFallBackToTodaysColors`
checks every built-in theme. Two fall back elsewhere, by the colour rule
(a colour that carries meaning is blue against yellow or orange, never
red against green): `online` to primary and `new_messages` to warning,
where upstream draws them in accent (green in most themes) and error
(red). The status bar's Disconnected, the start screen's failed
workspace and a warning toast are warning too, Connected, Active, a
toast and the status menu's current row primary
(`TestColorRule_*`). The page already followed it (shapes in ink, DND
amber, agent states blue and amber). A theme file that sets its own
roles, or a stock theme whose primary is not blue (Dracula, Rosé Pine,
Cobalt2), keeps its colours: those are the reader's. A config override
beats the theme's role, which beats the fallback. The built-in `coffee`
theme sets them all.

Rejected:

- **A cap as a share of the pane.** Reading comfort depends on
  characters per line, not on how much of the window the text fills; a
  percentage gives 50 characters in a narrow pane and 150 in a wide one.
- **Threading a column offset through the row renderer** instead of
  building each entry for the pane's width with the margin in it. Every
  place that turns a mouse column into a link, a pill, a copy label or
  a selection anchor, and the sixel painter, would have had to subtract
  the offset; building it into the entry leaves them all as they were.
- **Tinting the whole pane width** on the selected row, as before:
  with the column centred, a tint out to both pane edges reads as a
  band across the screen rather than the selected message.
- **Layout per theme.** Other people use this fork; the layout applies
  to every theme, and only colours vary.
- **New roles that replace existing keys.** Every role is optional with
  today's colour as its fallback, so no existing theme or override
  changes.

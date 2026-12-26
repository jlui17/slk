## Pins and bookmarks, the direct messages' order, search in the conversation, the thread at full screen

Pins and bookmarks, the direct messages' order, search in the
conversation, Ctrl+] and the thread at full screen
(`threadpage_pins_fork.go`,
`threadpage_landing_fork.go`, `threadpage_dmorder_fork.go`,
`threadpage_searchhere_fork.go`, `internal/gui/pins.go`, `landing.go`,
`listsort.go`, `searchhere.go`, `pins.js`, `landing.js`, `listsort.js`,
`searchhere.js`, `threadkey.js`, `zoom.js`):

- **Pins and bookmarks are a view of the page's own** (`slk.cover`), opened
  by `p` and `B` or two rows in the conversation header's ⋯ menu, with
  the dialog's keys (`j`/`k` across both lists, Tab, `g g`, `G`, `/` to
  filter, `r` to read a failed list again, Enter, `O`, Alt+O, Esc, `q`).
  `pins-list` reads both lists as the dialog does on every open
  (`readPinsBookmarks`, shared with it); the dialog never opens.
  `pins-open` names its row by list, index and key, refused when the
  row changed, and runs the dialog's Enter: `openPin` with its
  `pinOpensAsLink` and `pinLocation`, so a reply opens its thread; a
  bookmark to this workspace through `reduceLinks`. A bookmark slk
  would hand to the browser, and a pinned file, open from the page in a
  new tab: through slk they would ask the terminal to confirm. slk
  cannot pin or unpin, so neither can the page.
- **A landing** (`landing` part): a message a page action moved slk to,
  which the page selects once it shows it, in the column it shows in.
  The page's selection is its own, so slk's moving there is not enough.
  When the message is older than the page's window of the conversation,
  `landingPart` widens the window to hold it.
- **The direct messages' order** is the sidebar's own state
  (`SetSortDMsByRecency`): `sidebar.PageSection.Sort` carries it, the
  list draws it beside the section's name ("Recent" or "A–Z"), and
  `dm-order` sets the order the page asks for, not a flip, so a click
  that crosses a change made in the terminal lands where the reader
  meant. The terminal's control focuses the sidebar; the page's moves
  nothing.
- **Search in the conversation is slk's `/`.** The search view's scope
  (All of Slack, or the conversation; Tab switches it, and `/` in the
  conversation's column opens it there) sends `search-here`, which does
  what Enter in slk's search prompt does, generation and status line
  included, and brings the answer back through
  `reduceChannelSearchResults`. `search-step` is `n` and `N`
  (`searchStep`), naming the query and the match the page shows, so it
  is refused once slk's search moved on. The `search-here` part is slk's
  search, whichever view started it; the page draws it as a bar under
  the conversation's header, marks its terms (CSS highlights, folded as
  `text.Fold` folds), and selects each match by a landing. Esc there
  ends the search, as Esc on it does in slk. Both wait while the
  terminal has a prompt open.
- **Ctrl+] closes the thread**, as `q` does: in slk it never opens one
  again either.
- **`t` puts the thread at full screen** (`zoom.js`), as slk's `t`
  zooms its thread, and so does the button before the ⋯ menu in the
  thread's header: the channel list and the channel column go, the thread keeps
  its reading width and its box, and its header names the channel. `t`
  again, the button, or the thread closing goes back, and a list hidden
  with Ctrl+B before stays hidden. The zoom is the page's own: it does
  not zoom slk's terminal, and slk's `t` does not zoom the page. A
  hidden column takes no space, so the look report (`look.js`) does not
  count it seen, and `h` and `l` skip it. In the t3 look the pinned
  sidebar stays: the zoom fills the Slack part of the page, right of the
  sidebar, in the Slack view and in the pinned thread view, at every
  width, and the sidebar's rows stay where they were, so a press on one
  right after `t` acts. `h` from the thread reaches the sidebar, and
  opening another pinned thread keeps the zoom (the reader asked for a
  full thread). In the pinned thread view, where the thread already has
  the pane, `t` changes only the button, the key line's hint and the
  thread column's 1 px left border at 1100 px and up; the Claude Code
  panel stays as it was. `zoom-sidebar.mjs` checks it at 1440, 1100 and
  760. Before, the zoom hid the sidebar too.

Rejected for these:

- **A flip action for the order**: two clicks crossing a terminal toggle
  would undo each other.
- **The page asking Slack for a conversation's search** (`in:#channel`
  in the workspace search): it asks Slack, not slk's cache, and has no
  next or previous match.
- **Letting slk's move select the message on the page**: a page reading
  `pendingLinkNav` alone does not select it, and a pin or a match
  outside the page's window would not be drawn.

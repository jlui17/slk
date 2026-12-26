## Key collisions kept on the fork's side

Upstream bound keys the fork already used. Each collision keeps the
fork's key, upstream's code stays in place, and no new key was made up
for it:

- **`z`** folds the selected message's cards and plan (fork). Upstream's
  `z`, "next channel with mentions", has no key: `NextMention` is an
  empty binding and its arm in `handleNormalMode` sits below the fold's.
  Upstream's `Z` (previous channel with mentions) works. The fold takes
  `z` only with a message pane focused, so the sidebar could give it to
  the jump; not built.
- **`p`** opens the conversation's pins (fork; `B` bookmarks). Upstream's
  `p`, "go to the open thread's message in its channel", has no key
  (`JumpToParent` is empty, `jumpToThreadParent` stays); its `''`
  back-jump works.
- **`t`** zooms the thread (fork). Upstream's `t` switched an app DM
  between Home and Messages and went with upstream's App Home; the
  fork's App Home uses `m`. Upstream's `f` full screen stays beside `t`.
- **`ctrl+x`** opens $EDITOR (fork), in insert mode for the draft and
  now in normal mode for upstream's "show the selected message";
  upstream's Ctrl+E does nothing in normal mode.
- **`n`, `f`, `w`, `[`, `]` and `u` on the page's pinned threads** (t3
  look, "Pinned threads" below) mean New thread, pin or unpin, snooze or
  wake, the previous and next pinned thread, and Undo while a move's
  toast shows, where slk's terminal binds them to the next search match,
  full screen of the focused pane, opening the page, narrowing and
  widening the sidebar, and the Activity view's unread-only filter (the
  page's Activity view keeps its `u` while no toast shows). This breaks
  the page's rule that a key means what the terminal's means, and is
  provisional: each is one line of `slk.pinned.keys`
  (`look-t3-pinned.js`), and the terminal's keys are unchanged. `n`
  keeps "Older match" while the search in the conversation is open.

Why: these keys are in daily use in the fork, and its docs and help
overlay already name them. Rejected for now: retiring `t` for upstream's
`f` (they differ: `t` keeps the sidebar and works at any width), and
moving the fork's keys to free upstream's, which changes keys people
already press.

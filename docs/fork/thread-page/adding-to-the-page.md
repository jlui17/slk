## Adding an action, a question, a part or a view

Adding an action:

- **Go.** One file `internal/gui/<action>.go`: `const Action<X>`, its
  argument struct, and a row in `actionArgs`. One file
  `internal/ui/threadpage_<action>_fork.go`: `do(a, act)` returning a
  command and a `pageOutcome` (`Done`, `refused(why)`, `Failed`, or
  `Pending` with an `awaits` key that `settle` later passes to
  `settleOutcome`), and a row in `pageActions` with its `targets`
  (`quiet` for one that takes no outcome and no id, as `draft` and
  `complete-list` do: a page typing for minutes would wear them out).
  `reducePageAction` runs `refusePageTarget` first, notes the outcome
  and ignores an id it already took. An action on a message takes
  `threadOrChannelTargets` and finds the message with `a.pageMessage`,
  so it works in both columns; add it to the cases of
  `TestPageMessageActionsWorkInBothColumns` and its refusal test.
- **Page.** One script `internal/gui/assets/<action>.js` (listed by the
  server on its own) calling `slk.action({name, label, key, icon,
  order, applies(msg), run(msg)})`; `run` usually calls
  `slk.act(action, msg, fields)`, which posts the action with
  `slk.target(msg)` and shows a refusal or failure under that message.
  The bar and the key line read the registry, after Move, by `order`
  (the key line by `line` when an action sets one). An action with no
  icon has no button on the bar; one that acts on a message belongs in
  the More menu too (`more.js` lists them by name).
  Keep the `msg` object (find it again with `slk.find(msg)`) and listen
  on every `.stream-in`, so the action works in both columns.

Adding a question: declare its kind once, `const ask =
slk.ask.kind('<name>')`, and ask with `ask({ el, msg, put, answers,
dismiss, focus })`, plus `since` and `missed` for one that opens on
slk's answer and `target` for one whose target is more than its
message (the contract is at the top of `ask.js`); its answer names
everything the question showed that slk could see change, and slk
compares it. The
question's own script keeps no state of it and handles none of its
keys. A click that asks selects its message first. Add an opener for it
to `tools/pagetest/questions/stub.mjs`: the questions checks fail until
it has one, then walk it through every row of their matrix.

Adding a part:

- **Go.** A type and `Set<X>` in its own file in `internal/gui`, which
  calls `s.keep(emptied, s.render("<name>", ...))`; a feeder in its own
  `internal/ui` fork file with `feed(a)` (compare a small key, return
  when it matches; the clock is `a.threadPage.now` and `day`, never
  `time.Now()`) and `forget()`, and a line in `threadPageParts`
  (`partOf[*<feeder>]` finds it there for an action that needs it).
- **Page.** A slot in `index.html` if it needs one, and
  `slk.part('<name>', (html) => ...)` in its own script. A part that
  draws on messages registers in `slk.marks` with `clear()` and
  `apply()`, and finds messages in both columns.

Adding a view:

- **A view slk shows** (an app's Home, pins). Go: a row in `pageViews`
  (the `View`, the page's name, its title, `open` as Enter on its
  sidebar row with `KeepFocus`, and `off` when slk may refuse it); a row
  in `pageListViews` and its shape in `gui.viewIcons` if the list
  carries it; its part `view-<name>` as "Adding a part" says, whose
  feeder feeds only while `shownPageView` is its row and compares its
  rows before it renders; and an action for each of the view's keys
  with `workspaceTargets`, whose `do` starts with `refuseView`. Page:
  `views-<name>.js` pushing `{name, open, keys, more}` onto
  `slk.viewDefs` (the shape is in `views.js`'s header); `views.js` draws
  it, moves its selection, names its keys in the key line (those that
  apply to the selected row) and in All keys (every key of every view,
  from the mode's `all()`), and marks its row in the list.
- **A view of the page's own** (as search is): a script that builds a
  header and a body and calls `slk.cover({head, body, closed})` to show
  them in the conversation's column and `slk.cover(null)` to go back;
  `closed` runs when anything else takes the column. Its keys work only
  while the keyboard is in that column (`slk.col === channel`) and no
  layer is open (`slk.top()`), and a key the terminal gives a meaning
  keeps it there (`a` and `A` pass through the Inbox). With a
  row in the list (as the Inbox has): a `gui.ListView` from `listPart`,
  `slk.ownViews[name] = show` so the row's click and Enter open it, and
  its group in `allkeys.js`'s list.

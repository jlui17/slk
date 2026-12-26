### What a pinned page package must use

`pinned.js`, `picker.js` and `threadstate.js` hold the page's rules as
every script does ("One rule per class, not per case" in the page's
section): each move below has one function, and
`tools/pagetest/static.mjs` fails on a script that goes around it.

- Change the frame's view: `slk.pinned.view(v, since)`
  (`look-t3-pinned.js`); it answers `false` when it may not.
- The design's keys: `slk.pinned.keys` (`look-t3-pinned.js`),
  registered with `slk.key(keys, fn, help)` or `slk.action({...})`
  (`page.js`).
- Show a part: `slk.part(name, apply)` (`page.js`). Every part applies
  inside `slk.watchTyping`; a field that writes to a target names it
  with `slk.writesTo(field, target)` (`page.js`).
- Move the cursor: `slk.cursor(el, since)`, and the caret in the field
  that has it, `slk.caret(el, start, end, dir)` (`page.js`).
- Select a message: `select(el, since)`; move the keyboard's column:
  `slk.focusColumn(col, since)` (`select.js`).
- Own a keyboard list (the sidebar's rows, the picker's lists, a
  menu): `slk.rows(name, rows, key, { wrap, mark })` and its
  `kb.set(el, since)`, `kb.move(d)`, `kb.mark()` (`page.js`).
- Whether the page may move anything now: `slk.may(since)` (`page.js`).
- Post with a token: `slk.post(action)` (`page.js`), which takes the
  request's own token; `slk.act(a, msg, fields)` for an action that
  needs only its message; `slk.track(id, settle)` for where it stands.
- Register a late arrival (an answer that opens, selects or moves):
  `slk.late(name, { asks })` (`page.js`), then its `since()`, `of(id)`,
  or `ask()` for an ask that is no post.
- Run an action: `slk.runAction(a, drawnFor)` (`page.js`); the message
  an action acts on now: `slk.target.message()` (`target.js`).
- A field that shows what slk found for its text (the picker's
  search): `slk.results(el, text)` (`page.js`).
- Open a layer for a row: `slk.layer({ name, rank, open, el, mode,
  target, close, inPlace, repeats })`, ranks in `slk.rank`,
  `slk.keepField(layer, panel, field, close)` and `slk.endBy(e, layer)`
  (`page.js`); its placement by the message it targets,
  `slk.placeLayer(layer, { hang, right, scroll })` (`target.js`).
- Ask a question: `slk.ask.kind(name, { over })` once as the script
  loads, then `ask({...})` (`ask.js`).
- Say something: `slk.toast(text, kind)` (`toasts.js`): kind `'done'`
  for what an action did (a toast), `'refused'` or `'failed'` for why it
  did nothing (the key line).

The checks that walk a package's new things by themselves:
`static.mjs` (every script in `internal/gui/assets`), `targets.mjs`
(every key in
`slk.keys` and `slk.actions` under every view and cover) and
`hints.mjs` (every key line hint of each kind of message the stub
shows). The checks that walk a registry but fail until the package adds
its case by hand: `late.mjs` (`things`, one per `slk.late`),
`rows.mjs` (`cases`, or `once` with the reason, one per `slk.rows`),
`results.mjs` (`cases`, one per `slk.results`), `layers/setup.mjs`
(`layers`: an opener and the layer's own keys, which `layers-keys`,
`layers-alike`, `layers-review`, `layers-mods` and `layers-held` walk),
`menus-outside.mjs` (`ways`: how the mouse and the key open each menu), `targets.mjs`
(`openers`, one per layer with a `target`), and
`questions-answers.mjs`, `questions-lost.mjs` and `questions-late.mjs`
(`openers` in `questions/stub.mjs`, one per `slk.ask.kind`).
`lib.mjs`'s stub serves
`fixture/pinned/day.html` as the `pinned` part unless a check serves its
own (`''` for none), so every check runs with the sidebar on the page in
the t3 look; a check that measures a column or the key line takes the
sidebar's width from `#pinned`.

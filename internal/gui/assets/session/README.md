# session.js, in parts

The Go server joins these files, in name order and with nothing between
them, into the one script the page loads as `session.js` (`assetText`, in
`internal/gui/server.go`). An error names a line of the joined script.

`10-the-panels-parts.js` and `90-the-end.js` are not whole on their own:
all of `session.js` is one long function, so that its names stay inside
it, and the first part opens that function and the last one closes it. The
parts between are whole statements inside it.

A feature of its own is a script of its own beside this folder. What must
be inside `session.js` goes in the part it belongs to, or in a new part: the
numbers leave room.

- `10-the-panels-parts.js`: The panel's elements, and what slk's drawing says of the session (running, resumes, wakes, starting). A new state of the session, or a new slot of the panel, goes here.
- `15-his-words-kept.js`: What he typed in the box, kept by thread over a draw and a reload. What a write in the box must not lose goes here.
- `20-draw.js`: draw(): what the page puts where when slk's part changes, and the fits of the panel's height, controls and placeholder. A new thing to place at each draw is called from here; its code goes in its own part.
- `25-folds-and-turns.js`: The transcript's folds: a turn's fold and its line, a tool call, the background work; what o and r open. A new line of the transcript that opens goes here.
- `30-scroll-and-glide.js`: Where the transcript stands: its end, the hold, the glide, following a new line. Anything that sets the transcript's scroll position goes here.
- `35-enter-and-leave.js`: The keyboard coming to the panel and leaving it, hiding and showing the panel, a new session. What moves the keyboard in or out goes here.
- `40-his-message.js`: Sending an action to slk, and his message before slk has it. What shows between his press and slk's answer goes here.
- `45-the-buttons.js`: What each press does: answer, interrupt, stop, start, continue, submit. A new button or act of the panel goes here.
- `50-the-box.js`: The box he writes in: its height, its target, its one button and what that says. The look and the state of the composer go here.
- `55-keys.js`: The panel's keys, and the hints and rows that name them. A new key goes here; what it does goes in the part of its feature.
- `60-the-options-menu.js`: The menus of the options row: opening, the permission modes, the search in a menu, moving in it. How a menu opens, draws and moves goes here.
- `65-choosing-an-option.js`: What choosing a row of a menu does, what shows until slk has it, and the menu as a layer. A new kind of choice goes here.
- `90-the-end.js`: What the button to the end counts, and what the panel gives the other scripts (slk.session). Only what another script calls goes here.

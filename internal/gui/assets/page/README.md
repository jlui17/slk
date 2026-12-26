# page.js, in parts

The Go server joins these files, in name order and with nothing between
them, into the one script the page loads as `page.js` (`assetText`, in
`internal/gui/server.go`). An error names a line of the joined script.
Each part is a whole script on its own.

A feature of its own is a script of its own beside this folder. What must
be inside `page.js` goes in the part it belongs to, or in a new part: the
numbers leave room.

- `10-his-act.js`: Which events are the reader's, and the act they open and close; the state of his press. A new kind of act goes here.
- `12-keys-typed-on.js`: Keys that come after the box he typed in closed. Only that rule goes here.
- `14-the-event-gate.js`: gate(e), which every event of his passes first, and how a press ends. What drops or lets through an event before any listener goes here.
- `20-slk.js`: The slk object the other scripts use: parts, actions, modes, layers, slk.post. A new thing every script may call goes here.
- `22-rows-and-results.js`: Lists of rows the keys move in, and fields with results. What every list or results field shares goes here.
- `30-when-it-showed.js`: The click guard's first half: when a control was first seen, what counts as a control, how a control is named. A new kind of control goes here.
- `32-what-moved.js`: The click guard's record of where each control was: the measure, what it found, what asks for one. What a measure reads or keeps goes here.
- `34-his-scroll.js`: Changes by slk and scrolls by him, by a script or by a glide, and whether a stream follows its end. A new way to scroll, or a rule on whose scroll it was, goes here.
- `36-what-he-aimed-at.js`: The decision on a press: does it act on what he aimed at, or is it refused. A rule that refuses or lets through a press goes here.
- `40-where-he-chose.js`: What a field writes to, and slk's place and its counter. What a write names goes here.
- `42-landings.js`: Where each request's answer puts the keys, and what each action moves: tables, a row for each action. A new action's rows go here.
- `44-the-choice.js`: The one record of where he put the keyboard, and who may change it. Only that record goes here.
- `46-where-the-keys-are.js`: Reading where the keyboard is now, for the choice and the gate. A new place for the keyboard goes here.
- `50-names.js`: What the page calls a message, a layer or a conversation when it speaks of it, and the record of those names. A new wording of a name goes here.
- `55-the-wait-for-slk.js`: Keys that wait for slk's answer: admit, giving up, what the key line says meanwhile. A rule on waiting goes here.
- `57-the-send-guard.js`: A send whose target slk moved is kept back. A rule on what a send goes to goes here.
- `60-layers.js`: What all layers share: Tab, Esc, a press outside. A new layer's row in outsidePress goes here; the layer goes in its own file.
- `65-the-readers-token.js`: The token an answer needs to move the cursor, and slk.late. What may act after a wait goes here.
- `67-the-cursor.js`: Moving the cursor and the caret, a box's height, giving the cursor back after a draw. Anything that calls focus() goes here.
- `70-commits.js`: Pulling slk's commits and putting their parts on the page. How a part arrives goes here.
- `72-lists-drawn-again.js`: slk.keyed and slk.swap: a list drawn again takes out only what changed. How a list is compared goes here.
- `74-streams-keep-their-place.js`: A stream of messages stays where he reads as its content or its box changes. What keeps a stream's place goes here.
- `76-outcomes.js`: Where each action he sent stands, and which types slk marks. How an outcome settles goes here.
- `80-notes.js`: Notes and marks under messages. A new note goes here.
- `82-keys.js`: The page's key listeners and the names of keys. A key of one feature goes in that feature's file.
- `84-the-key-line.js`: The hints at the page's foot. How a hint is ranked or drawn goes here.
- `86-what-can-run.js`: The list of actions that can run now. What every such row shares goes here.
- `90-layout.js`: The columns' widths, and what runs once every script is loaded. What depends on the window's width goes here.

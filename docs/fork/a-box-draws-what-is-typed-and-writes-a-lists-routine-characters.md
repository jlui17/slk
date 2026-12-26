## A box draws what is typed, and writes a list's routine characters

The four message boxes of the page (the reply box, the channel's, the
edit box, the Claude Code panel's) showed their text as typed: stars
round a bold word, a person's name as plain letters, each list number
typed by hand. They now draw the text as the message will read, and
write the characters a list, a quote or a pair of marks always needs.
The text of a box is still the string of its textarea: what is sent,
saved as a draft and read by every check is unchanged.

- **The view is a layer over the textarea** (`richview.js`,
  `richview.css`, `slk.richView.attach`). The textarea keeps the caret,
  the selection, the keys, undo, paste and the input method, and paints
  no letter (`-webkit-text-fill-color: transparent`). A layer over it
  draws the same string, one element a line: bold, slanted and struck
  words, inline code, a code block's well, a quote's bar, links, a
  list's marks, and in the Slack boxes a person, group or channel as a
  chip. Marks stay in the string and are drawn dimmed.
- **No style moves a letter.** The caret is the textarea's, so a letter
  must sit where the textarea has it. The stylesheet sets no font,
  padding, margin, border or letter spacing on a piece of text: bold is
  the bold ink with a stroke, and slanted words are a skewed copy laid
  over letters that stay in the line unpainted (the slanted face has
  its own widths). A span alone can move a word to the next row, so the
  layer never wraps a line itself: a hidden meter lays the line out as
  plain text, and the layer is cut into rows where the meter wrapped.
- **A list's figures are of one width** (`tabular-nums` on the
  textarea, which the layer copies), so the words of a list's items
  start at one place. The font shorthand of a computed style then reads
  empty, and a canvas given `cs.font` keeps its own 10 px type: the
  reply box and the Claude Code box cut their placeholder to fit a line
  of that type, and showed words a third wider than the box (906 px in
  666, 498 px in 359). A script that measures in a field's own type
  gives its canvas `slk.canvasFont(cs)`, the type part by part, and
  `static.mjs` fails a read of the shorthand. The placeholder keeps the
  face's own figures, which are the ones a canvas measures.
- **One draw a frame**, of the lines that changed. Text a script sets
  (a draft from slk, a failed send's words given back) raises no input
  event, so each textarea gets an own `value` property that draws after
  the set; the boxes' code has no call into the layer for it.
- **Which names are chips is slk's answer.** A name is a chip only when
  a send turns it into a mention. The page asks about each word after
  an `@` or `#` through the lists a box completes from:
  `GET complete?box=&list=mention-names|channel-names&q=word` answers
  with `compose.Completer.SendNames`, the names
  `TranslateMentionsForSend` rewrites that the word may start, and
  `list=emoji-names` says whether a name is one of the workspace's own
  emoji. The page asks once a word, after `complete-list` has slk hand
  the lists over (one ask serves the layer and an open list both), and
  until slk answers a name is plain. The standard emoji come once, as
  the page loads (`GET emoji-names`, `emojinames.go`).
- **A standard emoji's name becomes the emoji** in the Slack boxes when
  its closing colon is typed, in a paste, in a pick from the list, and
  in a message opened for editing; never inside code, after a backtick
  that is not closed yet (he may be writing code), or in a word that
  holds `://` (an address). A name with a colon of its own against
  another colon stays as typed too (`std::thread::spawn`,
  `::warning::disk`): of the name slk's converter sends text `std:`, an
  emoji named `thread` and text `:spawn`, and of the character it would
  send an emoji element named by the character, which nobody has seen
  Slack take. Left as typed, such text goes out as it does from the
  terminal's box. The edit box compares a save with the text
  after that conversion, so an untouched edit still changes nothing.
  slk's own draft arriving in a box is not converted: the page would
  write the change back into slk's box while the terminal may be typing
  there. A name left in the string is drawn dimmed. The Claude Code box
  keeps names as words. A box then sends the character where the
  terminal's box sends the name, and Slack's copy of a message may name
  the emoji either way, so the guard that keeps a failed send's text
  from being offered twice (`saidSame`) reads an emoji and its name as
  the same.
- **The typing helpers** (`typinghelp.js`). Each is a function of the
  string and the selection that answers the new string and selection,
  or nothing to leave the key to the browser (`keyEdit`, `pasteEdit`).
  The key that starts a new line writes the next list item with its
  number, and the next quoted line; on an empty item or quoted line it
  ends the list or quote. Tab and Shift+Tab move an item in and out.
  Backspace at the start of an item's words takes its mark. A mark
  typed over a selection goes round it, and never takes one off. The
  Slack app's keys do what they do there: ⌘+B, ⌘+I, ⌘+Shift+X and
  ⌘+Shift+C put a pair of marks round the selection or take the pair
  off, and ⌘+Shift+7, 8 and 9 make its lines a numbered list, bullets
  or a quote. A link pasted over a selection takes it as its words,
  unless a bracket in the link or a square one in the words would end
  the link early. A chip is one unit to the caret. No helper acts
  inside code or while an input method composes. The Claude Code box
  writes Markdown's marks.
- **A number he typed stays as he typed it.** A helper writes one
  number, the item's own: the item above it at its level plus one.
  Under the caret's line it moves on only the numbers that counted on
  one by one from the line the key changed, which are the ones a
  helper wrote or would have: under "2. yes" and "5. no" the next item
  is "6.", and a new item in the middle of 1, 2, 3 makes the 2 and 3
  under it 3 and 4. Where an item leaves its list (its mark taken, or
  the list ended on it) or goes out a level, the items that counted on
  from it start from 1, a list of their own. No line above the caret
  changes, and none inside a code block; a line of code ends a run.
  `1)`, `+` and `•` follow the same rule, though slk's converter sends
  them as plain text. A number of more than three digits starts no
  list ("2026. was a good year"). Before, every key renumbered the
  whole list from its first number, which rewrote "5. no" to "3. no".
- **Enter sends in a list and in a quote**, as in plain text, and
  Shift+Enter writes the next item or quoted line. With Enter set to
  start a new line, Enter writes it and ⌘+Enter sends. In an open code
  block a plain Enter is a new line of the block and ⌘+Enter sends; the
  key line and the send control's key say so while the caret is there.
  The key line names the new-line key for what it does at the caret
  (`Next item`, `End list`, `Quoted line`, `End quote`). Chosen on a
  mock against Enter writing the next item.
- **A helper writes as typing does** (`slk.writeText`): the stretch
  that changed goes in through the browser's own insert
  (`execCommand('insertText')`), so one undo takes a helper back and
  the layer hears an input. After `setRangeText` or a set of `.value`,
  ⌘+Z did nothing, for the write and for the typing before it.
- **What is drawn that is no letter.** A mark is `--ink-muted` where
  the box's text is the name ink (the T3 look). In the slk look the
  text is the body ink, 1.64:1 above `--ink-muted`, so there a mark is
  `--ink-muted` taken 15% toward the box's ground (`--rv-mark`): 2.07:1
  under the text and 4.65:1 on the ground in the default theme (the T3
  look measures 3.36:1 and 5.28:1 light, 2.31:1 and 7.49:1 dark). A
  backtick of inline code has a 0.4 px stroke, being the smallest mark.
  The ground of inline code reaches 1 px past its letters in the T3
  look. The slk look's face draws a backtick at the left of its width,
  1 px clear of the letter after it and hard against the one before, so
  there the ground starts with the letters and ends 1.2 px before their
  end: both backticks stand a pixel clear of it in each look. That
  ground is a wash in every look, so a selection shows under it; the
  slk look has no `--inline-code`, and 11% of the body ink is what
  `--raised` is on a box's ground. A
  strike ends with a row's last word: the white space a row ends in is
  moved out of the struck span. A chip that a row's end cuts is two
  pieces, round at the outer ends, square at the cut, with the wash
  ending there with the name. A code block still open at the text's
  end has its well end 2 px under its last row, where the caret is; in
  a box whose textarea has no padding under its text, the layer is
  2 px higher than the textarea for as long as the text ends so.
- **The layer reaches no further than its box.** Its height is the
  textarea's as of its last draw. `slk.fitToText` lays a textarea out
  at its least height to read what its text needs, and the Claude Code
  box asks there how much room the panel has left. A layer still as
  tall as the text it drew hung under the box at that moment and
  counted as the panel's overflow: under the thread at 760x900 the box
  took 156 px where it had room for 200, and showed its text 44 px
  short of its end, the caret's line out of view. The stylesheet holds
  the layer to its wrapper's height and the 2 px of an open well
  (`max-height`), so it follows the textarea down with no draw.
- **A draw that throws** would leave a stale layer over text the
  textarea does not paint. The textarea then paints its own text and
  the layer shows nothing (`rv-plain`), the fault is logged once, and
  the next draw that goes through puts the layer back.
- **What holds it.** `tools/pagetest/typinghelp.mjs` runs a table of
  keys over the helpers with no browser, then real keys in every box:
  what a key writes, what one undo takes back, what Enter sends, what
  the key line says. The box contract's `drawn` rows ask the browser
  where the textarea has each letter the layer draws (a point in a
  letter's left half puts the caret before it) and fail on one more
  than a pixel off, with the text typed, scrolled, at rest, and given
  back by a failed send; `drawn plain` makes a draw throw, `drawn
  pieces` measures the strike, the open well and a mark's step under
  the text, and `drawn measured` lays a box out at its least height
  under a taller drawing. `scroll-more` scrolls each box's text by the
  wheel alone: the layer hears the textarea's scroll, what it draws
  goes where the text went, and the scroll asks slk for nothing. The
  contract's `placeholder` row measures the placeholder as the browser
  lays it out, not by a canvas.
  `TestSendNamesAreTheNamesASendRewrites` and
  `TestPageComplete_NamesASendMakesAMention` hold every name slk
  answers to one a send rewrites, and
  `TestSaidSame_AnEmojiAndItsNameReadTheSame` the guard's reading of an
  emoji.

Measured on the prototype the layer was ported from, with 120 invented
texts (33,086 characters) at three widths: no character on another row
than plain text, and 0 to 26 more than a pixel from their place, all in
rows where a mark follows Japanese text or an emoji.

What a key costs, measured on the page itself in the reply box
(headless Chrome on the stub slk, one character typed at a time, the
median of 30 keys at the text's end and of 22 in its middle). The time
is the key's own edit with every listener of the page, plus the script
of the frame in which the layer drew, plus a forced layout; the
browser's paint is not in it. Main is the same page with no layer.

| Text in the box | Main | With the layer | Of that, the draw | Worst key |
|---|---|---|---|---|
| Empty | 0.9 ms | 2.2 ms | 1.2 ms | 3.2 ms |
| 100 short lines (3,219 characters) | 0.8 to 1.0 ms | 3.1 to 3.3 ms | 1.7 to 1.9 ms | 6.2 ms |
| 100 lines that each wrap (14,819 characters) | 0.7 to 0.8 ms | 4.5 to 5.0 ms | 2.9 to 3.0 ms | 18 ms |
| 39,900 characters in 948 lines (Slack's limit is 40,000) | 2.0 ms | 6.1 to 7.1 ms | 3.8 to 4.0 ms | 12.4 ms |

The layer drew once for a key and never more than twice. The numbers
move with what else the machine runs: an earlier run of the same
measure read 1.7 ms for the empty box and 5.3 to 5.6 ms at 37,883
characters. A frame at 60 Hz is 16.7 ms, so a key stays inside one
frame at Slack's limit; one key of the 186 measured took longer (18 ms,
in the wrapping lines). Not measured for right-to-left text or a
browser other than Chrome.

What the layer gives up: code is not in the code face, a chip has no
padding, and an emoji's name is not swapped for its picture in place.
Each would move letters. A workspace emoji that shares a standard
emoji's name converts to the standard character.

A limit: the page takes the caret to be inside a code block when an odd
number of triple backticks stands before it, which is not how slk's
converter reads a block. After "a fence is ``` in markdown, right?"
Enter starts a new line and the send control says ⌘+↵, though the
message has no block. It errs toward not sending: the worst case is a
new line where he meant to send, and ⌘+↵ sends from there.

Rejected: an editable element with chips as nodes of their own, which
is what T3 Code's composer does through a library. The string is then
read back out of a document, the caret after a chip that ends a line is
not drawn, and every reader of `.value` and `selectionStart` in the
page and its checks moves to a new element. Rejected: styled spans in
an editable element, drawn again after each input: the caret walked
into a chip, undo needed a stack of its own, and a key cost 25.8 ms at
5,000 lines against 5.4. Rejected: the layer wrapping its own lines:
one text in 360 put a word on another row than the caret with no style
on at all. Rejected: the CSS Custom Highlight API, which needs no
spans but draws no round corner and no slant. Rejected: Tiptap or
Lexical, a library and a document model beside the string.

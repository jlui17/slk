## What he reads stays where it is

- **What he reads stays where it is** when a stream's content grows or
  shrinks by anything but his scroll: a photo or an emoji image loading,
  a message edited, deleted or put in, older history coming in at the
  top, a link preview or a reaction row coming in, a question opening,
  the lines wrapping again at another width. One helper keeps it
  (`keepPlace`, page.js). It runs from a ResizeObserver on each stream's
  content, from each swap, and once more in the frame after a swap. It
  notes, in the content's own coordinates (y from the top of what
  scrolls), where each message in view sits, and which one is the
  anchor: the message of a layer of his open in the stream, else the
  selected message, known by its name (select.js's `slk.pickedIn`) and
  not by its `.sel` class, which a swap takes off while it keeps the
  place, else the first message fully in view. When the
  content changes it scrolls the stream by just what the anchor's place
  in the content moved, through `keepScroll`, so a change below the
  anchor writes nothing. A stream at its newest message stays at its
  newest message, the bottom of all the stream shows, a layer hung in it
  included. When slk takes the anchor away, the nearest message
  above it stays where it was, so the gap closes from below, as a list
  closes one; with none above, the one below. A layer hung in the stream (More's menu, the
  reactions picker) is placed again by its own `place` after such a
  scroll, so it stays with its message. The scroll this makes is not
  counted as his: it goes through `slk.ownScroll`, and his scroll's
  delta leaves it out. His
  own scrolls note the place again, but only while the content is the
  size the last keep saw, so a wheel tick in the frame something grows
  keeps both. Whether the stream is at its newest message is the kept
  answer (`follows`, above), and each scroll of his is judged into it
  whatever the content's size, so his first scroll away from its bottom
  ends that: before, a tick and a growth in one frame left the stream
  marked at its newest, and the next keep took him back to the bottom.
  The keep's own scroll of a stream to its newest message is judged as
  it is made, so its scroll event, which comes after, judges nothing,
  and what made room under the newest message in between is no scroll
  of his. A scroll of his not judged yet is judged before a scroll of
  the page's goes on top of it, so his scroll away from the newest
  stands when the page's comes between his wheel and the wheel's
  scroll event (`stay-at-end.mjs`, "t3-thread not at the end: a new
  reply"). Before, in the slk look, a window
  narrowed from 1440 to 800 px with the keyboard on the thread's newest
  reply kept the thread at its newest reply while the columns were still
  side by side (619 px of replies), the resize hung that reply's bar
  under it (`select.js`, `placeBar`: 6 px of room past the bottom), the
  keep's scroll event then read the stream as 6 px short of its end, and
  once the thread took the channel's place the next keep held a message
  in the middle: the thread stood 29 px from its top, 104 px short of
  its newest reply, and the page told slk nobody saw it, there and at
  1440 px again (`read.mjs` in the slk look failed 47/6 since 759159b2).
  A tick's scroll also lands before its scroll event, so the keep, run
  in that frame before the listener, judges it first, against the
  content's bottom as last noted (it grew below that). A stream that is
  not shown keeps its answer: a view that got shorter while the stream
  was not shown leaves the scroll top that reached the bottom short of
  it. Before, a conversation at its newest message
  whose column a thread took as the window went from 1440 by 440 px to
  760 by 340 came back, when the thread closed or the window widened to
  900 px, 100 px short of its newest message and was kept there as if
  he had scrolled up, so the page told slk it was not seen (`read.mjs`).
  Before that, with the delete question open, one tick up from the
  bottom and a photo in the newest message in that frame took him back
  to the bottom, and his tick was lost. A stream that is not shown (a
  thread taking its column) notes no place: the one from before it hid
  is kept, so the scroll `columns.js` gives back when it shows again
  holds. Before, the place noted at no height read as at its newest, and
  closing the thread with q took the conversation to its newest message
  (760 and 800 px in the t3 look, under 1280 px in the slk look). The keep in the frame after a swap is there because the
  swap measures at once: an image it put in can take its size before
  the browser draws and leave the content the size the observer last
  saw, so that no observer runs, and without that keep the next one
  would move the stream by the image's height. A check of whether a
  message is on screen (`slk.ask.onScreen`, which ends a layer whose
  message is no longer shown) first keeps the place if the content
  changed size since it was noted (`keepPending`): a change's microtask
  runs before the observer, and a photo that loaded above in that task
  put More's message below the stream for that check alone, which
  closed the menu over a message that never left the screen. Rejected
  (measured): a keep at every check, which acted on a place noted
  before a scroll the scroll listener left unnoted, and took More's
  message off screen as it opened.
  The browser's scroll anchoring is off in every stream (`.stream`,
  page.css), so the helper is the only keeper. `stream-still.mjs`
  checks it in three states (the first load, after a reload, after a
  reload and one wheel scroll), in the channel at 1440 and the thread
  at 1440 and 760, with nothing, More, delete, a confirm question or the
  viewer open, with the anchor the newest shown, the oldest shown or in
  the middle, each cell twice: the anchor's text moves under 1 px in
  every painted frame, the page writes the change above the anchor in
  one write and nothing for a change below it, the element under a
  resting pointer does not change, a layer open on his message stays
  open, and More's menu keeps its place by its message under 1 px. Its other cells: his wheel ticks across a
  photo's load, and a tick in the frame something grows, end at the
  wheel's sum; older history put in after his wheel asked for it is
  written once (the swap and the observer do not add) and asks for
  nothing more; a swap whose image takes its size before the next
  frame moves nothing; his D on a message above the one he reads leaves
  the question's message where it is; a width change keeps the top of
  the message he reads, or the newest message; the anchor deleted leaves
  the message above it under 1 px and brings the one below up by the
  gap it left (from its top to the next one's, margins included); a
  stream at its newest message stays there as a photo loads in its last
  message; More's row still acts after a photo above loads. Each
  change with nothing open is also made after his selection, by a click
  and by j or k, the place noted before he selected: with the anchor
  read from the `.sel` class the swap took off, the keep fell back to
  the first message in view and moved the one he selected. The cells
  that selected before placing did not catch it, because placing is a
  scroll, which noted the place with the selection. His eight wheel
  ticks up from the bottom, down to it and down from the top, a photo
  loading after 0 to 8 of them, with nothing open and with the delete
  question, move the first message fully in view at the start (what he
  reads) by what the ticks alone move it, within 1 px, plus the photo's
  height when the stream was at its newest as it came; the delete
  question closes when its message leaves the screen at the stream's
  top, so those cells are listed as not run; j and k four times with
  a photo above loading after the first end on the same message at the
  same place as with no photo; PageUp, PageDown, Space and End after his
  click on a message, six times from the bottom and from the middle, a
  photo in the last message loading after 0, 1 or 4 of them, end where
  his steps put the stream, the photo's height kept at the bottom only
  when he was there as it came (his scroll is never undone: before, two
  PageUps from the newest with the photo after the first ended back at
  the bottom). A stream at its newest message keeps the bottom of all
  it shows: the layers hung in it are placed again before the keep
  scrolls to the bottom, so the reactions picker or More's menu open on
  the newest message is whole in view after a photo loads in it or
  above; before, with the picker open, a photo in the newest message
  left the stream 78 px above its bottom and the picker cut by 77 px.
  It also
  opens nine layers at 1440 and 760 with his pointer resting on a link
  or a reaction of the stream, on the walks' message, on it as the
  newest message near the bottom of its stream, and on both after his
  column's box had the cursor: no stream scroll is the browser's while
  it opens and after his Esc closes it, and nothing under his pointer
  moves after either paint.
  `static.mjs` names every writer of a stream's `scrollTop` and every
  caller of `keepScroll`, and fails on a rule or a script that turns
  anchoring on. Not covered: a real trackpad with momentum in
  terminal-browser while the helper writes (the checks use headless
  wheel events only), and a drag of the scroll bar, which the headless
  page does not draw (its scroll bars are overlays). The page cannot keep
  an image's room before it loads where slk gives no size: a file's
  image has its size and is drawn with it; a Block Kit image block has
  none (slack-go drops Slack's `image_width` and `image_height`), and a
  legacy attachment's image has one in slk's data that the page does not
  pass yet. The helper keeps his place as such an image loads, but what
  is below the image moves down.

  Why one keeper: the browser's anchoring cannot be relied on, and two
  keepers cannot share a change. In headless Chrome a photo loading above
  his view moved his text by its whole height (346.6 px in the channel,
  267.5 px in the thread) in 5 of 6 cells after a reload or a
  navigation, and in 0 of 6 once one wheel scroll had passed over the
  stream: until then the browser anchors nothing, and a reader who only
  uses keys (j, k, selecting) never sends that wheel scroll. With the
  browser's anchoring on beside a helper that corrects only what is left
  over, his wheel tick and a growth in one frame leave the layout the
  browser's correction would also leave, so the helper cannot tell his
  scroll from the browser's correction, and either undoes his tick or
  doubles the growth.

  Rejected: the browser's anchoring for reading, switched off only while
  a layer of his is placed in a stream (measured first): a photo above
  moved an open question's message by the photo's whole height (346.6 px
  in the channel, 267.5 and 291.2 px in the thread), and a reader after a
  reload moved by it with no layer open. Rejected: the helper correcting
  only the browser's leftover with anchoring on (measured): the same
  frame's wheel tick and growth cannot be told apart, as above, and the
  browser keeps the anchor node it chose earlier: after his box took 39
  px of the stream and gave them back, that node sat under a question's
  place and moved the stream 39 px at a layout no script asked for.

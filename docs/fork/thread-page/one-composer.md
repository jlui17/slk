## One composer: the page's boxes are slk's boxes

One composer: the page's boxes are slk's boxes
(`threadpage_draft_fork.go`, `compose/pagebox_fork.go`,
`threadpage_complete_fork.go`, `compose/complete_fork.go`,
`internal/gui/complete.go`, `threadpage_slash_fork.go`, `box.js`,
`complete.js`):

- **One text per thread and conversation.** The page's box and slk's
  box hold slk's slot for it (`compose.Slots`), which the draft tick
  saves to Slack as it saves the terminal's typing. The page writes the
  slot with `draft` actions, at once for the first change and then at
  most every 300 ms while it types, chained so slk takes them in order,
  and never waits on the answer. The box part says what the slot holds
  (`data-draft`) and where each page's writes stand
  (`data-acks="page:taken:applied"`).
- **The rule that keeps both writers' text.** A write carries its page,
  a sequence number per box, the write it follows (`after`), the slot
  text it was made from (`base`) and the new text. slk takes each
  sequence number once. It applies the write directly when the slot
  still holds `base`; when the terminal or another page changed the
  slot meanwhile, it merges the two changes (`compose.MergeText`):
  changes to different parts both apply, and so do two texts typed at
  one place, the box's first and the write's after it (on two lines
  where that place begins a line, on the one line elsewhere). Other
  changes to the same part leave both texts, one under the other. An
  emptied box wins: when slk's box is empty and `base` was not (the
  text was sent or cleared), only what the write typed after the end
  of `base` stays. A write that follows one slk
  did not apply is not applied either, and the page writes its text
  again from what it last knew. While slk's box is sending a file or is
  open in an external editor (both write the box back over anything
  written meanwhile), slk applies no write and the page says why
  under the box (`data-hold`). The page keeps what is typed and writes
  it when the hold ends; a page that goes away meanwhile (a reload)
  hands its text to slk (`gone`), which writes it in when the hold ends
  (`applyHeldDrafts`, merged as any write is). A write while the terminal edits a
  message in that box goes into the draft the edit put aside.
- **An input method's text is written once it ends**
  (`compositionend`), and slk's text waits until then: writing a
  half-made word, or changing the box's text under it, would break the
  composition.
- **The page follows slk's box only once slk took everything typed
  there**, so a part rendered before its last write landed never
  replaces what was typed since. The caret moves as slk moves its own
  cursor (`movedCaret`, `compose.movedOffset`). A write made for one
  conversation lands there even when slk has switched since. A reload or
  a closed pane writes what slk has not taken on a `keepalive` request.
  While the page is leaving, a write still waiting behind an unanswered
  one is not posted: the leaving write carries the rest, after the write
  on its way. A write slk refuses then is undone as always, so the
  leaving write starts from what slk's box holds; one with no answer
  stays, since the browser ends that wait for a write that may have
  arrived. Before, the waiting write was left to the page that was
  going, which posted it or not by the order in which the browser ended
  the first request and ran `pagehide`. The leaving write travels on a
  request of its own and can reach slk before the write it follows:
  slk keeps a leaving write that names one it has not seen
  (`draftAck.early`) and takes it when that one comes; a later write
  from the page takes its place. Only the leaving write is kept: the
  others go one after another and cannot overtake, and one that names a
  write slk does not know (slk restarted under the page) must be taken
  and not applied, for the ack to have the page write its text again.
  A leaving write kept this way while slk holds the box back is not put
  aside for the hold's end until the write it follows comes. The page
  is leaving (`slk.leaving`, stream.js) from
  `beforeunload` or `pagehide`. A page that stayed after a
  `beforeunload` (a link handed to another program, a download) is back
  to writing when it is still here 2 s later, at a key or typing, and
  at `pageshow`: the writes that waited go, and one with no answer is
  written again. No event says a page stayed, hence the timer; a
  shorter one only posts a waiting write from a page slow to go, as
  before this rule. A page that goes with no `beforeunload` is leaving
  only once `pagehide` runs: a waiting write whose turn came before
  that is posted as before.
- **A send goes only when slk's box holds exactly the text sent**
  (`pageCompose`): the page writes its last change and sends after it.
- **Completion uses slk's own lists.** `@`, `#` and `:` (two letters
  after `:`, or none from the button) open a list over the box, as do
  the box's emoji and mention buttons; a second click on the button
  whose list is open, with nothing typed after its trigger, closes the
  list and takes the trigger back out, as the Preview button beside
  them hides what it showed (before, it typed a second `:` or `@`).
  While its list is open the button has Preview's look of a button that
  is on, however the list was opened.
  Opening one posts
  `complete-list`, which takes `compose.Completer()` on the update loop
  (slk's mention list rebuilt for the box's conversation, then copies of
  its people, groups, channels, emoji and frecency) and hands it to the
  store. Each letter after that asks `GET complete?box=&list=&q=`,
  which ranks on the server's goroutine with fresh `mentionpicker`,
  `channelpicker` and `emojipicker` models, so the rows and their order
  are slk's own. A pick inserts what slk's Tab inserts (`@Name `,
  `#name `, `:name: `; a standard emoji's name then becomes the emoji,
  as the section on what a box draws says). ↑ ↓ (and Ctrl+P, Ctrl+N) move, Enter or Tab
  picks, Esc closes. The mouse moving onto a row puts the keyboard's
  row there, as in Jump (the marks list the same): before, the row
  under the mouse lit up beside the keyboard's and Enter took the
  keyboard's. A press anywhere outside the list and its box
  closes it and leaves the text as typed, as in the Slack app; the key
  line's Choose and Close are the list's own keys, pressed. Why its own
  listener: the list is no layer (the box keeps its keys), it closed as
  the box lost the cursor, and a press on empty ground outside the
  columns moves no cursor, so the list stayed open.
  `TestPageComplete_MatchesSlksOwnLists` compares
  row k of each page list with Down k times then Tab in slk's box. The
  caret leaving the end of the word typed (a click, a selection) closes
  the list, as a key that moves slk's cursor does, and a pick made with
  the caret elsewhere puts nothing in, so a pick never replaces text
  that is not the name being typed (`complete-guards.mjs`).
- **Slash commands run as the Enter key runs them** (`pageSlash`):
  `trySlashCommand` from slk's box, which holds the page's text, with
  the same built-ins, the same remote run and the same text given back
  with slk's reason when it does not run. Around the call the page sets
  `stayInInsertAfterSend` and empties `actionQueue`, so the terminal
  keeps its mode and opens no queued dialog. The commands that follow
  come back as `pageCommandMsg`: a switch of conversation keeps focus
  (`KeepFocus`), and a join, lookup or remote run settles the page's
  outcome. `/open`, `/join`, `/msg` and `/dm` follow the busy rule
  above; `/msg` and `/dm` open the conversation as the people section
  below says, their text going to its box as slk's prefill.
- **Typing tells Slack**, as a key in slk's box does: a write slk
  applies calls `typingOut.MaybeSend` for its conversation, under the
  terminal's own three-second throttle and setting, shared by both
  boxes. Only a write of what the user typed (`typed`) that changed the
  text tells it, and only for a conversation of the active workspace,
  whose connection sends it: the write a box makes as the page moves to
  another box or reloads, and text a failed send gives back, are not
  typing.
- **What goes out while the page types, and its cost to slk**: one
  `draft` POST per 300 ms at most (about 1.4 µs on the update loop for
  a write into a 1000-reply thread, `BenchmarkPageDraftWrite`); one
  `complete-list` per list opened (about 140 µs with 2,000 people); one
  `GET complete` per letter while a list is open (ranked off the update
  loop, about 2 ms with the round trip); one "typing" to Slack per 3 s.
  A cursor move costs the same as before the composer (thread 0.52 µs
  with the page closed and 0.67 µs open, channel 0.59 and 0.73).

Rejected for the composer:

- **The page keeping its own text**, given to slk only while slk's box
  was empty or unchanged: text typed on one side was hidden from, or
  dropped by, the other.
- **The last write wins**: a write made before the page saw the
  terminal's typing would remove it.
- **One sequence number per page** for all its boxes: a write into one
  box stood in for a write into another, so a late write could apply.
- **A request per key that the next key waits on**: typing would wait on
  slk's update loop.
- **Ranking on the update loop**, or the lists sent in a part: every
  letter would cost slk's loop, and the part would carry every person
  and emoji while nobody completes.
- **Forwarding keys** to slk's box (above).

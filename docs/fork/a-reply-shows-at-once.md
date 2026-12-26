## A reply shows at once

A send from the page's reply box or the channel's box used to say
"Sending" on its button and turn the box read-only until slk showed the
message, so letters typed for the next message were dropped. A send of
text alone now shows at once, as the Slack app's does: on Enter the box
empties and takes text again, and the words stand at the foot of the
column as his own message, in the quiet ink, marked with a still dotted
ring and the word Sending, until slk's own message takes their place.
An edit's save does the same on its message. A send with files and a
slash command keep the box until slk answers, as before: files upload
first, and a command is run, not posted.

- **The page's message is slk's own markup** (`box.js`, `draw`,
  `unsentEl`): a `div.msg.own.pending.unsent` while it is sending (an
  `article` once it failed, so that the selection finds it) in a
  container of the page's after slk's `.msgs`, where no keyed update
  reaches it. slk's
  placeholder comes in the thread part of the commit that names the
  send, and the page's leaves in that commit. So that nothing moves
  then, the root of slk's messages, a thread's and a conversation's,
  says his name as his messages carry it (`data-you`) and until when a message he sends continues the newest
  one (`data-run-until`, `render.go`, `ownNext`), and slk's placeholder
  has a name or none as the sent message will: `renderer.continues`
  takes a placeholder, whose ts names no time, as sent now. Before, a
  placeholder always had a name, and the sent message lost it and moved
  up when it continued a run.
- **slk draws the words.** The message's body is slk's render of the
  text, asked through the preview's ask (`draft-preview`,
  `threadpage_draftpreview_fork.go`; `slk.readsAs` in
  `draftpreview.js`): the conversion a send uses and the renderer that
  draws every message. `renderer.bodyText` writes the body's text for
  both the message and the preview, so the page's message and slk's
  placeholder are the same bytes
  (`TestPageDraftPreviewIsThePlaceholderInEveryStyle`), and
  `tools/pagetest/sent-looks.mjs` holds every line of words and every
  element to the same half pixel in the page's message, slk's
  placeholder and the sent message, for each style and for a text that
  wraps. The box asks on each change of a text of up to 1,000
  characters, one ask at a time, and of a longer one once the typing
  rests 150 ms; Enter uses the newest drawing when it is of the text
  sent, else waits up to 100 ms for one and then shows the words as a
  plain paragraph. The ask is a read: it converts with what slk holds,
  makes no request to Slack, and leaves slk's box, draft and place as
  they were (`TestPageDraftPreviewIsARead`). Measured on slk's loop in
  docker (`TestPageDraftPreviewCostOnTheLoop`): 0.10 to 0.16 ms for 129
  characters, 0.64 ms for 903, 2.6 to 3.0 ms for 3,870, and 40 to 80 ms
  for 38,700 characters with 300 mentions, which is why a long text is
  asked only at rest. The page's ask numbers start at a number of its
  own: slk has one preview part for every page that reads.
- **One pending mark**: `sendingMark` in `render.go` and `sendingRing`
  in `box.js` are the same ring (`pinned.ShapeDottedRing`) beside the
  word. In the slk look the mark stands in the column of times, which is
  as wide as a time: the word stands there alone (`page.css`), where the
  ring ran 8 px over the name at 400 px, and the page's own message
  keeps that column at its one width whatever its label says, so his
  name and his words start where they did while it was being sent: "No
  answer", wider than a time in a narrow column, takes two lines there,
  4 px clear of the name at the least, and "Not sent" one. A column as wide as the label (the version before)
  moved the name and the words 40 px right at 400 px when the answer
  came. The ring and the
  warning's shape stay out of the slk look: with either, "Sending" is
  wider than the column of times and the row's words would start
  further right than the sent message's. In the T3 look a message that
  continues his run has its time at the right of its words, in a column
  as wide as what it says: his own keeps that column 76 px wide
  (`look-t3.css`), the width of the widest thing said there, so his
  words keep their lines from Sending to the time and to Not sent.
  Before, slk's own placeholder there was 30 px narrower than the sent
  message, and a text that wrapped could wrap anew.
- **slk sends only what its box holds** (`pageCompose`), so order is
  kept by slk's queue, with no change to the send path. Enter writes the
  text into slk's box, posts the reply behind that write, and makes the
  reply the write chain's last (`draftChain`), so the box's next write
  reaches slk after the reply. slk empties its box as it takes a send:
  from Enter the box's record is the empty box's (`base ''`). A second
  Enter writes its text from that and posts behind the first reply. When
  slk refused the first, its box holds both, in order, and refuses the
  second for that; the page's box then shows both.
- **What he types behind a send slk has not named is not written**
  until slk names the send (`unnamed`; `schedule`, `leave` and `follow`
  wait). Until then slk's box may still hold the send's text, and
  `compose.MergeText` lets an emptied box win: a write made from the
  send's text that arrives after slk emptied the box is dropped, with
  what he typed. A page that goes away meanwhile writes from the empty
  box, which slk merges under the send's text if it refused the send.
- **A send is posted once, under one id.** No code path posts it again:
  the page has no retry, and its write gate (`slk.mayWrite`) refuses a
  reply posted outside his own key or click. The page follows the id
  from Enter (`slk.track`), so slk's message takes the page's place even
  when slk names the send before its post is answered; before, two
  copies showed until the answer came.
- **His words stand in one place.** A send slk did not make gives them
  back once slk has named every send of that box (`giveBack`). Into the
  box when it is empty (it is slk's box when a refusal left the words
  there), or when all it holds is the words of failed sends before it,
  given back and not changed since (`givenBack`): two sends that fail in
  a row are in the box in the order he sent them. The message leaves
  the thread, and why stands as one line
  directly over the box (`.box-said`), "Not sent." and slk's reason,
  until his next send from that box or his Dismiss. When the box holds
  what he typed since, they stay on the message, which keeps the shape
  it had: where Sending was it says Not sent beside the warning's shape,
  the reason stands under the words, and under that, at the left, "Put
  back in the box" (over what he typed since, under the words of the
  failed sends before it that the box holds) and a quiet "Dismiss",
  which is its word alone: where the row has no room for both it stands
  under the button, its word at the button's left edge.
  The label says the state once: the line under the words is the cause
  alone ("This conversation is archived."), where the line over the box,
  which has no label, keeps "Not sent." before it. The reason and the
  buttons span the row under the words in both looks (in the T3 look a
  message that continues his run puts them under the words and the label
  together), and over the box Dismiss stands under the sentence at its
  left, as on the message: beside it, it squeezed the sentence to two
  words a line at 400 px. A failed message that continued his run stands
  under no name only while what stands over it is his (slk's newest
  message, or the page's message before it): someone else's message that
  came since, or the message over it gone into the box, gives it his
  name (`draw`), where it stood under theirs. That message is an
  `article` the selection finds, and while it is the selected one the two buttons are its keys,
  Enter and D, named on the key line and not on the buttons, so nothing
  moves when the row is selected: Enter opens a thread and D deletes
  only on a message that was sent. D there discards the words with one
  key and no undo, as Dismiss does. The two hints stay in a key line too
  narrow for all of it (`stays`; `keyline` in `page.js`): every other
  hint gives way first, Move too, and in a line too narrow for the two
  alone (a 200 px column) All keys gives them its room
  (`.keyline.tight`; its key works on); the first reads "Put back", in
  fewer words than its button: the two need 149 px there, and the line
  has 157 px without All keys. Dismiss is his press, so where it leaves his keys is part
  of it (`slk.selectInPlaceOf`, `select.js`): on the message that takes
  the dismissed one's place, the one under it, else on the one over it,
  when they were on the message; in the box when they were in the box.
  The page's rule for a selected message that leaves its column any
  other way is to let the selection go (`selection.apply`); that rule
  ran after his press, so his D left his keys on no message. A notice
  that wraps has lines of about one length (`text-wrap:
  balance` on `.note`), so no word stands alone on its last line, and
  its mark stands out of the line, in the note's left padding
  (`.note::before`, absolute), so the lines are evenly spaced and a
  second line starts under the words. A thread he leaves, a thread that is
  not shown when the failure comes, and a page that goes away write the
  words into
  slk's draft for that box, over what he typed since (`fold`), so the
  terminal shows them too, and the reason is the line over the box when
  he is back. A box is one thread or conversation of one workspace
  (`same`): the same channel id in another workspace is another box.
- **A send nothing says the end of says so, and keeps its words out of
  the box.** The post got no answer, an answer that slk's handler does
  not write (`refusals`: only 0, 400, 403, 415 and 503 with words are a
  refusal), or slk will never name it again (`settleLost` in `page.js`:
  slk started again, or let go of the outcome it had named), or slk
  queued it (202) and no slk named it within `slk.unnamedWait` (30 s).
  All of them end in `fail(s, unknownEnd, false)` and say one sentence,
  whatever kept the end from being told; `settleLost`'s own sentences
  stay for every other sender.
  The 30 s are for what `settleLost` leaves waiting, a request not yet
  named with no other slk in sight: slk stopped and none came back, or
  the same slk never took it from its queue. slk names a send in its
  next commit, so one unnamed that long has no answer coming that the
  page can count on; it is followed on, and slk naming it later puts it
  right. slk may have sent it, so the message says "No answer" and "slk
  can't tell whether this was sent. Look for it in the thread before you
  send it again." (in a conversation's box, "in the conversation"),
  never "Not sent", and the box stays as it was: the words in the box
  would be one Enter from a second message. It stays through leaving the
  thread and coming back, and leaving does not write it into slk's draft
  for that thread, as it writes a known failure: a draft carries no
  warning in the terminal or the drafts list, Enter there sends under a
  new id, and a draft of a thread that is not shown is cleaned only when
  it shows again, so it would outlive the message slk sent after all. A
  page that goes away does write it (`pagehide` folds each failed send
  still on its message, for a thread he left too, with a record made as
  `giveBack` makes one): the words would otherwise be in the tab alone.
  Put back in the box by his own
  press and sent again unchanged, it goes under its first id
  (`unanswered`), which slk takes once. The page goes on following the
  id: when slk shows the message after all, the page's leaves, and words
  he had put back and not changed leave the box and slk's draft
  (`takeOut`, `sentAway`). When slk says it was refused or failed, the
  next send of those words is a new one.
- **What a reload keeps.** sessionStorage keeps the failed sends
  (`store`): the write a page makes as it goes away may never reach slk.
  Loaded again, a send's words are in slk's draft, with the reason over
  the box, or on its message, never both; one of unknown end is followed
  again under its id. A reload posts no reply. Where sessionStorage
  throws the page loads all the same, and the failed sends stand until a
  reload.
- **One place words Slack's errors** (`pageFailure`,
  `threadpage_reply_fork.go`): the same cause reads the same for a send
  and an edit ("This conversation is archived."), an edit's own causes
  have words too ("Slack no longer lets you edit this message." for
  `edit_window_closed`, and `cant_update_message`, `message_not_found`,
  `msg_too_long`), and a code with no plain words keeps the code, which
  is Slack's own under the client's words for what it was doing
  (`slackSaid`, "A failed write's sentence says Slack's own words").
  The
  page puts "Not sent." or "Not saved." before slk's reason where no
  label says the state, for a send with files too (under the box, where
  that send's notes stand). Two things keep their own sentence: a slash
  command, which is run and not sent, and the page's own refusal (a
  press that was not his, a draft he had not seen), which already says
  nothing was sent. A send that keeps the box reads its answer as one
  shown at once does: only slk's own refusals are refusals, and any
  other answer says the end is unknown.
- **An edit's save** (`edit.js`): the box closes at Enter and the
  message shows what he saved where its text was, drawn by slk as the
  saved message will read, with its edited mark
  (`slk.readsAs(..., edited)`), and "Saving" with the ring where its
  time stood. The new text takes the old text's place inside the body:
  `render.go` writes a comment (`textEnd`) between a message's text and
  what stands under it (files, reactions, the thread's replies), when
  something does, and the page swaps the nodes before it, so the
  reactions stay and the message under it does not move when slk's
  drawing comes. It goes on showing the save until slk draws the
  message's text anew (the text of the copy the page keeps of slk's
  drawing differs from the one at Enter), which is Slack's echo of the
  change and may come before or after Slack's answer; a save that is
  done waits ten seconds for it at most. Refused or failed, the message
  is as it was, the box is back with his text and "Not saved." and the
  reason are under it. A failure Slack would repeat turns the edit off,
  as a send Slack refuses for a read-only conversation turns that
  conversation's box off (`read_only.go`, `Box.Blocked`): for
  `edit_window_closed`, `cant_update_message` and `message_not_found`
  (`editFailsAgain`) slk marks the message for the session
  (`threadPage.noEdit`) and refuses its next edit and save in the same
  words without asking Slack, and the outcome says so (`Outcome.Blocks`,
  `data-blocks`): his text comes back to read and copy as text of the
  page in the quiet ink, in no field (`.unsaved`), so nothing there
  takes a cursor and it has no caret and no ring; Cancel is the one
  button, his keys are on it, and the key line offers Cancel alone
  (`.editor.off`). A text too long for one
  message does not block: a shorter one saves. A save nothing says the
  end of puts the box back too and says "slk can't tell whether this was
  saved. Look at the message before you save it again.": saving the same
  text twice changes nothing, so the words in the box are safe there.
  That is a save whose post got no answer, one whose slk started again
  before it named it (`settleLost`), and one no slk named within
  `slk.unnamedWait`. A save slk named and then let go of just stops
  saying Saving (main's rule: the message's text shows whether it took).
  One press saves once.

Limits, known and left:

- slk remembers the ids it took only while it runs. A send of unknown
  end, then a restart of slk, then the same words sent again can make
  two messages: the warning tells him to look first.
- The page writes the box into slk's box every 300 ms at most (main's):
  a reload in the few milliseconds before Enter's own write loses up to
  the last 300 ms of typing.
- When slk never had a send of unknown end, slk's own box still holds
  its words, and the page's box shows slk's box: the words show in the
  box with the warning as the line over it. Enter there sends them under
  the first id.
- A reply also sent to the channel: slk's placeholder in the thread
  carries no `thread_broadcast` subtype (`reducer_threads.go`,
  upstream), so it may stand under no name where the sent message has
  its label row, and the text moves once when it is sent. The page's
  thread draws no "also sent to the channel" mark on such a reply, sent
  or sending, so the page's message has none either.
- A send slk named and then let go of, put back and sent unchanged, goes
  under its first id: it says Sending for `slk.unnamedWait` and then No
  answer, until he changes a character. It errs toward not sending
  twice.
- A text of tens of thousands of characters with hundreds of mentions
  holds slk's loop 40 to 80 ms per conversion, for a send on main too.

Rejected: the box's own drawing of the text as the pending message (the
first version). The same words stood at other pixels than in slk's
message for every style but plain text: 44 of the 65 rows of
`sent-looks.mjs` fail against it. Rejected: a second formatter in the
page: two places would turn his marks into a drawing. Rejected: asking
slk for the drawing only at Enter: the words would show a round trip
late on every send. Rejected: the words of a send of unknown end back
in the box by themselves: one Enter from a second message. Rejected:
hiding an edited message's whole body while it saves and showing the
new text alone: its reactions and files went with it and came back with
slk's drawing, so what is under it moved twice.
Rejected: telling what stands under a message's text by its classes: a
picture is a `figure` in the text and under it. Rejected: posting a
second send once the first is named: the page's write gate ends his
Enter's ticket when he types again, so the post would be the page's
own. Rejected: writing what he types behind an unnamed send from the
send's text: slk dropped it when it had emptied the box first (measured
in the stub with `MergeText`'s rule). Rejected: giving a refused send's
words back over what he typed since, as slk's merge would: text
arriving above the caret while he types.

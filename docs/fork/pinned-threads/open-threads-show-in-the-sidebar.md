### Open threads show in the sidebar

The sidebar lists the threads he works in: the ones he pinned, and the
ones he showed in the thread view and did not pin. Those are under the
label **Not pinned**, between the nav rows and "Pinned", the one listed
last first, at most five (`pinned.UnpinnedKept`); the part is not there
while it has no row. A thread is one view, pinned or not, and pinning
is a choice he makes later or never.

**A row keeps the place it came in at.** Opening a listed thread again
moves no row, by any way in: its own row, `[` and `]`, `t`, a link that
lands on it. He finds the thread where he last saw it. Each of them
writes when he opened it (`opened_at`), and that is what a sixth thread
goes by: it pushes out the one opened longest ago, which is never the
one he is in. Rejected: the row moves first when its thread is opened
again. `]` would then never pass the second row (it opens row two, which
becomes row one, and the next `]` opens the row he just left), and a
click would move the row from under the pointer.

**What lists a thread.** `t` on the open thread in the Slack view, and
the button in the thread's header, show it in the thread view
(`unpinned.js`); a thread that has no row gets one, and one listed
already is opened again where it is (`show-thread-full` for both).
In the thread view `t` goes back to the Slack view with the thread at
its right, and the row stays. A thread only opened at the right in the
Slack view is not listed: that is reading Slack. The slk look has no
views, and `t` is its full screen there (`zoom.js`). In both looks `t`
fills only what is right of the sidebar.

**The row.** One line, the height of a nav row: the conversation's
mark and the thread's title, where a pinned row has two lines or three,
so the two parts differ by shape and by label and not by a colour
(`internal/gui/unpinned.go`, `unpinned.css`). Under the pointer or the
keyboard it shows **Pin** (`f`) and **Close thread** (`q`). It takes
Enter, `f` and `q`, and `[` and `]` step through it as through a pinned
row; it has no status word, no menu, no drag and no group. The row of
the thread he is in is marked as a pinned row is.

**His act shows at once.** The page draws the row in his act, from the
title the thread's header shows, before slk answers, and takes it away
with slk's words if slk refuses (`pinned.js`, `showEarly`); a row he
closes is hidden at once and shows again only if slk answers with the
thread still listed. Until slk lists the thread the row has no button
and is dim.
`f`, in the thread or on the row, and the row's Pin move the row in the
press's own frame (`moveEarly`): the page draws it in the part it goes
to and hides slk's row, until slk draws the move, refuses it, or has
not answered for ten seconds; then the row is back where it was and the
key line says why. Such a row of the sidebar is dim, the one sign of
what waits for slk there: the row `t` draws and the link's "Opening…"
row. It takes no key of its
own until then (`f`, Enter, `q`, and `f` in the thread it names), and
every other key works: he writes in the thread while the pin waits.
Jump draws no wait of its own. The row he pressed Enter on, and the
link's row (`moves.js` names it to `slk.post`, since Enter is pressed in
the field), carry the page's one sign (`pending.js`), and the key line
names the wait and Esc as for every request that moves his keys. Once
he stops waiting (Esc) the sign is gone and the same Enter asks again.
Before, Jump dimmed the row and kept Enter and the arrows off until slk
answered or Jump closed, so a wait he had stopped still held the row.
The key line names no key that does nothing while its thing waits: no
`f` while the row it moved waits, and while a thread closes, until slk
answers or he stops waiting for the close, no key of that thread (`q`,
Reply, the head's), and the head's buttons show no key cap either
(`thread-closing` on the frame, `columns.js`, which hears his Esc from
`slk.stoppedWaiting`). Nor does the head's Pin or Unpin while its row
waits (`row-moving`, `pinned.js`): a key cap shows only where the key
works.
Under "Pinned" the page puts the row first of the rows that do not need
him. slk sorts the list by each thread's last activity and the places
he gave by hand, which the page does not have, so the row may move once
when slk answers. Rejected: slk's order kept a second time in the page,
and a word on the row ("Pinning…"), a second kind of sign beside the
dim. `q` and `f` take "It stays in your sidebar until you close it."
from the thread's sentence in the same frame, and `f` takes down the
notice of his last move on that thread, which says the opposite by
then ("Pinned in your list" as he unpins). While a close waits for slk
the key line names no key of the thread that is going (`q` itself,
Reply, Pin, Claude Code; `slk.threadClosing`, `columns.js`),
until he stops waiting for it (Esc: the same `q` then asks again) and
for ten seconds at most.

**A press that comes twice.** Because the row moves before slk answers,
the second press of a double press meets another screen than the first.
`f` twice pins once: the row it moved takes no `f` while it waits. `q`
twice on a row closes one row: the keyboard goes to the row after it,
and a key on a row within 400 ms of the page putting the keyboard there
is refused with "The row just closed. Look, then press again." (the
rule a title's field already had for its second Enter, `cameTo` in
`pinned.js`). A double click on Pin or Close thread acts once, by the
page's rule for the second press of a multi-click (`page.js`, `aimed`).
`q` while the unpin of the thread he is in still waits takes the row
out too: the close is the thread's, whichever part its row is drawn in,
and `close-unpinned-thread` goes once slk answered the unpin.

**Key caps and the ring.** The sentence under the header names its key
as a key cap ("until you close it `q`."): under 1440 px the key line
has no room for it. With the keyboard in the sidebar the header's
buttons and the sentence show no key cap, and the buttons stay for a
click: `f`, `s` and `q` are the sidebar row's keys there, and a key the
screen names twice with two effects reads as one. That is the picker's
rule for its bar (`picker.css`). The notice of a move rings the row it
is about, with one exception: the open thread's row, when the page
moved it in his own press (`f`, the header's Pin or Unpin, a session's
start; `ownMoves` in `pinned.js`). He is in that thread and saw the row
move, the row's fill says where he is, and a ring on it reads as the
keyboard's. Any other notice about the open thread's row rings it as
before: a row he dragged, a settle or a snooze made from the sidebar.

**A Slack link lands where he can write.** A link he opens in Jump
(pasted into its field, `moves.js`) lands in the view he is in. From
the thread view its thread fills the view: the page says so (`full` on
`open-slack-link`), draws a row for the thread the link names at once,
saying "Opening…", and slk lists the thread it opened, or opens one
listed already again where it is (`threadpage_linklands_fork.go`). From the Slack view the conversation
opens with the thread at its right, as in Slack, and nothing is
listed; `t` lists it. Either way slk names the linked message as a
landing and the page selects it (`landing.js`), so his keys are on it
and `i` writes in that thread's or conversation's box: Enter and `i`
from the link to the box. A link pasted while no field has the cursor
opens Jump holding it, with the row that opens it; nothing opens on
the paste alone, so a paste by mistake goes nowhere.

**Nothing opens out of sight.** The thread view shows no conversation.
What he opens from it that is no thread shows in the Slack view: a
conversation from Jump, at his Enter, and a linked message that has no
thread, when its landing comes (`landing.js`: a landing on a message of
the conversation shows the Slack view first, whatever asked for it).
Before this each opened behind a thread view that said "No thread is
open". slk's walks do the same (`a`, `A`, `Z`, Ctrl+H, Ctrl+L, Ctrl+A;
`moves.js`): the thread view stays until slk has moved, then the Slack
view shows where it went, with his keys in the conversation. It shows
whatever he pressed since the key, once he stopped waiting (Esc): slk
moves all the same and closes the thread it showed, so the thread view
would show nothing. Ctrl+A alone keeps the thread, which then shows
beside Activity: his keys go to the conversation's column all the same
when he did nothing since the key (`unpinned.js`, `toSlack`), and stay
in the thread when he went on there. This is the one change of view
that needs neither his act nor a token he has not acted since
(`slk.pinned.view`,
`slkMoved`): the thread and the sidebar, all the thread view shows, stay
in the Slack view. Keys he had in the thread go to the conversation as
the thread closes, and keys he took to the sidebar stay there. A walk
with nowhere to go ("No other unread channels.") leaves the thread view
on its thread, with slk's words under its head. Rejected: the Slack
view at the key, as Jump's Enter shows it. A walk is refused often, and
he would be put out of the thread view for nothing. Rejected: the
thread view kept when he went on, as it was while a key of his was
held after slk moved. Nothing is held now, and it left him in a thread
view with no thread while slk stood in a conversation he could not
see. The picker opened from the thread view (`n`) goes back to it at
Esc only while it still holds a thread (`picker.js`, `cancel`): one a
walk closed while he picked, or slk closed on its own, leaves him in
the Slack view.

**A reload.** The page starts in the thread view when the sidebar
names an open thread (`internal/gui/firstview.go`), and it names a
listed thread as it names a pinned one, so a reload of the tab, or a
restart of slk, comes back to the thread he was in with its row marked.

**Pin and unpin.** `f` on a listed thread pins it where it is: the row
moves under "Pinned", still marked, and the keys stay where they were.
`f` on the pinned thread he is in, in the thread view, unpins it and
lists it (`unpin-thread` with `stay`; `pinned.MoveUnpinInPlace`): the
row goes back under "Not pinned". An unpin from anywhere else is what
it was: the row leaves. Either unpin does to the thread's session what
an unpin does ("A session needs a pin" below).

**Close.** `q` on a listed thread takes its row out and closes the
thread; the row's Close thread takes the row out and leaves the open
thread alone. The notice says "Closed" with Undo, which lists the
thread again. `q` is two requests in one act, `close-unpinned-thread`
and then `close-thread`. Rejected: one request that did both. The
row's Close on a thread that is not the open one must move no keys, and
a request that moves them says so before slk answers; and the request
that moves slk's place goes second, because slk refuses a request that
names a place it has moved from.

**The store.** A table of its own, `unpinned_threads` (workspace,
channel, thread, `listed_at`, which orders the rows, and `opened_at`,
which says which goes when there is one too many; both in
milliseconds), in `internal/cache/unpinnedthreads_fork.go`. Every
write goes through `writePinnedThreads`, so it takes the write lock
first, moves the pins' version, and every slk on the cache reads the
list again as it reads the pins; the page's answer waits for the
write. A thread is in at most one of the two tables: a pin takes it
out of this one in the pin's transaction, and so does an unpin. The
pins and the list are read in one read-only transaction
(`PinnedAndUnpinnedThreads`), at load and at the pins poll; a read
that fails stops no session and takes no row out. The writes an Undo
makes list without pushing another thread out, so the part can hold
six until the next thread opens.

Rejected:

- An `opened_at` column on the pins' own table
  (`agent_thread_marks`). Every row there is a pin to every binary
  that reads it, so a slk from before the column would show each
  listed thread as pinned and treat it as one
  (`TestOlderSlk_ReadsNoUnpinnedThreadAsPinned` holds that an older
  binary's reads find none).
- Reading the pins and then the list. Between the two reads another
  slk's pin or unpin moves a thread from one table to the other: of
  3000 such reads beside a writer, 7 found the thread in neither and
  16 in both (`TestPinnedAndUnpinnedThreads_ReadsBothAsOneWriteLeftThem`
  before the one transaction). A thread in neither had its session
  stopped.

One limit is left to the older slk. When it pins a listed thread it
does not take the row out of `unpinned_threads` (a read leaves such a
row out while the pin stands, and the next thread listed deletes it),
and when it unpins that thread before then the row counts again, so
the thread is back under "Not pinned" where a newer slk's unpin would
have taken it out.

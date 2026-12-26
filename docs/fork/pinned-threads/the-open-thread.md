### The open thread (P1.6)

Owns a new `internal/gui/threadstate.go`,
`internal/ui/threadpage_threadstate_fork.go` (`threadStatePart`),
`threadstate.js`, `threadstate.css` and `tools/pagetest/threadstate.mjs`.
Reads the open thread through `pinnedThread` and words it with
`pinned.SentenceOf(t, now, a.pinnedOptions())`; Wake, Un-settle and
Unpin send P1.4's actions, and Pin sends `pin-thread-in-place`.
Also owns `internal/ui/thread/newline_fork.go` (`NewLineTS`), the
fixtures in `tools/pagetest/fixture/threadstate/`, which
`TestThreadStateFixtures` writes from slk's own renderers
(`-args -write-fixtures`) and fails on when they drift, and one hook
each in `agents.js` and `agents.css`.

slk decides, the script draws. The part (`gui.ThreadState`,
`SetThreadState`, `partThreadState = "thread-state"`) holds four slots
the script places: the title and the controls in the thread's header,
the sentence under it, and the line above the box; with no thread open,
the "No thread is open" text. The sentence and the sidebar row's word
come from one `pinned.Thread`, so they cannot disagree:
`TestThreadState_TheSentenceAndTheRowSayOneState` walks 6,144 states
(snooze, settled, checked, agent, verdict, mention, unread, woke,
session) and finds the sentence's word the row's word in every one (a
row that shows its time has a sentence with no word; a settled row
shows its age, its sentence "Settled"). The New line is the thread
pane's own landmark (`thread.Model.NewLineTS`, the rule
`newLineBefore` draws "── new ──" by), so the page and the terminal
mark the same reply; a read mark does not move it.

The part is fed only while a page reads, keyed on `pinnedView`'s
generation, the minute, the team, the open thread, its
`ContentVersion` and the pane's unread boundary (`LastReadTS`, which
`ContentVersion` does not count): a cursor move sends nothing
(`TestThreadState_FollowsTheOpenThreadAndNotACursorMove`). With no
pinned threads service the part is empty and the page draws nothing.

Acting on the drawn thread. The part's root names its thread
(`data-thread="C/ts"`), and the script draws it only while the thread
part names the same one (`drawn()`), so when slk opens another thread
and the parts come apart nothing of the old state is drawn over the new
thread. Every control carries the thread it was drawn for (`data-for`);
a click acts only while that thread is the open one, a key acts on the
control drawn now. `slk.runAction(a, drawnFor)` is the page's rule for
an action on a message; these act on a thread, so `data-for` is their
`drawnFor`. The snooze menu is P1.4's, opened through
`slk.pinnedList.snooze(key, anchor)` under the header's Snooze; it
snoozes the thread it was opened for whatever slk opens meanwhile.

Keys and the keyboard. In the thread view, with the keyboard in the
thread and no field or layer holding it: `e` Settle or Un-settle, `w`
Snooze (the menu) or Wake, `f` Unpin or Pin, Esc to the sidebar on the
open thread's row (`slk.pinnedList.enter()`); in the Slack view `f`
alone. They are `slk.action`s and one `slk.key`, so the page's
dispatcher keeps them from a box and from a layer: Esc closes a menu
or a question, lets go of the box, then leaves the thread, one level a
press. The key line names it ("Esc Sidebar") just before "? All keys",
as a sibling of `#keyline-right`, which stays page.js's and the
toasts' (scenes.mjs reads it whole, in every look). While the session
panel holds the keys its own hints name Esc, so "Esc Sidebar" is not
shown then, as it is not with a menu open: one Esc on the line. No move moves the
keyboard, the cursor or the selection, when it is sent or when slk
answers, early or late; a refusal says slk's reason in a toast. While
the snooze menu the header's Snooze opened is open, the Snooze shows
open (`aria-expanded`, the pressed look).

The keyboard stays where he can see it. A view of the pinned frame
hides columns: the thread view the channel list and the channel's
column, the Slack view the thread's column while no thread is open.
The keyboard used to stay in a hidden one when the view changed under
it or the window crossed besideFrom, so in the thread view with no
thread open the key line named the hidden channel's "j k Move",
"i Write" and "/ Search here", and `/` sent `search-here` for a channel
nobody could see. One rule now, in `threadstate.js`
(`keyboardShows`), run before the key line names the keys that work,
which every change of view, size and part ends with: in the thread view
a keyboard in the hidden channel list leaves it and one in the hidden
channel goes to the thread's column; in the Slack view, while no
thread is open, one in the hidden thread column goes to the channel
(with a thread open the Slack view's columns are P1.5's rooms; see
"The picker and the open thread together") (select.js already lets a
column that stopped showing give the keyboard up). Only what the views
hide: a column the full-screen zoom hides is zoom.js's, which moves the
keyboard itself, and layers-held.mjs's Inbox with a zoomed thread over
it keeps its keys as before. With no thread open that is the
thread's column with "No thread is open": the key line names `[ ]`,
`:` and Esc to the sidebar, and no key reaches the channel. Rejected: a
list of keys to switch off (the next key added would leak), and moving
the keyboard into the sidebar by itself (only the reader's act may
move it there).

The look. Messages first. The header reads the thread's title (15 px,
the one strong line) and its conversation; the controls are quiet 16 px
icons, their words in a tooltip and in the key line; Pin, on a thread
that is not pinned, is the one labelled control. The sentence is one
13 px line in the muted ink, its word in the row's colour and shape;
louder (amber, a chip for halted) only when the thread needs the user.
In the Slack view the thread keeps slk's header and gains one labelled
"Pin f" or "Unpin f", and no sentence. The New line is in the ink, not
amber. In the thread view the open thread takes the pane: its header,
sentence, messages and reply box share one centred measure (the
messages' `--content`, 696 px of text at most), so the title, the
sentence and the text start on one edge and the last control ends on
the other; a session panel beside it (stage 2) will take its own room.
Rejected: the Slack view's thread panel width (520 px, 44%) at the
left of an empty pane, which read as a mistake. In the thread view with
no thread open the thread's column shows with its text, where the
Slack view gives the channel the room. In the
t3 look a pinned thread's agent pill and strip are not drawn
(`agents.js` marks them `data-pinned`, `agents.css` hides them): the
row's word and the sentence say its state.

For stage 2: `.ts-session[data-slot="session"]` is the first child of
the header's controls, hidden while empty, where the Follow button and
the session chip go (a rule after it is drawn once it holds
something); `.ts-line[data-slot="line"]` in `.ts-linerow`, just above
the reply box, takes no room while empty ("Follow with Claude Code,
the page" fills both). Both are rendered
by `renderThreadState` and copied by `threadstate.js` with the other
slots.

Rejected: a sentence worded in the script (two wordings could
disagree); the New line from the read mark (it moves when the thread is
read, and the terminal's does not); the snooze menu copied into the
header (two menus, two sets of times); a header control that acts on
whatever thread is open when it is clicked (slk may have opened another
since it was drawn).

Limits: the sentences for session states render, but stage 1 starts no
session; `LastReadTS`, which this package reads to key the feed, says
in upstream's comment that only tests call it.

### A thread and its session show one status

A pinned thread and the Claude Code session beside it are one unit with
one status, because the reader looks at the two as one piece of work: a
thread whose Slack side is quiet is not idle while its session works.
Only the status is one. The session keeps its own word on the header's
chip, the panel and the sessions list, and nothing else of the two
merges.

`pinned.UnitKind(hasSlack, slack, session)` (`internal/pinned/unit.go`)
is the rule, a pure function of the word the Slack thread has alone
(`slackWord`) and the session, by the first that matches:

0. **He parked it.** His snooze or his settle stands at read time,
   whatever either side does. An ask from either side brings it back by
   a write (below).
1. **Either side needs him.** A session with a permission question open
   is Waits for you: it is stuck until he answers. Else Slack's own
   Waits for you or Mentioned you stands, also while the session works
   a turn.
2. **Either side works** (Slack's agent, or the session on a turn):
   Working, in the Working shelf.
3. **A turn of the session ended and he has not opened the thread
   since**: Done, the word and check a thread wears when Slack's agent
   finished, ranked with the rows that have news, until he opens the
   thread. It stands over unread replies and the time, under Woke.
4. **Else the Slack thread's own status.** A session that is between
   turns (Following) or that he stopped changes the unit's time
   (below) and nothing else.

`WordOf`, `SentenceOf` and `GroupOf` read it, so the row's word and
mark, the shelf or list it sits in, the sentence under the header, the
count in the tab's title, herdr's entry, the picker's preview and the
word on a channel's replies line all follow. The row says which side
needs him on its third line, the writer in bold before what is asked:
"Session:" for the session's ask, the agent's name ("Claude:") for
Slack's agent's, a mention's writer for a mention. When both need him
the session's ask shows first, and Slack's once he answered it.

The header's sentences name each side one way, so the session's chip
can say another thing than the sentence without reading as a second
status: Slack's agent is "Claude in Slack" (its name, then "in
Slack") and the session "your Claude Code session". "Waits for you.
Claude in Slack asked you a question at 9:52 AM." beside a chip that
says Working; "Working. Your Claude Code session has been working
since 9:58 AM."; and while both work, "Working. Claude in Slack and
your Claude Code session have been working since 9:58 AM.", the
earlier start.

**The unit has one time of newest activity**, `pinned.ActivityAt`
(beside `UnitKind`): the later of the thread's own (a message, his pin,
a wake, a verdict; `slackActivityAt`) and its session's. The session's
is when its work or its question began, and between turns or stopped
the end of its last finished turn (`Session.TurnEndAt`). Every reader
of a thread's activity takes it: the idle age on the row, the sentence
with nothing pending ("Your Claude Code session finished a turn at
10:05 AM." when the turn is the later, else "Nothing new since..."),
the order of the list and of the Working shelf, the tie among rows
that need him, and the seven quiet days before slk settles a thread.
So a thread he opens minutes after its session finished does not read
"1d" and "Nothing new since yesterday". A working session counts from
when its state last moved (the turn's start, a question, his answer),
not from each step of the turn: rows of working threads would trade
places as their sessions ran.

The status is worked out when the row is drawn. What slk stores of the
thread's Slack side (the judge's verdict) and what the judge is asked
do not change, and nothing more is sent to Slack or to the model. A
session's change reaches the row through `followChanged`, which every
change to a transcript calls, a turn's start and end among them
(`TestUnitStatus_ATurnStartingAndEndingRedrawsTheRow`). The thread that
is open keeps its row's slot while it is open, as before
(`pinned.Held`): its word changes in place, and it takes its new place
when he opens another thread. The status now changes at every turn of
a session, so the line under the thread's title is one height whatever
it says (`threadstate.css`: no message moves when it changes), and
every turning arc on the page turns in step (`spin.js`).

**Both sides bring a parked thread back the same way.** When a
session's state moves, `sessionMoved`
(`internal/ui/threadpage_unitstatus_fork.go`, one line in
`claudeEvent`) does two things:

- *The session starts to ask*: `pinned.Returns(SessionAsked)` lifts his
  snooze or settle in the store, as `AgentAsked` does when a verdict
  says Slack's agent asks him and `MentionArrived` when a mention
  lands. `Returns` named the session's ask from the start, and nothing
  fired it. So a parked thread comes out among the rows that need him
  when either side asks, stays in his list once he answered, and he can
  park a thread again while it waits for him: a question that was open
  when he parked it stays parked with it, either side's.
- *A turn ends* (the session goes from working or asking to
  Following): the time is kept on the thread's entry
  (`sessionTurnEndAt`, `pinned.Session.TurnEndAt`), the unit's newest
  activity. *While the thread is not the open one* it is kept again as
  its Done (`sessionDoneAt`, `pinned.Session.DoneAt`), cleared when
  slk's thread panel shows the thread (`notePinnedOpen`, where "Woke"
  is cleared).

Only news counts: an event of the replay that follows the host's
welcome (its number is at most the count the welcome names for the
run) is one the session made before, which he may have answered or
seen in another slk, so it lifts no snooze, marks no Done and is no
turn's end: slk's clock at a replay is not when the turn ended.

**A thread with no Slack thread** (`Key.HasSlack`, "A thread with no
Slack thread") has no word of Slack's for rule 4 to fall back to. Its
status is its session's alone: Waits for you when it asks, Working
when it works, Done after a turn that ended unseen, and idle the time
since its activity, as a quiet Slack thread reads. His parking, and
the Woke after a snooze, stand as for any thread. Nothing shows such a
thread on the page yet; the step that does has two things to settle:
after a restart of slk its activity is its pin's again (the end of a
turn is kept in memory), and its Done has nothing to clear it, because
slk's thread panel never shows it.

Limits, on purpose:

- Work lifts no snooze and no settle, the session's any more than
  Slack's agent's.
- Work a session leaves running after its turn ended (a background
  command, an agent) does not count. slk knows of it ("What the session
  runs in the background", `claudesession.WorkState`) and
  `pinned.Session` does not carry it yet. When it does, it joins rule 2,
  with a sentence of its own to word: the session's "working since" is
  a turn's.
- The end of a session's turn, and the Done it leaves, are kept in
  memory: a restart of slk forgets them, and a turn that ended while
  slk was not running is not counted. The unit's time then falls back
  to the thread's own, and the row reads as it did before this rule
  (its newest message's age, "Nothing new since..."). Slack's Done is
  read from Slack's last-read mark, so it outlives a restart. Keeping
  the session's would take a column on the pinned thread's row; the
  host's events carry no time of their own.
- An ask that began while this slk was not connected to the host does
  not bring a parked thread back when slk takes the session up: slk
  cannot tell it from one he parked the thread over. The sessions line
  at the sidebar's foot still counts it first.
- A halted session, which no host reports today, keeps the place it
  had: among the rows that need him, under his parking, and
  `SessionHaltedEvent` is still fired by nothing.
- A mention that arrives while slk is still checking the thread keeps
  the row among those that need him under the word Checking, while its
  session works as with no session (`unitKind`): a row's word says why
  it is where it is (`kindsbygroup_test.go`). The session's chip says
  it works.
- The Inbox is not part of it: the t3 look leaves pinned threads out of
  the Inbox, and only a pinned thread has a session.

Rejected: a second mark on the row for the session (the row would say
two things; `pinned.ShowsSessionMark` is still drawn by nothing);
storing the combined status (two stored states that can disagree, and
a write at every turn); Working over Slack's needing him (a question
from Slack's agent would sit folded under Working for as long as the
session ran); showing a parked thread among the rows that need him at
read time while its session asks, back on its shelf once he answered
(built first: it differed from Slack's side, whose ask lifts the
parking for good, and he could not snooze a thread whose session
asked, since the row came straight back); a new word for a finished
turn ("Completed"), where Done and its check already say an agent
finished and he has not looked.

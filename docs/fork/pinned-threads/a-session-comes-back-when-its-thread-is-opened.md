### A session comes back when its thread is opened

A session whose process is gone and that nobody ended is lost, not
stopped. slk restarting, the claude host dying, and the Mac rebooting
all end the process with nobody asking for it. Before,
each left a Stopped card the reader had to find and press. Now the
thread shows the session as it was, and it carries on: at his next
message when it was idle, by itself when a turn was running. T3 Code
does this under "Continue threads after restarts"; the rules below are
its rules wherever slk has the same notion (file and line are T3 Code's
at commit 90b91e17, under `apps/server/src/orchestration-v2/`).

**Who ended it.** The record's `ended_by` is `reader`, `claude`, `gone`,
`host`, or '' for nobody (and `unwritten` in a row from before the
column, "A cache from before this" below). The reader ends a session with End session or an unpin,
and the record says so from the press, not from the exit, so a slk that
restarts in between brings nothing back
(`TestLost_ASessionHeEndedStaysEnded`); the unpin's own SQL writes it
too, for a slk that does not show the session
(`TestUnpinThread_EndsItsSessionAsTheReaders`), and a thread pinned
again gets nothing back
(`TestLost_AnUnpinEndsItAndPinningAgainBringsNothingBack`). Claude Code
ends one when it exits by itself, is killed, cannot start, or when the
host refuses its resume for good; `gone` is the one refusal after which
nothing can continue it (Claude Code no longer has the session). The
host's own end is nobody's: its exits carry `by_host`, and slk takes
one as a loss (`TestApply_TheHostsOwnEndLosesTheSession`).

**End session stands until the session is ended.** No failed stop
gives the press up. A stop that did not reach a host that runs the
session fails the action and keeps the press, so the loss slk then sees
is his end, and the stop is sent again when a host answers that still
runs the session: the bridge is down, the dial failed, or the bridge
itself refused (it found a host that speaks another protocol or runs
another claude executable, and answers every request in its own words;
`TestLost_AStopTheBridgeRefusedKeepsEndSession`). The failed action
says the press is kept: "… slk ends the session once the claude host
answers." The host refuses a
stop in two ways only, each with its own rule. A stop the
host has no session for ends the session as his at once
(`TestLost_EndSessionWhileSlkCannotReachTheHostStands`). A press that
lands while a continue is on its way (slk's own or his) waits for it:
when the session starts, the stop goes out; when the continue is not
taken, the session ends as his
(`TestLost_EndSessionWhileSlksContinueIsOnItsWayStands`). The press is
for the session it was pressed on: when the start or the continue it
waited for fails, nothing ran and the press ends there, and a new start
of the thread takes none over. Before this it stayed asked and stopped
the next session he started on the thread
(`TestLost_AnEndPressedOnAStartThatFailedDoesNotStopTheNextSession`,
`TestLost_AnEndPressedOnAContinueThatFailedDoesNotStopALaterRun`).

**A stop of the host that was asked for.** `tools/claude-host.sh stop`
is the one switch that stops sessions, so nothing it stopped starts
again by itself. Its exits carry `by_request` beside `by_host` (a
signal's do not: SIGTERM is also how the Mac shutting down ends the
host), and slk keeps `ended_by = 'host'` with no end sentence: the
session is still lost, so an idle one comes back at his message, and
one that was in a turn or at a question reads Halted with "slk did not
continue it by itself, because you stopped the claude host." until he
continues it or writes to it. `AfterLoss`
has the row, before every other reason
(`TestLost_AHostStoppedOnRequestContinuesNothingByItself`). slk may not
see those exits (it was not running, or its connection went first), and
while it runs its redial starts a new host within seconds. So the host
keeps what an asked stop ended in `stopped.json` and its welcome names
each (`stopped`, key and session id) until a session starts for the
key again; slk marks the ones it shows lost, with that id, before it
decides about any loss
(`TestLost_TheWelcomeNamesWhatAnAskedStopEnded`; the host's
`test_a_stop_that_was_asked_for_says_so_and_the_next_host_remembers_it`).
Only a host that died unasked (a kill, a crash, a restart of the Mac)
is a loss slk continues. An unpin ends such a session as the reader's,
as any lost one. Rejected: telling an asked stop from a death by the
exit alone (a slk that was down, or whose connection closed before the
exits, would continue what the reader had just stopped); ending those
sessions as Stopped (an idle one would get a card to press for a stop
that lost nothing of it).

**What slk shows** (`claudesession/lost.go`,
`internal/ui/threadpage_sessionlost_fork.go`). Until the host's welcome
slk cannot know whether the host still runs the session, so it draws
nothing it does not know (`TestLost_UntilTheHostSaysItShowsAsItWas`).
The session's own word reads **Connecting**, grey with the dotted ring
Checking has, on the panel, the thread's chip and the sessions line,
whatever the record says it was doing: Working there would be a claim,
and looked the same as a turn slk had continued. The panel has what slk
kept of the transcript, with no line that says slk lost it (that is
drawn once the host said it is gone), no row that says it works, no
card and no "Next session"; the box alone says "Connecting to the
claude host…" and takes nothing; and only scrolling, hiding the panel
and going back do anything, so the key line names only those and the
options show no key. This is a rule of what is drawn, not a state:
`pinned.Session.Connecting` beside the state slk last saw, read by
`SessionWord` alone. The thread's row, its sentence and its place still
go by that state, so nothing in the sidebar jumps for the few seconds
it lasts.
A session the welcome names is taken up as before. One it does not
name, and that nobody ended, is lost:

- It was between turns: the word an idle session has, no card, the box
  ready, End session beside the word.
- It was in a turn, or waited for an answer, and slk did not continue it
  (below): Halted (`pinned.StateHalted`: the amber triangle and the
  word on the row, the thread's head and the panel), a line in the
  transcript where slk lost it ("slk lost the session here. What it did
  after this is not shown.", or "slk lost the session here." at a
  question: the line marks the place, and what was lost is said once,
  on the card), and a card that says what was lost, the
  question's words, why slk did not continue it, and **Continue** `c`.
  The question is gone with the process: Claude Code does not ask again
  on a resume unless it still needs to, and the card says so.
  The card has the Stopped card's shape: the state's shape (the amber
  triangle here, the grey square there) before one bold sentence, the
  lines under it, and the buttons as its last row; the buttons carry
  their keys, so no sentence repeats them, and the card does not repeat
  the panel's word or the box's words. The line where slk lost it is
  amber only while the session is halted there; once it went on (slk or
  he continued it) the line marks the place in the quiet ink, triangle
  included, so amber stays where he must act. A to-do entry the session
  left in progress draws as one still to do while it is halted or
  stopped: nothing in a panel no process runs wears the mark of work
  going on.
- While a continued session works its box says "It is working. Your
  message waits for its turn." The box's placeholder is one line at
  every width of the field; where the field is narrower than its words
  (at 1100 px, beside Interrupt) `fitPlaceholder` in `session.js` shows
  as many of them as fit, cut at a word's end, with an ellipsis after
  them ("It is working. Your message…"), and the field's title holds
  the words whole. It cuts as the reply box's `fitPlaceholder` in
  `box.js` does, and the box contract's `placeholder` row holds both. A
  placeholder alone never makes the box taller than its least height,
  two lines (`session-comes-back`, at 760, 1100 and 1440), and its
  words stay on the first: a box's hint is one line in every box. Tried
  first and taken back: a box as tall as its placeholder's words need,
  which made an empty box taller than one with nothing to say; and
  `text-overflow: ellipsis` on the placeholder, which Chrome does not
  draw in a `textarea`, so the words were cut mid-letter with no mark.
- Internally a lost session's transcript stays `StateStopped` with
  `Transcript.Lost` set, so everything that asks "does a process run"
  answers as for a stopped one; `Session()` maps it to Following or
  Halted for what the reader sees.

**Nothing starts when the thread is opened.** An idle session's process
starts at his next message (`send-to-session`, which then carries
`shown`, the options' chips as he sent it; `pageWakeSession`): `claude
--resume <id>` in the record's folder or worktree, with the options the
row shows, his message as the prompt. The page sends only once the row
held still, and slk refuses a message whose `shown` is not what the row
shows now, as for Start and Continue. Opening the thread, drawing its
panel and reloading the tab ask the host nothing
(`TestLost_AnIdleSessionComesBackAtHisMessage`,
`TestLost_ThePanelShowsTheSessionOfTheOpenThread`). Rejected: starting
the process when the thread is opened. A thread is opened by moving the
cursor, an idle Claude Code process holds memory and one of the host's
8 places, and nothing is lost by waiting: the transcript is slk's own
copy and the box is ready either way.

**slk continues a lost turn by itself.** This is the one path where a
Claude Code process starts and a turn runs with nobody pressing
anything. `claudesession.AfterLoss` decides it and nothing else does;
`TestAfterLoss_EveryCombination` checks every combination of its
inputs. slk starts the session again (`--resume`, its folder, the
options its row shows) and sends `[claude_code] continue_message` only
when all of this holds:

- the process is gone: the host answered a dial or a hello and its
  welcome does not name the session. Never by an older welcome's list:
  a lost session read after a welcome gets a new hello first
  (`TestLost_ReadAfterTheWelcomeItIsDecidedThen`,
  `TestLost_ReadAfterTheWelcomeARunningOneIsTakenUp`);
- a turn was running when slk last saw it, or slk saw work of the
  session running in the background that had not ended ("What a lost
  session ran in the background" below). One that was idle with nothing
  running is not continued, there is nothing to continue: it waits for
  him. One that waited for an answer waits for the reader still, as in
  T3 Code, which does not continue a run that waits on a user request
  (`RestartContinuation.ts:67-78`, "runtime-request");
- nobody ended it (T3 Code: `:99-144`, `:227-233`);
- no slk decided to leave it waiting (`halt_why`, below);
- its claude host was not stopped on request (above);
- its thread is pinned in this slk, and neither snoozed nor settled
  (T3 Code: archived, deleted, settled, snoozed, `:55-59`);
- `continue_after_restart` is not `false` (T3 Code's
  `continueThreadsAfterServerUpdate`, on by default,
  `packages/contracts/src/settings.ts:1503-1505`);
- slk finds the loss as it starts or finds the host again, within a
  minute of the host answering its dial (`ContinueWithin`). T3 Code
  continues at its start, for every thread whose run was running, not
  when a thread is opened
  (`ProviderRuntimeRecoveryService.ts:1010-1015`,
  `RestartContinuation.ts:177-246`). slk reads the records of one
  workspace at a time, so a loss it finds when the reader switches
  workspace later waits Halted and says so
  (`TestLost_FoundLongAfterTheHostAnsweredItWaits`);
- it was not sent already for this lost turn. slk writes that it
  continues (`continued_at`, `continue_open`) before it asks the host,
  and asks only once that is written
  (`TestLost_NoContinueGoesOutBeforeItIsKept`); the session's `started`
  event clears `continue_open`. A slk that restarts in between finds it
  set and sends nothing (T3 Code keeps a message id per source run,
  `:262`, `:273-274`). A turn slk continued and that is lost again is a
  new lost turn, continued once more;
- it has not continued this session 3 times in the last 5 minutes (T3
  Code's `MAX_CONTINUATION_CHAIN` and `CONTINUATION_LOOP_WINDOW_MS`,
  `:42-43`, `:301-323`): a turn that takes the host down each time it
  runs is otherwise started for ever
  (`TestLost_NeverTwiceForTheSameLostTurnAndNotForEver`).

When one of these fails for a lost turn, the session reads Halted and
its card says which, every reason in one form: "slk did not continue it
by itself, because …" (`claudesession.NotContinued`; "slk" in lower
case there as everywhere, also at the start of a sentence;
`TestLost_WhatSlkNeverContinuesByItself`,
`TestAfterLoss_SaysWhyItWaits`). The host's cap holds: a resume it
refuses ("8 sessions run already; stop one first.") leaves the session
Halted with "… because the claude host already runs 8 sessions. Stop
one first.", and slk does not try again
(`TestLost_WhyTheHostDidNotTakeSlksContinue`). The thread's row says
the loss in the card's words, in two lines as every other row: "slk
lost its session in the middle of a turn." (`pinned.Session.HaltSentence`).

**A lost turn is decided once.** Several of the conditions change with
time or with the slk that asks: five minutes pass, a snooze ends, a slk
that starts later finds the loss "as it starts". So when slk decides to
wait it writes why to the record (`halt_why`,
`waits`), `AfterLoss` reads that first, and every slk that starts later
finds the loss decided, with the same words on the card. The session
starting again, at his Continue or his message, clears it
(`TestLost_ADecisionToWaitStandsForASlkThatStartsLater`). So does slk
finding the session running in any other way: a `started` event or a
welcome for a run another slk started, or for a continue of its own
whose reply never came. That also closes a continue of slk's own that
still read open (`decisionOver`,
`TestLost_WhatSlkKeptAboutALostTurnEndsWhenTheSessionIsFoundRunning`);
before this the reason, or the open continue, outlived the run, and the
next lost turn waited with a sentence that was no longer true. A lost
question is decided by the record's state alone and writes nothing.
The setting is not kept either: while `continue_after_restart` is off
each slk says so from its own setting, and the slk that starts after he
turns it on decides the loss anew, which continues the turns that
waited for nothing else
(`TestLost_ATurnThatWaitedForTheSettingIsDecidedAgainOnceItIsOn`).
Before this the sentence was kept as the others are, and "…because
continue_after_restart is off in config.toml." stayed on the card with
the setting on.
Before this, the decision lived in the memory of the slk that made it:
a slk started six minutes after it had stopped trying, or two days after
a loss was "found late", continued the turn. Rejected: recomputing each
condition from stored times (the cap's window, when the loss was first
seen, when the snooze ended): three more columns and the same answer.

**The cache's row decides, whichever slk asks.** Several slks share one
cache and one host (the app and the terminal panes). Each decides from
its own copy of the record, which it does not read again while it
follows the session, so its copy can be older than an End session
pressed in another slk or a decision made there. The write that
precedes slk's own continue is therefore conditional: one `UPDATE …
WHERE` the row still reads lost and undecided (`ended_why`, `ended_by`
and `halt_why` empty, `continue_open` 0), in the cache's write
transaction (`SaveSessionContinuedIfUndecided`,
`TestSessionRecords_SlksContinueIsKeptOnlyWhileTheRowIsUndecided`). When
no row changed, slk asks the host nothing and shows the session as the
cache has it from there (`decidedElsewhere`): Stopped by him where he
pressed End session in the other slk
(`TestLost_EndSessionInOneSlkStandsInAnotherOnTheSameCache`), Halted
with the other's reason where that one decided to wait
(`TestLost_ADecisionToWaitInOneSlkStandsInAnotherOnTheSameCache`), and
Halted until the session starts where the other's continue is on its
way, so two slks that find the same loss send one continue
(`TestLost_TwoSlksOnOneCacheSendOneContinueAndEndSessionStillStands`).
Before this, End session pressed in one slk while both said
"Reconnecting…" held only if that slk's stop was served before the
other's welcome: otherwise the other continued the turn from its older
copy.

**What it sends.** The message is T3 Code's (`RestartContinuation.ts:39-40`):
what the cut turn started may have finished, may still run, or may not
have happened, and only Claude Code can look, so it is told to check
before it repeats anything that changes state. In the transcript it
follows the lost line, outlined where the reader's own messages are
filled, on one line that starts "slk sent this by itself:" (T3 Code
marks its message `createdBy: "agent"`, `creationSource: "server"`,
`:347-371`). The message is six lines at the panel's width, more than
the work that follows it, so a line that cuts it is a fold, as a
background end's line is ("What the session runs in the background"):
the page measures it (`fitBySlk`), shows the chevron, and a click or
`o` opens it to the message whole. One that fits its line opens
nothing and has no chevron.

**What a lost session ran in the background.** A process started with
`claude --resume` has none of the old process's background work: no
background command, no subagent, no monitor, and no output of any
reaches it. The transcript it resumes still says in its tool results
that they run, so a session resumed with no word of it waits for a
build that will never report. And a session that waits between turns
for a background build is idle only in name: the build's end would have
started its next turn. So (`internal/claudesession/lostwork.go`):

- When slk learns the process is gone (`LoseNow`, or `HostSaid` for a
  session it restored from its cache), the work it saw running moves
  from the live tracker onto the line where slk lost the session
  (`Item.Work`, kept with the items). The panel lists it under that
  line, a row each with its kind, and the live background line shows
  none: a new process runs none of it, and shows what Claude Code then
  says it runs. A session lost between turns has no such line unless
  it ran work.
- A session lost between turns while slk saw such work is `LostWork`:
  slk continues it by itself under the same conditions as a lost turn
  (`Loss.Work`, `TestAfterLoss_EveryCombination`), and when it does not
  it reads Halted, its card and its row saying "slk lost the session
  while it ran work in the background". The record still says it was
  between turns; a slk that starts later knows it from the kept line.
  Its message, from slk or from Continue, is "Continue where you left
  off." and not `continue_message`: no turn of it was cut, the
  transcript above shows the turn ended, and `continue_message` (by
  default) tells the session its last turn was cut short
  (`continueMessage`, `threadpage_sessionlost_fork.go`).
- In the list under the line a command is set in the code face and an
  agent's task, which is words, in the list's own face.
- When slk missed lines of the session and saw no work, it cannot say
  what ran. It then does not continue a session lost between turns by
  itself, and the line says so: "slk does not know what it ran in the
  background: it missed lines of the session. So it waits for your
  message."
- Every message that resumes a lost session carries a note of slk's
  after the message's own words (`RestartNote`): slk's continue
  message, the Continue button's, and the reader's message to one that
  was idle. It says a new process continues the session, that nothing
  the old one ran in the background can be reached and none of its
  output will arrive, what slk saw running (or that it saw nothing, or
  does not know), and to check that a command is not still running
  before starting it again. The transcript keeps the note apart from
  the message (`Item.Note`) and draws it as slk's: inside the fold of a
  message slk sent, and as a fold "slk sent this by itself:" under the
  reader's own message. A session that was ended, not lost, gets no
  note.
- A session found running after all (a host that answers later, in the
  same process) has its work back in the live tracker, and the line
  goes.

Limits. A background command is not always dead. Measured with Claude
Code 2.1.355: it starts each background shell in a session and process
group of its own, so the claude host's `killpg` of claude's group never
reaches one. Claude ends its shells itself when it is told to end
(SIGTERM, which the host's stop sends 5 s after closing stdin, and
which a new host sends to the sessions a dead host left), so after a
stop, a host that went, or a restart of the Mac nothing is left. A
claude killed hard (SIGKILL alone, a crash, the out-of-memory killer)
leaves its background shells running with parent 1; the comment in
`host.py` that a shell left behind "goes with" the group is wrong on
that path, and the host is not changed here. That is why the note says
"cannot be reached" and "check that it is not still running" and never
"stopped". The continue message's own words ("Your last turn was cut
short") are also sent to a session lost between turns with work
running, where no turn was cut; the note after them says what
happened. The list is what slk saw: work that started while slk was
away, of which the host kept no line, is not on it.

**Where it runs.** The folder and the worktree of a resume are the
record's: not the page's, which names neither
(`TestContinueSession_TheRecordsIDOnAPinnedThreadOnly`), and not
`[claude_code]`'s folder as it is set now
(`TestLost_AResumeRunsInTheRecordsFolder`). Nothing checks them against
a list of allowed folders, in slk or in the host: the host takes any
absolute folder that exists (`start` in `tools/claude-host/host.py`).
So whoever can write slk's cache can name the folder a session is
resumed in. That was so for Continue before; with slk's own continue it
now happens with no press.

**The permission mode carries.** A resume runs with the options the row
shows, which for a session that comes back are the ones it ran with,
Bypass permissions included ("Bypass permissions is chosen for one
session" below; `TestLost_BypassCarriesOnTheSameSession`). slk's own
continue takes every option from the record (`recordOptions`) and
nothing the reader holds on the row: a choice of Bypass permissions he
made on a lost session's row, before the host answered, is for a start
or a continue he presses, so slk continues in the mode the session ran
in, withdraws the choice and says so in the transcript
(`TestLost_SlksOwnContinueNeverTakesAChoiceOfBypass`). Before this fix
that continue went out in Bypass permissions with no press of his.

**A resume the host refuses.** "Claude Code no longer has this session"
and "The worktree … is gone" cannot change by trying again: the session
ends, Stopped with those words. For the first, the record says `gone`
and the card ("Claude Code no longer has this session, so it cannot
continue.", the host's reason on a second line) offers Start a new
session alone, under the transcript slk kept: a Continue there could only be refused again, now and after a
restart of slk (`TestContinueSession_TheHostsRefusalShowsOnTheCard`).
A worktree can be put back, so that card keeps Continue and its record
says Claude Code ended it
(`TestContinueSession_AWorktreeThatIsGoneKeepsContinue`). "A session
already runs" means another slk continued it first: slk
says hello and takes it up, and the message went once
(`TestLost_AnotherSlkContinuedItFirst`). A message the reader typed
to it reached nobody with that refusal, so its action fails ("The
session still runs, so your message was not sent. Send it again.") and
the page puts his words back in the box
(`TestLost_HisMessageToASessionTheHostStillRunsIsGivenBack`). Any other refusal of the
reader's own message or Continue shows as a line and leaves the session
as it was (`TestLost_AResumeTheHostDoesNotTake`).

**A cache from before this.** The start that adds `ended_by` writes no
row. Several slks share the cache, built from different commits, and an
older one still running keeps the record of a session it runs: a start
that filled the old rows in (it once wrote "Stopped while slk was
away." into every row with no end sentence) ended that record under
it, and the older slk's own prune of ended records then deleted it. So
the column's default, `unwritten`, marks a row no slk that knows the
column has written: a session from before this, or one an older slk
started on a thread whose row it inserted. The word says nothing of the
session, which may run. `SessionRecords` reads such a row ended each time, without
writing that: by the reader where slk wrote "Stopped by you.", else by
Claude Code, with "Stopped while slk was away." where the row has no
sentence. So the upgrade starts nothing, and every session from before
reads as it did, with Continue. One the host still runs is taken up at
the welcome, which writes that nobody ended it
(`TestSessionRecords_ARowFromBeforeEndedByReadsEnded`,
`TestOlderSlk_AStartLeavesTheSessionItRunsAsItIs`,
`TestLost_ASessionFromBeforeStaysEndedUnlessTheHostRunsIt`). An older
slk on the same cache writes an end sentence and no `ended_by`: that
reads ended too (`TestAfterLoss_AnOlderSlksEndStaysEnded`). Rejected:
the fill of the old rows as one transaction with the column, run once
for the file. Once is still under whichever slks run then, and
`TestAcrossBinaries` holds that a start changes no row of an older
build's.

The default reaches only a row an older slk inserts. On a thread whose
row a newer slk has written, an older slk's next session updates that
row and leaves `ended_by`, `question`, `continued_at`, `continue_open`
and `halt_why` as they were written for the session before: a session
after a lost one read lost, and slk continued it by itself when its
process went. So the row names the session those five are of,
`end_written_for`, which every write of one of them sets to the
row's own session (the four in `claudesessions_fork.go` and the unpin's,
`UnpinThread`). A row that names another session than its own reads
as an `unwritten` one, with none of the five, and neither a continue of
slk's nor its decision to leave the session is kept on it. Two writes
make the row that session's, with nothing of the one before: the
welcome's write of its state, and an unpin, which ends a session with no
end sentence as the reader's
(`TestOlderSlk_ItsNextSessionReadsNothingOfTheSessionBefore`,
`TestOlderSlk_AnUnpinEndsItsNextSessionAsTheReaders`). Rejected,
not built: a table of its own for the five, keyed by the session's id.
It says the same by its key, but the slks of the builds between the two
columns write the five in this table and would go on writing them here.

Limits: '' there (no slk that knows the column has written the row) is
read as the row's own session, because a slk from between the two
columns wrote `ended_by` for it and a start fills no row
(`TestSessionRecords_ARowFromBeforeItsEndNamedItsSessionReadsAsWritten`).
So an older slk's next session on a row only such a slk wrote is still
read by the session before. And a session that a slk from between the
two columns starts on a row this build wrote reads ended, with Continue,
until the host's welcome names it; this build's write then drops what
that slk had continued of it. It can last one change of the session's
state longer: a write of the state that comes before the other slk's
row has the session's id changes nothing, and this build writes the
state again only when it changes.

**The thread's id.** The record's three key columns are the id of the
thing the session belongs to, never a Slack address: nothing in the
sessions' code opens or looks anything up by them. Which thread is open
is asked in one place, `openThread`
(`threadpage_sessionpanel_fork.go`), so a thread with no Slack thread
gets its session back by changing that function alone.

**Limits.**

- slk's record is what a slk last saw. When no slk was attached as a
  turn ended and the host then died, the record still says working, and
  slk continues a turn that had ended. The message's wording covers it:
  Claude Code is told to check, not to repeat.
- T3 Code also skips a run the user had asked to stop when the restart
  cut the stop short (`:99-144`). slk keeps End session from the press,
  but not an interrupt: a turn he interrupted in the last moment before
  the loss is continued.
- After a restart slk follows the sessions of the active workspace
  only (`sessionJoined`, `readSessionRecords`). A session of another
  workspace is taken up when he switches there; until then its events
  are dropped, so its record keeps what a slk last wrote (working, say)
  however its turn ended, and even when the session ended. What follows
  from it, once he switches there: a session the host still runs or
  remembers (30 minutes after its end) shows as the host says; one the
  host no longer names is a loss decided from that old record. Within a
  minute of the host's answer a record that says working is continued,
  though its turn may have ended; later than that it waits Halted with
  Continue, so a turn truly lost in a workspace he is not in is not
  continued by itself. Not built, because it is not a contained change.
  It takes slk following every workspace's sessions: reading and
  restoring every workspace's records at start; holding the other
  workspaces' pins (pinned, snoozed, settled), which today are in
  memory for the active one only; reading both again before each
  decision, since another slk on the same cache writes them and only
  the active workspace's version is watched; and the checks on the
  active workspace in the session code (`pinnedThread`, `sessionJoined`,
  `readSessionRecords`, `sessionRecordsRead`) moving to that lookup. Or
  the host says it instead: it keeps each session's last state beside
  `children.json`, the next host's welcome reports how the sessions the
  last host left stood, and slk decides from that, not from its record;
  this also closes the first limit above.
- An End session whose stop did not reach the host is kept in the
  memory of the slk he pressed in; the record says he ended it, but a
  record's end gives way to a host that runs the session. So when that
  slk restarts before it reaches the host, and the host still runs the
  session, the slk that starts takes it up as running and clears the
  end: the press is lost. He sees the session running and can press End
  session again. Not built: a slk that takes up a session whose record
  says the reader ended it could send the stop instead of clearing the
  end.
- A stop of the host that was asked for is known by the host's own
  word (`by_request`, `stopped.json`). A host stopped another way on
  purpose (`kill <pid>`) is a host that died, and its turns go on once
  a host answers again.

Rejected, besides the above: reading Claude Code's own session file to
learn whether the lost turn had ended (its format is internal and
changes between versions); a table of its own in the cache that one
slk claims a session in before it continues it, to hold "once" across
several slk (it would have to be cleaned after every crash; the
conditional write on the record's own row, above, needs no such table,
and the host refuses a second start for the same thread); asking
before each automatic continue (the owner chose T3 Code's behaviour:
on by default, one key to turn it off).

What Claude Code 2.1.355 does, tried with real sessions through a test
host: `--resume <id>` keeps the session's id and file, runs in the
permission mode passed with it, and does not put an open question
again; `--resume` of an id it does not have exits 1 with "No
conversation found with session ID"; a new host ends the Claude Code
processes the last host left before it accepts a connection.

Checks: `internal/claudesession/lost_test.go` (the table, the reasons,
the last three times, what a lost transcript shows),
`internal/ui/threadpage_sessionlost_fork_test.go` (`TestLost_*`: each
path above against the fake host), `internal/cache`'s
`TestSessionRecords_KeepWhoEndedItAndSlksContinues` and the migration's
test, the host's `by_host` and `by_request` tests in `test_host.py`,
the session fixtures `asleep`, `asleep-bypass`, `halted`,
`halted-asked`, `halted-why`, `halted-host-stopped`, `continued`,
`connecting`, `resume-refused` and `ended`,
and `tools/pagetest/session-comes-back.mjs`.

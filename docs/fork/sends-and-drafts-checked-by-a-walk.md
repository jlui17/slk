## Sends and drafts, checked by a walk

What he types must never be lost, sent twice, or sent to the wrong
place. Three checks in the Go suite hold that on the real code, and
none of them reaches Slack: every call goes to a fake inside the test.

- **The walk** (`internal/ui/sendwalk_fork_test.go`,
  `TestSendWalk_HisWordsAreWhereTheModelSays`). A seeded run makes
  random moves of his on the real `App` (typing, Enter, Alt+Enter, Esc,
  Ctrl+U, a switch of conversation, thread or workspace, a thread of a
  conversation that is not the one on screen, an edit of his own
  message, the page's box, its sends and its edits, a send posted
  twice under one id, quitting and starting again) between random moves
  of Slack's (each call taken, refused, or taken and answered with an
  error; answers and echoes in any order; the draft tick; a list of the
  drafts; the socket going down, when the echoes it would have brought
  are lost, and coming back). A conversation or a thread that opens is
  loaded from the fake Slack, so a message Slack holds shows where slk
  would show it. Every word he types is a new one, so the model is a few
  maps that say where each word must be, and the walk compares the
  `App` with them after every move. A failing run prints its seed, the
  command that runs it again, and the shortest run that still fails.
  150 seeds of 120 moves run in about 2.5 s, and the test fails when
  those seeds stop reaching a case the walk is for
  (`sendWalkMustReach`).
- **Two slks in every order** (`internal/ui/sendwalk_twoslks_fork_test.go`,
  `TestSendWalk_TwoSlksInEveryOrder`). A draft is not in the cache
  (`TestCacheHoldsNoUnsentText`): each slk holds its boxes in memory
  and two slks meet only at Slack, which a slk lists when it connects
  or switches workspace. Two real `App`s on one fake Slack run every
  order of two short runs, and each slk hears the other's messages on
  its socket, in one run at once and in another late (252 orders over
  twelve cases, about 9 s).
- **The engine's walk** (`cmd/slk/draftwalk_fork_test.go`,
  `TestDraftWalk_TheEngineDoesWhatTheModelSays`). The two checks above
  run the `App` against `internal/draftmodel`, which says what a save,
  a discard, a send and a list leave at Slack and which drafts the
  engine that made the call then knows of. This walk holds the real
  `draftEngine` and `sendWithDraft` to that model: two engines, seeded
  random calls, a fake of Slack's drafts API with the same three
  answers (300 seeds of 60 calls, under 0.1 s).

The sentences the walk holds are its `check*` functions: slk shows the
place he opened and each box is that place's box (`checkPlace`); each
box holds exactly the words he typed there and neither sent nor
deleted (`checkBoxes`); an edit stays the edit of the message he began
it on (`checkEdit`); every send and every saved edit of his makes one
call, to the workspace, conversation and thread he was in, with the
text his box held, and slk makes no other (`checkCalls`); a message
Slack took shows once (`checkShown`); and at rest Slack's draft of
every conversation is what its box holds, nothing still shows as
sending, and the page was told where each of its sends stands
(`checkQuiet`).

The breaches it found that are fixed, with the runs that showed them
kept by `TestSendWalk_FixedBreachesStayFixed`, each run once as the
walk runs and once with a browser reading the page, when slk wraps the
terminal's sends and their answers on the way to the reducers:

- **A list of the drafts that landed while a send was on its way put
  the sent text back in the box.** Slack's draft still holds the text
  until the post marks it sent. slk now keeps the conversations a
  message is on its way from (`internal/ui/drafts_sending_fork.go`),
  and a list restores into none of them, nor does a list asked for
  before Slack said the message was taken. A send is ended by its own
  answer, found by the placeholder's id: the answer names no workspace,
  and two workspaces can share a conversation id.
- **A send answered more than fifteen seconds late showed twice**: the
  echo was no longer dropped, and the answer swapped the placeholder
  for the same message (`internal/ui/selfsend_once_fork.go`).
- **A send from the terminal that Slack refused emptied the box, and
  the text was gone.** The text now goes back in the box it was sent
  from (`putBackUnsent` in `internal/ui/drafts_sending_fork.go`), above
  anything he typed there since, and the conversation is marked as one
  whose draft at Slack slk does not know, so the tick saves the box
  over the draft Slack kept and no list puts an older draft in its
  place. An answer is matched to its send by the placeholder's id,
  since two sends from one conversation are answered in either order.
  The page's send is left as it was: the page keeps its own text.
  Slack's draft of the conversation is marked as not known
  (`draftAtSlackUnknown`), which, unlike upstream's `unknown` mark,
  also makes the tick reach a box he emptied and left.
- **A send Slack took and answered with an error was reported as
  failed**: the message did not show, and with the text put back he
  would send it again. The socket's echo of the message is the proof
  that Slack has it (`internal/ui/sends_landed_fork.go`). slk drops
  his own messages that come while a send is on its way from their
  conversation, as that send's echo; the fork keeps them. An error for
  a send whose echo is kept is heard as Slack's answer that it took
  the message. An echo that comes after the error is heard as that
  answer, late, and the text that was put back leaves the box again:
  it is taken out where it begins a line, and what he typed after it
  stays (`takeOutPutBack`). Once he has deleted or changed the text
  that came back, slk forgets it (`putBackStep`, before each update):
  a line he types afterwards that begins as it did is his and stays
  whole, where the echo took its first letters. When he pressed Enter
  on the box with the text still
  in it, the text is taken out of what that send puts back, should
  Slack refuse that one. An echo
  is matched to a send by conversation, thread and text as a person
  would type it, white space and the labels of links aside, and to a
  send still on its way before one that failed: the text of a refused
  send, sent again, is the second send's when its echo comes. A kept
  message that no answer accounted for (another device's, or an echo
  Slack rewrote past that) reaches slk again once no send is on its
  way, so it shows
  (`TestOwnMessageDuringASend_ShowsOnceTheSendIsAnswered`). The walk
  holds this with a sentence that asks its model nothing
  (`checkSentOnce`): with slk at rest, no box holds a word of a message
  Slack took. Three ways the text of such a send stayed in a box, with
  nothing to show slk that Slack had it, were rows of `sendWalkKnown`
  and are fixed below: the echo never came, he quit before it came, and
  the page still showed the text and its copy was merged back into the
  box.
- **A draft sent or deleted somewhere else stayed in the box of a slk
  that showed the conversation**, even once that slk listed the drafts
  again, and Enter there sent the text a second time. This departs
  from upstream, which empties a box whose draft is gone from Slack
  only when the box is not on screen and never changes text on screen.
  The fork empties the box on screen too
  (`internal/ui/drafts_gone_fork.go`), when it holds exactly the text
  slk last knew Slack to hold and he is not typing in it (insert mode
  with the cursor in that box): nothing typed since the last save is
  taken, and no box empties under a key on its way. A box he typed on
  before this slk listed the drafts again holds the sent text and his
  new words together; what slk does then is below, under a draft sent
  from another device and typed on here.
- **A slk whose draft another slk sent stopped saving that
  conversation.** The other slk sent the draft and began a new one;
  this slk's next save found its own draft gone and Slack holding
  another, answered "Slack already has a draft here that slk won't
  overwrite", and saved there no more until the next list, so what he
  typed was gone if he quit first. The engine now does what it does
  for a first save that meets another device's draft: it lists the
  drafts and writes over that one. For a draft that was deleted it
  does so in the save that found it gone (`createUnlessSent` in
  `cmd/slk/drafts_sent_fork.go`, reached from `draftEngine.update`,
  passes `adopt` to `create`). For one that was sent that save ends
  (below), and the save after it is a first save. It does so once in
  a save: `create`'s own update of the draft it listed is marked
  (`cmd/slk/drafts_adopt_fork.go`), and a create reached under that
  mark gives up, as upstream's did. Without the mark the two called
  each other until the caller's fifteen seconds ran out, when Slack
  listed a draft, refused its update as gone and refused a new one as
  existing. The text of the slk
  he typed in last wins at Slack, that slk says "Replaced a newer
  draft from another device", and the other slk keeps its own text in
  its box (`TestSendWalk_ASaveAfterAnotherSlkSentTheDraftWritesOverItsNewOne`).
  `internal/draftmodel` says the same, and the engine's walk holds the
  engine to it.
- **A draft whose first save reached Slack and was answered with an
  error came back after he deleted or sent the text.** The id of a new
  draft comes with the answer, so the engine did not know the draft: a
  discard deleted nothing, a send marked nothing sent, and the next
  list put the text back in the box. The engine now remembers a create
  whose answer was lost and lists the drafts before the conversation's
  next discard or send (`cmd/slk/drafts_unheard_fork.go`); a list that
  fails stops a discard, which slk tries again, and never a send. In
  the `App`, a save that failed where slk knew of no draft marks
  Slack's draft as not known (`draftSaveFailed`), so the tick discards
  when he empties the box and no list restores into it meanwhile.
  The discard and the send act on the listed draft only when it is one
  slk wrote. The save may never have reached Slack, and the draft the
  list shows may be one he typed on another device, which slk never
  showed him. The answer that would carry the draft's id is the one
  that was lost, so the draft is known by its text: it is slk's when it
  reads as the text of a save of slk's that went unanswered since. That
  goes for a create and for the write over a draft the engine listed
  only to write over it; a draft the engine knew before the save is
  the same draft whatever the answer. Any other draft stays, and the
  next list puts it in the box. `internal/draftmodel` says the same,
  so the engine's walk, with its two devices, fails on an engine that
  deletes another device's draft. Not used: the client message id of
  the create. `internal/slack` makes it inside the call and reads none
  back from a list, and whether Slack's list carries it was not
  checked against Slack.
- **An answer to an edit's save closed the edit whatever it said.**
  Enter in the edit box sends the save and leaves the edit open until
  Slack answers; the answer then closed it and put the draft that was
  put aside back in the box. A save Slack refused took the text he
  typed with it, and so did an answer that came after he typed on. The
  edit now closes only when Slack took a save, no other save of that
  message is on its way (an answer names the message, not the save),
  none was answered with an error since his last Enter in the edit
  (with two saves on their way the refusal can be heard first, and the
  other's answer does not say which one Slack took), and the box holds
  the text this edit last saved (`internal/ui/edit_open_fork.go`).
  Otherwise it stays open as it is, with the failure's toast when there
  was one: Enter saves again, Esc gives the text up. The page's edit is
  its own and was not affected. The walk holds this with a sentence
  that asks its model nothing (`swWorld.deliver`): an edit that an
  answer closes held text Slack took.
- **Enter in an edit left as it opened saved it.** The edit box opens
  with the message's text as slk reads it back from the stored
  message, and Enter sent that text to Slack whether he had changed it
  or not: Slack marked the message as edited, and where reading a
  message and writing it again does not give the same message (a name
  typed as text beside a stored mention, a line break before a code
  block), the save changed it. Enter in an edit left as it opened now
  sends nothing and closes the edit as a taken save does, with the
  draft that was put aside back in the box and slk in normal mode
  (`closesEditLeftAsOpened`), as the Slack app does and as the page's
  edit box already did (`edit.js` closes it and posts nothing). An edit
  is left as it opened while three things hold. Its box holds the text
  it opened with, compared as it is: a box changed and changed back
  holds it. The edit has sent no save: after one, Slack may hold
  another text whatever its answer says, and the opening text put back
  is a change to save. And no name was picked from the mention picker
  or the channel picker in it (`compose.Model.Picks`): where the
  message holds "@Nadia" as text, picking her leaves the same text in
  the box and means a mention, so Enter saves; the same text typed and
  not picked is the box as it opened. On the page, a save of the text
  an edit of the message opens with now is done with nothing sent
  (`pageEdit`), so the page's action still does what the key does. slk
  keeps no opening text for the page: one kept text answered for the
  change of another page. The page does not know a picked name from a
  typed one: its script closes an edit whose text is what it opened
  with, so a name picked over the same name as text sends nothing
  there. `TestEditLeftAsOpened_EnterSendsNothingAndCloses`,
  `TestEditSavedThenPutBack_EnterSavesTheOpeningText`,
  `TestEditNamePickedSinceItOpened_EnterSaves`,
  `TestPageEdit_AnotherPagesOpeningTextIsAChange`, and the walk's
  "Enter in an edit left as it opened".
- **A click that moved the focus while he typed dropped his keys.** In
  insert mode his keys go to the box of the pane that has the focus,
  and a box takes keys only while it has the cursor. A click that
  opened or closed a thread, or one on the other pane, moved the focus
  and left the cursor where it was, or in no box; slk stayed in insert
  mode and what he typed went nowhere until he pressed Esc. After
  every update the cursor is now in the box his keys go to
  (`keepCursorInInsertBox` in `internal/ui/insert_cursor_fork.go`), as
  Slack puts it in the thread's box when a thread opens. When that box
  is the conversation's and he may not post there, slk leaves insert
  mode and says why, as it does when a box turns read-only under him.
  The rule is one step after `Update` and not a line at each click, so
  a new way to move the focus cannot miss it.
- **A send, a reply, an edit or a delete made while a switch of
  workspace was on its way went through the workspace being switched
  to.** `cmd/slk`'s switch names the new workspace in its router before
  the `App` hears of it, and the service closures asked the router for
  the active workspace when the call ran. The four calls now name
  their workspace, as Forward does. The key reads the workspace slk
  shows, beside the conversation, and its message carries it (`TeamID`
  on `SendMessageMsg`, `SendThreadReplyMsg`, `EditMessageMsg` and
  `DeleteMessageMsg`): the message is taken one update after the key,
  and a switch that reached slk in between sent through the new
  workspace when the workspace was read there. The reducer binds its
  service to the message's workspace, on the update loop
  (`messageServiceOf`, `threadServiceOf`), and `cmd/slk` sets
  `SendIn`, `EditIn`, `DeleteIn` and `SendReplyIn`, which take the
  workspace as their first argument and ask `router.ByID`
  (`internal/core/workspace_calls_fork.go`,
  `cmd/slk/workspace_calls_fork.go`). Those four were written from
  upstream's `Send`, `Edit`, `Delete` and `SendReply` closures, which
  stay in `main.go` as upstream wrote them and are no longer reached:
  one hook line each, where a parameter added to upstream's closures in
  place would conflict whenever upstream touched them.
  `TestUpstreamsClosuresAreAsWorkspaceCallsForkCopiedThem` fails when
  upstream changes one, so the change is carried over. An edit or a
  delete for a workspace removed since the key answers with an error,
  where upstream's answers nothing. A send with files is uploaded the
  same way: the key asks the file service for the upload on the update
  loop, `SetUploadIn` wraps that service so the workspace slk shows is
  read then, and `uploadIn` asks `router.ByID` where upstream's
  `upload` asks the router when the upload runs.
  `TestMessagesOfTheFourCallsNameTheirWorkspace` fails on a message
  made with no workspace, `TestCallsThatNameTheirWorkspaceAreBound` on
  a call made on the unbound service, and `TestCallsNameTheirWorkspace`
  on a `main.go` that sets no such field. The mark an app's Messages
  tab makes goes to the workspace its Home was opened in
  (`channelsOf`), which the first ready of another workspace can have
  taken slk from while the Home stayed open.
- **What he typed after Enter could be marked sent with the message.**
  A save and a send are each their own command, and `cmd/slk`'s draft
  engine takes a conversation's calls in the order they reach its lock,
  whichever was made first. A save made after Enter that got there
  first became the conversation's draft, the send marked that draft
  sent, and the text was in no draft while slk believed Slack held it:
  gone at the next restart, and from the box at the next list. The
  tick now saves nothing of a conversation while a send from it is on
  its way (`sendOnItsWayFrom`), so no such save exists to get there
  first, and the walk fails on one. The save on quit is not held back.
  The order needs the save's goroutine to pass one started at least a
  key press earlier, so it was never seen outside the walk; the engine's
  lock alone does not rule it out.
- **A send Slack took, with its answer lost and its echo never
  brought, stayed "Send failed" with its text in the box, beside the
  message.** Only a message the socket brought counted as an echo. The
  socket brings nothing it missed while it was down, and slk hears
  nothing it brings for a workspace he is not in; the message then
  showed when its conversation was loaded, and Enter sent the text a
  second time. A message of his that slk shows now counts as the echo
  of a failed send (`internal/ui/sends_shown_fork.go`), however it came
  to show: it is in the send's conversation and thread, reads as the
  send does, is not another send's message, and Slack stamped it after
  he pressed Enter (`draftSend.since`), so an older message of his
  with the same words is not taken for it. slk looks after every
  update, at the failed sends whose text still stands in a box. When
  the socket is back `cmd/slk` loads the conversation on screen again;
  the fork also loads the open thread again when a failed reply from
  it still has its text in the box
  (`TestShownEcho_ReconnectLoadsTheThreadOfAFailedReplyOnly`). Only the
  workspace he is in has panes, so the text of a failed send of another
  workspace stays until he is back and its conversation shows, which
  is before he can press Enter in that box.
- **A message of his from before the Enter emptied the box of a send
  Slack refused.** The bound a shown message had to be newer than was
  first the newest message the pane showed of the conversation at
  Enter. A pane shows less than Slack holds when he has jumped to an
  older window, or when the socket was down and the conversation is
  not loaded again yet, and an earlier message of his with the send's
  words, loaded afterwards, passed for newer than the send: the box
  was emptied, with its text in no message
  (`TestShownEcho_AnEarlierMessageOfHisThePaneDidNotShowAtEnterIsNotTheEcho`).
  The bound is now Slack's time at Enter, as slk reads it
  (`internal/ui/slack_clock_fork.go`). Slack does not say what time it
  is, but each message slk hears as it is made (a new message on the
  socket and Slack's answer to a send) carries Slack's stamp of a
  moment just passed. slk keeps how far that put
  Slack's clock ahead of this machine's, and reads Slack's time later
  as this machine's clock plus that
  (`TestSlackClock_ReadsSlacksTimeFromStampsHeardAsTheyWereMade`). Of
  the readings, the one that puts Slack's clock furthest ahead counts:
  the stamp that arrived fastest. What slk reads is then behind
  Slack's time by that arrival, and never ahead of it while this
  machine's clock runs evenly. Readings are kept in two spans of ten
  minutes and the older span is dropped when a third begins, so a
  reading from before this machine's clock was set forward goes; until
  then a send's echo passes for older than its Enter and the text
  stays in the box. The bound is also no earlier than the newest
  message slk shows at Enter. Until slk has heard a stamp it has no
  reading:
  the send then has no bound, no message is its echo, shown or read at
  quit, and its text stays
  (`TestShownEcho_WithNoStampOfSlacksHeardTheTextStays`). The limits: a
  message of his with the send's words from another device, made in
  the moment before Enter that the fastest stamp took to arrive,
  counts as the echo. Where this machine's clock fell behind since the
  last stamp slk heard (set back, or stood still while the machine
  slept and not set right yet), that moment is longer by as much, down
  to the newest message slk shows, until the next stamp is heard: a
  send he makes before any stamp comes, and Slack refuses, loses its
  text to a message of his with the same words from that stretch. The
  other side of the same window keeps sent text: a stamp heard while
  the clock was behind puts Slack's clock too far ahead once the clock
  is set right, and until two more spans have begun the echo of a send
  passes for older than its Enter, shown or read at quit. That needs
  stamps ten minutes apart, so in a quiet workspace it can be hours.
  Two stamps heard long after they were made (an hour late, say), more
  than ten minutes apart with no fresh stamp between, push the good
  reading out, since each begins a span however far behind it puts
  Slack's clock; the bound is then too early by their lateness. The
  socket does not replay, so that takes frames read long after they
  came, twice. And one clock is read for every workspace, on the
  assumption that Slack's servers agree on the time.
- **The message of an earlier send emptied the box of a later one with
  the same words.** Two sends of the same words on their way at once,
  and Slack takes one: the other's text goes back in the box. Only
  `selfSend` kept the one message from counting as the refused send's
  echo, and it forgets a message that is five minutes old once 64 more
  were sent. Each send now keeps the messages that read as it does and
  turned out to be another send's (`draftSend.notIts`), noted wherever
  slk learns whose a message is
  (`TestShownEcho_TheMessageOfAnotherSendIsNotTheEchoAlsoOnceSelfSendForgotIt`).
  And a message that reads as a send still on its way is the echo of
  no failed send until that one is answered: the refusal of the second
  send, heard before the answer to the first, took the first's
  message, held or shown, for the second's, and nothing put the text
  back when the first's answer named the message
  (`TestSendAnsweredWithAnError_AMessageThatMayBeAnUnansweredSendsIsNotItsEcho`).
  The held echo's half of this was on main.
- **The echo of a failed send took the first letters of a line he had
  typed.** The text that was put back is taken out where it begins a
  line, and a line he typed since that began as the sent text did came
  first in the box: the echo cut its start and left the sent text
  standing. The sent text is now taken out where it is lines of its
  own, before a line that only begins as it does (`withoutSent` in
  `internal/ui/sends_landed_fork.go`), and a send remembers the failed
  text its own box carried at Enter (`draftSend.carries`). This was on
  main before this change; the walk found it at seed 252 of 1500.
- **The text of a failed send Slack had was saved as a draft at quit,
  and the next slk offered it again.** A slk started later does not
  know the send failed, so nothing took the text out of the box, also
  with the message in the conversation. At quit, once the drafts are
  saved, slk reads his messages in the conversation of each failed
  send whose text stands in a box, newer than the send, and takes the
  text out where one reads as the send does, by the rule of a message
  slk shows (`DraftsLessSentText` in `internal/ui/sends_quit_fork.go`,
  `takeSentTextOutOfDrafts` in `cmd/slk/shutdown_sent_fork.go`). The
  drafts that changed are saved again without it. The drafts are saved
  first, with the text in them, and the reads have 2 s for all of them
  together (`quitReadBudget`): a read that fails or is late changes
  nothing and the text stays in the draft
  (`TestQuit_AReadThatFailsKeepsTheText`,
  `TestQuit_AReadThatIsLateKeepsTheText`). Losing his words is worse
  than offering them once more. With no failed send in a box Slack is
  not asked. One read asks for the conversation's 200 newest messages
  (`quitReadLimit`); a conversation that got more since the send keeps
  the text. slk hears no answer to the save at quit, so it marks each
  conversation it asks about as one whose draft at Slack it does not
  know: a box the read empties is then discarded at Slack, where the
  draft the save just made would otherwise stay
  (`TestDraftSentElsewhere_QuitAfterARefusedSaveLeavesNoDraftOfTheSentText`).
- **Text the page typed where the box had got text since the page
  looked made the box hold the shared text twice.** The merge of a
  page's write kept both whole texts, one under the other, for any two
  changes at one place. When the text both held was a failed send's,
  put back, the echo took one copy out and the other stayed for Enter
  to send. `compose.MergeText` now applies both of two texts typed at
  one place of the text the page started from: the box's goes in
  first, then the page's, and that text stands once. The order is the
  same whichever of the two is on the terminal, and the walk's model
  says the box's exact text after such a write (`swPageType`).
- **A draft sent from another device and typed on here was saved as a
  new draft with the sent text in it.** The box of a draft slk listed
  holds the draft's text and what he typed after it. When another slk
  or the Slack app sent that draft, Slack refused this slk's next
  write to it (`draft_already_sent`), the engine made a new draft of
  all the box held, and every device that listed the drafts got the
  sent text in a box. The engine now ends that save with
  `core.ErrDraftSent` and makes no draft
  (`cmd/slk/drafts_sent_fork.go`); a draft that was deleted is made
  again as before. Slack says the draft was sent and not what it went
  out as: the other device may have written its own text over the
  draft first, and then the text in this box was never sent. So the
  text slk knew the draft to hold is kept as the text of a send whose
  answer was lost (`internal/ui/drafts_sentelsewhere_fork.go`): it
  stays in the box, and leaves it when a message of his that reads as
  it does, newer than Slack's last change of the draft, comes on the
  socket, shows in the conversation, or is read at quit. What he typed
  after it stays, and the next save makes the new draft of what is
  left. A list of the drafts that no longer shows the draft, told by
  the draft's id, starts the same watch, also for a conversation whose
  save is on its way: the list takes the draft's row away, and the
  save's answer could no longer tell the sent text by it
  (`TestDraftSentElsewhere_AListThatLandsWhileASaveIsOnItsWayStartsTheWatch`).
  When the message shows and the box is then empty, slk forgets what it
  believed of Slack's draft, which is another device's if there is
  one; it keeps the mark that it does not know, set by a save of the
  box whose answer was lost, and discards that draft
  (`TestDraftSentElsewhere_ASaveWithItsAnswerLostIsDiscardedWhenTheMessageShows`).
  Text that went out in no
  message stays and is saved as a new draft
  (`TestDraftSentElsewhere_TextThatWentOutInNoMessageStays`). The save
  at quit has no tick after it: refused that way it is made again at
  once, with all the box holds, and quit asks Slack for the message
  with its other reads and saves the draft again without the sent text
  (`TestShutdown_ADraftSentElsewhereIsSavedAgainAtQuitAndToldToTheApp`).
  `internal/draftmodel` tells a sent draft from a deleted one
  (`SaveSent`), and the engine's walk holds the engine to it.
- **A draft he typed on in one slk and saved, then sent from another
  slk that still showed its older text, took what he typed on with
  it.** The post names the draft and the stamp slk holds of it
  (`current_draft_last_updated_ts`). The engine took any refusal of
  those fields the same way: it posted the message without them and
  deleted the draft, the words typed on the other slk with it, and
  that slk's box, which held exactly what Slack last held, was emptied
  by its next list. The order of two slks that showed it ended "t501,
  which he neither sent nor deleted, is in no box and in no draft: it
  is lost". He pressed Enter on text he could see, so the message
  still goes out, and a draft that changed under it now stays
  (`deleteUnlessChanged` in `cmd/slk/drafts_changed_fork.go`); a draft
  that is gone or sent is deleted as before. The draft, and each box
  that shows it, keeps the words that went out beside the ones that
  did not, and he cuts them: the walk's sentence that no box holds a
  word of a message Slack took allows these words there and nowhere
  else (`SentBesideDraft` in `internal/draftmodel`). The engine
  forgets the draft, so a later save from the slk that sent meets it
  as another device's and says "Replaced a newer draft from another
  device" when it writes over it. It forgets the draft as soon as the
  fields are refused, whatever the post without them answers
  (`forgetChanged`): where that post's answer was lost, the text went
  back in the box, the message's echo emptied it, and the tick's
  discard deleted a draft the engine still knew, by its id
  (`TestSendWithDraft_ADraftChangedElsewhereIsForgottenAlsoWhenThePostFails`).
  One change is slk's own: a save of
  the draft whose answer never came. Slack's draft then holds text of
  the box the message came from, and left there it would come back
  into the box, so the engine remembers the text of each update that
  went unanswered and, when the post is refused after one, lists the
  drafts and deletes the draft when it reads as one of them
  (`TestSendWithDraft_ADraftChangedByAnUnansweredSaveOfSlksOwnIsDeleted`).
  A list that fails leaves the draft. Assumed and never captured:
  Slack answers a post whose stamp is older than the draft's with
  `draft_has_conflict` and posts nothing. The code is from Slack's
  public `chat.postMessage` docs, as
  `docs/superpowers/specs/2026-11-25-slack-drafts-sync-design.md`
  says; the engine's tests and both walks' fakes answer that way. If
  Slack marks the draft sent whatever the stamp says, this change does
  nothing and the loss is as it was. If Slack answers
  `draft_has_conflict` where nothing he typed changed the draft (a
  stamp Slack moves itself, or one the Slack app moves without
  typing), the sent text now stays as a draft and the next list puts
  it back in the box, to be sent a second time: upstream's delete hid
  that. The engine logs each refusal with its code
  ("chat.postMessage: draft refused (draft_has_conflict), sending
  without it"), so the debug log of a slk in use says whether it
  happens.
- **A reaction, a status text, a press of a button on an attachment,
  a join, or a mark as read or unread made while a switch of workspace
  was on its way went through the workspace being switched to**, as
  the four calls above did. The `App` is given these calls with the
  workspace as their first argument (`core.CallsIn`, `SetCallsIn`) and
  reads the workspace slk shows on the update loop: at the key for a
  reaction, a press, a join and a mark as unread (`MarkUnreadMsg`
  carries it, as a send's message does), and when the call is asked
  for, which is on the update loop, for a status text and a mark as
  read. `cmd/slk`'s functions ask `router.ByID` and were written from
  upstream's closures, which stay in `main.go` and are no longer
  reached; `TestUpstreamsClosuresAreAsWorkspaceCallsForkCopiedThem`
  holds these eight as well. For a workspace removed since the key a
  reaction and a press answer an error, where upstream's reaction
  answered that all went well, and a join and a mark as unread answer
  that they failed. `TestCallsThatChangeSlackNameTheWorkspaceOfTheKey`
  makes each call in one workspace and runs it once slk shows another.
  A mark as read that was staged and is flushed after a switch of
  workspace goes to the workspace slk shows at the flush: the staged
  mark names no workspace. Still asking the router when they run: the
  presence and do-not-disturb menu's calls, the typing indicator, and
  the reads (`callsThatReadTheActiveWorkspace` and the channel
  service's fetches, one of which marks the conversation read as it
  loads it).

The breaches it found that are not fixed yet are the rows of
`sendWalkKnown`. With a row listed the model
expects what slk does today; `TestSendWalk_KnownBreachesAreStillThere`
runs each row's shortest run and fails once slk no longer does it, so a
fixed breach cannot stay listed. One row is listed, found by the
orders of two slks once a save to a sent draft made no draft:

- **The text of a draft sent elsewhere is saved again here until its
  message shows.** With the socket late, or the conversation not on
  screen, slk has not seen the message the draft went out as, and a
  list that no longer shows a draft does not say whether it was sent
  or deleted, so slk keeps saving what the box holds. Another slk that
  lists the drafts meanwhile gets the sent text in its box, and Enter
  there sends it a second time.

Four tests keep the walk whole
(`internal/ui/sendwalk_complete_fork_test.go`): each fails, and says
where to add the row, when `internal/ui` gains a place that sends
(`TestSendWalk_KnowsEverySendSite`), a service a send or a draft goes
through gains a call (`TestSendWalk_KnowsEveryServiceCall`), the page
gains an action (`TestSendWalk_KnowsEveryPageAction`), or the state a
draft lives in gains a field (`TestSendWalk_KnowsEveryFieldOfADraft`).
`TestCallsNameTheirWorkspace` (`cmd/slk/activeworkspace_fork_test.go`)
holds the calls that read `router.Active()` when they start to a list
that only shrinks.

A known limit: the send call has no deadline (`cmd/slk/main.go` calls
`sendWithDraft` with `context.Background()`), so a send whose answer
never comes stays "sending", keeps lists out of that one box, and
holds the draft engine's lock on the conversation, until slk restarts.
A deadline belongs on the call itself, where the answer then always
comes, as a failure; it is not part of this change.

Left out of the walk, each with its row in those tables: a send with
files, a slash command, the Drafts view's delete, and what goes to a
Claude Code session. The walk's workspace router is a stand-in for
`cmd/slk`'s (one string, set before the `App` hears of a switch).

Rejected:

- **Not sending when the draft changed under the send**, and putting
  the newer text in the box with a line that says so: he pressed Enter
  on text he could see, and a send that does not happen is the larger
  harm. The newer text is not lost either way once the draft stays.
- **Deleting the draft when all it holds is in the message**, with no
  memory of slk's own saves: a save of slk's whose answer never came,
  followed by a delete in the box and Enter, leaves a draft with text
  he deleted, and the next list would put it back.
- **Taking the text out of the box as soon as Slack says the draft
  was sent.** The other device may have written its own text over the
  draft before sending it; the text in this box was then never sent,
  and taking it out loses it. Built first, and the orders of two slks
  failed on it.
- **This machine's clock as the bound for a shown message.** A clock
  ahead of Slack's hides the echo and one behind makes an old message
  of his with the same words the echo.
- **The newest message the pane shows at Enter as that bound.** Built
  first. It is Slack's own time, but of whatever the pane holds: a
  pane that lacks a stretch of the conversation puts the bound before
  messages of his that are older than the Enter, and one of them with
  the send's words emptied the box of a send Slack refused.
- **The newest stamp slk has heard from any source as that bound.** It
  is Slack's time and older than the Enter, by as long as the
  workspace was quiet: after an hour without a message, any message of
  his from that hour that slk had not heard of still passes. Carried
  forward by this machine's clock it is the reading slk uses.
- **The stamp of Slack's refusal.** A refusal carries none, and a send
  whose answer was lost carries nothing at all.
- **Telling the echo by an id slk gives the send** (`client_msg_id`,
  which Slack returns with the message). It would be exact, and the
  time bound could go. Not done here: the id has to pass through the
  send call, the answer with an error, every load and the cache, most
  of it upstream's.
- **Writing the failed sends down for the next slk**, so it could
  watch for their echoes: the cache holds no unsent text
  (`TestCacheHoldsNoUnsentText`), and the read at quit needs no state
  that outlives slk.
- **A time limit for each read at quit.** Quit would wait that long
  for every box with a failed send; one limit for all of them bounds
  the wait, and the drafts are saved before it starts.
- **Dropping the text at quit when the read fails or is late.** The
  message may not be at Slack, and the draft is then the only copy.
- **One walk under the real `App`, engine and client, with a fake of
  Slack's HTTP API.** The services that join them are closures in
  `cmd/slk/main.go`, upstream's, inside `main`; reaching them from a
  test means moving that wiring. Two walks that share one model cost
  no upstream line.
- **A time limit on a send that is on its way**, after which a list may
  restore again: tried at two minutes, it puts the sent text back when
  the send is answered later than the limit. The gate's 150 seeds do
  not reach that (the first seed that does is 391), so a written run
  holds it: a list that lands minutes after Enter.
- **Marking a conversation as not in step when its send fails, without
  putting the text back**, so the tick settles it: with the terminal's
  box emptied at Enter, the tick would discard Slack's draft, the only
  copy of the text left. It is marked now that the text goes back.
- **A workspace argument on upstream's `Send`, `Edit`, `Delete` and
  `SendReply`**: every fake in upstream's tests writes those signatures
  out, and each upstream merge would meet the change. The fork's
  fields sit beside them, and a bundle that sets only upstream's field
  is called as before (the demo, the tests).
- **`tools/behavior-test.sh` for this**: a container per run, seconds
  each, where the walk makes 150 runs in the time of one.

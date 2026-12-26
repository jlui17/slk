### A session he ended has no card

A session the reader ended himself (End session, `X`) shows no card.
Nothing waits for him: the transcript ends with one quiet line,
"Stopped by you.", in the style of slk's own words in a transcript
(`sessionEndedHTML` in `internal/gui/sessionpanel.go`, `.sp-ended`;
`gui.SessionStopped.ByReader`, from the transcript's `Exit.ByStop`),
with slk's notes on what continuing it changes as quiet lines under it.
The line stands as far under a turn's "Worked" row as under a reply
(`.sp-turnfold + .sp-ended`: the reply's own 10 px of margin, 16 px
from letters to letters). The head's word is Stopped with the grey square. It follows T3 Code,
where a thread whose agent stopped says nothing and the next message
resumes it; only a failure shows a banner.

**Where slk can continue it, the panel is still that session's.**

- The box says "Write to continue this session" and his message
  resumes it. `c` in the panel continues it with no button (`cont`,
  `ended` in `session.js`): only his own key, only once the panel has
  held still since slk last changed what the box does (`primarySlkAt`,
  as `x` has it) and the row has held still. "Continue this session" is
  a row of the list of actions too.
- The row is the session's own: the options it ran with
  (`follows.continueOptions`), with no "Next session". Where and Chrome
  are fixed, "set at start", as while it ran, and a session that ran in
  Bypass permissions shows that mode with its mark and the warning at
  the left of the box's foot row. Before, the row was the next
  session's, and the card said in notes and a warning line what
  Continue would resume with; a session stopped in Bypass permissions
  read "Bypass" on its card and "Auto" on its chip. The row saying it
  took those away (`chromeNote`, `SessionStopped.ContinueBypass` and
  `sessionWarningLineHTML` are gone). A choice on that row is that
  session's alone ("The two panels hold two choices", below).
- A continue shows as taken in the frame of the press, as a start shows
  Starting: the head and the thread header's chip say "Continuing" in
  Working's blue (`pinned.ContinuingWord()`, which the part holds in no
  slot, `[data-continuing]`, and the thread-state part as a hidden
  chip; `continuing` in `session.js`, `onItsWay` in `threadstate.js`),
  the card of one that stopped by itself goes, and the box says "It is
  continuing. Wait, then press Enter." It lasts from his `c`, or his
  message that resumes the session, until slk draws the session again
  after it took the continue, refuses it, or says nothing for 30 s
  (`continueSent`). While it shows, a second `c` and a second message
  send nothing and say so. Before, neither slk nor the page showed
  anything between the press and the session's first event, and a
  second `c` sent `continue-session` again.
- The follow is not there. A follow starts a session, and beside a
  session his message continues, starting one is the row below.

**A new session in its place** is "Start a new session", a row of the
list of actions with no key. The part carries the new session's panel
beside the stopped one's, hidden (`gui.SessionPanel.New`,
`sessionNewHTML`: `<div data-new hidden>` with `data-message="start"`,
the choice a new session starts with (`shownChoice`), the placeholder,
and the slots of the panel before a session, built by
`sessionPrestart`). The row shows that panel in the stopped one's place
(`newSession` in `session.js`; `asNew` holds the threads whose panel
shows it, each with the `data-began` of the stopped session he asked
beside, and `newPart`, `slot` and `partSays` read whichever panel
shows): a transcript that holds the way back alone, a grey "New
session" with no shape where a session's word stands
(`sessionNewWordHTML`: what the panel is, which is no state of a
session), the follow over the box, a new session's pickers (Where and
Chrome open), and the cursor in the box. The thread header's chip
still says Stopped: it says the thread's session, which is the stopped
one until he sends. The box is the new session's own (`boxKey` ends in
" new"): words he wrote for a new session are never in the stopped
session's box, where Enter would send them to that session, and stand
in the new session's box when he shows it again. Nothing is sent and nothing of the stopped
session goes until his first message there, or the follow: each starts
a session as before a thread's first (`start-session`, `shown` = that
panel's `data-choice`). The ways back are the first line of that
panel's transcript, a quiet button with a left chevron, "Back to the
stopped session" (`sessionBackHTML`, `.sp-back`: the size and colour of
"Stopped by you.", brighter under the pointer and with the cursor, no
key cap; it stays while he has words in the box and goes when his first
message is sent), Esc from the panel's keys ("Esc Back to the stopped
session" on the key line, a hint that stays where the line has no room
for all of them), hiding the panel and showing it again, and the row
of the list of actions with the button's name, "Back to the stopped
session". Leaving the thread forgets the view too:
when he comes back the thread shows its stopped session (`draw` drops
`asNew` for every thread but the one in the panel). When slk
draws the thread's session in another state (it came back, a new one
started), or draws another stopped session of the thread than the one
he asked beside (`data-began` differs: one that started and stopped
between two draws), the page forgets the view. `data-began` is the
session's start in whole seconds, as the cache keeps it
(`claudesessions_fork.go`), so it is the same before and after a
restart of slk. The box is then the stopped session's, and the page's
send guard keeps back the first send from it, once ("Not sent: this
box now sends to …"): what the box writes to is the thread and which
of the two panels shows (`boxTarget`), so words he was writing for a
new session as slk drew under him are not sent as a continue. The
session his own first message there started is no such change
(`startedNew`). That session takes the new panel's box whole when slk
draws it: the words kept under the new box's key become the thread's
box's, so letters he typed between his Enter and the draw stay in the
box, and a draft left in the stopped session's box is dropped with
that session and never shows in the running one's box. "Follow this
thread" pressed in the new session's panel waits for Slack's link
before anything launches, and slk draws the thread again at once:
nothing continues the stopped session meanwhile
(`follows.canContinue`), and the part still holds the new session's
panel beside it (`buildSessionPanel`, `follows.continuable`), so the
page keeps the view, saying "Starting", until the session is drawn.

**The two panels hold two choices.** A choice in the options row names
the panel it was made in: the part says whose options each row holds
(`data-for` on the root and on `[data-new]`: the session's start for a
session's own row, `new` for a new session's; `sessionRowFor`), the
page sends it back with the choice (`gui.SessionOption.For`), and slk
refuses a name the thread's panel does not have
(`pageSetSessionOption`), so a choice made as the panel changed lands
nowhere. A choice on the stopped session's own row changes that
session's record alone (`keepOwnRowOption`), which is what its
continue runs with; a choice in the new session's panel is kept for
the thread's next new session alone (`keepChoice`) and leaves the
record as it is. A slk that starts reads a thread's choice from its
kept options row, and from the session's record where the store keeps
none, so the write of a choice on the session's own row first keeps
the thread's choice as it stands when the thread has no kept row
(`keepStanding`), and changes the record only once that is kept: what
the new session's panel shows is the same after a restart of slk and
in a second slk on the same cache. The read rule is unchanged, so a
thread he never chose on still starts its next session as the last one
ran. Not taken: a second column in the record for his own-row choices
(two places to read at a continue), and reading no default from the
record at all (a thread's next session would no longer start as the
last one ran, which main does today). Bypass permissions is held apart
for each
(`follows.bypassContinue`, `follows.bypassNext`): chosen in one panel
it never arms the other. Before, every choice went to both, so a model
chosen for a new session changed what Continue ran with, and Bypass
permissions chosen in either panel armed both.

The view is the page's alone: no action, no state in slk, forgotten on
a reload. Nothing is decided until his first message, and a state in
Go would be one more thing to keep true across two slks on one cache.

**A session that stopped by itself** (Claude Code exited, the host
refused, a failure) keeps its card: why, claude's last stderr lines,
slk's notes, and where slk can continue it, Continue alone (`c`), with
the Bypass warning beside it as on a halted session's card
(`.sp-press`). Its row is its own too, and "Start a new session" is in
the list of actions. A failure (`SessionStopped.Failed`) has the amber
triangle on its card's line, in the head and on the thread header's
chip: the word of both is `pinned.FailedWord()` (Stopped, triangle,
amber; `chipWordOf`), as the sidebar's Halted is, where a session he
ended has the grey square.

**The stopped panel's key line** gives up its hints from the end where
it has no room for all of them: "Esc Back to the thread" first, then
"j k Scroll" and "o Open", so "m p Model, mode" stays (the one sign of
a mode at its default, which has no chip; "The mode's chip shows only a
mode that is not the default" above). It kept Esc there until the mode
lost its chip. The new session's panel keeps its Esc (`stays`).
"j k Scroll" is offered only over a transcript that holds something
besides the way back.

**One sentence where a message starts a session**: "Tell it what to do
on this computer" (`sessionPlaceholder(pinned.StateFollowing)`), before
a session, beside a stopped one slk cannot continue ("Write to start a
new session" before) and in the new session's panel. The follow sits
over the box in each of those (`.sp-actions`), under a failure's card
too, and nowhere else: a stopped session's card has no follow.

Rejected: Esc in the empty box as the way back from the new session's
panel, since Esc in a box stops writing everywhere and is the one key
from that box to the panel's keys, where the new session's pickers are;
keeping the next session's row beside a session his message continues,
with lines for what differs (above); a "new session" state in slk, with
an action to enter and leave it (above); "Start a new session" as a
button, the one control that drops the conversation, beside the box
that continues it.

Tests: `internal/ui/threadpage_sessionstopped_fork_test.go`;
`TestRenderSessionPanel_StoppedByHim`, `TestRenderSessionPanel_Stopped`,
`TestRenderSessionPanel_StoppedThatContinues` and
`TestSessionOptionsHTML_BypassPermissions` in `internal/gui`; the
fixtures `ended`, `stopped`, `stopped-plain`, `bypass-stored`,
`ended-chrome-differs`, `crashed`, `crashed-continues` and
`crashed-bypass` (`TestSessionPageFixtures`), and their rows in the
`session`, `session-options` and `session-comes-back` page checks;
`TestSessionOption_TheTwoPanelsHoldTwoChoices` and
`TestBypass_ChosenOnAStoppedSessionsRowIsHeldUntilItsContinueStarts`
for the two choices.

### A session starts on his first message

Before this, `s` on a pinned thread showed a panel that said "No
session yet." over a Start button, and its box took nothing ("Start the
session to write to it"): a second key started a session, and the only
session it could start was a follow, with `[claude_code]`'s
`first_message`. A session with words of his own had no way in from the
page, and its options could be chosen only on that card, before a start
nobody had asked for yet.

Now the panel before a session is a new thread, as T3 Code shows one:
an empty transcript and the box. The session starts when his first
message is sent.

- **`s`, then his letters, then Enter.** `s` on the thread, the
  header's control and a click on either show the panel with the cursor
  in the box (`toggle` in `session.js`), wherever no process runs a
  session and the box takes his message: before a session, and beside a
  stopped one. Enter sends `start-session` with
  the box's words as `text` and the row's options as `shown` (`submit`).
  Esc takes the cursor out, to the panel's keys (`m`, `p`, `W`, `b`,
  `i` back into the box). The page draws his words as his bubble at
  once, marked as on their way, and slk's own draw of the session takes
  its place (`showSent` with the session's start, `data-began`, since a
  first prompt is the transcript's first whichever session it is).
- **The start shows as taken in Enter's own frame.** From his Enter (or
  his press on the follow) until slk draws the session, the page holds
  the start as on its way (`starting` in `session.js`: the start's own
  message is in the page's list of messages slk has not drawn). The
  panel's head says "Starting" where "Working" will stand, in Working's
  blue with its turning arc, and the thread header's control is the
  chip it is for a session, with the same word: slk draws both, hidden
  (`sessionStartingHTML` in the session part, `followStartingHTML`
  beside the header's control; `pinned.StartingWord`), and the page
  shows them, so the word and its look are slk's. "Follow this thread"
  and a stopped session's card are gone in that frame: a second press
  would start a second session. The box no longer asks for a first
  message: it says "It is starting. Wait, then press Enter." (short enough
  to read whole in the panel at 1100 px; "Enter sends once it runs" read
  as "press now, it sends later"), keeps what he types, and a second Enter is refused with
  "Claude Code is starting. Wait for it, then press Enter again." (there
  is no session yet for a second message to go to, and the page sends
  nothing later on its own); Send takes no press and the key line names
  no Enter. When slk draws the session, his message stands where the
  page's bubble stood and "Working" where "Starting" stood. A start
  slk refuses, or says nothing of in time, puts all of it back as his
  words return to the box. Until slk draws the session that bubble is
  all the transcript holds, and where the view holds it whole from its
  top the transcript rests there, with the room over the bubble
  (`endAt`): at its end, a first message of three lines in a window
  760 by 700 had its top cut for the empty room under it.
- **The box does not move when the session starts.** The line under
  the box (`.sp-foot`) is one height in Enter's frame and when slk draws
  the session. Two things changed it: the session's age ("· started a
  moment ago") came beside the folder and, at 1440 px, pushed the two
  words for where it runs and Chrome onto a second line (the box went
  up 22 px under his cursor); and those two are chips with a chevron
  before a session and plain words while one runs, a different width.
  Now the age asks for no room (`.sp-age`): it takes what the folder's
  line has left and shows whole or not at all, in CSS alone (its words
  wrap to a second line of its own one-line box), so it is left out at
  1440 px and whole at 760 px; and the plain words keep the room of the
  chevron they do not draw (`.sp-foot .sp-opt[data-fixed]`), so they
  stand where the chips' words stood. The plain words are in the regular
  weight where the chips' values are medium, so the group is a few
  pixels narrower while a session runs: a panel within that much of
  wrapping the line can still differ by a line between the two. A page
  script that measures the line and hides the age was the alternative:
  it runs a layout on every draw of the foot and at every resize.
- **Nothing says "session" before one.** The head has the mark, "Claude
  Code" and Hide: no state word. There is no card and no Start. The box
  says "Tell it what to do on this computer". The options row is the
  box's own, with no "Next session" before it.
- **The follow is one button, where a follow can start**
  (`gui.SessionPanel.CanFollow`): "Follow this thread", quiet, in a row
  over the box (`sessionFollowHTML`, `.sp-actions`). It sends
  `start-session` with no `text`, the one control that does. Its title
  says what it starts ("Start Claude Code on this Slack thread, with no
  message of yours: it gets first_message of [claude_code]"), since
  "Follow this thread" is also Slack's name for being told of replies.
  It starts a session with no message of his, so it shows only over an
  empty box: with any text in the box it is not shown and takes no
  press, its place kept so nothing moves (`fitFollow`, `.sp-away`). Its
  press shows at once, as his Enter does: the button gives way to the
  follow's own message as one on its way, in slk's words for it
  (`gui.SessionPanel.FollowSays`: `first_message` with an ellipsis where
  the thread's link comes, which slk asks Slack for), and the panel says
  Starting; a follow slk refuses takes that message out again. It has no
  letter: every lowercase letter means something somewhere in the page
  (`f` pins and unpins), a key has one meaning across the page, and the
  uppercase letters still free (J, V) say nothing about following. The
  key line names the way to it while it shows: Shift+Tab from the box
  (the box's last hint, after Esc, so a line too narrow for both keeps
  the way out), Tab from the panel's keys (which puts the keyboard on
  it), and Enter once the keyboard is on it; a click presses it too. His keys stay in
  the panel after the press, though the press takes the button away: a
  click is outside the panel by the path it came (`composedPath`), not
  by where its target is afterwards. In the list of
  actions it is a row with no key, "Follow this thread", which presses
  the button by the button's own rules (`slk.more` in `session.js`:
  the key line's Tab hint runs nothing, and a row whose key only moves
  is left out). Enter there is
  the browser's press of the button the cursor is on, as on any button
  of the card (Allow, Continue), and takes the button's own rules: one
  that just came takes no press inside the still time. When the keys go
  back to the thread (Esc, `leave`), the cursor leaves the panel's
  button with them: it stayed there, and Enter on the thread started a
  follow.
  A thread with no Slack thread, and a config with no `first_message`,
  have no such button and nothing else that sends a start with no text.
- **The header's control reads "Claude Code"** at every width (under
  900 px the header drops the thread's channel first, which the open
  row in the sidebar names; the button read "Claude" there beside a
  channel that kept its place),
  not "Follow with Claude Code": showing the panel starts no follow.
  The key line and the list of actions name `s` for what it does now,
  as they do for a session's chip: "Show Claude Code" or "Hide Claude
  Code" before a session, "Show Claude Code session" or "Hide Claude
  Code session" from its start on (`threadstate.js`, the action's
  `hint`). It
  shows wherever slk can run a session (`sessionConfigured`: a claude
  host, a folder, a command), so a config with no `first_message` gets
  the panel, with no follow in it.
- **A stopped session takes his message too.** The part says what a
  message does (`data-message`, `sessionMessageOf` in
  `internal/ui/threadpage_sessionpanel_fork.go`):
  - `resume`, where slk can continue the session (it stopped and has a
    record, or it comes back): his message resumes it, as a session
    that comes back already did (`send-to-session` with `shown` =
    `data-continues`, `pageWakeSession`). The box says "Write to
    continue this session", and Enter's hint on the key line is "Send",
    as for a session that runs. A new session in its place is a row of
    the list of actions ("A session he ended has no card", below; the
    card had "Start a new session" beside Continue, and Enter's hint
    said "Continue this session" to tell the two apart).
  - `start`, where slk cannot continue it: his message starts a new
    session. The box says what it says before a session ("Tell it what
    to do on this computer"), and the follow is over the box.
  A session slk halted has a box too ("Write what it should do, or
  press Continue"): it names no letter, since a letter typed with the
  cursor in the box is text.
  A session that ended by a failure still says so: the card with why,
  claude's last stderr lines and slk's notes. A failure is no stop of
  his, so its line has the amber triangle of what needs him where a
  session that only stopped has the grey square
  (`gui.SessionStopped.Failed`, `stoppedFailed`: not his stop, not
  Claude Code's own exit with code 0; a session slk restored keeps who
  ended it; the card's class is `.sp-stopfailed`, since `.sp-failed` is
  a failure's words in a line), and in a window too short for the whole card it keeps
  claude's lines, which are the reason. A short card shows its first
  line whole: beside its buttons where both fit one line, else on a line
  of its own over them.
- **A stop closes no box.** While the session ran the box took his
  message, and beside the stopped session it still does, so a session
  that stops while he types in its box leaves the box as it is: his
  cursor, his words, and every letter he types on. Before, the box was
  disabled under him and the page dropped the keys he typed on for up
  to three seconds ("Keys typed on after his box closed", above), which
  it still does where a box does close. Enter then sends his words,
  once the panel has held still since the stop (`primarySlkAt`: an
  Enter that came as the session stopped is refused, and keeps them).
  A stop moves no cursor: his keyboard in the panel's keys or in the
  thread stays there, and End session clicked with his cursor in the
  box leaves the cursor in the box, where his next keys are letters
  (`session-stop-keys.mjs`).
- **`s` in the panel only hides it**, in every state: it started a new
  session once the session had stopped, which made one key mean two
  things by the state. `c` continues.
- **What starts is what the row showed, still.** A first message is
  refused by the page before slk has read the thread's options (there
  is no row to name), and while the row has not held still; slk refuses
  it when `shown` is not the thread's options (`startChanged`). When
  slk refused to read the options, nothing reads them again by itself:
  Enter asks again (`readOptions`) and says that slk could not read
  them, with slk's reason, and that it is asking again. A
  message that resumes a stopped session names `data-continues` and is
  checked as Continue is; one sent as the session stops names nothing
  and continues nothing, and slk says the true reason ("This thread's
  Claude Code session has stopped, so nothing was sent. Look, then send
  it again."; a session that comes back and names nothing keeps "The
  session's options changed as you sent that…"). The Bypass rules are unchanged: a new session takes the mode
  the row shows, never the stopped session's; a message that resumes a
  session that ran in Bypass permissions resumes it in that mode, as
  Continue does, and its own row says so before he writes, with the
  warning ("A session he ended has no card", below). Before a session,
  and beside a stopped one slk cannot continue, the Bypass warning is
  at the left of the box's foot row, where he acts.
- **A refused or failed start gives the words back** to the box, as a
  refused prompt does (`giveBack`): the outcome of `start-session` is
  tracked as a prompt's is, and the stopped transcript keeps his prompt
  with the card that says why.

T3 Code, read at its commit 90b91e17, for what this follows and where
it differs: a new thread there is a heading and the composer, which has
the cursor when the thread opens; the agent starts at the first send. A
thread whose agent stopped says nothing (the server closes an idle
session after two minutes with no banner) and the next message resumes
it; only a failure shows a banner. Its ways to drop the conversation are
out of the way ("/clear": "Your next message starts a fresh session").
slk says more than that where it must (why a session ended: one line
where he ended it, a card where it stopped by itself) and keeps
Continue, which sends `continue_message` to a turn that was cut, a
thing a typed message does not do.

Rejected: a letter for the follow (above); a "new session" switch on
the box, T3 Code's `/clear` way, since the switch is one more state
the box can be in with nothing on screen at the moment of Enter but a
small word (the row of the list of actions that took the place of the
card's second button shows the whole panel as a new session's: "A
session he ended has no card", below); Enter starting a
follow from an empty box (the seam refuses an empty `text` for that
reason); keeping `s` as "start" on a stopped panel.

Tests: `internal/ui/threadpage_sessionfirst_fork_test.go`,
`TestRenderSessionPrestart` and
`TestRenderSessionPanel_StoppedThatContinues` in `internal/gui`, and
the rows of the `session-options`, `session`, `session-comes-back` and
`followpage` page checks under "Before a thread's first session" and
the stopped and ended cards; the row that holds the fault this fixes
is "s, then his letters, then Enter, and no other key".

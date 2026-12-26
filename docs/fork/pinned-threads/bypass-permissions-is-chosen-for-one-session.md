### Bypass permissions is chosen for one session

In `bypassPermissions` Claude Code asks for nothing, and the session
reads a Slack thread other people wrote. So a session runs in it only
when the reader chose it for that session, in the mode's list of the
panel's picker ("The mode is in the model's picker" above). The mode is
last in the list, "Bypass permissions", with one line under the row
while the keyboard or the pointer is on it: "Claude Code acts without
asking." (`sessionBypassWarning` in `internal/gui/sessionoptions.go`).

**The mark** is the warning triangle, amber, wherever the mode is
named: before its value on the mode's chip, where another mode has its
own shape, as its shape in the mode's list, and on the picker's foot
button while it is the session's mode. Its chip is in the box wherever
the row's mode is Bypass permissions: the rule that leaves the default
mode's chip out never counts it as the default.

**The warning** is that sentence, amber, shown once for as long as
the row's mode is Bypass permissions, where the reader acts
(`sessionWarningHTML`), its triangle before its words: at the left of
the box's foot row before a session, while one runs, and beside a
stopped one slk cannot continue (the mode's chip in that row keeps its
own triangle, the mode's shape, which is all a folded chip shows; before
a session it was in the card beside Start, which is gone). A stopped
session that ran in it and can be continued shows the mode in its own
row, with the mark, and the warning where he acts: at the left of the
box's foot row where he ended it (it has no card), beside Continue on
the card of one that stopped by itself (`sessionStoppedHTML`, as on a
halted session's card). While that row was the next session's, the card
said what resumes it on a line of its own ("Continued, it runs in
Bypass permissions: Claude Code acts without asking."); the row saying
it took that line away ("A session he ended has no card", below). A
session that comes back ("A session comes back when its thread is
opened" above) is as one that runs: its chips are its own, so the
warning is in the box's foot row there, and, when it waits Halted, with its triangle
beside Continue, the card's one button (`sessionHaltedHTML`). The
card's buttons, their
warning, the box's foot row and the path line stay on screen in a short
window ("In a short window", below). The `session-options` page check
holds all of it on screen at 960x520 and 760x600.

**The rule, and where each part is held**
(`internal/ui/threadpage_sessionbypass_fork.go`):

- *Never where a new session's row starts.* The reader's choice of it
  is held in memory in the slk that took it until the start or the
  continue it was made for, apart for each: `follows.bypassNext` when
  he chose it for a new session (in the new session's panel, or in the
  row of a thread with no session to continue), `follows.bypassContinue`
  when he chose it on a stopped session's own row, for that session's
  continue. Chosen for one, it never arms the other ("A session he
  ended has no card", below). It is never written
  to the thread's kept options (`keepChoice`), so the next session,
  another slk and a restart all start on the mode kept before it.
- *Withdrawn when it no longer stands.* Another mode chosen withdraws
  it, and so does a session this slk did not start that comes to the
  thread, whether slk takes it up or not (`sessionJoined`: one the
  host's welcome names, running or already ended, or one a `started`
  event names).
- *Never a default, and never swapped for another mode.*
  `permission_mode = "bypassPermissions"` in `[claude_code]`, or a kept
  row that names it (slk writes none), is shown in the row as what it
  says, and refuses the start with a sentence that names the key
  (`bypassRefusal`) until the reader chooses a mode for the session in
  the mode's list. It does not fall back to another mode: a reader who
  set the key would get a session in a mode they did not ask for, with
  nothing said. The list marks no mode as chosen there
  (`bypassToChoose`): the page sends no choice of the item marked
  chosen, and Bypass permissions is one of the modes the refusal asks
  the reader to choose from. The picker's foot button then says the
  mode the chip says. A session that comes back in it keeps the
  mark on it, as one that runs does: the mode is the one it started
  in, by his choice.
- *Only in a start or a continue the reader pressed, with the row still
  showing it, or in the resume of a session that already ran in it.*
  The mode goes to the host in the `start` request of `start-session`
  and of `continue-session`, and in the resume of a session that comes
  back ("A session comes back when its thread is opened" above) or
  that stopped and can be continued ("A session starts on his first
  message", below): at his message, which names the row as Continue
  does, and in slk's own continue of a lost turn. The last is the one place the mode reaches
  the host with nobody pressing anything at that moment. The session
  was started in it by his choice, its record holds it for that reason
  alone, its row shows it with the warning, and `AfterLoss` decides
  whether slk continues at all
  (`TestLost_BypassCarriesOnTheSameSession`). A start waits for Slack's
  link to the thread, up to 5 s; when the link comes the start goes out
  only if the row still shows the options the press named
  (`followLinked`, `startChanged`), so a choice made in that wait is
  never ignored: the session does not start in a mode the row no longer
  shows, this one or any other. A running session is never changed to
  it: slk refuses the choice with a sentence, the running session's
  menu leaves the mode out unless it is what runs, and the host refuses
  it in `set` (`START_ONLY`) and never names it as what a set took, so
  an `options` event another slk's set caused cannot carry it. A
  session that runs in it can be changed to another mode.
- *A record holds it only once the session started in it.* Continue
  resumes a session as it ran, and the row of a stopped session that
  ran in it, which is that session's own, says so with the mark and the
  warning. A new session in its place ("Start a new session" in the
  list of actions: "A session he ended has no card", below) does not
  take the mode from the record: its panel shows the mode the thread
  would otherwise have (`shownChoice`), and the new session starts in
  that, with no refusal and no step in between. The part names the two
  apart (`data-choice` and `data-continues` of the stopped session's
  panel are what Continue and his message resume with; `data-choice` of
  the new session's, `[data-new]`, is what a start there names). Chosen on
  the own row of a stopped session, it is held for that session's
  continue alone, shown there with the warning, and used by the
  Continue he then presses or his message that resumes it, never by a
  new session's start; the record takes it when the host
  says that run started (`sessionStarted`). Until then another slk on
  the same cache, and this one after a restart, continue the session in
  the mode it ran in. A `started` event that names another session
  (another slk's start reached the host first, and the host refuses
  this one's) does not store the record slk held for its own launch.
- *The row says what was asked from the press on.* Between Start or
  Continue and the host's first event the running row names the mode
  slk asked for, with the warning.
- *Nothing the host sends sets it.* What claude and the host report
  (`started`, the init and `system/status` lines, `options`) changes
  only what the row shows of a session that already runs. A record
  written from the host's answer to a set (`sessionTook`) never takes
  this mode. A session another slk started in it is recorded as the
  host names it (`RecordOf`): the host's name for a session's mode is
  the one its start request carried, changed only by a set's answer,
  which never holds this mode.

**The command line.** The host adds `--permission-mode
bypassPermissions` and nothing else for it: Claude Code takes that as
the launch flag. Without `--allow-dangerously-skip-permissions` a
session started in another mode cannot be switched to it, which is the
rule above held by Claude Code too.

**Held by** `TestBypass_*` (internal/ui), the `bypass` tests of
`tools/claude-host/test_host.py`, and the "Bypass permissions" rows of
the `session-options` page check, on the fixtures `bypass-picked`,
`bypass-running`, `bypass-stored`, `bypass-next` and `bypass-default`
(config.toml names the mode), which
`playBypassSteps` makes by pressing the same steps on a thread whose
choice is Fable at high effort in fast mode: the widest the model's
button reads, beside the warning. Chrome is on before, during and after
the run.

Rejected: keeping the choice with the thread's other options (the next
session would start on it with no press); `bypassPermissions` as a
`[claude_code]` default (every thread's first session would); a new
session beside a stopped one taking it from the record (a mode chosen
once for one session would carry to another), and refusing that press
until the reader chose a mode (a step the row can spare by showing the
mode the new session starts in); starting every session
with `--allow-dangerously-skip-permissions` so the mode could be set
while it runs (every session could then be switched to it by one
control request, from any slk at the host); a confirm dialog on Start
(the warning beside the button says the same before the press, with no
new layer); the warning only beside the mode (it belongs where the
reader presses; when this was decided a short window also hid the
options row), and the
warning both there and in the card (the same sentence twice); Continue's
warning beside the two buttons (at some widths it sat beside "Start a
new session", which does not start in the mode); the
choice on a stopped session's row written to its record (it would
outlive the slk that took it: Continue would run with it after a
restart and in every slk on the cache, for a session that never ran in
it); a config key or kept row naming it read as no mode set (a refusal
turned into a silent start in another mode).

Not verified against Claude Code itself (no session is run in a check;
the checks use the fake): that `-p` takes the mode with no dialog
recorded before, and what it does when managed settings disable the
mode or it runs as root. Claude Code's documentation says it refuses
the mode in the last two cases; the session would then stop at start
with claude's own words in the card.

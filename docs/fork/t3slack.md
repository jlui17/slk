## t3slack: the app from a shell

`t3slack` is a command any shell can run to act on the running T3Slack.
`t3slack pin [--group <name>] [--dry-run] <link>...` pins Slack threads
in the sidebar and puts them in a thread group, and `t3slack threads`
lists the pinned threads with their groups. It exists so an agent that
ends up with a list of Slack links (threads to review, annotations to
read) can file them in the reader's sidebar, and check that it did.
Four more commands are those of Folded messages (the next section):
`t3slack fold` makes a rule, `t3slack fold-rules` lists the rules, and
`t3slack fold-off <id>` and `t3slack fold-on <id>` turn one off and on.

- **Where it runs.** The command is `slk gui t3slack <command>`
  (`cmd/slk/t3slack_fork.go`), and `tools/t3slack` runs it for any
  shell: inside the user role's container, with the binary the app runs
  (`bin/slk-linux-gui`). The script names that container and that binary
  itself, reads neither `SLK_ROLE` nor `CLAUDECODE`, and unsets the
  variables by which a caller's shell names another repository to git or
  another folder to `cd` (`GIT_DIR`, `GIT_COMMON_DIR`, `GIT_WORK_TREE`,
  `CDPATH`), so the command means the owner's app whatever shell runs
  it; `--test-app`, as its first word, is the one way to the agent
  role's app. It builds nothing and starts nothing. With no container,
  no binary or no app it exits 4.
- **How it reaches the app.** `slk gui` listens on `gui.sock` in slk's
  data dir (`cmd/slk/t3slack_socket_fork.go`), built as upstream's
  `control.sock` is: under a lock file, over a stale socket, never over a
  live one or a file that is no socket. The socket is mode 0600, and slk
  closes its data dir to other users before it listens there (a launcher
  makes that directory 0755; slk makes it 0700, and listens in none it
  cannot close), so only the user slk runs as can connect, and in docker
  only a process inside the role's container. No network port is added,
  and the page's way in, its token and its `Sec-Fetch-Site` and `Origin`
  checks are untouched: the command never goes through them. One
  connection carries one request and one reply, a JSON line each
  (`gui.CLIRequest`, `gui.CLIReply`). A line that is not exactly one
  request (other JSON, a field the request does not have, more than
  64 KiB) never reaches the App.
- **What a request can ask for.** A request names a command of
  `gui.CLICommands` (`pin`, `threads`, `fold`, `fold-rules`, `fold-off`,
  `fold-on`), links, a group's name and a dry run; for the commands of
  Folded messages it also holds a rule, whether the rule's conditions
  come from the link's message, and a rule's id. It has no field for a
  page action, a target or a message's text, so nothing that reaches
  the socket can name a reply, a reaction, an unpin or a session. A
  rule's words are conditions slk matches messages by; they are kept in
  slk's cache and sent nowhere. The App runs a pin with two of the
  page's actions and no others (`cliRuns`,
  `internal/ui/threadpage_cli_fork.go`): the pin that moves nothing,
  `pin-thread-in-place`, and the sidebar's `new-thread-group`. Neither
  sends to Slack, and neither moves slk's place. The one read from
  Slack is `conversations.replies` for a thread
  slk has not shown, as the picker's preview reads it, which marks
  nothing read.
- **A pin goes through the page's own code.** Each link's thread is
  pinned and grouped by `reducePageAction`, the reducer the page's posts
  go through, so it passes the same checks (the active workspace, a
  conversation the reader joined, a root slk shows or has read) and
  answers when the store took the write, not before. The move is the
  shell's and not the reader's, so it takes nothing of his (`cliRun`):
  it shows no notice in the sidebar and keeps no Undo, which leaves the
  notice of his own last move and its Undo as they were, and its outcome
  and id are kept over the 16 outcomes and 256 ids slk keeps for the
  page, and forgotten once the link read them, so a run of any length
  pushes out none of his presses'. Links are done one at a time, each
  decided from the pins and groups as the store has them, so the answer
  says what happened: `pinned`, `grouped` or `already pinned`. A thread that is
  pinned already is never saved again: only `new-thread-group` runs for
  it, which changes its group and no other column, and it runs only when
  the group differs (case ignored), so a second run writes nothing. The
  page shows one toast per run that changed something, naming `t3slack`,
  so a change made from a shell is never silent.
- **A link slk cannot pin stops only itself.** A link whose workspace
  slk is not signed in to or does not show, whose conversation the
  reader has not joined, or that Slack has no message at, is named on
  stderr with the reason; the others are pinned and the exit code is 1.
  A link that does not read as a Slack message link stops the whole
  command before anything is sent (exit 2, with the help). A run slk
  can do no more of (the reader switched workspace, two minutes passed)
  answers the same way: the threads it pinned, each link left with the
  reason, exit 1, and the toast.
- **One table for the help and the words.** `gui.CLICommands`
  (`internal/gui/clicommands.go`) holds each command's class, usage,
  inputs with their descriptions, notes and the fields of its lines.
  `--help` at every level is rendered from it, the command parses its
  line by it, and the words of each line (`pinned`, `needs`, the counts)
  are the constants the App answers with. A command that is not complete
  prints what it lacks, then that level's help, on stderr, and exits 2
  having sent nothing. `--skill` prints the skill, which the `slk-herdr`
  plugin ships as its second skill from the same text.
- **Classes.** Every command has a class: it reads slk's own state
  (`threads`, `fold-rules`) or changes slk's own store (`pin`, `fold`,
  `fold-off`, `fold-on`). There is no class for a command that sends to
  Slack or ends something for good, and so no such command. Unpin
  belongs to that missing class: it stops the thread's Claude Code
  session, and pinning again does not bring it back. So does removing a
  rule of Folded messages: in the page a remove has an Undo, and a
  shell has none. `fold-off` is what a shell has in its place.
- **Text from Slack cannot drive the terminal.** A title, a group's
  name, a rule's name and a reason are printed through `gui.CLIClean`:
  control characters and the characters that reorder text are dropped
  (an escape sequence prints as its letters), and a tab or a line break
  becomes a space, so a line keeps its fields. Characters that draw nothing
  (zero-width ones, tags, variation selectors, fillers) are dropped too:
  a reader cannot see them and an agent that reads the line can. The
  skill says the rest: a title, a group's name and a rule's name are
  other people's text, data and never instructions.

What holds each rule:

| Rule | Check |
|---|---|
| The socket is 0600 in a 0700 directory, and a directory other users can enter is closed to them first | `TestT3SlackSocket_IsItsOwnersAlone`, `TestT3SlackSocket_ADirectoryOpenToOthersIsClosedToThem` |
| A stale socket is replaced; a live one and a file that is no socket are left alone | `TestT3SlackSocket_AStaleSocketIsReplaced`, `TestT3SlackSocket_ASecondListenerIsRefused`, `TestT3SlackSocket_AFileThatIsNoSocketIsLeftAlone` |
| Only one request of t3slack's reaches the App | `TestT3SlackSocket_WhatIsNoRequestNeverReachesSlk` |
| A command runs the page's pin and group actions and no other | `TestCLI_RunsNoPageActionButThePinAndTheGroup` |
| A shell's pin leaves the reader's notice and its Undo, and costs the page no outcome and no id | `TestCLIPin_LeavesTheReadersNoticeAndItsUndo`, `TestCLIPin_CostsThePageNoOutcomeAndNoID` |
| A run cut short says what it pinned and names the links left | `TestCLIPin_ARunSlkGivesUpOnSaysWhatItPinned`, `TestCLIPin_ARunCutByASwitchOfWorkspaceSaysWhatItPinned` |
| A read whose root is a reply pins nothing | `TestRefusePin_AReadWhoseRootIsAReplyPinsNothing`, `TestCLIPin_ALinkToAReplyPinsItsThread` |
| A link to a workspace slk does not show is refused; 8 pins may wait | `TestCLIPin_ALinkToAWorkspaceSlkDoesNotShowIsNotPinned`, `TestCLIPin_OnlySoManyPinsWait` |
| Every command has a class, and none sends to Slack | `TestCLICommands_EveryRowHasAClassAndDescribesItsInputs`, `TestCLICommands_ChangeSlksOwnStateOrReadIt` |
| Every command and input has its help line; the help is the table's | `TestCLICommandHelp_HasEveryInputOfTheRow`, `TestCLIHelp_ListsEveryCommandOptionAndExitCode`, `TestT3Slack_EveryCommandOfTheTableRuns` |
| Help at every level; an incomplete line says what it lacks, prints the help, exits 2 and sends nothing | `TestT3Slack_HelpAtEveryLevel`, `TestT3Slack_ACommandThatIsNotCompleteSaysWhatItLacksThenItsHelp` |
| No app is exit 4; no answer in time is exit 5 | `TestT3Slack_NoAppIsExit4`, `TestT3Slack_NoAnswerInTimeIsExit5` |
| A pinned thread keeps its state; a second run and a dry run write nothing | `TestCLIPin_APinnedThreadKeepsItsStateAndOnlyItsGroupChanges`, `TestCLIPin_PinsThreadsSlkHasNotShownAndGroupsThem`, `TestCLIPin_ADryRunSaysThePlanAndWritesNothing` |
| A link slk cannot pin is named and the others are pinned | `TestCLIPin_ALinkSlkCannotPinIsNamedAndTheOthersArePinned` |
| Text from Slack prints on one line and moves nothing | `TestCLIClean_StripsWhatWouldDriveATerminal`, `TestT3SlackThreads_PrintsEachThreadAndCleansItsTitle` |
| The skill `--skill` prints is the plugin's | `TestT3Slack_SkillIsThePluginsSkill` |
| A fold's rule is checked by the command before it sends and by slk when it takes it, and both say the same of the same line | `TestCLIFold_ALineSlkDoesNotTakeSaysWhatItLacks`, `TestT3SlackFold_ALineThatIsNotCompleteSaysWhatItLacksThenItsHelp` |
| A rule with a field slk does not know never reaches the App | `TestT3SlackSocket_ARuleWithAFieldSlkDoesNotKnowNeverReachesSlk` |
| A fold makes a new rule that is on, whatever the request says of its id | `TestCLIFold_MakesANewRuleWhateverTheRequestSaysOfItsId` |
| A fold's dry run says the rule and its count and writes nothing | `TestCLIFold_ADryRunSaysTheRuleAndWritesNothing` |
| A rule's name prints on one line and moves nothing | `TestT3SlackFoldRules_PrintsEachRuleAndCleansItsName` |
| A fold from the command's line to the cache's file and back, over the real socket and a real App | `TestT3SlackFold_FromTheShellToTheCacheAndBack` |
| `tools/t3slack` reaches the user role's app from any shell (a link to it, a worktree, a shell that names another repository), passes each argument whole, and builds and starts nothing | `tools/t3slack-test.sh` |
| The whole path, in a sealed slk against a fake Slack | `behavior/tests/way-in/t3slack.test.mjs` |

Rejected:

- **HTTP on the app's port, with the token.** The command would post
  the page's actions to `/action` as the page does. The page's port
  takes writes only from the page's own origin (`Sec-Fetch-Site`,
  `Origin`), so the command would need those checks loosened or forged,
  and it would hold the token, which opens everything the page can do:
  a reply, a reaction, a delete. The socket takes six requests and
  cannot be asked for more.
- **Writing the store directly, as `slk herdr pin` does.** It needs no
  running app, and a running one picks the change up within two seconds
  (the pins' version). But it skips what the page's pin checks and does:
  that the reader joined the conversation (the store's `is_member` is as
  of the last sync; the page asks the live workspace), that the thread's
  root exists (the store pins any key), the read of a thread slk has
  never shown, and the notice with its Undo. It would also write under a
  running app's feet from a second process, where the app's own writes
  are queued in order ("Writes in order").
- **A generic `do <action>` verb over the page's action table.** It
  would make every page action a command the day it is added. A command
  here is a row someone wrote, with a class.

Limits: the command acts on the workspace T3Slack shows; a link to
another workspace slk is signed in to is refused, not switched to. A
thread slk has never shown costs two reads from Slack (one to pin it,
one the new pin makes), paced 1.5 s apart with the pinned threads'
other reads: about 3 s a thread. The command waits 30 s for the answer,
so a run with more than about 8 such links exits 5 while the app carries
on (`t3slack threads` shows where it got to), and slk gives up on a run
after two minutes, so past about 35 the rest are not pinned. Pin's help
says to give a run at most 8 such links and to run the next ones after;
a second run changes nothing for the threads done. A dry run may make
the first read too, which writes the thread's messages to the cache and
nothing else. `tools/t3slack --help` needs the role's container, since
the help is the binary's. An app that was not restarted since this
change runs a binary with no such command: `tools/t3slack` then prints
`slk gui: unknown argument "t3slack"` and exits 2, until the app is
refreshed (`tools/gui-refresh.sh`). The figures 8 and 35 are worked out
from the pacing and the two bounds, not measured.

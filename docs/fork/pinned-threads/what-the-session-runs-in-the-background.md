### What the session runs in the background (T3 Code's background work)

A session that left a command running, or waits on three agents, looked
idle between turns. The panel now says what runs there, where T3 Code
says it and in its form: **one quiet line at the transcript's end, above
the box**.

- **The line is a rank under "Working"**: grey, regular weight, nothing
  turning. "Working" stays the one blue, turning thing in the panel. The
  line shows only while the session runs and something runs in the
  background, and goes when the last task ends.
- **It has the transcript's own shape, and no other.** Its work's icon
  where a tool call's line has its icon, then the words, and on a line
  that opens the chevron at the line's end, as every line of the
  transcript that opens has it. A line of more than one wears the icon
  of the kind it counts first. The words start at one x in every form,
  under the gap the turn's "Worked for" has above it.
- **One task** is on the line by its name: "Running in the background:
  npm run dev", with "11 min ago" at the line's right end (the footer's
  age without its "started": the name has that room). The line does
  not count it. A task that is not a command has its kind
  before its name: "Running in the background: agent Write the cache
  tests" (likewise monitor, task).
- **A name is in the line's own face and ink**, whatever its kind
  (`sp-task`), as what a tool call acts on is: on the line, in the rows
  under it and on the line of work that ended, with its own spaces
  between its words and whole in its title. A command in the code face
  read as the loudest thing on a quiet line.
- **The name comes before the time.** When both do not fit, the time
  goes from the shut line and the name has the line to its end; the name
  is cut only when it still does not fit. The page finds this by
  measuring the line with both on it (session.js, `fitWork`), after each
  draw and each change of width, and marks which of the two it is.
- **A cut name ends at its last character that fits**, as a tool
  call's line does.
- **A line that hides its time opens in place**, the words where they
  were. When the name fits the line alone, it stays on its one line and
  the time is on the next line, at the name's start. When the name is
  cut, it wraps whole under its own start and the time is at the end of
  its first line (it stands before the name in the markup and floats, so
  the name's later lines have the whole width). Where the name's first
  word and the time do not fit one line, the time is on the line after
  the name instead, at the name's start; a float there would stand alone
  above the name.
- **Too little room beside the words puts the opened name under them.**
  When the room beside the line's words holds fewer than 28 of the
  name's characters (the panel beside the thread in a window about 1100
  wide holds 14 to 19), the opened name has its own lines under the
  words, from the words' start to the line's end, and the time is on the
  line after it at the same x. The same for an opened end. Beside
  the words the name was a tower of a dozen short lines there. 28 is
  under what the panel holds at 1440 and at 760 wide (34 and up), so
  those keep the name beside the words. `fitWork` measures the room and
  the name's characters; no width is written down.
- **More than one** are counted on the one line, as a run's row counts
  its calls: the first two kinds in a fixed order and how many others,
  "Running in the background: 3 commands, 2 agents and 4 others" (any
  other kind is a task), with every kind in the line's title, and fold
  under the line. The line never wraps, and no count on it is cut:
  slk gives the forms it may say, the longest first
  (`sessionWorkCount`, in the line's `data-forms`), and the page says
  the first that fits the line whole (`fitForms`, as for a run's row):
  two kinds and the others; one kind and the
  others, "3 commands and 6 others"; how many in all, "9 tasks" (Claude
  Code's own word for whatever runs in the background), which is what
  the panel beside the thread in a window 1100 wide holds. Work of one
  kind is counted by that kind alone ("9 commands"). Only the last form
  can end in an ellipsis. The shortest form was the bare number, and
  "Running in the background: 64" did not say 64 of what. Before, the line was cut where the
  room ended, inside a clause ("22 commands, 14 …"); and before that it
  named every kind and wrapped to a second line in the narrowest panel,
  the one header of the transcript that did. The others are "others"
  here and "performed 4 other actions" in a run's row: this line lists
  things, that row says acts, and each ends its own list.
- **A row** is a tool call's line (`sessionWorkRowHTML`): Command,
  Agent, Monitor or Task, what it is on that one line, cut at the row's
  end and whole in its title, and when it started at the row's end.
  Rows follow the line's order, the oldest first in a kind. A row names
  its work's kind where a call's line has a verb: it is a thing that
  runs, which the line above it counted by that kind, and no act that
  is done. A row whose name is cut has the chevron and opens in place,
  its name wrapped whole (`fitCalls`): the time keeps its place at the
  first line's end, the name wraps around it, and its other lines run
  under the time to the row's end, as an opened call's lines do (the
  time stands before the name in the markup and floats, as the one
  task's does on the line). Before, the name wrapped in the column
  between its start and the times, six short lines for an agent's task
  in the narrowest panel. A row that opens nothing keeps
  the chevron's place empty, so the rows' times end in one column;
  its fold is keyed by the work's id, so the row the reader opened is
  the one that stays open as other work ends. Rows that wrapped their
  names while shut made the list a block of text taller than the
  transcript's view in the narrowest panel.
- **An opened name wraps between its words only**, on the line and on
  an end. Each word is its own span (`sessionWorkWhatHTML`), an inline
  block where the name wraps, since a browser left to itself breaks a
  command after a hyphen or a slash ("--line-" / "buffered"). A word
  wider than the line breaks where it must, and what follows it starts
  a new line.
- **`r` shows what the line folds**: it opens it and brings it into view
  from anywhere in the transcript (its line at the top of the view when
  the list is taller than the view), and folds it when its line was in
  view and open. A click on the line opens and folds it; `o` leaves it
  alone.
- **An end is a line of the transcript** that starts the turn Claude
  Code reports it in: "Background command finished:", "Background agent
  failed:", "Background monitor stopped:", then what it was, the colon
  as the background line has one. It has the same shape, so its
  words start where the background line's do: its work's icon in the
  icon's slot, and an end whose name the line cuts is a fold: it has
  the chevron at its end, and a click or `o` opens it to the name whole
  under its own start. The page finds this by measuring, as for one
  task (`fitWork`); the fold is keyed by the item's place in the
  transcript.
- **A failed end has one mark**: the failure's triangle at the start of
  its words, with the words and their colon in amber and bold, as a
  failed tool call has the triangle beside its word. It is the same
  whether the name fits or is cut, and the slot's mark is grey on every
  end. Before, the triangle stood in the slot, and a cut end, whose slot
  the chevron then took, had an amber chevron instead: failed lines in
  one transcript carried two marks, and the chevron, which says "opens",
  carried the failure's colour.
- **An opened line's first line stays in view.** A line of background
  work opened by `r`, a click or `o` with the transcript at its end
  keeps the transcript there, unless its first line would then be above
  the view: that line goes to the view's top, and the transcript stops
  keeping to its end, so the next draw does not push the line out.
  Folding it brings the transcript back to its end (`turnWork`).
- **"Running in the background: not known, slk missed lines"** when the
  host dropped lines slk never saw. Its icon is a question mark in a
  circle, where the tool icon would read as one running command. It
  stays until Claude Code next sends the whole set. The reason stays on
  the line: the transcript's own "N lines while slk was away are not
  shown." scrolls away with the next turn while the line can stay.
- **Each kind of work has its own icon** (`sessionWorkIcon`), on its
  line, on its row in the list and on its end: the tool calls' prompt
  for a command, Claude's mark, the one in the panel's head, for an
  agent, a pulse for a monitor, a box for a task. The transcript's own
  call that started an agent or a monitor wears the same
  (`sessionToolIcon`): an agent's row looks as the transcript's own
  Agent call does, in its mark, its size, its grey and its place.
  Before, a monitor and a task wore the prompt too, and a list under
  "3 commands, 2 agents and 4 others" read as seven commands; the
  prompt also stood beside an agent's task, text that says it is no
  command. A fold of calls
  wears the icon of the kind it says first, so "Started 2 agents" wears
  Claude's mark too. Rejected: Claude's mark on the work and
  the prompt on the call, where the same "Agent Review the cache code"
  stands twice, a few lines apart, under two marks; and no mark at
  all, which leaves a hole in the list's column of icons.
- **The session's text is text only.** A command or description is its
  first line, cut to 160 characters and escaped; it is never a tag, an
  attribute, a selector or an address. slk tracks 64 tasks a session.

Only background work is here. A command or an agent the turn itself
waits for is its tool call's line, as before.

**Where the facts come from.** Claude Code writes `system` lines about
its tasks, and the host passes every line on unchanged:

- `background_tasks_changed` carries `tasks`, the whole set of what
  runs in the background, at every change of membership (Claude Code
  2.1.203 and later). From 2.1.355 an entry has its `start_time`.
- `task_started` names one task: `task_id`, `tool_use_id`, `task_type`,
  `description`, `is_backgrounded`.
- `task_updated` (`patch.status`: completed, failed, killed) and
  `task_notification` (`status`: completed, failed, stopped) end one.

The kind is the `task_type`: `local_bash` is a command, or a monitor
when the Monitor tool started it; `local_agent`, `remote_agent` and
`in_process_teammate` are agents; `monitor_mcp` and `monitor_ws` are
monitors; anything else is a task. A task
marked `ambient` never shows. What it is comes from the tool call's own
line when slk has it, else from `description`.

These shapes, and their order, are read from T3 Code's recorded
transcripts of real sessions (Claude Code 2.1.111 to 2.1.282), the
Agent SDK's reference, and two sessions of Claude Code 2.1.355 run
through slk's host (`testdata/real-background.jsonl` and
`real-interrupted.jsonl`: every line in its order, a task line whole,
any other cut to the fields slk reads, the folder and the session's id
replaced). The two sessions show:

- A command sent to the background: the set names it, then
  `task_started` with `is_backgrounded: true`, then the tool's result.
- Its end: `task_updated`, `task_notification`, then the set without
  it. The fake's recordings play 2.1.281's order, the set first. The
  first end line writes the end and forgets the task, so either order
  reads the same.
- An interrupt while the turn waits for a second command: that command
  started with `is_backgrounded: false` and is in no set; its
  `task_notification` says `stopped`, no set comes, and the background
  command runs on to its own end.

**No recording holds a failed task**: `failed` is from the
documentation alone. Agents and monitors are in T3 Code's recordings
only, not in the two sessions.

**It cannot say "running" forever.** `workLine`
(`internal/claudesession/work.go`) replaces what it held with every
set, so the next change corrects an end that was lost. Beyond that:

- The host counts the lines it dropped (`lost`). With any lost, slk
  forgets what it held and says "not known" until the next set.
- A new process, the process's exit and a stopped session show none:
  background work ends with its process.
- A session slk lost (one that comes back, asleep or halted) shows none
  on this line either, and never "not known": its process is gone, and
  what it ran is on the line where slk lost it ("What a lost session
  ran in the background"). "Not known" is only for a session that runs
  on and whose lines slk missed. Continuing it starts a new process,
  which shows what Claude Code then says it runs.
- A task the set stops listing no longer shows, even before its end
  line comes.
- The start time is the set's `start_time` for the task where it has
  one (2.1.355; a time ahead of slk's clock is now), else the moment
  slk saw the task start. Without the field, a task slk first hears of
  in a replay, or in the first set after lost lines, has no time rather
  than a wrong one.

What remains: Claude Code itself failing to send a set or an end. A
version before 2.1.203 sends no sets, so slk then goes by the starts
that say `is_backgrounded` and their ends, and after lost lines "not
known" stays until the process ends.

The work is kept with the session's items (`EncodeItems`), so a
restarted slk shows it again and the host's replay ends what ended
meanwhile.

Not shown, and why:

- **A way to stop a task.** The stream has one (the SDK's
  `Query.stopTask`, the control request `stop_task`); T3 Code's Stop
  interrupts the whole thread instead. Left for the reader to decide: it
  needs a host request and the control frame's shape from a real
  session.
- **A subagent's progress and a command's live output.** `task_progress`
  is not read. An agent's messages still show in the transcript, as
  before.
- **"Waiting" beside "Running".** T3 Code says it for work its own MCP
  tool marked as awaited; the stream has no such mark.
- **Ticking seconds.** The age is in the footer's words ("11 min ago")
  and moves each minute.
- **The word "command" before one command.** A command reads as one;
  an agent's, a monitor's or a task's name does not say what it is, so
  those have their kind before it.
- **A count in the sidebar**, pull request watches, scheduled wakeups
  and the thread's goal: T3 Code's own, not in Claude Code's stream.

Rejected:

- **Tracking foreground agents and commands too.** They are already
  the turn's tool lines, and they are in no set, so a lost end would
  have nothing to correct it.
- **Pairing starts with ends alone.** One lost end shows a task as
  running until the process ends, which is the failure this design
  exists to avoid. They are the fallback only where no set comes.
- **Asking Claude Code for the set at a reconnect** (a repeated
  `initialize` is answered with one). It would make the host speak for
  the client, and "not known" until the next change is honest and
  costs nothing.
- **A dialog for the details**, as T3 Code has: the panel's folds
  already do it, with a key.

Checks: `internal/claudesession`'s `TestWork_*`, `internal/gui`'s
`TestSessionWork*`, `internal/ui`'s `TestSessionWorkFixtures_ShowTheirStates`,
`TestRestart_TheBackgroundWorkComesBackAndTheReplayEndsWhatEnded` and
`TestHostBack_WithLinesLostTheBackgroundWorkIsNotKnown`; the host's
`test_background_work_*` and `test_a_client_back_in_the_middle_*` on the
fake claude's `run in background`, `background fails`, `two agents` and
`work in background`; `session-work.mjs` (one, several, counts, names,
its shape against the transcript's own lines, the name before the
time, where a name is cut, the line that opens in place for its time and
for its name, no start time, every age, counts wider than the panel, the
fold by click and `r` and from out of view, a task ending with the list
open and with it shut, the last task ending with its line open, the
rows' order, each one line and a cut one opened, the ends, their colon and their
shapes, baseline and gaps, an end that opens and stays in view through a
redraw, which fold `o` opens with an end below tool calls and with tool
calls below an end, failed in words and by an amber mark for a command,
an agent and a monitor, not known and its icon, both keys under All
keys, a hostile command as text, nine tasks at 760 wide, and in the
narrowest panel the opened name and end under their words).

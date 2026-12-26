### The session panel's tool calls (T3 Code's work groups)

The panel reads as T3 Code's chat timeline does: the reader's prompt as
a bubble, the assistant's text open, and each tool call one quiet line.
What a turn does shows as it comes, and nothing above the transcript's
end moves while it does.

- **A call is one line**, 20 px at every width: an icon for what it
  does (a prompt for a command, an eye for a read, a pen for an edit, a
  glass for a search, a globe for the web, a list for the to-dos,
  Claude's mark for an agent, a pulse for a monitor, a wrench for the
  rest), a verb in the
  past ("Ran", "Read", "Edited", "Searched", "Ran an agent:"), then
  what it acts on in the line's own face and ink, cut at the line's end
  with an ellipsis and whole in its title. No bold name, no code face,
  no ground: the verb is never the part that is cut. A file under the
  session's folder is named from that folder; a search says what it
  looks for ("Searched func Hit in internal"). The icon keeps its place
  at the line's start on every line, whether the line opens or not, as
  in T3 Code: a line is read by its icon first.
- **A line that opens has a chevron at its end**, after its words:
  shown under the pointer, under the keys' focus and while the line is
  open, turned down then, and always where there is no pointer to hover
  with. It has its room on the line while it is out of sight, so the
  words do not move when it shows. A line that opens nothing has none.
  A run's row has the same chevron (T3 Code's group header has none),
  so one rule says "this opens" on every line of the panel.
- **The focus ring has one shape.** A line's box reaches 4 px past its
  icon at the left and 6 px past its last word at the right, outside the
  column the words stand in, on a run's row and on a call alike: no
  letter touches the ring, and a line keeps the column's whole width for
  its words.
- **One line says what runs now.** While a turn works, the transcript's
  last line is its newest call in the present under the one arc that
  turns ("Running go test ./internal/cache/"), held until the session's
  next line comes, as T3 Code holds it; with no call, or after one that
  failed, it says "Thinking". While the turn waits on an ask it says
  "Wants to run …", with nothing turning. The call takes that line's
  place when it is done, so nothing moves.
- **A run** is two or more finished calls with nothing else between
  them, folded under one row that says two of its kinds and how many
  other actions ("Edited 1 file, ran 2 commands and performed 4 other
  actions"); every kind is counted in its title, the kinds in the order
  they came, as the row says its two. The two are chosen as
  T3 Code chooses them (`sessionToolSummary`): what changes something
  (a command, an edit, an agent) before what reads or searches, a tool
  without words last, then whichever came first; they are said in the
  order they came, and the row wears the icon of the one it says first.
  The row is one line and no clause on it is cut: slk gives the forms
  it may say, the longest first and each shorter than the one before
  (`sessionFormsHTML`, in the row's `data-forms`), and the page says
  the first that fits the row whole (`fitForms`, after each draw and
  each change of width): the sentence; the first kind and the other
  actions, "Edited 1 file and performed 6 other actions"; the actions
  counted, "Performed 7 actions". Only the last can end in an ellipsis.
  Before, the row was cut where its room ended ("Ran 2 commands,
  started 1 agent and perform…" in the narrowest panel), and its title
  listed the kinds in the table's order, reads first, beside a row that
  said them as they came.
  The row comes with the run's second call and counts on in place. One
  call stays its own line. Read, Edit/MultiEdit, Write and NotebookEdit
  count distinct files; a tool without words, an MCP tool among them,
  is "other", never dropped.
- **What needs the reader never folds.** The ask's card is in the dock;
  an answer or an error ends a run; a failed call shows on its line and
  on its folded row as a triangle and "failed" ("N failed" on the row).
  His answer to an ask is a line in a call's shape: his mark, "Allowed:"
  or "Denied:", then what was asked as the ask's line said it ("run git
  push origin fix-cache") and, after a denial, his words. It stands
  before the call it answered (`sessionAnswersFirst`; the transcript has
  it after): "Allowed: run git push" takes the place of the line that
  asked, and the push runs under it. A call he denied has no line: his
  answer says what did not run. The call an answer belongs to is the
  nearest one before it in its turn with its tool and what it acts on,
  not the item before it: one message can make several calls, and the
  later ones wait behind the one that asks.
- **The line that waits is the ask's own.** While an ask is open the
  transcript's last line says what the ask wants ("Wants to edit
  a.go"), worded from the ask and not from the transcript's last call,
  which may be another (the same message's next call, another agent's).
  The call the ask is about and the calls straight after it have not
  run and have no line (`sessionAskedAt`). Before, a message that
  edited a.go and then b.go drew "Edited a.go" as done and "Wants to
  edit b.go" while the card asked about a.go.
- **His interrupt is no failure.** Claude Code reports the call it
  stops at an interrupt with an error for its result. The transcript
  keeps such a call as stopped (`Item.Stopped`, set at the turn's
  interrupted end for the failed calls at its end), and its line says
  "Stopped sleep 6" in the line's own ink, with no triangle, as T3 Code
  says "Stopped" of a command; a tool that is no command says "Stopped
  reading …" and the like. A call that failed by itself keeps its
  failure when the turn is interrupted later: one Claude had gone on
  from (a line of its own came after the call's result, a thought with
  no words too), and every call of a turn whose end claude does not put
  down to aborted calls (the result's `terminal_reason` is another than
  `aborted_tools`, which an interrupt during a call has in
  `testdata/real-interrupted.jsonl`). A limit: a claude that gives no
  `terminal_reason`, interrupted after a command failed and before its
  next line came, says nothing that tells that failure from a stopped
  call, and the command reads "Stopped". A to-do update the interrupt
  stopped is its turn's tasks row all the same.
- **A line opens in place**: its words wrap to what it acts on, whole,
  said once, broken between words only (each word is a span, an inline
  block on the open line; a browser left to itself breaks a command
  inside a flag, "-race -" / "count=1"). A command that is more than
  its one line (`Item.Whole`, kept when its line cuts it, 2,000
  characters) is there whole in that line's place, with its own line
  ends. Under the open line is what the call holds past it: its output
  (Bash's tool_result text, its first 40 lines and 4,000 characters;
  text, never Markdown), an edit's lines (a line diff of Edit's old and
  new text, MultiEdit's edits, or Write's content: 60 lines, sides past
  300 lines not compared) with its counts on the line (+2 −1, blue and
  amber, each with its sign), the to-do list. A call that holds nothing
  more opens only when the page finds its line cut (session.js,
  `fitCalls`, measured without the chevron's room).
  Only the newest 200 items keep what they hold
  (`claudesession.maxRichItems`).
- **A turn has one tasks row** (`sessionTasksOf`): "Tasks 2/5" and the
  step in progress, standing where the turn's first to-do update
  (TodoWrite) came and saying the list as its last update left it. It
  opens to the list (a check done, an arc in progress, a ring to do; 50
  entries of 200 characters). It is a status: the one line of the
  transcript whose words a later line of the session rewrites. No
  update is a line of its own, none is under a run's row, no row counts
  one, and the row ends the run before it. An update that runs is in
  the row at once, and the line of what runs now says "Thinking".
- **Folds are the page's own.** Each is a `<details>` (no script needed
  to open it) keyed in `data-fold` by its first item's place in the
  whole transcript, which earlier items dropping does not move.
  session.js keeps the folds the reader opened, by thread and key, and
  opens them again on every redraw before the transcript keeps to its
  end; a run's row is open while a line under it is, so a line he
  opened stays open, in place, when the next call folds it under a row.
  A click on a row opens it; `o`, with the keys in the panel, opens or
  folds the newest fold in view. What lies under a shut fold has a box
  where it would lie (the browser lays it out when asked): `o` and the
  transcript's top edge count only what `checkVisibility` says shows.
  The press rule is the page's: a press on a row that opening a fold
  just moved is refused.

A code block's Copy (in the Markdown, a text's first 100 blocks) puts
its code on the clipboard with `slk.copy`, inside the reader's press.

Judged and rejected (three judges on the replay's pictures): the
chevron in the icon's place on a line that opens, which took the kind
off just the lines worth opening; the opened line's words said again,
whole, under the cut line; a to-do update as a line at each update,
counted in a run's row as "1 other call" while it ran in a row and a
line of its own at the turn's end; a run's row naming its two largest
counts, so a turn that read ten files and pushed said nothing of the
push; "Ran sleep 6 ▲ failed" for a command his own interrupt stopped;
his answer under the run it allowed.

Measured and rejected: a call as a bold tool name and its command in
the code face (the answer's line had the same), with its output and
changes as fold lines under it, the
newest call a line of its own above a "Working" line, a run's row
counting every kind, and the to-do list a card at its newest update.
Replayed line by line on the fake's `work in steps`, lines above the
end moved 45 px when a call joined a run and 157 px when a second
to-do update moved the card and merged two runs, and a long command
took three lines in the narrowest panel.

Not built, for want of a field the transcript does not keep: thinking
(the stream's `thinking` blocks), a command's exit code (Bash's result
carries only `is_error`), file reads' excerpts.

Checks: `internal/gui`'s `TestSessionGroups_*` and `TestSessionCalls_*`,
`internal/claudesession`'s `TestTranscript_ToolFacts*` and
`TestToolLine_*`; `session-stream.mjs` replays `work in steps` one line
of the session's at a time (29 frames: no line above the end moves or
changes height, what follows a running call stands where it stood, one
arc turns, the turn's one tasks row and its place, his answer before
the call it allowed, a line he opened stays open when it is folded
under a row, one line per call at 1440, 1100 and 760, the title, the
icon on every line and the chevron at a line's end, a command opened
in place and said once, a stopped call); `session-groups.mjs` (a run's
counts, the tasks row between two runs, the ask, the failure, click
and `o`, `o` under a shut row, open state across redraws, the press
rule).

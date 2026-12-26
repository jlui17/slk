## Running the page checks at once

Running the page checks at once (`tools/page-test.sh --fast`,
`--area NAME`, `--gate`, `--all`, `--lanes N NAME…`;
`tools/page-test-run.mjs`):

- **A check says when it runs.** A line in its file
  (`// page-test: gate areas=composer`, `tools/page-test-tiers.mjs`) names
  its tier and areas, and the runner reads them from the folder. Lists in
  three files did that before, and every new check edited two of them:
  98 of 600 file edits in the last 300 commits were to those lists, each
  one a merge conflict between two branches that added a check.
- **Four tiers.** `--fast` (about 3
  minutes) on every round of work: static, wire and the checks that
  guard a send or act the reader did not make, a press on what he had
  not seen, a lost draft, his keys writing where slk moved them, and
  the Claude Code session's allow and deny. `--area NAME`
  (`tools/page-test-areas.txt`) once before asking for review, for each
  area the change touched: `sidebar` (pinned threads, the channel list,
  the Inbox), `session` (the Claude Code panel), `composer` (the box and
  every act that sends), `thread` (the columns, reading and scrolling),
  `hold-press` (the gate, the press and still rules), `look`
  (themes, looks, sizes), `keyline` (the key line's hints at each width
  and the name in front of them), `server` (the stub's wire and the
  stream).
  Every check is in at least one area (static.mjs). `--gate`
  is what a landing's gate chooses from; `--all` runs on main after
  landings (`tools/page-test-full-pass.sh`).
- **A landing's gate guards the reader, the full pass guards the rest.**
  The gate (`tools/gate.sh`) runs the tools' tests, go-check and the page
  checks side by side. A check says `gate` only if a miss would send or act when he did not mean it, lose
  what he typed or a session, break the page as a whole, or break a rule
  of CLAUDE.md, and only if it is short and passes on a loaded machine.
  How a thing looks, a motion's curve and a timing margin are not in it:
  such a fault can reach main, and the full pass finds it there and names
  the commits since the check last passed. The gate ran the 125
  per-commit checks before, and took about 23 minutes at the median.
- **A landing runs the gate's checks its change reaches.** The
  gate runs `--changed refs/heads/main`: static, which reads the
  whole tree, and of the gate's list each check that reaches a file
  the landing changed, as the lists tool says (a page asset reaches
  every check, and lib.mjs lists internal/gui, so a Go file there does
  too). A renamed file counts by its old name and its new one. A change
  to the runner, page-test.sh, the list, the lists tool or a fixture
  runs the whole list: the lists tool sees a fixture read only in the
  forms it knows (`fixture()`, a path join, or a wrapper of them called
  with the fixture's folders as its first strings), and every change to
  a fixture so far also changed the page. To the lists tool every
  fixture reaches every check: lib.mjs's `fixture()` joins its
  arguments below `fixture/`, which the tool takes as naming each file
  there, and every check imports lib.mjs. So the reads guard (next)
  checks nothing about fixture reads, and `page-test-lists.mjs RUN
  KNOWN` on a fixture change wants every check run or known to fail.
  Kept so: it costs only a fixture change, and errs toward running
  more. A check outside the list whose own file changed runs too, unless
  its last run on this machine took 60 s or more: a line then says it did
  not. A line says how many it chose. Of the last 60
  landings on main, 22 would have run the whole list and 38 static and
  at most a few checks (1.7 on average), where each ran the whole list,
  about 30 minutes on a busy machine.
- **Every run checks the choice against what the checks read.** The
  runner starts each check with `tools/page-test-reads.mjs`, which
  records each file of the repository it reads, and asks the lists tool
  (`--unseen`) whether it sees the check reach every one: a read it does
  not see fails the run, naming the check and the file, until the lists
  tool is taught that form. static's reads are not checked: it reads the
  whole tree, and every landing runs it. A check that passes and leaves
  no record of its reads fails the run too. The preload records
  `readFile`, `readFileSync`, `createReadStream` and `open` (sync,
  callback and promise), by a path as a string, a URL or a Buffer; a
  child process or a worker reads where it does not, so static.mjs lets
  no file of tools/pagetest start one but lib.mjs (Chrome), static.mjs,
  slots-test.mjs and chrome-leaves-no-folder.mjs. What can still pass a
  gate: a check that reads a changed file in a form the lists tool does
  not see, when no run since the read was written has run that check; a
  check that reads by a call the preload does not record (an fs call
  other than those, a native module) or through one of those four
  files' child processes; and a check that
  fails on main itself, which no longer fails a landing that does not
  reach it. `tools/page-test-full-pass.sh` runs the whole list, its
  checks that run alone too, once on main's newest commit, in a
  worktree of its own and one at a time, and adds a line to
  `slk-full-pass/passes.tsv` in the git folder; a commit it passed or
  failed on is not run again, one it could not run is. land.sh says in
  one line when the newest full pass recorded failed, and lands anyway:
  stopping every landing for it was the old cost. Rejected: naming each
  landing's checks by hand in its gate, which the gates did beside the
  whole list and which nothing checks against what the change reaches;
  and one more check picked at random in each gate, which
  would fail landings for what they did not change.
- **One guard per class of fault, not one walk per combination.** A
  check keeps a cell where breaking its rule in page.js on purpose
  fails that cell, not every layer crossed with every target. The press
  checks press with the mouse: a finger runs only when asked
  (`press-commit`: `PC_INPUTS=mouse|finger`, and `PC_LAYERS=all` for
  every layer rather than one of each kind; `press-still`: `PA_INPUTS`;
  `press-under-blur`: `PB_FINGER=1`).
- **Lanes, longest first, under a cap for the whole machine.** A check
  spends most of its time in its own waits: on 8 to 11 lanes the
  machine's CPU was 20 to 55% busy, and 12 checks took 140 s where one
  after another they take about 585 s. A lane starts a check a second
  after the last start, and no more than 16 page checks run on the
  machine, anyone's (the queue of slots, next), so several checkouts'
  runs share the machine instead of each picking lanes as if alone.
  Default 8 lanes.
- **A landing's gate stops at the first check that fails for good.** Of
  105 gates in two days 31 failed, 26 of them on a page check, often one
  of a few seconds, and each still ran every other check first: the news
  came mostly after 15 minutes or more, once after 84. In a landing's gate static goes first,
  then the checks that took under 60 s last time (those whose own file
  the landing changes before the others, the shortest first), then the
  rest, longest first. A check that fails on the lanes has its alone run
  at once, by the same rules as ever (a quiet slot, the real clock, one
  run more when the slot was not quiet), and no other check starts until
  it is over; those running go on. If it passes, the lanes go on. If it
  fails, the run ends: the checks still running are stopped, and the last
  lines name the check, count the ones with no result and list them.
  Nothing lands that did not before. What is lost is the news of a second
  fault, which `--keep-going` gives: it runs every check, in the old
  order. The danger is a run that stops and passes, so one place, as the
  process exits, answers for every check: with one that has not passed
  the runner never exits 0, whether it ended by itself, on a signal, on
  an exception or by an exit nobody meant (`page-test-run-test.sh` breaks
  a copy of the runner to hold that). Replayed on those gates from the
  times on record, the limit of 60 s costs 11,500 s less than today's
  order; 20 s, 11,250 s less; 130 s, 9,800 s less, as the long checks
  then start late in every gate that passes; stopping in the old order,
  7,150 s less. A plain `tools/page-test.sh NAME` in a gate, which runs
  its checks one after another, does not stop early. What it costs a
  gate that passes: the alone run of a check with a timing failure asks
  for a quiet slot while up to 7 of the run's own checks hold one, so it
  can wait up to 60 s first in line, then runs beside them; if it fails
  there too, its third run waits until they are done, and no lane starts
  a check meanwhile. Such a failure used to cost its alone run at the
  end, with nothing else waiting. Not measured yet: the first gates with
  a timing failure after this landed will say (their run's line gives
  the waits for a slot).
- **One queue of slots for every page check on the machine**
  (`tools/pagetest/slots.mjs`). A check's Chrome starts only once its
  process holds one of 16 slots (`lib.mjs`, `browser()`), so the runner's
  lanes, `tools/page-test.sh NAME` and `node NAME.mjs` are all held to
  the cap, from every checkout, and served in the order they asked. The
  slots are files under `$HOME/.cache/slk-sandbox/page-test-slots`
  (`held/`, and a waiter's ticket in `queue/`), each named for its
  process: a slot goes back when its process exits, and a killed
  process's files are removed by the next taker to look, within 200 ms.
  Only the waiter with the lowest ticket takes a slot, so nothing needs
  a lock; a waiter picks its ticket's number while a file in `choosing/`
  says so, or a ticket written late with a lower number would come up
  after another waiter had seen itself first. A landing's checks go
  ahead of every check that waits: `tools/land.sh` sets
  `PAGE_TEST_LANDING=1` for its gate and nothing else may
  (`slots-test.mjs`), and their tickets count up from 1, under every
  other ticket, whose number is a time, so a waiter that runs an older
  copy of `slots.mjs` lets them by too (measured: 6 of them, asked
  behind 24 such waiters, were the next 6 served). Such a ticket is the
  one kind written below a ticket already there, so the waiter that was
  first may be taking a slot at that moment: a landing's check counts it
  as holding one and takes a slot when two are free, for 3 s after its
  ticket is written (`TAKING_MS`), and the last free one after that: a
  waiter's look at the queue and its write of its slot are a few file
  operations, so one that looked before the ticket was there has taken
  its slot by then. Counted for as long as anyone waited, which here is
  always, one slot stood empty whenever a landing's check was first: in
  114 of 208 samples 15 s apart, in an hour with landings running, 15
  were held with checks waiting. A landing's check that finds one slot
  free within the 3 s leaves it empty until they end. Each waiter
  stalled between those operations for longer than 3 s takes one slot
  beyond the cap, for one check, so two stalled at once take two; a
  waiter's look to its write took at most 25 ms in 600 takes at a load
  of 10 to 13. The cap is not a ceiling without this either: a quiet
  waiter whose minute ran out takes its slot with up to 15 others
  held, and a waiter passing it at that moment makes 17. It counts that
  waiter, but not as a quiet
  one, which would hold a landing to 3 slots for as long as a quiet
  waiter is first of the others (5 of 36 waiters were quiet when
  measured), so a quiet check that was taking its slot at that moment
  can run with one more beside it. A landing's quiet check counts that
  waiter toward the cap and, for the same reason, not toward the 3: it
  takes its slot with 3 others held, as any quiet waiter does. Counted
  there it took one only with 2, and three long checks of builders
  (`press-commit` runs 58 minutes, `commit-keeps` 41) kept a landing's
  quiet check first in line for 7 minutes with 13 slots empty and 28
  checks waiting, until one of the three was ended by hand. A quiet
  waiter that is first holds up everyone behind it for a minute at
  most (`QUIET_WAIT_MS`): once it has been first that long, and not
  passed, it takes its slot beside the checks still held and says how
  many they are, and nobody takes a slot beside it for its first 3
  minutes, as beside any quiet slot (`QUIET_HOLD_MS`; the numbers are
  under "Timing rows"). Left out: letting the waiters behind it take slots while 3
  or fewer are held (it lets nobody through: the quiet waiter takes its
  own at that count); letting them pass while more than 3 are held, as
  behind a landing (short checks keep coming, and the quiet waiter, a
  landing's too, would never see 3); and letting through only a check
  expected to end before the long ones do (the times are the runner's,
  a check started by its name has none, and on a loaded machine they
  are a guess). A quiet waiter (an alone run, under
  "Timing rows") holds up the waiters behind it only while their ending
  could bring its quiet moment: while a landing's checks hold more than
  3 slots it can have none whatever the others do, so a waiter that is
  not quiet and has only quiet waiters ahead, none of them a landing's,
  takes a slot as if they were not there, up to the cap, in the order
  those waiters asked and behind every ticket of a landing's. Once the
  landing holds 3 or fewer nobody passes it, the slots drain and it
  takes its own. Seen before this: a landing's gate on 8 lanes, a
  worker's alone run first of the others, and 12 checks waiting five
  minutes and more behind it with 8 of the 16 slots empty, for the 20
  to 40 minutes the landing's lanes ran, one landing after another. A
  held slot's note says whether a landing's check holds it (`"landing":
  true` in its JSON); the files keep their names, which a checkout's
  older copy of `slots.mjs` reads, and a slot such a copy wrote has no
  such field and is not a landing's. A waiter that runs an older copy
  passes nobody: it waits behind the quiet one as before, and the
  waiters behind it wait with it, so a checkout gains from this once
  the checkouts whose checks wait ahead of its own have it too
  (`slots-test.mjs` runs waiters of the copy from before beside this
  one). The quiet waiter and one waiter that passes it can take a slot
  at the same moment, when the landing's fourth slot came back between
  their two looks: that quiet check runs with one more beside it. Left
  out: passing a quiet waiter whatever the landing holds (while slots
  come free for the others it would never get its quiet moment); the
  quiet waiter leaving the queue while a landing runs, which an older
  copy behind it would follow too (back at the end of the queue it
  waits for everyone who asked meanwhile and then holds them up as
  before, and back at its old number it is one more ticket written
  below a ticket already there); and a landing's check counting two
  waiters as taking a slot, which closes that moment for the cap and
  has every check of a landing wait for three free slots where two do,
  for as long as a quiet waiter is first of the others: the cap holds
  without it while a landing holds fewer than 12 slots, and its gate
  runs 8 lanes. `node
  tools/pagetest/slots.mjs status` prints who holds a slot, which of
  them are a landing's, who waits and which quiet waiter is passed. A
  check that cannot write the folder fails and says so: it
  never runs without a slot. A check's time in the runner's table, and
  its deadline, leave out its wait. The cap holds the checkouts whose
  `lib.mjs` takes a slot; a checkout from before this takes none, is
  not counted and can still crowd the machine. What it replaced: the
  runner counted the machine's page-check Chromes with `ps` before each
  start, with no lock, so runners that counted at the same moment all
  started, each runner started at least one check whatever the count,
  and a check started without the runner was not held at all. Left
  out: one lock file around the count (taking it over from a killed
  owner races between two takers), and slots numbered 1 to 16 each
  made with an exclusive create (the same race, on a killed holder's
  file).
- **Timing rows.** Rows that press a few hundred ms after a change, or
  hold a cost under 8 ms, fail when the machine is short of CPU, from
  anyone's work: the page's own 13 ms of work ran at a p99 of 16 ms with
  about 13 checks on the machine, 26 ms at 22, and 265 ms at 24 with
  short checks starting often; pointer's cost rows failed with no other
  check of the run beside it while other work held the load at 50. In
  a landing's gate, and in a run that asks with `--failed-again`
  (`tools/prove.py` asks, for its run of the branch, where every check
  is to pass), the runner runs a check that failed on the lanes again
  alone, after the lanes, and reports each row that failed on the lanes
  and passed alone as a timing row, counted, not as a failure of the
  run. Any other run reports the check as failed, runs it no more, and
  says in a line how to run it again alone. That is the default because
  a second run holds a quiet slot, which holds the machine to 4 checks
  at a time for its first 3 minutes,
  and with about twenty builders at once most runs fail on purpose (a
  test written before its fix), where a second run says nothing: read
  every 15 s for ten minutes, the slots had a quiet one held 66% of the
  time, by one builder's second run of a long walk, with 4 slots held
  and 24 checks waiting, where 16 were held and 14 waited once it
  ended. Left out: a second run on an ordinary slot, which holds
  nobody up and says nothing either, as a row that passes beside 15
  other checks may still fail beside them, and one that fails may be a
  timing row. That holds
  only when both runs read the same files: the runner hashes
  `tools/pagetest` and the page's files as each run starts, and a check
  that passed alone after they changed (a builder mended it while the
  run went on) is reported as that, and writes no timing row. A check that
  needs a quiet machine says `// page-test: alone` (pointer-cost, which
  the gate leaves out) and runs only in that tail. A list's run (`--fast`, `--area`,
  `--gate`, `--all`) runs such a check only in a landing's gate:
  any other leaves it out, with a line that names it and says how to
  run it, and the run's result is that of the checks it ran. Named on
  the command line it runs, alone on a quiet slot
  (`tools/page-test.sh --lanes 1 pointer-cost`, or its name after the
  list's flag). still-clock, which times its presses to a few ms, said
  it too until 23 December, and in every landing held a quiet slot,
  and so the machine to 4 checks, for its 8 minutes, and up to 5
  minutes before them while the line drained: that day from noon,
  checks waited 8,169 s behind its 8 quiet runs, with slots empty, of
  17,693 s behind every quiet slot (`tools/perf.sh quiet-loss`). It
  runs on the lanes now, and alone on a quiet slot only when it fails
  there, as any check: every timed press checks its own moment, so a
  busy machine makes a try miss or a row fail, never pass, and its
  compare holds each stamp both ways against Chrome's presentationTime.
  Its parts run as four checks side by side (`still-clock/parts.mjs`),
  with every row they had as one: at 484 s (the median of 25 gates) it
  was the longest check that has to run on the real clock, and no
  number of lanes makes a landing shorter than its longest check.
  On the lanes its pending row allows a stamp 640 ms, the over-hold its
  press rows accept; the 255 ms bound runs only on a quiet slot, so
  only on the rerun after the lanes failed. That row comes more than 3
  minutes in, so still-clock's quiet slot keeps the others out while it
  runs (`quietThroughout`), the one check that asks for it.
  It had passed in all 19 of its runs from 21 to 23 December, five of
  them before the slots' queue, at load 18 to 25 with no cap on
  others. Left out: making it short. Its 8 minutes are 36 tries or
  more that each reload the page and wait out the real still time, a
  minute for the machine to settle, and 200 changes compared with
  Chrome's own presentation times; a made clock would stand in for the
  paint times it measures, and fewer tries would change what it
  holds. An alone run waits at the head of the queue
  of slots for a quiet one: until 3 other checks at most hold a slot
  (`QUIET_OTHERS`, a first number, not measured), and nobody takes one
  above that for its first 3 minutes. One that has been first in line
  for a minute with more held takes its slot beside them (the queue of
  slots, above): the runner's line for it says NOT QUIET and how many
  held a slot. One that more than 3 hold a slot beside later says NOT
  QUIET THROUGHOUT and how many: once its 3 minutes are over anyone
  may, and before that another run's quiet check whose own minute is
  over. If either fails its result says so and a line says to
  run it again alone, as the failure may be the machine's; the run
  fails all the same. In a landing's gate a check that failed alone on
  such a slot runs once more, told to wait for a quiet slot however
  long and to keep it quiet while it runs (`PAGE_TEST_QUIET=wait`), and
  that run is its result: its second run for a check that says it runs
  alone, its third for one that failed on the lanes first, and its line
  says which and why. A landing that fails for the machine's reason
  costs an hour in the landing line, and this run costs minutes, only
  after two failures or a lone one that was not quiet.
  Its rows that failed and then passed are named, as no failure of the
  run; a failure on a quiet slot stands at once. That last wait
  holds up the checks behind it until 3 or fewer are held, and ends as
  any wait for a slot does, in an error after 30 minutes.
  While a landing's checks hold more than 3
  slots the checks behind it take theirs and it waits for the landing
  (the queue of slots, above). So a row that fails alone too was not
  crowded out by the checks that take slots, unless its line says NOT
  QUIET, and many runs failing at once slow every run. The minute and
  the 3 minutes are from the logs of 46 landings' gates (23 December
  21:15 to 24 December 13:28), whose wait was 5 minutes and whose quiet
  slots kept the others out while they ran: 32 second runs waited 64
  minutes for their slots and ran 65, and while one held its slot 4.0
  slots were held and 10.0 checks waited, with the CPU 89% idle, where
  12.7 were held and 1.5 waited otherwise. A wait of a minute takes 42
  of the 64 minutes away, and 3 minutes of quiet 28 of the 65: 20 of
  those are one run of layers-mods, and 5 of the runs that passed ran
  longer than 3 minutes. 6 of the 32 took their slot beside more than 3
  after the 5 minutes, and 5 of those passed. Of 3,039 checks on those
  gates' lanes 14 failed there and passed on the second run, so this is
  the most a quiet slot can have saved; 9 of the 14 had waited more than
  a minute and 5 ran more than 3, which is why one that now fails beside
  more gets the third run. What it gives up: a fault that shows only on
  a quiet machine can hide in a second run beside more checks. A
  checkout whose `slots.mjs` is older waits for its quiet moment as
  before and waits behind any quiet slot for as long as that runs, so
  the gain is whole once every checkout has this copy. Each timing row is written to
  `timing-rows.jsonl` in the slots folder with the slots others held as
  its check started and as it failed, the checks waiting, the
  page-check Chromes on the machine, the load, and whether the run that
  passed was quiet throughout (`passedQuiet`): the data to set the
  cap and `QUIET_OTHERS` from.
- **A check's Chrome ends when the check does**, however it ends. A
  check ends its own as it exits, each one it opened. One killed
  outright runs nothing more, so Chrome also holds a pipe to it
  (`--remote-debugging-pipe`, not used to talk) and quits when the pipe
  shuts. A check whose runner was killed says so and ends within a
  second (`PAGE_TEST_RUNNER`), also when the runner went before the
  check began. Before, such Chromes ran on for hours.
- **Measured and left out**: Chrome's flags against background
  throttling (`--disable-renderer-backgrounding` and the timer ones):
  the same cost rows failed with the same 15 to 26 ms medians, so it is
  not throttling; the load average as the gauge of room: here it read 60
  with the CPU 35% busy (the machine's file scanner and Chrome starts
  hold it up), so the cap counts checks instead; marking every
  timing-sensitive check alone: pointer, still-bless, still-wheel-keep
  and press-key-held passed on 8 and 11 lanes, and their serial tail
  would cost more than the rare rerun.

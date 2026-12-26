## Landing a branch: `tools/land.sh`

A feature branch lands on main with one command. It moves main, and with
`--push` the remote, under the owner's name, and it cannot know whether
the owner gave the merge word: whoever runs it must. Nothing runs it by
itself, no hook and no other tool.

```sh
tools/land.sh -F msg.txt my-branch
tools/land.sh -F a.txt branch-a -F b.txt branch-b   # several, in this order
tools/land.sh --dry-run my-branch                   # changes nothing
```

Each branch takes the message file given before it and becomes one commit
on main with that message, the trailer as the file has it. The gate takes
17 to 20 minutes on a quiet machine and took 32 on a loaded one, so run a
landing where no shorter time limit stops it.

The steps, in order, are the header of `tools/land.sh` and the comment at
each of them. `tools/land-test.sh` holds each refusal and exit status, and
`tools/land-fault-test.sh` stops a landing at each of its git calls and
runs it again. The landed mark, `git config branch.<name>.landed
<commit>`, is there for reaping to read.

In a landing's gate, and nowhere else, a page check that failed under
`tools/page-test.sh NAME…` and a suite that failed under
`tools/tools-test.sh` run a second time, once the others have finished,
and pass if that run does; one that fails both runs fails the gate, with
both runs' FAIL lines in its log. A page check's second run asks for a
quiet slot (Timing rows, below), as a landing's: it is first in the line
of waiters, and no waiter takes a slot until it has its own. Each check
or suite that passed only on its second run is named in the landing's
last lines and is one line of `slk-land/second-runs.tsv` in the git dir
(the date, the branches landed, the check, the rows that failed first),
written whether the gate then passed or not: the list of timing rows to
fix. The lanes (`--per-commit`) have their own second run, in every run,
and their own list (Timing rows, below).

Why: landings were made by hand in the checkout on main, in three shapes,
and nothing ran the checks on the merged tree. A half-applied merge there
was what the app built from at its next start, and main held trees nobody
had checked.

Limits:

- `--gate CMD` runs CMD in place of the gate, so `--gate true` lands with
  no checks. It is there for the test. The landing starts with a WARNING
  line that names the command, and a pass under it never counts for the
  repo's gate. Whoever gives the merge word should know the flag exists.
- A landing killed outright (`kill -9`) leaves its lock, its worktree, its
  temp folder (`slk-land.*` in the temp folder) and, if the gate was
  running, the gate itself and its log. The next landing takes the lock
  over and removes the worktree; the rest stays. Killed between the move
  of main and the mark, it leaves the branch on main and not marked
  landed, and no later run marks it.
- The logs of failed gates pile up in `slk-land/` in the git dir. Nothing
  removes them.
- Every gate, passing or not, adds its timings to `slk-land/timings.tsv`
  in the git dir (a line per step, suite and page check; `tools/land.sh`
  names the columns), which `tools/perf.sh gate` reads. Nothing removes
  them either.
- A landing lands the branch's tip and says nothing about work in the
  branch's worktree that is not committed. That work stays where it is.
- A second landing cut from a branch that already landed (the same branch
  gone further, or a branch on top of it) conflicts in a file the first
  added and the second edits: main holds the first as one squashed commit,
  so git sees the file added on both sides. The rebase on main that the
  conflict message asks for settles it when the first landed one commit.
  When it landed several, say where the first was cut: `git rebase --onto
  main <the branch's tip at its first landing> <branch>`. The landing
  records the commit it made on main and not that tip, so it cannot name
  it.
- Nothing ever drops a record in `slk-checks/`: not a new Go image, Chrome
  or node, and not time.
- The lock tells a holder that is gone by its pid, on this machine. A pid
  that now belongs to another process is waited on, and the wait names it.

Rejected:

- Moving the ref and leaving a changed checkout on main alone: its HEAD
  moves under its files, `git status` there shows the landing as staged
  changes that undo it, and one plain `git commit` takes the landing back
  out.
- Refusing every branch that holds a merge commit, to catch an upstream
  merge: 45 of 115 local branches held one. Only commits of
  `upstream/main` that main lacks are refused.
- A merge queue service or a local CI server: a lock and a script do it,
  with nothing more running beside the app.
- Resolving conflicts in the landing: the author knows the change.
- `flock` for the lock: macOS has none. The folder is enough because main
  is guarded by the compare-and-swap that moves it, not by the lock; the lock
  only keeps a second landing from checking against a main about to move.
- `git merge --ff-only` in the checkout on main to move the ref and the
  files together: the ref has to move the same way when no checkout is on
  main, and a refusal has to tell a main that moved from a file in the
  way.
- Removing the landed branch and its worktree: they may hold work that is
  not committed, so reaping stays a step of its own.

The gate's first command is `tools/tools-test.sh --changed
refs/heads/main`: the tests of the scripts under `tools/`, only the suites
of a tool the landing changes. No gate ran them before, so what a script
refuses held only while someone remembered to run its test. Measured on
this Mac at a load average of 20 to 60, where each process start is slow:
all eleven suites take about 6 min 45 s (claude-host 103 s, land-faults
83 s, land 69 s, the runner's own 47 s, backend-role 25 s, fork-boundary
23 s, gui-refresh 19 s, host-bridge 14 s, gui-status 12 s, backend 5 s,
backend-ensure 4 s), and a landing that changes no file a suite tests
pays under a second. A suite's files may lie outside `tools/`
(gui-status reads the constants of
`internal/cache/acrossbinaries_fork_test.go`), so the changed paths are
the whole tree's: taken under `tools/` alone, a change to that test
ran no suite. In a Linux container the eight of them measured
there take 2 min, land-faults 4 s of it. Rejected: every suite at every
landing, which adds those minutes to a gate of 17 to 20 for scripts most
landings do not touch.

The suites run four at a time: all twenty take 213 to 217 s, three runs,
where one after another took 520 s. They share no file: each works in a
temp folder of its own, with a stand-in `docker` where it needs one. Two
exceptions are written in `may_start`: perf compares the times of runs
with each other and has the machine to itself, after the others; and
gui-refresh lets go of a free port before it uses it, so it never runs
beside host-bridge or claude-host, which take free ports too and could be
given the same one. A suite that fails in a landing's gate has its second
run alone. Each suite is a process group of its own, so a runner that is
stopped ends all its suites started: it tells them, gives them 70 s, and
kills what is left. A runner killed outright lets the suites that run, up
to four, go on to their end. The seconds of each suite, in its line and in
the landing's timings.tsv, are measured with three others beside it from
this commit on, so they do not compare with older ones.

The claude-host suite is the longest of them, and its tests mostly wait:
each starts a host of its own in a folder of its own and watches what it
does. So `tools/unittest-processes.py` runs it in four processes, each of
which takes the next test when it has finished one: 62 to 64 s, where one
after another took 242 to 248 s, three runs each in turn. Each test runs
alone in its process, as before, because some set the process's
environment or replace a function of a module while they run. The runner
compares the tests that began with the ones unittest finds in the folder,
name by name, and fails on one that ran twice or not at all. A process
that ends without a result fails the run and names its test. It runs no
setUpClass, tearDownClass, class cleanup, setUpModule or tearDownModule:
it fails and names one before it runs anything, as it does two tests of
one name. Stopped, it hands out no more tests and lets each that runs
finish, so its tearDown ends its host; then it kills what is left of each
process's group. A test that still runs 60 s after the stop (the longest
takes 22 s) is killed and named, and what it started in a session of its
own may stay. Rejected: an exception raised in the running test, which
ended a stop sooner, but left a host behind when it came in a setUp or in
a test that runs another. Rejected: four fixed parts of the list, where
the longest tests (up to 22 s) can fall into one part and the others wait
for it; and threads, which share the environment the tests set.

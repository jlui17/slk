# Making slk or its checks faster

`tools/perf.sh` measures one named thing on a tree and, with `--base`, on
another ref beside it (`tools/perf.sh --list` names the measures; its
header says how to run it). This is how a claim that something got faster
is made and checked.

## Stating a claim

A claim names:

- the measure and its argument, and the command that ran it;
- the two commits, base and head (perf.sh prints both);
- each side's median, least and most, in seconds, and perf.sh's verdict
  line as it printed it;
- the CPU's idle share in each side's runs (perf.sh prints it), and any
  run it marked;
- the kept result's path in `slk-perf/` in the git dir, so the next
  person can `--compare` against it.

Measure base and head in one call with `--base`, so each pair of runs
meets the same machine. Two runs taken an hour apart compare the machine
as much as the code. `--compare` of two kept results shows each one's
CPU idle share next to its numbers; read that before trusting the
difference.

perf.sh starts only when `tools/machine-has-room.sh` says the machine has
room: the CPU at least 30% idle over 3 s and memory pressure normal. It
marks a run in which the CPU was under 30% idle. Not the load average:
on this Mac it reads 40 with the CPU half idle, as threads waiting on
files count in it.

"No difference I can tell" is a result to report as it is. A change that
was meant to make something faster and doesn't is reported that way, with
the numbers. Don't run it again until the verdict changes.

perf.sh reports a difference only when every run of one side beat every run
of the other, with 4 or more runs a side, and the medians are at least 5%
apart. With 4 runs a side and nothing changed, a chance of 3% remains.
The 5% floor is there because on this Mac, at a load of 28 to 30, `sleep 1`
took between 1.09 and 1.31 s: the cost of starting a process moves that
much.

## Proof that nothing is checked less

A faster check must still fail when what it guards breaks. For each check
a change touches:

- Break the page or the code on purpose, in a throwaway worktree. Run the
  check and show it failing, in its own words.
- Undo the break, and show the check passing.
- For a fix of a check that failed on a loaded machine, put in the delay
  the load caused, on purpose (a sleep where the time went). Show the base
  failing with that delay and the head passing with it. Then show the head
  still failing on the break above.

A check left out of a run, as one whose files a change did not touch,
needs a guard that fails when the list of files it reads is wrong. A
list that a person keeps up to date by hand is not enough.

## Never

- Weaken an assertion to make a check faster or green: a wider bound,
  a longer timeout that hides a real wait, a row dropped or skipped.
- Delete a check without the evidence: what it asserts, which other check
  fails for the same break, in the same words. The owner says yes to each
  deletion.
- Measure with the owner's running app, his Slack, or his slk's state.
  The app measures run on invented text in the page checks' stub.
- Report a number perf.sh marked as if it held.
- Put a secret in a `--gate` command of `tools/land.sh`: the command, as
  its shell expands it, is kept in `slk-land/timings.tsv` and the gate's
  log.
- Change what the reader sees, or when, to make the page faster, without
  asking first. Bring the gain and what would look or feel different.

## Several builds of slk on one cache

The app (`slk gui`) and the panes are separate slks on one `cache.db`,
built from different commits: the app keeps its binary until it is
restarted, a pane takes each new build. The cache has no schema
version. Every start runs every migration, upstream's (`migrate`) and
the fork's (`migrateFork`), so a migration, and a value written in a
new form, reach a file an older slk is still reading and writing.

`TestAcrossBinaries` (`internal/cache/acrossbinaries_fork_test.go`)
runs the older slk's own cache code beside this tree's. For each older
commit it takes that commit's Go sources from git, builds
`internal/cache/cachedriver` against them into a process of its own,
and drives it beside this tree's build on temp files. The driver finds
every exported method of that commit's `*cache.DB` by reflection and
calls it with seeded arguments picked by each parameter's type and
name, so the one driver builds against any commit, and a method a
later commit adds is called with no edit, a variadic one with its tail
as a list. A method the driver cannot make the arguments of fails the
test, so none is left out in silence. The test reads every row of the
file itself after each call.

What must hold is nine sentences in that file's header: Starts, Kept,
Whole, Runs, Leaves, Form, Version, No panic, Undo. In short: either build
starts on the other's file, and two at once; this tree's start takes
nothing away from an older build's file and leaves it with all a new
file has, and its next start on a file both have written changes
nothing; the older build's calls then answer as they do on a file of
its own; its writes leave the newer columns as they were; a call both
builds have leaves the same rows; a change that moves the pinned
threads' version for one moves it for the other; neither panics on the
other's rows; an Undo of this tree's puts back what its move changed
though the older build wrote between (fixed calls: a thread back in a
group whose row the older build deleted, after a place and after an
unpin). A failure
names the sentence, the commit, the call and
the row, says what to do, and prints the command that runs that one
commit again.

- **The older commits are derived, from main.** The newest 20 commits
  that changed the cache package's code (`acrossNewest`) on the
  first-parent line of the newest commit HEAD shares with main
  (`acrossFrom`), none from before the last merge of upstream that
  brought a migration older builds do not survive (`acrossSince`), and
  the upstream commit the fork last merged (the base row of
  `tools/fork-boundary.tsv`). The owner's slks are built from main, so
  main's commits are the older builds, and a commit that changes the
  cache is in the set once it lands. A branch's own commits are not:
  the set was HEAD's own line, which on a branch of 62 commits was the
  branch's own 20, and a migration that rewrote rows main's builds
  store passed the branch's run and failed five builds in the landing
  gate, whose tree is a squash on main. Main is `refs/heads/main`, or
  `refs/remotes/origin/main` where there is no local one. On main the
  line is HEAD's. A worktree reads the repository's refs, so there it
  is where the branch left main or last merged it. In the gate's
  worktree, squashed commits on main, it is main's tip. With no main
  at all (a clone of one branch) the test takes HEAD's line as before
  and its log starts `NO MAIN FOUND`; a passing `go test` prints no
  log without `-v`, so that run looks like any other. Builds main
  gained after the branch left it are checked once the branch merges
  main, as the gate does. `-acrossbinaries.commits` takes a branch's
  own commits by hash. A slk more than 20 changes of the cache old
  is not checked, and `tools/gui-status.sh` says when the app is one:
  it reads the set's three constants from the test's file.
- **Two seeds.** Each older build is walked at seeds 1 and 2
  (`acrossSeeds`). A walk reaches only the rows its calls leave: at
  seed 1 alone, builds whose walk left no session row without an end
  sentence passed a start that rewrote such rows, and failed at seed 2.
  A third seed took the test to 25 s (46 s on a busy machine).
- **What is known not to hold** is a list in the test (`acrossKnown`),
  each entry with the commit it holds before and why it is as meant.
  An entry no build of the set shows any more fails the test.
- **Where it runs.** In `go test ./internal/cache`, so in
  `tools/go-check.sh` and the landing gate: about 14 s for 21 builds
  side by side at two seeds, 7 s a seed (a commit's driver builds in
  0.2 to 0.8 s from Go's build cache, once). It needs git and the
  history, so it skips in a shallow clone, which CI's is.
- **Slks starting at once** race each other's migrations.
  `internal/cache/db_starts_fork_test.go` starts eight at once, forty
  times over, on a new file, on a file that lacks a column upstream
  adds, and on one with no search index. It found four faults, fixed
  in upstream's `db.go` by calls into the fork's file: upstream's
  `addColumnIfMissing` looked for a column and then added it, and
  failed when another slk added it between (`addColumn` takes
  "duplicate column name" as done); a second slk opening a new file
  while the first switched it to WAL was answered busy at once, with
  no wait (`openWhenFree`, whose error `New` returns, so a file that
  stays locked fails the start after one busy timeout); a slk that
  found the search index made
  meanwhile searched by LIKE until its next start
  (`migrateSearchOnce`); and the fork's migration ran before
  upstream's column adds while naming one of those columns, so a file
  from before `channels.has_unread` did not start.
- **Limits.** What an older slk does with a value it reads is not run:
  the cache hands the value over as stored. A method only this tree
  has, writing an old column in a new form, is compared with nothing.
  A time the cache took from the clock is compared as `<now>`, and so
  is any time up to an hour after the test's start (a visit's stamp
  runs ahead of the clock), so two builds that store different times
  inside that hour compare as equal. The hour is fixed when the test
  starts: with an end five seconds after each reading's own moment, a
  stamp further ahead read as its digits first and as `<now>` once the
  clock caught up, and a call that touched no visit was reported as
  changing `channel_visits.last_visited`, in some runs and not others.
  The calls are in turn, never at the same instant, and nothing
  measures how long a start takes or what it locks: a start that ran
  `VACUUM`, rewriting the whole file under a lock while a running slk's
  writes wait and fail, passes. A commit that changes only a package
  the cache imports is not in the set. The row of a thread group no
  pinned thread is in is not compared (`acrossUnlistedGroup`): no build
  lists it and each deletes it at a group write of its own choosing.
  Two statements read such a row: the id check of a thread's place,
  which the Undo sentence holds, and `makeRoom`, which takes a place
  whose room names such a group while the row is there and refuses it
  after; that difference still shows, as the placed thread's row. The
  driver makes a start again
  while the file is busy, for 30 s, so that a stalled machine fails
  nothing: the waits slk ships with are held by
  `internal/cache/db_starts_fork_test.go`, not by this check. The wait
  on a new file (`openWhenFree`) is for SQLite's plain busy answer; its extended busy
  codes (261, a recovery; 517, a snapshot) fail the start at once, as
  they did before.

Rejected:

- **Copies of an older commit's functions kept in the tree**, as
  `internal/cache/testdata/olderslk.py` makes for the four tables of
  pinned threads at `b1fd950b`: 1,044 lines for four tables of one
  commit, where the package is 5,067 lines a commit, and a hand
  chooses the commit.
- **Recorded schemas and statements, replayed.** The schema a start
  makes was recorded for all 61 commits of the history that changed
  the cache in 28 s (34 distinct). It needs no git at test time, but a
  list of statements is not the older code: it shows that a statement
  still runs, not what the older build then answers, and the record is
  one more file to regenerate with each change.
- **A set by age** (every commit of the last N days): the set would
  change with the calendar, and a run could fail with no change made.

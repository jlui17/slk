## A pass stands while what it read is the same

A pass stands while what it read is the same (`tools/page-test.sh
--reuse`, `tools/pagetest/passes/`): a page check ran again in every
round and every gate, also when nothing it reads had changed.

- **What it does.** With `--reuse` the runner loads `reads.mjs` before a
  check. It notes each module the check imports, each file and folder it
  reads or asks after, one that is not there too, and each environment
  variable it looks at, with a hash of each. A run that passes leaves
  that list. The next run with `--reuse` hashes the same things; when all
  are the same, with the same Node, system and place, the check is not
  run and its line says "reused from" with the commit and time of the
  pass. When one differs the check runs, and a line says which.
- **How the list is known to be whole.** The page is read by the check
  itself: its Chrome has a new profile, resolves no name but the
  loopback's, and gets each file from the check's own server. What the
  record cannot follow is never missed in silence, it makes the pass one
  that is not kept, with the reason: another program than Chrome, a
  worker, a look at the whole environment, a function of Node's file
  module that `reads.mjs` does not list, `NODE_OPTIONS` (what it loads
  is not followed), a file that changed while the check ran.
  `tools/page-test-reuse-test.sh` changes one thing of each kind and
  must see the check run.
- **Which passes are kept.** A check's first run, on the lanes or alone:
  none after a failure, none on a slot that was not quiet, none whose
  tally is not of the rows it passed, and none of a check the reads guard
  names at the end of the run. A pass stands for a day, as a check also
  reads the date. A stored record with a part missing is none.
- **What it cannot tell.** A check that passes most times and fails now
  and then has its one pass reused; a run without `--reuse` runs
  everything. A file's times are not in the hash. Nor does the record
  see a database a check opens by `node:sqlite`, what another program
  answers on the loopback, `TMPDIR` and `HOME` as `node:os` reads them,
  the Mac's appearance and display scale, or what a check reads back of
  a file it added to itself. A record written by hand, whole in its
  form, reads as a pass; no landing reads one.
- **It is for a builder's own rounds only.** It is off unless asked for,
  and the runner refuses it in a landing's gate: what lands has run.
  `land.sh`, `page-test-full-pass.sh`, `prove.py` and `perf.mjs` never
  ask for it (the test holds both).
- **Rejected**: one hash of every file under `tools/pagetest` and
  `internal/gui`, which any change to any check misses, and which still
  does not hold what a check reads elsewhere; and a hand-written list of
  each check's files, which goes stale in silence.

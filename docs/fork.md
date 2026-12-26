# Keeping this fork mergeable

This repo is a fork of [gammons/slk](https://github.com/gammons/slk) that
tracks `upstream/main`. The fork adds herdr integration, thread-unread
handling, link opening/downloading, reconnect UX, and concurrency hardening.
This doc exists to keep `git merge upstream/main` cheap.

How the fork works is under `docs/fork/`, one file per design: what it
does, why, and the alternatives that were measured and rejected. A new
design is a new file there, and no list names the files, so two branches
that add designs do not meet. The page's designs are in
`docs/fork/thread-page/`, those of pinned threads and the Claude Code
panel in `docs/fork/pinned-threads/`, and what a merge from upstream
conflicts with in `docs/fork/where-the-fork-diverges/`. A comment that
says `docs/fork.md, "Some words"` names a heading or a bold phrase in one
of them: `grep -rn "Some words" docs/fork` finds it ("above" and "below"
in a file may mean another file of its folder).

## Layout rule: fork code lives in fork-only files

Go allows any number of files per package, and a file only the fork has
cannot conflict with an upstream merge, so fork code lives in files of its
own:

- **Fork additions to an upstream file's domain** go in a sibling file named
  `<base>_fork.go` / `<base>_fork_test.go` (e.g. fork tests for
  `reducer_links.go` live in `reducer_links_fork_test.go`). The suffix can't
  collide with anything upstream would add.
- **Whole fork features** get descriptively named files as usual
  (`herdr_wiring.go`, `preview_source.go`, `internal/sharedmap/`).
- **Upstream files** carry only what genuinely can't move. Prefer a one-line
  hook into a fork-file helper over an inline block (see `migrate()` calling
  `migrateFork()` in `internal/cache/db.go`).
- Never relocate or rename upstream code for fork convenience; call the
  upstream name from the fork file instead.

### The boundary file

`tools/fork-boundary.tsv` lists every file of upstream's that the fork
changes and what the fork does there. `tools/fork-boundary.py` writes it
from the tree and fails when the two differ; its header defines the rows,
and each failure says what to do. It runs in `tools/go-check.sh`, so in
the landing gate. CI does not run it: `ci.yml` is upstream's file, and
its jobs clone one commit, without upstream's history.

Why: the hand-kept list below missed files the fork changes, nothing
failed when a fork declaration went into an upstream file, and a merge
could drop a hook with every test green. The file records the upstream
commit it was written against, so a clone that has not fetched
`upstream/main` still checks, and says that it used the recorded commit.

Limits:

- The `decl` rows are the fork declarations that sat in upstream files
  when the file was first written, and the rows of that first write have
  no `why`. Nothing adds a `decl` row but `--write --accept-new-decls`,
  which is for a declaration an upstream merge left in a file upstream
  moved or renamed.
- Go is read by its tokens, not type-checked, so a hook is known by the
  fork symbol it names. A `.name` upstream also declares is not counted:
  that hook is listed as `inplace`, and when upstream adds a method with
  a fork method's name, its hook rows turn into `inplace` rows at the
  next merge.

Rejected:

- **A Go test in the suite, or `go/types` to resolve names.** On Santa
  hosts go runs in a container that mounts the checkout without a
  worktree's git directory, so nothing there can read upstream's tree.
- **Growing `tools/fork-footprint.sh`.** It is nine lines around `git diff
  --stat` and stays as the view of each file's diff size.
- **Diff sizes or line numbers in the rows.** Every edit to a listed file
  would change the file. A row is keyed by the declaration it is in, so
  an edit inside a function the fork already changes moves nothing.
- **JSON.** One row a line sorts, diffs and merges, and a person reads
  this file's diff after every upstream merge.

## Merging upstream

1. `git fetch upstream`
2. `git merge upstream/main` — a true merge commit, never squashed or rebased
   (fork feature branches are the opposite: squash-merged, per CLAUDE.md).
3. Resolve conflicts. They should only appear in the files
   `tools/fork-boundary.tsv` lists; a conflict anywhere else means fork
   code leaked into an upstream file — fix the layout, not just the
   conflict. Git can also
   auto-merge an upstream line right beside a conflict and drop a fork
   hook with no marker and every test green, as happened to `OldestTS`'s
   `oldestNonEphemeralTS` in the 2026-11-30 merge. Run
   `tools/fork-boundary.py` on the merged tree: it names every listed
   hook, member and arm that is gone. Put back what the merge dropped,
   give a hook that has no test in
   the package that owns it one before the merge lands, then run
   `tools/fork-boundary.py --write` and commit the file with the merge.
   Then have someone who did not resolve the merge review the merged
   tree against that file's diff and against upstream's new features: in the
   2026-11-30 merge that review found 15 losses every test passed over,
   most where an upstream feature met fork code with no textual
   conflict at all. Each update path it finds that no oracle covers
   gets a case in the matching oracle test ("Render caches"). Check
   upstream's new blocking calls against the fork's rule for the event
   goroutine (a call there needs a context with a timeout, since the
   API client has none) and upstream's new file writers against the
   cross-process config lock (`lockConfig`); both broke silently in that
   merge.
4. `tools/go.sh vet ./...` and `tools/go.sh test ./...` (never bare `go`;
   see docs/developing-on-santa-hosts.md).
5. `tools/go.sh fmt ./...`: CI's lint job fails on gofmt drift (see "Keep
   the tree gofmt-clean" in CLAUDE.md).

When upstream pure-moves a diverged file into new files (the `cmd/slk/main.go`
split), don't merge across the refactor in one step: merge up to the commit
before it, then merge the move commits one at a time, porting the fork's
delta into each new file as it appears.

# slk

`docs/rules.md` lists each rule here beside the check that holds it; a rule
added here gets a row there.

## slk does what the Slack app does

slk is built around Slack: a key, click, or view that has a counterpart in
the Slack app behaves the way Slack's does, as far as a terminal allows, and
slk takes away none of Slack's functionality. A plain click on a link opens
it, as in Slack, even though slk could have kept the click for itself. When a
change would give up something Slack can do, or make it behave differently
from Slack, ask Justin before building it.

## Fix bugs found along the way without asking

A bug found while working on something else (a count that comes out wrong,
a leak, state that goes stale) gets fixed without asking Justin first: on
its own branch, with a test that reproduces it, and named in the recap.
The section above still applies: ask first when the fix would make slk
behave differently from Slack. Merging follows the usual rules.

## Status colors

A color that carries meaning (presence, state) is blue against yellow or
orange, never red against green, and always sits beside a label or shape.

## T3Slack works with WebAssembly off

The page slk serves (T3Slack) must work in a browser that has WebAssembly
turned off: nothing the page loads may use WebAssembly. Formatting and
highlighting are done in Go on the server or in plain JavaScript.

## Every press shows at once that it was taken

A key or click that asks slk for something changes what was pressed in the
same frame: it shows what slk's answer will show, or it carries the page's
one pending sign, which ends when the answer or a refusal comes. A refusal,
and no answer, says why beside what was pressed and puts back what was
typed. Nothing the reader did not ask for blocks the page: a wait names
itself from the press, drops no key without saying so, and what a key
dismisses a click dismisses.

## Fork layout: fork code lives in fork-only files

This repo is a fork of gammons/slk that tracks `upstream/main`. Fork code
goes in a sibling `<base>_fork.go` / `<base>_fork_test.go`, or a
descriptively named file for a whole feature. Upstream files carry only what
can't move, and prefer a one-line hook into a fork-file helper over an
inline block. `tools/fork-boundary.py` holds this (it runs in
`tools/go-check.sh`): it fails on a fork declaration in an upstream file
and on any change to one that `tools/fork-boundary.tsv` does not list, and
says what to do. Merge runbook: `docs/fork.md`.

A fork design that shapes how slk works (how it runs, how data flows, a
cache and the rule that keeps it correct) gets its own file in
`docs/fork/` in the same change that lands it: what it does, why, and
the alternatives that were measured and rejected. A change to a design
edits that design's file; `docs/fork.md` takes no design.

## A feature has files of its own

Many agents work on branches at once, and branches that edit the same file
wait for each other. So what a feature adds goes in files that only it
edits:

- its code on the page: `internal/gui/assets/<feature>.js` and `.css`. slk
  loads every file there. What must be inside `page.js` or `session.js`
  goes in a part of it, under `internal/gui/assets/page/` or
  `internal/gui/assets/session/`; the README there says which.
- its check: `tools/pagetest/<feature>.mjs`; a rule read from the source
  goes in `tools/pagetest/static.mjs`.
- its design: a file in `docs/fork/`.

## Branch workflow

A feature branch lands on main through `tools/land.sh` (one squashed
commit per branch, once the gate passes on the merged tree): main carries
one commit per feature, never a merge commit from a local branch. Merges
*from* `upstream/main` are the exception: keep those as true merge commits.

## Running Go on Santa-managed hosts

This machine runs Santa, which SIGKILLs locally built binaries (every `go
build`/`go test`/`go run` artifact has a fresh ad-hoc signature no allowlist
rule can cover — the symptom is `signal: killed` / exit 137). Never invoke
`go` or a locally built binary directly:

- Any go command: `tools/go.sh <args>` (runs go in docker on Santa hosts,
  execs native go elsewhere).
- Running the slk TUI itself: `tools/run-docker.sh`.

Agent sessions are auto-isolated from the user's live slk: `run-docker.sh`
detects `CLAUDECODE` and uses its own state volume (`slk-agent-state`),
and its own binary (`bin/slk-linux-agent`). Every pane of a role runs via
`docker exec` in one shared container, `slk-agent-backend` or
`slk-user-backend`, which other sessions use at the same time: stop your
own session by closing its pane, and never stop, restart or remove either
backend. Never build to `bin/slk-linux` and never kill/stop/rm any other
docker container or volume that isn't one this session created and isn't
labeled `slk.role=agent` — the user's live session runs from the same
image and checkout.

The user's app (`slk gui` under launchd, label `slk-gui`) runs its own
binary, `bin/slk-linux-gui`. Only `tools/gui-refresh.sh` builds or replaces
it and restarts the app, and an agent's session runs that only after the
user said to restart (`--owner-said-restart`). `tools/gui-status.sh` only
reads: it says which commit the app runs and what main has that it lacks.

Details: `docs/developing-on-santa-hosts.md`.

## A UI or UX change comes with a try-it tab

When a change is one Justin judges by looking or pressing keys, bring up the
branch's slk in its own herdr tab, on a real message that exercises the
change, as soon as the tests pass. Do it without being asked, and before
asking for the merge word. Recipe and traps: the `try-it-tab` skill.

## Keep the tree gofmt-clean

CI's lint job fails on any file gofmt would change. `upstream/main` is
clean under it, so anything `tools/go.sh fmt ./...` touches is fork work
that drifted: run it before committing and keep what it changes. If it
ever touches a file you didn't edit and that matches upstream, upstream
moved toolchains; stop and check rather than commit the reflow.

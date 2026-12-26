# The rules of `CLAUDE.md`, and what holds each

One row per rule, under the heading it has in `CLAUDE.md`. The second
column says what holds the rule:

- `check:` what fails when the rule is broken: a Go test, a page check, a
  tool's test, or a script's own refusal (the words in quotes are in the
  file named before them).
- `prose:` no check can hold it, and why. The sentence in `CLAUDE.md` is
  the whole rule.
- `none yet:` a check could hold it and none does. A debt.

The third column says where the check runs. "Go suite" is
`tools/go-check.sh ./...`, which the landing gate and CI both run. "Page
gate" is `tools/page-test.sh --all`: the landing gate runs those of its checks
that say `gate` and reach a file the landing changes (`--changed`), and the
full pass runs every one on main. "Tools gate" is `tools/tools-test.sh`: the tests of the scripts
under `tools/`, which the landing gate runs for each tool a landing
changes, and which fails on a tool's test that is not one of its suites.

`TestRuleTable` fails when a heading of `CLAUDE.md` has no rows here, when
a row has none of the three words, and when a row names a file, a test or
quoted words that are not there. A rule whose check now says all of it can
lose its sentence in `CLAUDE.md`; its row stays.

## slk does what the Slack app does

| Rule | Held by | Runs |
|---|---|---|
| A key, click or view with a counterpart in the Slack app behaves as Slack's does | prose: the repo holds no record of how Slack behaves to compare with; a person who knows Slack judges | |
| slk takes away none of Slack's functionality | prose: what counts as Slack's functionality is a judgement of scope | |
| Ask Justin before building a change that gives up something Slack can do, or behaves differently | prose: permission | |
| Every message box of the page (the reply box, the channel's, the edit box, the Claude Code panel's) keeps the same rules as Slack's: its height follows its text, a press on its own control leaves the caret in it, its send control keeps its corner, and in a small window it is whole or gone | check: `tools/pagetest/box-contract.mjs` (the caret at a press) and `tools/pagetest/box-contract-looks.mjs` (the rest, in the full pass), the same rows over every box of `tools/pagetest/boxes/table.mjs`, and `tools/pagetest/static/55-boxes-that-scroll.mjs` "add a message box to messageBoxes with the line that makes it", which fails on a text box the table lacks | Page gate |

## Fix bugs found along the way without asking

| Rule | Held by | Runs |
|---|---|---|
| A bug found while working on something else is fixed without asking | prose: permission | |
| The fix is on its own branch, with a test that reproduces it, and named in the recap | prose: what is a bug fix is a judgement, and a check on a landing's words would be too blunt | |

## Status colors

| Rule | Held by | Runs |
|---|---|---|
| A colour that carries meaning is blue against yellow or orange, never red against green: on the page | check: `tools/pagetest/static/94-colours.mjs` "no file of the page holds a red or a green colour" | Page gate |
| The same, in the terminal's stock themes | check: `TestColorRule_NoStockThemeDrawsStateInRedAgainstGreen`, `TestColorRule_ForkColoursAreBlueAgainstYellowOrOrange`, `TestColorRule_OnlineIsPrimaryAndNewMessagesIsWarning` | Go suite |
| The same, in the page's built-in themes | check: `TestBuiltinThemes_StateIsBlueAgainstAmber` | Go suite |
| The same, for a state the terminal draws in a colour those tests do not list, and in a theme file a reader writes | prose: which colour carries meaning is a judgement; `stateColors` in `internal/ui/styles/colorrule_fork_test.go` is the list, kept by hand | |
| A colour that carries meaning always sits beside a label or a shape | prose: whether a mark carries meaning is a judgement (a pinned row's word is held to it by `TestNoStateGivesAnEmptyWord`) | |

## T3Slack works with WebAssembly off

| Rule | Held by | Runs |
|---|---|---|
| Nothing the page loads uses WebAssembly | check: `tools/pagetest/static/92-files-and-assets.mjs` "no file the page loads uses WebAssembly", and `tools/pagetest/no-wasm.mjs`, which runs the page in a Chrome with it off | Page gate |
| Formatting and highlighting are done in Go on the server or in plain JavaScript | check: `tools/pagetest/no-wasm.mjs` | Page gate |

## Every press shows at once that it was taken

| Rule | Held by | Runs |
|---|---|---|
| A key or click that asks slk for something changes what was pressed in the same frame, or puts the page's pending sign on it, and the sign ends with the answer or a refusal | check: `tools/pagetest/feedback.mjs`, over each press in `tools/pagetest/feedback/table.mjs`, (in the press's frame the pressed fill reads against the ground and the arc, or what it will replace drawn dim, shows; the arc has one stroke and sits on the middle of what it replaces, no wider than that; outlines inside a pressed message's card read against its fill; what was pressed and what is beside it stay where they were drawn), and `tools/pagetest/static/96-signs-and-marks.mjs` "add the action to presses with the press that sends it" | Page gate |
| The same, for the action types the table lists as not pressed yet (`undriven`) and for what a press owes (`owes`) | none yet: each is listed in `tools/pagetest/feedback/table.mjs`, and `tools/pagetest/feedback.mjs` fails when an owed name passes | |
| The sign holds back a second press only where slk would refuse it, and every wait ends | check: `tools/pagetest/feedback.mjs` (a reaction taken back off and a second message by a click on Send both reach slk while the first waits; a request slk never answers ends after 10 s with words), `tools/pagetest/static/30-actions-on-a-message.mjs` "the page's onceTypes is slk's rows that wait for Slack and are not marked again", `tools/pagetest/pointer.mjs` "a double click on a conversation in the list: both clicks act", `tools/pagetest/session-composer.mjs` (the panel's Queue after an Interrupt) | Page gate |
| There is one pending sign | check: `tools/pagetest/static/96-signs-and-marks.mjs` "a script draws no wait of its own" | Page gate |
| A refusal, and no answer, says why beside what was pressed | check: `tools/pagetest/feedback.mjs` (the reason, and the words for no answer and for a lost outcome, are in view once the sign is gone; the reason stands within 80 px of what was pressed; the no-answer words say what to do next by the kind of act; a sentence that wraps goes on under its words), and `tools/pagetest/lost-outcome.mjs` | Page gate |
| A refusal, and no answer, puts back what was typed | check: `tools/pagetest/lost-outcome.mjs`, for a reply whose outcome was lost; no check walks the other fields | Page gate |
| A wait names itself from the press | check: `tools/pagetest/feedback.mjs` (the key line's word for a request that moves the keys; after Esc stops the wait the sign is gone and the same press sends again) | Page gate |
| What a key dismisses a click dismisses: a wait | check: `tools/pagetest/feedback.mjs` (`clickstops`: a click on the key line's "Esc Stop waiting" stops the wait as Esc does) | Page gate |
| A wait drops no key without saying so, and what a key dismisses a click dismisses, elsewhere | none yet | |

## Fork layout: fork code lives in fork-only files

| Rule | Held by | Runs |
|---|---|---|
| Fork-added declarations never land in upstream files | check: `tools/fork-boundary.py` "is a fork declaration in an upstream file", for a declaration added from now on; the `decl` rows of `tools/fork-boundary.tsv` are the ones that were there before the check | Go suite, not CI |
| Upstream files carry only what can't move; the footprint does not grow where a fork-only file would do | check: `tools/fork-boundary.py` "and not listed" on a change to an upstream file that `tools/fork-boundary.tsv` does not list, and "has no why" on a new in-place change, removal, changed or deleted file until its row gives the reason. Whether a listed change could have moved is a judgement | Go suite, not CI |
| A hook the fork put in an upstream file is still there after an upstream merge | check: `tools/fork-boundary.py` "is listed and is no longer in the file" | Go suite, not CI |
| Prefer a one-line hook into a fork-file helper over an inline block | prose: a preference; `tools/fork-boundary.py` lists an inline block as `inplace` and asks its why | |
| A fork design that shapes how slk works gets its own file in `docs/fork/` in the same change | prose: which design shapes how slk works is a judgement | |
| `docs/fork.md` takes no design | check: `TestForkDocTakesNoDesign` | Go suite |

## A feature has files of its own

| Rule | Held by | Runs |
|---|---|---|
| A file that became a folder does not take new code again | check: `TestAFileThatIsAFolderNowStaysOne`, and `TestForkDocTakesNoDesign` for `docs/fork.md` | Go suite |
| What a feature adds goes in files that only it edits | prose: whether code could have been a file of its own is a judgement | |

## Branch workflow

| Rule | Held by | Runs |
|---|---|---|
| A feature branch lands on main through `tools/land.sh`, as one squashed commit, never a merge commit from a local branch | check: `tools/land.sh` lands it that way, and `tools/land-test.sh` "a squash, no merge commit" | Tools gate |
| It lands only once the gate passed on the merged tree | check: `tools/land-test.sh` "a failing gate", "the gate ran once, in the landing worktree, on the tree that landed", and `tools/land-fault-test.sh` "main moved to a tree the gate did not run on" | Tools gate |
| The same, for a merge made by hand without `tools/land.sh` | none yet | |
| A merge from `upstream/main` stays a true merge commit | prose: the merge is made by hand, by the runbook in `docs/fork.md`; `tools/land.sh` refuses a branch that brings upstream's commits (`tools/land-test.sh` "a branch that holds a merge from upstream") | |

## Running Go on Santa-managed hosts

| Rule | Held by | Runs |
|---|---|---|
| Never invoke `go` or a locally built binary directly: `tools/go.sh`, `tools/run-docker.sh` | none yet: Santa kills the binary after the fact, and nothing refuses the command before | |
| An agent's launch gets the agent role's own state volume, binary, backend and port, never the user role's | check: `tools/backend-role-test.sh`, over every setting of the variables that pick a role; `tools/backend.sh` "SLK_STATE_VOL must start with slk-agent- in the agent role" | Tools gate |
| A launch never stops, restarts or removes a backend that runs anything | check: `tools/backend-role-test.sh` (`backend_action` over its 32 states), `tools/backend-ensure-test.sh` | Tools gate |
| A session never stops, restarts or removes either backend with a docker command of its own, and stops its own slk by closing its pane | none yet: nothing refuses the command | |
| Never build to `bin/slk-linux`: a launch | check: `tools/backend-role-test.sh` (the agent role's binary is never the user role's) | Tools gate |
| Never build to `bin/slk-linux`: a build by hand | none yet: nothing refuses the command | |
| Never kill, stop or rm a docker container or volume this session did not create and that is not labeled `slk.role=agent` | prose: only the session knows what it created | |
| Only `tools/gui-refresh.sh` builds or replaces `bin/slk-linux-gui` and restarts the app | check: `tools/gui-refresh-test.sh`, and `tools/backend-role-test.sh` (the agent role never names that binary) | Tools gate |
| An agent's session runs `tools/gui-refresh.sh` only after the user said to restart | check: `tools/gui-refresh.sh` "an agent's session does only on the owner's word", `tools/gui-refresh-test.sh` "an agent's session without the owner's word" | Tools gate |
| The flag `--owner-said-restart` is given only when the owner said so | prose: only the session knows what the owner said | |
| `tools/gui-status.sh` only reads | prose: a description of the tool, which its header repeats | |

## A UI or UX change comes with a try-it tab

| Rule | Held by | Runs |
|---|---|---|
| A change Justin judges by looking or pressing keys comes with the branch's slk in its own herdr tab, unasked, before the merge word is asked for | prose: which change is judged by looking is a judgement; the recipe is the `try-it-tab` skill | |

## Keep the tree gofmt-clean

| Rule | Held by | Runs |
|---|---|---|
| No file is one gofmt would change | check: `tools/go-check.sh` "gofmt rewrote the files above", and the lint job of `.github/workflows/ci.yml` | Go suite |
| When fmt touches a file you did not edit and that matches upstream, stop: upstream moved toolchains | none yet: `tools/go-check.sh` could say so itself | |

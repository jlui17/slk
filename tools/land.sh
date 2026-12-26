#!/usr/bin/env bash
# Lands branches on main, in one command. Each branch is squash-merged in
# a worktree of its own made from main, never in the checkout that is on
# main; the gate runs on the merged tree; only then does main move
# forward. docs/fork.md, "Landing a branch", has the design.
#
#   tools/land.sh -F msg.txt <branch>
#   tools/land.sh -F a.txt <a> -F b.txt <b> ...
#       several branches, in this order: one commit per branch, each with
#       the message file given before it. The gate runs once, on the tree
#       with all of them.
#   --push       push origin main after the landing. Never by default.
#                Refuses, before anything moves, unless origin's main is
#                this main: the push then carries this landing alone.
#   --dry-run    say whether each branch merges and which gate would run,
#                and change nothing. Needs no message file.
#   --gate CMD   run CMD in the merged tree in place of the gate (tests).
#                The checks that guard main then do not run, and the
#                landing says so.
#
# It refuses, before it merges anything, when the checkout that is on
# main has a change to a tracked file: the running app is built from that
# checkout's files, and a landing would move its HEAD under them. It
# refuses a branch that brings commits of upstream/main that main lacks:
# an upstream merge lands by hand, as a true merge commit.
#
# Exit status: 0 landed (or a dry run of a landing that would go through
# to the gate); 1 the gate failed; 2 a merge conflict; 3 refused for
# another reason, nothing landed; 4 main moved forward, but a later step
# failed (the checkout's files, the mark or the push).
#
# This moves main, and with --push the remote, under the owner's name. It
# cannot know whether the owner gave the merge word: its caller must.
# Nothing calls it by itself, no hook and no other tool.
set -euo pipefail
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR

main_ref=refs/heads/main
# The full ref on both sides: a tag named main makes the bare name two
# things. No tags go with it, whatever push.followTags says.
push_cmd="git push --no-follow-tags origin $main_ref:$main_ref"

# The gate: what must pass on the merged tree before main moves, run from
# that tree's root.
default_gate='tools/gate.sh'

say() { printf 'land: %s\n' "$*"; }
# Every exit the script means goes through leave, so that cleanup can tell
# a failure nobody expected and keep 1 and 2 for the gate and a conflict.
left=
leave() {
  left=1
  exit "$1"
}
refuse() {
  printf 'land: %s\n' "$*" >&2
  leave 3
}

branches=() messages=()
next_message='' gate='' push='' dry=''
while [ $# -gt 0 ]; do
  case $1 in
    -F)
      [ $# -ge 2 ] || refuse "-F needs a message file"
      [ -z "$next_message" ] || refuse "-F $next_message has no branch after it: give -F <file> before each branch"
      next_message=$2
      shift 2
      ;;
    --gate)
      [ $# -ge 2 ] && [ -n "$2" ] || refuse "--gate needs a command"
      gate=$2
      shift 2
      ;;
    --push) push=1 && shift ;;
    --dry-run) dry=1 && shift ;;
    -h | --help)
      sed -n '2,/^set -euo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
      leave 0
      ;;
    -*) refuse "unknown option $1" ;;
    *)
      branches+=("$1")
      messages+=("$next_message")
      next_message=''
      shift
      ;;
  esac
done
[ -z "$next_message" ] || refuse "-F $next_message has no branch after it"
[ ${#branches[@]} -gt 0 ] || refuse "usage: tools/land.sh [--push] [--dry-run] -F msg.txt <branch> [-F msg.txt <branch>]..."
[ -n "$gate" ] || gate=$default_gate

repo=$(cd "$(dirname "$0")/.." && pwd -P)
# The lock, the record of trees that passed and the landing worktree are
# placed from this: with no answer from git there is nowhere to put them.
common=$(cd "$repo" && dir=$(git rev-parse --git-common-dir) && cd "$dir" && pwd -P) ||
  refuse "git could not name this repo's git dir; nothing landed."
git -C "$repo" rev-parse -q --verify "$main_ref" >/dev/null || refuse "this repo has no branch main"

tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-land.XXXXXX")
lock=$common/slk-land/lock
# A tree that passed a gate has a file here named by its hash, one line
# per gate command that passed on it.
passed_dir=$common/slk-checks
# The page checks, and the suites of the tools' tests, that failed in a
# landing's gate and passed on their second run, a line each: the date,
# the branches landed, the check and the rows that failed first, with
# tabs between. The rows to fix.
second_runs_list=$common/slk-land/second-runs.tsv
# Where each gate's minutes went, whether it passed or not, a line each:
# the date, the branches landed, what (gate, step, suite or check), its
# name, the seconds it ran, the seconds it waited for a page check's slot,
# its result, and where a check ran (parallel, alone, alone again), with
# tabs between. A step is each command the gate's shell ran (its set -x
# lines) and each part tools/gate.sh ran beside the others; a suite is tools/tools-test.sh's line for it, a check
# tools/page-test-run.mjs's.
timings_list=$common/slk-land/timings.tsv
# The landing worktree, under the main checkout as every other worktree
# is, so tools/go.sh runs its go in the shared backend.
wt=$(dirname "$common")/.claude/worktrees/_land

have_lock='' made_wt='' gate_pid='' gate_log='' moved='' second_runs=''

remove_wt() {
  made_wt=''
  [ -e "$wt" ] || return 0
  git -C "$repo" worktree remove --force "$wt" ||
    echo "land: could not remove the landing worktree $wt; the next landing removes it." >&2
}

# shellcheck disable=SC2329  # run by the EXIT trap
cleanup() {
  local rc=$?
  set +e
  trap '' INT TERM HUP
  if [ -z "$left" ] && [ "$rc" -ne 0 ]; then
    if [ -n "$moved" ]; then
      echo "land: stopped by a failure it did not expect (status $rc); main had already moved to $moved." >&2
    else
      echo "land: stopped by a failure it did not expect (status $rc); main was not moved." >&2
    fi
    rc=3
  fi
  if [ -n "$gate_pid" ]; then
    kill -TERM -- "-$gate_pid" 2>/dev/null
    wait "$gate_pid" 2>/dev/null
    rm -f "$gate_log"
  fi
  [ -z "$made_wt" ] || remove_wt
  rm -rf "$tmp"
  [ -z "$have_lock" ] || rm -rf "$lock"
  exit "$rc"
}
# shellcheck disable=SC2329  # run by the signal traps
on_signal() {
  if [ -n "$moved" ]; then
    echo "land: stopped by a signal; main had already moved to $moved." >&2
  else
    echo "land: stopped by a signal; nothing landed." >&2
  fi
  leave "$1"
}
watch_signals() {
  trap 'on_signal 130' INT
  trap 'on_signal 143' TERM
  trap 'on_signal 129' HUP
}
trap cleanup EXIT
watch_signals

i=0
for b in "${branches[@]}"; do
  [ "refs/heads/$b" != "$main_ref" ] || refuse "main cannot be landed on itself"
  git -C "$repo" show-ref --verify -q "refs/heads/$b" || refuse "no local branch $b"
  # A merge from upstream lands by hand, as a true merge commit. Squashed,
  # main would have upstream's files and none of its history, and the next
  # upstream merge would conflict with all of it.
  if git -C "$repo" show-ref --verify -q refs/remotes/upstream/main; then
    for shared in $(git -C "$repo" merge-base --all "refs/heads/$b" refs/remotes/upstream/main); do
      git -C "$repo" merge-base --is-ancestor "$shared" "$main_ref" ||
        refuse "$b brings commits of upstream/main that main does not have. A merge from upstream lands by hand as a true merge commit, never squashed (docs/fork.md, Merging upstream). Nothing landed."
    done
  fi
  for ((j = 0; j < i; j++)); do
    [ "${branches[j]}" != "$b" ] || refuse "$b is given twice"
  done
  f=${messages[i]}
  if [ -n "$f" ]; then
    [ -f "$f" ] || refuse "no message file $f (for $b)"
    grep -q '[^[:space:]]' "$f" || refuse "the message file $f (for $b) is empty"
    # A copy, so the message is the one given even after a long wait.
    cp "$f" "$tmp/msg.$i"
  elif [ -z "$dry" ]; then
    refuse "no message file for $b: give -F <file> before each branch"
  fi
  i=$((i + 1))
done

short() { git -C "$repo" rev-parse --short "$1"; }

# The checkout that is on main, if there is one: its path.
checkout_on_main() {
  git -C "$repo" worktree list --porcelain | awk -v ref="$main_ref" '
    /^worktree / { path = substr($0, 10) }
    $0 == "branch " ref { print path }'
}

# The changes to tracked files in the checkout $1, as git status lists
# them. Untracked files do not count.
checkout_changes() {
  git -C "$1" --no-optional-locks status --porcelain --untracked-files=no
}

# One loud line when the gate is not the repo's.
warn_if_not_the_gate() {
  [ "$gate" = "$default_gate" ] ||
    say "WARNING: --gate was given, so the repo's gate (the tools' tests, go-check and the page checks) does NOT run. In its place: $gate"
}

# One line on the newest full pass of the page checks
# (tools/page-test-full-pass.sh): how many landings main has had since,
# and loud when it failed. A gate runs only the checks that guard the
# reader, so the full pass is where the others' failures show. It does
# not stop the landing.
# The full pass that counts is the newest row, of those that ran, of the
# newest commit of main's that has one: a pass by hand on an older commit
# does not hide a failure on a newer one.
say_full_pass() {
  local kept=$common/slk-full-pass row at result failed behind
  row=$(git -C "$repo" rev-list --first-parent --max-count=1000 "$main_ref" | awk -F '\t' 'NR == FNR { if ($3 != "not run") last[$2] = $0; next } !found && $1 in last { print last[$1]; found = 1 }' "$kept/passes.tsv" - 2>/dev/null) || row=''
  if [ -z "$row" ]; then
    say "WARNING: no full pass of the page checks ran on main's last 1000 commits (tools/page-test-full-pass.sh). This landing goes on; its gate runs only the checks that guard the reader."
    return 0
  fi
  at=$(cut -f2 <<<"$row") result=$(cut -f3 <<<"$row") failed=$(cut -f4 <<<"$row")
  behind=$(git -C "$repo" rev-list --first-parent --count "$at..$main_ref")
  if [ "$result" = failed ]; then
    say "WARNING: the newest full pass of the page checks failed, on ${at:0:11} ($(cut -f1 <<<"$row")), $behind landings behind main: ${failed:-no check named; its output: $kept/$at.log}. This landing goes on; its gate runs only the checks that guard the reader."
  else
    say "the newest full pass of the page checks passed, on ${at:0:11} ($(cut -f1 <<<"$row")), $behind landings behind main."
  fi
}

gate_passed_on() {
  [ -f "$passed_dir/$1" ] && grep -Fxq -- "$gate" "$passed_dir/$1"
}

dry_run() {
  local base tip tree out rc result=0 b co changes holder
  base=$(git -C "$repo" rev-parse "$main_ref")
  say "dry run: nothing is changed."
  warn_if_not_the_gate
  say_full_pass
  say "main is $(short "$base")."
  # The merges are tried in an object store of their own beside the
  # repo's, so not even an object is written to the repo.
  mkdir "$tmp/objects"
  export GIT_OBJECT_DIRECTORY=$tmp/objects GIT_ALTERNATE_OBJECT_DIRECTORIES=$common/objects
  tip=$base
  for b in "${branches[@]}"; do
    rc=0
    out=$(git -C "$repo" merge-tree --write-tree --name-only --no-messages "$tip" "refs/heads/$b" 2>&1) || rc=$?
    if [ "$rc" -eq 1 ]; then
      say "$b: conflicts with main$([ "$tip" = "$base" ] || echo ' plus the branches before it') in:"
      printf '%s\n' "$out" | sed 1d | sed 's/^/land:   /'
      say "a landing would refuse (exit 2). No branch after it was tried."
      result=2
      break
    elif [ "$rc" -ne 0 ]; then
      printf '%s\n' "$out" >&2
      refuse "git could not try the merge of $b"
    fi
    tree=$out
    if [ "$tree" = "$(git -C "$repo" rev-parse "$tip^{tree}")" ]; then
      say "$b: brings nothing main does not have. A landing would refuse (exit 3)."
      result=3
      break
    fi
    tip=$(git -C "$repo" -c user.name=land -c user.email=land@localhost commit-tree "$tree" -p "$tip" -m 'dry run')
    say "$b: merges cleanly."
  done
  if [ "$result" -eq 0 ]; then
    tree=$(git -C "$repo" rev-parse "$tip^{tree}")
    if gate_passed_on "$tree"; then
      say "gate: the merged tree $tree already passed it, so it would be skipped: $gate"
    else
      say "gate: it would run on the merged tree $tree: $gate"
    fi
  else
    say "gate: $gate"
  fi
  co=$(checkout_on_main)
  if [ -z "$co" ]; then
    say "no checkout is on main: only the ref would move."
  else
    changes=$(checkout_changes "$co")
    if [ -z "$changes" ]; then
      say "the checkout on main ($co) has no change to a tracked file: it would be updated."
    else
      say "the checkout on main ($co) has changes to tracked files. A landing would refuse (exit 3):"
      printf '%s\n' "$changes" | sed 's/^/land:   /'
      result=3
    fi
  fi
  if holder=$(cat "$lock/holder" 2>/dev/null); then
    say "the landing lock is held by pid $holder: a landing would wait for it."
  fi
  if [ -n "$push" ]; then
    say "it would fetch origin, refuse unless origin's main is this main, and push origin main after the landing."
  else
    say "it would not push."
  fi
  leave "$result"
}
[ -z "$dry" ] || dry_run

# One landing at a time. The lock is a folder; its file `holder` has the
# holder's pid and what it lands. Main itself is guarded by the
# compare-and-swap below, not by this: the lock only keeps a second
# landing from merging and checking against a main about to move.
take_lock() {
  local holder pid told='' empty=0
  mkdir -p "$common/slk-land"
  while ! mkdir "$lock" 2>/dev/null; do
    if ! holder=$(cat "$lock/holder" 2>/dev/null); then
      # Between a holder's mkdir and its file, or just released.
      empty=$((empty + 1))
      if [ "$empty" -eq 10 ]; then
        say "waiting: the lock folder $lock has no holder file. If no landing is running, remove it."
      fi
      sleep 1
      continue
    fi
    pid=${holder%% *}
    if ! kill -0 "$pid" 2>/dev/null; then
      # The holder is gone: a killed landing. The waiter that renames its
      # file takes the lock over; a rename happens for one of them only.
      # A waiter that finds it renamed another file (a landing that took
      # the lock over in between) puts it back.
      if mv "$lock/holder" "$lock/holder.$$" 2>/dev/null; then
        if [ "$(cat "$lock/holder.$$")" = "$holder" ]; then
          rm -f "$lock/holder.$$"
          say "took over the lock of a landing that is gone (pid $holder)."
          break
        fi
        mv "$lock/holder.$$" "$lock/holder" 2>/dev/null || true
      fi
      continue
    fi
    if [ -z "$told" ]; then
      say "waiting for the landing lock, held by pid $holder."
      told=1
    fi
    sleep 2
  done
  have_lock=1
  printf '%s since %s, landing %s\n' "$$" "$(date '+%H:%M:%S')" "${branches[*]}" >"$lock/holder.new"
  mv "$lock/holder.new" "$lock/holder"
}

make_wt() {
  if grep -Fxq "worktree $wt" <<<"$(git -C "$repo" worktree list --porcelain)"; then
    say "removing the landing worktree a killed landing left at $wt."
    git -C "$repo" worktree remove --force "$wt" || refuse "could not remove $wt; nothing landed."
  elif [ -e "$wt" ]; then
    refuse "$wt exists and is not a worktree of this repo: move it away. Nothing landed."
  fi
  # Set first: a signal during the add must not leave the worktree behind.
  made_wt=1
  git -C "$repo" worktree add -q --detach "$wt" "$1" >/dev/null
}

# Squash-merges each branch in the landing worktree, one commit each.
commits=()
merge_all() {
  local i=0 b out conflicts before=''
  commits=()
  for b in "${branches[@]}"; do
    # No rerere: a landing never resolves a conflict. The full ref: a bare
    # name is a tag first, when one has the branch's name.
    if ! out=$(git -C "$wt" -c rerere.enabled=false merge --squash "refs/heads/$b" 2>&1); then
      conflicts=$(git -C "$wt" diff --name-only --diff-filter=U)
      if [ -z "$conflicts" ]; then
        printf '%s\n' "$out" >&2
        refuse "git could not merge $b; nothing landed."
      fi
      {
        echo "land: $b conflicts with main$before in:"
        printf '%s\n' "$conflicts" | sed 's/^/land:   /'
        echo "land: nothing landed. Rebase $b on main in its own worktree and run this again."
      } >&2
      leave 2
    fi
    if git -C "$wt" diff --cached --quiet; then
      refuse "$b brings nothing main$before does not have; nothing landed."
    fi
    git -C "$wt" commit -q --cleanup=whitespace -F "$tmp/msg.$i" >/dev/null ||
      refuse "git could not commit $b; nothing landed."
    commits+=("$(git -C "$wt" rev-parse HEAD)")
    before=' plus the branches before it'
    i=$((i + 1))
  done
}

# keep_timings <seconds> <exit status>: adds the gate's lines to
# $timings_list, from its log. A step runs until the next one starts, the
# last until the gate ends. The gate's command comes in by the
# environment, where a newline in it cannot break awk, and goes out on
# one line.
keep_timings() {
  GATE=$gate awk -v at="$(date '+%Y-%m-%d %H:%M')" -v of="${branches[*]}" -v total="$1" -v rc="$2" '
    BEGIN {
      OFS = "\t"
      gate = ENVIRON["GATE"]
      gsub(/[\t\n]/, " ", gate)
    }
    /^\+ gate step at [0-9]+ s: / {
      s = $5
      sub(/^\+ gate step at [0-9]+ s: /, "")
      if (n++) print at, of, "step", cmd, s - from, "", "", ""
      cmd = $0
      from = s
      next
    }
    /^gate: took [0-9]+ s, exit [0-9]+: / {
      s = $3
      rc_part = $6 + 0
      sub(/^gate: took [0-9]+ s, exit [0-9]+: /, "")
      print at, of, "step", $0, s, "", (rc_part ? "exit " rc_part : "pass"), ""
      next
    }
    /^tools-test: (ok|FAIL) / { sub(/s$/, "", $4); print at, of, "suite", $3, $4, "", ($2 == "ok" ? "pass" : "FAIL"), ""; next }
    $1 ~ /^(pass|FAIL|stop)$/ && $5 == "s" && ($6 == "parallel" || $6 == "alone") {
      waited = match($0, /waited [0-9.]+ s for its slot/) ? substr($0, RSTART + 7, RLENGTH - 22) : 0
      print at, of, "check", $2, $4, waited, $1, $6 ($7 == "again" ? " again" : "")
    }
    END {
      if (n) print at, of, "step", cmd, total - from, "", "", ""
      print at, of, "gate", gate, total, "", (rc ? "exit " rc : "pass"), ""
    }' "$gate_log" >>"$timings_list"
}

# Runs the gate on the merged tree, unless that tree already passed it.
run_gate() {
  local tree=$1 rc=0 started
  if gate_passed_on "$tree"; then
    say "gate skipped: the merged tree $tree already passed it ($passed_dir/$tree)."
    return
  fi
  gate_log=$common/slk-land/gate-$(date +%Y%m%d-%H%M%S)-$$.log
  say "gate: $gate"
  say "  on the merged tree $tree in $wt; its output goes to $gate_log"
  # A process group of its own (set -m), so a signal to this script stops
  # everything the gate started; in the background, so the signal is seen
  # at once and not when the gate ends. In the agent role whoever starts
  # the landing, so tools/go.sh never runs the gate's go in the backend
  # the owner's own sessions run in. And as a landing's: the gate's page
  # checks take the next free slot ahead of every check that waits for
  # one (tools/pagetest/slots.mjs), since every other landing waits on
  # this one. Nothing else may ask for that (slots-test.mjs).
  # Its shell says each command as it starts it, with its own clock
  # (set -x, PS4), for the timings.
  set -m
  started=$SECONDS
  (cd "$wt" && unset PAGE_TEST_CLOCK && export SLK_ROLE=agent PAGE_TEST_LANDING=1 PS4='+ gate step at $SECONDS s: ' && exec sh -xc "$gate") </dev/null >"$gate_log" 2>&1 &
  gate_pid=$!
  set +m
  wait "$gate_pid" || rc=$?
  gate_pid=''
  # Never a reason for a landing to fail.
  keep_timings $((SECONDS - started)) "$rc" || say "could not keep the gate's timings in $timings_list; the landing goes on."
  # What tools/page-test.sh said of each check, and tools/tools-test.sh of
  # each suite, that it ran a second time and saw pass, whether the gate
  # then passed or not.
  second_runs=$(sed -En 's/^(tools-test: )?passed on a second run: /\1/p' "$gate_log")
  [ -z "$second_runs" ] ||
    awk -v at="$(date '+%Y-%m-%d %H:%M')" -v of="${branches[*]}" '{
      sub(/ \(first run failed: /, "\t")
      sub(/\)$/, "")
      print at "\t" of "\t" $0
    }' <<<"$second_runs" >>"$second_runs_list"
  if [ "$rc" -ne 0 ]; then
    {
      tail -n 20 "$gate_log" | sed 's/^/land:   | /'
      echo "land: the gate failed (exit $rc); nothing landed. Its whole output: $gate_log"
    } >&2
    leave 1
  fi
  rm -f "$gate_log"
  mkdir -p "$passed_dir"
  printf '%s\n' "$gate" >>"$passed_dir/$tree"
  say "gate passed."
}

# The paths the landing $1..$2 adds where the checkout on main already has
# a file git does not track, one a line. Git refuses to write over most of
# them; one that an ignore rule names it would overwrite.
untracked_in_the_way() {
  local path
  git -C "$repo" diff --name-only --no-renames --diff-filter=A -z "$1" "$2" |
    while IFS= read -r -d '' path; do
      if [ -e "$co/$path" ] || [ -L "$co/$path" ]; then printf '%s\n' "$path"; fi
    done
}

# Says how to bring the files of the checkout on main from $1 to $2, for a
# checkout whose HEAD a landing moved to $2 and whose files did not follow.
say_how_to_follow() {
  local in_the_way
  in_the_way=$(
    # The tracked files the landing changes that are edited there.
    git -C "$co" --no-optional-locks diff --name-only |
      grep -Fxf <(git -C "$repo" diff --name-only "$1" "$2") || true
    untracked_in_the_way "$1" "$2"
  )
  echo "land:   Its HEAD is the new main and its files are not, so git status there shows what landed as changes that undo it. Do not commit them."
  if [ -n "$in_the_way" ]; then
    echo "land:   In the way of the landing's files:"
    printf '%s\n' "$in_the_way" | sed 's/^/land:     /'
    echo "land:   Copy each aside, then take it out of the way: git checkout -- <file> there for a file git tracks, or move away one it does not. Until then the command below fails the same way."
  fi
  echo "land:   This brings its files to main and keeps its other changes:"
  printf 'land:     git -C %q read-tree -m -u %s %s\n' "$co" "$1" "$2"
}

# Refuses when the checkout that is on main ($co) has a change to a
# tracked file. $1 is added to "nothing landed".
refuse_if_checkout_changed() {
  local changes before now
  [ -n "$co" ] || return 0
  changes=$(checkout_changes "$co") || refuse "git could not read the checkout on main ($co); nothing landed$1."
  [ -n "$changes" ] || return 0
  # A landing that moved main and could not bring this checkout's files
  # along, or was killed between the two, leaves its index at the main
  # before. Committing what git status shows there would undo that landing.
  before=$(git -C "$repo" rev-parse -q --verify "$main_ref@{1}" 2>/dev/null) || before=''
  if [ -n "$before" ] && [[ $(git -C "$repo" reflog show -1 --format=%gs "$main_ref") == land:* ]] &&
    git -C "$co" diff-index --cached --quiet "$before"; then
    now=$(git -C "$repo" rev-parse "$main_ref")
    {
      echo "land: the checkout on main ($co) is behind its HEAD: a landing moved main from $(short "$before") to $(short "$now") and this checkout's files did not follow."
      say_how_to_follow "$before" "$now"
      echo "land: nothing landed$1. Run this again after that."
    } >&2
    leave 3
  fi
  {
    echo "land: the checkout on main ($co) has changes to tracked files:"
    printf '%s\n' "$changes" | sed 's/^/land:   /'
    echo "land: nothing landed$1. The running app is built from that checkout's files, and a landing would move its HEAD under them. Commit those changes or take them out of that checkout, then run this again."
  } >&2
  leave 3
}
# With --push: refuses unless origin's main is this main ($1). The push
# then carries this landing and nothing else, and origin cannot refuse it
# for being behind, which would leave main here and there apart.
refuse_unless_origin_is() {
  local theirs
  git -C "$repo" fetch -q --no-tags origin "+$main_ref:refs/remotes/origin/main" ||
    refuse "git could not fetch origin's main, and --push lands only when origin's main is this main; nothing landed."
  theirs=$(git -C "$repo" rev-parse refs/remotes/origin/main)
  [ "$theirs" != "$1" ] || return 0
  if git -C "$repo" merge-base --is-ancestor "$theirs" "$1"; then
    refuse "main has commits origin does not ($(short "$theirs")..$(short "$1")): a landing without --push, or a commit made on main, came before this one, and --push would push them too; nothing landed. Push them first ($push_cmd), or land without --push."
  fi
  refuse "origin's main ($(short "$theirs")) has commits this main ($(short "$1")) does not; nothing landed. Bring main up to origin's first."
}
gate_kept=' (the gate passed on the merged tree and is recorded: the next run skips it)'

take_lock
say "landing ${branches[*]} on main."
warn_if_not_the_gate
say_full_pass
try=1
while :; do
  base=$(git -C "$repo" rev-parse "$main_ref")
  co=$(checkout_on_main)
  refuse_if_checkout_changed ''
  [ -z "$push" ] || refuse_unless_origin_is "$base"
  make_wt "$base"
  merge_all
  new=${commits[${#commits[@]} - 1]}
  run_gate "$(git -C "$repo" rev-parse "$new^{tree}")"

  if [ "$(git -C "$repo" rev-parse "$main_ref")" = "$base" ]; then
    # Asked again: the gate may have run for half an hour. Then whether
    # the checkout's files could follow to the landed commit, before
    # anything moves: no file git does not track where the landing adds
    # one, and git itself asked without writing.
    co=$(checkout_on_main)
    refuse_if_checkout_changed "$gate_kept"
    if [ -n "$co" ]; then
      in_the_way=$(untracked_in_the_way "$base" "$new")
      if [ -n "$in_the_way" ]; then
        {
          echo "land: the landing adds files where the checkout on main ($co) has files git does not track:"
          printf '%s\n' "$in_the_way" | sed 's/^/land:   /'
          echo "land: nothing landed$gate_kept. Move them away, then run this again."
        } >&2
        leave 3
      fi
      git -C "$co" update-index -q --refresh || true
      # When main moved in this instant, that is why git says no: the
      # compare-and-swap below then starts the landing over.
      err=$(git -C "$co" read-tree -n -m -u "$base" "$new" 2>&1) ||
        [ "$(git -C "$repo" rev-parse "$main_ref")" != "$base" ] ||
        refuse "git could not bring the checkout on main ($co) to the landed commit; nothing landed$gate_kept. $err"
    fi
    # The one place main moves: forward from the commit the merge was
    # made on to the checked commit, and only if main is still that
    # commit. No signal stops the script from here until the checkout's
    # files and the marks have followed: one that arrived while main moved
    # would leave the checkout's HEAD moved and its files not.
    trap '' INT TERM HUP
    if git -C "$repo" update-ref -m "land: ${branches[*]}" "$main_ref" "$new" "$base" 2>/dev/null; then
      # Nothing that can fail stands between the move and set +e below.
      moved=$new
      break
    fi
    watch_signals
  fi
  now=$(git -C "$repo" rev-parse "$main_ref")
  [ "$now" != "$base" ] || refuse "git could not move main from $(short "$base") to $(short "$new"); nothing landed."
  [ "$try" -lt 3 ] || refuse "main moved during each of $try tries (it is $(short "$now") now); nothing landed. Run this again."
  say "main moved from $(short "$base") to $(short "$now") while this landing merged and checked: someone moved it without tools/land.sh. Starting over on the new main."
  remove_wt
  try=$((try + 1))
done

# Main has moved. Every step from here says what it could not do and goes
# on; none of them takes the landing back.
set +e
rc=0
moved=$(short "$new") || moved=$new
say "landed on main, $(short "$base")..$moved:"
git -C "$repo" log --reverse --format='land:   %h %s' "$base..$new"

if [ -z "$co" ]; then
  say "no checkout is on main: only the ref moved."
# What a checkout does when a branch moves: files go from the old commit
# to the new one, and git refuses, changing nothing, if a file is in the
# way. It was asked a moment ago and said it could.
elif err=$(git -C "$co" read-tree -m -u "$base" "$new" 2>&1); then
  say "the checkout on main ($co) is now at $moved."
else
  say "the checkout on main ($co) changed in the instant before main moved, and git would not bring its files to $moved: $err"
  say_how_to_follow "$base" "$new"
  rc=4
fi

i=0
for b in "${branches[@]}"; do
  git -C "$repo" config "branch.$b.landed" "${commits[i]}" || {
    say "could not mark $b landed: git config branch.$b.landed ${commits[i]}"
    rc=4
  }
  i=$((i + 1))
done
say "marked landed (branch.<name>.landed): ${branches[*]}. The branches and their worktrees are left as they are."
remove_wt
watch_signals

if [ -n "$push" ]; then
  if git -C "$repo" push --no-follow-tags origin "$main_ref:$main_ref"; then
    say "pushed origin main."
  else
    say "the push failed: main moved here and origin did not. To push: $push_cmd"
    rc=4
  fi
else
  say "not pushed. To push: $push_cmd"
fi

if [ -n "$second_runs" ]; then
  say "checks of the gate that failed and passed on their second run (the rows to fix, listed in $second_runs_list):"
  printf '%s\n' "$second_runs" | sed 's/^/land:   /'
fi

# Nothing else runs after a landing. A step that reaches the running app
# (tools/gui-refresh.sh) is not called from here: it would act for the
# owner on every landing, and needs a review of its own first.
leave "$rc"

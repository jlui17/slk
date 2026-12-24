#!/usr/bin/env bash
# Stops tools/land.sh at each of its git calls in turn, checks what that
# leaves, then runs the landing again and checks that it ends where a
# clean landing does. The calls are land.sh's own: a clean landing is
# traced first through a `git` on PATH that counts them, so a git call
# added to land.sh is a new case with no edit here. At each call, four
# faults:
#   fail         the call exits 1 and does nothing
#   kill-before  land.sh is killed outright (kill -9) before the call runs
#   kill-after   the call runs, then land.sh is killed outright
#   term-after   the call runs, then land.sh gets TERM
# After each: the branch is where it was; main is the commit it was, or
# one commit on top of it whose tree the gate ran on; exit 1, 2 or 3 means
# everything is as it was found; exit 0 or 4 means main moved. Then the
# same command again, with each command a landing printed run as printed
# (read-tree for the checkout's files, the mark, the push), must end with
# the branch on main once, the checkout on main clean and at main, the
# branch marked, origin at main, no lock, no landing worktree and nothing
# written beside the repo.
#
# One end is allowed that is not that: a landing killed outright after
# main moved and before its mark leaves the branch on main and not marked
# landed, and no later run marks it (the next says the branch brings
# nothing). $unmarked_allowed cases end so; one more, or one fewer, fails.
#
# Throwaway repos in a temp folder, as tools/land-test.sh makes them: no
# case can reach this repo. Needs git and a shell.
#   tools/land-fault-test.sh               every call, every fault
#   tools/land-fault-test.sh 17 [fail]     call 17 only, [that fault only]
#   -v first also prints what each landing said
# LAND_FAULT_JOBS is how many cases run at once (8).
set -uo pipefail
unmarked_allowed=10
verbose=''
[ "${1:-}" != -v ] || { verbose=1 && shift; }
only_call=${1:-} only_kind=${2:-}
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-land-fault-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/shim" "$tmp/said"

export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME='Land Fault Test' GIT_AUTHOR_EMAIL=land-fault-test@example.invalid
export GIT_COMMITTER_NAME='Land Fault Test' GIT_COMMITTER_EMAIL=land-fault-test@example.invalid

# The git land.sh finds first. It writes each call's words to $FAULT_LOG,
# and at call number $FAULT_AT does $FAULT_KIND to the land.sh whose pid
# is in the file $FAULT_PID. Only land.sh's own calls have $FAULT_LOG:
# what git starts itself, and the gate, do not.
REAL_GIT=$(command -v git)
export REAL_GIT
cat >"$tmp/shim/git" <<'EOF'
#!/bin/sh
[ -n "${FAULT_LOG:-}" ] || exec "$REAL_GIT" "$@"
log=$FAULT_LOG
unset FAULT_LOG
echo "$*" >>"$log"
[ "$(($(wc -l <"$log")))" -eq "${FAULT_AT:-0}" ] || exec "$REAL_GIT" "$@"
case $FAULT_KIND in
  fail) exit 1 ;;
  kill-before)
    kill -9 "$(cat "$FAULT_PID")"
    exit 1
    ;;
  kill-after)
    "$REAL_GIT" "$@"
    rc=$?
    kill -9 "$(cat "$FAULT_PID")"
    exit "$rc"
    ;;
  term-after)
    "$REAL_GIT" "$@"
    rc=$?
    kill -TERM "$(cat "$FAULT_PID")"
    exit "$rc"
    ;;
esac
EOF
chmod +x "$tmp/shim/git"

# The stand-in gate writes down the tree it ran on.
cat >"$tmp/gate.sh" <<'EOF'
#!/bin/sh
git rev-parse 'HEAD^{tree}' >>"$GATE_RUNS"
EOF
gate="FAULT_LOG= sh $tmp/gate.sh"

# new_repo <folder>: in it a repo $r with main checked out and land.sh in
# its tools/, a bare origin it has pushed to, an upstream/main, and a
# branch feat in a worktree of its own that changes a.txt.
new_repo() {
  d=$1
  r=$d/repo origin=$d/origin.git
  mkdir -p "$d/tmp"
  export TMPDIR=$d/tmp GATE_RUNS=$d/gate-runs
  git init -q --bare -b main "$origin"
  git init -q -b main "$r"
  case $(cd "$r" && cd "$(git rev-parse --git-common-dir)" && pwd -P) in
    "$tmp"/*) ;;
    *)
      echo "land-fault-test: $r is not a repo of its own under $tmp; stopping" >&2
      exit 99
      ;;
  esac
  mkdir -p "$r/tools" "$r/.claude/worktrees"
  cp "$here/land.sh" "$r/tools/land.sh"
  printf '.claude/worktrees/\n' >"$r/.gitignore"
  echo a >"$r/a.txt"
  git -C "$r" add -A
  git -C "$r" commit -q -m base
  git -C "$r" remote add origin "$origin"
  git -C "$r" push -q origin main
  base=$(git -C "$r" rev-parse main)
  git -C "$r" update-ref refs/remotes/upstream/main "$base"
  git -C "$r" worktree add -q -b feat "$r/.claude/worktrees/feat" main
  echo 'a, changed' >"$r/.claude/worktrees/feat/a.txt"
  git -C "$r/.claude/worktrees/feat" commit -q -am 'feat: done'
  feat_tip=$(git -C "$r" rev-parse feat)
  printf 'feat: the feature in one line\n' >"$d/msg"
}
# land: the landing, as a person runs it; $out, $rc.
land() {
  out=$("$r/tools/land.sh" --gate "$gate" --push -F "$d/msg" feat 2>&1)
  rc=$?
  said "$out"
}
# faulty <call> <fault>: the same landing through the counting git.
faulty() {
  : >"$d/calls"
  out=$(PATH="$tmp/shim:$PATH" FAULT_LOG=$d/calls FAULT_AT=$1 FAULT_KIND=$2 FAULT_PID=$d/pid \
    sh -c 'echo $$ >"$FAULT_PID"; exec "$@"' sh "$r/tools/land.sh" --gate "$gate" --push -F "$d/msg" feat 2>&1)
  rc=$?
  said "$out"
}
said() { [ -z "$verbose" ] || printf '%s\n' "$1" | sed 's/^/        > /'; }
names() { find "$1" -mindepth 1 -maxdepth 1 -exec basename {} \; 2>/dev/null | sort | tr '\n' ' '; }
# What a landing left in the git dir's slk-land, but the timings, which
# every gate that ran adds to and which are kept.
leftovers() { names "$r/.git/slk-land" | sed 's/timings\.tsv //'; }
# What a landing that did not move main must leave as it found it.
state() {
  git -C "$r" for-each-ref
  git -C "$r" worktree list --porcelain
  git -C "$r" status --porcelain
  git -C "$r" config --get-regexp '^branch\..*\.landed$'
  names "$r/.claude/worktrees"
  leftovers
  names "$d/tmp"
  git -C "$origin" for-each-ref
}
# as_printed <what a landing said>: runs each command it gave for what it
# could not do itself.
as_printed() {
  local cmd
  # The checkout's files, after main moved without them.
  cmd=$(printf '%s\n' "$1" | sed -n 's/^land:     \(git -C .* read-tree -m -u .*\)$/\1/p' | head -n 1)
  [ -z "$cmd" ] || (eval "$cmd") >/dev/null 2>&1
  # The mark.
  cmd=$(printf '%s\n' "$1" | sed -n 's/^land: could not mark .* landed: \(git config .*\)$/\1/p' | head -n 1)
  [ -z "$cmd" ] || (cd "$r" && eval "$cmd") >/dev/null 2>&1
  # The push.
  cmd=$(printf '%s\n' "$1" | sed -n -e 's/.*main moved here and origin did not\. To push: \(git push .*\)$/\1/p' \
    -e 's/.*Push them first (\(git push [^)]*\)).*/\1/p' | head -n 1)
  [ -z "$cmd" ] || (cd "$r" && eval "$cmd") >/dev/null 2>&1
}

# one_case <call> <fault> <the call's words>: one line, ok or FAIL.
one_case() {
  local k=$1 kind=$2 what=$3 problems='' before now moved='' first_rc reruns=0 landed mark unmarked=''
  problem() { problems="$problems
          $1"; }
  new_repo "$tmp/c/$k-$kind"
  before=$(state)
  faulty "$k" "$kind"
  first_rc=$rc
  now=$(git -C "$r" rev-parse refs/heads/main)

  [ "$(git -C "$r" rev-parse refs/heads/feat)" = "$feat_tip" ] || problem "the branch is not where it was"
  if [ "$now" != "$base" ]; then
    moved=moved
    [ "$(git -C "$r" rev-parse "$now^@")" = "$base" ] || problem "main is not one commit on top of where it was"
    grep -Fxq "$(git -C "$r" rev-parse "$now^{tree}")" "$GATE_RUNS" 2>/dev/null ||
      problem "main moved to a tree the gate did not run on"
  fi
  case $kind:$rc in
    kill-*:137) ;;
    *:0 | *:4) [ -n "$moved" ] || problem "exit $rc, and main did not move" ;;
    *:1 | *:2 | *:3) [ -z "$moved" ] || problem "exit $rc, and main moved: $(printf '%s\n' "$out" | tail -n 1)" ;;
    term-after:143)
      [ -z "$moved" ] || case $out in
        *'main had already moved'*) ;;
        *) problem "stopped by TERM with main moved, and it does not say main moved" ;;
      esac
      ;;
    *) problem "exit $rc: $(printf '%s\n' "$out" | tail -n 1)" ;;
  esac
  if [ -z "$moved" ] && [ "$rc" -ne 137 ] && [ "$(state)" != "$before" ]; then
    problem "exit $rc with main where it was, but not everything is as it was found:
$(diff <(printf '%s\n' "$before") <(state) | sed 's/^/            /')"
  fi

  # The same command again, until it lands or says the branch is on main.
  as_printed "$out"
  while [ "$reruns" -lt 5 ]; do
    reruns=$((reruns + 1))
    land
    [ "$rc" -ne 0 ] || break
    case $out in *'feat brings nothing main does not have'*) break ;; esac
    as_printed "$out"
  done
  landed=$(git -C "$r" rev-parse refs/heads/main)
  [ "$(git -C "$r" log --format=%s "$base..refs/heads/main")" = 'feat: the feature in one line' ] ||
    problem "after $reruns more runs the branch is not on main once: $(git -C "$r" log --format=%s "$base..refs/heads/main" | tr '\n' '|') (the last run: exit $rc, $(printf '%s\n' "$out" | tail -n 1))"
  [ "$(cat "$r/a.txt") $(git -C "$r" rev-parse HEAD)$(git -C "$r" status --porcelain)" = "a, changed $landed" ] ||
    problem "the checkout on main is not clean and at main: a.txt is '$(cat "$r/a.txt")', git status says '$(git -C "$r" status --porcelain)'"
  mark=$(git -C "$r" config branch.feat.landed)
  case $kind:$moved:$mark in
    *:"$landed") ;;
    kill-*:moved:) unmarked=', NOT MARKED landed' ;;
    *) problem "the branch is not marked landed with main's commit: branch.feat.landed is '$mark'" ;;
  esac
  [ "$(git -C "$origin" rev-parse refs/heads/main)" = "$landed" ] || problem "origin's main is not main"
  [ "$(leftovers)" = '' ] || problem "left in the git dir's slk-land: $(leftovers)"
  [ "$(names "$r/.claude/worktrees")$(git -C "$r" worktree list --porcelain | grep -c '_land$')" = 'feat 0' ] ||
    problem "a landing worktree is left: $(names "$r/.claude/worktrees")"
  [ "$(names "$d")" = 'calls gate-runs msg origin.git pid repo tmp ' ] || problem "written beside the repo: $(names "$d")"
  [ "$(git -C "$r" status --porcelain --ignored)" = '!! .claude/' ] ||
    problem "written into the checkout: $(git -C "$r" status --porcelain --ignored | tr '\n' ' ')"
  case $kind in
    kill-*) ;; # a landing killed outright cannot remove its temp folder
    *) [ "$(names "$d/tmp")" = '' ] || problem "left in the temp folder: $(names "$d/tmp")" ;;
  esac

  what="call $k $kind: $what"
  if [ -z "$problems" ]; then
    printf '  ok    %s: exit %s, main %s; on main after %s more%s\n' "$what" "$first_rc" "${moved:-stayed}" "$reruns" "$unmarked"
  else
    printf '  FAIL  %s: exit %s, main %s%s\n' "$what" "$first_rc" "${moved:-stayed}" "$problems"
  fi
}

echo "a clean landing, traced"
new_repo "$tmp/c/trace"
faulty 0 none
calls=$(($(wc -l <"$d/calls")))
if [ "$rc" -ne 0 ] || [ "$calls" -eq 0 ] || [ "$(git -C "$origin" rev-parse refs/heads/main)" = "$base" ]; then
  printf '  FAIL  the traced landing: exit %s, %s git calls\n%s\n' "$rc" "$calls" "$out"
  echo "land-fault-test: the clean landing FAILED, so no fault was tried"
  exit 1
fi
printf '  ok    exit 0, landed and pushed, in %s git calls\n' "$calls"
cp "$d/calls" "$tmp/calls"

echo "each git call, failed and stopped"
jobs=${LAND_FAULT_JOBS:-8} running=0 cases=0
k=0
while IFS= read -r words; do
  k=$((k + 1))
  [ -z "$only_call" ] || [ "$only_call" = "$k" ] || continue
  # The call's words without the throwaway's paths.
  words=$(printf '%s' "$words" | sed "s|$tmp/c/trace/||g" | cut -c1-70)
  for kind in fail kill-before kill-after term-after; do
    [ -z "$only_kind" ] || [ "$only_kind" = "$kind" ] || continue
    cases=$((cases + 1))
    one_case "$k" "$kind" "$words" >"$tmp/said/$(printf '%03d' "$k").$kind" 2>&1 &
    running=$((running + 1))
    if [ "$running" -ge "$jobs" ]; then
      wait
      running=0
    fi
  done
done <"$tmp/calls"
wait

# Keeping the gate's timings never fails or blocks a landing: not when
# the file cannot be written, not when the gate's command holds a newline.
timings_case() {
  local name=$1 problems=''
  problem() { problems="$problems
          $1"; }
  new_repo "$tmp/c/timings-$name"
  case $name in
    unwritable) mkdir -p "$r/.git/slk-land/timings.tsv" ;; # a folder where the file goes
    newline) gate="$gate
true" ;;
  esac
  land
  [ "$rc" -eq 0 ] || problem "exit $rc: $(printf '%s\n' "$out" | tail -n 3)"
  [ "$(git -C "$origin" rev-parse refs/heads/main)" = "$(git -C "$r" rev-parse refs/heads/main)" ] &&
    [ "$(git -C "$r" rev-parse refs/heads/main)" != "$base" ] || problem "main did not land and go to origin"
  case $name in
    unwritable) case $out in *"could not keep the gate's timings"*) ;; *) problem "it does not say it could not keep the timings" ;; esac ;;
    newline) [ "$(tail -n 1 "$r/.git/slk-land/timings.tsv" | cut -f3,4)" = "gate	FAULT_LOG= sh $tmp/gate.sh true" ] ||
      problem "the gate's line is not one line with the newline as a space: $(tail -n 2 "$r/.git/slk-land/timings.tsv" | tr '\t' '|')" ;;
  esac
  if [ -z "$problems" ]; then
    printf '  ok    timings %s: landed, exit 0\n' "$name"
  else
    printf '  FAIL  timings %s:%s\n' "$name" "$problems"
  fi
}
if [ -z "$only_call" ]; then
  echo "keeping the gate's timings, failed"
  for name in unwritable newline; do
    cases=$((cases + 1))
    timings_case "$name" >"$tmp/said/zzz.timings-$name" 2>&1
  done
fi
cat "$tmp/said"/* 2>/dev/null
failed=$(cat "$tmp/said"/* 2>/dev/null | grep -c '^  FAIL  ')
reported=$(cat "$tmp/said"/* 2>/dev/null | grep -c '^  \(ok  \|FAIL\)  ')
unmarked=$(cat "$tmp/said"/* 2>/dev/null | grep -c '^  ok  .*NOT MARKED landed$')

echo
if [ "$cases" -eq 0 ]; then
  echo "land-fault-test: no such case: the traced landing made $calls git calls, and the faults are fail, kill-before, kill-after, term-after"
  exit 1
fi
if [ "$failed" -gt 0 ] || [ "$reported" -ne "$cases" ]; then
  echo "land-fault-test: $failed of $cases cases FAILED ($((cases - reported)) said nothing); $calls git calls, 4 faults each. One again: tools/land-fault-test.sh -v <call> <fault>"
  exit 1
fi
if [ -z "$only_call" ] && [ "$unmarked" -ne "$unmarked_allowed" ]; then
  echo "land-fault-test: FAILED: $unmarked cases left the branch on main and NOT MARKED landed, and $unmarked_allowed are allowed (a landing killed outright between the move of main and the mark). More: a step was put between the two in tools/land.sh; move it after the mark. Fewer: set unmarked_allowed=$unmarked in tools/land-fault-test.sh."
  exit 1
fi
echo "land-fault-test: all $cases cases passed ($calls git calls, 4 faults each; $unmarked left the branch not marked landed, as allowed)"

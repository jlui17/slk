#!/usr/bin/env bash
# Tests tools/land.sh against throwaway repos it makes in a temp folder,
# with a stand-in gate. Needs git and a shell: no docker, go or node.
# Every landing here runs the copy of land.sh inside a throwaway repo, and
# land.sh works on the repo it sits in, so no case can reach this repo.
# tools/tools-test.sh runs it; alone: tools/land-test.sh       (-v also
# prints what land.sh said)
set -uo pipefail
verbose=''
[ "${1:-}" != -v ] || verbose=1
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR
# A landing's gate runs this suite with the variable set: the landings
# here must set it themselves.
unset PAGE_TEST_LANDING

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-land-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
# land.sh's own temp folders go inside this one: a landing killed outright
# cannot remove its own.
mkdir "$tmp/tmp"
export TMPDIR=$tmp/tmp

# The throwaway repos read no git config but their own. Every commit and
# every reflog entry this test makes carries this identity, so the last
# check can tell this test's work from anyone else's.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME='Land Test' GIT_AUTHOR_EMAIL=land-test@example.invalid
export GIT_COMMITTER_NAME='Land Test' GIT_COMMITTER_EMAIL=land-test@example.invalid

# A git that runs $SHIM_DO once, before or after ($SHIM_WHEN) the first
# git command whose words hold $SHIM_AT: for what happens in the instant
# around one of land.sh's own git commands. $LAND_PID is the land.sh that
# ran that command.
REAL_GIT=$(command -v git)
export REAL_GIT
mkdir "$tmp/shim"
cat >"$tmp/shim/git" <<'EOF'
#!/bin/sh
if [ -n "${SHIM_AT:-}" ] && [ ! -e "$SHIM_DONE" ]; then
  case " $* " in
    *" $SHIM_AT "*)
      touch "$SHIM_DONE"
      LAND_PID=$PPID
      if [ "$SHIM_WHEN" = before ]; then
        eval "$SHIM_DO"
      else
        "$REAL_GIT" "$@"
        rc=$?
        eval "$SHIM_DO"
        exit "$rc"
      fi
      ;;
  esac
fi
exec "$REAL_GIT" "$@"
EOF
chmod +x "$tmp/shim/git"
# What someone else does when they commit on main in its checkout.
# shellcheck disable=SC2016  # expanded when the shim runs it
someone_else='cd "$MAIN_CHECKOUT" && echo x >>other.txt && git add other.txt && git commit -q -m "someone else'"'"'s commit"'

# The stand-in gate. It runs where land.sh runs the gate, and writes that
# folder and the tree it found there to $GATE_RUNS, one line a run. It
# also says $GATE_SAYS, as a gate's page checks say their lines.
cat >"$tmp/gate.sh" <<'EOF'
#!/bin/sh
echo "$(pwd -P) $(git rev-parse 'HEAD^{tree}')" >>"$GATE_RUNS"
echo "${SLK_ROLE:-none}" >"$GATE_RUNS.role"
echo "${PAGE_TEST_LANDING:-none}" >"$GATE_RUNS.landing"
echo "${PAGE_TEST_CLOCK:-as listed}" >"$GATE_RUNS.clock"
echo "stand-in gate: ${GATE_MODE:-pass}"
[ -z "${GATE_SAYS:-}" ] || printf '%s\n' "$GATE_SAYS"
someone_else_commits() {
  (cd "$MAIN_CHECKOUT" && echo x >>other.txt && git add other.txt &&
    git commit -q -m "someone else's commit")
}
case ${GATE_MODE:-pass} in
  pass) ;;
  fail)
    echo "FAIL some-check"
    exit 7
    ;;
  slow)
    echo "start $$" >>"$GATE_TIMES"
    sleep 2
    echo "end $$" >>"$GATE_TIMES"
    ;;
  move-main-once)
    [ -e "$GATE_MOVED" ] || someone_else_commits
    touch "$GATE_MOVED"
    ;;
  move-main-always) someone_else_commits ;;
  change-checkout) echo 'b, mine' >"$MAIN_CHECKOUT/b.txt" ;;
  hang)
    echo $$ >"$GATE_PID"
    exec sleep 60
    ;;
esac
EOF

checks=0 failed=0
ok() {
  checks=$((checks + 1))
  printf '  ok    %s\n' "$1"
}
bad() {
  checks=$((checks + 1))
  failed=$((failed + 1))
  printf '  FAIL  %s\n' "$1"
  printf '%s\n' "$2" | sed 's/^/          /'
}
# is <what> <got> <want>
is() {
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got:  $2
want: $3"; fi
}
# has <what> <text> <a string it must hold>
has() {
  case $2 in
    *"$3"*) ok "$1" ;;
    *) bad "$1" "no \"$3\" in:
$2" ;;
  esac
}
hasnt() {
  case $2 in
    *"$3"*) bad "$1" "\"$3\" in:
$2" ;;
    *) ok "$1" ;;
  esac
}

# new_repo <name>: a repo $r with main checked out, a bare origin it has
# pushed to, and land.sh in its tools/. $base is main.
new_repo() {
  r=$tmp/$1
  origin=$tmp/$1-origin.git
  git init -q --bare -b main "$origin"
  git init -q -b main "$r"
  case $(cd "$r" && cd "$(git rev-parse --git-common-dir)" && pwd -P) in
    "$tmp"/*) ;;
    *)
      echo "land-test: $r is not a repo of its own under $tmp; stopping" >&2
      exit 99
      ;;
  esac
  mkdir -p "$r/tools" "$r/.claude/worktrees"
  cp "$here/land.sh" "$r/tools/land.sh"
  printf '.claude/worktrees/\n' >"$r/.gitignore"
  printf 'one\ntwo\nthree\n' >"$r/shared.txt"
  for f in a b c; do echo "$f" >"$r/$f.txt"; done
  git -C "$r" add -A
  git -C "$r" commit -q -m base
  git -C "$r" remote add origin "$origin"
  git -C "$r" push -q origin main
  base=$(git -C "$r" rev-parse main)
  export GATE_RUNS=$r.gate-runs MAIN_CHECKOUT=$r
}
# commit_on_main <file> <content> <subject>: main moves in its checkout.
commit_on_main() {
  echo "$2" >"$r/$1"
  git -C "$r" commit -q -am "$3"
  base=$(git -C "$r" rev-parse main)
}
# branch <name> <file> <content>: a branch off main in a worktree of its
# own, as agents have, with two commits, and its message in $tmp/<name>.msg.
branch() {
  local w=$r/.claude/worktrees/$1
  git -C "$r" worktree add -q -b "$1" "$w" main
  echo wip >"$w/$2"
  git -C "$w" add "$2"
  git -C "$w" commit -q -m "$1: wip"
  echo "$3" >"$w/$2"
  git -C "$w" commit -q -am "$1: done"
  printf '%s: the feature in one line\n\nWhy, in a paragraph.\n\nCo-Authored-By: Some Agent <agent@example.invalid>\n' "$1" >"$tmp/$1.msg"
}
# land <args>: runs the repo's land.sh with the stand-in gate; $out, $rc.
land() {
  out=$("$r/tools/land.sh" --gate "sh $tmp/gate.sh" "$@" 2>&1)
  rc=$?
  said "$out"
}
# shimmed <git words> <before|after> <what to do> <land.sh's args>: a
# landing during which that is done once, around that git command.
shimmed() {
  local at=$1 when=$2 do=$3
  shift 3
  rm -f "$tmp/shim-done"
  out=$(PATH="$tmp/shim:$PATH" SHIM_AT=$at SHIM_WHEN=$when SHIM_DO=$do SHIM_DONE=$tmp/shim-done \
    "$r/tools/land.sh" --gate "sh $tmp/gate.sh" "$@" 2>&1)
  rc=$?
  said "$out"
}
said() { [ -z "$verbose" ] || printf '%s\n' "$1" | sed 's/^/        > /'; }
# The names in a folder, on one line.
names() { find "$1" -mindepth 1 -maxdepth 1 -exec basename {} \; | sort | tr '\n' ' '; }
gate_runs() { [ -f "$GATE_RUNS" ] && wc -l <"$GATE_RUNS" | tr -d ' ' || echo 0; }
landed_since() { git -C "$r" log --reverse --format=%s "$1..main" | tr '\n' '|'; }
# What a refused landing must leave as it found it.
state() {
  git -C "$r" for-each-ref
  git -C "$r" worktree list --porcelain
  git -C "$r" status --porcelain
  git -C "$r" config --get-regexp '^branch\..*\.landed$'
  names "$r/.claude/worktrees"
  names "$r/.git/slk-land" 2>/dev/null
  [ -e "$origin" ] && git -C "$origin" for-each-ref
}
# Every file and folder of the repo, .git included, with a checksum.
snapshot() {
  (cd "$r" && find . | sort && find . -type f | sort | xargs cksum)
}

echo "a clean landing"
new_repo clean
branch feat a.txt 'a, changed'
feat_tip=$(git -C "$r" rev-parse feat)
PAGE_TEST_CLOCK=jump land -F "$tmp/feat.msg" feat
is "exit 0" "$rc" 0
is "main moved forward by one commit" "$(git -C "$r" rev-list --count "$base..main")" 1
is "the commit's only parent is the main it started from: a squash, no merge commit" "$(git -C "$r" rev-parse 'main^@')" "$base"
is "its message is the file's, the trailer as the file has it" "$(git -C "$r" log -1 --format=%B main)" "$(cat "$tmp/feat.msg")"
is "its author and committer are the caller's" "$(git -C "$r" log -1 --format='%an <%ae>, %cn <%ce>' main)" 'Land Test <land-test@example.invalid>, Land Test <land-test@example.invalid>'
is "the main checkout has the change" "$(cat "$r/a.txt")" 'a, changed'
is "the main checkout is clean" "$(git -C "$r" status --porcelain)" ''
is "the branch is marked landed with its commit" "$(git -C "$r" config branch.feat.landed)" "$(git -C "$r" rev-parse main)"
is "the branch is where it was" "$(git -C "$r" rev-parse feat)" "$feat_tip"
is "the branch's worktree is still there, and the landing worktree is gone" "$(names "$r/.claude/worktrees")" 'feat '
is "the lock and the gate's output are gone; its timings are kept" "$(names "$r/.git/slk-land")" 'timings.tsv '
is "the gate ran once, in the landing worktree, on the tree that landed" "$(cat "$GATE_RUNS")" "$r/.claude/worktrees/_land $(git -C "$r" rev-parse 'main^{tree}')"
is "origin was not pushed" "$(git -C "$origin" rev-parse main)" "$base"
has "it prints the push command" "$out" 'not pushed. To push: git push --no-follow-tags origin refs/heads/main:refs/heads/main'
has "it says, loudly, that the gate was not the repo's" "$out" "land: WARNING: --gate was given, so the repo's gate (the tools' tests, go-check and the page checks) does NOT run. In its place: sh $tmp/gate.sh"
is "the gate ran in the agent role" "$(cat "$GATE_RUNS.role")" agent
is "the gate ran as a landing's, so its page checks go ahead of the checks that wait for a slot" "$(cat "$GATE_RUNS.landing")" 1
is "each of its page checks is on the clock its list says, whatever clock the lander's shell names" "$(cat "$GATE_RUNS.clock")" 'as listed'
hasnt "it says nothing of a second run" "$out" 'second run'
new_repo started-in-the-user-role
branch feat a.txt 'a, changed'
out=$(env -u CLAUDECODE SLK_ROLE=user "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/feat.msg" feat 2>&1)
is "started outside an agent session in the user role, the gate still runs in the agent role" "$? $(cat "$GATE_RUNS.role")" '0 agent'

echo "a conflict"
new_repo conflict
branch good a.txt 'a, changed'
branch clash shared.txt 'theirs'
commit_on_main shared.txt 'ours' 'main changes the same lines'
before=$(state)
land -F "$tmp/good.msg" good -F "$tmp/clash.msg" clash
is "exit 2" "$rc" 2
has "it names the branch" "$out" 'clash conflicts with main plus the branches before it in:'
has "it names the file" "$out" 'land:   shared.txt'
is "main, the main checkout, the marks, the worktrees and origin are as they were; no lock" "$(state)" "$before"
is "the branch that merged before the conflict did not land either" "$(git -C "$r" rev-parse main)" "$base"
is "the gate did not run" "$(gate_runs)" 0

echo "a failing gate"
new_repo gate-fails
branch feat a.txt 'a, changed'
before=$(state)
GATE_MODE=fail land -F "$tmp/feat.msg" feat
is "exit 1" "$rc" 1
log=$(printf '%s\n' "$out" | sed -n 's/.*Its whole output: //p')
has "it says where the gate's output is, and the file holds it" "$(cat "$log" 2>&1)" 'FAIL some-check'
rm -f "$log" "$r/.git/slk-land/timings.tsv"
is "but for that file and the timings: main, the main checkout, the marks, the worktrees and origin are as they were; no lock" "$(state)" "$before"
is "no tree is recorded as passed" "$(names "$r/.git/slk-checks" 2>/dev/null)" ''

echo "a gate whose checks needed a second run"
new_repo second-run
branch feat a.txt 'a, changed'
branch next b.txt 'b, changed'
list=$r/.git/slk-land/second-runs.tsv
# What tools/tools-test.sh says of each such suite and tools/page-test.sh
# of each such check, among their other lines.
GATE_SAYS='tools-test: ok    land         158s
tools-test: passed on a second run: claude-host (first run failed: test_a_host_that_does_not_answer (test_host.Host.test_a_host_that_does_not_answer))
tools-test: all 2 suites passed (900s)
static   173 passed, 0 failed
passed on a second run: session (first run failed: y about 250 ms after Ctrl+E (a card hidden and shown again) allows nothing; Undo names the move)
passed on a second run: box-contract (first run failed: the box keeps its height)
all passed' land -F "$tmp/feat.msg" feat
is "exit 0" "$rc" 0
is "the landing's last lines name each suite and check and the rows that failed first, and the list they are added to" "$(printf '%s\n' "$out" | tail -n 4)" "land: checks of the gate that failed and passed on their second run (the rows to fix, listed in $list):
land:   tools-test: claude-host (first run failed: test_a_host_that_does_not_answer (test_host.Host.test_a_host_that_does_not_answer))
land:   session (first run failed: y about 250 ms after Ctrl+E (a card hidden and shown again) allows nothing; Undo names the move)
land:   box-contract (first run failed: the box keeps its height)"
is "the list has a line for each: the branch landed, the check, and its rows" "$(cut -f2- "$list")" "feat	tools-test: claude-host	test_a_host_that_does_not_answer (test_host.Host.test_a_host_that_does_not_answer)
feat	session	y about 250 ms after Ctrl+E (a card hidden and shown again) allows nothing; Undo names the move
feat	box-contract	the box keeps its height"
is "each line starts with the date and the time" "$(cut -f1 "$list" | grep -c '^20[0-9][0-9]-[01][0-9]-[0-3][0-9] [0-2][0-9]:[0-5][0-9]$')" 3
GATE_MODE=fail GATE_SAYS='passed on a second run: views (first run failed: a row)' land -F "$tmp/next.msg" next
is "a gate that fails after a check passed on its second run: exit 1, and the list has that check too, after the others" "$rc|$(wc -l <"$list" | tr -d ' ')|$(tail -n 1 "$list" | cut -f2-)" "1|4|next	views	a row"

echo "the gate's timings"
new_repo timings
branch feat a.txt 'a, changed'
branch next b.txt 'b, changed'
times=$r/.git/slk-land/timings.tsv
out=$(GATE_SAYS='tools-test: ok    land         158s
pass  static                            188/0    14.5 s  parallel
FAIL  more                               63/2    43.5 s  parallel (waited 11.6 s for its slot)  (/x/more.log)
pass  more                               65/0    43.2 s  alone (2 others held a slot, 3 at most; waited 8.9 s for its slot)
+ 3 a line a suite echoed, which is not a step
pass  still-clock                        13/0   475.8 s  alone again (2 others held a slot, 3 at most; waited 8.7 s for its slot)
stop  late                                0/0   223.2 s  alone  (/x/late.alone.log)' \
  GATE_MODE=slow GATE_TIMES=$tmp/timing-times "$r/tools/land.sh" --gate "sh $tmp/gate.sh && sh $tmp/gate.sh" -F "$tmp/feat.msg" feat 2>&1)
is "a gate of two steps lands" "$?" 0
is "the list has a line for each suite, check and step (a line of a suite's that looks like the shell's is none), then the gate's, after the date and the branches landed (| for a tab, seconds left out)" "$(cut -f2-4,6- "$times" | tr '\t' '|')" "feat|suite|land||pass|
feat|check|static|0|pass|parallel
feat|check|more|11.6|FAIL|parallel
feat|check|more|8.9|pass|alone
feat|check|still-clock|8.7|pass|alone again
feat|check|late|0|stop|alone
feat|step|sh $tmp/gate.sh|||
feat|suite|land||pass|
feat|check|static|0|pass|parallel
feat|check|more|11.6|FAIL|parallel
feat|check|more|8.9|pass|alone
feat|check|still-clock|8.7|pass|alone again
feat|check|late|0|stop|alone
feat|step|sh $tmp/gate.sh|||
feat|gate|sh $tmp/gate.sh && sh $tmp/gate.sh||pass|"
is "a suite's and a check's seconds are what they said" "$(awk -F '\t' '$3 != "step" && $3 != "gate" { print $5 }' "$times" | head -n 4 | tr '\n' ' ')" '158 14.5 43.5 43.2 '
is "each step ran its 2 s, and the gate both" "$(awk -F '\t' '$3 == "step" { print ($5 >= 2) } $3 == "gate" { print ($5 >= 4) }' "$times" | tr '\n' ' ')" '1 1 1 '
GATE_MODE=fail land -F "$tmp/next.msg" next
is "a gate that fails adds its lines too, the gate's with its exit status" "$rc|$(tail -n 1 "$times" | cut -f2,3,7)" "1|next	gate	exit 7"

echo "two landings started at once"
new_repo two-at-once
branch one a.txt 'a, changed'
branch two b.txt 'b, changed'
export GATE_TIMES=$tmp/gate-times
GATE_MODE=slow "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/one.msg" one >"$tmp/one.out" 2>&1 &
pid_one=$!
GATE_MODE=slow "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/two.msg" two >"$tmp/two.out" 2>&1 &
pid_two=$!
wait "$pid_one"
rc_one=$?
wait "$pid_two"
rc_two=$?
outs=$(cat "$tmp/one.out" "$tmp/two.out")
said "$outs"
is "both exit 0" "$rc_one $rc_two" '0 0'
is "main has both, one commit each, no merge commit" "$(git -C "$r" rev-list --count "$base..main") $(git -C "$r" rev-list --count --merges "$base..main")" '2 0'
is "the second gate started after the first ended" "$(cut -d' ' -f1 "$GATE_TIMES" | tr '\n' ' ')" 'start end start end '
has "the one that waited says who held the lock" "$outs" 'waiting for the landing lock, held by pid'
hasnt "the one that waited merged on the main the first left, so it did not start over" "$outs" 'Starting over'
is "the main checkout has both changes and is clean" "$(cat "$r/a.txt" "$r/b.txt")$(git -C "$r" status --porcelain)" 'a, changed
b, changed'
is "both are marked landed, each with its own commit" "$(printf '%s\n' "$(git -C "$r" config branch.one.landed)" "$(git -C "$r" config branch.two.landed)" | sort)" "$(git -C "$r" rev-list "$base..main" | sort)"
is "no lock and no landing worktree are left, and the timings are kept" "$(names "$r/.git/slk-land")|$(names "$r/.claude/worktrees")" 'timings.tsv |one two '

echo "a main checkout with changes to tracked files"
new_repo local-changes
branch feat a.txt 'a, changed'
echo 'b, mine' >"$r/b.txt"
before=$(state)
land -F "$tmp/feat.msg" feat
is "exit 3" "$rc" 3
has "it says why and names the file" "$out" "the checkout on main ($r) has changes to tracked files:
land:    M b.txt"
has "it says nothing landed" "$out" 'land: nothing landed.'
is "main, the main checkout with its change, the marks, the worktrees and origin are as they were; no lock" "$(state)|$(cat "$r/b.txt")" "$before|b, mine"
is "it refused before it merged anything: the gate did not run" "$(gate_runs)" 0
out=$("$r/tools/land.sh" --dry-run feat 2>&1)
rc=$?
said "$out"
is "--dry-run exits 3 too" "$rc" 3
has "and says a landing would refuse" "$out" "the checkout on main ($r) has changes to tracked files. A landing would refuse (exit 3):
land:    M b.txt"
git -C "$r" checkout -q b.txt
echo 'not tracked' >"$r/scratch.txt"
land -F "$tmp/feat.msg" feat
is "with the change gone and a file git does not track there: exit 0, landed" "$rc $(git -C "$r" rev-list --count "$base..main") $(cat "$r/a.txt")" '0 1 a, changed'

new_repo changes-during-the-gate
branch feat a.txt 'a, changed'
GATE_MODE=change-checkout land -F "$tmp/feat.msg" feat
is "a change made there while the gate ran: exit 3" "$rc" 3
has "it names the file and says the gate's pass is kept" "$out" "land:    M b.txt
land: nothing landed (the gate passed on the merged tree and is recorded: the next run skips it)."
is "main is unmoved, the change is as it was, nothing is marked, no lock or landing worktree is left" "$(git -C "$r" rev-parse main) $(cat "$r/b.txt")|$(git -C "$r" config branch.feat.landed)|$(names "$r/.git/slk-land")|$(names "$r/.claude/worktrees")" "$base b, mine||timings.tsv |feat "
git -C "$r" checkout -q b.txt
land -F "$tmp/feat.msg" feat
is "with the change gone it lands, and the gate is not run again" "$rc $(git -C "$r" rev-list --count "$base..main") $(gate_runs)" '0 1 1'

new_repo untracked-in-the-way
branch feat new.txt 'theirs'
echo 'mine' >"$r/new.txt"
land -F "$tmp/feat.msg" feat
is "a file git does not track, where the landing adds one: exit 3" "$rc" 3
has "it says why and names the file" "$out" "the landing adds files where the checkout on main ($r) has files git does not track:
land:   new.txt"
is "main is unmoved, the file is as it was, nothing is marked, no lock or landing worktree is left" "$(git -C "$r" rev-parse main) $(cat "$r/new.txt")|$(git -C "$r" config branch.feat.landed)|$(names "$r/.git/slk-land")|$(names "$r/.claude/worktrees")" "$base mine||timings.tsv |feat "
is "the main checkout shows no change" "$(git -C "$r" status --porcelain --untracked-files=no)" ''

new_repo ignored-in-the-way
echo 'gen.txt' >>"$r/.gitignore"
git -C "$r" commit -q -am 'gen.txt is ignored'
base=$(git -C "$r" rev-parse main)
echo 'mine' >"$r/gen.txt"
git -C "$r" worktree add -q -b feat "$r/.claude/worktrees/feat" main
echo 'theirs' >"$r/.claude/worktrees/feat/gen.txt"
git -C "$r/.claude/worktrees/feat" add -f gen.txt
git -C "$r/.claude/worktrees/feat" commit -q -m 'feat: gen.txt is tracked'
land -F "$tmp/feat.msg" feat
is "a file an ignore rule names, where the landing adds one: exit 3" "$rc" 3
has "it names the file" "$out" "has files git does not track:
land:   gen.txt"
is "main is unmoved and the file is as it was" "$(git -C "$r" rev-parse main) $(cat "$r/gen.txt")" "$base mine"

echo "a main checkout edited in the instant before main moves"
new_repo edit-in-the-instant
branch feat a.txt 'a, changed'
branch next b.txt 'b, changed'
# shellcheck disable=SC2016  # expanded when the shim runs it
shimmed update-ref before 'echo "a, mine" >"$MAIN_CHECKOUT/a.txt"' -F "$tmp/feat.msg" feat
landed=$(git -C "$r" rev-parse main)
is "exit 4: main moved, the branch is marked, the edit is as it was" "$rc $(git -C "$r" rev-list --count "$base..main") $(git -C "$r" config branch.feat.landed) $(cat "$r/a.txt")" "4 1 $landed a, mine"
has "it names the file in the way" "$out" "In the way of the landing's files:
land:     a.txt"
has "it says the command fails until the file is out of the way" "$out" 'Until then the command below fails the same way.'
follow=$(printf '%s\n' "$out" | sed -n 's/^land:     \(git -C .* read-tree .*\)$/\1/p')
is "the command it prints is from the old main to the landed commit" "$follow" "git -C $r read-tree -m -u $base $landed"
land -F "$tmp/next.msg" next
is "the next landing refuses, exit 3, and main stays" "$rc $(git -C "$r" rev-parse main)" "3 $landed"
has "it says the checkout is behind its HEAD" "$out" "the checkout on main ($r) is behind its HEAD: a landing moved main from"
hasnt "it does not say to commit what git status shows there" "$out" 'Commit those changes'
is "it prints the same command, and names the file" "$(printf '%s\n' "$out" | sed -n 's/^land:     \(git -C .* read-tree .*\)$/\1/p') $(printf '%s\n' "$out" | grep -c '^land:     a.txt$')" "$follow 1"
as_printed=refused
(eval "$follow") >/dev/null 2>&1 && as_printed=worked
cp "$r/a.txt" "$tmp/a.txt.aside"
git -C "$r" checkout -q -- a.txt
(eval "$follow") >/dev/null 2>&1
is "the command fails with the file in the way, and with it out of the way brings the files to main" "$as_printed $(cat "$r/a.txt")$(git -C "$r" status --porcelain)" 'refused a, changed'
land -F "$tmp/next.msg" next
is "then the next landing goes through" "$rc $(landed_since "$base")" '0 feat: the feature in one line|next: the feature in one line|'

echo "a landing killed outright just after main moved, then the next one"
new_repo killed-after-the-move
branch feat a.txt 'a, changed'
branch next b.txt 'b, changed'
# shellcheck disable=SC2016  # expanded when the shim runs it
shimmed update-ref after 'kill -9 "$LAND_PID"' -F "$tmp/feat.msg" feat
landed=$(git -C "$r" rev-parse main)
is "the kill leaves main moved and the checkout's files not" "$(git -C "$r" rev-list --count "$base..main") $(cat "$r/a.txt")" '1 a'
land -F "$tmp/next.msg" next
is "the next landing refuses, exit 3, and main stays" "$rc $(git -C "$r" rev-parse main)" "3 $landed"
hasnt "it does not say to commit what git status shows there" "$out" 'Commit those changes'
follow=$(printf '%s\n' "$out" | sed -n 's/^land:     \(git -C .* read-tree .*\)$/\1/p')
is "it prints the command that brings the files to main" "$follow" "git -C $r read-tree -m -u $base $landed"
(eval "$follow") >/dev/null 2>&1
is "that command does" "$(cat "$r/a.txt")$(git -C "$r" status --porcelain)" 'a, changed'
land -F "$tmp/next.msg" next
is "then the next landing goes through" "$rc $(landed_since "$base")" '0 feat: the feature in one line|next: the feature in one line|'

echo "a main checkout that is on another branch"
new_repo elsewhere
branch feat a.txt 'a, changed'
git -C "$r" checkout -q -b side
land -F "$tmp/feat.msg" feat
is "exit 0, and the ref moved" "$rc $(git -C "$r" rev-list --count "$base..main")" '0 1'
has "it says only the ref moved" "$out" 'no checkout is on main: only the ref moved.'
is "the checkout is on its branch, clean, with its files" "$(git -C "$r" symbolic-ref --short HEAD) $(cat "$r/a.txt")$(git -C "$r" status --porcelain)" 'side a'

echo "three branches in one call"
new_repo three
branch one a.txt 'a, changed'
branch two b.txt 'b, changed'
branch three c.txt 'c, changed'
land -F "$tmp/one.msg" one -F "$tmp/two.msg" two -F "$tmp/three.msg" three
is "exit 0" "$rc" 0
is "three commits in the order given, each with its own message" "$(landed_since "$base")" 'one: the feature in one line|two: the feature in one line|three: the feature in one line|'
is "no merge commit" "$(git -C "$r" rev-list --count --merges "$base..main")" 0
is "the gate ran once, on the tree with all three" "$(cat "$GATE_RUNS")" "$r/.claude/worktrees/_land $(git -C "$r" rev-parse 'main^{tree}')"
is "each branch is marked with its own commit" "$(git -C "$r" config branch.one.landed) $(git -C "$r" config branch.two.landed) $(git -C "$r" config branch.three.landed)" "$(git -C "$r" rev-parse main~2 main~1 main | tr '\n' ' ' | sed 's/ $//')"
is "the main checkout has all three and is clean" "$(cat "$r/a.txt" "$r/b.txt" "$r/c.txt")$(git -C "$r" status --porcelain)" 'a, changed
b, changed
c, changed'

echo "main moved by someone else during the gate"
new_repo main-moves
branch feat a.txt 'a, changed'
export GATE_MOVED=$tmp/gate-moved
GATE_MODE=move-main-once land -F "$tmp/feat.msg" feat
is "exit 0" "$rc" 0
has "it says main moved and that it starts over" "$out" 'someone moved it without tools/land.sh. Starting over on the new main.'
is "the landing sits on top of the other commit" "$(landed_since "$base")" "someone else's commit|feat: the feature in one line|"
is "the gate ran again, on the new merged tree" "$(gate_runs) $(tail -n 1 "$GATE_RUNS" | cut -d' ' -f2)" "2 $(git -C "$r" rev-parse 'main^{tree}')"
is "the main checkout has both and is clean" "$(cat "$r/a.txt" "$r/other.txt")$(git -C "$r" status --porcelain)" 'a, changed
x'
new_repo main-keeps-moving
branch feat a.txt 'a, changed'
GATE_MODE=move-main-always land -F "$tmp/feat.msg" feat
is "when main moves during each of three tries it refuses, exit 3" "$rc" 3
has "and says so" "$out" 'main moved during each of 3 tries'
is "main then holds the other commits only, and nothing is left behind" "$(landed_since "$base")$(git -C "$r" config branch.feat.landed)$(names "$r/.git/slk-land")|$(names "$r/.claude/worktrees")" "someone else's commit|someone else's commit|someone else's commit|timings.tsv |feat "

new_repo main-moves-at-the-swap
branch feat a.txt 'a, changed'
shimmed update-ref before "$someone_else" -F "$tmp/feat.msg" feat
is "main moved in the instant before the landing moves it: exit 0" "$rc" 0
has "it starts over" "$out" 'Starting over on the new main.'
is "the other commit is kept and the landing sits on top of it" "$(landed_since "$base")" "someone else's commit|feat: the feature in one line|"
is "the main checkout has both and is clean" "$(cat "$r/a.txt" "$r/other.txt")$(git -C "$r" status --porcelain)" 'a, changed
x'

new_repo main-moves-at-the-last-question
branch feat shared.txt 'ONE
two
three'
# shellcheck disable=SC2016  # expanded when the shim runs it
shimmed 'read-tree -n' before 'cd "$MAIN_CHECKOUT" && printf "one\ntwo\nTHREE\n" >shared.txt && git commit -q -am "someone else changes the same file"' -F "$tmp/feat.msg" feat
is "main moved, on a file the landing changes, as git is asked whether the checkout could follow: exit 0" "$rc" 0
hasnt "it does not say the next run skips the gate" "$out" 'the next run skips it'
is "it starts over, and both are on main" "$(printf '%s\n' "$out" | grep -c 'Starting over on the new main.') $(landed_since "$base")" '1 someone else changes the same file|feat: the feature in one line|'
is "the main checkout has both changes and is clean" "$(cat "$r/shared.txt")$(git -C "$r" status --porcelain)" 'ONE
two
THREE'

echo "the record of trees that passed"
new_repo record
branch feat a.txt 'a, changed'
land -F "$tmp/feat.msg" feat
tree=$(git -C "$r" rev-parse 'main^{tree}')
is "a gate that passed is recorded under the tree's hash" "$(cat "$r/.git/slk-checks/$tree")" "sh $tmp/gate.sh"
git -C "$r" reset -q --hard "$base"
land -F "$tmp/feat.msg" feat
is "the same merged tree lands again, exit 0" "$rc $(git -C "$r" rev-parse 'main^{tree}')" "0 $tree"
has "it says the gate was skipped" "$out" "gate skipped: the merged tree $tree already passed it"
is "the gate did not run a second time" "$(gate_runs)" 1
git -C "$r" reset -q --hard "$base"
land --gate "sh $tmp/gate.sh && true" -F "$tmp/feat.msg" feat
is "another gate command is not skipped by that record" "$rc $(gate_runs)" '0 2'

echo "--dry-run"
new_repo dry-run
branch feat a.txt 'a, changed'
branch clash shared.txt 'theirs'
commit_on_main shared.txt 'ours' 'main changes the same lines'
before=$(snapshot)
out=$("$r/tools/land.sh" --dry-run feat 2>&1)
rc=$?
after=$(snapshot)
said "$out"
is "exit 0 with no message file" "$rc" 0
has "it says the branch merges" "$out" 'feat: merges cleanly.'
has "it names the gate it would run" "$out" 'gate: it would run on the merged tree'
hasnt "with the repo's gate there is no warning that the gate is another" "$out" 'WARNING: --gate was given'
has "with no full pass recorded, one line says so" "$out" "WARNING: no full pass of the page checks ran on main's last 1000 commits"
has "that gate is tools/gate.sh" "$out" ': tools/gate.sh'
has "it says it would not push" "$out" 'it would not push.'
is "no file or folder of the repo changed, .git included" "$after" "$before"
out=$("$r/tools/land.sh" --dry-run feat clash 2>&1)
rc=$?
said "$out"
is "with a branch that conflicts: exit 2" "$rc" 2
has "it names the branch and the file" "$out" 'clash: conflicts with main plus the branches before it in:
land:   shared.txt'
is "and again nothing changed" "$(snapshot)" "$before"
mkdir -p "$r/.git/slk-full-pass"
printf '2026-12-24 01:00\t%s\tpassed\t\n2026-12-24 02:00\t%s\tfailed\tcomposer frame\n' "$(git -C "$r" rev-parse main)" "$(git -C "$r" rev-parse main)" >"$r/.git/slk-full-pass/passes.tsv"
out=$("$r/tools/land.sh" --dry-run feat 2>&1)
rc=$?
said "$out"
is "when the newest full pass of the page checks failed: exit 0 still" "$rc" 0
has "and one line says so, naming the checks" "$out" "WARNING: the newest full pass of the page checks failed, on $(git -C "$r" rev-parse main | cut -c1-11) (2026-12-24 02:00), 0 landings behind main: composer frame. This landing goes on"
printf '2026-12-24 03:00\t%s\tpassed\t\n' "$(git -C "$r" rev-parse main)" >>"$r/.git/slk-full-pass/passes.tsv"
out=$("$r/tools/land.sh" --dry-run feat 2>&1)
hasnt "once a newer one passed, no warning" "$out" 'WARNING'
has "and one line says it passed, and on which commit" "$out" "the newest full pass of the page checks passed, on $(git -C "$r" rev-parse main | cut -c1-11) (2026-12-24 03:00), 0 landings behind main."
older=$(git -C "$r" rev-parse main~1) newest=$(git -C "$r" rev-parse main)
full_pass() { printf '%s\n' "$@" | tr '|' '\t' >"$r/.git/slk-full-pass/passes.tsv"; out=$("$r/tools/land.sh" --dry-run feat 2>&1); said "$out"; }
full_pass "2026-12-24 01:00|$newest|failed|composer" "2026-12-24 02:00|$newest|not run|"
has "a failed pass, then a newer one that could not run: the failure still says so" "$out" 'failed, on '"$(printf '%s' "$newest" | cut -c1-11)"' (2026-12-24 01:00), 0 landings behind main: composer.'
full_pass "2026-12-24 01:00|$newest|failed|composer" "2026-12-24 02:00|$older|passed|"
has "main's newest commit failed, then an older one passed by hand: the failure still says so" "$out" 'failed, on '"$(printf '%s' "$newest" | cut -c1-11)"' (2026-12-24 01:00), 0 landings behind main: composer.'
full_pass "2026-12-24 01:00|$newest|failed|"
has "a failure that names no check points at its output" "$out" "(2026-12-24 01:00), 0 landings behind main: no check named; its output: $(cd "$r/.git" && pwd -P)/slk-full-pass/$newest.log."
full_pass "2026-12-24 01:00|$older|failed|composer" "2026-12-24 02:00|$newest|passed|"
hasnt "an older commit's failure, with main's newest passed: no line" "$out" 'WARNING'
full_pass "2026-12-24 01:00|$older|passed|"
has "a pass on the commit before main's newest is 1 landing behind" "$out" 'passed, on '"$(printf '%s' "$older" | cut -c1-11)"' (2026-12-24 01:00), 1 landings behind main.'
full_pass "2026-12-24 01:00|$newest|not run|"
has "only a pass that could not run: as with none" "$out" "WARNING: no full pass of the page checks ran on main's last 1000 commits"
rm -rf "$r/.git/slk-full-pass"

echo "what it refuses before doing anything"
new_repo refusals
branch feat a.txt 'a, changed'
: >"$tmp/empty.msg"
before=$(state)
land feat
is "no message file: exit 3" "$rc" 3
has "it says a message file is needed" "$out" 'no message file for feat'
land -F "$tmp/no-such.msg" feat
is "a message file that is not there: exit 3" "$rc" 3
land -F "$tmp/empty.msg" feat
is "an empty message file: exit 3" "$rc" 3
land -F "$tmp/feat.msg" no-such-branch
is "a branch that is not there: exit 3" "$rc" 3
land -F "$tmp/feat.msg" main
is "main itself: exit 3" "$rc" 3
land -F "$tmp/feat.msg"
is "a message file with no branch: exit 3" "$rc" 3
is "none of them changed anything or ran the gate" "$(state) $(gate_runs)" "$before 0"
land -F "$tmp/feat.msg" feat
before=$(state)
land -F "$tmp/feat.msg" feat
is "a branch that brings nothing main does not have: exit 3" "$rc" 3
has "it says so" "$out" 'feat brings nothing main does not have'
is "and nothing changed" "$(state)" "$before"

echo "a branch that holds a merge from upstream"
new_repo upstream-merge
git init -q --bare -b main "$tmp/upstream.git"
git -C "$r" remote add upstream "$tmp/upstream.git"
branch theirs b.txt 'b, from upstream'
git -C "$r" push -q upstream theirs:main
git -C "$r" fetch -q upstream
branch merge a.txt 'a, changed'
git -C "$r/.claude/worktrees/merge" merge -q --no-ff -m 'Merge upstream/main' upstream/main
before=$(state)
out=$("$r/tools/land.sh" --dry-run merge 2>&1)
rc=$?
said "$out"
is "--dry-run exits 3, and does not say it merges cleanly" "$rc $(printf '%s\n' "$out" | grep -c 'merges cleanly')" '3 0'
land -F "$tmp/merge.msg" merge
is "a landing exits 3" "$rc" 3
has "it says an upstream merge lands by hand as a true merge" "$out" 'merge brings commits of upstream/main that main does not have. A merge from upstream lands by hand as a true merge commit, never squashed'
is "nothing changed and the gate did not run" "$(state) $(gate_runs)" "$before 0"
branch feat c.txt 'c, changed'
land -F "$tmp/feat.msg" feat
is "a branch with no upstream commit lands, with an upstream remote there" "$rc $(landed_since "$base")" '0 feat: the feature in one line|'

echo "a tag with the branch's name"
new_repo tag-named-like-the-branch
branch feat a.txt 'a, changed'
branch other b.txt 'b, from the tag'
git -C "$r" tag feat other
dry=$("$r/tools/land.sh" --dry-run feat 2>&1)
said "$dry"
land -F "$tmp/feat.msg" feat
is "the branch lands, not the tag" "$rc $(cat "$r/a.txt" "$r/b.txt")" '0 a, changed
b'
has "--dry-run had named the tree that landed" "$dry" "on the merged tree $(git -C "$r" rev-parse 'refs/heads/main^{tree}'):"

echo "--push"
new_repo push
git -C "$r" config push.followTags true
git -C "$r" tag -a v1 -m 'a tag on main' main
branch feat a.txt 'a, changed'
branch next b.txt 'b, changed'
branch third c.txt 'c, changed'
land --push -F "$tmp/feat.msg" feat
is "exit 0" "$rc" 0
is "origin's main is the landed commit" "$(git -C "$origin" rev-parse main)" "$(git -C "$r" rev-parse main)"
has "it says it pushed" "$out" 'pushed origin main.'
is "no tag went with it, with push.followTags on" "$(git -C "$origin" tag)" ''
land -F "$tmp/next.msg" next
before=$(state)
runs=$(gate_runs)
land --push -F "$tmp/third.msg" third
is "with a commit on main that origin lacks: exit 3" "$rc" 3
has "it says --push would push that commit too" "$out" 'main has commits origin does not'
has "it says how main got ahead of origin" "$out" 'a landing without --push, or a commit made on main, came before this one'
is "nothing changed and the gate did not run" "$(state) $(gate_runs)" "$before $runs"
git -C "$r" push -q --no-follow-tags origin refs/heads/main:refs/heads/main
theirs=$(git -C "$r" commit-tree 'main^{tree}' -p main -m 'origin moved on')
git -C "$r" push -q origin "$theirs:refs/heads/main"
git -C "$r" update-ref -d refs/remotes/origin/main
before=$(state)
land --push -F "$tmp/third.msg" third
is "with a commit on origin's main that main lacks, not fetched yet: exit 3" "$rc" 3
has "it says origin's main has commits this main does not" "$out" "origin's main ($(git -C "$r" rev-parse --short "$theirs")) has commits this main"
is "main, the main checkout, the marks, the worktrees and origin are as they were, and the gate did not run" "$(git -C "$r" update-ref -d refs/remotes/origin/main && state) $(gate_runs)" "$before $runs"

new_repo push-refused-by-origin
branch feat a.txt 'a, changed'
printf '#!/bin/sh\nexit 1\n' >"$origin/hooks/pre-receive"
chmod +x "$origin/hooks/pre-receive"
land --push -F "$tmp/feat.msg" feat
is "when origin refuses the push itself: exit 4" "$rc" 4
has "it says main moved here and origin did not, with the push command" "$out" 'the push failed: main moved here and origin did not. To push: git push --no-follow-tags origin refs/heads/main:refs/heads/main'
is "main did move here, and origin is where it was" "$(git -C "$r" rev-list --count "$base..main") $(git -C "$origin" rev-parse main)" "1 $base"

new_repo tag-named-main
branch feat a.txt 'a, changed'
git -C "$r" tag main "$base"
land --push -F "$tmp/feat.msg" feat
is "with a tag named main: exit 0, and origin's main is the landed commit" "$rc $(git -C "$origin" rev-parse refs/heads/main)" "0 $(git -C "$r" rev-parse refs/heads/main)"
is "the landed commit sits on the main it started from" "$(git -C "$r" rev-parse 'refs/heads/main^')" "$base"

echo "nothing of the app's tools runs after a landing"
new_repo no-landed-step
cat >"$r/tools/gui-refresh.sh" <<'EOF'
#!/bin/sh
echo "$*" >>"$REFRESH_CALLS"
case $1 in
  landed) ;;
esac
EOF
chmod +x "$r/tools/gui-refresh.sh"
git -C "$r" add tools/gui-refresh.sh
git -C "$r" commit -q -m 'a gui-refresh.sh with a landed verb'
base=$(git -C "$r" rev-parse main)
export REFRESH_CALLS=$tmp/refresh-calls
branch feat a.txt 'a, changed'
dry=$("$r/tools/land.sh" --dry-run feat 2>&1)
land -F "$tmp/feat.msg" feat
is "a landing with a tools/gui-refresh.sh on main that has a landed verb: exit 0, and it was not run" "$rc $(cat "$REFRESH_CALLS" 2>/dev/null)" '0 '
hasnt "neither the landing nor --dry-run names it" "$dry$out" 'gui-refresh'

echo "a landing killed outright (kill -9), then the next one"
new_repo killed
branch feat a.txt 'a, changed'
export GATE_PID=$tmp/gate.pid
GATE_MODE=hang "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/feat.msg" feat >"$tmp/killed.out" 2>&1 &
pid_land=$!
for _ in $(seq 120); do
  [ -s "$GATE_PID" ] && break
  sleep 0.5
done
kill -9 "$pid_land"
wait "$pid_land" 2>/dev/null
kill "$(cat "$GATE_PID")" # the stand-in gate that landing started
rm -f "$GATE_PID"
is "the kill leaves the lock and the landing worktree" "$(names "$r/.git/slk-land/lock")|$(names "$r/.claude/worktrees")" 'holder |_land feat '
is "and main where it was" "$(git -C "$r" rev-parse main)" "$base"
land -F "$tmp/feat.msg" feat
is "the next landing exits 0 and lands" "$rc $(git -C "$r" rev-list --count "$base..main")" '0 1'
has "it says it took the lock over" "$out" 'took over the lock of a landing that is gone'
has "it says it removed the worktree that was left" "$out" 'removing the landing worktree a killed landing left'
is "no lock and no landing worktree are left; the killed landing's gate output is" "$(names "$r/.git/slk-land" | sed 's/gate-[0-9-]*\.log/gate-N.log/')|$(names "$r/.claude/worktrees")" 'gate-N.log timings.tsv |feat '

echo "a lock left by a landing that is gone, and two landings started at once"
new_repo stale-lock
branch one a.txt 'a, changed'
branch two b.txt 'b, changed'
true &
pid_gone=$!
wait "$pid_gone"
mkdir -p "$r/.git/slk-land/lock"
echo "$pid_gone since 00:00:00, landing something" >"$r/.git/slk-land/lock/holder"
rm -f "$GATE_TIMES"
GATE_MODE=slow "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/one.msg" one >"$tmp/one.out" 2>&1 &
pid_one=$!
GATE_MODE=slow "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/two.msg" two >"$tmp/two.out" 2>&1 &
pid_two=$!
wait "$pid_one"
rc_one=$?
wait "$pid_two"
rc_two=$?
outs=$(cat "$tmp/one.out" "$tmp/two.out")
said "$outs"
is "both exit 0 and land" "$rc_one $rc_two $(git -C "$r" rev-list --count "$base..main")" '0 0 2'
is "one of them took the lock over, not both" "$(printf '%s\n' "$outs" | grep -c 'took over the lock of a landing that is gone')" 1
is "the second gate started after the first ended" "$(cut -d' ' -f1 "$GATE_TIMES" | tr '\n' ' ')" 'start end start end '
is "no lock and no landing worktree are left, and the timings are kept" "$(names "$r/.git/slk-land")|$(names "$r/.claude/worktrees")" 'timings.tsv |one two '

echo "a landing stopped by a signal (TERM) during the gate"
new_repo stopped
branch feat a.txt 'a, changed'
before=$(state)
GATE_MODE=hang "$r/tools/land.sh" --gate "sh $tmp/gate.sh" -F "$tmp/feat.msg" feat >"$tmp/stopped.out" 2>&1 &
pid_land=$!
for _ in $(seq 120); do
  [ -s "$GATE_PID" ] && break
  sleep 0.5
done
pid_gate=$(cat "$GATE_PID")
kill -TERM "$pid_land"
wait "$pid_land"
is "exit 143" "$?" 143
said "$(cat "$tmp/stopped.out")"
has "it says nothing landed" "$(cat "$tmp/stopped.out")" 'stopped by a signal; nothing landed.'
is "main, the main checkout, the marks and the worktrees are as they were; no lock, no gate output" "$(state)" "$before"
for _ in $(seq 60); do kill -0 "$pid_gate" 2>/dev/null || break; sleep 0.5; done
gate_alive=no
kill -0 "$pid_gate" 2>/dev/null && gate_alive=yes && kill "$pid_gate"
is "the gate it started is stopped" "$gate_alive" no

echo "a signal in the instant main moves"
for signal in TERM INT HUP; do
  new_repo "signal-$signal"
  branch feat a.txt 'a, changed'
  shimmed update-ref after "kill -$signal \"\$LAND_PID\"" -F "$tmp/feat.msg" feat
  is "$signal as main moves: the landing goes through, exit 0" "$rc $(git -C "$r" rev-list --count "$base..main")" '0 1'
  is "the main checkout's files followed, and the branch is marked" "$(cat "$r/a.txt")$(git -C "$r" status --porcelain)|$(git -C "$r" config branch.feat.landed)" "a, changed|$(git -C "$r" rev-parse main)"
  hasnt "it does not say nothing landed" "$out" 'nothing landed'
done

echo "a signal as the landing worktree is made"
new_repo signal-at-worktree-add
branch feat a.txt 'a, changed'
before=$(state)
# shellcheck disable=SC2016  # expanded when the shim runs it
shimmed 'worktree add' after 'kill -TERM "$LAND_PID"' -F "$tmp/feat.msg" feat
is "exit 143" "$rc" 143
is "main, the main checkout, the marks and the worktrees are as they were; no lock, no landing worktree" "$(state)" "$before"

echo "the repo's own gate, with no --gate"
new_repo own-gate
# A stand-in for each part of the gate (tools/gate.sh): it writes down its
# words and where it ran, and fails when $GATE_FAILS names it. The page
# checks' runs for $PAGE_SECONDS, and writes that it was stopped.
cp "$here/gate.sh" "$r/tools/"
for t in tools-test go-check page-test; do
  cat >"$r/tools/$t.sh" <<EOS
#!/usr/bin/env bash
echo "$t \$* in \$(pwd -P)" >>"\$GATE_CALLS"
echo "what $t says"
if [ $t = page-test ]; then
  trap 'echo "page-test stopped" >>"\$GATE_CALLS"; kill \$!; exit 130' TERM
  sleep "\${PAGE_SECONDS:-0}" & wait \$!
fi
[ "\${GATE_FAILS:-}" != $t ]
EOS
  chmod +x "$r/tools/$t.sh"
done
git -C "$r" add tools
git -C "$r" commit -q -m "the gate's commands"
base=$(git -C "$r" rev-parse main)
export GATE_CALLS=$tmp/gate-calls
branch feat a.txt 'a, changed'
branch next b.txt 'b, changed'
out=$("$r/tools/land.sh" -F "$tmp/feat.msg" feat 2>&1)
rc=$?
said "$out"
is "exit 0: go-check, and the page checks and the tools' tests told to compare with main, each ran in the landing worktree" "$rc|$(sort "$GATE_CALLS")" "0|go-check ./... -count=1 in $r/.claude/worktrees/_land
page-test --lanes 8 --changed refs/heads/main in $r/.claude/worktrees/_land
tools-test --changed refs/heads/main in $r/.claude/worktrees/_land"
is "the timings have a line for each of the three, then the gate's (| for a tab, seconds left out)" "$(cut -f3,4,7 "$r/.git/slk-land/timings.tsv" | tr '\t' '|' | sort)" "gate|tools/gate.sh|pass
step|tools/gate.sh|
step|tools/go-check.sh ./... -count=1|pass
step|tools/page-test.sh --lanes 8 --changed refs/heads/main|pass
step|tools/tools-test.sh --changed refs/heads/main|pass"
hasnt "it does not warn that the gate is not the repo's" "$out" 'WARNING: --gate was given'
rm -f "$GATE_CALLS"
for t in tools-test go-check; do
  rm -f "$GATE_CALLS"
  out=$(PAGE_SECONDS=600 GATE_FAILS=$t "$r/tools/land.sh" -F "$tmp/next.msg" next 2>&1)
  rc=$?
  said "$out"
  is "when $t fails: exit 1, the page checks were stopped before their end, and main stays" "$rc|$(grep -c '^page-test stopped' "$GATE_CALLS")|$(landed_since "$base")" '1|1|feat: the feature in one line|'
  has "and the last lines are its own" "$out" "what $t says"
  has "and name it" "$out" "gate: failed: tools/$t.sh"
done
rm -f "$GATE_CALLS"
out=$(GATE_FAILS=page-test "$r/tools/land.sh" -F "$tmp/next.msg" next 2>&1)
rc=$?
said "$out"
is "when the page checks fail: exit 1, and main stays" "$rc|$(landed_since "$base")" '1|feat: the feature in one line|'
has "and the last lines are theirs" "$out" 'gate: failed: tools/page-test.sh'
rm -f "$r/.git/slk-land"/gate-*.log

echo "tools/gate.sh by hand"
out=$(cd "$r" && "$r/tools/gate.sh" --dry-run 2>&1)
rc=$?
is "a flag is refused: exit 2, and no part starts" "$rc|$(printf '%s\n' "$out" | grep -c '^gate: runs')" '2|0'
rm -f "$GATE_CALLS"
out=$(cd "$r" && "$r/tools/gate.sh" composer 2>&1)
rc=$?
is "a check's name goes to the page checks" "$rc|$(grep -c '^page-test --lanes 8 --changed refs/heads/main composer in' "$GATE_CALLS")" '0|1'
is "a line says each part starts, before any ends" "$(printf '%s\n' "$out" | grep '^gate: ' | head -3 | cut -d' ' -f1-3)" 'gate: runs tools/tools-test.sh
gate: runs tools/go-check.sh
gate: runs tools/page-test.sh'
(cd "$r" && PAGE_SECONDS=600 exec "$r/tools/gate.sh") >"$tmp/stopped.out" 2>&1 &
gate=$!
for _ in $(seq 600); do [ "$(grep -c '^gate: took' "$tmp/stopped.out")" = 2 ] && break; sleep 0.1; done
kill -TERM "$gate"
wait "$gate"
is "a signal: exit 143, with what the part still running had said" "$?|$(grep -A1 '^gate: stopped: ' "$tmp/stopped.out")" '143|gate: stopped: tools/page-test.sh --lanes 8 --changed refs/heads/main
what page-test says'

# Not "its main is where it was": other sessions move it while this runs.
if git -C "$here" rev-parse -q --verify refs/heads/main >/dev/null 2>&1; then
  echo "the repo this test sits in"
  is "nothing in its main's reflog was written by this test" "$(git -C "$here" reflog show --format=%ge refs/heads/main | grep -c "$GIT_COMMITTER_EMAIL")" 0
fi

echo
if [ "$failed" -gt 0 ]; then
  echo "land-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "land-test: all $checks checks passed"

#!/usr/bin/env bash
# Tests tools/perf.sh on a throwaway repo it makes in a temp folder, with
# a copy of perf.sh and perf.mjs in it: a command that takes 1 s on every
# commit but the last, where it takes 2 s (a delay put in on purpose); a
# stand-in page check that says it waited 1.5 s for its slot; and gate
# timings as land.sh writes them. Needs git, sh and node: no Chrome, go
# or docker.
# tools/tools-test.sh runs it; alone: tools/perf-test.sh
set -uo pipefail
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR MACHINE_MIN_IDLE

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-perf-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME='Perf Test' GIT_AUTHOR_EMAIL=perf-test@example.invalid
export GIT_COMMITTER_NAME='Perf Test' GIT_COMMITTER_EMAIL=perf-test@example.invalid
# A top and a sysctl of its own on PATH say the machine has room
# (machine-has-room.sh reads them), whatever this machine's own say:
# these runs are timed, not judged for room (its own case, below).
mkdir "$tmp/bin"
printf '#!/bin/sh\necho "CPU usage: 40.00%% user, 10.00%% sys, $FAKE_IDLE%% idle "\n' >"$tmp/bin/top"
printf '#!/bin/sh\necho 1\n' >"$tmp/bin/sysctl"
chmod +x "$tmp/bin/top" "$tmp/bin/sysctl"
export PATH="$tmp/bin:$PATH" FAKE_IDLE=90

checks=0 failed=0
is() {
  checks=$((checks + 1))
  if [ "$2" = "$3" ]; then
    printf '  ok    %s\n' "$1"
  else
    failed=$((failed + 1))
    printf '  FAIL  %s\n          got:  %s\n          want: %s\n' "$1" "$2" "$3"
  fi
}
has() {
  checks=$((checks + 1))
  case $2 in
    *"$3"*) printf '  ok    %s\n' "$1" ;;
    *)
      failed=$((failed + 1))
      printf '  FAIL  %s\n          want it to hold: %s\n          in:\n%s\n' "$1" "$3" "$(printf '%s\n' "$2" | sed 's/^/            /')"
      ;;
  esac
}

r=$tmp/repo
mkdir -p "$r/tools/pagetest"
git -C "$r" init -q -b main
cp "$here/perf.sh" "$here/perf.mjs" "$here/machine-has-room.sh" "$r/tools/"
echo 'sleep 1' >"$r/work.sh"
cat >"$r/tools/pagetest/stand-in.mjs" <<'EOF'
console.log('INFO slot: waited 1.5 s for a slot, 0 others held');
// 1.5 s for the wait it says, then 1 s of run.
await new Promise((r) => setTimeout(r, 2500));
console.log('PASS  a row');
EOF
git -C "$r" add -A && git -C "$r" commit -q -m first
echo x >"$r/other.txt"
git -C "$r" add -A && git -C "$r" commit -q -m 'the same work'
git -C "$r" tag same
echo 'sleep 2' >"$r/work.sh"
git -C "$r" commit -q -am 'the work made slower'
kept=$r/.git/slk-perf

echo "--list"
out=$("$r/tools/perf.sh" --list 2>&1)
is "it lists the measures, one a line" "$(printf '%s\n' "$out" | awk '{print $1}' | tr '\n' ' ')" 'command page-check page-list go-test gate quiet-loss '

echo "a delay put in on purpose"
out=$("$r/tools/perf.sh" command --base same --runs 4 -- sh work.sh 2>&1)
is "exit 0" "$?" 0
has "it names both sides and how they ran" "$out" "perf: command sh work.sh on base same ($(git -C "$r" rev-parse --short same)) and head $(git -C "$r" rev-parse --short HEAD), 4 runs each, side by side"
has "it gives the unit, and that lower is better" "$out" 'wall: the command, start to end; seconds, lower is better'
has "it reports head slower" "$out" 'head SLOWER by '
has "every base run beat every head run" "$out" 'every base run beat every head run'
has "it gives the CPU's idle share beside the numbers" "$out" "CPU idle, base same"
f=$(find "$kept" -name 'command-sh_work.sh-*.json')
is "one result is kept, named for the measure, its argument and the head commit" "$(basename "$f" | sed 's/-[0-9]\{8\}-[0-9]\{6\}-/-DATE-/')" "command-sh_work.sh-DATE-$(git -C "$r" rev-parse --short HEAD).json"
is "it holds each side's four runs and the CPU's idle share in each" "$(node -e 'const k = require(process.argv[1]); console.log(k.base.runs.length, k.head.runs.length, k.head.runs.every((x) => x.idle >= 0 && x.idle <= 100))' "$f")" '4 4 true'
slower=$f

echo "nothing changed"
git -C "$r" checkout -q same
out=$("$r/tools/perf.sh" command --base main~2 --runs 4 -- sh work.sh 2>&1)
is "exit 0" "$?" 0
has "it says so" "$out" 'no difference I can tell'
has "and gives both medians and spreads all the same" "$out" "    base main~2 ($(git -C "$r" rev-parse --short main~2))  1."
git -C "$r" checkout -q main

echo "--compare"
same=$(find "$kept" -name "command-sh_work.sh-*-$(git -C "$r" rev-parse --short same).json")
out=$("$r/tools/perf.sh" --compare "$same" "$slower" 2>&1)
is "exit 0" "$?" 0
has "the newer kept run is slower than the older" "$out" 'head SLOWER by '

echo "too few runs"
out=$("$r/tools/perf.sh" command --base same --runs 2 -- sh work.sh 2>&1)
has "with fewer than 4 a side it tells nothing" "$out" 'too few runs to tell (4 a side at least)'

echo "a page check"
out=$("$r/tools/perf.sh" page-check stand-in --runs 1 2>&1)
is "exit 0" "$?" 0
ran=$(node -e 'const k = require(process.argv[1]); const x = k.head.runs[0]; console.log(x.waited, x.ran >= 0.9 && x.ran < 2)' "$(find "$kept" -name 'page-check-stand-in-*.json')")
is "its wait for a slot is apart from its run" "$ran" '1.5 true'
printf 'console.log("FAIL  a row");\n' >"$r/tools/pagetest/broken.mjs"
out=$("$r/tools/perf.sh" page-check broken --runs 1 2>&1)
is "a check that fails: exit 1, and nothing judged" "$?|$(printf '%s\n' "$out" | tail -n 1)" '1|perf: a run failed, so nothing is judged: head '"$(git -C "$r" rev-parse --short HEAD)"', run 1: exit 0: FAIL  a row'
rm "$r/tools/pagetest/broken.mjs"

echo "room on the machine"
out=$(FAKE_IDLE=12 "$r/tools/perf.sh" command -- true 2>&1)
is "with the CPU 12% idle it refuses, exit 2, and says why" "$?|$out" '2|perf: machine-has-room: no: the CPU 12% idle over 3 s (room at 30% or more), memory pressure normal: numbers taken now would not be trusted. Run again when it has room. (Only the start is refused: a run in which the CPU was under 30% idle still runs, and is marked.)'
# Room at 101% idle, which this top says it has, and no run is that idle.
out=$(FAKE_IDLE=101 MACHINE_MIN_IDLE=101 "$r/tools/perf.sh" command --runs 2 -- sleep 0.2 2>&1)
has "a run in which the CPU was less idle than that is marked" "$out" '2 of its runs had the CPU under 101% idle: DO NOT TRUST THEM'

echo "the base's worktree"
is "no worktree is left" "$(git -C "$r" worktree list | wc -l | tr -d ' ')" 1

echo "the verdicts, on kept results made by hand"
# kept <file> <head runs...>: a kept result of the command measure.
kept_by_hand() {
  local f=$1
  shift
  node -e 'const [f, ...xs] = process.argv.slice(1); require("fs").writeFileSync(f, JSON.stringify({ measure: "command", arg: "x", date: "d", head: { ref: "HEAD", sha: "s", runs: xs.map((w) => ({ wall: Number(w), idle: 50 })) } }))' "$f" "$@"
}
kept_by_hand "$tmp/old.json" 10 10.2 10.4 10.6
kept_by_hand "$tmp/faster.json" 9 9.1 9.2 9.3
out=$("$r/tools/perf.sh" --compare "$tmp/old.json" "$tmp/faster.json" 2>&1)
has "every newer run beat every older one, the medians 11% apart: FASTER" "$out" 'head FASTER by 1.15 s (11.2%): every head run beat every base run'
kept_by_hand "$tmp/close.json" 9.8 9.85 9.9 9.95
out=$("$r/tools/perf.sh" --compare "$tmp/old.json" "$tmp/close.json" 2>&1)
has "every newer run beat every older one, the medians under 5% apart: no difference" "$out" 'no difference I can tell'
kept_by_hand "$tmp/mixed.json" 5 5.1 5.2 10.5
out=$("$r/tools/perf.sh" --compare "$tmp/old.json" "$tmp/mixed.json" 2>&1)
has "medians far apart, the runs overlapping: no difference" "$out" 'no difference I can tell'
kept_by_hand "$tmp/zero.json" 0 0 0 0
out=$("$r/tools/perf.sh" --compare "$tmp/zero.json" "$tmp/old.json" 2>&1)
has "a base median of 0: it says why it tells nothing" "$out" "the base's median is 0, so there is no share of it to judge by"

echo "--heavy"
out=$("$r/tools/perf.sh" page-list per-commit 2>&1)
is "a heavy measure without --heavy: exit 2, and it says to ask for it" "$?|$(printf '%s\n' "$out" | tail -n 1)" '2|perf: page-list is heavy (a list takes from minutes to an hour a run): ask for it with --heavy'

echo "a base without the tool, and a signal"
out=$("$r/tools/perf.sh" go-test ./x --base same --runs 1 2>&1)
is "tools/go.sh is in neither tree: exit 1, the run failed as one that could not start" "$?|$(printf '%s\n' "$out" | grep -c 'it could not start')" '1|1'
is "and the base's worktree is gone" "$(git -C "$r" worktree list | wc -l | tr -d ' ')" 1
"$r/tools/perf.sh" command --base same --runs 1 -- sleep 30 >/dev/null 2>&1 &
pid=$!
for _ in $(seq 100); do [ "$(git -C "$r" worktree list | wc -l | tr -d ' ')" = 2 ] && break; sleep 0.1; done
is "(a run with a base under way has its worktree)" "$(git -C "$r" worktree list | wc -l | tr -d ' ')" 2
kill -TERM "$pid"
wait "$pid"
is "TERM stops it, exit 130, and its worktree is gone" "$?|$(git -C "$r" worktree list | wc -l | tr -d ' ')" '130|1'

echo "the gate's timings"
mkdir -p "$r/.git/slk-land"
printf '%s\n' \
  $'2026-12-24 10:00\ta\tstep\ttools/go-check.sh ./...\t40\t\t\t' \
  $'2026-12-24 10:00\ta\tcheck\tlate\t590\t20\tpass\tparallel' \
  $'2026-12-24 10:00\ta\tgate\tx\t900\t\tpass\t' \
  $'2026-12-24 11:00\tb\tstep\ttools/go-check.sh ./...\t50\t\t\t' \
  $'2026-12-24 11:00\tb\tcheck\tlate\t600\t10\tpass\tparallel' \
  $'2026-12-24 11:00\tb\tgate\tx\t1000\t\tpass\t' >"$r/.git/slk-land/timings.tsv"
out=$("$r/tools/perf.sh" gate --runs 1 2>&1)
has "the last gate only, with --runs 1" "$out" 'step  50 (50 to 50)'
out=$("$r/tools/perf.sh" gate 2>&1)
has "a step's median over the gates" "$out" 'step  45 (40 to 50)'
has "a check's, and its wait apart" "$out" 'check 595 (590 to 600)           late (waited 15 (10 to 20))'

echo "the waits behind a quiet slot"
# Logs as the runner leaves them, each made as its check starts (touch -t
# sets that time too, and no later than now) and last written as it
# ends, in the hour before this one (h, the day before at midnight):
# still-clock held a quiet slot h:00:10 to h:01:40; late waited h:00:00
# to h:01:00, 50 s of it behind still-clock; tables waited after it.
t=$r/tmp && mkdir -p "$t/page-test-run-a"
h=$(date -v-1H +%Y%m%d%H)
# left kept the others out for its first 30 s of h:10:00 to h:11:40, and
# after waited h:10:00 to h:11:00, 30 s of it behind left.
log() { echo "INFO slot: waited $3 s for a $4slot, 3 others held${6:-}" >"$t/page-test-run-a/$1.log"; touch -t "$h$2" "$t/page-test-run-a/$1.log"; touch -m -t "$h$5" "$t/page-test-run-a/$1.log"; }
log still-clock.alone 00.00 10 'quiet ' 01.40
log late 00.00 60 '' 02.00
log tables 01.40 5 '' 01.50
log left.alone 10.00 0 'quiet ' 11.40 $'\nINFO slot: keeps the others out for 30 s'
log after 10.00 60 '' 11.50
out=$(TMPDIR=$t "$r/tools/perf.sh" quiet-loss 2>&1)
has "the total" "$out" "5 page checks' logs; seconds checks waited for a slot while a quiet one kept them out: 80"
has "by the check that held it" "$out" '50 s waited behind still-clock (1 quiet runs, 90 s keeping others out)'
has "and for one that let them in while it ran, only until then" "$out" '30 s waited behind left (1 quiet runs, 30 s keeping others out)'

if [ "$failed" -gt 0 ]; then
  echo "perf-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "perf-test: all $checks checks passed"

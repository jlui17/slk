#!/usr/bin/env bash
# Runs the tests of the scripts under tools/: one line per suite with ok or
# FAIL and its seconds, and exit 1 when any failed. Four run at a time.
# The landing gate (tools/land.sh) runs it with --changed.
#
#   tools/tools-test.sh                  every suite
#   tools/tools-test.sh --changed BASE   only the suites one of whose files
#                                        differs from BASE (committed or
#                                        not); every suite when this script
#                                        does
#   tools/tools-test.sh NAME...          only the suites named
#   tools/tools-test.sh --list           each suite's name, command and
#                                        files, with a tab between them
#
# It fails, before it runs anything, on a test file under tools/ that no
# suite runs. A failed suite's last lines are printed, and its whole
# output is kept in the folder the last line names.
#
# In a landing's gate (tools/land.sh sets PAGE_TEST_LANDING=1) a suite that
# fails runs a second time, alone, after the others, and counts as passed
# if that run passes: a line "tools-test: passed on a second run: NAME
# (first run failed: its FAIL lines)" says so.
set -uo pipefail

# name | the command, run from the repo's root | the files it tests: when
# one of them changes the suite runs under --changed. A name that ends in
# / is a folder. The shortest first: they start from the last. The
# claude-host tests mostly wait, each on a host, folder and socket of its
# own, so four of them run at a time.
suites() {
  cat <<'EOF'
t3slack|tools/t3slack-test.sh|tools/t3slack tools/t3slack-test.sh
backend|tools/backend-test.sh|tools/backend.sh tools/backend-test.sh
backend-ensure|tools/backend-ensure-test.sh|tools/backend.sh tools/backend-ensure-test.sh
page-test|tools/page-test-test.sh|tools/page-test.sh tools/page-test-test.sh
page-test-full-pass|tools/page-test-full-pass-test.sh|tools/page-test-full-pass.sh tools/page-test-full-pass-test.sh
machine-has-room|tools/machine-has-room-test.sh|tools/machine-has-room.sh tools/machine-has-room-test.sh
unittest-processes|python3 tools/unittest-processes-test.py|tools/unittest-processes.py tools/unittest-processes-test.py
gui-status|tools/gui-status-test.sh|tools/gui-status.sh tools/backend.sh tools/gui-status-test.sh internal/cache/acrossbinaries_fork_test.go
backend-role|tools/backend-role-test.sh|tools/backend.sh tools/backend-role-test.sh
fork-boundary|python3 tools/fork-boundary-test.py|tools/fork-boundary.py tools/fork-boundary-test.py
host-bridge|python3 tools/host-bridge-test.py|tools/host-bridge.py tools/host-bridge-test.py tools/claude-host/host.py
page-test-reuse|tools/page-test-reuse-test.sh|tools/page-test-run.mjs tools/pagetest/slots.mjs tools/page-test-reads.mjs tools/pagetest/passes/ tools/page-test-reuse-test.sh tools/land.sh tools/page-test-full-pass.sh tools/prove.py tools/perf.mjs
gui-refresh|tools/gui-refresh-test.sh|tools/gui-refresh.sh tools/backend.sh tools/gui-refresh-test.sh tools/claude-host/host.py
prove|tools/prove-test.sh|tools/prove.py tools/prove-test.sh
perf|tools/perf-test.sh|tools/perf.sh tools/perf.mjs tools/perf-test.sh tools/machine-has-room.sh
claude-host|python3 -I tools/unittest-processes.py 4 discover -s tools/claude-host -p test_*.py|tools/claude-host/ tools/host-bridge.py tools/unittest-processes.py
land|tools/land-test.sh|tools/land.sh tools/gate.sh tools/land-test.sh
land-faults|tools/land-fault-test.sh|tools/land.sh tools/land-fault-test.sh
tools-test|tools/tools-test-test.sh|tools/tools-test.sh tools/tools-test-test.sh tools/unittest-processes.py
page-test-run|tools/page-test-run-test.sh|tools/page-test-run.mjs tools/pagetest/slots.mjs tools/pagetest/clock/checks.mjs tools/pagetest/passes/ tools/page-test-lists.mjs tools/page-test-reads.mjs tools/page-test-tiers.mjs tools/page-test-areas.txt tools/page-test-run-test.sh
EOF
}

repo=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$repo" || exit 2
# The role the gate runs in: nothing a suite starts may take the user
# role's names by default, whoever's shell this is.
export SLK_ROLE=agent

usage() {
  sed -n '2,/^set -uo/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
}

base='' list='' wanted=()
while [ $# -gt 0 ]; do
  case $1 in
    --changed)
      [ $# -ge 2 ] || { echo "tools-test: --changed needs a commit to compare with, as in --changed main" >&2; exit 2; }
      base=$2
      shift 2
      ;;
    --list) list=1 && shift ;;
    -h | --help) usage && exit 0 ;;
    -*) echo "tools-test: unknown option $1 (see --help)" >&2 && exit 2 ;;
    *) wanted+=("$1") && shift ;;
  esac
done

if [ -n "$list" ]; then
  suites | tr '|' '\t'
  exit 0
fi

# Every test file under tools/ is run by a suite: the command names it, or
# it is a test_*.py in the folder a command's unittest discovery reads.
unrun=''
for f in tools/*-test.sh tools/*-test.py tools/claude-host/test_*.py; do
  [ -e "$f" ] || continue
  # Three runners with a test's name: this one, the page checks', and the
  # behavior harness's, which lands with that harness.
  case $f in tools/tools-test.sh | tools/page-test.sh | tools/behavior-test.sh) continue ;; esac
  found=''
  while IFS='|' read -r name cmd files; do
    case " $cmd " in
      *" $f "*) found=1 ;;
      *" discover -s ${f%/*} -p test_*.py "*) found=1 ;;
    esac
  done < <(suites)
  [ -n "$found" ] || unrun="$unrun $f"
done
if [ -n "$unrun" ]; then
  for f in $unrun; do
    echo "tools-test: $f is a test no suite runs. Add a line for it to suites() in tools/tools-test.sh: its name, its command, and the files it tests." >&2
  done
  exit 1
fi

for w in ${wanted[@]+"${wanted[@]}"}; do
  suites | grep -q "^$w|" || { echo "tools-test: no suite named $w (see --list)" >&2; exit 2; }
done

# With --changed: the paths that differ from where this tree left BASE,
# with the changes not committed and the files git does not track yet.
# Of the whole tree: a suite may test a file outside tools/ (gui-status
# reads the cache test's constants).
changed=''
if [ -n "$base" ]; then
  from=$(git merge-base "$base" HEAD) || { echo "tools-test: --changed $base: git finds no commit this tree shares with it" >&2; exit 2; }
  changed=$(git diff --name-only "$from" && git ls-files --others --exclude-standard) || exit 2
fi
# touched <files>: whether one of them changed.
touched() {
  local f path
  while IFS= read -r path; do
    [ "$path" != tools/tools-test.sh ] || return 0
    for f in "$@"; do
      case $f in
        */) case $path in "$f"*) return 0 ;; esac ;;
        *) [ "$path" != "$f" ] || return 0 ;;
      esac
    done
  done <<<"$changed"
  return 1
}

logs=$(mktemp -d "${TMPDIR:-/tmp}/slk-tools-test.XXXXXX")
# run_suite <name> <command> <log>: runs it and says its line, and the
# last lines of one that failed.
run_suite() {
  local t=$SECONDS
  # shellcheck disable=SC2086  # the command, one word each
  if $2 >"$3" 2>&1 </dev/null; then
    printf 'tools-test: ok    %-12s %ss\n' "$1" "$((SECONDS - t))"
    rm -f "$3"
  else
    say_failed "$1" "$((SECONDS - t))" "$2" "$3"
    return 1
  fi
}
# say_failed <name> <seconds> <command> <log>
say_failed() {
  printf 'tools-test: FAIL  %-12s %ss  run it alone: %s\n' "$1" "$2" "$3"
  tail -n 30 "$4" | sed 's/^/tools-test:   | /'
}

# may_start <name> <names running> <how many wait>: whether it may run
# beside those. perf compares the times of runs with each other, so it has
# the machine to itself, after the others. gui-refresh lets go of a free
# port before it uses it, and host-bridge and claude-host, which take free
# ports too, could be given the same one.
may_start() {
  case $1 in
    perf) [ -z "$2" ] && [ "$3" -eq 1 ] ;;
    gui-refresh) [[ "$2" != *" host-bridge "* && "$2" != *" claude-host "* ]] ;;
    host-bridge | claude-host) [[ "$2" != *" gui-refresh "* ]] ;;
  esac
}

# run_suites <how many at once> <log's ending> <name|command>...: runs
# them, the last of the list first, says each one's lines when it has
# ended, and leaves the names of the failed in $failed_names. Each suite is
# a process group of its own, so that a stop reaches all it started.
pids=() names=() cmds=() begun=() failed_names=' '
run_suites() {
  local at_once=$1 ending=$2 waiting=() i n name cmd
  shift 2
  waiting=("$@")
  failed_names=' '
  while [ ${#waiting[@]} -gt 0 ] || [ ${#pids[@]} -gt 0 ]; do
    for ((i = ${#waiting[@]} - 1; i >= 0 && ${#pids[@]} < at_once; i--)); do
      name=${waiting[i]%%|*} cmd=${waiting[i]#*|}
      may_start "$name" "${names[*]+ ${names[*]} }" ${#waiting[@]} || continue
      set -m
      (trap - INT TERM HUP && run_suite "$name" "$cmd" "$logs/$name$ending.log") >"$logs/said.$name" 2>&1 &
      set +m
      pids+=($!) names+=("$name") cmds+=("$cmd") begun+=("$SECONDS")
      waiting=(${waiting[@]+"${waiting[@]:0:i}"} ${waiting[@]+"${waiting[@]:i+1}"})
    done
    sleep 0.1
    n=${#pids[@]}
    for ((i = n - 1; i >= 0; i--)); do
      ! kill -0 "${pids[i]}" 2>/dev/null || continue
      wait "${pids[i]}" || {
        failed_names="$failed_names${names[i]} "
        # One whose shell was killed has said nothing.
        grep -q '^tools-test: FAIL ' "$logs/said.${names[i]}" || say_failed "${names[i]}" "$((SECONDS - begun[i]))" "${cmds[i]}" "$logs/${names[i]}$ending.log"
      }
      cat "$logs/said.${names[i]}"
      rm -f "$logs/said.${names[i]}"
      pids=(${pids[@]+"${pids[@]:0:i}"} ${pids[@]+"${pids[@]:i+1}"})
      names=(${names[@]+"${names[@]:0:i}"} ${names[@]+"${names[@]:i+1}"})
      cmds=(${cmds[@]+"${cmds[@]:0:i}"} ${cmds[@]+"${cmds[@]:i+1}"})
      begun=(${begun[@]+"${begun[@]:0:i}"} ${begun[@]+"${begun[@]:i+1}"})
    done
  done
}
# How long the suites have to end once told to: claude-host's tests end
# their hosts first, for up to 60 s.
STOP_WITHIN=70
# until_gone <seconds>: waits until no process is left in the groups in
# $left, and takes each out that is gone.
until_gone() {
  local end=$((SECONDS + $1)) group still
  while :; do
    still=''
    for group in $left; do ! kill -0 -- "-$group" 2>/dev/null || still="$still $group"; done
    left=$still
    [ -n "$left" ] && [ "$SECONDS" -lt "$end" ] || return 0
    sleep 0.1
  done
}
# stopped <exit status>: ends the suites that run, with all they started.
# It asks the shell which those are: one just started is not in pids yet.
stopped() {
  local group
  trap '' INT TERM HUP
  left=$(jobs -p)
  for group in $left; do kill -TERM -- "-$group" 2>/dev/null; done
  until_gone "$STOP_WITHIN"
  if [ -n "$left" ]; then
    echo "tools-test: killed what still ran $STOP_WITHIN s after the stop"
    for group in $left; do kill -KILL -- "-$group" 2>/dev/null; done
    until_gone 5
  fi
  if [ -n "$left" ]; then
    echo "tools-test: stopped, but these process groups still run:$left. The suites' output so far: $logs"
  else
    echo "tools-test: stopped; no suite runs on. Their output so far: $logs"
  fi
  exit "$1"
}
trap 'stopped 130' INT
trap 'stopped 143' TERM
trap 'stopped 129' HUP

chosen=() start=$SECONDS
set -f # a command's words are taken as written: test_*.py is a pattern for the tests' runner
while IFS='|' read -r name cmd files <&3; do
  if [ ${#wanted[@]} -gt 0 ]; then
    case " ${wanted[*]} " in *" $name "*) ;; *) continue ;; esac
  fi
  # shellcheck disable=SC2086  # the files, one word each
  if [ -n "$base" ] && ! touched $files; then
    printf 'tools-test: skip  %-12s none of its files differs from %s\n' "$name" "$base"
    continue
  fi
  chosen+=("$name|$cmd")
done 3< <(suites)
ran=${#chosen[@]}
run_suites 4 '' ${chosen[@]+"${chosen[@]}"}

again=()
for suite in ${chosen[@]+"${chosen[@]}"}; do
  [[ "$failed_names" != *" ${suite%%|*} "* ]] || again+=("$suite")
done
failed=${#again[@]}
# In a landing's gate a suite that failed runs once more, alone, after the
# others, and passes if that run does: never a third time, and nowhere else.
if [ "${PAGE_TEST_LANDING:-}" = 1 ] && [ "$failed" -gt 0 ]; then
  failed=0
  echo "tools-test: second run of: $(printf '%s\n' "${again[@]}" | cut -d'|' -f1 | tr '\n' ' ')"
  for suite in "${again[@]}"; do
    name=${suite%%|*}
    # The lines of the first run that start with FAIL or ERROR, or its last.
    rows=$(awk '/^ *(FAIL|ERROR)[: ]/ { sub(/^ *(FAIL|ERROR):? */, ""); printf "%s%s", sep, $0; sep = "; " }' "$logs/$name.log")
    [ -n "$rows" ] || rows=$(tail -n 1 "$logs/$name.log")
    run_suites 1 .second "$suite"
    if [ "$failed_names" = ' ' ]; then
      echo "tools-test: passed on a second run: $name (first run failed: $rows)"
      rm -f "$logs/$name.log"
    else
      failed=$((failed + 1))
    fi
  done
fi

if [ "$failed" -gt 0 ]; then
  echo "tools-test: $failed of $ran suites FAILED ($((SECONDS - start))s). Their whole output: $logs"
  exit 1
fi
rmdir "$logs"
if [ "$ran" -eq 0 ]; then
  echo "tools-test: no suite ran: no file a suite tests differs from $base"
else
  echo "tools-test: all $ran suites passed ($((SECONDS - start))s)"
fi

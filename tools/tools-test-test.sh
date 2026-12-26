#!/usr/bin/env bash
# Tests tools/tools-test.sh in a throwaway repo that holds a copy of it,
# with a stand-in for each suite's command that writes its suite's name
# down: which suites a change runs under --changed, what a failing suite
# and a test no suite runs make it say, the role the suites run in, and
# the second run a landing's gate gives a suite that failed.
# The stand-ins are made from the runner's own --list, so a new suite is
# a new stand-in with no edit here. tools/tools-test.sh runs it.
set -uo pipefail
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-tools-test-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/tmp"
export TMPDIR=$tmp/tmp
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid
export RAN=$tmp/ran
# A landing's gate runs this suite with PAGE_TEST_LANDING set: the runs
# here set it themselves.
unset FAIL_SUITE FAIL_ONCE PAGE_TEST_LANDING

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
      printf '  FAIL  %s\n          no "%s" in:\n%s\n' "$1" "$3" "$2"
      ;;
  esac
}

r=$tmp/repo
mkdir -p "$r/tools"
git init -q -b main "$r"
cp "$here/tools-test.sh" "$r/tools/tools-test.sh"
# Each file a suite tests, and in place of each suite's command a
# stand-in: it writes the suite's name and the role it runs in to $RAN,
# says a line, and fails when $FAIL_SUITE is its suite, or on its first
# run when $FAIL_ONCE is: with a FAIL line as its kind of test prints it,
# and the python one with none.
all=''
while IFS=$'\t' read -r name cmd files; do
  all="$all$name "
  for f in $files; do
    case $f in
      */) mkdir -p "$r/$f" ;;
      *) mkdir -p "$r/$(dirname "$f")" && { [ -e "$r/$f" ] || echo "a tool" >"$r/$f"; } ;;
    esac
  done
  case $cmd in
    'python3 -I tools/unittest-processes.py '*)
      dir=${cmd#* discover -s }
      dir=${dir%% *}
      printf 'import os\nimport unittest\n\n\nclass T(unittest.TestCase):\n    def test_it(self):\n        with open(os.environ["RAN"], "a") as f:\n            f.write("%s " + os.environ["SLK_ROLE"] + "\\n")\n        print("said by %s")\n        once = os.environ["RAN"] + ".once"\n        if os.environ.get("FAIL_ONCE") == "%s" and not os.path.exists(once):\n            open(once, "w").close()\n            self.fail("the first time")\n        self.assertNotEqual(os.environ.get("FAIL_SUITE"), "%s")\n' "$name" "$name" "$name" "$name" >"$r/$dir/test_standin.py"
      ;;
    'python3 '*)
      printf 'import os\nimport sys\nwith open(os.environ["RAN"], "a") as f:\n    f.write("%s " + os.environ["SLK_ROLE"] + "\\n")\nprint("said by %s")\nonce = os.environ["RAN"] + ".once"\nif os.environ.get("FAIL_ONCE") == "%s" and not os.path.exists(once):\n    open(once, "w").close()\n    sys.exit(1)\nsys.exit(os.environ.get("FAIL_SUITE") == "%s")\n' "$name" "$name" "$name" "$name" >"$r/${cmd#python3 }"
      ;;
    *)
      printf '#!/bin/sh\necho "%s $SLK_ROLE" >>"$RAN"\necho "said by %s"\nif [ "${FAIL_ONCE:-}" = %s ] && [ ! -e "$RAN.once" ]; then\n  touch "$RAN.once"\n  echo "  FAIL  %s, the first time"\n  echo "          got:  late"\n  exit 1\nfi\n[ "${FAIL_SUITE:-}" != %s ]\n' "$name" "$name" "$name" "$name" "$name" >"$r/$cmd"
      chmod +x "$r/$cmd"
      ;;
  esac
done < <("$here/tools-test.sh" --list)
cp "$here/tools-test.sh" "$here/unittest-processes.py" "$r/tools/"
echo notes >"$r/notes.md"
git -C "$r" add -A
git -C "$r" commit -q -m base

# in_order <names, a line each>: the same names in the list's order.
in_order() {
  local name
  for name in $all; do grep -x -e "$name" <<<"$1"; done | tr '\n' ' '
}
# run <args>: the throwaway's runner; $out, $rc, $ran: the suites whose
# stand-ins ran, in the list's order, one that ran twice twice; and $last:
# the one that started last.
run() {
  rm -f "$RAN" "$RAN.once"
  out=$("$r/tools/tools-test.sh" "$@" 2>&1)
  rc=$?
  ran=$(in_order "$(cut -d' ' -f1 "$RAN" 2>/dev/null)")
  last=$(tail -n 1 "$RAN" 2>/dev/null | cut -d' ' -f1)
}
# on_a_branch: the checkout as main has it, on a new branch.
on_a_branch() {
  git -C "$r" checkout -q -f -B try main
  git -C "$r" clean -q -fd
}

echo "every suite"
SLK_ROLE=user run
is "exit 0, and each suite ran once" "$rc $ran" "0 $all"
is "one ok line a suite" "$(printf '%s\n' "$out" | grep -c '^tools-test: ok    ')" "$(wc -w <<<"$all" | tr -d ' ')"
has "the last line says all passed" "$(printf '%s\n' "$out" | tail -n 1)" "suites passed"
is "started in the user role, every suite still runs in the agent role" "$(cut -d' ' -f2 "$RAN" | sort -u)" agent

echo "--changed"
on_a_branch
run --changed main
is "nothing changed: exit 0, and no suite ran" "$rc $ran" '0 '
has "it says no suite ran, and names what it compared with" "$out" 'tools-test: no suite ran: no file a suite tests differs from main'
has "and a skip line names a suite" "$out" 'tools-test: skip  backend '
echo more >>"$r/notes.md"
git -C "$r" commit -q -am 'notes'
run --changed main
is "a commit that changes no file a suite tests: no suite ran" "$rc $ran" '0 '
on_a_branch
echo changed >>"$r/tools/backend.sh"
git -C "$r" commit -q -am 'backend.sh'
run --changed main
is "a commit that changes backend.sh: the five suites that read it" "$rc $ran" '0 backend backend-ensure gui-status backend-role gui-refresh '
on_a_branch
echo changed >>"$r/internal/cache/acrossbinaries_fork_test.go"
git -C "$r" commit -q -am 'the cache test gui-status.sh reads'
run --changed main
is "a commit that changes a suite's file outside tools/: that suite" "$rc $ran" '0 gui-status '
on_a_branch
echo changed >>"$r/tools/land.sh"
run --changed main
is "land.sh changed and not committed: the landing's two suites, and the reuse's, which holds that a landing never asks for it" "$rc $ran" '0 page-test-reuse land land-faults '
on_a_branch
echo new >"$r/tools/claude-host/new.py"
run --changed main
is "a file git does not track yet in a folder a suite tests: that suite" "$rc $ran" '0 claude-host '
on_a_branch
echo '# changed' >>"$r/tools/tools-test.sh"
run --changed main
is "the runner itself changed: every suite" "$rc $ran" "0 $all"
on_a_branch
git -C "$r" worktree add -q --detach "$tmp/landing" main
echo changed >>"$tmp/landing/tools/gui-status.sh"
git -C "$tmp/landing" commit -q -am 'gui-status.sh'
rm -f "$RAN"
out=$("$tmp/landing/tools/tools-test.sh" --changed refs/heads/main 2>&1)
is "as the landing runs it, in a worktree with the merged commit and no branch: the changed tool's suite" "$? $(cut -d' ' -f1 "$RAN" | tr '\n' ' ')" '0 gui-status '
run --changed no-such-commit
is "a commit that is not there: exit 2, and no suite ran" "$rc $ran" '2 '

echo "a suite that fails"
on_a_branch
FAIL_SUITE=backend run
is "exit 1, and the suites after it still ran" "$rc $ran" "1 $all"
has "its line says FAIL" "$out" 'tools-test: FAIL  backend '
has "and the command that runs it alone" "$out" 'run it alone: tools/backend-test.sh'
has "what it said is printed" "$out" 'tools-test:   | said by backend'
kept=$(printf '%s\n' "$out" | sed -n 's/.*Their whole output: //p')
is "the last line names a folder that holds its whole output, and no passing suite's" "$(ls "$kept" 2>&1)" backend.log
FAIL_SUITE=claude-host run
has "a failing unittest suite fails too" "$rc $out" '1 tools-test: '
has "and is named" "$out" 'tools-test: FAIL  claude-host '

echo "a suite that fails once"
on_a_branch
FAIL_ONCE=backend run
is "in a builder's own run it fails the run, and no suite runs twice" "$rc $ran" "1 $all"
PAGE_TEST_LANDING=1 FAIL_ONCE=backend run
is "in a landing's gate it runs once more, after the others, and the run passes; no other suite ran twice" "$rc $ran" "0 ${all/ backend / backend backend }"
is "and the second run came last" "$last" backend
has "its first run's line says FAIL" "$out" 'tools-test: FAIL  backend '
has "a line says which suites run again" "$out" 'tools-test: second run of: backend'
is "one line names the suite and the line that failed first" "$(printf '%s\n' "$out" | grep 'passed on a second run')" 'tools-test: passed on a second run: backend (first run failed: backend, the first time)'
has "the last line says all passed" "$(printf '%s\n' "$out" | tail -n 1)" "suites passed"
PAGE_TEST_LANDING=1 FAIL_ONCE=claude-host run
has "a unittest suite's failing line is the test that failed" "$rc $out" '0 '
has "and is named" "$out" 'tools-test: passed on a second run: claude-host (first run failed: test_it (test_standin.T'
PAGE_TEST_LANDING=1 FAIL_ONCE=host-bridge run
has "a suite that failed with no FAIL line is named with its last line" "$rc $out" 'tools-test: passed on a second run: host-bridge (first run failed: said by host-bridge)'

echo "a landing's gate: a suite that fails twice"
PAGE_TEST_LANDING=1 FAIL_SUITE=backend run
is "it fails the run after one second run, never a third" "$rc $ran" "1 ${all/ backend / backend backend }"
is "both runs' FAIL lines are shown, and nothing says it passed" "$(printf '%s\n' "$out" | grep -c '^tools-test: FAIL  backend ')|$(printf '%s\n' "$out" | grep -c 'passed on a second run')" '2|0'
kept=$(printf '%s\n' "$out" | sed -n 's/.*Their whole output: //p')
is "the last line names a folder that holds both runs' output" "$(ls "$kept" 2>&1 | tr '\n' ' ')" 'backend.log backend.second.log '
PAGE_TEST_LANDING=1 run
is "a landing's gate where every suite passes: none runs twice" "$rc $ran" "0 $all"

echo "suites side by side"
on_a_branch
# These stand-ins write down when they begin and end, and what they were
# told by a signal.
cat >"$r/tools/slow.sh" <<'EOF'
#!/bin/bash
if [ -n "${DEAF:-}" ]; then trap '' TERM; else trap 'sleep 1; echo "told TERM $1" >>"$RAN"; exit 143' TERM; fi
echo "begins $1" >>"$RAN"
echo "said by $1"
[ "$1" != "${DIES:-}" ] || kill -KILL $PPID $$
# gui-refresh outlasts those it starts with, so that others start beside it.
[ "$1" != gui-refresh ] || SLOW=${SLOW:-3}
sleep "${SLOW:-0.6}" &
echo $! >>"$RAN.pids"
wait
echo "ends $1" >>"$RAN"
[[ " ${FAIL_SUITES:-} " != *" $1 "* ]]
EOF
while IFS=$'\t' read -r name cmd files; do
  case $cmd in
    'python3 -I '*) printf 'import subprocess\nimport unittest\n\n\nclass T(unittest.TestCase):\n    def test_it(self):\n        self.assertEqual(subprocess.call(["bash", "tools/slow.sh", "%s"]), 0)\n' "$name" >"$r/tools/claude-host/test_standin.py" ;;
    'python3 '*) printf 'import subprocess\nimport sys\nsys.exit(subprocess.call(["bash", "tools/slow.sh", "%s"]))\n' "$name" >"$r/${cmd#python3 }" ;;
    *) printf '#!/bin/bash\nexec bash tools/slow.sh %s\n' "$name" >"$r/$cmd" ;;
  esac
done < <("$r/tools/tools-test.sh" --list)
# beside: from $RAN, the most suites that ran at once, and each suite that
# may not run beside another with those it ran beside.
beside() {
  awk '$1 == "begins" { for (o in on) { with[$2] = with[$2] " " o; with[o] = with[o] " " $2 } on[$2] = 1; if (++n > most) most = n }
    $1 == "ends" { delete on[$2]; n-- }
    END { print most
      print "perf:" with["perf"]
      print "gui-refresh and a suite that takes ports:" (with["gui-refresh"] ~ / (host-bridge|claude-host)( |$)/ ? " together" : "") }' "$RAN"
}
run
is "all pass, each once" "$rc $(in_order "$(sed -n 's/^begins //p' "$RAN")")" "0 $all"
is "four ran at once and never more; perf ran beside none, and gui-refresh not beside host-bridge or claude-host" "$(beside)" "4
perf:
gui-refresh and a suite that takes ports:"
run gui-refresh host-bridge
is "gui-refresh, started first, has host-bridge wait" "$rc $(tr '\n' ' ' <"$RAN")" '0 begins gui-refresh ends gui-refresh begins host-bridge ends host-bridge '
FAIL_SUITES='land t3slack' run
is "two that fail while others run: exit 1, and each is named" "$rc $(printf '%s\n' "$out" | awk '/^tools-test: FAIL/ { print $3 }' | sort | tr '\n' ' ')" '1 land t3slack '
has "and the last line counts them" "$(printf '%s\n' "$out" | tail -n 1)" 'tools-test: 2 of '
is "and every suite ran" "$(in_order "$(sed -n 's/^begins //p' "$RAN")")" "$all"
DIES=backend run
is "one killed with the shell that started it: exit 1, and it is named" "$rc $(printf '%s\n' "$out" | awk '/^tools-test: FAIL/ { print $3 }' | tr '\n' ' ')" '1 backend '
has "with the command that runs it alone" "$out" 'run it alone: tools/backend-test.sh'
has "and what it said" "$out" 'tools-test:   | said by backend'

echo "a stopped run"
# stop <signal>: starts the suites, sends the signal to the runner alone
# once four run, and leaves $rc, $left: how many of the four's processes
# still run, $told: how many of the four had the time to end by themselves,
# and $said.
stop() {
  local pid i
  rm -f "$RAN" "$RAN.pids"
  # In the background bash would have the runner take no SIGINT.
  SLOW=600 python3 -c 'import os, signal, sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.execv(sys.argv[1], sys.argv[1:])' "$r/tools/tools-test.sh" >"$tmp/said" 2>&1 &
  pid=$!
  for ((i = 0; i < 200; i++)); do
    [ "$(grep -c . "$RAN.pids" 2>/dev/null)" != 4 ] || break
    sleep 0.1
  done
  kill "-$1" "$pid"
  for ((i = 0; i < 900; i++)); do kill -0 "$pid" 2>/dev/null && sleep 0.1 || break; done
  kill -KILL "$pid" 2>/dev/null # one that took no signal
  wait "$pid"
  rc=$?
  said=$(cat "$tmp/said")
  told=$(grep -c '^told TERM ' "$RAN")
  left=0
  while read -r pid; do
    ! kill -0 "$pid" 2>/dev/null || { left=$((left + 1)) && kill -KILL "$pid"; }
  done <"$RAN.pids"
}
stop TERM
is "told TERM: exit 143, four suites had begun, each was told and ended by itself, and none of what they started is left" "$rc $(grep -c begins "$RAN") $told $left" '143 4 4 0'
has "it says so" "$said" 'tools-test: stopped; no suite runs on.'
stop INT
is "told INT: exit 130, and the same" "$rc $(grep -c begins "$RAN") $told $left" '130 4 4 0'
stop HUP
is "told HUP: exit 129, and the same" "$rc $(grep -c begins "$RAN") $told $left" '129 4 4 0'
sed 's/^STOP_WITHIN=.*/STOP_WITHIN=2/' "$here/tools-test.sh" >"$r/tools/tools-test.sh"
DEAF=1 stop TERM
is "suites that do not end when told: they are killed once their time is over" "$rc $(grep -c begins "$RAN") $told $left" '143 4 0 0'
has "and it says so" "$said" 'tools-test: killed what still ran 2 s after the stop'

echo "a test no suite runs"
on_a_branch
echo 'exit 0' >"$r/tools/new-tool-test.sh"
run
is "exit 1, and no suite ran" "$rc $ran" '1 '
has "it names the file and where to add it" "$out" 'tools-test: tools/new-tool-test.sh is a test no suite runs. Add a line for it to suites() in tools/tools-test.sh'

on_a_branch
echo 'exit 0' >"$r/tools/behavior-test.sh"
run backend
is "tools/behavior-test.sh, a runner and not a tool's test, needs no suite" "$rc $ran" '0 backend '

echo "suites by name"
on_a_branch
run backend land
is "only those ran" "$rc $ran" '0 backend land '
run no-such-suite
is "a name that is no suite: exit 2, and no suite ran" "$rc $ran" '2 '

echo
if [ "$failed" -gt 0 ]; then
  echo "tools-test-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "tools-test-test: all $checks checks passed"

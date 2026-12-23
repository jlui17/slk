#!/usr/bin/env bash
# Runs the tests of the scripts under tools/: one line per suite with ok or
# FAIL and its seconds, and exit 1 when any failed. The landing gate
# (tools/land.sh) runs it with --changed.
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
set -uo pipefail

# name | the command, run from the repo's root | the files it tests: when
# one of them changes the suite runs under --changed. A name that ends in
# / is a folder. The shortest first.
suites() {
  cat <<'EOF'
tools-test|tools/tools-test-test.sh|tools/tools-test.sh tools/tools-test-test.sh
backend|tools/backend-test.sh|tools/backend.sh tools/backend-test.sh
backend-role|tools/backend-role-test.sh|tools/backend.sh tools/backend-role-test.sh
backend-ensure|tools/backend-ensure-test.sh|tools/backend.sh tools/backend-ensure-test.sh
gui-status|tools/gui-status-test.sh|tools/gui-status.sh tools/backend.sh tools/gui-status-test.sh internal/cache/acrossbinaries_fork_test.go
gui-refresh|tools/gui-refresh-test.sh|tools/gui-refresh.sh tools/backend.sh tools/gui-refresh-test.sh
host-bridge|python3 tools/host-bridge-test.py|tools/host-bridge.py tools/host-bridge-test.py tools/claude-host/host.py
fork-boundary|python3 tools/fork-boundary-test.py|tools/fork-boundary.py tools/fork-boundary-test.py
prove|tools/prove-test.sh|tools/prove.py tools/prove-test.sh
land|tools/land-test.sh|tools/land.sh tools/land-test.sh
land-faults|tools/land-fault-test.sh|tools/land.sh tools/land-fault-test.sh
claude-host|python3 -I -m unittest discover -s tools/claude-host -p test_*.py|tools/claude-host/ tools/host-bridge.py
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
      *" discover -s $(dirname "$f") -p test_*.py "*) found=1 ;;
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
changed=''
if [ -n "$base" ]; then
  from=$(git merge-base "$base" HEAD) || { echo "tools-test: --changed $base: git finds no commit this tree shares with it" >&2; exit 2; }
  changed=$(git diff --name-only "$from" -- tools && git ls-files --others --exclude-standard -- tools) || exit 2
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
ran=0 failed=0 start=$SECONDS
set -f # a command's words are taken as written: test_*.py is unittest's pattern
while IFS='|' read -r name cmd files <&3; do
  if [ ${#wanted[@]} -gt 0 ]; then
    case " ${wanted[*]} " in *" $name "*) ;; *) continue ;; esac
  fi
  # shellcheck disable=SC2086  # the files, one word each
  if [ -n "$base" ] && ! touched $files; then
    printf 'tools-test: skip  %-12s none of its files differs from %s\n' "$name" "$base"
    continue
  fi
  ran=$((ran + 1))
  t=$SECONDS
  # shellcheck disable=SC2086  # the command, one word each
  if $cmd >"$logs/$name.log" 2>&1 </dev/null; then
    printf 'tools-test: ok    %-12s %ss\n' "$name" "$((SECONDS - t))"
    rm -f "$logs/$name.log"
  else
    failed=$((failed + 1))
    printf 'tools-test: FAIL  %-12s %ss  run it alone: %s\n' "$name" "$((SECONDS - t))" "$cmd"
    tail -n 30 "$logs/$name.log" | sed 's/^/tools-test:   | /'
  fi
done 3< <(suites)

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

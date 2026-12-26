#!/usr/bin/env bash
# The landing gate: what must pass on a merged tree before main moves
# (tools/land.sh runs it from that tree's root; by hand it checks the tree
# it is in). Its three parts run side by side:
#
#   tools/tools-test.sh   the tests of each tool that differs from main
#   tools/go-check.sh     go test, go vet, gofmt and the fork boundary
#   tools/page-test.sh    of the page checks that guard the reader
#                         (those that say gate: page-test-tiers.mjs), the
#                         ones that reach a file that differs from main
#
#   tools/gate.sh               the gate
#   tools/gate.sh CHECK...      and these page checks too
#   GATE_LANES=4 tools/gate.sh  the page checks on 4 lanes
#
# A line says when each part starts; its output is printed once it ends,
# then a line with its seconds and its exit. A signal prints what each
# part still running had said. When one fails the page checks still running are stopped,
# and the output of the part that failed first comes last. Exit status: 0
# when all three passed, 1 when one did not.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 2
for word in "$@"; do
  case $word in
    -*)
      echo "gate: $word: it takes names of page checks alone, no flags: another run of the page checks is no gate" >&2
      exit 2
      ;;
  esac
done
main=refs/heads/main
lanes=${GATE_LANES:-8}

out=$(mktemp -d "${TMPDIR:-/tmp}/slk-gate.XXXXXX") || exit 2
trap 'rm -rf "$out"' EXIT
parts=() pids=() started=$SECONDS
part() {
  parts+=("$*")
  echo "gate: runs $*"
  "$@" </dev/null >"$out/${#pids[@]}" 2>&1 &
  pids+=($!)
}
# A signal to this script goes on to its parts, which end what they run.
# shellcheck disable=SC2329  # run by the trap
stop() {
  trap '' INT TERM HUP
  kill -TERM "${pids[@]}" 2>/dev/null
  wait
  for i in "${!pids[@]}"; do
    case " ${ended[*]-} " in *" $i "*) ;; *) echo "gate: stopped: ${parts[i]}" && cat "$out/$i" ;; esac
  done
  exit 143
}
ended=() failed=()
trap stop INT TERM HUP
part tools/tools-test.sh --changed "$main"
part tools/go-check.sh ./... -count=1
part tools/page-test.sh --lanes "$lanes" --changed "$main" "$@"
page=2

while [ ${#ended[@]} -lt ${#parts[@]} ]; do
  sleep 0.2
  for i in "${!parts[@]}"; do
    case " ${ended[*]-} " in *" $i "*) continue ;; esac
    ! kill -0 "${pids[i]}" 2>/dev/null || continue
    wait "${pids[i]}"
    rc=$?
    ended+=("$i")
    line="gate: took $((SECONDS - started)) s, exit $rc: ${parts[i]}"
    if [ "$rc" -eq 0 ]; then
      cat "$out/$i"
      echo "$line"
      continue
    fi
    echo "$line" >>"$out/$i"
    failed+=("$i")
    # The failure is sure: the checks still running can only add time.
    # Not once they have ended: their pid may be another program's.
    case " ${ended[*]} " in *" $page "*) ;; *) kill -TERM "${pids[page]}" 2>/dev/null ;; esac
  done
done
[ ${#failed[@]} -gt 0 ] || exit 0
for ((k = ${#failed[@]} - 1; k >= 0; k--)); do cat "$out/${failed[k]}"; done
echo "gate: failed: ${parts[${failed[0]}]}"
exit 1

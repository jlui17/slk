#!/bin/sh
# Measures one named thing on this tree and, with --base, on another ref
# too, and says whether it got faster or slower. The method, and how to
# state a claim from it: docs/performance.md.
#
#   tools/perf.sh --list                  the measures and what each times
#   tools/perf.sh MEASURE [ARG]           MEASURE on this tree, 5 runs
#     --base REF   REF too, checked out in a worktree of its own and
#                  removed after; a run of each side by side, so both meet
#                  the same machine
#     --runs N     runs a side (5). A difference is told only with 4 or
#                  more a side
#     --heavy      for a measure that asks for it (a list of page checks)
#   tools/perf.sh command --base main -- tools/go-check.sh ./internal/ui
#   tools/perf.sh --compare OLD.json NEW.json   two kept results
#
# Every number is seconds, lower is better: the median of the runs, and
# the least and the most. It says a side is faster or slower only when
# every run of it beat every run of the other and the medians differ by
# 5% or more, and "no difference I can tell" otherwise. It refuses to
# start unless tools/machine-has-room.sh says the machine has room; a run
# in which the CPU was under 30% idle (MACHINE_MIN_IDLE) still runs, and
# is marked. Each result is kept in slk-perf/ in the git dir, one JSON
# file a run of this command, named for the measure, this date and the
# head commit.
#
# Exit status: 0 measured; 1 a run failed (nothing is judged); 2 refused.
set -u
here=$(cd "$(dirname "$0")" && pwd -P)
command -v node >/dev/null 2>&1 || {
	echo "perf: node is not installed (Node.js 22 or newer runs it)" >&2
	exit 2
}
exec node "$here/perf.mjs" "$(date +%Y%m%d-%H%M%S)" "$@"

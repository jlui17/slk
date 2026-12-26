#!/bin/sh
# Runs the whole per-commit list of page checks once on a commit of main,
# the newest by default, in a worktree of its own: the full pass after
# the landings, whose gates ran only the checks each change reached
# (tools/page-test.sh --changed). The list's checks that run alone run
# too, named, and a check that failed on the lanes runs again alone
# (--failed-again). It adds a line to slk-full-pass/passes.tsv in the git
# folder (when, the commit, passed, failed or not run, the checks that
# failed) and keeps the run's output beside it; tools/land.sh says so
# when the newest pass recorded failed. A commit it passed or failed on
# is not run again: it says so and exits as that run did. One that could
# not run (no Chrome, no node: page-test.sh exits 2) is recorded as not
# run, and runs the next time. One full pass at a time: another refuses.
# It is run by hand after landings; a schedule would call it the same way.
#
#   tools/page-test-full-pass.sh [REF]
#
# Exit status: 0 passed, 1 a check failed, 2 misused or it could not run,
# 3 another full pass runs.
set -u
here=$(cd "$(dirname "$0")" && pwd -P)
ref=${1:-refs/heads/main}
sha=$(git -C "$here" rev-parse --verify -q "$ref^{commit}") || {
	echo "page-test-full-pass: $ref names no commit" >&2
	exit 2
}
kept=$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)/slk-full-pass || exit 2
mkdir -p "$kept" || exit 2
before=$(awk -F '\t' -v s="$sha" '$2 == s && $3 != "not run"' "$kept/passes.tsv" 2>/dev/null | tail -1)
if [ -n "$before" ]; then
	echo "page-test-full-pass: ran on $sha before: $before"
	case $before in *"	passed	"*) exit 0 ;; *) exit 1 ;; esac
fi
# The lock is a link to the pid of the run that holds it, made in one
# step: no lock is ever without its holder.
lock=$kept/running
if ! ln -s "$$" "$lock" 2>/dev/null; then
	holder=$(readlink "$lock")
	if [ -n "$holder" ] && kill -0 "$holder" 2>/dev/null; then
		echo "page-test-full-pass: another full pass runs (pid $holder); this one runs nothing" >&2
		exit 3
	fi
	# Its holder is gone: the lock is this run's, unless another run took
	# it first.
	rm -f "$lock"
	ln -s "$$" "$lock" 2>/dev/null || {
		echo "page-test-full-pass: another full pass runs (pid $(readlink "$lock")); this one runs nothing" >&2
		exit 3
	}
fi
wt=$(mktemp -d "${TMPDIR:-/tmp}/slk-full-pass.XXXXXX") || exit 2
trap 'git -C "$here" worktree remove --force "$wt/tree" 2>/dev/null; rm -rf "$wt"; rm -f "$lock"' EXIT
trap 'exit 1' INT TERM HUP
git -C "$here" worktree add -q --detach "$wt/tree" "$sha" || exit 2
alone=$(cd "$wt/tree/tools/pagetest" && grep -v '^#' ../page-test-per-commit.txt | while read -r n; do [ -n "$n" ] && grep -q '^// page-test: alone' "$n.mjs" 2>/dev/null && echo "$n"; done | tr '\n' ' ')
alone=${alone% }
log=$kept/$sha.log
echo "page-test-full-pass: the per-commit list on $sha${alone:+, and alone: $alone}; its output: $log"
# Each check runs on the clock its list says (tools/pagetest/clock).
unset PAGE_TEST_CLOCK
# shellcheck disable=SC2086 # the names are words
"$wt/tree/tools/page-test.sh" --failed-again --per-commit $alone >"$log" 2>&1
rc=$?
failed=$(sed -n 's/^FAIL  \([^ ]*\) .*/\1/p' "$log" | sort -u | tr '\n' ' ')
case $rc in 0) result=passed ;; 1) result=failed ;; *) result='not run' ;; esac
printf '%s\t%s\t%s\t%s\n' "$(date '+%Y-%m-%d %H:%M')" "$sha" "$result" "${failed% }" >>"$kept/passes.tsv"
tail -1 "$log"
case $rc in 0 | 1) exit "$rc" ;; *) exit 2 ;; esac

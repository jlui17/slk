#!/bin/sh
# Runs every page check once on a commit of main,
# the newest by default, in a worktree of its own: the full pass after
# the landings, whose gates ran only the checks each change reached
# (tools/page-test.sh --changed). The checks that run alone run
# too, named, and a check that failed on the lanes runs again alone
# (--failed-again). It adds a line to slk-full-pass/passes.tsv in the git
# folder (when, the commit, passed, failed or not run, the checks that
# failed), one per check to checks.tsv beside it (the commit, the check,
# pass or FAIL), and keeps the run's output there; tools/land.sh says so
# when the newest pass recorded failed. Its last lines name each check
# that failed and the commits that can have broken it: those since the
# newest one before it on which a full pass saw the check pass. A commit it passed or failed on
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
alone=$(cd "$wt/tree/tools/pagetest" && grep -lE '^// page-test:.* alone( |$)' -- *.mjs | sed 's/\.mjs$//' | tr '\n' ' ')
alone=${alone% }
log=$kept/$sha.log
echo "page-test-full-pass: every page check on $sha${alone:+, and alone: $alone}; its output: $log"
# Each check runs on the clock its list says (tools/pagetest/clock).
unset PAGE_TEST_CLOCK
# shellcheck disable=SC2086 # the names are words
"$wt/tree/tools/page-test.sh" --failed-again --all $alone >"$log" 2>&1
rc=$?
# A check's last run is its result: a failed one ran again alone.
results=$(awk '($1 == "pass" || $1 == "FAIL") && $5 == "s" { last[$2] = $1 } END { for (n in last) print n "\t" last[n] }' "$log" | sort)
failed=$(printf '%s\n' "$results" | awk -F '\t' '$2 == "FAIL" { print $1 }' | tr '\n' ' ')
case $rc in 0) result=passed ;; 1) result=failed ;; *) result='not run' ;; esac
printf '%s\t%s\t%s\t%s\n' "$(date '+%Y-%m-%d %H:%M')" "$sha" "$result" "${failed% }" >>"$kept/passes.tsv"
tail -1 "$log"
for n in $failed; do
	# The newest commit before this one on which the check passed.
	good=$(git -C "$here" rev-list "$sha" | awk -F '\t' -v n="$n" 'NR == FNR { if ($2 == n && $3 == "pass") passed[$1]; else if ($2 == n) delete passed[$1]; next } $1 in passed { print; exit }' "$kept/checks.tsv" - 2>/dev/null)
	if [ -n "$good" ]; then
		echo "$n fails; it passed on $(git -C "$here" log -1 --format='%h' "$good"), so one of these broke it:"
		git -C "$here" log --format='  %h %s' "$good..$sha"
	else
		echo "$n fails; no full pass before this one saw it pass"
	fi
done
[ "$result" = 'not run' ] || [ -z "$results" ] || printf '%s\n' "$results" | sed "s/^/$sha	/" >>"$kept/checks.tsv"
case $rc in 0 | 1) exit "$rc" ;; *) exit 2 ;; esac

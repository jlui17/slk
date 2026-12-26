#!/bin/sh
# Runs the thread page's browser checks (tools/pagetest/*.mjs): the page's
# real assets from internal/gui/assets, served by a stub that plays slk
# with invented content, in headless Chrome. Needs node 22 or newer and
# Chrome (or CHROME=<a Chrome or Chromium binary>); no slk, docker or
# Slack. Exits non-zero when any check fails.
#
#   tools/page-test.sh            every check
#   tools/page-test.sh edit list  only these
#
# In a landing's gate (tools/land.sh) a check that fails runs a second
# time, after the others and on a quiet slot (slots.mjs), and counts as
# passed if that run passes: a line "passed on a second run: NAME (first
# run failed: its rows)" says so.
#
# However a check is started (here, on the lanes below, or node NAME.mjs),
# its Chrome waits for one of the machine's 16 slots for page checks, in
# the order asked (a landing's gate first: tools/land.sh; a check on a
# quiet slot after those behind it while a landing holds more than 3),
# so runs from every checkout share one cap. A check on a quiet slot
# waits first in line for 3 others at most, 1 minute at most: then it
# runs beside those still held, and the lanes mark it NOT QUIET. It keeps
# others out for its first 3 minutes: the lanes mark one that more than
# 3 ran beside later NOT QUIET THROUGHOUT. In a
# landing's gate the lanes run a check that failed on such a slot once
# more, on a slot it waits for however long and that stays quiet, and
# that run is its result. A check
# that cannot write the slots folder fails; it never runs without one.
#
#   node tools/pagetest/slots.mjs status   who holds a slot, who waits
#
# Many at once, on lanes (tools/page-test-run.mjs says how):
#
#   tools/page-test.sh --fast         every round of work
#   tools/page-test.sh --area NAME    the area you changed
#                                     (page-test-areas.txt)
#   tools/page-test.sh --gate         what guards the reader
#                                     (page-test-tiers.mjs says what each
#                                     check says of when it runs)
#   tools/page-test.sh --changed main  of those, the ones that reach a
#                                     file changed since main (a page
#                                     asset reaches all), and each short
#                                     check changed: a landing's gate
#   tools/page-test.sh --all          every check: on main after landings
#                                     (page-test-full-pass.sh)
#   tools/page-test.sh --lanes 4 edit list
#   tools/page-test.sh --failed-again --fast   and each check that failed,
#                                     again alone, on a quiet slot
#   tools/page-test.sh --reuse --fast   but for each check whose last
#                                     pass still stands: nothing it
#                                     read has changed since
#   tools/page-test.sh --dry-run --changed main   the checks it would
#                                     run, a line each; it runs none
#
# On the lanes a check that fails is not run again, outside a landing's
# gate: it fails the run, and a line says how to run it again alone. A
# second run holds a quiet slot, which holds the machine to 4 checks at
# a time for its first 3 minutes, and with many builders at once most
# runs fail on purpose (a test written before its fix), where a second
# run says nothing. --failed-again asks for it: a row that fails on the
# lanes and passes alone is then a timing row, counted and not a failure
# of the run. A landing's gate always asks.
#
# A landing's gate runs the short checks first and stops at the first
# check that fails again alone; its last lines say so and name the checks
# with no result. --keep-going among the flags runs them all.
#
# For the same reason a list's run (--fast, --area, --gate, --all)
# leaves out the checks that say "// page-test: alone" (pointer-cost),
# outside a landing's gate, and a line names them and how to run them.
# Named, such a check runs, alone on a quiet slot: tools/page-test.sh
# --lanes 1 pointer-cost, or its name after the list's flag. A landing's gate runs every one of its list.
#
# Screenshots go to PAGE_TEST_SHOTS, which is kept. Without it they go
# to a new temporary folder, removed at the end unless PAGE_TEST_KEEP=1.
#
#   PAGE_TEST_LOOK=slk tools/page-test.sh     every check in the slk look
#   PAGE_TEST_THEME=dark tools/page-test.sh   with the system set to dark
#   PAGE_TEST_CONTRAST=1 tools/page-test.sh   every screenshot in the t3
#     look also measures its text: under 4.5:1 fails (contrast.jsonl)
#   PAGE_TEST_ROWS=1 tools/page-test.sh NAME  also prints each row that
#     passed (tools/prove.py reads them)
#   PAGE_TEST_CLOCK=real tools/page-test.sh NAME  on the real clock, a
#     check that skips the time it sleeps (pagetest/clock/checks.mjs
#     lists them); jump tries it on a check that is not listed
#   PAGE_TEST_LATE=500 tools/page-test.sh NAME  sends every press a
#     check times itself 500 ms late, as a loaded machine does: a row
#     that fails then counts on the press arriving in time
set -u
cd "$(dirname "$0")/pagetest" || exit 2

if ! command -v node >/dev/null 2>&1; then
	echo "page-test: node is not installed. Install Node.js 22 or newer (it runs the checks)." >&2
	exit 2
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 22 ]; then
	echo "page-test: node $(node --version) is too old. The checks need Node.js 22 or newer (its built-in WebSocket)." >&2
	exit 2
fi
if [ -z "${CHROME:-}" ] && [ ! -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ] &&
	! command -v google-chrome >/dev/null 2>&1 && ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
	echo "page-test: no Chrome found. Install Google Chrome, or set CHROME to a Chrome or Chromium binary." >&2
	exit 2
fi
case "${1:-}" in -*) exec node ../page-test-run.mjs "$@" ;; esac

if [ -z "${PAGE_TEST_SHOTS:-}" ]; then
	PAGE_TEST_SHOTS=$(mktemp -d "${TMPDIR:-/tmp}/page-test-shots.XXXXXX") || exit 2
	if [ "${PAGE_TEST_KEEP:-}" != 1 ]; then
		shots=$PAGE_TEST_SHOTS
		trap 'rm -rf "$shots"' EXIT
		trap 'exit 1' INT TERM HUP
	fi
fi
export PAGE_TEST_SHOTS

# run NAME: runs the check and prints its lines. $rows is the rows that
# failed, on one line.
run() {
	out=$(node "$1.mjs" 2>&1)
	code=$?
	printf '%s\n' "$out" | grep -E "^(FAIL|ERROR${PAGE_TEST_ROWS:+|PASS})" | sed "s/^/$1: /"
	printf '%-8s %s\n' "$1" "$(printf '%s\n' "$out" | tail -1)"
	rows=$(printf '%s\n' "$out" | awk '/^(FAIL|ERROR)/ { sub(/^(FAIL|ERROR) +/, ""); sub(/  .*/, ""); printf "%s%s", sep, $0; sep = "; " }')
	return "$code"
}

names=${*:-$(ls *.mjs | grep -Ev '^(lib|slots)\.mjs$' | sed 's/\.mjs$//')}
tab=$(printf '\t')
failed=""
# Each failed check's name and rows, a line each with a tab between.
first=""
for n in $names; do
	run "$n" && continue
	failed="$failed $n"
	first="$first$n$tab${rows:-no FAIL or ERROR line}
"
done
# In a landing's gate a check that failed runs once more, after the others
# on a quiet slot (slots.mjs) and on the real clock (pagetest/clock), and
# passes if that run does: never a third time, and nowhere else.
if [ "${PAGE_TEST_LANDING:-}" = 1 ] && [ -n "$failed" ]; then
	echo "second run of:$failed"
	export PAGE_TEST_QUIET=1 PAGE_TEST_CLOCK=real
	again=$failed
	failed=""
	for n in $again; do
		if run "$n"; then
			echo "passed on a second run: $n (first run failed: $(printf '%s' "$first" | awk -F "$tab" -v n="$n" '$1 == n { print $2 }'))"
		else
			failed="$failed $n"
		fi
	done
fi
if [ -n "${shots:-}" ]; then
	echo "screenshots: removed (PAGE_TEST_KEEP=1 keeps them)"
else
	echo "screenshots: $PAGE_TEST_SHOTS"
fi
if [ -n "$failed" ]; then
	echo "failed:$failed"
	exit 1
fi
echo "all passed"

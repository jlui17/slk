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
# However a check is started (here, on the lanes below, or node NAME.mjs),
# its Chrome waits for one of the machine's 16 slots for page checks, in
# the order asked (a landing's gate first: tools/land.sh), so runs from
# every checkout share one cap. A check
# that cannot write the slots folder fails; it never runs without one.
#
#   node tools/pagetest/slots.mjs status   who holds a slot, who waits
#
# Many at once, on lanes (tools/page-test-run.mjs says how):
#
#   tools/page-test.sh --fast         every round: page-test-fast.txt
#   tools/page-test.sh --area NAME    the area you changed: page-test-areas.txt
#   tools/page-test.sh --per-commit   before a landing
#   tools/page-test.sh --all          every check
#   tools/page-test.sh --lanes 4 edit list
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

names=${*:-$(ls *.mjs | grep -Ev '^(lib|slots)\.mjs$' | sed 's/\.mjs$//')}
failed=""
for n in $names; do
	out=$(node "$n.mjs" 2>&1)
	code=$?
	printf '%s\n' "$out" | grep -E "^(FAIL|ERROR${PAGE_TEST_ROWS:+|PASS})" | sed "s/^/$n: /"
	printf '%-8s %s\n' "$n" "$(printf '%s\n' "$out" | tail -1)"
	[ "$code" -eq 0 ] || failed="$failed $n"
done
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

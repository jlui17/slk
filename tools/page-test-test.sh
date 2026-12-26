#!/usr/bin/env bash
# Tests the second run tools/page-test.sh NAME… gives a failed check in a
# landing's gate, on a copy of the script in a temp folder beside stand-in
# checks: flaky fails its first run only, dies ends its first run with no
# row, broken fails every run, sleepy fails but on the real clock
# (PAGE_TEST_CLOCK=real), fine passes. Each writes its name to $RUNS
# as it starts, and (quiet) after it when it was asked to wait for a quiet
# slot. Needs node and a shell: no Chrome, and the stand-ins take no slot.
# tools/tools-test.sh runs it; alone: tools/page-test-test.sh
set -uo pipefail
# A landing's gate runs this suite with the variable set: the runs here
# set it themselves.
unset PAGE_TEST_CLOCK PAGE_TEST_LANDING PAGE_TEST_QUIET PAGE_TEST_ROWS PAGE_TEST_SHOTS PAGE_TEST_KEEP

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-page-test-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/tmp" "$tmp/tools/pagetest"
export TMPDIR=$tmp/tmp RUNS=$tmp/runs
# The script only asks that a Chrome is there; no stand-in starts one.
export CHROME=/usr/bin/true
cp "$here/page-test.sh" "$tmp/tools/page-test.sh"
cat >"$tmp/tools/pagetest/fine.mjs" <<'EOF'
import fs from 'node:fs';
import path from 'node:path';
const name = path.basename(process.argv[1], '.mjs');
fs.appendFileSync(process.env.RUNS, `${name}${process.env.PAGE_TEST_QUIET === '1' ? '(quiet)' : ''}\n`);
const run = fs.readFileSync(process.env.RUNS, 'utf8').split('\n').filter((l) => l.replace('(quiet)', '') === name).length;
if (name === 'dies' && run === 1) throw new Error('before any row');
const fails = name === 'broken' || (name === 'flaky' && run === 1) || (name === 'sleepy' && process.env.PAGE_TEST_CLOCK !== 'real');
console.log('PASS  the page opens');
if (fails) {
  console.log(`FAIL  ${name}, run ${run}: y about 250 ms after Ctrl+E allows nothing  {"after":502}`);
  console.log(`FAIL  ${name}, run ${run}: Undo names the move  undefined`);
}
console.log(`1 passed, ${fails ? 2 : 0} failed`);
process.exit(fails ? 1 : 0);
EOF
for n in flaky dies broken sleepy; do cp "$tmp/tools/pagetest/fine.mjs" "$tmp/tools/pagetest/$n.mjs"; done

checks=0 failed=0
ok() {
  checks=$((checks + 1))
  printf '  ok    %s\n' "$1"
}
bad() {
  checks=$((checks + 1))
  failed=$((failed + 1))
  printf '  FAIL  %s\n' "$1"
  printf '%s\n' "$2" | sed 's/^/          /'
}
# is <what> <got> <want>
is() {
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got:  $2
want: $3"; fi
}
# has <what> <text> <a string it must hold>
has() {
  case $2 in
    *"$3"*) ok "$1" ;;
    *) bad "$1" "no \"$3\" in:
$2" ;;
  esac
}
hasnt() {
  case $2 in
    *"$3"*) bad "$1" "\"$3\" in:
$2" ;;
    *) ok "$1" ;;
  esac
}
# page_test <names>: the copy's run of these checks; $out, $rc, and $runs:
# the checks in the order they started.
page_test() {
  rm -f "$RUNS"
  out=$("$tmp/tools/page-test.sh" "$@" 2>&1)
  rc=$?
  runs=$(tr '\n' ' ' <"$RUNS")
}
# The lines of $out that start with $1.
lines() { printf '%s\n' "$out" | grep "^$1" || true; }

echo "a builder's own run"
page_test flaky fine
is "a check that fails fails the run, and no check runs twice" "$rc $runs" '1 flaky fine '
has "it names the check that failed" "$out" 'failed: flaky'
hasnt "and says nothing of a second run" "$out" 'second run'

echo "a landing's gate: a check that fails once"
PAGE_TEST_LANDING=1 page_test flaky fine
is "the check that failed runs once more, after the others and on a quiet slot, and the run passes; the check that passed did not run twice" "$rc $runs" '0 flaky fine flaky(quiet) '
has "a line says which checks run again" "$out" 'second run of: flaky'
is "one line names the check and the rows that failed first" "$(lines 'passed on a second run')" 'passed on a second run: flaky (first run failed: flaky, run 1: y about 250 ms after Ctrl+E allows nothing; flaky, run 1: Undo names the move)'
is "the first run's FAIL lines are shown as they are today" "$(lines 'flaky: FAIL')" 'flaky: FAIL  flaky, run 1: y about 250 ms after Ctrl+E allows nothing  {"after":502}
flaky: FAIL  flaky, run 1: Undo names the move  undefined'
is "the last line says all passed" "$(printf '%s\n' "$out" | tail -n 1)" 'all passed'
PAGE_TEST_LANDING=1 page_test dies
is "a check that ended with no FAIL or ERROR line and passes its second run is named too" "$rc|$(lines 'passed on a second run')" '0|passed on a second run: dies (first run failed: no FAIL or ERROR line)'

PAGE_TEST_LANDING=1 page_test sleepy
is "the second run is on the real clock, so a check that fails only as it skips the time it sleeps passes it and is named" "$rc|$(lines 'passed on a second run')" '0|passed on a second run: sleepy (first run failed: sleepy, run 1: y about 250 ms after Ctrl+E allows nothing; sleepy, run 1: Undo names the move)'

echo "a landing's gate: a check that fails twice"
PAGE_TEST_LANDING=1 page_test broken fine
is "it fails the run after one second run, never a third" "$rc $runs" '1 broken fine broken(quiet) '
is "both runs' FAIL lines are shown" "$(lines 'broken: FAIL')" 'broken: FAIL  broken, run 1: y about 250 ms after Ctrl+E allows nothing  {"after":502}
broken: FAIL  broken, run 1: Undo names the move  undefined
broken: FAIL  broken, run 2: y about 250 ms after Ctrl+E allows nothing  {"after":502}
broken: FAIL  broken, run 2: Undo names the move  undefined'
is "it is named as failed, and not as passed on a second run" "$(lines 'failed:')|$(lines 'passed on a second run')" 'failed: broken|'
PAGE_TEST_LANDING=1 page_test flaky broken
is "beside one that passes its second run: the run fails, and names each" "$rc|$(lines 'failed:')|$(lines 'passed on a second run' | cut -d' ' -f1-6)" '1|failed: broken|passed on a second run: flaky'

echo "a landing's gate: every check passes"
PAGE_TEST_LANDING=1 page_test fine
is "no check runs twice" "$rc $runs" '0 fine '
hasnt "and nothing is said of a second run" "$out" 'second run'

echo
if [ "$failed" -gt 0 ]; then
  echo "page-test-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "page-test-test: all $checks checks passed"

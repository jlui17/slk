#!/usr/bin/env bash
# Tests when tools/page-test-run.mjs runs a check that failed on the lanes
# again, which rows it then calls timing rows, and when it runs a check
# that says it runs alone, on a copy of the
# runner in a temp folder beside stand-in checks: flaky fails its first
# run only, fixed fails its first run only and a file under
# tools/pagetest changes before its second (as when a builder mends the
# check while the run goes on), fine passes, apart passes and says it
# runs alone. Three more say they run alone and fail: crowded and noisy
# say their quiet slot had 5 others beside it (as lib.mjs says of a slot
# taken after the quiet wait), and on a slot they were told to wait for
# however long, with 2 beside it, crowded passes and noisy fails again;
# loud fails with 2 beside it. Each stand-in writes its name and what
# slot it was told to take (PAGE_TEST_QUIET, as the runner tells an
# alone run) to RUNS. The lists beside the copy (fast, per-commit, the area side)
# each hold fine and apart; the area still holds apart alone. HOME is
# the temp folder, so the rows go to a
# timing-rows.jsonl of its own. Needs node: no Chrome, and the stand-ins
# take no slot.
# tools/tools-test.sh runs it; alone: tools/page-test-run-test.sh
set -uo pipefail
unset PAGE_TEST_LANDING PAGE_TEST_QUIET PAGE_TEST_ROWS PAGE_TEST_SHOTS PAGE_TEST_KEEP

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-page-test-run-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
rows=$tmp/.cache/slk-sandbox/page-test-slots/timing-rows.jsonl
mkdir -p "$tmp/tmp" "$tmp/tools/pagetest" "$(dirname "$rows")"
export HOME=$tmp TMPDIR=$tmp/tmp RUNS=$tmp/runs
cp "$here/page-test-run.mjs" "$tmp/tools/page-test-run.mjs"
cp "$here/pagetest/slots.mjs" "$tmp/tools/pagetest/slots.mjs"
cat >"$tmp/tools/pagetest/fine.mjs" <<'EOF'
import fs from 'node:fs';
import path from 'node:path';
const name = path.basename(process.argv[1], '.mjs');
const told = process.env.PAGE_TEST_QUIET;
fs.appendFileSync(process.env.RUNS, `${name} ${told === '1' ? 'on a quiet slot' : told === 'wait' ? 'on a quiet slot, however long the wait' : 'on the lanes'}\n`);
const run = fs.readFileSync(process.env.RUNS, 'utf8').split('\n').filter((l) => l.startsWith(`${name} `)).length;
const fails = (['flaky', 'fixed'].includes(name) && run === 1) || (['crowded', 'long', 'joined'].includes(name) && told !== 'wait') || ['noisy', 'loud', 'stuck'].includes(name);
if (['crowded', 'noisy', 'loud'].includes(name)) console.log(`INFO slot: waited 300.2 s for a quiet slot, ${told === 'wait' || name === 'loud' ? 2 : 5} others held`);
// long, joined and stuck hold a slot with 6 others held, until the runner
// has looked (every second): long's keeps nobody out any more (its
// quietUntil is past) and has 6 beside its second run too; the others'
// still keeps them out, so the 6 are quiet waiters whose own wait ran out,
// and none is left at the run that waits however long.
if (['long', 'joined', 'stuck'].includes(name) && told) {
  const held = path.join(process.env.HOME, '.cache/slk-sandbox/page-test-slots/held');
  fs.mkdirSync(held, { recursive: true });
  const slots = [`${process.pid}-00000000.quiet`, ...Array.from({ length: name !== 'long' && told === 'wait' ? 0 : 6 }, (_, i) => `${process.ppid}-0000000${i + 1}`)].map((f) => path.join(held, f));
  for (const [i, f] of slots.entries()) fs.writeFileSync(f, JSON.stringify(i ? { pid: process.ppid } : { pid: process.pid, ...(told === '1' && { quietUntil: Date.now() + (name === 'long' ? 0 : 180_000) }) }));
  console.log('INFO slot: waited 0.1 s for a quiet slot, 2 others held');
  await new Promise((r) => setTimeout(r, 2500));
  for (const f of slots) fs.rmSync(f);
}
if (name === 'fixed' && run === 1) fs.writeFileSync(path.join(path.dirname(process.argv[1]), 'fixed-shared.mjs'), '// mended\n');
console.log('PASS  the page opens');
if (fails) console.log(`FAIL  ${name}: the row that failed on the lanes  {"after":502}`);
console.log(`1 passed, ${fails ? 1 : 0} failed`);
process.exit(fails ? 1 : 0);
EOF
for n in flaky fixed joined stuck; do cp "$tmp/tools/pagetest/fine.mjs" "$tmp/tools/pagetest/$n.mjs"; done
for n in apart crowded noisy loud long; do { echo '// page-test: alone' && cat "$tmp/tools/pagetest/fine.mjs"; } >"$tmp/tools/pagetest/$n.mjs"; done
printf 'fine\napart\n' >"$tmp/tools/page-test-fast.txt"
printf 'fine\napart\n' >"$tmp/tools/page-test-per-commit.txt"
printf '[side] the side\nfine\napart\n[still] the still clock\napart\n' >"$tmp/tools/page-test-areas.txt"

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
# lanes_run [--failed-again] <names>: the copy's run of these checks on
# two lanes; $out, $rc, $ran: each run of a check, in order, and
# $written: the checks of the timing rows written so far.
lanes_run() {
  rm -f "$RUNS"
  out=$(node "$tmp/tools/page-test-run.mjs" --lanes 2 "$@" 2>&1)
  rc=$?
  ran=$(sort "$RUNS" 2>/dev/null)
  written=$(sed -n 's/.*"check":"\([a-z]*\)","row":"\([^"]*\)".*/\1: \2/p' "$rows" 2>/dev/null)
}

echo "a check that fails on the lanes, in a run that does not ask for it again"
lanes_run flaky fine
is "the run fails" "$rc" 1
is "the check ran once, and nothing ran on a quiet slot" "$ran" 'fine on the lanes
flaky on the lanes'
has "its result says it was not run again" "$out" 'FAIL in parallel, not run again'
has "its row is named" "$out" '  flaky: FAIL  flaky: the row that failed on the lanes'
has "one line says how to run it again alone" "$out" 'to run them again alone, each on a quiet slot: tools/page-test.sh --failed-again flaky'
is "the last line counts it as failed" "$(printf '%s\n' "$out" | tail -1 | sed -n 's/.*; \([0-9]* failed, [0-9]* timing rows passed alone\)\..*/\1/p')" '1 failed, 0 timing rows passed alone'
is "and no timing row is written" "$written" ''

echo "a check that fails on the lanes and passes alone, on the same files, in a run that asks with --failed-again"
lanes_run --failed-again flaky fine
is "the run passes" "$rc" 0
is "the check ran again, on a quiet slot" "$ran" 'fine on the lanes
flaky on a quiet slot
flaky on the lanes'
has "its result is a timing row" "$out" 'pass alone, failed in parallel: timing'
is "and the row is written to the timing rows" "$written" 'flaky: flaky: the row that failed on the lanes'

echo "a check that fails on the lanes and passes alone after a file it reads changed"
lanes_run --failed-again fixed fine
is "the run passes: the files as they are pass" "$rc" 0
has "its result says the files changed" "$out" 'pass alone on changed files, failed in parallel'
hasnt "and is not called timing" "$out" 'failed in parallel: timing'
has "the row is named, as no timing row" "$out" 'not timing rows, none written): 1 rows in 1 checks'
is "and no row of it is written" "$written" 'flaky: flaky: the row that failed on the lanes'

echo "in a landing's gate, which asks with no flag"
PAGE_TEST_LANDING=1 lanes_run flaky fine
is "the run passes" "$rc" 0
is "the check ran again, on a quiet slot" "$ran" 'fine on the lanes
flaky on a quiet slot
flaky on the lanes'
has "its result is a timing row" "$out" 'pass alone, failed in parallel: timing'
is "and the row is written to the timing rows" "$written" 'flaky: flaky: the row that failed on the lanes
flaky: flaky: the row that failed on the lanes'

echo "a check that says it runs alone, named on the command line"
lanes_run apart fine
is "the run passes" "$rc" 0
is "it ran once, on a quiet slot" "$ran" 'apart on a quiet slot
fine on the lanes'
has "its result says so" "$out" 'pass (alone)'
hasnt "and no line says a check was left out" "$out" 'left out, as'

left_out='left out, as each runs alone on a quiet slot (a landing'"'"'s gate runs those in its list): apart. To run them: tools/page-test.sh --lanes 1 apart'
for tier in --fast --per-commit '--area side'; do
  echo "a check that says it runs alone, in a list's run ($tier) outside a landing's gate"
  # shellcheck disable=SC2086 # --area and its name are two words
  lanes_run $tier
  is "the run passes" "$rc" 0
  is "it did not run: nothing took a quiet slot" "$ran" 'fine on the lanes'
  has "one line names it and says how to run it" "$out" "$left_out"
  hasnt "and the table has no row of it" "$out" 'apart   '
done
echo "the same in a run of every check (--all), which fails on the four other checks that fail"
lanes_run --all
is "the run fails, on the checks that failed" "$rc" 1
hasnt "it did not run" "$ran" 'apart'
has "one line names each such check and says how to run them" "$out" 'left out, as each runs alone on a quiet slot (a landing'"'"'s gate runs those in its list): apart, crowded, long, loud, noisy. To run them: tools/page-test.sh --lanes 1 apart crowded long loud noisy'
is "the last line counts those four" "$(printf '%s\n' "$out" | tail -1 | sed -n 's/.*; \([0-9]* failed\), .*/\1/p')" '4 failed'
echo "and in a list's run that holds no other check (--area still)"
lanes_run --area still
is "the run passes, with nothing run" "$rc$ran" 0
has "one line names it and says how to run it" "$out" "$left_out"

echo "a check that fails alone on a slot that was not quiet: more than 3 others held one"
lanes_run crowded fine
is "the run fails" "$rc" 1
is "it ran once" "$ran" 'crowded on a quiet slot
fine on the lanes'
has "its line says the slot was not quiet" "$out" 'NOT QUIET: 5 others held a slot'
hasnt "and names no second run" "$out" 'runs once more'
has "its result says so" "$out" 'FAIL (alone, not quiet)'
has "and a line says to run it again alone" "$out" 'failed beside more than 3 others, as no quiet slot came in 60 s first in line, or as more took one while it ran, which may be the machine'"'"'s doing: crowded. To run them again alone: tools/page-test.sh --lanes 1 crowded'
echo "a check that fails alone after its quiet slot let the others in: more than 3 then held one"
lanes_run long fine
is "the run fails" "$rc" 1
has "its line says how many came, and that they were 2 as it started" "$out" '(2 others held a slot, 3 at most; NOT QUIET THROUGHOUT: 6 others held one while it ran; waited 0.1 s'
has "its result says so" "$out" 'FAIL (alone, not quiet)'
has "and a line says to run it again alone" "$out" "which may be the machine's doing: long."
echo "in a landing's gate, the same: it runs once more on a slot that keeps the others out throughout"
PAGE_TEST_LANDING=1 lanes_run long fine
is "the run passes" "$rc" 0
is "it ran once more, told to wait for a quiet slot however long" "$ran" 'fine on the lanes
long on a quiet slot
long on a quiet slot, however long the wait'
has "its first line says a second run follows" "$out" 'while it ran; it runs once more'
is "and the second run, beside as many, says so of itself too" "$(printf '%s\n' "$out" | grep -c 'NOT QUIET THROUGHOUT: 6 others')" 2
has "its line says which run it is and why" "$out" 'alone again (second run, as its first failed not quiet; 2 others held a slot'

echo "a check that fails alone on a slot that still kept others out, beside 6 all the same: quiet waiters whose own wait ran out"
lanes_run --failed-again joined fine
is "the run fails, and outside a landing's gate runs it no third time" "$rc $(printf '%s\n' "$ran" | grep -c joined)" '1 2'
has "its line says how many" "$out" 'NOT QUIET THROUGHOUT: 6 others held one while it ran; waited'
has "its result says so" "$out" 'FAIL in parallel, alone not quiet'
has "and a line says to run it again alone" "$out" "which may be the machine's doing: joined."
echo "in a landing's gate, the same: a third run, on a slot it waits for however long"
PAGE_TEST_LANDING=1 lanes_run joined fine
is "the run passes" "$rc" 0
is "it ran a third time, told to wait for a quiet slot however long" "$ran" 'fine on the lanes
joined on a quiet slot
joined on a quiet slot, however long the wait
joined on the lanes'
has "its line says it is the third run and why" "$out" 'alone again (third run, as its second failed not quiet; 2 others held a slot'
has "its result says so" "$out" 'pass alone, failed in parallel: timing (third run)'
has "and the row that failed the second time is named" "$out" 'failed alone on a slot that was not quiet, passed on a quiet one: 1 rows in 1 checks
  joined: FAIL  joined: the row that failed on the lanes'
is "its timing row says it passed on a quiet slot" "$(tail -1 "$rows" | sed -n 's/.*"check":"\([a-z]*\)".*"passedQuiet":\([a-z]*\).*/\1 \2/p')" 'joined true'
echo "in a landing's gate, one that fails the third time too"
PAGE_TEST_LANDING=1 lanes_run stuck fine
is "the run fails, after three runs and no more" "$rc $(printf '%s\n' "$ran" | grep -c stuck)" '1 3'
has "its result says so" "$out" 'FAIL in parallel and alone (third run)'
hasnt "and nothing says the machine may have done it" "$out" 'may be the machine'
echo "a check that runs alone on a quiet slot"
lanes_run apart fine
hasnt "nothing says its slot was not quiet" "$out" 'quiet slot came'

echo "in a landing's gate, a check that says it runs alone and fails on a slot that was not quiet, then passes on a quiet one"
PAGE_TEST_LANDING=1 lanes_run crowded fine
is "the run passes" "$rc" 0
is "it ran once more, told to wait for a quiet slot however long" "$ran" 'crowded on a quiet slot
crowded on a quiet slot, however long the wait
fine on the lanes'
has "the line that says NOT QUIET says a second run follows" "$out" 'NOT QUIET: 5 others held a slot, 3 at most on a quiet one; it runs once more, on a quiet slot however long the wait'
has "its result says both" "$out" 'pass on a quiet slot, failed not quiet'
has "and the row that failed is named, as no failure of the run" "$out" 'failed alone on a slot that was not quiet, passed on a quiet one: 1 rows in 1 checks
  crowded: FAIL  crowded: the row that failed on the lanes'
is "the last line counts no failure" "$(printf '%s\n' "$out" | tail -1 | sed -n 's/.*; \([0-9]* failed\), .*/\1/p')" '0 failed'
is "the run's tally of it is the second run's" "$(grep '^crowded ' "$(printf '%s\n' "$out" | sed -n 's/.*Logs and tallies (run.txt): //p')/run.txt")" 'crowded 1/0'

echo "in a landing's gate, one that fails on the quiet slot too"
PAGE_TEST_LANDING=1 lanes_run noisy fine
is "the run fails" "$rc" 1
is "it ran once more" "$ran" 'fine on the lanes
noisy on a quiet slot
noisy on a quiet slot, however long the wait'
has "its result is a failure alone" "$out" 'FAIL (alone)  '
hasnt "and nothing says the machine may have done it" "$out" 'may be the machine'

echo "in a landing's gate, one that fails on a quiet slot"
PAGE_TEST_LANDING=1 lanes_run loud fine
is "the run fails" "$rc" 1
is "it ran once: a failure on a quiet slot stands" "$ran" 'fine on the lanes
loud on a quiet slot'
has "its result is a failure alone" "$out" 'FAIL (alone)  '

echo "a check that says it runs alone, in a list's run in a landing's gate"
PAGE_TEST_LANDING=1 lanes_run --fast
is "the run passes" "$rc" 0
is "it ran, on a quiet slot" "$ran" 'apart on a quiet slot
fine on the lanes'
hasnt "and no line says a check was left out" "$out" 'left out, as'

echo "a check that says it runs alone, named beside a list (--fast apart)"
lanes_run --fast apart
is "the run passes" "$rc" 0
is "it ran, on a quiet slot" "$ran" 'apart on a quiet slot
fine on the lanes'
hasnt "and no line says a check was left out" "$out" 'left out, as'

echo
if [ "$failed" -gt 0 ]; then
  echo "page-test-run-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "page-test-run-test: all $checks checks passed"

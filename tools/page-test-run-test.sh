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
# alone run) to RUNS. The checks fine and apart say fast, gate and the area side; those lists
# each hold fine and apart; the area still holds apart alone. HOME is
# the temp folder, so the rows go to a
# timing-rows.jsonl of its own. Needs node: no Chrome, and the stand-ins
# take no slot. sleepy is a check that skips the time it sleeps
# (its page-test line says so) and fails, but told
# PAGE_TEST_CLOCK=real it passes; it says nothing of its clock, as a check
# that dies before its tally does not. broken fails every run; slow runs for 30 s and writes its pid
# to RUNS.slow; tardy fails its first run and passes its second, which
# takes 3 s; doomed is as tardy and fails its second too; late fails after
# 2 s; deaf is as slow and does not end when told to (SIGTERM); vandal removes its own log, so the runner throws as it ends.
# tools/tools-test.sh runs it; alone: tools/page-test-run-test.sh
set -uo pipefail
unset PAGE_TEST_CLOCK PAGE_TEST_LANDING PAGE_TEST_QUIET PAGE_TEST_ROWS PAGE_TEST_SHOTS PAGE_TEST_KEEP

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-page-test-run-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp" "$tmp.runs" "$tmp.runs.clocks" "$tmp.runs.turns" "$tmp.runs.slow" "$tmp.runs.slow.ended" "$tmp.runs.runner"' EXIT
rows=$tmp/.cache/slk-sandbox/page-test-slots/timing-rows.jsonl
mkdir -p "$tmp/tmp" "$tmp/tools/pagetest" "$(dirname "$rows")"
# RUNS is outside the copy's tree, whose files a check reads are checked.
export HOME=$tmp TMPDIR=$tmp/tmp RUNS=$tmp.runs
cp "$here/page-test-run.mjs" "$here/page-test-reads.mjs" "$here/page-test-lists.mjs" "$here/page-test-tiers.mjs" "$tmp/tools/"
cp "$here/pagetest/slots.mjs" "$tmp/tools/pagetest/slots.mjs"
cp -R "$here/pagetest/passes" "$tmp/tools/pagetest/passes"
mkdir "$tmp/tools/pagetest/clock"
cp "$here/pagetest/clock/checks.mjs" "$tmp/tools/pagetest/clock/"
cat >"$tmp/tools/pagetest/fine.mjs" <<'EOF'
import fs from 'node:fs';
import path from 'node:path';
const name = path.basename(process.argv[1], '.mjs');
const told = process.env.PAGE_TEST_QUIET;
fs.appendFileSync(process.env.RUNS, `${name} ${told === '1' ? 'on a quiet slot' : told === 'wait' ? 'on a quiet slot, however long the wait' : 'on the lanes'}\n`);
fs.writeFileSync(`${process.env.RUNS}.runner`, process.env.PAGE_TEST_RUNNER === String(process.ppid) ? 'its runner' : `not its runner: ${process.env.PAGE_TEST_RUNNER}`);
fs.appendFileSync(`${process.env.RUNS}.clocks`, `${name} ${process.env.PAGE_TEST_CLOCK || 'as listed'}\n`);
const run = fs.readFileSync(process.env.RUNS, 'utf8').split('\n').filter((l) => l.startsWith(`${name} `)).length;
if (name === 'deaf') process.on('SIGTERM', () => {});
if (['slow', 'deaf'].includes(name)) {
  fs.writeFileSync(`${process.env.RUNS}.slow`, String(process.pid));
  await new Promise((r) => setTimeout(r, 30_000));
  fs.writeFileSync(`${process.env.RUNS}.slow.ended`, '');
}
if (name === 'late') await new Promise((r) => setTimeout(r, 2000));
if (['tardy', 'doomed'].includes(name) && run === 2) {
  await new Promise((r) => setTimeout(r, 3000));
  fs.appendFileSync(process.env.RUNS, 'its end\n');
}
if (name === 'vandal') fs.rmSync(`${process.env.PAGE_TEST_SHOTS}.log`);
const fails = (['flaky', 'fixed', 'tardy'].includes(name) && run === 1) || (['crowded', 'long', 'joined'].includes(name) && told !== 'wait') || ['noisy', 'loud', 'stuck', 'broken', 'doomed', 'late'].includes(name) || (name === 'sleepy' && process.env.PAGE_TEST_CLOCK !== 'real');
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
{ echo '// page-test: skips' && cat "$tmp/tools/pagetest/fine.mjs"; } >"$tmp/tools/pagetest/sleepy.mjs"
for n in apart crowded noisy loud long; do { echo '// page-test: alone' && cat "$tmp/tools/pagetest/fine.mjs"; } >"$tmp/tools/pagetest/$n.mjs"; done
{ echo '// page-test: alone fast gate areas=side,still' && sed 1d "$tmp/tools/pagetest/apart.mjs"; } >"$tmp/apart.mjs" && mv "$tmp/apart.mjs" "$tmp/tools/pagetest/apart.mjs"
{ echo '// page-test: fast gate areas=side' && cat "$tmp/tools/pagetest/flaky.mjs"; } >"$tmp/tools/pagetest/fine.mjs"
printf '[side] the side\n[still] the still clock\n' >"$tmp/tools/page-test-areas.txt"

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
# turns.mjs, loaded into the runner, writes what its lanes do in order to
# RUNS.turns: a check's name as it starts, and "wait" as the pause between
# two starts begins. The order says what the starts' times would, and a
# loaded machine cannot change it.
cat >"$tmp/turns.mjs" <<'EOF'
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
if (path.basename(process.argv[1]) === 'page-test-run.mjs') {
  const note = (w) => fs.appendFileSync(`${process.env.RUNS}.turns`, `${w}\n`);
  const { spawn } = childProcess;
  childProcess.spawn = (bin, args, ...rest) => (note(path.basename(args.at(-1), '.mjs')), spawn(bin, args, ...rest));
  syncBuiltinESMExports();
  const { setTimeout } = globalThis;
  globalThis.setTimeout = (f, ms, ...rest) => (ms === 1000 && note('wait'), setTimeout(f, ms, ...rest));
}
EOF
# lanes_run [--failed-again] <names>: the copy's run of these checks on
# two lanes; $out, $rc, $ran: each run of a check, in order, and
# $written: the checks of the timing rows written so far.
lanes_run() {
  rm -f "$RUNS" "$RUNS.clocks" "$RUNS.slow" "$RUNS.slow.ended"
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
is "each check is told which process runs it, to end when that is gone (lib.mjs)" "$(cat "$RUNS.runner")" 'its runner'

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

echo "a check that skips the time it sleeps, fails on the lanes and passes again on the real clock"
lanes_run --failed-again sleepy fine
is "the run passes" "$rc" 0
is "the second run was on a quiet slot" "$ran" 'fine on the lanes
sleepy on a quiet slot
sleepy on the lanes'
has "its result says which clock it failed on" "$out" 'pass alone on the real clock, failed skipping its sleep'
hasnt "and is not called timing" "$out" 'failed in parallel: timing'
has "the row is named, as one the skipping clock alone fails" "$out" 'failed while they skipped the time they sleep, passed alone on the real clock (the row or the clock is wrong; not timing rows, none written): 1 rows in 1 checks
  sleepy: FAIL  sleepy: the row that failed on the lanes'
is "and no row of it is written" "$written" 'flaky: flaky: the row that failed on the lanes'
echo "the same, outside a run that asks again"
lanes_run sleepy fine
is "the run fails" "$rc" 1
has "one line says how to run it on the real clock" "$out" 'on the real clock (each skipped the time it sleeps): PAGE_TEST_CLOCK=real tools/page-test.sh --lanes 2 sleepy'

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
for tier in --fast --gate '--area side'; do
  echo "a check that says it runs alone, in a list's run ($tier) outside a landing's gate"
  # shellcheck disable=SC2086 # --area and its name are two words
  lanes_run $tier
  is "the run passes" "$rc" 0
  is "it did not run: nothing took a quiet slot" "$ran" 'fine on the lanes'
  has "one line names it and says how to run it" "$out" "$left_out"
  hasnt "and the table has no row of it" "$out" 'apart   '
done
echo "the same in a run of every check (--all), which fails on the five other checks that fail"
lanes_run --all
is "the run fails, on the checks that failed" "$rc" 1
hasnt "it did not run" "$ran" 'apart'
has "one line names each such check and says how to run them" "$out" 'left out, as each runs alone on a quiet slot (a landing'"'"'s gate runs those in its list): apart, crowded, long, loud, noisy. To run them: tools/page-test.sh --lanes 1 apart crowded long loud noisy'
is "the last line counts those five" "$(printf '%s\n' "$out" | tail -1 | sed -n 's/.*; \([0-9]* failed\), .*/\1/p')" '5 failed'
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
is "its first run is on the clock its list says, the two after it on the real one" "$(grep joined "$RUNS.clocks")" 'joined as listed
joined real
joined real'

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

# ---------- A landing's gate stops at the first check that fails for good ----------
stand_ins='broken slow deaf doomed late tardy vandal one two three brief middling own fresh long-a long-b static'
for n in $stand_ins; do cp "$tmp/tools/pagetest/fine.mjs" "$tmp/tools/pagetest/$n.mjs"; done
# took <name> <seconds>...: the times the runner has of these checks, and
# of no other.
took() {
  local json=''
  while [ $# -gt 0 ]; do
    json="$json${json:+,}\"$1\":${2}000"
    shift 2
  done
  printf '{%s}' "$json" >"$TMPDIR/page-test-times.json"
}
# in_order: the runs of the last lanes_run in the order they started.
in_order() { tr '\n' ';' <"$RUNS" | sed 's/ on the lanes//g; s/;$//'; }
# slow_is: whether slow (or deaf), which wrote its pid as it started, still
# runs, was stopped, or ran to its own end.
slow_is() {
  local pid
  pid=$(cat "$RUNS.slow" 2>/dev/null) || { echo 'never started' && return; }
  if [ -e "$RUNS.slow.ended" ]; then echo 'ended by itself'; elif kill -0 "$pid" 2>/dev/null; then echo runs; else echo stopped; fi
}

echo "in a landing's gate, a check that fails on the lanes and again alone"
took slow 1 broken 2 one 3 two 4
PAGE_TEST_LANDING=1 lanes_run slow broken one two
is "the run fails" "$rc" 1
is "no check starts after it, and it ran twice" "$(in_order)" 'slow;broken;broken on a quiet slot'
is "the check that was running is stopped" "$(slow_is)" stopped
is "the last lines say it stopped early, on which check, and which have no result" "$(printf '%s\n' "$out" | tail -3)" 'STOPPED EARLY: broken failed twice, on the lanes and again alone.
3 of 4 checks have no result, so this run says nothing of them: slow one two
To run them all, also after a failure, land with --gate and --keep-going in it (the repo'\''s own gate then does not run): tools/land.sh --gate "tools/page-test.sh --keep-going --changed refs/heads/main" …'
has "the count before them says so too" "$out" '; 1 failed, 3 with no result, 0 timing rows passed alone.'
is "the table gives each of the three no result" "$(printf '%s\n' "$out" | grep -c 'no result: the run ended before it')" 3
is "the run's tallies hold the one with a result" "$(cat "$(printf '%s\n' "$out" | sed -n 's/.*Logs and tallies (run.txt): //p')/run.txt")" 'broken 1/1'

echo "the same, beside a check that does not end when it is told to"
took deaf 1 broken 2 one 3
PAGE_TEST_LANDING=1 lanes_run deaf broken one
is "the run fails" "$rc" 1
is "it is stopped all the same" "$(slow_is)" stopped

echo "the same, while another that failed on the lanes waits for its second run"
took late 1 doomed 2
PAGE_TEST_LANDING=1 lanes_run late doomed
is "the run fails" "$rc" 1
is "the other has no second run" "$(in_order)" 'late;doomed;doomed on a quiet slot;its end'
has "the last lines say so" "$out" 'STOPPED EARLY: doomed failed twice, on the lanes and again alone.
1 of 2 checks failed on the lanes and had no second run, so it may be a timing failure: late'
has "it is not counted as failed for good" "$out" '; 1 failed, 1 failed on the lanes with no second run, 0 timing rows passed alone.'
hasnt "nothing says that some are stopped, where none runs" "$out" 'stopping '

echo "the same with --keep-going"
took broken 2 one 3 two 4
PAGE_TEST_LANDING=1 lanes_run --keep-going broken one two
is "the run fails" "$rc" 1
is "every check ran, the failed one again after them" "$ran" 'broken on a quiet slot
broken on the lanes
one on the lanes
two on the lanes'
hasnt "and nothing says it stopped" "$out" 'STOPPED EARLY'

echo "the same outside a landing's gate"
lanes_run broken one two
is "the run fails, with every check run once" "$rc $(printf '%s\n' "$ran" | tr '\n' ';')" '1 broken on the lanes;one on the lanes;two on the lanes;'
hasnt "and nothing says it stopped" "$out" 'STOPPED EARLY'

echo "in a landing's gate, a check that fails on the lanes and passes alone"
took tardy 1 one 2 two 3
PAGE_TEST_LANDING=1 lanes_run tardy one two
is "the run passes" "$rc" 0
is "no other check starts before its alone run is over, and then all do" "$(in_order)" 'tardy;tardy on a quiet slot;its end;one;two'
hasnt "and nothing says it stopped" "$out" 'STOPPED EARLY'

took tardy 1 one 2 two 3 three 4
rm -f "$RUNS.turns"
NODE_OPTIONS="--import=$tmp/turns.mjs" PAGE_TEST_LANDING=1 lanes_run --lanes 4 tardy one two three
is "the lanes that waited for it start their checks one after another, as at the start of a run" "$(sed -n '/^one$/,/^three$/p' "$RUNS.turns" | tr '\n' ' ')" 'one wait two wait three '
has "the count of alone runs has it" "$out" ' alone runs: 1;'

echo "in a landing's gate, a check that says it runs alone and fails"
PAGE_TEST_LANDING=1 lanes_run loud apart fine
is "the run fails" "$rc" 1
is "the next that runs alone does not start" "$ran" 'fine on the lanes
loud on a quiet slot'
has "the last lines say so" "$out" 'STOPPED EARLY: loud failed alone.
1 of 3 checks have no result, so this run says nothing of them: apart'

echo "the order of a landing's gate"
git -C "$tmp" init -q -b main && git -C "$tmp" add tools && git -C "$tmp" -c user.name=t -c user.email=t@t commit -qm base
echo '// changed' >>"$tmp/tools/pagetest/own.mjs"
times='static 90 own 50 brief 10 middling 40 long-a 200 long-b 100'
ordered='long-b middling own fresh static brief long-a'
# shellcheck disable=SC2086 # names and seconds, a word each
took $times
# shellcheck disable=SC2086
PAGE_TEST_LANDING=1 lanes_run --lanes 1 $ordered
is "static, then the short ones, the one the landing changes first, then the rest, longest first and one with no time before them" "$(in_order)" 'static;own;brief;middling;fresh;long-a;long-b'
# shellcheck disable=SC2086
took $times
# shellcheck disable=SC2086
PAGE_TEST_LANDING=1 lanes_run --keep-going --lanes 1 $ordered
is "with --keep-going, longest first" "$(in_order)" 'fresh;long-a;long-b;static;own;middling;brief'
# shellcheck disable=SC2086
took $times
# shellcheck disable=SC2086
lanes_run --lanes 1 $ordered
is "and outside a landing's gate" "$(in_order)" 'fresh;long-a;long-b;static;own;middling;brief'

# Every way out of the runner: with a check that has no result it never
# exits 0, and it says which have none.
none_of='checks have no result, so this run says nothing of them:'
for signal in TERM INT HUP; do
  echo "the runner is sent SIG$signal"
  rm -f "$RUNS" "$RUNS.slow"
  took slow 1 one 2
  # Job control (set -m), or a shell's background job ignores SIGINT.
  set -m
  PAGE_TEST_LANDING=1 node "$tmp/tools/page-test-run.mjs" --lanes 1 slow one >"$tmp/out" 2>&1 &
  pid=$!
  set +m
  for _ in $(seq 600); do [ ! -s "$RUNS.slow" ] || break && sleep 0.1; done
  kill -s "$signal" "$pid"
  wait "$pid"
  is "it exits 130" "$?" 130
  is "its check is stopped" "$(slow_is)" stopped
  is "the last lines say which have no result" "$(tail -2 "$tmp/out")" "STOPPED EARLY: the runner ended before its checks did.
2 of 2 $none_of slow one"
done
echo "the runner throws as a check ends, while another runs"
took slow 3 vandal 2 one 1
lanes_run slow vandal one
is "it exits 1" "$rc" 1
has "says why" "$out" 'page-test: the runner failed: Error: ENOENT'
is "the check that was running is stopped" "$(slow_is)" stopped
has "and the last lines say which have no result" "$out" "3 of 3 $none_of slow vandal one"
echo "the runner throws after every check has passed: it cannot write a timing row"
mv "$rows" "$tmp/rows" && mkdir "$rows"
lanes_run --failed-again flaky one
is "it exits 1" "$rc" 1
has "says why" "$out" 'page-test: the runner failed: Error: EISDIR'
is "with each of them passed" "$ran" 'flaky on a quiet slot
flaky on the lanes
one on the lanes'
rmdir "$rows" && mv "$tmp/rows" "$rows"
echo "the runner cannot start a check"
mkdir -p "$tmp/shots" && : >"$tmp/shots/two"
took one 3 two 2 three 1
PAGE_TEST_SHOTS=$tmp/shots lanes_run --lanes 1 one two three
is "it exits 1" "$rc" 1
has "says why" "$out" 'page-test: the runner failed: Error: EEXIST'
has "and the last lines say which have no result" "$out" "2 of 3 $none_of two three"

# The runner itself broken: the last answer is given as the process exits,
# whatever the code before it believes.
sound=$(cat "$tmp/tools/page-test-run.mjs")
# broken_runner <what is in it> <what stands there instead>
broken_runner() {
  WAS=$1 NOW=$2 node -e "
    const fs = require('fs');
    const [f, { WAS, NOW }] = [process.argv[1], process.env];
    const s = fs.readFileSync(f, 'utf8');
    if (s.split(WAS).length !== 2) throw new Error('not in the runner once: ' + WAS);
    fs.writeFileSync(f, s.replace(WAS, () => NOW));
  " "$tmp/tools/page-test-run.mjs"
}
for fault in 'loses a check from its queue|const queue = [...parallel];|const queue = parallel.slice(1);' \
  'leaves with exit 0 before its checks ran|let turns = Promise.resolve();|process.exit(0);' \
  'keeps no result of a check|    results.set(r.name, r);|    if (r.name !== "two") results.set(r.name, r);'; do
  IFS='|' read -r what was now <<<"$fault"
  echo "a runner that $what"
  broken_runner "$was" "$now"
  took one 1 two 2 three 3
  PAGE_TEST_LANDING=1 lanes_run one two three
  is "it exits 1" "$rc" 1
  has "and says which have no result" "$out" "of 3 $none_of"
  printf '%s\n' "$sound" >"$tmp/tools/page-test-run.mjs"
done
echo "a runner that leaves with exit 0 before its checks ran, and nobody reads what it writes"
broken_runner 'let turns = Promise.resolve();' 'await wait(500); process.exit(0);'
PAGE_TEST_LANDING=1 node "$tmp/tools/page-test-run.mjs" --lanes 1 one two 2>/dev/null | true
is "it exits 1" "${PIPESTATUS[0]}" 1
printf '%s\n' "$sound" >"$tmp/tools/page-test-run.mjs"
rm -f "$TMPDIR/page-test-times.json"
for n in $stand_ins; do rm "$tmp/tools/pagetest/$n.mjs"; done

echo "a check that reads a file of the tree by a path the lists tool does not see"
mkdir -p "$tmp/tools/pagetest/data" && echo hi >"$tmp/tools/pagetest/data/note.txt"
printf "import fs from 'node:fs';\nimport path from 'node:path';\nfs.readFileSync(path.join(import.meta.dirname, 'da' + 'ta', 'note.txt'));\nconsole.log('PASS  read it');\nconsole.log('1 passed, 0 failed');\n" >"$tmp/tools/pagetest/hidden.mjs"
printf "import fs from 'node:fs';\nimport path from 'node:path';\nfs.readFileSync(path.join(import.meta.dirname, 'data', 'note.txt'));\nconsole.log('PASS  read it');\nconsole.log('1 passed, 0 failed');\n" >"$tmp/tools/pagetest/named.mjs"
lanes_run hidden named
is "the run fails" "$rc" 1
has "a line names the check and the file" "$out" 'FAIL hidden: tools/pagetest/data/note.txt'
hasnt "and not the check whose read the tool sees" "$out" 'FAIL named:'
lanes_run named
is "a run of only the one it sees passes" "$rc" 0
hidden_by() { printf "import fs from 'node:fs';\nimport path from 'node:path';\nconst f = path.join(import.meta.dirname, 'da' + 'ta', 'note.txt');\n%s\nconsole.log('PASS  read it');\nconsole.log('1 passed, 0 failed');\n" "$2" >"$tmp/tools/pagetest/$1.mjs"; }
hidden_by by-stream "for await (const chunk of fs.createReadStream(f)) chunk.length;"
hidden_by by-open "const fd = fs.openSync(f); fs.readSync(fd, Buffer.alloc(8)); fs.closeSync(fd);"
hidden_by by-buffer "fs.readFileSync(Buffer.from(f));"
hidden_by by-handle "const h = await fs.promises.open(f); await h.read(Buffer.alloc(8)); await h.close();"
lanes_run by-stream by-open by-buffer by-handle
is "reads by a stream, an open and a Buffer path fail the run too" "$rc" 1
has "a line names the stream's" "$out" 'FAIL by-stream: tools/pagetest/data/note.txt'
has "the open's" "$out" 'FAIL by-open: tools/pagetest/data/note.txt'
has "the Buffer path's" "$out" 'FAIL by-buffer: tools/pagetest/data/note.txt'
has "and the file handle's" "$out" 'FAIL by-handle: tools/pagetest/data/note.txt'
rm "$tmp/tools/pagetest/by-stream.mjs" "$tmp/tools/pagetest/by-open.mjs" "$tmp/tools/pagetest/by-buffer.mjs" "$tmp/tools/pagetest/by-handle.mjs"
printf "console.log('PASS  read nothing it says');\nconsole.log('1 passed, 0 failed');\nprocess.removeAllListeners('exit');\n" >"$tmp/tools/pagetest/unrecorded.mjs"
lanes_run unrecorded
is "a check that passes and leaves no record of its reads fails the run" "$rc" 1
has "and a line names it" "$out" 'so their reads went unchecked: unrecorded'
rm "$tmp/tools/pagetest/unrecorded.mjs"
cp "$tmp/tools/pagetest/hidden.mjs" "$tmp/tools/pagetest/static.mjs"
lanes_run static
is "static's reads are not checked, as --changed runs it always" "$rc" 0
rm "$tmp/tools/pagetest/hidden.mjs" "$tmp/tools/pagetest/named.mjs" "$tmp/tools/pagetest/static.mjs"

echo "what a check says of when it runs (page-test-tiers.mjs)"
printf '// page-test: areas=side\n// page-test: gate slow areas=side\n' >"$tmp/tools/pagetest/twice.mjs"
printf '// page-test: gate slow areas=side\n' >"$tmp/tools/pagetest/slow.mjs"
wrong() { node -e 'import(process.argv[1]).then((m) => console.log(m.tierOf(process.argv[2]).wrong.join("; ")))' "$tmp/tools/page-test-tiers.mjs" "$1"; }
is "a second line is wrong" "$(wrong twice)" 'a second page-test line'
is "and so is a word that is none" "$(wrong slow)" 'slow is no word of its page-test line'
is "one line of known words is right" "$(wrong fine)" ''
rm "$tmp/tools/pagetest/twice.mjs" "$tmp/tools/pagetest/slow.mjs"

# --changed asks tools/page-test-lists.mjs which checks reach the files
# changed, so it runs on a git copy of this tree's tools/ and page assets
# (its runner, lists tool and list as they are here), with --dry-run: no
# check runs.
repo=$tmp/repo
mkdir -p "$repo"
git -C "$here/.." archive HEAD tools internal/gui | tar -x -C "$repo"
cp "$here/page-test-run.mjs" "$here/page-test-lists.mjs" "$here/page-test-reads.mjs" "$here/page-test-tiers.mjs" "$here/page-test-areas.txt" "$repo/tools/"
cp "$here/pagetest/"*.mjs "$repo/tools/pagetest/"
git -C "$repo" init -q && git -C "$repo" add -A && git -C "$repo" -c user.name=t -c user.email=t@t commit -qm base
committed() { git -C "$repo" add -A && git -C "$repo" -c user.name=t -c user.email=t@t commit -qm "$1"; }
first=$(git -C "$repo" rev-parse HEAD)
gate_list=$(node "$repo/tools/page-test-run.mjs" --gate --dry-run 2>&1 | grep -v '^page-test: ')
# changed_run [BASE]: the copy's --changed BASE (HEAD) --dry-run on the
# files as they are now, then the copy back as first committed; $all,
# $rc, $said: its line, $out: the checks.
changed_run() {
  all=$(node "$repo/tools/page-test-run.mjs" --changed "${1:-HEAD}" --dry-run 2>&1)
  rc=$?
  out=$all
  said=$(printf '%s\n' "$out" | grep '^page-test: ')
  out=$(printf '%s\n' "$out" | grep -v '^page-test: ')
  git -C "$repo" reset -q --hard "$first" && git -C "$repo" clean -fdq
}
# chosen <what> <name> / not_chosen <what> <name>: whether the run's
# checks have a line that is the name.
chosen() { if printf '%s\n' "$out" | grep -qx "$2"; then ok "$1"; else bad "$1" "no line $2 in: $(printf '%s' "$out" | tr '\n' ' ')"; fi; }
not_chosen() { if printf '%s\n' "$out" | grep -qx "$2"; then bad "$1" "a line $2 in: $(printf '%s' "$out" | tr '\n' ' ')"; else ok "$1"; fi; }

echo "--changed: a change to one check of the gate's list runs static and that check"
echo '// changed' >>"$repo/tools/pagetest/frame.mjs"
changed_run
is "the run passes" "$rc" 0
chosen "its check runs" frame
chosen "and static" static
not_chosen "a check that does not reach it does not" composer
has "a line says how many of the list it chose" "$said" "gate checks, static and those that reach the 1 files changed"

echo "--changed: a change to a check outside the gate's list"
echo '// changed' >>"$repo/tools/pagetest/allkeys.mjs"
echo '{}' >"$TMPDIR/page-test-times.json"
changed_run
chosen "it runs" allkeys
echo '// changed' >>"$repo/tools/pagetest/allkeys.mjs"
echo '{"allkeys": 59999}' >"$TMPDIR/page-test-times.json"
changed_run
chosen "it runs when its last run took under 60 s" allkeys
echo '// changed' >>"$repo/tools/pagetest/allkeys.mjs"
echo '{"allkeys": 60000}' >"$TMPDIR/page-test-times.json"
changed_run
not_chosen "it does not when that took 60 s" allkeys
has "a line says so" "$said" 'not run, as each took 60 s or more: allkeys'
rm "$TMPDIR/page-test-times.json"

echo "--changed: a change committed since an older BASE"
echo '// changed' >>"$repo/tools/pagetest/allkeys.mjs" && committed 'allkeys'
echo '// also' >>"$repo/tools/pagetest/frame.mjs" && committed 'frame'
changed_run HEAD~2
chosen "the first commit's check runs" allkeys
chosen "and the second's" frame

echo "--changed: a module renamed in a commit, its importers not"
git -C "$repo" mv tools/pagetest/layers/setup.mjs tools/pagetest/layers/setup-moved.mjs && committed 'moved'
changed_run HEAD~1
is "fails as misused" "$rc" 2
has "and names a check's import of the old name" "$all" 'imports tools/pagetest/layers/setup.mjs, which is no file'

echo "--changed: a change to a page asset runs the whole gate list"
echo '/* changed */' >>"$repo/internal/gui/assets/page.css"
changed_run
is "the checks are the list's" "$out" "$gate_list"

echo "--changed: a change to a fixture runs the whole list"
echo '<!-- changed -->' >>"$repo/tools/pagetest/fixture/button/links.html"
changed_run
is "the checks are the list's" "$out" "$gate_list"
has "a line says why" "$said" 'the whole gate list, as tools/pagetest/fixture/button/links.html changed'

echo "--changed: a fixture renamed in a commit runs the whole list"
git -C "$repo" mv tools/pagetest/fixture/inbox/list.html tools/pagetest/fixture/inbox/list-moved.html && committed 'moved'
changed_run HEAD~1
is "the checks are the list's" "$out" "$gate_list"

echo "--changed: a fixture named with a letter git quotes (é) runs the whole list"
cafe=$repo/tools/pagetest/fixture/button/caf$(printf '\303\251').html
echo new >"$cafe"
changed_run
is "a new one: the checks are the list's" "$out" "$gate_list"
echo new >"$cafe" && committed 'cafe'
echo changed >>"$cafe"
printf 'static 1/0\n' >"$tmp/run-static.txt" && : >"$tmp/known-none.txt"
lists_out=$(node "$repo/tools/page-test-lists.mjs" "$tmp/run-static.txt" "$tmp/known-none.txt" 2>&1)
lists_rc=$?
changed_run
is "a changed one: the checks are the list's" "$out" "$gate_list"
is "and the lists tool wants more than static run for it" "$lists_rc" 1
has "naming it" "$lists_out" 'fixture/button/caf'

echo "--changed: a change no check reaches runs static alone"
mkdir -p "$repo/cmd/slk" && echo 'package main' >"$repo/cmd/slk/new_fork.go"
changed_run
is "the run passes, with static alone" "$rc|$out" '0|static'

echo "--changed: a change that a check outside the list reaches"
echo '// changed' >>"$repo/tools/pagetest/placement/walk.mjs"
changed_run
has "the line names it, not run" "$said" 'not in the list reach them too, not run: placement'

echo "--changed: a change to how a check says when it runs runs the whole list"
echo '// changed' >>"$repo/tools/page-test-tiers.mjs"
changed_run
has "a line says why" "$said" 'the whole gate list, as tools/page-test-tiers.mjs changed'

echo "--changed: the lists tool cannot answer"
printf "import fs from 'node:fs';\nfs.readdirSync(process.argv[9]);\n" >"$repo/tools/pagetest/zz-lists.mjs"
changed_run
is "fails as misused" "$rc" 2
has "and says why" "$all" 'tools/page-test-lists.mjs could not say which checks reach the files changed'

echo "--changed with a BASE git does not know, and with none"
changed_run no-such-commit
is "fails as misused" "$rc" 2
has "and says why" "$all" '--changed no-such-commit: git finds no commit'
out=$(node "$repo/tools/page-test-run.mjs" --changed 2>&1)
is "with none it fails as misused" "$?" 2

echo
if [ "$failed" -gt 0 ]; then
  echo "page-test-run-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "page-test-run-test: all $checks checks passed"

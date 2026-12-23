#!/usr/bin/env bash
# Tests which rows tools/page-test-run.mjs calls timing rows, on a copy of
# the runner in a temp folder beside stand-in checks: flaky fails its
# first run only, fixed fails its first run only and a file under
# tools/pagetest changes before its second (as when a builder mends the
# check while the run goes on), fine passes. HOME is the temp folder, so
# the rows go to a timing-rows.jsonl of its own. Needs node: no Chrome,
# and the stand-ins take no slot.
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
fs.appendFileSync(process.env.RUNS, `${name}\n`);
const run = fs.readFileSync(process.env.RUNS, 'utf8').split('\n').filter((l) => l === name).length;
const fails = name !== 'fine' && run === 1;
if (name === 'fixed' && run === 1) fs.writeFileSync(path.join(path.dirname(process.argv[1]), 'fixed-shared.mjs'), '// mended\n');
console.log('PASS  the page opens');
if (fails) console.log(`FAIL  ${name}: the row that failed on the lanes  {"after":502}`);
console.log(`1 passed, ${fails ? 1 : 0} failed`);
process.exit(fails ? 1 : 0);
EOF
for n in flaky fixed; do cp "$tmp/tools/pagetest/fine.mjs" "$tmp/tools/pagetest/$n.mjs"; done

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
# lanes_run <names>: the copy's run of these checks on two lanes; $out,
# $rc, and $written: the checks of the timing rows written so far.
lanes_run() {
  rm -f "$RUNS"
  out=$(node "$tmp/tools/page-test-run.mjs" --lanes 2 "$@" 2>&1)
  rc=$?
  written=$(sed -n 's/.*"check":"\([a-z]*\)","row":"\([^"]*\)".*/\1: \2/p' "$rows" 2>/dev/null)
}

echo "a check that fails on the lanes and passes alone, on the same files"
lanes_run flaky fine
is "the run passes" "$rc" 0
has "its result is a timing row" "$out" 'pass alone, failed in parallel: timing'
is "and the row is written to the timing rows" "$written" 'flaky: flaky: the row that failed on the lanes'

echo "a check that fails on the lanes and passes alone after a file it reads changed"
lanes_run fixed fine
is "the run passes: the files as they are pass" "$rc" 0
has "its result says the files changed" "$out" 'pass alone on changed files, failed in parallel'
hasnt "and is not called timing" "$out" 'failed in parallel: timing'
has "the row is named, as no timing row" "$out" 'not timing rows, none written): 1 rows in 1 checks'
is "and no row of it is written" "$written" 'flaky: flaky: the row that failed on the lanes'

echo
if [ "$failed" -gt 0 ]; then
  echo "page-test-run-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "page-test-run-test: all $checks checks passed"

#!/usr/bin/env bash
# Tests which passes of a page check stand (tools/page-test-run.mjs
# --reuse, tools/pagetest/passes): on copies of the runner in a temp
# folder, a stand-in check, reader, reads one thing of every kind a check
# can read, and each is changed in turn: the check must run again and the
# runner must say which one changed. Then a pass that must not be kept: a
# check that fails, one that failed first, and one that does what the
# record cannot follow. HOME is the temp folder, so its passes are its
# own. Needs node and git: no Chrome, and the stand-ins take no slot.
# tools/tools-test.sh runs it; alone: tools/page-test-reuse-test.sh
set -uo pipefail
unset PAGE_TEST_CLOCK PAGE_TEST_LANDING PAGE_TEST_QUIET PAGE_TEST_SHOTS PAGE_TEST_LOOK PAGE_TEST_RUNNER NODE_OPTIONS CHROME

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-page-test-reuse-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
top=$tmp/one
mkdir -p "$tmp/tmp" "$tmp/.cache/slk-sandbox/page-test-slots" "$tmp/bin/Contents/MacOS" "$top/tools/pagetest/fixture/deep" "$top/page"
export HOME=$tmp TMPDIR=$tmp/tmp RUNS=$tmp/runs
cp "$here/page-test-run.mjs" "$here/page-test-reads.mjs" "$here/page-test-tiers.mjs" "$top/tools/"
# A stand-in for the lists tool, which does not see the ways reader reads:
# it says of a check that reads data/note.txt what that tool says
# (page-test-run-test.sh holds its words), and of no other.
cat >"$top/tools/page-test-lists.mjs" <<'EOS'
import fs from 'node:fs';
const reads = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
for (const [n, files] of Object.entries(reads)) for (const f of files.filter((f) => f.endsWith('data/note.txt'))) {
  console.log(`FAIL ${n}: ${f}`);
  process.exitCode = 1;
}
EOS
cp -R "$here/pagetest/slots.mjs" "$here/pagetest/passes" "$top/tools/pagetest/"
mkdir "$top/tools/pagetest/clock"
echo 'export const always = new Set(); export const jumping = new Set();' >"$top/tools/pagetest/clock/checks.mjs"
cd "$top/tools/pagetest" || exit 1
for f in imported later; do echo "export const $f = 1;" >$f.mjs; done
for f in sync named promised streamed opened asked; do echo "$f" >fixture/$f.txt; done
echo deep >fixture/deep/a.txt
mkdir links && echo same >links/a && echo same >links/b && ln -s a links/link
echo 1 >"$tmp/outside"
printf '#!/bin/sh\nexit 0\n' >"$tmp/bin/Contents/MacOS/Google Chrome"
chmod +x "$tmp/bin/Contents/MacOS/Google Chrome"
echo '149' >"$tmp/bin/Contents/Info.plist"
export CHROME="$tmp/bin/Contents/MacOS/Google Chrome"
cat >reader.mjs <<'EOS'
import { spawnSync } from 'node:child_process';
import fs, { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import './imported.mjs';
await import('./later.mjs');
fs.readFileSync('fixture/sync.txt');
readFileSync(new URL('fixture/named.txt', import.meta.url));
await fs.promises.readFile('fixture/promised.txt');
await new Promise((r) => fs.createReadStream('fixture/streamed.txt').on('data', () => {}).on('close', r));
fs.closeSync(fs.openSync('fixture/opened.txt', 'r'));
fs.existsSync('fixture/asked.txt');
fs.existsSync('links/not-there.txt');
fs.readFileSync('links/link');
fs.readdirSync('../../page');
fs.readdirSync('fixture', { recursive: true });
fs.readFileSync(path.join(os.homedir(), 'outside'));
process.env.PAGE_TEST_LOOK;
process.env.PAGE_TEST_RUNNER;
const made = fs.mkdtempSync(path.join(os.tmpdir(), 'made-'));
fs.readdirSync(made);
fs.writeFileSync(path.join(made, 'own'), String(Date.now()));
fs.readFileSync(path.join(made, 'own'));
spawnSync(process.env.CHROME, []);
const w = fs.openSync(process.env.RUNS, 'w');
fs.closeSync(w);
console.log('PASS  one\nPASS  two\n2 passed, 0 failed');
EOS
git -C "$top" init -q && git -C "$top" add -A && git -C "$top" -c user.name=t -c user.email=t@t commit -qm one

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
has() {
  case $2 in
    *"$3"*) ok "$1" ;;
    *) bad "$1" "no \"$3\" in:
$2" ;;
  esac
}
# go [flags] <names>: a run in the first copy; $out, $rc and $ran, whether a
# check ran (each stand-in makes RUNS).
go() {
  rm -f "$RUNS"
  out=$(node "${from:-$top}/tools/page-test-run.mjs" --lanes 1 "$@" 2>&1)
  rc=$?
  ran=$([ -e "$RUNS" ] && echo ran || echo reused)
}
is() {
  if [ "$2" = "$3" ]; then ok "$1"; else bad "$1" "got:  $2
want: $3
$out"; fi
}
# again <what changed> <the reason the runner gives>: it runs, passes, and
# the next run reuses that pass.
again() {
  go --reuse reader
  is "$1 changed: it runs" "$ran" ran
  has "... and says why" "$out" "$2"
  go --reuse reader
  is "... and then its pass stands" "$ran" reused
}

echo "without --reuse nothing is reused, and nothing is kept"
go reader
is "it runs" "$ran" ran
go reader
is "it runs again" "$ran" ran
go --reuse reader
is "a run that asks finds no pass of those, runs it and passes" "$ran $rc" 'ran 0'

echo "a pass that stands"
go --reuse reader
is "the check is not run" "$ran" reused
is "the run passes" "$rc" 0
has "its line says from which commit" "$out" "reused from $(git -C "$top" rev-parse --short=11 HEAD), 20"
has "and the rows it passed are counted" "$out" '2/0'
is "it is not named as a check with no result" "$(grep -cE 'STOPPED EARLY|no result' <<<"$out")" 0
is "run.txt, the run's tallies, has it" "$(cat "$(sed -n 's/.*(run.txt): //p' <<<"$out")/run.txt")" 'reader 2/0'
go reader
is "a run that does not ask runs it all the same" "$ran" ran
echo else >fixture/../unread.txt
go --reuse reader
is "a file it does not read changed: its pass stands" "$ran" reused

echo "each thing it read, changed"
for f in imported later; do echo '// more' >>$f.mjs; again "a module it imports ($f)" "./tools/pagetest/$f.mjs changed"; done
echo '// more' >>reader.mjs; again "its own file" './tools/pagetest/reader.mjs changed'
for f in sync named promised streamed opened asked; do echo more >>fixture/$f.txt; again "a file it reads ($f)" "./tools/pagetest/fixture/$f.txt changed"; done
echo now >links/not-there.txt; again "a file that was not there" './tools/pagetest/links/not-there.txt changed'
ln -sf b links/link; again "where a link points, to a file that holds the same," './tools/pagetest/links/link changed'
touch ../../page/new; again "the files of a folder it lists" './page changed'
touch fixture/deep/b.txt; again "the files of a folder under one it lists" './tools/pagetest/fixture/deep changed'
echo 2 >"$tmp/outside"; again "a file outside the checkout" "$tmp/outside changed"
echo '150' >"$tmp/bin/Contents/Info.plist"; again "Chrome's version" 'Info.plist changed'
for f in page-test-run page-test-lists page-test-reads; do echo '// more' >>../$f.mjs; again "how it was run ($f)" "./tools/$f.mjs changed"; done
echo '// more' >>passes/reads.mjs; again "the record itself" './tools/pagetest/passes/reads.mjs changed'
export PAGE_TEST_LOOK=slk; again "a variable it looks at" 'PAGE_TEST_LOOK is set otherwise'
unset PAGE_TEST_LOOK
echo '// loaded before the check' >"$tmp/before.mjs"
export NODE_OPTIONS="--import $tmp/before.mjs"
go --reuse reader
is "NODE_OPTIONS loads a module before the check: it runs" "$ran" ran
has "... and says why" "$out" 'NODE_OPTIONS is set otherwise'
has "... and why its pass is not kept" "$out" 'this pass is not kept: NODE_OPTIONS is set: what it loads is not followed'
echo '// changed' >>"$tmp/before.mjs"
go --reuse reader
is "... so it runs with that module changed" "$ran" ran
unset NODE_OPTIONS
go --reuse reader
is "... and the pass from before NODE_OPTIONS was set stands" "$ran" reused
export PAGE_TEST_RUNNER=1; go --reuse reader; is "the runner's process id, which each run has another of: its pass stands" "$ran" reused
unset PAGE_TEST_RUNNER
export UNREAD=1; go --reuse reader; is "a variable it does not look at changed: its pass stands" "$ran" reused
python3 - "$tmp/.cache/slk-sandbox/page-test-passes/reader.json" <<'EOS'
import json, sys
p = json.load(open(sys.argv[1]))
for x in p: x['at'] = '2020-01-01T00:00:00.000Z'
json.dump(p, open(sys.argv[1], 'w'))
EOS
again "the day" 'it is not of the last day'
# stored <what is stored of reader's passes now>: python on the list p.
stored() {
  python3 - "$tmp/.cache/slk-sandbox/page-test-passes/reader.json" "$1" <<'EOS'
import json, sys
p = json.load(open(sys.argv[1]))
exec(sys.argv[2])
json.dump(p, open(sys.argv[1], 'w'))
EOS
}
stored 'for x in p: x["at"] = "2999-01-01T00:00:00.000Z"'
again "the day, to one that has not come," 'it is not of the last day'
python3 - "$tmp/.cache/slk-sandbox/page-test-passes/reader.json" <<'EOS'
import json, sys
p = json.load(open(sys.argv[1]))
for x in p: x['machine'] = 'x'
json.dump(p, open(sys.argv[1], 'w'))
EOS
again "Node or the system" 'Node, the system or its place is another'

echo "a record that is none"
# no_record <what it is> <python that makes it>
no_record() {
  stored "$2"
  go --reuse reader
  is "$1: the check runs, and the run passes" "$ran $rc" 'ran 0'
  go --reuse reader
  is "... and its pass then stands" "$ran" reused
}
no_record "a time that is no date" 'for x in p: x["at"] = "soon"'
no_record "no list of passes" 'p = {}'
no_record "a pass with nothing in it" 'p = [{}]'
no_record "a pass that read nothing" 'for x in p: x["files"] = []; x["env"] = []'
no_record "a pass that did not read the check itself" 'for x in p: x["files"] = [f for f in x["files"] if not f[0].endswith("/reader.mjs")]'
no_record "a pass of no rows" 'for x in p: x["rows"] = 0'
no_record "a pass whose rows are no number" 'for x in p: x["rows"] = "9"'

echo "another checkout"
cp -R "$top" "$tmp/two"
from=$tmp/two
go --reuse reader
is "with the same files: the pass stands there too" "$ran" reused
echo more >>"$tmp/two/tools/pagetest/fixture/sync.txt"
go --reuse reader
is "with one changed: it runs" "$ran" ran
from=$top
go --reuse reader
is "... and the first checkout's pass still stands" "$ran" reused

echo "a pass that is not kept"
# not_kept <name> <what it does> <its line> <the reason>
not_kept() {
  printf 'import fs from "node:fs";\nfs.writeFileSync(process.env.RUNS, "");\n%s\nconsole.log("PASS  one\\n1 passed, 0 failed");\n' "$3" >"$1.mjs"
  go --reuse "$1"
  is "$2: it passes" "$rc" 0
  has "... and says why it is not kept" "$out" "this pass is not kept: $4"
  go --reuse "$1"
  is "... so it runs again" "$ran" ran
}
not_kept program 'a check that runs another program' 'import("node:child_process").then((c) => c.execFileSync("true"));await new Promise((r) => setTimeout(r, 50));' 'it ran true'
not_kept worker 'a check that starts a worker' 'const { Worker } = await import("node:worker_threads"); new Worker("0", { eval: true });' 'it started a worker'
not_kept whole 'a check that reads the whole environment' 'Object.keys(process.env);' 'it read the whole environment'
not_kept strange 'a check that uses a file function the record does not know' 'fs.statfsSync("/");' 'it used fs.statfsSync'
echo x >moved.txt
not_kept moving 'a check whose file changes while it runs' 'fs.readFileSync("moved.txt"); fs.appendFileSync("moved.txt", "x");' "$top/tools/pagetest/moved.txt changed while it ran"
cat >flaky.mjs <<'EOS'
import fs from 'node:fs';
const first = !fs.existsSync(`${process.env.HOME}/ran-once`);
fs.writeFileSync(process.env.RUNS, '');
fs.writeFileSync(`${process.env.HOME}/ran-once`, '');
console.log(first ? 'FAIL  one\n0 passed, 1 failed' : 'PASS  one\n1 passed, 0 failed');
process.exit(first ? 1 : 0);
EOS
# no_rows <what it is> <what it says>
no_rows() {
  printf 'import fs from "node:fs";\nfs.writeFileSync(process.env.RUNS, "");\n%s\n' "$2" >empty.mjs
  go --reuse empty
  has "$1: its pass is not kept, and why" "$out" 'this pass is not kept: its tally is not of the rows it passed'
  go --reuse empty
  is "... so it runs again" "$ran" ran
}
no_rows 'a check that ends with no row and no tally' ''
no_rows 'a check that ends before its tally' 'console.log("PASS  one");'
no_rows 'a check whose tally is of other rows' 'console.log("PASS  one\n2 passed, 0 failed");'
no_rows 'a check with a tally of nothing' 'console.log("0 passed, 0 failed");'
mkdir -p data && echo hi >data/note.txt
printf 'import fs from "node:fs";\nimport path from "node:path";\nfs.writeFileSync(process.env.RUNS, "");\nfs.readFileSync(path.join(import.meta.dirname, "da" + "ta", "note.txt"));\nconsole.log("PASS  one\\n1 passed, 0 failed");\n' >unseen.mjs
go --reuse unseen reader
is "a check that reads a file the lists tool does not see: the run fails" "$rc" 1
go --reuse unseen
is "... and fails again, its pass not kept" "$rc $ran" '1 ran'
go --reuse reader
is "... where the pass of the check beside it is" "$ran" reused
printf 'import fs from "node:fs";\nfs.writeFileSync(process.env.RUNS, "");\nconsole.log("PASS  one\\n1 passed, 0 failed");\nconst keeps = process.listeners("exit").find((f) => /pass|changed while/.test(String(f)));\nprocess.removeAllListeners("exit");\nif (keeps) process.on("exit", keeps);\n' >unrecorded.mjs
go --reuse unrecorded
is "a check with no record of its reads for the lists tool: the run fails" "$rc" 1
go --reuse unrecorded
is "... and fails again, its pass not kept" "$rc $ran" '1 ran'
rm unseen.mjs unrecorded.mjs empty.mjs

echo "a builder's own rounds only"
PAGE_TEST_LANDING=1 go --reuse reader
is "a landing's gate that asks is refused, and nothing runs" "$rc $ran" '2 reused'
has "... and says why" "$out" '--reuse is for the rounds of work, never for a landing'
for f in land.sh page-test-full-pass.sh prove.py perf.mjs; do
  is "tools/$f does not ask for it" "$(grep -c -e --reuse "$here/$f")" 0
done

go --reuse --failed-again flaky
is "a check that fails, then passes alone: the run passes" "$rc" 0
go --reuse flaky
is "... and the check runs again" "$ran" ran

echo
if [ "$failed" -gt 0 ]; then
  echo "page-test-reuse-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "page-test-reuse-test: all $checks checks passed"

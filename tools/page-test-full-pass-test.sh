#!/usr/bin/env bash
# Tests tools/page-test-full-pass.sh on a throwaway repo in a temp folder,
# whose tools/page-test.sh is a stand-in: it says what it was asked, and
# fails one check when its commit's fail.txt names one, or cannot run
# (exit 2) when its commit has a nochrome.txt. One check
# says it runs alone. No Chrome.
# tools/tools-test.sh runs it; alone: tools/page-test-full-pass-test.sh
set -uo pipefail

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-full-pass-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
sleeper=''
trap '[ -z "$sleeper" ] || kill "$sleeper" 2>/dev/null; rm -rf "$tmp"' EXIT
export TMPDIR=$tmp
r=$tmp/repo
mkdir -p "$r/tools/pagetest"
cp "$here/page-test-full-pass.sh" "$r/tools/"
cat >"$r/tools/page-test.sh" <<'EOS'
#!/bin/sh
echo "asked: $*"
echo "clock: ${PAGE_TEST_CLOCK:-as listed}"
at=$(dirname "$0")/..
[ ! -e "$at/nochrome.txt" ] || { echo "page-test: no Chrome found." >&2; exit 2; }
f=$(cat "$at/fail.txt" 2>/dev/null)
for n in composer fine; do
  case " $f " in *" $n "*) ;; *) echo "pass  $n                            2/0    1 s  parallel" ;; esac
done
[ -n "$f" ] || { echo "3 checks in 1 s; 0 failed"; exit 0; }
echo "FAIL  shaky                          1/1    1 s  parallel"
echo "pass  shaky                          2/0    1 s  alone"
for n in $f; do echo "FAIL  $n                            1/1    1 s  parallel"; done
echo "3 checks in 1 s; 1 failed"
exit 1
EOS
chmod +x "$r/tools/page-test.sh"
echo '// a check' >"$r/tools/pagetest/fine.mjs"
printf '// page-test: alone areas=side\n' >"$r/tools/pagetest/apart.mjs"
git -C "$r" init -q -b main
commit() { git -C "$r" add -A && git -C "$r" -c user.name=t -c user.email=t@t commit -qm "$1"; }
commit base

checks=0 failed=0
is() {
  checks=$((checks + 1))
  if [ "$2" = "$3" ]; then
    printf '  ok    %s\n' "$1"
  else
    failed=$((failed + 1))
    printf '  FAIL  %s\n          got:  %s\n          want: %s\n' "$1" "$2" "$3"
  fi
}
has() {
  checks=$((checks + 1))
  case $2 in
    *"$3"*) printf '  ok    %s\n' "$1" ;;
    *) failed=$((failed + 1)); printf '  FAIL  %s\n          no "%s" in: %s\n' "$1" "$3" "$2" ;;
  esac
}
kept=$r/.git/slk-full-pass
run() {
  out=$("$r/tools/page-test-full-pass.sh" "$@" 2>&1)
  rc=$?
}
lines() { wc -l <"$kept/passes.tsv" | tr -d ' '; }

echo "on main's newest commit, where every check passes"
PAGE_TEST_CLOCK=jump run
sha=$(git -C "$r" rev-parse main)
is "exit 0" "$rc" 0
is "it ran every check, a failed one again alone, and named the check that runs alone" "$(head -1 "$kept/$sha.log")" 'asked: --failed-again --all apart'
is "each check is on the clock its list says, whatever clock the caller's shell names" "$(sed -n 2p "$kept/$sha.log")" 'clock: as listed'
is "one line in passes.tsv: the commit, passed" "$(cut -f2- "$kept/passes.tsv")" "$sha	passed	"
is "its worktree and its lock are gone" "$(git -C "$r" worktree list | wc -l | tr -d ' ')|$(ls "$kept" | grep -c '^running$')" '1|0'

echo "on the same commit again"
run
is "exit 0, with nothing run" "$rc|$(lines)" '0|1'
has "it says it ran before" "$out" "ran on $sha before"

echo "on a newer commit where a check fails"
echo 'one more' >"$r/more.txt"
commit 'nothing breaks'
echo composer >"$r/fail.txt"
commit 'composer fails'
run
sha2=$(git -C "$r" rev-parse main)
first_out=$out
is "exit 1" "$rc" 1
is "its line names the check that failed" "$(tail -1 "$kept/passes.tsv" | cut -f2-)" "$sha2	failed	composer"
run
is "again on it: exit 1 as that run, with nothing run" "$rc|$(lines)" '1|2'

has "it names the commits since the check last passed" "$first_out" "composer fails; it passed on $(git -C "$r" rev-parse --short "$sha"), so one of these broke it:
  $(git -C "$r" log -1 --format='%h %s' "$sha2")
  $(git -C "$r" log -1 --format='%h %s' "$sha2~")"

echo "on the next commit, where it still fails and another check too"
echo 'composer fine new' >"$r/fail.txt"
commit 'fine fails too'
run
has "the first is still dated from its last pass, not from the last run" "$out" "composer fails; it passed on $(git -C "$r" rev-parse --short "$sha"),"
has "the second from the run before" "$out" "fine fails; it passed on $(git -C "$r" rev-parse --short "$sha2"), so one of these broke it:
  $(git -C "$r" log -1 --format='%h %s' main)"
has "and one that never passed says so" "$out" 'new fails; no full pass before this one saw it pass'

echo "on a commit where the checks cannot run"
rm "$r/fail.txt" && touch "$r/nochrome.txt"
commit 'no Chrome'
run
sha3=$(git -C "$r" rev-parse main)
is "exit 2" "$rc" 2
is "and no check has a result there" "$(grep -c "^$sha3" "$kept/checks.tsv")" 0
is "its line says not run" "$(tail -1 "$kept/passes.tsv" | cut -f2,3)" "$sha3	not run"
run
is "and the next time it runs again" "$rc|$(lines)" '2|5'

echo "while another full pass runs"
git -C "$r" rm -q nochrome.txt && commit 'Chrome again'
sleep 30 &
sleeper=$!
ln -s "$sleeper" "$kept/running"
run
is "exit 3, with nothing run" "$rc|$(lines)" '3|5'
has "it says which runs" "$out" "another full pass runs (pid $sleeper)"
kill "$sleeper" && wait "$sleeper" 2>/dev/null
run
is "once that one is gone, it takes its lock and runs" "$rc|$(lines)|$(ls "$kept" | grep -c '^running$')" '0|6|0'

echo "on a name that is no commit"
run nothing-here
is "exit 2" "$rc" 2

echo
if [ "$failed" -gt 0 ]; then
  echo "page-test-full-pass-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "page-test-full-pass-test: all $checks checks passed"

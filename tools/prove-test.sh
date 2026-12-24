#!/usr/bin/env bash
# Tests tools/prove.py against throwaway repos it makes in a temp folder:
# a base on main, a branch in a worktree of its own, and stand-ins for
# tools/go.sh, tools/page-test.sh, tools/tools-test.sh and
# tools/fork-boundary.py that pass or fail by what the tree they run in
# holds. Needs git, a shell and python3: no docker, go, node or Chrome.
# Every run here is the copy of prove.py inside a throwaway repo, and
# prove.py works on the repo it sits in, so no case can reach this repo.
# tools/tools-test.sh runs it; alone: tools/prove-test.sh      (-v also
# prints what prove.py said)
set -uo pipefail
verbose=''
[ "${1:-}" != -v ] || verbose=1
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR

here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-prove-test.XXXXXX")
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
# prove.py's own temp folders go inside this one.
mkdir "$tmp/tmp"
export TMPDIR=$tmp/tmp
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME='Prove Test' GIT_AUTHOR_EMAIL=prove-test@example.invalid
export GIT_COMMITTER_NAME='Prove Test' GIT_COMMITTER_EMAIL=prove-test@example.invalid

# ---------- the stand-ins ----------
mkdir "$tmp/tools"
# go test over a made-up package: a test passes when the package's code
# holds every word it wants; a test file that uses a word the code lacks
# does not build; panicUnless ends the run where it fails.
cat >"$tmp/tools/go.sh" <<'EOF'
#!/usr/bin/env python3
import glob, os, re, sys, time
args = sys.argv[1:]
open(os.environ["RUNS"], "a").write(f"go {' '.join(args)} in {os.getcwd()}\n")
if os.environ.get("GO_HANGS"):
    open(os.environ["GO_HANGS"], "w").write(str(os.getpid()))
    time.sleep(60)
run = args[args.index("-run") + 1] if "-run" in args else ""
pkg = [a for a in args if a.startswith("./")][0]
code = "".join(open(f).read() for f in glob.glob(pkg + "/*.go") if not f.endswith("_test.go"))
tests = "".join(open(f).read() for f in sorted(glob.glob(pkg + "/*_test.go")))
if any(w not in code for w in re.findall(r"uses\((\w+)\)", tests)):
    print(f"# {pkg}\n./x_test.go:3:2: undefined\nFAIL\t{pkg} [build failed]")
    sys.exit(1)
rc = 0
for name, body in re.findall(r"^func (Test\w+)\(.*?\n(.*?)^}", tests, re.M | re.S):
    if not re.search(run, name):
        continue
    print(f"=== RUN   {name}")
    boom = re.search(r'panicUnless\("(\w+)"\)', body)
    if boom and boom.group(1) not in code:
        print(f"--- FAIL: {name} (0.00s)\npanic: boom\nFAIL\t{pkg}\t0.01s")
        sys.exit(2)
    if "t.Skip()" in body:
        print(f"--- SKIP: {name} (0.00s)")
        continue
    ok = all(w in code for w in re.findall(r'want\("(\w+)"\)', body))
    print(f"--- {'PASS' if ok else 'FAIL'}: {name} (0.00s)")
    rc |= not ok
print(f"{'FAIL' if rc else 'ok  '}\t{pkg}\t0.01s")
sys.exit(rc)
EOF
# The page checks' runner: a row check('NAME', has('WORD')) passes when a
# page file holds WORD; open('WORD') ends the check with an ERROR when
# none does. With a flag first it is the lanes, and each check's log goes
# where the real runner's does; without, the checks run one after another
# on the page files PAGE_TEST_ASSETS names, and it prints what the real one
# prints of each, with the rows that passed under PAGE_TEST_ROWS.
cat >"$tmp/tools/page-test.sh" <<'EOF'
#!/usr/bin/env python3
import glob, os, re, sys
args = sys.argv[1:]
assets = os.environ.get("PAGE_TEST_ASSETS", "internal/gui/assets")
open(os.environ["RUNS"], "a").write(f"page-test {' '.join(args)} in {os.getcwd()}{' on ' + assets if assets[0] == '/' else ''}\n")
lanes = args[0].startswith("-")
if lanes:
    shots = os.environ["PAGE_TEST_SHOTS"]
    os.makedirs(shots, exist_ok=True)
page = "".join(open(f).read() for f in glob.glob(assets + "/*"))
shown = ("FAIL", "ERROR", "PASS") if os.environ.get("PAGE_TEST_ROWS") else ("FAIL", "ERROR")
names, failed = [], 0
while args:
    a = args.pop(0)
    if a == "--lanes":
        args.pop(0)
    elif a == "--failed-again":
        pass
    elif a == "--area":
        area = args.pop(0)
        block = re.search(rf"^\[{area}\].*\n((?:[^\[\n].*\n?)*)", open("tools/page-test-areas.txt").read(), re.M)
        names += block.group(1).split()
    else:
        names.append(a)
for n in dict.fromkeys(names):
    out, passed, fails, ended = [], 0, 0, True
    for line in open(f"tools/pagetest/{n}.mjs").read().split("\n"):
        m = re.match(r"\s*check\(['`](.*)['`], has\('(\w+)'\)\);", line)
        if m:
            ok = m.group(2) in page
            passed, fails = passed + ok, fails + (not ok)
            row = m.group(1).replace("${n}", "7")
            out.append(f"PASS  {row}" if ok else f'FAIL  {row}  {{"got":false}}')
        m = re.match(r"\s*open\('(\w+)'\);", line)
        if m and m.group(1) not in page:
            out.append("ERROR TypeError: no such part")
            ended = False
            break
    if ended:
        out.append(f"{passed} passed, {fails} failed")
    failed += bool(fails) or not ended
    if lanes:
        open(os.path.join(shots, f"{n}.log"), "w").write("\n".join(out) + "\n")
    else:
        print("".join(f"{n}: {l}\n" for l in out if l.startswith(shown)) + f"{n:8} {out[-1]}")
print(f"{len(dict.fromkeys(names))} checks in 0.1 s; {failed} failed, 0 timing rows passed alone.")
sys.exit(1 if failed else 0)
EOF
cat >"$tmp/tools/tools-test.sh" <<'EOF'
#!/bin/sh
if [ "$1" = --list ]; then
  printf 'thing\ttools/thing-test.sh\ttools/thing.sh tools/thing-test.sh\n'
  exit 0
fi
echo "tools-test $* in $(pwd -P)" >>"$RUNS"
if git diff --quiet "$2" -- tools/thing.sh tools/thing-test.sh; then
  echo "tools-test: no suite ran: no file a suite tests differs from $2"
elif SLK_ROLE=agent tools/thing-test.sh; then
  echo "tools-test: ok    thing        0s"
  echo "tools-test: all 1 suites passed (0s)"
else
  echo "tools-test: FAIL  thing        0s  run it alone: tools/thing-test.sh"
  echo "tools-test: 1 of 1 suites FAILED (0s). Their whole output: /nowhere"
  exit 1
fi
EOF
cat >"$tmp/tools/fork-boundary.py" <<'EOF'
import os, sys
open(os.environ["RUNS"], "a").write(f"fork-boundary in {os.getcwd()}\n")
if os.path.exists("pkg/leak.go"):
    sys.exit("pkg/leak.go: func Leak is a fork declaration in an upstream file. Move it to pkg/leak_fork.go.")
EOF
cat >"$tmp/tools/thing-test.sh" <<'EOF'
#!/bin/sh
echo "thing-test as ${SLK_ROLE:-nobody} in $(pwd -P)" >>"$RUNS"
grep -q works tools/thing.sh
EOF
chmod +x "$tmp"/tools/*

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

# new_repo: a repo $r on main with the stand-ins and prove.py in its
# tools/, a package, a page file with its check and area, and a tool with
# its test; and a branch, feat, in a worktree of its own, $w.
n=0 left=''
new_repo() {
  n=$((n + 1))
  r=$tmp/repo$n
  w=$r/.claude/worktrees/feat
  export RUNS=$tmp/runs$n
  : >"$RUNS"
  git init -q -b main "$r"
  mkdir -p "$r/tools/pagetest" "$r/internal/gui/assets" "$r/pkg" "$r/docs"
  cp "$tmp"/tools/* "$here/prove.py" "$r/tools/"
  printf '.claude/worktrees/\n' >"$r/.gitignore"
  echo 'works' >"$r/tools/thing.sh"
  printf '[box] the reply box\nedit\n\n[side] the sidebar\nrows\n' >"$r/tools/page-test-areas.txt"
  printf "open('box');\ncheck('the box takes a key', has('box'));\ncheck(\`row \${n}: its text is kept\`, has('kept'));\n" >"$r/tools/pagetest/edit.mjs"
  printf "check('a row shows its name', has('rowname'));\n" >"$r/tools/pagetest/rows.mjs"
  echo 'box kept' >"$r/internal/gui/assets/edit.js"
  echo 'rowname' >"$r/internal/gui/assets/page.js"
  printf 'package pkg\n\n// old\n' >"$r/pkg/code.go"
  printf 'package pkg\n\nfunc TestOld(t *testing.T) {\n\twant("old")\n}\n\nfunc helper() {\n\treturn 1\n}\n' >"$r/pkg/code_test.go"
  echo 'a doc' >"$r/docs/notes.md"
  git -C "$r" add -A
  git -C "$r" commit -q -m base
  git -C "$r" worktree add -q -b feat "$w" main
  base=$(git -C "$r" rev-parse main)
  feat=$base
}
said() { [ -z "$verbose" ] || printf '%s\n' "$1" | sed 's/^/    | /'; }
# prove <args>: runs the branch's prove.py; $out, $rc. Then what a run may
# never leave or move goes to $left.
prove() {
  out=$("$w/tools/prove.py" "$@" 2>&1)
  rc=$?
  # A command's seconds are the machine's.
  out=$(sed -E 's/\(([0-9]+)s/(Ns/' <<<"$out")
  said "$out"
  [ -z "$(ls "$r/.claude/worktrees" | grep -v '^feat$')" ] || left="$left repo$n: a scratch tree stays;"
  [ "$(git -C "$r" worktree list | wc -l | tr -d ' ')" = 2 ] || left="$left repo$n: git lists a worktree more;"
  [ -z "$(git -C "$r" status --porcelain)" ] || left="$left repo$n: the main checkout has changes;"
  [ "$(git -C "$r" rev-parse main)" = "$base" ] || left="$left repo$n: main moved;"
  [ "$(git -C "$r" rev-parse feat)" = "$feat" ] || left="$left repo$n: the branch moved;"
}
# commit: the branch's work so far, as one commit.
commit() {
  git -C "$w" add -A
  git -C "$w" commit -q -m "feat"
  feat=$(git -C "$r" rev-parse feat)
}
# go_test <name> <body line>: appends a test function to the branch's test file.
go_test() { printf '\n// %s says what it holds.\nfunc %s(t *testing.T) {\n\t%s\n}\n' "$1" "$1" "$2" >>"$w/pkg/code_test.go"; }

echo "a Go change"
new_repo
echo '// new' >>"$w/pkg/code.go"
go_test TestNew 'want("new")'
commit
prove
is "a new test that fails on the base's code and passes on the branch's: exit 0" "$rc" 0
has "the table says so" "$out" '  proved    pkg.TestNew: fails on main, passes on the branch'
has "the check's line is in the table" "$out" '  ok        tools/go.sh test -count=1 -v ./pkg (Ns): ok ./pkg 0.01s'
has "the last line counts them" "$out" 'prove: 1 of 1 new or changed tests proved; 3 of 3 checks passed'
is "on the base only the new test ran, in a scratch tree under the main checkout; on the branch the package, the tools' tests and the fork boundary, and no page check" \
  "$(sed "s|_prove-[0-9]*|_prove-N|" "$RUNS")" "go test -count=1 -v -run ^(TestNew)\$ ./pkg in $r/.claude/worktrees/_prove-N
tools-test --changed main in $w
fork-boundary in $w
go test -count=1 -v ./pkg in $w"
hasnt "a comment above the new test is not a helper" "$out" 'note'

new_repo
echo '// new' >>"$w/pkg/code.go"
go_test TestNew 'uses(new)'
prove
is "a test that names something new, not committed yet: exit 0" "$rc" 0
has "it counts as failing first, and the table says why" "$out" '  proved    pkg.TestNew: does not build on main, passes on the branch'

echo "a test that proves nothing"
new_repo
echo '// new' >>"$w/pkg/code.go"
go_test TestNew 'want("new")'
go_test TestPins 'want("old")'
commit
prove
is "a new test that passes on the base's code: exit 1" "$rc" 1
has "the table names it and says it proves nothing" "$out" '  UNPROVEN  pkg.TestPins: passes without the change: proves nothing about it; passes on the branch'
has "the other test is still proved" "$out" '  proved    pkg.TestNew: fails on main'
has "the last lines say it is not proved and where the output is" "$out" "prove: NOT proved. Every command's output: $tmp/tmp/slk-prove."
prove --allow-unproven 'pkg.TestPins=pins the old order before the refactor moves it'
is "--allow-unproven with its reason: exit 0" "$rc" 0
has "the table says it was let through, and why" "$out" '  allowed   pkg.TestPins: passes without the change, passes on the branch; let through: pins the old order before the refactor moves it'
prove --allow-unproven pkg.TestPins
is "--allow-unproven with no reason: refused, exit 2" "$rc" 2
has "it says how to give one" "$out" 'give the test and why it need not fail first, as NAME=REASON'
is "and nothing ran" "$(grep -c . "$RUNS")" 8
prove --allow-unproven 'pkg.TestPins=pins it' --allow-unproven 'pkg.TestNew=no reason it should'
is "--allow-unproven for a test that does fail first: exit 1" "$rc" 1
has "it says no test needs it" "$out" '  UNPROVEN  --allow-unproven pkg.TestNew: no test of this change that needs it has that name'

new_repo
go_test TestNew 'want("new")'
commit
prove
is "a new test that fails on the branch too: exit 1" "$rc" 1
has "the table says it fails on the branch" "$out" '  UNPROVEN  pkg.TestNew: fails on main; FAILS on the branch'
has "and the package's check failed" "$out" '  FAIL      tools/go.sh test -count=1 -v ./pkg (Ns): FAIL ./pkg 0.01s'

new_repo
echo '// new' >>"$w/pkg/code.go"
go_test TestNew 't.Skip()'
commit
prove --allow-unproven 'pkg.TestNew=it cannot run here'
is "a new test that is skipped, even when let through: exit 1" "$rc" 1
has "the table says it is skipped" "$out" '  UNPROVEN  pkg.TestNew: is skipped on main; is skipped on the branch'

echo "which tests are the change's"
new_repo
echo '// new' >>"$w/pkg/code.go"
go_test TestFirst 'panicUnless("new")'
go_test TestSecond 'want("new")'
commit
prove
is "a test that ends the run on the base, and one after it: exit 0" "$rc" 0
has "the one after it ran alone there, and failed first" "$out" '  proved    pkg.TestSecond: fails on main, passes on the branch'
has "(its own run)" "$(cat "$RUNS")" 'go test -count=1 -v -run ^(TestSecond)$ ./pkg'

new_repo
echo '// new' >>"$w/pkg/code.go"
python3 - "$w/pkg/code_test.go" <<'EOF'
import sys
s = open(sys.argv[1]).read()
open(sys.argv[1], "w").write(s.replace('want("old")', 'want("old")\n\twant("new")').replace("return 1", "return 2"))
EOF
commit
prove
is "an edit inside a test that was there, and one in a helper: exit 0" "$rc" 0
has "the edited test is the change's" "$out" '  proved    pkg.TestOld: fails on main, passes on the branch'
has "the helper's edit is named as not judged" "$out" '  note      pkg/code_test.go: lines changed outside a test function (a helper, shared data): no test is named for them'

new_repo
echo 'a doc, longer' >"$w/docs/notes.md"
commit
prove
is "a change with no test: exit 0" "$rc" 0
has "the table says nothing shows what it does" "$out" 'no test is new or changed: nothing here shows what the change does, only that the checks pass'
is "no go and no page check ran for a doc" "$(cut -d' ' -f1 "$RUNS" | tr '\n' ' ')" 'tools-test fork-boundary '

new_repo
echo 'a table the package embeds' >"$w/pkg/table.txt"
commit
prove
has "a file in a package's folder that is not Go: the package's tests ran" "$(cat "$RUNS")" "go test -count=1 -v ./pkg in $w"

echo "a page change"
new_repo
echo 'box kept undo' >"$w/internal/gui/assets/edit.js"
printf "check('undo puts the text back', has('undo'));\ncheck('the box still takes a key', has('box'));\n" >>"$w/tools/pagetest/edit.mjs"
commit
prove
is "a new row that fails on the base's page and a new row that passes there: exit 1" "$rc" 1
has "the first is proved" "$out" '  proved    pagetest/edit: undo puts the text back: fails on main, passes on the branch'
has "the second proves nothing" "$out" '  UNPROVEN  pagetest/edit: the box still takes a key: passes without the change: proves nothing about it'
hasnt "a row the change did not touch is not judged" "$out" 'pagetest/edit: the box takes a key'
is "the branch's check ran once on the base's page files, off the lanes; then on the branch's, and no area ran" \
  "$(grep page-test "$RUNS" | sed "s|_prove-[0-9]*|_prove-N|")" "page-test edit in $w on $r/.claude/worktrees/_prove-N/internal/gui/assets
page-test --lanes 8 --failed-again edit in $w"
prove --lanes 2 --allow-unproven 'pagetest/edit: the box still=pins the key before the box moves'
is "let through by the start of its name, on the lanes asked for: exit 0" "$rc" 0
has "(the lanes)" "$(tail -1 "$RUNS")" 'page-test --lanes 2 --failed-again edit'

new_repo
echo 'box kept wide' >"$w/internal/gui/assets/edit.js"
commit
prove
is "a page file changed and no check: exit 0" "$rc" 0
is "the check of the file's name ran on the base's page files and on the branch's, and no area" \
  "$(grep page-test "$RUNS" | sed "s|_prove-[0-9]*|_prove-N|")" "page-test edit in $w on $r/.claude/worktrees/_prove-N/internal/gui/assets
page-test --lanes 8 --failed-again edit in $w"
has "a check the change did not touch is no test of it" "$out" 'no test is new or changed'
prove --area side
has "--area adds a whole area on the branch" "$(tail -1 "$RUNS")" "page-test --lanes 8 --failed-again --area side edit in $w"

new_repo
echo 'box kept more' >"$w/internal/gui/assets/edit.js"
python3 - "$w/tools/pagetest/edit.mjs" <<'EOF'
import sys
s = open(sys.argv[1]).read()
open(sys.argv[1], "w").write(s.replace("its text is kept`, has('kept')", "its text is kept and more`, has('more')"))
EOF
commit
prove
has "an edited row whose name is built from a value" "$out" '  proved    pagetest/edit: row 7: its text is kept and more: fails on main, passes on the branch'

new_repo
echo 'box kept menu' >"$w/internal/gui/assets/edit.js"
printf "open('menu');\ncheck('the menu opens', has('menu'));\n" >"$w/tools/pagetest/menu.mjs"
printf '[box] the reply box\nedit\nmenu\n\n[side] the sidebar\nrows\n' >"$w/tools/page-test-areas.txt"
prove
has "a new check that stops on the base before its row" "$out" '  proved    pagetest/menu: the menu opens: its check stops before it on main, passes on the branch'

new_repo
echo 'box kept menu' >"$w/internal/gui/assets/edit.js"
printf "check('the box is there before the menu', has('box'));\nopen('menu');\ncheck('the menu opens over the box', has('menu'));\n" >>"$w/tools/pagetest/edit.mjs"
commit
prove
is "a new row that passes on the base before its check stops there, and one after: exit 1" "$rc" 1
has "the row before proves nothing" "$out" '  UNPROVEN  pagetest/edit: the box is there before the menu: passes without the change: proves nothing about it'
has "the row after is proved" "$out" '  proved    pagetest/edit: the menu opens over the box: its check stops before it on main, passes on the branch'

new_repo
echo 'box kept' >"$w/internal/gui/assets/edit.js"
python3 - "$w/tools/pagetest/edit.mjs" <<'EOF'
import sys
s = open(sys.argv[1]).read()
open(sys.argv[1], "w").write(s.replace("open('box');", "open('box');\nopen('kept');"))
EOF
git -C "$w" add -A
feat=$(git -C "$r" rev-parse feat)
prove
is "a check edited in its steps only, which passes on the base: exit 1" "$rc" 1
has "the check as a whole proves nothing" "$out" '  UNPROVEN  pagetest/edit: passes without the change: proves nothing about it'

new_repo
echo 'rowname wide' >"$w/internal/gui/assets/page.js"
commit
prove
is "a page file no check is named for: refused, exit 2" "$rc" 2
has "it names the file and both ways out" "$out" "prove: the change touches page files no check is named for (page.js): name the checks that cover them, as in tools/prove.py --check NAME (each runs on main's page files and on the branch's), or run a whole area of tools/page-test-areas.txt, as in --area box. The areas are box, side."
is "and nothing ran" "$(cat "$RUNS")" ''
prove --area side
is "with an area: exit 0" "$rc" 0
is "the area's checks ran on the branch, and nothing on the base's page files" "$(cat "$RUNS" | grep page-test)" "page-test --lanes 8 --failed-again --area side in $w"
: >"$RUNS"
prove --check rows
is "with the check that covers it: exit 0" "$rc" 0
is "that check ran on the base's page files and on the branch's" \
  "$(grep page-test "$RUNS" | sed "s|_prove-[0-9]*|_prove-N|")" "page-test rows in $w on $r/.claude/worktrees/_prove-N/internal/gui/assets
page-test --lanes 8 --failed-again rows in $w"
prove --check nope
is "a check that is not one: refused, exit 2" "$rc" 2
has "it says where checks are" "$out" 'prove: --check nope: no such page check (tools/pagetest/nope.mjs)'

new_repo
printf "check('a row shows its place', has('rowplace'));\n" >>"$r/tools/pagetest/rows.mjs"
git -C "$r" commit -q -am "a row that fails on main"
base=$(git -C "$r" rev-parse main)
git -C "$w" reset -q --hard main
echo 'rowname rowplace' >"$w/internal/gui/assets/page.js"
commit
prove --check rows
is "a row main already fails, which the page file's change makes pass: exit 0" "$rc" 0
has "it is listed as proved, though the check is not the change's" "$out" '  proved    pagetest/rows: a row shows its place: fails on main, passes on the branch'
hasnt "its other rows are not judged" "$out" 'a row shows its name'
prove --area top
is "an area that is not one: refused, exit 2" "$rc" 2
has "it lists the areas" "$out" '--area top: no such area in tools/page-test-areas.txt: the areas are box, side'

echo "a tool's change"
new_repo
echo 'works faster' >"$w/tools/thing.sh"
printf '#!/bin/sh\necho "thing-test as ${SLK_ROLE:-nobody} in $(pwd -P)" >>"$RUNS"\ngrep -q faster tools/thing.sh\n' >"$w/tools/thing-test.sh"
commit
prove
is "a tool's test that fails on the base's tool: exit 0" "$rc" 0
has "the table names its command" "$out" '  proved    tools/thing-test.sh: fails on main, passes on the branch'
is "it ran on the base in the agent role, then in the tools' tests" "$(grep thing-test "$RUNS" | sed "s|_prove-[0-9]*|_prove-N|")" "thing-test as agent in $r/.claude/worktrees/_prove-N
thing-test as agent in $w"

echo "a check that fails"
new_repo
echo '// new' >>"$w/pkg/code.go"
echo 'package pkg' >"$w/pkg/leak.go"
go_test TestNew 'want("new")'
commit
prove
is "every test proved and the fork boundary broken: exit 1" "$rc" 1
has "the table has the check's own words" "$out" '  FAIL      python3 tools/fork-boundary.py (Ns): pkg/leak.go: func Leak is a fork declaration in an upstream file. Move it to pkg/leak_fork.go.'

echo "what it refuses"
new_repo
feat=$base
prove
is "a tree that holds nothing main does not: exit 2" "$rc" 2
has "it says there is no change" "$out" 'prove: this tree holds nothing that main does not: there is no change to prove'
prove nowhere
is "a base git does not know: exit 2" "$rc" 2
has "it says what to name" "$out" 'prove: git finds no commit this tree shares with nowhere: name the branch this one was cut from, as in tools/prove.py main'
prove --fast
is "an option it does not have: exit 2" "$rc" 2
has "it names the option" "$out" 'prove: unknown option --fast (see --help)'
prove --help
is "--help: exit 0" "$rc" 0
has "it prints the header" "$out" 'tools/prove.py [BASE]            BASE is main by default'

echo "what a stopped run leaves"
new_repo
echo '// new' >>"$w/pkg/code.go"
go_test TestNew 'want("new")'
commit
export GO_HANGS=$tmp/go-pid
"$w/tools/prove.py" >"$tmp/stopped.out" 2>&1 &
pid=$!
for _ in $(seq 100); do [ -s "$GO_HANGS" ] && break || sleep 0.1; done
scratch=$(ls "$r/.claude/worktrees" | grep '^_prove-')
is "while the base's tests run, the scratch tree is there" "$scratch" "_prove-$pid"
kill -TERM "$pid"
wait "$pid"
rc=$?
unset GO_HANGS
said "$(cat "$tmp/stopped.out")"
is "killed there: exit 130" "$rc" 130
has "it says nothing is proved" "$(cat "$tmp/stopped.out")" 'prove: stopped before the end: nothing is proved. The scratch tree is removed'
is "the scratch tree is gone, and git lists no worktree for it" "$(ls "$r/.claude/worktrees") $(git -C "$r" worktree list | wc -l | tr -d ' ')" 'feat 2'
is "the go it had started is gone" "$(kill -0 "$(cat "$tmp/go-pid")" 2>&1 | grep -c 'No such process')" 1

# A run killed outright removes nothing: the pid here is one no process has.
git -C "$r" worktree add -q --detach "$r/.claude/worktrees/_prove-99999999" main
prove
is "a scratch tree a killed run left is removed by the next run" "$rc $(ls "$r/.claude/worktrees")" '0 feat'

echo "every run above"
is "left no scratch tree and no worktree, and moved neither the main checkout nor a branch" "$left" ''
if git -C "$here" rev-parse -q --verify refs/heads/main >/dev/null 2>&1; then
  is "nothing in this repo's reflog was written by this test" "$(git -C "$here" reflog show --format=%ge | grep -c "$GIT_COMMITTER_EMAIL")" 0
fi

echo
if [ "$failed" -gt 0 ]; then
  echo "prove-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "prove-test: all $checks checks passed"

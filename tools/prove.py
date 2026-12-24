#!/usr/bin/env python3
# Proves a change, in one command, from the branch's worktree: each test
# the branch adds or changes fails on the base's code and passes on the
# branch's, and the checks the change calls for pass. Prints a table to
# paste into a landing report. Exit 0 only when every such test failed
# first and passes after, and every check passed.
#
#   tools/prove.py [BASE]            BASE is main by default
#   --allow-unproven NAME=REASON     let through a test that does not fail
#                                    on BASE, as one that pins what the
#                                    code already did before a refactor
#                                    moves it. NAME is the test's name in
#                                    the table, or the start of it. The
#                                    table says so, with REASON.
#   --check NAME                     a page check that covers a changed
#                                    page file no check is named for
#   --area NAME                      also run a whole area of
#                                    tools/page-test-areas.txt, here only
#   --lanes N                        lanes for the page checks (8)
#
# The change is what this tree holds that the commit it shares with BASE
# does not, committed or not. Its tests are the Go test functions the
# change adds or edits, the page checks' rows (tools/pagetest) whose
# naming line it adds or edits, and the tools tests it touches. They run
# on a scratch tree, BASE's files with the change's test files on top,
# and then here; a page check runs from this tree on the scratch tree's
# page files (PAGE_TEST_ASSETS), so BASE's code is, for it, BASE's
# internal/gui/assets. A test that cannot build on BASE because it names
# something new counts as failing there, and so does a row its check
# stops before.
#
# The checks, each only when the change calls for it: the tools' tests of
# the tools it touches, the fork boundary, the Go tests of the packages it
# touches (and of internal/repocheck, which reads the whole repo), and,
# for a change to the page or its checks, static and the check of each
# changed page file's name (edit.js: edit). Such a check, and one --check
# names, runs on BASE's page files too: a row of it that fails there and
# passes here is listed as proved, and no other row of it is judged. A
# page file no check is named for is refused until --check or --area
# covers it. No area runs unless asked: one takes from minutes to hours.
#
# The scratch tree is a worktree under the main checkout's
# .claude/worktrees, where tools/go.sh runs go in the shared backend. It
# is removed at the end, also on Ctrl+C or a kill, and one a killed run
# left is removed by the next run. Nothing here commits, pushes, or
# writes in this tree or in the main checkout's files.
#
# Exit status: 0 proved; 1 a test is not proved or a check failed; 2
# refused, nothing ran.
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

for var in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR"):
    os.environ.pop(var, None)

REPO = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ASSETS = "internal/gui/assets/"
PAGETEST = "tools/pagetest/"
AREAS = "tools/page-test-areas.txt"
# Measured: docs/fork.md, "Running the page checks at once".
LANES = "8"


def refuse(msg):
    print(f"prove: {msg}", file=sys.stderr)
    sys.exit(2)


def git(*args, cwd=REPO):
    return subprocess.run(("git",) + args, cwd=cwd, check=True, capture_output=True, text=True).stdout


def usage():
    lines = open(__file__).read().split("\n")[1:]
    return "\n".join(l[2:] for l in lines[: lines.index("import os")])


# ---------- what was asked ----------
base, allow, areas_given, checks_given, lanes = "main", {}, [], [], LANES
argv = sys.argv[1:]
while argv:
    a = argv.pop(0)
    if a in ("-h", "--help"):
        print(usage())
        sys.exit(0)
    elif a in ("--allow-unproven", "--area", "--check", "--lanes"):
        if not argv:
            refuse(f"{a} needs a value (see --help)")
        v = argv.pop(0)
        if a == "--area":
            areas_given.append(v)
        elif a == "--check":
            checks_given.append(v)
        elif a == "--lanes":
            lanes = v
        else:
            name, _, reason = v.partition("=")
            if not name.strip() or not reason.strip():
                refuse(f"--allow-unproven {v}: give the test and why it need not fail first, as NAME=REASON")
            allow[name.strip()] = reason.strip()
    elif a.startswith("-"):
        refuse(f"unknown option {a} (see --help)")
    else:
        base = a

# ---------- what the change is ----------
try:
    start = git("merge-base", base, "HEAD").strip()
except subprocess.CalledProcessError:
    refuse(f"git finds no commit this tree shares with {base}: name the branch this one was cut from, as in tools/prove.py main")
changed = {}  # path -> A, M or D
for line in git("diff", "--name-status", "--no-renames", start).splitlines():
    status, path = line.split("\t", 1)
    changed[path] = status
for path in git("ls-files", "--others", "--exclude-standard").splitlines():
    changed[path] = "A"
if not changed:
    refuse(f"this tree holds nothing that {base} does not: there is no change to prove")
here = lambda p: os.path.join(REPO, p)
kept = sorted(p for p, s in changed.items() if s != "D")


def added(path):
    """The lines of path the change adds or edits: their numbers and their text."""
    lines = open(here(path), errors="replace").read().split("\n")
    if changed[path] == "A":
        return set(range(1, len(lines) + 1)), lines
    nums = set()
    for m in re.finditer(r"^@@ -\S+ \+(\d+)(?:,(\d+))? @@", git("diff", "-U0", "--no-renames", start, "--", path), re.M):
        at, count = int(m.group(1)), int(m.group(2) or 1)
        # A hunk that only removes lines sits after line `at`.
        nums.update(range(at, at + count) if count else [max(at, 1)])
    return nums, [lines[n - 1] for n in sorted(nums) if n <= len(lines)]


# The tools' tests, as tools/tools-test.sh lists its suites: a suite is
# changed when the change touches a test file its command names.
suites, tools_tests = {}, set()  # command -> suite name; the test files
if os.path.exists(here("tools/tools-test.sh")):
    listed = subprocess.run(["tools/tools-test.sh", "--list"], cwd=REPO, capture_output=True, text=True).stdout
    for row in listed.splitlines():
        sname, cmd = row.split("\t")[:2]
        words = cmd.split()
        folder = words[words.index("-s") + 1] + "/" if "discover" in words and "-s" in words else None
        for p in changed:
            if p in words or (folder and p.startswith(folder) and os.path.basename(p).startswith("test_")):
                tools_tests.add(p)
                if changed[p] != "D":
                    suites[cmd] = sname

# The files that go on top of BASE's: tests, and what only tests read.
is_test = lambda p: p.endswith("_test.go") or "/testdata/" in "/" + p or p.startswith(PAGETEST) or p in tools_tests
notes = []

# Go: the test functions with a line the change adds or edits. gofmt puts
# a function's closing brace alone at the start of a line.
go_tests = {}  # package folder -> names
for p in kept:
    if not p.endswith("_test.go"):
        continue
    nums, _ = added(p)
    names, name, outside = go_tests.setdefault(os.path.dirname(p), []), None, False
    for n, line in enumerate(open(here(p), errors="replace").read().split("\n"), 1):
        m = re.match(r"func ((?:Test|Fuzz|Example)\w*)\(", line)
        if m:
            name = m.group(1)
        elif line == "}":
            name = None
        if n not in nums:
            continue
        if name and name not in names:
            names.append(name)
        outside = outside or not (name or line in ("", "}") or line.startswith("//"))
    if outside and changed[p] == "M":
        notes.append(f"{p}: lines changed outside a test function (a helper, shared data): no test is named for them")
go_tests = {pkg: names for pkg, names in go_tests.items() if names}

# The page checks the change adds or edits; their rows are known once run.
page_checks = [p[len(PAGETEST):-4] for p in kept
               if p.startswith(PAGETEST) and p.endswith(".mjs") and "/" not in p[len(PAGETEST):] and p not in (PAGETEST + "lib.mjs", PAGETEST + "slots.mjs")]
for p in kept:
    if p.startswith(PAGETEST) and p not in [f"{PAGETEST}{c}.mjs" for c in page_checks]:
        notes.append(f"{p}: a file the page checks read, not a check: the checks that reach it are not run for it (node tools/page-test-lists.mjs --reaches {p})")

# The areas --area may name.
areas = {}  # name -> checks
if os.path.exists(here(AREAS)):
    at = None
    for line in open(here(AREAS)).read().split("\n"):
        line = line.strip()
        m = re.match(r"\[([a-z-]+)\]", line)
        if m:
            at = areas.setdefault(m.group(1), [])
        elif line and not line.startswith("#") and at is not None:
            at.append(line)
for a in areas_given:
    if a not in areas:
        refuse(f"--area {a}: no such area in {AREAS}: the areas are {', '.join(areas)}")
is_check = lambda c: c not in ("lib", "slots") and os.path.exists(here(f"{PAGETEST}{c}.mjs"))
for c in checks_given:
    if not is_check(c):
        refuse(f"--check {c}: no such page check ({PAGETEST}{c}.mjs)")
# The checks that cover the page files the change touches and are not its
# own: for each file the check of its name, and the ones --check names.
page_covers, unplaced = [], []
for p in sorted(changed):
    if not p.startswith(ASSETS):
        continue
    c = os.path.basename(p).rsplit(".", 1)[0]
    if is_check(c):
        page_covers.append(c)
    else:
        unplaced.append(os.path.basename(p))
if unplaced and not (checks_given or areas_given):
    refuse(f"the change touches page files no check is named for ({', '.join(unplaced)}): name the checks that cover them, "
           f"as in tools/prove.py --check NAME (each runs on {base}'s page files and on the branch's), or run a whole area "
           f"of {AREAS}, as in --area {next(iter(areas), 'NAME')}. The areas are {', '.join(areas)}.")
page_covers = [c for c in dict.fromkeys(page_covers + checks_given) if c not in page_checks]
page_run = page_checks + page_covers

# The Go packages the change touches: the folder of a changed .go file,
# and for any other changed file the nearest folder above it that holds
# Go (a file a package embeds or its tests read).
packages = []
has_go = lambda d: os.path.isdir(here(d)) and any(f.endswith(".go") for f in os.listdir(here(d)))
for p in sorted(changed):
    d = os.path.dirname(p)
    while d and not has_go(d) and not p.endswith(".go"):
        d = os.path.dirname(d)
    if d and has_go(d) and d not in packages:
        packages.append(d)
if os.path.isdir(here("internal/repocheck")) and "internal/repocheck" not in packages:
    packages.append("internal/repocheck")

# ---------- running ----------
logs = tempfile.mkdtemp(prefix="slk-prove.")
common = os.path.realpath(os.path.join(REPO, git("rev-parse", "--git-common-dir").strip()))
worktrees = os.path.join(os.path.dirname(common), ".claude", "worktrees")
scratch = os.path.join(worktrees, f"_prove-{os.getpid()}")
child = None
runs = 0


def run(cmd, cwd, env=None):
    """Runs cmd in cwd; returns its exit status, its output and its seconds."""
    global child, runs
    runs += 1
    log = os.path.join(logs, f"{runs:02d}-{'base' if os.path.exists(scratch) else 'branch'}.log")
    t = time.time()
    with open(log, "w") as out:
        out.write(f"$ {' '.join(cmd)}   (in {cwd})\n")
        out.flush()
        # A session of its own, so that stopping it stops what it started.
        child = subprocess.Popen(cmd, cwd=cwd, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT,
                                 env={**os.environ, **(env or {})}, start_new_session=True)
        rc = child.wait()
        child = None
    return rc, open(log, errors="replace").read().split("\n", 1)[1], round(time.time() - t)


def remove_scratch(path):
    subprocess.run(["git", "worktree", "remove", "--force", path], cwd=REPO, capture_output=True)
    shutil.rmtree(path, ignore_errors=True)
    subprocess.run(["git", "worktree", "prune"], cwd=REPO, capture_output=True)


def cleanup():
    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, signal.SIG_IGN)
    if child is not None:
        try:
            os.killpg(child.pid, signal.SIGTERM)
            child.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    if os.path.exists(scratch):
        remove_scratch(scratch)


def stopped(signum, _frame):
    raise KeyboardInterrupt


for sig in (signal.SIGTERM, signal.SIGHUP):
    signal.signal(sig, stopped)


def go_results(out):
    return {m.group(2): m.group(1).lower() for m in re.finditer(r"^--- (PASS|FAIL|SKIP): (\S+)", out, re.M)}


def page_rows(shots, check):
    """A check's rows on the branch, from the lanes' log of its last run."""
    log = os.path.join(shots, f"{check}.alone.log")
    if not os.path.exists(log):
        log = os.path.join(shots, f"{check}.log")
    text = open(log, errors="replace").read() if os.path.exists(log) else ""
    return {m.group(2).split("  ")[0]: m.group(1).lower() for m in re.finditer(r"^(PASS|FAIL)\s+(.*)$", text, re.M)}


def page_base_rows(out, check):
    """A check's rows on BASE's page, and whether it ran to its end, from what
    tools/page-test.sh prints of checks run one after another under
    PAGE_TEST_ROWS: each row and ERROR line behind the check's name, then
    its tally."""
    c = re.escape(check)
    rows = {m.group(2).split("  ")[0]: m.group(1).lower() for m in re.finditer(rf"^{c}: (PASS|FAIL)\s+(.*)$", out, re.M)}
    return rows, bool(re.search(rf"^{c}\s+\d+ passed, \d+ failed$", out, re.M)) and not re.search(rf"^{c}: ERROR", out, re.M)


def names_in(lines):
    """The strings the lines hold, each as a pattern a row's name may match."""
    out = []
    for line in lines:
        if line.strip().startswith("//"):
            continue
        i = 0
        while i < len(line):
            q = line[i]
            i += 1
            if q not in "'\"`":
                continue
            pattern, fixed = "", 0
            while i < len(line) and line[i] != q:
                if line[i] == "\\" and i + 1 < len(line):
                    i += 1
                elif q == "`" and line.startswith("${", i):
                    depth, i = 1, i + 2
                    while i < len(line) and depth:
                        depth += {"{": 1, "}": -1}.get(line[i], 0)
                        i += 1
                    pattern += ".*"
                    continue
                pattern += re.escape(line[i])
                fixed += 1
                i += 1
            i += 1
            if fixed >= 8:
                out.append(re.compile(pattern))
    return out


tests = []  # [name, on the base, on the branch]
checks = []  # [command, passed, result line, seconds]
t0 = time.time()
base_secs = 0
try:
    # A scratch tree a killed run left: its process is gone.
    for d in os.listdir(worktrees) if os.path.isdir(worktrees) else []:
        m = re.fullmatch(r"_prove-(\d+)", d)
        if not m:
            continue
        try:
            os.kill(int(m.group(1)), 0)
        except ProcessLookupError:
            remove_scratch(os.path.join(worktrees, d))
        except PermissionError:
            pass

    # ---------- failing first: BASE's files with the change's tests ----------
    go_base, page_base, tools_base = {}, "", {}
    if go_tests or page_run or suites:
        git("worktree", "add", "--detach", "-q", scratch, start)
        for p, status in changed.items():
            if not is_test(p):
                continue
            if status == "D":
                if os.path.lexists(os.path.join(scratch, p)):
                    os.remove(os.path.join(scratch, p))
            else:
                os.makedirs(os.path.dirname(os.path.join(scratch, p)), exist_ok=True)
                shutil.copy2(here(p), os.path.join(scratch, p), follow_symlinks=False)
        for pkg, names in go_tests.items():
            go_test = lambda which: run(["tools/go.sh", "test", "-count=1", "-v", "-run", f"^({'|'.join(which)})$", f"./{pkg}"], scratch)[1]
            out = go_test(names)
            got = go_results(out)
            for name in names:
                if name not in got and re.search(r"\[(build|setup) failed\]", out):
                    got[name] = "nobuild"
                elif name not in got:
                    # A panic in a test before it ended the run: alone.
                    got[name] = go_results(go_test([name])).get(name, "none")
                go_base[f"{pkg}.{name}"] = got[name]
        if page_run:
            # One after another, each once, off the lanes: here a failure is
            # what is looked for.
            page_base = run(["tools/page-test.sh"] + page_run, REPO,
                            {"PAGE_TEST_ASSETS": os.path.join(scratch, ASSETS.rstrip("/")), "PAGE_TEST_ROWS": "1"})[1]
        for cmd in suites:
            # As tools/tools-test.sh runs a suite: in the agent role.
            tools_base[cmd] = "fail" if run(cmd.split(), scratch, {"SLK_ROLE": "agent"})[0] else "pass"
        remove_scratch(scratch)
        base_secs = round(time.time() - t0)

    # ---------- passing after, and the checks ----------
    def check(cmd, env=None):
        rc, out, secs = run(cmd, REPO, env)
        last = [l.strip() for l in out.split("\n") if l.strip() and not l.startswith("Santa host")]
        checks.append([" ".join(cmd), rc == 0, re.sub(r"\s+", " ", last[-1])[:150] if last else "", secs])
        return out

    if os.path.exists(here("tools/tools-test.sh")):
        out = check(["tools/tools-test.sh", "--changed", base])
        for cmd, sname in suites.items():
            m = re.search(rf"^tools-test: (ok|FAIL)\s+{re.escape(sname)}\s", out, re.M)
            tests.append([cmd, tools_base[cmd], {"ok": "pass", "FAIL": "fail"}[m.group(1)] if m else "none"])
    if os.path.exists(here("tools/fork-boundary.py")):
        check(["python3", "tools/fork-boundary.py"])
    for pkg in packages:
        got = go_results(check(["tools/go.sh", "test", "-count=1", "-v", f"./{pkg}"]))
        tests += [[f"{pkg}.{name}", go_base[f"{pkg}.{name}"], got.get(name, "none")] for name in go_tests.get(pkg, [])]
    page_static = ["static"] if is_check("static") and "static" not in page_run else []
    if page_run or areas_given:
        shots = os.path.join(logs, "page-branch")
        # --failed-again: here every check is to pass, so one that fails on
        # the lanes and passes alone failed on the machine's load.
        check(["tools/page-test.sh", "--lanes", lanes, "--failed-again"] + [w for a in areas_given for w in ("--area", a)] + page_static + page_run,
              {"PAGE_TEST_SHOTS": shots})
        for c in page_covers:
            was, now = page_base_rows(page_base, c)[0], page_rows(shots, c)
            tests += [[f"pagetest/{c}: {r}", "fail", "pass"] for r in was if was[r] == "fail" and now.get(r) == "pass"]
        for c in page_checks:
            was, ended = page_base_rows(page_base, c)
            now = page_rows(shots, c)
            patterns = names_in(added(f"{PAGETEST}{c}.mjs")[1])
            rows = [r for r in dict.fromkeys(list(now) + list(was))
                    if changed[f"{PAGETEST}{c}.mjs"] == "A" or any(p.fullmatch(r) for p in patterns)]
            for r in rows:
                tests.append([f"pagetest/{c}: {r}", was.get(r, "absent" if ended else "stops"), now.get(r, "none")])
            if not rows:
                # The change is in the check's own steps, with no row's
                # naming line touched: the check as a whole.
                tests.append([f"pagetest/{c}", "pass" if ended and "fail" not in was.values() else "fail",
                              "fail" if "fail" in now.values() or not now else "pass"])
except KeyboardInterrupt:
    cleanup()
    print(f"prove: stopped before the end: nothing is proved. The scratch tree is removed; the output so far: {logs}", file=sys.stderr)
    sys.exit(130)
finally:
    cleanup()

# ---------- the table ----------
ON_BASE = {
    "fail": f"fails on {base}", "nobuild": f"does not build on {base}", "stops": f"its check stops before it on {base}",
    "pass": "passes without the change: proves nothing about it", "skip": f"is skipped on {base}",
    "none": f"gave no result on {base}", "absent": f"does not run on {base}, where its check ends without it",
}
ON_BRANCH = {"pass": "passes on the branch", "fail": "FAILS on the branch", "skip": "is skipped on the branch", "none": "gave no result on the branch"}
head = git("rev-parse", "--abbrev-ref", "HEAD").strip()
print(f"prove: {head} against {base} (they part at {start[:8]}): {len(changed)} files differ")
proved = unproven = 0
used = set()
for name, was, now in tests:
    fails_first = was in ("fail", "nobuild", "stops")
    let = next((a for a in allow if name.startswith(a)), None) if not fails_first else None
    used.add(let)
    if now == "pass" and fails_first:
        proved += 1
        print(f"  proved    {name}: {ON_BASE[was]}, {ON_BRANCH[now]}")
    elif now == "pass" and let:
        print(f"  allowed   {name}: {ON_BASE[was].split(':')[0]}, {ON_BRANCH[now]}; let through: {allow[let]}")
    else:
        unproven += 1
        print(f"  UNPROVEN  {name}: {ON_BASE[was]}; {ON_BRANCH[now]}")
for a in allow:
    if a not in used:
        unproven += 1
        print(f"  UNPROVEN  --allow-unproven {a}: no test of this change that needs it has that name; the names are the ones above")
if not tests:
    print("  no test is new or changed: nothing here shows what the change does, only that the checks pass")
for note in notes:
    print(f"  note      {note}")
failed = 0
for cmd, passed, last, secs in checks:
    failed += not passed
    print(f"  {'ok       ' if passed else 'FAIL     '} {cmd} ({secs}s){': ' + last if last else ''}")
total = round(time.time() - t0)
print(f"prove: {proved} of {len(tests)} new or changed tests proved{f', {unproven} NOT' if unproven else ''}; "
      f"{len(checks) - failed} of {len(checks)} checks passed ({total}s: {base_secs}s on {base}'s code, {total - base_secs}s on the branch)")
if unproven or failed:
    print(f"prove: NOT proved. Every command's output: {logs}")
    sys.exit(1)
shutil.rmtree(logs, ignore_errors=True)

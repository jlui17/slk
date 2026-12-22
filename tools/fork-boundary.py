#!/usr/bin/env python3
"""The boundary between this fork and upstream, as a file a check holds true.

tools/fork-boundary.tsv has one row per thing the fork does in a file
upstream owns. A file is upstream's when its path exists at the upstream
base: the merge base of HEAD and upstream/main. Every other file is the
fork's own and is not listed; it cannot conflict with an upstream merge.

  tools/fork-boundary.py           check the working tree against the file
  tools/fork-boundary.py --write   regenerate the file from the working tree

Columns, tab-separated: path, class, where, what, why, test. The first four
are generated. `why` and `test` are written by hand and kept by --write;
`test` names the Go test that holds the fork's behaviour and must exist.

Classes, for a Go file the fork modifies (`where` is the declaration the
change is in):
  hook     a line the fork added that names a fork symbol: one declared in
           a fork-only file, or a fork declaration listed as `decl`. `what`
           is the symbol, with ` xN` when the declaration names it N times.
  member   a line the fork added to a struct or interface upstream declares.
  arm      a `case` or `default` line the fork added.
  inplace  the fork removed or rewrote upstream's lines in this declaration,
           or added lines that are not a hook, a member or an arm.
  removed  a declaration of upstream's that the fork took out of the file.
  decl     a declaration the fork added to the file. The layout rule says
           these go in a fork-only file, so the rows are the breaches the
           first write found: --write drops a row when the breach is fixed
           and refuses to add one.
For any file:
  changed  the file differs from upstream and no class above applies (not
           Go, or only comments, imports or white space differ).
  deleted  the fork deleted the file.

The check regenerates the rows and fails on every difference, so the file
is the boundary: an upstream file the fork changes that is not listed, a
hook a merge dropped, a new fork declaration in an upstream file, a row
that is no longer true. A row --write adds as inplace, removed, changed or
deleted gets `?` for its why, and the check fails until a person replaces
it with the reason; the rows of the first write keep an empty why.

After an upstream merge the base moves. Run the check first: it lists what
the merge changed against the rows written before it, and a hook listed
and gone is a hook the merge dropped. Put back what was lost, then --write;
the diff of the .tsv is what a person reviews.

Go is read by its tokens, not type-checked, so a hook is recognised by
name: an unqualified name the fork declares in the same directory;
`pkg.Name` where a fork-only file in a directory called pkg declares Name;
or `.name` where the fork declares a method of that name and upstream
declares no function, method or member of it (in the same directory for an
unexported name, anywhere for an exported one). What a test file declares
counts in test files only. A hook these rules cannot recognise is listed as
`inplace`.

Exit status: 0 the tree matches the file; 1 it does not; 2 the upstream
base cannot be worked out (upstream/main is not fetched and the file's base
row is missing or not in this clone).
"""
import argparse
import os
import re
import subprocess
import sys
from collections import Counter, defaultdict

MANIFEST = "tools/fork-boundary.tsv"
UPSTREAM_REF = "upstream/main"
UPSTREAM_URL = "https://github.com/gammons/slk.git"
ME = "tools/fork-boundary.py"

CLASSES = ["base", "hook", "member", "arm", "inplace", "removed", "decl", "changed", "deleted"]
# The classes in which the fork alters what upstream wrote: a row --write
# adds in one of them is written with ASK for its why.
NEEDS_WHY = ("inplace", "removed", "changed", "deleted")
ASK = "?"

HEADER = """\
# The boundary between this fork and upstream: every file upstream owns that
# the fork changes, and what the fork does there. Generated and checked by
# tools/fork-boundary.py (its header says what each class means); the `why`
# and `test` columns are written by hand. After a change to an upstream file
# or an upstream merge: tools/fork-boundary.py --write, and review this
# file's diff.
# path\tclass\twhere\twhat\twhy\ttest
"""


class Unknown(Exception):
    """The upstream base cannot be worked out."""


def git(*args, ok=(0,)):
    p = subprocess.run(["git", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if p.returncode not in ok:
        raise RuntimeError("git %s: %s" % (" ".join(args), p.stderr.decode().strip()))
    return p.returncode, p.stdout.decode("utf-8", "replace")


# ---------------------------------------------------------------- Go, by token

TOKEN = re.compile(
    r"""
    (?P<skip>[ \t\r\n]+ | //[^\n]* | /\*.*?\*/)
  | (?P<lit>`[^`]*` | "(?:\\.|[^"\\\n])*" | '(?:\\.|[^'\\\n])*' | [0-9][0-9A-Za-z_.]*)
  | (?P<id>[^\W\d]\w*)
  | (?P<op>.)
""",
    re.S | re.X,
)

DECL_KEYWORDS = {"func", "type", "var", "const", "import"}
# Keywords that do not end a statement when they end a line (Go's semicolon
# rule ends one after an identifier, a literal, `)`, `]`, `}` and four
# keywords; every other keyword continues onto the next line).
CONTINUING = {
    "case", "chan", "const", "default", "defer", "else", "for", "func", "go", "goto",
    "if", "import", "interface", "map", "package", "range", "select", "struct",
    "switch", "type", "var",
}
JUMPS = {"return", "continue", "break", "goto", "fallthrough"}
BLOCK_STARTS = {"if", "for", "switch", "select", "else", "func", "go", "defer", "case", "default"}
OPEN, CLOSE = "([{", ")]}"


class Decl:
    __slots__ = ("kind", "name", "start", "end", "members")

    def __init__(self, kind, name, start, end, members=False):
        self.kind, self.name, self.start, self.end, self.members = kind, name, start, end, members

    @property
    def identity(self):
        return "%s %s" % (self.kind, self.name)


class GoFile:
    """A Go source file's top-level declarations and its tokens by line."""

    def __init__(self, src):
        toks = []
        line = 1
        for m in TOKEN.finditer(src):
            kind = m.lastgroup
            text = m.group()
            if kind != "skip":
                toks.append((kind, text, line))
            line += text.count("\n")
        self.lines = defaultdict(list)
        for kind, text, ln in toks:
            self.lines[ln].append((kind, text))
        self.decls = []
        starts = []
        depth = 0
        for i, (kind, text, ln) in enumerate(toks):
            if depth == 0 and kind == "id" and text in DECL_KEYWORDS and (i == 0 or toks[i - 1][2] < ln):
                starts.append(i)
            if kind == "op":
                if text in OPEN:
                    depth += 1
                elif text in CLOSE and depth:
                    depth -= 1
        for n, s in enumerate(starts):
            e = starts[n + 1] if n + 1 < len(starts) else len(toks)
            self._declare(toks, s, e)
        self.decls.sort(key=lambda d: d.start)

    def _declare(self, toks, s, e):
        keyword = toks[s][1]
        first, last = toks[s][2], toks[e - 1][2]
        if keyword == "import":
            self.decls.append(Decl("import", "", first, last))
        elif keyword == "func":
            j = s + 1
            name = ""
            if j < e and toks[j][1] == "(":
                close = matching(toks, j, e)
                recv = ""
                for kind, text, _ in toks[j + 1:close]:
                    if text == "[":
                        break
                    if kind == "id":
                        recv = text
                if close + 1 < e:
                    name = "%s.%s" % (recv, toks[close + 1][1])
            elif j < e:
                name = toks[j][1]
            self.decls.append(Decl("func", name, first, last))
        elif s + 1 < e and toks[s + 1][1] == "(":
            close = matching(toks, s + 1, e)
            spec_starts = []
            depth = 0
            for i in range(s + 2, close):
                kind, text, ln = toks[i]
                if depth == 0 and (i == s + 2 or (toks[i - 1][2] < ln and ends_statement(toks[i - 1]))):
                    spec_starts.append(i)
                if kind == "op":
                    if text in OPEN:
                        depth += 1
                    elif text in CLOSE and depth:
                        depth -= 1
            for n, a in enumerate(spec_starts):
                b = spec_starts[n + 1] if n + 1 < len(spec_starts) else close
                self._spec(toks, keyword, a, b)
        else:
            self._spec(toks, keyword, s + 1, e, first)

    def _spec(self, toks, keyword, a, b, first=None):
        if a >= b:
            return
        first = toks[a][2] if first is None else first
        last = toks[b - 1][2]
        if keyword == "type":
            i = a + 1
            if i < b and toks[i][1] == "[":
                i = matching(toks, i, b) + 1
            if i < b and toks[i][1] == "=":
                i += 1
            members = i < b and toks[i][1] in ("struct", "interface")
            self.decls.append(Decl("type", toks[a][1], first, last, members))
            return
        i = a
        while i < b and toks[i][0] == "id":
            self.decls.append(Decl(keyword, toks[i][1], first, last))
            if i + 1 < b and toks[i + 1][1] == ",":
                i += 2
            else:
                break

    def enclosing(self, line):
        for d in self.decls:
            if d.start <= line <= d.end:
                return d
        return None

    def identities(self):
        return {d.identity for d in self.decls if d.kind != "import"}


def matching(toks, i, e):
    """The index of the bracket that closes the one at i (e - 1 if none)."""
    depth = 0
    for j in range(i, e):
        kind, text, _ = toks[j]
        if kind == "op":
            if text in OPEN:
                depth += 1
            elif text in CLOSE:
                depth -= 1
                if depth == 0:
                    return j
    return e - 1


def ends_statement(tok):
    kind, text, _ = tok
    if kind == "lit":
        return True
    if kind == "id":
        return text not in CONTINUING
    return text in CLOSE


# --------------------------------------------------------------- the two trees

def upstream_base(manifest_rows):
    """The commit the fork is measured against, and a notice when it is the
    manifest's recorded one because upstream/main is not fetched."""
    recorded = next((r[3] for r in manifest_rows if r[1] == "base"), "")
    rc, _ = git("rev-parse", "--verify", "--quiet", UPSTREAM_REF + "^{commit}", ok=(0, 1))
    fetch = "git remote add upstream %s; git fetch upstream main" % UPSTREAM_URL
    if rc == 0:
        rc, out = git("merge-base", "HEAD", UPSTREAM_REF, ok=(0, 1))
        if rc != 0:
            raise Unknown("HEAD and %s share no history." % UPSTREAM_REF)
        base = out.strip()
        if recorded and recorded != base and is_ancestor(base, recorded) and is_ancestor(recorded, "HEAD"):
            return recorded, recorded, (
                "%s here (%s) is older than the base %s records (%s), so an upstream merge landed that this "
                "clone has not fetched: checked against the recorded base. To confirm it: git fetch upstream main"
                % (UPSTREAM_REF, base[:12], MANIFEST, recorded[:12]))
        return base, recorded, ""
    if not recorded:
        raise Unknown("%s is not fetched and %s has no base row. Run: %s" % (UPSTREAM_REF, MANIFEST, fetch))
    if not is_ancestor(recorded, "HEAD"):
        raise Unknown(
            "%s is not fetched, and the base %s records (%s) is not in this clone's history "
            "(a shallow clone?). Run: git fetch --unshallow; %s" % (UPSTREAM_REF, MANIFEST, recorded[:12], fetch)
        )
    notice = (
        "%s is not fetched: checked against the base %s records (%s), which cannot be confirmed "
        "to be the latest upstream commit merged. To confirm: %s" % (UPSTREAM_REF, MANIFEST, recorded[:12], fetch)
    )
    return recorded, recorded, notice


def is_ancestor(commit, of):
    rc, _ = git("merge-base", "--is-ancestor", commit, of, ok=(0, 1, 128))
    return rc == 0


def base_blobs(base, paths):
    """The contents at the base of each path, in one git process."""
    if not paths:
        return {}
    p = subprocess.run(
        ["git", "cat-file", "--batch"],
        input="".join("%s:%s\n" % (base, path) for path in paths).encode(),
        stdout=subprocess.PIPE,
        check=True,
    )
    out, pos, blobs = p.stdout, 0, {}
    for path in paths:
        nl = out.index(b"\n", pos)
        size = int(out[pos:nl].split()[2])
        blobs[path] = out[nl + 1:nl + 1 + size].decode("utf-8", "replace")
        pos = nl + 1 + size + 1
    return blobs


def read(path):
    with open(path, encoding="utf-8", errors="replace") as f:
        return f.read()


def hunks_by_file(base, paths):
    """For each path, its hunks against the base as (old start, old count,
    new start, new count), white space ignored."""
    hunks = defaultdict(list)
    if not paths:
        return hunks
    _, out = git("-c", "core.quotepath=off", "diff", "-w", "-U0", "--no-renames", "--no-color",
                 "--no-ext-diff", base, "--", *paths)
    path = None
    for line in out.split("\n"):
        if line.startswith("+++ b/"):
            path = line[6:]
        elif line.startswith("@@ ") and path is not None:
            m = re.match(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@", line)
            hunks[path].append((int(m.group(1)), int(m.group(2) or 1), int(m.group(3)), int(m.group(4) or 1)))
        elif line.startswith("diff --git "):
            path = None
    return hunks


class ForkSymbols:
    """The names the fork declares, as far as a line's tokens can tell them
    from upstream's. A `.name` that upstream also gives a function, a method
    or a member is no hook: for an unexported name, upstream's in the same
    directory; for an exported one, upstream's anywhere."""

    def __init__(self):
        self.local = defaultdict(set)            # dir -> unqualified names
        self.exported = defaultdict(set)         # package name -> exported names
        self.methods = defaultdict(set)          # dir -> method names
        self.everywhere = set()                  # exported method names, any dir
        self.theirs_in = defaultdict(set)        # dir -> upstream's names
        self.theirs_exported = set()

    def add(self, path, decl, fork_only):
        directory = os.path.dirname(path)
        if decl.name == "_":
            return
        if "." in decl.name:
            name = decl.name.split(".", 1)[1]
            self.methods[directory].add(name)
            if name[:1].isupper():
                self.everywhere.add(name)
        else:
            self.local[directory].add(decl.name)
            if fork_only and decl.name[:1].isupper():
                self.exported[os.path.basename(directory)].add(decl.name)

    def add_upstream(self, path, gofile):
        names = set()
        for d in gofile.decls:
            if d.kind == "func":
                names.add(d.name.split(".")[-1])
            elif d.members:
                for line in range(d.start + 1, d.end + 1):
                    names.update(leading_names(gofile.lines.get(line, ())))
        self.theirs_in[os.path.dirname(path)] |= names
        self.theirs_exported |= {n for n in names if n[:1].isupper()}

    def named_on(self, directory, tokens):
        """The fork symbols a line's tokens name."""
        found = []
        for i, (kind, text) in enumerate(tokens):
            if kind != "id":
                continue
            if i == 0 or tokens[i - 1][1] != ".":
                if text in self.local[directory]:
                    found.append(text)
                continue
            qualifier = tokens[i - 2][1] if i >= 2 and tokens[i - 2][0] == "id" else ""
            if text in self.exported.get(qualifier, ()):
                found.append("%s.%s" % (qualifier, text))
            elif text in (self.theirs_exported if text[:1].isupper() else self.theirs_in[directory]):
                continue
            elif text in self.methods[directory] or text in self.everywhere:
                found.append("." + text)
        return found


def leading_names(tokens):
    """The names a member line starts with: `a, b int` gives a and b."""
    names = []
    for i in range(0, len(tokens), 2):
        if tokens[i][0] != "id":
            break
        names.append(tokens[i][1])
        if i + 1 >= len(tokens) or tokens[i + 1][1] != ",":
            break
    return names


def generate(base):
    """The rows the working tree gives: {(path, class, where, what): count}."""
    _, out = git("ls-tree", "-r", "--name-only", "-z", base)
    upstream_paths = set(out.split("\0")) - {""}
    _, out = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    present = [p for p in out.split("\0") if p and os.path.isfile(p)]

    rows = Counter()
    rows[(".", "base", "", base)] = 1
    modified = []
    _, out = git("diff", "--name-status", "--no-renames", "-z", base, "--")
    fields = out.split("\0")
    for status, path in zip(fields[0::2], fields[1::2]):
        if path not in upstream_paths:
            continue
        if not os.path.isfile(path):
            rows[(path, "deleted", "", "")] = 1
        elif path.endswith(".go"):
            modified.append(path)
        else:
            rows[(path, "changed", "", "")] = 1

    blobs = base_blobs(base, modified)
    old = {path: GoFile(blobs[path]) for path in modified}
    new = {path: GoFile(read(path)) for path in modified}

    # What a test file declares is a fork symbol to test files only.
    symbols, test_symbols = ForkSymbols(), ForkSymbols()
    test_symbols.theirs_in, test_symbols.theirs_exported = symbols.theirs_in, symbols.theirs_exported
    for path in present:
        if not path.endswith(".go"):
            continue
        tables = (test_symbols,) if path.endswith("_test.go") else (symbols, test_symbols)
        if path not in upstream_paths:
            for d in GoFile(read(path)).decls:
                if d.kind != "import":
                    for table in tables:
                        table.add(path, d, fork_only=True)
        elif path in new:
            symbols.add_upstream(path, old[path])
            theirs = old[path].identities()
            for d in new[path].decls:
                if d.kind != "import" and d.identity not in theirs:
                    for table in tables:
                        table.add(path, d, fork_only=False)
        else:
            symbols.add_upstream(path, GoFile(read(path)))

    hunks = hunks_by_file(base, modified)
    for path in modified:
        before = len(rows)
        classify(path, old[path], new[path], hunks[path],
                 test_symbols if path.endswith("_test.go") else symbols, rows)
        if len(rows) == before:
            rows[(path, "changed", "", "")] = 1
    return rows, upstream_paths


def classify(path, old, new, hunks, symbols, rows):
    directory = os.path.dirname(path)
    theirs, ours = old.identities(), new.identities()
    for identity in ours - theirs:
        rows[(path, "decl", "", identity)] = 1
    for identity in theirs - ours:
        rows[(path, "removed", "", identity)] = 1

    for old_start, old_count, new_start, new_count in hunks:
        for line in range(old_start, old_start + old_count):
            if not old.lines.get(line):
                continue
            d = old.enclosing(line)
            if d is None:
                rows[(path, "inplace", "", "")] = 1
            elif d.kind != "import" and d.identity in ours:
                rows[(path, "inplace", d.identity, "")] = 1

        # Brackets left open by the lines above, in this run of added lines:
        # "all" when every line inside belongs to the hook that opened it
        # (a call's arguments, a literal), "jumps" inside a block a hook line
        # opened (`if forkSays() {`), where only return, continue and break do.
        open_brackets = []
        for line in range(new_start, new_start + new_count):
            tokens = new.lines.get(line)
            if not tokens:
                continue
            d = new.enclosing(line)
            if d is not None and (d.kind == "import" or d.identity not in theirs):
                continue
            where = d.identity if d is not None else ""
            first = tokens[0][1]
            named = symbols.named_on(directory, tokens)
            inherited = open_brackets[-1] if open_brackets else None
            is_hook = bool(named) or inherited == "all" or (inherited == "jumps" and first in JUMPS)
            is_block = first in BLOCK_STARTS or any(t == "func" for _, t in tokens) or (
                first == "}" and len(tokens) > 1 and tokens[1][1] == "else")
            for kind, text in tokens:
                if kind != "op":
                    continue
                if text in OPEN:
                    if not is_hook:
                        open_brackets.append(None)
                    elif text == "{" and is_block:
                        open_brackets.append("jumps")
                    else:
                        open_brackets.append("all")
                elif text in CLOSE and open_brackets:
                    open_brackets.pop()
            if not any(kind != "op" for kind, _ in tokens):
                continue
            if d is not None and d.members and line > d.start:
                member = next((t for k, t in tokens if k == "id"), "")
                rows[(path, "member", where, member)] = 1
            elif first in ("case", "default"):
                rows[(path, "arm", where, go_text(tokens))] = 1
            elif named:
                for symbol in named:
                    rows[(path, "hook", where, symbol)] += 1
            elif not is_hook:
                rows[(path, "inplace", where, "")] = 1


def go_text(tokens):
    text = ""
    for kind, t in tokens:
        if text and kind != "op" and text[-1] not in ".(&*![":
            text += " "
        text += t
    return text.replace("\t", " ")


# ------------------------------------------------------------------ the file

def parse_manifest(path):
    """Rows as [path, class, where, what, why, test]; hooks keep their ` xN`."""
    rows = []
    if not os.path.isfile(path):
        return rows
    for number, line in enumerate(read(path).split("\n"), 1):
        if not line or line.startswith("#"):
            continue
        cols = line.split("\t")
        if len(cols) != 6 or cols[1] not in CLASSES:
            raise SystemExit("%s:%d: not a row (six tab-separated columns, a known class)" % (path, number))
        rows.append(cols)
    return rows


def key_and_count(cols):
    what, count = cols[3], 1
    if cols[1] == "hook":
        m = re.match(r"(.*) x(\d+)$", what)
        if m:
            what, count = m.group(1), int(m.group(2))
    return (cols[0], cols[1], cols[2], what), count


def render(rows, notes):
    out = [HEADER]
    order = {c: i for i, c in enumerate(CLASSES)}
    for key in sorted(rows, key=lambda k: (k[0] != ".", k[0], order[k[1]], k[2], k[3])):
        path, cls, where, what = key
        if rows[key] > 1:
            what = "%s x%d" % (what, rows[key])
        why, test = notes.get(key, ("", ""))
        out.append("\t".join((path, cls, where, what, why, test)) + "\n")
    return "".join(out)


def sibling(path):
    """Where a fork declaration in this upstream file belongs."""
    stem = path[:-3]
    if stem.endswith("_test"):
        return stem[:-5] + "_fork_test.go"
    return stem + "_fork.go"


def differences(listed, counts, rows, upstream_paths, base, recorded):
    """One sentence per way the manifest and the tree disagree."""
    said = []
    listed_paths = {k[0] for k in listed}
    changed_paths = {k[0] for k in rows}
    if recorded and recorded != base:
        said.append(
            "%s was written against upstream %s; the upstream commit merged last is now %s. Read the "
            "lines below for what the merge changed, put back what it dropped, then run %s --write."
            % (MANIFEST, recorded[:12], base[:12], ME))
    for path in sorted(listed_paths - changed_paths):
        if path not in upstream_paths:
            said.append("%s: listed, but upstream has no file at that path any more, so it is the fork's "
                        "own. Run %s --write to drop its rows." % (path, ME))
        else:
            said.append("%s: listed, but it now matches upstream. Run %s --write to drop its rows." % (path, ME))
    unlisted = defaultdict(set)
    for key in sorted(set(rows) - listed):
        path, cls, where, what = key
        inside = " in %s" % where if where else ""
        if cls == "base":
            continue
        if cls == "decl":
            said.append("%s: %s is a fork declaration in an upstream file. Move it to %s: fork code lives in "
                        "fork-only files, which an upstream merge cannot conflict with."
                        % (path, what, sibling(path)))
        elif path not in listed_paths:
            unlisted[path].add(cls)
        elif cls == "inplace":
            said.append("%s: the fork now changes upstream's code%s in place, which is not listed. Prefer a "
                        "one-line call into %s; if it has to be in place, run %s --write and give the row its "
                        "why." % (path, inside, sibling(path), ME))
        else:
            said.append("%s: not listed: %s%s %s. Run %s --write and review the diff of %s."
                        % (path, cls, inside, what, ME, MANIFEST))
    for path, classes in sorted(unlisted.items()):
        if classes <= {"changed", "deleted"}:
            said.append("%s: upstream's file, %s by the fork, and not listed. If that is meant, run %s --write, "
                        "give the row its why and commit %s." % (path, "".join(classes), ME, MANIFEST))
        else:
            said.append("%s: upstream's file, changed by the fork (%s), and not listed. Keep in it only what "
                        "cannot move to %s, then run %s --write and commit %s."
                        % (path, ", ".join(c for c in CLASSES if c in classes), sibling(path), ME, MANIFEST))
    for key in sorted(listed - set(rows)):
        path, cls, where, what = key
        if path not in changed_paths or cls == "base":
            continue
        inside = " in %s" % where if where else ""
        if cls == "hook":
            said.append("%s: the hook to %s%s is listed and is no longer in the file. If a merge dropped it, "
                        "put the call back; if the fork took it out, run %s --write." % (path, what, inside, ME))
        elif cls == "decl":
            said.append("%s: %s is listed as a fork declaration here and is gone from the file. Run %s --write "
                        "to drop the row." % (path, what, ME))
        else:
            said.append("%s: listed and no longer true: %s%s %s. If a merge undid it, put it back; otherwise "
                        "run %s --write." % (path, cls, inside, what, ME))
    for key in sorted(listed & set(rows)):
        if rows[key] != counts[key]:
            path, _, where, what = key
            said.append("%s: %s names the hook %s %d time(s) and %d are listed. If a merge dropped a call, "
                        "put it back; otherwise run %s --write."
                        % (path, where or "the file", what, rows[key], counts[key], ME))
    return said


def unanswered(manifest_rows):
    """A row --write added and nobody has given its why."""
    said = []
    for path, cls, where, what, why, _ in manifest_rows:
        if why != ASK:
            continue
        if cls == "inplace":
            said.append("%s: the row for the in-place change%s has no why. Replace its ? in %s with one line on "
                        "why this cannot be a call into %s."
                        % (path, " in %s" % where if where else "", MANIFEST, sibling(path)))
        else:
            said.append("%s: its `%s%s` row has no why. Replace its ? in %s with one line on why the fork does "
                        "this to upstream's file." % (path, cls, " " + what if what else "", MANIFEST))
    return said


def missing_tests(manifest_rows):
    named = {r[5] for r in manifest_rows if r[5]}
    if not named:
        return []
    _, out = git("grep", "--untracked", "-h", "-o", "-E", "^func (Test|Example|Fuzz|Benchmark)[A-Za-z0-9_]+", "--",
                 "*_test.go", ok=(0, 1))
    declared = {line.split()[1] for line in out.split("\n") if line}
    return ["%s: its row names the test %s, which no _test.go file declares. Name the test that holds this "
            "behaviour now." % (r[0], r[5]) for r in manifest_rows if r[5] and r[5] not in declared]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0], usage="%(prog)s [--write [--accept-new-decls]]")
    ap.add_argument("--write", action="store_true", help="regenerate %s from the working tree" % MANIFEST)
    ap.add_argument("--accept-new-decls", action="store_true",
                    help="with --write: also list fork declarations new to an upstream file "
                         "(after an upstream merge moved or renamed the file they were in)")
    ap.add_argument("--check", action="store_true", help="the default: fail when the tree and the file differ")
    args = ap.parse_args()
    if args.accept_new_decls and not args.write:
        ap.error("--accept-new-decls goes with --write")

    _, top = git("rev-parse", "--show-toplevel")
    os.chdir(top.strip())
    first_write = not os.path.isfile(MANIFEST)
    manifest_rows = parse_manifest(MANIFEST)
    try:
        base, recorded, notice = upstream_base(manifest_rows)
    except Unknown as e:
        print("fork-boundary: cannot check: %s" % e, file=sys.stderr)
        return 2
    if args.write and notice:
        print("fork-boundary: --write needs an up-to-date %s. Run: git remote add upstream %s; "
              "git fetch upstream main" % (UPSTREAM_REF, UPSTREAM_URL), file=sys.stderr)
        return 2

    rows, upstream_paths = generate(base)
    listed, counts, notes = set(), {}, {}
    for cols in manifest_rows:
        key, count = key_and_count(cols)
        if cols[1] == "base":
            key = (".", "base", "", base)
        listed.add(key)
        counts[key] = count
        notes[key] = (cols[4], cols[5])

    if args.write:
        added = set(rows) - listed
        new_decls = sorted(k for k in added if k[1] == "decl")
        if new_decls and not (args.accept_new_decls or first_write):
            for path, _, _, what in new_decls:
                print("fork-boundary: %s: %s is a fork declaration in an upstream file. Move it to %s."
                      % (path, what, sibling(path)), file=sys.stderr)
            print("fork-boundary: nothing written. (%s --write --accept-new-decls lists them, for a "
                  "declaration an upstream merge left in a file it moved or renamed.)" % ME, file=sys.stderr)
            return 1
        # The rows of the first write are what the fork did before there was
        # a boundary file: its declarations in upstream files are listed, and
        # its changes keep an empty why. A row added later must say why: it
        # is written with a ? the check fails on.
        asked = sorted(k for k in added if k[1] in NEEDS_WHY) if not first_write else []
        for key in asked:
            notes[key] = (ASK, "")
        with open(MANIFEST, "w", encoding="utf-8") as f:
            f.write(render(rows, notes))
        for path, _, where, what in sorted(k for k in listed - set(rows) if k[1] == "hook"):
            print("fork-boundary: hook no longer listed: %s: %s%s" % (path, what, " in %s" % where if where else ""))
        for path, cls, where, what in asked:
            print("fork-boundary: needs a why (its ? in %s): %s: %s %s" % (MANIFEST, path, cls, where or what))
        print("fork-boundary: wrote %s: %d rows over %d upstream files (%d rows added, %d dropped). "
              "Review its diff." % (MANIFEST, len(rows) - 1, len({k[0] for k in rows}) - 1,
                                    len(added), len(listed - set(rows))))
        return 0

    if first_write:
        print("fork-boundary: %s is missing. Run %s --write." % (MANIFEST, ME), file=sys.stderr)
        return 1
    said = differences(listed, counts, rows, upstream_paths, base, recorded)
    if not said and read(MANIFEST) != render(rows, notes):
        said.append("%s is not as --write gives it (the order of its rows, a row twice, its header). Run %s "
                    "--write." % (MANIFEST, ME))
    said += unanswered(manifest_rows) + missing_tests(manifest_rows)
    for sentence in said:
        print("fork-boundary: " + sentence, file=sys.stderr)
    if notice:
        print("fork-boundary: NOTICE: " + notice, file=sys.stderr)
    if said:
        print("fork-boundary: %d difference(s) between the tree and %s." % (len(said), MANIFEST), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
# Tests tools/fork-boundary.py against a small repository made here: an
# upstream commit, a fork on top of it, and each way the two can drift from
# tools/fork-boundary.tsv. tools/tools-test.sh runs it; alone:
# python3 tools/fork-boundary-test.py
import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

TOOL = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fork-boundary.py")
spec = importlib.util.spec_from_file_location("fork_boundary", TOOL)
fork_boundary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fork_boundary)

# Every git here works on the repository made in a temp folder, whatever
# repository the caller's environment names (a hook, a gate).
ENV = {k: v for k, v in os.environ.items()
       if k not in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR")}

UPSTREAM_A = """package pkg

import "fmt"

type Model struct {
	name string
}

const limit = 10

func (m *Model) Update(msg string) string {
	switch msg {
	case "quit":
		return "bye"
	}
	fmt.Println(limit)
	return m.name
}

func helper() int {
	return 1
}

func unused() {}
"""

FORK_A = """package pkg

import "fmt"

type Model struct {
	name string
	fork forkState
}

const limit = 10

func (m *Model) Update(msg string) string {
	if m.forkHandles(msg) {
		return ""
	}
	switch msg {
	case "quit":
		return "bye"
	case "fork":
		return forkAnswer(
			msg,
			limit,
		)
	}
	fmt.Println(limit)
	return m.name
}

func helper() int {
	return 2
}
"""

FORK_ONLY = """package pkg

type forkState struct{ n int }

func (m *Model) forkHandles(msg string) bool { return msg == "x" }

func forkAnswer(msg string, n int) string { return msg }

func forkNote() {}
"""

MANIFEST_ROWS = """\
README.md\tchanged\t\t\t\t
pkg/a.go\thook\tfunc Model.Update\t.forkHandles\t\t
pkg/a.go\thook\tfunc Model.Update\tforkAnswer\t\t
pkg/a.go\tmember\ttype Model\tfork\t\t
pkg/a.go\tarm\tfunc Model.Update\tcase "fork":\t\t
pkg/a.go\tinplace\tfunc helper\t\t\t
pkg/a.go\tremoved\t\tfunc unused\t\t
pkg/gone.go\tdeleted\t\t\t\t
"""


class Repo(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="fork-boundary-test-")
        self.addCleanup(shutil.rmtree, self.dir)
        self.git("init", "-q", "-b", "main")
        self.write("pkg/a.go", UPSTREAM_A)
        self.write("pkg/b.go", "package pkg\n\nfunc other() int {\n\treturn 3\n}\n")
        self.write("pkg/gone.go", "package pkg\n\nfunc gone() {}\n")
        self.write("README.md", "upstream\n")
        self.upstream = self.commit("upstream")
        self.git("update-ref", "refs/remotes/upstream/main", self.upstream)
        self.write("pkg/a.go", FORK_A)
        self.write("pkg/a_fork.go", FORK_ONLY)
        self.write("README.md", "upstream\nfork\n")
        os.remove(os.path.join(self.dir, "pkg/gone.go"))
        self.commit("fork")
        os.mkdir(os.path.join(self.dir, "tools"))
        rc, out = self.run_tool("--write")
        self.assertEqual(rc, 0, out)

    def git(self, *args):
        env = dict(ENV, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t",
                   GIT_COMMITTER_EMAIL="t@t", GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull)
        p = subprocess.run(["git", *args], cwd=self.dir, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(p.returncode, 0, p.stderr.decode())
        return p.stdout.decode().strip()

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "HEAD")

    def write(self, path, text):
        full = os.path.join(self.dir, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w") as f:
            f.write(text)

    def read(self, path):
        with open(os.path.join(self.dir, path)) as f:
            return f.read()

    def edit(self, path, old, new):
        text = self.read(path)
        self.assertIn(old, text)
        self.write(path, text.replace(old, new))

    def run_tool(self, *args):
        p = subprocess.run([sys.executable, TOOL, *args], cwd=self.dir, env=ENV, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT)
        return p.returncode, p.stdout.decode()

    def rows(self):
        return "".join(line + "\n" for line in self.read("tools/fork-boundary.tsv").split("\n")
                       if line and not line.startswith("#"))

    def assertFails(self, *sentences):
        rc, out = self.run_tool()
        self.assertEqual(rc, 1, out)
        for sentence in sentences:
            self.assertIn(sentence, out)
        return out


class Written(Repo):
    def test_the_rows_say_what_the_fork_does_in_each_upstream_file(self):
        self.assertEqual(self.rows(), ".\tbase\t\t%s\t\t\n" % self.upstream + MANIFEST_ROWS)

    def test_the_tree_it_was_written_from_passes(self):
        self.assertEqual(self.run_tool(), (0, ""))

    def test_a_fork_only_file_is_not_listed(self):
        self.assertNotIn("a_fork.go", self.rows())

    def test_writing_again_changes_nothing_and_keeps_a_why(self):
        self.edit("tools/fork-boundary.tsv", "pkg/gone.go\tdeleted\t\t\t\t", "pkg/gone.go\tdeleted\t\t\tthe fork has its own\t")
        before = self.read("tools/fork-boundary.tsv")
        self.assertEqual(self.run_tool("--write")[0], 0)
        self.assertEqual(self.read("tools/fork-boundary.tsv"), before)


class Fails(Repo):
    def test_on_an_upstream_file_the_fork_changes_that_is_not_listed(self):
        self.edit("pkg/b.go", "return 3", "return forkAnswer(\"\", 3)")
        self.assertFails("pkg/b.go: upstream's file, changed by the fork (hook, inplace), and not listed. Keep in it "
                         "only what cannot move to pkg/b_fork.go, then run tools/fork-boundary.py --write")

    def test_on_a_hook_that_is_no_longer_in_the_file(self):
        self.edit("pkg/a.go", "\tif m.forkHandles(msg) {\n\t\treturn \"\"\n\t}\n", "")
        self.assertFails("pkg/a.go: the hook to .forkHandles in func Model.Update is listed and is no longer in "
                         "the file. If a merge dropped it, put the call back")

    def test_on_one_of_two_calls_to_a_hook_gone(self):
        self.edit("pkg/a.go", "\tfmt.Println(limit)\n", "\tforkNote()\n\tfmt.Println(limit)\n\tforkNote()\n")
        self.run_tool("--write")
        self.assertIn("forkNote x2", self.rows())
        self.edit("pkg/a.go", "\tforkNote()\n\tfmt.Println", "\tfmt.Println")
        self.assertFails("pkg/a.go: func Model.Update names the hook forkNote 1 time(s) and 2 are listed")

    def test_on_a_new_fork_declaration_in_an_upstream_file(self):
        self.write("pkg/a.go", self.read("pkg/a.go") + "\nfunc forkExtra() {}\n\ntype forkKind int\n")
        self.assertFails("pkg/a.go: func forkExtra is a fork declaration in an upstream file. Move it to "
                         "pkg/a_fork.go", "pkg/a.go: type forkKind is a fork declaration")

    def test_on_a_new_fork_test_in_an_upstream_test_file(self):
        self.write("pkg/b_test.go", "package pkg\n")
        self.git("update-ref", "refs/remotes/upstream/main", self.commit("upstream's test file, for the fixture"))
        self.run_tool("--write")
        self.write("pkg/b_test.go", "package pkg\n\nimport \"testing\"\n\nfunc TestFork(t *testing.T) {}\n")
        self.assertFails("pkg/b_test.go: func TestFork is a fork declaration in an upstream file. Move it to "
                         "pkg/b_fork_test.go")

    def test_on_a_listed_file_the_fork_no_longer_changes(self):
        self.write("README.md", "upstream\n")
        self.assertFails("README.md: listed, but it now matches upstream. Run tools/fork-boundary.py --write to "
                         "drop its rows.")

    def test_on_a_new_in_place_change(self):
        self.edit("pkg/a.go", "\tfmt.Println(limit)\n", "\tfmt.Println(limit + 1)\n")
        self.assertFails("pkg/a.go: the fork now changes upstream's code in func Model.Update in place, which is "
                         "not listed. Prefer a one-line call into pkg/a_fork.go")

    def test_on_a_member_a_merge_dropped(self):
        self.edit("pkg/a.go", "\tfork forkState\n", "")
        self.assertFails("pkg/a.go: listed and no longer true: member in type Model fork.")

    def test_on_a_test_that_no_longer_exists(self):
        self.edit("tools/fork-boundary.tsv", "pkg/a.go\tinplace\tfunc helper\t\t\t",
                  "pkg/a.go\tinplace\tfunc helper\t\tthe fork counts from two\tTestHelperIsTwo")
        self.assertFails("pkg/a.go: its row names the test TestHelperIsTwo, which no _test.go file declares")
        self.write("pkg/a_fork_test.go", "package pkg\n\nimport \"testing\"\n\nfunc TestHelperIsTwo(t *testing.T) {}\n")
        self.assertEqual(self.run_tool(), (0, ""))

    def test_on_rows_out_of_the_order_write_gives(self):
        lines = self.read("tools/fork-boundary.tsv").split("\n")
        lines[-2], lines[-3] = lines[-3], lines[-2]
        self.write("tools/fork-boundary.tsv", "\n".join(lines))
        self.assertFails("tools/fork-boundary.tsv is not as --write gives it")

    def test_when_the_file_is_missing(self):
        os.remove(os.path.join(self.dir, "tools/fork-boundary.tsv"))
        self.assertFails("tools/fork-boundary.tsv is missing. Run tools/fork-boundary.py --write.")


class Write(Repo):
    def test_refuses_a_new_fork_declaration(self):
        before = self.read("tools/fork-boundary.tsv")
        self.write("pkg/a.go", self.read("pkg/a.go") + "\nfunc forkExtra() {}\n")
        rc, out = self.run_tool("--write")
        self.assertEqual(rc, 1)
        self.assertIn("pkg/a.go: func forkExtra is a fork declaration in an upstream file. Move it to pkg/a_fork.go.",
                      out)
        self.assertEqual(self.read("tools/fork-boundary.tsv"), before)
        self.assertEqual(self.run_tool("--write", "--accept-new-decls")[0], 0)
        self.assertIn("pkg/a.go\tdecl\t\tfunc forkExtra\t\t\n", self.rows())
        self.assertEqual(self.run_tool(), (0, ""))

    def test_drops_the_row_of_a_declaration_moved_to_a_fork_file(self):
        self.write("pkg/a.go", self.read("pkg/a.go") + "\nfunc forkExtra() {}\n")
        self.run_tool("--write", "--accept-new-decls")
        self.edit("pkg/a.go", "\nfunc forkExtra() {}\n", "")
        self.assertFails("pkg/a.go: func forkExtra is listed as a fork declaration here and is gone from the file")
        self.assertEqual(self.run_tool("--write")[0], 0)
        self.assertNotIn("forkExtra", self.rows())

    def test_asks_the_why_of_a_change_it_adds_and_the_check_fails_until_it_has_one(self):
        self.edit("pkg/b.go", "return 3", "return 4")
        rc, out = self.run_tool("--write")
        self.assertEqual(rc, 0)
        self.assertIn("needs a why (its ? in tools/fork-boundary.tsv): pkg/b.go: inplace func other", out)
        self.assertIn("pkg/b.go\tinplace\tfunc other\t\t?\t\n", self.rows())
        self.assertFails("pkg/b.go: the row for the in-place change in func other has no why. Replace its ? in "
                         "tools/fork-boundary.tsv with one line on why this cannot be a call into pkg/b_fork.go.")
        self.edit("tools/fork-boundary.tsv", "func other\t\t?\t", "func other\t\tthe fork counts four\t")
        self.assertEqual(self.run_tool(), (0, ""))

    def test_asks_no_why_of_a_hook(self):
        self.edit("pkg/b.go", "\treturn 3", "\tforkNote()\n\treturn 3")
        self.run_tool("--write")
        self.assertIn("pkg/b.go\thook\tfunc other\tforkNote\t\t\n", self.rows())
        self.assertEqual(self.run_tool(), (0, ""))


class UpstreamMoves(Repo):
    def merge_upstream(self, edit):
        """Upstream commits `edit` on top of its last commit; the fork merges it."""
        fork = self.git("rev-parse", "HEAD")
        self.git("checkout", "-q", "--detach", self.upstream)
        edit()
        newer = self.commit("upstream moves")
        self.git("checkout", "-q", "main")
        self.assertEqual(self.git("rev-parse", "HEAD"), fork)
        self.git("update-ref", "refs/remotes/upstream/main", newer)
        return newer

    def test_after_a_merge_the_check_says_the_base_moved_and_write_records_it(self):
        self.commit("the fork's manifest")
        newer = self.merge_upstream(lambda: self.write("pkg/b.go", "package pkg\n\nfunc other() int {\n\treturn 5\n}\n"))
        self.git("merge", "-q", "--no-edit", newer)
        self.assertFails("tools/fork-boundary.tsv was written against upstream %s; the upstream commit merged last "
                         "is now %s." % (self.upstream[:12], newer[:12]))
        self.assertEqual(self.run_tool("--write")[0], 0)
        self.assertIn(".\tbase\t\t%s\t\t\n" % newer, self.rows())
        self.assertEqual(self.run_tool(), (0, ""))

    def test_after_a_merge_that_dropped_a_hook_the_check_names_it(self):
        self.commit("the fork's manifest")
        newer = self.merge_upstream(lambda: self.edit("pkg/a.go", "\treturn m.name\n", "\treturn m.name + msg\n"))
        self.git("merge", "-q", "--no-edit", newer)
        # What a wrong resolution leaves: the merged file without the fork's guard.
        self.edit("pkg/a.go", "\tif m.forkHandles(msg) {\n\t\treturn \"\"\n\t}\n", "")
        self.assertFails("pkg/a.go: the hook to .forkHandles in func Model.Update is listed and is no longer in "
                         "the file.")

    def test_upstream_fetched_but_not_merged_changes_nothing(self):
        self.commit("the fork's manifest")
        self.merge_upstream(lambda: self.write("pkg/b.go", "package pkg\n\nfunc other() int {\n\treturn 5\n}\n"))
        self.assertEqual(self.run_tool(), (0, ""))

    def test_an_upstream_ref_older_than_the_recorded_base_is_said_and_the_recorded_base_used(self):
        self.commit("the fork's manifest")
        newer = self.merge_upstream(lambda: self.write("pkg/b.go", "package pkg\n\nfunc other() int {\n\treturn 5\n}\n"))
        self.git("merge", "-q", "--no-edit", newer)
        self.run_tool("--write")
        self.git("update-ref", "refs/remotes/upstream/main", self.upstream)
        rc, out = self.run_tool()
        self.assertEqual(rc, 0, out)
        self.assertIn("NOTICE: upstream/main here (%s) is older than the base tools/fork-boundary.tsv records (%s)"
                      % (self.upstream[:12], newer[:12]), out)
        self.assertEqual(self.run_tool("--write")[0], 2)


class NoUpstreamRef(Repo):
    def setUp(self):
        super().setUp()
        self.commit("the fork's manifest")
        self.git("update-ref", "-d", "refs/remotes/upstream/main")

    def test_the_check_uses_the_recorded_base_and_says_so(self):
        rc, out = self.run_tool()
        self.assertEqual(rc, 0, out)
        self.assertIn("NOTICE: upstream/main is not fetched: checked against the base tools/fork-boundary.tsv "
                      "records (%s)" % self.upstream[:12], out)

    def test_the_check_still_fails_on_a_breach(self):
        self.write("pkg/a.go", self.read("pkg/a.go") + "\nfunc forkExtra() {}\n")
        out = self.assertFails("pkg/a.go: func forkExtra is a fork declaration in an upstream file.")
        self.assertIn("NOTICE: upstream/main is not fetched", out)

    def test_with_no_recorded_base_it_cannot_check_and_says_what_to_run(self):
        os.remove(os.path.join(self.dir, "tools/fork-boundary.tsv"))
        rc, out = self.run_tool()
        self.assertEqual(rc, 2)
        self.assertIn("cannot check: upstream/main is not fetched and tools/fork-boundary.tsv has no base row. Run: "
                      "git remote add upstream https://github.com/gammons/slk.git; git fetch upstream main", out)

    def test_in_a_clone_without_the_base_commit_it_cannot_check(self):
        clone = tempfile.mkdtemp(prefix="fork-boundary-test-shallow-")
        self.addCleanup(shutil.rmtree, clone)
        subprocess.run(["git", "clone", "-q", "--depth", "1", "file://" + self.dir, clone], env=ENV, check=True)
        p = subprocess.run([sys.executable, TOOL], cwd=clone, env=ENV, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT)
        self.assertEqual(p.returncode, 2, p.stdout.decode())
        self.assertIn("is not in this clone's history (a shallow clone?)", p.stdout.decode())

    def test_write_refuses(self):
        rc, out = self.run_tool("--write")
        self.assertEqual(rc, 2)
        self.assertIn("--write needs an up-to-date upstream/main", out)


class GoByToken(unittest.TestCase):
    def identities(self, src):
        return sorted(fork_boundary.GoFile(src).identities())

    def test_declarations(self):
        self.assertEqual(self.identities("""package p

import (
	"fmt"
)

func plain() {}
func (m *Model) Method() {}
func (Model) Value() {}
func (s Set[T]) Has(v T) bool { return false }
func Generic[T any](v T) {}

type Model struct{ a int }
type Set[T comparable] map[T]struct{}

type (
	A int
	B struct {
		x int
	}
)

var one, two = 1, 2

const (
	first = iota
	second
	third = "a" +
		"b"
)

var table = map[string]func(){
	"k": func() {},
}
"""), ["const first", "const second", "const third", "func Generic", "func Model.Method", "func Model.Value",
       "func Set.Has", "func plain", "type A", "type B", "type Model", "type Set", "var one", "var table", "var two"])

    def test_a_string_or_a_comment_declares_nothing(self):
        self.assertEqual(self.identities("package p\n\nvar text = `\nfunc notOne() {}\n`\n\n/*\nfunc norThis() {}\n*/\n"
                                         "// func norThat() {}\nfunc real() { _ = \"func no() {\" }\n"),
                         ["func real", "var text"])

    def test_the_declaration_a_line_is_in(self):
        f = fork_boundary.GoFile("package p\n\ntype T struct {\n\ta int\n}\n\nfunc (t T) M() {\n\treturn\n}\n")
        self.assertEqual(f.enclosing(4).identity, "type T")
        self.assertTrue(f.enclosing(4).members)
        self.assertEqual(f.enclosing(8).identity, "func T.M")
        self.assertIsNone(f.enclosing(6))


if __name__ == "__main__":
    unittest.main()

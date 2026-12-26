#!/usr/bin/env python3
"""Tests of tools/unittest-processes.py, on small test files of its own.
tools/tools-test.sh runs it; alone: python3 tools/unittest-processes-test.py"""
import collections
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
RUNNER = os.path.join(HERE, "unittest-processes.py")

# Each test writes its name and its process as it begins and as it ends.
TWELVE = """
import os, time, unittest
def note(what, t):
    with open(os.environ["NOTES"], "a") as f:
        f.write("%s %s %d\\n" % (what, t.id(), os.getpid()))
class T(unittest.TestCase):
    def setUp(self):
        note("began", self)
    def tearDown(self):
        note("ended", self)
for i in range(12):
    setattr(T, "test_%02d" % i, lambda self: time.sleep(0.1))
"""

ALL_KINDS = """
import unittest
class T(unittest.TestCase):
    def test_passes(self):
        pass
    def test_fails(self):
        self.assertEqual("one", "two")
    def test_raises(self):
        raise ValueError("a fault")
    def test_a_part_fails(self):
        for n in (1, 2, 3):
            with self.subTest(n=n):
                self.assertNotEqual(n, 2)
    @unittest.skip("not here")
    def test_skipped(self):
        pass
    @unittest.expectedFailure
    def test_known_to_fail(self):
        self.fail()
class NoSetUp(unittest.TestCase):
    def setUp(self):
        raise OSError("no room")
    def test_never_begins(self):
        pass
"""

# A host of the test's own, which only its tearDown ends; test_leaves has
# one that nothing ends.
HOSTS = """
import os, subprocess, sys, time, unittest
def host():
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"])
    with open(os.environ["NOTES"], "a") as f:
        f.write("%d\\n" % p.pid)
    return p
class T(unittest.TestCase):
    def setUp(self):
        self.host = host()
    def tearDown(self):
        self.host.terminate()
        self.host.wait()
        with open(os.environ["NOTES"] + ".torn", "a") as f:
            f.write(self.id() + "\\n")
    def test_a(self):
        time.sleep(LONG)
    def test_b(self):
        time.sleep(LONG)
    def test_c(self):
        time.sleep(LONG)
class Leaves(unittest.TestCase):
    def test_leaves(self):
        host()
        time.sleep(LONG)
"""


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


class RunnerTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="up-")
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.notes = os.path.join(self.dir, "notes")
        self.env = dict(os.environ, NOTES=self.notes)

    def write(self, text, name="test_it.py"):
        with open(os.path.join(self.dir, name), "w") as f:
            f.write(text)

    def start(self, count, runner=RUNNER):
        p = subprocess.Popen([sys.executable, "-I", runner, str(count), "discover", "-s", self.dir, "-p", "test_*.py"],
                             env=self.env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        self.addCleanup(p.stdout.close)
        self.addCleanup(lambda: p.poll() is None and p.kill())
        return p

    def run_it(self, count):
        p = self.start(count)
        out = p.communicate(timeout=60)[0]
        return p.returncode, out

    def noted(self, path=None):
        try:
            with open(path or self.notes) as f:
                return f.read().splitlines()
        except FileNotFoundError:
            return []

    def until(self, what, seconds=20):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if what():
                return True
            time.sleep(0.05)
        return False

    def test_every_test_runs_once_and_no_two_at_a_time_in_a_process(self):
        self.write(TWELVE)
        code, out = self.run_it(4)
        self.assertEqual(code, 0, out)
        names = ["test_it.T.test_%02d" % i for i in range(12)]
        notes = [line.split() for line in self.noted()]
        self.assertEqual(sorted(n for what, n, _ in notes if what == "began"), names)
        self.assertEqual(sorted(re.findall(r"^ok +(\S+) ", out, re.M)), names)
        self.assertIn("Ran 12 tests", out)
        by_process = collections.defaultdict(list)
        for what, n, pid in notes:
            by_process[pid].append((what, n))
        self.assertEqual(len(by_process), 4)
        for steps in by_process.values():
            for began, ended in zip(steps[::2], steps[1::2]):
                self.assertEqual((began[0], ended[0], began[1]), ("began", "ended", ended[1]))

    def test_what_fails_is_named_and_fails_the_run_with_any_number_of_processes(self):
        self.write(ALL_KINDS)
        plain = subprocess.run([sys.executable, "-I", "-m", "unittest", "discover", "-s", self.dir, "-p", "test_*.py"],
                               capture_output=True, text=True, timeout=60)
        self.assertEqual(plain.returncode, 1)
        said = lambda out: sorted(re.findall(r"^(?:FAIL|ERROR): .*", out, re.M))
        self.assertEqual(len(said(plain.stderr)), 4, plain.stderr)
        for count in (1, 4):
            code, out = self.run_it(count)
            self.assertEqual(code, 1, out)
            self.assertEqual(said(out), said(plain.stderr))
            for text in ("'one' != 'two'", "ValueError: a fault", "OSError: no room", "Ran 7 tests", "1 skipped"):
                self.assertIn(text, out)

    def test_one_that_was_to_fail_and_passes_fails_the_run(self):
        self.write("import unittest\nclass T(unittest.TestCase):\n    @unittest.expectedFailure\n    def test_mended(self):\n        pass\n")
        code, out = self.run_it(2)
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL: test_mended", out)

    def test_a_process_that_dies_in_a_test_fails_the_run_and_names_the_test(self):
        self.write(TWELVE)
        self.write("import os, unittest\nclass D(unittest.TestCase):\n    def test_dies(self):\n        os._exit(0)\n", "test_a.py")
        code, out = self.run_it(3)
        self.assertEqual(code, 1, out)
        self.assertRegex(out, r"(?m)^ERROR: test_a\.D\.test_dies$")
        self.assertIn("FAIL: test_a.D.test_dies ran 0 times, not 1", out)
        self.assertEqual(len(re.findall(r"^ok ", out, re.M)), 12)

    def test_a_test_that_was_given_and_never_began_fails_the_run(self):
        self.write("import unittest\nclass T(unittest.TestCase):\n    def run(self, result=None):\n        pass\n    def test_it(self):\n        self.fail()\n")
        code, out = self.run_it(1)
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL: test_it.T.test_it ran 0 times, not 1", out)

    def test_with_every_process_dead_the_tests_left_are_named(self):
        self.write("import os, unittest\nclass D(unittest.TestCase):\n    def test_1(self):\n        os._exit(0)\n    def test_2(self):\n        pass\n")
        code, out = self.run_it(1)
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL: test_it.D.test_2 ran 0 times, not 1", out)

    def test_a_file_that_does_not_load_and_a_folder_with_no_test_fail_the_run(self):
        code, out = self.run_it(2)
        self.assertEqual(code, 1, out)
        self.assertIn("no test found", out)
        self.write("import nothing_of_this_name\n")
        code, out = self.run_it(2)
        self.assertEqual(code, 1, out)
        self.assertIn("nothing_of_this_name", out)

    def test_a_fixture_of_a_class_or_a_module_fails_the_run_and_is_named(self):
        test = "import unittest\ndef boom(*_):\n    raise ValueError('a fixture')\nclass T(unittest.TestCase):\n    def test_it(self):\n        pass\n"
        for text, said in (
            ("    setUpClass = classmethod(boom)\n", "test_it.T has a setUpClass"),
            ("    tearDownClass = classmethod(boom)\n", "test_it.T has a tearDownClass"),
            ("T.addClassCleanup(boom)\n", "test_it.T has a class cleanup"),
            ("setUpModule = boom\n", "test_it has a setUpModule"),
            ("tearDownModule = boom\n", "test_it has a tearDownModule"),
        ):
            with self.subTest(said):
                self.write(test + text)
                code, out = self.run_it(2)
                self.assertEqual(code, 1, out)
                self.assertIn("FAIL: %s, which this runner does not run" % said, out)

    def test_a_test_whose_module_is_not_a_loaded_one_runs(self):
        self.write("import unittest\nclass T(unittest.TestCase):\n    def test_it(self):\n        self.fail('it ran')\nT.__module__ = 'nowhere'\n")
        code, out = self.run_it(1)
        self.assertEqual(code, 1, out)
        self.assertIn("AssertionError: it ran", out)

    def test_two_tests_of_one_name_fail_the_run(self):
        self.write("""
import unittest
class F(unittest.TestCase):
    def __init__(self, name, value=1):
        super().__init__(name)
        self.value = value
    def test_value(self):
        self.assertEqual(self.value, 2)
def load_tests(loader, tests, pattern):
    return unittest.TestSuite([F("test_value", 1), F("test_value", 2)])
""")
        code, out = self.run_it(2)
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL: two tests are named test_it.F.test_value", out)

    def test_an_async_test_that_fails_fails_the_run(self):
        self.write("import unittest\nclass A(unittest.IsolatedAsyncioTestCase):\n    async def test_waits(self):\n        self.assertEqual(1, 2)\n")
        code, out = self.run_it(1)
        self.assertEqual(code, 1, out)
        self.assertIn("FAIL: test_waits (test_it.A)", out)

    def test_what_a_test_starts_does_not_hold_the_pipes_of_a_process_that_died(self):
        self.write("""
import os, subprocess, sys, unittest
class D(unittest.TestCase):
    def test_dies(self):
        p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(600)"], close_fds=False, start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with open(os.environ["NOTES"], "a") as f:
            f.write("%d\\n" % p.pid)
        os._exit(1)
""")
        p = self.start(1)
        try:
            out = p.communicate(timeout=20)[0]
        finally:
            for pid in filter(alive, map(int, self.noted())):
                os.kill(pid, signal.SIGKILL)
        self.assertEqual(p.returncode, 1, out)

    def stop(self, sig, at, count=2, runner=RUNNER):
        """Starts the runner, sends it sig once at() holds, and gives its exit, its output, and the hosts' pids with those still there, which it ends."""
        p = self.start(count, runner)
        self.assertTrue(self.until(at), "the moment to stop at never came")
        p.send_signal(sig)
        try:
            out = p.communicate(timeout=30)[0]
        except subprocess.TimeoutExpired:
            out = "it did not end"
            p.kill()
        hosts = [int(line.split()[-1]) for line in self.noted()]
        # A host just killed is there until the system has collected it.
        self.until(lambda: not any(alive(pid) for pid in hosts), 2)
        left = [pid for pid in hosts if alive(pid)]
        for pid in left:
            os.kill(pid, signal.SIGKILL)
        return p.wait(), out, hosts, left

    def hosts(self, count):
        return lambda: len(self.noted()) == count

    def test_a_stopped_run_finishes_the_tests_that_run_and_leaves_no_host(self):
        for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
            with self.subTest(sig=sig):
                self.write(HOSTS.replace("LONG", "1"))
                code, out, hosts, left = self.stop(sig, self.hosts(4), count=4)
                self.assertEqual((code, left), (130, []), out)
                self.assertIn("stopping: the tests that run finish first, for up to 60 s", out)
                self.assertIn("stopped: 4 of 4 tests have a result", out)
                self.assertEqual(sorted(self.noted(self.notes + ".torn")), ["test_it.T.test_a", "test_it.T.test_b", "test_it.T.test_c"])
                os.remove(self.notes)
                os.remove(self.notes + ".torn")

    def test_no_test_begins_after_a_stop_and_what_failed_before_it_is_shown(self):
        self.write(TWELVE.replace("time.sleep(0.1)", "(time.sleep(1), self.fail('too early'))"))
        code, out, *_ = self.stop(signal.SIGTERM, lambda: any("ended" in line for line in self.noted()), count=1)
        self.assertEqual(code, 130, out)
        self.assertLessEqual(len([line for line in self.noted() if "began" in line]), 2)
        self.assertIn("FAIL: test_00 (test_it.T)", out)

    def test_a_stop_while_a_test_sets_up_tears_down_or_runs_another_leaves_no_host(self):
        # Hosts in a session of their own, as the ones the bridge starts:
        # only the test's tearDown ends them.
        own = HOSTS.replace("time.sleep(600)\"]", "time.sleep(600)\"], start_new_session=True").split("class Leaves")[0].replace("LONG", "0")
        self.assertIn("start_new_session", own)
        started, ends = "        self.host = host()\n", "        self.host.terminate()\n"
        for name, text in (
            ("setUp", own.replace(started, started + "        time.sleep(1)\n")),
            ("tearDown", own.replace(ends, "        time.sleep(1)\n" + ends)),
            ("another", own.replace("class T(", "class Inner(").replace(started, started + "        time.sleep(1)\n").replace("def test_", "def inner_")
             + "class Outer(unittest.TestCase):\n    def test_runs_another(self):\n        r = unittest.TestResult()\n        Inner('inner_a').run(r)\n        self.assertTrue(r.wasSuccessful())\n"),
        ):
            with self.subTest(name):
                self.write(text)
                count = 1 if name == "another" else 2
                code, out, hosts, left = self.stop(signal.SIGTERM, self.hosts(count), count)
                self.assertEqual((code, len(hosts), left), (130, count, []), out)
                self.assertNotIn("FAIL", out)
                os.remove(self.notes)

    def test_a_test_that_goes_on_past_the_bound_is_killed_with_its_host_and_named(self):
        with open(RUNNER) as f:
            text = f.read()
        self.assertEqual(text.count("STOP_SECONDS = 60\n"), 1)
        quick = os.path.join(self.dir, "quick.py")
        with open(quick, "w") as f:
            f.write(text.replace("STOP_SECONDS = 60\n", "STOP_SECONDS = 1\n"))
        self.write(HOSTS.split("    def test_b")[0].replace("        self.host = host()\n", "        self.host = host()\n        time.sleep(45)\n"))
        code, out, hosts, left = self.stop(signal.SIGTERM, self.hosts(1), 1, quick)
        self.assertEqual(code, 130, out)
        self.assertIn("killed: test_it.T.test_a, which still ran 1 s after the stop. What it started in a session of its own may still run.", out)
        self.assertEqual(left, [], out)

    def test_a_runner_killed_outright_leaves_no_host_once_its_tests_are_over(self):
        self.write(HOSTS.replace("LONG", "1"))
        code, out, hosts, left = self.stop(signal.SIGKILL, self.hosts(2))
        # A host left behind holds the output, so the wait above ends when
        # the last has gone.
        self.assertEqual((code, len(hosts), left), (-signal.SIGKILL, 2, []), out)


if __name__ == "__main__":
    unittest.main()

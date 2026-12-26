#!/usr/bin/env python3
"""Runs the tests unittest finds, each once, in several processes.

  python3 -I tools/unittest-processes.py 4 discover -s tools/claude-host -p 'test_*.py'

For a suite whose tests mostly wait and share nothing: each process takes
the next test when it has finished one, so a test never runs beside
another in its own process. A line says how each test went, and the last
lines give what failed, as unittest words it. It exits 0 only when every
test found ran, once, and passed.

It runs no fixture of a class or a module (setUpClass, tearDownClass, a
class cleanup, setUpModule, tearDownModule): it fails, and names it,
before it runs anything. So it does when two tests have one name.

Stopped (Ctrl+C, SIGTERM, SIGHUP), it hands out no more tests, lets each
process finish the test it is in, and gives what failed so far. A test
still running STOP_SECONDS later is killed with its process's group, and a
line names it.
"""
import argparse
import collections
import json
import os
import selectors
import signal
import subprocess
import sys
import time
import unittest

# Over the longest test of tools/claude-host, 22 s, on a loaded machine.
STOP_SECONDS = 60


def found(folder, pattern):
    def flat(suite):
        for t in suite:
            if isinstance(t, unittest.TestSuite):
                yield from flat(t)
            else:
                yield t

    return list(flat(unittest.defaultTestLoader.discover(folder, pattern)))


def cannot_run(tests):
    """What this runner would leave out of tests, a line each."""
    lines = ["two tests are named %s" % name for name, n in collections.Counter(t.id() for t in tests).items() if n > 1]
    for cls in dict.fromkeys(map(type, tests)):
        name = "%s.%s" % (cls.__module__, cls.__qualname__)
        for fixture in ("setUpClass", "tearDownClass"):
            if getattr(cls, fixture).__func__ is not getattr(unittest.TestCase, fixture).__func__:
                lines.append("%s has a %s" % (name, fixture))
        if cls._class_cleanups:
            lines.append("%s has a class cleanup" % name)
    for module in dict.fromkeys(type(t).__module__ for t in tests):
        for fixture in ("setUpModule", "tearDownModule"):
            if hasattr(sys.modules.get(module), fixture):
                lines.append("%s has a %s" % (module, fixture))
    return lines


# ---------- one process ----------
class Outcome(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.began = []

    def startTest(self, test):
        super().startTest(test)
        self.began.append(test.id())


def work(asked, told, folder, pattern):
    # What a test starts must not hold the pipes open after this process.
    for fd in (asked, told):
        os.set_inheritable(fd, False)
    tests = {t.id(): t for t in found(folder, pattern)}
    try:
        with os.fdopen(asked) as asks, os.fdopen(told, "w") as tells:
            for line in iter(asks.readline, ""):
                name, r, start = json.loads(line), Outcome(), time.monotonic()
                if name is None:
                    return
                tests[name](r)
                failed = [["ERROR", str(t), text] for t, text in r.errors] + [["FAIL", str(t), text] for t, text in r.failures]
                failed += [["FAIL", str(t), "It passed, and is marked as one that fails.\n"] for t in r.unexpectedSuccesses]
                json.dump({"began": r.began, "failed": failed, "skipped": [why for _, why in r.skipped], "seconds": time.monotonic() - start}, tells)
                tells.write("\n")
                tells.flush()
    except BrokenPipeError:
        pass
    # No None came: the run was stopped, or the runner is gone. Its own
    # group: it, and what its tests left behind.
    os.killpg(0, signal.SIGKILL)


# ---------- the run ----------
class Process:
    def __init__(self, folder, pattern):
        asked, self.ask = os.pipe()
        told, tell = os.pipe()
        self.child = subprocess.Popen([sys.executable, "-I", os.path.abspath(__file__), "--process", str(asked), str(tell), folder, pattern],
                                      pass_fds=(asked, tell), start_new_session=True)
        os.close(asked)
        os.close(tell)
        self.answers = os.fdopen(told)
        self.name = None  # the test it runs

    def give(self, name):
        self.name = name
        try:
            os.write(self.ask, (json.dumps(name) + "\n").encode())
        except BrokenPipeError:
            pass  # it is gone: its answers end, which says so

    def end(self):
        """Ends it by the end of its pipe, with what its tests left."""
        self.name = None
        os.close(self.ask)


def run(count, folder, pattern):
    start = time.monotonic()
    tests = found(folder, pattern)
    names = [t.id() for t in tests]
    amiss = ["FAIL: %s, which this runner does not run" % line for line in cannot_run(tests)]
    if not names:
        amiss.append("FAIL: no test found in %s" % folder)
    if amiss:
        print("\n".join(amiss))
        return 1
    left = collections.deque(names)
    began, failed, skipped = [], [], 0
    processes, ready = [], selectors.DefaultSelector()
    stopped_at, said = None, False

    def stop(*_):
        nonlocal stopped_at
        if stopped_at is None:
            stopped_at = time.monotonic()

    for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(s, stop)
    for _ in range(min(count, len(names))):
        p = Process(folder, pattern)
        processes.append(p)
        ready.register(p.answers, selectors.EVENT_READ, p)
        p.give(left.popleft())
    while ready.get_map():
        for key, _ in ready.select(0.2):
            p = key.data
            line = p.answers.readline()
            if not line:
                ready.unregister(p.answers)
                code = p.child.wait()
                if p.name is not None or (code and stopped_at is None):
                    failed.append(["ERROR", p.name or "after its last test", "Its process ended (%s) before it said how the test went.\n" % code])
                continue
            r = json.loads(line)
            began += r["began"]
            failed += r["failed"]
            skipped += bool(r["skipped"])
            how = "failed" if r["failed"] else "skip  " if r["skipped"] else "ok    "
            print("%s %s  %.1f s" % (how, p.name, r["seconds"]), flush=True)
            if stopped_at is None:
                p.give(left.popleft() if left else None)
            else:
                p.end()
        if stopped_at is not None and not said:
            print("stopping: the tests that run finish first, for up to %d s" % STOP_SECONDS, flush=True)
            said = True
        if stopped_at is not None and time.monotonic() - stopped_at > STOP_SECONDS:
            for p in processes:
                if p.name is not None and p.child.poll() is None:
                    os.killpg(p.child.pid, signal.SIGKILL)
                    print("killed: %s, which still ran %d s after the stop. What it started in a session of its own may still run." % (p.name, STOP_SECONDS), flush=True)
            break

    for kind, name, text in failed:
        print("\n%s\n%s: %s\n%s\n%s" % ("=" * 70, kind, name, "-" * 70, text))
    if stopped_at is not None:
        print("stopped: %d of %d tests have a result" % (len(began), len(names)))
        return 130
    ran, wanted = collections.Counter(began), collections.Counter(names)
    amiss = ["FAIL: %s ran %d times, not %d" % (n, ran[n], wanted[n]) for n in sorted(ran.keys() | wanted.keys()) if ran[n] != wanted[n]]
    print("\n".join(amiss))
    print("Ran %d tests in %.1fs, in %d processes%s" % (len(began), time.monotonic() - start, len(processes), ", %d skipped" % skipped if skipped else ""))
    if failed or amiss:
        print("FAILED (%d)" % (len(failed) + len(amiss)))
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["--process"]:
        work(int(sys.argv[2]), int(sys.argv[3]), *sys.argv[4:])
        sys.exit(0)
    a = argparse.ArgumentParser(usage="tools/unittest-processes.py PROCESSES discover -s FOLDER -p PATTERN")
    a.add_argument("processes", type=int)
    a.add_argument("discover", choices=["discover"])
    a.add_argument("-s", dest="folder", required=True)
    a.add_argument("-p", dest="pattern", required=True)
    a = a.parse_args()
    if a.processes < 1:
        sys.exit("unittest-processes: at least one process")
    sys.exit(run(a.processes, a.folder, a.pattern))

# Checks that record_fixtures.py still records: each of its scenarios
# plays against today's host and fake claude and writes its events, and
# the scenarios are the files in internal/claudesession/testdata. It
# writes into a temp folder, never into testdata. No real claude. Run with
# the host's checks:
#   python3 -I -m unittest discover -s tools/claude-host -p 'test_*.py'
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
RECORDER = os.path.join(HERE, "record_fixtures.py")
TESTDATA = os.path.join(HERE, "..", "..", "internal", "claudesession", "testdata")
_spec = importlib.util.spec_from_file_location("record_fixtures", RECORDER)
recorder = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(recorder)


def events(folder, name):
    with open(os.path.join(folder, name + ".jsonl")) as f:
        return [json.loads(line) for line in f]


class RecordFixturesTest(unittest.TestCase):
    def test_every_scenario_plays_and_writes_its_events(self):
        out = tempfile.mkdtemp(prefix="rf-")
        self.addCleanup(shutil.rmtree, out, True)
        failed = {}

        def play(name, scenario):
            try:
                recorder.record(name, scenario, out)
            except Exception as e:  # a scenario that no longer plays: named below
                failed[name] = repr(e)

        threads = [threading.Thread(target=play, args=s) for s in recorder.SCENARIOS]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(failed, {}, "these scenarios of record_fixtures.py no longer play against host.py and "
                         "fake_claude.py; run one alone: python3 -I tools/claude-host/record_fixtures.py <folder> <name>")
        for name, _ in recorder.SCENARIOS:
            got = events(out, name)
            self.assertIn("started", got[0], name)
            # The reader's folder is not in the file.
            self.assertEqual(got[0]["started"]["folder"], recorder.FOLDER, name)
            self.assertIn("prompt", got[1], name)
            self.assertIn("exit", got[-1], name)
            self.assertEqual([e["key"] for e in got], [recorder.KEY] * len(got), name)
            self.assertEqual([e["n"] for e in got], list(range(1, len(got) + 1)), name)

    def test_named_scenarios_alone_are_written_and_leave_no_folder_behind(self):
        out = tempfile.mkdtemp(prefix="rf-")
        self.addCleanup(shutil.rmtree, out, True)
        tmp = tempfile.mkdtemp(prefix="rf-tmp-")
        self.addCleanup(shutil.rmtree, tmp, True)
        subprocess.run([sys.executable, "-I", RECORDER, out, "crash"], check=True, env=dict(os.environ, TMPDIR=tmp),
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
        self.assertEqual(os.listdir(out), ["crash.jsonl"])
        self.assertEqual(events(out, "crash")[-1]["exit"]["code"], 3)
        self.assertEqual(os.listdir(tmp), [])

    def test_the_scenarios_are_the_files_of_testdata(self):
        # real-*.jsonl holds a real Claude Code's lines, which no scenario
        # of the fake's can write.
        files = sorted(f[:-len(".jsonl")] for f in os.listdir(TESTDATA)
                       if f.endswith(".jsonl") and not f.startswith("real-"))
        self.assertEqual(files, sorted(name for name, _ in recorder.SCENARIOS),
                         "internal/claudesession/testdata and SCENARIOS in tools/claude-host/record_fixtures.py "
                         "differ: a .jsonl file there needs a scenario of its name that writes it, and a scenario "
                         "its file")


if __name__ == "__main__":
    unittest.main()

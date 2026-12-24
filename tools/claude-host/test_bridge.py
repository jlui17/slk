# Checks for host-bridge.py's claude-host role: the host it reaches or
# starts, the relay to it, the launch's token and the host's secret, and
# that a launch's end leaves the host and its sessions, against the fake
# claude. Run with the host's checks:
#   python3 -I -m unittest discover -s tools/claude-host -p 'test_*.py'
import importlib.util
import json
import os
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = os.path.join(HERE, "fake_claude.py")
spec = importlib.util.spec_from_file_location("host_bridge", os.path.join(HERE, "..", "host-bridge.py"))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
claude_host = bridge.claude_host


def lines(sock):
    f = sock.makefile("rb")
    while True:
        raw = f.readline()
        if not raw:
            return
        yield json.loads(raw)


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="cb-")
        self.dir = os.path.join(self.tmp, "claude-host-test")
        self.folder = tempfile.mkdtemp(prefix="cbw-")
        # After tearDown stops the host.
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.record = os.path.join(self.tmp, "record.json")
        os.environ["FAKE_CLAUDE_RECORD"] = self.record
        os.environ["CLAUDE_CONFIG_DIR"] = os.path.join(self.tmp, "claude-config")
        self.port, self.token = bridge.start_claude_host(self.dir, FAKE)

    def tearDown(self):
        del os.environ["FAKE_CLAUDE_RECORD"]
        del os.environ["CLAUDE_CONFIG_DIR"]
        try:
            pid = claude_host.ask(self.dir, "status")["pid"]
            claude_host.ask(self.dir, "shutdown")
        except OSError:
            return
        for _ in range(200):
            if not alive(pid):
                break
            time.sleep(0.1)

    def dial(self, token, port=None):
        s = socket.create_connection(("127.0.0.1", port or self.port), timeout=8)
        s.sendall((json.dumps({"token": token}) + "\n").encode())
        return s

    def start(self, s, first="hello"):
        s.sendall((json.dumps({"op": "start", "id": 1, "key": "T1/C1/1.2", "argv": ["claude"],
                               "folder": self.folder, "first_message": first}) + "\n").encode())
        got = []
        for e in lines(s):
            got.append(e)
            if e.get("line", {}).get("type") == "result":
                break
        return got

    def test_slk_reaches_the_host_through_the_relay_with_the_token(self):
        self.assertRegex(self.token, r"^[0-9a-f]{64}$")
        s = self.dial(self.token)
        got = self.start(s)
        self.assertIn({"reply": 1, "ok": True}, got)
        self.assertTrue(any("started" in e for e in got))
        s.close()

    def test_a_wrong_token_never_reaches_the_host(self):
        s = self.dial("f" * 64)
        s.sendall((json.dumps({"op": "start", "id": 1, "key": "T1/C1/1.2", "argv": ["claude"],
                               "folder": self.folder, "first_message": "hello"}) + "\n").encode())
        try:
            got = s.recv(100)
        except ConnectionResetError:  # closed with the request unread
            got = b""
        self.assertEqual(got, b"")
        s.close()
        self.assertEqual(claude_host.ask(self.dir, "status")["sessions"], [])

    def test_the_hosts_secret_is_nowhere_slk_or_argv_sees(self):
        with open(os.path.join(self.dir, "secret")) as f:
            secret = f.read()
        self.assertNotEqual(secret, self.token)
        st = claude_host.ask(self.dir, "status")
        cmd = subprocess.run(["ps", "-o", "command=", "-p", str(st["pid"])], capture_output=True, text=True).stdout
        self.assertIn("host.py", cmd)
        self.assertNotIn(self.token, cmd)
        self.assertNotIn(secret, cmd)
        # The token is the launch's: the host never has it.
        env = subprocess.run(["ps", "eww", "-o", "command=", "-p", str(st["pid"])], capture_output=True, text=True).stdout
        self.assertNotIn(self.token, env)

    def test_a_launchs_end_leaves_the_host_and_its_session_and_the_next_launch_reaches_them(self):
        s = self.dial(self.token)
        self.start(s, first="ignore stop")
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        host = claude_host.ask(self.dir, "status")["pid"]
        s.close()
        time.sleep(1)
        self.assertTrue(alive(pid), "the session ended with its launch's connection")
        # The next launch: its own token and port, the same host.
        port, token = bridge.start_claude_host(self.dir, FAKE)
        self.assertNotEqual(token, self.token)
        st = claude_host.ask(self.dir, "status")
        self.assertEqual(st["pid"], host)
        self.assertEqual([x["key"] for x in st["sessions"]], ["T1/C1/1.2"])
        s = self.dial(token, port)
        s.sendall(b'{"op":"send","id":7,"key":"T1/C1/1.2","text":"still there?"}\n')
        self.assertEqual(next(e for e in lines(s) if "reply" in e), {"reply": 7, "ok": True})
        s.close()

    def test_two_launches_at_once_share_one_host(self):
        claude_host.ask(self.dir, "shutdown")
        for _ in range(100):
            if not os.path.exists(os.path.join(self.dir, "host.sock")):
                break
            time.sleep(0.1)
        got = []
        ts = [threading.Thread(target=lambda: got.append(bridge.claude_host_up(self.dir, FAKE))) for _ in range(2)]
        for t in ts:
            t.start()
        for t in ts:
            t.join()
        self.assertEqual(len({g["pid"] for g in got}), 1, got)

    def test_a_host_that_runs_another_claude_is_not_used(self):
        other = os.path.join(self.tmp, "claude")
        with open(other, "w") as f:
            f.write("#!/bin/sh\nexit 1\n")
        os.chmod(other, 0o755)
        port, token = bridge.start_claude_host(self.dir, other)
        s = self.dial(token, port)
        s.sendall(b'{"op":"start","id":3,"key":"T1/C1/1.2","argv":["claude"]}\n')
        r = next(lines(s))
        self.assertEqual(r["reply"], 3)
        self.assertFalse(r["ok"])
        self.assertIn("runs %s, not %s" % (FAKE, other), r["error"])
        s.close()
        self.assertEqual(claude_host.ask(self.dir, "status")["sessions"], [])

    def test_a_host_of_another_protocol_is_refused_with_words(self):
        # An older host updates once no session runs, or now if stopped.
        self.assertIn("The claude host on this Mac is from an older slk; it updates once no session runs. To update it now, "
                      "stop it with tools/claude-host.sh stop", self.refusal_from_host_of(1))
        # A newer one (the app's launch kept this slk's older bridge) is
        # not stopped: this slk is restarted.
        self.assertIn("This slk is older than the claude host on this Mac, so it cannot use it. Restart this slk",
                      self.refusal_from_host_of(claude_host.PROTOCOL + 1))

    def refusal_from_host_of(self, protocol):
        """The relay's answer to a hello with a host of protocol running."""
        try:
            claude_host.ask(self.dir, "shutdown")
        except OSError:
            pass
        for _ in range(100):
            if not os.path.exists(os.path.join(self.dir, "host.sock")):
                break
            time.sleep(0.1)
        old = os.path.join(self.tmp, "host-%d.py" % protocol)
        with open(os.path.join(HERE, "host.py")) as f:
            code = f.read().replace("\nPROTOCOL = %d\n" % claude_host.PROTOCOL, "\nPROTOCOL = %d\n" % protocol)
        with open(old, "w") as f:
            f.write(code)
        p = subprocess.Popen(["/usr/bin/python3", "-I", old, "--dir", self.dir, "--claude", FAKE], stderr=subprocess.DEVNULL)
        threading.Thread(target=p.wait, daemon=True).start()  # reaped as it exits
        for _ in range(100):
            try:
                if claude_host.ask(self.dir, "status")["pid"] == p.pid:
                    break
            except (OSError, ValueError):
                time.sleep(0.05)
        s = self.dial(self.token)
        s.sendall(b'{"op":"hello","id":1,"since":{}}\n')
        r = next(lines(s))
        s.close()
        self.assertEqual((r["reply"], r["ok"]), (1, False))
        return r["error"]

    def test_a_nested_first_line_is_closed_and_the_relay_goes_on(self):
        s = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        s.sendall(b"[" * 4000 + b"\n")
        self.assertEqual(s.recv(10), b"")
        s.close()
        s = self.dial(self.token)
        self.assertIn({"reply": 1, "ok": True}, self.start(s))
        s.close()


class BridgeTestFolders(unittest.TestCase):
    def test_a_test_leaves_no_folder_behind(self):
        t = BridgeTest("test_a_wrong_token_never_reaches_the_host")
        r = unittest.TestResult()
        t.run(r)
        self.assertTrue(r.wasSuccessful(), r.failures + r.errors)
        self.assertEqual([os.path.exists(t.tmp), os.path.exists(t.folder)], [False, False], (t.tmp, t.folder))


if __name__ == "__main__":
    unittest.main()

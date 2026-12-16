# Checks for host-bridge.py's claude-host role: the host it starts, the
# relay to it, the token, and the stop at the launch's end, against the
# fake claude. Run with the host's checks:
#   python3 -I -m unittest discover -s tools/claude-host -p 'test_*.py'
import importlib.util
import json
import os
import socket
import subprocess
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = os.path.join(HERE, "fake_claude.py")
spec = importlib.util.spec_from_file_location("host_bridge", os.path.join(HERE, "..", "host-bridge.py"))
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


def lines(sock):
    f = sock.makefile("rb")
    while True:
        raw = f.readline()
        if not raw:
            return
        yield json.loads(raw)


class BridgeTest(unittest.TestCase):
    def setUp(self):
        self.launch = tempfile.mkdtemp(prefix="cb-")
        self.folder = tempfile.mkdtemp(prefix="cbw-")
        self.record = os.path.join(self.launch, "record.json")
        os.environ["FAKE_CLAUDE_RECORD"] = self.record
        self.host, self.port, self.token = bridge.start_claude_host(self.launch, FAKE)
        sock = os.path.join(self.launch, "claude-host.sock")
        for _ in range(100):
            if os.path.exists(sock):
                break
            time.sleep(0.05)

    def tearDown(self):
        del os.environ["FAKE_CLAUDE_RECORD"]
        bridge.stop_claude_host(self.host)

    def dial(self, token):
        s = socket.create_connection(("127.0.0.1", self.port), timeout=8)
        s.sendall((json.dumps({"token": token}) + "\n").encode())
        return s

    def test_slk_reaches_the_host_through_the_relay_with_the_token(self):
        self.assertRegex(self.token, r"^[0-9a-f]{64}$")
        s = self.dial(self.token)
        s.sendall((json.dumps({"op": "start", "id": 1, "key": "T1/C1/1.2", "argv": ["claude"],
                               "folder": self.folder, "first_message": "hello"}) + "\n").encode())
        got = []
        for e in lines(s):
            got.append(e)
            if e.get("line", {}).get("type") == "result":
                break
        self.assertIn({"reply": 1, "ok": True}, got)
        self.assertTrue(any("started" in e for e in got))
        s.close()

    def test_a_wrong_token_gets_nothing(self):
        s = self.dial("f" * 64)
        s.sendall(b'{"op":"start","id":1}\n')
        self.assertEqual(s.recv(100), b"")
        s.close()

    def test_the_token_is_not_in_the_hosts_argv(self):
        cmd = subprocess.run(["ps", "-o", "command=", "-p", str(self.host.pid)], capture_output=True,
                             text=True).stdout
        self.assertIn("host.py", cmd)
        self.assertNotIn(self.token, cmd)

    def test_the_launchs_end_ends_its_sessions(self):
        s = self.dial(self.token)
        s.sendall((json.dumps({"op": "start", "id": 1, "key": "T1/C1/1.2", "argv": ["claude"],
                               "folder": self.folder, "first_message": "ignore stop"}) + "\n").encode())
        for e in lines(s):
            if e.get("line", {}).get("type") == "result":
                break
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        bridge.stop_claude_host(self.host)
        self.assertIsNotNone(self.host.poll())
        with self.assertRaises(OSError):
            os.kill(pid, 0)
        self.assertFalse(os.path.exists(os.path.join(self.launch, "claude-host.sock")))
        s.close()


if __name__ == "__main__":
    unittest.main()

# Checks for the claude host against the fake claude. No model call, no
# real claude. Run: python3 -I -m unittest discover -s tools/claude-host -p 'test_*.py'
import json
import os
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
HOST = os.path.join(HERE, "host.py")
FAKE = os.path.join(HERE, "fake_claude.py")
# The host's own flags, as host.py spells them.
FIXED = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
         "--permission-mode", "auto", "--permission-prompts", "host", "--permission-prompt-tool", "stdio"]


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


class Conn:
    def __init__(self, path, token):
        self.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.s.connect(path)
        self.f = self.s.makefile("rb")
        self.s.sendall((json.dumps({"token": token}) + "\n").encode())
        self.next_id = 0
        self.events = []

    def request(self, op, **kw):
        self.next_id += 1
        rid = self.next_id
        self.s.sendall((json.dumps(dict(kw, op=op, id=rid)) + "\n").encode())
        return self.until(lambda e: e.get("reply") == rid)

    def until(self, match, timeout=8.0):
        for e in self.events:
            if match(e):
                self.events.remove(e)
                return e
        self.s.settimeout(timeout)
        end = time.time() + timeout
        while time.time() < end:
            raw = self.f.readline()
            if not raw:
                raise AssertionError("the host closed the connection")
            e = json.loads(raw)
            if match(e):
                return e
            self.events.append(e)
        raise AssertionError("timed out")

    def line(self, key, pred, timeout=8.0):
        return self.until(lambda e: e.get("key") == key and "line" in e and pred(e["line"]), timeout)["line"]

    def exit(self, key, timeout=8.0):
        return self.until(lambda e: e.get("key") == key and "exit" in e, timeout)["exit"]

    def close(self):
        self.f.close()
        self.s.close()


def is_result(l):
    return l.get("type") == "result"


def can_use_tool(l):
    return l.get("type") == "control_request" and l["request"].get("subtype") == "can_use_tool"


def texts(conn, key):
    return [b["text"] for e in conn.events if e.get("key") == key and "line" in e
            and e["line"].get("type") == "assistant"
            for b in e["line"]["message"]["content"] if b.get("type") == "text"]


class HostTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp(prefix="ch-")
        self.sock = os.path.join(self.dir, "h.sock")
        self.record = os.path.join(self.dir, "record.json")
        self.token = secrets.token_hex(32)
        self.folder = os.path.join(self.dir, "work")
        os.mkdir(self.folder)
        self.host = self.start_host(FAKE)
        self.conns = []

    def start_host(self, claude):
        env = dict(os.environ, SLK_CLAUDE_HOST_TOKEN=self.token, FAKE_CLAUDE_RECORD=self.record, CLAUDECODE="1")
        p = subprocess.Popen([sys.executable, "-I", HOST, "--socket", self.sock, "--claude", claude], env=env,
                             stderr=subprocess.DEVNULL)
        for _ in range(100):
            if os.path.exists(self.sock):
                break
            time.sleep(0.05)
        return p

    def tearDown(self):
        for c in self.conns:
            c.close()
        if self.host.poll() is None:
            self.host.send_signal(signal.SIGTERM)
            self.host.wait(20)

    def conn(self, token=None):
        c = Conn(self.sock, token or self.token)
        self.conns.append(c)
        return c

    def start(self, c, key="T1/C1/1700000000.000100", first="hello there", argv=("claude",)):
        return c.request("start", key=key, argv=list(argv), folder=self.folder, first_message=first)

    def test_a_wrong_token_gets_nothing(self):
        c = self.conn("0" * 64)
        c.s.sendall(b'{"op":"start","id":1}\n')
        c.s.settimeout(3)
        self.assertEqual(c.f.readline(), b"")

    def test_a_session_runs_with_the_hosts_flags_and_no_secret(self):
        c = self.conn()
        self.assertTrue(self.start(c, argv=("claude", "--model", "fake"))["ok"])
        k = "T1/C1/1700000000.000100"
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual(init["permissionMode"], "auto")
        c.line(k, is_result)
        self.assertIn("Done. You asked: hello there", texts(c, k))
        with open(self.record) as f:
            rec = json.load(f)
        # The host's flags first, the configured words after them.
        self.assertEqual(rec["argv"], FIXED + ["--model", "fake"])
        self.assertEqual(os.path.realpath(rec["cwd"]), os.path.realpath(self.folder))
        self.assertFalse(rec["has_token"])
        self.assertFalse(rec["claudecode"])
        self.assertTrue(c.request("send", key=k, text="and again")["ok"])
        c.line(k, is_result)
        self.assertIn("Done. You asked: and again", texts(c, k))

    def test_a_configured_flag_last_takes_none_of_the_hosts(self):
        # --model as the last word takes a value: had the host's flags come
        # after it, it would have taken -p. Now it has nothing to take.
        c = self.conn()
        self.assertTrue(self.start(c, argv=("claude", "--model"))["ok"])
        c.line("T1/C1/1700000000.000100", lambda l: l.get("type") == "system")
        with open(self.record) as f:
            rec = json.load(f)
        self.assertEqual(rec["argv"], FIXED + ["--model"])

    def test_starts_it_refuses(self):
        c = self.conn()
        cases = [
            (dict(argv=["bash", "-c", "true"]), "only claude"),
            (dict(argv=["/opt/homebrew/bin/claude"]), "only claude"),
            (dict(argv=["claude", "--dangerously-skip-permissions"]), "may not carry"),
            (dict(argv=["claude", "--allow-dangerously-skip-permissions"]), "may not carry"),
            (dict(argv=["claude", "--permission-mode", "bypassPermissions"]), "may not carry"),
            (dict(argv=["claude", "--permission-mode=bypassPermissions"]), "may not carry"),
            (dict(argv=["claude", "--permission-prompts", "none"]), "may not carry"),
            (dict(argv=["claude", "--permission-prompt-tool", "x"]), "may not carry"),
            (dict(argv=["claude", "--output-format", "text"]), "may not carry"),
            (dict(argv=["claude", "-p"]), "may not carry"),
            (dict(argv=["claude", "-cp"]), "may not carry"),
            (dict(argv=["claude", "-pc"]), "may not carry"),
            (dict(argv=["claude", "-dp"]), "may not carry"),
            (dict(argv=["claude", "--settings", '{"permissions":{"allow":["Bash"]}}']), "may not carry"),
            (dict(argv=["claude", '--settings={"permissions":{"allow":["Bash"]}}']), "may not carry"),
            (dict(argv=["claude", "--allowedTools", "Bash"]), "may not carry"),
            (dict(argv=["claude", "--allowedTools=Bash"]), "may not carry"),
            (dict(argv=["claude", "--allowed-tools", "Bash"]), "may not carry"),
            (dict(argv=["claude", "--allowed-tools=Bash"]), "may not carry"),
            (dict(argv=[]), "argv"),
            (dict(argv="claude"), "argv"),
            (dict(folder=os.path.join(self.folder, "missing")), "does not exist"),
            (dict(folder="work"), "does not exist"),
            (dict(first_message=" "), "first message"),
            (dict(key="../x y"), "bad key"),
        ]
        for over, want in cases:
            req = dict(key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi")
            req.update(over)
            r = c.request("start", **req)
            self.assertFalse(r["ok"], over)
            self.assertIn(want, r["error"], over)
        self.assertFalse(os.path.exists(self.record), "a refused start ran something")
        self.assertTrue(self.start(c)["ok"])
        r = self.start(c)
        self.assertFalse(r["ok"])
        self.assertIn("already runs", r["error"])
        self.assertIn("unknown op", c.request("exec", key="T1/C1/1700000000.000100")["error"])
        self.assertIn("no session", c.request("send", key="T1/C1/9", text="x")["error"])

    def test_a_permission_ask_waits_for_its_own_answer(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="please ask")
        ask = c.line(k, can_use_tool)
        self.assertEqual(ask["request"]["tool_name"], "Bash")
        r = c.request("answer", key=k, request_id="perm_other", allow=True)
        self.assertFalse(r["ok"])
        self.assertIn("no open permission ask", r["error"])
        self.assertTrue(c.request("answer", key=k, request_id=ask["request_id"], allow=True)["ok"])
        c.line(k, is_result)
        self.assertIn('It ran: {"command": "make build", "description": "Build the project"}', texts(c, k))
        r = c.request("answer", key=k, request_id=ask["request_id"], allow=True)
        self.assertFalse(r["ok"], "an answered ask was answered twice")

    def test_an_answer_to_a_withdrawn_ask_is_refused(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="ask twice")
        first = c.line(k, can_use_tool)
        c.until(lambda e: e.get("key") == k and "line" in e and e["line"].get("type") == "control_cancel_request")
        second = c.line(k, can_use_tool)
        self.assertNotEqual(first["request_id"], second["request_id"])
        r = c.request("answer", key=k, request_id=first["request_id"], allow=True)
        self.assertFalse(r["ok"])
        self.assertTrue(c.request("answer", key=k, request_id=second["request_id"], allow=False,
                                  text="not now")["ok"])
        c.line(k, is_result)
        self.assertIn("I did not run it. You said: not now", texts(c, k))

    def test_an_interrupt_ends_the_turn(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="work slowly")
        c.line(k, lambda l: l.get("type") == "assistant")
        t0 = time.time()
        self.assertTrue(c.request("interrupt", key=k)["ok"])
        res = c.line(k, is_result)
        self.assertEqual(res["subtype"], "error_during_execution")
        self.assertLess(time.time() - t0, 2)

    def test_a_crash_says_why_with_its_last_stderr_lines(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="crash now")
        e = c.exit(k)
        self.assertEqual(e["code"], 3)
        self.assertFalse(e["by_stop"])
        self.assertEqual(e["reason"], "exited with code 3")
        self.assertEqual(e["stderr"], ["fake: something broke <here>", "fake: second line"])
        self.assertTrue(self.start(c)["ok"], "a key whose session ended can start again")

    def test_unknown_lines_pass_through_and_the_session_goes_on(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="say garbage")
        self.assertEqual(c.until(lambda e: e.get("key") == k and "text" in e)["text"], "not json at all")
        self.assertEqual(c.line(k, lambda l: l.get("type") == "mystery")["x"], 1)
        c.line(k, is_result)
        c.request("send", key=k, text="still there")
        c.line(k, is_result)
        self.assertIn("Done. You asked: still there", texts(c, k))

    def test_stop_ends_a_session_at_once(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        t0 = time.time()
        self.assertTrue(c.request("stop", key=k)["ok"])
        e = c.exit(k)
        self.assertTrue(e["by_stop"])
        self.assertEqual(e["reason"], "stopped")
        self.assertLess(time.time() - t0, 3)

    def test_stop_kills_a_session_that_ignores_it(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="ignore stop")
        c.line(k, is_result)
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        t0 = time.time()
        c.request("stop", key=k)
        e = c.exit(k, timeout=15)
        took = time.time() - t0
        self.assertEqual(e["signal"], signal.SIGKILL)
        self.assertTrue(e["by_stop"])
        self.assertGreater(took, 9)
        self.assertLess(took, 12)
        self.assertFalse(alive(pid))

    def test_slks_last_connection_closing_ends_every_session(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        watcher = self.conn()
        # A reply says the host has taken the watcher's token.
        watcher.request("interrupt", key="T9/C9/1700000000.000900")
        c.close()
        self.conns.remove(c)
        time.sleep(1)
        self.assertTrue(alive(pid), "a session ended while slk was still connected")
        watcher.close()
        self.conns.remove(watcher)
        for _ in range(40):
            if not alive(pid):
                break
            time.sleep(0.1)
        self.assertFalse(alive(pid))

    def test_the_hosts_end_ends_every_session(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.assertFalse(alive(pid))
        self.assertFalse(os.path.exists(self.sock))

    def test_a_host_whose_parent_died_stops(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        env = dict(os.environ, SLK_CLAUDE_HOST_TOKEN=self.token)
        # A parent that starts the host and exits at once, as a bridge killed
        # without its cleanup would.
        subprocess.run([sys.executable, "-I", "-c",
                        "import subprocess,sys,time; subprocess.Popen(sys.argv[1:]); time.sleep(1)",
                        sys.executable, "-I", HOST, "--socket", self.sock, "--claude", FAKE], env=env, check=True)
        self.assertTrue(os.path.exists(self.sock))
        for _ in range(60):
            if not os.path.exists(self.sock):
                break
            time.sleep(0.1)
        self.assertFalse(os.path.exists(self.sock))

    def test_a_claude_that_cannot_start_says_so(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        broken = os.path.join(self.dir, "broken")
        with open(broken, "w") as f:
            f.write("#!/nonexistent/interpreter\n")
        os.chmod(broken, 0o755)
        self.host = self.start_host(broken)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = self.start(c)
        self.assertFalse(r["ok"])
        self.assertIn("could not start", r["error"])
        self.assertIn("could not start", c.exit(k)["reason"])

    def test_the_host_needs_a_token_and_an_executable(self):
        env = {k: v for k, v in os.environ.items() if k != "SLK_CLAUDE_HOST_TOKEN"}
        p = subprocess.run([sys.executable, "-I", HOST, "--socket", self.sock + "2", "--claude", FAKE], env=env,
                           capture_output=True, text=True)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("SLK_CLAUDE_HOST_TOKEN", p.stderr)
        env["SLK_CLAUDE_HOST_TOKEN"] = self.token
        p = subprocess.run([sys.executable, "-I", HOST, "--socket", self.sock + "2", "--claude", "claude"], env=env,
                           capture_output=True, text=True)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("not an executable", p.stderr)


if __name__ == "__main__":
    unittest.main()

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
SETTINGS = '{"deniedMcpServers":[{"serverName":"claude.ai Slack"}]}'
FIXED = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
         "--permission-mode", "auto", "--permission-prompts", "host", "--permission-prompt-tool", "stdio",
         "--settings", SETTINGS]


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
        self.manifest = os.path.join(self.dir, "chrome-host.json")
        p = subprocess.Popen([sys.executable, "-I", HOST, "--socket", self.sock, "--claude", claude,
                              "--chrome-manifest", self.manifest], env=env,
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
        self.assertTrue(self.start(c)["ok"])
        k = "T1/C1/1700000000.000100"
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual(init["permissionMode"], "auto")
        c.line(k, is_result)
        self.assertIn("Done. You asked: hello there", texts(c, k))
        with open(self.record) as f:
            rec = json.load(f)
        # The host's flags first, the configured words after them.
        self.assertEqual(rec["argv"], FIXED + ["--no-chrome"])
        self.assertEqual(os.path.realpath(rec["cwd"]), os.path.realpath(self.folder))
        self.assertFalse(rec["has_token"])
        self.assertFalse(rec["claudecode"])
        self.assertTrue(c.request("send", key=k, text="and again")["ok"])
        c.line(k, is_result)
        self.assertIn("Done. You asked: and again", texts(c, k))

    def test_the_hosts_flags_come_in_one_order(self):
        # The fixed flags first, then the options' from the host's tables,
        # and nothing after them: no word of the command's can take a
        # value that is one of the host's flags.
        self.git_folder()
        open(self.manifest, "w").close()
        c = self.conn()
        r = c.request("start", key="T1/C1/1700000000.000100", argv=["claude"], folder=self.folder, first_message="hi",
                      options={"model": "haiku", "effort": "max", "mode": "acceptEdits", "where": "worktree", "chrome": "on"},
                      worktree="slack-c1-1700000000000100")
        self.assertTrue(r["ok"], r)
        c.line("T1/C1/1700000000.000100", lambda l: l.get("type") == "system")
        with open(self.record) as f:
            rec = json.load(f)
        self.assertEqual(rec["argv"], ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                                       "--permission-mode", "acceptEdits", "--permission-prompts", "host",
                                       "--permission-prompt-tool", "stdio", "--settings", SETTINGS,
                                       "--model", "haiku", "--effort", "max",
                                       "--worktree=slack-c1-1700000000000100", "--chrome"])

    def test_starts_it_refuses(self):
        c = self.conn()
        cases = [
            (dict(argv=["bash", "-c", "true"]), "only claude"),
            (dict(argv=["/opt/homebrew/bin/claude"]), "only claude"),
            (dict(argv=["claude", "--dangerously-skip-permissions"]), "may hold only claude"),
            (dict(argv=["claude", "--allow-dangerously-skip-permissions"]), "may hold only claude"),
            (dict(argv=["claude", "--permission-mode", "bypassPermissions"]), "may hold only claude"),
            (dict(argv=["claude", "--permission-mode=bypassPermissions"]), "may hold only claude"),
            (dict(argv=["claude", "--permission-prompts", "none"]), "may hold only claude"),
            (dict(argv=["claude", "--permission-prompt-tool", "x"]), "may hold only claude"),
            (dict(argv=["claude", "--output-format", "text"]), "may hold only claude"),
            (dict(argv=["claude", "-p"]), "may hold only claude"),
            (dict(argv=["claude", "-cp"]), "may hold only claude"),
            (dict(argv=["claude", "-pc"]), "may hold only claude"),
            (dict(argv=["claude", "-dp"]), "may hold only claude"),
            (dict(argv=["claude", "--settings", '{"permissions":{"allow":["Bash"]}}']), "may hold only claude"),
            (dict(argv=["claude", '--settings={"permissions":{"allow":["Bash"]}}']), "may hold only claude"),
            (dict(argv=["claude", "--allowedTools", "Bash"]), "may hold only claude"),
            (dict(argv=["claude", "--allowedTools=Bash"]), "may hold only claude"),
            (dict(argv=["claude", "--allowed-tools", "Bash"]), "may hold only claude"),
            (dict(argv=["claude", "--allowed-tools=Bash"]), "may hold only claude"),
            # The model and the effort come only as options, by name.
            (dict(argv=["claude", "--model", "opus"]), "may hold only claude"),
            (dict(argv=["claude", "--model=opus"]), "may hold only claude"),
            (dict(argv=["claude", "--effort", "max"]), "may hold only claude"),
            (dict(argv=["claude", "--effort=max"]), "may hold only claude"),
            (dict(argv=[]), "argv"),
            (dict(argv="claude"), "argv"),
            (dict(folder=os.path.join(self.folder, "missing")), "does not exist"),
            (dict(folder="work"), "does not exist"),
            (dict(first_message=" "), "first message"),
            (dict(key="../x y"), "bad key"),
        ]
        # Every word after the program, whatever it is (the checker's
        # inventory: each could loosen what a mode means, or run something).
        for w in ["--add-dir", "--agent", "--agents", "--mcp-config", "--strict-mcp-config", "--plugin-dir", "--plugin-url",
                  "--setting-sources", "--append-system-prompt", "--system-prompt", "--tools", "--disallowedTools",
                  "--fallback-model", "--bare", "--safe-mode", "--restricted", "--continue", "-c", "--resume", "-r",
                  "--bg", "--tmux", "--chrome", "-d", "--", "purge", "rm", "auth", "install", "-v", "-h", "--name",
                  "\u2014permission-mode", "\u2212\u2212model", "--Permission-Mode", "-W", "-P", "x"]:
            cases.append((dict(argv=["claude", w]), "may hold only claude"))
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

    # ---------- The session's options: model, effort, permission mode ----------

    def options_said(self, c, k):
        """What the fake says it runs with, asked by a prompt."""
        n = len(texts(c, k))
        self.assertTrue(c.request("send", key=k, text="say options")["ok"])
        c.line(k, is_result)
        said = [t for t in texts(c, k)[n:] if t.startswith("Options:")]
        return said[-1] if said else None

    def test_options_at_start_become_the_hosts_own_flags(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                      options={"model": "opus", "effort": "high", "mode": "plan"})
        self.assertTrue(r["ok"], r)
        started = c.until(lambda e: e.get("key") == k and "started" in e)["started"]
        self.assertEqual(started["options"], {"model": "opus", "effort": "high", "mode": "plan", "where": "folder", "chrome": "off"})
        self.assertIsNone(started["worktree"])
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual((init["model"], init["permissionMode"]), ("fake-opus", "plan"))
        with open(self.record) as f:
            rec = json.load(f)
        plan = [("plan" if a == "auto" else a) for a in FIXED]
        self.assertEqual(rec["argv"], plan + ["--model", "opus", "--effort", "high", "--no-chrome"])
        c.line(k, is_result)
        self.assertEqual(self.options_said(c, k), "Options: model opus, effort high, mode plan, chrome off")
        # A null effortLevel falls back to the start's --effort (the SDK's
        # applyFlagSettings): the host says high, not default.
        self.assertTrue(c.request("set", key=k, option="effort", value="low")["ok"])
        self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
        said = [e["options"] for e in c.events if e.get("key") == k and "options" in e]
        self.assertEqual(said[-2:], [{"effort": "low"}, {"effort": "high"}])
        self.assertEqual(self.options_said(c, k), "Options: model opus, effort high, mode plan, chrome off")

    def test_default_options_add_no_flag(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                      options={"model": "default", "effort": "default", "mode": "default"})
        self.assertTrue(r["ok"], r)
        c.line(k, lambda l: l.get("type") == "system")
        with open(self.record) as f:
            rec = json.load(f)
        self.assertEqual(rec["argv"], [("default" if a == "auto" else a) for a in FIXED] + ["--no-chrome"])

    # Every value a hostile page or a bug could send: none is a name in
    # the host's tables, so none is passed on or swapped for another.
    HOSTILE = [
        "bypassPermissions", "dontAsk", "manual", "--dangerously-skip-permissions",
        "opus --permission-mode bypassPermissions", "high --permission-mode=bypassPermissions",
        "--permission-mode", "op us", 'op"us', "op'us", "-opus", "--model", "opus\n", "\nopus", "OPUS",
        "x" * 10000, "", None, 1, True, ["opus"], {"name": "opus"},
    ]

    def test_hostile_options_at_start_are_refused(self):
        c = self.conn()
        for option in ("model", "effort", "mode", "chrome"):
            for bad in self.HOSTILE:
                r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi",
                              options={option: bad})
                self.assertFalse(r["ok"], (option, bad))
                self.assertIn("offers no %s" % option, r["error"], (option, bad))
                self.assertLess(len(r["error"]), 200)
        for bad in ({"permission_mode": "plan"}, {"argv": "x"}, ["mode", "plan"], "plan", {"mode": "plan", "x": "y"}):
            r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi", options=bad)
            self.assertFalse(r["ok"], bad)
        self.assertFalse(os.path.exists(self.record), "a refused start ran something")

    def test_set_changes_a_running_session_by_claudes_own_answer(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        # The event names what claude says it took: the fake names its model.
        for option, value, took in (("mode", "acceptEdits", "acceptEdits"), ("model", "sonnet", "fake-sonnet"),
                                    ("effort", "low", "low"), ("mode", "plan", "plan")):
            r = c.request("set", key=k, option=option, value=value)
            self.assertTrue(r["ok"], (option, value, r))
            got = c.until(lambda e: e.get("key") == k and "options" in e)["options"]
            self.assertEqual(got, {option: took})
        self.assertEqual(self.options_said(c, k), "Options: model sonnet, effort low, mode plan, chrome off")
        # Default resets: set_model "default", effortLevel null.
        self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
        self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode plan, chrome off")

    def test_the_mode_shown_is_the_one_claude_says_is_in_effect(self):
        # The fake drops auto to default on haiku, as Claude Code does on a
        # model without auto mode: the host says default, not auto.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                  options={"model": "haiku", "mode": "default"})
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="mode", value="auto")["ok"])
        self.assertEqual(c.until(lambda e: e.get("key") == k and "options" in e)["options"], {"mode": "default"})

    def test_a_change_claude_refuses_is_refused(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        os.environ["FAKE_REFUSE_MODEL"] = "fable"
        try:
            self.host = self.start_host(FAKE)
        finally:
            del os.environ["FAKE_REFUSE_MODEL"]
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        r = c.request("set", key=k, option="model", value="fable")
        self.assertFalse(r["ok"])
        self.assertIn("fake: fable is not available here", r["error"])
        self.assertFalse([e for e in c.events if e.get("key") == k and "options" in e])
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode auto, chrome off")

    def test_hostile_sets_are_refused_and_change_nothing(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        for option in ("model", "effort", "mode"):
            for bad in self.HOSTILE:
                r = c.request("set", key=k, option=option, value=bad)
                self.assertFalse(r["ok"], (option, bad))
                self.assertIn("offers no %s" % option, r["error"])
        for value in ("on", "off", "--chrome", "settings"):
            r = c.request("set", key=k, option="chrome", value=value)
            self.assertFalse(r["ok"])
            self.assertIn("when a session starts", r["error"])
        for option in ("permission_mode", "argv", "thinking", "", None, ["mode"], "mode --x", "settings", "deniedMcpServers"):
            r = c.request("set", key=k, option=option, value="plan")
            self.assertFalse(r["ok"], option)
            self.assertIn("no option", r["error"])
        self.assertIn("no session", c.request("set", key="T1/C1/9", option="mode", value="plan")["error"])
        self.assertFalse([e for e in c.events if e.get("key") == k and "options" in e])
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode auto, chrome off")

    # ---------- Where it runs: the folder, or a new worktree ----------

    def git_folder(self):
        os.mkdir(os.path.join(self.folder, ".git"))

    def test_a_worktree_start_passes_the_hosts_flag_with_slks_name(self):
        self.git_folder()
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                      options={"where": "worktree"}, worktree="slack-c1-1700000000000100")
        self.assertTrue(r["ok"], r)
        started = c.until(lambda e: e.get("key") == k and "started" in e)["started"]
        self.assertEqual(started["options"]["where"], "worktree")
        self.assertEqual(started["worktree"], "slack-c1-1700000000000100")
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual(init["cwd"], os.path.join(os.path.realpath(self.folder), ".claude", "worktrees", "slack-c1-1700000000000100"))
        with open(self.record) as f:
            rec = json.load(f)
        self.assertEqual(rec["argv"], FIXED + ["--worktree=slack-c1-1700000000000100", "--no-chrome"])

    def test_a_worktree_outside_a_git_repository_stops_with_claudes_words(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                      options={"where": "worktree"}, worktree="slack-c1-1700000000000100")
        self.assertTrue(r["ok"], r)
        e = c.exit(k)
        self.assertEqual(e["code"], 1)
        self.assertIn("Can only use --worktree in a git repository", " ".join(e["stderr"]))
        self.assertFalse([x for x in c.events if x.get("key") == k and "line" in x and x["line"].get("type") == "system"],
                         "it started in the plain folder")

    def test_hostile_worktree_names_are_refused(self):
        self.git_folder()
        c = self.conn()
        for bad in ["..", "../x", "a/b", "-x", "--dangerously-skip-permissions", "a b", "a\n", "a\nb", "x" * 10000,
                    "x" * 65, "A", "Slack-c1", "a.b", "", None, 1, ["a"], "a=b", "a;b", "é"]:
            r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi",
                          options={"where": "worktree"}, worktree=bad)
            self.assertFalse(r["ok"], bad)
            self.assertIn("worktree", r["error"], bad)
        # A name with no worktree asked, or none with one asked.
        r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi", worktree="slack-x")
        self.assertFalse(r["ok"])
        r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi", options={"where": "worktree"})
        self.assertFalse(r["ok"])
        for argv in (["claude", "-w"], ["claude", "--worktree"], ["claude", "--worktree=x"], ["claude", "--worktree", "x"],
                     ["claude", "-cw"], ["claude", "-wc"]):
            r = c.request("start", key="T1/C1/2", argv=argv, folder=self.folder, first_message="hi")
            self.assertFalse(r["ok"], argv)
            self.assertIn("may hold only claude", r["error"], argv)
        self.assertFalse(os.path.exists(self.record), "a refused start ran something")

    def test_where_is_not_set_while_a_session_runs(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        for value in ("worktree", "folder"):
            r = c.request("set", key=k, option="where", value=value)
            self.assertFalse(r["ok"])
            self.assertIn("when a session starts", r["error"])

    def test_one_change_at_a_time_and_events_in_claudes_order(self):
        # Two sets sent at once: the second is refused while the first
        # waits, and the options events say claude's mode, in its order.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        for i in range(10):
            first, second = ("default", "acceptEdits") if i % 2 == 0 else ("acceptEdits", "default")
            base = c.next_id
            c.next_id += 2
            c.s.sendall((json.dumps({"op": "set", "id": base + 1, "key": k, "option": "mode", "value": first}) + "\n" +
                         json.dumps({"op": "set", "id": base + 2, "key": k, "option": "mode", "value": second}) + "\n").encode())
            r1 = c.until(lambda e: e.get("reply") == base + 1)
            r2 = c.until(lambda e: e.get("reply") == base + 2)
            said = [e["options"]["mode"] for e in c.events if e.get("key") == k and "options" in e]
            c.events = [e for e in c.events if not (e.get("key") == k and "options" in e)]
            real = self.options_said(c, k).split("mode ")[-1].split(",")[0]
            took = [r for r in (r1, r2) if r["ok"]]
            refused = [r for r in (r1, r2) if not r["ok"]]
            self.assertTrue(len(took) >= 1 and all("one change at a time" in r["error"] for r in refused), (r1, r2))
            self.assertEqual(said[-1], real, (i, said, real))
            self.assertEqual(len(said), len(took), (said, r1, r2))

    def test_a_second_change_while_one_waits_is_refused(self):
        # Claude Code answers each mode change 1 s late: a second set sent
        # meanwhile is refused, and the one options event is claude's mode.
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        os.environ["FAKE_MODE_ANSWER_AFTER"] = "1"
        try:
            self.host = self.start_host(FAKE)
        finally:
            del os.environ["FAKE_MODE_ANSWER_AFTER"]
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        base = c.next_id
        c.next_id += 2
        c.s.sendall((json.dumps({"op": "set", "id": base + 1, "key": k, "option": "mode", "value": "default"}) + "\n" +
                     json.dumps({"op": "set", "id": base + 2, "key": k, "option": "mode", "value": "acceptEdits"}) + "\n").encode())
        r2 = c.until(lambda e: e.get("reply") == base + 2)
        r1 = c.until(lambda e: e.get("reply") == base + 1)
        self.assertTrue(r1["ok"], r1)
        self.assertFalse(r2["ok"])
        self.assertIn("one change at a time", r2["error"])
        said = [e["options"]["mode"] for e in c.events if e.get("key") == k and "options" in e]
        self.assertEqual(said, ["default"])
        self.assertEqual(self.options_said(c, k).split("mode ")[-1].split(",")[0], "default")

    def test_a_late_answer_still_reaches_the_panel_marked_late(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        os.environ["FAKE_MODE_ANSWER_AFTER"] = "9"
        try:
            self.host = self.start_host(FAKE)
        finally:
            del os.environ["FAKE_MODE_ANSWER_AFTER"]
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options={"mode": "default"})
        c.line(k, is_result)
        c.next_id += 1
        rid = c.next_id
        c.s.sendall((json.dumps({"op": "set", "id": rid, "key": k, "option": "mode", "value": "auto"}) + "\n").encode())
        r = c.until(lambda e: e.get("reply") == rid, timeout=12)
        self.assertFalse(r["ok"])
        self.assertIn("has not answered", r["error"])
        self.assertEqual(c.until(lambda e: e.get("key") == k and "option_waiting" in e)["option_waiting"], {"option": "mode"})
        busy = c.request("set", key=k, option="effort", value="low")
        self.assertIn("one change at a time", busy["error"])
        late = c.until(lambda e: e.get("key") == k and "options" in e, timeout=8)
        self.assertEqual((late["options"], late["late"]), ({"mode": "auto"}, {"mode": "auto"}))
        self.assertTrue(c.request("set", key=k, option="effort", value="low")["ok"], "a change after the late answer")

    # ---------- Claude in Chrome, and the Slack plugin's server ----------

    def test_about_says_whether_this_mac_offers_chrome(self):
        c = self.conn()
        self.assertEqual(c.request("about")["chrome"], False)
        open(self.manifest, "w").close()
        self.assertEqual(c.request("about")["chrome"], True)

    def test_chrome_on_passes_chrome_and_claude_offers_its_tools(self):
        open(self.manifest, "w").close()
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                                  options={"chrome": "on"})["ok"])
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertIn({"name": "claude-in-chrome", "status": "connected"}, init["mcp_servers"])
        with open(self.record) as f:
            self.assertEqual(json.load(f)["argv"][-1], "--chrome")
        c.line(k, is_result)
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode auto, chrome on")

    def test_chrome_on_without_the_extension_host_starts_nothing(self):
        c = self.conn()
        r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi", options={"chrome": "on"})
        self.assertFalse(r["ok"])
        self.assertIn("Claude in Chrome is not set up on this Mac", r["error"])
        self.assertFalse(os.path.exists(self.record), "a refused start ran something")

    def test_every_start_denies_the_slack_connector_and_its_warning_is_no_error(self):
        # The deny comes from the host's own table on every start; nothing
        # a request carries reaches it.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="crash now",
                      options={"model": "opus"}, settings='{"deniedMcpServers":[]}')
        self.assertTrue(r["ok"], r)
        e = c.exit(k)
        with open(self.record) as f:
            argv = json.load(f)["argv"]
        self.assertEqual(argv[argv.index("--settings") + 1], SETTINGS)
        self.assertEqual(argv.count("--settings"), 1)
        self.assertEqual(e["stderr"], ["fake: something broke <here>", "fake: second line"])

    def test_a_mode_change_while_an_ask_waits_does_not_answer_it(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="please ask")
        ask = c.line(k, can_use_tool)
        self.assertTrue(c.request("set", key=k, option="mode", value="acceptEdits")["ok"])
        self.assertFalse([e for e in c.events if e.get("key") == k and "line" in e and is_result(e["line"])],
                         "the mode change ended the turn")
        self.assertTrue(c.request("answer", key=k, request_id=ask["request_id"], allow=False, text="no")["ok"],
                        "the ask was no longer open after the mode change")
        c.line(k, is_result)
        self.assertIn("I did not run it. You said: no", texts(c, k))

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

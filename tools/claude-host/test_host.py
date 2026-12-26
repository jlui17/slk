# Checks for the claude host against the fake claude. No model call, no
# real claude. tools/tools-test.sh runs it; alone:
#   python3 -I -m unittest discover -s tools/claude-host -p 'test_*.py'
import errno
import importlib.util
import json
import os
import select
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
HOST = os.path.join(HERE, "host.py")
FAKE = os.path.join(HERE, "fake_claude.py")
_spec = importlib.util.spec_from_file_location("claude_host", HOST)
claude_host = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(claude_host)
# The host's own flags, as host.py spells them.
SETTINGS = '{"deniedMcpServers":[{"serverName":"claude.ai Slack"}],"fastMode":false}'
FAST_SETTINGS = '{"deniedMcpServers":[{"serverName":"claude.ai Slack"}],"fastMode":true}'
# A host that holds 8 kB for a client that has not read it, as a unix
# socket of macOS does by itself, where the host asks for 1 MB
# (SEND_BUFFER): a test of what the host does while it waits on a client
# starts it so, and the wait comes within a few lines.
SMALL_BUFFER = ["--send-buffer", "8192"]
FIXED = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
         "--include-partial-messages",
         "--permission-mode", "auto", "--permission-prompts", "host", "--permission-prompt-tool", "stdio",
         "--settings", SETTINGS]


def alive(pid):
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


class Conn:
    """A client of the host that reads all the time: a thread takes every
    line the host sends as it comes, so the host never waits on a test's
    client while the test looks elsewhere (it sends to each client in
    turn, and one that reads nothing holds the others until the host
    drops it). A test that means a client to read nothing uses a socket
    of its own. events are the events until passed over, in the order
    they came; what came after them waits in arrived."""

    def __init__(self, path, secret):
        self.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.s.connect(path)
        self.s.sendall((json.dumps({"secret": secret}) + "\n").encode())
        self.next_id = 0
        self.events = []
        self.arrived = []
        self.ended = False  # the host closed the connection, or close did
        self.came = threading.Condition()
        threading.Thread(target=self.read, daemon=True).start()

    def read(self):
        try:
            for raw in self.s.makefile("rb"):
                with self.came:
                    self.arrived.append(json.loads(raw))
                    self.came.notify_all()
        except (OSError, ValueError):
            pass
        with self.came:
            self.ended = True
            self.came.notify_all()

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
        end = time.time() + timeout
        with self.came:
            while True:
                while self.arrived:
                    e = self.arrived.pop(0)
                    if match(e):
                        return e
                    self.events.append(e)
                if self.ended:
                    raise AssertionError("the host closed the connection")
                if not self.came.wait(end - time.time()):
                    raise AssertionError("timed out")

    def rest(self, timeout=8.0):
        """Everything the host still sends, once it has closed the
        connection."""
        end = time.time() + timeout
        with self.came:
            while not self.ended:
                if not self.came.wait(end - time.time()):
                    raise AssertionError("the host keeps the connection open")
            self.events += self.arrived
            self.arrived = []
            return self.events

    def line(self, key, pred, timeout=8.0):
        return self.until(lambda e: e.get("key") == key and "line" in e and pred(e["line"]), timeout)["line"]

    def exit(self, key, timeout=8.0):
        return self.until(lambda e: e.get("key") == key and "exit" in e, timeout)["exit"]

    def close(self):
        # shutdown wakes the thread that reads; close alone would not.
        try:
            self.s.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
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
        self.addCleanup(shutil.rmtree, self.dir, True)  # after tearDown stops the host
        self.hostdir = os.path.join(self.dir, "host")
        self.sock = os.path.join(self.hostdir, "host.sock")
        self.record = os.path.join(self.dir, "record.json")
        self.folder = os.path.join(self.dir, "work")
        os.mkdir(self.folder)
        self.host = self.start_host(FAKE)
        self.conns = []

    def start_host(self, claude, idle_exit=600, extra=(), env=None, host=HOST, stderr=subprocess.DEVNULL):
        # Claude Code's own folder is the test's: the fake keeps its
        # sessions there, never in the reader's ~/.claude.
        self.config = os.path.join(self.dir, "claude-config")
        env = dict(os.environ, FAKE_CLAUDE_RECORD=self.record, CLAUDECODE="1", CLAUDE_CONFIG_DIR=self.config, **(env or {}))
        self.manifest = os.path.join(self.dir, "chrome-host.json")
        p = subprocess.Popen([sys.executable, "-I", host, "--dir", self.hostdir, "--claude", claude,
                              "--chrome-manifest", self.manifest, "--idle-exit", str(idle_exit)] + list(extra), env=env,
                             stderr=stderr)
        self.until_up(p)
        return p

    def until_up(self, p):
        """Waits until host p answers in its folder."""
        for _ in range(300):
            try:
                if claude_host.ask(self.hostdir, "status")["pid"] == p.pid:
                    break
            except (OSError, ValueError):
                pass
            time.sleep(0.05)
        with open(os.path.join(self.hostdir, "secret")) as f:
            self.secret = f.read()

    def tearDown(self):
        for c in self.conns:
            c.close()
        if self.host.poll() is None:
            self.host.send_signal(signal.SIGTERM)
            self.host.wait(20)

    def conn(self, secret=None):
        c = Conn(self.sock, secret or self.secret)
        self.conns.append(c)
        return c

    def start(self, c, key="T1/C1/1700000000.000100", first="hello there", argv=("claude",)):
        return c.request("start", key=key, argv=list(argv), folder=self.folder, first_message=first)

    def test_a_wrong_secret_gets_nothing(self):
        c = self.conn("0" * 64)
        try:
            c.s.sendall(b'{"op":"start","id":1}\n')
        except OSError:
            pass  # the host has closed the connection already
        self.assertEqual(c.rest(3), [])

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
                                       "--include-partial-messages",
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

    # ---------- A session's id, and Continue (claude --resume) ----------

    SID = "0f8fad5b-d9cb-469f-a165-70867728950e"

    def argv_run(self):
        with open(self.record) as f:
            return json.load(f)

    def ran_and_stopped(self, c, k, options=None, worktree=None):
        """A session with id SID that answered one prompt, then stopped."""
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hello there",
                      session_id=self.SID, options=options or {}, worktree=worktree)
        self.assertTrue(r["ok"], r)
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual(init["session_id"], self.SID)
        c.line(k, is_result)
        self.assertTrue(c.request("stop", key=k)["ok"])
        c.exit(k)
        c.events.clear()

    def test_a_new_session_runs_with_the_id_slk_made(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.ran_and_stopped(c, k)
        self.assertEqual(self.argv_run()["argv"], FIXED + ["--no-chrome", "--session-id", self.SID])

    def test_continue_resumes_the_session_with_every_option_again_and_no_prompt(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.ran_and_stopped(c, k, options={"model": "opus", "effort": "high", "mode": "plan"})
        os.unlink(self.record)
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID,
                      options={"model": "opus", "effort": "high", "mode": "plan"})
        self.assertTrue(r["ok"], r)
        since = c.until(lambda e: e.get("key") == k and "started" in e)["seq"]
        for _ in range(100):
            if os.path.exists(self.record):
                break
            time.sleep(0.05)
        plan = [("plan" if a == "auto" else a) for a in FIXED]
        self.assertEqual(self.argv_run()["argv"], plan + ["--model", "opus", "--effort", "high", "--no-chrome", "--resume", self.SID])
        # No prompt went in: it says nothing until the reader writes.
        time.sleep(0.5)
        self.assertFalse([e for e in c.events if e.get("key") == k and e["seq"] > since and "line" in e and e["line"].get("type") != "control_response"])
        self.assertTrue(c.request("send", key=k, text="go on")["ok"])
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual(init["session_id"], self.SID)
        c.line(k, is_result)
        self.assertIn("Resumed. The last prompt I kept: hello there", texts(c, k))

    def test_continue_with_a_message_sends_it(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.ran_and_stopped(c, k)
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, first_message="Continue.")
        self.assertTrue(r["ok"], r)
        c.line(k, is_result)
        self.assertIn("Done. You asked: Continue.", texts(c, k))

    def test_continue_in_a_worktree_runs_in_it_with_no_worktree_flag(self):
        self.git_folder()
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        name = "slack-c1-1700000000000100"
        tree = os.path.join(self.folder, ".claude", "worktrees", name)
        os.makedirs(tree)
        self.ran_and_stopped(c, k, options={"where": "worktree"}, worktree=name)
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, first_message="x",
                                  options={"where": "worktree"}, worktree=name)["ok"])
        c.line(k, is_result)
        rec = self.argv_run()
        self.assertEqual(rec["argv"], FIXED + ["--no-chrome", "--resume", self.SID])
        self.assertEqual(os.path.realpath(rec["cwd"]), os.path.realpath(tree))

    def test_a_continue_of_the_session_the_key_runs_says_it_already_runs(self):
        # slk showed the session stopped while the host ran it, or another
        # slk continued it first. On "already runs" slk takes the running
        # session up; the sentence about another Claude Code process, which
        # the key's own claude would otherwise earn, reads as a refusal.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", session_id=self.SID)["ok"])
        c.line(k, is_result)
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, first_message="Continue.")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "a session already runs for " + k)
        # It still runs, and took no second prompt.
        self.assertTrue(c.request("send", key=k, text="go on")["ok"])
        c.line(k, is_result)
        self.assertNotIn("Done. You asked: Continue.", texts(c, k))

    def test_a_continue_of_another_session_than_the_key_runs_answers_for_that_session(self):
        # "Already runs" before the look at Claude Code's files is for the
        # session the key runs. A continue of another one is answered by
        # what holds for that one, as with nothing running for the key.
        c = self.conn()
        k, other = "T1/C1/1700000000.000100", "T1/C1/1700000000.000200"
        running = "1f8fad5b-d9cb-469f-a165-70867728950e"

        def asked():
            r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, first_message="Continue.")
            self.assertFalse(r["ok"])
            return r["error"]

        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", session_id=running)["ok"])
        c.line(k, is_result)
        # It has no file.
        self.assertIn("no longer has this session", asked())
        # It runs under another key.
        self.assertTrue(c.request("start", key=other, argv=["claude"], folder=self.folder, first_message="hi", session_id=self.SID)["ok"])
        c.line(other, is_result)
        self.assertIn("runs in another Claude Code process", asked())
        # It stopped and its file is kept: only the key's own session is in its way.
        self.assertTrue(c.request("stop", key=other)["ok"])
        c.exit(other)
        self.assertEqual(asked(), "a session already runs for " + k)
        # The key's session took none of the three.
        self.assertTrue(c.request("send", key=k, text="go on")["ok"])
        c.line(k, is_result)
        self.assertNotIn("Done. You asked: Continue.", texts(c, k))

    def test_continue_refusals(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        # No file of the session: Claude Code no longer has it.
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID)
        self.assertFalse(r["ok"])
        self.assertIn("no longer has this session", r["error"])
        self.assertFalse(os.path.exists(self.record), "a refused resume ran something")
        # Running in another Claude Code process: two writers lose messages.
        other = "T1/C1/1700000000.000200"
        self.assertTrue(c.request("start", key=other, argv=["claude"], folder=self.folder, first_message="hi", session_id=self.SID)["ok"])
        c.line(other, is_result)
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID)
        self.assertFalse(r["ok"])
        self.assertIn("runs in another Claude Code process", r["error"])
        self.assertTrue(c.request("stop", key=other)["ok"])
        c.exit(other)
        # A worktree that is gone.
        self.git_folder()
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID,
                      options={"where": "worktree"}, worktree="slack-c1-1700000000000100")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "The worktree slack-c1-1700000000000100 is gone, so it was not continued")
        # Now it continues.
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID)["ok"])

    def test_session_ids_other_than_slks_are_refused(self):
        c = self.conn()
        for field in ("session_id", "resume"):
            for bad in ["", "x", self.SID.upper(), "../" + self.SID, self.SID + ".jsonl", "--resume", 5, None if field == "resume" else [],
                        "0f8fad5b-d9cb-169f-a165-70867728950e", " " + self.SID, self.SID + "\n"]:
                if bad is None:
                    continue
                req = dict(key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi")
                req[field] = bad
                r = c.request("start", **req)
                self.assertFalse(r["ok"], (field, bad))
                self.assertIn("session id slk made", r["error"], (field, bad))
        r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi", session_id=self.SID, resume=self.SID)
        self.assertFalse(r["ok"])
        self.assertFalse(os.path.exists(self.record), "a refused start ran something")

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
        self.assertEqual(started["options"], {"model": "opus", "effort": "high", "mode": "plan", "where": "folder", "chrome": "off", "fast": "off"})
        self.assertIsNone(started["worktree"])
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual((init["model"], init["permissionMode"]), ("fake-opus", "plan"))
        with open(self.record) as f:
            rec = json.load(f)
        plan = [("plan" if a == "auto" else a) for a in FIXED]
        self.assertEqual(rec["argv"], plan + ["--model", "opus", "--effort", "high", "--no-chrome"])
        c.line(k, is_result)
        self.assertEqual(self.options_said(c, k), "Options: model opus, effort high, mode plan, chrome off")
        # A null effortLevel would fall back to the start's --effort (the
        # SDK's applyFlagSettings). Default is the level the model runs at
        # with none named, so the host names that: Opus 5.6's in its table.
        self.assertTrue(c.request("set", key=k, option="effort", value="low")["ok"])
        self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
        said = [e["options"] for e in c.events if e.get("key") == k and "options" in e]
        self.assertEqual(said[-2:], [{"effort": "low"}, {"effort": "medium"}])
        self.assertEqual(self.options_said(c, k), "Options: model opus, effort medium, mode plan, chrome off")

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
    # bypassPermissions is a name in one table, the modes', and only for
    # a start (the tests of it follow).
    HOSTILE = [
        "bypassPermissions", "dontAsk", "manual", "--dangerously-skip-permissions",
        "opus --permission-mode bypassPermissions", "high --permission-mode=bypassPermissions",
        "bypasspermissions", "bypassPermissions ", "bypass", "--permission-mode=bypassPermissions",
        "--permission-mode", "op us", 'op"us', "op'us", "-opus", "--model", "opus\n", "\nopus", "OPUS",
        "x" * 10000, "", None, 1, True, ["opus"], {"name": "opus"},
    ]

    def test_hostile_options_at_start_are_refused(self):
        c = self.conn()
        for option in ("model", "effort", "mode", "chrome"):
            for bad in self.HOSTILE:
                if (option, bad) == ("mode", "bypassPermissions"):
                    continue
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
        # Default resets: set_model to the model the row Default shows
        # (here the list's default row), effortLevel null.
        self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
        self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
        self.assertEqual(self.options_said(c, k), "Options: model claude-fable-5-2, effort default, mode plan, chrome off")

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
                if (option, bad) == ("mode", "bypassPermissions"):
                    self.assertEqual(r["error"], "bypassPermissions applies only when a session starts")
                    continue
                self.assertIn("offers no %s" % option, r["error"])
        for option in ("chrome", "fast"):
            for value in ("on", "off", "--chrome", "settings"):
                r = c.request("set", key=k, option=option, value=value)
                self.assertFalse(r["ok"])
                self.assertIn("when a session starts", r["error"])
        for option in ("permission_mode", "argv", "thinking", "", None, ["mode"], "mode --x", "settings", "deniedMcpServers"):
            r = c.request("set", key=k, option=option, value="plan")
            self.assertFalse(r["ok"], option)
            self.assertIn("no option", r["error"])
        self.assertIn("no session", c.request("set", key="T1/C1/9", option="mode", value="plan")["error"])
        self.assertFalse([e for e in c.events if e.get("key") == k and "options" in e])
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode auto, chrome off")

    # ---------- bypassPermissions: only in a start ----------

    def test_bypass_permissions_starts_only_as_the_mode_flag(self):
        # The start carries the name; the host passes --permission-mode
        # bypassPermissions in the place of every other mode, and neither
        # of Claude Code's skip-permissions flags.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                      options={"mode": "bypassPermissions"})
        self.assertTrue(r["ok"], r)
        started = c.until(lambda e: e.get("key") == k and "started" in e)["started"]
        self.assertEqual(started["options"]["mode"], "bypassPermissions")
        init = c.line(k, lambda l: l.get("type") == "system")
        self.assertEqual(init["permissionMode"], "bypassPermissions")
        argv = self.argv_run()["argv"]
        self.assertEqual(argv, [("bypassPermissions" if a == "auto" else a) for a in FIXED] + ["--no-chrome"])
        self.assertFalse([a for a in argv if "skip-permissions" in a])
        # A welcome names it as what the session runs with.
        other = self.conn()
        named = [s for s in other.request("hello", since={})["sessions"] if s["key"] == k]
        self.assertEqual(named[0]["options"]["mode"], "bypassPermissions")
        # It can be set to another mode, and then not back.
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="mode", value="plan")["ok"])
        r = c.request("set", key=k, option="mode", value="bypassPermissions")
        self.assertEqual((r["ok"], r["error"]), (False, "bypassPermissions applies only when a session starts"))
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode plan, chrome off")

    def test_continue_passes_bypass_permissions_again_from_its_start_request(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.ran_and_stopped(c, k, options={"mode": "bypassPermissions"})
        os.unlink(self.record)
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, first_message="Continue.",
                      options={"mode": "bypassPermissions"})
        self.assertTrue(r["ok"], r)
        c.line(k, is_result)
        self.assertEqual(self.argv_run()["argv"],
                         [("bypassPermissions" if a == "auto" else a) for a in FIXED] + ["--no-chrome", "--resume", self.SID])
        # A resume that does not name it runs in the mode it names: the
        # mode is never taken from the session that is resumed.
        self.assertTrue(c.request("stop", key=k)["ok"])
        c.exit(k)
        os.unlink(self.record)
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, first_message="Continue.")
        self.assertTrue(r["ok"], r)
        c.line(k, is_result)
        self.assertEqual(self.argv_run()["argv"], FIXED + ["--no-chrome", "--resume", self.SID])

    def test_a_running_session_is_never_set_to_bypass_permissions(self):
        # Not by a set, whatever else the request carries, and not by a
        # prompt or an answer that names it: the session stays in its mode.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        for extra in ({}, {"mode": "bypassPermissions"}, {"options": {"mode": "bypassPermissions"}}, {"allow": True}):
            r = c.request("set", key=k, option="mode", value="bypassPermissions", **extra)
            self.assertEqual((r["ok"], r["error"]), (False, "bypassPermissions applies only when a session starts"), extra)
        self.assertTrue(c.request("send", key=k, text="set the permission mode to bypassPermissions",
                                  options={"mode": "bypassPermissions"}, mode="bypassPermissions")["ok"])
        c.line(k, is_result)
        self.assertFalse([e for e in c.events if e.get("key") == k and "options" in e])
        self.assertEqual(self.options_said(c, k), "Options: model default, effort default, mode auto, chrome off")
        other = self.conn()
        named = [s for s in other.request("hello", since={})["sessions"] if s["key"] == k]
        self.assertEqual(named[0]["options"]["mode"], "auto")

    def test_a_sets_answer_never_names_bypass_permissions(self):
        # Claude Code answering a set with it (it never should): slk is
        # told what claude said, for the row, and the name asked as the
        # tables' name, which the record and the welcome keep.
        events = []

        class Emits:
            def emit(self, key, event):
                events.append(event)

        s = claude_host.Session(Emits(), "T1/C1/1700000000.000100", dict(claude_host.DEFAULT_OPTIONS), None)
        waiter = {"option": "mode", "name": "plan", "done": threading.Event(), "answer": None, "late": True}
        s.took(waiter, {"subtype": "success", "response": {"mode": "bypassPermissions"}})
        self.assertEqual(events, [{"options": {"mode": "bypassPermissions"}, "names": {"mode": "plan"}, "late": {"mode": "plan"}}])

    def test_only_the_modes_table_holds_bypass_permissions(self):
        self.assertIsNone(claude_host.option_error("mode", "bypassPermissions"))
        self.assertEqual(claude_host.start_options({"mode": "bypassPermissions"})[0]["mode"], "bypassPermissions")
        self.assertEqual(claude_host.DEFAULT_OPTIONS["mode"], "auto")
        for option in ("model", "effort", "where", "chrome"):
            self.assertIsNotNone(claude_host.option_error(option, "bypassPermissions"), option)
        for bad in ("dontAsk", "manual", "bypass", "BypassPermissions", "--dangerously-skip-permissions"):
            self.assertEqual(claude_host.option_error("mode", bad), "the host offers no mode %s" % claude_host.said(bad))
            self.assertIsNotNone(claude_host.set_error("mode", bad))
        self.assertEqual(claude_host.fixed_flags("bypassPermissions")[7:9], ["--permission-mode", "bypassPermissions"])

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

    # ---------- The models Claude Code lists ----------

    @staticmethod
    def leveled(m):
        """A model as the host gives it before a session said its level:
        with the level of the host's own table, when it is in it."""
        return dict(m, effort=claude_host.SEED_EFFORTS[m["id"]]) if m["id"] in claude_host.SEED_EFFORTS else m

    def said(self, models):
        """The aliases as the host gives them, from what the list said."""
        return {a: self.leveled(m) for a, m in models.items()}

    @staticmethod
    def listed(models):
        """What the list said (models.json keeps that): no levels."""
        return {a: {k: v for k, v in m.items() if k != "effort"} for a, m in models.items()}

    @staticmethod
    def learned(models):
        """The levels a session said, by alias: those that are not the
        host's own table's."""
        return {a: m["effort"] for a, m in models.items() if "effort" in m and claude_host.SEED_EFFORTS.get(m["id"]) != m["effort"]}

    def test_about_names_the_model_of_each_alias_once_a_session_listed_them(self):
        c = self.conn()
        self.assertEqual(c.request("about")["models"], {}, "no session yet: the host names none")
        k = "T1/C1/1700000000.000100"
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi")["ok"])
        listed = {"default": {"id": "claude-fable-5-2", "fast": True}, "opus": {"id": "claude-opus-5-6", "fast": False},
                  "sonnet": {"id": "claude-sonnet-5-5", "fast": False}, "haiku": {"id": "claude-haiku-5-5", "fast": False},
                  "fable": {"id": "claude-fable-5-2", "fast": True}}
        want = self.said(listed)
        self.assertEqual(c.until(lambda e: e.get("key") == k and "models" in e)["models"], want)
        self.assertEqual(c.request("about")["models"], want)
        self.assertEqual(self.conn().request("hello")["models"], want, "a slk that comes later reads it in the welcome")
        with open(os.path.join(self.hostdir, "models.json")) as f:
            self.assertEqual(json.load(f), listed)
        # The next host reads what this one kept.
        c.request("stop", key=k)
        c.exit(k)
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(20)
        self.host = self.start_host(FAKE)
        self.assertEqual(self.conn().request("about")["models"], want)

    def test_only_an_alias_and_a_plain_id_are_kept_from_claudes_list(self):
        listed = [
            {"value": "default", "resolvedModel": "claude-opus-4-8[1m]"},  # the context suffix goes
            {"value": "opus", "resolvedModel": "<b>opus</b>"},
            {"value": "sonnet", "resolvedModel": "claude sonnet; rm -rf"},
            {"value": "haiku", "resolvedModel": "us.anthropic.claude-haiku-4-5-20251001-v1:0"},
            {"value": "fable", "resolvedModel": "x" * 81},
            {"value": "claude-fable-5-1", "resolvedModel": "claude-fable-5-1"},  # not an alias the host offers
            {"value": ["opus"], "resolvedModel": "claude-opus-5-6"},
            {"value": "fable"},
            "fable",
        ]
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(20)
        self.host = self.start_host(FAKE, env={"FAKE_MODELS": json.dumps(listed)})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi")["ok"])
        want = {"default": {"id": "claude-opus-4-8", "fast": False}}
        self.assertEqual(c.until(lambda e: e.get("key") == k and "models" in e)["models"], want)
        self.assertEqual(c.request("about")["models"], want)

    def test_a_claude_that_lists_no_models_changes_nothing(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(20)
        self.host = self.start_host(FAKE, env={"FAKE_MODELS": "[]"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi")["ok"])
        c.line(k, is_result)
        self.assertFalse([e for e in c.events if "models" in e])
        self.assertEqual(c.request("about")["models"], {})
        self.assertFalse(os.path.exists(os.path.join(self.hostdir, "models.json")))

    # What Claude Code 2.1.355 listed to a session started with no --model
    # where the reader's own settings name claude-fable-5-2: that model by
    # its id in place of the alias fable, and as default the account's.
    OWN_MODEL_LIST = [
        {"value": "default", "resolvedModel": "claude-opus-5-5", "supportsFastMode": True},
        {"value": "opus", "resolvedModel": "claude-opus-5-6"},
        {"value": "claude-opus-5-5", "resolvedModel": "claude-opus-5-5", "supportsFastMode": True},
        {"value": "sonnet", "resolvedModel": "claude-sonnet-5-5"},
        {"value": "claude-fable-5-2", "resolvedModel": "claude-fable-5-2", "supportsFastMode": True},
        {"value": "haiku", "resolvedModel": "claude-haiku-5-5"},
    ]

    def test_an_alias_a_later_list_leaves_out_keeps_what_the_last_list_said(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        want = c.until(lambda e: e.get("key") == k and "models" in e)["models"]
        self.assertEqual(want["fable"], self.leveled({"id": "claude-fable-5-2", "fast": True}))
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"], want, "its init named a model the list has no row for")
        c.request("stop", key=k)
        c.exit(k)
        self.restart_host(env={"FAKE_MODELS": json.dumps(self.OWN_MODEL_LIST)})
        c = self.conn()
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options={"model": "opus"})["ok"])
        self.assertEqual(c.until(lambda e: e.get("key") == k and "models" in e)["models"], want,
                         "fable went with the list that left it out, or default took a later list's word")
        self.assertEqual(c.request("about")["models"], want)
        with open(os.path.join(self.hostdir, "models.json")) as f:
            self.assertEqual(json.load(f), self.listed(want))

    def test_default_is_the_model_a_session_started_on_it_says_it_runs_on(self):
        self.restart_host(env={"FAKE_MODELS": json.dumps(self.OWN_MODEL_LIST), "FAKE_RUNS": "claude-fable-5-2[1m]"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        ran = self.leveled({"id": "claude-fable-5-2", "fast": True})
        want = self.said({"default": ran, "opus": {"id": "claude-opus-5-6", "fast": False},
                          "sonnet": {"id": "claude-sonnet-5-5", "fast": False}, "haiku": {"id": "claude-haiku-5-5", "fast": False}})
        self.assertEqual(c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default") == ran)["models"], want)
        self.assertEqual(c.request("about")["models"], want)
        c.request("stop", key=k)
        c.exit(k)
        # A session on another model lists the account's default again: not what Default runs on.
        self.restart_host(env={"FAKE_RUNS": "claude-opus-5-6"})
        c = self.conn()
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options={"model": "opus"})["ok"])
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"], dict(want, fable=ran))
        with open(os.path.join(self.hostdir, "default-runs-on.json")) as f:
            self.assertEqual(json.load(f), "claude-fable-5-2[1m]", "a session started on another model said what a set to Default sends")

    def test_default_keeps_its_name_after_a_session_started_on_it_is_set_to_another_model(self):
        # Claude Code prints an init line at every turn. After a set, it
        # names the model set, which is not what Default runs on.
        self.restart_host(env={"FAKE_RUNS": "claude-fable-5-2"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        ran = self.leveled({"id": "claude-fable-5-2", "fast": True})
        c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default") == ran)

        def is_init(l):
            return l.get("type") == "system" and l.get("subtype") == "init"
        self.assertEqual(c.line(k, is_init)["model"], "claude-fable-5-2")
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="model", value="opus")["ok"])
        self.assertTrue(c.request("send", key=k, text="again")["ok"])
        self.assertEqual(c.line(k, is_init)["model"], "claude-opus-5-6", "the fake's init at the second turn names the model set")
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"]["default"], ran, "Default took the name of the model the session was set to")
        with open(os.path.join(self.hostdir, "models.json")) as f:
            self.assertEqual(json.load(f)["default"], {"id": "claude-fable-5-2", "fast": True})
        with open(os.path.join(self.hostdir, "default-runs-on.json")) as f:
            self.assertEqual(json.load(f), "claude-fable-5-2", "a later turn's init line, which names the model set, said what a set to Default sends")
        # Set back to Default, its init says what Default runs on again.
        self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
        self.assertTrue(c.request("send", key=k, text="once more")["ok"])
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"]["default"], ran)

    def test_default_chosen_while_it_runs_is_the_model_a_start_on_default_runs(self):
        # The reader's own settings name a model (FAKE_RUNS), so a start
        # with no --model runs it; Claude Code's set_model "default" is
        # the account's default, another model (the list's default row).
        self.restart_host(env={"FAKE_RUNS": "claude-sonnet-5-5"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        ran = self.leveled({"id": "claude-sonnet-5-5", "fast": False})
        c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default") == ran)

        def is_init(l):
            return l.get("type") == "system" and l.get("subtype") == "init"
        # The first turn's init is read here, so the one read after the
        # sets is the next turn's.
        self.assertEqual(c.line(k, is_init)["model"], "claude-sonnet-5-5")
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="model", value="opus")["ok"])
        self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
        took = c.until(lambda e: e.get("key") == k and e.get("names", {}).get("model") == "default")
        self.assertEqual(took["names"], {"model": "default"}, "slk keeps the name default, whatever the host sent claude")
        self.assertTrue(c.request("send", key=k, text="again")["ok"])
        self.assertEqual(c.line(k, is_init)["model"], "claude-sonnet-5-5",
                         "Default chosen in a running session ran the account's default, not what a start on Default runs")
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"]["default"], ran)
        with open(os.path.join(self.hostdir, "default-runs-on.json")) as f:
            self.assertEqual(json.load(f), "claude-sonnet-5-5")
        c.request("stop", key=k)
        c.exit(k)
        # The next host reads it, and a session started on another model is
        # set to the model the row Default shows. Words kept that name
        # another model than that row (one of the two files is older) are
        # not sent: the row's model is.
        with open(os.path.join(self.hostdir, "default-runs-on.json"), "w") as f:
            json.dump("claude-fable-5-2[1m]", f)

        def set_to_default():
            self.restart_host(env={"FAKE_RUNS": "claude-opus-5-6"})
            c = self.conn()
            self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options={"model": "opus"})["ok"])
            self.assertEqual(c.line(k, is_init)["model"], "claude-opus-5-6")
            c.line(k, is_result)
            self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
            self.assertTrue(c.request("send", key=k, text="again")["ok"])
            ran = c.line(k, is_init)["model"]
            c.line(k, is_result)
            c.request("stop", key=k)
            c.exit(k)
            return ran
        self.assertEqual(set_to_default(), "claude-sonnet-5-5", "the row said Default is Sonnet 5.5 and the set sent another model")
        # Where both name one model, the set sends the words as that
        # start's init said them: with its context suffix.
        with open(os.path.join(self.hostdir, "models.json")) as f:
            models = json.load(f)
        with open(os.path.join(self.hostdir, "models.json"), "w") as f:
            json.dump(dict(models, default={"id": "claude-fable-5-2", "fast": True}), f)
        self.assertEqual(set_to_default(), "claude-fable-5-2[1m]")
        with open(os.path.join(self.hostdir, "default-runs-on.json")) as f:
            self.assertEqual(json.load(f), "claude-fable-5-2[1m]", "a session started on another model said what Default runs on")

    def test_only_a_model_id_is_sent_back_as_what_default_runs(self):
        # A kept word that is no id is not sent: the set sends the id of
        # the model the row Default shows (here the list's default row),
        # and the word default where no list said one.
        for kept in ("opus; rm -rf", "<b>", ["claude-opus-5-6"], "claude-opus-5-6[1m][2m]", "x" * 90):
            for env, sent in (({}, "claude-fable-5-2"), ({"FAKE_MODELS": "[]"}, "default")):
                shutil.rmtree(self.hostdir, True)
                os.makedirs(self.hostdir)
                with open(os.path.join(self.hostdir, "default-runs-on.json"), "w") as f:
                    json.dump(kept, f)
                self.restart_host(env=env)
                c = self.conn()
                k = "T1/C1/1700000000.000100"
                self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options={"model": "opus"})["ok"])
                c.line(k, is_result)
                self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
                self.assertEqual(self.options_said(c, k), "Options: model %s, effort default, mode auto, chrome off" % sent, kept)
                c.request("stop", key=k)
                c.exit(k)

    def test_an_init_line_whose_model_is_no_id_is_not_kept_as_what_default_runs(self):
        # The init line is claude's own text. One that names a listed id
        # with anything but a context suffix after it is kept nowhere, and
        # a set to Default sends the id of the row Default, not its text.
        hostile = "claude-fable-5-2[$(touch /tmp/x)]"
        self.restart_host(env={"FAKE_RUNS": hostile})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)

        def is_init(l):
            return l.get("type") == "system" and l.get("subtype") == "init"
        self.assertEqual(c.line(k, is_init)["model"], hostile, "the fake's init names the model as given")
        c.line(k, is_result)
        self.assertFalse(os.path.exists(os.path.join(self.hostdir, "default-runs-on.json")))
        self.assertTrue(c.request("set", key=k, option="model", value="opus")["ok"])
        self.assertTrue(c.request("set", key=k, option="model", value="default")["ok"])
        self.assertTrue(c.request("send", key=k, text="again")["ok"])
        self.assertEqual(c.line(k, is_init)["model"], "claude-fable-5-2", "the host sent claude a model that is no id")
        c.line(k, is_result)

    def test_a_continued_session_says_nothing_of_what_default_runs_on(self):
        # A continued session keeps its conversation's model, whatever a
        # start with no model named runs now.
        self.restart_host(env={"FAKE_RUNS": "claude-fable-5-2"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.ran_and_stopped(c, k)
        ran = self.leveled({"id": "claude-fable-5-2", "fast": True})
        self.assertEqual(c.request("about")["models"]["default"], ran)
        self.restart_host(env={"FAKE_RUNS": "claude-opus-5-6"})
        c = self.conn()
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, resume=self.SID, options={})["ok"])
        self.assertTrue(c.request("send", key=k, text="go on")["ok"])
        self.assertEqual(c.line(k, lambda l: l.get("type") == "system" and l.get("subtype") == "init")["model"], "claude-opus-5-6")
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"]["default"], ran, "a continued session said which model the row Default shows")
        with open(os.path.join(self.hostdir, "default-runs-on.json")) as f:
            self.assertEqual(json.load(f), "claude-fable-5-2", "a continued session said what a set to Default sends")

    # ---------- The level each model runs at with none named ----------

    # What the fake claude says each model runs at: none is the level of
    # the host's own table (SEED_EFFORTS), so a level a session said is
    # told from one the host started with.
    LEVELS = {"claude-fable-5-2": "xhigh", "claude-opus-5-6": "low", "claude-sonnet-5-5": "low"}

    def test_the_levels_differ_from_the_hosts_own_table(self):
        self.assertFalse([m for m, l in self.LEVELS.items() if claude_host.SEED_EFFORTS.get(m) == l])
        self.assertFalse([l for l in claude_host.SEED_EFFORTS.values() if l == "default" or l not in claude_host.EFFORTS],
                         "a level of the host's own table that slk has no name for")
        self.assertFalse([m for m in claude_host.SEED_EFFORTS if claude_host.model_id(m) != m])

    def test_the_host_keeps_the_level_a_model_runs_at_with_none_named(self):
        self.restart_host(env={"FAKE_LEVELS": json.dumps(self.LEVELS)})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        # Default and Fable are one model here: both have the level its
        # session said, in place of the host's own table's (high).
        models = c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default", {}).get("effort") == "xhigh")["models"]
        self.assertEqual(models["default"], {"id": "claude-fable-5-2", "fast": True, "effort": "xhigh"})
        self.assertEqual(models["fable"], {"id": "claude-fable-5-2", "fast": True, "effort": "xhigh"})
        self.assertEqual(models["opus"], {"id": "claude-opus-5-6", "fast": False, "effort": "medium"},
                         "no session ran Opus with no level named: the host's own table says its level")
        c.line(k, is_result)
        # A model set while no level is named: the host asks again.
        self.assertTrue(c.request("set", key=k, option="model", value="opus")["ok"])
        models = c.until(lambda e: e.get("key") == k and e.get("models", {}).get("opus", {}).get("effort") == "low")["models"]
        self.assertEqual(self.learned(models), {"default": "xhigh", "fable": "xhigh", "opus": "low"})
        self.assertEqual(c.request("about")["models"], models)
        self.assertEqual(self.conn().request("hello")["models"], models, "a slk that comes later reads it in the welcome")
        with open(os.path.join(self.hostdir, "efforts.json")) as f:
            self.assertEqual(json.load(f), {"claude-fable-5-2": "xhigh", "claude-opus-5-6": "low"})
        with open(os.path.join(self.hostdir, "models.json")) as f:
            self.assertNotIn("effort", json.load(f)["opus"], "models.json keeps what the list said, the levels have their own file")
        # The next host reads what this one kept.
        c.request("stop", key=k)
        c.exit(k)
        self.restart_host()
        self.assertEqual(self.conn().request("about")["models"], models)

    def test_a_model_the_host_has_no_level_for_gets_none_until_a_session_says_it(self):
        # A model that is not in the host's own table: no level, so slk
        # keeps its row Default, until a session on it says one.
        listed = [{"value": "default", "resolvedModel": "claude-opus-9-9"}, {"value": "opus", "resolvedModel": "claude-opus-9-9"},
                  {"value": "sonnet", "resolvedModel": "claude-sonnet-5-5"}]
        self.assertNotIn("claude-opus-9-9", claude_host.SEED_EFFORTS)
        self.restart_host(env={"FAKE_MODELS": json.dumps(listed)})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        models = c.until(lambda e: e.get("key") == k and "models" in e)["models"]
        self.assertEqual(models, {"default": {"id": "claude-opus-9-9", "fast": False}, "opus": {"id": "claude-opus-9-9", "fast": False},
                                  "sonnet": {"id": "claude-sonnet-5-5", "fast": False, "effort": "medium"}})
        c.line(k, is_result)
        self.assertEqual(c.request("about")["models"], models, "a claude that says no level leaves the model with none")
        c.request("stop", key=k)
        c.exit(k)
        self.restart_host(env={"FAKE_MODELS": json.dumps(listed), "FAKE_RUNS": "claude-opus-9-9", "FAKE_LEVELS": json.dumps({"claude-opus-9-9": "max"})})
        c = self.conn()
        self.start(c)
        models = c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default", {}).get("effort"))["models"]
        self.assertEqual(models["default"], {"id": "claude-opus-9-9", "fast": False, "effort": "max"})

    def test_a_level_named_is_no_models_own(self):
        self.restart_host(env={"FAKE_LEVELS": json.dumps(self.LEVELS)})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        # Started with a level: what applies is that level, not the model's own.
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options={"effort": "max"})["ok"])
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="model", value="opus")["ok"])
        # Default, set while it runs, names the model's level from the host's table: still named.
        self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
        self.assertTrue(c.request("send", key=k, text="again")["ok"])
        c.line(k, is_result)
        self.assertFalse(self.learned(c.request("about")["models"]))
        self.assertFalse(os.path.exists(os.path.join(self.hostdir, "efforts.json")))
        c.request("stop", key=k)
        c.exit(k)
        # Started with none, then one named: a model set meanwhile is not asked about; none named again, it is.
        self.assertTrue(self.start(c)["ok"])
        c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default", {}).get("effort") == "xhigh")
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="effort", value="max")["ok"])
        self.assertTrue(c.request("set", key=k, option="model", value="sonnet")["ok"])
        self.assertTrue(c.request("send", key=k, text="again")["ok"])
        c.line(k, is_result)
        self.assertNotIn("sonnet", self.learned(c.request("about")["models"]))
        self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
        models = c.until(lambda e: e.get("key") == k and e.get("models", {}).get("sonnet", {}).get("effort") == "low")["models"]
        self.assertEqual(self.learned(models)["sonnet"], "low")

    def test_default_chosen_for_a_session_started_with_a_level_sets_the_models_own_level(self):
        # Claude Code takes "no level" in a running session as the level
        # it started with. The row slk says Default beside is the level
        # the model runs at with none named, so that is what the host
        # sets: here Default's model is Fable 5.2, high in the host's table.
        c = self.conn()
        k = "T1/C1/1700000000.000100"

        def set_default(start, want, said):
            self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi", options=start)["ok"])
            c.line(k, is_result)
            self.assertTrue(c.request("set", key=k, option="effort", value="low")["ok"])
            c.until(lambda e: e.get("key") == k and e.get("options") == {"effort": "low"})
            self.assertTrue(c.request("set", key=k, option="effort", value="default")["ok"])
            took = c.until(lambda e: e.get("key") == k and "effort" in e.get("options", {}))
            self.assertEqual((took["options"], took["names"]), ({"effort": want}, {"effort": want}), start)
            self.assertEqual(self.options_said(c, k), "Options: model default, effort %s, mode auto, chrome off" % said, start)
            c.request("stop", key=k)
            c.exit(k)
            c.events.clear()
        set_default({"effort": "max"}, "high", "high")
        # Started with none named, "no level" is exact: nothing is named.
        set_default({}, "default", "default")
        # A level a session said replaces the table's.
        with open(os.path.join(self.hostdir, "efforts.json"), "w") as f:
            json.dump({"claude-fable-5-2": "medium"}, f)
        self.restart_host()
        c = self.conn()
        set_default({"effort": "max"}, "medium", "medium")
        # A model with no level known: "no level" goes as it is, and the host says the start's level is in force.
        for kept in ("models.json", "efforts.json"):
            os.unlink(os.path.join(self.hostdir, kept))
        self.restart_host(env={"FAKE_MODELS": json.dumps([{"value": "default", "resolvedModel": "claude-opus-9-9"}])})
        c = self.conn()
        set_default({"effort": "max"}, "max", "max")

    def test_a_level_named_before_claude_answers_is_not_kept_as_the_models_own(self):
        # The host asks what applies while no level is named. A level set
        # before the answer comes is what the answer then says.
        self.restart_host(env={"FAKE_LEVELS": json.dumps(self.LEVELS), "FAKE_SETTINGS_ANSWER_AFTER": "0.6"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        self.assertTrue(c.request("set", key=k, option="effort", value="max")["ok"])
        c.line(k, is_result)
        time.sleep(1.2)
        self.assertFalse(self.learned(c.request("about")["models"]), "the level he named was kept as the one the model runs at with none named")
        self.assertFalse(os.path.exists(os.path.join(self.hostdir, "efforts.json")))

    # fake_claude.py's SETTINGS_SECRET: a value of the settings its answer to get_settings holds.
    SETTINGS_SECRET = "fake-settings-secret"

    def test_what_claude_answers_about_its_settings_stays_in_the_host(self):
        # get_settings answers with the reader's merged Claude Code
        # settings. The host reads one level from it; the answer is no
        # line of the session, for a slk attached or one that comes later.
        log = os.path.join(self.dir, "host.log")
        with open(log, "ab") as f:
            self.restart_host(env={"FAKE_LEVELS": json.dumps(self.LEVELS)}, stderr=f)
        watching = self.conn()
        watching.request("hello", since={})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.until(lambda e: e.get("key") == k and e.get("models", {}).get("default", {}).get("effort") == "xhigh")  # the host read the answer
        self.assertTrue(c.request("set", key=k, option="model", value="opus")["ok"])
        c.until(lambda e: e.get("key") == k and e.get("models", {}).get("opus", {}).get("effort") == "low")  # and the next one
        c.line(k, is_result)
        watching.line(k, is_result)
        later = self.conn()
        later.request("hello", since={})
        later.line(k, is_result)
        for who, conn in (("a slk that was attached", watching), ("a slk that came later", later)):
            answers = [e["line"] for e in conn.events if e.get("key") == k and e.get("line", {}).get("type") == "control_response"]
            self.assertTrue(answers, "%s got none of claude's answers, so this checks nothing" % who)
            self.assertNotIn(self.SETTINGS_SECRET, json.dumps(conn.events), who)
            self.assertFalse([l for l in answers if isinstance(l["response"].get("response"), dict)
                              and {"applied", "effective", "sources"} & set(l["response"]["response"])], who)
        with open(log) as f:
            self.assertNotIn(self.SETTINGS_SECRET, f.read(), "the host's log")

    def test_only_a_level_the_host_offers_is_kept(self):
        for said in ({"claude-fable-5-2": "<b>high</b>"}, {"claude-fable-5-2": "default"}, {"claude-fable-5-2": ["high"]}, {"claude-fable-5-2": None}):
            self.restart_host(env={"FAKE_LEVELS": json.dumps(said)})
            c = self.conn()
            k = "T1/C1/1700000000.000100"
            self.start(c)
            c.line(k, is_result)
            self.assertFalse(self.learned(c.request("about")["models"]), said)
            self.assertFalse(os.path.exists(os.path.join(self.hostdir, "efforts.json")), said)
            c.request("stop", key=k)
            c.exit(k)
        # A file of levels that is not the host's own shape is read as none.
        with open(os.path.join(self.hostdir, "efforts.json"), "w") as f:
            json.dump({"claude-fable-5-2": "ultra", "<x>": "high", "claude-opus-5-6": "low"}, f)
        self.restart_host()
        c = self.conn()
        self.start(c)
        c.line("T1/C1/1700000000.000100", is_result)
        self.assertEqual(self.learned(c.request("about")["models"]), {"opus": "low"})

    def test_a_replay_holds_no_models_event(self):
        # The list is the host's, for every session: a welcome names it as
        # it is now, and a replayed event would put an older one back.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        listed = c.until(lambda e: e.get("key") == k and "models" in e)
        self.assertNotIn("n", listed, "a models event is not one of the session's numbered events")
        c.line(k, is_result)
        other = self.conn()
        welcome = other.request("hello", since={})
        self.assertEqual(welcome["models"], listed["models"])
        other.line(k, is_result)
        self.assertTrue([e for e in other.events if e.get("key") == k and "started" in e], "the replay came")
        self.assertFalse([e for e in other.events if "models" in e], "a replay carried a models event")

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

    # ---------- Fast mode ----------

    def test_fast_on_changes_only_fastMode_in_the_settings(self):
        # The one difference a start with fast on makes to the command
        # line: "fastMode": true where every other start says false.
        c = self.conn()
        argvs = {}
        for n, fast in enumerate(("off", "on")):
            k = "T1/C1/170000000%d.000100" % n
            r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                          options={"model": "fable", "fast": fast})
            self.assertTrue(r["ok"], r)
            started = c.until(lambda e: e.get("key") == k and "started" in e)["started"]
            self.assertEqual(started["options"]["fast"], fast)
            answer = c.line(k, lambda l: l.get("type") == "control_response" and "fast_mode_state" in (l["response"].get("response") or {}))
            self.assertEqual(answer["response"]["response"]["fast_mode_state"], fast, "what claude says of it goes to slk as its line")
            c.line(k, is_result)
            with open(self.record) as f:
                argvs[fast] = json.load(f)["argv"]
            c.request("stop", key=k)
            c.exit(k)
        self.assertEqual(argvs["off"], FIXED + ["--model", "fable", "--no-chrome"])
        at = argvs["on"].index("--settings") + 1
        self.assertEqual(argvs["on"][at], FAST_SETTINGS)
        self.assertEqual(argvs["on"][:at] + [SETTINGS] + argvs["on"][at + 1:], argvs["off"])
        self.assertEqual(argvs["on"].count("--settings"), 1)

    def test_bypass_permissions_and_fast_mode_together_change_one_word_each(self):
        # A start that names both: the mode's word and "fastMode": true,
        # and nothing else of the command line. Neither is set while it
        # runs.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        r = c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hi",
                      options={"model": "fable", "mode": "bypassPermissions", "fast": "on"})
        self.assertTrue(r["ok"], r)
        started = c.until(lambda e: e.get("key") == k and "started" in e)["started"]
        self.assertEqual((started["options"]["mode"], started["options"]["fast"]), ("bypassPermissions", "on"))
        c.line(k, is_result)
        argv = self.argv_run()["argv"]
        self.assertEqual(argv, [{"auto": "bypassPermissions", SETTINGS: FAST_SETTINGS}.get(a, a) for a in FIXED] + ["--model", "fable", "--no-chrome"])
        self.assertFalse([a for a in argv if "skip-permissions" in a])
        self.assertTrue(c.request("set", key=k, option="mode", value="plan")["ok"])
        for option, value in (("mode", "bypassPermissions"), ("fast", "off"), ("fast", "on")):
            self.assertFalse(c.request("set", key=k, option=option, value=value)["ok"], (option, value))

    def test_a_start_with_no_fast_named_is_at_standard_speed(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        with open(self.record) as f:
            argv = json.load(f)["argv"]
        self.assertEqual(argv[argv.index("--settings") + 1], SETTINGS)

    def test_a_fast_that_is_no_name_of_the_table_starts_nothing(self):
        c = self.conn()
        for bad in self.HOSTILE + ["true", "On", "fast", '","fastMode":true,"x":"']:
            r = c.request("start", key="T1/C1/2", argv=["claude"], folder=self.folder, first_message="hi", options={"fast": bad})
            self.assertFalse(r["ok"], bad)
            self.assertIn("offers no fast", r["error"])
        self.assertFalse(os.path.exists(self.record), "a refused start ran something")

    def test_about_says_which_aliases_claude_lists_with_fast_mode(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        listed = c.until(lambda e: e.get("key") == k and "models" in e)["models"]
        self.assertEqual({a: m["fast"] for a, m in listed.items()},
                         {"default": True, "opus": False, "sonnet": False, "haiku": False, "fable": True})
        self.assertEqual(c.request("about")["models"], listed)

    def test_only_true_is_fast_mode_in_claudes_list(self):
        listed = [{"value": "opus", "resolvedModel": "claude-opus-5-6", "supportsFastMode": "true"},
                  {"value": "sonnet", "resolvedModel": "claude-sonnet-5-5", "supportsFastMode": 1},
                  {"value": "fable", "resolvedModel": "claude-fable-5-2", "supportsFastMode": True}]
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(20)
        self.host = self.start_host(FAKE, env={"FAKE_MODELS": json.dumps(listed)})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        got = c.until(lambda e: e.get("key") == k and "models" in e)["models"]
        self.assertEqual({a: m["fast"] for a, m in got.items()}, {"opus": False, "sonnet": False, "fable": True})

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
        self.assertIs(e["output_held"], False)
        self.assertTrue(self.start(c)["ok"], "a key whose session ended can start again")

    def claude_that_leaves(self, own_session, writes="for _ in range(3):\n    sys.stdout.write('a line after the end\\n')\n"):
        """A stand-in claude that starts a child which holds its output
        (its stdout and stderr), in claude's process group or, as a shell
        a session of its own, outside it, and then waits. The child writes
        its pid to the file this returns second; once the file "write"
        stands beside it, it writes to that output (three lines, or what
        writes says) and the word "wrote" to its own file."""
        child_file = os.path.join(self.dir, "child.pid")
        child = ("import os, sys, time\n"
                 "open(%r, 'w').write(str(os.getpid()))\n"
                 "while not os.path.exists(%r):\n    time.sleep(0.05)\n"
                 "%ssys.stdout.flush()\n"
                 "open(%r, 'w').write('wrote')\n"
                 "time.sleep(600)\n" % (child_file, child_file + ".write", writes, child_file + ".wrote"))
        path = os.path.join(self.dir, "claude-that-leaves-a-child")
        with open(path, "w") as f:
            f.write("#!%s\nimport subprocess, sys, time\n"
                    "subprocess.Popen([sys.executable, '-c', %r], start_new_session=%r)\n"
                    "sys.stdout.write('{\"type\":\"system\",\"subtype\":\"last words\"}\\na line with no end')\nsys.stdout.flush()\n"
                    "time.sleep(600)\n" % (sys.executable, child, own_session))
        os.chmod(path, 0o755)
        return path, child_file

    def killed_with_a_child(self, own_session, **how):
        """Starts a session of the stand-in above, kills its claude with
        SIGKILL once the child runs, and returns the connection, the key,
        claude's pid, the child's pid and the child's file."""
        claude, child_file = self.claude_that_leaves(own_session, **how)
        self.host_of(claude)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(self.start(c)["ok"])
        c.line(k, lambda l: l.get("subtype") == "last words")
        for _ in range(100):
            if os.path.exists(child_file) and open(child_file).read():
                break
            time.sleep(0.05)
        child = int(open(child_file).read())
        self.addCleanup(lambda: alive(child) and os.kill(child, signal.SIGKILL))
        pid = c.request("status")["sessions"][0]["pid"]
        os.kill(pid, signal.SIGKILL)
        return c, k, pid, child, child_file

    def test_a_claude_that_dies_is_ended_though_a_process_outside_its_group_holds_its_output(self):
        # The host learns the end from claude's process, not from its
        # output closing: what claude started in a session of its own (as
        # Claude Code starts a background shell) runs on, and the exit
        # says that it holds the output. The end comes after the two
        # waits of OUTPUT_WAIT (2 s each).
        c, k, pid, child, child_file = self.killed_with_a_child(own_session=True)
        t = time.time()
        e = c.exit(k, timeout=8)
        self.assertLess(time.time() - t, 6)
        # What claude wrote last had no newline: it came, before the exit.
        self.assertEqual([ev["text"] for ev in c.events if ev.get("key") == k and "text" in ev], ["a line with no end"])
        c.events = [ev for ev in c.events if "text" not in ev]
        self.assertEqual((e["signal"], e["code"], e["by_stop"], e["reason"]), (9, None, False, "killed by signal 9"))
        self.assertIs(e["output_held"], True)
        self.assertEqual(c.request("status")["sessions"], [])
        self.assertTrue(alive(child), "the host ended a process outside claude's group")
        self.assertEqual(c.request("send", key=k, text="are you there")["error"], "no session for " + k)
        # What that process writes after the end belongs to no session:
        # no client gets it, and the host goes on reading it, so the
        # process is not ended by a pipe nobody reads.
        open(child_file + ".write", "w").close()
        for _ in range(100):
            if os.path.exists(child_file + ".wrote"):
                break
            time.sleep(0.05)
        self.assertTrue(os.path.exists(child_file + ".wrote"), "the process could not write to the output it holds")
        self.assertTrue(alive(child))
        self.assertTrue(c.request("status")["ok"])
        self.assertEqual([ev for ev in c.events if ev.get("key") == k and ("text" in ev or "line" in ev)], [])

    def test_a_claude_that_dies_takes_its_process_group_with_it_though_one_of_it_holds_its_output(self):
        # A child in claude's own group goes with it, as at any session's
        # end, and no longer keeps the end back by holding the output.
        c, k, pid, child, _ = self.killed_with_a_child(own_session=False)
        e = c.exit(k, timeout=6)
        self.assertEqual((e["signal"], e["reason"]), (9, "killed by signal 9"))
        self.assertIs(e["output_held"], False)
        self.assertEqual(c.request("status")["sessions"], [])
        for _ in range(100):
            if not alive(child):
                break
            time.sleep(0.05)
        self.assertFalse(alive(child), "a child in claude's group outlived it")

    def stand_in(self, name, body):
        """A stand-in claude: a script of this Python with body."""
        path = os.path.join(self.dir, name)
        with open(path, "w") as f:
            f.write("#!%s\n%s" % (sys.executable, body))
        os.chmod(path, 0o755)
        return path

    def host_of(self, claude, extra=()):
        """Ends the test's host and starts one that runs claude."""
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.host = self.start_host(claude, extra=extra)

    def claude_with_last_lines(self, n, size=1000, backlog=0):
        """A stand-in claude that writes n lines of size bytes and a
        result line, which together fit in a pipe, and exits at once. With
        a backlog it first writes that many lines of 1,000 bytes and waits
        for the file this returns second."""
        go = os.path.join(self.dir, "go")
        return self.stand_in("claude-with-last-lines", (
            "import os, sys, time\n"
            "for i in range(%d):\n    sys.stdout.write('{\"type\":\"assistant\",\"backlog\":%%d,\"pad\":\"%%s\"}\\n' %% (i, 'x' * 1000))\n"
            "sys.stdout.flush()\n"
            "while %d and not os.path.exists(%r):\n    time.sleep(0.02)\n"
            "for i in range(%d):\n    sys.stdout.write('{\"type\":\"assistant\",\"i\":%%d,\"pad\":\"%%s\"}\\n' %% (i, 'x' * %d))\n"
            "sys.stdout.write('{\"type\":\"result\",\"subtype\":\"success\"}\\n')\n"
            "sys.stdout.flush()\n"
            "os._exit(0)\n" % (backlog, backlog, go, n, size))), go

    def slow_client(self, every=None):
        """A client that gets every event and reads one every `every`
        seconds, or none: a host with SMALL_BUFFER holds a few of the
        stand-in's lines for it, and its next send to it waits for it to
        read."""
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.connect(self.sock)
        s.sendall((json.dumps({"secret": self.secret}) + "\n" + json.dumps({"op": "hello", "id": 1, "since": {}}) + "\n").encode())
        done = threading.Event()

        def drip():
            f = s.makefile("rb")
            while not done.is_set() and f.readline():
                time.sleep(every)

        if every:
            threading.Thread(target=drip, daemon=True).start()
        self.addCleanup(s.close)
        self.addCleanup(done.set)
        return s

    def last_lines_got(self, c, k, n):
        """Waits for the session's exit on c and asserts that c got the
        stand-in's n last lines in order and its result line before it."""
        e = c.exit(k, timeout=40)
        lines = [ev["line"] for ev in c.events if ev.get("key") == k and "line" in ev]
        self.assertEqual([l["i"] for l in lines if "i" in l], list(range(n)))
        self.assertEqual(len([l for l in lines if l.get("type") == "result"]), 1, "the result line did not come")
        self.assertEqual((e["code"], e["reason"]), (0, "exited with code 0"))
        self.assertIs(e["output_held"], False, "no process held the output")

    def test_a_client_that_reads_slowly_as_claude_exits_costs_the_others_no_line(self):
        # The host delivers each line to every client in turn, so one
        # that reads slowly holds the others' lines back. The session's
        # end waits for the delivery, however long: every line claude
        # wrote before it exited reaches the client that reads.
        claude, _ = self.claude_with_last_lines(30)
        self.host_of(claude, extra=SMALL_BUFFER)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.slow_client(every=0.15)
        time.sleep(0.2)
        self.assertTrue(self.start(c)["ok"])
        self.last_lines_got(c, k, 30)

    def test_a_client_that_reads_nothing_as_claude_exits_costs_the_others_no_line(self):
        # The same with a client that reads nothing: the host drops it
        # after --send-wait, and the lines that waited behind it go out.
        claude, _ = self.claude_with_last_lines(5, size=10000)
        self.host_of(claude, extra=["--send-wait", "3"] + SMALL_BUFFER)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.slow_client()
        time.sleep(0.2)
        self.assertTrue(self.start(c)["ok"])
        self.last_lines_got(c, k, 5)

    def test_a_replay_to_a_client_that_comes_back_as_claude_exits_costs_the_others_no_line(self):
        # An slk that reconnects gets the session's events again in one
        # send, and no live event goes out before it is whole: claude's
        # last lines wait behind it, and reach the client that reads.
        claude, go = self.claude_with_last_lines(5, size=10000, backlog=300)
        self.host_of(claude, extra=["--send-wait", "3"] + SMALL_BUFFER)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(self.start(c)["ok"])
        c.line(k, lambda l: l.get("backlog") == 299)
        self.slow_client()  # its hello's replay is 300 kB, and it reads none of it
        time.sleep(0.3)
        open(go, "w").close()
        self.last_lines_got(c, k, 5)

    def test_a_send_or_a_stop_once_claude_is_gone_is_not_answered_as_if_it_lived(self):
        # Claude's process is gone and the session's exit is on its way
        # (a process outside the group holds the output): a message is
        # refused with words and shown to nobody, and a stop does not
        # turn the end into "stopped".
        c, k, pid, child, _ = self.killed_with_a_child(own_session=True)
        time.sleep(0.3)
        r = c.request("send", key=k, text="are you there")
        self.assertEqual((r["ok"], r.get("error")), (False, "the session ended"))
        self.assertTrue(c.request("stop", key=k)["ok"])
        e = c.exit(k, timeout=8)
        self.assertEqual((e["signal"], e["by_stop"], e["reason"]), (9, False, "killed by signal 9"))
        self.assertEqual([ev for ev in c.events if ev.get("key") == k and "prompt" in ev and ev["prompt"]["text"] == "are you there"], [])

    def claude_whose_child_writes(self, lines):
        """A stand-in claude that starts a child in its own process group
        and exits. Once claude is gone the child writes to claude's output:
        that many lines at once, or (0) a line every 0.05 s for ever.
        Returns the stand-in and the file the child's pid is in."""
        pid_file = os.path.join(self.dir, "writer.pid")
        child = ("import itertools, os, sys, time\n"
                 "while os.getppid() == int(sys.argv[1]):\n    time.sleep(0.01)\n"
                 "for i in (range(%d) if %d else itertools.count()):\n"
                 "    sys.stdout.write('child line %%d\\n' %% i)\n    sys.stdout.flush()\n    time.sleep(0 if %d else 0.05)\n" % (lines, lines, lines))
        return self.stand_in("claude-whose-child-writes", (
            "import os, subprocess, sys\n"
            "p = subprocess.Popen([sys.executable, '-c', %r, str(os.getpid())])\n"
            "open(%r, 'w').write(str(p.pid))\n"
            "os._exit(0)\n" % (child, pid_file))), pid_file

    def child_lines(self, c, k):
        return [int(ev["text"].split()[-1]) for ev in c.events if ev.get("key") == k and ev.get("text", "").startswith("child line ")]

    def test_what_claude_left_in_its_group_writes_its_last_before_the_session_ends(self):
        # A process in claude's group that writes once claude is gone (a
        # server that saves as it shuts down) is given until the output
        # closes: its lines reach slk, then the exit.
        claude, _ = self.claude_whose_child_writes(20)
        self.host_of(claude)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(self.start(c)["ok"])
        e = c.exit(k)
        self.assertEqual(self.child_lines(c, k), list(range(20)))
        self.assertEqual((e["code"], e["output_held"]), (0, False))

    def test_what_claude_left_in_its_group_is_ended_after_two_seconds_and_what_it_wrote_is_kept(self):
        # One that never stops writing has OUTPUT_WAIT (2 s) after
        # claude's exit: then the group is ended, every line it wrote
        # until then reaches slk, and the exit says nothing holds the output.
        claude, pid_file = self.claude_whose_child_writes(0)
        self.host_of(claude)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(self.start(c)["ok"])
        e = c.exit(k)
        child = int(open(pid_file).read())
        self.addCleanup(lambda: alive(child) and os.kill(child, signal.SIGKILL))
        got = self.child_lines(c, k)
        self.assertGreater(len(got), 3, "the group did not have its two seconds")
        self.assertEqual(got, list(range(len(got))), "a line it wrote before its end was lost")
        self.assertEqual((e["code"], e["output_held"]), (0, False))
        for _ in range(40):
            if not alive(child):
                break
            time.sleep(0.05)
        self.assertFalse(alive(child), "a child in claude's group outlived the session")

    def test_what_holds_an_ended_sessions_output_and_writes_no_newline_costs_the_host_no_memory(self):
        # The host reads on what a process outside the group writes to an
        # ended session's output, and keeps none of it: 64 MB with no
        # newline leave the host as large as it was.
        c, k, pid, child, child_file = self.killed_with_a_child(
            own_session=True, writes="for _ in range(64):\n    sys.stdout.write('x' * (1 << 20))\n")
        c.exit(k, timeout=8)

        def rss():  # kB
            return int(subprocess.run(["/bin/ps", "-o", "rss=", "-p", str(self.host.pid)], capture_output=True, text=True).stdout)

        before = rss()
        open(child_file + ".write", "w").close()
        for _ in range(600):
            if os.path.exists(child_file + ".wrote"):
                break
            time.sleep(0.05)
        self.assertTrue(os.path.exists(child_file + ".wrote"), "the process could not write to the output it holds")
        self.assertLess(rss() - before, 16 << 10, "the host kept what it read")

    def host_here(self, claude, **consts):
        """A host in this process that runs claude, for a test that looks
        inside it, with the constants named set for the test."""
        for name, value in dict(consts, log=lambda *words: None).items():
            self.addCleanup(setattr, claude_host, name, getattr(claude_host, name, None))
            setattr(claude_host, name, value)
        return claude_host.Host(claude, "a secret", self.dir)

    def test_no_signal_goes_to_claudes_group_once_claude_is_reaped(self):
        # From the moment claude is reaped its id, the group's too, can be
        # another process's. A stop's later steps (SIGTERM, SIGKILL) stop
        # once claude's process is gone, and the group is ended before the
        # reaping, never after. Here claude ends by itself 0.5 s into a
        # stop whose SIGTERM is due at 1 s and SIGKILL at 1.5 s, while a
        # process outside the group holds its output.
        holder_file = os.path.join(self.dir, "holder.pid")
        claude = self.stand_in("claude-slow-to-stop", (
            "import subprocess, sys, time\n"
            "h = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], start_new_session=True)\n"
            "open(%r, 'w').write(str(h.pid))\n"
            "sys.stdin.read()\n"
            "time.sleep(0.5)\n" % holder_file))
        h = self.host_here(claude, STOP_TERM_AFTER=1.0, STOP_KILL_AFTER=1.5)
        k = "T1/C1/1700000000.000100"
        self.assertIsNone(h.start(k, {"argv": ["claude"], "folder": self.folder, "first_message": "hi"}))
        s = h.sessions[k]
        for _ in range(100):
            if os.path.exists(holder_file) and open(holder_file).read():
                break
            time.sleep(0.05)
        holder = int(open(holder_file).read())
        self.addCleanup(lambda: alive(holder) and os.kill(holder, signal.SIGKILL))
        sent, killpg = [], os.killpg

        def recorded(pgid, sig):
            sent.append((sig, "reaped" if s.proc.returncode is not None else "not reaped"))
            return killpg(pgid, sig)

        self.addCleanup(setattr, os, "killpg", killpg)
        os.killpg = recorded
        self.assertIsNone(h.handle(None, {"op": "stop", "key": k}))
        self.assertTrue(s.ended.wait(15))
        time.sleep(1.5)  # past both of the stop's steps
        s.signal(signal.SIGTERM)
        self.assertEqual(sent, [(signal.SIGKILL, "not reaped")])

    def test_the_host_reads_on_for_so_many_holders_and_lets_go_of_the_oldest(self):
        # An ended session's output that a process still holds costs the
        # host a thread and a pipe until that process ends. HELD_MAX of
        # them at most (2 here, one session's two): the next session that
        # ends so closes the oldest, whose holder's next write fails.
        child = ("import os, sys, time\n"
                 "me = os.path.join(%r, 'holder.%%d' %% os.getpid())\n"
                 "open(me, 'w').close()\n"
                 "while not os.path.exists(me + '.write'):\n    time.sleep(0.05)\n"
                 "try:\n    sys.stdout.write('x\\n')\n    sys.stdout.flush()\n    how = '.wrote'\n"
                 "except OSError:\n    how = '.failed'\n"
                 "open(me + how, 'w').close()\n"
                 "time.sleep(60)\n" % self.dir)
        claude = self.stand_in("claude-that-leaves-a-holder", (
            "import os, subprocess, sys\n"
            "subprocess.Popen([sys.executable, '-c', %r], start_new_session=True)\n"
            "os._exit(0)\n" % child))
        h = self.host_here(claude, HELD_MAX=2, OUTPUT_WAIT=0.3)
        holders = []
        for n in (1, 2):
            k = "T1/C1/1700000000.000%d00" % n
            self.assertIsNone(h.start(k, {"argv": ["claude"], "folder": self.folder, "first_message": "hi"}))
            s = h.sessions[k]
            self.assertTrue(s.ended.wait(15))
            self.assertIs(h.buffers[k].exit["output_held"], True)
            new = [int(f.split(".")[1]) for f in os.listdir(self.dir) if f.startswith("holder.") and f.count(".") == 1
                   and int(f.split(".")[1]) not in holders]
            self.assertEqual(len(new), 1)
            holders += new
            self.addCleanup(lambda pid=new[0]: alive(pid) and os.kill(pid, signal.SIGKILL))
        time.sleep(1.5)  # the readers look once a second for the host letting go
        how = []
        for pid in holders:
            me = os.path.join(self.dir, "holder.%d" % pid)
            open(me + ".write", "w").close()
            for _ in range(100):
                if os.path.exists(me + ".wrote") or os.path.exists(me + ".failed"):
                    break
                time.sleep(0.05)
            how.append("wrote" if os.path.exists(me + ".wrote") else "failed" if os.path.exists(me + ".failed") else "nothing")
        self.assertEqual(how, ["failed", "wrote"])

    def signals_to_groups(self):
        """The signals sent to a process group from here on, as they go."""
        sent, killpg = [], os.killpg

        def recorded(pgid, sig):
            sent.append(sig)
            return killpg(pgid, sig)

        self.addCleanup(setattr, os, "killpg", killpg)
        os.killpg = recorded
        return sent

    def test_a_session_ends_though_the_host_cannot_watch_for_claudes_exit(self):
        # The watch on claude's exit takes a descriptor, and with none
        # left it cannot be set. The session then ends as it did before
        # there was a watch, on a wait that reaps claude: its group gets
        # no signal, since its id is free from then on.
        def none_left(*args):
            raise OSError(errno.EMFILE, "Too many open files")

        watch = "waitid" if hasattr(os, "waitid") else "kqueue"
        module = os if watch == "waitid" else select
        self.addCleanup(setattr, module, watch, getattr(module, watch))
        setattr(module, watch, none_left)
        claude = self.stand_in("claude-that-fails", "import sys, time\nprint('{}', flush=True)\ntime.sleep(0.3)\nsys.exit(3)\n")
        h = self.host_here(claude)
        k = "T1/C1/1700000000.000100"
        sent = self.signals_to_groups()
        self.assertIsNone(h.start(k, {"argv": ["claude"], "folder": self.folder, "first_message": "hi"}))
        s = h.sessions[k]
        self.assertTrue(s.ended.wait(10), "the session did not end")
        self.assertEqual(h.buffers[k].exit["reason"], "exited with code 3")
        self.assertEqual(sent, [])
        self.assertNotIn(k, h.sessions)

    @unittest.skipIf(hasattr(os, "waitid"), "the host watches with waitid here, which answers with no event to misread")
    def test_an_error_from_the_watch_on_claudes_exit_is_not_read_as_its_exit(self):
        # The watch answers a child that already ended with the error
        # ESRCH, which is its end. Any other error says nothing of claude:
        # here claude lives 1.5 s past one, and the session must not end
        # before it, nor its group be killed.
        answers = [errno.EINVAL]

        class Watch:
            def control(self, changes, n, timeout=None):
                return [select.kevent(changes[0].ident, select.KQ_FILTER_PROC, select.KQ_EV_ADD | select.KQ_EV_ERROR,
                                      select.KQ_NOTE_EXIT, answers[0])]

            def close(self):
                pass

        self.addCleanup(setattr, select, "kqueue", select.kqueue)
        select.kqueue = Watch
        claude = self.stand_in("claude-that-lives-on", "import time\nprint('{}', flush=True)\ntime.sleep(1.5)\n")
        h = self.host_here(claude, OUTPUT_WAIT=0.3)
        k = "T1/C1/1700000000.000100"
        sent = self.signals_to_groups()
        self.assertIsNone(h.start(k, {"argv": ["claude"], "folder": self.folder, "first_message": "hi"}))
        s = h.sessions[k]
        self.assertFalse(s.ended.wait(1.0), "the session ended while claude lived: %r" % (h.buffers[k].exit,))
        self.assertTrue(s.ended.wait(10), "the session did not end")
        self.assertEqual(h.buffers[k].exit["reason"], "exited with code 0")
        self.assertEqual(sent, [])
        # ESRCH is the answer for a child that ended before the watch.
        answers[0] = errno.ESRCH
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        self.assertIsNone(claude_host.exited(child.pid))

    def test_the_exit_line_is_the_one_slk_reads(self):
        # exit-line.json is a real exit line of this host, and
        # internal/claudesession's TestSlkReadsEveryFieldOfTheHostsExitLine
        # reads the same file: a field one side adds or drops fails on
        # that side. WRITE_EXIT_LINE=1 writes the file anew.
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="crash now")
        e = c.exit(k)
        path = os.path.join(HERE, "exit-line.json")
        if os.environ.get("WRITE_EXIT_LINE"):
            with open(path, "w") as f:
                f.write(json.dumps(e, indent=1) + "\n")
        with open(path) as f:
            self.assertEqual(json.load(f), e)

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
        self.assertFalse(e["by_host"])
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

    def test_a_client_leaving_stops_nothing(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        c.close()
        self.conns.remove(c)
        time.sleep(1)
        self.assertTrue(alive(pid), "a session ended when slk's connection closed")
        # The next connection finds it and works with it.
        c = self.conn()
        self.assertTrue(c.request("send", key=k, text="still there?")["ok"])
        self.assertEqual(c.line(k, is_result)["subtype"], "success")

    def test_the_hosts_end_ends_every_session(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        self.host.send_signal(signal.SIGTERM)
        # The reader did not end it: the exit says the host did, so slk
        # brings the session back at his next message.
        e = c.exit(k)
        self.assertFalse(e["by_stop"])
        self.assertTrue(e["by_host"])
        self.assertFalse(e["by_request"])
        self.assertEqual(e["reason"], "the claude host stopped")
        self.host.wait(15)
        self.assertFalse(alive(pid))
        self.assertFalse(os.path.exists(self.sock))

    def test_a_stop_that_was_asked_for_says_so_and_the_next_host_remembers_it(self):
        k, other = "T1/C1/1700000000.000100", "T1/C1/1700000000.000200"
        sid, sid2 = "0f8fad5b-d9cb-469f-a165-70867728950e", "7c9e6679-7425-40de-944b-e07fc1f90ae7"
        c, w = self.hello()
        self.assertEqual(w["stopped"], [])
        for key, s in ((k, sid), (other, sid2)):
            c.request("start", key=key, argv=["claude"], folder=self.folder, first_message="hello there", session_id=s)
            c.line(key, is_result)
        subprocess.run([sys.executable, "-I", HOST, "stop", "--dir", self.hostdir], capture_output=True, timeout=30)
        # The tool's stop is the one that was asked for: the exit says so,
        # and slk continues no such session by itself.
        e = c.exit(k, timeout=15)
        self.assertEqual((e["by_stop"], e["by_host"], e["by_request"]), (False, True, True))
        self.assertEqual(e["reason"], "the claude host was stopped")
        self.host.wait(15)
        # A host started later says it too, to an slk that was not there
        # to see the exit.
        self.host = self.start_host(FAKE)
        want = [{"key": k, "session_id": sid}, {"key": other, "session_id": sid2}]
        c, w = self.hello()
        self.assertEqual((w["sessions"], w["stopped"]), ([], want))
        # Until a session runs for the key again.
        self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="go on", resume=sid)["ok"])
        c.line(k, is_result)
        _, w = self.hello()
        self.assertEqual(w["stopped"], want[1:])
        # A signal is no asked stop: nothing is added for it, and what an
        # asked stop left before it stays.
        self.host.send_signal(signal.SIGTERM)
        e = c.exit(k, timeout=15)
        self.assertEqual((e["by_host"], e["by_request"]), (True, False))
        self.host.wait(15)
        self.host = self.start_host(FAKE)
        _, w = self.hello()
        self.assertEqual(w["stopped"], want[1:])

    def test_a_session_the_reader_stopped_stays_his_when_the_host_ends_too(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="ignore stop")
        c.line(k, is_result)
        self.assertTrue(c.request("stop", key=k)["ok"])
        self.host.send_signal(signal.SIGTERM)
        e = c.exit(k, timeout=15)
        self.assertTrue(e["by_stop"])
        self.assertFalse(e["by_host"])
        self.assertEqual(e["reason"], "stopped")
        self.host.wait(15)

    def test_it_exits_once_idle_and_never_while_a_session_runs_or_a_client_is_attached(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.host = self.start_host(FAKE, idle_exit=1)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        c.close()
        self.conns.remove(c)
        # A session runs: no client, and the host stays.
        time.sleep(2.5)
        self.assertIsNone(self.host.poll())
        c = self.conn()
        c.request("stop", key=k)
        c.exit(k)
        # A client attached, no session: it stays.
        time.sleep(2.5)
        self.assertIsNone(self.host.poll())
        c.close()
        self.conns.remove(c)
        # Neither: it goes within its idle time, and its socket with it.
        self.host.wait(5)
        self.assertFalse(os.path.exists(self.sock))

    def test_a_second_host_for_the_folder_leaves_the_first(self):
        p = subprocess.run([sys.executable, "-I", HOST, "--dir", self.hostdir, "--claude", FAKE], timeout=10,
                           capture_output=True)
        self.assertEqual(p.returncode, 0)
        self.assertIsNone(self.host.poll())
        self.assertEqual(claude_host.ask(self.hostdir, "status")["pid"], self.host.pid)

    def test_its_folder_and_files_are_the_users_alone(self):
        self.assertEqual(os.stat(self.hostdir).st_mode & 0o777, 0o700)
        for name in ("secret", "host.sock"):
            self.assertEqual(os.stat(os.path.join(self.hostdir, name)).st_mode & 0o777, 0o600, name)
        self.assertRegex(self.secret, r"^[0-9a-f]{64}$")
        cmd = subprocess.run(["ps", "-o", "command=", "-p", str(self.host.pid)], capture_output=True, text=True).stdout
        self.assertNotIn(self.secret, cmd)

    def test_another_users_connection_is_refused(self):
        a, b = socket.socketpair(socket.AF_UNIX, socket.SOCK_STREAM)
        self.assertEqual(claude_host.peer_uid(a), os.getuid())
        h = claude_host.Host(FAKE, "s" * 64, self.dir)
        own = claude_host.peer_uid
        claude_host.peer_uid = lambda conn: os.getuid() + 1
        try:
            b.sendall(b'{"secret":"' + b"s" * 64 + b'"}\n')
            h.serve(a)
        finally:
            claude_host.peer_uid = own
        b.settimeout(3)
        self.assertEqual(b.recv(100), b"")
        self.assertEqual(h.clients, [])
        b.close()

    def test_status_says_what_runs_and_no_text(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        sid = "0f8fad5b-d9cb-469f-a165-70867728950e"
        c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="a secret plan", session_id=sid)
        c.line(k, is_result)
        st = c.request("status")
        self.assertEqual((st["protocol"], st["pid"], st["claude"]), (2, self.host.pid, FAKE))
        self.assertEqual(len(st["sessions"]), 1)
        x = st["sessions"][0]
        self.assertEqual((x["key"], x["session_id"], x["state"]), (k, sid, "following"))
        self.assertNotIn("secret plan", json.dumps(st))
        out = subprocess.run([sys.executable, "-I", HOST, "status", "--dir", self.hostdir], capture_output=True,
                             text=True, timeout=10).stdout
        self.assertIn("runs: pid %d, 1 session, 1 slk attached." % self.host.pid, out)
        self.assertIn(k + "  following", out)
        self.assertIn(sid, out)

    def cli(self, *args):
        """tools/claude-host.sh's answer to args, for the test's host."""
        return subprocess.run([sys.executable, "-I", HOST] + list(args) + ["--dir", self.hostdir], capture_output=True,
                              text=True, timeout=30)

    def test_status_says_how_many_slks_are_attached(self):
        # A probe's connection (status itself) is no slk attached.
        self.assertEqual(claude_host.ask(self.hostdir, "status")["clients"], 0)
        self.assertIn("0 sessions, no slk attached.", self.cli("status").stdout)
        a = self.conn()
        a.request("status")
        self.assertEqual(claude_host.ask(self.hostdir, "status")["clients"], 0)
        a.request("about")
        self.hello()
        self.assertIn("0 sessions, 1 slk attached.", self.cli("status").stdout)
        self.hello()
        self.assertEqual(claude_host.ask(self.hostdir, "status")["clients"], 2)
        self.assertIn("0 sessions, 2 slks attached.", self.cli("status").stdout)

    def test_status_as_json_is_the_hosts_own_answer(self):
        c, _ = self.hello()
        k = "T1/C1/1700000000.000100"
        self.start(c, key=k)
        c.line(k, is_result)
        got = json.loads(self.cli("status", "--json").stdout)
        want = claude_host.ask(self.hostdir, "status")
        del got["reply"], want["reply"]
        # Each session also has its process's start time, as the host
        # recorded it when it started the process (children.json).
        with open(os.path.join(self.hostdir, "children.json")) as f:
            recorded = {r["pid"]: r["started"] for r in json.load(f)}
        for x in want["sessions"]:
            x["started"] = recorded[x["pid"]]
            self.assertEqual(x["started"], claude_host.started_at(x["pid"]))
            self.assertTrue(x["started"])
        self.assertEqual(got, want)
        self.assertEqual((got["clients"], [x["key"] for x in got["sessions"]]), (1, [k]))
        self.assertNotIn("hello there", json.dumps(got))

    def sid(self, n):
        return "0f8fad5b-d9cb-469f-a165-7086772895%02d" % n

    def before_file(self):
        """A file that holds the host's status now, as the refresh keeps it."""
        path = os.path.join(self.dir, "before.json")
        with open(path, "w") as f:
            f.write(self.cli("status", "--json").stdout)
        return path

    def pids(self):
        return {x["key"]: x["pid"] for x in claude_host.ask(self.hostdir, "status")["sessions"]}

    def test_changes_says_what_became_of_each_session(self):
        c, _ = self.hello()
        same, resumed, replaced, gone, new = ("T1/C1/1700000000.000%d00" % n for n in (1, 2, 3, 4, 5))
        for n, k in enumerate((same, resumed, replaced, gone)):
            self.assertTrue(c.request("start", key=k, argv=["claude"], folder=self.folder, first_message="hello there",
                                      session_id=self.sid(n))["ok"])
            c.line(k, is_result)
        before = self.before_file()
        was = self.pids()
        # Nothing happened: every session is the same process.
        out = self.cli("changes", before).stdout.splitlines()
        self.assertEqual(out, ["  %s  same process, untouched (pid %d)" % (k, was[k]) for k in (same, resumed, replaced, gone)]
                         + ["4 sessions before: 4 same process, untouched; 1 slk attached."])
        # One is stopped and resumed under its key (the same session id),
        # one is stopped and another session started in its place (another
        # session id), one is stopped, and one starts that was not there.
        for k in (resumed, replaced, gone):
            c.request("stop", key=k)
            c.exit(k, timeout=5)
        self.assertTrue(c.request("start", key=resumed, argv=["claude"], folder=self.folder, resume=self.sid(1),
                                  first_message="Continue.")["ok"])
        self.assertTrue(c.request("start", key=replaced, argv=["claude"], folder=self.folder, first_message="hello again",
                                  session_id=self.sid(9))["ok"])
        self.assertTrue(self.start(c, key=new)["ok"])
        now = self.pids()
        r = self.cli("changes", before)
        self.assertEqual(r.returncode, 0)
        self.assertEqual(r.stdout.splitlines(), [
            "  %s  same process, untouched (pid %d)" % (same, was[same]),
            "  %s  lost and resumed (pid %d, now %d)" % (resumed, was[resumed], now[resumed]),
            "  %s  a new session in its place (pid %d, now %d)" % (replaced, was[replaced], now[replaced]),
            "  %s  gone (was pid %d)" % (gone, was[gone]),
            "  %s  new (pid %d)" % (new, now[new]),
            "4 sessions before: 1 same process, untouched, 1 lost and resumed, 1 with a new session in its place, 1 gone, 1 new; "
            "1 slk attached.",
        ])
        # It read only: the sessions run on, and no slk was added.
        self.assertEqual(claude_host.ask(self.hostdir, "status")["clients"], 1)
        self.assertEqual(self.pids(), now)

    def test_changes_looks_at_the_process_not_only_at_the_hosts_list(self):
        # A claude that was killed while what it left in its group holds
        # its output: the host lists the session until that output closes,
        # OUTPUT_WAIT at most (8 s here), under the pid and the start it
        # had, and has not reaped claude yet. ps still lists such a
        # process, with its start time and the state Z, and nothing runs
        # under it: it is gone.
        child_file = os.path.join(self.dir, "child.pid")
        claude = self.stand_in("claude-that-leaves-a-child", (
            "import subprocess, time\np = subprocess.Popen(['/bin/sleep', '60'])\n"
            "open(%r, 'w').write(str(p.pid))\ntime.sleep(600)\n" % child_file))
        h = self.host_here(claude, OUTPUT_WAIT=8.0)
        k = "T1/C1/1700000000.000100"
        self.assertIsNone(h.start(k, {"argv": ["claude"], "folder": self.folder, "first_message": "hi"}))
        s = h.sessions[k]
        for _ in range(100):
            if os.path.exists(child_file) and open(child_file).read():
                break
            time.sleep(0.05)
        child = int(open(child_file).read())
        self.addCleanup(lambda: alive(child) and os.kill(child, signal.SIGTERM))

        def status():
            st = h.status()
            for x in st["sessions"]:
                x["started"] = s.started
            return st

        before, pid = status(), s.proc.pid
        self.assertTrue(s.started)
        self.assertEqual(claude_host.changes(before, status())[0], "  %s  same process, untouched (pid %d)" % (k, pid))
        os.kill(pid, signal.SIGKILL)
        self.assertTrue(s.gone.wait(5))
        said = claude_host.changes(before, status())
        self.assertFalse(s.reaped, "the test looked too late: claude is reaped")
        self.assertEqual(said, [
            "  %s  its process is gone, though the host still lists it (was pid %d)" % (k, pid),
            "1 session before: 1 whose process is gone, though the host still lists it; no slk attached."])
        self.assertEqual(claude_host.started_at(pid), "")
        self.assertTrue(s.ended.wait(15))

    def test_a_process_that_ended_and_is_not_reaped_has_no_start(self):
        # ps lists a zombie with the start time it had. It is no process
        # any more: process_start says so, as for a pid nothing has.
        p = subprocess.Popen([sys.executable, "-c", "pass"])
        self.addCleanup(p.wait)
        claude_host.exited(p.pid)
        self.assertEqual(claude_host.process_start(p.pid), "")
        self.assertTrue(claude_host.process_start(os.getpid()))

    def test_changes_with_no_host_before_or_after(self):
        self.assertEqual(claude_host.changes(None, None), ["No session ran before; no claude host runs now."])
        me = {"key": "T1/C1/1.000100", "session_id": "a", "pid": os.getpid(), "since": 5, "started": claude_host.started_at(os.getpid())}
        st = {"pid": 7, "clients": 1, "sessions": [me]}
        self.assertEqual(claude_host.changes(None, st), ["  T1/C1/1.000100  new (pid %d)" % os.getpid(),
                                                         "No session ran before: 1 new; no claude host ran before."])
        self.assertEqual(claude_host.changes(st, None), ["  T1/C1/1.000100  gone (was pid %d)" % os.getpid(),
                                                         "1 session before: 1 gone; no claude host runs now."])
        # The host itself is another process: its sessions are too.
        other = {"pid": 8, "clients": 1, "sessions": [dict(me, pid=90, since=9)]}
        self.assertEqual(claude_host.changes(st, other), [
            "  T1/C1/1.000100  lost and resumed (pid %d, now 90)" % os.getpid(),
            "1 session before: 1 lost and resumed; the host itself is a new process (pid 7, now 8)."])
        # A host of older code does not say how many slks are attached.
        old = {"pid": 7, "sessions": [me]}
        self.assertEqual(claude_host.changes(old, old), ["  T1/C1/1.000100  same process, untouched (pid %d)" % os.getpid(),
                                                         "1 session before: 1 same process, untouched."])
        self.assertEqual(claude_host.attached(old), "")
        # A session that was still starting at the first read (no pid yet)
        # and runs now is the process it started, not a lost one.
        starting = {"pid": 7, "sessions": [dict(me, pid=None, started="")]}
        self.assertEqual(claude_host.changes(starting, old)[0], "  T1/C1/1.000100  same process, untouched (pid %d)" % os.getpid())
        # The same pid since the same second, and the process is another
        # one (its start differs): the pid was used again.
        reused = {"pid": 7, "sessions": [dict(me, started="Mon Jan  1 00:00:00 2001")]}
        self.assertEqual(claude_host.changes(reused, old)[0],
                         "  T1/C1/1.000100  its process is gone, though the host still lists it (was pid %d)" % os.getpid())

    def test_changes_holds_a_process_to_the_start_the_host_recorded_not_to_the_first_read(self):
        # The host listed a dead session and its pid already ran another
        # process at the first read: both reads see that other process, and
        # only the start time the host wrote down as it started the session
        # tells them apart. The record stands in here as another process's.
        c, _ = self.hello()
        k = "T1/C1/1700000000.000100"
        self.start(c, key=k)
        c.line(k, is_result)
        pid = self.pids()[k]
        children = os.path.join(self.hostdir, "children.json")
        with open(children) as f:
            rows = json.load(f)
        self.assertEqual([(r["key"], r["pid"]) for r in rows], [(k, pid)])
        rows[0]["started"] = "Mon Jan  1 00:00:00 2001"
        with open(children, "w") as f:
            json.dump(rows, f)
        before = self.before_file()
        self.assertEqual(json.load(open(before))["sessions"][0]["started"], "Mon Jan  1 00:00:00 2001")
        self.assertEqual(self.cli("changes", before).stdout.splitlines(), [
            "  %s  its process is gone, though the host still lists it (was pid %d)" % (k, pid),
            "1 session before: 1 whose process is gone, though the host still lists it; 1 slk attached."])
        # A host that kept no record of the start: the process cannot be
        # held to anything, which is neither "untouched" nor "gone".
        os.remove(children)
        before = self.before_file()
        self.assertEqual(self.cli("changes", before).stdout.splitlines(), [
            "  %s  its process could not be checked (pid %d)" % (k, pid),
            "1 session before: 1 whose process could not be checked; 1 slk attached."])

    def stand_in_ps(self, body):
        """A program in ps's place for changes, for the length of the test."""
        path = os.path.join(self.dir, "ps")
        with open(path, "w") as f:
            f.write("#!/bin/sh\n" + body + "\n")
        os.chmod(path, 0o755)
        patch = mock.patch.object(claude_host, "PS", path, create=True)
        patch.start()
        self.addCleanup(patch.stop)

    def test_a_ps_that_fails_says_neither_gone_nor_untouched(self):
        me = {"key": "T1/C1/1.000100", "session_id": "a", "pid": os.getpid(), "since": 5, "started": claude_host.started_at(os.getpid())}
        st = {"pid": 7, "clients": 1, "sessions": [me]}
        self.assertEqual(claude_host.changes(st, st)[0], "  T1/C1/1.000100  same process, untouched (pid %d)" % os.getpid())
        self.stand_in_ps("echo 'ps: cannot say' >&2; exit 2")
        self.assertEqual(claude_host.changes(st, st), [
            "  T1/C1/1.000100  its process could not be checked (pid %d)" % os.getpid(),
            "1 session before: 1 whose process could not be checked; 1 slk attached."])
        # No such process is ps's exit 1 with nothing said: that is gone.
        self.stand_in_ps("exit 1")
        self.assertEqual(claude_host.changes(st, st)[0],
                         "  T1/C1/1.000100  its process is gone, though the host still lists it (was pid %d)" % os.getpid())

    def test_a_ps_that_does_not_end_is_given_up_on(self):
        me = {"key": "T1/C1/1.000100", "session_id": "a", "pid": os.getpid(), "since": 5, "started": claude_host.started_at(os.getpid())}
        st = {"pid": 7, "clients": 1, "sessions": [me]}
        self.stand_in_ps("exec /bin/sleep 8")
        with mock.patch.object(claude_host, "PS_WAIT", 0.5, create=True):
            t = time.time()
            got = claude_host.changes(st, st)
        self.assertLess(time.time() - t, 4)
        self.assertEqual(got[0], "  T1/C1/1.000100  its process could not be checked (pid %d)" % os.getpid())

    def test_changes_names_no_pid_where_a_session_has_none(self):
        # A session the host still starts has no process yet: at both
        # reads, gone at the second, new at the second, or another start.
        none = {"key": "T1/C1/1.000100", "session_id": "a", "pid": None, "since": 5, "started": ""}
        st = {"pid": 7, "clients": 1, "sessions": [none]}
        empty = {"pid": 7, "clients": 1, "sessions": []}
        got = [claude_host.changes(st, st), claude_host.changes(st, empty), claude_host.changes(empty, st),
               claude_host.changes(st, {"pid": 7, "clients": 1, "sessions": [dict(none, since=9)]}),
               claude_host.changes({"pid": 7, "clients": 1, "sessions": [dict(none, pid=4)]}, {"pid": 7, "clients": 1, "sessions": [dict(none, since=9)]})]
        self.assertEqual([lines[0] for lines in got], [
            "  T1/C1/1.000100  its process could not be checked (it has none yet)",
            "  T1/C1/1.000100  gone (it had no process yet)",
            "  T1/C1/1.000100  new (no process yet)",
            "  T1/C1/1.000100  lost and resumed (no process yet, now no process yet)",
            "  T1/C1/1.000100  lost and resumed (pid 4, now no process yet)"])
        self.assertNotIn("None", json.dumps(got))

    def answers_at_a_socket(self, reply, listens_after=0):
        """A folder where something at the host's socket answers a status
        with reply; its file is there listens_after seconds before it
        listens."""
        folder = os.path.join(self.dir, "odd-host")
        os.mkdir(folder)
        with open(os.path.join(folder, "secret"), "w") as f:
            f.write("s")
        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.bind(os.path.join(folder, "host.sock"))
        if not listens_after:
            srv.listen(8)
        self.addCleanup(srv.close)

        def serve():
            if listens_after:
                time.sleep(listens_after)
                srv.listen(8)
            while True:
                try:
                    conn, _ = srv.accept()
                except OSError:
                    return
                with conn:
                    f = conn.makefile("rb")
                    f.readline()  # the secret
                    f.readline()  # the request
                    conn.sendall((json.dumps(dict(reply, reply=1)) + "\n").encode())

        threading.Thread(target=serve, daemon=True).start()
        return folder

    def test_a_host_that_starts_and_does_not_listen_yet_is_asked_again(self):
        # A host's socket file is there before it listens, and refuses.
        folder = self.answers_at_a_socket({"ok": True, "pid": 7, "clients": 1, "sessions": []}, listens_after=0.5)
        st, answered = claude_host.read_status(folder)
        self.assertEqual((answered, st and st["pid"]), (True, 7))

    def test_the_socket_of_a_killed_host_is_no_host(self):
        # Its file stays and refuses for good, which is said after the wait.
        self.host.kill()
        self.host.wait()
        self.assertTrue(os.path.exists(self.sock))
        t = time.monotonic()
        r = subprocess.run([sys.executable, "-I", HOST, "status", "--dir", self.hostdir], capture_output=True, text=True, timeout=5)
        self.assertEqual(r.stdout, "No claude host runs for %s.\n" % self.hostdir)
        self.assertGreater(time.monotonic() - t, claude_host.LISTEN_WAIT)

    def test_a_folder_with_no_socket_file_is_no_host_at_once(self):
        folder = os.path.join(self.dir, "no-host")
        os.mkdir(folder)
        with open(os.path.join(folder, "secret"), "w") as f:
            f.write("s")
        t = time.monotonic()
        self.assertEqual(claude_host.read_status(folder), (None, True))
        self.assertLess(time.monotonic() - t, 1)

    def test_a_reply_that_is_no_status_gets_a_sentence(self):
        # Something at the socket whose answer lacks the host's pid, or
        # counts its slks in words: a sentence, never a traceback.
        before = os.path.join(self.dir, "before.json")
        with open(before, "w") as f:
            json.dump({"pid": 7, "clients": 1, "sessions": []}, f)
        for n, reply in enumerate(({"ok": True, "sessions": []}, {"ok": True, "pid": 7, "clients": "two", "sessions": []},
                                   {"ok": True, "pid": 7, "sessions": [{"key": "T1/C1/1.000100"}]})):
            folder = self.answers_at_a_socket(reply)
            for args, want in ((["status"], "The claude host for %s did not answer.\n" % folder),
                               (["status", "--json"], '{"no_answer":true}\n'),
                               (["changes", before], "The claude host did not answer, so nothing can be said about its sessions now.\n")):
                r = subprocess.run([sys.executable, "-I", HOST] + args + ["--dir", folder], capture_output=True, text=True, timeout=30)
                self.assertEqual((r.returncode, r.stdout, r.stderr), (0, want, ""), (reply, args))
            os.rename(folder, folder + str(n))
        # And a file that counts its slks in words holds no status.
        with open(before, "w") as f:
            json.dump({"pid": 7, "clients": "two", "sessions": []}, f)
        r = self.cli("changes", before)
        self.assertEqual((r.returncode, r.stdout, r.stderr),
                         (0, "The sessions could not be read before the restart, so nothing can be said about each one.\n", ""))

    def test_changes_waits_until_as_many_slks_are_attached_as_before(self):
        # Two slks, as the app and a pane: the one that restarts is back
        # after a second, and the other stayed all along.
        c, _ = self.hello()
        self.hello()
        before = self.before_file()
        c.close()
        self.conns.remove(c)
        threading.Timer(1.0, self.hello).start()
        t = time.time()
        out = self.cli("changes", before).stdout
        self.assertEqual(out, "No session ran before; 2 slks attached.\n")
        self.assertGreater(time.time() - t, 0.8)

    def test_a_host_that_does_not_answer_is_not_no_host(self):
        c, _ = self.hello()
        k = "T1/C1/1700000000.000100"
        self.start(c)
        c.line(k, is_result)
        before = self.before_file()
        self.host.send_signal(signal.SIGSTOP)
        try:
            t = time.time()
            self.assertEqual(self.cli("status").stdout, "The claude host for %s did not answer.\n" % self.hostdir)
            self.assertLess(time.time() - t, 8)
            self.assertEqual(json.loads(self.cli("status", "--json").stdout), {"no_answer": True})
            silent = os.path.join(self.dir, "silent.json")
            with open(silent, "w") as f:
                f.write(self.cli("status", "--json").stdout)
            self.assertEqual(self.cli("changes", before).stdout,
                             "The claude host did not answer, so nothing can be said about its sessions now.\n")
        finally:
            self.host.send_signal(signal.SIGCONT)
        # The read before the restart was the one that got no answer.
        r = self.cli("changes", silent)
        self.assertEqual((r.returncode, r.stdout), (
            0, "The sessions could not be read before the restart, so nothing can be said about each one.\n"))
        # No host at all is still said as that.
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.assertEqual(self.cli("status").stdout, "No claude host runs for %s.\n" % self.hostdir)
        self.assertEqual(self.cli("status", "--json").stdout, "null\n")
        self.assertEqual(self.cli("changes", before).stdout.splitlines()[-1], "1 session before: 1 gone; no claude host runs now.")

    def test_changes_says_in_a_sentence_that_a_file_holds_no_status(self):
        cannot = "The sessions could not be read before the restart, so nothing can be said about each one.\n"
        path = os.path.join(self.dir, "odd.json")
        for text in ("", "[]", "{}", "7", '{"pid": 7}', '{"pid": 7, "sessions": [{"key": "T1/C1/1.000100"}]}',
                     '{"pid": 7, "sessions": ["x"]}', '{"sessions": []}', "{not json"):
            with open(path, "w") as f:
                f.write(text)
            r = self.cli("changes", path)
            self.assertEqual((r.returncode, r.stdout, r.stderr), (0, cannot, ""), text)
        r = self.cli("changes", os.path.join(self.dir, "none.json"))
        self.assertEqual((r.returncode, r.stdout, r.stderr), (0, cannot, ""))

    def test_ask_gives_up_on_a_socket_that_never_sends_the_reply(self):
        # Something at the socket that keeps sending lines and never the
        # reply: ask's time is for the whole answer, not for each read.
        folder = os.path.join(self.dir, "chatty")
        os.mkdir(folder)
        with open(os.path.join(folder, "secret"), "w") as f:
            f.write("s")
        srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        srv.bind(os.path.join(folder, "host.sock"))
        srv.listen(1)
        stop = threading.Event()

        def chatter():
            conn, _ = srv.accept()
            try:
                while not stop.is_set():
                    conn.sendall(b'{"event":"noise"}\n')
                    time.sleep(0.2)
            except OSError:
                pass
            finally:
                conn.close()

        threading.Thread(target=chatter, daemon=True).start()
        self.addCleanup(srv.close)
        self.addCleanup(stop.set)
        # Asked on a thread, so that an ask with no end fails this test
        # where it would hold every test after it.
        said = []

        def asks():
            try:
                said.append(claude_host.ask(folder, "status", timeout=1.0))
            except OSError as e:
                said.append(e)

        asking = threading.Thread(target=asks, daemon=True)
        asking.start()
        asking.join(3)
        self.assertFalse(asking.is_alive(), "ask was still reading after 3 s with 1 s to answer in")
        self.assertIsInstance(said[0], OSError)
        self.assertEqual(claude_host.read_status(folder), (None, False))

    def test_stop_stops_every_session_and_the_host(self):
        c = self.conn()
        keys = ["T1/C1/1700000000.000100", "T1/C1/1700000000.000200"]
        for k in keys:
            self.start(c, key=k)
            c.line(k, is_result)
        pids = [s["pid"] for s in c.request("status")["sessions"]]
        out = subprocess.run([sys.executable, "-I", HOST, "stop", "--dir", self.hostdir], capture_output=True,
                             text=True, timeout=30).stdout
        self.assertIn("Stopped the claude host for %s and its 2 sessions (each stays stopped until you continue it or write to it in its panel)." % self.hostdir, out)
        self.host.wait(5)
        self.assertFalse(any(alive(p) for p in pids))
        self.assertFalse(os.path.exists(self.sock))
        out = subprocess.run([sys.executable, "-I", HOST, "status", "--dir", self.hostdir], capture_output=True,
                             text=True, timeout=10).stdout
        self.assertEqual(out.strip(), "No claude host runs for %s." % self.hostdir)

    def test_at_most_8_sessions_run(self):
        c = self.conn()
        for n in range(8):
            self.assertTrue(self.start(c, key="T1/C1/1700000000.%06d" % n)["ok"])
        r = self.start(c, key="T1/C1/1700000000.000999")
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "8 sessions run already; stop one first.")

    def test_a_host_after_a_crash_ends_the_claude_it_left_and_nothing_else(self):
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="ignore stop")
        c.line(k, is_result)
        with open(self.record) as f:
            pid = json.load(f)["pid"]
        # A process the host never ran, listed with another start time: a
        # reused pid. It is left alone.
        other = subprocess.Popen(["/bin/sleep", "60"], start_new_session=True)
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        with open(os.path.join(self.hostdir, "children.json")) as f:
            rows = json.load(f)
        self.assertEqual([(r["pid"], r["key"]) for r in rows], [(pid, k)])
        self.host.send_signal(signal.SIGKILL)
        self.host.wait(5)
        with open(os.path.join(self.hostdir, "children.json"), "w") as f:
            json.dump(rows + [{"pid": other.pid, "started": "Mon Jan  1 00:00:00 2001", "key": "x", "session_id": None}], f)
        self.assertTrue(alive(pid))
        self.host = self.start_host(FAKE)
        # It ends them as it starts: TERM, then KILL 5 s on.
        for _ in range(120):
            if not alive(pid):
                break
            time.sleep(0.1)
        self.assertFalse(alive(pid))
        time.sleep(0.5)
        self.assertIsNone(other.poll())
        with open(os.path.join(self.hostdir, "children.json")) as f:
            self.assertEqual(json.load(f), [])

    def hello(self, since=None):
        """A new connection that says hello: its welcome, the replay after it
        in c.events as it comes."""
        c = self.conn()
        return c, c.request("hello", since=since or {})

    def test_hello_comes_back_with_what_it_missed_and_nothing_twice(self):
        k = "T1/C1/1700000000.000100"
        c, w = self.hello()
        self.assertEqual((w["protocol"], w["sessions"]), (2, []))
        self.start(c)
        n = c.until(lambda e: e.get("key") == k and is_result(e.get("line", {})))["n"]
        run = next(e["started"]["run"] for e in c.events if e.get("key") == k and "started" in e)
        c.close()
        self.conns.remove(c)
        # A prompt sent by a client that leaves at once: its turn runs
        # with no client attached.
        d = self.conn()
        d.request("send", key=k, text="what now?")
        d.close()
        self.conns.remove(d)
        time.sleep(1.5)
        c, w = self.hello({k: {"run": run, "n": n}})
        x = w["sessions"][0]
        self.assertEqual((x["key"], x["run"], x["folder"], x["in_turn"], x["asks"]), (k, run, self.folder, False, []))
        self.assertNotIn("lost", x)
        c.line(k, is_result)
        got = [e["n"] for e in c.events if e.get("key") == k]
        self.assertEqual(got[0], n + 1, "the replay starts right after what the client had")
        self.assertEqual(got, list(range(n + 1, n + 1 + len(got))), "in order, each once")
        self.assertIn("Done. You asked: what now?", texts(c, k))
        # Live events go on after the replay.
        c.request("send", key=k, text="and then?")
        c.line(k, is_result)
        self.assertIn("Done. You asked: and then?", texts(c, k))

    def test_hello_for_another_run_or_with_nothing_gets_every_event_kept(self):
        k = "T1/C1/1700000000.000100"
        c, w = self.hello()
        self.start(c)
        c.line(k, is_result)
        last = max(e["n"] for e in c.events if e.get("key") == k and "n" in e)  # its models event has none
        for since in ({}, {k: {"run": "other", "n": last}}):
            d, w = self.hello(since)
            d.line(k, is_result)
            self.assertEqual([e["n"] for e in d.events if e.get("key") == k][0], 1)

    def test_a_buffer_keeps_the_last_events_and_counts_what_fell_out(self):
        b = claude_host.Buffer({})
        for n in range(1, claude_host.BUFFER_EVENTS + 11):
            b.add(n, b"x\n")
        events, lost = b.after(3)
        self.assertEqual((len(events), lost), (claude_host.BUFFER_EVENTS, 7))
        self.assertEqual(b.after(b.n), ([], 0))
        big = claude_host.Buffer({})
        for n in range(1, 4):
            big.add(n, b"y" * (claude_host.BUFFER_BYTES // 2))
        self.assertEqual(big.after(0)[1], 1)

    def test_welcome_names_an_open_ask_and_an_ended_session_with_its_exit(self):
        asked, ended = "T1/C1/1700000000.000100", "T1/C1/1700000000.000200"
        c, w = self.hello()
        self.start(c, key=asked, first="please ask")
        ask = c.line(asked, can_use_tool)
        self.start(c, key=ended)
        c.line(ended, is_result)
        c.request("stop", key=ended)
        c.exit(ended)
        _, w = self.hello()
        by = {x["key"]: x for x in w["sessions"]}
        self.assertEqual(by[asked]["asks"], [ask])
        self.assertTrue(by[asked]["in_turn"])
        self.assertTrue(by[ended]["exit"]["by_stop"])
        self.assertNotIn("in_turn", by[ended])

    def test_an_ask_nobody_answers_while_no_client_is_attached_is_interrupted(self):
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.host = self.start_host(FAKE)
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        p = subprocess.Popen([sys.executable, "-I", HOST, "--dir", self.hostdir, "--claude", FAKE, "--chrome-manifest",
                              self.manifest, "--ask-wait", "2"], env=dict(os.environ, FAKE_CLAUDE_RECORD=self.record,
                              CLAUDE_CONFIG_DIR=self.config), stderr=subprocess.DEVNULL)
        self.until_up(p)
        self.host = p
        k = "T1/C1/1700000000.000100"
        c, w = self.hello()
        self.start(c, first="please ask")
        c.line(k, can_use_tool)
        # A client attached: the ask waits.
        time.sleep(3.5)
        self.assertEqual(c.request("status")["sessions"][0]["state"], "asks")
        c.close()
        self.conns.remove(c)
        time.sleep(4)
        c, w = self.hello({k: {"run": w["sessions"][0]["run"] if w["sessions"] else "", "n": 0}})
        notes = [e["note"] for e in c.events if e.get("key") == k and "note" in e]
        if not notes:
            notes = [c.until(lambda e: e.get("key") == k and "note" in e)["note"]]
        self.assertEqual(notes, ["Interrupted: nobody answered for 0 min while slk was away."])
        self.assertEqual(w["sessions"][0]["asks"], [])
        r = c.line(k, is_result)
        self.assertEqual(r["subtype"], "error_during_execution")
        self.assertEqual(c.request("status")["sessions"][0]["state"], "following")

    def restart_host(self, **kw):
        """Stops the test's host and starts one with kw (start_host's)."""
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.host = self.start_host(FAKE, **kw)

    def test_a_session_gets_none_of_slks_variables(self):
        # The host's environment is the launch's that started it: slk's
        # role, its config's values, never a session's.
        self.restart_host(env={"SLK_ROLE": "user", "SLK_HOST_CONFIG_anthropic_api_key": "sk-test", "SLK_CLAUDE_HOST_TOKEN": "t"})
        c = self.conn()
        self.start(c)
        c.line("T1/C1/1700000000.000100", is_result)
        with open(self.record) as f:
            rec = json.load(f)
        self.assertEqual(rec["slk_env"], [])
        self.assertFalse(rec["claudecode"])

    def test_an_answer_and_a_prompt_reach_every_client(self):
        # The app and a pane on one host: what one does, the other shows.
        k = "T1/C1/1700000000.000100"
        a, _ = self.hello()
        b, _ = self.hello()
        self.start(a, first="please ask")
        rid = a.line(k, can_use_tool)["request_id"]
        b.line(k, can_use_tool)
        self.assertTrue(a.request("answer", key=k, request_id=rid, allow=False, text="not that")["ok"])
        got = b.until(lambda e: e.get("key") == k and "answered" in e)["answered"]
        self.assertEqual(got, {"request_id": rid, "allow": False, "text": "not that"})
        # The other's stale card: its answer is refused by the ask's id.
        r = b.request("answer", key=k, request_id=rid, allow=True)
        self.assertFalse(r["ok"])
        self.assertIn("no open permission ask", r["error"])
        b.line(k, is_result)
        self.assertTrue(b.request("send", key=k, text="try the tests")["ok"])
        self.assertEqual(a.until(lambda e: e.get("key") == k and "prompt" in e and e["prompt"]["text"] == "try the tests")["prompt"],
                         {"text": "try the tests"})
        # The start's first message too, and a returning client's replay
        # closes the ask it holds.
        firsts = [e["prompt"]["text"] for e in b.events if e.get("key") == k and "prompt" in e]
        self.assertEqual(firsts, ["please ask", "try the tests"])
        c, w = self.hello()
        c.line(k, is_result)
        kinds = [next(x for x in ("prompt", "answered", "line") if x in e) for e in c.events if e.get("key") == k and ("prompt" in e or "answered" in e or ("line" in e and can_use_tool(e["line"])))]
        self.assertEqual(kinds[:3], ["prompt", "line", "answered"])

    def test_a_welcome_names_the_options_a_set_changed(self):
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c)
        c.line(k, is_result)
        self.assertTrue(c.request("set", key=k, option="mode", value="plan")["ok"])
        # claude names the model in its own words; the event names it as
        # the host's table does too, and so does a later welcome.
        self.assertTrue(c.request("set", key=k, option="model", value="sonnet")["ok"])
        took = c.until(lambda e: e.get("key") == k and "model" in e.get("options", {}))
        self.assertEqual((took["options"], took["names"]), ({"model": "fake-sonnet"}, {"model": "sonnet"}))
        _, w = self.hello()
        self.assertEqual((w["sessions"][0]["options"]["mode"], w["sessions"][0]["options"]["model"]), ("plan", "sonnet"))

    def silent_client(self):
        """A slk that hangs without closing (a frozen pane): it says hello
        and reads nothing."""
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.connect(self.sock)
        self.addCleanup(s.close)
        s.sendall((json.dumps({"secret": self.secret}) + "\n" + json.dumps({"op": "hello", "id": 1, "since": {}}) + "\n").encode())
        return s

    def sent(self, c, k):
        """About how many bytes of session k's events c was sent."""
        return sum(len(json.dumps(e)) for e in c.events if e.get("key") == k)

    def test_a_client_that_reads_nothing_is_dropped_and_holds_up_nothing(self):
        # One slk hangs without closing: the host holds 1 MB for it
        # (SEND_BUFFER), and ten long replies in pieces are more.
        self.restart_host(extra=["--send-wait", "1"])
        k = "T1/C1/1700000000.000100"
        stuck = self.silent_client()
        b, _ = self.hello()
        self.start(b, first="write markdown")
        for _ in range(10):
            b.line(k, is_result, timeout=5)
            b.request("send", key=k, text="write markdown")
        b.line(k, is_result, timeout=5)
        self.assertGreater(self.sent(b, k), claude_host.SEND_BUFFER, "the session wrote less than the host holds for the stuck client")
        # A new slk is welcomed at once, and a stop reports its exit.
        t = time.time()
        self.hello()
        self.assertLess(time.time() - t, 3)
        b.request("stop", key=k)
        b.exit(k, timeout=5)
        # The stuck one was dropped: what it reads ends.
        stuck.settimeout(5)
        got = 0
        while True:
            data = stuck.recv(65536)
            if not data:
                break
            got += len(data)
        if sys.platform == "darwin":  # Linux caps the size at its own limit
            self.assertGreater(got, claude_host.SEND_BUFFER * 0.9, "the host held less for it than it asks the kernel for")

    def test_a_probe_does_not_hold_off_the_ask_timer(self):
        # tools/claude-host.sh status, or a bridge's, is no slk attached.
        self.restart_host(extra=["--ask-wait", "2"])
        k = "T1/C1/1700000000.000100"
        c, w = self.hello()
        self.start(c, first="please ask")
        c.line(k, can_use_tool)
        c.close()
        self.conns.remove(c)
        end = time.time() + 4
        while time.time() < end:
            claude_host.ask(self.hostdir, "status")
            time.sleep(0.2)
        self.assertEqual(claude_host.ask(self.hostdir, "status")["sessions"][0]["state"], "following")

    def test_the_ask_timer_counts_from_the_oldest_open_ask(self):
        s = claude_host.Session(None, "T1/C1/1700000000.000100", {}, None)
        ask = lambda rid: {"type": "control_request", "request_id": rid, "request": {"subtype": "can_use_tool", "input": {}}}
        s.watch(ask("a"))
        first = s.asked_at
        time.sleep(0.05)
        s.watch(ask("b"))
        self.assertEqual(s.asked_at, first)
        s.watch({"type": "control_cancel_request", "request_id": "a"})
        self.assertEqual(s.asked_at, s.ask_times["b"])
        self.assertGreater(s.asked_at, first)
        s.watch({"type": "control_cancel_request", "request_id": "b"})
        self.assertIsNone(s.asked_at)

    def test_a_start_that_waits_on_the_lock_as_the_host_decides_to_exit_is_refused(self):
        # The stale exit's decision takes the host's lock and sets shutting
        # in it; a start that was already on its way waits for the lock,
        # then sees shutting, and starts nothing.
        h = claude_host.Host(FAKE, "s" * 64, self.dir)
        got = []
        h.lock.acquire()
        t = threading.Thread(target=lambda: got.append(h.start("T1/C1/1700000000.000100",
                             {"argv": ["claude"], "folder": self.folder, "first_message": "hi"})))
        t.start()
        time.sleep(0.2)  # the start is past its checks, waiting for the lock
        h.shutting.set()
        h.lock.release()
        t.join(10)
        try:
            self.assertEqual(got, ["the host is stopping"])
        finally:
            h.shutdown()

    def test_the_host_starts_nothing_at_its_own_start(self):
        self.assertEqual(claude_host.ask(self.hostdir, "status")["sessions"], [])
        self.assertFalse(os.path.exists(self.record), "a claude ran")

    def test_its_log_holds_no_session_text(self):
        log = os.path.join(self.dir, "host.log")
        with open(log, "ab") as f:
            self.restart_host(stderr=f)
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c, first="please ask about zebra-words")
        rid = c.line(k, can_use_tool)["request_id"]
        c.request("answer", key=k, request_id=rid, allow=False, text="no zebra-answer")
        c.line(k, is_result)
        c.request("send", key=k, text="crash now zebra-prompt")
        c.exit(k)
        with open(log) as f:
            text = f.read()
        self.assertIn("start " + k, text)
        self.assertNotIn("zebra", text)
        self.assertNotIn("fake:", text)  # claude's stderr

    def test_a_key_with_a_newline_is_refused(self):
        c = self.conn()
        r = self.start(c, key="T1/C1/1700000000.000100\n")
        self.assertEqual((r["ok"], r["error"]), (False, "bad key"))

    def test_hello_again_on_a_live_connection_replays_and_sends_each_event_once(self):
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c)
        c.line(k, is_result)
        c.events.clear()
        w = c.request("hello", since={})
        self.assertEqual(w["sessions"][0]["key"], k)
        c.line(k, is_result)  # the replay
        c.events.clear()
        c.request("send", key=k, text="once")
        c.line(k, is_result)
        ns = [e["seq"] for e in c.events if e.get("key") == k]  # a piece of a reply has no n
        self.assertEqual(len(ns), len(set(ns)), "an event came twice")

    def host_with_short_tasks(self):
        """A host whose fake ends each background task 0.6 s after its start."""
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.host = self.start_host(FAKE, env={"FAKE_TASK_SECONDS": "0.6"})

    def test_background_work_lines_pass_through_and_the_task_ends_after_its_turn(self):
        # What the session runs in the background reaches slk as Claude
        # Code says it: the set, the start, and after the turn's end the
        # empty set and the task's end, then the turn Claude Code starts.
        self.host_with_short_tasks()
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c, first="run in background")
        first = c.until(lambda e: e.get("key") == k and is_result(e.get("line", {})))["n"]
        c.line(k, is_result, timeout=12)
        lines = [e["line"] for e in c.events if e.get("key") == k and "line" in e]
        got = [l["subtype"] for l in lines if l.get("type") == "system" and l["subtype"] != "init"]
        self.assertEqual(got, ["background_tasks_changed", "task_started",
                               "background_tasks_changed", "task_updated", "task_notification"])
        sets = [l["tasks"] for l in lines if l.get("subtype") == "background_tasks_changed"]
        self.assertEqual([(t["task_type"], t["description"]) for t in sets[0]], [("local_bash", "Start the dev server")])
        self.assertEqual(sets[1], [])
        after = [e["n"] > first for e in c.events if e.get("line", {}).get("subtype") == "background_tasks_changed"]
        self.assertEqual(after, [False, True], "the task ran past its turn's end")
        started = next(l for l in lines if l.get("subtype") == "task_started")
        self.assertEqual((started["task_id"], started["is_backgrounded"]), (sets[0][0]["task_id"], True))
        ended = next(l for l in lines if l.get("subtype") == "task_notification")
        self.assertEqual((ended["task_id"], ended["status"]), (started["task_id"], "completed"))
        self.assertIn("The dev server exited: code 0.", texts(c, k))

    def test_a_client_back_in_the_middle_of_background_work_gets_the_ends_it_missed(self):
        self.host_with_short_tasks()
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c, first="two agents")
        n = c.until(lambda e: e.get("key") == k and is_result(e.get("line", {})))["n"]
        run = next(e["started"]["run"] for e in c.events if e.get("key") == k and "started" in e)
        had = [e["line"]["tasks"] for e in c.events if e.get("line", {}).get("subtype") == "background_tasks_changed"]
        self.assertEqual([len(t) for t in had], [1, 2], "both agents ran when the client left")
        c.close()
        self.conns.remove(c)
        time.sleep(2.5)  # both agents end, 0.6 s and 1.2 s after their start, with no client attached
        c, w = self.hello({k: {"run": run, "n": n}})
        self.assertNotIn("lost", w["sessions"][0])
        self.assertFalse(w["sessions"][0]["in_turn"])
        replay = []
        while len([e for e in replay if is_result(e.get("line", {}))]) < 2:
            replay.append(c.until(lambda e: e.get("key") == k))
        self.assertEqual([e["n"] for e in replay], list(range(n + 1, n + 1 + len(replay))), "in order, each once")
        sets = [[t["description"] for t in e["line"]["tasks"]] for e in replay if e.get("line", {}).get("subtype") == "background_tasks_changed"]
        self.assertEqual(sets, [["Write the cache tests"], []])
        ends = [e["line"]["status"] for e in replay if e.get("line", {}).get("subtype") == "task_notification"]
        self.assertEqual(ends, ["completed", "completed"])

    def test_a_host_whose_file_changed_exits_once_no_session_runs(self):
        copy = os.path.join(self.dir, "host-copy.py")
        with open(HOST) as f:
            code = f.read()
        with open(copy, "w") as f:
            f.write(code)
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        self.host = self.start_host(FAKE, host=copy)
        k = "T1/C1/1700000000.000100"
        c, w = self.hello()
        self.assertFalse(w["stale"])
        self.start(c)
        c.line(k, is_result)
        with open(copy, "a") as f:
            f.write("# changed\n")
        _, w = self.hello()
        self.assertTrue(w["stale"])
        time.sleep(2)
        self.assertIsNone(self.host.poll(), "it left a running session")
        c.request("stop", key=k)
        c.exit(k)
        self.host.wait(5)

    def test_a_nested_line_is_ignored_and_the_connection_goes_on(self):
        c = self.conn()
        c.s.sendall(b"[" * 5000 + b"\n")
        self.assertIn("pid", c.request("status"))
        d = Conn.__new__(Conn)
        d.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        d.s.connect(self.sock)
        d.s.sendall(b"[" * 4000 + b"\n")
        d.s.settimeout(3)
        self.assertEqual(d.s.recv(10), b"")
        d.s.close()

    def test_load_keeps_every_connection_in_order_and_nothing_stalls(self):
        # The review's stress run, short: sessions taking turns, a mode
        # changing over and over, clients saying hello and leaving.
        import random
        import threading
        keys = ["T1/C1/1700000000.00010%d" % i for i in range(3)]
        stop, problems, counts = threading.Event(), [], {"turns": 0, "hellos": 0}

        def driver(key):
            c = self.conn()
            c.request("hello", since={})
            self.start(c, key=key)
            while not stop.is_set():
                c.line(key, is_result, timeout=10)
                c.events.clear()
                counts["turns"] += 1
                c.s.sendall((json.dumps({"op": "send", "id": 0, "key": key, "text": "say options"}) + "\n").encode())

        def setter():
            c = self.conn()
            c.request("hello", since={})
            while not stop.is_set():
                c.request("set", key=random.choice(keys), option="mode", value=random.choice(["default", "plan", "auto"]))
                c.events.clear()

        def helloer():
            while not stop.is_set():
                c = Conn(self.sock, self.secret)
                c.request("hello", since={})
                counts["hellos"] += 1
                want = {}
                end = time.time() + random.uniform(0.05, 0.3)
                c.events.clear()
                while time.time() < end:
                    try:
                        e = c.until(lambda e: True, timeout=0.3)
                    except AssertionError:
                        break
                    k = e.get("key")
                    if k is None or "n" not in e:
                        continue
                    if k in want and e["n"] != want[k] + 1:
                        problems.append("%s: n=%d after n=%d" % (k, e["n"], want[k]))
                    want[k] = e["n"]
                c.close()

        def run(f):
            try:
                f()
            except Exception as e:  # noqa: BLE001 - a stall is a problem to report
                if not stop.is_set():
                    problems.append("%s: %r" % (f.__name__, e))

        threads = [threading.Thread(target=run, args=(lambda k=k: driver(k),), daemon=True) for k in keys]
        threads += [threading.Thread(target=run, args=(setter,), daemon=True)]
        threads += [threading.Thread(target=run, args=(helloer,), daemon=True) for _ in range(3)]
        for t in threads:
            t.start()
        time.sleep(4)
        stop.set()
        for t in threads:
            t.join(12)
        self.assertEqual(problems, [])
        self.assertGreater(counts["turns"], 10)
        self.assertGreater(counts["hellos"], 5)

    # ---------- A reply as it is written (--include-partial-messages) ----------

    def fake_says(self, flags, prompt="hello there", env=None):
        """The fake started with flags and given one prompt: the lines it
        wrote, what it wrote on stderr, and its exit code."""
        p = subprocess.run([sys.executable, "-I", FAKE] + flags, cwd=self.folder, capture_output=True, text=True, timeout=30,
                           input=json.dumps({"type": "user", "message": {"role": "user", "content": prompt}}) + "\n",
                           env=dict(os.environ, CLAUDE_CONFIG_DIR=os.path.join(self.dir, "claude-config"), **(env or {})))
        return [json.loads(l) for l in p.stdout.splitlines()], p.stderr, p.returncode

    def written(self, lines):
        """Checks the pieces among lines (claude's, in order) against the
        whole lines: each block of the session's own is a start, its
        pieces, then its whole line, then its stop, and a text's pieces
        together are its whole text. Returns how many pieces of text
        there were."""
        pieces, open_text, count = None, None, 0
        for l in lines:
            if l.get("type") == "stream_event" and l["parent_tool_use_id"] is None:
                e = l["event"]
                if e["type"] == "content_block_start":
                    self.assertIsNone(pieces, "a block started inside another")
                    pieces, open_text = [], e["content_block"]["type"] == "text"
                elif e["type"] == "content_block_delta" and e["delta"]["type"] == "text_delta":
                    self.assertTrue(open_text, "a piece of text outside a text block")
                    pieces.append(e["delta"]["text"])
                    count += 1
                elif e["type"] == "content_block_stop":
                    self.assertEqual(pieces, "whole", "a block stopped before its whole line")
                    pieces = None
            elif l.get("type") == "assistant" and l["parent_tool_use_id"] is None:
                self.assertIsNotNone(pieces, "a whole line with no block open")
                block, = l["message"]["content"]
                if block["type"] == "text":
                    self.assertEqual("".join(pieces), block["text"])
                pieces = "whole"
        self.assertIsNone(pieces, "a block was left open")
        return count

    def test_the_fake_writes_a_text_in_pieces_as_captured_only_when_started_with_the_flag(self):
        # As two real sessions of Claude Code 2.1.357 wrote a text
        # (fake_claude.py's head says what was captured): without
        # --include-partial-messages every block comes whole and no
        # stream_event line is written.
        without = [a for a in FIXED if a != "--include-partial-messages"]
        lines, _, code = self.fake_says(without, "write markdown")
        self.assertEqual(code, 0)
        self.assertEqual([l for l in lines if l.get("type") == "stream_event"], [])
        whole = [l for l in lines if l.get("type") != "stream_event"]
        lines, _, code = self.fake_says(FIXED, "write markdown")
        self.assertEqual(code, 0)
        # The same lines as without it, with the pieces among them.
        kinds = lambda ls: [(l["type"], l.get("subtype"), [b.get("text") for b in l.get("message", {}).get("content", [])]
                             if l["type"] == "assistant" else None) for l in ls]
        self.assertEqual(kinds([l for l in lines if l.get("type") != "stream_event"]), kinds(whole))
        self.assertGreater(self.written(lines), 300, "a long reply comes in hundreds of pieces")
        sizes = [len(l["event"]["delta"]["text"]) for l in lines if l.get("type") == "stream_event"
                 and l["event"]["type"] == "content_block_delta" and l["event"]["delta"]["type"] == "text_delta"]
        self.assertLessEqual(max(sizes), 19)
        # A turn's stream_event lines in the captured order.
        lines, _, _ = self.fake_says(FIXED, "say options")
        self.assertEqual([l["event"]["type"] for l in lines if l.get("type") == "stream_event"][:2] +
                         [l["event"]["type"] for l in lines if l.get("type") == "stream_event"][-3:],
                         ["message_start", "content_block_start", "content_block_stop", "message_delta", "message_stop"])

    def test_the_fake_writes_a_reply_slowly_a_wait_before_each_piece(self):
        # "write slowly" is a reply that comes over seconds, as a model
        # writes one: a wait before each piece (FAKE_PIECE_SECONDS), the
        # pieces together the whole text, which has a list, a code block
        # and a table. Without the flag the whole line comes after as
        # long a wait.
        t = time.time()
        lines, _, code = self.fake_says(FIXED, "write slowly", env={"FAKE_PIECE_SECONDS": "0.01"})
        took = time.time() - t
        self.assertEqual(code, 0)
        count = self.written(lines)
        self.assertGreater(count, 40)
        self.assertGreater(took, count * 0.01)
        whole, = [l["message"]["content"][0]["text"] for l in lines if l.get("type") == "assistant"]
        for mark in ("\n- `cache.Put`", "\n```go\n", "\n| Read | Before | After |\n|---|---|---|\n"):
            self.assertIn(mark, whole)
        self.assertEqual([l["subtype"] for l in lines if l.get("type") == "result"], ["success"])
        without = [a for a in FIXED if a != "--include-partial-messages"]
        t = time.time()
        lines, _, code = self.fake_says(without, "write slowly", env={"FAKE_PIECE_SECONDS": "0.01"})
        self.assertGreater(time.time() - t, count * 0.01)
        self.assertEqual([l for l in lines if l.get("type") == "stream_event"], [])
        self.assertEqual([l["message"]["content"][0]["text"] for l in lines if l.get("type") == "assistant"], [whole])

    def test_the_fake_writes_a_text_a_call_and_a_second_text(self):
        # "write between calls": a text in pieces, a Bash call and its
        # result, a second text in pieces.
        lines, _, code = self.fake_says(FIXED, "write between calls", env={"FAKE_PIECE_SECONDS": "0.001"})
        self.assertEqual(code, 0)
        self.written(lines)
        said = [(b["type"], b.get("name")) for l in lines if l.get("type") in ("assistant", "user") and isinstance(l["message"]["content"], list)
                for b in l["message"]["content"]]
        self.assertEqual(said, [("text", None), ("tool_use", "Bash"), ("tool_result", None), ("text", None)])
        self.assertEqual([l["subtype"] for l in lines if l.get("type") == "result"], ["success"])

    def test_an_interrupt_ends_a_reply_in_the_middle_of_a_text(self):
        # As a real session's did (fake_claude.py's head): the text's
        # whole line holds what was written, then the stops, the line
        # that says he interrupted, and the result.
        self.restart_host(env={"FAKE_PIECE_SECONDS": "0.02"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.start(c, first="write slowly")
        piece = lambda l: l.get("type") == "stream_event" and l["event"]["type"] == "content_block_delta"
        first = [c.line(k, piece) for _ in range(5)]
        t0 = time.time()
        self.assertTrue(c.request("interrupt", key=k)["ok"])
        res = c.line(k, is_result)
        self.assertEqual((res["subtype"], res["terminal_reason"]), ("error_during_execution", "aborted_streaming"))
        self.assertLess(time.time() - t0, 2)
        lines = [e["line"] for e in c.events if e.get("key") == k and "line" in e]
        pieces = first + [l for l in lines if piece(l)]
        self.assertLess(len(pieces), 40, "the reply went on after the interrupt")
        whole, = [l["message"]["content"][0]["text"] for l in lines if l.get("type") == "assistant"]
        self.assertEqual("".join(l["event"]["delta"]["text"] for l in pieces), whole)
        self.assertTrue(whole.startswith("The fix is in."), whole)
        self.assertNotIn("I will run the cache tests next.", whole)
        self.assertEqual([l["event"]["type"] for l in lines if l.get("type") == "stream_event" and not piece(l)],
                         ["message_start", "content_block_start", "content_block_stop", "message_delta", "message_stop"])
        self.assertIsNone([l["event"]["delta"]["stop_reason"] for l in lines if l.get("type") == "stream_event" and l["event"]["type"] == "message_delta"][0])
        self.assertEqual([l["message"]["content"][0]["text"] for l in lines if l.get("type") == "user"][-1:], ["[Request interrupted by user]"])
        del c.events[:]
        # A prompt sent while a text comes waits for its turn: the text
        # comes whole first.
        self.assertTrue(c.request("send", key=k, text="write slowly")["ok"])
        c.line(k, lambda l: l.get("type") == "stream_event" and l["event"]["type"] == "message_start" and l["event"]["message"]["id"] == "msg_fake_2")
        self.assertTrue(c.request("send", key=k, text="say options")["ok"])
        for _ in range(2):
            c.line(k, is_result, timeout=30)
        said = texts(c, k)
        self.assertEqual([t[:14] for t in said], ["The fix is in.", "Options: model"])
        self.assertTrue(said[0].endswith("I will run the cache tests next."))

    def test_the_fake_writes_a_tool_call_and_an_agent_in_pieces_in_shapes_no_capture_shows(self):
        # Assumed, not captured: a tool call comes in pieces of its input
        # (input_json_delta), and an agent's lines name the agent's call.
        # This holds what the fake writes, not what Claude Code does.
        lines, _, _ = self.fake_says(FIXED, "two agents")
        self.written(lines)
        self.assertTrue([l for l in lines if l.get("type") == "stream_event" and l["event"].get("delta", {}).get("type") == "input_json_delta"])
        self.assertTrue([l for l in lines if l.get("type") == "stream_event" and l["parent_tool_use_id"] is not None])

    def test_a_reply_reaches_slk_as_it_is_written_and_then_whole(self):
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c, first="write markdown")
        c.line(k, is_result)
        events = [e for e in c.events if e.get("key") == k and "line" in e]
        self.assertGreater(self.written([e["line"] for e in events]), 300)
        # A piece has no n: it is not one of the session's kept events.
        pieces = [e for e in events if e["line"].get("type") == "stream_event"]
        self.assertEqual([e for e in pieces if "n" in e], [])
        self.assertEqual([e["seq"] for e in events], sorted(e["seq"] for e in events))

    def test_what_is_still_being_written_is_not_kept_for_a_replay(self):
        # A long reply is hundreds of pieces: kept, they would push the
        # session's whole lines out of its last 2,000 events. A slk that
        # comes back is replayed every whole line and no piece.
        k = "T1/C1/1700000000.000100"
        c, _ = self.hello()
        self.start(c, first="write markdown")
        c.line(k, is_result)
        for _ in range(5):
            c.request("send", key=k, text="write markdown")
            c.line(k, is_result)
        live = [e for e in c.events if e.get("key") == k and "line" in e]
        pieces = [e for e in live if e["line"].get("type") == "stream_event"]
        self.assertGreater(len(pieces), claude_host.BUFFER_EVENTS, "the test needs more pieces than a buffer keeps events")
        d, w = self.hello()
        self.assertNotIn("lost", w["sessions"][0])
        last = w["sessions"][0]["n"]
        d.until(lambda e: e.get("key") == k and e.get("n") == last)
        replay = [e for e in d.events if e.get("key") == k] + [{"n": last}]
        self.assertEqual([e["n"] for e in replay], list(range(1, last + 1)), "every kept event, each once, from the first")
        self.assertEqual([e for e in replay if e.get("line", {}).get("type") == "stream_event"], [])
        self.assertEqual(len(texts(d, k)), 18, "the three whole texts of each of the six turns")
        self.assertEqual(texts(d, k), texts(c, k))

    def test_a_stuck_client_costs_a_reply_in_pieces_one_wait_and_no_piece(self):
        # Replies in thousands of small events, with one slk that reads
        # nothing: the host holds 1 MB of them for it (SEND_BUFFER), then
        # waits on it once, for --send-wait, and drops it. The client
        # that reads gets every piece, and the turns after that wait
        # behind nothing.
        self.restart_host(extra=["--send-wait", "1"])
        k = "T1/C1/1700000000.000100"
        stuck = self.silent_client()
        b, _ = self.hello()
        took = []
        for i in range(13):
            t = time.time()
            if i == 0:
                self.start(b, first="write markdown")
            else:
                b.request("send", key=k, text="write markdown")
            b.line(k, is_result, timeout=10)
            took.append(time.time() - t)
            if i == 9:
                self.assertGreater(self.sent(b, k), claude_host.SEND_BUFFER, "ten turns wrote less than the host holds for the stuck client")
        self.assertGreater(self.written([e["line"] for e in b.events if e.get("key") == k and "line" in e]), 5000)
        waited = [t for t in took[:10] if t >= 1]
        self.assertEqual(len(waited), 1, "the turns that waited on the stuck client, of %s" % ["%.1f" % t for t in took])
        self.assertLess(waited[0], 4, "the stuck client held the reply longer than its one wait")
        self.assertLess(sum(took[10:]), 2, "the turns after the stuck client was dropped waited behind it")
        stuck.settimeout(5)
        while stuck.recv(65536):  # dropped: what it reads ends
            pass

    def test_a_client_that_reads_slowly_is_not_dropped_by_a_reply_in_pieces(self):
        # The wait is for a client that reads nothing at all: one that
        # takes a little from its socket every few milliseconds, slower
        # than the pieces come, keeps its place and gets every one, and so
        # does the other. (With SMALL_BUFFER the host waits on it within a
        # few pieces.) It takes from the socket itself: a file over it
        # takes 8 kB at once and then nothing for the 26 sleeps those
        # lines last, and a sleep of 4 ms took 17 ms beside other checks
        # (2026-12-23): half the send wait, and all of it on a busier run.
        self.restart_host(extra=["--send-wait", "1"] + SMALL_BUFFER)
        k = "T1/C1/1700000000.000100"
        slow = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        slow.connect(self.sock)
        self.addCleanup(slow.close)
        slow.sendall((json.dumps({"secret": self.secret}) + "\n" + json.dumps({"op": "hello", "id": 1, "since": {}}) + "\n").encode())
        got, done = [], threading.Event()

        def drip():
            held = b""
            while not any(is_result(l) for l in got):
                more = slow.recv(4096)
                if not more:
                    break
                *whole, held = (held + more).split(b"\n")
                events = [json.loads(raw) for raw in whole]
                got.extend(e["line"] for e in events if e.get("key") == k and "line" in e)
                time.sleep(0.004)
            done.set()

        threading.Thread(target=drip, daemon=True).start()
        b, _ = self.hello()
        self.start(b, first="write markdown")
        b.line(k, is_result, timeout=20)
        self.assertTrue(done.wait(20), "the slow client never got the turn's end")
        self.assertTrue(got and is_result(got[-1]), "the host dropped the slow client")
        fast = [e["line"] for e in b.events if e.get("key") == k and "line" in e]
        self.assertGreater(self.written(fast), 300)
        self.assertEqual(self.written(got), self.written(fast))

    def test_a_claude_that_does_not_know_the_flag_ends_with_its_own_words(self):
        # A Claude Code from before --include-partial-messages refuses it
        # as it refuses any option it does not know, and the session's
        # exit carries what it said: the panel shows the exit's code and
        # these lines (internal/gui, SessionStopped).
        self.restart_host(env={"FAKE_BEFORE_PARTIAL": "1"})
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(self.start(c)["ok"])
        e = c.exit(k)
        self.assertEqual((e["code"], e["reason"], e["by_stop"]), (1, "exited with code 1", False))
        self.assertEqual(e["stderr"], ["error: unknown option '--include-partial-messages'"])
        self.assertEqual([ev for ev in c.events if ev.get("key") == k and "line" in ev], [], "it wrote no line")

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

    def test_the_host_needs_an_executable(self):
        p = subprocess.run([sys.executable, "-I", HOST, "--dir", self.hostdir + "2", "--claude", "claude"],
                           capture_output=True, text=True)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("not an executable", p.stderr)

    def test_the_host_refuses_a_folder_as_its_executable(self):
        # A folder's x bit lets it be entered, so it passes the test for
        # "may be executed": a host that took one would serve and start
        # nothing.
        p = subprocess.Popen([sys.executable, "-I", HOST, "--dir", self.hostdir + "3", "--claude", self.folder],
                             stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
        try:
            err = p.communicate(timeout=5)[1]
        except subprocess.TimeoutExpired:
            p.kill()
            p.communicate()
            self.fail("the host took the folder %s as its executable and serves" % self.folder)
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("not an executable", err)

    def test_the_host_takes_a_link_to_its_executable(self):
        # claude is often installed as a link to the program itself: what
        # the name leads to is what must be a file.
        self.host.send_signal(signal.SIGTERM)
        self.host.wait(15)
        link = os.path.join(self.dir, "claude-link")
        os.symlink(FAKE, link)
        self.host = self.start_host(link)
        c = self.conn()
        k = "T1/C1/1700000000.000100"
        self.assertTrue(self.start(c)["ok"])
        c.line(k, is_result)
        self.assertIn("Done. You asked: hello there", texts(c, k))


class HostTestFolders(unittest.TestCase):
    def test_a_test_leaves_no_folder_behind(self):
        t = HostTest("test_a_wrong_secret_gets_nothing")
        r = unittest.TestResult()
        t.run(r)
        self.assertTrue(r.wasSuccessful(), r.failures + r.errors)
        self.assertFalse(os.path.exists(t.dir), t.dir)


if __name__ == "__main__":
    unittest.main()

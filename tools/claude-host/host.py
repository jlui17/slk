#!/usr/bin/env python3
# The claude host: runs the Claude Code sessions of one slk launch on the
# Mac, where they can act on this computer, and relays them to slk.
#
# tools/host-bridge.py starts it as its own child for the launch and stops
# it when the launch ends, and every session ends with it; so does every
# session when slk's last connection closes. slk reaches it
# through the bridge's relay to this host's unix socket. Each connection
# first sends {"token": ...}, the per-launch secret the bridge passes in
# SLK_CLAUDE_HOST_TOKEN; anything else closes the connection.
#
# The host starts one program only, the executable named by --claude when
# it starts. A start request names the thread's key, the argv (whose first
# word must be "claude"), an existing folder, the first message and the
# session's options by name; the host refuses an argv with any other word,
# builds every flag from its own tables (its fixed flags first, then the
# options'), and execs the program with no shell. Requests and events are
# newline-delimited JSON:
#
#   requests (each with an "id"; the host answers {"reply": id, "ok": bool[, "error": ...]})
#     start     {key, argv, folder, first_message, options: {model, effort, mode, where}, worktree}
#     send      {key, text}
#     interrupt {key}
#     answer    {key, request_id, allow, text}   a permission ask still open
#     set       {key, option, value}            one option of a running session
#     about     {}                              answered {chrome: bool}: what this Mac offers
#     stop      {key}
#   events, to every connection
#     {key, seq, started: {folder, options, worktree}}
#     {key, seq, options: {<option>: <value>}[, late: {<option>: <name asked>}]}
#                                               a change claude took, as it says it took it,
#                                               in claude's order; late after the set's wait
#     {key, seq, option_waiting: {option}}      a set's wait ended with no answer: not confirmed
#     {key, seq, option_refused: {option, error}}  a late answer that refused it
#     {key, seq, line: <one JSON object claude wrote>}
#     {key, seq, text: <a line claude wrote that is not a JSON object>}
#     {key, seq, exit: {code, signal, by_stop, reason, stderr: [last lines]}}
#
# The host reads claude's lines only to answer what it must: a permission
# ask (can_use_tool) waits for the reader's answer, a cancel withdraws it,
# and any other control request gets an error answer so claude does not
# hang. Every line, known or not, goes on to slk unchanged.
#
# Stdlib only, Python 3.9: python3 is Apple-signed, so Santa leaves it be.
import argparse
import collections
import hmac
import json
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time

# The flags that make claude speak stream-json on stdin and stdout, in
# the session's permission mode (auto unless the reader chose another),
# with permission asks sent to this host (the Agent SDK's own way:
# --permission-prompt-tool stdio).
def fixed_flags(mode):
    return [
        "-p",
        "--input-format", "stream-json",
        "--output-format", "stream-json",
        "--verbose",
        "--permission-mode", MODES[mode],
        "--permission-prompts", "host",
        "--permission-prompt-tool", "stdio",
        "--settings", SETTINGS,
    ]


# The MCP servers every session denies by name, through --settings: one
# session's flag layer, nothing written to the reader's config. In -p
# sessions Claude Code ranks a claude.ai connector above a plugin's
# server at the same URL, even when the connector is not signed in, so
# the plugin's server (the one a terminal session has) is dropped and the
# connector waits for a sign-in a -p session cannot do. Denying the
# connector gives the plugin's server back: claude.ai Slack for the Slack
# plugin's. A second such duplicate is one more row.
DENIED_MCP_SERVERS = ["claude.ai Slack"]
SETTINGS = json.dumps({"deniedMcpServers": [{"serverName": n} for n in DENIED_MCP_SERVERS]}, separators=(",", ":"))
# What Claude Code writes on stderr for each at every start: no error.
DENIED_WARNINGS = {"Warning: claude.ai MCP server blocked by enterprise policy: " + n for n in DENIED_MCP_SERVERS}

# Claude in Chrome: the session drives the reader's Chrome through the
# Claude extension. A word both ways, so neither the reader's interactive
# setting nor an inherited variable decides it. Set when it starts.
CHROMES = {"on": "--chrome", "off": "--no-chrome"}
# Where Claude Code's extension installs its native messaging host: the
# Mac supports Claude in Chrome when it is there.
CHROME_MANIFEST = os.path.expanduser(
    "~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json")


# The session's options, each a name slk sends and the value the host
# passes to claude for it: every flag and control request is built from
# these tables, never from the text a request carried. None is no flag
# (Claude Code's own default). internal/claudesession/options.go and the
# page's session.js hold the same names (a Go test holds the three
# together). bypassPermissions is left out on purpose: no session slk
# starts skips the permission asks. Adding a mode is one row here and
# one in each of the other two.
MODELS = {"default": None, "opus": "opus", "sonnet": "sonnet", "haiku": "haiku", "fable": "fable"}
EFFORTS = {"default": None, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max"}
MODES = {"default": "default", "acceptEdits": "acceptEdits", "plan": "plan", "auto": "auto"}
# Where it runs: in the folder, or in a new git worktree of it, which
# Claude Code makes under <folder>/.claude/worktrees/<name> (--worktree);
# a start that names a worktree slk made before lands in it again. Only
# at the start: a running session stays where it is.
WHERES = {"folder": False, "worktree": True}
OPTIONS = {"model": MODELS, "effort": EFFORTS, "mode": MODES, "where": WHERES, "chrome": CHROMES}
DEFAULT_OPTIONS = {"model": "default", "effort": "default", "mode": "auto", "where": "folder", "chrome": "off"}
# The options set only when a session starts.
AT_START = ("where", "chrome")
# A worktree's name, which slk makes from the thread's key: no dot, no
# slash, no leading dash, no upper case, so it is one path component and
# never a flag.
WORKTREE_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")

# What claude says it took: a mode or model name, which slk shows as
# words. Anything else is not shown; the name asked for is.
SAID_RE = re.compile(r"^[A-Za-z0-9._\[\]-]{1,80}$")
# How long a set waits for claude's answer.
CONTROL_WAIT = 8.0


def said(v):
    s = repr(v)
    return s if len(s) <= 40 else s[:37] + "..."


def option_error(option, value):
    """Why value is not a name in option's table, or None."""
    if not isinstance(option, str) or option not in OPTIONS:
        return "no option %s" % said(option)
    if not isinstance(value, str) or value not in OPTIONS[option]:
        return "the host offers no %s %s" % (option, said(value))
    return None


def start_options(given):
    """A start's options, each checked: (names, None) or (None, why)."""
    if given is None:
        given = {}
    if not isinstance(given, dict):
        return None, "options must be an object"
    out = dict(DEFAULT_OPTIONS)
    for option, value in given.items():
        bad = option_error(option, value)
        if bad:
            return None, bad
        out[option] = value
    return out, None


def worktree_error(options, name):
    """Why a start's worktree name does not go with its options, or None."""
    if not WHERES[options["where"]]:
        return None if name is None else "the host takes a worktree name only for a worktree"
    if not isinstance(name, str) or not WORKTREE_RE.fullmatch(name):
        return "the host takes no worktree name %s" % said(name)
    return None


def option_flags(options, worktree):
    """The host's own flags for a start's options and worktree name."""
    flags = fixed_flags(options["mode"])
    for option, flag in (("model", "--model"), ("effort", "--effort")):
        value = OPTIONS[option][options[option]]
        if value is not None:
            flags += [flag, value]
    if WHERES[options["where"]]:
        flags.append("--worktree=" + worktree)
    flags.append(CHROMES[options["chrome"]])
    return flags


def control_of(option, name):
    """The control request that sets option to name, from the tables."""
    value = OPTIONS[option][name]
    if option == "mode":
        return {"subtype": "set_permission_mode", "mode": value}
    if option == "model":
        return {"subtype": "set_model", "model": value or "default"}
    return {"subtype": "apply_flag_settings", "settings": {"effortLevel": value}}

# The command slk sends is the program and nothing else: every other
# word (a plugin, a settings source, an added folder, a subcommand) could
# loosen what the permission mode means, and the model, the effort, the
# mode and the worktree come only as options, from the host's tables.
COMMAND_ONLY = "the command may hold only claude: %s is not allowed (the options row and [claude_code]'s model, effort, permission_mode and worktree keys carry those)"


KEY_RE = re.compile(r"^[A-Za-z0-9._/-]{1,200}$")
STOP_TERM_AFTER = 5.0
STOP_KILL_AFTER = 10.0
STDERR_KEEP = 8
STDERR_LINE_MAX = 300
TOKEN_WAIT = 5.0
LINE_MAX = 1 << 20


def command_error(argv):
    """Why argv is not just the program, or None."""
    if argv[1:]:
        return COMMAND_ONLY % said(argv[1])
    return None


class Session:
    def __init__(self, host, key, options):
        self.host = host
        self.key = key
        self.options = options  # the names it started with
        self.proc = None
        self.lock = threading.Lock()  # stdin writes and the pending asks
        self.pending = collections.OrderedDict()  # request_id -> input, oldest first
        self.stderr = collections.deque(maxlen=STDERR_KEEP)
        self.stopping = False
        self.ended = threading.Event()
        self.next_request = 0
        self.waiting = {}  # request_id -> the change (set_option's waiter) waiting for claude's answer
        self.changing = None  # the change in flight: one at a time

    def write(self, obj):
        data = (json.dumps(obj, separators=(",", ":")) + "\n").encode()
        with self.lock:
            try:
                self.proc.stdin.write(data)
                self.proc.stdin.flush()
                return True
            except (OSError, ValueError):
                return False

    def control(self, request, waiter=None):
        with self.lock:
            self.next_request += 1
            rid = "slk-%d" % self.next_request
            if waiter is not None:
                self.waiting[rid] = waiter
        return self.write({"type": "control_request", "request_id": rid, "request": request})

    def set_option(self, option, name):
        """Asks claude to change option to name, a name the caller checked,
        one change at a time, and waits for its answer. What claude took
        reaches slk from the session's reader (took), in claude's order;
        an answer that comes after the wait still does, marked late."""
        with self.lock:
            if self.changing is not None:
                return "one change at a time: the last one still waits for Claude Code's answer"
            waiter = {"option": option, "name": name, "done": threading.Event(), "answer": None, "late": False}
            self.changing = waiter
        if not self.control(control_of(option, name), waiter):
            with self.lock:
                self.changing = None
            return "the session's input is closed"
        if not waiter["done"].wait(CONTROL_WAIT):
            with self.lock:
                if not waiter["done"].is_set():
                    waiter["late"] = True
                    # The panel says the option is not confirmed until
                    # claude answers.
                    self.host.emit(self.key, {"option_waiting": {"option": option}})
                    return "Claude Code has not answered in %d s; the panel shows its answer when it comes" % CONTROL_WAIT
        answer = waiter["answer"]
        if answer is None:
            return "the session ended"
        if answer.get("subtype") != "success":
            return "Claude Code refused it: %s" % str(answer.get("error"))[:300]
        return None

    def took(self, waiter, resp):
        """Tells slk claude's answer to the change waiter asked for, from
        the session's reader: what claude took, or why not; late when the
        set's wait was over."""
        option, name = waiter["option"], waiter["name"]
        if resp is None:
            pass
        elif resp.get("subtype") == "success":
            took = name
            # Claude Code's null effortLevel clears the change and falls
            # back to the start's --effort (the Agent SDK's applyFlagSettings).
            if option == "effort" and name == "default":
                took = self.options["effort"]
            given = resp.get("response")
            field = {"mode": "mode", "model": "model"}.get(option)
            if field and isinstance(given, dict) and isinstance(given.get(field), str) and SAID_RE.match(given[field]):
                took = given[field]
            event = {"options": {option: took}}
            if waiter["late"]:
                event["late"] = {option: name}
            self.host.emit(self.key, event)
        elif waiter["late"]:
            self.host.emit(self.key, {"option_refused": {"option": option, "error": str(resp.get("error"))[:300]}})
        waiter["answer"] = resp
        waiter["done"].set()

    def read_stdout(self):
        for raw in self.proc.stdout:
            try:
                obj = json.loads(raw)
            except ValueError:
                obj = None
            if not isinstance(obj, dict):
                self.host.emit(self.key, {"text": raw.decode("utf-8", "replace").rstrip("\n")})
                continue
            self.watch(obj)
            self.host.emit(self.key, {"line": obj})

    def watch(self, obj):
        kind = obj.get("type")
        if kind == "control_request":
            req = obj.get("request") if isinstance(obj.get("request"), dict) else {}
            rid = obj.get("request_id")
            if not isinstance(rid, str):
                return
            if req.get("subtype") == "can_use_tool":
                with self.lock:
                    self.pending[rid] = req.get("input") if isinstance(req.get("input"), dict) else {}
            else:
                self.write({"type": "control_response", "response": {
                    "subtype": "error", "request_id": rid,
                    "error": "slk's claude host does not answer %s" % req.get("subtype")}})
        elif kind == "control_cancel_request":
            with self.lock:
                self.pending.pop(obj.get("request_id"), None)
        elif kind == "control_response":
            resp = obj.get("response") if isinstance(obj.get("response"), dict) else {}
            with self.lock:
                waiter = self.waiting.pop(resp.get("request_id"), None) if isinstance(resp.get("request_id"), str) else None
                if waiter is not None and waiter is self.changing:
                    self.changing = None
                if waiter is not None:
                    self.took(waiter, resp)

    def read_stderr(self):
        for raw in self.proc.stderr:
            line = raw.decode("utf-8", "replace").rstrip("\n")
            if line.strip() and line.strip() not in DENIED_WARNINGS:
                self.stderr.append(line[:STDERR_LINE_MAX])

    def answer(self, request_id, allow, text):
        with self.lock:
            if request_id not in self.pending:
                return "no open permission ask %s" % request_id
            given = self.pending.pop(request_id)
        if allow:
            result = {"behavior": "allow", "updatedInput": given}
        else:
            result = {"behavior": "deny", "message": text or "The reader denied this."}
        ok = self.write({"type": "control_response", "response": {
            "subtype": "success", "request_id": request_id, "response": result}})
        return None if ok else "the session's input is closed"

    def stop(self):
        with self.lock:
            if self.stopping:
                return
            self.stopping = True
        threading.Thread(target=self.stop_steps, daemon=True).start()

    def stop_steps(self):
        self.control({"subtype": "interrupt"})
        with self.lock:
            try:
                self.proc.stdin.close()
            except OSError:
                pass
        if self.ended.wait(STOP_TERM_AFTER):
            return
        self.signal(signal.SIGTERM)
        if self.ended.wait(STOP_KILL_AFTER - STOP_TERM_AFTER):
            return
        self.signal(signal.SIGKILL)

    def signal(self, sig):
        try:
            os.killpg(self.proc.pid, sig)
        except OSError:
            pass

    def wait(self, out, err):
        code = self.proc.wait()
        out.join()
        err.join()
        # Its process group may still hold children (a shell the session
        # left behind): they go with it.
        self.signal(signal.SIGKILL)
        sig = -code if code < 0 else None
        if self.stopping:
            reason = "stopped"
        elif sig:
            reason = "killed by signal %d" % sig
        else:
            reason = "exited with code %d" % code
        self.host.ended(self, {"code": None if sig else code, "signal": sig, "by_stop": self.stopping,
                               "reason": reason, "stderr": list(self.stderr)})
        self.ended.set()
        with self.lock:
            waiting, self.waiting = list(self.waiting.values()), {}
            self.changing = None
        for w in waiting:
            w["done"].set()


class Host:
    def __init__(self, claude, token, chrome_manifest=CHROME_MANIFEST):
        self.claude = claude
        self.chrome_manifest = chrome_manifest
        self.token = token.encode()
        self.lock = threading.Lock()
        self.sessions = {}
        self.clients = []
        self.seq = 0
        self.shutting = threading.Event()

    def emit(self, key, event):
        with self.lock:
            self.seq += 1
            event = dict(event, key=key, seq=self.seq)
            data = (json.dumps(event, separators=(",", ":")) + "\n").encode()
            clients = list(self.clients)
        for c in clients:
            c.send(data)

    def ended(self, session, exit_info):
        with self.lock:
            if self.sessions.get(session.key) is session:
                del self.sessions[session.key]
        self.emit(session.key, {"exit": exit_info})

    def handle(self, client, req):
        op = req.get("op")
        key = req.get("key")
        if op not in ("start", "send", "interrupt", "answer", "set", "stop"):
            return "unknown op %r" % op
        if not isinstance(key, str) or not KEY_RE.match(key):
            return "bad key"
        if op == "start":
            return self.start(key, req)
        with self.lock:
            s = self.sessions.get(key)
        if s is None:
            return "no session for %s" % key
        if s.proc is None:
            return "the session is starting"
        if op == "send":
            text = req.get("text")
            if not isinstance(text, str) or not text.strip():
                return "nothing to send"
            ok = s.write({"type": "user", "message": {"role": "user", "content": text},
                          "parent_tool_use_id": None})
            return None if ok else "the session's input is closed"
        if op == "interrupt":
            return None if s.control({"subtype": "interrupt"}) else "the session's input is closed"
        if op == "answer":
            rid = req.get("request_id")
            if not isinstance(rid, str):
                return "no request_id"
            text = req.get("text") if isinstance(req.get("text"), str) else ""
            return s.answer(rid, req.get("allow") is True, text)
        if op == "set":
            if req.get("option") in AT_START:
                return "where a session runs, and Chrome, apply when a session starts"
            bad = option_error(req.get("option"), req.get("value"))
            return bad or s.set_option(req["option"], req["value"])
        s.stop()
        return None

    def start(self, key, req):
        argv, folder, first = req.get("argv"), req.get("folder"), req.get("first_message")
        if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
            return "argv must be a list of words"
        if argv[0] != "claude":
            return "the host starts only claude, not %r" % argv[0]
        bad = command_error(argv)
        if bad:
            return bad
        if not isinstance(folder, str) or not os.path.isabs(folder) or not os.path.isdir(folder):
            return "the folder %r does not exist" % folder
        if not isinstance(first, str) or not first.strip():
            return "no first message"
        options, bad = start_options(req.get("options"))
        if bad:
            return bad
        if options["chrome"] == "on" and not self.chrome_available():
            return "Claude in Chrome is not set up on this Mac (no extension host at %s)" % self.chrome_manifest
        worktree = req.get("worktree")
        bad = worktree_error(options, worktree)
        if bad:
            return bad
        if self.shutting.is_set():
            return "the host is stopping"
        with self.lock:
            if key in self.sessions:
                return "a session already runs for %s" % key
            s = Session(self, key, options)
            self.sessions[key] = s
        env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
        try:
            # The fixed flags first: a configured flag that takes a value,
            # last in its words, then has nothing of the host's to take.
            s.proc = subprocess.Popen([self.claude] + option_flags(options, worktree) + argv[1:], cwd=folder, env=env,
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                      start_new_session=True)
        except OSError as e:
            with self.lock:
                del self.sessions[key]
            reason = "could not start: %s" % (e.strerror or e)
            self.emit(key, {"exit": {"code": None, "signal": None, "by_stop": False, "reason": reason,
                                     "stderr": []}})
            return reason
        self.emit(key, {"started": {"folder": folder, "options": options, "worktree": worktree}})
        out = threading.Thread(target=s.read_stdout, daemon=True)
        err = threading.Thread(target=s.read_stderr, daemon=True)
        out.start()
        err.start()
        threading.Thread(target=s.wait, args=(out, err), daemon=True).start()
        s.control({"subtype": "initialize"})
        s.write({"type": "user", "message": {"role": "user", "content": first}, "parent_tool_use_id": None})
        return None

    def serve(self, conn):
        client = Client(conn)
        conn.settimeout(TOKEN_WAIT)
        f = conn.makefile("rb")
        try:
            first = f.readline(4096)
            hello = json.loads(first)
            given = hello.get("token", "") if isinstance(hello, dict) else ""
            if not isinstance(given, str) or not hmac.compare_digest(given.encode(), self.token):
                raise ValueError("bad token")
        except (OSError, ValueError):
            conn.close()
            return
        conn.settimeout(None)
        with self.lock:
            self.clients.append(client)
        try:
            while True:
                raw = f.readline(LINE_MAX)
                if not raw:
                    break
                try:
                    req = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(req, dict):
                    continue
                # A set waits for claude's answer: the requests after it
                # (a stop) do not wait behind it.
                if req.get("op") == "set":
                    threading.Thread(target=self.reply, args=(client, req), daemon=True).start()
                else:
                    self.reply(client, req)
        except OSError:
            pass
        finally:
            with self.lock:
                if client in self.clients:
                    self.clients.remove(client)
                left = not self.clients
                sessions = list(self.sessions.values()) if left else []
            client.close()
            # No session runs with no slk to show it.
            for s in sessions:
                s.stop()

    def chrome_available(self):
        return os.path.isfile(self.chrome_manifest)

    def reply(self, client, req):
        # about: what this Mac offers, which slk cannot see from docker.
        if req.get("op") == "about":
            client.send((json.dumps({"reply": req.get("id"), "ok": True, "chrome": self.chrome_available()},
                                    separators=(",", ":")) + "\n").encode())
            return
        err = self.handle(client, req)
        reply = {"reply": req.get("id"), "ok": err is None}
        if err:
            reply["error"] = err
        client.send((json.dumps(reply, separators=(",", ":")) + "\n").encode())

    def shutdown(self):
        self.shutting.set()
        with self.lock:
            sessions = list(self.sessions.values())
        for s in sessions:
            s.stop()
        for s in sessions:
            s.ended.wait(STOP_KILL_AFTER + 2)


class Client:
    def __init__(self, conn):
        self.conn = conn
        self.lock = threading.Lock()
        self.dead = False

    def send(self, data):
        with self.lock:
            if self.dead:
                return
            try:
                self.conn.sendall(data)
            except OSError:
                self.dead = True
                self.close()

    def close(self):
        try:
            self.conn.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.conn.close()


def main():
    p = argparse.ArgumentParser(description="slk's claude host for one launch")
    p.add_argument("--socket", required=True, help="the unix socket to listen on")
    p.add_argument("--claude", required=True, help="the one executable this host starts")
    p.add_argument("--chrome-manifest", default=CHROME_MANIFEST, help="Claude in Chrome's native messaging host (tests)")
    a = p.parse_args()
    token = os.environ.pop("SLK_CLAUDE_HOST_TOKEN", "")
    if len(token) < 32:
        sys.exit("claude-host: SLK_CLAUDE_HOST_TOKEN is missing or short")
    if not (os.path.isabs(a.claude) and os.access(a.claude, os.X_OK)):
        sys.exit("claude-host: %s is not an executable" % a.claude)
    host = Host(a.claude, token, a.chrome_manifest)

    old = os.umask(0o177)
    server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    server.bind(a.socket)
    os.umask(old)
    os.chmod(a.socket, 0o600)
    server.listen()

    done = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, lambda *_: done.set())
    parent = os.getppid()

    def accept():
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            threading.Thread(target=host.serve, args=(conn,), daemon=True).start()

    threading.Thread(target=accept, daemon=True).start()
    # The bridge stops the host with SIGTERM; a bridge that died without
    # doing so leaves the host with another parent, and it stops too.
    while not done.wait(1.0):
        if os.getppid() != parent:
            break
    host.shutdown()
    server.close()
    try:
        os.unlink(a.socket)
    except OSError:
        pass


if __name__ == "__main__":
    main()

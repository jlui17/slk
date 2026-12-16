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
# word must be "claude"), an existing folder and the first message; the
# host refuses any argv that would change the permission mode, pre-allow
# tools or change the stream-json protocol, puts its own flags first and
# the configured words after them, and execs the program with no shell. Requests and events are newline-delimited JSON:
#
#   requests (each with an "id"; the host answers {"reply": id, "ok": bool[, "error": ...]})
#     start     {key, argv, folder, first_message}
#     send      {key, text}
#     interrupt {key}
#     answer    {key, request_id, allow, text}   a permission ask still open
#     stop      {key}
#   events, to every connection
#     {key, seq, started: {folder}}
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
# auto mode, with permission asks sent to this host (the Agent SDK's own
# way: --permission-prompt-tool stdio).
FIXED_FLAGS = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--permission-mode", "auto",
    "--permission-prompts", "host",
    "--permission-prompt-tool", "stdio",
]

# Arguments a configured command may not carry: each would change the
# permission mode, let tools through that auto mode would ask about, or
# change the protocol the host speaks. A short-flag cluster that holds p
# (-cp) is refused by refused_flag.
REFUSED_FLAGS = (
    "--dangerously-skip-permissions",
    "--allow-dangerously-skip-permissions",
    "--permission-mode",
    "--permission-prompt",  # --permission-prompts, --permission-prompt-tool
    "--settings",
    "--allowedTools",
    "--allowed-tools",
    "--input-format",
    "--output-format",
    "--print",
    "-p",
)
SHORT_FLAGS_RE = re.compile(r"^-([A-Za-z]+)")

KEY_RE = re.compile(r"^[A-Za-z0-9._/-]{1,200}$")
STOP_TERM_AFTER = 5.0
STOP_KILL_AFTER = 10.0
STDERR_KEEP = 8
STDERR_LINE_MAX = 300
TOKEN_WAIT = 5.0
LINE_MAX = 1 << 20


def refused_flag(argv):
    for a in argv[1:]:
        for f in REFUSED_FLAGS:
            if a == f or a.startswith(f + "=") or (f == "--permission-prompt" and a.startswith(f)):
                return a
        short = SHORT_FLAGS_RE.match(a)
        if short and "p" in short.group(1):
            return a
    return None


class Session:
    def __init__(self, host, key):
        self.host = host
        self.key = key
        self.proc = None
        self.lock = threading.Lock()  # stdin writes and the pending asks
        self.pending = collections.OrderedDict()  # request_id -> input, oldest first
        self.stderr = collections.deque(maxlen=STDERR_KEEP)
        self.stopping = False
        self.ended = threading.Event()
        self.next_request = 0

    def write(self, obj):
        data = (json.dumps(obj, separators=(",", ":")) + "\n").encode()
        with self.lock:
            try:
                self.proc.stdin.write(data)
                self.proc.stdin.flush()
                return True
            except (OSError, ValueError):
                return False

    def control(self, request):
        with self.lock:
            self.next_request += 1
            rid = "slk-%d" % self.next_request
        return self.write({"type": "control_request", "request_id": rid, "request": request})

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

    def read_stderr(self):
        for raw in self.proc.stderr:
            line = raw.decode("utf-8", "replace").rstrip("\n")
            if line.strip():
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


class Host:
    def __init__(self, claude, token):
        self.claude = claude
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
        if op not in ("start", "send", "interrupt", "answer", "stop"):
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
        s.stop()
        return None

    def start(self, key, req):
        argv, folder, first = req.get("argv"), req.get("folder"), req.get("first_message")
        if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
            return "argv must be a list of words"
        if argv[0] != "claude":
            return "the host starts only claude, not %r" % argv[0]
        bad = refused_flag(argv)
        if bad:
            return "the command may not carry %s" % bad
        if not isinstance(folder, str) or not os.path.isabs(folder) or not os.path.isdir(folder):
            return "the folder %r does not exist" % folder
        if not isinstance(first, str) or not first.strip():
            return "no first message"
        if self.shutting.is_set():
            return "the host is stopping"
        with self.lock:
            if key in self.sessions:
                return "a session already runs for %s" % key
            s = Session(self, key)
            self.sessions[key] = s
        env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE"}
        try:
            # The fixed flags first: a configured flag that takes a value,
            # last in its words, then has nothing of the host's to take.
            s.proc = subprocess.Popen([self.claude] + FIXED_FLAGS + argv[1:], cwd=folder, env=env,
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                      start_new_session=True)
        except OSError as e:
            with self.lock:
                del self.sessions[key]
            reason = "could not start: %s" % (e.strerror or e)
            self.emit(key, {"exit": {"code": None, "signal": None, "by_stop": False, "reason": reason,
                                     "stderr": []}})
            return reason
        self.emit(key, {"started": {"folder": folder}})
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
                err = self.handle(client, req)
                reply = {"reply": req.get("id"), "ok": err is None}
                if err:
                    reply["error"] = err
                client.send((json.dumps(reply, separators=(",", ":")) + "\n").encode())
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
    a = p.parse_args()
    token = os.environ.pop("SLK_CLAUDE_HOST_TOKEN", "")
    if len(token) < 32:
        sys.exit("claude-host: SLK_CLAUDE_HOST_TOKEN is missing or short")
    if not (os.path.isabs(a.claude) and os.access(a.claude, os.X_OK)):
        sys.exit("claude-host: %s is not an executable" % a.claude)
    host = Host(a.claude, token)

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

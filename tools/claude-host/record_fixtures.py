# Writes internal/claudesession/testdata/*.jsonl: what the claude host
# sends slk, one event per line, in a few scenarios played by the fake
# claude. The Go tests read them, so the transcript is checked against
# the lines the host really writes. Run after a change to the host or the
# fake:
#   python3 -I tools/claude-host/record_fixtures.py internal/claudesession/testdata [scenario ...]
# With scenarios named, only those are written.
import json
import os
import secrets
import socket
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
KEY = "T1/C1/1700000000.000100"
FOLDER = "/work/project"


class Recorder:
    def __init__(self, sock, token):
        self.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.s.connect(sock)
        self.f = self.s.makefile("rb")
        self.s.sendall((json.dumps({"token": token}) + "\n").encode())
        self.events = []
        self.n = 0

    def request(self, op, **kw):
        self.n += 1
        self.s.sendall((json.dumps(dict(kw, op=op, id=self.n, key=KEY)) + "\n").encode())

    def until(self, pred):
        while True:
            e = json.loads(self.f.readline())
            if "reply" in e:
                continue
            self.events.append(e)
            if pred(e):
                return e

    def close(self):
        self.f.close()
        self.s.close()


def result(e):
    return e.get("line", {}).get("type") == "result"


def ask(e):
    line = e.get("line", {})
    return line.get("type") == "control_request" and line["request"].get("subtype") == "can_use_tool"


def exited(e):
    return "exit" in e


def scenario(name, folder, sock, token, play):
    r = Recorder(sock, token)
    play(r, folder)
    r.close()
    return name, r.events


def plain(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="/follow-slack-thread https://example.slack.com/archives/C1/p1700000000000100")
    r.until(result)
    r.request("send", text="check the build")
    r.until(result)
    r.request("stop")
    r.until(exited)


def allow(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="please ask")
    e = r.until(ask)
    r.request("answer", request_id=e["line"]["request_id"], allow=True)
    r.until(result)
    r.request("stop")
    r.until(exited)


def replaced(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="ask twice")
    r.until(ask)
    e = r.until(ask)
    r.request("answer", request_id=e["line"]["request_id"], allow=False, text="not now")
    r.until(result)
    r.request("stop")
    r.until(exited)


def interrupted(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="work slowly")
    r.until(lambda e: e.get("line", {}).get("type") == "assistant")
    r.request("interrupt")
    r.until(result)
    r.request("stop")
    r.until(exited)


def crash(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="crash now")
    r.until(exited)


def garbage(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="say garbage")
    r.until(result)
    r.request("stop")
    r.until(exited)


def options(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="hello",
              options={"model": "opus", "effort": "high", "mode": "plan"})
    r.until(result)
    for option, value in (("mode", "acceptEdits"), ("model", "sonnet"), ("effort", "low")):
        r.request("set", option=option, value=value)
        r.until(lambda e: "options" in e)
    r.request("send", text="say options")
    r.until(result)
    r.request("stop")
    r.until(exited)


def markdown(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="write markdown")
    r.until(result)
    r.request("stop")
    r.until(exited)


def steps(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="work in steps")
    e = r.until(ask)
    r.request("answer", request_id=e["line"]["request_id"], allow=True)
    r.until(result)
    r.request("stop")
    r.until(exited)


def main():
    out = sys.argv[1]
    only = set(sys.argv[2:])
    tmp = tempfile.mkdtemp(prefix="cf-")
    folder = os.path.join(tmp, "work")
    os.mkdir(folder)
    sock = os.path.join(tmp, "h.sock")
    token = secrets.token_hex(32)
    host = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, "host.py"), "--socket", sock,
                             "--claude", os.path.join(HERE, "fake_claude.py")],
                            env=dict(os.environ, SLK_CLAUDE_HOST_TOKEN=token))
    try:
        for _ in range(100):
            if os.path.exists(sock):
                break
            time.sleep(0.05)
        for name, play in (("plain", plain), ("allow", allow), ("replaced", replaced),
                           ("interrupted", interrupted), ("crash", crash), ("garbage", garbage),
                           ("options", options), ("markdown", markdown), ("steps", steps)):
            if only and name not in only:
                continue
            _, events = scenario(name, folder, sock, token, play)
            text = "".join(json.dumps(e, sort_keys=True) + "\n" for e in events)
            with open(os.path.join(out, name + ".jsonl"), "w") as f:
                f.write(text.replace(os.path.realpath(folder), FOLDER).replace(folder, FOLDER))
            print("wrote %s.jsonl: %d events" % (name, len(events)))
    finally:
        host.terminate()
        host.wait(20)


if __name__ == "__main__":
    main()

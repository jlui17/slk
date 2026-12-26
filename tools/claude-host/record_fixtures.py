# Writes internal/claudesession/testdata/*.jsonl: what the claude host
# sends slk, one event per line, in a few scenarios played by the fake
# claude. The Go tests read them, so the transcript is checked against
# the lines the host really writes. Run after a change to the host or the
# fake:
#   python3 -I tools/claude-host/record_fixtures.py internal/claudesession/testdata [scenario ...]
# With scenarios named, only those are written. The files of the nine
# scenarios before "background" were written by a host that did not yet
# number its events: writing them again adds each event's n and the
# prompts' own events. The real-*.jsonl files there are not written here:
# they are a real Claude Code's lines (docs/fork.md, "What the session
# runs in the background").
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
KEY = "T1/C1/1700000000.000100"
FOLDER = "/work/project"


class Recorder:
    def __init__(self, sock, secret):
        self.s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.s.connect(sock)
        self.f = self.s.makefile("rb")
        self.s.sendall((json.dumps({"secret": secret}) + "\n").encode())
        self.events = []
        self.n = 0
        self.request("hello", since={})

    def request(self, op, **kw):
        self.n += 1
        self.s.sendall((json.dumps(dict(kw, op=op, id=self.n, key=KEY)) + "\n").encode())

    def until(self, pred):
        self.s.settimeout(30)  # a scenario that no longer plays fails here
        while True:
            e = json.loads(self.f.readline())
            # A scenario is one session's events, the numbered ones a replay
            # gives again. Two kinds of event have no number and are not in
            # it: what the host holds for every session (its models), and
            # the pieces of a message claude is still writing (stream_event
            # lines), which go to the clients attached and into no replay.
            if "reply" in e or "n" not in e:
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


def scenario(name, folder, r, play):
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


def results(r, n):
    for _ in range(n):
        r.until(result)


# Background work (the fake ends each task FAKE_TASK_SECONDS after its
# start, and says so in a turn of its own): the turn's result, then one
# per task that ends.
def background(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="Start the dev server: run in background")
    results(r, 2)
    r.request("stop")
    r.until(exited)


def background_failed(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="Deploy to staging (background fails)")
    results(r, 2)
    r.request("stop")
    r.until(exited)


def agents(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="Use two agents on the cache")
    results(r, 3)
    r.request("stop")
    r.until(exited)


def background_work(r, folder):
    r.request("start", argv=["claude"], folder=folder, first_message="Do the release work in background")
    results(r, 5)
    r.request("stop")
    r.until(exited)


def record(name, play, out):
    """Plays one scenario on a host of its own (a host keeps an ended
    session's events for its key), and writes what it sent."""
    tmp = tempfile.mkdtemp(prefix="cf-")
    folder = os.path.join(tmp, "work")
    os.mkdir(folder)
    hostdir = os.path.join(tmp, "host")
    sock, secret = os.path.join(hostdir, "host.sock"), os.path.join(hostdir, "secret")
    # The host's own folder, Claude Code's and Chrome's manifest are the
    # recording's, never the reader's.
    host = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, "host.py"), "--dir", hostdir,
                             "--claude", os.path.join(HERE, "fake_claude.py"),
                             "--chrome-manifest", os.path.join(tmp, "chrome-host.json")],
                            env=dict(os.environ, CLAUDE_CONFIG_DIR=os.path.join(tmp, "claude-config"), FAKE_TASK_SECONDS="0.5"))
    try:
        # The files are there before the host listens, which refuses.
        for left in reversed(range(200)):
            try:
                with open(secret) as f:
                    r = Recorder(sock, f.read())
                break
            except (FileNotFoundError, ConnectionRefusedError):
                if not left:
                    raise
                time.sleep(0.05)
        _, events = scenario(name, folder, r, play)
        text = "".join(json.dumps(e, sort_keys=True) + "\n" for e in events)
        with open(os.path.join(out, name + ".jsonl"), "w") as f:
            f.write(text.replace(os.path.realpath(folder), FOLDER).replace(folder, FOLDER))
        print("wrote %s.jsonl: %d events" % (name, len(events)))
    finally:
        host.terminate()
        host.wait(20)
        shutil.rmtree(tmp, True)


SCENARIOS = (("plain", plain), ("allow", allow), ("replaced", replaced),
             ("interrupted", interrupted), ("crash", crash), ("garbage", garbage),
             ("options", options), ("markdown", markdown), ("steps", steps),
             ("background", background), ("background-failed", background_failed),
             ("agents", agents), ("background-work", background_work))


def main():
    out = sys.argv[1]
    only = set(sys.argv[2:])
    for name, play in SCENARIOS:
        if not only or name in only:
            record(name, play, out)


if __name__ == "__main__":
    main()

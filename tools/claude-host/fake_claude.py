#!/usr/bin/env python3
# A stand-in for `claude -p --input-format stream-json --output-format
# stream-json`, for tests and try-it runs: it makes no model call and runs
# nothing. It speaks the lines the Agent SDK's types describe (system init,
# assistant and user messages, results, control requests and responses)
# and plays a short invented script chosen by words in each prompt:
#
#   "please ask"   a Bash call that waits for a permission answer
#   "ask twice"    a permission ask, withdrawn and replaced by a second
#   "work slowly"  a turn of about 6 s that an interrupt ends
#   "crash now"    two stderr lines, then exit 3
#   "say garbage"  a line that is not JSON and an object of an unknown type
#   "work in steps" runs of tool calls between replies (reads, a search,
#                  commands with output, one failing, an edit, the to-do
#                  list twice, an MCP tool), and a git push that asks
#   "write markdown" a reply with every Markdown construct, one of hostile
#                  marks (raw HTML, script links) that must stay text, and one
#                  with a long code block and a wide table
#   "ignore stop"  ignores SIGTERM and the end of its input (only SIGKILL ends it)
#   "say options"  says the model, effort and permission mode it runs with
#   anything else  a Read and a Bash call that pass, then a short answer
#
# It takes --model, --effort and --permission-mode as Claude Code does
# (an unknown mode exits 2, an unknown effort is warned of and dropped),
# names them in its init line ("fake-<model>", permissionMode), and takes
# set_permission_mode, set_model and apply_flag_settings{effortLevel}
# while it runs, answering with what it took: on haiku, auto mode is
# default, as on a model without auto mode. FAKE_REFUSE_MODEL=<name>
# makes it refuse a set_model to that name; FAKE_MODE_ANSWER_AFTER=<s>
# makes it take a set_permission_mode at once and answer that late. --worktree=<name> (or
# --worktree <name>) runs it in <folder>/.claude/worktrees/<name>, which
# its init names as its cwd (it makes no worktree); outside a git
# repository it exits 1 with Claude Code's words, as the real flag does.
# It takes --settings only as the host's deny of claude.ai Slack (and then
# writes Claude Code's warning for it on stderr), and --chrome or
# --no-chrome: with --chrome its init lists the claude-in-chrome server
# and a tool of it, unless FAKE_CHROME_ABSENT=1.
#
# --session-id <id> names its conversation, --resume <id> continues one.
# Only with CLAUDE_CONFIG_DIR set (never in the reader's ~/.claude) it
# keeps them where Claude Code does: each prompt in
# projects/<cwd, non-alphanumerics as ->/<id>.jsonl, and while it runs
# sessions/<pid>.json naming its id. A resume of an id with no file
# exits 1 with Claude Code's words; one that has a file says, in its
# first answer, the last prompt it kept.
#
# It exits 2 when the host's protocol flags are missing. With
# FAKE_CLAUDE_RECORD=<file> it writes its argv, folder and what of its
# environment matters there (the names only).
import atexit
import glob
import json
import os
import re
import queue
import signal
import sys
import threading
import time
import uuid

SESSION = str(uuid.uuid4())
# Claude Code 2.1's --permission-mode choices, and the default alias.
CLI_MODES = ("acceptEdits", "auto", "bypassPermissions", "manual", "dontAsk", "plan", "default")
EFFORTS = ("low", "medium", "high", "xhigh", "max")
# What it runs with: None is no flag, Claude Code's default.
opts = {"model": None, "effort": None, "mode": None, "chrome": None}
HOST_SETTINGS = '{"deniedMcpServers":[{"serverName":"claude.ai Slack"}]}'
start_effort = [None]  # --effort, which a null effortLevel falls back to
inbox = queue.Queue()
out_lock = threading.Lock()
counter = [0]


def say(obj):
    with out_lock:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()


def uid():
    return str(uuid.uuid4())


def assistant(*content):
    counter[0] += 1
    say({"type": "assistant", "message": {"id": "msg_fake_%d" % counter[0], "type": "message", "role": "assistant",
                                          "model": "fake-" + (opts["model"] or "model"), "content": list(content),
                                          "stop_reason": None,
                                          "usage": {"input_tokens": 1, "output_tokens": 1}},
         "parent_tool_use_id": None, "uuid": uid(), "session_id": SESSION})


def text(t):
    assistant({"type": "text", "text": t})


def tool(name, inp):
    tid = "toolu_fake_%d" % (counter[0] + 1)
    assistant({"type": "tool_use", "id": tid, "name": name, "input": inp})
    return tid


def result_of(tid, content, is_error=False):
    say({"type": "user", "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": tid, "content": content, "is_error": is_error}]},
        "parent_tool_use_id": None, "uuid": uid(), "session_id": SESSION})


def finish(started, subtype="success", result="", is_error=False):
    r = {"type": "result", "subtype": subtype, "duration_ms": int((time.time() - started) * 1000),
         "duration_api_ms": 1, "is_error": is_error, "num_turns": 1, "stop_reason": "end_turn",
         "total_cost_usd": 0, "usage": {"input_tokens": 1, "output_tokens": 1}, "modelUsage": {},
         "permission_denials": [], "uuid": uid(), "session_id": SESSION}
    if subtype == "success":
        r["result"] = result
    else:
        r["errors"] = [result]
    say(r)


def control_ok(rid, response=None):
    say({"type": "control_response", "response": {"subtype": "success", "request_id": rid,
                                                  "response": response or {}}})


def control_error(rid, why):
    say({"type": "control_response", "response": {"subtype": "error", "request_id": rid, "error": why}})


def mode_in_effect(mode):
    return "default" if mode == "auto" and opts["model"] == "haiku" else mode


def control(m):
    """Answers a control request that is not an interrupt: the options'
    changes, and an empty success for any other."""
    rid = m.get("request_id")
    req = m.get("request", {})
    sub = req.get("subtype")
    if sub == "set_permission_mode":
        if req.get("mode") not in CLI_MODES:
            return control_error(rid, "fake: no permission mode %r" % req.get("mode"))
        opts["mode"] = mode_in_effect(req["mode"])
        late = float(os.environ.get("FAKE_MODE_ANSWER_AFTER", "0"))
        if late:
            took = opts["mode"]
            threading.Timer(late, lambda: control_ok(rid, {"mode": took})).start()
            return None
        return control_ok(rid, {"mode": opts["mode"]})
    if sub == "set_model":
        model = req.get("model")
        if not isinstance(model, str) or not model:
            return control_error(rid, "set_model: model must be a string")
        if model == os.environ.get("FAKE_REFUSE_MODEL"):
            return control_error(rid, "fake: %s is not available here" % model)
        opts["model"] = None if model == "default" else model
        return control_ok(rid, {"model": "fake-" + (opts["model"] or "model")})
    if sub == "apply_flag_settings":
        settings = req.get("settings")
        if not isinstance(settings, dict) or set(settings) != {"effortLevel"}:
            return control_error(rid, "apply_flag_settings: settings must be an object")
        level = settings["effortLevel"]
        if level is not None and level not in EFFORTS:
            return control_error(rid, "apply_flag_settings: unrecognized effortLevel")
        opts["effort"] = start_effort[0] if level is None else level
        return control_ok(rid)
    control_ok(rid)


def ask_permission(tid, name, inp):
    rid = "perm_" + uid()[:8]
    say({"type": "control_request", "request_id": rid, "request": {
        "subtype": "can_use_tool", "tool_name": name, "input": inp, "tool_use_id": tid,
        "decision_reason": "The auto mode classifier asked for a person."}})
    return rid


def wait_answer(rid, timeout=None):
    """The answer to permission ask rid: ("answer", result), ("interrupt",
    request id) or ("eof", None)."""
    end = None if timeout is None else time.time() + timeout
    while True:
        try:
            m = inbox.get(timeout=None if end is None else max(0.0, end - time.time()))
        except queue.Empty:
            return ("timeout", None)
        if m is None:
            return ("eof", None)
        if m.get("type") == "control_response" and m.get("response", {}).get("request_id") == rid:
            return ("answer", m["response"].get("response", {}))
        if m.get("type") == "control_request" and m.get("request", {}).get("subtype") == "interrupt":
            return ("interrupt", m.get("request_id"))
        if m.get("type") == "control_request":
            control(m)


def permission_turn(started, second):
    tid = tool("Bash", {"command": "make build", "description": "Build the project"})
    rid = ask_permission(tid, "Bash", {"command": "make build", "description": "Build the project"})
    if second:
        got = wait_answer(rid, timeout=float(os.environ.get("FAKE_SECOND_ASK_AFTER", "0.4")))
        if got[0] == "timeout":
            say({"type": "control_cancel_request", "request_id": rid})
            result_of(tid, "The ask was withdrawn.", True)
            tid = tool("Bash", {"command": "make test", "description": "Run the tests"})
            rid = ask_permission(tid, "Bash", {"command": "make test", "description": "Run the tests"})
            got = wait_answer(rid)
    else:
        got = wait_answer(rid)
    if got[0] == "eof":
        sys.exit(0)
    if got[0] == "interrupt":
        say({"type": "control_cancel_request", "request_id": rid})
        control_ok(got[1])
        result_of(tid, "Interrupted.", True)
        finish(started, "error_during_execution", "interrupted", True)
        return
    ans = got[1]
    if ans.get("behavior") == "allow":
        result_of(tid, "built in 1.2s")
        text("It ran: " + json.dumps(ans.get("updatedInput", {}), sort_keys=True))
        finish(started, result="allowed")
    else:
        result_of(tid, ans.get("message", ""), True)
        text("I did not run it. You said: " + ans.get("message", ""))
        finish(started, result="denied")


def slow_turn(started):
    text("Starting a long job.")
    tid = tool("Bash", {"command": "sleep 6", "description": "Wait"})
    end = time.time() + 6
    while time.time() < end:
        try:
            m = inbox.get(timeout=0.1)
        except queue.Empty:
            continue
        if m is None:
            sys.exit(0)
        if m.get("type") == "control_request" and m.get("request", {}).get("subtype") == "interrupt":
            control_ok(m.get("request_id"))
            result_of(tid, "Interrupted.", True)
            say({"type": "user", "message": {"role": "user", "content": [
                {"type": "text", "text": "[Request interrupted by user]"}]},
                "parent_tool_use_id": None, "uuid": uid(), "session_id": SESSION})
            finish(started, "error_during_execution", "interrupted", True)
            return
    result_of(tid, "")
    text("The long job finished.")
    finish(started, result="finished")


MARKDOWN = """# Release notes

The build **passes** now, with *one* change, ~~no~~ regressions and `make check` run.
A second line of the same paragraph.

## What changed

- Read the [design doc](https://example.com/design)
- [x] Fixed the cache
- [ ] Write the docs
  1. First the summary
  2. Then the table

> A quote from the thread,
> on two lines.

| File | Lines | State |
|:--|--:|:-:|
| cache.go | 120 | done |
| page.js | 8 | open |

```go
// Hit says whether key is cached.
func (c *Cache) Hit(key string) bool {
	return c.m[key] != nil && len(key) > 3
}
```

```diff
@@ -1,2 +1,2 @@
-old line
+new line
 context
```

### Smaller steps

#### Four

---

![The chart](https://example.com/chart.png) and <https://example.com/run/42>.
"""

HOSTILE = """Hostile marks stay text: <script>alert(1)</script> <img src=x onerror=alert(1)>
<iframe src="https://example.com"></iframe> <style>body{display:none}</style>

[js](javascript:alert(1)) [JS](JaVaScRiPt:alert(1)) [data](data:text/html,x) [file](file:///etc/hosts) [rel](/admin)
<a href="javascript:alert(1)" onclick="alert(1)">raw link</a> <javascript:alert(1)>

```go" onload="alert(1)
fmt.Println("<b>not bold</b>")
```
"""


WIDE = "A long code block and a wide table scroll sideways inside themselves:\n\n```python\n" + "".join(
    "def step_%d(rows):\n    return [r for r in rows if r.weight > %d and r.name.startswith('batch-%d') and r.region in ('north', 'south', 'east', 'west')]\n\n" % (i, i, i)
    for i in range(12)) + "```\n\n| Run | Started | Region | Rows read | Rows written | Duration | Cache | Owner | Notes |\n|---|---|---|--:|--:|--:|:-:|---|---|\n" + "".join(
    "| run-%d | morning | north-east | %d | %d | %d s | hit | build bot | the nightly batch over every shelf |\n" % (i, 1000 * i, 900 * i, 30 + i)
    for i in range(1, 6))


TODOS = [("Read the cache code", "completed"), ("Fix the stale entry", "in_progress"), ("Run the tests", "pending"), ("Push the branch", "pending")]


def todo(states):
    tid = tool("TodoWrite", {"todos": [{"content": c, "status": s, "activeForm": c} for c, s in states]})
    result_of(tid, "Todos have been modified successfully.")


def steps_turn(started):
    text("Looking at the cache first.")
    for path in ("internal/cache/cache.go", "internal/cache/entry.go", "internal/cache/cache_test.go"):
        tid = tool("Read", {"file_path": "/work/project/" + path})
        result_of(tid, "1\tpackage cache")
    tid = tool("Grep", {"pattern": "func Hit", "path": "internal"})
    result_of(tid, "internal/cache/cache.go:12:func Hit(key string) bool {")
    todo(TODOS)
    tid = tool("Edit", {"file_path": "/work/project/internal/cache/cache.go",
                        "old_string": "func Hit(key string) bool {\n\treturn m[key] != nil\n}",
                        "new_string": "func Hit(key string) bool {\n\te := m[key]\n\treturn e != nil && !e.stale()\n}"})
    result_of(tid, "The file has been updated.")
    tid = tool("Bash", {"command": "go test ./internal/cache/", "description": "Run the cache tests"})
    result_of(tid, "\n".join(["=== RUN   TestHit_%d\n--- PASS: TestHit_%d (0.00s)" % (i, i) for i in range(1, 9)] + ["PASS", "ok  \texample.com/project/internal/cache\t0.412s"]))
    tid = tool("Bash", {"command": "go vet ./...", "description": "Vet the module"})
    result_of(tid, "# example.com/project/internal/cache\ninternal/cache/cache.go:20:2: unreachable code\nexit status 1", True)
    tid = tool("mcp__kiosk__lookup", {"query": "cache owners"})
    result_of(tid, "the kiosk team")
    text("One vet line to fix; then I push.")
    todo([(c, "completed" if i < 3 else "in_progress") for i, (c, _) in enumerate(TODOS)])
    tid = tool("Bash", {"command": "git push origin fix-cache", "description": "Push the branch"})
    rid = ask_permission(tid, "Bash", {"command": "git push origin fix-cache", "description": "Push the branch"})
    got = wait_answer(rid)
    if got[0] == "eof":
        sys.exit(0)
    if got[1].get("behavior") == "allow":
        result_of(tid, "To example.com:project.git\n * [new branch]      fix-cache -> fix-cache")
    else:
        result_of(tid, got[1].get("message", ""), True)
    todo([(c, "completed") for c, _ in TODOS])
    text("Pushed. The fix is on **fix-cache**.")
    finish(started, result="steps")


def markdown_turn(started):
    text(MARKDOWN)
    text(HOSTILE)
    text(WIDE)
    finish(started, result="markdown")


def plain_turn(started, prompt):
    text("Reading the thread first.")
    tid = tool("Read", {"file_path": "/tmp/fake-notes.md"})
    result_of(tid, "1\tnotes")
    tid = tool("Bash", {"command": "git status --short", "description": "Show changes"})
    result_of(tid, " M main.go")
    text("Done. You asked: " + prompt[:60])
    finish(started, result="done")


def flag(argv, name):
    if name in argv and argv.index(name) + 1 < len(argv):
        return argv[argv.index(name) + 1]
    return None


def chrome_offered():
    return opts["chrome"] == "on" and os.environ.get("FAKE_CHROME_ABSENT") != "1"


def parents(d):
    d = os.path.realpath(d)
    while True:
        yield d
        if os.path.dirname(d) == d:
            return
        d = os.path.dirname(d)


def prompt_text(m):
    c = m.get("message", {}).get("content")
    if isinstance(c, str):
        return c
    if isinstance(c, list):
        return " ".join(b.get("text", "") for b in c if isinstance(b, dict))
    return ""


def config_dir():
    return os.environ.get("CLAUDE_CONFIG_DIR")


def session_file(cwd):
    return os.path.join(config_dir(), "projects", re.sub(r"[^A-Za-z0-9]", "-", cwd), SESSION + ".jsonl")


def keep_prompt(path, prompt):
    if path:
        with open(path, "a") as f:
            f.write(json.dumps({"type": "user", "sessionId": SESSION, "message": {"role": "user", "content": prompt}}) + "\n")


def register():
    """Its entry in Claude Code's registry of running sessions, while it runs."""
    d = os.path.join(config_dir(), "sessions")
    os.makedirs(d, exist_ok=True)
    entry = os.path.join(d, "%d.json" % os.getpid())
    with open(entry, "w") as f:
        json.dump({"pid": os.getpid(), "sessionId": SESSION, "cwd": os.getcwd(), "entrypoint": "sdk-cli"}, f)
    atexit.register(lambda: os.path.exists(entry) and os.unlink(entry))


def read_stdin():
    for raw in sys.stdin:
        try:
            m = json.loads(raw)
        except ValueError:
            continue
        if isinstance(m, dict):
            inbox.put(m)
    inbox.put(None)


def main():
    argv = sys.argv[1:]
    record = os.environ.get("FAKE_CLAUDE_RECORD")
    if record:
        with open(record, "w") as f:
            json.dump({"argv": argv, "cwd": os.getcwd(), "pid": os.getpid(),
                       "has_token": "SLK_CLAUDE_HOST_TOKEN" in os.environ,
                       "claudecode": "CLAUDECODE" in os.environ,
                       "slk_env": sorted(k for k in os.environ if k.startswith("SLK_"))}, f)
    for name, value in (("--input-format", "stream-json"), ("--output-format", "stream-json")):
        if flag(argv, name) != value:
            sys.stderr.write("fake: missing %s %s\n" % (name, value))
            sys.exit(2)
    if "-p" not in argv:
        sys.stderr.write("fake: missing -p\n")
        sys.exit(2)
    if flag(argv, "--permission-mode") not in CLI_MODES:
        sys.stderr.write("fake: argument %r is invalid for --permission-mode\n" % flag(argv, "--permission-mode"))
        sys.exit(2)
    settings = flag(argv, "--settings")
    if settings is not None:
        if settings != HOST_SETTINGS:
            sys.stderr.write("fake: unexpected --settings %r\n" % settings)
            sys.exit(2)
        sys.stderr.write("Warning: claude.ai MCP server blocked by enterprise policy: claude.ai Slack\n")
        sys.stderr.flush()
    if "--chrome" in argv and "--no-chrome" in argv:
        sys.stderr.write("fake: --chrome and --no-chrome\n")
        sys.exit(2)
    opts["chrome"] = "on" if "--chrome" in argv else "off" if "--no-chrome" in argv else None
    worktree = next((a.split("=", 1)[1] for a in argv if a.startswith("--worktree=")), None) or flag(argv, "--worktree")
    cwd = os.getcwd()
    if worktree is not None:
        if not any(os.path.isdir(os.path.join(d, ".git")) for d in parents(cwd)):
            sys.stderr.write("Error: Can only use --worktree in a git repository, but %s is not one\n" % cwd)
            sys.exit(1)
        cwd = os.path.join(os.path.realpath(cwd), ".claude", "worktrees", worktree)
    opts["cwd"] = cwd
    opts["model"] = flag(argv, "--model")
    opts["mode"] = mode_in_effect(flag(argv, "--permission-mode"))
    opts["effort"] = flag(argv, "--effort")
    if opts["effort"] is not None and opts["effort"] not in EFFORTS:
        sys.stderr.write("Warning: Unknown --effort value %r\n" % opts["effort"])
        opts["effort"] = None
    start_effort[0] = opts["effort"]
    global SESSION
    kept, remembered = None, None
    if flag(argv, "--resume") is not None:
        SESSION = flag(argv, "--resume")
        found = glob.glob(os.path.join(glob.escape(config_dir()), "projects", "*", SESSION + ".jsonl")) if config_dir() else []
        if not found:
            sys.stderr.write("No conversation found with session ID: %s\n" % SESSION)
            sys.exit(1)
        kept = found[0]
        with open(kept) as f:
            lines = [json.loads(l) for l in f if l.strip()]
        remembered = lines[-1]["message"]["content"] if lines else ""
    elif flag(argv, "--session-id") is not None:
        SESSION = flag(argv, "--session-id")
        if config_dir():
            kept = session_file(cwd)
            os.makedirs(os.path.dirname(kept), exist_ok=True)
            open(kept, "a").close()
    if config_dir():
        register()
    threading.Thread(target=read_stdin, daemon=True).start()
    inited = False
    stubborn = False
    while True:
        m = inbox.get()
        if m is None:
            if stubborn:
                while True:
                    time.sleep(1)
            return
        kind = m.get("type")
        if kind == "control_request":
            control(m)
            continue
        if kind != "user":
            continue
        p = prompt_text(m)
        keep_prompt(kept, p)
        started = time.time()
        if not inited:
            inited = True
            say({"type": "system", "subtype": "init", "session_id": SESSION, "cwd": opts["cwd"],
                 "model": "fake-" + (opts["model"] or "model"), "permissionMode": opts["mode"],
                 "tools": ["Bash", "Read", "Edit"] + (["mcp__claude-in-chrome__navigate"] if chrome_offered() else []),
                 "mcp_servers": [{"name": "claude-in-chrome", "status": "connected"}] if chrome_offered() else [], "slash_commands": [], "skills": [], "plugins": [],
                 "claude_code_version": "fake", "apiKeySource": "none", "output_style": "default",
                 "uuid": uid()})
        if remembered is not None:
            text("Resumed. The last prompt I kept: " + remembered[:60])
            remembered = None
        if "crash now" in p:
            sys.stderr.write("fake: something broke <here>\nfake: second line\n")
            sys.stderr.flush()
            sys.exit(3)
        if "ignore stop" in p:
            stubborn = True
            signal.signal(signal.SIGTERM, signal.SIG_IGN)
            text("I will ignore a stop.")
            finish(started, result="stubborn")
        elif "say options" in p:
            text("Options: model %s, effort %s, mode %s, chrome %s" % (opts["model"] or "default", opts["effort"] or "default", opts["mode"], opts["chrome"] or "unset"))
            finish(started, result="options")
        elif "say garbage" in p:
            with out_lock:
                sys.stdout.write("not json at all\n")
                sys.stdout.flush()
            say({"type": "mystery", "x": 1})
            text("Said some garbage.")
            finish(started, result="garbage")
        elif "ask twice" in p:
            permission_turn(started, True)
        elif "please ask" in p:
            permission_turn(started, False)
        elif "work slowly" in p:
            slow_turn(started)
        elif "work in steps" in p:
            steps_turn(started)
        elif "write markdown" in p:
            markdown_turn(started)
        else:
            plain_turn(started, p)


if __name__ == "__main__":
    main()

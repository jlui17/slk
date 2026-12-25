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
#   "write slowly" a reply of a paragraph, a list, a code block and a table
#                  that comes over seconds, a pause before each piece, and
#                  that an interrupt ends in the middle
#   "write between calls" a text that comes so, a Bash call, a second text
#   "say options"  says the model, effort and permission mode it runs with
#   "run in background" a command left in the background, which ends after
#                  the turn; Claude Code then starts a turn of its own
#   "background fails" the same, and the command fails
#   "two agents"   two agents in the background, the first ending before the
#                  second
#   "work in background" an agent the turn waits for, then two commands
#                  (one of hostile marks), a monitor and an agent left in the
#                  background, which end one by one: finished, failed, stopped
#   anything else  a Read and a Bash call that pass, then a short answer
#
# It takes --model, --effort and --permission-mode as Claude Code does
# (an unknown mode exits 2, an unknown effort is warned of and dropped),
# names them in its init line ("fake-<model>", permissionMode), which it
# prints at the start of every turn as Claude Code does, and takes
# set_permission_mode, set_model and apply_flag_settings{effortLevel}
# while it runs, answering with what it took: on haiku, auto mode is
# default, as on a model without auto mode. FAKE_REFUSE_MODEL=<name>
# makes it refuse a set_model to that name; FAKE_MODE_ANSWER_AFTER=<s>
# makes it take a set_permission_mode at once and answer that late. --worktree=<name> (or
# --worktree <name>) runs it in <folder>/.claude/worktrees/<name>, which
# its init names as its cwd (it makes no worktree); outside a git
# repository it exits 1 with Claude Code's words, as the real flag does.
# It answers initialize as Claude Code does, with the models it lists (the
# Agent SDK's ModelInfo: each alias and the id it resolves to); with
# FAKE_MODELS=<a JSON list> it lists those instead, an empty list as a
# Claude Code that names none. FAKE_RUNS=<id> is the model its init line
# names instead, as the real one names the model it runs on; after a
# set_model its init names the id the model set resolves to here.
# It takes --settings only as the host's deny of claude.ai Slack with
# fastMode true or false (and then writes Claude Code's warning for the
# deny on stderr); its initialize answer says fast_mode_state "on" when
# fastMode is true and the model it runs lists supportsFastMode (fable
# and the default here), else "off". It takes --chrome or
# --no-chrome: with --chrome its init lists the claude-in-chrome server
# and a tool of it, unless FAKE_CHROME_ABSENT=1.
# With FAKE_LEVELS=<a JSON object, model id to level> it answers
# get_settings as Claude Code 2.1.358 does, with applied.model (the id it
# runs on) and applied.effort: the level named (--effort, or effortLevel
# while it runs), else that model's in FAKE_LEVELS. Without it, it names
# no applied values, as a Claude Code from before them. The answer holds
# the reader's settings too (effective, sources), here an environment
# value, SETTINGS_SECRET. FAKE_SETTINGS_ANSWER_AFTER=<s> makes it answer
# that late, with what it runs with then. A set_model to
# "default" runs the list's default row, as the real one runs the
# account's default: not the model FAKE_RUNS named at its start.
#
# --session-id <id> names its conversation, --resume <id> continues one.
# Only with CLAUDE_CONFIG_DIR set (never in the reader's ~/.claude) it
# keeps them where Claude Code does: each prompt in
# projects/<cwd, non-alphanumerics as ->/<id>.jsonl, and while it runs
# sessions/<pid>.json naming its id. A resume of an id with no file
# exits 1 with Claude Code's words; one that has a file says, in its
# first answer, the last prompt it kept.
#
# Background work ends FAKE_TASK_SECONDS (8) after it starts, or a
# multiple of it. Its lines (task_started, background_tasks_changed,
# task_updated, task_notification) have the fields and the order of
# recorded Claude Code 2.1.281 sessions; only a failed end's status is
# from the Agent SDK's reference (docs/fork.md, "What the session runs in
# the background").
#
# With --include-partial-messages it writes each message in pieces first:
# stream_event lines for the message's start, each block's start, the
# block in pieces, the block's whole assistant line, the block's stop,
# then the message's end. Without the flag it writes no stream_event line.
# Captured, from two real sessions of Claude Code 2.1.357: a text block's
# lines, their fields and their order (start, text_delta pieces, the whole
# line, stop, then message_delta and message_stop), and the sizes of the
# pieces. Assumed, in no capture: a tool call in pieces (its input as JSON
# in input_json_delta pieces, as the Messages API streams one, and
# "tool_use" as the message's stop reason) and an agent's messages in
# pieces (stream_event lines that name the Agent call in
# parent_tool_use_id). Captured and not written here: a message of two
# blocks, a thought at index 0 (one thinking_delta, one signature_delta)
# and its text at index 1; every message here holds one block. That one is
# in internal/claudesession/testdata/real-partial.jsonl.
# "write slowly" and "write between calls" wait FAKE_PIECE_SECONDS (0.1)
# before each piece of a text; without the flag they wait as long before
# the whole line. A text an interrupt ends in the middle ends as a real
# session's did (the same capture): its whole line with what was written,
# the stops (the message's with no stop reason), the line that says he
# interrupted, and a result whose terminal_reason is aborted_streaming.
# FAKE_BEFORE_PARTIAL=1 makes it a Claude Code from before the flag: it
# refuses it as an option it does not know and exits 1.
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
# The models its initialize answer lists: every alias the host offers.
MODELS = [
    {"value": "default", "resolvedModel": "claude-fable-5-2", "displayName": "Default (recommended)", "description": "Fable 5.2", "supportsFastMode": True},
    {"value": "opus", "resolvedModel": "claude-opus-5-6", "displayName": "Opus", "description": "Opus 5.6", "supportsFastMode": False},
    {"value": "sonnet", "resolvedModel": "claude-sonnet-5-5", "displayName": "Sonnet", "description": "Sonnet 5.5"},
    {"value": "haiku", "resolvedModel": "claude-haiku-5-5", "displayName": "Haiku", "description": "Haiku 5.5"},
    {"value": "fable", "resolvedModel": "claude-fable-5-2", "displayName": "Fable", "description": "Fable 5.2", "supportsFastMode": True},
]
# What it runs with: None is no flag, Claude Code's default.
opts = {"model": None, "effort": None, "mode": None, "chrome": None, "fast": False, "partial": False}
# The sizes of the pieces a text comes in with --include-partial-messages:
# those of one real reply's, over and over.
PIECES = (12, 4, 7, 5, 17, 14, 14, 4, 3, 10, 1, 6, 5, 19, 17, 10, 12, 12)
HOST_SETTINGS = {"deniedMcpServers": [{"serverName": "claude.ai Slack"}]}
start_effort = [None]  # --effort, which a null effortLevel falls back to
SETTINGS_SECRET = "fake-settings-secret"  # a value of the settings get_settings answers with
init_model = [os.environ.get("FAKE_RUNS")]  # the model id its init line names, when given
inbox = queue.Queue()
out_lock = threading.Lock()
counter = [0]


def say(obj):
    with out_lock:
        sys.stdout.write(json.dumps(obj) + "\n")
        sys.stdout.flush()


def uid():
    return str(uuid.uuid4())


def pieces(s):
    at = 0
    while at < len(s):
        size = PIECES[at % len(PIECES)]
        yield s[at:at + size]
        at += size


def assistant(*content, parent=None, model=None, pause=0):
    """A message of the session, or with parent (an Agent call's id) of
    that agent, which runs on its own model. In pieces first when it was
    started with --include-partial-messages: a text's as captured, a tool
    call's and an agent's as assumed (the head of this file). With pause
    it waits that many seconds before each piece, and returns False when
    an interrupt came in a wait: the message ends there, its block's
    whole line holding what was written."""
    counter[0] += 1
    message = {"id": "msg_fake_%d" % counter[0], "type": "message", "role": "assistant",
               "model": model or "fake-" + (opts["model"] or "model"), "content": list(content),
               "stop_reason": None, "usage": {"input_tokens": 1, "output_tokens": 1}}
    if not opts["partial"]:
        if pause and interrupted(pause * sum(len(list(pieces(b["text"]))) for b in content if b["type"] == "text")):
            return False
        say({"type": "assistant", "message": message, "parent_tool_use_id": parent, "uuid": uid(), "session_id": SESSION})
        return True

    def stream(event):
        say({"type": "stream_event", "event": event, "session_id": SESSION, "parent_tool_use_id": parent, "uuid": uid()})

    stream({"type": "message_start", "message": dict(message, content=[])})
    for i, block in enumerate(content):
        if block["type"] == "text":
            start, deltas = dict(block, text=""), [{"type": "text_delta", "text": p} for p in pieces(block["text"])]
        else:
            start, deltas = dict(block, input={}), [{"type": "input_json_delta", "partial_json": p} for p in pieces(json.dumps(block["input"]))]
        stream({"type": "content_block_start", "index": i, "content_block": start})
        cut = False
        for n, d in enumerate(deltas):
            if pause and interrupted(pause):
                block, cut = dict(block, text="".join(d["text"] for d in deltas[:n])), True
                break
            stream({"type": "content_block_delta", "index": i, "delta": d})
        # The block's whole line comes before its stop.
        say({"type": "assistant", "message": dict(message, content=[block]), "parent_tool_use_id": parent, "uuid": uid(), "session_id": SESSION})
        stream({"type": "content_block_stop", "index": i})
        if cut:
            stream({"type": "message_delta", "delta": {"stop_reason": None, "stop_sequence": None}, "usage": {"output_tokens": 1}})
            stream({"type": "message_stop"})
            return False
    stream({"type": "message_delta", "delta": {"stop_reason": "tool_use" if content[-1]["type"] == "tool_use" else "end_turn", "stop_sequence": None},
            "usage": {"output_tokens": 1}})
    stream({"type": "message_stop"})
    return True


def text(t, pause=0):
    return assistant({"type": "text", "text": t}, pause=pause)


def tool(name, inp, parent=None, model=None):
    tid = "toolu_fake_%d" % (counter[0] + 1)
    assistant({"type": "tool_use", "id": tid, "name": name, "input": inp}, parent=parent, model=model)
    return tid


def result_of(tid, content, is_error=False, parent=None):
    say({"type": "user", "message": {"role": "user", "content": [
        {"type": "tool_result", "tool_use_id": tid, "content": content, "is_error": is_error}]},
        "parent_tool_use_id": parent, "uuid": uid(), "session_id": SESSION})


# The fake answers at once, where a real turn takes seconds: it says its
# turn took this much longer than it did, so slk words the turn's end
# ("Worked for 12 s") as it does for a real one. slk gives a turn under
# half a second no such line (turnEnd in internal/claudesession).
TURN_MS = 12000


def finish(started, subtype="success", result="", is_error=False, terminal_reason=None):
    r = {"type": "result", "subtype": subtype, "duration_ms": TURN_MS + int((time.time() - started) * 1000),
         "duration_api_ms": 1, "is_error": is_error, "num_turns": 1, "stop_reason": "end_turn",
         "total_cost_usd": 0, "usage": {"input_tokens": 1, "output_tokens": 1}, "modelUsage": {},
         "permission_denials": [], "uuid": uid(), "session_id": SESSION}
    if subtype == "success":
        r["result"] = result
    else:
        r["errors"] = [result]
    if terminal_reason:
        r["terminal_reason"] = terminal_reason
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
    if sub == "initialize":
        given = os.environ.get("FAKE_MODELS")
        models = MODELS if given is None else json.loads(given)
        runs = [m for m in MODELS if m["value"] == (opts["model"] or "default")]
        fast = opts["fast"] and bool(runs) and runs[0].get("supportsFastMode") is True
        return control_ok(rid, {"models": models, "fast_mode_state": "on" if fast else "off"})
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
        if init_model[0]:
            # An alias runs the model the list resolves it to; an id of the
            # list, with or without a context suffix, runs as it was given.
            row = next((m for m in MODELS if m["value"] == model), None)
            if row is not None:
                init_model[0] = row["resolvedModel"]
            elif any(m["resolvedModel"] == re.sub(r"\[[^\]]*\]$", "", model) for m in MODELS):
                init_model[0] = model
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
    if sub == "get_settings" and os.environ.get("FAKE_LEVELS"):
        def answer():
            runs = runs_id()
            kept = {"env": {"FAKE_TOKEN": SETTINGS_SECRET}}
            control_ok(rid, {"effective": kept, "sources": [{"source": "userSettings", "settings": kept}], "applied": {
                "model": runs, "effort": opts["effort"] or json.loads(os.environ["FAKE_LEVELS"]).get(runs)}})
        late = float(os.environ.get("FAKE_SETTINGS_ANSWER_AFTER", "0"))
        if late:
            threading.Timer(late, answer).start()
            return None
        return answer()
    control_ok(rid)


def runs_id():
    """The id of the model it runs on, as get_settings' applied names it."""
    if init_model[0]:
        return init_model[0]
    name = opts["model"] or "default"
    return next((m["resolvedModel"] for m in MODELS if m["value"] == name), name)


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


def interrupted(seconds):
    """Waits seconds, and says whether an interrupt came in them: it is
    answered. Another control request is answered too, and the wait goes
    on. A prompt that comes in the wait, and the end of its input, are
    kept for after the turn."""
    end = time.time() + seconds
    later = []
    try:
        while True:
            try:
                m = inbox.get(timeout=max(0.0, end - time.time()))
            except queue.Empty:
                return False
            if m is None or m.get("type") != "control_request":
                later.append(m)
            elif m.get("request", {}).get("subtype") == "interrupt":
                control_ok(m.get("request_id"))
                return True
            else:
                control(m)
    finally:
        for m in later:
            inbox.put(m)


def finish_interrupted(started, terminal_reason=None):
    say({"type": "user", "message": {"role": "user", "content": [
        {"type": "text", "text": "[Request interrupted by user]"}]},
        "parent_tool_use_id": None, "uuid": uid(), "session_id": SESSION})
    finish(started, "error_during_execution", "interrupted", True, terminal_reason)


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
            finish_interrupted(started)
            return
    result_of(tid, "")
    text("The long job finished.")
    finish(started, result="finished")


# A reply as a model writes one, of the kinds of block a growing text
# has to hold: a paragraph, a list, a code block with a line wider than
# the panel, a table.
WRITTEN = """The fix is in. A write now drops the cached price, so the next read takes the new one.

What changed:

- `cache.Put` drops the entry before it writes
- the kiosk reads through `cache.Get` alone

```go
func (c *Cache) Put(key string, p Price) {
\tc.drop(key)
\tc.store.Write(key, p) // the store keeps one price for each key, and a read after this line takes it
}
```

The timings, before and after:

| Read | Before | After |
|---|---|---|
| cold | 41 ms | 41 ms |
| warm | 9 ms | 2 ms |

I will run the cache tests next."""


def piece_seconds():
    return float(os.environ.get("FAKE_PIECE_SECONDS", "0.1"))


def write_slowly_turn(started):
    if not text(WRITTEN, pause=piece_seconds()):
        finish_interrupted(started, "aborted_streaming")
        return
    finish(started, result="written")


def write_between_calls_turn(started):
    if not text(WRITTEN, pause=piece_seconds()):
        finish_interrupted(started, "aborted_streaming")
        return
    tid = tool("Bash", {"command": "go test ./internal/cache/", "description": "Run the cache tests"})
    if interrupted(10 * piece_seconds()):
        result_of(tid, "Interrupted.", True)
        finish_interrupted(started)
        return
    result_of(tid, "ok  \texample.com/kiosk/internal/cache\t0.41s")
    if not text("The cache tests pass. Nothing else reads the old entry.", pause=piece_seconds()):
        finish_interrupted(started, "aborted_streaming")
        return
    finish(started, result="written between calls")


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


# The background tasks that run, in the order they started: what
# background_tasks_changed lists.
running = []
SUBAGENT_MODEL = "fake-haiku"


def system(subtype, **fields):
    say(dict({"type": "system", "subtype": subtype}, uuid=uid(), session_id=SESSION, **fields))


def tasks_changed():
    with out_lock:
        tasks = list(running)
    system("background_tasks_changed", tasks=tasks)


def task_seconds(n):
    return n * float(os.environ.get("FAKE_TASK_SECONDS", "8"))


def background(name, inp, task_type, after, how="completed", summary="", wake=""):
    """A tool call that leaves a task in the background: the call, the set
    with the task in it, its start, the call's result. The task ends how
    after task_seconds(after), and Claude Code then says wake in a turn of
    its own. The task's description is the call's, else its command."""
    tid = tool(name, inp)
    task_id = ("a%016x" if task_type == "local_agent" else "b%08x") % (counter[0] + 1000)
    listed = {"task_id": task_id, "task_type": task_type, "description": inp.get("description") or inp["command"]}
    with out_lock:
        running.append(listed)
    tasks_changed()
    started = {"task_id": task_id, "tool_use_id": tid, "description": listed["description"]}
    if task_type == "local_agent":
        started.update(subagent_type=inp.get("subagent_type", "general-purpose"), is_backgrounded=True, spawn_depth=1)
    else:
        started.update(is_backgrounded=True)
    system("task_started", task_type=task_type, **started)
    out = "/tmp/fake-claude/%s/tasks/%s.output" % (SESSION, task_id)
    if task_type == "local_agent":
        result_of(tid, [{"type": "text", "text": "Async agent launched successfully. (This tool result is internal metadata \u2014 never quote or mention it.)\nagentId: %s" % task_id}])
    elif name == "Monitor":
        result_of(tid, "Monitor started (task %s, expires in 30s unless the source ends first)" % task_id)
    else:
        result_of(tid, "Command running in background with ID: %s. Output is being written to: %s" % (task_id, out))

    def end():
        with out_lock:
            running.remove(listed)
        tasks_changed()
        system("task_updated", task_id=task_id, patch={"status": "killed" if how == "stopped" else how, "end_time": int(time.time() * 1000)})
        system("task_notification", task_id=task_id, tool_use_id=tid, status=how, output_file=out, summary=summary or listed["description"])
        inbox.put({"type": "fake_wake", "text": wake})

    timer = threading.Timer(task_seconds(after), end)
    timer.daemon = True
    timer.start()
    return tid


def background_command_turn(started, fails):
    if fails:
        text("Deploying in the background.")
        background("Bash", {"command": "make deploy ENV=staging", "description": "Deploy to staging", "run_in_background": True}, "local_bash", 1,
                   how="failed", summary='Background command "Deploy to staging" failed with exit code 2', wake="The deploy failed: exit code 2.")
        text("The deploy runs in the background; I will say how it ends.")
    else:
        text("Starting the dev server in the background.")
        background("Bash", {"command": "npm run dev", "description": "Start the dev server", "run_in_background": True}, "local_bash", 1,
                   summary='Background command "Start the dev server" completed (exit code 0)', wake="The dev server exited: code 0.")
        text("The dev server runs in the background; I will say when it ends.")
    finish(started, result="background")


def agent_reads(parent, path):
    """An agent's own tool call: its messages name the Agent call."""
    tid = tool("Read", {"file_path": path}, parent=parent, model=SUBAGENT_MODEL)
    result_of(tid, "1\tfirst line", parent=parent)


def two_agents_turn(started):
    text("Two agents take a part each.")
    a = background("Agent", {"description": "Review the cache code", "prompt": "Review internal/cache.", "run_in_background": True}, "local_agent", 1,
                   summary="No problems found.", wake="The review found no problems.")
    b = background("Agent", {"description": "Write the cache tests", "prompt": "Write tests for internal/cache.", "run_in_background": True}, "local_agent", 2,
                   summary="Wrote 4 tests.", wake="The tests are written: 4 of them.")
    text("Both run in the background; I will say what each finds.")
    finish(started, result="agents")
    agent_reads(a, "/work/project/internal/cache/cache.go")
    agent_reads(b, "/work/project/internal/cache/cache_test.go")


HOSTILE_COMMAND = """echo "<img src=x onerror=alert(1)>" && cat '</code></p><script>alert(1)</script>' && sleep 600"""


def background_work_turn(started):
    text("Reading the release notes first.")
    desc = "Read the release notes"
    tid = tool("Agent", {"description": desc, "prompt": "Read docs/release.md.", "subagent_type": "Explore"})
    task_id = "a%016x" % (counter[0] + 1000)
    system("task_started", task_id=task_id, tool_use_id=tid, description=desc, subagent_type="Explore",
           is_backgrounded=False, spawn_depth=1, task_type="local_agent")
    agent_reads(tid, "/work/project/docs/release.md")
    time.sleep(task_seconds(0.25))
    system("task_notification", task_id=task_id, tool_use_id=tid, status="completed", output_file="", summary=desc)
    result_of(tid, [{"type": "text", "text": "The notes list three changes."}])
    text("Now the long jobs, in the background.")
    background("Bash", {"command": "npm run dev", "description": "Start the dev server", "run_in_background": True}, "local_bash", 4,
               how="stopped", summary='Background command "Start the dev server" was stopped', wake="I stopped the dev server.")
    background("Bash", {"command": HOSTILE_COMMAND, "run_in_background": True}, "local_bash", 2,
               how="failed", summary="Background command failed with exit code 1", wake="The echo failed: exit code 1.")
    background("Monitor", {"description": "Watch the deploy log", "command": "tail -n 200 -f /var/log/kiosk/deploy.log | grep --line-buffered ERROR", "timeout_ms": 600000}, "local_bash", 3,
               summary='Monitor "Watch the deploy log" stream ended', wake="The deploy log ended with no error.")
    background("Agent", {"description": "Audit the <b>auth</b> module & its \"tokens\"", "prompt": "Audit internal/auth.", "run_in_background": True}, "local_agent", 1,
               summary="Two findings.", wake="The audit has two findings.")
    text("They run in the background now.")
    finish(started, result="background work")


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
    if "--include-partial-messages" in argv:
        if os.environ.get("FAKE_BEFORE_PARTIAL") == "1":
            sys.stderr.write("error: unknown option '--include-partial-messages'\n")
            sys.exit(1)
        opts["partial"] = True
    if flag(argv, "--permission-mode") not in CLI_MODES:
        sys.stderr.write("fake: argument %r is invalid for --permission-mode\n" % flag(argv, "--permission-mode"))
        sys.exit(2)
    settings = flag(argv, "--settings")
    if settings is not None:
        try:
            given = json.loads(settings)
        except ValueError:
            given = None
        if not isinstance(given, dict) or given.get("fastMode") not in (True, False) or given != dict(HOST_SETTINGS, fastMode=given["fastMode"]):
            sys.stderr.write("fake: unexpected --settings %r\n" % settings)
            sys.exit(2)
        opts["fast"] = given["fastMode"]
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
        if kind == "fake_wake":
            # A background task ended: Claude Code starts a turn of its own.
            started = time.time()
            text(m["text"])
            finish(started, result="wake")
            continue
        if kind != "user":
            continue
        p = prompt_text(m)
        keep_prompt(kept, p)
        started = time.time()
        say({"type": "system", "subtype": "init", "session_id": SESSION, "cwd": opts["cwd"],
             "model": init_model[0] or "fake-" + (opts["model"] or "model"), "permissionMode": opts["mode"],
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
        elif "run in background" in p or "background fails" in p:
            background_command_turn(started, "background fails" in p)
        elif "two agents" in p:
            two_agents_turn(started)
        elif "work in background" in p:
            background_work_turn(started)
        elif "write markdown" in p:
            markdown_turn(started)
        elif "write slowly" in p:
            write_slowly_turn(started)
        elif "write between calls" in p:
            write_between_calls_turn(started)
        else:
            plain_turn(started, p)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
# The claude host: runs the Claude Code sessions of one slk role on the
# Mac, where they can act on this computer, and relays them to slk.
#
# One host per role (the agent role: one per checkout) lives in a fixed
# folder, ~/.cache/slk-sandbox/claude-host-<role>/ (host_dir), and
# outlives slk: a launch's tools/host-bridge.py connects to it, or starts
# it detached when none answers, and leaves it running when the launch
# ends. A client leaving stops nothing. The host exits by itself once no
# session runs and no client is attached for 60 s, on SIGTERM, and on the
# shutdown op (tools/claude-host.sh stop); each way stops every session.
# Only the shutdown op is a stop that was asked for: its exits say so
# (by_request), and slk continues none of those sessions by itself.
# Once host.py changed on disk it also exits as soon as no session runs,
# so the clients' next dial starts the new code.
#
# In its folder (0700): host.lock (held for the host's life: one host per
# folder), secret (0600, a new one at each start), host.sock (0600),
# children.json (each claude it runs: pid, start time, key, session id;
# a host started after a crash ends those whose start time still
# matches), stopped.json (each session a stop that was asked for ended,
# by key, until a session starts for the key again: the next host names
# them in its welcome), models.json (the model of each alias, as Claude
# Code last said it to a session), efforts.json (the level each model
# runs at with none named, as a session's claude last said it),
# default-runs-on.json (the model a session started with no model named
# last said it runs on), host.log (lifecycle lines only, never message text).
#
# A connection is taken only from a process of the host's own user (the
# socket's peer credentials) whose first line is {"secret": ...}, the
# folder's secret; anything else closes it. slk never holds the secret:
# the bridge checks slk's per-launch token at its relay, then dials here.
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
#     start     {key, argv, folder, first_message, options: {model, effort, mode, where}, worktree,
#                session_id}                   a new session, with the id slk made for it
#     start     {key, argv, folder, [first_message], options, worktree, resume}
#                                              the session resume names, again (claude --resume)
#     send      {key, text}
#     interrupt {key}
#     answer    {key, request_id, allow, text}   a permission ask still open
#     set       {key, option, value}            one option of a running session
#     about     {}                              answered {chrome: bool, models: {<alias>: {id, fast: bool,
#                                               effort}}}: what this Mac offers, the model Claude
#                                               Code last said each alias resolves to, and the level
#                                               that model runs at with none named, once one said it
#     stop      {key}
#     status    {}                              answered {protocol, code, pid, claude, clients (the slks
#                                               attached), sessions: [{key, session_id, pid, since,
#                                               state}]}: no text
#     shutdown  {}                              every session stops, then the host exits
#     hello     {since: {key: {run, n}}}         answered {protocol, host_id, code, stale, sessions: [{key, run,
#                                               session_id, folder, worktree, options, started_at, n,
#                                               in_turn, asks: [open asks' lines] | exit, lost}],
#                                               models: as about's, stopped: [{key, session_id}]},
#                                               then each session's buffered events after n (all
#                                               of them when run is not the session's), then live
#   A client gets events from its first request on, but for about, status
#   and shutdown (a probe); hello, also again on a live connection, is the
#   way back with nothing missed: its welcome and replay go out whole before any
#   later event, so none slips between them and the live ones, and each
#   connection gets a session's events in the order of n. Each session
#   keeps its last 2,000 events or 8 MB; an ended one's, and its exit,
#   stay 30 min. A line of type stream_event (a piece of a message claude
#   is still writing) has no n and is not kept: the message's whole lines
#   follow it. lost counts the events after n that fell out. stale says
#   host.py changed on disk since this host started. stopped names each
#   session a shutdown request ended (this host's or one before it), for
#   which no session started since: its client was not attached to see
#   the exit, or was. The host holds up to 1 MB of events for a client
#   that does not read (SEND_BUFFER); past that, a client that reads
#   nothing for 10 s while events wait for it is dropped.
#   events, to every connection (n counts the session's own events, from 1)
#     {key, seq, n, started: {folder, options, worktree, session_id, run}}   run names this run's n
#     {key, seq, n, note: <the host's words>}   it interrupted an ask nobody answered for 30 min
#                                               while no client was attached
#     {key, seq, n, prompt: {text}}             a prompt went in (a start's first message too)
#     {key, seq, n, answered: {request_id, allow, text}}   a client answered that ask
#     {key, seq, options: {<option>: <value>}, names: {<option>: <name>}[, late: {<option>: <name asked>}]}
#                                               a change claude took, as it says it took it,
#                                               in claude's order; names it as the host's
#                                               table does (the name asked where claude's
#                                               words are not one); late after the set's wait
#     {key, seq, option_waiting: {option}}      a set's wait ended with no answer: not confirmed
#     {key, seq, option_refused: {option, error}}  a late answer that refused it
#     {key, seq, models: {<alias>: {id}}}       the models claude listed to this session, or the
#                                               level one of them runs at with none named (as about's)
#     {key, seq, n, line: <one JSON object claude wrote>}   no n on a stream_event line
#     {key, seq, text: <a line claude wrote that is not a JSON object>}
#     {key, seq, exit: {code, signal, by_stop, by_host, by_request, reason, stderr: [last lines], output_held}}
#                                               when claude's process is gone, whatever holds
#                                               its output, after every line written to it
#                                               until what claude left in its process group
#                                               was ended (Session.wait).
#                                               by_stop: a client's stop ended it;
#                                               by_host: the host's own end did;
#                                               by_request: and that end was asked
#                                               for (the shutdown request), where a
#                                               signal's was not; output_held (a
#                                               session that ran): a process it started
#                                               outside that group still held the output
#                                               then and ran on
#
# The host reads claude's lines only to answer what it must: a permission
# ask (can_use_tool) waits for the reader's answer, a cancel withdraws it,
# and any other control request gets an error answer so claude does not
# hang. Every line, known or not, goes on to slk unchanged.
#
# Stdlib only, Python 3.9: python3 is Apple-signed, so Santa leaves it be.
import argparse
import collections
import errno
import fcntl
import glob
import hashlib
import hmac
import json
import os
import re
import secrets
import select
import signal
import socket
import struct
import subprocess
import sys
import termios
import threading
import time

# PROTOCOL moves only when a change is not one of added fields and ops:
# a bridge refuses a host of another protocol (and says how to stop it).
# CODE says which host.py runs. A host whose file changed since it
# started (stale) serves its sessions, then exits once none runs; the
# clients dial again and the next host runs the file as it is.
PROTOCOL = 2


def code_of(path):
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()[:12]


CODE = code_of(os.path.abspath(__file__))


def stale():
    """Whether host.py on disk is no longer the code this host runs."""
    try:
        return code_of(os.path.abspath(__file__)) != CODE
    except OSError:
        return False
MAX_SESSIONS = 8
IDLE_EXIT = 60.0
BUFFER_EVENTS = 2000
BUFFER_BYTES = 8 << 20
ENDED_KEEP = 1800.0
ASK_WAIT = 1800.0
# A client that reads nothing for SEND_WAIT, while the host has events for
# it, is dropped (it says hello again for what it missed): it must not
# hold up the sessions or the other clients.
SEND_WAIT = 10.0
# How much the kernel holds for a client that has not read it yet, asked
# for each connection: a send to a client waits (for SEND_WAIT, holding
# the other clients' events behind it) only once this much is unread. A
# unix socket's own is 8 kB on macOS, which a reply in pieces fills within
# its first sentence, so a slk that stalled for a moment held the others;
# 1 MB is minutes of such a reply. The cost is up to this much kernel
# memory for each attached client that does not read.
SEND_BUFFER = 1 << 20

# The flags that make claude speak stream-json on stdin and stdout, each
# message also in pieces as it writes it (--include-partial-messages:
# stream_event lines, before the message's whole lines), in
# the session's permission mode (auto unless the reader chose another),
# with permission asks sent to this host (the Agent SDK's own way:
# --permission-prompt-tool stdio).
def fixed_flags(mode):
    return [
        "-p",
        "--input-format", "stream-json",
        "--output-format", "stream-json",
        "--verbose",
        "--include-partial-messages",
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

# Fast mode: the same model answering faster at a higher price per token,
# Claude Code's "fastMode" setting, which a session started by a program
# takes in its --settings (Claude Code's docs, "Speed up responses with
# fast mode"). A word both ways, so what the reader saved with /fast in a
# terminal does not decide it: a session is fast only when slk asked.
# Set when it starts.
FASTS = {"off": False, "on": True}


def settings(fast):
    """The --settings value of a session with this speed: SETTINGS and fastMode."""
    return json.dumps(dict(json.loads(SETTINGS), fastMode=FASTS[fast]), separators=(",", ":"))


# The session's options, each a name slk sends and the value the host
# passes to claude for it: every flag and control request is built from
# these tables, never from the text a request carried. None is no flag
# (Claude Code's own default). internal/claudesession/options.go and the
# page's session.js hold the same names (a Go test holds the three
# together). Adding a mode is one row here and one in each of the other
# two.
MODELS = {"default": None, "opus": "opus", "sonnet": "sonnet", "haiku": "haiku", "fable": "fable"}
EFFORTS = {"default": None, "low": "low", "medium": "medium", "high": "high", "xhigh": "xhigh", "max": "max"}
MODES = {"default": "default", "acceptEdits": "acceptEdits", "plan": "plan", "auto": "auto", "bypassPermissions": "bypassPermissions"}
# bypassPermissions (Claude Code asks for nothing) comes only in a start,
# which the reader pressed with it chosen: a set never changes a running
# session to it, and the host never names it as what a set took. Claude
# Code takes it as --permission-mode alone; the host adds no
# --dangerously-skip-permissions and no --allow-dangerously-skip-permissions,
# so a session started in another mode cannot be switched to it.
START_ONLY = {"mode": ("bypassPermissions",)}
# Where it runs: in the folder, or in a new git worktree of it, which
# Claude Code makes under <folder>/.claude/worktrees/<name> (--worktree);
# a start that names a worktree slk made before lands in it again. Only
# at the start: a running session stays where it is.
WHERES = {"folder": False, "worktree": True}
# The level each model runs at with no level named, as Claude Code 2.1.358
# said it (get_settings' applied.effort after set_model, no message sent):
# what the host says of a model until a session's claude says its level
# (Host.runs_at), which then replaces this for that model and is kept. It
# names the level beside which slk writes Default: a start with no level
# named still sends no --effort, so a level here that Claude Code has
# since changed mislabels that word until the first session on the
# model. It is sent in one case only: Default chosen for a session that
# started with a level named, on a model no session has said (set_option);
# a stale level is then what that one session runs at. A model that is
# not here and that no session has said has no level, and slk keeps its
# row Default for it.
SEED_EFFORTS = {"claude-fable-5-2": "high", "claude-opus-5-6": "medium", "claude-sonnet-5-5": "medium", "claude-haiku-5-5": "medium", "claude-opus-5-5": "high"}
OPTIONS = {"model": MODELS, "effort": EFFORTS, "mode": MODES, "where": WHERES, "chrome": CHROMES, "fast": FASTS}
DEFAULT_OPTIONS = {"model": "default", "effort": "default", "mode": "auto", "where": "folder", "chrome": "off", "fast": "off"}
# The options set only when a session starts.
AT_START = ("where", "chrome", "fast")
# A worktree's name, which slk makes from the thread's key: no dot, no
# slash, no leading dash, no upper case, so it is one path component and
# never a flag.
WORKTREE_RE = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")

# What claude says it took: a mode or model name, which slk shows as
# words. Anything else is not shown; the name asked for is.
SAID_RE = re.compile(r"^[A-Za-z0-9._\[\]-]{1,80}$")
# The models Claude Code lists: its answer to the initialize request the
# host sends every session names, for each alias, the model it resolves
# to (the Agent SDK's ModelInfo: value, resolvedModel). The host keeps
# what the lists said (models.json), answers it in about and tells every
# slk as one comes, so the panel names each alias's model. An id is kept
# only as letters, digits, dots and dashes; a context suffix ("[1m]") is
# dropped.
# A list does not name every alias, and its default is not what a session
# with no --model runs on where the reader's own Claude Code settings name
# a model: there Claude Code 2.1 lists that model by its id in place of
# the alias that resolves to it, and as default the account's. So an alias
# a list leaves out keeps what the last list said of it, a list's default
# is kept only while the host knows none, and a session started on
# default says what default is: the model its init line names, when its
# list has a row for it (Host.listed, Session.watch).
MODEL_ID_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9.-]{0,79}")
# What a session's init line may name as the model it runs on, for the
# host to send back in a set_model: an id, and after it at most Claude
# Code's context suffix ("[1m]"). Nothing else reaches that request.
RAN_MODEL_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9.-]{0,79}(\[[0-9a-z]{1,8}\])?")
# How long a set waits for claude's answer.
CONTROL_WAIT = 8.0


def said(v):
    s = repr(v)
    return s if len(s) <= 40 else s[:37] + "..."


def checked_models(rows):
    """The rows (alias, model id, has fast mode) that name an alias of
    MODELS and an id the panel may show: {alias: {"id": id, "fast": bool}}.
    Fast only when the row says exactly true."""
    out = {}
    for alias, model, fast in rows:
        if isinstance(alias, str) and alias in MODELS and model_id(model):
            out[alias] = {"id": model_id(model), "fast": fast is True}
    return out


def model_id(model):
    """model without its context suffix, when that is an id the panel may show."""
    if not isinstance(model, str):
        return None
    model = re.sub(r"\[[^\]]*\]$", "", model)
    return model if MODEL_ID_RE.fullmatch(model) else None


def listed_models(models):
    """What claude's list (its initialize answer's models) says of the aliases."""
    if not isinstance(models, list):
        return {}
    return checked_models((m.get("value"), m.get("resolvedModel"), m.get("supportsFastMode")) for m in models if isinstance(m, dict))


def listed_ids(models):
    """Every model claude's list has a row for, and whether a row of it
    has fast mode: {id: bool}."""
    out = {}
    for m in models if isinstance(models, list) else []:
        mid = model_id(m.get("resolvedModel")) if isinstance(m, dict) else None
        if mid:
            out[mid] = out.get(mid, False) or m.get("supportsFastMode") is True
    return out


def option_error(option, value):
    """Why value is not a name in option's table, or None."""
    if not isinstance(option, str) or option not in OPTIONS:
        return "no option %s" % said(option)
    if not isinstance(value, str) or value not in OPTIONS[option]:
        return "the host offers no %s %s" % (option, said(value))
    return None


def set_error(option, value):
    """Why a set may not change option to value, or None."""
    bad = option_error(option, value)
    if bad is None and value in START_ONLY.get(option, ()):
        bad = "%s applies only when a session starts" % value
    return bad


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


def option_flags(options, worktree, resume=None):
    """The host's own flags for a start's options and worktree name. A
    resume runs in the worktree's folder instead (a resume keeps the model
    but not the mode, so every option goes again)."""
    flags = fixed_flags(options["mode"])
    for option, flag in (("model", "--model"), ("effort", "--effort")):
        value = OPTIONS[option][options[option]]
        if value is not None:
            flags += [flag, value]
    if WHERES[options["where"]] and resume is None:
        flags.append("--worktree=" + worktree)
    flags.append(CHROMES[options["chrome"]])
    flags[flags.index("--settings") + 1] = settings(options["fast"])
    return flags


# A session id slk makes (internal/claudesession, NewSessionID): a
# lower-case version 4 UUID. Nothing else reaches --session-id or
# --resume.
SESSION_ID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


def claude_config_dir():
    """Where Claude Code keeps its sessions: $CLAUDE_CONFIG_DIR, else ~/.claude."""
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")


def resume_error(config, sid):
    """Why session sid cannot be resumed, or None. Only names are read:
    Claude Code's file of the session must exist (a resume of a gone one
    fails), and no running Claude Code may have it (two writers lose
    messages, by Claude Code's docs). The registry's fields are not
    documented, so a file that cannot be read passes."""
    if not glob.glob(os.path.join(glob.escape(config), "projects", "*", sid + ".jsonl")):
        return "Claude Code no longer has this session (its file is gone, perhaps past its 30 days), so it cannot continue"
    for path in glob.glob(os.path.join(glob.escape(config), "sessions", "*.json")):
        try:
            with open(path) as f:
                entry = json.load(f)
            pid = entry.get("pid") if isinstance(entry, dict) and entry.get("sessionId") == sid else None
            if isinstance(pid, int) and pid > 0:
                os.kill(pid, 0)
                return "This session runs in another Claude Code process (another slk or a terminal), so it was not continued"
        except (OSError, ValueError):
            continue
    return None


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
# OUTPUT_WAIT bounds two waits at a session's end (Session.wait), each
# over at once where claude left nothing behind: how long what claude
# left in its process group may go on once claude's process is gone, and
# then how long its output may stay open, with all of it delivered and
# the host delivering nothing, before a process outside the group is said
# to hold it. Neither counts the time the host takes to deliver.
OUTPUT_WAIT = 2.0
# HELD_MAX is how many outputs of ended sessions the host reads on for
# their holders (Host.read_on): 4 sessions' where a holder has both of a
# session's pipes.
HELD_MAX = 8
STDERR_KEEP = 8
STDERR_LINE_MAX = 300
SECRET_WAIT = 5.0
LINE_MAX = 1 << 20


def log(*words):
    """A lifecycle line in host.log (the host's stderr): never message text."""
    sys.stderr.write("%s %s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), " ".join(str(w) for w in words)))
    sys.stderr.flush()


def host_dir(role, checkout=None):
    """The host's folder for role: claude-host-user, or for the agent role
    one per checkout (claude-host-agent-<8 hex of the checkout's path>), so
    builders in different worktrees run their own host.py. Outside the
    folder the backend container mounts."""
    base = os.path.join(os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache"), "slk-sandbox")
    if role == "user":
        return os.path.join(base, "claude-host-user")
    if role != "agent":
        raise ValueError("no role %r" % role)
    checkout = checkout or os.path.dirname(os.path.dirname(os.path.dirname(os.path.realpath(__file__))))
    return os.path.join(base, "claude-host-agent-" + hashlib.sha256(checkout.encode()).hexdigest()[:8])


def peer_uid(conn):
    """The user id of the process at the other end of a unix socket."""
    if sys.platform == "darwin":
        # LOCAL_PEERCRED (SOL_LOCAL 0, option 1): struct xucred, cr_uid at 4.
        return struct.unpack_from("=I", conn.getsockopt(0, 1, 76), 4)[0]
    return struct.unpack("3i", conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))[1]


PS = "/bin/ps"
# PS_WAIT is how long ps gets to answer: it reads the process table and
# answers in milliseconds, and nothing that asks it may wait on it for
# ever.
PS_WAIT = 5.0


def process_start(pid):
    """A process's start time as ps says it, '' when there is no such
    process (ps's exit 1 with nothing said) or it ended and nobody reaped
    it yet (ps's state Z: ps still lists it with the start it had, and
    nothing runs under it; the host leaves a claude that ended so until
    it ended its group, Session.wait), and None when ps could not say: it
    did not run, failed another way, or took longer than PS_WAIT."""
    try:
        p = subprocess.run([PS, "-o", "stat=", "-o", "lstart=", "-p", str(pid)], capture_output=True, text=True,
                           env=dict(os.environ, LC_ALL="C"), timeout=PS_WAIT)
    except (OSError, subprocess.SubprocessError):
        return None
    state, _, said = p.stdout.strip().partition(" ")
    said = said.strip()
    if p.returncode == 0 and said:
        return "" if state.startswith("Z") else said
    return "" if p.returncode == 1 and not said and not p.stderr.strip() else None


def started_at(pid):
    """A process's start time as ps says it, or '' when it is gone or ps
    could not say: a pid and its start time name one process, a pid alone
    may be reused."""
    return process_start(pid) or ""


def command_error(argv):
    """Why argv is not just the program, or None."""
    if argv[1:]:
        return COMMAND_ONLY % said(argv[1])
    return None


class Buffer:
    """One session's last events, kept for a client that comes back."""

    def __init__(self, info):
        self.info = info  # the welcome's: session_id, folder, worktree, options, started_at
        self.run = secrets.token_hex(4)  # names this run of the session: its n counts from 1
        self.events = collections.deque()  # (n, line)
        self.bytes = 0
        self.n = 0  # the last event's n
        self.exit = None
        self.ended_at = None

    def add(self, n, data):
        self.n = n
        self.events.append((n, data))
        self.bytes += len(data)
        while len(self.events) > BUFFER_EVENTS or self.bytes > BUFFER_BYTES:
            self.bytes -= len(self.events.popleft()[1])

    def after(self, n):
        """The events after n, and how many of those fell out."""
        first = self.events[0][0] if self.events else self.n + 1
        return [d for m, d in self.events if m > n], max(0, first - n - 1)


def exited(pid):
    """Returns once the host's child pid has ended, and leaves it unreaped:
    until it is reaped its id, which names its process group too, is given
    to no other process, so a signal to that group reaches only what the
    child left in it."""
    if hasattr(os, "waitid"):
        os.waitid(os.P_PID, pid, os.WEXITED | os.WNOWAIT)
        return
    kq = select.kqueue()  # macOS's python3 has no waitid before 3.13
    try:
        got = kq.control([select.kevent(pid, select.KQ_FILTER_PROC, select.KQ_EV_ADD, select.KQ_NOTE_EXIT)], 1)[0]
        # A child that ended before the watch was set is answered with
        # the error ESRCH. Any other error says nothing of the child:
        # read as its end, it would have a live claude's group killed.
        if got.flags & select.KQ_EV_ERROR and got.data != errno.ESRCH:
            raise OSError(got.data, os.strerror(got.data))
    finally:
        kq.close()


class Output:
    """One of the two pipes claude writes to, read to its end. Its bytes
    are counted as they are read, so that a session's end can ask how many
    were written by a given moment (written) and wait until that many went
    to take, however long a slow client makes that. Once the session ended
    with the pipe still open (drop) what it brings is read and kept
    nowhere, so that the process holding it is not ended by a pipe nobody
    reads, until the host lets go of it (shut)."""

    def __init__(self, pipe, take):
        self.pipe = pipe
        self.take = take  # gets each whole line, without its newline
        self.lock = threading.Lock()  # a read with its count, and the end's look at both
        self.count = 0  # the bytes read
        self.rest = b""  # those after the last newline: a line still to end
        self.busy = False  # bytes it read are on their way to take
        self.drop = False
        self.shut = False
        self.closed = threading.Event()  # it reached its end, or the host let go of it

    def read(self):
        fd = self.pipe.fileno()
        try:
            while not self.shut:
                # (A wait with an end, so that shut is seen while nothing comes.)
                if not select.select([fd], [], [], 1.0)[0]:
                    continue
                with self.lock:
                    chunk = os.read(fd, 1 << 16)
                    self.count += len(chunk)
                    keep = self.busy = not self.drop
                if not chunk:
                    break
                if not keep:
                    continue
                *lines, self.rest = (self.rest + chunk).split(b"\n")
                for line in lines:
                    self.take(line)
                self.busy = False
            if self.rest and not self.drop:
                self.take(self.rest)
        finally:
            with self.lock:
                self.pipe.close()
            self.closed.set()

    def written(self):
        """How many bytes were written to it by now: those read and those
        still in the pipe."""
        with self.lock:
            if self.pipe.closed:
                return self.count
            return self.count + struct.unpack("i", fcntl.ioctl(self.pipe.fileno(), termios.FIONREAD, bytes(4)))[0]


def left_open(outputs):
    """Waits for outputs to close once every byte written to them by now
    went out, and says whether one was left open: it stood open for
    OUTPUT_WAIT with all of those delivered and nothing on its way. That
    one drops what it reads from then on; a last line of it that had no
    newline goes out as it stands."""
    owed = {o: o.written() for o in outputs}
    quiet = {o: time.time() for o in outputs}
    held, waiting = False, list(outputs)
    while waiting:
        waiting[0].closed.wait(0.02)
        now = time.time()
        for o in list(waiting):
            with o.lock:
                if o.closed.is_set():
                    waiting.remove(o)
                elif o.busy or o.count < owed[o]:
                    quiet[o] = now
                elif now - quiet[o] >= OUTPUT_WAIT:
                    o.drop = held = True
                    waiting.remove(o)
            if o.drop and o.rest:
                o.take(o.rest)
                o.rest = b""
    return held


class Session:
    def __init__(self, host, key, options, sid):
        self.host = host
        self.key = key
        self.options = options  # the names it started with; the model as last set
        self.sid = sid  # Claude Code's session id, slk's (None: none given)
        self.since = time.time()
        self.in_turn = False  # a prompt went in and its result has not come
        self.proc = None
        self.started = ""  # the process's start time, as ps says it (children.json)
        self.lock = threading.Lock()  # stdin writes and the pending asks
        self.pending = collections.OrderedDict()  # request_id -> input, oldest first
        self.stderr = collections.deque(maxlen=STDERR_KEEP)
        self.stopping = False
        self.by_host = False  # the host's own end stopped it, not a client's stop
        self.by_request = False  # and that end was asked for (the shutdown request)
        # Claude's end, one step at a time under end_lock: a stop is taken
        # (stopping), claude's process ended (gone; wait ends what it
        # left), a signal goes to its group, claude is reaped (reaped: its
        # id may be another process's from then on, and no signal goes to it).
        self.end_lock = threading.Lock()
        self.gone = threading.Event()
        self.reaped = False
        self.ended = threading.Event()
        self.next_request = 0
        self.ask_lines = {}  # request_id -> the open ask's line, for a client that comes back
        self.ask_times = {}  # request_id -> when that ask opened
        self.asked_at = None  # when the oldest open ask opened
        self.ask_timed_out = False  # the host interrupted the open asks' turn
        self.waiting = {}  # request_id -> the change (set_option's waiter) waiting for claude's answer
        self.changing = None  # the change in flight: one at a time
        self.listed_ids = {}  # the models its claude's list has a row for (listed_ids)
        self.level = options.get("effort", "default")  # the effort in force: the start's, or the one set since
        # A new session started with no model named: its first init line
        # says what Default runs on (watch). The later ones do not: after
        # a set they name the model set, and a session that has run for
        # days would say again, at each turn, what Default ran on when it
        # started. A resumed one keeps its conversation's model, so it
        # says nothing of that (Host.start).
        self.says_default = options.get("model") == "default"
        self.applied_asks = set()  # the request ids of its get_settings (ask_applied)

    def prompt(self, text):
        self.in_turn = True
        return self.write({"type": "user", "message": {"role": "user", "content": text}, "parent_tool_use_id": None})

    def state(self):
        with self.lock:
            asks = bool(self.pending)
        return "asks" if asks else "working" if self.in_turn else "following"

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
        request = control_of(option, name)
        if option == "model" and name == "default":
            # Claude Code's own set_model "default" runs the account's
            # default model. A start with no --model runs what the reader's
            # settings name, and that is what the panel calls Default: so
            # the host sends the model the row Default shows
            # (Host.default_sends).
            request["model"] = self.host.default_sends()
        if option == "effort" and name == "default" and self.options["effort"] != "default":
            # Claude Code's null effortLevel falls back to the start's
            # --effort, which is not the level the model runs at with none
            # named, the one slk's row says Default beside. So for a
            # session started with a level the host names the model's own
            # (Host.level_of): what a session said, else the host's table,
            # which can be stale, for this session only. With none known
            # it sends the null, and says the start's level is in force.
            own = self.host.level_of(self.options["model"])
            if own is not None:
                request, waiter["sent"] = control_of(option, own), own
        if not self.control(request, waiter):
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
                took = waiter.get("sent") or self.options["effort"]
            given = resp.get("response")
            field = {"mode": "mode", "model": "model"}.get(option)
            if field and isinstance(given, dict) and isinstance(given.get(field), str) and SAID_RE.match(given[field]):
                took = given[field]
            event = {"options": {option: took}, "names": {option: took if set_error(option, took) is None else name}}
            if option == "model":
                self.options = dict(self.options, model=name)
            if option == "effort":
                self.level = took
            if waiter["late"]:
                event["late"] = {option: name}
            self.host.emit(self.key, event)
        elif waiter["late"]:
            self.host.emit(self.key, {"option_refused": {"option": option, "error": str(resp.get("error"))[:300]}})
        waiter["answer"] = resp
        waiter["done"].set()

    def take(self, raw):
        try:
            obj = json.loads(raw)
        except ValueError:
            obj = None
        if not isinstance(obj, dict):
            self.host.emit(self.key, {"text": raw.decode("utf-8", "replace")})
            return
        if self.watch(obj):
            # Claude's answer to the host's own question (ask_applied) is
            # the reader's merged Claude Code settings, which can hold his
            # environment's values: the host read the one level it asked
            # for (applied), and the line reaches no slk and no replay.
            return
        # A stream_event is a piece of a message claude is still writing:
        # it goes to the slks attached and is not kept. The message's
        # whole lines follow and are, so a long reply's hundreds of
        # pieces push nothing out of what a slk that comes back is given.
        self.host.emit(self.key, {"line": obj}, kept=obj.get("type") != "stream_event")

    def watch(self, obj):
        """Reads claude's line for what the host itself keeps. True says
        the line is the host's alone and goes no further (take)."""
        kind = obj.get("type")
        if kind == "result":
            self.in_turn = False
        elif kind == "system" and obj.get("subtype") == "init" and self.says_default:
            self.says_default = False
            ran = model_id(obj.get("model"))
            if ran in self.listed_ids:
                self.host.default_runs(self.key, obj.get("model"), {"id": ran, "fast": self.listed_ids[ran]})
        elif kind == "control_request":
            req = obj.get("request") if isinstance(obj.get("request"), dict) else {}
            rid = obj.get("request_id")
            if not isinstance(rid, str):
                return
            if req.get("subtype") == "can_use_tool":
                with self.lock:
                    self.pending[rid] = req.get("input") if isinstance(req.get("input"), dict) else {}
                    self.ask_lines[rid] = obj
                    self.ask_times[rid] = time.time()
                    self.asked_at = min(self.ask_times.values())
            else:
                self.write({"type": "control_response", "response": {
                    "subtype": "error", "request_id": rid,
                    "error": "slk's claude host does not answer %s" % req.get("subtype")}})
        elif kind == "control_cancel_request":
            with self.lock:
                self.pending.pop(obj.get("request_id"), None)
                self.ask_closed(obj.get("request_id"))
        elif kind == "control_response":
            resp = obj.get("response") if isinstance(obj.get("response"), dict) else {}
            with self.lock:
                waiter = self.waiting.pop(resp.get("request_id"), None) if isinstance(resp.get("request_id"), str) else None
                if waiter is not None and waiter is self.changing:
                    self.changing = None
                if waiter is not None:
                    self.took(waiter, resp)
                asked = resp.get("request_id") in self.applied_asks if isinstance(resp.get("request_id"), str) else False
                self.applied_asks.discard(resp.get("request_id") if asked else None)
            if asked:
                self.applied(resp)
            elif waiter is not None and resp.get("subtype") == "success" and waiter["option"] in ("model", "effort"):
                # Another model, or no level named again: what applies now.
                self.ask_applied()
            # The answer to initialize is the one that lists models.
            models = resp["response"].get("models") if isinstance(resp.get("response"), dict) else None
            listed = listed_models(models)
            if resp.get("subtype") == "success" and listed:
                self.listed_ids = listed_ids(models)
                self.host.listed(self.key, listed)
            return asked

    def ask_applied(self):
        """Asks claude what its next message runs with (get_settings'
        applied: the model and the effort after the reader's settings, the
        organization's and the model's own default), while no effort is
        named: the level it answers is then the one this model runs at
        with none named, which no list of Claude Code's says and no table
        of the host's could (it differs by model, by setting and by
        organization). Asked at the start and after each change of the
        model or the effort; with a level named it is not asked, since the
        answer would be that level."""
        if self.level != "default":
            return
        with self.lock:
            self.next_request += 1
            rid = "slk-%d" % self.next_request
            self.applied_asks.add(rid)
        self.write({"type": "control_request", "request_id": rid, "request": {"subtype": "get_settings"}})

    def applied(self, resp):
        """Takes claude's answer to ask_applied: the model's id and a level
        of the host's own table, or nothing (a Claude Code from before
        applied answers without it). A level named since the question is
        the one the answer says, not the model's own: then nothing is
        kept."""
        if self.level != "default":
            return
        given = resp.get("response") if resp.get("subtype") == "success" else None
        said = given.get("applied") if isinstance(given, dict) else None
        if not isinstance(said, dict):
            return
        model, level = model_id(said.get("model")), said.get("effort")
        if model and isinstance(level, str) and level != "default" and level in EFFORTS:
            self.host.runs_at(self.key, model, level)

    def take_stderr(self, raw):
        line = raw.decode("utf-8", "replace")
        if line.strip() and line.strip() not in DENIED_WARNINGS:
            self.stderr.append(line[:STDERR_LINE_MAX])

    def ask_closed(self, request_id):
        """Forgets a closed ask's line (the caller holds the lock)."""
        self.ask_lines.pop(request_id, None)
        self.ask_times.pop(request_id, None)
        self.asked_at = min(self.ask_times.values()) if self.ask_times else None
        if not self.pending:
            self.ask_timed_out = False

    def answer(self, request_id, allow, text):
        with self.lock:
            if request_id not in self.pending:
                return "no open permission ask %s" % request_id
            given = self.pending.pop(request_id)
            self.ask_closed(request_id)
        if allow:
            result = {"behavior": "allow", "updatedInput": given}
        else:
            result = {"behavior": "deny", "message": text or "The reader denied this."}
        ok = self.write({"type": "control_response", "response": {
            "subtype": "success", "request_id": request_id, "response": result}})
        if not ok:
            return "the session's input is closed"
        # Every client closes the ask: one slk answered it.
        self.host.emit(self.key, {"answered": {"request_id": request_id, "allow": allow, "text": "" if allow else text}})
        return None

    def stop(self, by_host=False, by_request=False):
        with self.end_lock:
            # A stop that comes once claude's process is gone stops
            # nothing: the end stays what it was.
            if self.stopping or self.gone.is_set():
                return
            self.stopping = True
            self.by_host, self.by_request = by_host, by_host and by_request
        threading.Thread(target=self.stop_steps, daemon=True).start()

    def stop_steps(self):
        self.control({"subtype": "interrupt"})
        with self.lock:
            try:
                self.proc.stdin.close()
            except OSError:
                pass
        # Once claude's process is gone, wait ends what it left.
        if self.gone.wait(STOP_TERM_AFTER):
            return
        self.signal(signal.SIGTERM)
        if self.gone.wait(STOP_KILL_AFTER - STOP_TERM_AFTER):
            return
        self.signal(signal.SIGKILL)

    def signal(self, sig):
        """Signals claude's process group, while claude's process is not
        reaped: until then the group's id is given to no other process
        (exited); after, it may be another's, and nothing is sent."""
        with self.end_lock:
            if self.reaped:
                return
            try:
                os.killpg(self.proc.pid, sig)
            except OSError:
                pass

    def wait(self, out, err):
        """Ends the session once claude's process is gone. The end is the
        process's, not its output's: a process claude started can hold
        that output open long after claude died. Every line written to
        the output until what claude left in its group was ended goes out
        before the exit, however slowly the clients read."""
        try:
            exited(self.proc.pid)
        except OSError as e:
            # The watch could not be set (the host has no descriptor left,
            # say): wait as a host without it would, which reaps claude,
            # so nothing is signalled after and what claude left in its
            # group runs on as a process outside it would.
            log("no watch on claude's exit, its group is not ended:", self.key, self.proc.pid, e)
            self.proc.wait()
            with self.end_lock:
                self.reaped = True
        with self.end_lock:
            self.gone.set()
            stopped, by_host, by_request = self.stopping, self.by_host, self.by_request
        # What claude left in its process group (a shell, a server that
        # saves as it shuts down) may be writing its last: it has until
        # the output closes, OUTPUT_WAIT at most, and is ended then.
        until = time.time() + OUTPUT_WAIT
        for o in (out, err):
            o.closed.wait(max(0.0, until - time.time()))
        self.signal(signal.SIGKILL)
        with self.end_lock:
            code = self.proc.wait()
            self.reaped = True
        # Where the output then stays open, a process outside the group
        # holds it (one claude started in a session of its own, which the
        # host never signals): it runs on, the exit says so (output_held),
        # and the host reads on for it (Host.read_on).
        held = left_open((out, err))
        self.host.read_on([o for o in (out, err) if o.drop])
        sig = -code if code < 0 else None
        if by_request:
            reason = "the claude host was stopped"
        elif by_host:
            reason = "the claude host stopped"
        elif stopped:
            reason = "stopped"
        elif sig:
            reason = "killed by signal %d" % sig
        else:
            reason = "exited with code %d" % code
        self.host.ended(self, {"code": None if sig else code, "signal": sig, "by_stop": stopped and not by_host,
                               "by_host": by_host, "by_request": by_request, "reason": reason,
                               "stderr": list(self.stderr), "output_held": held})
        self.ended.set()
        with self.lock:
            try:
                self.proc.stdin.close()
            except OSError:
                pass
            waiting, self.waiting = list(self.waiting.values()), {}
            self.changing = None
        for w in waiting:
            w["done"].set()


class Host:
    def __init__(self, claude, secret, folder, chrome_manifest=CHROME_MANIFEST):
        self.claude = claude
        self.chrome_manifest = chrome_manifest
        self.secret = secret.encode()
        self.children_path = os.path.join(folder, "children.json")
        self.children_lock = threading.Lock()  # one write of children.json at a time
        self.stopped_path = os.path.join(folder, "stopped.json")
        self.stopped = self.read_stopped()  # key -> session id: what an asked stop ended
        self.asked = False  # the shutdown request asked this host to stop
        self.models_path = os.path.join(folder, "models.json")
        self.models = self.read_models()  # what its sessions' claudes said of the aliases (listed)
        # The model a session started with no model named last said it runs
        # on, as its init line said it (default_runs): what a set to
        # Default sends a running session.
        self.default_runs_path = os.path.join(folder, "default-runs-on.json")
        self.default_runs_on = self.read_default_runs()
        self.efforts_path = os.path.join(folder, "efforts.json")
        self.efforts = self.read_efforts()  # model id -> the level it runs at with none named (runs_at)
        self.lock = threading.Lock()
        # send_lock keeps the events' order on every connection: each event
        # goes out in the order it was counted, and a welcome's replay goes
        # out whole before the next live event. Taken before lock, never
        # inside it; a session's own lock may be held around it.
        self.send_lock = threading.Lock()
        self.sessions = {}
        self.clients = []
        self.seq = 0
        self.shutting = threading.Event()
        self.done = threading.Event()  # the shutdown op asked the host to exit
        self.idle_since = time.time()  # no session and no client since then; None while either
        self.alone_since = time.time()  # no client since then; None while one is attached
        self.host_id = secrets.token_hex(4)
        self.buffers = {}  # key -> Buffer, of each session running or ended within ENDED_KEEP
        self.held = []  # the outputs of ended sessions the host reads on, oldest first (read_on)
        self.ask_wait = ASK_WAIT
        self.ended_keep = ENDED_KEEP
        self.send_wait = SEND_WAIT
        self.send_buffer = SEND_BUFFER

    def attach(self, client):
        """client gets events from now on (the caller holds the lock)."""
        if client not in self.clients:
            self.clients.append(client)
        self.alone_since = None

    def detach(self, client):
        """client gets no more events (the caller holds the lock)."""
        if client in self.clients:
            self.clients.remove(client)
        if not self.clients and self.alone_since is None:
            self.alone_since = time.time()

    def tick(self, now):
        """Once a second: interrupts a turn whose ask nobody answered for
        ask_wait while no client was attached (claude withdraws the ask),
        and lets go of ended sessions' buffers after ended_keep."""
        with self.lock:
            alone = self.alone_since
            for k in [k for k, b in self.buffers.items() if b.ended_at is not None and now - b.ended_at >= self.ended_keep]:
                del self.buffers[k]
            sessions = list(self.sessions.values())
        if alone is None:
            return
        for s in sessions:
            with s.lock:
                due = s.asked_at is not None and not s.ask_timed_out and now - max(alone, s.asked_at) >= self.ask_wait
                if due:
                    s.ask_timed_out = True
            if due:
                log("ask unanswered, interrupt", s.key, s.sid)
                s.control({"subtype": "interrupt"})
                self.emit(s.key, {"note": "Interrupted: nobody answered for %d min while slk was away." % round(self.ask_wait / 60)})

    def welcome(self, client, req):
        """hello: what runs, and each session's events after what the client
        has, then live events, with nothing slipping between."""
        since = req.get("since") if isinstance(req.get("since"), dict) else {}
        # The open asks first, under each session's lock alone: a session's
        # reader emits while holding it. An ask that opens or closes after
        # this comes in the replay or live, as its line.
        with self.lock:
            running = list(self.sessions.values())
        live = {}
        for s in running:
            with s.lock:
                live[s.key] = (s, s.in_turn, list(s.ask_lines.values()))
        with self.send_lock:
            with self.lock:
                sessions, replay = [], []
                for key, b in self.buffers.items():
                    entry = dict(b.info, key=key, run=b.run, n=b.n)
                    s = self.sessions.get(key)
                    if s is not None:
                        snap = live.get(key)
                        in_turn, asks = (snap[1], snap[2]) if snap and snap[0] is s else (s.in_turn, [])
                        entry.update(in_turn=in_turn, asks=asks)
                    else:
                        entry["exit"] = b.exit
                    given = since.get(key)
                    n = given.get("n") if isinstance(given, dict) and given.get("run") == b.run else 0
                    events, lost = b.after(n if isinstance(n, int) and n >= 0 else 0)
                    if lost:
                        entry["lost"] = lost
                    sessions.append(entry)
                    replay += events
                head = {"reply": req.get("id"), "ok": True, "protocol": PROTOCOL, "host_id": self.host_id, "code": CODE,
                        "stale": stale(), "sessions": sessions, "models": self.models_said(),
                        "stopped": [{"key": k, "session_id": sid} for k, sid in sorted(self.stopped.items())]}
                self.attach(client)
            # Out of the host's lock: a slow reader holds back only the sends.
            client.send((json.dumps(head, separators=(",", ":")) + "\n").encode() + b"".join(replay))

    def exit_if_stale(self):
        """Decides the stale host's exit: no session runs and host.py changed
        on disk. Decided, and shutting set, under the lock start checks it
        under, so no start is taken by a host that then exits."""
        with self.lock:
            if self.sessions or not stale():
                return False
            self.shutting.set()
            return True

    def idle_for(self, now):
        with self.lock:
            if self.sessions or self.clients:
                self.idle_since = None
                return 0.0
            if self.idle_since is None:
                self.idle_since = now
            return now - self.idle_since

    def write_children(self):
        """Keeps children.json: the claude processes this host runs."""
        with self.children_lock:
            with self.lock:
                rows = [{"pid": s.proc.pid, "started": s.started, "key": s.key, "session_id": s.sid}
                        for s in self.sessions.values() if s.proc is not None]
            tmp = self.children_path + ".tmp"
            try:
                with open(tmp, "w") as f:
                    json.dump(rows, f)
                os.replace(tmp, self.children_path)
            except OSError as e:
                log("children.json not written:", e)

    def read_stopped(self):
        """What a stop that was asked for ended, as the last host kept it."""
        try:
            with open(self.stopped_path) as f:
                kept = json.load(f)
        except (OSError, ValueError):
            return {}
        if not isinstance(kept, dict):
            return {}
        return {k: sid for k, sid in kept.items() if isinstance(k, str) and isinstance(sid, str)}

    def write_stopped(self):
        """Keeps stopped.json. Called with the host's lock held, or at the
        host's end."""
        tmp = self.stopped_path + ".tmp"
        try:
            with open(tmp, "w") as f:
                json.dump(self.stopped, f)
            os.replace(tmp, self.stopped_path)
        except OSError as e:
            log("stopped.json not written:", e)

    def read_models(self):
        try:
            with open(self.models_path) as f:
                kept = json.load(f)
        except (OSError, ValueError):
            return {}
        if not isinstance(kept, dict):
            return {}
        return checked_models((alias, m.get("id"), m.get("fast")) for alias, m in kept.items() if isinstance(m, dict))

    def listed(self, key, said, ran_default=False):
        """Keeps what key's claude said of the aliases over what was kept,
        and tells every slk. Of default it keeps a list's word only while
        it has none; a session that ran on default has the last
        (ran_default)."""
        with self.lock:
            models = dict(self.models)
            models.update((alias, m) for alias, m in said.items() if alias != "default" or ran_default or alias not in models)
            if models != self.models:
                self.models = models
                tmp = self.models_path + ".tmp"
                try:
                    with open(tmp, "w") as f:
                        json.dump(models, f)
                    os.replace(tmp, self.models_path)
                except OSError as e:
                    log("models.json not written:", e)
        self.emit(key, {"models": self.models_said()}, kept=False)

    def read_default_runs(self):
        try:
            with open(self.default_runs_path) as f:
                kept = json.load(f)
        except (OSError, ValueError):
            return None
        return kept if isinstance(kept, str) and RAN_MODEL_RE.fullmatch(kept) else None

    def default_runs(self, key, model, row):
        """Keeps what key's session, started with no model named, said it
        runs on, when that is an id (with at most the context suffix):
        the row Default shows (row, in models) and the words a set to
        Default sends (default_runs_on), both from the one init line."""
        if not isinstance(model, str) or not RAN_MODEL_RE.fullmatch(model):
            return
        self.listed(key, {"default": row}, ran_default=True)
        with self.lock:
            if self.default_runs_on == model:
                return
            self.default_runs_on = model
            tmp = self.default_runs_path + ".tmp"
            try:
                with open(tmp, "w") as f:
                    json.dump(model, f)
                os.replace(tmp, self.default_runs_path)
            except OSError as e:
                log("default-runs-on.json not written:", e)

    def default_sends(self):
        """What a set to Default sends claude: the model the row Default
        shows, in the words a session started with none named said it
        (with its context suffix) when those name that model, else its
        id; the word default while no row says what Default is. So the
        row never names one model while the set sends another."""
        shown, kept = (self.models.get("default") or {}).get("id"), self.default_runs_on
        if kept and (shown is None or model_id(kept) == shown):
            return kept
        return shown or "default"

    def level_of(self, alias):
        """The level alias's model runs at with none named, as models_said
        gives it to slk; None when neither a session nor the table says."""
        return self.models_said().get(alias, {}).get("effort")

    def read_efforts(self):
        try:
            with open(self.efforts_path) as f:
                kept = json.load(f)
        except (OSError, ValueError):
            return {}
        if not isinstance(kept, dict):
            return {}
        return {m: l for m, l in kept.items() if model_id(m) == m and isinstance(l, str) and l != "default" and l in EFFORTS}

    def models_said(self):
        """The aliases as the host gives them to slk: what the lists said,
        each with the level its model runs at with none named (effort):
        what a session said (efforts), else the host's own table
        (SEED_EFFORTS), else none. It takes no lock (a welcome names them
        while holding the host's): each of the two is replaced whole,
        never changed in place."""
        models, efforts = self.models, {**SEED_EFFORTS, **self.efforts}
        return {alias: dict(m, effort=efforts[m["id"]]) if m["id"] in efforts else m for alias, m in models.items()}

    def runs_at(self, key, model, level):
        """Keeps the level model runs at with none named, as key's claude
        said it (Session.applied), and tells every slk when it is new."""
        with self.lock:
            if self.efforts.get(model) == level:
                return
            self.efforts = dict(self.efforts, **{model: level})
            tmp = self.efforts_path + ".tmp"
            try:
                with open(tmp, "w") as f:
                    json.dump(self.efforts, f)
                os.replace(tmp, self.efforts_path)
            except OSError as e:
                log("efforts.json not written:", e)
        self.emit(key, {"models": self.models_said()}, kept=False)

    def reap_children(self):
        """Ends the claude processes a host before this one left running (it
        was killed): each listed pid whose start time still matches, its
        process group, TERM then KILL. Never anything else."""
        try:
            with open(self.children_path) as f:
                rows = json.load(f)
        except (OSError, ValueError):
            rows = []
        left = [r for r in rows if isinstance(r, dict) and isinstance(r.get("pid"), int) and r["pid"] > 1
                and isinstance(r.get("started"), str) and r["started"] and started_at(r["pid"]) == r["started"]]
        for sig, wait in ((signal.SIGTERM, STOP_TERM_AFTER), (signal.SIGKILL, 0)):
            # A pid freed since the last pass may be another process's now.
            left = [r for r in left if started_at(r["pid"]) == r["started"]]
            for r in left:
                log("reap", sig, r["pid"], r.get("key"), r.get("session_id"))
                try:
                    os.killpg(r["pid"], sig)
                except OSError:
                    pass
            end = time.time() + wait
            while wait and time.time() < end and any(started_at(r["pid"]) == r["started"] for r in left):
                time.sleep(0.1)
        self.write_children()

    def emit(self, key, event, kept=True):
        """Sends key's event to every slk and keeps it in key's buffer for
        a replay. Not kept: what the host holds for every session (its
        models), which a welcome names as it is now; a replay of an older
        one would put that back; and the pieces of a message still being
        written (Session.take)."""
        with self.send_lock:
            with self.lock:
                self.seq += 1
                event = dict(event, key=key, seq=self.seq)
                if kept:
                    b = self.buffers.get(key)
                    if b is None:
                        b = self.buffers[key] = Buffer({})
                    event = dict(event, n=b.n + 1)
                data = (json.dumps(event, separators=(",", ":")) + "\n").encode()
                if kept:
                    b.add(b.n + 1, data)
                    if "exit" in event:
                        b.exit, b.ended_at = event["exit"], time.time()
                    if "names" in event:  # a welcome names what the session runs with now
                        b.info["options"] = dict(b.info.get("options") or {}, **event["names"])
                clients = list(self.clients)
            for c in clients:
                c.send(data)

    def read_on(self, outputs):
        """outputs, which their session's end left open, are read on for
        the processes that hold them: HELD_MAX at most. One more lets go
        of the oldest: the host closes its end and signals nothing, and
        the holder's next write to it then ends the holder, as it would
        have with no host."""
        with self.lock:
            self.held = [o for o in self.held if not o.closed.is_set()] + outputs
            over, self.held = self.held[:-HELD_MAX], self.held[-HELD_MAX:]
        for o in over:
            o.shut = True

    def ended(self, session, exit_info):
        log("exit", session.key, session.sid, session.proc.pid, exit_info["reason"])
        # Its exit goes in its own buffer before a start for the key can
        # make a new one.
        self.emit(session.key, {"exit": exit_info})
        with self.lock:
            if self.sessions.get(session.key) is session:
                del self.sessions[session.key]
        self.write_children()

    def status(self):
        with self.lock:
            sessions = list(self.sessions.values())
            clients = len(self.clients)
        # clients: the slks attached (a probe's connection is none).
        return {"protocol": PROTOCOL, "code": CODE, "pid": os.getpid(), "claude": self.claude, "clients": clients, "sessions": [
            {"key": s.key, "session_id": s.sid, "pid": s.proc.pid if s.proc else None,
             "since": int(s.since), "state": s.state()} for s in sessions]}

    def handle(self, client, req):
        op = req.get("op")
        key = req.get("key")
        if op not in ("start", "send", "interrupt", "answer", "set", "stop"):
            return "unknown op %r" % op
        if not isinstance(key, str) or not KEY_RE.fullmatch(key):
            return "bad key"
        if op == "start":
            return self.start(key, req)
        with self.lock:
            s = self.sessions.get(key)
        if s is None:
            return "no session for %s" % key
        if s.proc is None:
            return "the session is starting"
        if s.gone.is_set():
            # Claude's process is gone and the session's exit is on its
            # way: nothing would read a message, and a stop stops nothing.
            return None if op == "stop" else "the session ended"
        if op == "send":
            text = req.get("text")
            if not isinstance(text, str) or not text.strip():
                return "nothing to send"
            if not s.prompt(text):
                return "the session's input is closed"
            self.emit(key, {"prompt": {"text": text}})  # every client shows it
            return None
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
                return "where a session runs, Chrome and the speed apply when a session starts"
            bad = set_error(req.get("option"), req.get("value"))
            return bad or s.set_option(req["option"], req["value"])
        log("stop", key, s.sid)
        s.stop()
        return None

    def start(self, key, req):
        argv, folder, first = req.get("argv"), req.get("folder"), req.get("first_message")
        sid, resume = req.get("session_id"), req.get("resume")
        if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
            return "argv must be a list of words"
        if argv[0] != "claude":
            return "the host starts only claude, not %r" % argv[0]
        bad = command_error(argv)
        if bad:
            return bad
        if not isinstance(folder, str) or not os.path.isabs(folder) or not os.path.isdir(folder):
            return "the folder %r does not exist" % folder
        if resume is not None:
            if sid is not None or not isinstance(resume, str) or not SESSION_ID_RE.fullmatch(resume):
                return "the host resumes only a session id slk made"
            if first is not None and (not isinstance(first, str) or not first.strip()):
                return "no first message"
        elif not isinstance(first, str) or not first.strip():
            return "no first message"
        if sid is not None and (not isinstance(sid, str) or not SESSION_ID_RE.fullmatch(sid)):
            return "the host takes only a session id slk made"
        options, bad = start_options(req.get("options"))
        if bad:
            return bad
        if options["chrome"] == "on" and not self.chrome_available():
            return "Claude in Chrome is not set up on this Mac (no extension host at %s)" % self.chrome_manifest
        worktree = req.get("worktree")
        bad = worktree_error(options, worktree)
        if bad:
            return bad
        cwd = folder
        if resume is not None:
            # The session the key runs first: its claude is a running
            # Claude Code that has the session, so resume_error would call
            # it another process, and slk takes a session up on "already
            # runs" where it shows that sentence as a refusal. Another
            # session than the key's is answered by what holds for it.
            with self.lock:
                s = self.sessions.get(key)
                if s is not None and s.sid == resume:
                    return "a session already runs for %s" % key
            bad = resume_error(claude_config_dir(), resume)
            if bad:
                return bad
            if WHERES[options["where"]]:
                cwd = os.path.join(folder, ".claude", "worktrees", worktree)
                if not os.path.isdir(cwd):
                    return "The worktree %s is gone, so it was not continued" % worktree
        with self.lock:  # with the stale exit's decision (exit_if_stale)
            if self.shutting.is_set():
                return "the host is stopping"
            if key in self.sessions:
                return "a session already runs for %s" % key
            if len(self.sessions) >= MAX_SESSIONS:
                return "%d sessions run already; stop one first." % MAX_SESSIONS
            s = Session(self, key, options, resume or sid)
            s.says_default = s.says_default and resume is None
            self.sessions[key] = s
            self.buffers[key] = Buffer({"session_id": s.sid, "folder": folder, "worktree": worktree,
                                        "options": options, "started_at": int(s.since)})
        # Nothing of slk's own (its role, its config, a key it holds) and
        # not CLAUDECODE, so claude does not think it runs nested.
        env = {k: v for k, v in os.environ.items() if k != "CLAUDECODE" and not k.startswith("SLK_")}
        try:
            # The fixed flags first: a configured flag that takes a value,
            # last in its words, then has nothing of the host's to take.
            ids = ["--resume", resume] if resume is not None else ["--session-id", sid] if sid is not None else []
            s.proc = subprocess.Popen([self.claude] + option_flags(options, worktree, resume) + ids + argv[1:], cwd=cwd, env=env,
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                      start_new_session=True)
        except OSError as e:
            with self.lock:
                del self.sessions[key]
            reason = "could not start: %s" % (e.strerror or e)
            self.emit(key, {"exit": {"code": None, "signal": None, "by_stop": False, "reason": reason,
                                     "stderr": []}})
            return reason
        s.started = started_at(s.proc.pid)
        self.write_children()
        # A session runs for the key again: the asked stop is over for it.
        with self.lock:
            if self.stopped.pop(key, None) is not None:
                self.write_stopped()
        log("resume" if resume else "start", key, s.sid, s.proc.pid)
        with self.lock:
            run = self.buffers[key].run
        self.emit(key, {"started": {"folder": folder, "options": options, "worktree": worktree, "session_id": s.sid,
                                    "run": run}})
        out, err = Output(s.proc.stdout, s.take), Output(s.proc.stderr, s.take_stderr)
        for o in (out, err):
            threading.Thread(target=o.read, daemon=True).start()
        threading.Thread(target=s.wait, args=(out, err), daemon=True).start()
        s.control({"subtype": "initialize"})
        s.ask_applied()
        # A resume with no message waits for the reader's prompt.
        if first is not None and s.prompt(first):
            self.emit(key, {"prompt": {"text": first}})
        return None

    def serve(self, conn):
        client = Client(conn, self.send_wait, self.send_buffer)
        conn.settimeout(SECRET_WAIT)
        f = conn.makefile("rb")
        try:
            if peer_uid(conn) != os.getuid():
                raise ValueError("another user")
            first = f.readline(4096)
            hello = json.loads(first)
            given = hello.get("secret", "") if isinstance(hello, dict) else ""
            if not isinstance(given, str) or not hmac.compare_digest(given.encode(), self.secret):
                raise ValueError("bad secret")
        except (OSError, ValueError, RecursionError, struct.error):
            conn.close()
            return
        conn.settimeout(None)
        live = False
        try:
            while True:
                raw = f.readline(LINE_MAX)
                if not raw:
                    break
                try:
                    req = json.loads(raw)
                except (ValueError, RecursionError):
                    continue
                if not isinstance(req, dict):
                    continue
                # Events reach a client from its first request on, but for
                # a probe's (about, status, shutdown); hello, also again on
                # a live connection, comes back with what it missed.
                op = req.get("op")
                if op == "hello":
                    live = True
                    self.welcome(client, req)
                    continue
                if not live and op not in ("about", "status", "shutdown"):
                    live = True
                    with self.lock:
                        self.attach(client)
                # A set waits for claude's answer: the requests after it
                # (a stop) do not wait behind it.
                if req.get("op") == "set":
                    threading.Thread(target=self.reply, args=(client, req), daemon=True).start()
                else:
                    self.reply(client, req)
        except OSError:
            pass
        finally:
            # A client leaving stops nothing: its sessions run on.
            with self.lock:
                self.detach(client)
            client.close()

    def chrome_available(self):
        return os.path.isfile(self.chrome_manifest)

    def reply(self, client, req):
        op = req.get("op")
        # about: what this Mac offers, which slk cannot see from docker.
        # status: what runs, for tools/claude-host.sh and a bridge.
        if op in ("about", "status"):
            given = {"chrome": self.chrome_available(), "models": self.models_said()} if op == "about" else self.status()
            client.send((json.dumps(dict(given, reply=req.get("id"), ok=True), separators=(",", ":")) + "\n").encode())
            return
        if op == "shutdown":
            log("shutdown asked")
            self.asked = True
            client.send((json.dumps({"reply": req.get("id"), "ok": True}, separators=(",", ":")) + "\n").encode())
            self.done.set()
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
            # A stop that was asked for is kept, for the host that starts
            # next: slk continues none of these by itself.
            if self.asked:
                self.stopped.update({s.key: s.sid for s in sessions if s.sid})
                self.write_stopped()
        for s in sessions:
            s.stop(by_host=True, by_request=self.asked)
        for s in sessions:
            s.ended.wait(STOP_KILL_AFTER + 2 * OUTPUT_WAIT + 1)
        with self.lock:
            clients = list(self.clients)
        for c in clients:
            c.close()


class Client:
    def __init__(self, conn, send_wait=SEND_WAIT, send_buffer=SEND_BUFFER):
        self.conn = conn
        self.lock = threading.Lock()
        self.dead = False
        self.send_wait = send_wait
        try:
            conn.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, send_buffer)
        except OSError:
            pass  # the system's own size, then
        # A send that waits send_wait for the client to read fails: the
        # client is dropped (send), and nothing waits behind it.
        sec = int(send_wait)
        try:
            conn.setsockopt(socket.SOL_SOCKET, socket.SO_SNDTIMEO, struct.pack("ll", sec, int((send_wait - sec) * 1e6)))
        except OSError:
            pass

    def send(self, data):
        with self.lock:
            if self.dead:
                return
            try:
                self.conn.sendall(data)
            except OSError as e:
                if isinstance(e, BlockingIOError) or e.errno in (11, 35):  # EAGAIN: it read nothing for send_wait
                    log("client dropped: it read nothing for %g s" % self.send_wait)
                self.dead = True
                self.close()

    def close(self):
        try:
            self.conn.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        self.conn.close()


def serve(a):
    """Runs the host in folder a.dir until it idles out, the shutdown op,
    or a signal. A second host for the folder finds the lock held and
    exits at once."""
    # A file: a folder's x bit lets it be entered, so it passes X_OK too.
    if not (os.path.isabs(a.claude) and os.path.isfile(a.claude) and os.access(a.claude, os.X_OK)):
        sys.exit("claude-host: %s is not an executable" % a.claude)
    os.makedirs(a.dir, mode=0o700, exist_ok=True)
    os.chmod(a.dir, 0o700)
    lock = open(os.path.join(a.dir, "host.lock"), "a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return  # another host runs for this folder
    sock = os.path.join(a.dir, "host.sock")
    secret = secrets.token_hex(32)
    old = os.umask(0o177)
    try:
        path = os.path.join(a.dir, "secret")
        with open(path + ".tmp", "w") as f:
            f.write(secret)
        os.replace(path + ".tmp", path)
        try:
            os.unlink(sock)  # a killed host's: the lock says none listens
        except OSError:
            pass
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(sock)
    finally:
        os.umask(old)
    os.chmod(sock, 0o600)
    host = Host(a.claude, secret, a.dir, a.chrome_manifest)
    host.ask_wait, host.ended_keep, host.send_wait, host.send_buffer = a.ask_wait, a.ended_keep, a.send_wait, a.send_buffer
    log("host", os.getpid(), "starts, code", CODE)
    server.listen()

    for sig in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(sig, lambda *_: host.done.set())

    def accept():
        while True:
            try:
                conn, _ = server.accept()
            except OSError:
                return
            threading.Thread(target=host.serve, args=(conn,), daemon=True).start()

    # What a killed host left goes before any client can start a session.
    host.reap_children()
    threading.Thread(target=accept, daemon=True).start()
    while not host.done.wait(1.0):
        host.tick(time.time())
        if host.idle_for(time.time()) >= a.idle_exit:
            log("host", os.getpid(), "idle for", a.idle_exit, "s")
            break
        if host.exit_if_stale():
            log("host", os.getpid(), "runs older code and no session: exits for the new")
            break
    host.shutdown()
    server.close()
    try:
        os.unlink(sock)
    except OSError:
        pass
    log("host", os.getpid(), "exits")


def dial(folder, timeout=5.0):
    """A connection to the host of folder, its secret sent; raises OSError
    when none answers there."""
    try:
        with open(os.path.join(folder, "secret")) as f:
            secret = f.read().strip()
    except OSError as e:
        raise ConnectionRefusedError(str(e))
    c = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    c.settimeout(timeout)
    try:
        c.connect(os.path.join(folder, "host.sock"))
        c.sendall((json.dumps({"secret": secret}) + "\n").encode())
    except OSError:
        c.close()
        raise
    return c


def ask(folder, op, timeout=5.0):
    """op's reply from the host of folder (status, shutdown); OSError when
    none answers there. timeout is for the whole answer: something at the
    socket that keeps sending lines and never the reply is given up on."""
    end = time.time() + timeout
    c = dial(folder, timeout)
    try:
        c.sendall((json.dumps({"op": op, "id": 1}) + "\n").encode())
        buf = b""
        while True:
            raw, newline, rest = buf.partition(b"\n")
            if newline:
                buf = rest
                got = json.loads(raw)
                if isinstance(got, dict) and got.get("reply") == 1:
                    return got
                continue
            left = end - time.time()
            if left <= 0 or len(buf) > LINE_MAX:
                raise TimeoutError("the host did not answer")
            c.settimeout(left)
            more = c.recv(65536)
            if not more:
                raise ConnectionResetError("the host closed the connection")
            buf += more
    finally:
        c.close()


def attached(st):
    """How many slks are attached to the host of status st, in words; ''
    for a host whose code does not say."""
    n = st.get("clients")
    if n is None:
        return ""
    return "no slk attached" if not n else "%d slk%s attached" % (n, "" if n == 1 else "s")


def recorded_starts(folder):
    """The start time the host of folder wrote down for each claude as it
    started it, by key and pid (its children.json); {} when it kept none
    that can be read."""
    try:
        with open(os.path.join(folder, "children.json")) as f:
            return {(r["key"], r["pid"]): r["started"] for r in json.load(f) if isinstance(r["started"], str)}
    except (OSError, ValueError, TypeError, KeyError):
        return {}


# How long a socket that refuses is asked again: a host that starts has
# its file there an instant before it listens, and a killed one's stays.
LISTEN_WAIT = 2.0


def read_status(folder):
    """(status, answered) of the host of folder: (None, True) when no host
    runs there (it has no secret, or nothing listens at its socket), and
    (None, False) when something listens and gave no status in time (no
    answer, or one that is not a host's status), which is no sign that no
    host runs. Each session of a status also gets started, its process's
    start time as the host recorded it when it started the process ('' with
    no record): the time changes holds the process to. ps now would not
    do: under a pid that another process took, it names that process."""
    end = time.monotonic() + LISTEN_WAIT
    while True:
        try:
            st = ask(folder, "status")
            break
        except (FileNotFoundError, ConnectionRefusedError):
            if time.monotonic() > end or not os.path.exists(os.path.join(folder, "host.sock")):
                return None, True
            time.sleep(0.05)
        except (OSError, ValueError):
            return None, False
    if not is_status(st):
        return None, False
    starts = recorded_starts(folder)
    for x in st["sessions"]:
        x["started"] = starts.get((x["key"], x["pid"]), "")
    return st, True


def is_status(st):
    """Whether st is a host's status as status prints it and changes
    compares it: the host's pid, its slks counted (or not said, by older
    code), and each session's key, pid (None while it starts) and since."""
    def number(v):
        return isinstance(v, (int, float)) and not isinstance(v, bool)

    return (isinstance(st, dict) and number(st.get("pid")) and number(st.get("clients", 0)) and isinstance(st.get("sessions"), list)
            and all(isinstance(x, dict) and isinstance(x.get("key"), str) and "pid" in x and (x["pid"] is None or number(x["pid"]))
                    and number(x.get("since")) and isinstance(x.get("started", ""), str) for x in st["sessions"]))


def usable(st):
    """Whether st, read from a file, is a status changes can compare: None
    (no host ran) or a host's status."""
    return st is None or is_status(st)


# What became of a session between two statuses, and how the line that
# sums them up counts it.
SAME, DEAD, UNCHECKED, RESUMED, REPLACED, GONE, NEW = (
    "same process, untouched", "whose process is gone, though the host still lists it", "whose process could not be checked",
    "lost and resumed", "with a new session in its place", "gone", "new")


def changes(before, after):
    """What became of each session between two statuses of a role's host
    (None: no host ran), a line each and one line that sums them up.

    A session is the same process only when its key runs under the same
    pid since the same second and that process lives now with the start
    time the host recorded as it started it (started): the host lists a
    session for some seconds after its claude ended (Session.wait), with
    a claude that ps then lists as a zombie, which is gone
    (process_start), or one that is reaped, whose pid may by then be
    another process's. Where ps cannot say, or the host kept no start
    to hold the process to, it could not be checked, which is neither.
    Under another pid it was lost; with the same session id a new process
    resumed it, with another id a new session runs in its place. A key
    that is missing is gone, and one that was not there is new."""
    was = {x["key"]: x for x in (before or {}).get("sessions", [])}
    now = {x["key"]: x for x in (after or {}).get("sessions", [])}
    lines, count = [], dict.fromkeys((SAME, DEAD, UNCHECKED, RESUMED, REPLACED, GONE, NEW), 0)
    none = "no process yet"  # a session the host still starts has no pid
    for key, x in was.items():
        y = now.get(key)
        if y is not None and x["pid"] is None and y["since"] == x["since"]:
            x = dict(y)  # it was still starting at the first read: the process it started is this one
        if y is None:
            kind, said = GONE, "gone (it had %s)" % none if x["pid"] is None else "gone (was pid %s)" % x["pid"]
        elif (y["pid"], y["since"]) != (x["pid"], x["since"]):
            kind = RESUMED if x.get("session_id") and x.get("session_id") == y.get("session_id") else REPLACED
            said = "%s (%s, now %s)" % ("lost and resumed" if kind == RESUMED else "a new session in its place",
                                         none if x["pid"] is None else "pid %s" % x["pid"], none if y["pid"] is None else y["pid"])
        elif x["pid"] is None:
            kind, said = UNCHECKED, "its process could not be checked (it has none yet)"
        else:
            lives, recorded = process_start(x["pid"]), x.get("started") or y.get("started")
            if lives == "" or (lives and recorded and lives != recorded):
                kind, said = DEAD, "its process is gone, though the host still lists it (was pid %s)" % x["pid"]
            elif lives and recorded:
                kind, said = SAME, "same process, untouched (pid %s)" % x["pid"]
            else:
                kind, said = UNCHECKED, "its process could not be checked (pid %s)" % x["pid"]
        count[kind] += 1
        lines.append("  %s  %s" % (key, said))
    for key, y in now.items():
        if key not in was:
            count[NEW] += 1
            lines.append("  %s  new (%s)" % (key, none if y["pid"] is None else "pid %s" % y["pid"]))
    said = ["%d %s" % (n, kind) for kind, n in count.items() if n]
    n = len(was)
    total = "%d session%s before" % (n, "" if n == 1 else "s") if n else "No session ran before"
    host = ("no claude host runs now" if after is None else
            "no claude host ran before" if before is None else
            "the host itself is a new process (pid %s, now %s)" % (before["pid"], after["pid"]) if before["pid"] != after["pid"] else
            attached(after))
    lines.append("%s%s%s." % (total, ": " + ", ".join(said) if said else "", "; " + host if host else ""))
    return lines


# changes waits this long for as many slks to be attached as before: the
# slk that restarted dials the host as it starts.
ATTACH_WAIT = 10.0
NO_ANSWER = {"no_answer": True}
NOT_READ_BEFORE = "The sessions could not be read before the restart, so nothing can be said about each one."


def control(cmd, role, folder, as_json=False, before_file=None):
    """tools/claude-host.sh status|changes|stop: what the role's host
    runs (no text), what became of its sessions since an earlier status,
    or stop it and every session it runs."""
    where = "the %s role" % role if role else folder
    st, answered = read_status(folder)
    if cmd == "status" and as_json:
        print(json.dumps(st if answered else NO_ANSWER, separators=(",", ":")))
        return 0
    if cmd == "changes":
        # A file that holds no status it can compare (none was written, the
        # host did not answer then, another shape) is said in a sentence:
        # whoever restarted the app reads this, and it must not look like
        # news about the sessions.
        try:
            with open(before_file) as f:
                before = json.load(f)
        except (OSError, ValueError):
            before = NO_ANSWER
        if not usable(before):
            print(NOT_READ_BEFORE)
            return 0
        end = time.time() + ATTACH_WAIT
        while st is not None and st.get("clients", 0) < (before or {}).get("clients", 0) and time.time() < end:
            time.sleep(0.2)
            st, answered = read_status(folder)
        if not answered:
            print("The claude host did not answer, so nothing can be said about its sessions now.")
            return 0
        print("\n".join(changes(before, st)))
        return 0
    if not answered and cmd == "status":
        print("The claude host for %s did not answer." % where)
        return 0
    if st is None:
        print("No claude host runs for %s." % where)
        return 0
    if cmd == "status":
        print("The claude host for %s runs: pid %d, %d session%s%s%s." % (
            where, st["pid"], len(st["sessions"]), "" if len(st["sessions"]) == 1 else "s",
            ", " + attached(st) if attached(st) else "",
            "" if st.get("code") == CODE else "; it runs older code, and updates once no session runs"))
        for x in st["sessions"]:
            print("  %s  %s  pid %s  since %s  session %s" % (
                x["key"], x.get("state", "-"), x["pid"], time.strftime("%Y-%m-%d %H:%M", time.localtime(x["since"])),
                x.get("session_id") or "-"))
        return 0
    try:
        ask(folder, "shutdown")
    except (OSError, ValueError):
        pass
    end = time.time() + STOP_KILL_AFTER + 5
    while time.time() < end and os.path.exists(os.path.join(folder, "host.sock")):
        time.sleep(0.1)
    if os.path.exists(os.path.join(folder, "host.sock")):
        print("The claude host for %s did not stop in %d s." % (where, STOP_KILL_AFTER + 5))
        return 1
    n = len(st["sessions"])
    print("Stopped the claude host for %s%s." % (where, "" if not n else " and its %d session%s (each stays stopped until you continue it or write to it in its panel)" % (
        n, "" if n == 1 else "s")))
    return 0


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ("status", "changes", "stop"):
        p = argparse.ArgumentParser(prog="tools/claude-host.sh", description="the claude host of an slk role")
        p.add_argument("cmd", choices=("status", "changes", "stop"))
        if sys.argv[1] == "changes":
            p.add_argument("before", help="a file that holds an earlier `status --json`")
        p.add_argument("role", nargs="?", choices=("user", "agent"),
                       help="default: agent in an agent's session (CLAUDECODE set), else user")
        p.add_argument("--json", action="store_true", help="status: the host's own answer on one line, null with no host")
        p.add_argument("--dir", help="the host's folder (tests)")
        a = p.parse_args()
        role = None if a.dir else a.role or ("agent" if os.environ.get("CLAUDECODE") else "user")
        sys.exit(control(a.cmd, role, a.dir or host_dir(role), a.json, getattr(a, "before", None)))
    p = argparse.ArgumentParser(description="slk's claude host for one role")
    p.add_argument("--dir", required=True, help="the host's folder: its lock, secret and socket")
    p.add_argument("--claude", required=True, help="the one executable this host starts")
    p.add_argument("--chrome-manifest", default=CHROME_MANIFEST, help="Claude in Chrome's native messaging host (tests)")
    p.add_argument("--idle-exit", type=float, default=IDLE_EXIT, help="seconds with no session and no client before it exits")
    p.add_argument("--ask-wait", type=float, default=ASK_WAIT, help="seconds an ask waits with no client attached (tests)")
    p.add_argument("--ended-keep", type=float, default=ENDED_KEEP, help="seconds an ended session's events are kept (tests)")
    p.add_argument("--send-wait", type=float, default=SEND_WAIT, help="seconds a client may read nothing before it is dropped (tests)")
    p.add_argument("--send-buffer", type=int, default=SEND_BUFFER, help="bytes the kernel holds for a client that has not read them (tests)")
    serve(p.parse_args())


if __name__ == "__main__":
    main()

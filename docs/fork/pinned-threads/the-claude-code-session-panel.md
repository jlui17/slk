### The Claude Code session panel (P3)

Beside a pinned thread, the page shows one Claude Code session that
follows it: its transcript as it streams, a box to send it a prompt,
its state, and keys to interrupt and stop it. The session runs on the
Mac, where it can act on this computer; slk runs in docker. This
replaces stage 2's herdr pane.

```
page (Chrome) --POST actions, SSE parts--> slk (docker)
slk --TCP, NDJSON--> host-bridge.py relay (Mac, 127.0.0.1)
relay --unix socket--> claude host (Mac) --stdin/stdout stream-json--> claude
```

**The claude host outlives slk.** One host per role
(`tools/claude-host/host.py`) runs every session of the role, in a
fixed folder outside what the backend container mounts:
`~/.cache/slk-sandbox/claude-host-user/`, and for the agent role one
per checkout, `claude-host-agent-<8 hex of the checkout's path>/`, so
builders in different worktrees run their own host.py. A launch's
`host-bridge.py` connects to it, or starts it detached (its own
session, adopted by launchd once the bridge exits) when none answers,
waiting up to 3 s; the folder's `host.lock`, held with `flock` for the
host's life, keeps one host when two launches start one at once. The
launch's end stops nothing there: an `slk gui` restart or
`tools/refresh-sessions.sh` ends no session, and neither does a
dropped connection (before, the host stopped every session when its
last client left, so a Docker network hiccup stopped them all).

**slk takes its sessions up again.** slk connects to the host once it
has read its session records, and says `hello`, naming for each
session what it already has: the run (a new id each time a session
starts or continues) and the count `n` of that run's events it has
seen, from the items it kept in the cache. The host answers with a
welcome naming every session it runs or ended in the last 30 min, then
sends each one's events after that count, then live ones, so nothing
is missed and nothing comes twice (slk also skips any event whose `n`
it has). The one thing a replay does not hold is a piece of a message
claude is still writing (a `stream_event` line, "A reply shows as it is
written"): it goes to the slks attached as it comes, has no `n` and is
not kept, so a slk that was away for the middle of a text gets none of
its pieces and then the text's whole line. The host keeps a session's
last 2,000 events or 8 MB, no piece among them; when
more fell out, the panel says "N lines while slk was away are not
shown." After a restart, a session the welcome names is taken up where
it is (working, waiting for an answer with its ask open, or between
turns); one it does not name is ended or lost ("A session comes back
when its thread is opened" below). A session another slk started on a thread
pinned here is taken up the same way, from the welcome or from its
`started` event. A session of a workspace that was not the active one
at the hello is taken up once the reader switches to it: reading that
workspace's records, slk says hello again when the last welcome named a
session there it has not taken up. A lost connection stops nothing: the
panel foot says "Reconnecting to the claude host…" and slk dials again
every second; after 30 s it shows the sessions it ran as lost and dials
on every 10 s, and a welcome that comes later takes up those the host
still runs and decides about the rest. A Continue the host refuses because the
session already runs (slk showed it stopped while the host ran it)
takes it up instead: the panel shows it as before the press, and slk
says hello again. At every welcome slk stops each running session whose
thread is pinned nowhere and that its cache keeps a record of (the pins
and records read from the cache, after its own writes): an unpin whose
stop did not reach the host, or whose session slk showed stopped. A
session its cache has no record of belongs to another cache (a slk on
another state volume attached to the same host), whose pins this slk
does not know, so it stops none of those
(`TestWelcome_StopsNoSessionOfAnotherCache`). A host whose `host.py` changed on disk since it
started says so in its welcome (`stale`), and the foot says so while a
session runs ("The claude host runs older code; it updates once no
session runs."). What one slk does shows in every other attached to the
host: the host sends every connection a `prompt` event for each prompt
that goes in and an `answered` event for each answered ask, so an ask
answered in the app closes in a pane, and a prompt typed in one shows in
the other (each slk's own shows once, also when slk restarted before
the host's event for it came: a restored panel that ends with a prompt
takes the replay's next prompt event of the same words as that one).
Limits, written down rather than fixed: the host sends `prompt` and
`answered` after writing to claude, so claude's first line after them
can reach another slk first (two items in another order, display
only); a running copy of the same run does not take a welcome's
options, so if the options event itself fell out of the host's kept
events while this slk was reconnecting, its row keeps the old value
until the next options event; and a client that reads slowly but never
stops is not dropped. A connection that reads nothing
for 10 s while events wait for it (a frozen pane, a stalled relay) is
dropped (`SO_SNDTIMEO`) and says hello again for what it missed; before,
one stuck slk held up every session and every other slk. The host asks
the kernel to hold 1 MB for each connection (`SO_SNDBUF`,
`SEND_BUFFER`), so events wait for a connection only once that much of
them is unread: a slk that stalls for a moment costs the others
nothing. The cost is up to 1 MB of kernel memory for each attached slk
that does not read. A unix socket's own 8 kB on macOS is about 22
pieces of a real reply, a second of one ("A reply shows as it is
written": a piece's event is about 374 bytes, and 19 come a second);
1 MB is about 2,800, two and a half minutes. With no slk
attached, the host interrupts a turn whose permission ask has waited
30 min, so a session does not hold an ask forever; slk shows the
host's note ("Interrupted: nobody answered for 30 min while slk was
away."). Rejected: keying the replay by the host's id, since Continue
starts a session's count again; slk reading Claude Code's session file
to fill the gap, as for the kept items above.

The host exits by itself once no session runs and no client is
attached for 60 s, once no session runs and its `host.py` changed on
disk (the clients redial, and the next dial starts the new one), on
SIGTERM (the Mac shutting down or logging out),
and on `tools/claude-host.sh stop [user|agent]`; each way stops every
session the usual way (an interrupt, its input closed, SIGTERM to the
session's process group at 5 s, SIGKILL at 10 s). The tool's stop is
the one stop that was asked for, and the one switch that stops
sessions: each session it ended stays stopped until the reader
continues it or writes to it, where slk continues by itself a turn lost
to a host that died ("A session comes back when its thread is opened").
The host keeps which sessions an asked stop ended in `stopped.json`,
by key, until a session starts for the key again, and the next host
names them in its welcome (`stopped`), for a slk that did not see the
exits. `tools/claude-host.sh status` says what it runs: each
session's thread key, state, pid, start and session id, no text. The
role defaults to agent in an agent's session (`CLAUDECODE` set), else
user. It runs at most 8 sessions ("8 sessions run already; stop one
first."). Its folder keeps `children.json`, each claude it runs with
its pid and the process's start time: a host started after one was
killed ends the process group of each listed pid whose start time
still matches, and nothing else. `host.log` holds lifecycle lines
only (start, resume, stop, exit, key, session id, pid), never message
text or stderr; a launch that starts a host moves a log over 1 MB to
`host.log.1` first.

**A session ends when claude's process does.** The host waits on the
process (`Session.wait`), not on its output: a process claude started
inherits claude's stdout and stderr unless claude gives it others, and
holds them open after claude died. A host that waited for the output
to close kept such a session listed with a dead claude: the panel said
"Working" with no end, or "Following" while the reader's next message
was written to nobody. So the host learns of claude's exit without
reaping it (`exited`), and from then on:

- A message for the session is refused ("the session ended"), and a
  stop stops nothing: the exit keeps the cause it had, where a stop in
  that moment made a kill read "Stopped by you."
- What claude left in its process group has `OUTPUT_WAIT` (2 s) to
  write its last, or less: until the output closes. Then the group gets
  SIGKILL, as at every session's end, and only after that is claude
  reaped. While claude is not reaped its id, which is the group's too,
  is given to no other process, so that signal cannot reach a stranger;
  once it is reaped the host sends the group nothing (`Session.signal`),
  and a stop's later steps (SIGTERM at 5 s, SIGKILL at 10 s) end when
  claude's process is gone. Where the watch on claude's exit cannot be
  set (it takes a descriptor, and the host may have none left), or
  answers with an error other than "already ended", the host waits in
  the way that reaps claude, as it did before this change, and sends the
  group nothing after: what claude left in its group then runs on as a
  process outside it would.
- Every byte written to the output until then goes to slk, however slow
  a client is: each pipe is read by bytes and counted (`Output`), the
  host asks the pipe how many bytes are still in it, and the exit waits
  until that many went out. The time the host spends delivering counts
  toward no limit. (One client that reads slowly holds every client's
  events back, up to 10 s before it is dropped, and so does the replay
  to an slk that just reconnected.)
- Output that then stays open for `OUTPUT_WAIT`, with nothing of it on
  its way, is held by a process outside the group (one claude started
  in a session of its own). The host never signals such a process: it
  may be work the reader wants, and the host cannot tell. The session
  ends without it, the exit says `output_held`, and the stopped card's
  sentence ends "A process it started was still running then."
  (`stoppedWhy`): of that moment, because slk is not told when the
  process ends and keeps the sentence with the session's record. An
  end by the host itself (`by_host`) is no stopped session but a lost
  one that comes back, so it has no card and says nothing of such a
  process. A last line claude wrote with no newline goes out as it
  stands.
- What that process writes to the output from then on belongs to no
  session: the host reads it and keeps none of it, by bytes, so a
  holder that never writes a newline costs no memory. Reading on
  matters: a pipe nobody reads would end the process at its next write.
  Each output read on costs the host a thread and a pipe until its
  holder ends; the host reads on for 8 outputs at most (`HELD_MAX`),
  which is 4 sessions where a holder has both of a session's pipes, and
  one more lets go of the oldest. Letting go only closes the host's end
  of that pipe; nothing is signalled. The holder's next write to it then
  ends the holder, and one that writes nothing lives on.

So a session whose claude left nothing behind ends at once, one with a
writer in claude's group within 2 s of claude's exit plus the delivery,
and one whose output a process outside the group holds after about 4 s.

Rejected: ending whatever holds the output (the host would have to
find it by its open files, and would end work the reader may want);
closing the host's end of the pipes at the exit (the holder's next
write then ends it, SIGPIPE); one limit of 2 s from claude's exit for
all of it, built first: it also counted the host's own delivery, so
with one slow client a healthy session lost its last lines, the turn's
result among them, and the card said a process still ran; ending the
group at claude's exit, built first: a process in the group that wrote
as claude ended was cut off before a line; signalling the group after
the reaping, as before this change: the id may be another process's by
then. Limits: once the host itself exits (no session and no client for
60 s) nobody reads that output, so a holder that still writes to it is
ended by its next write; one that writes nothing lives on. Measured
with Claude Code 2.1.355: a background shell gets `/dev/null` as its
input and its task's own file as its output, so it does not hold
claude's output, and after a SIGKILL of claude both pipes closed at
once while the shell ran on. Something else claude starts would have
to inherit the output for this to happen; the tests do it with
stand-in claudes (`test_host.py`, from `test_a_claude_that_dies_…` to
`test_the_host_reads_on_…`). The exit line's fields are held to slk's
`Exit` by one file both sides test, `tools/claude-host/exit-line.json`.

**What a restart of the app did to the sessions.** `status` also says
how many slks are attached to the host (the connections that get its
events; a probe such as `status` itself is none), `status --json`
prints the host's own answer on one line, with each session's start
time as the host recorded it when it started the process
(`children.json`), and `tools/claude-host.sh changes FILE` compares
the status a file holds with the host now. It prints a line for each
session:

- "same process, untouched": the key runs under the same pid since the
  same second, and that process lives now (`ps`) with the start time
  the host recorded. The host's list alone is not enough: it keeps a
  session for some seconds after its claude ended, while what claude
  left behind writes its last and the output goes out ("A session ends
  when claude's process does", above). Such a session reads "its
  process is gone, though the host still lists it": until the host
  reaped it `ps` still lists the dead claude, with the start it had
  and the state `Z`, which counts as gone (`process_start`), and after
  that the pid is free. Nor is the start time `ps`
  gave at the first read: under a pid another process took by then,
  both reads see that process and agree.
- "its process could not be checked": `ps` failed or took over 5 s
  (only its exit 1 with nothing said means no such process), the host
  kept no start time to hold the process to, or the session has no
  process yet. Neither "untouched" nor "gone" is said without the
  process table's word.
- "lost and resumed": another process runs under the key with the same
  session id. With another session id it reads "a new session in its
  place".
- "gone": the key is missing. "new": the key was not there before.

Then one line sums them up and says how many slks are attached, or that
the host itself is another process. When fewer slks are attached than
before, it waits up to 10 s for as many, since the slk that restarted
dials the host as it starts. A host that does not answer in 5 s is not
"no host": `status` says "The claude host … did not answer.", and
`changes` says that nothing can be said about its sessions now; "No
claude host runs" is said only when the host's folder has no secret or
nothing listens at its socket. A host's socket file is there an instant
before the host listens, and refuses until then: while the file is there
and refuses, the host is asked again for up to 2 s. So for a killed host,
whose file stays, the sentence comes after those 2 s, and with no file at
once. An answer that is not a host's status
(no pid, slks counted in words) reads as no answer. A file that holds no status (the read
before the restart failed, or got no answer) reads "The sessions could
not be read before the restart, so nothing can be said about each
one."

`tools/gui-refresh.sh` prints the status just before its restart, and
after it the status and those lines, also when the restart failed (the
job did not restart, the port did not come back, the launch is of
another build): that is when whoever restarted the app most needs
them. All of it only reads, and a host that cannot be asked leaves the
refresh as it was. Limits: it reads the host and the process table, so
"gone" covers both a session slk will bring back when its thread is
opened and one that is lost; a host of older code does not say how
many slks are attached, and the lines then leave that out. Not built:
a line from slk's own record of each session (what slk says it lost
and whether it continued it), which needs the new slk asked after its
restart.

A host keeps the code it started with while a session runs: a newer
checkout's launch still uses it until no session runs, when it exits
(`status` says "it runs older code"). Rejected: the bridge replacing a
host whose code differs from its own, which the review proposed: the
app's bridge runs for weeks with the code it loaded, so it and a newer
launch's bridge would each replace the other's host. Only a change of
its `PROTOCOL` number makes the bridge refuse it, and the panel says
what helps. A host from an older slk: "it updates once no session
runs. To update it now, stop it with tools/claude-host.sh stop (its
sessions stop, each until you continue it or write to it)." A host
newer than the
launch's bridge (the app's launch outlives a change to `host.py`, and
its bridge keeps the code it loaded), where stopping it only starts the
new file again: "This slk is older than the claude host on this Mac, so
it cannot use it. Restart this slk (for T3Slack, restart slk gui) to
run the new code." The stale exit's decision and a start's check of it
take the host's lock, so no start is taken by a host that then exits.
A host started with another executable
(the fake claude, the real one) is refused the same way, so an agent
role's launch with the fake never reaches a host that runs the real
claude. Rejected: handing a running session's pipes to a new host
(fd passing), more code than the rare case is worth; a launchd plist
with KeepAlive, which would start a host with no slk asking.

**Which claude.** `tools/run-docker.sh` adds the bridge role
`claude-host=<role>:<executable>` to every TUI launch. The user role passes
the `claude` found on PATH (a script sees no shell alias); with none
found, no host starts and the panel says so. The agent role passes
`tools/claude-host/fake_claude.py`, which makes no model call, unless
the launch sets `SLK_AGENT_REAL_CLAUDE=1`. Only a person sets it, or a
session that starts a try-it tab where the person's own press starts
the session; no test, check or script of this repo sets it. With the
fake, `CLAUDE_CONFIG_DIR` is `~/.cache/slk-sandbox/fake-claude-config`,
where the fake keeps its session files and the host looks for them
on Continue, never the person's `~/.claude`.

**A try launch** names the session's folder, command and first message
in the launch's environment, `SLK_CLAUDE_CODE_FOLDER`,
`SLK_CLAUDE_CODE_COMMAND` and `SLK_CLAUDE_CODE_FIRST_MESSAGE`, which
`tools/run-docker.sh` passes in only when set. slk reads them only when
config.toml sets none of `[claude_code]`'s keys: a config value always
wins, and a config that sets some keys and not others is not configured
whatever the environment says (`TestClaudeCodeOrTry`). They are for a
launch that tries the panel on a scratch folder without editing a
config.toml (the agent role's state volume is shared). The page reaches
none of them: a `start-session` carrying their names, or a
`claude_code` object, starts what a plain one starts
(`TestStartSession_FieldsOfItsOwnReachNothingItRuns`).

**The host starts only claude.** The executable is fixed when the host
starts (`--claude <path>`). A start names the thread's key, the argv,
an existing absolute folder and the first message; the host refuses an
argv whose first word is not `claude` (it then execs its own path in
that word's place), and any argument that would change the permission
mode, let tools through that auto mode would ask about, or change the
protocol: `--dangerously-skip-permissions`,
`--allow-dangerously-skip-permissions`, `--permission-mode`,
`--permission-prompts`, `--permission-prompt-tool`, `--settings` (its
JSON can carry permission rules), `--allowedTools` and
`--allowed-tools`, `--input-format`, `--output-format`, `-p`, `--print`,
`--model`, `--effort` and `--worktree` (with `-w` in any short-flag
cluster; they come only as the session's options, by name: "The
session's options" below), each also in its `=value` form,
and any short-flag cluster that holds `p` (`-cp`, `-pc`). Only
config.toml or `SLK_CLAUDE_CODE_COMMAND` can name these, never the
page, but the host holds the line by itself. Its own flags, `-p
--input-format stream-json --output-format stream-json --verbose
--include-partial-messages --permission-mode <mode> --permission-prompts
host --permission-prompt-tool stdio` and the options' `--model` and
`--effort`, come first and the configured words after them, so a
configured flag that takes a value, last in its words (`--name` alone),
has none of the host's flags to take; claude then fails on the missing
value. The host execs with no shell, so a shell
alias of `claude` never applies. The first message goes in as the first
user line on stdin, not in argv. The child gets the host's environment
without `CLAUDECODE` (so a host started from an agent's launch does not
make claude think it is nested), without the host's secret, and without
any `SLK_*` variable: the launch that started the host decides none of
it, so a session working in the slk checkout never takes the launch's
`SLK_ROLE` (the user's backend and state) or a config's
`SLK_HOST_CONFIG_*` key.

**Who reaches the host.** The bridge makes a 256-bit token per
launch and hands it to slk in its environment (`SLK_CLAUDE_HOST_TOKEN`),
never in argv or a file. Its relay listens on 127.0.0.1 and takes a
connection only once its first line is `{"token": ...}`, compared in
constant time; then it dials the host's socket and sends the host's
own secret. The host makes that secret at each start, in `secret`
(0600) in its folder (0700), which the container cannot see; slk never
holds it. The host takes a connection only from a process of its own
user (the socket's peer credentials, `LOCAL_PEERCRED`) whose first
line is `{"secret": ...}`; anything else closes it. Any process of the
reader's user can still reach the host, as it could run claude itself.

**The protocol** (newline-delimited JSON, all in `host.py`'s header):
requests `start {argv, folder, first_message, options, worktree,
session_id | resume}`, `hello {since}` (answered by the welcome, with
`stale`, and the replay above; said again on a live connection, it
replays again and sends each later event once), `status`, `shutdown`,
`send`, `interrupt`, `answer {request_id, allow, text}`, `set {option,
value}`, `stop`, each answered `{reply, ok, error}`; events, each with
the session's count `n`, `started {folder, options, worktree,
session_id, run}`, `prompt {text}` (a prompt went in, a start's first
message too), `answered {request_id, allow, text}`, `line` (one object
claude wrote, unchanged), `text` (a line that is not a JSON object),
`options` (a change claude took, in claude's words, with `names`, the
same as the host's table names it), `note` (the host's own words),
`exit {code, signal, by_stop, by_host, by_request, reason, stderr,
output_held}`
(`by_stop`: a client's stop ended it; `by_host`: the host's own end
did, which is nobody's stop; `by_request`: and that end was asked for
with `tools/claude-host.sh stop`, where a signal's was not;
`output_held`: a process claude started still held its output). A
connection gets
events from its first request other than `status` or `shutdown` on.
The host reads claude's lines only to answer what it must: a permission
ask (`control_request` `can_use_tool`) stays open until the reader
answers it or claude withdraws it (`control_cancel_request`), and an
answer to an ask that is not open is refused; any other control request
gets an error answer so claude never hangs on it. A line the host does
not know goes on to slk as it is, and no line ends the host. When
claude exits, the event carries its last 8 stderr lines (300
characters each) for the page to show. An allow answers with the ask's
own input (`updatedInput`), a deny with the reader's words, which
claude reads as the tool's answer, so a question is answered in words.

The shapes are the Agent SDK's own (its `sdk.d.ts`, 0.3.263, the newest
copy on the development Mac): `control_request` / `control_response`
with `subtype` `initialize`, `interrupt` and `can_use_tool`,
`PermissionResult` `{behavior: allow, updatedInput}` or `{behavior:
deny, message}`, user lines `{type: user, message: {role, content},
parent_tool_use_id}`. `--permission-prompt-tool` is a hidden option of
the installed CLI (2.1.347; `--permission-prompts`' help names it);
the SDK passes `--permission-prompt-tool stdio` for its `canUseTool`.
Not verified against a real session: that the CLI needs nothing more
than these lines to start, ask and stop, and what a follow skill's
background watch does between turns in `-p` mode. The first real
session is the reader's own.

**slk's side** is `internal/claudesession`. `Client` speaks the
protocol over one connection (`Dial`, then `Start`, `Send`,
`Interrupt`, `Answer`, `Stop`, each waiting for the host's reply and
returning `RefusedError` with the host's words; `Events` in order,
closed when the connection ends; its reader blocks while `Events` is
full, so whoever reads `Events` must make no request). `Transcript` is
what slk keeps of one session, built only from the host's events and
slk's own acts (`Prompted`, `Answered`): the reader's prompts, the
assistant's text, one line per tool call (its name and the one input
field that says what it acts on: a command's first line, a file, a
pattern, a URL; `mcp__server__tool` reads "server tool"), marked failed
when its result is an error, the reader's answers to asks, a line per
turn's end ("Worked for 42 s", "Interrupted after 3 s", or "Failed
after 1 s:" with claude's errors), an assistant line's `error` field,
and any line that is not a JSON object. Thinking and lines of other
types are not shown. Its state: Working while a turn runs, Waits for
you (`asks`) while a permission ask is open (the oldest open one is
the one the reader answers), Following between turns, Stopped once
claude exited; nothing changes it after that. It keeps 1,500 items at
most, dropping the oldest 100 at a time. `Session()` gives the pinned
thread's session, with the open ask as its question ("May it run Bash:
make build?").

**slk's actions** (`internal/ui/threadpage_session_fork.go`, the names
in `internal/gui/session.go`, the wiring in
`cmd/slk/claudehost_wiring.go`). slk has a claude host only when the
launch's environment names one (`SLK_CLAUDE_HOST_ADDR` and
`SLK_CLAUDE_HOST_TOKEN`, which the bridge sets); it connects once it
has read its session records, and on a request when not connected
(`internal/ui/threadpage_sessionhost_fork.go`). Every action's target must be a thread pinned in the active
workspace. Hooks: a line in `main.go` (`wireClaudeHost`), one in the
unpin move, `reduceThreadPage`'s last line, and the action rows.

- `start-session` (the `Target` only) is refused with no host, with
  `[claude_code]` unset, and while a session starts or runs on the
  thread; then slk asks Slack for the thread's link as `Y` does, goes
  on only if it names the same channel and thread, checks the
  workspace, the pin and the session again, and sends the host the
  config's words, folder and first message with `{link}` replaced.
  Nothing the page sends reaches the host. A host's refusal stops the
  session with the host's words.
- `send-to-session` (`{text}`, 20,000 characters at most, not empty),
  `interrupt-session` and `stop-session` act on a session that runs;
  slk adds the prompt to the transcript as it sends it.
- `answer-session` (`{request, allow, text}`) answers only the open
  ask: an answer whose `request` is not the oldest open ask's id is
  refused by slk ("That question is no longer open") and, if the ask
  closed on the way, by the host.
- Stage 2's `show-session` is gone: the session shows in its panel,
  the page's own (below).
- `continue-session` (the `Target` and `shown`): "A session belongs to its
  pinned thread" below.
- Unpinning a thread stops its session, whether the unpin was made here
  or arrives from another slk through the store
  (`TestUnpinFromTheStore_StopsTheThreadsSession`). The stop goes also
  when slk shows the session stopped; one that does not reach the host
  goes again at the next welcome
  (`TestUnpin_AStopThatFailedIsSentAgainAtTheWelcome`). Undo of a pin
  is an unpin too, and stops the session
  (`TestUndoOfAPin_StopsTheThreadsSession`).
- The session's state is the pinned thread's `Session`, so Waits for
  you gives the thread cause 2 and herdr's row reports it blocked
  (`TestSession_HostEventsMoveTheThreadAndHerdrsRow`).

Rejected: keeping stage 2's herdr pane beside the panel, two places
for one session.

Checks: `internal/claudesession`'s tests replay what the host sent in
six scenarios the fake played (`testdata/*.jsonl`, written by
`python3 -I tools/claude-host/record_fixtures.py
internal/claudesession/testdata`, with the folder replaced) and check
every item and every change of state; the client's run against a fake
host on a pipe. `python3 -I -m unittest discover -s tools/claude-host -p
'test_*.py'` runs the bridge's role (`test_bridge.py`: slk reaches the
host through the relay with the token and not without it, the host's
secret is in no argv or environment slk sees, a launch's end leaves
the host and its session and the next launch reaches them, two
launches at once share one host, a host that runs another executable
is not used) and the host against `tools/claude-host/fake_claude.py`,
which makes no model call and runs nothing: the flags, folder and
environment a session gets, every refusal, a permission ask answered
and an answer to another or a withdrawn ask refused, interrupt, a crash
with its stderr, unknown lines, stop, a session that ignores SIGTERM
killed at 10 s, the host's end ending every session, a client leaving
stopping nothing, the idle exit, one host per folder, the folder's
modes, another user's connection refused, status with no text, stop,
the cap of 8, a host after a crash ending only the claude processes it
left, a claude that cannot start, a hello's welcome and replay (what
slk missed and nothing twice, everything for another run, the lost
count, an open ask and an ended session named), an ask nobody
answered interrupted, a session's environment without `SLK_*`, an
answer and a prompt reaching every connection, a welcome naming the
options a set changed, a connection that reads nothing dropped while
the others go on, a host that starts nothing at its own start, a log
with no session text, a stale host's exit, the protocol refusal, and a
4 s load (three sessions taking turns, a mode set over and over,
clients saying hello and leaving) that keeps each connection's events
in order and stalls nothing.
`internal/ui/threadpage_sessionhost_fork_test.go` checks slk's side: a
lost connection that stops nothing, the redial and its 30 s, a welcome
that takes up a session after a restart, after the 30 s and one another
slk started, and the foot's words; `threadpage_sessionshared_fork_test.go`
what several slk on one host and cache do: a mode narrowed in one kept
by the other, an ask answered or a prompt sent elsewhere, a new run
taken up, an unpin's failed stop sent again, another workspace's
session, the dialing on after 30 s and a Continue refused because the
session runs; the session fixture `reconnecting` and its row in
`tools/pagetest/session.mjs`.

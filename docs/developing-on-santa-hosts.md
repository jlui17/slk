# Developing on a Santa host

On machines managed by [Santa](https://santa.dev) (a macOS binary authorizer)
in Lockdown mode, `go test` and `go run` die with `signal: killed`, and each
death pops a notification. Every `go` build produces a fresh ad-hoc-signed
binary with a new hash, so no allowlist rule can cover them; Santa kills the
binary the moment it runs. Compiling is unaffected — only running the fresh
binary is blocked.

Two wrapper scripts run those binaries inside docker instead, where Santa
can't see them. Both detect Santa by the presence of `santactl` and behave as
plain native runs on unmanaged machines, so they're safe to use everywhere.

## `tools/go.sh` — any go command

```sh
tools/go.sh test ./... -race
tools/go.sh build ./...
```

Runs the identical `go` command by `docker exec` in the role's shared slk
backend (see below), where every checkout and worktree is mounted and the
module/build caches live in shared named volumes, so repeat runs are warm.
It builds with `-trimpath`, so a new worktree reuses every package another
checkout compiled from the same sources instead of compiling it again.
Ctrl+C stops the command inside the container too; a live model run (next
section) gets a container of its own, since it needs a config mount. On
first use it builds the `slk-go` image: the stock `golang` image plus
`libx11-dev`, because `golang.design/x/clipboard` compiles C that needs X11
headers, and `-race` needs cgo. `GOOS`/`GOARCH`/`CGO_ENABLED` are forwarded,
so cross-builds behave the same as native.

### `tools/go-check.sh` — test, vet and gofmt at once

```sh
tools/go-check.sh                 # ./...
tools/go-check.sh -count=1 -race  # go test flags, in -flag=value form
```

Runs `go vet`, `go fmt` and `go test` side by side through `tools/go.sh`,
and splits each package with more than 250 tests (`GO_CHECK_SHARD`) into
go test processes of its own share of the tests, since go test runs one
package's tests one after another: `./...` took 203 s with
`tools/go.sh test`, nearly all of it `internal/ui`, and 47 s here, vet and
gofmt included. It exits nonzero on any failure, and on any file gofmt
rewrote.

### Live model tests

`internal/tablabel`'s live tests call the real Anthropic API with the model,
effort and credential slk would use, and skip unless `SLK_TABLABEL_LIVE=1`:
the key from the host `config.toml` or `ANTHROPIC_API_KEY`, else the host's
ant login, whose current access token `tools/go.sh` hands the container. A
run that outlives that token (8 hours from its last refresh) fails with a
401. `tools/agent-status-eval.sh <ref>` runs the judge at `<ref>` with that
ref's credential code, so a ref from before the ant login needs a key. The
agent status eval judges every case in
`internal/tablabel/testdata/agent_status_eval.json` and prints a pass table:

```sh
tools/agent-status-eval.sh          # this checkout's judge
tools/agent-status-eval.sh main     # main's judge, with this checkout's cases
SLK_AGENT_STATUS_EVAL_RUNS=3 SLK_AGENT_STATUS_EVAL_EFFORT=low tools/agent-status-eval.sh
```

The host `config.toml` is not what live sessions use: `run-docker.sh` seeds
the state volume's config once and syncs only three keys after that
(`anthropic_api_key`, `agent_status_judge_model`,
`agent_status_judge_effort`), so any other key, `tab_name_model` and
`tab_name_effort` included, can differ between the two. Set
`SLK_AGENT_STATUS_EVAL_EFFORT` (and `_MODEL`) to test what sessions run.

The agent status replay eval covers the layer above the judge, with no API
call, so it runs with the unit tests. It replays each thread of
`internal/ui/testdata/agent_status_replay.json` (messages, reactions, edits,
verdicts) through slk with a judge that gives the dataset's verdict, and
fails on any event after which herdr would show another state than the
dataset wants. A sequence marked `known_open` must miss; once it passes, the
test fails until the mark is removed. `-v` prints the table:

```sh
tools/go.sh test ./internal/ui/ -run '^TestAgentStatusReplay$' -v
```

## `tools/run-docker.sh` — the slk TUI itself

```sh
tools/run-docker.sh
```

Builds a linux binary of this checkout (cached, rebuilt when sources change)
and runs it with the TUI attached to your terminal. Your config and cached
workspace tokens are seeded **once** from the host into a `slk-test-state`
docker volume — never the live `cache.db`, which slk rebuilds from the API.
Only `anthropic_api_key`, `agent_status_judge_model` and
`agent_status_judge_effort` are copied in again on every launch
(`tools/sync-host-config.sh`), so a key rotated or changed in the host config
reaches a session when it restarts, and a key deleted from the host config is
deleted from the volume's copy.
slk's keyring re-mint fails inside linux and falls back to the cached tokens,
so auth just works.

Run it in two panes and both instances share the volume, so cross-process
file locking behaves exactly as it does natively.

When docker does not answer and the host has OrbStack, the script starts
it (`orbctl start`) and waits up to 60 seconds for docker, so a launch
does not need docker running first. On a host without OrbStack a stopped
docker fails the launch with docker's own error. Test:
`tools/backend-test.sh`.

**Reset a sandbox only while its backend runs nothing.** The idle backend
holds the role's volume, so it goes first, and with it every session in
that role: `slk-agent-backend` also serves other agents' sessions. Check
it, then remove both; the next launch recreates them and reseeds:

```sh
docker exec slk-user-backend sh -c 'grep -lz SLK_EXEC_ID= /proc/[0-9]*/environ'   # prints nothing when idle
docker rm -f slk-user-backend && docker volume rm slk-test-state
```

For the agent sandbox, the same with `slk-agent-backend` and
`slk-agent-state`.

### Model calls: an API key or the ant login

The herdr tab-label and agent status calls authenticate with a key when one
is configured (`herdr.anthropic_api_key`, then `ANTHROPIC_API_KEY`), and
otherwise with the host's `ant` login: each pane's bridge serves its access
token over HTTP (`SLK_ANTHROPIC_TOKEN_ADDR`), so only short-lived tokens
enter the container. A configured key always wins, even one the API
rejects; slk's debug log then says "the configured key (...) was rejected;
remove it to use the ant login". With neither, slk keeps deterministic
labels and logs why once at startup. The startup line `tablabel: model
calls authenticate with ...` names the source in use. A new `ant auth
login` (another org) or a logout reaches running sessions within two
minutes; no refresh needed.

To switch from a key to the ant login:

1. On the host, `ant auth login`; `ant auth status` shows the active
   profile.
2. Delete the `anthropic_api_key` line from the host's
   `~/.config/slk/config.toml`, and make sure no shell exports
   `ANTHROPIC_API_KEY`.
3. Refresh the slk panes (the slk-herdr skill's refresh). Each launch
   deletes the key from the state volume's copy and starts the bridge's
   token endpoint.

### The shared backend

Every launch of a role runs as an exec in one long-lived container,
`slk-<role>-backend`. The first launch creates it: the main checkout
mounted at its host path (so every worktree under it runs there too), the
role's state volume, the go caches, and `~/.cache/slk-sandbox/<backend>/`
for per-launch files. It
sleeps between launches and comes back after a docker restart. Launches
that start together race to create it; the losers wait for the winner.

A pane holds two processes: the launcher shell and
`tools/host-bridge.py`, which runs the exec over the Docker Engine API (on
the unix socket of the docker context the CLI uses, or `DOCKER_HOST`),
relays the terminal to it in raw mode, and exits with slk's exit code. No
docker CLI process stays in the pane. Docker's detach sequence moves off
its default ctrl+p ctrl+q to ctrl+^ ctrl+\ ctrl+@ ctrl+_, keys slk binds
to nothing, so slk's ctrl+p reaches it at once.

Each launch carries `SLK_EXEC_ID=<launcher pid>-<random>` in its
environment, and every process it starts inherits it. That id is how a
launch is found and stopped:

- **An exec'd process outlives its client** when a pane closes or its
  launcher dies, so the bridge leaves the pane's session (the launcher
  forwards SIGWINCH to it), waits on the launcher, and then runs
  `tools/stop-exec.sh <id>` inside the backend: SIGINT to the launch's
  root process (slk's shutdown path), SIGKILL to anything left after 5s.
- `tools/refresh-sessions.sh` finds each pane's launch by its launcher's
  pid, the start of its launch directory's name (the exec id), and stops
  its sessions the same way.

When the backend stops, restarts or is removed mid-session, or docker
stops answering, the bridge restores the terminal, prints one line saying
what happened and how to relaunch, and exits 1. A slk that quit on its
own (it left its alternate screen) is never reported that way: docker
gets 3s to give its exit code, and a docker that stays silent counts as
a clean exit, 0.

A launch cut off before slk could restore the terminal still leaves it
clean: when the launcher dies, the bridge undoes slk's alternate screen,
mouse and paste modes and hidden cursor before it stops slk, and when a
signal kills the bridge, the launcher does the same.

Check it by hand:

```sh
docker exec slk-user-backend ps -e -o pid,etime,rss,args   # one slk per pane
docker exec slk-user-backend sh -c 'grep -lz SLK_EXEC_ID= /proc/[0-9]*/environ'   # one per launch process
```

A label (`slk.config`) and the image ID record how the backend was made.
**When `run-docker.sh` or the image changes, a launch recreates the backend
only while nothing runs in it**; otherwise it warns and uses it as it is.
A refresh stops every session, then recreates the backend before it
relaunches any session, so that is when the change takes effect.

### Rebuilds

A launch rebuilds `bin/<bin>` (`slk-linux`, or `slk-linux-agent` for an
agent) when the sources differ from the ones it was built from; the user
role's `slk gui` keeps its build instead (`tools/gui-refresh.sh`, below).
`bin/<bin>.src` holds a fingerprint of the build flags and of every
non-test file under `cmd/` and `internal/` plus `go.mod` and `go.sum`, by
content, so deleting or renaming a file counts as a change and touching
one does not. Launches that find the binary stale at the same time queue
on a flock on `bin/<bin>.lock`, and only the first builds. The build is
written to `bin/<bin>.new` and renamed over the binary, so the path only
ever holds a whole binary, and a rebuild is safe while sessions run:
each keeps the build it started with, and the next launch gets the new
one. That holds on OrbStack's bind mount, where a process that maps a
file keeps reading its old contents after the file is renamed over or
deleted; only an overwrite in place would change them. So a refresh
builds before it stops anything: a failed build leaves every session
running, and each is down only for its relaunch.

### What the app runs: `tools/gui-status.sh`

```sh
tools/gui-status.sh          # the user role's T3Slack (slk gui)
tools/gui-status.sh agent    # the agent role's
```

Prints the build the running app was started with, how many commits main
is ahead of that build and what each changes (page, Go, bridge, launcher,
claude host), and the state of the launchd job that keeps the app up. It
only reads, so any session may run it. `--against <ref>` compares with
another commit than main.

Each build writes `bin/<bin>.build` beside `bin/<bin>.src`: the
fingerprint, the commit the checkout held, and `dirty=yes` when the
build's inputs were not that commit's. A `slk gui` launch copies that
record into its launch directory as `gui-build`, with the commit whose
launcher and bridge it runs, and the status reads it there. It does not
read `bin/`: another launch of the role can rebuild the file under a
running app, so `bin/` says what the next launch gets. An app started by
a launcher from before the record shows as "not recorded". Test:
`tools/gui-status-test.sh`.

### A new build for the running app: `tools/gui-refresh.sh`

T3Slack runs under a launchd job, `slk-gui`, which runs
`tools/run-docker.sh gui` from the main checkout.

**The app runs a binary of its own, `bin/slk-linux-gui`, and only the
refresh replaces it.** The user role's `slk gui` launch builds that binary
only when it is missing, and no other launch touches it. So a crash, a
reboot, a docker restart or a pane launch starts the build the app had,
whatever main's working tree holds by then. `tools/gui-refresh.sh` is how
a new build gets there:

1. It refuses outside the main checkout, off `main`, with a merge under
   way, and with an uncommitted change to a tracked file or a build
   input. What goes live is a commit.
2. It stops when the app already runs that build with the launcher and
   bridge the checkout holds.
3. It builds while the app runs, into `bin/slk-linux-gui.next` (with
   `.next.src` and `.next.build`), and runs that binary once as `slk
   version`. A build that fails, or one that does not run, leaves the
   app running and no build waiting, and the script exits 1. So does a
   commit that lands on main during the build, or a build input edited
   then: the binary could hold files from before and after it. Run the
   script again.
4. It waits until the job has run for 30 s, since launchd holds a sooner
   restart until then with the app already stopped.
5. It renames the waiting build over the app's binary, restarts the job
   (`launchctl kickstart -k`), and prints how long the port gave no
   answer. Nothing else does that rename, so a refresh that stops before
   it leaves the app's binary as it was; `tools/gui-status.sh` then shows
   the build as `waiting`.

When only the launcher or the bridge changed, it restarts with no build.
The launcher and the bridge are scripts in the checkout, so those two do
move with main at any start.

A job that is loaded and runs nothing is refreshed the same way. That is
what launchd shows between its tries of an app that dies at every start:
`state = spawn scheduled` and no pid. The script builds, renames, and
starts the job with `launchctl kickstart` and no `-k`: launchd then
starts it at its next try, at most 30 s after the last one, where `-k`
puts that try off by 30 s more (measured: 27 s and 57 s).

The job's pid must be the same after the build as before it. launchd
restarts an app that died meanwhile, and starts one that ran nothing;
the script then renames and restarts nothing, says so, and leaves the
build waiting. Run it again.

**Only the owner restarts their app.** In an agent's session
(`CLAUDECODE` set) the script refuses unless `--owner-said-restart` is
given, and only the session the owner asked for this restart, in words,
gives it.

To test the script, `SLK_ROLE=agent` points it at a LaunchAgent of your
own that runs the agent role's `slk gui`, with three variables the job's
launcher takes too: `SLK_GUI_LABEL` (the job, never `slk-gui`),
`SLK_GUI_PORT` (a fixed port for an agent-role launch) and `SLK_GUI_BIN`
(a binary the launch keeps as the app keeps its own, named
`slk-linux-agent-...`). Any clean checkout will do there. The job must
run that role's `slk gui`, so a wrong label restarts nothing.
`tools/gui-refresh-test.sh` covers what the script refuses and, on a
fake job, the steps of a refresh.

### Headless use

Without a host tty (agent shells, CI) slk still gets a pty, with its
stdin detached, so `--version`,
`--list-workspaces`, `--dump-sections` and bounded TUI runs work
non-interactively. `SLK_LOG_DIR=<host dir>` collects `slk-debug.log` there
instead of in the checkout (slk writes it in its launch directory, and the
script moves it on exit), and
`SLK_TIMEOUT=<secs>` wraps slk in `timeout -s INT` — SIGINT quits tea
cleanly, which is what makes slk write its shutdown API request tally.

`tools/smoke.sh [secs]` composes all of that into the standing end-to-end
check: boot every workspace against real Slack in the agent sandbox for a
bounded window, then assert clean shutdown (exactly one tally), zero
connect failures, and zero reconnect catch-up passes, printing the
per-endpoint request tally for eyeballing. It keeps the debug log on
failure. Near-read-only: boot sends one `conversations.mark` for the
restored channel, nothing else.

### Agent isolation

Agent sessions (Claude Code shells export `CLAUDECODE`; `SLK_ROLE=agent|user`
overrides) get a parallel sandbox that can't disturb an interactive one:
their own state volume (`slk-agent-state`, reset as above, seeded from the
user sandbox's config
and tokens when `slk-test-state` exists so agent runs see the state the
user's working session has), their own binary
(`bin/slk-linux-agent`), and their own backend, `slk-agent-backend`.
Agent builds never touch `bin/slk-linux`, so nothing an agent runs changes
or holds up what a user launch runs. The app's binary,
`bin/slk-linux-gui`, has one exception: `tools/gui-refresh.sh
--owner-said-restart` builds it, on the owner's word (above). Both scripts also label their
containers `slk.role=agent` or `slk.role=user` — agent-side cleanup stops only what it
started (a launch by its exec id, a container by recorded name), and must
never touch anything not labeled `slk.role=agent`. `slk-agent-backend` is
shared by every agent session, so leave it running.

Link opening (`o`) works through a bridge: the container has no browser, so
slk honors `$BROWSER`, which the script points at `tools/spool-open` — it
drops the URL into the launch's directory, which `tools/host-bridge.py`
watches and opens on the host with `open`.

Ctrl+V image paste works through a second bridge: the container can't see
the macOS clipboard, so `tools/host-bridge.py` serves a clipboard bridge,
a host-side HTTP server that dumps the clipboard through
`osascript` (Apple-signed, so Santa allows it), and passes its address in as
`SLK_CLIPBOARD_ADDR`. The same process relays the herdr socket over TCP
(`SLK_HERDR_ADDR`), so a launch pays Python's startup once. slk then reads the clipboard from that address
instead of the native library. Each paste costs one `osascript` launch
(~0.25s), which runs off the UI goroutine while the status bar shows
`Pasting from clipboard…`. Check it by hand while a launch runs: this
prints 200 when the clipboard holds an image, 204 when it holds none (`/text`
returns its text).

```sh
docker exec slk-user-backend sh -c 'addr=$(cat /proc/[0-9]*/environ | tr "\0" "\n" | sed -n "s/^SLK_CLIPBOARD_ADDR=//p" | head -1); curl -s -o /dev/null -w "%{http_code}\n" "http://$addr/image"'
```

The thread page (`w`) works through a third: slk serves it inside the
backend, and the bridge relays `localhost:<port>` on the Mac to that port
at `<backend>.orb.local`, passing `SLK_THREAD_PAGE_ADDR=localhost:<port>`
in, so the page opens at `localhost` (docs/fork.md, "The URL host").

**Caveat:** the docker pty reports no pixel dimensions, so the TIOCGWINSZ
path for cell metrics always fails. slk recovers by querying the terminal
directly (XTWINOPS `CSI 16t`), which rides through the docker pty; only a
terminal that ignores that query too falls back to 8x16 and renders images
at low resolution. `COLORTERM_CELL_WIDTH` / `COLORTERM_CELL_HEIGHT` remain
as a manual override (the script forwards them).

## Native alternative

Where your Santa deployment accepts local rules, allowlist a built binary by
hash:

```sh
make build
sudo santactl rule --allow --identifier "$(shasum -a 256 bin/slk | cut -d' ' -f1)"
```

Every rebuild changes the hash and needs a new rule, and deployments synced
to a management server may reject or later remove local rules — the docker
path has neither problem.

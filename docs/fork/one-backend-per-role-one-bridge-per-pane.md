## One backend per role, one bridge per pane

Santa kills locally built binaries, so on a Santa host slk runs in
docker; the commands and checks are in
`docs/developing-on-santa-hosts.md`. Each role (user, agent) has one
long-lived container, `slk-<role>-backend` (`tools/backend.sh`), and
every slk of that role runs in it as an exec. A pane holds two host
processes: its launcher shell (`tools/run-docker.sh`) and
`tools/host-bridge.py`. The bridge runs the exec over the Docker Engine
API on docker's unix socket and relays the pane's terminal to it in raw
mode. It also serves what the container can't reach: the herdr socket,
the macOS clipboard for Ctrl+V, the host's ant login for the model calls
(next section), and the link spool that `o` writes to.
When the pane or its launcher goes away, the bridge stops the pane's
slk.

Why:

- **An exec reaches slk's `main()` in 0.04s, where a `docker run` took
  0.18s.** `tools/go.sh` runs in the same backend: 0.15s per command
  instead of 0.35s.
- **A pane costs 21.4 MiB of host memory, down from 64.9 MiB** with a
  docker CLI process per pane, about 0.9 GiB less across 20 panes. One
  backend held 20 slks in 787 MiB, where 17 per-pane containers took
  about 900 MiB.
- **Docker is in one place.** Every launch, stop, refresh and check of a
  role goes to one container known by name, and the bridge is the only
  process in a pane that talks to docker.

Rejected:

- **A container per pane** (the path before this one): the slower
  `docker run` above, and a container plus a docker CLI process per pane.
- **A host daemon owning every pane** (prototyped): a crash of the one
  process ends every pane, it needs a reaper of its own, and
  `refresh-sessions.sh` and the slk-herdr skill would have to be
  rewritten. A bridge per pane fails one pane at a time.
- **The docker CLI per pane in front of the shared backend** (shipped
  first, replaced the same day): 46 MiB of host memory per pane for a
  process that only relays bytes.

Invariants:

- **Never stop, restart or remove a backend while it runs anything.** It
  holds every pane of its role, and `slk-agent-backend` holds every
  agent's sessions. A launch keeps to it (`backend_action`, pinned by
  `tools/backend-role-test.sh` and `tools/backend-ensure-test.sh`).
- **A run gets one SIGINT** (`TestStopExecSendsOneSIGINT`). Bubble Tea
  stops listening after the first, so a second kills slk mid-shutdown.
- **A pane's slk is stopped within two minutes of its pane closing**, as
  long as docker answers by then. Closing a herdr tab sends HUP, TERM,
  then KILL within half a second, faster than slk shuts down, and an
  exec'd process outlives its client. So the bridge leaves the pane's
  session and ignores those signals, then stops slk: each try gets 20s,
  a failed try repeats every 3s through a paused or hung docker, and at
  120s the bridge gives up and leaves the launch directory to a later
  launch's sweep.
- **No key slk uses is docker's** (`TestSlkBindsNoneOfDockersDetachKeys`;
  why is at `DETACH_KEYS` in `tools/host-bridge.py`).
- **A rebuild never writes the file a session runs.** `ensure_binary`
  builds `bin/<bin>.new` and renames it over the binary, so the panes of
  a role keep running while a launch rebuilds, and no launch runs a
  half-written binary (`go build -o` writes its output in place). Builds
  queue on a flock on `bin/<bin>.lock`, so panes launched together build
  once. Staleness is a fingerprint of the sources' contents
  (`bin/<bin>.src`), not mtimes, which miss a deleted or renamed file.

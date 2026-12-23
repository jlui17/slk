#!/usr/bin/env bash
# Brings the running T3Slack (slk gui under its launchd job) to this
# checkout's commit: it builds first, while the app runs, and restarts the
# job only on a build that runs. The port is down for the restart alone,
# about half a second; a build that fails leaves the app running and
# exits 1.
#
#   tools/gui-refresh.sh [--owner-said-restart]
#
# The app runs a binary of its own, bin/slk-linux-gui, that nothing else
# replaces (gui_bin_name, tools/backend.sh). The new build waits beside it
# as bin/slk-linux-gui.next, with its records, and is renamed over the
# app's binary here, just before the restart, and nowhere else: so a crash
# or a reboot, before or during a refresh, starts the build the app had.
#
# A job that is loaded and runs nothing, as launchd shows an app that dies
# at every start, is refreshed the same way: built, renamed, started.
#
# Around the restart it prints what the role's claude host runs
# (tools/claude-host.sh status), before and after, and what became of each
# Claude Code session: same process, lost and resumed, gone or new. It
# prints them however the restart went, also when the job did not restart
# or the app did not come back. That only reads, and a host that does not
# answer changes nothing here: the restart is the same with it or without.
#
# The user role's app is the owner's, and this script is the one way a
# session other than theirs builds the app's binary and restarts their
# app. So in an agent's session (CLAUDECODE set) it refuses unless
# --owner-said-restart is given, and only the session the owner asked for
# this restart, in words, gives it. No other session ever does.
#
# What goes live is a commit: it refuses outside the main checkout, off
# main, with a merge under way, and with any uncommitted change to a
# tracked file or to a build input. A commit that lands during the build,
# or a build input that changes then, stops it too, with nothing renamed
# or restarted.
#
# SLK_ROLE=agent points it at a test job of the agent role instead, for
# testing this script: SLK_GUI_LABEL names the job (never slk-gui), and
# SLK_GUI_PORT its port and SLK_GUI_BIN its binary, as the job's own
# launcher takes them; any clean checkout will do. Either way the job must
# run this role's slk gui, so a wrong label restarts nothing.
#
# Test: tools/gui-refresh-test.sh
set -euo pipefail

refuse() {
  echo "tools/gui-refresh.sh: $*" >&2
  exit 2
}

owner_said_restart=
for arg in "$@"; do
  case $arg in
    --owner-said-restart) owner_said_restart=1 ;;
    *) refuse "usage: tools/gui-refresh.sh [--owner-said-restart]" ;;
  esac
done

repo=$(cd "$(dirname "$0")/.." && pwd -P)
SLK_ROLE=${SLK_ROLE:-user}
. "$repo/tools/backend.sh"
cd "$repo"

if [ "$role" = user ]; then
  label=slk-gui
  if [ -n "${CLAUDECODE:-}" ] && [ -z "$owner_said_restart" ]; then
    refuse "this restarts the owner's T3Slack, which an agent's session does only on the owner's word: the session they asked runs it with --owner-said-restart"
  fi
  [ "$repo" = "$main" ] || refuse "run it in the main checkout ($main): the app runs from there, and this is a worktree"
  branch=$(git symbolic-ref -q --short HEAD || true)
  [ "$branch" = main ] || refuse "the main checkout is on '${branch:-no branch}', not main"
else
  label=${SLK_GUI_LABEL:-}
  [ -n "$label" ] || refuse "the agent role has no job of its own: name a test job with SLK_GUI_LABEL"
  [ "$label" != slk-gui ] || refuse "slk-gui is the user role's job"
  [ -n "$gui_bin_name" ] || refuse "the agent role's test job needs a binary it keeps: SLK_GUI_BIN, as its launcher has it"
fi
port=$(gui_port)
[ "$port" != 0 ] || refuse "the agent role's test job needs a fixed port: SLK_GUI_PORT, as its launcher has it"

git_dir=$(git rev-parse --git-dir)
for under_way in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do
  [ ! -e "$git_dir/$under_way" ] || refuse "a merge, pick, revert or rebase is under way in this checkout ($under_way)"
done
changed=$(git status --porcelain --untracked-files=no)
[ -z "$changed" ] || refuse "this checkout holds uncommitted changes, and what goes live is a commit:
$changed"
app=$repo/bin/$gui_bin_name
head=$(git rev-parse HEAD)
commit_line=$(git log -1 --format='%h %s' "$head" | cut -c1-80)
fingerprint=$(source_fingerprint)
if [ "$fingerprint" != "$(commit_fingerprint "$head")" ]; then
  refuse "this checkout holds an untracked build input, and what goes live is a commit:
$(git status --porcelain -- cmd internal go.mod go.sum)"
fi

# job_value <name>: one of the job's own lines of launchctl print, which
# sit one tab deep.
tab=$(printf '\t')
job_value() {
  launchctl print "gui/$(id -u)/$label" 2>/dev/null | sed -n "s/^$tab$1 = //p" | head -1
}
launcher_pid=$(job_value pid || true)
job_state=$(job_value state || true)
[ -n "$job_state" ] || refuse "the job $label is not loaded"
running=
if [ -n "$launcher_pid" ]; then
  # A launch directory is named for its launcher's pid, so the job runs
  # this role's slk gui only when its pid has one here.
  launch_dir=$(ls -d "$launches/$launcher_pid"-* 2>/dev/null | head -1 || true)
  [ -n "$launch_dir" ] || refuse "the job $label does not run the $role role's slk gui: no launch directory of pid $launcher_pid under $launches"
  running=$(cat "$launch_dir/gui-build" 2>/dev/null || true)
elif [ "$role" = user ]; then
  # launchd shows no pid between its tries of an app that dies at start,
  # and a new build is what brings that app back.
  echo "The job $label runs nothing now (state: $job_state): building, then starting it."
else
  refuse "the job $label runs nothing now (state: $job_state), and only a running launch shows it is the agent role's slk gui"
fi
# job_changed: the job is no longer as it was read above, so the launch
# checked there is not the one a restart would stop. Nothing is renamed.
job_changed() {
  local now
  now=$(job_value pid || true)
  echo "tools/gui-refresh.sh: the job $label did not stay as it was while this ran (its pid was ${launcher_pid:-none} and is ${now:-none} now), so nothing was renamed or restarted${waits:+; the new build waits as bin/$gui_bin_name.next}. Run it again." >&2
  exit 1
}

# Nothing to do when the app already runs this build with the launcher and
# bridge this checkout holds. A launch from before the record says nothing
# about its build, so it is restarted.
if [ "$(record_value src <<<"$running")" = "$fingerprint" ]; then
  launcher_commit=$(record_value launcher_commit <<<"$running")
  if git diff --quiet "$launcher_commit" "$head" -- "${launcher_files[@]}" "$bridge_file" 2>/dev/null; then
    # A build still waiting is of another commit than this one: stale.
    rm -f "$app.next" "$app.next.src" "$app.next.build"
    echo "T3Slack already runs this build (${fingerprint:0:10}, $commit_line): nothing to do."
    exit 0
  fi
  echo "T3Slack already runs this build; restarting for the launcher or bridge that changed since it started."
fi

# The build, while the app runs, as the waiting build beside the app's
# binary. None is needed when the binary in place is this build already (a
# refresh that renamed it and could not restart, or a launch that built it
# because it was missing).
waits=
if [ ! -x "$app" ] || [ "$(cat "$app.src" 2>/dev/null)" != "$fingerprint" ]; then
  if ! ensure_binary "$gui_bin_name.next"; then
    echo "tools/gui-refresh.sh: the build failed; T3Slack still runs its old build" >&2
    exit 1
  fi
  # One run of the new binary: package init runs, which a page template
  # that does not parse fails. A build that does not run does not wait.
  if ! docker exec "$backend" "$app.next" version >/dev/null; then
    rm -f "$app.next" "$app.next.src" "$app.next.build"
    echo "tools/gui-refresh.sh: the new build does not run (slk version); T3Slack still runs its old build" >&2
    exit 1
  fi
  # The build read the tree while it ran. A commit that landed in that
  # time can leave a binary of files from before and after it, recorded as
  # the commit before: that build does not wait either.
  if [ "$(source_fingerprint)" != "$fingerprint" ] || [ "$(git rev-parse HEAD)" != "$head" ]; then
    rm -f "$app.next" "$app.next.src" "$app.next.build"
    echo "tools/gui-refresh.sh: main moved during the build, or a build input changed (it was at $commit_line); T3Slack still runs its old build. Run it again." >&2
    exit 1
  fi
  waits=1
  echo "Built ${fingerprint:0:10} ($commit_line); it waits as bin/$gui_bin_name.next."
fi

# launchd restarts an app that died during the build, and starts one that
# ran nothing: either way the job is not the one read above.
[ "$(job_value pid || true)" = "$launcher_pid" ] || job_changed

# launchd holds a restart that comes sooner after the job's last start than
# its minimum runtime (the plist's ThrottleInterval) until that mark, with
# the app already stopped: so wait it out first, with the app up.
floor=$(job_value "minimum runtime" || true)
if [ -n "$launcher_pid" ]; then
  age=$(ps -p "$launcher_pid" -o etime= | awk -F: '{
    days = 0
    if (split($1, d, "-") == 2) { days = d[1]; $1 = d[2] }
    secs = 0
    for (i = 1; i <= NF; i++) secs = secs * 60 + $i
    print days * 86400 + secs }') || job_changed
  wait_secs=$((${floor:-30} + 1 - age))
  if [ "$wait_secs" -gt 0 ]; then
    echo "The app started ${age}s ago; waiting ${wait_secs}s, since launchd holds a restart sooner than ${floor:-30}s after the last start."
    sleep "$wait_secs"
  fi
fi

# What the role's claude host runs now, kept for the comparison after the
# restart (the header says why). A read that fails leaves the file empty,
# which changes takes as "could not be read", never as "no host ran".
host_before=$(mktemp)
trap 'rm -f "$host_before"' EXIT
"$repo/tools/claude-host.sh" status "$role" --json >"$host_before" 2>/dev/null || : >"$host_before"
echo "Before the restart:"
"$repo/tools/claude-host.sh" status "$role" 2>&1 || true
# sessions_report: the host's status now and what became of each session
# since the read above. changes waits for the new slk to attach to the
# host, so it is asked first and the status after it says who is attached.
sessions_report() {
  local became
  became=$("$repo/tools/claude-host.sh" changes "$host_before" "$role" 2>&1) || true
  echo "After the restart:"
  "$repo/tools/claude-host.sh" status "$role" 2>&1 || true
  echo "What became of the Claude Code sessions:"
  echo "$became"
}

# The port, asked every 20 ms from before the restart: how long it gave no
# HTTP answer. Exits 1 when it never went down, 2 when it never came back.
down_file=$(mktemp)
watcher=
trap 'rm -f "$host_before" "$down_file"; [ -z "$watcher" ] || kill "$watcher" 2>/dev/null || true' EXIT
python3 - "$port" 120 >"$down_file" <<'EOF' &
import socket, sys, time

port, give_up = int(sys.argv[1]), float(sys.argv[2])


def answers():
    s = socket.socket()
    s.settimeout(0.3)
    try:
        s.connect(("127.0.0.1", port))
        s.sendall(b"GET / HTTP/1.0\r\n\r\n")
        return s.recv(12).startswith(b"HTTP/")
    except OSError:
        return False
    finally:
        s.close()


start = time.time()
down = None
while time.time() - start < give_up:
    up = answers()
    if down is None and not up:
        down = time.time()
    elif down is not None and up:
        print("%.2f" % (time.time() - down))
        sys.exit(0)
    time.sleep(0.02)
sys.exit(1 if down is None else 2)
EOF
watcher=$!
sleep 0.3
# The waiting build becomes the app's. The old build's fingerprint goes
# first and the new one comes last, so a refresh killed in between leaves a
# binary with no record (build_record), never one recorded as a build it is
# not.
if [ -n "$waits" ]; then
  rm -f "$app.src"
  mv -f "$app.next" "$app"
  mv -f "$app.next.build" "$app.build"
  mv -f "$app.next.src" "$app.src"
fi
# -k stops the running app first. A job that runs nothing gets no -k:
# launchd then starts it at its next try, at most its minimum runtime
# after the last one, where -k puts that try off by as much again
# (measured: 27 s without, 57 s with, at a minimum runtime of 30).
if [ -n "$launcher_pid" ]; then
  restart=(kickstart -k)
else
  restart=(kickstart)
  echo "Starting the job; launchd holds the start until ${floor:-30}s after its last try."
fi
if ! launchctl "${restart[@]}" "gui/$(id -u)/$label"; then
  echo "tools/gui-refresh.sh: launchctl could not restart the job $label" >&2
  sessions_report
  exit 1
fi
watched=0
wait "$watcher" || watched=$?
watcher=
case $watched in
  0) ;;
  1)
    echo "tools/gui-refresh.sh: port $port never stopped answering: the job $label did not restart" >&2
    sessions_report
    exit 1
    ;;
  *)
    echo "tools/gui-refresh.sh: port $port did not answer again within 120s of the restart; the job's log says why (state: $(job_value state || true))" >&2
    sessions_report
    exit 1
    ;;
esac

# The new launch's own record says what it started.
new_pid=$(job_value pid || true)
new_dir=$(ls -d "$launches/$new_pid"-* 2>/dev/null | head -1 || true)
started=$(record_value src 2>/dev/null <"$new_dir/gui-build" || true)
if [ "$started" != "$fingerprint" ]; then
  echo "tools/gui-refresh.sh: the app answers again, but its launch records build '${started:0:10}', not ${fingerprint:0:10}" >&2
  sessions_report
  exit 1
fi
if [ -n "$launcher_pid" ]; then
  echo "T3Slack runs ${fingerprint:0:10} ($commit_line). Port $port was down for $(cat "$down_file") s."
else
  echo "T3Slack runs ${fingerprint:0:10} ($commit_line). The job ran nothing before; port $port answers now."
fi
sessions_report

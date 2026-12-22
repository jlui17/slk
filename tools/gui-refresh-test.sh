#!/usr/bin/env bash
# Tests what tools/gui-refresh.sh refuses, and that it restarts nothing when
# it refuses, when the app already runs the build, and when the build
# fails or does not run, which also leaves no build waiting; then the steps
# of a refresh that goes through. It runs copies of the scripts in a
# throwaway repository, with a fake `launchctl` and a fake `docker` on PATH
# that write down every call: no docker, no slk and no launchd job is
# touched. Both roles get a port of the test's own (the user role's through
# a config.toml in the test's HOME), and the fake job's restart starts a
# stand-in that answers there. What launchd itself does at a restart is
# checked by hand on a test job (tools/gui-refresh.sh's header says how).
# tools/tools-test.sh runs it; alone: tools/gui-refresh-test.sh
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
state=$(mktemp -d)
state=$(cd "$state" && pwd -P)
# Stands in for the job's launcher: the job runs while its pid does.
sleep 600 &
launcher=$!
# stop_started: stops every stand-in the fake job started, by the pids the
# fake wrote down, and gives the job its first launcher back.
stop_started() {
  local pid
  [ -e "$state/started" ] || return 0
  while read -r pid; do
    kill "$pid" 2>/dev/null || true
  done <"$state/started"
  rm "$state/started"
  echo "$launcher" >"$state/service"
}
trap 'stop_started; { kill "$launcher" && wait "$launcher"; } 2>/dev/null || true; rm -rf "$state"' EXIT

mkdir -p "$state/fakes" "$state/empty" "$state/home/.config/slk" "$state/repo/tools" "$state/repo/cmd/slk" "$state/repo/internal"
# free_port: a loopback port nothing listens at.
free_port() {
  python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'
}
port=$(free_port)
agent_port=$(free_port)
printf '[gui]\nport = %s\n' "$port" >"$state/home/.config/slk/config.toml"
# The job is loaded when $state/service exists, and runs the pid in it; an
# empty file is a job between launchd's tries of an app that died. Its
# minimum runtime is a second, so no case waits out a real job's 30. A
# kickstart starts a stand-in for the app as the job's new pid: it answers
# HTTP at the role's port, and its launch directory records the build the
# app's binary is, as the launcher does.
cat >"$state/fakes/launchctl" <<EOF
#!/bin/sh
echo "\$*" >>"$state/launchctl-calls"
case \$1 in
  print)
    [ -e "$state/service" ] || { echo "Could not find service" >&2; exit 113; }
    pid=\$(cat "$state/service")
    if [ -n "\$pid" ]; then
      printf '%s = {\n\tstate = running\n\tminimum runtime = 1\n\truns = 3\n\tpid = %s\n\tlast exit code = 1\n}\n' "\$2" "\$pid"
    else
      printf '%s = {\n\tstate = spawn scheduled\n\tminimum runtime = 1\n\truns = 3\n\tlast exit code = 1\n}\n' "\$2"
    fi
    ;;
  kickstart)
    python3 -m http.server "\${SLK_GUI_PORT:-$port}" --bind 127.0.0.1 --directory "$state/empty" >/dev/null 2>&1 &
    echo \$! >"$state/service"
    echo \$! >>"$state/started"
    dir=$state/cache/slk-sandbox/slk-\${SLK_ROLE:-user}-backend/\$!-1
    mkdir -p "\$dir"
    { cat "bin/\${SLK_GUI_BIN:-slk-linux-gui}.build"; echo "launcher_commit=\$(git rev-parse HEAD)"; } >"\$dir/gui-build"
    ;;
esac
EOF
# Every build fails, unless DOCKER says otherwise. With DOCKER=builds a
# build writes the binary and its records as the backend's script does
# (docker exec ... sh -c <script> sh bin/<bin> <fingerprint> <commit>
# <dirty> ...) and the run of `<binary> version` passes; with
# DOCKER=version-fails that run fails. During the build, with
# DOCKER=main-moves a commit that changes a build input lands, with
# DOCKER=notes-land one that changes none, and with DOCKER=tree-moves a
# build input is edited; with DOCKER=job-dies the job's pid is stopped,
# and with DOCKER=job-starts a job that ran nothing gets a pid.
cat >"$state/fakes/docker" <<EOF
#!/bin/sh
echo "\$*" >>"$state/docker-calls"
[ -n "\$DOCKER" ] || exit 1
for last; do :; done
if [ "\$last" = version ]; then
  [ "\$DOCKER" != version-fails ] || exit 1
  exit 0
fi
case \$DOCKER in
  main-moves) echo '// moved' >>cmd/slk/main.go; git commit -qam "main moves" ;;
  notes-land) echo more >>notes.md; git commit -qam "notes land" ;;
  tree-moves) echo '// edited' >>cmd/slk/main.go ;;
  job-dies) kill "\$(cat "$state/service")"; sleep 0.3 ;;
  job-starts) echo $launcher >"$state/service" ;;
esac
while [ "\$1" != -c ]; do shift; done
shift 3
mkdir -p bin
echo binary >"\$1"
chmod +x "\$1"
printf 'src=%s\ncommit=%s\ndirty=%s\n' "\$2" "\$3" "\$4" >"\$1.build"
echo "\$2" >"\$1.src"
EOF
# With MV=dies-after-first the first rename goes through and the next one
# fails, as for a refresh killed between its renames.
cat >"$state/fakes/mv" <<EOF
#!/bin/sh
[ "\$MV" = dies-after-first ] || exec /bin/mv "\$@"
[ ! -e "$state/renamed" ] || exit 1
touch "$state/renamed"
exec /bin/mv "\$@"
EOF
chmod +x "$state/fakes/launchctl" "$state/fakes/docker" "$state/fakes/mv"

cd "$state/repo"
cp "$repo/tools/backend.sh" "$repo/tools/gui-refresh.sh" tools/
git init -q -b main
git config user.name test
git config user.email test@example.invalid
echo 'package main' >cmd/slk/main.go
echo 'package x' >internal/x.go
echo 'module example' >go.mod
echo sums >go.sum
echo notes >notes.md
git add -A
git commit -qm base
git worktree add -q "$state/worktree" -b side

failed=0
# refresh <checkout> <env>... : runs that checkout's gui-refresh.sh with
# $flags in an agent's session (CLAUDECODE= makes it a person's shell); its
# output goes to $state/out and its exit code to $rc.
refresh() {
  local checkout=$1
  shift
  rm -f "$state/launchctl-calls" "$state/docker-calls"
  rc=0
  env -i PATH="$state/fakes:/usr/bin:/bin" HOME="$state/home" XDG_CACHE_HOME="$state/cache" CLAUDECODE=1 "$@" \
    "$checkout/tools/gui-refresh.sh" ${flags[@]+"${flags[@]}"} >"$state/out" 2>&1 || rc=$?
}
# expect <name> <want exit> <want output to contain> <want docker called: yes|no>
# [<want the job restarted with: the kickstart's arguments>]
# The job is restarted only where a case names how.
expect() {
  local name=$1 want_rc=$2 want_out=$3 want_docker=$4 want_restart=${5:-} out docker=no restart
  out=$(cat "$state/out")
  [ ! -e "$state/docker-calls" ] || docker=yes
  restart=$(grep kickstart "$state/launchctl-calls" 2>/dev/null || true)
  stop_started
  if [ "$restart" != "$want_restart" ]; then
    echo "FAIL  $name: it restarted the job with '$restart' (want '$want_restart'), exit $rc, output '$out'"
    failed=1
  elif [ "$rc" = "$want_rc" ] && [[ "$out" == *"$want_out"* ]] && [ "$docker" = "$want_docker" ]; then
    echo "ok    $name"
  else
    echo "FAIL  $name: exit $rc (want $want_rc), docker called: $docker (want $want_docker), output '$out' (want it to contain '$want_out')"
    failed=1
  fi
}

# none_waits <name>: no waiting build is left beside the app's binary.
none_waits() {
  if ls bin/slk-linux-gui.next* >/dev/null 2>&1; then
    echo "FAIL  $1: a build still waits: $(ls bin)"
    failed=1
  else
    echo "ok    $1: no build is left waiting"
  fi
}

launches=$state/cache/slk-sandbox/slk-user-backend
agent_launches=$state/cache/slk-sandbox/slk-agent-backend
echo "$launcher" >"$state/service"
mkdir -p "$launches/$launcher-1"

# The port each role's cases would watch, as the script works it out.
role_port() {
  # shellcheck disable=SC2016 # $repo is the inner bash's
  env -i PATH="/usr/bin:/bin" HOME="$state/home" SLK_ROLE="$1" SLK_GUI_PORT="$agent_port" repo="$state/repo" \
    bash -euo pipefail -c '. "$repo/tools/backend.sh"; gui_port'
}
if [ "$(role_port user)" = "$port" ] && [ "$(role_port agent)" = "$agent_port" ] && [ "$port" != 7740 ] && [ "$agent_port" != 7740 ]; then
  echo "ok    the cases watch ports of the test's own"
else
  echo "FAIL  the cases watch ports of the test's own: the user role's is $(role_port user), the agent role's $(role_port agent)"
  failed=1
fi

flags=()
refresh "$state/repo"
expect "an agent's session without the owner's word" 2 "only on the owner's word" no
refresh "$state/repo" SLK_ROLE=user
expect "the same with the role named" 2 "only on the owner's word" no

refresh "$state/worktree" CLAUDECODE=
expect "the owner's own shell passes that, in a worktree" 2 "run it in the main checkout" no

flags=(--owner-said-restart)
refresh "$state/worktree"
expect "a worktree, not the main checkout" 2 "run it in the main checkout" no
git checkout -q -b other
refresh "$state/repo"
expect "the main checkout off main" 2 "is on 'other', not main" no
git checkout -q main
git branch -q -D other
echo more >>notes.md
refresh "$state/repo"
expect "an uncommitted change to a tracked file" 2 "uncommitted changes" no
git checkout -q .
echo 'package main' >cmd/slk/new.go
refresh "$state/repo"
expect "an untracked build input" 2 "untracked build input" no
rm cmd/slk/new.go
touch .git/MERGE_HEAD
refresh "$state/repo"
expect "a merge under way" 2 "under way" no
rm .git/MERGE_HEAD
flags=(--restart-anyway)
refresh "$state/repo"
expect "an argument it does not know" 2 "usage:" no
flags=(--owner-said-restart)

rm "$state/service"
refresh "$state/repo"
expect "the job is not loaded" 2 "the job slk-gui is not loaded" no
echo "$launcher" >"$state/service"
rmdir "$launches/$launcher-1"
mkdir -p "$agent_launches/$launcher-1"
refresh "$state/repo"
expect "the job runs another role's slk gui" 2 "does not run the user role's slk gui" no

flags=()
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_PORT="$agent_port"
expect "the agent role with no job named" 2 "name a test job with SLK_GUI_LABEL" no
# Everything else a refresh of the agent role needs is in place, and the
# build would pass: only the label's refusal keeps the job from a restart.
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui SLK_GUI_PORT="$agent_port" SLK_GUI_BIN=slk-linux-agent-gui DOCKER=builds
expect "the agent role on the user role's job" 2 "slk-gui is the user role's job" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$agent_port"
expect "the agent role with no binary it keeps" 2 "needs a binary it keeps" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$agent_port" SLK_GUI_BIN=slk-linux-gui
expect "the agent role on the user role's binary" 1 "SLK_GUI_BIN must start with slk-linux-agent-" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$agent_port" SLK_GUI_BIN=slk-linux-agent-/../slk-linux
expect "the agent role on a path for a binary" 1 "SLK_GUI_BIN must be a file name" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_BIN=slk-linux-agent-gui
expect "the agent role with no fixed port" 2 "needs a fixed port" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$port" SLK_GUI_BIN=slk-linux-agent-gui
expect "the agent role at the user role's port" 1 "is the user role's port" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="0$port" SLK_GUI_BIN=slk-linux-agent-gui
expect "the agent role at the user role's port, written with a zero in front" 1 "is the user role's port" no
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="+$agent_port" SLK_GUI_BIN=slk-linux-agent-gui
expect "the agent role at a port that is not a plain number" 1 "SLK_GUI_PORT must be a plain decimal number" no
rmdir "$agent_launches/$launcher-1"
mkdir -p "$launches/$launcher-1"
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$agent_port" SLK_GUI_BIN=slk-linux-agent-gui
expect "the agent role on a job that runs the user role's slk gui" 2 "does not run the agent role's slk gui" no

flags=(--owner-said-restart)
fingerprint=$(repo=$state/repo bash -euo pipefail -c '. "$repo/tools/backend.sh"; source_fingerprint')
printf 'src=%s\ncommit=%s\ndirty=no\nlauncher_commit=%s\n' "$fingerprint" "$(git rev-parse HEAD)" "$(git rev-parse HEAD)" \
  >"$launches/$launcher-1/gui-build"
mkdir -p bin
touch bin/slk-linux-gui.next bin/slk-linux-gui.next.src bin/slk-linux-gui.next.build
refresh "$state/repo"
expect "the app already runs this build" 0 "nothing to do" no
none_waits "the app already runs this build"
printf 'src=other\n' >"$launches/$launcher-1/gui-build"
refresh "$state/repo"
expect "a build that fails" 1 "the build failed; T3Slack still runs its old build" yes
refresh "$state/repo" DOCKER=version-fails
expect "a build that does not run" 1 "the new build does not run" yes
none_waits "a build that does not run"
rm "$launches/$launcher-1/gui-build"
refresh "$state/repo"
expect "a launch from before the record, and a build that fails" 1 "the build failed" yes
[ ! -e bin/slk-linux-gui ] && [ ! -e bin/slk-linux ] && [ ! -e bin/slk-linux-agent-gui ] || {
  echo "FAIL  a refusal or a failed build wrote the app's binary"
  failed=1
}

# A refresh killed between its renames, over a binary of another build:
# the new binary is in place, and nothing may still call it the old build.
echo binary >bin/slk-linux-gui
chmod +x bin/slk-linux-gui
echo other >bin/slk-linux-gui.src
printf 'src=other\ncommit=%s\ndirty=no\n' "$(git rev-parse HEAD)" >bin/slk-linux-gui.build
refresh "$state/repo" DOCKER=builds MV=dies-after-first
expect "a refresh that dies between its renames" 1 "it waits as bin/slk-linux-gui.next" yes
record=$(repo=$state/repo bash -euo pipefail -c '. "$repo/tools/backend.sh"; build_record "$repo/bin/slk-linux-gui"')
if [ ! -e bin/slk-linux-gui.next ] && [ -z "$record" ]; then
  echo "ok    the new binary is not recorded as the old build"
else
  echo "FAIL  the new binary is not recorded as the old build: bin holds $(echo bin/*), recorded as '$record'"
  failed=1
fi
rm bin/slk-linux-gui*

# A commit that lands on main during the build, or a build input edited
# then: the binary is of files from before and after, under the record of
# the commit before.
for moves in main-moves notes-land tree-moves; do
  refresh "$state/repo" DOCKER=$moves
  expect "the checkout moves during the build ($moves)" 1 "main moved during the build" yes
  none_waits "the checkout moves during the build ($moves)"
  git checkout -q .
done
[ ! -e bin/slk-linux-gui ] || {
  echo "FAIL  a build main moved under became the app's binary"
  failed=1
}
fingerprint=$(repo=$state/repo bash -euo pipefail -c '. "$repo/tools/backend.sh"; source_fingerprint')

# A refresh that goes through: the build, then the waiting build renamed
# over the app's binary with its records, then the job restarted.
uid=$(id -u)
refresh "$state/repo" DOCKER=builds
expect "a build that runs goes live" 0 "T3Slack runs ${fingerprint:0:10}" yes "kickstart -k gui/$uid/slk-gui"
none_waits "a build that runs goes live"
if [ "$(cat bin/slk-linux-gui.src)" = "$fingerprint" ] && [ "$(sed -n 's/^commit=//p' bin/slk-linux-gui.build)" = "$(git rev-parse HEAD)" ]; then
  echo "ok    the app's binary is recorded as this commit's build"
else
  echo "FAIL  the app's binary is recorded as this commit's build: $(cat bin/slk-linux-gui.src bin/slk-linux-gui.build 2>&1)"
  failed=1
fi
mkdir -p "$agent_launches/$launcher-1"
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$agent_port" SLK_GUI_BIN=slk-linux-agent-gui DOCKER=builds
expect "the agent role's test job goes the same way" 0 "T3Slack runs ${fingerprint:0:10}" yes "kickstart -k gui/$uid/slk-gui-test"

# The job's launcher dies during the build, before launchd shows another:
# a stand-in of its own, started in a shell that has left, so the pid is
# gone once it is stopped.
rm bin/slk-linux-gui*
dying=$( (sleep 600 >/dev/null 2>&1 & echo $!) )
echo "$dying" >>"$state/started"
echo "$dying" >"$state/service"
mkdir -p "$launches/$dying-1"
refresh "$state/repo" DOCKER=job-dies
expect "the job restarts during the build" 1 "did not stay as it was while this ran" yes
if [ -x bin/slk-linux-gui.next ] && [ ! -e bin/slk-linux-gui ]; then
  echo "ok    the job restarts during the build: the build waits, and nothing was renamed"
else
  echo "FAIL  the job restarts during the build: bin holds $(echo bin/*)"
  failed=1
fi

# A loaded job that runs nothing, as launchd shows an app that dies at
# every start: the user role's is built, renamed and started; the agent
# role's is refused, since no launch shows the job is that role's.
: >"$state/service"
refresh "$state/repo" SLK_ROLE=agent SLK_GUI_LABEL=slk-gui-test SLK_GUI_PORT="$agent_port" SLK_GUI_BIN=slk-linux-agent-gui DOCKER=builds
expect "the agent role's job runs nothing" 2 "runs nothing now" no
rm bin/slk-linux-gui.next*
: >"$state/service"
refresh "$state/repo" DOCKER=job-starts
expect "a job that ran nothing starts during the build" 1 "did not stay as it was while this ran" yes
# Run again, as it says: the build that waits is the one that goes live.
: >"$state/service"
refresh "$state/repo" DOCKER=builds
expect "a loaded job that runs nothing is built and started" 0 "The job ran nothing before" yes "kickstart gui/$uid/slk-gui"
none_waits "a loaded job that runs nothing is built and started"
if [ "$(cat bin/slk-linux-gui.src)" = "$fingerprint" ]; then
  echo "ok    the app's binary is this build"
else
  echo "FAIL  the app's binary is this build: $(cat bin/slk-linux-gui.src 2>&1)"
  failed=1
fi
exit "$failed"

#!/usr/bin/env bash
# Tests ensure_backend and ensure_binary (tools/backend.sh) against a fake
# `docker` on PATH that plays a backend in a given state and records what
# it is asked to do: a backend with a run in it is never removed, a stale
# idle one is removed by ID and created, and a build carries SLK_EXEC_ID,
# so it counts as a run. No container is started.
# tools/tools-test.sh runs it; alone: tools/backend-ensure-test.sh
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
state=$(mktemp -d)
trap 'rm -rf "$state"' EXIT
failed=0

# The fake: image-id holds the current image's ID; container, when there,
# holds the backend's "<id> <image id> <running> <slk.config>"; busy, when
# there, says a process in it carries SLK_EXEC_ID. Every call is a line of
# calls.
mkdir "$state/fakes"
cat >"$state/fakes/docker" <<EOF
#!/bin/sh
echo "\$*" >>"$state/calls"
case \$1 in
  inspect)
    cat "$state/image-id"
    [ -e "$state/container" ] || exit 1
    cat "$state/container"
    ;;
  exec)
    case "\$*" in
      *'^SLK_EXEC_ID='*) [ -e "$state/busy" ] ;;
    esac
    ;;
esac
EOF
chmod +x "$state/fakes/docker"
echo sha256:image-now >"$state/image-id"

# in_backend <shell>: runs it with backend.sh sourced in the agent role,
# the fake docker first on PATH.
in_backend() {
  PATH="$state/fakes:$PATH" HOME=$state/home XDG_CACHE_HOME=$state/cache SLK_ROLE=agent \
    SLK_STATE_VOL= SLK_GUI_BIN= SLK_GUI_PORT= repo=$repo bash -euo pipefail -c ". \"\$repo/tools/backend.sh\"; $1"
}

# What a backend created now is labelled with: read from the docker run
# that creates one where there is none.
rm -f "$state/container" "$state/calls"
in_backend ensure_backend
config=$(sed -n 's/.*--label slk\.config=\([0-9a-f]*\) .*/\1/p' "$state/calls")
[ -n "$config" ] || { echo "FAIL  no docker run with a slk.config label: $(cat "$state/calls")"; exit 1; }

# check <name> <container line, or none> <busy: yes|no> <want: the docker
# verbs after inspect, in order> <want stderr to contain>
check() {
  local name=$1 container=$2 busy=$3 want=$4 want_err=$5 got err
  rm -f "$state/container" "$state/busy" "$state/calls"
  [ "$container" = none ] || echo "$container" >"$state/container"
  [ "$busy" = no ] || touch "$state/busy"
  err=$(in_backend ensure_backend 2>&1)
  # exec is the busy question; rm names the container by its ID.
  got=$(awk '$1 != "inspect" { if ($1 == "rm") print $1, $2, $3; else print $1 }' "$state/calls" | tr '\n' ' ')
  if [ "${got% }" = "$want" ] && [[ "$err" == *"$want_err"* ]]; then
    echo "ok    $name"
  else
    echo "FAIL  $name: docker was asked '${got% }' (want '$want'), stderr '$err' (want it to contain '$want_err')"
    failed=1
  fi
}

now="cid1 sha256:image-now true $config"
check "no backend: one is created"                                 none                                      no  "run"            ""
check "a current backend that runs: used, nothing asked"           "$now"                                    yes ""               ""
check "a current backend that is stopped: started"                 "cid1 sha256:image-now false $config"     no  "start"          ""
check "an old image, a run in it: used as it is, with a warning"   "cid1 sha256:image-old true $config"      yes "exec"           "recreated on a run once nothing runs in it"
check "an old launcher, a run in it: used as it is, with a warning" "cid1 sha256:image-now true 000000000000" yes "exec"           "recreated on a run once nothing runs in it"
check "an old image, nothing in it: removed by ID, then created"   "cid1 sha256:image-old true $config"      no  "exec rm -f cid1 run" ""
check "an old launcher, stopped: removed by ID, then created"      "cid1 sha256:image-now false 000000000000" no "rm -f cid1 run" ""

# A build runs in the backend for 10 to 60 s. It carries SLK_EXEC_ID, so a
# launch that finds the backend stale meanwhile sees a run in it and
# leaves it.
rm -f "$state/calls"
in_backend 'ensure_binary slk-linux-agent-no-such-binary' >/dev/null 2>&1
build=$(grep '^exec ' "$state/calls" || true)
case $build in
  *"-e SLK_EXEC_ID=build-"*) echo "ok    a build carries SLK_EXEC_ID, so the backend it runs in counts as busy" ;;
  *)
    echo "FAIL  ensure_binary's build exec carries no SLK_EXEC_ID: a launch that finds the backend stale would remove it under the build. Give the build's docker exec -e SLK_EXEC_ID=build-... (tools/backend.sh, ensure_binary). It ran: ${build:0:160}"
    failed=1
    ;;
esac
exit "$failed"

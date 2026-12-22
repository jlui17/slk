#!/usr/bin/env bash
# Tests ensure_docker (tools/backend.sh) against a fake `docker` and a fake
# `orbctl` on PATH: the fake docker answers once $state/docker-up exists.
# tools/tools-test.sh runs it; alone: tools/backend-test.sh
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
state=$(mktemp -d)
trap 'rm -rf "$state"' EXIT

mkdir "$state/docker-only" "$state/with-orbctl"
cat >"$state/docker-only/docker" <<EOF
#!/bin/sh
[ -e "$state/docker-up" ] && exit 0
echo "failed to connect to the docker API" >&2
exit 1
EOF
# \$ORBCTL picks what a start does: "starts" brings docker up, "fails"
# brings it up and exits 1 (a start that lost to another pane's), and
# "stays-down" leaves docker stopped.
cat >"$state/with-orbctl/orbctl" <<EOF
#!/bin/sh
echo "\$*" >>"$state/orbctl-calls"
case \$ORBCTL in
  starts) touch "$state/docker-up" ;;
  fails) touch "$state/docker-up"; exit 1 ;;
esac
EOF
cp "$state/docker-only/docker" "$state/with-orbctl/docker"
chmod +x "$state"/*/docker "$state/with-orbctl/orbctl"

failed=0
# check <name> <fake dir> <docker up at the start: yes|no> <ORBCTL> <want exit> <want orbctl calls> <want stderr to contain>
check() {
  local name=$1 fakes=$2 up=$3 orbctl=$4 want_rc=$5 want_calls=$6 want_err=$7 rc=0 err calls
  rm -f "$state/docker-up" "$state/orbctl-calls"
  [ "$up" = no ] || touch "$state/docker-up"
  err=$(PATH="$state/$fakes:/usr/bin:/bin" ORBCTL=$orbctl repo=$repo bash -euo pipefail -c '
    . "$repo/tools/backend.sh"
    docker_start_wait_secs=1
    ensure_docker' 2>&1) || rc=$?
  calls=$(cat "$state/orbctl-calls" 2>/dev/null || true)
  if [ "$rc" = "$want_rc" ] && [ "$calls" = "$want_calls" ] && [[ "$err" == *"$want_err"* ]]; then
    echo "ok    $name"
  else
    echo "FAIL  $name: exit $rc (want $want_rc), orbctl calls '$calls' (want '$want_calls'), stderr '$err' (want it to contain '$want_err')"
    failed=1
  fi
}

check "docker runs: nothing is started"                          with-orbctl yes starts     0 ""      ""
check "docker is stopped: OrbStack is started and waited for"    with-orbctl no  starts     0 "start" "starting OrbStack"
check "the start fails but docker comes up: the launch goes on"  with-orbctl no  fails      0 "start" "starting OrbStack"
check "docker never answers: the launch stops after the wait"    with-orbctl no  stays-down 1 "start" "docker did not answer within 1s"
check "no OrbStack on this host: left to docker's own error"     docker-only no  starts     0 ""      ""
exit "$failed"

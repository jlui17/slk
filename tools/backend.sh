# Sourced by tools/run-docker.sh, tools/refresh-sessions.sh and tools/go.sh
# (bash, set -euo pipefail),
# with $repo set to the checkout's physical path: the role a run belongs
# to, and that role's shared backend container, slk-<role>-backend.
#
# Agent sessions (CLAUDECODE set, or SLK_ROLE=agent) run fully isolated from
# interactive use: their own state volume, their own binary, and containers
# named/labeled by role. A rebuild is safe under running sessions of
# either role (ensure_binary); the separate binary keeps an agent's builds
# from changing, or holding up, what a user launch runs. Cleanup must only
# ever match label slk.role=agent.

image=slk-go:1.26

role=${SLK_ROLE:-${CLAUDECODE:+agent}}
role=${role:-user}
case "$role" in
  agent) state_vol=slk-agent-state; bin_name=slk-linux-agent ;;
  user)  state_vol=slk-test-state;  bin_name=slk-linux ;;
  *) echo "SLK_ROLE must be 'agent' or 'user', got '$role'" >&2; exit 1 ;;
esac
# The user role's app (slk gui) runs a binary of its own, which only
# tools/gui-refresh.sh replaces: a launch builds it only when it is
# missing, so a crash, a reboot or another launch of the role never moves
# the app to another build. The agent role's slk gui runs the role's
# binary, built from the tree at every launch, unless SLK_GUI_BIN names
# one to keep the same way (a test job for the refresh). That name starts
# with slk-linux-agent-, so nothing in the agent role names a user binary.
case "$role" in
  user) gui_bin_name=slk-linux-gui ;;
  agent)
    gui_bin_name=${SLK_GUI_BIN:-}
    case $gui_bin_name in
      '' | slk-linux-agent-?*) ;;
      *) echo "SLK_GUI_BIN must start with slk-linux-agent-, got '$gui_bin_name'" >&2; exit 1 ;;
    esac
    case $gui_bin_name in
      *[!a-z0-9-]*) echo "SLK_GUI_BIN must be a file name of a-z, 0-9 and -, got '$gui_bin_name'" >&2; exit 1 ;;
    esac
    ;;
esac
# A caller that needs a sandbox of its own (tools/bench.py deletes cache.db
# between runs) names its volume; the role still picks binary and labels.
# In the agent role that name starts with slk-agent- and is a plain volume
# name, so nothing in the agent role mounts the user role's volume, or a
# folder of the host, as its state.
if [ "$role" = agent ]; then
  case ${SLK_STATE_VOL:-} in
    '' | slk-agent-?*) ;;
    *) echo "SLK_STATE_VOL must start with slk-agent- in the agent role, got '$SLK_STATE_VOL' (the user role's volume takes SLK_ROLE=user)" >&2; exit 1 ;;
  esac
  case ${SLK_STATE_VOL:-} in
    *[!a-z0-9-]*) echo "SLK_STATE_VOL must be a volume name of a-z, 0-9 and -, got '$SLK_STATE_VOL'" >&2; exit 1 ;;
  esac
fi
state_vol=${SLK_STATE_VOL:-$state_vol}
stamp_dir=${XDG_CACHE_HOME:-$HOME/.cache}/slk-sandbox

# The backend mounts the main checkout at its host path, so this checkout
# and every worktree under it run in the one container, at the same paths
# as on the host. Its name is the role's (plus a caller's own state volume,
# as tools/bench.py names one), so runs find it without any lookup. It
# sleeps between runs, costing nothing, and --restart brings it back after
# a docker restart. A container takes no new mounts, so each slk launch
# gets its own directory under one host directory the backend mounts at its
# host path ($launches): link-open spool, and the cwd that slk writes
# slk-debug.log to under SLK_LOG_DIR. The go caches are the named volumes
# every checkout shares.
#
# Every run in it carries SLK_EXEC_ID, which marks the processes it starts
# there; tools/stop-exec.sh stops a run by it.
main=$(cd "$repo" && cd "$(git rev-parse --git-common-dir)/.." && pwd -P)
backend=slk-${role}-backend${SLK_STATE_VOL:+-$SLK_STATE_VOL}
launches=$stamp_dir/$backend

docker_start_wait_secs=60

# What a launch runs from the checkout besides the binary: a restart alone
# brings a change to one of these, with no build.
launcher_files=(tools/run-docker.sh tools/backend.sh tools/stop-exec.sh tools/sync-host-config.sh tools/spool-open)
bridge_file=tools/host-bridge.py

# The port slk gui's page is served at on this Mac, the same after every
# restart: for the user role [gui] port in the host's config.toml, else
# 7740. The agent role, whose launches are many and short, takes a free
# one (0) unless SLK_GUI_PORT names one, as a job that is restarted and
# watched at its port does; it never takes the user role's.
gui_port() {
  local port agent_port
  port=$(awk '/^\[/ { s = ($0 == "[gui]") } s && /^[ \t]*port[ \t]*=/ { sub(/^[^=]*=[ \t]*/, ""); sub(/[^0-9].*/, ""); print; exit }' \
    "$HOME/.config/slk/config.toml" 2>/dev/null || true)
  { [ -n "$port" ] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ]; } 2>/dev/null || port=7740
  if [ "$role" = agent ]; then
    agent_port=${SLK_GUI_PORT:-0}
    case $agent_port in
      *[!0-9]*) echo "SLK_GUI_PORT must be a plain decimal number, got '$agent_port'" >&2; return 1 ;;
    esac
    # Compared as a number: 07740 is the port 7740 to whatever binds it.
    agent_port=$((10#$agent_port))
    if [ "$agent_port" -eq "$port" ]; then
      echo "SLK_GUI_PORT=$SLK_GUI_PORT is the user role's port" >&2
      return 1
    fi
    port=$agent_port
  fi
  echo "$port"
}

docker_answers() {
  docker version -f '{{.Server.Version}}' >/dev/null 2>&1
}

# Returns once docker answers, starting OrbStack first when docker is
# stopped: herdr types a pane's resume command seconds after a Mac logs
# in, before anything has started docker (docs/fork.md, "herdr brings slk
# back after a restart"). Every pane herdr restores runs this at once, so
# a start that loses to another pane's may fail: the wait decides, not the
# start's exit status. A host without OrbStack is left to the error of the
# caller's first docker command.
ensure_docker() {
  local deadline
  docker_answers && return
  command -v orbctl >/dev/null || return 0
  echo "slk: docker is not running, starting OrbStack..." >&2
  orbctl start >&2 || true
  deadline=$((SECONDS + docker_start_wait_secs))
  until docker_answers; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      echo "slk: docker did not answer within ${docker_start_wait_secs}s of starting OrbStack" >&2
      exit 1
    fi
    sleep 0.5
  done
}

# backend_action <exists> <image current> <config current> <running> <busy>,
# each yes or no: what a launch does with the role's backend.
#   create    there is none: it is created
#   start     it is current and stopped: it is started
#   use       it is current and runs
#   warn-use  it is stale and a run is in it: used as it is, with a warning
#   recreate  it is stale and nothing runs in it: removed, then created
# Stale is an image or a slk.config label other than the current one. Busy
# is a process in it that carries SLK_EXEC_ID, as every run and every build
# does, and it decides nothing but warn-use against recreate.
backend_action() {
  local exists=$1 image_current=$2 config_current=$3 running=$4 busy=$5
  if [ "$exists" != yes ]; then
    echo create
  elif [ "$image_current" = yes ] && [ "$config_current" = yes ]; then
    if [ "$running" = yes ]; then echo use; else echo start; fi
  elif [ "$running" = yes ] && [ "$busy" = yes ]; then
    echo warn-use
  else
    echo recreate
  fi
}

# Creates the backend, or starts it when stopped. The slk.config label
# fingerprints everything it was created with but the image, whose ID is
# compared directly; what a run does with the backend it finds is
# backend_action's answer.
ensure_backend() {
  local backend_args config out image_id cid cimage running cconfig err
  local exists=no image_current=no config_current=no busy=no
  case "$repo/" in
    "$main"/*) ;;
    *) echo "the shared backend needs this checkout under its main checkout ($main), got $repo" >&2; exit 1 ;;
  esac
  mkdir -p "$launches"
  backend_args=(--init --restart unless-stopped --label "slk.role=${role}"
    -v "$main":"$main" -v "$launches":"$launches" -v "$state_vol":/state
    -v slk-gomodcache:/go/pkg/mod -v slk-gobuildcache:/root/.cache/go-build)
  config=$(printf '%s\n' "${backend_args[@]}" | shasum | cut -c1-12)
  out=$(docker inspect -f '{{if index . "State"}}{{.Id}} {{.Image}} {{.State.Running}} {{index .Config.Labels "slk.config"}}{{else}}{{.Id}}{{end}}' \
    "$image" "$backend" 2>/dev/null || true)
  { read -r image_id; read -r cid cimage running cconfig; } <<<"$out" || true
  [ -z "$cid" ] || exists=yes
  [ "$cimage" != "$image_id" ] || image_current=yes
  [ "$cconfig" != "$config" ] || config_current=yes
  if [ "$running" = true ]; then running=yes; else running=no; fi
  # Asked only of a stale backend that runs, the one state it decides.
  if [ "$exists$running" = yesyes ] && [ "$image_current$config_current" != yesyes ] &&
    docker exec "$cid" sh -c 'grep -qlz ^SLK_EXEC_ID= /proc/[0-9]*/environ' 2>/dev/null; then
    busy=yes
  fi
  case $(backend_action "$exists" "$image_current" "$config_current" "$running" "$busy") in
    use) return ;;
    start)
      docker start "$cid" >/dev/null
      return
      ;;
    warn-use)
      echo "warning: $backend predates the current image or launcher; it is recreated on a run once nothing runs in it" >&2
      return
      ;;
    # By ID: a run racing this one may already have replaced it.
    recreate) docker rm -f "$cid" >/dev/null 2>&1 || true ;;
    create) ;;
  esac
  # Panes launched together race to create it; the losers wait for the
  # winner's container to run.
  if ! err=$(docker run -d --name "$backend" --label "slk.config=$config" "${backend_args[@]}" \
    "$image" sleep infinity 2>&1 >/dev/null); then
    case "$err" in
      *"is already in use"*) ;;
      *) echo "$err" >&2; exit 1 ;;
    esac
    for _ in $(seq 50); do
      [ "$(docker inspect -f '{{.State.Running}}' "$backend" 2>/dev/null)" = true ] && return
      sleep 0.1
    done
    echo "$backend did not start" >&2
    exit 1
  fi
}

build_flags=(-ldflags="-s -w" -trimpath)

# The build's inputs as one hash: its flags, then every file the build can
# read (test files and testdata aside, embedded assets included) with a
# hash of its content, so a deleted or renamed file, or one whose mtime
# went back, changes it as an edit does. About 50ms on this repo.
source_fingerprint() {
  local files
  files=$(cd "$repo" && find cmd internal go.mod go.sum -type f \
    ! -name '*_test.go' ! -name '.*' ! -path '*/testdata/*' | LC_ALL=C sort)
  { printf '%s\n' "${build_flags[*]}" "$files"
    (cd "$repo" && printf '%s\n' "$files" | git hash-object --no-filters --stdin-paths)
  } | git hash-object --stdin
}

# The fingerprint source_fingerprint gives a checkout that holds commit $1
# and nothing else: the same inputs, read from the commit's tree. A tree
# whose own fingerprint differs from its HEAD's holds an uncommitted build
# input.
commit_fingerprint() {
  local inputs tab
  tab=$(printf '\t')
  inputs=$(cd "$repo" && git -c core.quotepath=off ls-tree -r "$1" -- cmd internal go.mod go.sum |
    awk -F'\t' '
      $1 !~ /^100/ { next } # a link or a submodule, which find -type f leaves out
      { n = split($2, part, "/"); name = part[n] }
      name ~ /_test\.go$/ || name ~ /^\./ || $2 ~ /\/testdata\// { next }
      { split($1, entry, " "); print $2 "\t" entry[3] }' | LC_ALL=C sort -t "$tab" -k1,1)
  { printf '%s\n' "${build_flags[*]}" "$(printf '%s\n' "$inputs" | cut -f1)"
    printf '%s\n' "$inputs" | cut -f2
  } | git hash-object --stdin
}

# record_value <key>: the value of one key=value line of a build record on
# stdin, or nothing.
record_value() {
  sed -n "s/^$1=//p"
}

# build_record <binary>: what the binary at that path is a build of, as
# key=value lines.
#   src     the fingerprint of the sources it was built from (<binary>.src)
#   commit  the commit the checkout held when it was built
#   dirty   yes when the build's inputs were not that commit's
# <binary>.build holds all three since builds write it. A binary from
# before that, or one a launcher from before that rebuilt, has only its
# fingerprint: a record whose src is not <binary>.src is not this
# binary's.
build_record() {
  local bin=$1 src
  src=$(cat "$bin.src" 2>/dev/null) || return 0
  if [ "$(record_value src 2>/dev/null <"$bin.build")" = "$src" ]; then
    cat "$bin.build"
  else
    printf 'src=%s\n' "$src"
  fi
}

# ensure_binary [<bin>]: builds this checkout's slk as bin/<bin> (the
# role's binary when none is named) in the backend when it is
# missing or was built from other sources than the tree holds now:
# bin/<bin>.src records the fingerprint of the sources it was built from,
# and bin/<bin>.build the whole build record (build_record).
# Every launch runs it, and so does tools/refresh-sessions.sh, once, while
# none of its sessions runs.
#
# One build of a binary at a time: launches that find it stale together
# queue on bin/<bin>.lock, a flock held in the backend (so a build that
# dies frees it, and backends of one role share it), and each checks the
# record again once it holds the lock, so only the first builds. The
# build is written beside the binary and renamed over it, so the path
# only ever holds a whole binary. The build carries SLK_EXEC_ID as a run
# does, so a launch that finds the backend stale meanwhile leaves it
# (backend_action).
ensure_binary() {
  local name=${1:-$bin_name} bin fingerprint commit dirty=no
  bin=$repo/bin/$name
  fingerprint=$(source_fingerprint)
  [ -x "$bin" ] && [ "$(cat "$bin.src" 2>/dev/null)" = "$fingerprint" ] && return
  commit=$(cd "$repo" && git rev-parse HEAD)
  [ "$(commit_fingerprint "$commit")" = "$fingerprint" ] || dirty=yes
  docker exec -w "$repo" -e GOFLAGS=-buildvcs=false -e SLK_EXEC_ID="build-$$-$RANDOM" "$backend" sh -c '
    out=$1 fingerprint=$2 commit=$3 dirty=$4; shift 4
    mkdir -p "$(dirname "$out")"
    exec 9>"$out.lock"
    flock -n 9 || { echo "slk: waiting for another launch to build $(basename "$out")..." >&2; flock 9; }
    [ -x "$out" ] && [ "$(cat "$out.src" 2>/dev/null)" = "$fingerprint" ] && exit 0
    echo "slk: $(basename "$out") missing or built from other sources, rebuilding in docker (10-60s)..." >&2
    go build "$@" -o "$out.new" ./cmd/slk && mv -f "$out.new" "$out" || { rm -f "$out.new"; exit 1; }
    printf "src=%s\ncommit=%s\ndirty=%s\n" "$fingerprint" "$commit" "$dirty" >"$out.build"
    echo "$fingerprint" >"$out.src"
  ' sh "bin/$name" "$fingerprint" "$commit" "$dirty" "${build_flags[@]}"
}

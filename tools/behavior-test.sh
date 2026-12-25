#!/usr/bin/env bash
# The behavior tests: the real slk, started with nothing real behind it,
# and looked at only through its interfaces (behavior/README.md).
#
#   tools/behavior-test.sh              every test
#   tools/behavior-test.sh AREA ...     the tests under behavior/tests/AREA
#   tools/behavior-test.sh harness      the harness's own tests
#                                       (behavior/harness/test)
#   tools/behavior-test.sh --slow AREA ...     the slow files of those areas
#                                       too (<name>.slow.test.mjs, whose
#                                       tests wait a minute or more): a run
#                                       of named areas leaves them out and
#                                       says so, a run of every test takes
#                                       them, a mutants run never does
#   tools/behavior-test.sh --doctor     only prove the barriers, start no slk
#   tools/behavior-test.sh --lanes N    test files run at once (default 4)
#
#   tools/behavior-test.sh --list [AREA ...]   every test, by its id, without
#                                       running any; "chrome" marks a
#                                       test whose file takes a Chrome
#   tools/behavior-test.sh --missing FILE      the entries of a catalogue file
#                                       (its "### <area>/<id>" headings) that
#                                       no test declares yet, each with
#                                       its "Shows at"
#   tools/behavior-test.sh --mutants AREA      see each test of AREA fail: its
#                                       tests as slk is, then under each
#                                       mutant of behavior/mutants/AREA
#   tools/behavior-test.sh --mutants AREA/NAME one mutant alone
#
# SLK_BEHAVIOR_BIN=<path> tests another linux build of slk than this
# checkout's (an older one, a broken one, a rewrite) and does not build
# this checkout's. One thing is still built from this checkout: the slk
# with a clock, when a test file of the run asks for one (world(t,
# { clock: true })). Those tests run that slk and not the one given, and
# a line of the run says so.
#
# In a landing's gate (tools/land.sh) a test file that fails runs a second
# time, alone and after the others, and counts as passed if that run
# passes: a line "passed on a second run: FILE (first run failed: its
# tests)" says so, and tools/land.sh keeps it in its list of second runs.
#
# slk runs in a container of the harness's own, on a network with no route
# out, with a fresh volume and an invented token; the fake Slack runs in a
# second container on that network. Building happens in a container of its
# own too, with no network. Everything a run makes in docker is removed at
# its end by the names it wrote down.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$repo"
image=slk-behavior:1
go_image=slk-go:1.26
bin=bin/slk-linux-behavior

lanes=4
doctor=
list=
missing=
mutants=
slow=
areas=()
while [ $# -gt 0 ]; do
  case $1 in
    --doctor) doctor=1 ;;
    --list) list=1 ;;
    --lanes) lanes=$2; shift ;;
    --missing) missing=$2; shift ;;
    --mutants) mutants=$2; shift ;;
    --slow) slow=1 ;;
    -h | --help) sed -n '2,42p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "behavior-test: unknown option $1" >&2; exit 2 ;;
    *) areas+=("$1") ;;
  esac
  shift
done

# node runs with an emptied environment: a test's process is on this Mac,
# and holds nothing of the caller's shell but what is named here (where
# programs, the home folder and temporary files are; which docker; the
# harness's own switches; which Chrome). A world refuses a process that
# holds more (behavior/harness/world.mjs). What names a mutant to a world
# (SLK_BEHAVIOR_BREAK, SLK_BEHAVIOR_HOST_BREAK) is not passed on: only
# the mutants run sets those, for the tests it judges.
sealed_node() {
  local keep=("PATH=$PATH" "HOME=$HOME" "TMPDIR=${TMPDIR:-/tmp}") v
  for v in DOCKER_HOST DOCKER_CONTEXT DOCKER_CONFIG SLK_BEHAVIOR_BIN SLK_BEHAVIOR_RUN_DIR CHROME; do
    [ -z "${!v+set}" ] || keep+=("$v=${!v}")
  done
  env -i "${keep[@]}" node "$@"
}

# The tests are the catalogue: these two read the test files and run
# nothing.
if [ -n "$list" ]; then
  sealed_node behavior/harness/declared.mjs list ${areas[@]+"${areas[@]}"}
  exit
fi
if [ -n "$missing" ]; then
  sealed_node behavior/harness/declared.mjs missing "$missing"
  exit
fi

files=()
[ -z "$mutants" ] || [ -z "$slow" ] || { echo "behavior-test: --slow is not for a mutants run, which never runs a slow file" >&2; exit 2; }
if [ -n "$mutants" ]; then
  [ -d "behavior/tests/${mutants%%/*}" ] || { echo "behavior-test: no area behavior/tests/${mutants%%/*}" >&2; exit 2; }
else
  # Which files a run takes, the slow ones among them or not, is said in
  # one place (behavior/harness/declared.mjs, runFiles).
  listed=$(sealed_node behavior/harness/declared.mjs files ${slow:+--slow} ${areas[@]+"${areas[@]}"}) || exit $?
  while IFS= read -r f; do [ -z "$f" ] || files+=("$f"); done <<<"$listed"
fi
[ -n "$mutants" ] || [ ${#files[@]} -gt 0 ] || { echo "behavior-test: no test files, nothing ran" >&2; exit 1; }

# Before anything is started: no file of the harness names the launcher,
# a shared backend, a signed-in volume or the owner's folders, and
# behavior/tests holds only the catalogue's areas, written by the
# writers' rules.
sealed_node behavior/harness/static-check.mjs

command -v docker >/dev/null || { echo "behavior-test: docker is required" >&2; exit 1; }
docker_version=$(docker version -f '{{.Server.Version}}' 2>/dev/null) || { echo "behavior-test: docker does not answer; start it and run this again" >&2; exit 1; }
# A run's network is made with no gateway address, which docker 28 is the
# first to offer; an older one would leave slk's container a way to every
# port another container publishes.
[ "${docker_version%%.*}" -ge 28 ] 2>/dev/null || { echo "behavior-test: docker $docker_version is too old: the tests need docker 28 or later, the first that makes a network with no gateway address" >&2; exit 1; }

# The image, rebuilt when its Dockerfile changed: the label holds the
# Dockerfile's hash.
want=$(shasum -a 256 behavior/harness/Dockerfile | cut -c1-16)
have=$(docker image inspect -f '{{index .Config.Labels "slk.behavior.dockerfile"}}' "$image" 2>/dev/null || true)
if [ "$have" != "$want" ]; then
  docker image inspect "$go_image" >/dev/null 2>&1 || { echo "behavior-test: the repo's Go image $go_image is missing; the repo's go wrapper builds it on first use" >&2; exit 1; }
  echo "behavior-test: building $image" >&2
  docker build -q --label "slk.behavior.dockerfile=$want" -t "$image" - <behavior/harness/Dockerfile >&2
fi

# The binary, rebuilt when a build input changed: the same flags and
# fingerprint as the launcher's builds (every non-test file under cmd/ and
# internal/, go.mod and go.sum, by content), in a container that mounts
# this checkout and the go caches, with no network.
build_flags=(-ldflags="-s -w" -trimpath)
fingerprint() {
  local inputs
  inputs=$(find cmd internal go.mod go.sum -type f ! -name '*_test.go' ! -name '.*' ! -path '*/testdata/*' | LC_ALL=C sort)
  { printf '%s\n' "${build_flags[*]}" "$inputs"
    printf '%s\n' "$inputs" | git hash-object --no-filters --stdin-paths
  } | git hash-object --stdin
}
beside_a_given_slk=()
[ -z "${SLK_BEHAVIOR_BIN:-}" ] || beside_a_given_slk=(--beside-a-given-slk)
if [ -z "${SLK_BEHAVIOR_BIN:-}" ]; then
  src=$(fingerprint)
  if [ ! -x "$bin" ] || [ "$(cat "$bin.src" 2>/dev/null)" != "$src" ]; then
    echo "behavior-test: building $bin (10-60s)" >&2
    mkdir -p bin
    docker run --rm --name "slk-behavior-build-$$" --label slk.behavior=build --network none \
      -v "$repo":/src -w /src -v slk-gomodcache:/go/pkg/mod -v slk-gobuildcache:/root/.cache/go-build \
      -e GOFLAGS=-buildvcs=false -e GOPROXY=off "$go_image" \
      sh -c 'out=$1 new=$1.new.$2; shift 2; go build "$@" -o "$new" ./cmd/slk && mv -f "$new" "$out" || { rm -f "$new"; exit 1; }' sh "$bin" "$$" "${build_flags[@]}" >&2
    echo "$src" >"$bin.src"
  fi
  SLK_BEHAVIOR_BIN=$repo/$bin
fi
export SLK_BEHAVIOR_BIN

# The run's folder holds each test's ledger of what it made in docker and
# each test's own folder (its certificate authority's key). A test removes
# its own; whatever a killed test left is removed here, by the names in
# its ledger, and then the run's folder. The run is first marked as ended,
# so a test process that is still alive makes nothing more.
#
# A runner that is killed outright (kill -9) runs none of this. Its
# folder says who its runner was, and the next run, at its start, removes
# what the folder's ledgers name and the folder itself once that process
# is gone (behavior/harness/docker.mjs, begin).
SLK_BEHAVIOR_RUN_DIR=$(mktemp -d "${TMPDIR:-/tmp}/slk-behavior-XXXXXX")
export SLK_BEHAVIOR_RUN_DIR
finish() {
  : >>"$SLK_BEHAVIOR_RUN_DIR/ended"
  sealed_node behavior/harness/docker.mjs sweep "$SLK_BEHAVIOR_RUN_DIR" || echo "behavior-test: something of this run is still in docker; its ledger is kept in $SLK_BEHAVIOR_RUN_DIR" >&2
  ls "$SLK_BEHAVIOR_RUN_DIR"/*.ledger >/dev/null 2>&1 || rm -rf "$SLK_BEHAVIOR_RUN_DIR"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP
sealed_node behavior/harness/docker.mjs begin "$SLK_BEHAVIOR_RUN_DIR" $$

# A status is taken with ||, so that an interrupt ends the script by its
# trap (130) and not by node's own exit status. A shell started with the
# interrupt ignored (a background job) cannot trap it: then the status is
# node's, which answers an interrupt with its own status in both branches
# (behavior/harness/run-tests.mjs, world.mjs).
status=0
if [ -n "$doctor" ]; then
  sealed_node behavior/harness/doctor-only.mjs || status=$?
elif [ -n "$mutants" ]; then
  case $mutants in
    */*) sealed_node behavior/harness/mutants.mjs "$go_image" "$lanes" "${mutants%%/*}" "${mutants#*/}" || status=$? ;;
    *) sealed_node behavior/harness/mutants.mjs "$go_image" "$lanes" "$mutants" || status=$? ;;
  esac
else
  # No timeout on a whole test: a page test may wait minutes in the
  # machine's queue for a Chrome. Each wait inside a test has its own.
  # In a landing's gate (tools/land.sh sets PAGE_TEST_LANDING=1, as for
  # the page checks) a test file that failed runs once more, alone, and
  # passes if that run does (behavior/harness/run-tests.mjs).
  # A test file that asks for a clock it can move on gets a second slk,
  # built into the run's folder and nowhere else (behavior/harness/clock.mjs).
  sealed_node behavior/harness/clock.mjs build "$go_image" ${beside_a_given_slk[@]+"${beside_a_given_slk[@]}"} "${files[@]}"
  second=()
  [ "${PAGE_TEST_LANDING:-}" != 1 ] || second=(--second-run)
  sealed_node behavior/harness/run-tests.mjs ${second[@]+"${second[@]}"} "$lanes" "${files[@]}" || status=$?
fi
exit "$status"

#!/usr/bin/env bash
# Tests the fingerprint of a commit (tools/backend.sh) and what
# tools/gui-status.sh says, in a throwaway repository that holds copies of
# the two scripts, with a fake `launchctl` on PATH and launch records it
# writes itself. It starts no docker, no slk and no launchd job.
# tools/tools-test.sh runs it; alone: tools/gui-status-test.sh
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
state=$(mktemp -d)
state=$(cd "$state" && pwd -P)
# Stands in for a launcher: a launch counts as running while its pid does.
sleep 600 &
launcher=$!
trap '{ kill "$launcher" && wait "$launcher"; } 2>/dev/null || true; rm -rf "$state"' EXIT

mkdir -p "$state/fakes" "$state/repo/tools/claude-host" "$state/repo/cmd/slk/testdata" \
  "$state/repo/internal/gui/assets" "$state/repo/docs"
cat >"$state/fakes/launchctl" <<EOF
#!/bin/sh
[ -e "$state/service" ] || { echo "Could not find service" >&2; exit 113; }
printf 'gui/501/slk-gui = {\n\tstate = running\n\truns = 3\n\tpid = %s\n\tlast exit code = 1\n\tendpoints = {\n\t\tstate = active\n\t}\n}\n' "\$(cat "$state/service")"
EOF
chmod +x "$state/fakes/launchctl"

cd "$state/repo"
cp "$repo/tools/backend.sh" "$repo/tools/gui-status.sh" tools/
git init -q -b main
git config user.name test
git config user.email test@example.invalid
echo 'package main' >cmd/slk/main.go
echo 'package main' >cmd/slk/main_test.go
echo fixture >cmd/slk/testdata/fixture.txt
echo hidden >internal/.hidden
echo 'body {}' >internal/gui/assets/page.css
echo 'module example' >go.mod
echo sums >go.sum
echo bridge >tools/host-bridge.py
echo host >tools/claude-host/host.py
echo launcher >tools/run-docker.sh
echo notes >docs/notes.md
ln -s main.go cmd/slk/link.go
git add -A
git commit -qm base
base=$(git rev-parse HEAD)

failed=0
ok() { echo "ok    $1"; }
fail() {
  echo "FAIL  $1"
  failed=1
}
# with_backend <bash>: runs it with tools/backend.sh sourced.
with_backend() {
  PATH="$state/fakes:/usr/bin:/bin" XDG_CACHE_HOME="$state/cache" repo="$state/repo" \
    bash -euo pipefail -c '. "$repo/tools/backend.sh"; '"$1"
}
# same <name> / differs <name>: the working tree's fingerprint against HEAD's.
same() {
  if [ "$(with_backend source_fingerprint)" = "$(with_backend 'commit_fingerprint HEAD')" ]; then ok "$1"; else fail "$1"; fi
}
differs() {
  if [ "$(with_backend source_fingerprint)" != "$(with_backend 'commit_fingerprint HEAD')" ]; then ok "$1"; else fail "$1"; fi
}

same "a clean tree has its commit's fingerprint"
echo '// more' >>cmd/slk/main_test.go
echo more >>cmd/slk/testdata/fixture.txt
echo more >>internal/.hidden
echo more >>docs/notes.md
echo more >>tools/host-bridge.py
same "a test file, testdata, a dot file, a doc and a tool are no build inputs"
git checkout -q .
echo '// more' >>cmd/slk/main.go
differs "an edited Go file is an uncommitted build input"
git checkout -q .
echo 'a {}' >>internal/gui/assets/page.css
differs "an edited page asset is an uncommitted build input"
git checkout -q .
echo 'package main' >cmd/slk/new.go
differs "an untracked Go file is an uncommitted build input"
rm cmd/slk/new.go
git mv cmd/slk/main.go cmd/slk/renamed.go
git commit -qm "rename a Go file"
if [ "$(with_backend 'commit_fingerprint HEAD')" != "$(with_backend "commit_fingerprint $base")" ]; then
  ok "a renamed file changes the commit's fingerprint"
else
  fail "a renamed file changes the commit's fingerprint"
fi
same "the tree after the rename has its commit's fingerprint"
git reset -q --hard "$base"

launches=$state/cache/slk-sandbox/slk-user-backend
# record <src> <commit> <dirty> <launcher commit>: the running launch's record.
record() {
  mkdir -p "$launches/$launcher-1"
  {
    echo "src=$1"
    [ -z "$2" ] || echo "commit=$2"
    [ -z "$3" ] || echo "dirty=$3"
    echo "launcher_commit=$4"
  } >"$launches/$launcher-1/gui-build"
}
# status_says <name> <want>... -- <args>...: the status, run from
# $checkout, holds every <want>.
checkout=$state/repo
status_says() {
  local name=$1 wants=() out want
  shift
  while [ "$1" != -- ]; do
    wants+=("$1")
    shift
  done
  shift
  out=$(PATH="$state/fakes:/usr/bin:/bin" XDG_CACHE_HOME="$state/cache" "$checkout/tools/gui-status.sh" "$@" 2>&1) || true
  for want in "${wants[@]}"; do
    if [[ "$out" != *"$want"* ]]; then
      fail "$name: wanted '$want' in:"
      sed 's/^/        /' <<<"$out"
      return
    fi
  done
  ok "$name"
}
# commit <subject> <file>...: appends a line to each file and commits them.
commit() {
  local subject=$1 file
  shift
  for file in "$@"; do
    echo "$subject" >>"$file"
  done
  git add -A
  git commit -qm "$subject"
}

status_says "nothing runs and no job is loaded" \
  "runs     nothing" "service  slk-gui: not loaded" --
echo "$launcher" >"$state/service"
mkdir -p "$launches/$launcher-1"
status_says "a launch from before the record" \
  "launcher pid $launcher" "build    not recorded" "service  slk-gui: running, pid $launcher, 3 runs, last exit code 1" --
status_says "the agent role has no job unless one is named" "runs     nothing" --  agent

fingerprint=$(with_backend 'commit_fingerprint HEAD')
record "$fingerprint" "$base" no "$base"
status_says "main at the build's commit" \
  "build    ${fingerprint:0:10} of commit ${base:0:7} base" "main     ${base:0:7} base: nothing the build lacks" --
commit "docs only" docs/notes.md
commit "a test only" cmd/slk/main_test.go cmd/slk/testdata/fixture.txt
status_says "commits that change no build input" "2 commits ahead of the build, none changes what runs" --
commit "a page change" internal/gui/assets/page.css
page=$(git rev-parse HEAD)
status_says "a page-only commit" \
  "3 commits ahead of the build, 1 changes what runs: page-only" "${page:0:8}  page " --
commit "a Go change" cmd/slk/main.go go.mod
status_says "a Go commit on a page commit" \
  "4 commits ahead of the build, 2 change what runs: Go, page" "  Go " "  page " --
status_says "against a named commit" "3 commits ahead of the build, 1 changes what runs: page-only" -- --against "$page"
commit "a bridge and a host change" tools/host-bridge.py tools/claude-host/host.py
scripts=$(git rev-parse HEAD)
commit "a launcher change" tools/run-docker.sh
status_says "the scripts a restart brings" \
  "6 commits ahead of the build, 4 change what runs: Go, page, bridge, launcher, claude host" \
  "  bridge, claude host  " "  launcher  " --
record "$fingerprint" "$base" no "$scripts"
status_says "a launch that started after the bridge change runs it" \
  "6 commits ahead of the build, 3 change what runs: Go, page, launcher" --
mkdir -p bin
touch bin/slk-linux-gui.next
echo "$fingerprint" >bin/slk-linux-gui.next.src
printf 'src=%s\ncommit=%s\ndirty=no\n' "$fingerprint" "$page" >bin/slk-linux-gui.next.build
status_says "a build waits beside the app's binary" \
  "waiting  ${fingerprint:0:10} of commit ${page:0:7} a page change" --
git worktree add -q "$state/worktree" -b elsewhere
checkout=$state/worktree
status_says "the same build, asked from a worktree" \
  "waiting  ${fingerprint:0:10} of commit ${page:0:7} a page change" --
checkout=$state/repo
rm bin/slk-linux-gui.next*
status_says "no build waits" "service  slk-gui" --
# Read whole, then searched: grep -q on a pipe can end the status early,
# which pipefail takes for no match.
out=$(PATH="$state/fakes:/usr/bin:/bin" XDG_CACHE_HOME="$state/cache" tools/gui-status.sh)
case $out in
  *waiting*) fail "no build waits: the status names one" ;;
esac
record "$fingerprint" "$base" yes "$base"
status_says "a build with uncommitted inputs" \
  "of commit ${base:0:7} base, plus uncommitted build inputs" "other build inputs than the build" --
record "$fingerprint" "" "" "$base"
status_says "a build with no commit recorded, other inputs" \
  "commit not recorded" "other build inputs than the build" --
record "$(with_backend 'commit_fingerprint HEAD')" "" "" "$base"
status_says "a build with no commit recorded, main's inputs" "the same build inputs as the build" --
record "" "" "" "$base"
status_says "a launch of a binary with no fingerprint" "build    not recorded: the app's binary had no fingerprint" --
git checkout -q -b side "$base"
commit "a commit main lacks" cmd/slk/main.go
record "$(with_backend 'commit_fingerprint HEAD')" "$(git rev-parse HEAD)" no "$(git rev-parse HEAD)"
git checkout -q main
status_says "a build of a commit main does not hold" \
  "6 commits ahead of the build" "holds 1 commit(s) main does not" --
echo 'package main' >cmd/slk/helper.go
git add -A
git commit -qm "a helper"
record "$(with_backend 'commit_fingerprint HEAD')" "$(git rev-parse HEAD)" no "$(git rev-parse HEAD)"
git mv cmd/slk/helper.go cmd/slk/helper_test.go
git commit -qm "a Go file renamed into a test"
status_says "a build input renamed out of the build" "1 commit ahead of the build, 1 changes what runs: Go" --

# The builds main's TestAcrossBinaries checks beside main's on one cache,
# as its file names them: here the newest two commits that changed
# internal/cache, test files apart. A build from before them is said.
# status_lacks <name> <word>: the status does not hold <word>.
status_lacks() {
  local out
  out=$(PATH="$state/fakes:/usr/bin:/bin" XDG_CACHE_HOME="$state/cache" tools/gui-status.sh 2>&1) || true
  case $out in
    *"$2"*)
      fail "$1: '$2' in:"
      sed 's/^/        /' <<<"$out"
      ;;
    *) ok "$1" ;;
  esac
}
# build_at <commit>: the running app is a build of that commit.
build_at() {
  record "$(with_backend "commit_fingerprint $1")" "$1" no "$1"
}
# checked <newest> <since> <paths>: main's test file names that set.
checked() {
  printf 'package cache\n\nconst acrossNewest = %s\n\nconst acrossSince = "%s"\n\nconst acrossPaths = "%s"\n' "$1" "$2" "$3" \
    >internal/cache/acrossbinaries_fork_test.go
  git add -A
  git commit -qm "the set the cache check names"
}
mkdir -p internal/cache
commit "cache one" internal/cache/store.go
cache1=$(git rev-parse HEAD)
build_at "$cache1"
status_lacks "main has no check of older builds on one cache" "  cache    "
commit "cache two" internal/cache/store.go
cache2=$(git rev-parse HEAD)
commit "a cache test only" internal/cache/store_test.go
cache_test=$(git rev-parse HEAD)
commit "cache three" internal/cache/store.go
checked 2 "$cache1" "internal/cache :(exclude)*_test.go"
status_says "a build older than the oldest build the cache check covers" \
  "cache    no check covers this build: it is older than ${cache2:0:7} cache two" \
  "Restart the app on a new build: tools/gui-refresh.sh" --
build_at "$cache2"
status_lacks "the oldest build the cache check covers" "  cache    "
build_at "$cache_test"
status_lacks "a build between two the cache check covers" "  cache    "
checked 5 "$cache2" "internal/cache :(exclude)*_test.go"
build_at "$cache1"
status_says "the cache check covers no build from before the commit it names" \
  "cache    no check covers this build: it is older than ${cache2:0:7} cache two" --
checked 5 "$cache2" ""
status_says "a set the status cannot read" \
  "cache    cannot tell whether a check covers this build" "const acrossPaths" --
cp "$repo/internal/cache/acrossbinaries_fork_test.go" internal/cache/acrossbinaries_fork_test.go
git add -A
git commit -qm "the cache check's own file"
status_says "the cache check's file has the three lines the status reads" \
  "cache    cannot tell whether a check covers this build" "which this repository does not hold" --
kill "$launcher"
wait "$launcher" 2>/dev/null || true
rm "$state/service"
status_says "a record whose launcher is gone" "runs     nothing" --
exit "$failed"

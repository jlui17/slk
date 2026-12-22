#!/usr/bin/env bash
# What CI's test and lint jobs check, at once: go test, go vet and gofmt,
# and that the fork's changes to upstream's files are the listed ones
# (tools/fork-boundary.py).
# go test runs one package's tests one after another, so a package with
# thousands of tests (internal/ui) took minutes on its own while every
# other package had long finished. Here each package with more than
# $GO_CHECK_SHARD tests (default 250) runs as several go test processes,
# each with its share of the tests by -run, side by side.
#
# Usage, from the repo or any worktree:
#   tools/go-check.sh                     # ./...
#   tools/go-check.sh -count=1 ./cmd/slk  # go test flags (in -flag=value
#                                         # form) and packages
# Exit status: nonzero when any of them finds something. gofmt
# rewrites what it finds, as tools/go.sh fmt does, and names the files.
set -uo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
go_sh=$repo/tools/go.sh
shard_size=${GO_CHECK_SHARD:-250}

flags=() pkgs=()
for arg in "$@"; do
  case "$arg" in
    -run | -run=*) echo "go-check runs every test; for some, use tools/go.sh test -run" >&2; exit 2 ;;
    -*) flags+=("$arg") ;;
    *) pkgs+=("$arg") ;;
  esac
done
[ ${#pkgs[@]} -gt 0 ] || pkgs=(./...)

outs=()
cleanup() { rm -f "${outs[@]}"; }
trap cleanup EXIT

# Each job writes to a file of its own; they are printed in order at the
# end, so concurrent output never interleaves.
jobs_pids=()
start_job() {
  local out
  out=$(mktemp)
  outs+=("$out")
  "$@" </dev/null >"$out" 2>&1 &
  jobs_pids+=($!)
}

start_job "$go_sh" vet "${pkgs[@]}"
start_job "$go_sh" fmt "${pkgs[@]}"
start_job "$repo/tools/fork-boundary.py" # the fork's changes to upstream's files are the listed ones

# The test names of every package: `go test -list` prints them, then the
# package's ok line. A package at or under the shard size runs whole, in
# one go test with the others.
list=$(mktemp)
outs+=("$list")
if ! "$go_sh" test -list . ${flags[@]+"${flags[@]}"} "${pkgs[@]}" >"$list" 2>&1; then
  wait
  cat "$list"
  exit 1
fi
whole=()
names=()
while IFS= read -r line; do
  case "$line" in
    ok*)
      pkg=$(awk '{print $2}' <<<"$line")
      if [ ${#names[@]} -le "$shard_size" ]; then
        [ ${#names[@]} -gt 0 ] && whole+=("$pkg")
      else
        shards=$(((${#names[@]} + shard_size - 1) / shard_size))
        for ((s = 0; s < shards; s++)); do
          re=
          for ((i = s; i < ${#names[@]}; i += shards)); do re+="${re:+|}${names[i]}"; done
          start_job "$go_sh" test ${flags[@]+"${flags[@]}"} -run "^($re)\$" "$pkg"
        done
      fi
      names=()
      ;;
    Test* | Example* | Fuzz*) names+=("$line") ;;
  esac
done <"$list"
[ ${#whole[@]} -gt 0 ] && start_job "$go_sh" test ${flags[@]+"${flags[@]}"} "${whole[@]}"

rc=0
for i in "${!jobs_pids[@]}"; do
  wait "${jobs_pids[i]}" || rc=1
done
# vet's and gofmt's output, then each test job's.
fmt_out=${outs[1]}
for out in "${outs[@]}"; do
  [ "$out" = "$list" ] && continue
  grep -v '^Santa host' "$out"
done
if grep -qv '^Santa host' "$fmt_out"; then
  echo "gofmt rewrote the files above" >&2
  rc=1
fi
exit "$rc"

#!/usr/bin/env bash
# Tests tools/machine-has-room.sh with a top and a sysctl of its own on
# PATH, which say what each case hands in: never the machine's own.
# tools/tools-test.sh runs it; alone: tools/machine-has-room-test.sh
set -uo pipefail
unset MACHINE_MIN_IDLE
here=$(cd "$(dirname "$0")" && pwd -P)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/slk-machine-has-room-test.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
cat >"$tmp/top" <<'EOF'
#!/bin/sh
[ -n "$FAKE_IDLE" ] || exit 1
echo "CPU usage: 50.00% user, 20.00% sys, 30.00% idle "
echo "CPU usage: 40.00% user, 10.00% sys, $FAKE_IDLE% idle "
EOF
cat >"$tmp/sysctl" <<'EOF'
#!/bin/sh
echo "$FAKE_PRESSURE"
EOF
chmod +x "$tmp/top" "$tmp/sysctl"

checks=0 failed=0
# case <what> <idle> <pressure> <want exit> <want words>
case_() {
  local out rc
  out=$(PATH="$tmp:$PATH" FAKE_IDLE=$2 FAKE_PRESSURE=$3 "$here/machine-has-room.sh" 2>&1)
  rc=$?
  checks=$((checks + 1))
  if [ "$rc" = "$4" ] && [ "$out" = "$5" ]; then
    printf '  ok    %s\n' "$1"
  else
    failed=$((failed + 1))
    printf '  FAIL  %s\n          got:  %s %s\n          want: %s %s\n' "$1" "$rc" "$out" "$4" "$5"
  fi
}
case_ "the CPU 45% idle, pressure normal: room, from the second sample of top" 45.10 1 0 'machine-has-room: yes: the CPU 45.10% idle over 3 s (room at 30% or more), memory pressure normal'
case_ "30% idle is room" 30.00 1 0 'machine-has-room: yes: the CPU 30.00% idle over 3 s (room at 30% or more), memory pressure normal'
case_ "12% idle: busy" 12.40 1 1 'machine-has-room: no: the CPU 12.40% idle over 3 s (room at 30% or more), memory pressure normal'
case_ "the CPU idle and memory pressure at warn: busy" 80.00 2 1 'machine-has-room: no: the CPU 80.00% idle over 3 s (room at 30% or more), memory pressure level 2, not normal'
case_ "nothing read: it cannot say, exit 2" '' 1 2 'machine-has-room: could not read the CPU (top -l) or the memory pressure (sysctl): this reads a Mac'
out=$(PATH="$tmp:$PATH" FAKE_IDLE=45 FAKE_PRESSURE=1 MACHINE_MIN_IDLE=50 "$here/machine-has-room.sh")
rc=$?
checks=$((checks + 1))
if [ "$rc" = 1 ] && [ "$out" = 'machine-has-room: no: the CPU 45% idle over 3 s (room at 50% or more), memory pressure normal' ]; then
  echo '  ok    MACHINE_MIN_IDLE sets the share'
else
  failed=$((failed + 1))
  printf '  FAIL  MACHINE_MIN_IDLE sets the share\n          got: %s\n' "$out"
fi

if [ "$failed" -gt 0 ]; then
  echo "machine-has-room-test: $failed of $checks checks FAILED"
  exit 1
fi
echo "machine-has-room-test: all $checks checks passed"

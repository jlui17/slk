#!/bin/sh
# Says whether this Mac has room for a heavy run: go-check, a behaviour
# run, a list of page checks, a timing by tools/perf.sh. Exit 0 when it
# has, 1 when it is busy, with one line saying what it read either way.
#
#   tools/machine-has-room.sh && tools/go-check.sh ./...
#
# It has room when the CPU was at least MACHINE_MIN_IDLE percent idle (30)
# over 3 seconds, by top, and the kernel says memory pressure is normal.
# Not the load average: here it reads 40 with the CPU half idle, as the
# threads that wait on files (git, find, Spotlight, the file monitor)
# count in it and use no CPU.
#
# Exit status: 0 room; 1 busy; 2 it could not read the machine (not a
# Mac), so it cannot say.
set -u
min_idle=${MACHINE_MIN_IDLE:-30}

# top's second sample is the CPU over the 3 seconds after the first.
idle=$(top -l 2 -n 0 -s 3 2>/dev/null | awk '/^CPU usage:/ { for (i = 1; i <= NF; i++) if ($(i + 1) ~ /^idle/) v = $i } END { sub(/%/, "", v); print v }')
# 1 normal, 2 warn, 4 critical.
pressure=$(sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null)
if [ -z "$idle" ] || [ -z "$pressure" ]; then
	echo "machine-has-room: could not read the CPU (top -l) or the memory pressure (sysctl): this reads a Mac" >&2
	exit 2
fi
said="the CPU $idle% idle over 3 s (room at $min_idle% or more), memory pressure $([ "$pressure" = 1 ] && echo normal || echo "level $pressure, not normal")"
if [ "$pressure" = 1 ] && awk -v i="$idle" -v m="$min_idle" 'BEGIN { exit !(i >= m) }'; then
	echo "machine-has-room: yes: $said"
	exit 0
fi
echo "machine-has-room: no: $said"
exit 1

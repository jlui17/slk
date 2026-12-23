#!/bin/sh
# The claude host of an slk role, which runs the thread page's Claude Code
# sessions on this Mac and outlives slk (tools/claude-host/host.py):
#
#   tools/claude-host.sh status [user|agent]   what it runs: how many slks are attached, and
#                                              each session's key, state, pid, since (no text)
#   tools/claude-host.sh status [user|agent] --json
#                                              the same as the host answers it, on one line
#   tools/claude-host.sh changes FILE [user|agent]
#                                              what became of each session since the status
#                                              FILE holds (a `status --json`): same process,
#                                              lost and resumed, a new session in its place,
#                                              gone or new, and one line that sums them up;
#                                              "same process" only for a process that lives
#   tools/claude-host.sh stop [user|agent]     stop it and every session it runs
#
# status and changes only read: they attach to nothing and change nothing.
# The role defaults to agent in an agent's session (CLAUDECODE set), else
# user; the agent role's host is this checkout's. A session the stop
# ended stays stopped until you continue it or write to it in its panel:
# slk continues none of them by itself, as it does after a host that died.
case "${1:-}" in
status | changes | stop) ;;
*)
	echo "usage: tools/claude-host.sh status [user|agent] [--json] | changes FILE [user|agent] | stop [user|agent]" >&2
	exit 2
	;;
esac
exec /usr/bin/python3 -I "$(dirname "$0")/claude-host/host.py" "$@"

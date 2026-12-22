#!/bin/sh
# The claude host of an slk role, which runs the thread page's Claude Code
# sessions on this Mac and outlives slk (tools/claude-host/host.py):
#
#   tools/claude-host.sh status [user|agent]   what it runs: key, state, pid, since (no text)
#   tools/claude-host.sh stop [user|agent]     stop it and every session it runs
#
# The role defaults to agent in an agent's session (CLAUDECODE set), else
# user; the agent role's host is this checkout's. A stopped session comes
# back with Continue in its panel.
case "${1:-}" in
status | stop) ;;
*)
	echo "usage: tools/claude-host.sh status|stop [user|agent]" >&2
	exit 2
	;;
esac
exec /usr/bin/python3 -I "$(dirname "$0")/claude-host/host.py" "$@"

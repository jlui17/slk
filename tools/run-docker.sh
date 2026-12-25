#!/usr/bin/env bash
# Run this checkout's slk inside docker with the TUI attached to the current
# terminal — for Santa-lockdown hosts that kill locally built binaries.
#
# Config and cached tokens are seeded ONCE from the host into the role's
# state volume (never the live cache.db: copying a WAL database mid-write can
# tear it, and slk rebuilds the cache from the API). The one exception is the
# config's anthropic_api_key and agent_status_judge_model/_effort, which every
# launch copies in again, or deletes when the host config has none
# (tools/sync-host-config.sh).
# Every pane that runs this
# script in the same role shares that volume, so cross-process flocks are
# exercised for real.
# Reseed by removing the role's backend and then its volume, only while the
# backend runs no launch: docs/developing-on-santa-hosts.md has the check.
#
# Every launch of a role runs as an exec in the role's one long-lived
# container, slk-<role>-backend: tools/host-bridge.py runs it over the
# Docker Engine API with this terminal attached, and stops what it started
# there once this shell is gone. Roles (user, agent) and the backend:
# tools/backend.sh.
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
. "$repo/tools/backend.sh"
ensure_docker

# The seeder container costs ~0.5-1s per launch on Docker Desktop, so a host-side
# stamp keyed by the volume's CreatedAt skips it once seeded. Removing the
# volume changes CreatedAt, so a stamp that outlives its volume can never skip
# seeding a fresh one; the stamp is written only after the seeder succeeds, so
# a concurrent or failed seed just runs the (idempotent) seeder again.
stamp="$stamp_dir/seeded-$state_vol"
if ! vol_created=$(docker volume inspect -f '{{ .CreatedAt }}' "$state_vol" 2>/dev/null); then
  docker volume create "$state_vol" >/dev/null
  vol_created=$(docker volume inspect -f '{{ .CreatedAt }}' "$state_vol")
fi
if [ "$(cat "$stamp" 2>/dev/null)" != "$vol_created" ]; then
  # The agent sandbox seeds from the user sandbox when one exists (config and
  # tokens only, never cache.db) so agent runs exercise the exact state the
  # user's working session has; a fresh machine falls back to the host files.
  # (${arr[@]+"${arr[@]}"} below: macOS ships bash 3.2, where expanding an
  # empty array under set -u dies with "unbound variable".)
  seed_vol=()
  if [ "$role" = agent ] && docker volume inspect slk-test-state >/dev/null 2>&1; then
    seed_vol=(-v slk-test-state:/seed-vol:ro)
  fi

  docker run --rm \
    -v "$state_vol":/state \
    ${seed_vol[@]+"${seed_vol[@]}"} \
    -v "$HOME/.config/slk":/seed/config:ro \
    -v "$HOME/.local/share/slk/tokens":/seed/tokens:ro \
    "$image" sh -c '
      set -e
      [ -e /state/.seeded ] && exit 0
      mkdir -p /state/xdg/config/slk /state/xdg/data/slk/tokens /state/xdg/cache
      if [ -f /seed-vol/xdg/config/slk/config.toml ]; then
        cp /seed-vol/xdg/config/slk/config.toml /state/xdg/config/slk/
        cp /seed-vol/xdg/data/slk/tokens/*.json /state/xdg/data/slk/tokens/
      else
        cp /seed/config/config.toml /state/xdg/config/slk/
        cp /seed/tokens/*.json /state/xdg/data/slk/tokens/
      fi
      touch /state/.seeded'
  mkdir -p "$stamp_dir"
  printf '%s\n' "$vol_created" >"$stamp"
fi

# A run either draws the TUI or runs a CLI subcommand. Only the TUI opens
# links and pastes, so the browser spool watcher and the clipboard bridge
# are TUI-only; the herdr bridge also serves every `slk herdr` command,
# which drive herdr's socket API. Mirrors main.go's dispatch: no args or a
# permalink launches the TUI; `herdr`, `help`, `version`, and anything
# starting with `-` do not. A named subcommand missing here only starts
# slower, it does not break.
tui=1
gui=
case "${1:-}" in
  herdr|help|version|-*) tui= ;;
  gui) tui= # slk gui serves the page with no terminal, unless it only rotates its token or helps
    case "${2:-}" in --new-token|-h|--help|help) ;; *) gui=1 ;; esac ;;
esac
herdr_bridge=$tui
[ "${1:-}" = herdr ] && herdr_bridge=1

ensure_backend
# The app keeps its build (gui_bin_name, tools/backend.sh): its launch
# builds only a binary that is missing, and tools/gui-refresh.sh alone
# replaces one that is there. Every other launch runs the tree's build.
if [ -n "$gui" ] && [ -n "$gui_bin_name" ]; then
  bin_name=$gui_bin_name
  [ -x "$repo/bin/$bin_name" ] || ensure_binary
else
  ensure_binary
fi
# Read here, right after the build check, and kept with the launch below:
# another launch can rebuild bin/<bin> under a running slk, so the file
# says what the next launch gets, not what this one runs.
build=$(build_record "$repo/bin/$bin_name")

# The container has no host timezone, so timestamps render as UTC unless the
# host zone rides in; the image's Debian tzdata resolves the name.
tz="${TZ:-$(readlink /etc/localtime | sed 's|.*/zoneinfo/||')}"


# The ID marks every process this launch starts in the backend, so the
# bridge (and tools/refresh-sessions.sh) can stop exactly those. The
# launch's directory under $launches holds its link-open spool: the
# container has no browser, so slk's $BROWSER, tools/spool-open, drops each
# URL there for the host bridge to open.
exec_id=$$-$RANDOM$RANDOM
spool=$launches/$exec_id
mkdir "$spool"
signalled=
bridge_pid=
tty_state=
cleanup() {
  # The bridge stops the launch in the backend, hands slk's debug log
  # (written in the spool under SLK_LOG_DIR) over and removes the spool,
  # however the launch ends. Signalled (a pane closing, a kill), this shell
  # has half a second before herdr's SIGKILL, less than slk may take to
  # shut down, so it leaves all of that to the bridge, which is out of the
  # pane's session and outlives it. A launch directory still here once the
  # bridge is gone (SIGKILLed, or it never started) is this shell's to
  # clean up; stop-exec.sh signals a run only once, so repeating a stop
  # the bridge already ran is harmless.
  trap '' HUP INT TERM
  if [ -n "$signalled" ] && kill -0 "$bridge_pid" 2>/dev/null; then
    return
  fi
  [ -d "$spool" ] || return 0
  [ -z "$tty_state" ] || stty "$tty_state" 2>/dev/null || true
  docker exec "$backend" sh "$repo/tools/stop-exec.sh" "$exec_id" >/dev/null 2>&1 || true
  if [ -n "${SLK_LOG_DIR:-}" ]; then
    mv "$spool/slk-debug.log" "$SLK_LOG_DIR/" 2>/dev/null || true
  fi
  rm -rf "$spool"
}
trap cleanup EXIT
# A PID-targeted signal must not skip cleanup; `exit` re-routes through the
# EXIT trap.
trap 'signalled=1; exit 129' HUP
trap 'signalled=1; exit 130' INT
trap 'signalled=1; exit 143' TERM

# The thread page's theme files (docs/fork.md, "Theme files"): the backend
# mounts no host config folder, so the launch copies the host's
# page-themes folder (SLK_PAGE_THEMES overrides it) into its own directory,
# and slk reads the copy as the folder it only reads, beside its own
# page-themes folder in the state volume, where Settings saves a theme
# the reader adds. A file put into the host's folder later shows once slk
# starts again. Only the first 33 *.json entries are taken: slk reads 32
# and names the next as skipped. A link is copied as a link, never
# followed, and slk skips it; a file is copied up to one byte past slk's
# cap (616,384 bytes, maxThemeBytes in internal/gui/pagethemes.go: keep
# the two together), so slk names it as too large; anything else is
# left out. A missing folder is no error: the page then offers its
# built-in themes and the ones added in Settings.
themes_env=()
if [ -n "$tui$gui" ]; then
  themes_from=${SLK_PAGE_THEMES:-$HOME/.config/slk/page-themes}
  mkdir "$spool/page-themes"
  n=0
  for f in "$themes_from"/*.json; do
    [ "$n" -lt 33 ] || break
    if [ -L "$f" ]; then
      cp -P "$f" "$spool/page-themes/" || true
    elif [ -f "$f" ]; then
      head -c 616385 "$f" >"$spool/page-themes/${f##*/}" || true
    else
      continue
    fi
    n=$((n + 1))
  done
  themes_env=(-e SLK_PAGE_THEMES="$spool/page-themes")
fi

# What a slk gui launch runs, for tools/gui-status.sh: the build's record
# and the commit whose launcher and bridge these are, in the launch's
# directory. slk gets the build's three values in its environment, which a
# binary from before them ignores; a value from the launcher never goes to
# slk as a new argument, which such a binary would refuse to start with.
build_env=()
if [ -n "$gui" ]; then
  printf '%s\nlauncher_commit=%s\n' "$build" "$(cd "$repo" && git rev-parse HEAD)" >"$spool/gui-build"
  build_env=(-e SLK_BUILD_SRC="$(record_value src <<<"$build")"
    -e SLK_BUILD_COMMIT="$(record_value commit <<<"$build")"
    -e SLK_BUILD_DIRTY="$(record_value dirty <<<"$build")")
fi

# One host-side Python process per launch, tools/host-bridge.py, runs slk
# in the backend over the Docker Engine API with this terminal attached,
# stops it there once this shell is gone, and serves what the container
# can't reach on its own, the first two on ports it reaches as
# host.docker.internal:<port>:
#  - herdr: Docker Desktop does not forward bind-mounted unix sockets across
#    its VM boundary, so the herdr socket rides in over a TCP relay.
#  - clipboard: Ctrl+V smart paste reads the macOS clipboard over HTTP.
#    Darwin only: the bridge reads the clipboard with osascript.
#  - anthropic-token: with no key configured, the model calls use the
#    host's ant login, whose access token the bridge serves over HTTP.
#  - spool: it opens each URL slk drops in the spool.
#  - page: the thread page (the w key) is served in the backend, and the
#    browser on the Mac reaches it at localhost:<port>, which the bridge
#    relays to the same port at OrbStack's name for the backend: a secure
#    context, where <backend>.orb.local is not. No port is published.
bridges=()
if [ -n "$herdr_bridge" ] && [ "${HERDR_ENV:-}" = 1 ] && [ -n "${HERDR_SOCKET_PATH:-}" ] && [ -n "${HERDR_PANE_ID:-}" ]; then
  bridges+=("herdr=$HERDR_SOCKET_PATH")
fi
if [ -n "$tui" ] && [ "$(uname)" = Darwin ]; then
  bridges+=(clipboard)
fi
[ -n "$tui" ] && bridges+=(anthropic-token spool "page=$backend.orb.local")
#  - slk gui: the same, at one port that stays across restarts for the
#    user role, and a free port for the agent role (gui_port,
#    tools/backend.sh). A port taken on the Mac stops the launch before
#    slk starts.
if [ -n "$gui" ]; then
  bridges+=(anthropic-token spool "page=$backend.orb.local:$(gui_port)")
fi
#  - claude-host: the thread page's session panel runs Claude Code on this
#    Mac, in the role's claude host, which outlives the launch
#    (tools/claude-host.sh status|stop). The user role starts the claude found on PATH (a script sees no
#    shell alias); the agent role starts tools/claude-host/fake_claude.py,
#    which makes no model call, unless the launch sets
#    SLK_AGENT_REAL_CLAUDE=1, which only a person, or a session starting
#    a try-it tab for a person's own press, sets. No test or script does.
#    A try launch names the session's folder, command and first message
#    with SLK_CLAUDE_CODE_FOLDER, SLK_CLAUDE_CODE_COMMAND and
#    SLK_CLAUDE_CODE_FIRST_MESSAGE, passed in below only when set; slk
#    reads them only when config.toml sets no [claude_code] key. slk gui
#    follows the same rule. The fake keeps its session files, which
#    Continue needs, in a config folder of its own (CLAUDE_CONFIG_DIR),
#    so neither it nor the host looks in the person's ~/.claude.
if [ -n "$tui$gui" ]; then
  if [ "$role" = user ] || [ "${SLK_AGENT_REAL_CLAUDE:-}" = 1 ]; then
    claude_exe=$(command -v claude || true)
  else
    claude_exe=$repo/tools/claude-host/fake_claude.py
    export CLAUDE_CONFIG_DIR=${XDG_CACHE_HOME:-$HOME/.cache}/slk-sandbox/fake-claude-config
  fi
  case "$claude_exe" in /*) bridges+=("claude-host=$role:$claude_exe") ;; esac
fi

# Terminal identity rides into the container so graphics-protocol detection
# sees the real terminal; the kitty probe's reply comes back over the pty.
# The checkout is the cwd, so slk-debug.log (written to cwd under SLK_DEBUG)
# lands in it.
#
# Headless hooks (tools/smoke.sh composes all three):
#   no host tty  -> slk still gets a pty; its stdin stays detached
#   SLK_LOG_DIR  -> host dir slk-debug.log lands in instead of the checkout,
#                   moved there from the launch's spool when slk exits
#   SLK_TIMEOUT  -> wraps slk in `timeout -s INT <secs>` for a bounded run
#                   that still shuts down cleanly (INT -> tea quit -> tally)
workdir=$repo
[ -n "${SLK_LOG_DIR:-}" ] && workdir=$spool
cmd=("$repo/bin/$bin_name")
# --foreground: slk is not PID 1, and timeout would otherwise move it out of
# the tty's foreground process group (SIGTTIN on read).
[ -n "${SLK_TIMEOUT:-}" ] && cmd=(timeout --foreground -s INT "$SLK_TIMEOUT" "${cmd[@]}")
# Keys changed in the host config reach the volume's copy before slk
# starts, and a key deleted there is deleted from it. Each value rides in by
# name, so argv stays secret-free; exec keeps slk the launch's root
# process, and a failed copy never blocks the launch.
SLK_HOST_CONFIG_KEYS="anthropic_api_key agent_status_judge_model agent_status_judge_effort"
export SLK_HOST_CONFIG_KEYS
config_env=()
for key in $SLK_HOST_CONFIG_KEYS; do
  value=$(sed -n "s/^$key *= *\"\(.*\)\"\$/\1/p" "$HOME/.config/slk/config.toml" 2>/dev/null || true)
  export "SLK_HOST_CONFIG_$key=$value"
  [ -z "$value" ] || config_env+=(-e "SLK_HOST_CONFIG_$key")
done
cmd=(sh -c '"$0" || true; exec "$@"' "$repo/tools/sync-host-config.sh" "${cmd[@]}")
# GOMEMLIMIT: image-decode bursts on a warm cache measured a 974MB RSS
# peak per instance from GC lazily returning pages; the soft ceiling
# trades brief GC pressure during those bursts for a bounded footprint
# when many instances run at once. Wrong if a legitimately live heap
# approaches it (sustained GC thrash) — raise it then.
echo "container: $backend" >&2
echo "exec: $exec_id" >&2
exec_args=(-w "$workdir" \
  -e SLK_EXEC_ID="$exec_id" \
  -e SLK_SPOOL_DIR="$spool" \
  -e BROWSER="$repo/tools/spool-open" \
  -e SLK_HOST_LAUNCHER="$repo/tools/run-docker.sh" \
  -e SLK_ROLE="$role" \
  ${tz:+-e TZ="$tz"} \
  ${SLK_DEBUG:+-e SLK_DEBUG="$SLK_DEBUG"} \
  ${ANTHROPIC_API_KEY:+-e ANTHROPIC_API_KEY} \
  ${SLK_CLAUDE_CODE_FOLDER:+-e SLK_CLAUDE_CODE_FOLDER} \
  ${SLK_CLAUDE_CODE_COMMAND:+-e SLK_CLAUDE_CODE_COMMAND} \
  ${SLK_CLAUDE_CODE_FIRST_MESSAGE:+-e SLK_CLAUDE_CODE_FIRST_MESSAGE} \
  -e SLK_HOST_CONFIG_KEYS \
  ${config_env[@]+"${config_env[@]}"} \
  ${themes_env[@]+"${themes_env[@]}"} \
  ${build_env[@]+"${build_env[@]}"} \
  -e GOMEMLIMIT=400MiB \
  -e XDG_CONFIG_HOME=/state/xdg/config \
  -e XDG_DATA_HOME=/state/xdg/data \
  -e XDG_CACHE_HOME=/state/xdg/cache \
  -e TERM="${TERM:-xterm-256color}" \
  ${TERM_PROGRAM:+-e TERM_PROGRAM="$TERM_PROGRAM"} \
  ${COLORTERM:+-e COLORTERM="$COLORTERM"} \
  ${KITTY_WINDOW_ID:+-e KITTY_WINDOW_ID="$KITTY_WINDOW_ID"} \
  ${COLORTERM_CELL_WIDTH:+-e COLORTERM_CELL_WIDTH="$COLORTERM_CELL_WIDTH"} \
  ${COLORTERM_CELL_HEIGHT:+-e COLORTERM_CELL_HEIGHT="$COLORTERM_CELL_HEIGHT"} \
  "${cmd[@]}" "$@")
# The bridge leaves this pane's session, so the kernel no longer sends it
# SIGWINCH: this shell forwards its own. A trapped signal ends `wait`
# early, hence the loop; the last `wait` returns the exit status bash
# kept. `<&0`: a background job of a non-interactive shell otherwise reads
# /dev/null. No exec: the EXIT trap must run to clean up.
tty_state=$(stty -g 2>/dev/null || true)
python3 "$repo/tools/host-bridge.py" $$ "$backend" "$exec_id" "$spool" \
  ${bridges[@]+"${bridges[@]}"} -- "${exec_args[@]}" <&0 &
bridge_pid=$!
trap 'kill -WINCH "$bridge_pid" 2>/dev/null || true' WINCH
while kill -0 "$bridge_pid" 2>/dev/null; do
  wait "$bridge_pid" || true
done
rc=0
wait "$bridge_pid" || rc=$?
# A signal killed the bridge (or slk, with nothing left to restore the
# terminal): undo slk's screen and modes, host-bridge.py's TERMINAL_RESET.
if [ "$rc" -gt 128 ] && [ -t 1 ]; then
  printf '\033[?1049l\033[?1002l\033[?1003l\033[?1006l\033[?1004l\033[?2004l\033[<u\033[>4;0m\033[0m\033[?25h'
fi
exit "$rc"

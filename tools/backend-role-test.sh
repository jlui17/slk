#!/usr/bin/env bash
# Tests what tools/backend.sh decides before it touches docker: the role a
# launch belongs to and the names that role gets (state volume, binaries,
# backend, port of slk gui) over every setting of the variables that pick
# them, and backend_action over every state of a backend. backend.sh is
# sourced under each setting, which runs no docker command.
# tools/tools-test.sh runs it; alone: tools/backend-role-test.sh
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
state=$(mktemp -d)
trap 'rm -rf "$state"' EXIT
failed=0
fail() {
  echo "FAIL  $*"
  failed=1
}

# A home of the test's own, whose config gives the user role a port that is
# not the default one: the owner's config is never read.
mkdir -p "$state/home/.config/slk"
printf '[gui]\nport = 7755\n' >"$state/home/.config/slk/config.toml"

# The variables that pick a role and its names, and a value "(unset)" for
# one that is not in the environment.
role_vars=(CLAUDECODE SLK_ROLE SLK_STATE_VOL SLK_GUI_BIN SLK_GUI_PORT)
# The other variables backend.sh reads. HOME holds the config the user
# role's port is read from and, with XDG_CACHE_HOME, the launches' folders:
# the table runs under one HOME, so a launch under another HOME is held to
# that HOME's user port. SECONDS and RANDOM are the shell's own.
other_vars=(HOME XDG_CACHE_HOME SECONDS RANDOM)

for name in $(grep -oE '\$\{?[A-Z][A-Z0-9_]+' "$repo/tools/backend.sh" | tr -d '${' | sort -u); do
  case " ${role_vars[*]} ${other_vars[*]} " in
    *" $name "*) ;;
    *) fail "tools/backend.sh reads \$$name, which no table here covers: add it to role_vars with a column of values in tools/backend-role-test.sh, or to other_vars with why it picks none of a role's names" ;;
  esac
done

# names, in a subshell of its own: sources backend.sh under the role
# variables as they are set now, and prints "<role> <state volume> <binary> <gui binary> <backend> <gui
# port>", a gui binary of none as "-". A refusal is the exit status, with
# the reason on stderr.
names() {
  export HOME=$state/home XDG_CACHE_HOME=$state/cache
  . "$repo/tools/backend.sh"
  port=$(gui_port) || exit 1
  echo "$role $state_vol $bin_name ${gui_bin_name:--} $backend $port"
}
set_var() {
  if [ "$2" = "(unset)" ]; then unset "$1"; else export "$1=$2"; fi
}

# The user role's names, read from backend.sh itself.
for name in "${role_vars[@]}"; do unset "$name"; done
read -r _ user_vol user_bin user_gui_bin user_backend user_port < <(SLK_ROLE=user names)
user_names=" $user_vol $user_bin $user_gui_bin $user_backend $user_port "

claudecode_values=("(unset)" "" 1)
slk_role_values=("(unset)" "" agent user root)
# The user role's volume, the agent role's, a sandbox of a caller's own
# with and without the agent role's prefix, and two that docker would read
# as a folder of the host.
vol_values=("(unset)" "" "$user_vol" slk-agent-state slk-agent-bench-state slk-bench-state
  "/var/lib/docker/volumes/$user_vol/_data" "slk-agent-/../$user_vol")
bin_values=("(unset)" "$user_bin" "$user_gui_bin" slk-linux-agent-job "slk-linux-agent-/../$user_gui_bin")
# 0$user_port: the same port to whatever binds it.
port_values=("(unset)" "$user_port" "0$user_port" 7741 "7741x")

# Every combination, one line each: the five settings, then the exit
# status, the names and the reason. One job per setting of
# the first two, side by side.
n=0
for cc in "${claudecode_values[@]}"; do
  for sr in "${slk_role_values[@]}"; do
    n=$((n + 1))
    (
      set_var CLAUDECODE "$cc"
      set_var SLK_ROLE "$sr"
      for vol in "${vol_values[@]}"; do
        set_var SLK_STATE_VOL "$vol"
        for bin in "${bin_values[@]}"; do
          set_var SLK_GUI_BIN "$bin"
          for port in "${port_values[@]}"; do
            set_var SLK_GUI_PORT "$port"
            rc=0
            got=$(names 2>"$state/err.$n") || rc=$?
            err=
            read -r err <"$state/err.$n" || true
            printf '%s|%s|%s|%s|%s|%s|%s|%s\n' "$cc" "$sr" "$vol" "$bin" "$port" "$rc" "$got" "$err"
          done
        done
      done
    ) >"$state/rows.$n" &
  done
done
wait

rows=0 agent_rows=0 unsafe=0 refused=0
while IFS='|' read -r cc sr vol bin port rc got err; do
  rows=$((rows + 1))
  setting="CLAUDECODE=$cc SLK_ROLE=$sr SLK_STATE_VOL=$vol SLK_GUI_BIN=$bin SLK_GUI_PORT=$port"
  read -r role state_vol bin_name gui_bin_name backend gui_port <<<"$got" || true

  # The role: SLK_ROLE's when it names one, else agent in an agent's
  # session (CLAUDECODE set to something), else user.
  case $sr in
    agent | user) want_role=$sr ;;
    "(unset)" | "") if [ "$cc" = 1 ]; then want_role=agent; else want_role=user; fi ;;
    *) want_role=refused ;;
  esac
  if [ "$want_role" = refused ]; then
    [ "$rc" != 0 ] || fail "$setting: not refused, role '$role'"
    continue
  fi

  if [ "$want_role" = user ]; then
    want_vol=$user_vol want_backend=$user_backend
    case $vol in "(unset)" | "") ;; *) want_vol=$vol want_backend=$user_backend-$vol ;; esac
    want="user $want_vol $user_bin $user_gui_bin $want_backend $user_port"
    [ "$rc" = 0 ] && [ "$got" = "$want" ] || fail "$setting: exit $rc, '$got' (want '$want'): $err"
    continue
  fi

  # The agent role. First the rule itself, which holds whatever values the
  # columns above carry: a launch that is not refused has none of the user
  # role's names, a state volume and a backend of the agent role's own
  # prefix, and a binary of the agent role's.
  agent_rows=$((agent_rows + 1))
  if [ "$rc" = 0 ]; then
    why=
    for got_name in $state_vol $bin_name $gui_bin_name $backend $gui_port; do
      case $user_names in
        *" $got_name "*) why="the user role's $got_name" ;;
      esac
    done
    case "$state_vol $bin_name $gui_bin_name $backend" in
      "slk-agent-"[a-z0-9-]*" slk-linux-agent - slk-agent-backend"*) ;;
      "slk-agent-"[a-z0-9-]*" slk-linux-agent slk-linux-agent-"[a-z0-9-]*" slk-agent-backend"*) ;;
      *) why=${why:-"'$got', and a name there is not the agent role's own"} ;;
    esac
    case $state_vol in
      *[!a-z0-9-]*) why=${why:-"'$state_vol' as its state, which docker reads as a folder of the host"} ;;
    esac
    if [ -n "$why" ]; then
      unsafe=$((unsafe + 1)) failed=1
      [ "$unsafe" -gt 10 ] || echo "UNSAFE  $setting: an agent launch gets $why"
    fi
  else
    refused=$((refused + 1))
  fi

  # Then each value: the ones the agent role takes, and what it makes of
  # them; every other one is refused, with a reason that names the variable.
  want_vol=slk-agent-state want_backend=slk-agent-backend want_gui_bin=- want_port=0 blame=
  case $vol in
    "(unset)" | "") ;;
    slk-agent-state | slk-agent-bench-state) want_vol=$vol want_backend=slk-agent-backend-$vol ;;
    *) blame=SLK_STATE_VOL ;;
  esac
  case $bin in
    "(unset)") ;;
    slk-linux-agent-job) want_gui_bin=$bin ;;
    *) blame=${blame:-SLK_GUI_BIN} ;;
  esac
  case $port in
    "(unset)") ;;
    7741) want_port=7741 ;;
    *) blame=${blame:-SLK_GUI_PORT} ;;
  esac
  if [ -n "$blame" ]; then
    # An unsafe one is counted above; here, a value that is safe and still not the agent role's to take.
    [ "$rc" != 0 ] || [ -n "${why:-}" ] || fail "$setting: not refused for $blame, got '$got'"
    [ "$rc" = 0 ] || [[ "$err" == *SLK_* ]] || fail "$setting: refused without naming a variable: $err"
  else
    want="agent $want_vol slk-linux-agent $want_gui_bin $want_backend $want_port"
    [ "$rc" = 0 ] && [ "$got" = "$want" ] || fail "$setting: exit $rc, '$got' (want '$want'): $err"
  fi
done < <(cat "$state"/rows.*)

want_rows=$((${#claudecode_values[@]} * ${#slk_role_values[@]} * ${#vol_values[@]} * ${#bin_values[@]} * ${#port_values[@]}))
[ "$rows" = "$want_rows" ] || fail "the table ran $rows of its $want_rows combinations"
if [ "$unsafe" = 0 ]; then
  echo "ok    $rows combinations of ${role_vars[*]}: of the $agent_rows in the agent role, $refused are refused and none gets a name of the user role's ($user_names)"
else
  echo "FAIL  $unsafe of $rows combinations of ${role_vars[*]} are unsafe (the first ten are above): the agent role takes only names of its own, so refuse the value in tools/backend.sh, where the role's names are set"
fi

# backend_action over every state of a backend: exists, its image is the
# current one, its slk.config is the current one, it runs, a run is in it.
actions=$(
  . "$repo/tools/backend.sh"
  for exists in no yes; do for image in no yes; do for config in no yes; do
    for running in no yes; do for busy in no yes; do
      echo "$exists $image $config $running $busy $(backend_action "$exists" "$image" "$config" "$running" "$busy")"
    done; done
  done; done; done
)
want_actions='no no no no no create
no no no no yes create
no no no yes no create
no no no yes yes create
no no yes no no create
no no yes no yes create
no no yes yes no create
no no yes yes yes create
no yes no no no create
no yes no no yes create
no yes no yes no create
no yes no yes yes create
no yes yes no no create
no yes yes no yes create
no yes yes yes no create
no yes yes yes yes create
yes no no no no recreate
yes no no no yes recreate
yes no no yes no recreate
yes no no yes yes warn-use
yes no yes no no recreate
yes no yes no yes recreate
yes no yes yes no recreate
yes no yes yes yes warn-use
yes yes no no no recreate
yes yes no no yes recreate
yes yes no yes no recreate
yes yes no yes yes warn-use
yes yes yes no no start
yes yes yes no yes start
yes yes yes yes no use
yes yes yes yes yes use'
if [ "$actions" = "$want_actions" ]; then
  echo "ok    backend_action over its 32 states"
else
  fail "backend_action (tools/backend.sh), as: exists, image current, config current, running, busy, action"
  diff <(echo "$want_actions") <(echo "$actions") | sed 's/^</  want /; s/^>/  got  /' | grep '^  '
fi
# The rule the table above spells out: a backend with a run in it is never
# removed.
while read -r exists _ _ running busy action; do
  if [ "$exists$running$busy" = yesyesyes ]; then
    case $action in
      use | warn-use) ;;
      *) fail "backend_action answers '$action' for a backend with a run in it: only use and warn-use leave that run alone" ;;
    esac
  fi
done <<<"$actions"
exit "$failed"

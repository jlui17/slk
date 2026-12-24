#!/usr/bin/env bash
# Tests tools/t3slack in a throwaway repository that holds a copy of it,
# with a fake `docker`, `santactl` and `slk` on PATH that record how they
# were called. It starts no docker and no slk.
# tools/tools-test.sh runs it; alone: tools/t3slack-test.sh
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd -P)
state=$(mktemp -d)
state=$(cd "$state" && pwd -P)
trap 'rm -rf "$state"' EXIT

mkdir -p "$state/fakes" "$state/native" "$state/repo/tools" "$state/repo/bin" "$state/elsewhere/bin" "$state/other/bin"
# docker: `inspect` answers $state/running (no file: no such container);
# every call is one line of $state/calls, and `exec` exits $state/exit,
# having written its arguments to $state/argv, one a line in brackets.
cat >"$state/fakes/docker" <<EOF
#!/bin/sh
printf '%s\n' "\$*" >>"$state/calls"
case \$1 in
  inspect) [ -e "$state/running" ] && cat "$state/running" || exit 1 ;;
  exec)
    for a in "\$@"; do printf '[%s]\n' "\$a"; done >"$state/argv"
    exit "\$(cat "$state/exit" 2>/dev/null || echo 0)" ;;
  *) exit 64 ;;
esac
EOF
printf '#!/bin/sh\nexit 0\n' >"$state/fakes/santactl"
cat >"$state/native/slk" <<EOF
#!/bin/sh
printf 'slk %s\n' "\$*" >>"$state/calls"
EOF
chmod +x "$state/fakes/docker" "$state/fakes/santactl" "$state/native/slk"

cd "$state/repo"
cp "$repo/tools/t3slack" tools/ 2>/dev/null || true
git init -q -b main
git config user.name test
git config user.email test@example.invalid
git add tools
git commit -q --allow-empty -m base
printf '#!/bin/sh\n' >bin/slk-linux-gui
printf '#!/bin/sh\n' >bin/slk-linux-agent
chmod +x bin/slk-linux-gui bin/slk-linux-agent
# A worktree of the checkout, with its own build of the agent role's
# binary, and another repository, which the caller's shell may name.
git worktree add -q "$state/worktree" -b side
mkdir "$state/worktree/bin"
cp bin/slk-linux-agent "$state/worktree/bin/"
git init -q -b main "$state/other"
ln -s "$state/repo/tools/t3slack" "$state/elsewhere/bin/t3slack"
ln -s ../../repo/tools/t3slack "$state/elsewhere/bin/t3slack-relative"
ln -s t3slack-relative "$state/elsewhere/bin/t3slack-twice"

link='https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000200?thread_ts=1765400000.000100&cid=C0KIOSK01'
xdg='-e XDG_CONFIG_HOME=/state/xdg/config -e XDG_DATA_HOME=/state/xdg/data -e XDG_CACHE_HOME=/state/xdg/cache'

failed=0
ok() { echo "ok    $1"; }
fail() {
  echo "FAIL  $1"
  failed=1
}
# run <how> <args...>: runs the script (how: script, its path; link, the
# link to it in another folder; relative, a link to a relative link to
# it, called by a relative path; worktree, the copy in a worktree of the
# checkout; native, on a host with no santactl) from another folder, in
# an agent's shell, and keeps its exit code in $rc, its stderr in
# $state/err and the fakes' calls in $state/calls. With $elsewhere set,
# the shell also names another repository to git and to cd.
elsewhere=
run() {
  local how=$1 path="$state/fakes:/usr/bin:/bin" script="$state/repo/tools/t3slack"
  shift
  [ "$how" != link ] || script="$state/elsewhere/bin/t3slack"
  [ "$how" != relative ] || script="bin/t3slack-twice"
  [ "$how" != worktree ] || script="$state/worktree/tools/t3slack"
  [ "$how" != native ] || path="$state/native:/usr/bin:/bin"
  : >"$state/calls"
  rm -f "$state/argv"
  rc=0
  (
    cd "$state/elsewhere"
    [ -z "$elsewhere" ] || export GIT_DIR="$state/other/.git" GIT_COMMON_DIR="$state/other/.git" GIT_WORK_TREE="$state/other" CDPATH="$state/other"
    PATH=$path SLK_ROLE=agent CLAUDECODE=1 SLK_STATE_VOL=slk-agent-other SLK_GUI_BIN=slk-linux-agent-x \
      "$script" "$@" >"$state/out" 2>"$state/err"
  ) || rc=$?
}
# called <name> <lines>: the fakes were called with exactly these lines.
called() {
  if [ "$(cat "$state/calls")" = "$2" ]; then ok "$1"; else
    fail "$1"
    printf '  the calls:\n%s\n  want:\n%s\n' "$(cat "$state/calls")" "$2"
  fi
}
exits() {
  if [ "$rc" = "$2" ]; then ok "$1"; else fail "$1 (exit $rc, want $2: $(cat "$state/err"))"; fi
}

echo true >"$state/running"
rm -f "$state/exit"

run script pin --group 'my reviews' "$link"
called "an agent's shell reaches the user role's app, with its own binary and every argument as given" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack pin --group my reviews $link"
exits "and exits as the command did" 0

spaced='https://tidewater.slack.com/archives/C0KIOSK01/p1765400000000200?thread_ts=1765400000.000100&cid=C0 KIOSK'
run script pin --group '-my  reviews' "$spaced" ''
want=$(printf '[%s]\n' exec -e SLK_EXEC_ID=t3slack -e XDG_CONFIG_HOME=/state/xdg/config -e XDG_DATA_HOME=/state/xdg/data -e XDG_CACHE_HOME=/state/xdg/cache \
  slk-user-backend "$state/repo/bin/slk-linux-gui" gui t3slack pin --group '-my  reviews' "$spaced" '')
if [ "$(cat "$state/argv" 2>/dev/null)" = "$want" ]; then ok "each argument reaches the command whole: a group that starts with a hyphen and holds two spaces, a link with a space, an empty one"; else
  fail "each argument reaches the command whole"
  printf '  the arguments:\n%s\n  want:\n%s\n' "$(cat "$state/argv" 2>/dev/null)" "$want"
fi

run link threads
called "a link to the script from another folder finds the checkout" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack threads"

run relative threads
called "and so does a link to a relative link, called by a relative path" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack threads"

run worktree threads
called "the script of a worktree reaches the user role's app with the main checkout's binary" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack threads"
run worktree --test-app threads
called "and with --test-app the agent role's app with the worktree's own" \
  "inspect -f {{.State.Running}} slk-agent-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-agent-backend $state/worktree/bin/slk-linux-agent gui t3slack threads"

elsewhere=1
run relative threads
called "a shell whose GIT_DIR, GIT_COMMON_DIR, GIT_WORK_TREE and CDPATH name another repository reaches the same app" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack threads"
run worktree threads
called "from a worktree too" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack threads"
elsewhere=

run script --test-app threads
called "--test-app, first, reaches the agent role's app and is not passed on" \
  "inspect -f {{.State.Running}} slk-agent-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-agent-backend $state/repo/bin/slk-linux-agent gui t3slack threads"

run script threads --test-app
called "--test-app anywhere else is the command's to refuse, at the user role's app" \
  "inspect -f {{.State.Running}} slk-user-backend
exec -e SLK_EXEC_ID=t3slack $xdg slk-user-backend $state/repo/bin/slk-linux-gui gui t3slack threads --test-app"

echo 5 >"$state/exit"
run script threads
exits "the command's exit code is the script's" 5
rm -f "$state/exit"

echo false >"$state/running"
run script threads
exits "a container that does not run is exit 4" 4
called "and nothing is started or run in it" "inspect -f {{.State.Running}} slk-user-backend"
rm -f "$state/running"
run script threads
exits "no container is exit 4" 4
called "and nothing is started" "inspect -f {{.State.Running}} slk-user-backend"

echo true >"$state/running"
rm bin/slk-linux-gui
run script threads
exits "an app with no binary is exit 4" 4
called "and nothing is built or run" ""
printf '#!/bin/sh\n' >bin/slk-linux-gui
chmod +x bin/slk-linux-gui

run native pin "$link"
called "a host with no santactl runs slk itself" "slk gui t3slack pin $link"
run native --test-app threads
exits "where --test-app, which needs the containers, is not complete" 2
called "and runs nothing" ""

if grep -nE 'SLK_ROLE|CLAUDECODE|backend\.sh|run-docker|docker (run|start|build|rm|stop)|go build' tools/t3slack | grep -v '^[0-9]*:#'; then
  fail "the script reads the shell's role, or builds or starts something"
else
  ok "the script reads no role of the shell's, and builds and starts nothing"
fi

exit "$failed"

#!/usr/bin/env bash
# What a role's T3Slack (slk gui) runs, against what main holds. It only
# reads, so any session may run it.
#
#   tools/gui-status.sh [user|agent] [--against REF]
#
# Prints the build the running app was started with, how many commits REF
# (default main) is ahead of that build and what each of them changes,
# whether the build is older than every build REF's check of older builds
# on one cache covers, the build that waits beside the app's binary when
# one does (tools/gui-refresh.sh), and the state of the launchd job that
# keeps the app up: slk-gui for the user role, $SLK_GUI_LABEL for the
# agent role, which has no job of its own.
#
# The build is read from the record the app's launcher wrote for that
# launch (tools/run-docker.sh, gui-build in the launch's directory), never
# from bin/: another launch can rebuild the file there under a running app.
#
# What a commit changes, by the files it touches:
#   page         internal/gui/assets
#   Go           any other build input (tools/backend.sh, source_fingerprint)
#   bridge       tools/host-bridge.py
#   launcher     tools/run-docker.sh and the scripts it runs (launcher_files)
#   claude host  tools/claude-host/host.py
# A page or Go change reaches the app with a build and a restart. The other
# three run from the checkout: a restart alone brings the bridge and the
# launcher, and the claude host changes when it next starts
# (tools/claude-host.sh). So those count only when they are newer than the
# commit the launch started at.
#
# Test: tools/gui-status-test.sh
set -euo pipefail

usage() {
  echo "usage: tools/gui-status.sh [user|agent] [--against REF]" >&2
  exit 2
}

repo=$(cd "$(dirname "$0")/.." && pwd -P)
SLK_ROLE=user
against=main
while [ $# -gt 0 ]; do
  case $1 in
    user | agent) SLK_ROLE=$1 ;;
    --against)
      [ $# -ge 2 ] || usage
      against=$2
      shift
      ;;
    *) usage ;;
  esac
  shift
done
. "$repo/tools/backend.sh"
cd "$repo"

if ! against_commit=$(git rev-parse --verify -q "$against^{commit}"); then
  echo "tools/gui-status.sh: no commit named $against" >&2
  exit 2
fi
# A commit given by its hash is shown once, not as its own name too.
case $against_commit in "$against"*) against=commit ;; esac

label=slk-gui
[ "$role" = user ] || label=${SLK_GUI_LABEL:-}

# The job's state, pid, runs and last exit code, from launchctl print's
# own lines for the job (one tab deep; its endpoints' lines sit deeper).
service=
service_pid=
if [ -n "$label" ]; then
  service=$(launchctl print "gui/$(id -u)/$label" 2>/dev/null | awk -F' = ' '
    /^\tstate = / { state = $2 }
    /^\tpid = / { pid = $2 }
    /^\truns = / { runs = $2 }
    /^\tlast exit code = / { code = $2 }
    END {
      if (state == "") exit
      printf "%s", state
      if (pid != "") printf ", pid %s", pid
      if (runs != "") printf ", %s run%s", runs, (runs == 1 ? "" : "s")
      if (code != "") printf ", last exit code %s", code
      printf "\n%s\n", pid
    }' || true)
  service_pid=$(sed -n 2p <<<"$service")
  service=$(sed -n 1p <<<"$service")
fi
# The last lines of every answer: the build tools/gui-refresh.sh left
# waiting beside the app's binary, when one is there, and the job. The user
# role's app runs from the main checkout, so its binary is there, whichever
# worktree asks. The agent role's test job runs from the checkout that
# started it, taken to be this one.
app=$main/bin/$gui_bin_name
[ "$role" = user ] || app=$repo/bin/$gui_bin_name
waiting_and_service() {
  local waiting commit
  if [ -n "$gui_bin_name" ] && [ -e "$app.next" ]; then
    waiting=$(build_record "$app.next")
    commit=$(record_value commit <<<"$waiting")
    echo "  waiting  $(record_value src <<<"$waiting" | cut -c1-10) of commit $(git log -1 --format='%h %s' "$commit" 2>/dev/null | cut -c1-100): tools/gui-refresh.sh makes it the app's"
  fi
  [ -z "$label" ] || echo "  service  $label: ${service:-not loaded}"
}

# The running app's launch: a launch directory is named for its launcher's
# pid, and only a slk gui launch holds gui-build. The job's own launch
# first; else any whose launcher still runs (slk gui started by hand).
launcher_pid=
record=
live=0
for file in "$launches"/*/gui-build; do
  [ -f "$file" ] || continue
  dir=${file%/gui-build}
  pid=${dir##*/}
  pid=${pid%%-*}
  ps -p "$pid" -o pid= >/dev/null 2>&1 || continue # a directory left behind
  live=$((live + 1))
  if [ -z "$record" ] || [ "$pid" = "$service_pid" ]; then
    record=$file
    launcher_pid=$pid
  fi
done

echo "T3Slack, $role role"
if [ -z "$record" ]; then
  if [ -n "$service_pid" ] && ls -d "$launches/$service_pid"-* >/dev/null 2>&1; then
    echo "  runs     as launcher pid $service_pid, started $(ps -p "$service_pid" -o lstart= | sed 's/  */ /g; s/ $//')"
    echo "  build    not recorded: a launcher from before the record started this launch"
  else
    echo "  runs     nothing: no slk gui launch of this role has a record"
  fi
  waiting_and_service
  exit 0
fi

echo "  runs     as launcher pid $launcher_pid, started $(ps -p "$launcher_pid" -o lstart= | sed 's/  */ /g; s/ $//')"
[ "$live" -eq 1 ] || echo "           ($((live - 1)) more slk gui launch(es) of this role run; slk gui's lock lets one serve)"

src=$(record_value src <"$record")
commit=$(record_value commit <"$record")
dirty=$(record_value dirty <"$record")
launcher_commit=$(record_value launcher_commit <"$record")

# one_line <commit>: its short hash and subject.
one_line() {
  git log -1 --format='%h %s' "$1" | cut -c1-100
}
# Whether REF's build inputs are the build's, said for a build no commit
# stands for.
same_inputs() {
  local inputs="other build inputs than the build"
  [ "$(commit_fingerprint "$against_commit")" != "$src" ] || inputs="the same build inputs as the build"
  printf '  %-8s %s: %s\n' "$against" "$(one_line "$against_commit")" "$inputs"
}

if [ -z "$src" ]; then
  # tools/gui-refresh.sh takes the old fingerprint away before its renames.
  echo "  build    not recorded: the app's binary had no fingerprint when this launch started (a refresh that ended between its renames); tools/gui-refresh.sh builds it again"
  waiting_and_service
  exit 0
fi
if [ -z "$commit" ]; then
  echo "  build    ${src:0:10}, commit not recorded (built before builds recorded their commit)"
  same_inputs
  waiting_and_service
  exit 0
fi
if ! git cat-file -e "$commit^{commit}" 2>/dev/null; then
  echo "  build    ${src:0:10} of commit ${commit:0:8}, which this repository does not hold"
  same_inputs
  waiting_and_service
  exit 0
fi
if [ "$dirty" = yes ]; then
  echo "  build    ${src:0:10} of commit $(one_line "$commit"), plus uncommitted build inputs"
  same_inputs
else
  echo "  build    ${src:0:10} of commit $(one_line "$commit")"
fi

# Commits on REF the build lacks, newest first, each with the kinds of
# change it makes. A merge counts once, by what it brought to REF. A rename
# is listed as the file it removes and the file it adds: a build input
# renamed to a test file leaves the build, and git names only the new file.
scripts_base=$commit
if [ -n "$launcher_commit" ] && git cat-file -e "$launcher_commit^{commit}" 2>/dev/null; then
  scripts_base=$launcher_commit
fi
git log --first-parent -m --no-renames --name-only --format='commit %H %s' "$commit..$against_commit" |
  against=$against tip=$(one_line "$against_commit") launcher_files=${launcher_files[*]} bridge_file=$bridge_file \
    scripts_ahead=$(git rev-list --first-parent "$scripts_base..$against_commit" | tr '\n' ' ') awk '
    function kind(path,    n, part, name) {
      n = split(path, part, "/")
      name = part[n]
      if (path ~ /^(cmd|internal)\// || path == "go.mod" || path == "go.sum") {
        if (name ~ /_test\.go$/ || name ~ /^\./ || path ~ /\/testdata\//) return ""
        return (path ~ /^internal\/gui\/assets\//) ? "page" : "Go"
      }
      if (path == ENVIRON["bridge_file"]) return "bridge"
      if (path == "tools/claude-host/host.py") return "claude host"
      return path in launcher ? "launcher" : ""
    }
    function close_commit(    i, kinds) {
      if (hash == "") return
      for (i = 1; i <= 5; i++) if (order[i] in has) {
        kinds = kinds (kinds == "" ? "" : ", ") order[i]
        all[order[i]] = 1
      }
      if (kinds != "") lines[++changing] = sprintf("             %s  %-11s  %s", substr(hash, 1, 8), kinds, subject)
      split("", has)
    }
    BEGIN {
      split("Go,page,bridge,launcher,claude host", order, ",")
      against = ENVIRON["against"]
      tip = ENVIRON["tip"]
      n = split(ENVIRON["launcher_files"], list, " ")
      for (i = 1; i <= n; i++) launcher[list[i]] = 1
      n = split(ENVIRON["scripts_ahead"], list, " ")
      for (i = 1; i <= n; i++) newer_scripts[list[i]] = 1
    }
    /^commit / {
      close_commit()
      hash = $2
      subject = substr($0, 49, 70)
      ahead++
      next
    }
    $0 != "" {
      k = kind($0)
      if (k == "page" || k == "Go" || (k != "" && hash in newer_scripts)) has[k] = 1
    }
    END {
      close_commit()
      if (!ahead) {
        printf "  %-8s %s: nothing the build lacks\n", against, tip
        exit
      }
      for (i = 1; i <= 5; i++) if (order[i] in all) {
        kinds = kinds (kinds == "" ? "" : ", ") order[i]
      }
      if (kinds == "page") kinds = "page-only"
      printf "  %-8s %s: %d commit%s ahead of the build, ", against, tip, ahead, (ahead == 1 ? "" : "s")
      if (!changing) print "none changes what runs"
      else printf "%d change%s what runs: %s\n", changing, (changing == 1 ? "s" : ""), kinds
      for (i = 1; i <= changing; i++) print lines[i]
    }'
own=$(git rev-list --count "$against_commit..$commit")
[ "$own" -eq 0 ] || echo "           (the build's commit holds $own commit(s) $against does not)"

# The older builds TestAcrossBinaries runs beside REF's on one cache
# (docs/fork.md, "Several builds of slk on one cache") are the newest
# acrossNewest commits of REF's first-parent line that changed
# acrossPaths, none from before acrossSince. The three are read from the
# test's file as REF holds it, their one place. A build from before the
# oldest of those commits shares the cache with REF's slk unchecked.
checked_file=internal/cache/acrossbinaries_fork_test.go
if checked=$(git show "$against_commit:$checked_file" 2>/dev/null); then
  # checked_value <name>: the value of the file's line "const <name> = ...".
  checked_value() {
    sed -n "s/^const $1 = \"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p" <<<"$checked"
  }
  newest=$(checked_value acrossNewest)
  since=$(checked_value acrossSince)
  read -ra paths <<<"$(checked_value acrossPaths)"
  if [ -z "$newest" ] || [ -z "$since" ] || [ ${#paths[@]} -eq 0 ]; then
    echo "  cache    cannot tell whether a check covers this build: this script reads the lines 'const acrossNewest = ', 'const acrossSince = ' and 'const acrossPaths = ' of $checked_file, and $against's has not all three"
  elif ! git cat-file -e "$since^{commit}" 2>/dev/null; then
    echo "  cache    cannot tell whether a check covers this build: acrossSince in $checked_file names commit ${since:0:8}, which this repository does not hold"
  else
    oldest=$(git log --first-parent --format=%H -n "$newest" "$since^..$against_commit" -- "${paths[@]}" | tail -1)
    if [ -n "$oldest" ] && ! git merge-base --is-ancestor "$oldest" "$commit"; then
      echo "  cache    no check covers this build: it is older than $(one_line "$oldest"), the oldest build TestAcrossBinaries runs beside $against's on one cache. Restart the app on a new build: tools/gui-refresh.sh"
    fi
  fi
fi
waiting_and_service

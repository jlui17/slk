// A clock a test can move on: world(t, { clock: true }) starts a slk
// built with one, and w.clock.forward(ms) moves it.
//
// slk is the real slk in every other world. A clock world runs a second
// binary, built here from the same source with two changes that no
// ordinary build of slk can hold:
//
//   - Go's runtime reads its clock, the monotonic one and the wall
//     clock, with a number of nanoseconds added, and a call moves that
//     number on and wakes the scheduler, so a timer that is now due
//     fires. The two runtime files are made from the Go image's own, by
//     the exact edits below, at each build: no copy of Go's files is kept,
//     and an edit that does not match once fails the build.
//   - one file is laid into slk's main package (clock/listener.go.txt),
//     which listens for the moves when SLK_BEHAVIOR_CLOCK names a folder.
//
// The clock binary lives in the run's own folder and nowhere else:
// tools/behavior-test.sh has it built there (build, below) when a test
// file of the run says clock: true, and the run's end removes it. A
// mutants run builds its own beside each mutant a clock test must kill
// (mutants.mjs), in the same way.
//
//   node behavior/harness/clock.mjs build <go image> <test file>...
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { docker, RUNNER } from './docker.mjs';
import { change } from './mutant-file.mjs';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

// A test file asks for the clock in so many words: the runner reads the
// file's text, as it reads which file takes a Chrome.
export const asksForClock = (source) => /\bclock:\s*true\b/.test(source);

// The clock binary of a run, in a folder of the run's that holds nothing
// else but what the build read.
export const clockBinary = (runDir) => path.join(runDir, 'clock', 'slk-linux-behavior-clock');

// What names the folder of the sockets to slk, and that folder in an slk
// container: the container's own, not the volume, which two slk
// containers of a world share.
export const CLOCK_VARIABLE = 'SLK_BEHAVIOR_CLOCK';
export const CLOCK_FOLDER = '/run/slk-behavior-clock';

// namesTheClock is every file of a checkout outside behavior/ that names
// the variable, as the static check's findings. A slk with a clock is
// built and started by the behavior tests alone: the listener it carries
// wakes only when the variable is set, and no file outside behavior/
// names it, tracked or untracked (but for what git ignores).
export function namesTheClock(root) {
  try {
    return execFileSync('git', ['-C', root, 'grep', '-lF', '--untracked', CLOCK_VARIABLE, '--', '.', ':(exclude)behavior'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\n').filter(Boolean).map((file) => `${file} names ${CLOCK_VARIABLE}: a slk with a clock is built and started by the behavior tests alone, and no file outside behavior/ names what it listens by`);
  } catch (e) {
    // git grep ends with 1, and no word, when no file holds it.
    if (e.status === 1 && !e.stderr) return [];
    return [`the checkout could not be searched for ${CLOCK_VARIABLE} outside behavior/, so nothing says that no file there names it: ${(e.stderr || e.message).trim()}`];
  }
}

// On a docker host whose Go image is not for linux/arm64 a run builds no
// slk with a clock and goes on: the build writes why beside where the
// clock binary would be, and a world asked for a clock throws that.
const noClockNote = (runDir) => path.join(path.dirname(clockBinary(runDir)), 'no-clock.txt');
export function whyNoClock(runDir) {
  try {
    return fs.readFileSync(noClockNote(runDir), 'utf8');
  } catch {
    return undefined;
  }
}

// The edits, each the lines to find in a file of Go's runtime, which
// must be there once, and what stands there instead (mutant-file.mjs,
// change). behaviorClock is how far ahead the clock is, in nanoseconds.
// An edit with holds alone changes nothing: the line must be there once.
// It is the line that says which platforms Go builds the file for, so a
// Go that reads linux/arm64's clock in another file fails the build here.
export const EDITS = {
  // The monotonic clock, which every timer is counted on.
  'time_nofake.go': [
    { holds: '//go:build !faketime' },
    { find: 'import "unsafe"', replace: 'import (\n\t"internal/runtime/atomic"\n\t"unsafe"\n)' },
    {
      find: 'func nanotime() int64 {\n\treturn nanotime1()\n}',
      replace: `func nanotime() int64 {
	return nanotime1() + behaviorClock.Load()
}

var behaviorClock atomic.Int64

// behaviorClockTo moves the clock on until it is ns nanoseconds ahead,
// never back, wakes a thread that sleeps until the next timer, and
// answers how far ahead the clock is.
//
//go:linkname behaviorClockTo
func behaviorClockTo(ns int64) int64 {
	for {
		ahead := behaviorClock.Load()
		if ns <= ahead {
			return ahead
		}
		if behaviorClock.CompareAndSwap(ahead, ns) {
			wakeNetPoller(0)
			return ns
		}
	}
}`,
    },
  ],
  // The wall clock, read with the monotonic one: the number is taken
  // once, so no reading has one moved and the other not.
  'timestub.go': [
    { holds: '//go:build !faketime && !windows && !(linux && amd64) && !plan9' },
    {
      find: '\tsec, nsec = walltime()\n\treturn sec, nsec, nanotime()',
      replace: `	sec, nsec = walltime()
	ahead := behaviorClock.Load()
	n := int64(nsec) + ahead%1e9
	return sec + ahead/1e9 + n/1e9, int32(n % 1e9), nanotime1() + ahead`,
    },
  ],
};

// patched answers a runtime file of the Go image's with its edits made.
export function patched(file, source, goVersion) {
  return EDITS[file].reduce((text, { holds, find = holds, replace = '' }) => {
    try {
      const changed = change(text, find, replace);
      return holds ? text : changed;
    } catch (e) {
      throw new Error(`Go's clock files changed, make the patch again: runtime/${file} of ${goVersion}: ${e.message} (${JSON.stringify(find)}). The edits are in behavior/harness/clock.mjs`);
    }
  }, source);
}

// The patch is for one platform: elsewhere Go reads the wall clock in
// another file, which no edit here reaches.
export function onlyLinuxArm64(os, arch) {
  if (os !== 'linux' || arch !== 'arm64') throw Object.assign(new Error(`no slk with a clock is built for ${os}/${arch}: the clock is patched into the files Go's runtime reads its clock from on linux/arm64, and on ${os}/${arch} Go reads the wall clock elsewhere (on linux/amd64, in assembly), where it would stay unmoved`), { otherPlatform: true });
}

// READ is the command that prints, in a container of the Go image, what
// a clock build is made from: the platform, Go's folder and version, and
// the runtime's files the edits are for.
const RUNTIME_FILES = Object.keys(EDITS);
export const READ = ['sh', '-c', 'go env GOOS GOARCH GOROOT GOVERSION && for f in "$@"; do echo "=== $f" && cat "$(go env GOROOT)/src/runtime/$f"; done', 'sh', ...RUNTIME_FILES];

// overlayOf answers the files of a clock build's overlay folder, by
// name, from what READ printed: the two runtime files with their edits
// made, the listener, and overlay.json, which lays them over Go's files
// and into slk's main package (the checkout is at /src). at is where the
// folder is in the build's container.
export function overlayOf(read, at) {
  const [facts, ...texts] = read.split(/^=== .*\n/m);
  const [os, arch, goroot, goVersion] = facts.trim().split('\n');
  onlyLinuxArm64(os, arch);
  const files = { 'listener.go.txt': fs.readFileSync(path.join(repo, 'behavior/harness/clock/listener.go.txt'), 'utf8') };
  const replace = { '/src/cmd/slk/zz_behavior_clock.go': `${at}/listener.go.txt` };
  RUNTIME_FILES.forEach((file, i) => {
    files[file] = patched(file, texts[i] ?? '', goVersion);
    replace[`${goroot}/src/runtime/${file}`] = `${at}/${file}`;
  });
  return { ...files, 'overlay.json': JSON.stringify({ Replace: replace }) };
}

// clockBuild is the build's command, in a container whose overlay folder
// is at: the same flags as the runner's own build of slk
// (tools/behavior-test.sh).
export const clockBuild = (at, out) => ['go', 'build', '-overlay', `${at}/overlay.json`, '-ldflags=-s -w', '-trimpath', '-o', out, './cmd/slk'];

// build makes the run's clock binary, in the run's own folder, in
// containers with no network: one reads the Go image's two files, one
// builds, with the checkout read-only, the run's clock folder and the
// two go caches as its only mounts. It answers the binary, or nothing
// where the Go image is for another platform: then the run's folder
// says why (whyNoClock) and nothing was built.
export function build(goImage, runDir) {
  if (!runDir || !fs.existsSync(path.join(runDir, RUNNER))) throw new Error(`a slk with a clock is built into a run's own folder, which its runner made and names in SLK_BEHAVIOR_RUN_DIR, and nowhere else: ${runDir || 'no folder'} is not one`);
  const dir = path.dirname(clockBinary(runDir));
  const run = (name, args, command) => execFileSync('docker', ['run', '--rm', '--name', `slk-behavior-clock-${name}-${process.pid}`, '--label', 'slk.behavior=build', '--network', 'none', ...args, goImage, ...command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 32 * 1024 * 1024 });
  fs.mkdirSync(dir, { recursive: true });
  let overlay;
  try {
    overlay = overlayOf(run('read', [], READ), '/clock');
  } catch (e) {
    if (!e.otherPlatform) throw e;
    fs.writeFileSync(noClockNote(runDir), e.message);
    return undefined;
  }
  for (const [file, text] of Object.entries(overlay)) fs.writeFileSync(path.join(dir, file), text);
  run('build', ['-v', `${repo}:/src:ro`, '-w', '/src', '-v', `${dir}:/clock`, '-v', 'slk-gomodcache:/go/pkg/mod', '-v', 'slk-gobuildcache:/root/.cache/go-build', '-e', 'GOFLAGS=-buildvcs=false', '-e', 'GOPROXY=off'], clockBuild('/clock', `/clock/${path.basename(clockBinary(runDir))}`));
  return clockBinary(runDir);
}

// The run's certificate ends two days after a world is made
// (certs.mjs): slk whose clock is past that refuses the fake Slack, so
// a clock is moved a day and a half at most.
export const MOST_AHEAD = 36 * 3600 * 1000;

// worldClock is a world's w.clock. on says the world was made with
// clock: true; containers are its slk containers, and slk is what runs
// as slk in each.
export function worldClock(on, containers, slk) {
  let ahead = 0;
  // In one slk container: the file a slk started later reads, then every
  // slk process there by its socket. A socket whose process is gone is
  // taken away. Then every running slk process that has no socket, "deaf":
  // one that only now started has two seconds to open its own.
  const MOVE = `ms=$1; dir=$2; slk=$3
printf '%s\\n' "$ms" >"$dir/moved.new" && mv "$dir/moved.new" "$dir/moved" || exit 1
for s in "$dir"/*.sock; do
  [ -e "$s" ] || continue
  pid=\${s##*/}; pid=\${pid%.sock}
  [ -d "/proc/$pid" ] || { rm -f "$s"; continue; }
  echo "$pid $(printf '%s\\n' "$ms" | socat -t 5 - "UNIX-CONNECT:$s" 2>&1)"
done
for p in /proc/[0-9]*; do
  pid=\${p#/proc/}
  [ "$(readlink "$p/exe" 2>/dev/null)" = "$slk" ] || continue
  tries=0
  while [ ! -e "$dir/$pid.sock" ] && [ -d "$p" ] && [ $tries -lt 20 ]; do sleep 0.1; tries=$((tries + 1)); done
  [ -e "$dir/$pid.sock" ] || [ ! -d "$p" ] || echo "$pid deaf"
done`;
  return {
    // forward moves the clock of every slk process of the world on by ms,
    // a whole number of milliseconds, and answers { ahead, slks }: how far
    // the world's clock is ahead of the real one now, and how many slk
    // processes were moved, none when none runs. A slk started later
    // starts that far ahead. It throws when a slk process runs that does
    // not listen for the clock, after it moved the others: a test never
    // goes on beside a slk whose clock stayed.
    forward: async (ms) => {
      if (!on) throw new Error('this world has no clock to move: world(t, { clock: true }) starts a slk built with one');
      if (typeof ms !== 'number' || !Number.isInteger(ms) || ms < 0) throw new Error(`forward takes a whole number of milliseconds, zero or more, and ${typeof ms === 'string' ? JSON.stringify(ms) : String(ms)} is not one: no clock was moved`);
      if (ahead + ms > MOST_AHEAD) throw new Error(`the clock would be ${(ahead + ms) / 3600000} hours ahead, and 36 is the most: the run's own certificate ends two days after the world was made, and slk past that refuses the fake Slack. No clock was moved`);
      ahead += ms;
      let slks = 0;
      const deaf = [];
      let deafOnes = 0;
      for (const container of containers) {
        const moved = await docker(['exec', container, 'sh', '-c', MOVE, 'sh', String(ahead), CLOCK_FOLDER, slk]);
        const pids = [];
        for (const line of moved.stdout.split('\n').filter(Boolean)) {
          const [, pid, answer] = /^(\d+) (.*)$/.exec(line) || [];
          // A process that ended and is not yet buried refuses.
          if (/Connection refused/.test(answer)) continue;
          if (answer === 'deaf') pids.push(pid);
          else if (answer !== `ok ${ahead}`) throw new Error(`the clock of the slk process ${pid} in ${container} was not moved ${ahead} ms ahead: it answered "${line}"`);
          else slks++;
        }
        deafOnes += pids.length;
        if (pids.length) deaf.push(`${pids.length} slk process${pids.length > 1 ? 'es' : ''} in ${container} do${pids.length > 1 ? '' : 'es'} not listen for the clock (pid${pids.length > 1 ? 's' : ''} ${pids.join(', ')})`);
      }
      if (deaf.length) throw new Error(`${deaf.join(', and ')}: ${deafOnes > 1 ? 'they were' : 'it was'} started without ${CLOCK_VARIABLE} naming the world's folder, or built without the listener. ${slks} slk process${slks === 1 ? ' was' : 'es were'} moved, ${ahead} ms ahead`);
      return { ahead, slks };
    },
  };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [command, goImage, ...rest] = process.argv.slice(2);
  if (command !== 'build' || !goImage) {
    console.error('usage: node behavior/harness/clock.mjs build <go image> [--beside-a-given-slk] <test file>...');
    process.exit(2);
  }
  // --beside-a-given-slk: the run was given its slk (SLK_BEHAVIOR_BIN),
  // and the slk with a clock is still built from this checkout.
  const files = rest.filter((f) => f !== '--beside-a-given-slk');
  const asking = files.filter((f) => asksForClock(fs.readFileSync(f, 'utf8')));
  if (asking.length) {
    const s = asking.length > 1 ? '' : 's';
    const thatAsk = `${asking.length} test file${asking.length > 1 ? 's' : ''} that ask${s}`;
    if (files.length < rest.length) console.error(`behavior-test: SLK_BEHAVIOR_BIN gives the slk that every other world runs: the ${thatAsk} for a clock run${s} this checkout's slk, built with one`);
    const started = Date.now();
    const runDir = process.env.SLK_BEHAVIOR_RUN_DIR;
    try {
      if (build(goImage, runDir)) console.error(`behavior-test: built a slk with a clock for ${thatAsk} for one (${((Date.now() - started) / 1000).toFixed(1)} s)`);
      else console.error(`behavior-test: ${whyNoClock(runDir)}. The ${thatAsk} for a clock fail${s} saying so`);
    } catch (e) {
      console.error(`behavior-test: ${e.message}`);
      process.exit(1);
    }
  }
}

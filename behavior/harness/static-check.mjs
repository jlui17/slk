// No file of the harness may name what could put the owner's real Slack
// behind a test: the launcher and its helpers, which seed a volume with
// his real tokens; the two shared backend containers and the go wrapper
// that runs inside one; the two signed-in state volumes; and his config
// and data folders on the Mac. A file that needs slk running uses the
// harness's own container (world.mjs) instead.
//
// It also keeps behavior/tests to the catalogue's areas: a test of the
// harness itself lives in behavior/harness/test.
//
// This catches a mistake, not an attack: a name written in pieces gets
// past it. The doctor (doctor.mjs) is what checks the running container.
//
//   node behavior/harness/static-check.mjs    exits 1 on any finding
import fs from 'node:fs';
import path from 'node:path';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
// This file is the one place the names are written down.
const SELF = 'behavior/harness/static-check.mjs';

export const FORBIDDEN = [
  'run-docker.sh', 'backend.sh', 'go.sh', 'go-check.sh', 'refresh-sessions.sh', 'gui-refresh.sh', 'sync-host-config.sh', 'host-bridge.py', 'smoke.sh',
  'slk-agent-backend', 'slk-user-backend',
  'slk-agent-state', 'slk-test-state',
  '.config/slk', '.local/share/slk',
];
// Any slk binary under bin/ but the harness's own, slk-linux-behavior.
export const OTHER_BINARY = /bin\/slk-linux(?!-behavior)/;
// The areas of the behavior catalogue: the only folders behavior/tests holds.
export const AREAS = [
  'composer', 'config', 'conversation', 'gate', 'groups-and-drag', 'herdr', 'inbox', 'keys-and-commands', 'launch-and-dev-tools', 'list', 'message-acts', 'pinned-sidebar', 'search-and-jump',
  'session-host', 'session-options-and-resume', 'session-panel', 'shared-cache', 'slack-wire', 'snooze-and-settle', 'themes-and-looks', 'thread-status', 'tui-apps', 'tui-reading', 'views', 'way-in', 'wire',
];
// Two names it must find and one it must let by, for the check's own test.
export const BINARY_SAMPLES = { found: ['bin/slk-linux-agent', 'bin/slk-linux'], allowed: ['bin/slk-linux-behavior'] };

function files(dir) {
  return fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

// findings is every forbidden name in the harness's files, as
// "file:line names <name>", and every entry of behavior/tests that is not
// one of the catalogue's areas.
export function findings() {
  const out = [];
  for (const e of fs.readdirSync(path.join(repo, 'behavior/tests'))) if (!AREAS.includes(e)) out.push(`behavior/tests/${e} is not an area of the catalogue`);
  for (const file of [...files('behavior'), 'tools/behavior-test.sh']) {
    if (file === SELF) continue;
    const lines = fs.readFileSync(path.join(repo, file), 'utf8').split('\n');
    lines.forEach((line, i) => {
      for (const name of FORBIDDEN) if (line.includes(name)) out.push(`${file}:${i + 1} names ${name}`);
      if (OTHER_BINARY.test(line)) out.push(`${file}:${i + 1} names a binary that is not the harness's own`);
    });
  }
  return out;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const found = findings();
  for (const f of found) console.error(`behavior-test: ${f}`);
  if (found.length) {
    console.error('behavior-test: a behavior test never uses the launcher, a shared backend, a signed-in volume or the owner\'s folders (start slk through behavior/harness/world.mjs), and behavior/tests holds only the catalogue\'s areas.');
    process.exit(1);
  }
}

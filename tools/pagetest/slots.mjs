// The machine's queue of slots for page checks. A check's Chrome runs
// only while its process holds a slot (lib.mjs, browser()), so every
// check on the machine is held to MACHINE_MAX at once, however it was
// started (the runner's lanes, tools/page-test.sh NAME, node NAME.mjs)
// and from whichever checkout, and they are served in the order they
// asked, a landing's first, but for a quiet waiter that no slot can
// serve while a landing runs (below). A checkout whose lib.mjs is older
// than this file takes no slot and is not counted.
//
//   node tools/pagetest/slots.mjs status   who holds a slot, who waits
//
// The state is files under DIR, each named for the process it belongs to
// (<id> is <pid>-<random>), with what it is running inside:
//
//   held/<id>[.quiet]             a slot, held
//   queue/<number>.<id>[.quiet]   a waiter's ticket; the lowest is served
//   choosing/<id>                 a waiter picking its number
//
// A held slot's text is a line of JSON: pid, since, what, and "landing":
// true when a landing's check holds it; a quiet slot's says "quietUntil",
// the time it keeps the others out until (below). The names stay as they
// are: a copy of this file in another checkout reads them, and one from
// before a field reads past it.
//
// Only the waiter with the lowest ticket takes a slot, and only while
// fewer than the cap are held, so no two count the held slots at once
// and nothing needs a lock. A waiter picks its number while it says it is
// choosing: above every ticket it sees, and no lower than the time. It
// takes its turn only when nobody is choosing and its ticket is the
// lowest (Lamport's bakery): without the choosing mark, a ticket written
// late with a lower number could come up after another waiter had seen
// itself first.
//
// A landing's checks go first (tools/land.sh sets PAGE_TEST_LANDING=1 for
// its gate, and nothing else does): their tickets count up from 1, and
// every other ticket's number is a time, so each waiter sees them ahead
// of its own, one that runs an older copy of this file too. Such a
// ticket is the one kind written below a ticket already there, so the
// waiter that was first may have seen itself first a moment before and
// be taking a slot now. A landing's check counts that waiter as holding
// one for TAKING_MS after it wrote its ticket, while anyone else waits:
// it takes a slot then only when two are free, the other waiters take
// none until it has, and the cap holds. After that it takes the last free
// slot: a waiter's look at the queue and its write of its slot are a few
// file operations, so one that looked before the landing's ticket was
// there has taken its slot by then, and one that looks later sees the
// ticket ahead of its own. A landing's check that finds one slot free
// within those 3 s leaves it empty until they end. Counted for as long
// as anyone waited, which on
// this machine is always, one slot of the cap stood empty whenever a
// landing's check was first (114 of 208 samples, 15 s apart, read in an
// hour with landings running).
// That waiter is not counted as quiet, which would hold the landing to
// QUIET_OTHERS slots for as long as a quiet waiter is first of the
// others: a quiet waiter that was taking its slot at that moment can
// get one more beside it than QUIET_OTHERS, for one check. A landing's
// quiet check counts that waiter toward the cap and not toward
// QUIET_OTHERS, for the same reason: it takes its slot with
// QUIET_OTHERS others held, as any quiet waiter does. Counted there it
// took one only with QUIET_OTHERS - 1, and three long checks that held
// their slots kept it, and everyone behind it, waiting for as long as
// they ran.
//
// A quiet waiter that is first holds up everyone behind it until its
// quiet moment, and a check can hold its slot for 40 minutes and more.
// It holds them up for QUIET_WAIT_MS at most: once it has been first
// for that long, and not passed (below), it takes its slot beside the
// checks that are left, and answers how many they are, more than
// QUIET_OTHERS (the runner marks a failure of such a run as not quiet:
// tools/page-test-run.mjs). Nobody takes a slot beside it then, as
// beside any quiet slot, so the others it runs with are those that
// outlasted its wait. A waiter that runs an older copy waits for its
// quiet moment however long that takes.
//
// A quiet slot keeps the others out for its first QUIET_HOLD_MS, not for
// as long as its check runs: after that they take slots up to the cap,
// and the runner says of the run how many came (NOT QUIET THROUGHOUT:
// tools/page-test-run.mjs). One told to wait for its quiet moment however
// long (PAGE_TEST_QUIET=wait) keeps them out while it holds its slot, and
// so does one that an older copy took: neither's text says quietUntil. A
// waiter that runs an older copy waits for a quiet slot to come back.
//
// A quiet waiter holds up the waiters behind it only while their ending
// could bring its quiet moment. While a landing's checks hold more than
// QUIET_OTHERS slots it can have none, whatever the others do, so a
// waiter that is not quiet and has only such quiet waiters ahead (quiet,
// and no landing's) takes a slot as if they were not there: up to the
// cap, in the order those waiters asked, and behind every ticket of a
// landing's. Once the landing holds QUIET_OTHERS or fewer nobody passes
// the quiet waiter, the slots drain and it takes its own. Without this
// a landing that ran its checks on 8 lanes left the other 8 slots empty
// for as long as a quiet waiter was first of the others. A held slot
// with no landing field (an older copy wrote it) is not a landing's, and
// a waiter that runs an older copy passes nobody: it waits behind the
// quiet one, and so do the waiters behind it.
//
// The quiet waiter and one waiter passing it can then take a slot at
// the same moment, when the landing's slot that made it QUIET_OTHERS
// came back between their two looks: that quiet check too runs with one
// more beside it (two, if a landing's ticket was also written at that
// moment, as above). Nor is the cap a ceiling: each waiter that takes
// its slot on a look made before another's ticket or slot was written
// takes one beyond it, so two at once take two. A quiet waiter whose
// QUIET_WAIT_MS ran out takes its slot with up to MACHINE_MAX - 1 others
// held, so it and a waiter passing it can make MACHINE_MAX + 1, and a
// waiter stalled past TAKING_MS (below) one more.
//
// A slot goes back when its process exits. A process that was killed
// leaves its files: whoever lists a folder next removes each file whose
// process is gone, so a killed holder's slot is free at the next waiter's
// look, POLL_MS later at most. A pid the system gave to another process
// since reads as alive, and that slot stays held until the other process
// ends: status prints each holder's age.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DIR = path.join(os.homedir(), '.cache', 'slk-sandbox', 'page-test-slots');
// How many page checks run at once on the machine. Measured (docs/fork.md,
// "Running the page checks at once").
export const MACHINE_MAX = 16;
// A quiet taker (PAGE_TEST_QUIET=1: the runner's alone runs, and the
// second run a landing's gate gives a failed check, tools/page-test.sh)
// waits at the head of the queue until this many others at most hold a
// slot, and while it holds its own nobody else takes one above that. A
// first number, not measured: TIMING_ROWS is the data to set it from.
export const QUIET_OTHERS = 3;
// How long a quiet waiter that is first holds the others up for its
// quiet moment before it takes a slot beside those still held, and how
// long its slot then keeps the others out. Measured (docs/fork.md,
// "Timing rows").
export const QUIET_WAIT_MS = 60_000;
export const QUIET_HOLD_MS = 3 * 60_000;
// Every row that failed on the runner's lanes and passed alone, a line
// each (tools/page-test-run.mjs writes them).
export const TIMING_ROWS = path.join(DIR, 'timing-rows.jsonl');
// A ticket numbered under this is a landing's: the others' numbers are
// times, in ms.
const LANDING_BELOW = 1e12;
const POLL_MS = 200;
// How long a landing's waiter counts a waiter that may be taking a slot
// (above). Each waiter stalled between those file operations for longer
// takes one slot beyond the cap, for one check: two stalled at once take
// two. Measured, a waiter's look at the queue to its write of its slot
// took at most 25 ms in 600 takes at a load of 10 to 13.
export const TAKING_MS = 3000;
// A waiter still waiting after this fails, naming the holders: longer
// than any queue of real checks, each of which ends at its deadline.
const WAIT_MAX_MS = 30 * 60_000;

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const pidOf = (name) => Number(name.match(/(\d+)-[0-9a-f]+(?:\.quiet)?$/)?.[1]);
// live is the files of one folder whose process is alive; it removes the
// others.
function live(dir, sub) {
  let names;
  try {
    names = fs.readdirSync(path.join(dir, sub));
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return names.filter((name) => {
    const pid = pidOf(name);
    if (!pid) return false;
    if (alive(pid)) return true;
    fs.rmSync(path.join(dir, sub, name), { force: true });
    return false;
  });
}
const isQuiet = (name) => name.endsWith('.quiet');
const numberOf = (ticket) => Number(ticket.split('.')[0]);
const isLanding = (ticket) => numberOf(ticket) < LANDING_BELOW;
// noteOf is what a file says of its process, or nothing: it is read
// between its creation and its text, or is gone since the listing.
const noteOf = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
};
// A waiter that is not quiet takes a slot as if the tickets ahead of it
// were not there when each is passable (a quiet waiter's, and no
// landing's) and a landing's checks hold more than QUIET_OTHERS of the
// held slots (landingCrowds): no quiet moment can come until they end.
const isPassable = (ticket) => isQuiet(ticket) && !isLanding(ticket);
const landingCrowds = (dir, held) => held.filter((name) => noteOf(path.join(dir, 'held', name)).landing === true).length > QUIET_OTHERS;
// keepsOut says whether a held slot is a quiet one that still keeps the
// others out: for good where its text says no time.
const keepsOut = (dir, name) => isQuiet(name) && Date.now() < (noteOf(path.join(dir, 'held', name)).quietUntil ?? Infinity);
// isQuietNow says whether slot, as take answered it, is quiet now: taken
// beside QUIET_OTHERS others at most, and keeping the rest out still.
export const isQuietNow = (slot) => slot.others <= QUIET_OTHERS && Date.now() < slot.quietUntil;
// The files this process has under a slots folder: they go when it exits.
const mine = new Set();
const drop = (...files) => {
  for (const f of files) {
    fs.rmSync(f, { force: true });
    mine.delete(f);
  }
};
process.on('exit', () => drop(...mine));

// take waits for a slot and holds it until release() or the end of the
// process. quiet asks for a quiet one (QUIET_OTHERS), quietWaitMs is
// how long it holds the others up for it, and quietHoldMs how long it
// then keeps them out. landing is whether
// a landing's gate runs the process, and takingMs how long after its
// ticket a landing's counts a waiter as taking a slot (TAKING_MS). what
// says what the process runs, for status. It answers how long it waited, how many others held a
// slot when it took its own (more than QUIET_OTHERS for a quiet one
// that waited its whole wait), and until when it keeps the others out
// (quietUntil: 0 for one that is not quiet). It throws when it cannot write DIR: a
// check never runs without a slot.
export async function take({ dir = DIR, max = MACHINE_MAX, quiet = false, quietWaitMs = QUIET_WAIT_MS, quietHoldMs = QUIET_HOLD_MS, takingMs = TAKING_MS, landing = process.env.PAGE_TEST_LANDING === '1', what = '' } = {}) {
  const id = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  const mark = quiet ? '.quiet' : '';
  const since = Date.now();
  const note = (at, more = {}) => JSON.stringify({ pid: process.pid, since: at, what, ...(landing && { landing }), ...more });
  const choosing = path.join(dir, 'choosing', id);
  const held = path.join(dir, 'held', id + mark);
  let ticket = '';
  // Since when this quiet waiter has held the others up: first in line,
  // and not passed.
  let holdsUpSince = 0;
  const write = (file, text) => {
    mine.add(file);
    fs.writeFileSync(file, text);
  };
  try {
    for (const sub of ['choosing', 'queue', 'held']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
    write(choosing, note(since));
    const last = Math.max(0, ...live(dir, 'queue').filter((t) => !landing || isLanding(t)).map(numberOf));
    const number = `${String(landing ? last + 1 : Math.max(Date.now(), last + 1)).padStart(15, '0')}.${id}${mark}`;
    ticket = path.join(dir, 'queue', number);
    write(ticket, note(since));
    // The process's monotonic clock: a step of the wall clock cannot end
    // TAKING_MS early.
    const ticketAt = performance.now();
    drop(choosing);
    for (;;) {
      if (!live(dir, 'choosing').length) {
        const queue = live(dir, 'queue').sort();
        if (!queue.includes(number)) throw new Error('its ticket was removed while it waited');
        const ahead = queue.slice(0, queue.indexOf(number));
        const others = live(dir, 'held');
        const holdsUp = quiet && !ahead.length && !(isPassable(number) && landingCrowds(dir, others));
        holdsUpSince = holdsUp ? holdsUpSince || Date.now() : 0;
        if (!ahead.length || (!quiet && ahead.every(isPassable) && landingCrowds(dir, others))) {
          const taking = landing && performance.now() - ticketAt < takingMs && !queue.every(isLanding) ? 1 : 0;
          const quietMoment = quiet ? others.length <= QUIET_OTHERS || (holdsUp && Date.now() - holdsUpSince >= quietWaitMs) : !others.some((name) => keepsOut(dir, name)) || others.length + taking <= QUIET_OTHERS;
          if (others.length + taking < max && quietMoment) {
            const now = Date.now();
            const quietUntil = quiet ? now + quietHoldMs : 0;
            write(held, note(now, quiet && quietHoldMs !== Infinity ? { quietUntil } : {}));
            drop(ticket);
            return { waitedMs: now - since, others: others.length, quietUntil, release: () => drop(held) };
          }
        }
      }
      if (Date.now() - since > WAIT_MAX_MS) throw new Error(`no slot came free in ${WAIT_MAX_MS / 60_000} minutes; held by ${status(dir).held.map((h) => `pid ${h.pid} (${h.what})`).join(', ')}`);
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  } catch (e) {
    drop(...[choosing, ticket, held].filter(Boolean));
    throw new Error(`a page check runs only while it holds a slot under ${dir}, and this one got none: ${e.message}. Every page check on the machine needs to write that folder; node tools/pagetest/slots.mjs status shows who holds a slot.`);
  }
}

// status is who holds a slot and who waits, in the order they asked: a
// waiter that is passed is served after those behind it that are not
// quiet, for as long as it is passed.
export function status(dir = DIR) {
  const crowded = landingCrowds(dir, live(dir, 'held'));
  const read = (sub) => live(dir, sub).sort().map((name) => {
    const note = noteOf(path.join(dir, sub, name));
    return { pid: pidOf(name), quiet: isQuiet(name), landing: sub === 'queue' ? isLanding(name) : note.landing === true, ...(sub === 'queue' ? { passed: crowded && isPassable(name) } : { keepsOut: keepsOut(dir, name) }), since: note.since, what: note.what || '' };
  });
  return { held: read('held').sort((a, b) => a.since - b.since), waiting: read('queue') };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  if (process.argv[2] !== 'status') {
    console.error('usage: node tools/pagetest/slots.mjs status');
    process.exit(2);
  }
  const s = status();
  const landings = s.held.filter((h) => h.landing).length;
  const row = (x) => `  pid ${String(x.pid).padEnd(6)} ${x.since ? `${Math.round((Date.now() - x.since) / 1000)} s`.padStart(6) : '     ?'}  ${x.quiet ? 'quiet  ' : ''}${x.passed ? 'passed  ' : ''}${x.landing ? "a landing's  " : ''}${x.what}`;
  const beside = s.held.length - 1;
  console.log(`${s.held.length} of ${MACHINE_MAX} slots held${s.held.some((h) => h.keepsOut) ? ` (a quiet one is held: nobody takes a slot beyond ${QUIET_OTHERS} others beside it${beside > QUIET_OTHERS ? `; it has ${beside}, having waited its time first in line for fewer` : ''})` : ''}${landings ? `, ${landings} by a landing` : ''}, ${s.waiting.length} waiting (${DIR})`);
  if (s.waiting.some((w) => w.passed)) console.log(`a landing holds more than ${QUIET_OTHERS} slots, so no quiet slot can come: each quiet waiter marked passed waits for the landing, and the waiters behind it that are not quiet take their slots`);
  if (s.held.length) console.log(`held, and for how long:\n${s.held.map(row).join('\n')}`);
  if (s.waiting.length) console.log(`waiting, next first, and for how long:\n${s.waiting.map(row).join('\n')}`);
}

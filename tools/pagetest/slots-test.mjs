// The queue of slots every page check's Chrome waits in (slots.mjs), held
// to its rules by stand-in takers on folders of its own: many takers at
// once never hold more than the cap, they are served in the order they
// asked, a killed holder's slot comes back and a killed waiter's ticket
// holds nobody up, a quiet taker waits for a quiet moment and keeps it,
// a landing's taker goes ahead of the waiters and breaks none of those
// rules, and a folder that cannot be written fails the taker instead of
// letting it run. No Chrome and no page: it takes no slot of the
// machine's.
//
//   node tools/pagetest/slots-test.mjs   (tools/page-test.sh runs every check)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { take, status, QUIET_OTHERS } from './slots.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const names = (dir, sub) => fs.readdirSync(path.join(dir, sub));

// A stand-in taker, a process of its own: it takes a slot of dir under
// the cap max, writes its pid and how many slots it then saw held to
// dir/log, holds for holdMs (or until it is killed), and gives it back.
// It is a landing's when PAGE_TEST_LANDING=1 says so, and asks for a
// quiet slot when PAGE_TEST_QUIET=1 does, as a check is and does.
if (process.argv[2] === 'taker') {
  const [dir, max, holdMs] = process.argv.slice(3);
  const slot = await take({ dir, max: Number(max), quiet: process.env.PAGE_TEST_QUIET === '1', what: 'a stand-in taker' });
  fs.appendFileSync(path.join(dir, 'log'), `${process.pid} ${names(dir, 'held').length}\n`);
  await sleep(holdMs === 'forever' ? 2 ** 31 - 1 : Number(holdMs));
  slot.release();
  process.exit(0);
}

// Run by a landing's gate, or as its second run, the takers here are
// still a landing's or quiet only where a row says so.
delete process.env.PAGE_TEST_LANDING;
delete process.env.PAGE_TEST_QUIET;
const { check, done } = await import('./lib.mjs');
const self = new URL(import.meta.url).pathname;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'page-test-slots-'));
const folder = (name) => {
  const dir = path.join(tmp, name);
  for (const sub of ['choosing', 'queue', 'held']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  return dir;
};
const takers = [];
const taker = (dir, max, holdMs, { landing = false, quiet = false } = {}) => {
  const child = spawn(process.execPath, [self, 'taker', dir, String(max), String(holdMs)], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...(landing && { PAGE_TEST_LANDING: '1' }), ...(quiet && { PAGE_TEST_QUIET: '1' }) } });
  child.ended = new Promise((r) => child.on('exit', (code, signal) => r(code ?? signal)));
  takers.push(child);
  return child;
};
// ends is how each of children ended, or 'not ended' for one that
// has not by ms from now.
const ends = (children, ms = 30_000) => {
  const late = sleep(ms).then(() => 'not ended');
  return Promise.all(children.map((c) => Promise.race([c.ended, late])));
};
const log = (dir) => (fs.existsSync(path.join(dir, 'log')) ? fs.readFileSync(path.join(dir, 'log'), 'utf8').trim().split('\n').map((l) => l.split(' ').map(Number)) : []);
// until waits for fn to say yes, and says whether it did within ms.
const until = async (fn, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(10)) if (fn()) return true;
  return false;
};
// settles says whether promise p settled within ms.
const settles = (p, ms) => Promise.race([p.then(() => true, () => true), sleep(ms).then(() => false)]);
const empty = (dir) => ['choosing', 'queue', 'held'].every((sub) => !names(dir, sub).length);

// ---------- many takers at once ----------
{
  const [TAKERS, CAP] = [40, 4];
  const dir = folder('many');
  let most = 0;
  let ended = false;
  const all = ends(Array.from({ length: TAKERS }, () => taker(dir, CAP, 400)), 60_000).then((codes) => ((ended = true), codes));
  while (!ended) {
    most = Math.max(most, names(dir, 'held').length);
    await sleep(5);
  }
  const codes = await all;
  const seen = log(dir).map(([, n]) => n);
  check(`${TAKERS} takers at once with a cap of ${CAP}: every one got a slot and gave it back`, codes.every((c) => c === 0) && seen.length === TAKERS && empty(dir), { codes: codes.filter((c) => c !== 0), took: seen.length });
  check(`never more than ${CAP} held: by what each taker saw as it took its own, and by the folder read every 5 ms`, Math.max(...seen) <= CAP && most <= CAP, { sawMost: Math.max(...seen), sampledMost: most });
  check(`the cap was reached, so the takers did wait on it`, Math.max(...seen) === CAP, { sawMost: Math.max(...seen) });
}

// ---------- served in the order they asked ----------
{
  const dir = folder('order');
  const first = await take({ dir, max: 1 });
  const asked = [];
  let queued = true;
  for (let i = 0; i < 8; i++) {
    asked.push(taker(dir, 1, 0));
    queued &&= await until(() => names(dir, 'queue').length === i + 1);
  }
  check('(eight takers wait behind a held slot, each started once the one before had its ticket)', queued && !log(dir).length, { queue: names(dir, 'queue'), log: log(dir) });
  first.release();
  await ends(asked);
  check('they are served in the order they asked', JSON.stringify(log(dir).map(([pid]) => pid)) === JSON.stringify(asked.map((t) => t.pid)), { asked: asked.map((t) => t.pid), served: log(dir).map(([pid]) => pid) });
}

// ---------- a killed holder, a killed waiter ----------
{
  const dir = folder('killed');
  const holder = taker(dir, 1, 'forever');
  await until(() => log(dir).length === 1);
  const waiter = taker(dir, 1, 0);
  const waiting = await until(() => names(dir, 'queue').length === 1);
  await sleep(500);
  check('(a waiter waits while the one slot is held)', waiting && log(dir).length === 1 && status(dir).held[0]?.pid === holder.pid, { status: status(dir), log: log(dir) });
  const killed = Date.now();
  holder.kill('SIGKILL');
  const [code] = await ends([waiter], 5000);
  const ms = Date.now() - killed;
  console.log(`INFO a killed holder's slot was taken ${ms} ms after the kill`);
  check("a killed holder's slot comes back: the waiter takes it within 5 s", code === 0 && log(dir).at(-1)?.[0] === waiter.pid && ms < 5000 && empty(dir), { code, ms, log: log(dir) });
}
{
  const dir = folder('killed-waiter');
  const first = await take({ dir, max: 1 });
  const a = taker(dir, 1, 0);
  await until(() => names(dir, 'queue').length === 1);
  const b = taker(dir, 1, 0);
  await until(() => names(dir, 'queue').length === 2);
  a.kill('SIGKILL');
  await a.ended;
  first.release();
  const [code] = await ends([b]);
  check("a killed waiter's ticket holds nobody up: the next in line is served", code === 0 && log(dir).length === 1 && log(dir)[0][0] === b.pid && empty(dir), { code, log: log(dir), queue: names(dir, 'queue') });
}

// ---------- a quiet taker ----------
{
  const dir = folder('quiet');
  const max = QUIET_OTHERS + 6;
  const others = [];
  for (let i = 0; i < QUIET_OTHERS + 2; i++) others.push(await take({ dir, max }));
  const quiet = take({ dir, max, quiet: true });
  const behind = take({ dir, max }); // asked after the quiet one
  check(`with ${QUIET_OTHERS + 2} slots held, a quiet taker waits, and so does a taker that asked after it, though the cap is ${max}`, !(await settles(quiet, 700)) && !(await settles(behind, 0)), status(dir));
  others.pop().release();
  check(`with ${QUIET_OTHERS + 1} held it still waits`, !(await settles(quiet, 700)), status(dir));
  others.pop().release();
  const q = (await settles(quiet, 3000)) && (await quiet);
  check(`with ${QUIET_OTHERS} held it takes its slot`, !!q && q.others === QUIET_OTHERS, q && { others: q.others });
  check(`while it holds it, a taker waits at ${QUIET_OTHERS} others beside the quiet one`, !(await settles(behind, 700)), status(dir));
  others.pop().release();
  const b = (await settles(behind, 3000)) && (await behind);
  check(`and takes its slot once ${QUIET_OTHERS - 1} others are left`, !!b && b.others === QUIET_OTHERS, b && { others: b.others });
  q?.release();
  const after = [];
  for (let i = 0; i < 3; i++) after.push(take({ dir, max }));
  check('with the quiet slot given back, takers take up to the cap again', (await settles(Promise.all(after), 3000)) && status(dir).held.length === QUIET_OTHERS + 3, status(dir));
  for (const s of [...others, b, ...(await Promise.all(after))]) s?.release();
}

// ---------- a landing's taker ----------
const pids = (dir) => log(dir).map(([pid]) => pid);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// next is the pid of the ticket that is served next.
const next = (dir) => status(dir).waiting[0]?.pid;
{
  const dir = folder('landing');
  const held = [await take({ dir, max: 2 }), await take({ dir, max: 2 })];
  const waiters = [];
  for (let i = 0; i < 3; i++) {
    waiters.push(taker(dir, 2, 0));
    await until(() => names(dir, 'queue').length === i + 1);
  }
  const landing = taker(dir, 2, 0, { landing: true });
  await until(() => names(dir, 'queue').length === 4);
  check("a landing's taker that asks behind three waiters has the first ticket, and status says whose it is", next(dir) === landing.pid && same(status(dir).waiting.map((w) => w.landing), [true, false, false, false]), { landing: landing.pid, queue: names(dir, 'queue').sort() });
  held.pop().release();
  await sleep(700);
  check('with one slot free it takes none, and no waiter does: the waiter that was first may be taking that one, having seen no ticket before its own', !log(dir).length && names(dir, 'held').length === 1, { log: log(dir), status: status(dir) });
  held.pop().release();
  await ends([landing, ...waiters]);
  check('with two free it is served first, then the waiters in the order they asked', same(pids(dir), [landing, ...waiters].map((t) => t.pid)) && empty(dir), { asked: [...waiters, landing].map((t) => t.pid), served: pids(dir) });
}
{
  // The landing's takers start as the waiters' first slots come free, so
  // their tickets are written while waiters are taking slots.
  const [WAITERS, LANDING, CAP] = [24, 6, 4];
  const dir = folder('landing-many');
  let most = 0;
  let ended = false;
  const held = [];
  for (let i = 0; i < CAP; i++) held.push(await take({ dir, max: CAP }));
  const waiters = Array.from({ length: WAITERS }, () => taker(dir, CAP, 400));
  await until(() => names(dir, 'queue').length === WAITERS);
  const landing = Array.from({ length: LANDING }, () => taker(dir, CAP, 400, { landing: true }));
  for (const s of held) s.release();
  const all = ends([...waiters, ...landing], 60_000).then((codes) => ((ended = true), codes));
  while (!ended) {
    most = Math.max(most, names(dir, 'held').length);
    await sleep(5);
  }
  const codes = await all;
  const seen = log(dir).map(([, n]) => n);
  const theirs = new Set(landing.map((t) => t.pid));
  const lastOfTheirs = Math.max(...pids(dir).map((pid, i) => (theirs.has(pid) ? i : -1)));
  check(`${LANDING} of a landing's takers at once, asked as ${WAITERS} waiters began to take slots under a cap of ${CAP}: every taker got a slot and gave it back, never more than ${CAP} held, and the landing's were all served before the last ${LANDING} waiters`,
    codes.every((c) => c === 0) && seen.length === WAITERS + LANDING && empty(dir) && Math.max(...seen) <= CAP && most <= CAP && lastOfTheirs < WAITERS,
    { codes: codes.filter((c) => c !== 0), took: seen.length, sawMost: Math.max(...seen), sampledMost: most, lastOfTheLandings: lastOfTheirs + 1 });
}
{
  const dir = folder('landing-killed-holders');
  const holders = [taker(dir, 2, 'forever'), taker(dir, 2, 'forever')];
  await until(() => log(dir).length === 2);
  const waiter = taker(dir, 2, 0);
  await until(() => names(dir, 'queue').length === 1);
  const landing = taker(dir, 2, 0, { landing: true });
  await until(() => names(dir, 'queue').length === 2);
  const killed = Date.now();
  for (const h of holders) h.kill('SIGKILL');
  const codes = await ends([landing, waiter], 5000);
  check("killed holders' slots come back, to the landing's taker first: it and the waiter take them within 5 s", same(codes, [0, 0]) && same(pids(dir).slice(2), [landing.pid, waiter.pid]) && Date.now() - killed < 5000 && empty(dir), { codes, log: log(dir), landing: landing.pid, waiter: waiter.pid });
}
{
  const dir = folder('landing-killed-first');
  const held = [await take({ dir, max: 2 }), await take({ dir, max: 2 })];
  const waiter = taker(dir, 2, 0);
  await until(() => names(dir, 'queue').length === 1);
  const landing = taker(dir, 2, 0, { landing: true });
  const wasFirst = (await until(() => names(dir, 'queue').length === 2)) && next(dir) === landing.pid;
  landing.kill('SIGKILL');
  await landing.ended;
  held.pop().release();
  const [code] = await ends([waiter], 5000);
  check("a landing's taker killed while it waits first holds nobody up: the waiter behind it is served", wasFirst && code === 0 && same(pids(dir), [waiter.pid]) && names(dir, 'queue').length === 0, { wasFirst, code, log: log(dir), queue: names(dir, 'queue') });
  held.pop().release();
}
{
  const dir = folder('landing-killed-waiter');
  const held = [await take({ dir, max: 2 }), await take({ dir, max: 2 })];
  const waiter = taker(dir, 2, 0);
  await until(() => names(dir, 'queue').length === 1);
  const landing = take({ dir, max: 2, landing: true });
  held.pop().release();
  const left = !(await settles(landing, 700)) && !log(dir).length;
  waiter.kill('SIGKILL');
  await waiter.ended;
  const took = await settles(landing, 3000);
  check('the slot it leaves is for a waiter that is alive: it leaves the one free slot while a waiter waits, and takes it once that waiter is killed', left && took && !log(dir).length, { left, took, log: log(dir), status: status(dir) });
  for (const s of [...held, took && (await landing)]) s?.release?.();
}
{
  const dir = folder('landing-quiet-held');
  const max = QUIET_OTHERS + 6;
  const others = [];
  for (let i = 0; i < QUIET_OTHERS; i++) others.push(await take({ dir, max }));
  const quiet = await take({ dir, max, quiet: true });
  const order = [];
  const behind = take({ dir, max }).then((s) => (order.push('waiter'), s));
  await until(() => names(dir, 'queue').length === 1);
  const landing = take({ dir, max, landing: true }).then((s) => (order.push('landing'), s));
  others.pop().release();
  const waits = !(await settles(Promise.race([landing, behind]), 700));
  others.pop().release();
  const both = await settles(Promise.all([landing, behind]), 3000);
  check(`beside a quiet slot a landing's taker goes first and takes no slot above ${QUIET_OTHERS} others: it and the waiter behind it wait at ${QUIET_OTHERS - 1} others, where one of the two would be one too many, and at ${QUIET_OTHERS - 2} it takes its slot and then the waiter does`,
    waits && both && same(order, ['landing', 'waiter']) && status(dir).held.length === QUIET_OTHERS + 1, { waits, both, order, status: status(dir) });
  for (const s of [...others, quiet, ...(both ? await Promise.all([landing, behind]) : [])]) s.release();
}
{
  const dir = folder('landing-quiet');
  const max = QUIET_OTHERS + 2;
  const others = [];
  for (let i = 0; i < max; i++) others.push(await take({ dir, max }));
  const behind = take({ dir, max });
  await until(() => names(dir, 'queue').length === 1);
  const quiet = take({ dir, max, quiet: true, landing: true });
  others.pop().release();
  others.pop().release();
  const waits = !(await settles(Promise.race([quiet, behind]), 700));
  others.pop().release();
  const q = (await settles(quiet, 3000)) && (await quiet);
  const b = (await settles(behind, 3000)) && (await behind);
  check(`a landing's quiet taker waits first in line for its quiet moment: with ${QUIET_OTHERS} others held and slots free the waiter it asked behind takes none, and it takes its own at ${QUIET_OTHERS - 1} others, which leaves the waiter the last slot beside it`,
    waits && !!q && q.others === QUIET_OTHERS - 1 && !!b && b.others === QUIET_OTHERS, { waits, quietOthers: q && q.others, waiterOthers: b && b.others, status: status(dir) });
  for (const s of [...others, q, b]) s?.release?.();
}
// The second run a landing's gate gives a failed check
// (tools/page-test.sh) asks as a landing's and for a quiet slot.
{
  const WAITERS = 5;
  const dir = folder('landing-second-run');
  const max = QUIET_OTHERS + 3;
  const holders = [];
  for (let i = 0; i < max; i++) holders.push(await take({ dir, max }));
  const waiters = [];
  for (let i = 0; i < WAITERS; i++) {
    waiters.push(taker(dir, max, 0));
    await until(() => names(dir, 'queue').length === i + 1);
  }
  const second = taker(dir, max, 300, { landing: true, quiet: true });
  const first = (await until(() => names(dir, 'queue').length === WAITERS + 1)) && next(dir) === second.pid;
  while (holders.length > QUIET_OTHERS) holders.pop().release();
  const waits = !(await until(() => log(dir).length > 0, 700));
  holders.pop().release();
  const codes = await ends([second, ...waiters]);
  check(`a landing's second run, asked for quiet with all ${max} slots held and ${WAITERS} waiters in line, is first in line: with ${QUIET_OTHERS} holders left and ${max - QUIET_OTHERS} slots free no waiter takes one, at ${QUIET_OTHERS - 1} it takes its own, and each waiter takes one after it`,
    first && waits && codes.every((c) => c === 0) && pids(dir)[0] === second.pid && log(dir).length === WAITERS + 1 && !names(dir, 'queue').length, { first, waits, codes, second: second.pid, log: log(dir), status: status(dir) });
  for (const h of holders) h.release();
}

// ---------- only a landing asks to go first ----------
{
  const tools = path.resolve(path.dirname(self), '..');
  const naming = fs.readdirSync(tools, { recursive: true }).filter((f) => {
    const file = path.join(tools, f);
    return fs.statSync(file).isFile() && fs.readFileSync(file, 'utf8').includes('PAGE_TEST_LANDING');
  }).sort();
  const sets = fs.readFileSync(path.join(tools, 'land.sh'), 'utf8').split('\n').filter((l) => l.includes('PAGE_TEST_LANDING'));
  check("tools/land.sh sets PAGE_TEST_LANDING=1 for its gate, on one line, and no other file under tools/ names it but slots.mjs, page-test.sh and tools-test.sh, which read it, and the five tests", sets.length === 1 && sets[0].includes('export SLK_ROLE=agent PAGE_TEST_LANDING=1 && exec sh -c "$gate"') && same(naming, ['land-test.sh', 'land.sh', 'page-test-run-test.sh', 'page-test-test.sh', 'page-test.sh', 'pagetest/slots-test.mjs', 'pagetest/slots.mjs', 'tools-test-test.sh', 'tools-test.sh']), { sets, naming });
}

// ---------- a folder that cannot be written ----------
{
  const refused = async (dir) => {
    try {
      await take({ dir });
      return 'it took a slot';
    } catch (e) {
      return e.message;
    }
  };
  const shut = path.join(tmp, 'shut');
  fs.mkdirSync(shut, { mode: 0o555 });
  const none = await refused(path.join(shut, 'slots'));
  check('a slots folder that cannot be made fails the taker, which names the folder', none.includes('this one got none') && none.includes(path.join(shut, 'slots')), none);
  const dir = folder('shut-inside');
  for (const sub of ['choosing', 'queue', 'held']) fs.chmodSync(path.join(dir, sub), 0o555);
  const inside = await refused(dir);
  check('a slots folder that is there and cannot be written fails it too', inside.includes('this one got none') && inside.includes(dir), inside);
  for (const sub of ['choosing', 'queue', 'held']) fs.chmodSync(path.join(dir, sub), 0o755);
  fs.chmodSync(shut, 0o755);
}

// ---------- every check's Chrome waits in it ----------
{
  const lib = fs.readFileSync(new URL('./lib.mjs', import.meta.url), 'utf8');
  const body = lib.slice(lib.indexOf('export async function browser('));
  const [takes, starts] = [body.indexOf('await take('), body.indexOf('spawn(bin')];
  check("lib.mjs's browser() takes its slot before it starts Chrome, and no other line starts one", takes > 0 && takes < starts && lib.split('spawn(').length === 2, { takes, starts });
}

for (const t of takers) t.kill('SIGKILL'); // one still running, after a row that failed
fs.rmSync(tmp, { recursive: true, force: true });
done();

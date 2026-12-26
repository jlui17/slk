// The queue of slots every page check's Chrome waits in (slots.mjs), held
// to its rules by stand-in takers on folders of its own: many takers at
// once never hold more than the cap, they are served in the order they
// asked, a killed holder's slot comes back and a killed waiter's ticket
// holds nobody up, a quiet taker waits for a quiet moment and keeps it,
// a landing's taker goes ahead of the waiters and breaks none of those
// rules, a quiet waiter that a landing's slots leave no quiet moment for
// is passed by the waiters behind it until they do, a quiet waiter
// holds the others up for so long and then takes its slot beside those
// that are left, a waiter that runs
// the copy of slots.mjs from before that keeps every rule beside one
// that runs this one, and a folder that cannot be written fails the
// taker instead of letting it run. No Chrome and no page: it takes no
// slot of the machine's.
//
//   node tools/pagetest/slots-test.mjs   (tools/page-test.sh runs every check)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { take, status, isQuietNow, MACHINE_MAX, QUIET_OTHERS, TAKING_MS } from './slots.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const names = (dir, sub) => fs.readdirSync(path.join(dir, sub));

// A stand-in taker, a process of its own: it takes a slot of dir under
// the cap max, writes its pid and how many slots it then saw held to
// dir/log, holds for holdMs (or until it is killed), and gives it back.
// It is a landing's when PAGE_TEST_LANDING=1 says so, and asks for a
// quiet slot when PAGE_TEST_QUIET=1 does, as a check is and does. It
// takes its slot with the copy of slots.mjs at copy, when given one, and
// counts a waiter as taking a slot for takingMs (TAKING_MS when not given).
if (process.argv[2] === 'taker') {
  const [dir, max, holdMs, copy] = process.argv.slice(3);
  const slots = copy ? await import(copy) : { take };
  const slot = await slots.take({ dir, max: Number(max), quiet: process.env.PAGE_TEST_QUIET === '1', ...(process.env.SLOTS_TEST_TAKING_MS && { takingMs: Number(process.env.SLOTS_TEST_TAKING_MS) }), what: 'a stand-in taker' });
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
const taker = (dir, max, holdMs, { landing = false, quiet = false, copy = '', takingMs = null } = {}) => {
  const child = spawn(process.execPath, [self, 'taker', dir, String(max), String(holdMs), ...(copy ? [copy] : [])], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...(landing && { PAGE_TEST_LANDING: '1' }), ...(quiet && { PAGE_TEST_QUIET: '1' }), ...(takingMs !== null && { SLOTS_TEST_TAKING_MS: String(takingMs) }) } });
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
// got is the slot p answers with, or false when it has none by ms from
// now.
const got = async (p, ms = 3000) => (await settles(p, ms)) && (await p);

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
  // It counts the first waiter as taking a slot however long the row
  // runs, so a busy machine cannot carry it past TAKING_MS here.
  const landing = taker(dir, 2, 0, { landing: true, takingMs: Infinity });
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
  // Past TAKING_MS no waiter can still be taking a slot it saw before the
  // landing's ticket, so the landing's taker takes the last free one.
  const dir = folder('landing-last-slot');
  const held = [await take({ dir, max: 2 }), await take({ dir, max: 2 })];
  const waiter = taker(dir, 2, 0);
  await until(() => names(dir, 'queue').length === 1);
  const landing = taker(dir, 2, 2000, { landing: true });
  await until(() => names(dir, 'queue').length === 2);
  await sleep(TAKING_MS + 300);
  held.pop().release();
  // Once both slots are held the waiter cannot take one, so the first
  // taker in the log is the one that took the free slot.
  await until(() => log(dir).length >= 1, 5000);
  check(`with one slot free and its ticket older than ${TAKING_MS} ms, a landing's taker takes it, and the waiter does not`, same(pids(dir), [landing.pid]), { log: log(dir), status: status(dir) });
  held.pop().release();
  await ends([landing, waiter]);
  check('and the waiter takes the next', same(pids(dir), [landing.pid, waiter.pid]) && empty(dir), { served: pids(dir) });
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
  const landing = take({ dir, max: 2, landing: true, takingMs: Infinity });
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
  const landing = take({ dir, max, landing: true, takingMs: Infinity }).then((s) => (order.push('landing'), s));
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
  const waits = !(await settles(Promise.race([quiet, behind]), 700));
  others.pop().release();
  const q = await got(quiet);
  const behindWaits = !(await settles(behind, 700));
  others.pop().release();
  const b = await got(behind);
  check(`a landing's quiet taker waits first in line for its quiet moment, the same one as any quiet taker's: with ${QUIET_OTHERS + 1} others held and a slot free the waiter it asked behind takes none, it takes its own at ${QUIET_OTHERS} others, and the waiter takes one once ${QUIET_OTHERS - 1} are left beside it`,
    waits && !!q && q.others === QUIET_OTHERS && behindWaits && !!b && b.others === QUIET_OTHERS, { waits, quietOthers: q && q.others, behindWaits, waiterOthers: b && b.others, status: status(dir) });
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
  while (holders.length > QUIET_OTHERS + 1) holders.pop().release();
  const waits = !(await until(() => log(dir).length > 0, 700));
  holders.pop().release();
  const codes = await ends([second, ...waiters]);
  check(`a landing's second run, asked for quiet with all ${max} slots held and ${WAITERS} waiters in line, is first in line: with ${QUIET_OTHERS + 1} holders left and ${max - QUIET_OTHERS - 1} slots free no waiter takes one, at ${QUIET_OTHERS} (as three long checks hold theirs) it takes its own, and each waiter takes one after it`,
    first && waits && codes.every((c) => c === 0) && pids(dir)[0] === second.pid && log(dir).length === WAITERS + 1 && !names(dir, 'queue').length, { first, waits, codes, second: second.pid, log: log(dir), status: status(dir) });
  for (const h of holders) h.release();
}

// ---------- a quiet waiter with no quiet moment to come while a landing runs ----------
{
  const LANDING = 8;
  const dir = folder('landing-holds-quiet-waits');
  const max = MACHINE_MAX;
  const landing = [];
  for (let i = 0; i < LANDING; i++) landing.push(await take({ dir, max, landing: true }));
  const quiet = take({ dir, max, quiet: true });
  const plain = [await got(take({ dir, max }))];
  check(`with a landing holding ${LANDING} of ${max} slots, a quiet waiter that is first of the others can have none whatever they do, and a waiter that asked after it takes one of the free slots`, !!plain[0] && !(await settles(quiet, 0)), status(dir));
  check("status says which held slots are a landing's, and that the quiet waiter is passed", status(dir).held.filter((h) => h.landing).length === LANDING && status(dir).waiting[0]?.passed === true, status(dir));
  for (let i = 0; i < max - LANDING - 1; i++) plain.push(await got(take({ dir, max })));
  const order = [];
  const over = ['first', 'second'].map((n) => take({ dir, max }).then((s) => (order.push(n), s)));
  check(`the waiters that pass it take up to the cap of ${max} and no further`, plain.every(Boolean) && !(await settles(Promise.race(over), 700)) && status(dir).held.length === max, status(dir));
  plain.pop()?.release?.();
  const one = (await settles(over[0], 3000)) && !(await settles(over[1], 700));
  plain.pop()?.release?.();
  check('and in the order they asked: of two that wait on the cap, the first takes the first slot to come free and the second the next', one && (await settles(over[1], 3000)) && same(order, ['first', 'second']), { one, order, status: status(dir) });
  if (order.length === 2) plain.push(...(await Promise.all(over)));
  while (landing.length > QUIET_OTHERS + 1) landing.pop().release();
  plain.push(await got(take({ dir, max })));
  check(`with the landing down to ${QUIET_OTHERS + 1} slots it is still passed`, !!plain.at(-1) && !(await settles(quiet, 0)), status(dir));
  landing.pop().release();
  const late = take({ dir, max });
  check(`with the landing at ${QUIET_OTHERS} it could be served once the others end, so it is passed no more: a waiter that asks now waits behind it with ${max - status(dir).held.length} slots free, and status says so`, !(await settles(Promise.race([quiet, late]), 700)) && status(dir).waiting[0]?.passed === false, status(dir));
  for (const s of plain) s?.release?.();
  const q = await got(quiet);
  check(`and it takes its slot once those that passed it have ended, with ${QUIET_OTHERS} others beside it`, !!q && q.others === QUIET_OTHERS, q ? { others: q.others } : status(dir));
  check(`while it holds it, the waiter behind it waits at ${QUIET_OTHERS} others beside the quiet one`, !(await settles(late, 700)), status(dir));
  landing.pop().release();
  const l = await got(late);
  check(`and takes its slot once ${QUIET_OTHERS - 1} others are left`, !!l && l.others === QUIET_OTHERS, l ? { others: l.others } : status(dir));
  for (const s of [...landing, q, l]) s?.release?.();
}
{
  // An older copy of slots.mjs writes no word of a landing in a held
  // slot's note, so its slots are nobody's landing here.
  const dir = folder('held-by-an-older-copy');
  const max = MACHINE_MAX;
  const files = Array.from({ length: 8 }, (_, i) => path.join(dir, 'held', `${process.pid}-0000000${i}`));
  for (const f of files) fs.writeFileSync(f, JSON.stringify({ pid: process.pid, since: Date.now(), what: 'held as an older copy writes it' }));
  const quiet = take({ dir, max, quiet: true });
  const behind = take({ dir, max });
  check("a held slot whose note names no landing is not a landing's: with 8 such slots held the waiter behind a quiet one waits, as it did before waiters passed one", !(await settles(Promise.race([quiet, behind]), 700)) && status(dir).waiting[0]?.passed === false, status(dir));
  for (const f of files) fs.rmSync(f);
  for (const s of [await got(quiet), await got(behind)]) s?.release?.();
}
{
  const dir = folder('landing-ahead-of-the-passers');
  const max = QUIET_OTHERS + 3;
  const landing = [];
  for (let i = 0; i < QUIET_OTHERS + 1; i++) landing.push(await take({ dir, max, landing: true }));
  const quiet = take({ dir, max, quiet: true });
  const passed = [await got(take({ dir, max })), await got(take({ dir, max }))];
  const order = [];
  const waiter = take({ dir, max }).then((s) => (order.push('waiter'), s));
  const another = take({ dir, max, landing: true, takingMs: Infinity }).then((s) => (order.push('landing'), s));
  passed[0]?.release?.();
  const waits = !(await settles(Promise.race([another, waiter]), 700));
  passed[1]?.release?.();
  const both = await settles(Promise.all([another, waiter]), 3000);
  check("a landing's taker goes ahead of the waiters that pass a quiet one: with one slot free it takes none and neither does the waiter, which passes a quiet waiter and no landing's, and with two free it takes its slot and then the waiter does",
    passed.every(Boolean) && waits && both && same(order, ['landing', 'waiter']) && status(dir).held.length === max && !(await settles(quiet, 0)), { passed: passed.map(Boolean), waits, both, order, status: status(dir) });
  for (const s of [...landing, ...(both ? await Promise.all([another, waiter]) : [])]) s.release();
  (await got(quiet))?.release?.();
}
{
  const dir = folder('landing-holders-killed');
  const max = MACHINE_MAX;
  const holders = Array.from({ length: QUIET_OTHERS + 1 }, () => taker(dir, max, 'forever', { landing: true }));
  await until(() => log(dir).length === holders.length);
  const quiet = take({ dir, max, quiet: true });
  const plain = await got(take({ dir, max }));
  for (const h of holders) h.kill('SIGKILL');
  const q = await got(quiet, 5000);
  check(`a landing's holders that were killed hold no slot: a quiet waiter that was passed while ${holders.length} of them held one takes its slot within 5 s, beside the one waiter that passed it, and their files are gone`, !!plain && !!q && q.others === 1 && names(dir, 'held').length === 2, { passed: !!plain, quiet: q ? { others: q.others } : false, held: names(dir, 'held') });
  for (const s of [plain, q]) s?.release?.();
}

// ---------- a quiet slot keeps the others out for QUIET_HOLD_MS ----------
{
  const HOLD = 1200;
  const dir = folder('quiet-holds-so-long');
  const max = QUIET_OTHERS + 4;
  const others = [];
  for (let i = 0; i < QUIET_OTHERS; i++) others.push(await take({ dir, max }));
  const quiet = await take({ dir, max, quiet: true, quietHoldMs: HOLD });
  const took = Date.now();
  const nowQuiet = [isQuietNow(others[0]), isQuietNow(quiet)];
  const behind = Array.from({ length: 4 }, () => take({ dir, max }));
  const keeps = !(await settles(Promise.race(behind), HOLD - 400)) && status(dir).held.filter((h) => h.keepsOut).length === 1;
  const b = await got(Promise.all(behind.slice(0, 3)));
  const after = Date.now() - took;
  check(`a quiet slot keeps the others out for its first ${HOLD} ms here (QUIET_HOLD_MS), and then they take slots up to the cap of ${max} while its check runs on: status says it keeps nobody out then, and the next waiter waits at the cap`, keeps && !!b && after >= HOLD && !status(dir).held.some((h) => h.keepsOut) && status(dir).held.length === max && !(await settles(behind[3], 500)), { keeps, after, status: status(dir) });
  check('isQuietNow, by which still-clock holds its stamp to 255 ms or to 640: yes on a quiet slot while it keeps the others out, no once it lets them in, and no on a slot that is not quiet', same([...nowQuiet, isQuietNow(quiet)], [false, true, false]), { plain: nowQuiet[0], quiet: nowQuiet[1], after: isQuietNow(quiet) });
  for (const s of [...others, quiet, ...(b || [])]) s.release();
  (await got(behind[3]))?.release?.();
}
{
  const dir = folder('quiet-holds-throughout');
  const max = QUIET_OTHERS + 4;
  const others = [];
  for (let i = 0; i < QUIET_OTHERS; i++) others.push(await take({ dir, max }));
  const quiet = await take({ dir, max, quiet: true, quietHoldMs: Infinity });
  const behind = take({ dir, max });
  // An older copy's quiet slot is this one's text too: it says no time.
  const text = JSON.parse(fs.readFileSync(path.join(dir, 'held', names(dir, 'held').find((n) => n.endsWith('.quiet'))), 'utf8'));
  check('one told to keep them out while it runs (quietHoldMs: Infinity) does, and its text names no time, as the text of one that an older copy took', !(await settles(behind, 1500)) && !('quietUntil' in text), { text, status: status(dir) });
  check('isQuietNow is yes for as long as that one runs', isQuietNow(quiet), { quietUntil: quiet.quietUntil });
  quiet.release();
  check('and the waiter takes its slot once that one comes back', !!(await got(behind)), status(dir));
  for (const s of [...others, await got(behind)]) s?.release?.();
}

// ---------- a quiet waiter holds the others up for QUIET_WAIT_MS at most ----------
{
  const WAIT = 800;
  const dir = folder('quiet-waits-so-long');
  const max = MACHINE_MAX;
  const long = [];
  for (let i = 0; i < QUIET_OTHERS + 1; i++) long.push(await take({ dir, max }));
  const asked = Date.now();
  const quiet = take({ dir, max, quiet: true, landing: true, quietWaitMs: WAIT });
  const behind = take({ dir, max });
  const waits = !(await settles(Promise.race([quiet, behind]), WAIT - 300));
  const q = await got(quiet);
  const after = Date.now() - asked;
  check(`a quiet waiter that has been first in line for its whole wait (here ${WAIT} ms) with ${QUIET_OTHERS + 1} long checks holding slots takes its own beside them, and answers that ${QUIET_OTHERS + 1} others held one: until then it and the waiter behind it wait`, waits && !!q && q.others === QUIET_OTHERS + 1 && after >= WAIT, { waits, others: q && q.others, after, status: status(dir) });
  check('and isQuietNow is no on it', !!q && !isQuietNow(q), q && { others: q.others });
  check(`while it holds that slot the waiter behind it takes none, with ${max - QUIET_OTHERS - 2} free`, !(await settles(behind, 700)), status(dir));
  q?.release?.();
  const b = await got(behind);
  check('and takes one once the quiet slot is given back', !!b && b.others === QUIET_OTHERS + 1, b ? { others: b.others } : status(dir));
  for (const s of [...long, b]) s?.release?.();
}
{
  const WAIT = 600;
  const dir = folder('quiet-wait-counts-from-first');
  const max = QUIET_OTHERS + 3;
  const held = [];
  for (let i = 0; i < max; i++) held.push(await take({ dir, max }));
  const ahead = take({ dir, max });
  const quiet = take({ dir, max, quiet: true, quietWaitMs: WAIT });
  await sleep(WAIT + 300);
  held.pop().release();
  const a = await got(ahead);
  const first = Date.now();
  held.pop().release();
  const notYet = !(await settles(quiet, WAIT - 300));
  const q = await got(quiet);
  check(`its wait counts from when it is first in line: behind another waiter for longer than the wait (here ${WAIT} ms), it does not take a slot as it comes first with ${max - 1} held, and does once it has been first that long`, !!a && notYet && !!q && q.others === max - 1 && Date.now() - first >= WAIT, { ahead: !!a, notYet, others: q && q.others, first: Date.now() - first, status: status(dir) });
  for (const s of [...held, a, q]) s?.release?.();
}
{
  const WAIT = 500;
  const dir = folder('quiet-wait-not-while-passed');
  const max = MACHINE_MAX;
  const landing = [];
  for (let i = 0; i < QUIET_OTHERS + 1; i++) landing.push(await take({ dir, max, landing: true }));
  const quiet = take({ dir, max, quiet: true, quietWaitMs: WAIT });
  const passes = await got(take({ dir, max }));
  check(`a quiet waiter that is passed while a landing holds ${QUIET_OTHERS + 1} slots holds nobody up, so its wait does not run: after twice the wait (here ${WAIT} ms) it has taken no slot beside the landing's`, !!passes && !(await settles(quiet, 2 * WAIT)), status(dir));
  for (const s of [...landing, passes]) s?.release?.();
  (await got(quiet))?.release?.();
}
{
  const dir = folder('quiet-waits-however-long');
  const max = MACHINE_MAX;
  const long = [];
  for (let i = 0; i < QUIET_OTHERS + 1; i++) long.push(await take({ dir, max }));
  const quiet = take({ dir, max, quiet: true, landing: true, quietWaitMs: Infinity });
  const waits = !(await settles(quiet, 1500));
  long.pop().release();
  const q = await got(quiet);
  check(`a quiet waiter told to wait however long (quietWaitMs: Infinity) takes no slot beside ${QUIET_OTHERS + 1} others, and takes its own once ${QUIET_OTHERS} are left`, waits && !!q && q.others === QUIET_OTHERS, { waits, others: q && q.others, status: status(dir) });
  for (const s of [...long, q]) s?.release?.();
}

// ---------- beside a waiter that runs the copy from before ----------
// A checkout that has not taken the change runs the copy of slots.mjs it
// has: BEFORE is the last commit whose copy let no waiter pass a quiet
// one.
{
  const BEFORE = 'e28290249';
  const older = path.join(tmp, 'older', 'slots.mjs');
  fs.mkdirSync(path.dirname(older));
  const shown = spawnSync('git', ['-C', path.dirname(self), 'show', `${BEFORE}:tools/pagetest/slots.mjs`], { encoding: 'utf8' });
  fs.writeFileSync(older, shown.stdout);
  check(`(git has the copy of slots.mjs at ${BEFORE}, and it differs from this one)`, shown.status === 0 && shown.stdout.includes('export async function take(') && shown.stdout !== fs.readFileSync(new URL('./slots.mjs', import.meta.url), 'utf8'), { status: shown.status, stderr: shown.stderr });
  {
    const dir = folder('older-waiters');
    const max = MACHINE_MAX;
    const landing = [];
    for (let i = 0; i < 8; i++) landing.push(await take({ dir, max, landing: true }));
    const quiet = taker(dir, max, 600, { quiet: true, copy: older });
    await until(() => names(dir, 'queue').length === 1);
    const passes = await got(take({ dir, max }));
    const old = taker(dir, max, 'forever', { copy: older });
    await until(() => names(dir, 'queue').length === 2);
    let oldFirst = false;
    const behind = take({ dir, max }).then((s) => ((oldFirst = names(dir, 'held').some((h) => h.startsWith(`${old.pid}-`))), s));
    await sleep(700);
    check("a quiet waiter that runs the older copy is passed like any other, a waiter of the older copy behind it waits as it always did, and so does a waiter of this copy that asked after that one: it passes a quiet waiter and no other", !!passes && !log(dir).length && !(await settles(behind, 0)) && names(dir, 'held').length === 9, { passed: !!passes, log: log(dir), status: status(dir) });
    passes?.release?.();
    while (landing.length > QUIET_OTHERS) landing.pop().release();
    const quietTook = await until(() => pids(dir)[0] === quiet.pid, 3000);
    for (const s of landing) s.release();
    const b = await got(behind, 5000);
    const codes = await ends([quiet], 5000);
    check(`with the landing at ${QUIET_OTHERS} slots and nothing else held the older quiet waiter takes its slot, then the older waiter, then the one behind it`, quietTook && same(codes, [0]) && !!b && oldFirst && same(pids(dir), [quiet.pid, old.pid]), { quietTook, codes, oldFirst, log: log(dir), status: status(dir) });
    b?.release?.();
    old.kill('SIGKILL');
  }
  {
    const dir = folder('older-cleans');
    const holder = taker(dir, 1, 'forever', { landing: true });
    await until(() => log(dir).length === 1);
    const waiter = taker(dir, 1, 0, { copy: older });
    await until(() => names(dir, 'queue').length === 1);
    holder.kill('SIGKILL');
    const [code] = await ends([waiter], 5000);
    check("a waiter of the older copy reads a landing's held slot as a slot, and takes it within 5 s of its holder being killed", code === 0 && same(pids(dir), [holder.pid, waiter.pid]) && empty(dir), { code, log: log(dir), held: names(dir, 'held') });
  }
  {
    // A landing holds LANES slots while quiet waiters of both copies
    // ask, then a waiter of this copy, then plain waiters of both; then
    // its LANES lanes of EACH takers go on beside them.
    const [CAP, LANES, EACH, PLAIN, QUIET] = [8, 5, 3, 8, 2];
    const dir = folder('older-and-this-at-once');
    const isQuiet = (name) => name.endsWith('.quiet');
    let [most, mostBesideQuiet, ended] = [0, 0, false];
    const sampled = (async () => {
      while (!ended) {
        const held = names(dir, 'held');
        most = Math.max(most, held.length);
        if (held.some(isQuiet)) mostBesideQuiet = Math.max(mostBesideQuiet, held.length - 1);
        await sleep(5);
      }
    })();
    const first = [];
    for (let i = 0; i < LANES; i++) first.push(await take({ dir, max: CAP, landing: true }));
    const all = [];
    for (const copy of [older, '']) for (let i = 0; i < QUIET; i++) all.push(taker(dir, CAP, 300, { quiet: true, copy }));
    await until(() => names(dir, 'queue').filter(isQuiet).length === 2 * QUIET);
    const passer = taker(dir, CAP, 300);
    all.push(passer);
    const passed = (await until(() => log(dir).length === 1)) && pids(dir)[0] === passer.pid && names(dir, 'queue').filter(isQuiet).length === 2 * QUIET;
    for (let i = 0; i < PLAIN; i++) for (const copy of ['', older]) all.push(taker(dir, CAP, 300, { copy }));
    const lanes = Array.from({ length: LANES }, async () => {
      for (let i = 0; i < EACH; i++) {
        const t = taker(dir, CAP, 500, { landing: true });
        all.push(t);
        await t.ended;
      }
    });
    for (const s of first) s.release();
    await Promise.all(lanes);
    const codes = await ends(all, 60_000);
    ended = true;
    await sampled;
    const total = LANES * EACH + 2 * QUIET + 1 + 2 * PLAIN;
    console.log(`INFO beside a held quiet slot the folder, read every 5 ms, showed ${mostBesideQuiet} others at most`);
    check(`${total} takers, half of the ${2 * PLAIN} plain and of the ${2 * QUIET} quiet ones on the older copy, beside a landing's ${LANES} lanes under a cap of ${CAP}: a waiter of this copy passed the ${2 * QUIET} quiet ones while the landing held ${LANES}, every taker got a slot and gave it back, never more than ${CAP} were held, and no quiet slot had more than ${QUIET_OTHERS + 1} others beside it`,
      passed && codes.every((c) => c === 0) && log(dir).length === total && empty(dir) && most <= CAP && Math.max(...log(dir).map(([, n]) => n)) <= CAP && mostBesideQuiet <= QUIET_OTHERS + 1,
      { passed, codes: codes.filter((c) => c !== 0), took: log(dir).length, sampledMost: most, mostBesideQuiet, left: ['choosing', 'queue', 'held'].map((sub) => names(dir, sub)) });
  }
}

// ---------- only a landing asks to go first ----------
{
  const tools = path.resolve(path.dirname(self), '..');
  const naming = fs.readdirSync(tools, { recursive: true }).filter((f) => {
    const file = path.join(tools, f);
    return fs.statSync(file).isFile() && fs.readFileSync(file, 'utf8').includes('PAGE_TEST_LANDING');
  }).sort();
  const sets = fs.readFileSync(path.join(tools, 'land.sh'), 'utf8').split('\n').filter((l) => l.includes('PAGE_TEST_LANDING'));
  check("tools/land.sh sets PAGE_TEST_LANDING=1 for its gate, on one line, and no other file under tools/ names it but slots.mjs, page-test.sh, page-test-run.mjs, tools-test.sh and behavior-test.sh, which read it, passes/reads.mjs, which leaves it out of what a pass stands on, and the six tests", sets.length === 1 && sets[0].includes(`export SLK_ROLE=agent PAGE_TEST_LANDING=1 PS4='+ gate step at $SECONDS s: ' && exec sh -xc "$gate"`) && same(naming, ['behavior-test.sh', 'land-test.sh', 'land.sh', 'page-test-reuse-test.sh', 'page-test-run-test.sh', 'page-test-run.mjs', 'page-test-test.sh', 'page-test.sh', 'pagetest/passes/reads.mjs', 'pagetest/slots-test.mjs', 'pagetest/slots.mjs', 'tools-test-test.sh', 'tools-test.sh']), { sets, naming });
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
  check('it asks for a quiet slot when PAGE_TEST_QUIET is 1 or wait, and to wait for it however long and keep the others out while it runs when it is wait (the second run a landing gives a check that failed alone on a slot that was not quiet: page-test-run.mjs)',
    body.includes("const quiet = ['1', 'wait'].includes(process.env.PAGE_TEST_QUIET);") && body.includes("const waits = process.env.PAGE_TEST_QUIET === 'wait';") && body.includes('await take({ quiet, ...(waits && { quietWaitMs: Infinity }), ...((waits || quietThroughout) && { quietHoldMs: Infinity }),') && fs.readFileSync(new URL('../page-test-run.mjs', import.meta.url), 'utf8').includes("PAGE_TEST_QUIET: part === 'alone' ? (wait ? 'wait' : '1') : ''"), body.split('\n').filter((l) => l.includes('PAGE_TEST_QUIET') || l.includes('take(')));
  check('a check asks isQuietNow whether its slot is quiet (page.quietSlot)', body.includes('get quietSlot() { return isQuietNow(slot); }'), body.split('\n').filter((l) => l.includes('quietSlot')));
  check('and its log says how long its quiet slot keeps the others out, which tools/perf.sh quiet-loss reads', body.includes('if (quiet) console.log(`INFO slot: keeps the others out ${slot.quietUntil === Infinity ? \'while it runs\' : `for ${QUIET_HOLD_MS / 1000} s`}`);'), 'lib.mjs');
  check("still-clock-stamp, whose 255 ms row holds only on a quiet slot and comes after more than QUIET_HOLD_MS, has its slot kept quiet while it runs", fs.readFileSync(new URL('./still-clock/parts.mjs', import.meta.url), 'utf8').includes("await setup(me, { quietThroughout: parts.includes('compare') })") && fs.readFileSync(new URL('./questions/stub.mjs', import.meta.url), 'utf8').includes('await browser({ width: 1440, height: 900, quietThroughout })'), 'still-clock/parts.mjs, questions/stub.mjs');
}

for (const t of takers) t.kill('SIGKILL'); // one still running, after a row that failed
fs.rmSync(tmp, { recursive: true, force: true });
done();
// page-test: areas=server

// The queue of slots every page check's Chrome waits in (slots.mjs), held
// to its rules by stand-in takers on folders of its own: many takers at
// once never hold more than the cap, they are served in the order they
// asked, a killed holder's slot comes back and a killed waiter's ticket
// holds nobody up, a quiet taker waits for a quiet moment and keeps it,
// and a folder that cannot be written fails the taker instead of letting
// it run. No Chrome and no page: it takes no slot of the machine's.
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
if (process.argv[2] === 'taker') {
  const [dir, max, holdMs] = process.argv.slice(3);
  const slot = await take({ dir, max: Number(max), what: 'a stand-in taker' });
  fs.appendFileSync(path.join(dir, 'log'), `${process.pid} ${names(dir, 'held').length}\n`);
  await sleep(holdMs === 'forever' ? 2 ** 31 - 1 : Number(holdMs));
  slot.release();
  process.exit(0);
}

const { check, done } = await import('./lib.mjs');
const self = new URL(import.meta.url).pathname;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'page-test-slots-'));
const folder = (name) => {
  const dir = path.join(tmp, name);
  for (const sub of ['choosing', 'queue', 'held']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  return dir;
};
const takers = [];
const taker = (dir, max, holdMs) => {
  const child = spawn(process.execPath, [self, 'taker', dir, String(max), String(holdMs)], { stdio: ['ignore', 'inherit', 'inherit'] });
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

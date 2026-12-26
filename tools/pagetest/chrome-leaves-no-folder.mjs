// A check's Chrome leaves no folder behind once the check is done: lib.mjs
// ends it with SIGKILL, which leaves its profile and the folder Chrome
// makes for its socket (in the Mac's temp folder, named in the profile),
// so lib removes both. A check run in a TMPDIR of its own opens the page,
// says which socket folder its Chrome made, and ends; its TMPDIR is then
// empty and that folder gone.
//
// And its Chrome ends with it, however it ends: killed outright, when
// nothing of the check's own can run any more, and when it opened a second.
//
//   node tools/pagetest/chrome-leaves-no-folder.mjs   (tools/page-test.sh runs every check)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, done, here, sleep } from './lib.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-tmp-'));
const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-shots-'));
const lib = path.join(here, 'lib.mjs');
const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { browser } = await import(${JSON.stringify(lib)});
  const page = await browser();
  const profile = fs.readdirSync(process.env.TMPDIR).find((f) => f.startsWith('page-test-chrome-'));
  console.log('opened', await page.js('document.readyState'));
  console.log('socket', path.dirname(fs.readlinkSync(path.join(process.env.TMPDIR, profile, 'SingletonSocket'))));
  process.exit(0);
`], { env: { ...process.env, TMPDIR: tmp, PAGE_TEST_SHOTS: shots }, encoding: 'utf8' });
const inTmp = fs.readdirSync(tmp);
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(shots, { recursive: true, force: true });
const socket = r.stdout.match(/^socket (.+)$/m)?.[1] || '';
check("a check's Chrome opened its page and named the folder of its socket", r.status === 0 && /opened complete/.test(r.stdout) && path.basename(socket).startsWith('com.google.Chrome.'), { status: r.status, out: r.stdout + r.stderr });
check('once the check is done, its profile is gone from TMPDIR', !inTmp.length, inTmp);
check("once the check is done, its Chrome's socket folder is gone", socket && !fs.existsSync(socket), socket);
// left runs script in a check of its own, started by a stand-in runner
// when byRunner says so, ends the one it started with signal once its
// Chromes are open, and answers how many of those there were, how many
// still run 3 s after, and what is left in the check's TMPDIR. A Chrome is
// known by its parent, the check, and leads a process group of its own
// (lib.mjs). No pid comes from what a process printed. What this starts
// ends itself when this check goes in the middle.
const endsWithItsParent = 'const parent = process.ppid; setInterval(() => process.ppid !== parent && process.exit(1), 500);';
const isRunning = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const childrenOf = (pid) => spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number);
// checkOf is the check a stand-in runner started, while that runner runs.
const checkOf = async (standIn) => {
  let pid;
  while (!pid && standIn.exitCode === null) {
    await sleep(20);
    [pid] = childrenOf(standIn.pid);
  }
  return standIn.exitCode === null ? pid : undefined;
};
const started = (args, own) => {
  const child = spawn(process.execPath, args, { env: { ...process.env, PAGE_TEST_RUNNER: String(process.ppid), TMPDIR: own, PAGE_TEST_SHOTS: own }, stdio: ['ignore', 'pipe', 'pipe'] });
  const said = { child, out: '' };
  for (const from of [child.stdout, child.stderr]) from.on('data', (d) => (said.out += d));
  return said;
};
// asRunner is a stand-in runner that starts a check with args.
const asRunner = (args) => `require('child_process').spawn(process.execPath, ${JSON.stringify(args)}, { env: { ...process.env, PAGE_TEST_RUNNER: String(process.pid) }, stdio: 'inherit' }); ${endsWithItsParent}`;
async function left(script, signal, byRunner = false) {
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-tmp-'));
  const checks = ['--input-type=module', '-e', `${byRunner ? '' : endsWithItsParent} const { browser } = await import(${JSON.stringify(lib)}); ${script} console.log('opened'); setInterval(() => {}, 1000);`];
  const said = started(byRunner ? ['-e', asRunner(checks)] : checks, own);
  const pid = byRunner ? await checkOf(said.child) : said.child.pid;
  while (!/^opened$/m.test(said.out) && said.child.exitCode === null) await sleep(50);
  const pids = pid && said.child.exitCode === null ? childrenOf(pid) : [];
  said.child.kill(signal);
  const alive = () => pids.filter((p) => isRunning(-p));
  for (let i = 0; i < 60 && (alive().length || (pid && isRunning(pid))); i++) await sleep(50);
  const still = alive();
  for (const p of still) process.kill(-p, 'SIGKILL');
  if (byRunner && pid && isRunning(pid)) process.kill(pid, 'SIGKILL');
  const inOwn = fs.readdirSync(own);
  fs.rmSync(own, { recursive: true, force: true });
  return { ran: pids.length, still: still.length, inOwn, ...(!pids.length && { said: said.out.slice(-400) }) };
}
const killed = await left('await browser();', 'SIGKILL');
check('a check killed outright leaves no Chrome running', killed.ran === 1 && !killed.still, killed);
const two = await left('await browser(); await browser();', 'SIGTERM');
check('a check that opened two leaves neither running once it is stopped, nor a profile of either', two.ran === 2 && !two.still && !two.inOwn.length, two);
const within = await left('await browser(); await new Promise((r) => setTimeout(r, 1500));', 'SIGTERM');
check('a check that another check started, and so not the runner it is told of, runs on past the second in which a check sees its runner gone', within.ran === 1 && !within.still, within);
const alone = await left('await browser();', 'SIGKILL', true);
check('a check whose runner is killed outright ends by itself, and its Chrome and profile with it', alone.ran === 1 && !alone.still && !alone.inOwn.length, alone);
{
  // The runner goes before the check has read a line of lib.mjs.
  const late = `while (process.ppid !== 1) await new Promise((r) => setTimeout(r, 20)); await import(${JSON.stringify(lib)}); setTimeout(() => {}, 20_000);`;
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-tmp-'));
  const said = started(['-e', asRunner(['--input-type=module', '-e', late])], own);
  const pid = await checkOf(said.child);
  said.child.kill('SIGKILL');
  for (let i = 0; i < 100 && pid && isRunning(pid); i++) await sleep(50);
  const runs = !!pid && isRunning(pid);
  if (runs) process.kill(pid, 'SIGKILL');
  await sleep(100);
  fs.rmSync(own, { recursive: true, force: true });
  check('a check whose runner was gone before it began ends too, and says why', !!pid && !runs && new RegExp(`^ERROR its runner \\(pid ${said.child.pid}\\) is gone`, 'm').test(said.out), { pid, runs, out: said.out });
}
done();
// page-test: areas=server

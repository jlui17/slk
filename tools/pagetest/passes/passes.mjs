// The passes of page checks that still stand (docs/fork.md, "A pass
// stands while what it read is the same"): tools/page-test-run.mjs --reuse
// asks reusable before it runs a check, and keep at its end, of each
// check that passed. For a builder's own rounds only: no landing reuses one.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashOf, hashPath } from './hash.mjs';

const root = fs.realpathSync(path.resolve(import.meta.dirname, '..', '..', '..'));
const store = path.join(os.homedir(), '.cache', 'slk-sandbox', 'page-test-passes');
// A check reads the date too: a pass stands for a day.
const STANDS_MS = 24 * 3600_000;
// The last passes kept of each check: other checkouts have other files.
const KEEPS = 8;
const machine = () => hashOf([process.version, os.platform(), os.release(), os.arch(), Intl.DateTimeFormat().resolvedOptions().timeZone, Intl.DateTimeFormat().resolvedOptions().locale].join('\n'));

// A path in this checkout is named from its top, so a pass in one
// checkout stands in another with the same files.
const named = (p) => (p === root || p.startsWith(root + path.sep) ? `./${path.relative(root, p)}` : p);
const found = (p) => (p.startsWith('./') ? path.join(root, p) : p);
const fileOf = (name) => path.join(store, `${name}.json`);
// A record with a part missing, of no rows, or that did not read the
// check itself is none.
const pairs = (list) => Array.isArray(list) && list.every((e) => Array.isArray(e) && e.length === 2 && e.every((x) => typeof x === 'string'));
const isPass = (name, p) => [p?.at, p?.commit, p?.machine].every((x) => typeof x === 'string') && Number.isFinite(Date.parse(p.at)) && Number.isInteger(p.rows) && p.rows > 0 && pairs(p.env) && pairs(p.files) && p.files.some(([f]) => f === `./tools/pagetest/${name}.mjs`);
const passesOf = (name) => {
  try {
    return JSON.parse(fs.readFileSync(fileOf(name), 'utf8')).filter((p) => isPass(name, p));
  } catch {
    return [];
  }
};
// ofLastDay is false of a time that has not come, too.
const ofLastDay = (at) => {
  const age = Date.now() - Date.parse(at);
  return age >= 0 && age <= STANDS_MS;
};

// reusable is name's pass that still stands, { pass }, or why its newest
// does not, { why } ('' when it has none). hashes keeps what a path held
// for the checks after it: a run asks for all of them at once.
export function reusable(name, hashes = new Map()) {
  const hash = (p) => {
    if (!hashes.has(p)) hashes.set(p, hashPath(p));
    return hashes.get(p);
  };
  let why = '';
  for (const pass of passesOf(name)) {
    const differs = !ofLastDay(pass.at) ? 'it is not of the last day'
      : pass.machine !== machine() ? "Node, the system or its place is another"
        : pass.env.filter(([n, h]) => (n in process.env ? hashOf(process.env[n]) : 'none') !== h).map(([n]) => `${n} is set otherwise`)[0]
          || pass.files.filter(([p, h]) => hash(found(p)) !== h).map(([p]) => `${p} changed`)[0];
    if (!differs) return { pass };
    why ||= differs;
  }
  return { why };
}

// commitNow is this checkout's commit as a pass names it.
export function commitNow() {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  return git('rev-parse', '--short=11', 'HEAD') + (git('status', '--porcelain') ? ' and changes not committed' : '');
}

// keep keeps the pass of a run whose reads reads.mjs wrote to readsFile.
// It answers why it did not, or ''.
export function keep(name, readsFile, { at, commit, rows, ms }) {
  let r;
  try {
    r = JSON.parse(fs.readFileSync(readsFile, 'utf8'));
  } catch {
    return 'it wrote no list of what it read';
  }
  if (r.why.length) return r.why[0];
  const pass = { at, commit, machine: machine(), rows, ms, env: r.env, files: r.files.map(([p, h]) => [named(p), h]) };
  fs.mkdirSync(store, { recursive: true });
  const tmp = `${fileOf(name)}.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify([pass, ...passesOf(name)].slice(0, KEEPS)));
  fs.renameSync(tmp, fileOf(name));
  return '';
}

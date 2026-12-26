// Notes what a page check reads, for passes.mjs to know when its pass
// still stands. tools/page-test-run.mjs --reuse loads it before the check
// (node --import) and before tools/page-test-reads.mjs, which is then an
// input too, with PAGE_TEST_PASS_READS naming the file to write.
//
// What it notes: every module the check imports, every file and folder it
// reads or asks after (one that is not there too), and every environment
// variable it looks at, each with a hash of what it held at the first
// read. As the check ends it hashes the files again. What it cannot
// follow makes the pass one that is not reused, with the reason: another
// program than Chrome, a worker, a look at the whole environment, a file
// function of Node's it does not know, a file that changed while the
// check ran. Chrome itself reads only from the check's own server, as its
// profile is new and it resolves no name but the loopback's (lib.mjs).
import childProcess from 'node:child_process';
import fs from 'node:fs';
import { registerHooks, syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import workerThreads from 'node:worker_threads';
import { hashOf, hashPath } from './hash.mjs';

const realEnv = process.env;
const out = realEnv.PAGE_TEST_PASS_READS;
delete realEnv.PAGE_TEST_PASS_READS;
const { readdirSync, writeFileSync } = fs;

const files = new Map(); // path -> hash at its first read
const env = new Map(); // name -> hash of its value, 'none' for unset
const why = new Set(); // why this run's pass is not reused

// The check's own files: what it wrote or made, so no input of it. The
// slots' folder says which checks run now.
const own = new Set([realEnv.PAGE_TEST_SHOTS, path.join(realEnv.HOME || '', '.cache', 'slk-sandbox', 'page-test-slots')].filter(Boolean).map((p) => path.resolve(p)));
const isOwn = (p) => {
  for (let at = p; ; at = path.dirname(at)) {
    if (own.has(at)) return true;
    if (at === path.dirname(at)) return false;
  }
};
const pathOf = (p) => (p instanceof URL ? fileURLToPath(p) : path.resolve(String(p)));
let hashing = false; // Node's own readFileSync opens its file by fs.openSync
const held = (at) => {
  hashing = true;
  const h = hashPath(at);
  hashing = false;
  return h;
};
function read(p) {
  if (hashing || typeof p === 'number' || p == null) return; // a number is an open file: noted as it was opened
  const at = pathOf(p);
  if (isOwn(at) || files.has(at)) return;
  files.set(at, held(at));
}
const isFolder = (p) => held(pathOf(p)).includes('folder ');
// A folder that was there already has what others put in it.
const wrote = (p) => {
  if (hashing || typeof p === 'number' || p == null || files.has(pathOf(p))) return;
  if (isFolder(p)) read(p);
  else own.add(pathOf(p));
};
// deep notes a folder and every one under it, and with all their files.
function deep(p, all) {
  read(p);
  for (const e of readdirSync(pathOf(p), { recursive: true, withFileTypes: true })) if (all || e.isDirectory()) read(path.join(e.parentPath, e.name));
}

// ---------- files ----------
// Every function of node:fs by what it does with its first argument, so
// one Node adds later is seen as unknown and not missed. One that adds to
// what is there reads it: the file then differs at the end, and the pass
// is not kept.
const READS = 'readFile createReadStream stat lstat exists access realpath readlink watch watchFile openAsBlob appendFile chmod chown lchmod lchown utimes lutimes truncate'.split(' ');
const LISTS = 'readdir opendir'.split(' ');
const WRITES = 'writeFile createWriteStream mkdir mkdtempDisposable rm rmdir unlink'.split(' ');
const BOTH = 'copyFile rename link symlink'.split(' '); // from, to
const BY_FD = 'close read readv write writev fstat fsync fdatasync ftruncate fchmod fchown futimes unwatchFile'.split(' ');
const listed = (list, name) => list.includes(name.replace(/Sync$/, ''));
// Opened to write from nothing; any other way in can read what is there.
const opensNew = (flags) => (typeof flags === 'string' ? /^w/.test(flags) : typeof flags === 'number' && (flags & fs.constants.O_TRUNC) !== 0);
function wrap(of, name) {
  const real = of[name];
  if (typeof real !== 'function' || /^[A-Z_]/.test(name) || listed(BY_FD, name)) return;
  let note;
  if (/^open(Sync)?$/.test(name)) note = (p, flags) => (opensNew(flags) ? wrote(p) : read(p));
  else if (listed(READS, name)) note = read;
  else if (listed(LISTS, name)) note = (p, how) => (how?.recursive ? deep(p, false) : read(p));
  else if (listed(['cp'], name)) note = (from, to) => { if (isFolder(from)) deep(from, true); else read(from); wrote(to); };
  else if (listed(WRITES, name)) note = wrote;
  else if (listed(BOTH, name)) note = (from, to) => { read(from); wrote(to); };
  else if (listed(['mkdtemp'], name)) note = null;
  else note = () => why.add(`it used fs.${name}, which passes/reads.mjs does not know`);
  const wrapped = function (...args) {
    note?.(...args);
    const r = real.apply(this, args);
    // A folder made here is the check's own, once its name is known.
    if (!note) {
      if (typeof r === 'string') own.add(pathOf(r));
      else if (r?.then) return r.then((p) => (own.add(pathOf(p)), p));
      else why.add('it used fs.mkdtemp with a callback');
    }
    return r;
  };
  of[name] = Object.assign(wrapped, real); // realpath.native, and the promises' marks
}
for (const name of Object.keys(fs)) if (name !== 'promises') wrap(fs, name);
for (const name of Object.keys(fs.promises)) if (name !== 'constants') wrap(fs.promises, name);
for (const f of ['realpath', 'realpathSync']) {
  const native = fs[f].native;
  fs[f].native = (p, ...rest) => (read(p), native(p, ...rest));
}

// ---------- programs and workers ----------
const isChrome = (bin) => bin === realEnv.CHROME || /(Google Chrome|google-chrome|chromium|chromium-browser)$/.test(bin);
let starting = false; // a program takes the whole environment
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  const real = childProcess[name];
  childProcess[name] = function (bin, ...rest) {
    if (isChrome(bin)) {
      // Its version, and on a Mac the file that names it.
      read(bin);
      const info = path.join(path.dirname(bin), '..', 'Info.plist');
      read(info);
    } else why.add(`it ran ${path.basename(String(bin).split(' ')[0])}`);
    starting = true;
    try {
      return real.call(this, bin, ...rest);
    } finally {
      starting = false;
    }
  };
}
workerThreads.Worker = class extends workerThreads.Worker {
  constructor(...args) {
    super(...args);
    why.add('it started a worker');
  }
};
syncBuiltinESMExports();

// ---------- modules ----------
registerHooks({
  load(url, context, next) {
    if (url.startsWith('file:')) read(new URL(url.split(/[?#]/)[0]));
    else if (!url.startsWith('node:')) why.add(`it imported ${url.split(':')[0]}:`);
    return next(url, context);
  },
});
read(fileURLToPath(import.meta.url));
// How it was run, and what the runner then asked of the files it read.
for (const f of ['hash.mjs', '../../page-test-run.mjs', '../../page-test-lists.mjs']) read(path.join(import.meta.dirname, f));

// ---------- the environment ----------
// How the runner places a check: where its pictures go, which slot it
// waits for, and the runner's own process id. What a check does with a slot it has is the same.
const PLACING = new Set(['PAGE_TEST_SHOTS', 'PAGE_TEST_READS', 'PAGE_TEST_QUIET', 'PAGE_TEST_LANDING', 'PAGE_TEST_RUNNER']);
const look = (name) => {
  if (typeof name === 'string' && !PLACING.has(name) && !env.has(name)) env.set(name, name in realEnv ? hashOf(realEnv[name]) : 'none');
};
// Node read it as it started.
look('NODE_OPTIONS');
if (realEnv.NODE_OPTIONS) why.add('NODE_OPTIONS is set: what it loads is not followed');
delete realEnv.NODE_OPTIONS;
process.env = new Proxy(realEnv, {
  get: (e, name) => (starting || look(name), e[name]),
  has: (e, name) => (starting || look(name), name in e),
  getOwnPropertyDescriptor: (e, name) => (starting || look(name), Reflect.getOwnPropertyDescriptor(e, name)),
  ownKeys: (e) => {
    if (!starting) why.add('it read the whole environment');
    return Reflect.ownKeys(e);
  },
});

process.on('exit', () => {
  for (const [p, h] of files) if (held(p) !== h) why.add(`${p} changed while it ran`);
  hashing = true;
  writeFileSync(out, JSON.stringify({ files: [...files], env: [...env], why: [...why] }));
});

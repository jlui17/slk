// Loaded before a page check (node --import, by tools/page-test-run.mjs):
// records each file of the repository the check's process opens to read,
// by fs.readFileSync, fs.readFile, fs.promises.readFile,
// fs.createReadStream, fs.open, fs.openSync and fs.promises.open (a path
// as a string, a URL or a Buffer), and writes them as a JSON list to
// PAGE_TEST_READS when the process ends. A child process or a worker
// reads unrecorded: static.mjs lets no check start one. The
// runner asks tools/page-test-lists.mjs --unseen whether it sees each
// check reach every file it read, as tools/page-test.sh --changed chooses
// checks by what that script sees.
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const out = process.env.PAGE_TEST_READS;
const read = new Set();
const note = (f) => {
  if (Buffer.isBuffer(f)) f = f.toString();
  if (typeof f !== 'string' && !(f instanceof URL)) return;
  const rel = path.relative(repo, path.resolve(f instanceof URL ? f.pathname : f));
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) read.add(rel);
};
// An open counts as a read unless its flags write (a flag other than 'r'
// or 'rs', or a number other than O_RDONLY).
const reads = (flags) => flags === undefined || flags === null || typeof flags === 'function' || flags === 'r' || flags === 'rs' || flags === fs.constants.O_RDONLY;
for (const [obj, name] of [[fs, 'readFileSync'], [fs, 'readFile'], [fs.promises, 'readFile'], [fs, 'createReadStream']]) {
  const was = obj[name];
  obj[name] = function (f, ...rest) {
    note(f);
    return was.call(this, f, ...rest);
  };
}
for (const [obj, name] of [[fs, 'openSync'], [fs, 'open'], [fs.promises, 'open']]) {
  const was = obj[name];
  obj[name] = function (f, flags, ...rest) {
    if (reads(flags)) note(f);
    return was.call(this, f, flags, ...rest);
  };
}
syncBuiltinESMExports();
if (out) process.on('exit', () => fs.writeFileSync(out, JSON.stringify([...read].sort())));

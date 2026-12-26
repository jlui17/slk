// What a path or a value holds, as one short text: the same text means
// the check would read the same (all but a file's times). A folder is its
// entries' names and kinds, a link its target's and where it points; a
// path with nothing there is 'none'.
import crypto from 'node:crypto';
import fs from 'node:fs';

// Node's own: reads.mjs and tools/page-test-reads.mjs wrap fs's, and to
// neither is a file hashed here one the check read. So no readFileSync,
// which opens its file by the wrapped fs.openSync.
const { closeSync, lstatSync, openSync, readSync, readdirSync, readlinkSync, statSync } = fs;
export const hashOf = (what) => crypto.createHash('sha256').update(what).digest('hex');
function hashFile(p) {
  const hash = crypto.createHash('sha256');
  const part = Buffer.alloc(1 << 20);
  const fd = openSync(p, 'r');
  try {
    for (let n; (n = readSync(fd, part)) > 0;) hash.update(part.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}
export function hashPath(p) {
  try {
    const link = lstatSync(p).isSymbolicLink() ? `link to ${readlinkSync(p)} ` : '';
    if (statSync(p).isDirectory()) return `${link}folder ${hashOf(readdirSync(p, { withFileTypes: true }).map((e) => `${e.name} ${e.isDirectory()}`).sort().join('\n'))}`;
    return link + hashFile(p);
  } catch (e) {
    return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? 'none' : `error ${e.code}`;
  }
}

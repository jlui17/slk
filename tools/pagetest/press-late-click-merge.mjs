// press-late-click-merge: the last step of a sharded run of
// press-late-click.mjs (each shard with TW_LAYERS and TW_SHARDS_DIR):
// the shards together ran every layer kind and no layer, and their taps
// show every kind of outcome. Usage: node press-late-click-merge.mjs DIR
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
// tools/page-test.sh runs every file here with no argument: there are
// no shards then, and press-late-click.mjs ran every layer itself.
if (!dir) {
  console.log('INFO no shards named (DIR): nothing to merge');
  console.log('0 passed, 0 failed');
  process.exit(0);
}
const here = path.dirname(fileURLToPath(import.meta.url));
const setup = fs.readFileSync(path.join(here, 'layers', 'setup.mjs'), 'utf8');
const all = ['no layer', ...[...setup.matchAll(/^ {2}\{ name: '([a-z-]+)'/gm)].map((m) => m[1])];
const KINDS = ['acts', 'closes only', 'closes and acts', 'refused', 'swallowed'];
const shards = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const ran = new Set(shards.flatMap((x) => x.layers));
const kinds = {};
for (const x of shards) for (const [k, v] of Object.entries(x.kinds)) (kinds[k] ||= []).push(...v);
let failed = 0;
const check = (name, ok, detail) => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  ${JSON.stringify(detail)}`}`);
};
check(`the shards ran every layer kind and no layer (${shards.length} shards, ${ran.size} of ${all.length})`, all.every((l) => ran.has(l)), all.filter((l) => !ran.has(l)));
check(`every kind of outcome is among the taps compared: ${KINDS.map((k) => `${k} ${kinds[k]?.length || 0}`).join(', ')}`, KINDS.every((k) => kinds[k]?.length), Object.keys(kinds));
console.log(`${2 - failed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;

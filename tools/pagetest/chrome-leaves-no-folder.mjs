// A check's Chrome leaves no folder behind once the check is done: lib.mjs
// ends it with SIGKILL, which leaves its profile and the folder Chrome
// makes for its socket (in the Mac's temp folder, named in the profile),
// so lib removes both. A check run in a TMPDIR of its own opens the page,
// says which socket folder its Chrome made, and ends; its TMPDIR is then
// empty and that folder gone.
//
//   node tools/pagetest/chrome-leaves-no-folder.mjs   (tools/page-test.sh runs every check)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, done, here } from './lib.mjs';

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
const left = fs.readdirSync(tmp);
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(shots, { recursive: true, force: true });
const socket = r.stdout.match(/^socket (.+)$/m)?.[1] || '';
check("a check's Chrome opened its page and named the folder of its socket", r.status === 0 && /opened complete/.test(r.stdout) && path.basename(socket).startsWith('com.google.Chrome.'), { status: r.status, out: r.stdout + r.stderr });
check('once the check is done, its profile is gone from TMPDIR', !left.length, left);
check("once the check is done, its Chrome's socket folder is gone", socket && !fs.existsSync(socket), socket);
done();

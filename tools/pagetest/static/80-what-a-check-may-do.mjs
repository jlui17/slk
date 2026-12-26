import fs from 'node:fs';
import path from 'node:path';
import { check, here } from '../lib.mjs';
import { at, cut, holds, isRules, rule } from './helpers.mjs';
import { guard, refuses } from './10-only-his-act.mjs';

// A check's Chrome resolves 127.0.0.1 and nothing else, so no check can
// reach by its name an app that runs on this machine, a person's own
// signed-in one above all. Three files alone ask lib.mjs's browser() for
// loopback names, each for the ones it needs and no other:
// shortaddress.mjs; the behavior tests' page (behavior/harness/page.mjs),
// which asks for the agent role's name; and the harness's own test of a
// modifier pressed alone (page-modifier-alone.test.mjs), which asks for
// that name too: it listens in the page with script of its own, so it
// holds its Chrome's driver itself, where page.mjs hands a test the page
// and never the driver. No check and no other file under behavior/ asks,
// and none sets Chrome's resolver itself (browser() refuses that too).
{
  const repo = path.resolve(here, '../..');
  const mayAsk = {
    'tools/pagetest/shortaddress.mjs': "loopbackNames: ['t3slack.localhost', 'other.localhost'] });",
    'behavior/harness/page.mjs': "loopbackNames: ['t3slack-agent.localhost'] });",
    'behavior/harness/test/page-modifier-alone.test.mjs': "loopbackNames: ['t3slack-agent.localhost'] });",
  };
  const asks = [];
  const walk = (dir) => {
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      const p = path.join(dir, f.name);
      const rel = path.relative(repo, p);
      if (f.isDirectory()) walk(p);
      else if (!f.name.endsWith('.mjs') || (p.startsWith(here + path.sep) && /^zz[_-]/.test(f.name)) || isRules(p) || ['tools/pagetest/lib.mjs', 'tools/pagetest/reach.mjs'].includes(rel)) continue;
      else {
        const text = fs.readFileSync(p, 'utf8');
        const names = text.match(/loopbackNames\s*[:=][^\n]*/g) || [];
        if (/host-resolver-rules|host-rules/.test(text)) asks.push(`${rel} sets Chrome's resolver`);
        if (rel in mayAsk ? names.length !== 1 || names[0] !== mayAsk[rel] : names.length) asks.push(`${rel} asks for ${names.join(' | ') || 'no names, where it must ask for its own'}`);
      }
    }
  };
  walk(here);
  walk(path.join(repo, 'behavior'));
  rule("no file but shortaddress.mjs, the behavior tests' page.mjs and their harness's page-modifier-alone.test.mjs has its Chrome resolve a name (browser's loopbackNames), each asks for its own names alone, and none sets Chrome's resolver (reach.mjs holds what that leaves in reach)", asks);
}
// Every press a check sends goes through lib.mjs's b.cdp, which waits
// for the still time and fails a press refused at its start: no check
// opens a connection to Chrome of its own.
{
  const own = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !f.name.startsWith('zz_') && f.name !== 'lib.mjs' && !isRules(p) && /new WebSocket\(|Target\.attachToTarget|rawCdp/.test(fs.readFileSync(p, 'utf8'))) own.push(path.relative(here, p));
    }
  };
  walk(here);
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  if (!/const mouse = method === 'Input\.dispatchMouseEvent' && params\.type === 'mousePressed';\n\s+const finger = method === 'Input\.dispatchTouchEvent' && params\.type === 'touchStart';/.test(lib)) own.push('lib.mjs: b.cdp no longer judges each press at its start');
  rule('every press a check sends starts through lib.mjs (b.cdp: the still time waited, the press admitted, or refused by name)', own);
}
// The runner checks what each check reads against what the lists tool
// sees it reach (tools/page-test-reads.mjs), and a child process or a
// worker reads where that preload does not record it: no file here
// starts one, but lib.mjs (Chrome, which reads the page over the stub),
// static.mjs (git, and it reads the whole tree), slots-test.mjs and
// chrome-leaves-no-folder.mjs (no page asset in either), and
// older-page.mjs (git, for one commit, which never changes). passes/ is no
// check: the runner's own (git), and the recorder a reused pass rests on,
// which names both modules to refuse the pass of a check that uses one.
{
  const own = [];
  const may = new Set(['lib.mjs', 'slots-test.mjs', 'chrome-leaves-no-folder.mjs', 'older-page.mjs', 'passes/passes.mjs', 'passes/reads.mjs']);
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (p !== path.join(here, 'fixture')) walk(p); }
      else if (/\.m?js$/.test(f.name) && !may.has(path.relative(here, p)) && !isRules(p) && /\bchild_process\b|\bworker_threads\b|\bnew Worker\(/.test(fs.readFileSync(p, 'utf8'))) own.push(path.relative(here, p));
    }
  };
  walk(here);
  rule("no check starts a child process or a worker, whose reads the runner's reads guard does not see (but lib.mjs, static.mjs, slots-test.mjs, chrome-leaves-no-folder.mjs, older-page.mjs and the runner's passes/)", own);
}
// No check works on the Mac's clipboard, which the person at this Mac is
// using: the page's clipboard in a check is lib.mjs's stand-in
// (clipboardStandIn, clipboardOf). So no file here sends Chrome a copy,
// cut or paste command (Chrome runs those on the Mac's clipboard), runs
// pbcopy or pbpaste, asks for the Mac's pasteboard, or sets Chrome's own
// clipboard permission, which the stand-in does not ask. lib.mjs is held
// to the same, and to the two lines that keep it so for what no pattern
// sees: b.cdp refuses such a command, and browser() puts the stand-in in
// every document.
{
  const real = /commands\s*:\s*\[[^\]]*\b(copy|cut|paste)|\bpbcopy\b|\bpbpaste\b|NSPasteboard|clipboard-(read|write)|clipboardReadWrite|clipboardSanitizedWrite/i;
  const hits = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.mjs') && !isRules(p)) fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => real.test(l) && hits.push(`${path.relative(here, p)}:${i + 1}: ${l.trim().slice(0, 160)}`));
    }
  };
  walk(here);
  const lib = fs.readFileSync(path.join(here, 'lib.mjs'), 'utf8');
  if (!/const toMac = method === 'Input\.dispatchKeyEvent' && \(params\.commands \|\| \[\]\)\.find\(\(c\) => \/copy\|cut\|paste\/i\.test\(c\)\);\n\s+if \(toMac\) throw /.test(lib)) hits.push("lib.mjs: b.cdp no longer refuses Chrome's copy, cut and paste commands");
  if (!/await b\.cdp\('Page\.addScriptToEvaluateOnNewDocument', \{ source: `\(\$\{clipboardStandIn\}\)\(/.test(lib)) hits.push('lib.mjs: browser() no longer puts the stand-in clipboard in every document');
  rule("a check uses the stand-in clipboard (clipboardOf), never the Mac's", hits);
}

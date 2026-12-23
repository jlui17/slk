// The herdr a test's slk speaks to: a stand-in inside the slk container
// (fake-herdr.mjs, copied into the container's own files), on its
// loopback. The real herdr is a socket on the Mac, which no container of
// a run can reach. world.mjs gives it as w.herdr():
//
//   const herdr = await w.herdr({ pane: 'p_1', tab: 't_1', workspace: 'w_1' });
//                               // before slk starts: slk is told it runs
//                               // in that pane, and where herdr is
//   herdr.requests              every request so far: { method, params }
//   herdr.sent(method)          those of one method
//   herdr.until(check, what)    waits until check() holds
//   herdr.answer(method, fn)    fn(params) is the reply's result from now
//                               on; { error: { code, message } } refuses.
//                               With none, the result is {}.
//   herdr.event(object)         a line to every open subscription
//   herdr.env                   what slk is started with
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { tracked } from './docker.mjs';

const AT = '/fake-herdr/main.mjs';

export async function fakeHerdr(seat, { pane = 'p_1', tab = 't_1', workspace = 'w_1' } = {}) {
  await seat.write(AT, fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'fake-herdr.mjs')));
  const child = tracked(spawn('docker', ['exec', '-i', seat.container, 'node', AT], { stdio: ['pipe', 'pipe', 'pipe'] }));
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  child.stdin.on('error', () => {});
  const herdr = { requests: [], failures: [] };
  const answers = new Map();
  const subscriptions = new Set();
  const write = (n, line, keep = false) => child.stdin.write(`${JSON.stringify({ n, line, keep })}\n`);
  const port = await new Promise((resolve, reject) => {
    child.once('exit', (code) => reject(new Error(`the stand-in for herdr ended (exit ${code}): ${stderr}`)));
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      const got = JSON.parse(line);
      if (got.port) return resolve(got.port);
      if (!got.request) return herdr.failures.push(`slk sent herdr a line that is not JSON: ${got.text}`);
      const { id, method, params } = got.request;
      herdr.requests.push({ method, params });
      let result;
      try {
        result = answers.get(method)?.(params) ?? {};
      } catch (e) {
        herdr.failures.push(`the test's answer to herdr's ${method} threw: ${e.stack}`);
        result = { error: { code: 'internal', message: String(e.message) } };
      }
      const keep = method === 'events.subscribe' && !result.error;
      if (keep) subscriptions.add(got.n);
      write(got.n, result.error ? { id, error: result.error } : { id, result }, keep);
    });
  });
  herdr.sent = (method) => herdr.requests.filter((r) => r.method === method);
  herdr.answer = (method, fn) => answers.set(method, fn);
  herdr.event = (object) => { for (const n of subscriptions) write(n, object, true); };
  herdr.until = async (check, what, timeout = 15_000) => {
    const end = Date.now() + timeout;
    while (!(await check())) {
      if (Date.now() > end) throw new Error(`herdr waited ${timeout / 1000} s for ${what} and it did not come. Requests so far: ${herdr.requests.map((r) => r.method).join(', ') || 'none'}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  herdr.env = { HERDR_ENV: '1', HERDR_PANE_ID: pane, HERDR_TAB_ID: tab, HERDR_WORKSPACE_ID: workspace, SLK_HERDR_ADDR: `127.0.0.1:${port}` };
  return herdr;
}

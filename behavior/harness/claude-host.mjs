// A client of a world's claude host beside slk, as a second slk attached
// to the same host would be: it goes in through the relay with the
// launch's token (world.mjs, claude). tools/claude-host/host.py's header
// lists the requests and the events.
//
//   const other = await w.claude.client();
//   await other.ask({ op: 'start', key, argv: ['claude'], folder: w.claude.folder,
//                     first_message, options: {}, session_id })   // the host's reply
//   other.events                 every event line so far, parsed
//   await other.until(check, what)
//   other.close()
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import { tracked } from './docker.mjs';

export function hostClient(container, { port, token }) {
  const child = tracked(spawn('docker', ['exec', '-i', container, 'socat', '-', `TCP:127.0.0.1:${port}`], { stdio: ['pipe', 'pipe', 'ignore'] }));
  child.stdin.on('error', () => {});
  const client = { events: [] };
  const waiting = new Map();
  let ids = 0;
  let ended = false;
  child.once('exit', () => {
    ended = true;
    for (const { reject } of waiting.values()) reject(new Error('the claude host closed the connection before it answered'));
  });
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const got = JSON.parse(line);
    if ('reply' in got && waiting.has(got.reply)) {
      waiting.get(got.reply).resolve(got);
      waiting.delete(got.reply);
    } else client.events.push(got);
  });
  const say = (o) => child.stdin.write(`${JSON.stringify(o)}\n`);
  say({ token });
  client.ask = (request) =>
    new Promise((resolve, reject) => {
      if (ended) return reject(new Error('the connection to the claude host is closed'));
      const id = ++ids;
      waiting.set(id, { resolve, reject });
      say({ ...request, id });
    });
  client.until = async (check, what, timeout = 15_000) => {
    const end = Date.now() + timeout;
    while (!(await check())) {
      if (Date.now() > end) throw new Error(`the claude host's client waited ${timeout / 1000} s for ${what} and it did not come. Its last events:\n${client.events.slice(-5).map((e) => JSON.stringify(e).slice(0, 300)).join('\n')}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  client.close = () => child.stdin.end();
  return client;
}

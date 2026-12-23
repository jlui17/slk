// A stand-in for herdr, inside the slk container of a world that asked
// for one (herdr.mjs). It listens on the container's loopback, speaks
// herdr's lines (one JSON request a connection, one JSON reply; a
// subscription stays open and gets events) and decides nothing: each
// request goes to the test over this process's output, and what the test
// says comes back on its input.
//
//   out  {"port": n}                       once it listens
//        {"n": k, "request": <object>}     connection k sent this line
//        {"n": k, "text": <string>}        a line that is not JSON
//   in   {"n": k, "line": <object>, "keep": bool}   write it to k; end
//                                          the connection unless keep
import net from 'node:net';
import readline from 'node:readline';

const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const conns = new Map();
let count = 0;
const server = net.createServer((conn) => {
  const n = ++count;
  conns.set(n, conn);
  conn.on('error', () => {});
  conn.on('close', () => conns.delete(n));
  readline.createInterface({ input: conn }).on('line', (line) => {
    try {
      say({ n, request: JSON.parse(line) });
    } catch {
      say({ n, text: line });
    }
  });
});
server.listen(0, '127.0.0.1', () => say({ port: server.address().port }));
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { n, line: out, keep } = JSON.parse(line);
  const conn = conns.get(n);
  if (!conn) return;
  if (keep) conn.write(`${JSON.stringify(out)}\n`);
  else conn.end(`${JSON.stringify(out)}\n`);
});

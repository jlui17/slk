// The server side of a WebSocket (RFC 6455), as much as the fake Slack
// needs: the upgrade, text frames both ways, ping, pong and close. Node's
// standard library has a WebSocket client and no server.
import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// accept answers the upgrade on socket and returns the connection:
//   send(text)        one text frame to the client
//   bytes(buffer)     bytes as they are, which need be no frame
//   close()           a close frame, then the socket's end
//   onText(fn)        fn(text) for each text message the client sends
//   onClose(fn)       fn() once, when the socket is gone
//   open              false once it is
// No extension is agreed, so frames are never compressed.
export function accept(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  if (!key || (req.headers.upgrade || '').toLowerCase() !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    return null;
  }
  const answer = crypto.createHash('sha1').update(key + GUID).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`);
  socket.setNoDelay(true);

  const conn = { open: true };
  const textFns = [];
  const closeFns = [];
  const frame = (opcode, payload) => {
    const n = payload.length;
    const header = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | opcode, 127]), u64(n)]);
    if (conn.open) socket.write(Buffer.concat([header, payload]));
  };
  conn.send = (text) => frame(1, Buffer.from(text, 'utf8'));
  // bytes writes bytes as they are: a frame no client can read.
  conn.bytes = (buffer) => conn.open && socket.write(buffer);
  conn.close = () => {
    frame(8, Buffer.alloc(0));
    socket.end();
  };
  conn.onText = (fn) => textFns.push(fn);
  conn.onClose = (fn) => closeFns.push(fn);

  let buf = head?.length ? Buffer.from(head) : Buffer.alloc(0);
  let parts = []; // a message sent in several frames
  const read = () => {
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80;
      const opcode = buf[0] & 0x0f;
      const masked = buf[1] & 0x80;
      let n = buf[1] & 0x7f;
      let at = 2;
      if (n === 126) {
        if (buf.length < 4) return;
        n = buf.readUInt16BE(2);
        at = 4;
      } else if (n === 127) {
        if (buf.length < 10) return;
        n = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      const need = at + (masked ? 4 : 0) + n;
      if (buf.length < need) return;
      let payload = buf.subarray(at + (masked ? 4 : 0), need);
      if (masked) {
        const mask = buf.subarray(at, at + 4);
        payload = Buffer.from(payload.map((b, i) => b ^ mask[i & 3]));
      }
      buf = buf.subarray(need);
      if (opcode === 8) return conn.close();
      if (opcode === 9) frame(10, payload);
      if (opcode === 0 || opcode === 1) {
        parts.push(payload);
        if (fin) {
          const text = Buffer.concat(parts).toString('utf8');
          parts = [];
          for (const fn of textFns) fn(text);
        }
      }
    }
  };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    read();
  });
  const gone = () => {
    if (!conn.open) return;
    conn.open = false;
    for (const fn of closeFns) fn();
  };
  socket.on('close', gone);
  socket.on('error', gone);
  read();
  return conn;
}

function u64(n) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}

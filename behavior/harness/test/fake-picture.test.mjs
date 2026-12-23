// The picture the fake Slack serves for everyone is a PNG a decoder
// takes: slk's refuses one whose chunk has a wrong checksum, and then
// shows no picture at all.
import assert from 'node:assert/strict';
import test from 'node:test';
import zlib from 'node:zlib';
import { PIXEL } from '../fake-slack/server.mjs';

test('everyone\'s picture is a PNG of one pixel whose every chunk carries its own checksum', () => {
  assert.equal(PIXEL.subarray(0, 8).toString('latin1'), '\x89PNG\r\n\x1a\n');
  const chunks = [];
  for (let at = 8; at < PIXEL.length; ) {
    const length = PIXEL.readUInt32BE(at);
    const data = PIXEL.subarray(at + 8, at + 8 + length);
    const type = PIXEL.subarray(at + 4, at + 8).toString('latin1');
    chunks.push({ type, data, checksum: PIXEL.readUInt32BE(at + 8 + length) === zlib.crc32(PIXEL.subarray(at + 4, at + 8 + length)) ? 'right' : 'wrong' });
    at += 12 + length;
  }
  assert.deepEqual(chunks.map((c) => `${c.type} ${c.checksum}`), ['IHDR right', 'IDAT right', 'IEND right']);
  assert.deepEqual([chunks[0].data.readUInt32BE(0), chunks[0].data.readUInt32BE(4)], [1, 1], 'one pixel wide, one high');
  // One row: its filter byte, then the pixel's red, green and blue.
  assert.deepEqual([...zlib.inflateSync(chunks[1].data)], [0, 0x7f, 0x7f, 0x7f]);
});

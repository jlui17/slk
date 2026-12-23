// What a terminal holds beyond its text: each cell's colours and
// attributes, a hyperlink's address, and what the program copied (a
// program copies by asking its terminal to, OSC 52). A test reads them
// through coloured() and copied(). The program here is a shell's printf,
// so what comes back is the terminal's, whatever slk draws.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Terminal } from '../terminal.mjs';
import { world } from '../world.mjs';

test('coloured() is the screen with each cell\'s colours and a hyperlink\'s address, and copied() is what the program last copied, nothing before it copies', async (t) => {
  const w = await world(t);
  const tui = new Terminal(w, w.slack, { cols: 80, rows: 10, name: 'printed' });
  const copy = (text) => `printf '\\033]52;c;${Buffer.from(text).toString('base64')}\\a'`;
  const script = [
    "printf '\\033[1;38;5;33mbold blue\\033[0m plain \\033]8;;https://example.invalid/page\\033\\\\a link\\033]8;;\\033\\\\\\n'",
    'read first',
    copy('first words'),
    'echo copied once',
    'read second',
    copy('second words\nof two lines'),
    'echo copied twice',
    'exec cat',
  ].join('; ');
  await tui.start(['sh', '-c', script], '/', {}, w.exec);

  assert.match(await tui.until((s) => s.includes('a link'), 'the printed line'), /^bold blue plain a link$/m);
  const line = (await tui.coloured()).split('\n').find((l) => l.includes('bold blue'));
  assert.match(line, /\x1b\[[0-9;]*1[0-9;]*m/, `bold is set, in ${JSON.stringify(line)}`);
  assert.match(line, /\x1b\[[0-9;]*38;5;33[0-9;]*m[^\x1b]*bold blue/, `the blue is set before the words it colours, in ${JSON.stringify(line)}`);
  assert.ok(line.includes('https://example.invalid/page'), `the link's address, in ${JSON.stringify(line)}`);
  assert.equal(await tui.copied(), '', 'nothing is copied before the program copies');

  await tui.keys('Enter');
  await tui.until((s) => s.includes('copied once'), 'the first copy made');
  assert.equal(await tui.copied(), 'first words');
  await tui.keys('Enter');
  await tui.until((s) => s.includes('copied twice'), 'the second copy made');
  assert.equal(await tui.copied(), 'second words\nof two lines');
});

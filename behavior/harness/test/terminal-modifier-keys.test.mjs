// Keys with Ctrl and with Alt reach slk through the pty. An earlier try
// at sending keys to slk (through a herdr pane) reached nothing, so the
// pty's reach is checked here, where a test that needs such a key would
// otherwise find out.
import assert from 'node:assert/strict';
import test from 'node:test';
import { world } from '../world.mjs';

test('Ctrl+B hides and shows the channel list, Ctrl+T opens the channel finder, Alt+Y switches the theme', async (t) => {
  const w = await world(t);
  const tui = await w.terminal();
  const listed = (s) => /# launch\b/.test(s);
  await tui.until((s) => listed(s) && s.includes('Connected'), 'the channel list');

  await tui.keys('C-b');
  await tui.until((s) => !listed(s) && s.includes('# general'), 'the channel list hidden by Ctrl+B, #general still open');
  await tui.keys('C-b');
  await tui.until(listed, 'the channel list again after a second Ctrl+B');

  await tui.keys('C-t');
  await tui.until((s) => /^\s*FIND\b/m.test(s), 'the channel finder (FIND in the status line) after Ctrl+T');
  await tui.keys('Escape');
  await tui.until((s) => /^\s*NORMAL\b/m.test(s), 'NORMAL in the status line after Esc');

  await tui.keys('M-y');
  const screen = await tui.until((s) => /Theme: \S/.test(s), 'the name of the next theme after Alt+Y');
  assert.match(screen, /Theme: \S+/);
});

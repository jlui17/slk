// The hold walk's keys places (holdwalk/table.mjs): the channel list, a
// message in each column, the Inbox, an app's Home and a view, each with
// every last act and the first change that moves it, and with every
// change after coming in; and the walk's table read against the page's
// registries. Invented content.
import { keysRows, keysLasts, changes, cell, moves, registry, summary, check, page, ownSwitches, ownSwitchCell } from './holdwalk/table.mjs';
import { done } from './lib.mjs';

await registry();
const none = Object.entries(keysLasts)[0];
for (const row of keysRows) {
  const one = changes.find((c) => moves(row, c) && !c.about);
  for (const last of Object.entries(keysLasts).slice(1)) await cell(row, last, one);
  for (const change of changes.filter((c) => !c.alike || row.name === 'a message in the channel')) await cell(row, none, change);
}
for (const way of ownSwitches) for (const wentOn of [false, true]) await ownSwitchCell(way, wentOn);
summary('the keys places');
check('no script errors', !page.scriptErrors().length, page.scriptErrors());
done();
